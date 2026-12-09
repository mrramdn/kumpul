-- Kuota dan pemakaian fitur AI. Fitur ini hanya untuk demo, jadi dibatasi: sekian pertanyaan per akun per
-- hari dan sekian pertanyaan total per hari (hari dihitung dalam WIB). Batasnya dikirim aplikasi dari
-- environment (AI_DAILY_USER_LIMIT, AI_DAILY_GLOBAL_LIMIT). Aplikasi tidak bisa menulis tabel ini langsung;
-- semua perubahan lewat fungsi di bawah, yang memakai identitas transaksi (app_user_id()).

-- Tanpa foreign key ke users: menghapus akun lalu membuat akun baru tidak mengembalikan kuota hari itu.
CREATE TABLE public.ai_usage (
    user_id  UUID NOT NULL,
    day      DATE NOT NULL,
    requests INT  NOT NULL DEFAULT 0 CHECK (requests >= 0),
    PRIMARY KEY (user_id, day)
);
CREATE INDEX ai_usage_day ON public.ai_usage (day);

-- Jumlah token per hari, untuk menghitung biaya. Tidak terhubung ke akun mana pun.
CREATE TABLE public.ai_token_usage (
    day           DATE   NOT NULL,
    kind          TEXT   NOT NULL CHECK (kind IN ('ask', 'draft')),
    model         TEXT   NOT NULL,
    calls         INT    NOT NULL DEFAULT 0,
    input_tokens  BIGINT NOT NULL DEFAULT 0,
    output_tokens BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (day, kind, model)
);

ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage FORCE ROW LEVEL SECURITY;
CREATE POLICY ai_usage_own ON public.ai_usage
    FOR SELECT TO kumpul_app
    USING (user_id = (SELECT public.app_user_id()));
GRANT SELECT ON public.ai_usage TO kumpul_app;

-- Tanpa kebijakan dan tanpa hak: hanya bisa diisi lewat ai_record().
ALTER TABLE public.ai_token_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_token_usage FORCE ROW LEVEL SECURITY;

CREATE FUNCTION public.ai_today() RETURNS date
    LANGUAGE sql STABLE
    AS $$ SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date $$;

-- Memakai satu kuota. Hasil: 'ok', 'user_limit', atau 'global_limit'.
CREATE FUNCTION public.ai_consume(user_limit int, global_limit int) RETURNS text
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
    AS $$
DECLARE
    v_user uuid := public.app_user_id();
    v_day date := public.ai_today();
    v_mine int;
    v_all int;
BEGIN
    IF v_user IS NULL THEN
        RAISE EXCEPTION 'ai_consume butuh identitas pengguna' USING ERRCODE = '42501';
    END IF;
    -- Satu per satu, supaya dua permintaan bersamaan tidak sama-sama lolos di batas terakhir.
    PERFORM pg_advisory_xact_lock(hashtext('kumpul.ai_usage'));
    SELECT coalesce(sum(requests), 0), coalesce(sum(requests) FILTER (WHERE user_id = v_user), 0)
        INTO v_all, v_mine
        FROM public.ai_usage WHERE day = v_day;
    IF v_mine >= user_limit THEN
        RETURN 'user_limit';
    END IF;
    IF v_all >= global_limit THEN
        RETURN 'global_limit';
    END IF;
    INSERT INTO public.ai_usage AS u (user_id, day, requests) VALUES (v_user, v_day, 1)
        ON CONFLICT (user_id, day) DO UPDATE SET requests = u.requests + 1;
    DELETE FROM public.ai_usage WHERE day < v_day - 90;
    RETURN 'ok';
END
$$;

-- Mengembalikan satu kuota (misalnya tidak ada data yang cocok, atau panggilan gagal sebelum ada jawaban).
CREATE FUNCTION public.ai_refund() RETURNS void
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
    AS $$
BEGIN
    IF public.app_user_id() IS NULL THEN
        RAISE EXCEPTION 'ai_refund butuh identitas pengguna' USING ERRCODE = '42501';
    END IF;
    UPDATE public.ai_usage SET requests = greatest(requests - 1, 0)
        WHERE user_id = public.app_user_id() AND day = public.ai_today();
END
$$;

-- Mencatat token satu panggilan model.
CREATE FUNCTION public.ai_record(p_kind text, p_model text, p_input bigint, p_output bigint) RETURNS void
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
    AS $$
BEGIN
    IF public.app_user_id() IS NULL THEN
        RAISE EXCEPTION 'ai_record butuh identitas pengguna' USING ERRCODE = '42501';
    END IF;
    INSERT INTO public.ai_token_usage AS t (day, kind, model, calls, input_tokens, output_tokens)
        VALUES (public.ai_today(), p_kind, left(p_model, 80), 1, greatest(p_input, 0), greatest(p_output, 0))
        ON CONFLICT (day, kind, model) DO UPDATE
        SET calls = t.calls + 1,
            input_tokens = t.input_tokens + EXCLUDED.input_tokens,
            output_tokens = t.output_tokens + EXCLUDED.output_tokens;
END
$$;

REVOKE ALL ON FUNCTION public.ai_consume(int, int), public.ai_refund(), public.ai_record(text, text, bigint, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ai_consume(int, int), public.ai_refund(), public.ai_record(text, text, bigint, bigint),
    public.ai_today() TO kumpul_app;
