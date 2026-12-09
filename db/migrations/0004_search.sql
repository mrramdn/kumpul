-- Indeks pencarian: satu baris per acara atau catatan, dengan teks, tsvector untuk pencarian kata kunci,
-- dan embedding pgvector (384 dimensi) untuk pencarian makna. Baris dijaga oleh trigger, jadi tidak ada
-- jalur tulis di aplikasi yang bisa lupa memperbarui indeks. Embedding diisi oleh service embed.
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE public.search_documents (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    kind            TEXT        NOT NULL CHECK (kind IN ('event', 'note', 'plan')),
    ref_id          UUID        NOT NULL,
    owner_id        UUID        NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
    -- public: siapa pun boleh melihat (acara). private: hanya pemilik (catatan).
    -- members: hanya peserta rencana (dipakai rilis berikutnya).
    visibility      TEXT        NOT NULL CHECK (visibility IN ('public', 'private', 'members')),
    title           TEXT        NOT NULL,
    body            TEXT        NOT NULL,
    content_hash    TEXT        NOT NULL,
    tsv             TSVECTOR    GENERATED ALWAYS AS (
                        setweight(to_tsvector('indonesian'::regconfig, title), 'A')
                        || setweight(to_tsvector('indonesian'::regconfig, body), 'B')) STORED,
    embedding       vector(384),
    embedding_model TEXT,
    embedded_at     TIMESTAMPTZ,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT search_documents_ref UNIQUE (kind, ref_id),
    CONSTRAINT search_documents_kind_visibility CHECK (
        (kind, visibility) IN (('event', 'public'), ('note', 'private'), ('plan', 'members')))
);

CREATE INDEX search_documents_tsv_gin ON public.search_documents USING gin (tsv);
CREATE INDEX search_documents_embedding_hnsw ON public.search_documents USING hnsw (embedding vector_cosine_ops);
CREATE INDEX search_documents_pending ON public.search_documents (updated_at) WHERE embedding IS NULL;
CREATE INDEX search_documents_owner ON public.search_documents (owner_id);

ALTER TABLE public.search_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.search_documents FORCE ROW LEVEL SECURITY;

-- Web hanya membaca. Acara terlihat oleh semua; catatan hanya oleh pemiliknya. Kebijakan ini berlaku di
-- dalam pencarian kata kunci maupun pencarian vektor, jadi hasil pencarian B tidak pernah memuat catatan A.
CREATE POLICY search_read ON public.search_documents
    FOR SELECT TO kumpul_app
    USING (visibility = 'public' OR owner_id = (SELECT public.app_user_id()));
GRANT SELECT ON public.search_documents TO kumpul_app;

-- Pengindeks membaca teks dan hanya boleh menulis tiga kolom embedding. Tanpa akses ke tabel lain.
CREATE POLICY search_worker_read ON public.search_documents FOR SELECT TO kumpul_worker USING (true);
CREATE POLICY search_worker_write ON public.search_documents FOR UPDATE TO kumpul_worker USING (true) WITH CHECK (true);
GRANT SELECT (id, title, body, content_hash, embedding, embedding_model, embedded_at, updated_at),
      UPDATE (embedding, embedding_model, embedded_at)
    ON public.search_documents TO kumpul_worker;

-- Pencarian vektor dengan filter (RLS, jenis dokumen) melanjutkan pemindaian indeks HNSW sampai cukup
-- baris yang lolos filter, dengan urutan jarak yang tetap benar.
DO $$
BEGIN
    EXECUTE format('ALTER DATABASE %I SET hnsw.iterative_scan = %L', current_database(), 'strict_order');
END
$$;

-- Menyisipkan atau memperbarui satu dokumen. Embedding dikosongkan hanya bila teksnya berubah.
CREATE FUNCTION public.search_doc_upsert(p_kind text, p_ref uuid, p_owner uuid, p_visibility text, p_title text, p_body text)
    RETURNS void
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
    AS $$
DECLARE
    v_hash text := md5(p_title || E'\n' || p_body);
BEGIN
    -- Pemiliknya sedang dihapus (cascade): tidak perlu diindeks.
    IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_owner) THEN
        RETURN;
    END IF;
    INSERT INTO public.search_documents AS d (kind, ref_id, owner_id, visibility, title, body, content_hash)
    VALUES (p_kind, p_ref, p_owner, p_visibility, p_title, p_body, v_hash)
    ON CONFLICT (kind, ref_id) DO UPDATE
        SET owner_id = EXCLUDED.owner_id,
            visibility = EXCLUDED.visibility,
            title = EXCLUDED.title,
            body = EXCLUDED.body,
            content_hash = EXCLUDED.content_hash,
            updated_at = now(),
            embedding = CASE WHEN d.content_hash = EXCLUDED.content_hash THEN d.embedding END,
            embedding_model = CASE WHEN d.content_hash = EXCLUDED.content_hash THEN d.embedding_model END,
            embedded_at = CASE WHEN d.content_hash = EXCLUDED.content_hash THEN d.embedded_at END;
END
$$;
REVOKE ALL ON FUNCTION public.search_doc_upsert(text, uuid, uuid, text, text, text) FROM PUBLIC;

CREATE FUNCTION public.search_index_event() RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
    AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        DELETE FROM public.search_documents WHERE kind = 'event' AND ref_id = OLD.id;
        RETURN OLD;
    END IF;
    PERFORM public.search_doc_upsert('event', NEW.id, NEW.owner_id, 'public', NEW.title,
        concat_ws(E'\n', NEW.description, 'Penyelenggara: ' || NEW.host, 'Lokasi: ' || NEW.location));
    RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.search_index_event() FROM PUBLIC;

CREATE FUNCTION public.search_index_note() RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
    AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        DELETE FROM public.search_documents WHERE kind = 'note' AND ref_id = OLD.id;
        RETURN OLD;
    END IF;
    PERFORM public.search_doc_upsert('note', NEW.id, NEW.owner_id, 'private', NEW.title, NEW.body);
    RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.search_index_note() FROM PUBLIC;

-- Daftar kolom membuat trigger tidak berjalan saat foreign key mengubah kolom lain (misalnya event_id
-- menjadi NULL waktu acara dihapus).
CREATE TRIGGER search_index_event_write
    AFTER INSERT OR UPDATE OF title, host, description, location ON public.events
    FOR EACH ROW EXECUTE FUNCTION public.search_index_event();
CREATE TRIGGER search_index_event_delete
    AFTER DELETE ON public.events
    FOR EACH ROW EXECUTE FUNCTION public.search_index_event();
CREATE TRIGGER search_index_note_write
    AFTER INSERT OR UPDATE OF title, body ON public.notes
    FOR EACH ROW EXECUTE FUNCTION public.search_index_note();
CREATE TRIGGER search_index_note_delete
    AFTER DELETE ON public.notes
    FOR EACH ROW EXECUTE FUNCTION public.search_index_note();

-- Isi indeks dari data yang sudah ada.
DO $$
BEGIN
    PERFORM public.search_doc_upsert('event', e.id, e.owner_id, 'public', e.title,
        concat_ws(E'\n', e.description, 'Penyelenggara: ' || e.host, 'Lokasi: ' || e.location))
    FROM public.events e;
    PERFORM public.search_doc_upsert('note', n.id, n.owner_id, 'private', n.title, n.body)
    FROM public.notes n;
END
$$;
