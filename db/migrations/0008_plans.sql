-- Rencana: pemilik mengusulkan beberapa waktu dan tempat, lalu membagikan tautannya. Akun yang bergabung
-- lewat tautan menjawab setiap waktu (bisa, mungkin, tidak), memilih tempat, dan boleh mengusulkan tempat.
-- Semua baris hanya terlihat oleh peserta rencana; aturan itu ditegakkan Row Level Security, bukan kode.

CREATE TABLE public.plans (
    id             UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id       UUID         NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
    title          VARCHAR(120) NOT NULL CHECK (length(trim(title)) >= 3),
    description    TEXT         NOT NULL DEFAULT '' CHECK (length(description) <= 2000),
    status         TEXT         NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'final')),
    final_slot_id  UUID,
    final_place_id UUID,
    -- Acara yang diterbitkan dari rencana ini; kaitannya lepas kalau acara dihapus.
    event_id       UUID         REFERENCES public.events (id) ON DELETE SET NULL,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT plans_final_has_slot CHECK ((status = 'final') = (final_slot_id IS NOT NULL)),
    CONSTRAINT plans_open_has_no_place CHECK (status = 'final' OR final_place_id IS NULL)
);
CREATE INDEX plans_owner_idx ON public.plans (owner_id);
CREATE INDEX plans_event_idx ON public.plans (event_id) WHERE event_id IS NOT NULL;

CREATE TABLE public.plan_participants (
    plan_id   UUID        NOT NULL REFERENCES public.plans (id) ON DELETE CASCADE,
    user_id   UUID        NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (plan_id, user_id)
);
CREATE INDEX plan_participants_user_idx ON public.plan_participants (user_id);

-- Akun yang dikeluarkan pemilik. Mereka tidak bisa bergabung lagi lewat tautan.
CREATE TABLE public.plan_removed (
    plan_id UUID NOT NULL REFERENCES public.plans (id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
    PRIMARY KEY (plan_id, user_id)
);
CREATE INDEX plan_removed_user_idx ON public.plan_removed (user_id);

CREATE TABLE public.plan_slots (
    id        UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    plan_id   UUID        NOT NULL REFERENCES public.plans (id) ON DELETE CASCADE,
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at   TIMESTAMPTZ NOT NULL,
    CONSTRAINT plan_slots_ends_after_starts CHECK (ends_at > starts_at),
    CONSTRAINT plan_slots_unique_time UNIQUE (plan_id, starts_at, ends_at),
    CONSTRAINT plan_slots_id_plan UNIQUE (id, plan_id)
);

CREATE TABLE public.plan_places (
    id         UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    plan_id    UUID         NOT NULL REFERENCES public.plans (id) ON DELETE CASCADE,
    name       VARCHAR(120) NOT NULL CHECK (length(trim(name)) >= 2),
    detail     VARCHAR(240) NOT NULL DEFAULT '',
    created_by UUID         REFERENCES public.users (id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT plan_places_id_plan UNIQUE (id, plan_id)
);
CREATE INDEX plan_places_plan_idx ON public.plan_places (plan_id, created_at);
CREATE INDEX plan_places_created_by_idx ON public.plan_places (created_by) WHERE created_by IS NOT NULL;

-- Kunci asing gabungan: rencana hanya bisa ditetapkan pada waktu dan tempat miliknya sendiri.
ALTER TABLE public.plans
    ADD CONSTRAINT plans_final_slot_fk FOREIGN KEY (final_slot_id, id) REFERENCES public.plan_slots (id, plan_id),
    ADD CONSTRAINT plans_final_place_fk FOREIGN KEY (final_place_id, id) REFERENCES public.plan_places (id, plan_id)
        ON DELETE SET NULL (final_place_id);

-- Jawaban dan suara hanya bisa dibuat oleh peserta, untuk waktu dan tempat rencana yang sama. Keluar dari
-- rencana (atau dikeluarkan) menghapus jawaban dan suaranya.
CREATE TABLE public.plan_availability (
    slot_id    UUID        NOT NULL,
    plan_id    UUID        NOT NULL,
    user_id    UUID        NOT NULL,
    answer     TEXT        NOT NULL CHECK (answer IN ('yes', 'maybe', 'no')),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (slot_id, user_id),
    CONSTRAINT plan_availability_slot_fk FOREIGN KEY (slot_id, plan_id)
        REFERENCES public.plan_slots (id, plan_id) ON DELETE CASCADE,
    CONSTRAINT plan_availability_participant_fk FOREIGN KEY (plan_id, user_id)
        REFERENCES public.plan_participants (plan_id, user_id) ON DELETE CASCADE
);
CREATE INDEX plan_availability_participant_idx ON public.plan_availability (plan_id, user_id);

CREATE TABLE public.plan_place_votes (
    place_id   UUID        NOT NULL,
    plan_id    UUID        NOT NULL,
    user_id    UUID        NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (place_id, user_id),
    CONSTRAINT plan_place_votes_place_fk FOREIGN KEY (place_id, plan_id)
        REFERENCES public.plan_places (id, plan_id) ON DELETE CASCADE,
    CONSTRAINT plan_place_votes_participant_fk FOREIGN KEY (plan_id, user_id)
        REFERENCES public.plan_participants (plan_id, user_id) ON DELETE CASCADE
);
CREATE INDEX plan_place_votes_participant_idx ON public.plan_place_votes (plan_id, user_id);

-- Catatan pribadi boleh dikaitkan dengan satu acara atau satu rencana, tidak keduanya.
ALTER TABLE public.notes
    ADD COLUMN plan_id UUID REFERENCES public.plans (id) ON DELETE SET NULL,
    ADD CONSTRAINT notes_single_link CHECK (num_nonnulls(event_id, plan_id) <= 1);
CREATE INDEX notes_plan_idx ON public.notes (plan_id) WHERE plan_id IS NOT NULL;

-- Fungsi bantu untuk kebijakan. Semuanya SECURITY DEFINER dan dimiliki pemilik database (superuser), yang
-- melewati RLS, jadi kebijakan yang memanggilnya tidak berulang ke dirinya sendiri. Kalau kepemilikan dipindah
-- ke role lain, tambahkan dulu kebijakan untuk role itu.
CREATE FUNCTION public.is_plan_member(p_plan uuid) RETURNS boolean
    LANGUAGE sql
    STABLE
    SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
    AS $$
        SELECT EXISTS (
            SELECT 1 FROM public.plan_participants
            WHERE plan_id = p_plan AND user_id = public.app_user_id())
    $$;

CREATE FUNCTION public.is_plan_owner(p_plan uuid) RETURNS boolean
    LANGUAGE sql
    STABLE
    SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
    AS $$
        SELECT EXISTS (
            SELECT 1 FROM public.plans
            WHERE id = p_plan AND owner_id = public.app_user_id())
    $$;

CREATE FUNCTION public.plan_is_open(p_plan uuid) RETURNS boolean
    LANGUAGE sql
    STABLE
    SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
    AS $$
        SELECT EXISTS (SELECT 1 FROM public.plans WHERE id = p_plan AND status = 'open')
    $$;

-- Yang ditampilkan tautan rencana kepada yang belum bergabung, termasuk tamu: judul, nama pemilik, status,
-- dan jumlah. Deskripsi, waktu, tempat, dan peserta tidak ikut.
CREATE FUNCTION public.plan_preview(p_plan uuid)
    RETURNS TABLE (id uuid, title text, owner_name text, status text, participant_count int, slot_count int,
                   place_count int, is_member boolean, can_join boolean)
    LANGUAGE sql
    STABLE
    SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
    AS $$
        SELECT p.id, p.title::text, u.name::text, p.status,
               (SELECT count(*) FROM public.plan_participants pp WHERE pp.plan_id = p.id)::int,
               (SELECT count(*) FROM public.plan_slots s WHERE s.plan_id = p.id)::int,
               (SELECT count(*) FROM public.plan_places pl WHERE pl.plan_id = p.id)::int,
               EXISTS (SELECT 1 FROM public.plan_participants pp
                       WHERE pp.plan_id = p.id AND pp.user_id = public.app_user_id()),
               public.app_user_id() IS NOT NULL
                   AND NOT EXISTS (SELECT 1 FROM public.plan_removed r
                                   WHERE r.plan_id = p.id AND r.user_id = public.app_user_id())
                   AND (SELECT count(*) FROM public.plan_participants pp WHERE pp.plan_id = p.id) < 50
        FROM public.plans p
        JOIN public.users u ON u.id = p.owner_id
        WHERE p.id = p_plan
    $$;

-- Bergabung lewat tautan. Hasil: 'joined', 'not_found' (tidak ada, atau pernah dikeluarkan), 'full' (50 peserta).
-- Baris rencana dikunci, jadi dua akun yang bergabung bersamaan tidak sama-sama lolos di kursi terakhir.
-- Rencana yang sudah ditetapkan tetap bisa diikuti (hanya untuk dibaca).
CREATE FUNCTION public.plan_join(p_plan uuid) RETURNS text
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
    AS $$
DECLARE
    v_user uuid := public.app_user_id();
BEGIN
    IF v_user IS NULL THEN
        RAISE EXCEPTION 'plan_join butuh identitas pengguna' USING ERRCODE = '42501';
    END IF;
    PERFORM 1 FROM public.plans WHERE id = p_plan FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RETURN 'not_found';
    END IF;
    IF EXISTS (SELECT 1 FROM public.plan_removed WHERE plan_id = p_plan AND user_id = v_user) THEN
        RETURN 'not_found';
    END IF;
    IF EXISTS (SELECT 1 FROM public.plan_participants WHERE plan_id = p_plan AND user_id = v_user) THEN
        RETURN 'joined';
    END IF;
    IF (SELECT count(*) FROM public.plan_participants WHERE plan_id = p_plan) >= 50 THEN
        RETURN 'full';
    END IF;
    INSERT INTO public.plan_participants (plan_id, user_id) VALUES (p_plan, v_user);
    RETURN 'joined';
END
$$;

-- Pemilik mengeluarkan peserta. Tidak berlaku untuk dirinya sendiri. Yang dikeluarkan dicatat di plan_removed,
-- dan jawaban serta suaranya ikut terhapus. Hasil false: bukan pemilik, akun itu pemilik, atau bukan peserta.
CREATE FUNCTION public.plan_remove_participant(p_plan uuid, p_user uuid) RETURNS boolean
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
    AS $$
DECLARE
    v_owner uuid;
BEGIN
    IF public.app_user_id() IS NULL THEN
        RAISE EXCEPTION 'plan_remove_participant butuh identitas pengguna' USING ERRCODE = '42501';
    END IF;
    SELECT owner_id INTO v_owner FROM public.plans WHERE id = p_plan FOR NO KEY UPDATE;
    IF v_owner IS NULL OR v_owner <> public.app_user_id() OR p_user = v_owner THEN
        RETURN false;
    END IF;
    DELETE FROM public.plan_participants WHERE plan_id = p_plan AND user_id = p_user;
    IF NOT FOUND THEN
        RETURN false;
    END IF;
    INSERT INTO public.plan_removed (plan_id, user_id) VALUES (p_plan, p_user) ON CONFLICT DO NOTHING;
    RETURN true;
END
$$;

-- Pemilik otomatis menjadi peserta rencananya.
CREATE FUNCTION public.plan_add_owner() RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
    AS $$
BEGIN
    INSERT INTO public.plan_participants (plan_id, user_id) VALUES (NEW.id, NEW.owner_id) ON CONFLICT DO NOTHING;
    RETURN NEW;
END
$$;
CREATE TRIGGER plan_add_owner
    AFTER INSERT ON public.plans
    FOR EACH ROW EXECUTE FUNCTION public.plan_add_owner();

-- Paling banyak 12 waktu dan 12 tempat per rencana. Baris rencana dikunci supaya dua penambahan bersamaan
-- tidak sama-sama lolos di batas. SQLSTATE KP001 dibaca aplikasi sebagai PLAN_LIMIT_REACHED.
CREATE FUNCTION public.plan_check_limit() RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
    AS $$
DECLARE
    v_count int;
BEGIN
    PERFORM 1 FROM public.plans WHERE id = NEW.plan_id FOR NO KEY UPDATE;
    IF TG_TABLE_NAME = 'plan_slots' THEN
        SELECT count(*) INTO v_count FROM public.plan_slots WHERE plan_id = NEW.plan_id;
    ELSE
        SELECT count(*) INTO v_count FROM public.plan_places WHERE plan_id = NEW.plan_id;
    END IF;
    IF v_count >= 12 THEN
        RAISE EXCEPTION 'batas 12 per rencana tercapai di %', TG_TABLE_NAME USING ERRCODE = 'KP001';
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER plan_slots_limit
    BEFORE INSERT ON public.plan_slots
    FOR EACH ROW EXECUTE FUNCTION public.plan_check_limit();
CREATE TRIGGER plan_places_limit
    BEFORE INSERT ON public.plan_places
    FOR EACH ROW EXECUTE FUNCTION public.plan_check_limit();

REVOKE ALL ON FUNCTION public.is_plan_member(uuid), public.is_plan_owner(uuid), public.plan_is_open(uuid),
    public.plan_preview(uuid), public.plan_join(uuid), public.plan_remove_participant(uuid, uuid),
    public.plan_add_owner(), public.plan_check_limit() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_plan_member(uuid), public.is_plan_owner(uuid), public.plan_is_open(uuid),
    public.plan_preview(uuid), public.plan_join(uuid), public.plan_remove_participant(uuid, uuid) TO kumpul_app;

-- Row Level Security di ketujuh tabel. FORCE juga berlaku untuk pemilik tabel (yang superuser tetap
-- melewatinya); pengamannya adalah kumpul_app, yang bukan pemilik dan tidak punya BYPASSRLS.
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plans FORCE ROW LEVEL SECURITY;
ALTER TABLE public.plan_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan_participants FORCE ROW LEVEL SECURITY;
ALTER TABLE public.plan_removed ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan_removed FORCE ROW LEVEL SECURITY;
ALTER TABLE public.plan_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan_slots FORCE ROW LEVEL SECURITY;
ALTER TABLE public.plan_places ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan_places FORCE ROW LEVEL SECURITY;
ALTER TABLE public.plan_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan_availability FORCE ROW LEVEL SECURITY;
ALTER TABLE public.plan_place_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan_place_votes FORCE ROW LEVEL SECURITY;

-- plans: peserta membaca; hanya pemilik yang membuat (atas namanya sendiri), mengubah, dan menghapus.
-- event_id hanya boleh menunjuk acara milik orang yang sama: rencana tidak bisa diklaim sebagai acara orang lain.
CREATE POLICY plans_read ON public.plans FOR SELECT TO kumpul_app
    USING (owner_id = (SELECT public.app_user_id()) OR public.is_plan_member(id));
CREATE POLICY plans_insert ON public.plans FOR INSERT TO kumpul_app
    WITH CHECK (owner_id = (SELECT public.app_user_id()) AND event_id IS NULL);
CREATE POLICY plans_update ON public.plans FOR UPDATE TO kumpul_app
    USING (owner_id = (SELECT public.app_user_id()))
    WITH CHECK (
        owner_id = (SELECT public.app_user_id())
        AND (event_id IS NULL OR EXISTS (
            SELECT 1 FROM public.events e WHERE e.id = event_id AND e.owner_id = (SELECT public.app_user_id())
        ))
    );
CREATE POLICY plans_delete ON public.plans FOR DELETE TO kumpul_app
    USING (owner_id = (SELECT public.app_user_id()));
GRANT SELECT, INSERT, DELETE ON public.plans TO kumpul_app;
GRANT UPDATE (title, description, status, final_slot_id, final_place_id, event_id, updated_at)
    ON public.plans TO kumpul_app;

-- plan_participants: peserta melihat sesama peserta. Bergabung hanya lewat plan_join() dan trigger pemilik;
-- keluar hanya untuk diri sendiri, dan pemilik tidak bisa keluar dari rencananya.
CREATE POLICY plan_participants_read ON public.plan_participants FOR SELECT TO kumpul_app
    USING (public.is_plan_member(plan_id));
CREATE POLICY plan_participants_leave ON public.plan_participants FOR DELETE TO kumpul_app
    USING (user_id = (SELECT public.app_user_id()) AND NOT public.is_plan_owner(plan_id));
GRANT SELECT, DELETE ON public.plan_participants TO kumpul_app;

-- plan_removed: tanpa kebijakan dan tanpa hak; hanya plan_join() dan plan_remove_participant() yang memakainya.

-- plan_slots: peserta membaca; pemilik menambah dan menghapus selama rencana masih terbuka.
CREATE POLICY plan_slots_read ON public.plan_slots FOR SELECT TO kumpul_app
    USING (public.is_plan_member(plan_id));
CREATE POLICY plan_slots_insert ON public.plan_slots FOR INSERT TO kumpul_app
    WITH CHECK (public.is_plan_owner(plan_id) AND public.plan_is_open(plan_id));
CREATE POLICY plan_slots_delete ON public.plan_slots FOR DELETE TO kumpul_app
    USING (public.is_plan_owner(plan_id) AND public.plan_is_open(plan_id));
GRANT SELECT, INSERT, DELETE ON public.plan_slots TO kumpul_app;

-- plan_places: peserta mengusulkan tempat atas namanya sendiri selama rencana terbuka; yang mengusulkan atau
-- pemilik boleh menghapusnya.
CREATE POLICY plan_places_read ON public.plan_places FOR SELECT TO kumpul_app
    USING (public.is_plan_member(plan_id));
CREATE POLICY plan_places_insert ON public.plan_places FOR INSERT TO kumpul_app
    WITH CHECK (created_by = (SELECT public.app_user_id())
                AND public.is_plan_member(plan_id) AND public.plan_is_open(plan_id));
CREATE POLICY plan_places_delete ON public.plan_places FOR DELETE TO kumpul_app
    USING (public.plan_is_open(plan_id)
           AND (public.is_plan_owner(plan_id) OR created_by = (SELECT public.app_user_id())));
GRANT SELECT, INSERT, DELETE ON public.plan_places TO kumpul_app;

-- plan_availability: setiap peserta hanya menulis jawabannya sendiri, selama rencana terbuka.
CREATE POLICY plan_availability_read ON public.plan_availability FOR SELECT TO kumpul_app
    USING (public.is_plan_member(plan_id));
CREATE POLICY plan_availability_insert ON public.plan_availability FOR INSERT TO kumpul_app
    WITH CHECK (user_id = (SELECT public.app_user_id())
                AND public.is_plan_member(plan_id) AND public.plan_is_open(plan_id));
CREATE POLICY plan_availability_update ON public.plan_availability FOR UPDATE TO kumpul_app
    USING (user_id = (SELECT public.app_user_id()))
    WITH CHECK (user_id = (SELECT public.app_user_id()) AND public.plan_is_open(plan_id));
CREATE POLICY plan_availability_delete ON public.plan_availability FOR DELETE TO kumpul_app
    USING (user_id = (SELECT public.app_user_id()) AND public.plan_is_open(plan_id));
GRANT SELECT, INSERT, DELETE ON public.plan_availability TO kumpul_app;
GRANT UPDATE (answer, updated_at) ON public.plan_availability TO kumpul_app;

-- plan_place_votes: suara (boleh lebih dari satu tempat) hanya atas nama sendiri, selama rencana terbuka.
CREATE POLICY plan_place_votes_read ON public.plan_place_votes FOR SELECT TO kumpul_app
    USING (public.is_plan_member(plan_id));
CREATE POLICY plan_place_votes_insert ON public.plan_place_votes FOR INSERT TO kumpul_app
    WITH CHECK (user_id = (SELECT public.app_user_id())
                AND public.is_plan_member(plan_id) AND public.plan_is_open(plan_id));
CREATE POLICY plan_place_votes_delete ON public.plan_place_votes FOR DELETE TO kumpul_app
    USING (user_id = (SELECT public.app_user_id()) AND public.plan_is_open(plan_id));
GRANT SELECT, INSERT, DELETE ON public.plan_place_votes TO kumpul_app;

-- Indeks pencarian: rencana masuk sebagai dokumen 'plan' dengan visibilitas 'members', yang hanya terlihat
-- oleh peserta rencana itu. Dokumen catatan tidak pernah membawa plan_id.
ALTER TABLE public.search_documents
    ADD COLUMN plan_id UUID REFERENCES public.plans (id) ON DELETE CASCADE,
    ADD CONSTRAINT search_documents_plan_link CHECK ((kind = 'plan') = (plan_id IS NOT NULL));
CREATE INDEX search_documents_plan_idx ON public.search_documents (plan_id) WHERE plan_id IS NOT NULL;

CREATE FUNCTION public.search_doc_upsert(p_kind text, p_ref uuid, p_owner uuid, p_visibility text, p_title text,
                                         p_body text, p_plan uuid)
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
    INSERT INTO public.search_documents AS d (kind, ref_id, owner_id, visibility, title, body, content_hash, plan_id)
    VALUES (p_kind, p_ref, p_owner, p_visibility, p_title, p_body, v_hash, p_plan)
    ON CONFLICT (kind, ref_id) DO UPDATE
        SET owner_id = EXCLUDED.owner_id,
            visibility = EXCLUDED.visibility,
            title = EXCLUDED.title,
            body = EXCLUDED.body,
            content_hash = EXCLUDED.content_hash,
            plan_id = EXCLUDED.plan_id,
            updated_at = now(),
            embedding = CASE WHEN d.content_hash = EXCLUDED.content_hash THEN d.embedding END,
            embedding_model = CASE WHEN d.content_hash = EXCLUDED.content_hash THEN d.embedding_model END,
            embedded_at = CASE WHEN d.content_hash = EXCLUDED.content_hash THEN d.embedded_at END;
END
$$;
REVOKE ALL ON FUNCTION public.search_doc_upsert(text, uuid, uuid, text, text, text, uuid) FROM PUBLIC;

-- Versi lama (dipakai trigger acara dan catatan) meneruskan ke versi baru tanpa plan_id.
CREATE OR REPLACE FUNCTION public.search_doc_upsert(p_kind text, p_ref uuid, p_owner uuid, p_visibility text,
                                                    p_title text, p_body text)
    RETURNS void
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
    AS $$
BEGIN
    PERFORM public.search_doc_upsert(p_kind, p_ref, p_owner, p_visibility, p_title, p_body, NULL::uuid);
END
$$;

-- Teks dokumen rencana: judul, deskripsi, dan nama tempat yang diusulkan (tanpa label, karena cuplikannya
-- tampil dalam bahasa apa pun). Tidak berbuat apa-apa kalau rencananya
-- sudah tidak ada (misalnya tempat ikut terhapus karena rencananya dihapus).
CREATE FUNCTION public.search_index_plan_doc(p_plan uuid) RETURNS void
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
    AS $$
DECLARE
    v_plan record;
    v_places text;
BEGIN
    SELECT id, owner_id, title, description INTO v_plan FROM public.plans WHERE id = p_plan;
    IF NOT FOUND THEN
        RETURN;
    END IF;
    SELECT string_agg(name, ', ' ORDER BY created_at, id) INTO v_places FROM public.plan_places WHERE plan_id = p_plan;
    PERFORM public.search_doc_upsert('plan', v_plan.id, v_plan.owner_id, 'members', v_plan.title,
        concat_ws(E'\n', nullif(v_plan.description, ''), v_places), v_plan.id);
END
$$;

CREATE FUNCTION public.search_index_plan() RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
    AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        DELETE FROM public.search_documents WHERE kind = 'plan' AND ref_id = OLD.id;
        RETURN OLD;
    END IF;
    PERFORM public.search_index_plan_doc(NEW.id);
    RETURN NEW;
END
$$;

CREATE FUNCTION public.search_index_plan_place() RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
    AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM public.search_index_plan_doc(OLD.plan_id);
        RETURN OLD;
    END IF;
    PERFORM public.search_index_plan_doc(NEW.plan_id);
    RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.search_index_plan_doc(uuid), public.search_index_plan(), public.search_index_plan_place()
    FROM PUBLIC;

CREATE TRIGGER search_index_plan_write
    AFTER INSERT OR UPDATE OF title, description, owner_id ON public.plans
    FOR EACH ROW EXECUTE FUNCTION public.search_index_plan();
CREATE TRIGGER search_index_plan_delete
    AFTER DELETE ON public.plans
    FOR EACH ROW EXECUTE FUNCTION public.search_index_plan();
CREATE TRIGGER search_index_plan_place_write
    AFTER INSERT OR UPDATE OF name OR DELETE ON public.plan_places
    FOR EACH ROW EXECUTE FUNCTION public.search_index_plan_place();

-- Dokumen terlihat bila publik, milik sendiri, atau dokumen rencana yang pembacanya menjadi peserta.
ALTER POLICY search_read ON public.search_documents
    USING (visibility = 'public'
           OR owner_id = (SELECT public.app_user_id())
           OR (visibility = 'members' AND public.is_plan_member(plan_id)));
