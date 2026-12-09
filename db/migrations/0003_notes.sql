-- Catatan pribadi. Hanya pemiliknya yang bisa membaca, mengubah, dan menghapus, dan aturan itu
-- ditegakkan oleh database (Row Level Security), bukan hanya oleh kode aplikasi.
CREATE TABLE public.notes (
    id         UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id   UUID         NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
    title      VARCHAR(120) NOT NULL CHECK (length(trim(title)) >= 1),
    body       TEXT         NOT NULL DEFAULT '' CHECK (length(body) <= 4000),
    -- Catatan boleh dikaitkan dengan satu acara; kaitannya lepas kalau acara dihapus.
    event_id   UUID         REFERENCES public.events (id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX notes_owner_idx ON public.notes (owner_id, updated_at DESC);
CREATE INDEX notes_event_idx ON public.notes (event_id) WHERE event_id IS NOT NULL;

ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;
-- FORCE juga berlaku untuk pemilik tabel. Pemilik di sini superuser, yang selalu melewati RLS,
-- jadi pengamannya adalah role kumpul_app (bukan pemilik, bukan superuser, tanpa BYPASSRLS).
ALTER TABLE public.notes FORCE ROW LEVEL SECURITY;

-- Satu kebijakan untuk semua perintah: baris terlihat dan bisa diubah hanya bila owner_id sama dengan
-- pengguna transaksi ini; baris baru atau hasil ubahan juga wajib milik pengguna itu.
CREATE POLICY notes_owner ON public.notes
    FOR ALL TO kumpul_app
    USING (owner_id = (SELECT public.app_user_id()))
    WITH CHECK (owner_id = (SELECT public.app_user_id()));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.notes TO kumpul_app;
