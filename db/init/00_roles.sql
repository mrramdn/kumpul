-- Role aplikasi dibuat tanpa login di sini. Password dan hak login diberikan oleh service migrate
-- (db/roles.sql). File ini perlu supaya dump yang berisi GRANT dan CREATE POLICY untuk role ini
-- bisa dipulihkan ke volume baru.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kumpul_app') THEN
        CREATE ROLE kumpul_app NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kumpul_worker') THEN
        CREATE ROLE kumpul_worker NOLOGIN;
    END IF;
END
$$;
