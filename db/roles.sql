-- Dijalankan service migrate setiap start, sebagai pemilik database.
-- kumpul_app: dipakai aplikasi web. kumpul_worker: dipakai pengindeks embedding.
-- Keduanya bukan superuser, tidak bisa melewati RLS, dan tidak memiliki tabel apa pun.
-- Password dibaca dari environment dan tidak pernah ditulis ke log server.
\set ON_ERROR_STOP on
\getenv app_password APP_DB_PASSWORD
\getenv worker_password WORKER_DB_PASSWORD

BEGIN;
SET LOCAL log_statement = 'none';
SET LOCAL log_min_error_statement = 'panic';
SET LOCAL log_min_duration_statement = -1;

SELECT format('CREATE ROLE %I NOLOGIN', name)
FROM (VALUES ('kumpul_app'), ('kumpul_worker')) AS r (name)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r.name)
\gexec

SELECT format(
    'ALTER ROLE %I LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION INHERIT CONNECTION LIMIT %s PASSWORD %L',
    name, conn_limit, password)
FROM (VALUES ('kumpul_app', 20, :'app_password'), ('kumpul_worker', 4, :'worker_password')) AS r (name, conn_limit, password)
\gexec

SELECT format('GRANT CONNECT ON DATABASE %I TO kumpul_app, kumpul_worker', current_database())
\gexec

-- Hak database (bukan objek skema) tidak ikut dalam pg_dump tanpa --create, jadi database hasil restore
-- mendapatkannya kembali dari createdb. Karena itu dicabut lagi setiap kali migrate berjalan, bukan sekali di migrasi:
-- tanpa TEMPORARY, kumpul_app tidak bisa membuat tabel sementara yang menutupi tabel asli di koneksi pool.
SELECT format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC', current_database())
\gexec
COMMIT;
