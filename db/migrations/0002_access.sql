-- Hak akses untuk role aplikasi. Web tidak lagi terhubung sebagai pemilik database (superuser),
-- melainkan sebagai kumpul_app dengan hak seperlunya.

-- Identitas pengguna untuk Row Level Security. Aplikasi mengisinya di awal setiap transaksi dengan
-- set_config('app.user_id', <id>, true); kosong berarti tidak ada pengguna (tidak ada baris pribadi).
CREATE OR REPLACE FUNCTION public.app_user_id() RETURNS uuid
    LANGUAGE sql STABLE
    AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO kumpul_app, kumpul_worker;
GRANT EXECUTE ON FUNCTION public.app_user_id() TO kumpul_app, kumpul_worker;

-- users: is_admin hanya bisa diubah lewat SQL oleh pemilik database.
GRANT SELECT, DELETE ON public.users TO kumpul_app;
GRANT INSERT (name, email, password_hash) ON public.users TO kumpul_app;

GRANT SELECT, INSERT, DELETE ON public.sessions TO kumpul_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.events TO kumpul_app;
GRANT SELECT, INSERT, DELETE ON public.registrations TO kumpul_app;
