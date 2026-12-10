-- Daftar tunggu dan kehadiran. Seperti registrations, tabel ini dijaga di kode aplikasi (events.ts) dan oleh
-- constraint; kebijakan siapa boleh apa sama dengan pendaftaran: peserta mengurus dirinya sendiri, pemilik
-- acara dan admin mengurus acaranya.

-- Orang yang mendaftar ke acara yang sudah penuh. Urutan = created_at; yang paling awal naik lebih dulu
-- saat ada kursi kosong (dipindahkan ke registrations dalam transaksi yang sama, lihat events.ts).
CREATE TABLE public.event_waitlist (
    id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id   UUID        NOT NULL REFERENCES public.events (id) ON DELETE CASCADE,
    user_id    UUID        NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT event_waitlist_once_per_user UNIQUE (event_id, user_id)
);
CREATE INDEX event_waitlist_order_idx ON public.event_waitlist (event_id, created_at, id);
CREATE INDEX event_waitlist_user_idx ON public.event_waitlist (user_id);

GRANT SELECT, INSERT, DELETE ON public.event_waitlist TO kumpul_app;

-- Kode tiket setiap pendaftaran: 32 karakter heksadesimal dari pembangkit acak PostgreSQL (122 bit), tidak
-- bisa ditebak. Pendaftaran yang sudah ada mendapat kodenya sendiri-sendiri (nilai bawaan volatile dihitung
-- per baris). Kode hanya dikirim ke pemilik pendaftaran dan ke pemilik acara.
ALTER TABLE public.registrations
    ADD COLUMN ticket TEXT NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', ''),
    ADD COLUMN checked_in_at TIMESTAMPTZ,
    ADD CONSTRAINT registrations_ticket_unique UNIQUE (ticket),
    ADD CONSTRAINT registrations_ticket_format CHECK (ticket ~ '^[0-9a-f]{32}$');

-- Aplikasi hanya boleh mengubah waktu hadir; pendaftaran tidak pernah dipindahkan lewat UPDATE.
GRANT UPDATE (checked_in_at) ON public.registrations TO kumpul_app;
