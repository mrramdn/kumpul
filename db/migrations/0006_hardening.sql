-- Pengerasan hak akses setelah review: hak seminimal yang dipakai aplikasi.

-- Role aplikasi tidak perlu tabel sementara. Tanpa hak ini, tabel sementara tidak bisa menutupi tabel asli
-- di koneksi pool yang dipakai ulang.
DO $$
BEGIN
    EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC', current_database());
END
$$;

-- Aplikasi hanya mengubah kolom isi acara; pemilik acara tidak pernah dipindahkan lewat aplikasi.
REVOKE UPDATE ON public.events FROM kumpul_app;
GRANT UPDATE (title, host, description, location, starts_at, ends_at, capacity, updated_at)
    ON public.events TO kumpul_app;

-- Dokumen pencarian acara ikut pemiliknya bila pemilik acara diubah (misalnya oleh admin lewat SQL).
DROP TRIGGER search_index_event_write ON public.events;
CREATE TRIGGER search_index_event_write
    AFTER INSERT OR UPDATE OF title, host, description, location, owner_id ON public.events
    FOR EACH ROW EXECUTE FUNCTION public.search_index_event();
