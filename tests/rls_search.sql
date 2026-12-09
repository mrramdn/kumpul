-- Bagian dari tests/rls.sql (dipanggil dengan \ir): isolasi di indeks pencarian dan hak role pengindeks.
-- Berjalan di dalam transaksi rls.sql; variabel a, b, note_a dari sana.

\echo '== 9. Indeks pencarian: catatan A tidak pernah muncul untuk B'
RESET ROLE;
-- Beri catatan A dan B vektor yang sama persis, supaya pencarian vektor B pasti "dekat" dengan catatan A.
UPDATE search_documents
SET embedding = array_fill(0.05::real, ARRAY[384])::vector, embedding_model = 'uji'
WHERE kind = 'note' AND ref_id IN (:'note_a', :'note_b');
SET LOCAL ROLE kumpul_app;
SELECT set_config('app.user_id', current_setting('uji.b'), true) \gset
SET LOCAL enable_seqscan = off;
SET LOCAL hnsw.iterative_scan = strict_order;
DO $$
DECLARE n int;
BEGIN
    SELECT count(*) INTO n FROM (
        SELECT id FROM search_documents
        WHERE embedding IS NOT NULL AND embedding_model = 'uji'
        ORDER BY embedding <=> array_fill(0.05::real, ARRAY[384])::vector
        LIMIT 10) s
    JOIN search_documents d USING (id)
    WHERE d.ref_id = current_setting('uji.note_a')::uuid;
    IF n <> 0 THEN RAISE EXCEPTION 'pencarian vektor B menemukan catatan A'; END IF;
    SELECT count(*) INTO n FROM search_documents
    WHERE tsv @@ to_tsquery('indonesian', 'rahasia') AND ref_id = current_setting('uji.note_a')::uuid;
    IF n <> 0 THEN RAISE EXCEPTION 'pencarian kata kunci B menemukan catatan A'; END IF;
    SELECT count(*) INTO n FROM search_documents WHERE kind = 'note';
    IF n <> 1 THEN RAISE EXCEPTION 'B seharusnya hanya melihat 1 catatannya sendiri di indeks, melihat %', n; END IF;
    RAISE NOTICE 'LULUS: indeks pencarian hanya memberi B dokumen publik dan catatannya sendiri';
END
$$;
\echo 'Rencana eksekusi pencarian vektor sebagai kumpul_app (dicatat, tidak dinilai):'
EXPLAIN (COSTS OFF)
SELECT id FROM search_documents
ORDER BY embedding <=> (SELECT embedding FROM search_documents WHERE embedding_model = 'uji' LIMIT 1)
LIMIT 10;
RESET enable_seqscan;

\echo '== 10. Tanpa identitas: indeks hanya berisi dokumen publik'
SELECT set_config('app.user_id', '', true) \gset
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM search_documents WHERE visibility <> 'public') THEN
        RAISE EXCEPTION 'tamu melihat dokumen pribadi di indeks';
    END IF;
    RAISE NOTICE 'LULUS: tamu hanya melihat dokumen publik';
END
$$;

\echo '== 11. Role pengindeks (kumpul_worker): hanya kolom yang dibutuhkan'
RESET ROLE;
SELECT set_config('uji.doc_a', id::text, true) FROM search_documents WHERE kind = 'note' AND ref_id = :'note_a' \gset
SET LOCAL ROLE kumpul_worker;
DO $$
DECLARE n int;
BEGIN
    PERFORM id, title, body, content_hash FROM search_documents WHERE embedding IS NULL LIMIT 1;
    UPDATE search_documents SET embedding = embedding, embedding_model = embedding_model, embedded_at = now()
    WHERE id = current_setting('uji.doc_a')::uuid;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN RAISE EXCEPTION 'pengindeks seharusnya bisa menulis embedding'; END IF;
    BEGIN
        PERFORM owner_id FROM search_documents LIMIT 1;
        RAISE EXCEPTION 'pengindeks bisa membaca owner_id';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM 1 FROM notes LIMIT 1;
        RAISE EXCEPTION 'pengindeks bisa membaca tabel notes';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        UPDATE search_documents SET title = 'x';
        RAISE EXCEPTION 'pengindeks bisa mengubah judul';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM 1 FROM users LIMIT 1;
        RAISE EXCEPTION 'pengindeks bisa membaca users';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    RAISE NOTICE 'LULUS: pengindeks hanya membaca teks dan menulis kolom embedding';
END
$$;
RESET ROLE;
SET LOCAL ROLE kumpul_app;

\ir rls_ai.sql
