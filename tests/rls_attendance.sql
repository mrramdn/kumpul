-- Bagian dari tests/rls.sql (dipanggil dengan \ir): daftar tunggu, tiket, dan kehadiran.
-- Tabel ini tidak memakai RLS (seperti registrations, dijaga kode aplikasi); yang diuji di sini adalah apa
-- yang database sendiri menjamin: kode tiket acak yang unik, hak kolom kumpul_app, dan constraint antrean.
-- Berjalan di dalam transaksi rls.sql (selalu di-rollback). Memakai dua akun sendiri: akun a dan b dari bagian
-- sebelumnya mungkin sudah dihapus oleh pemeriksaan penghapusan akun.

\echo '== 25. Tiket: acak, unik, berformat tetap; kumpul_app hanya boleh mengubah waktu hadir'
RESET ROLE;
INSERT INTO users (name, email) VALUES ('Akun D RLS', 'rls-d@example.test') RETURNING id AS d \gset
INSERT INTO users (name, email) VALUES ('Akun E RLS', 'rls-e@example.test') RETURNING id AS e \gset
SELECT set_config('uji.d', :'d', true), set_config('uji.e', :'e', true) \gset
INSERT INTO events (owner_id, title, host, location, starts_at, ends_at, capacity)
VALUES (:'d', 'Acara tiket RLS', 'Penguji', 'Lab', now() + interval '1 day', now() + interval '2 days', 1)
RETURNING id AS ev \gset
INSERT INTO registrations (event_id, user_id) VALUES (:'ev', :'d');
INSERT INTO event_waitlist (event_id, user_id) VALUES (:'ev', :'e');
SELECT set_config('uji.ev', :'ev', true) \gset
DO $$
DECLARE
    v_ticket text;
BEGIN
    SELECT ticket INTO v_ticket FROM registrations WHERE event_id = current_setting('uji.ev')::uuid;
    IF v_ticket !~ '^[0-9a-f]{32}$' THEN
        RAISE EXCEPTION 'kode tiket harus 32 karakter heksadesimal, dapat %', v_ticket;
    END IF;
    -- Dua pendaftaran tanpa kode eksplisit tidak boleh mendapat kode yang sama.
    INSERT INTO registrations (event_id, user_id) VALUES (current_setting('uji.ev')::uuid, current_setting('uji.e')::uuid);
    IF (SELECT count(DISTINCT ticket) FROM registrations WHERE event_id = current_setting('uji.ev')::uuid) <> 2 THEN
        RAISE EXCEPTION 'kode tiket harus unik per pendaftaran';
    END IF;
    BEGIN
        UPDATE registrations SET ticket = v_ticket WHERE user_id = current_setting('uji.e')::uuid
            AND event_id = current_setting('uji.ev')::uuid;
        RAISE EXCEPTION 'kode tiket ganda seharusnya ditolak';
    EXCEPTION WHEN unique_violation THEN
        NULL;
    END;
    BEGIN
        UPDATE registrations SET ticket = 'pendek' WHERE user_id = current_setting('uji.e')::uuid
            AND event_id = current_setting('uji.ev')::uuid;
        RAISE EXCEPTION 'format kode tiket seharusnya ditolak';
    EXCEPTION WHEN check_violation THEN
        NULL;
    END;
    DELETE FROM registrations WHERE user_id = current_setting('uji.e')::uuid AND event_id = current_setting('uji.ev')::uuid;
    RAISE NOTICE 'LULUS: kode tiket 32 heksadesimal, unik, dan formatnya dijaga constraint';
END
$$;
SET LOCAL ROLE kumpul_app;
SELECT set_config('app.user_id', current_setting('uji.d'), true) \gset
DO $$
DECLARE
    n int;
BEGIN
    UPDATE registrations SET checked_in_at = now() WHERE event_id = current_setting('uji.ev')::uuid;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN RAISE EXCEPTION 'kumpul_app seharusnya bisa mencatat waktu hadir'; END IF;
    FOREACH n IN ARRAY ARRAY[1, 2, 3] LOOP
        BEGIN
            IF n = 1 THEN UPDATE registrations SET ticket = repeat('a', 32); END IF;
            IF n = 2 THEN UPDATE registrations SET user_id = current_setting('uji.e')::uuid; END IF;
            IF n = 3 THEN UPDATE registrations SET event_id = event_id; END IF;
            RAISE EXCEPTION 'kumpul_app seharusnya tidak bisa mengubah kolom lain di registrations (%)', n;
        EXCEPTION WHEN insufficient_privilege THEN
            NULL;
        END;
    END LOOP;
    BEGIN
        UPDATE event_waitlist SET user_id = current_setting('uji.d')::uuid;
        RAISE EXCEPTION 'kumpul_app seharusnya tidak punya UPDATE di event_waitlist';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;
    RAISE NOTICE 'LULUS: kumpul_app hanya bisa mengubah checked_in_at; antrean tidak bisa diubah, hanya dimasuki dan dikeluarkan';
END
$$;

\echo '== 26. Antrean: satu baris per akun per acara, ikut terhapus bersama acara'
RESET ROLE;
DO $$
BEGIN
    BEGIN
        INSERT INTO event_waitlist (event_id, user_id)
        VALUES (current_setting('uji.ev')::uuid, current_setting('uji.e')::uuid);
        RAISE EXCEPTION 'antrean ganda seharusnya ditolak';
    EXCEPTION WHEN unique_violation THEN
        NULL;
    END;
    DELETE FROM events WHERE id = current_setting('uji.ev')::uuid;
    IF EXISTS (SELECT 1 FROM event_waitlist WHERE event_id = current_setting('uji.ev')::uuid)
       OR EXISTS (SELECT 1 FROM registrations WHERE event_id = current_setting('uji.ev')::uuid) THEN
        RAISE EXCEPTION 'antrean dan pendaftaran harus ikut terhapus bersama acara';
    END IF;
    RAISE NOTICE 'LULUS: antrean unik per akun dan ikut terhapus bersama acara';
END
$$;
