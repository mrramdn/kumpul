-- Bagian dari tests/rls.sql: kuota AI hanya bisa diubah lewat fungsi, dengan identitas pengguna.

\echo '== 12. Kuota AI'
SELECT set_config('app.user_id', '', true) \gset
DO $$
BEGIN
    BEGIN
        PERFORM public.ai_consume(10, 300);
        RAISE EXCEPTION 'ai_consume tanpa identitas seharusnya ditolak';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    RAISE NOTICE 'LULUS: kuota tidak bisa dipakai tanpa identitas';
END
$$;
SELECT set_config('app.user_id', current_setting('uji.a'), true) \gset
DO $$
DECLARE r text;
BEGIN
    IF public.ai_consume(2, 300) <> 'ok' OR public.ai_consume(2, 300) <> 'ok' THEN
        RAISE EXCEPTION 'dua pemakaian pertama seharusnya ok';
    END IF;
    r := public.ai_consume(2, 300);
    IF r <> 'user_limit' THEN RAISE EXCEPTION 'pemakaian ketiga seharusnya user_limit, hasil %', r; END IF;
    PERFORM public.ai_refund();
    IF public.ai_consume(2, 300) <> 'ok' THEN RAISE EXCEPTION 'setelah refund kuota seharusnya tersedia lagi'; END IF;
    -- Refund per hari: hari lain di luar hari ini dan kemarin diabaikan; hari ini mengembalikan satu.
    PERFORM public.ai_refund(public.ai_today() - 5);
    IF public.ai_consume(2, 300) <> 'user_limit' THEN RAISE EXCEPTION 'refund untuk hari lain seharusnya diabaikan'; END IF;
    PERFORM public.ai_refund(public.ai_today());
    IF public.ai_consume(2, 300) <> 'ok' THEN RAISE EXCEPTION 'refund untuk hari ini seharusnya mengembalikan kuota'; END IF;
    r := public.ai_consume(100, 2);
    IF r <> 'global_limit' THEN RAISE EXCEPTION 'batas total seharusnya global_limit, hasil %', r; END IF;
    BEGIN
        UPDATE ai_usage SET requests = 0;
        RAISE EXCEPTION 'kumpul_app bisa mengubah ai_usage langsung';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        INSERT INTO ai_usage (user_id, day, requests) VALUES (current_setting('uji.b')::uuid, current_date, 0);
        RAISE EXCEPTION 'kumpul_app bisa menulis ai_usage langsung';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM 1 FROM ai_token_usage;
        RAISE EXCEPTION 'kumpul_app bisa membaca ai_token_usage';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    RAISE NOTICE 'LULUS: batas per akun, batas total, refund, dan larangan tulis langsung';
END
$$;
SELECT set_config('app.user_id', current_setting('uji.b'), true) \gset
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM ai_usage WHERE user_id = current_setting('uji.a')::uuid) THEN
        RAISE EXCEPTION 'B bisa melihat pemakaian kuota A';
    END IF;
    RAISE NOTICE 'LULUS: B tidak melihat pemakaian kuota A';
END
$$;

\echo '== 13. Hak seminimal kumpul_app'
RESET ROLE;
SET LOCAL ROLE kumpul_app;
DO $$
BEGIN
    BEGIN
        UPDATE events SET owner_id = owner_id;
        RAISE EXCEPTION 'kumpul_app bisa memindahkan pemilik acara';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        CREATE TEMP TABLE sessions (token_hash text);
        RAISE EXCEPTION 'kumpul_app bisa membuat tabel sementara';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    PERFORM 1 FROM events FOR UPDATE;
    RAISE NOTICE 'LULUS: pemilik acara tidak bisa diubah, tabel sementara ditolak, penguncian acara tetap bisa';
END
$$;
RESET ROLE;
