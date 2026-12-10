-- Uji Row Level Security langsung di PostgreSQL.
--   docker compose --profile test run --rm uji-db
-- Berjalan sebagai pemilik database di dalam satu transaksi yang selalu di-rollback, jadi tidak
-- meninggalkan data. Setiap pemeriksaan yang gagal menghentikan skrip dengan RAISE EXCEPTION.
-- Hanya untuk lingkungan lokal dan CI, tidak untuk produksi (kontrol negatif mengunci tabel notes).
\set ON_ERROR_STOP on
\pset footer off
SET client_min_messages = notice;

BEGIN;

\echo '== 1. Role aplikasi'
SELECT rolname, rolsuper, rolbypassrls, rolcanlogin FROM pg_roles WHERE rolname IN ('kumpul_app', 'kumpul_worker') ORDER BY 1;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('kumpul_app', 'kumpul_worker') AND (rolsuper OR rolbypassrls)) THEN
        RAISE EXCEPTION 'role aplikasi tidak boleh superuser atau BYPASSRLS';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner WHERE r.rolname IN ('kumpul_app', 'kumpul_worker')) THEN
        RAISE EXCEPTION 'role aplikasi tidak boleh memiliki tabel';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_class WHERE relname = 'notes' AND relnamespace = 'public'::regnamespace AND NOT relrowsecurity) THEN
        RAISE EXCEPTION 'RLS belum aktif di notes';
    END IF;
END
$$;

\echo '== 2. Kebijakan RLS pada notes'
SELECT policyname, cmd, roles, qual, with_check FROM pg_policies WHERE tablename = 'notes';

-- Dua akun uji dan satu catatan pribadi per akun.
INSERT INTO users (name, email) VALUES ('Akun A RLS', 'rls-a@example.test') RETURNING id AS a \gset
INSERT INTO users (name, email) VALUES ('Akun B RLS', 'rls-b@example.test') RETURNING id AS b \gset
INSERT INTO notes (owner_id, title, body) VALUES (:'a', 'Catatan A', 'kode-rahasia-A') RETURNING id AS note_a \gset
INSERT INTO notes (owner_id, title, body) VALUES (:'b', 'Catatan B', 'kode-rahasia-B') RETURNING id AS note_b \gset
SELECT set_config('uji.a', :'a', true), set_config('uji.b', :'b', true), set_config('uji.note_a', :'note_a', true) \gset

SET LOCAL ROLE kumpul_app;

\echo '== 3. A membaca dan mengubah catatannya sendiri'
SELECT set_config('app.user_id', current_setting('uji.a'), true) \gset
SELECT current_user, title, body FROM notes;
DO $$
DECLARE n int;
BEGIN
    SELECT count(*) INTO n FROM notes;
    IF n <> 1 THEN RAISE EXCEPTION 'A seharusnya melihat 1 catatan, melihat %', n; END IF;
    UPDATE notes SET body = 'diubah oleh A' WHERE id = current_setting('uji.note_a')::uuid;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN RAISE EXCEPTION 'A seharusnya bisa mengubah catatannya'; END IF;
    RAISE NOTICE 'LULUS: A melihat 1 catatan (miliknya) dan bisa mengubahnya';
END
$$;

\echo '== 4. B tidak bisa membaca atau mengubah catatan A'
SELECT set_config('app.user_id', current_setting('uji.b'), true) \gset
SELECT current_user, title, body FROM notes;
DO $$
DECLARE n int;
BEGIN
    SELECT count(*) INTO n FROM notes WHERE id = current_setting('uji.note_a')::uuid;
    IF n <> 0 THEN RAISE EXCEPTION 'B bisa membaca catatan A'; END IF;
    UPDATE notes SET body = 'diubah oleh B' WHERE id = current_setting('uji.note_a')::uuid;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN RAISE EXCEPTION 'B bisa mengubah catatan A'; END IF;
    DELETE FROM notes WHERE id = current_setting('uji.note_a')::uuid;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 0 THEN RAISE EXCEPTION 'B bisa menghapus catatan A'; END IF;
    BEGIN
        INSERT INTO notes (owner_id, title) VALUES (current_setting('uji.a')::uuid, 'Disusupkan B');
        RAISE EXCEPTION 'B bisa membuat catatan atas nama A';
    EXCEPTION WHEN insufficient_privilege THEN
        RAISE NOTICE 'LULUS: insert atas nama A ditolak (%)', SQLERRM;
    END;
    BEGIN
        UPDATE notes SET owner_id = current_setting('uji.a')::uuid;
        RAISE EXCEPTION 'B bisa memindahkan catatannya ke A';
    EXCEPTION WHEN insufficient_privilege THEN
        RAISE NOTICE 'LULUS: memindahkan kepemilikan ditolak';
    END;
    RAISE NOTICE 'LULUS: B tidak melihat, tidak bisa mengubah, dan tidak bisa menghapus catatan A';
END
$$;

\echo '== 5. Tanpa identitas: tidak ada baris'
SELECT set_config('app.user_id', '', true) \gset
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM notes) THEN RAISE EXCEPTION 'tanpa identitas masih melihat catatan'; END IF;
    RAISE NOTICE 'LULUS: tanpa identitas tidak ada catatan yang terlihat';
END
$$;

\echo '== 6. Hak kolom: kumpul_app tidak bisa menjadikan akun admin'
DO $$
BEGIN
    BEGIN
        UPDATE users SET is_admin = true;
        RAISE EXCEPTION 'kumpul_app bisa mengubah is_admin';
    EXCEPTION WHEN insufficient_privilege THEN
        RAISE NOTICE 'LULUS: UPDATE users ditolak';
    END;
END
$$;

\echo '== 7. Catatan A tetap utuh'
RESET ROLE;
SELECT title, body FROM notes WHERE id = :'note_a';

\echo '== 8. Kontrol negatif: tanpa RLS, B bisa membaca catatan A'
ALTER TABLE notes DISABLE ROW LEVEL SECURITY;
SET LOCAL ROLE kumpul_app;
SELECT set_config('app.user_id', current_setting('uji.b'), true) \gset
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM notes WHERE id = current_setting('uji.note_a')::uuid) THEN
        RAISE EXCEPTION 'kontrol negatif gagal: tanpa RLS pun catatan A tidak terlihat';
    END IF;
    RAISE NOTICE 'LULUS: tanpa RLS catatan A terlihat oleh B, jadi kebijakan RLS-lah yang memblokir';
END
$$;
RESET ROLE;
ALTER TABLE notes ENABLE ROW LEVEL SECURITY;

-- (bagian pencarian dan kuota ditambahkan oleh migrasi berikutnya)
\ir rls_search.sql
-- Rencana: matriks hak yang sama dengan uji API, ditambah kontrol negatif di tabel plans.
\ir rls_plans.sql
-- Daftar tunggu, tiket, dan kehadiran: hak kolom dan constraint (tabelnya tanpa RLS).
\ir rls_attendance.sql

ROLLBACK;
\echo '== Semua pemeriksaan RLS lulus'
