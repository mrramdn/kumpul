-- Bagian dari tests/rls.sql (dipanggil dengan \ir): Row Level Security untuk rencana.
-- Berjalan di dalam transaksi rls.sql (selalu di-rollback); variabel a dan b dari sana.
-- Peran: A pembuat rencana, B peserta yang bergabung lewat tautan, C orang luar yang memegang tautan.

\echo '== 14. Rencana: RLS aktif di ketujuh tabel, fungsi bantu terkunci'
RESET ROLE;
DO $$
DECLARE
    v_name text;
BEGIN
    FOR v_name IN SELECT unnest(ARRAY['plans', 'plan_participants', 'plan_removed', 'plan_slots', 'plan_places',
                                      'plan_availability', 'plan_place_votes'])
    LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_class WHERE relname = v_name AND relnamespace = 'public'::regnamespace
                       AND relrowsecurity AND relforcerowsecurity) THEN
            RAISE EXCEPTION 'RLS (dan FORCE) belum aktif di %', v_name;
        END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_proc p
               WHERE p.pronamespace = 'public'::regnamespace
                 AND p.proname IN ('is_plan_member', 'is_plan_owner', 'plan_is_open', 'plan_preview', 'plan_join',
                                   'plan_remove_participant', 'plan_add_owner', 'plan_check_limit',
                                   'search_index_plan_doc', 'search_index_plan', 'search_index_plan_place')
                 AND (NOT p.prosecdef
                      OR NOT coalesce(p.proconfig @> ARRAY['search_path=pg_catalog, pg_temp'], false)
                      OR has_function_privilege('kumpul_worker', p.oid, 'EXECUTE'))) THEN
        RAISE EXCEPTION 'fungsi bantu rencana harus SECURITY DEFINER, search_path tetap, dan tidak terbuka untuk PUBLIC';
    END IF;
    IF has_table_privilege('kumpul_app', 'public.plan_removed', 'SELECT')
       OR has_table_privilege('kumpul_app', 'public.plan_participants', 'INSERT')
       OR has_column_privilege('kumpul_app', 'public.plans', 'owner_id', 'UPDATE') THEN
        RAISE EXCEPTION 'kumpul_app punya hak berlebih di tabel rencana';
    END IF;
    RAISE NOTICE 'LULUS: RLS aktif, fungsi bantu terkunci, hak kumpul_app seminimal tabel kebijakan';
END
$$;
SELECT tablename, policyname, cmd FROM pg_policies WHERE tablename LIKE 'plan%' ORDER BY 1, 3, 2;

INSERT INTO users (name, email) VALUES ('Akun C RLS', 'rls-c@example.test') RETURNING id AS c \gset
SELECT set_config('uji.c', :'c', true) \gset

\echo '== 15. A membuat rencana (rencana, waktu, dan tempat dengan pernyataan terpisah)'
SET LOCAL ROLE kumpul_app;
SELECT set_config('app.user_id', current_setting('uji.a'), true) \gset
INSERT INTO plans (owner_id, title, description) VALUES (:'a', 'Rencana uji RLS', 'kata-unik-rencana-rls')
    RETURNING id AS plan \gset
INSERT INTO plan_slots (plan_id, starts_at, ends_at) VALUES (:'plan', '2030-01-10 12:00+07', '2030-01-10 14:00+07')
    RETURNING id AS slot1 \gset
INSERT INTO plan_slots (plan_id, starts_at, ends_at) VALUES (:'plan', '2030-01-11 12:00+07', '2030-01-11 14:00+07')
    RETURNING id AS slot2 \gset
INSERT INTO plan_places (plan_id, name, created_by) VALUES (:'plan', 'Taman Uji', :'a') RETURNING id AS place1 \gset
INSERT INTO plan_availability (slot_id, plan_id, user_id, answer) VALUES (:'slot1', :'plan', :'a', 'yes');
-- Rencana kedua milik A, untuk menguji kunci asing gabungan.
INSERT INTO plans (owner_id, title) VALUES (:'a', 'Rencana lain A') RETURNING id AS plan2 \gset
INSERT INTO plan_slots (plan_id, starts_at, ends_at) VALUES (:'plan2', '2030-02-01 09:00+07', '2030-02-01 10:00+07')
    RETURNING id AS slot_other \gset
INSERT INTO plan_places (plan_id, name, created_by) VALUES (:'plan2', 'Tempat lain', :'a') RETURNING id AS place_other \gset
SELECT set_config('uji.plan', :'plan', true), set_config('uji.plan2', :'plan2', true),
       set_config('uji.slot1', :'slot1', true), set_config('uji.slot2', :'slot2', true),
       set_config('uji.place1', :'place1', true), set_config('uji.slot_other', :'slot_other', true),
       set_config('uji.place_other', :'place_other', true) \gset
DO $$
BEGIN
    IF NOT public.is_plan_member(current_setting('uji.plan')::uuid) THEN
        RAISE EXCEPTION 'pembuat rencana seharusnya otomatis menjadi peserta';
    END IF;
    RAISE NOTICE 'LULUS: A membuat rencana dan otomatis menjadi peserta';
END
$$;

\echo '== 16. C (pemegang tautan, bukan peserta) hanya melihat pratinjau'
SELECT set_config('app.user_id', current_setting('uji.c'), true) \gset
SELECT title, owner_name, status, participant_count, slot_count, place_count, is_member, can_join
FROM plan_preview(:'plan');
DO $$
DECLARE
    v_plan uuid := current_setting('uji.plan')::uuid;
    n int;
BEGIN
    IF EXISTS (SELECT 1 FROM plans WHERE id = v_plan) OR EXISTS (SELECT 1 FROM plan_slots WHERE plan_id = v_plan)
       OR EXISTS (SELECT 1 FROM plan_places WHERE plan_id = v_plan)
       OR EXISTS (SELECT 1 FROM plan_participants WHERE plan_id = v_plan)
       OR EXISTS (SELECT 1 FROM plan_availability WHERE plan_id = v_plan) THEN
        RAISE EXCEPTION 'C melihat isi rencana';
    END IF;
    IF (SELECT slot_count FROM public.plan_preview(v_plan)) <> 2 THEN
        RAISE EXCEPTION 'pratinjau seharusnya tetap bisa dibaca C';
    END IF;
    UPDATE plans SET title = 'Diambil C', status = 'final', final_slot_id = current_setting('uji.slot1')::uuid
        WHERE id = v_plan;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN RAISE EXCEPTION 'C bisa mengubah atau menetapkan rencana A'; END IF;
    DELETE FROM plans WHERE id = v_plan;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN RAISE EXCEPTION 'C bisa menghapus rencana A'; END IF;
    BEGIN
        INSERT INTO plan_availability (slot_id, plan_id, user_id, answer)
        VALUES (current_setting('uji.slot1')::uuid, v_plan, current_setting('uji.c')::uuid, 'yes');
        RAISE EXCEPTION 'C bisa menjawab tanpa bergabung';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        INSERT INTO plan_places (plan_id, name, created_by) VALUES (v_plan, 'Usulan C', current_setting('uji.c')::uuid);
        RAISE EXCEPTION 'C bisa mengusulkan tempat tanpa bergabung';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        INSERT INTO plan_participants (plan_id, user_id) VALUES (v_plan, current_setting('uji.c')::uuid);
        RAISE EXCEPTION 'C bisa menyisipkan dirinya sebagai peserta tanpa plan_join';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM 1 FROM plan_removed;
        RAISE EXCEPTION 'kumpul_app bisa membaca plan_removed';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    RAISE NOTICE 'LULUS: C hanya melihat pratinjau dan tidak bisa membaca, menjawab, atau mengubah apa pun';
END
$$;

\echo '== 17. B bergabung lewat tautan, menjawab, memilih, dan mengusulkan tempat'
SELECT set_config('app.user_id', current_setting('uji.b'), true) \gset
DO $$
DECLARE
    v_plan uuid := current_setting('uji.plan')::uuid;
    v_b uuid := current_setting('uji.b')::uuid;
BEGIN
    IF public.plan_join(v_plan) <> 'joined' THEN RAISE EXCEPTION 'B gagal bergabung'; END IF;
    IF NOT EXISTS (SELECT 1 FROM plans WHERE id = v_plan) THEN RAISE EXCEPTION 'B tidak melihat rencana'; END IF;
    INSERT INTO plan_availability (slot_id, plan_id, user_id, answer)
    VALUES (current_setting('uji.slot1')::uuid, v_plan, v_b, 'maybe'),
           (current_setting('uji.slot2')::uuid, v_plan, v_b, 'yes');
    INSERT INTO plan_availability (slot_id, plan_id, user_id, answer)
    VALUES (current_setting('uji.slot1')::uuid, v_plan, v_b, 'yes')
    ON CONFLICT (slot_id, user_id) DO UPDATE SET answer = EXCLUDED.answer, updated_at = now();
    INSERT INTO plan_place_votes (place_id, plan_id, user_id) VALUES (current_setting('uji.place1')::uuid, v_plan, v_b);
    INSERT INTO plan_places (plan_id, name, created_by) VALUES (v_plan, 'Usulan B', v_b);
    IF (SELECT count(*) FROM plan_availability WHERE plan_id = v_plan) <> 3 THEN
        RAISE EXCEPTION 'B seharusnya melihat 3 jawaban (1 milik A, 2 miliknya)';
    END IF;
    RAISE NOTICE 'LULUS: B bergabung, menjawab, memilih tempat, dan mengusulkan tempat';
END
$$;

\echo '== 18. B tidak bisa mengubah jawaban A, menambah waktu, atau menetapkan'
DO $$
DECLARE
    v_plan uuid := current_setting('uji.plan')::uuid;
    v_a uuid := current_setting('uji.a')::uuid;
    n int;
BEGIN
    UPDATE plan_availability SET answer = 'no' WHERE user_id = v_a;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN RAISE EXCEPTION 'B bisa mengubah jawaban A'; END IF;
    DELETE FROM plan_availability WHERE user_id = v_a;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN RAISE EXCEPTION 'B bisa menghapus jawaban A'; END IF;
    BEGIN
        INSERT INTO plan_availability (slot_id, plan_id, user_id, answer)
        VALUES (current_setting('uji.slot2')::uuid, v_plan, v_a, 'no');
        RAISE EXCEPTION 'B bisa menjawab atas nama A';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        UPDATE plan_availability SET user_id = v_a WHERE user_id = current_setting('uji.b')::uuid;
        RAISE EXCEPTION 'B bisa memindahkan jawabannya ke A';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        INSERT INTO plan_slots (plan_id, starts_at, ends_at) VALUES (v_plan, '2030-01-12 12:00+07', '2030-01-12 13:00+07');
        RAISE EXCEPTION 'B bisa menambah waktu';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    DELETE FROM plan_slots WHERE plan_id = v_plan;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN RAISE EXCEPTION 'B bisa menghapus waktu'; END IF;
    DELETE FROM plan_places WHERE id = current_setting('uji.place1')::uuid;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN RAISE EXCEPTION 'B bisa menghapus tempat usulan A'; END IF;
    UPDATE plans SET status = 'final', final_slot_id = current_setting('uji.slot1')::uuid WHERE id = v_plan;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN RAISE EXCEPTION 'B bisa menetapkan rencana'; END IF;
    DELETE FROM plan_participants WHERE plan_id = v_plan AND user_id = v_a;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN RAISE EXCEPTION 'B bisa mengeluarkan A'; END IF;
    IF public.plan_remove_participant(v_plan, v_a) THEN RAISE EXCEPTION 'B bisa memakai plan_remove_participant'; END IF;
    IF (SELECT answer FROM plan_availability WHERE user_id = v_a AND slot_id = current_setting('uji.slot1')::uuid) <> 'yes' THEN
        RAISE EXCEPTION 'jawaban A berubah';
    END IF;
    RAISE NOTICE 'LULUS: B tidak bisa menyentuh jawaban A, waktu, tempat A, atau penetapan';
END
$$;

\echo '== 19. Penetapan: hanya dengan waktu dan tempat rencana itu sendiri; setelah itu jawaban ditolak'
SELECT set_config('app.user_id', current_setting('uji.a'), true) \gset
DO $$
DECLARE
    v_plan uuid := current_setting('uji.plan')::uuid;
BEGIN
    BEGIN
        UPDATE plans SET status = 'final', final_slot_id = current_setting('uji.slot_other')::uuid WHERE id = v_plan;
        RAISE EXCEPTION 'rencana bisa ditetapkan pada waktu rencana lain';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;
    BEGIN
        UPDATE plans SET status = 'final', final_slot_id = current_setting('uji.slot1')::uuid,
                         final_place_id = current_setting('uji.place_other')::uuid WHERE id = v_plan;
        RAISE EXCEPTION 'rencana bisa ditetapkan pada tempat rencana lain';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;
    UPDATE plans SET status = 'final', final_slot_id = current_setting('uji.slot1')::uuid,
                     final_place_id = current_setting('uji.place1')::uuid, updated_at = now() WHERE id = v_plan;
    RAISE NOTICE 'LULUS: waktu dan tempat rencana lain ditolak; A menetapkan rencananya';
END
$$;
-- Terbitkan sebagai acara: event_id hanya boleh menunjuk acara milik pembuat rencana sendiri.
DO $$
DECLARE
    v_plan uuid := current_setting('uji.plan')::uuid;
    v_a uuid := current_setting('uji.a')::uuid;
    v_ev_a uuid;
    v_ev_b uuid;
BEGIN
    INSERT INTO events (owner_id, title, host, location, starts_at, ends_at)
    VALUES (v_a, 'Acara dari rencana', 'Penguji A', 'Lab', '2030-01-10 12:00+07', '2030-01-10 14:00+07')
    RETURNING id INTO v_ev_a;
    INSERT INTO events (owner_id, title, host, location, starts_at, ends_at)
    VALUES (current_setting('uji.b')::uuid, 'Acara milik B', 'Penguji B', 'Lab', '2030-01-10 12:00+07', '2030-01-10 14:00+07')
    RETURNING id INTO v_ev_b;
    BEGIN
        UPDATE plans SET event_id = v_ev_b WHERE id = v_plan;
        RAISE EXCEPTION 'rencana A bisa ditautkan ke acara milik B';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        INSERT INTO plans (owner_id, title, event_id) VALUES (v_a, 'Rencana bertaut sejak awal', v_ev_a);
        RAISE EXCEPTION 'rencana baru bisa langsung membawa event_id';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    UPDATE plans SET event_id = v_ev_a WHERE id = v_plan;
    IF (SELECT event_id FROM plans WHERE id = v_plan) IS DISTINCT FROM v_ev_a THEN
        RAISE EXCEPTION 'A seharusnya bisa menautkan rencananya ke acaranya sendiri';
    END IF;
    PERFORM set_config('uji.ev_plan', v_ev_a::text, true);
    RAISE NOTICE 'LULUS: rencana hanya bisa ditautkan ke acara milik pembuatnya';
END
$$;
SELECT set_config('app.user_id', current_setting('uji.b'), true) \gset
DO $$
DECLARE
    n int;
BEGIN
    UPDATE plans SET event_id = NULL WHERE id = current_setting('uji.plan')::uuid;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN RAISE EXCEPTION 'B (peserta) bisa mengubah tautan acara rencana A'; END IF;
    RAISE NOTICE 'LULUS: peserta tidak bisa mengubah tautan acara';
END
$$;
SELECT set_config('app.user_id', current_setting('uji.a'), true) \gset
SELECT set_config('app.user_id', current_setting('uji.b'), true) \gset
DO $$
DECLARE
    v_plan uuid := current_setting('uji.plan')::uuid;
    v_b uuid := current_setting('uji.b')::uuid;
    n int;
BEGIN
    BEGIN
        UPDATE plan_availability SET answer = 'no' WHERE user_id = v_b;
        RAISE EXCEPTION 'B bisa mengubah jawaban setelah rencana ditetapkan';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        INSERT INTO plan_place_votes (place_id, plan_id, user_id)
        SELECT id, v_plan, v_b FROM plan_places WHERE plan_id = v_plan AND name = 'Usulan B';
        RAISE EXCEPTION 'B bisa memilih tempat setelah rencana ditetapkan';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        INSERT INTO plan_places (plan_id, name, created_by) VALUES (v_plan, 'Usulan terlambat', v_b);
        RAISE EXCEPTION 'B bisa mengusulkan tempat setelah rencana ditetapkan';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    DELETE FROM plan_availability WHERE user_id = v_b;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN RAISE EXCEPTION 'B bisa menghapus jawaban setelah rencana ditetapkan'; END IF;
    RAISE NOTICE 'LULUS: setelah ditetapkan, jawaban, suara, dan usulan ditolak';
END
$$;
SELECT set_config('app.user_id', current_setting('uji.a'), true) \gset
UPDATE plans SET status = 'open', final_slot_id = NULL, final_place_id = NULL WHERE id = :'plan';
SELECT set_config('app.user_id', current_setting('uji.b'), true) \gset
DO $$
BEGIN
    UPDATE plan_availability SET answer = 'no' WHERE user_id = current_setting('uji.b')::uuid
        AND slot_id = current_setting('uji.slot2')::uuid;
    RAISE NOTICE 'LULUS: setelah dibuka kembali, B bisa menjawab lagi';
END
$$;

\echo '== 20. Pencarian: rencana hanya ditemukan pesertanya'
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM search_documents WHERE kind = 'plan' AND ref_id = current_setting('uji.plan')::uuid
                   AND tsv @@ to_tsquery('indonesian', 'kata-unik-rencana-rls')) THEN
        RAISE EXCEPTION 'B (peserta) tidak menemukan rencana di indeks';
    END IF;
END
$$;
SELECT set_config('app.user_id', current_setting('uji.c'), true) \gset
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM search_documents WHERE kind = 'plan' AND ref_id = current_setting('uji.plan')::uuid) THEN
        RAISE EXCEPTION 'C (bukan peserta) menemukan rencana di indeks';
    END IF;
END
$$;
SELECT set_config('app.user_id', '', true) \gset
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM search_documents WHERE kind = 'plan') THEN
        RAISE EXCEPTION 'tamu menemukan rencana di indeks';
    END IF;
    RAISE NOTICE 'LULUS: dokumen rencana terlihat oleh peserta, tidak oleh C atau tamu';
END
$$;

\echo '== 21. Keluar menghapus jawaban; pembuat tidak bisa keluar; yang dikeluarkan tidak bisa bergabung lagi'
SELECT set_config('app.user_id', current_setting('uji.b'), true) \gset
DO $$
DECLARE
    v_plan uuid := current_setting('uji.plan')::uuid;
    v_b uuid := current_setting('uji.b')::uuid;
    n int;
BEGIN
    DELETE FROM plan_participants WHERE plan_id = v_plan AND user_id = v_b;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN RAISE EXCEPTION 'B tidak bisa keluar'; END IF;
    IF public.plan_join(v_plan) <> 'joined' THEN RAISE EXCEPTION 'B tidak bisa bergabung lagi setelah keluar sendiri'; END IF;
    IF EXISTS (SELECT 1 FROM plan_availability WHERE user_id = v_b) OR EXISTS (SELECT 1 FROM plan_place_votes WHERE user_id = v_b) THEN
        RAISE EXCEPTION 'jawaban atau suara B masih ada setelah keluar';
    END IF;
    RAISE NOTICE 'LULUS: keluar menghapus jawaban dan suara B';
END
$$;
SELECT set_config('app.user_id', current_setting('uji.a'), true) \gset
DO $$
DECLARE
    v_plan uuid := current_setting('uji.plan')::uuid;
    n int;
BEGIN
    DELETE FROM plan_participants WHERE plan_id = v_plan AND user_id = current_setting('uji.a')::uuid;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN RAISE EXCEPTION 'pembuat bisa keluar dari rencananya'; END IF;
    IF public.plan_remove_participant(v_plan, current_setting('uji.a')::uuid) THEN
        RAISE EXCEPTION 'pembuat bisa mengeluarkan dirinya sendiri';
    END IF;
    IF NOT public.plan_remove_participant(v_plan, current_setting('uji.b')::uuid) THEN
        RAISE EXCEPTION 'pembuat gagal mengeluarkan B';
    END IF;
    RAISE NOTICE 'LULUS: pembuat tetap peserta dan bisa mengeluarkan B';
END
$$;
SELECT set_config('app.user_id', current_setting('uji.b'), true) \gset
DO $$
DECLARE
    v_plan uuid := current_setting('uji.plan')::uuid;
BEGIN
    IF public.plan_join(v_plan) <> 'not_found' THEN RAISE EXCEPTION 'B bisa bergabung lagi setelah dikeluarkan'; END IF;
    IF EXISTS (SELECT 1 FROM plans WHERE id = v_plan) THEN RAISE EXCEPTION 'B masih melihat rencana'; END IF;
    IF (SELECT can_join FROM public.plan_preview(v_plan)) THEN RAISE EXCEPTION 'pratinjau menawarkan bergabung kepada B'; END IF;
    RAISE NOTICE 'LULUS: B yang dikeluarkan tidak bisa bergabung lagi';
END
$$;

\echo '== 22. Batas: 12 waktu, 12 tempat, 50 peserta'
SELECT set_config('app.user_id', current_setting('uji.a'), true) \gset
DO $$
DECLARE
    v_plan uuid := current_setting('uji.plan')::uuid;
BEGIN
    FOR i IN 3..12 LOOP
        INSERT INTO plan_slots (plan_id, starts_at, ends_at)
        VALUES (v_plan, '2030-03-01 08:00+07'::timestamptz + i * interval '1 day',
                '2030-03-01 09:00+07'::timestamptz + i * interval '1 day');
    END LOOP;
    BEGIN
        INSERT INTO plan_slots (plan_id, starts_at, ends_at) VALUES (v_plan, '2030-04-01 08:00+07', '2030-04-01 09:00+07');
        RAISE EXCEPTION 'waktu ke-13 diterima';
    EXCEPTION WHEN SQLSTATE 'KP001' THEN NULL;
    END;
    FOR i IN (SELECT count(*)::int + 1 FROM plan_places WHERE plan_id = v_plan)..12 LOOP
        INSERT INTO plan_places (plan_id, name, created_by) VALUES (v_plan, 'Tempat ' || i, current_setting('uji.a')::uuid);
    END LOOP;
    BEGIN
        INSERT INTO plan_places (plan_id, name, created_by) VALUES (v_plan, 'Tempat 13', current_setting('uji.a')::uuid);
        RAISE EXCEPTION 'tempat ke-13 diterima';
    EXCEPTION WHEN SQLSTATE 'KP001' THEN NULL;
    END;
    RAISE NOTICE 'LULUS: waktu dan tempat ke-13 ditolak';
END
$$;
RESET ROLE;
-- Isi sampai 50 peserta (A ditambah 49 akun uji), lalu C mencoba bergabung.
INSERT INTO users (name, email) SELECT 'Peserta ' || i, 'rls-peserta-' || i || '@example.test' FROM generate_series(1, 49) i;
INSERT INTO plan_participants (plan_id, user_id)
SELECT :'plan', id FROM users WHERE email LIKE 'rls-peserta-%@example.test';
SET LOCAL ROLE kumpul_app;
SELECT set_config('app.user_id', current_setting('uji.c'), true) \gset
DO $$
BEGIN
    IF public.plan_join(current_setting('uji.plan')::uuid) <> 'full' THEN
        RAISE EXCEPTION 'peserta ke-51 diterima';
    END IF;
    RAISE NOTICE 'LULUS: peserta ke-51 ditolak';
END
$$;

\echo '== 23. Menghapus rencana yang sudah ditetapkan, dan menghapus akun pemilik rencana'
SELECT set_config('app.user_id', current_setting('uji.a'), true) \gset
DO $$
DECLARE
    n int;
BEGIN
    UPDATE plans SET status = 'final', final_slot_id = current_setting('uji.slot1')::uuid,
                     final_place_id = current_setting('uji.place1')::uuid WHERE id = current_setting('uji.plan')::uuid;
    DELETE FROM plans WHERE id = current_setting('uji.plan')::uuid;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN RAISE EXCEPTION 'rencana yang sudah ditetapkan tidak bisa dihapus'; END IF;
    UPDATE plans SET status = 'final', final_slot_id = current_setting('uji.slot_other')::uuid,
                     final_place_id = current_setting('uji.place_other')::uuid
        WHERE id = current_setting('uji.plan2')::uuid;
    DELETE FROM users WHERE id = current_setting('uji.a')::uuid;
    RAISE NOTICE 'LULUS: rencana final terhapus, akun pemilik rencana final terhapus';
END
$$;
RESET ROLE;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM plans WHERE id IN (current_setting('uji.plan')::uuid, current_setting('uji.plan2')::uuid))
       OR EXISTS (SELECT 1 FROM search_documents WHERE kind = 'plan'
                  AND ref_id IN (current_setting('uji.plan')::uuid, current_setting('uji.plan2')::uuid))
       OR EXISTS (SELECT 1 FROM plan_slots WHERE plan_id = current_setting('uji.plan')::uuid) THEN
        RAISE EXCEPTION 'sisa rencana atau dokumen pencarian tertinggal';
    END IF;
    RAISE NOTICE 'LULUS: tidak ada sisa rencana atau dokumen pencarian';
END
$$;

\echo '== 24. Kontrol negatif: tanpa RLS di plans, C bisa membaca rencana orang lain'
INSERT INTO plans (owner_id, title) VALUES (:'b', 'Rencana B untuk kontrol') RETURNING id AS plan_b \gset
SELECT set_config('uji.plan_b', :'plan_b', true) \gset
ALTER TABLE plans DISABLE ROW LEVEL SECURITY;
SET LOCAL ROLE kumpul_app;
SELECT set_config('app.user_id', current_setting('uji.c'), true) \gset
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM plans WHERE id = current_setting('uji.plan_b')::uuid) THEN
        RAISE EXCEPTION 'kontrol negatif gagal: tanpa RLS pun rencana B tidak terlihat';
    END IF;
    RAISE NOTICE 'LULUS: tanpa RLS rencana B terlihat oleh C, jadi kebijakan RLS-lah yang memblokir';
END
$$;
RESET ROLE;
ALTER TABLE plans ENABLE ROW LEVEL SECURITY;
