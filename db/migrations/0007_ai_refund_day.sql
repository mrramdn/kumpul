-- Pengembalian kuota untuk hari saat kuota dipakai, bukan hari saat pengembalian terjadi: pertanyaan yang dimulai
-- pukul 23.59 WIB dan gagal setelah tengah malam mengembalikan kuota kemarin, bukan memakai kuota hari ini.
-- ai_refund() lama tetap ada untuk rilis sebelumnya.
CREATE FUNCTION public.ai_refund(p_day date) RETURNS void
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
    AS $$
BEGIN
    IF public.app_user_id() IS NULL THEN
        RAISE EXCEPTION 'ai_refund butuh identitas pengguna' USING ERRCODE = '42501';
    END IF;
    -- Hanya hari ini atau kemarin: tidak ada alasan sah untuk mengembalikan kuota hari lain.
    IF p_day IS NULL OR p_day NOT IN (public.ai_today(), public.ai_today() - 1) THEN
        RETURN;
    END IF;
    UPDATE public.ai_usage SET requests = greatest(requests - 1, 0)
        WHERE user_id = public.app_user_id() AND day = p_day;
END
$$;

REVOKE ALL ON FUNCTION public.ai_refund(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ai_refund(date) TO kumpul_app;
