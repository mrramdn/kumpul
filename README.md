# Kumpul

Kumpul adalah aplikasi web untuk mengatur acara kumpul. Pengguna dapat membuat akun, menerbitkan acara dengan jadwal,
lokasi, dan kuota, lalu mendaftar ke acara milik pengguna lain. Sebelum acara ditetapkan, sekelompok orang dapat
memakai fitur Rencana untuk mencari waktu dan tempat yang cocok. Aplikasi ini juga menyediakan catatan pribadi,
pencarian berdasarkan makna, fitur Tanya yang menjawab pertanyaan dari data yang boleh dilihat penanya, dan pemantauan
layanan dengan Prometheus dan Grafana.

- Aplikasi: https://kumpul.mrramdn.com
- Dokumentasi API: https://kumpul.mrramdn.com/api/docs
- Status layanan: https://kumpul.mrramdn.com/api/health
- Dashboard Grafana: https://kumpul.mrramdn.com/grafana/ (wajib login)

## Fitur

Akun dapat didaftarkan, dipakai masuk dan keluar, dan dihapus. Password disimpan sebagai hash scrypt. Sesi disimpan di
database, sehingga keluar benar-benar mencabut sesi.

Acara dapat dibuat, ditampilkan, diubah, dan dihapus. Hanya pemilik acara atau admin yang boleh mengubah dan
menghapusnya. Pendaftaran cukup satu klik dan dapat dibatalkan. Pendaftaran ganda dan acara yang sudah selesai dicek di
server. Bila kuota acara penuh, pendaftar masuk daftar tunggu dan naik otomatis menurut urutan daftar saat ada kursi
kosong. Pemilik acara melihat email peserta dan dapat menghapus peserta.

Setiap pendaftaran memiliki kode tiket acak. Peserta melihat tiketnya sebagai kode QR yang berisi tautan check-in.
Pemilik acara membuka tautan itu atau memilih nama peserta di halaman daftar hadir (`/acara/{id}/hadir`) untuk mencatat
kehadiran. Halaman itu juga menampilkan jumlah dan persentase peserta yang hadir. Acara dapat diunduh sebagai berkas
kalender `.ics`.

Rencana (`/rencana`) dipakai sebelum acara ditetapkan. Pembuat rencana mengusulkan 1 sampai 12 waktu dan sampai 12
tempat, lalu membagikan tautan `/rencana/{id}`. Akun yang bergabung lewat tautan (paling banyak 50 peserta) menjawab
setiap waktu dengan bisa, mungkin, atau tidak, memilih tempat, dan boleh mengusulkan tempat lain. Pembuat rencana
kemudian menetapkan waktu dan tempat, dan dapat menerbitkan rencana itu sebagai acara. Akun selain peserta, termasuk
tamu, hanya melihat pratinjau berisi judul, nama pembuat, status, dan jumlah. Aturan ini dijaga di database dengan Row Level
Security (RLS).

Catatan pribadi (`/catatan`) hanya dapat dibaca pemiliknya. Pembatasan ini juga dijaga di database dengan RLS. Catatan dapat
dikaitkan dengan satu acara atau satu rencana.

Pencarian (`/cari`) menggabungkan kata kunci dan kemiripan makna (pgvector) atas acara, rencana yang diikuti, dan
catatan sendiri. Halaman detail acara juga menampilkan acara serupa.

Tanya (`/tanya`) menjawab pertanyaan bebas dengan model Claude, hanya dari hasil pencarian yang boleh dilihat akun
penanya. Jawaban dikirim bertahap dan memuat sumber bernomor. Catatan pribadi ikut dicari bila kotaknya dicentang. Pada
formulir acara dan rencana tersedia tombol draf AI yang menyusun deskripsi dari judul. Tanya dan draf AI memakai kuota
harian yang sama, yang dibatasi per akun dan untuk semua akun.

Halaman `/saya` berisi acara mendatang, rencana (yang belum dijawab ditampilkan lebih dulu), catatan terbaru, sisa
kuota AI, dan pengaturan akun.

Metrik `web` dan `embed` dikumpulkan Prometheus dan ditampilkan di dashboard Grafana. Seluruh fungsi tersedia lewat REST
API dengan spesifikasi OpenAPI 3.1 dan halaman dokumentasi interaktif di `/api/docs`. Input divalidasi di server dan di
database, kesehatan layanan dapat diperiksa, dan setiap request dicatat sebagai satu baris log JSON. Halaman,
dokumentasi API, dan pesan error tersedia dalam bahasa Indonesia dan Inggris, dengan tema terang dan gelap.

## Arsitektur

Jalur request, model data, dan alasan setiap pilihan teknis dijelaskan di [docs/arsitektur.md](docs/arsitektur.md).

```mermaid
flowchart LR
  B[Browser] -->|HTTP :3000| W
  B -->|HTTP :3001 /grafana/| G
  W -.->|HTTPS, hanya teks pertanyaan dan sumber| AI[(API Claude)]
  subgraph compose[Docker Compose: proyek kumpul]
    subgraph fe[jaringan frontend]
      W[web<br/>Next.js 16<br/>halaman + REST API]
      G[grafana<br/>dashboard]
    end
    subgraph be[jaringan backend, internal]
      M[migrate<br/>role + migrasi]
      D[(db<br/>PostgreSQL 16 + pgvector)]
      E[embed<br/>transformers.js<br/>vektor 384 dimensi]
      P[prometheus]
    end
    W -->|SQL, role kumpul_app| D
    E -->|SQL, role kumpul_worker| D
    M -->|SQL, role kumpul pemilik| D
    W -->|POST /embed| E
    P -->|scrape :9464| W
    P -->|scrape :8080| E
    G -->|PromQL| P
    D --- V[(volume db_data)]
  end
```

| Service      | Fungsi                                                                          | Port di host                | Jaringan              |
| ------------ | ------------------------------------------------------------------------------- | --------------------------- | --------------------- |
| `web`        | Halaman, REST API, pencarian, Tanya (`Dockerfile`, Node 26, Next.js standalone) | `127.0.0.1:3000`            | `frontend`, `backend` |
| `db`         | PostgreSQL 16 + pgvector 0.8.7 (`db/Dockerfile`)                                | tidak dibuka                | `backend`             |
| `migrate`    | Menerapkan `db/roles.sql` dan `db/migrations/*.sql` saat start, lalu diam       | tidak dibuka                | `backend`             |
| `embed`      | Mengubah teks menjadi vektor dan mengisi embedding sebagai role `kumpul_worker` | tidak dibuka (dev: `:8082`) | `backend`             |
| `prometheus` | Mengambil metrik `web` dan `embed` setiap 15 detik                              | tidak dibuka                | `backend`             |
| `grafana`    | Dashboard di `/grafana/`, login wajib                                           | `127.0.0.1:3001`            | `frontend`, `backend` |
| `adminer`    | Opsional, profile `debug`                                                       | `127.0.0.1:8081`            | `frontend`, `backend` |
| `uji`        | Uji API, profile `test`                                                         | -                           | `frontend`            |
| `uji-db`     | Uji RLS langsung di database (`tests/rls.sql`), profile `test`                  | -                           | `backend`             |

Stack memakai dua jaringan. Jaringan `frontend` menampung layanan yang membuka port ke host, yaitu `web` dan `grafana`.
Jaringan `backend` dibuat `internal: true`, sehingga container di dalamnya tidak punya akses keluar dan tidak dapat
membuka port. `db`, `migrate`, `embed`, dan `prometheus` hanya terhubung ke `backend`, jadi teks catatan tidak pernah
keluar lewat `embed`. Model embedding sudah dibundel di dalam image, sehingga `embed` tidak memerlukan internet.

Database memakai tiga role:

| Role            | Dipakai oleh | Hak                                                                                                                     |
| --------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `kumpul`        | `migrate`    | Pemilik dan superuser; menerapkan migrasi                                                                               |
| `kumpul_app`    | `web`        | `NOSUPERUSER NOBYPASSRLS`, batas 20 koneksi, insert `users` per kolom, tanpa `TEMPORARY`, ubah `events` hanya kolom isi |
| `kumpul_worker` | `embed`      | Membaca kolom teks `search_documents`, hanya mengubah kolom embedding; batas 4 koneksi                                  |

Data PostgreSQL disimpan di volume `db_data`, metrik di `prometheus_data`, dan data Grafana di `grafana_data`. Ketiga
volume tetap ada saat container dihapus. Hanya `docker compose down -v` yang menghapusnya.

Healthcheck `web` memakai `/api/health`, yang memeriksa koneksi database dan bahwa role-nya tidak dapat melewati RLS.
Status embed dan jumlah antrean pengindeksan di endpoint itu hanya bersifat informasi. `embed` dicek lewat `/health`,
dan `migrate` dinyatakan sehat setelah semua migrasi diterapkan. `web` dan `embed` baru dijalankan setelah `migrate`
sehat.

## Menjalankan

Prasyarat: Docker Desktop (Windows/macOS) atau Docker Engine dengan Compose v2 (Linux). Node.js tidak dibutuhkan.

```bash
git clone https://github.com/mrramdn/kumpul.git
cd kumpul
cp .env.example .env        # lalu ganti semua nilai "ganti-..."
docker compose up -d --build
docker compose ps           # semua service harus (healthy)
```

Aplikasi dibuka di http://localhost:3000, dan akun dibuat lewat menu Daftar. Grafana ada di
http://localhost:3001/grafana/ (pengguna `admin`, kata sandi dari `GRAFANA_ADMIN_PASSWORD`). Akun contoh dari data awal
tidak punya password, sehingga tidak dapat dipakai masuk. Tanya dan draf AI aktif setelah `ANTHROPIC_API_KEY` diisi.
Tanpa kunci itu aplikasi tetap berjalan, dan kedua fitur membalas 503 `AI_UNAVAILABLE`.

Admin dapat mengubah dan menghapus acara siapa pun, misalnya untuk menghapus spam. Peran ini hanya dapat diberikan
lewat SQL:

```bash
docker compose exec db psql -U kumpul -d kumpul -c "UPDATE users SET is_admin = true WHERE email = 'nama@email.com'"
```

Perintah lain:

```bash
docker compose logs -f web                    # log aplikasi (JSON, satu baris per request)
docker compose --profile debug up -d adminer  # Adminer di http://localhost:8081 (server: db)
docker compose stop                           # berhenti, data tetap
docker compose down                           # hapus container, data tetap di volume
docker compose down -v                        # hapus container dan data (mulai dari nol)
```

### Pengembangan dengan `pnpm dev`

Mode ini membutuhkan Node.js 26 dan pnpm. Database, migrasi, dan layanan embed tetap berjalan di Docker. Hanya `web`
yang dijalankan langsung di laptop.

```bash
docker compose -f compose.yaml -f compose.dev.yaml up -d --wait db migrate embed
pnpm install
pnpm dev
```

| Layanan | Alamat dev                                                                    |
| ------- | ----------------------------------------------------------------------------- |
| web     | http://localhost:3000                                                         |
| Grafana | http://localhost:3001/grafana/ (jalankan `docker compose up -d grafana` juga) |
| embed   | http://127.0.0.1:8082 (`EMBED_PORT_LOCAL`; `pnpm dev` memakai `EMBED_URL`)    |
| db      | 127.0.0.1:5432 (`DB_PORT_LOCAL`)                                              |

`pnpm dev` membaca `.env` dan terhubung sebagai `kumpul_app` dengan `APP_DB_PASSWORD`.

## Konfigurasi (`.env`)

Konfigurasi disalin dari `.env.example` ke `.env`. Nilai bawaan di bawah berasal dari `.env.example`, `compose.yaml`,
dan `compose.dev.yaml`.

| Variabel                            | Bawaan                           | Fungsi                                                                                                                                                       | Dibaca oleh                    |
| ----------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------ |
| `POSTGRES_DB`, `POSTGRES_USER`      | `kumpul`                         | Nama database dan role pemilik                                                                                                                               | `db`, `migrate`, `uji-db`      |
| `POSTGRES_PASSWORD`                 | wajib diisi                      | Password role pemilik                                                                                                                                        | `db`, `migrate`, `uji-db`      |
| `APP_DB_PASSWORD`                   | wajib diisi                      | Password role `kumpul_app`; dibuat oleh `migrate`                                                                                                            | `migrate`, `web`, `pnpm dev`   |
| `WORKER_DB_PASSWORD`                | wajib diisi                      | Password role `kumpul_worker`; dibuat oleh `migrate`                                                                                                         | `migrate`, `embed`             |
| `SEED_DEMO`                         | `1`                              | `1` = isi data contoh bila belum ada akun yang bisa masuk; di server `0`                                                                                     | `migrate`                      |
| `WEB_PORT`                          | `3000`                           | Port aplikasi di host                                                                                                                                        | `compose.yaml`                 |
| `WEB_BIND`                          | `127.0.0.1`                      | Alamat di host; `0.0.0.0` agar bisa dibuka perangkat lain                                                                                                    | `compose.yaml`                 |
| `ADMINER_PORT`                      | `8081`                           | Port Adminer (profile `debug`)                                                                                                                               | `compose.yaml`                 |
| `APP_ENV`                           | `local`                          | Label lingkungan di `/api/health`                                                                                                                            | `web`                          |
| `ANTHROPIC_API_KEY`                 | kosong                           | Kunci API Claude; kosong = Tanya dan draf AI mati, aplikasi tetap jalan                                                                                      | `web`                          |
| `AI_MODEL`                          | `claude-haiku-5-5`               | Model untuk Tanya dan draf AI                                                                                                                                | `web`                          |
| `AI_EFFORT`                         | `low`                            | Tingkat usaha berpikir model                                                                                                                                 | `web`                          |
| `AI_DAILY_USER_LIMIT`               | `10`                             | Batas pertanyaan per akun per hari (hari WIB)                                                                                                                | `web`                          |
| `AI_DAILY_GLOBAL_LIMIT`             | `300`                            | Batas pertanyaan seluruh akun per hari                                                                                                                       | `web`                          |
| `SEARCH_MIN_SIMILARITY`             | `0.8`                            | Ambang kemiripan makna (0-1)                                                                                                                                 | `web`                          |
| `SEARCH_KEYWORD_WEIGHT`             | `0.1`                            | Bobot kata kunci dalam fusi (0-1)                                                                                                                            | `web`                          |
| `SEARCH_RRF_K`                      | `5`                              | Konstanta k fusi peringkat                                                                                                                                   | `web`                          |
| `EMBED_THREADS`                     | `2`                              | Jumlah thread model embedding                                                                                                                                | `embed`                        |
| `GRAFANA_ADMIN_PASSWORD`            | wajib diisi                      | Kata sandi `admin` Grafana; hanya berlaku saat volume Grafana pertama dibuat                                                                                 | `grafana`                      |
| `GRAFANA_PORT`                      | `3001`                           | Port Grafana di host                                                                                                                                         | `compose.yaml`                 |
| `GRAFANA_ROOT_URL`                  | `http://localhost:3001/grafana/` | URL publik Grafana                                                                                                                                           | `grafana`                      |
| `DB_PORT_LOCAL`, `EMBED_PORT_LOCAL` | `5432`, `8082`                   | Port db dan embed di host (hanya `compose.dev.yaml`; `pnpm dev` hanya membaca `DB_PORT_LOCAL`, untuk embed atur `EMBED_URL`, bawaan `http://127.0.0.1:8082`) | `compose.dev.yaml`, `pnpm dev` |

Kuota `AI_DAILY_USER_LIMIT` dan `AI_DAILY_GLOBAL_LIMIT` berlaku bersama untuk Tanya dan draf AI.

Beberapa variabel diatur langsung oleh `compose.yaml`, bukan dari `.env`. Untuk `web`: `DB_HOST=db`, `DB_PORT=5432`,
`DB_NAME`, `DB_USER=kumpul_app`, `EMBED_URL=http://embed:8080`, `METRICS_PORT=9464`. Untuk `embed`: `DB_HOST`,
`DB_NAME`, `DB_USER=kumpul_worker`. Model embedding diatur lewat build argument `embed/Dockerfile` (`EMBED_MODEL`,
`EMBED_REVISION`, `EMBED_DTYPE` bawaan `fp32`, `EMBED_POOLING`, `EMBED_QUERY_PREFIX`, `EMBED_PASSAGE_PREFIX`; lihat
`embed/model.mjs`). Nilainya diubah dengan `--build-arg`, lalu image dibangun ulang. Model pengganti harus menghasilkan
vektor 384 dimensi.

## Pengujian

```bash
docker compose --profile test run --rm uji        # uji API (tests/api.test.mjs)
docker compose --profile test run --rm uji-db     # uji RLS dan hak role di database (tests/rls*.sql)

BASE_URL=http://localhost:3000 node tests/search-eval.mjs --split test   # evaluasi pencarian (45 dokumen; split uji 28 dari 40 kueri)
BASE_URL=http://localhost:3000 SMOKE_A=email:sandi SMOKE_B=email:sandi node tests/ai-smoke.mjs   # uji asap Tanya, memakai kunci API sungguhan
BASE_URL=http://localhost:3000 node tests/load.mjs --duration 120 --rate 5   # beban steady
BASE_URL=https://kumpul.mrramdn.com DEMO_A=email:sandi DEMO_B=email:sandi node tests/demo-check.mjs   # dua akun terhadap situs yang berjalan
```

| Perintah                  | Yang diuji                                                                                                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `uji`                     | Health, dokumentasi API, akun, validasi, CRUD acara, hak pemilik, pendaftaran, catatan, pencarian, Tanya, rencana, daftar tunggu, kehadiran dan tiket, kalender (.ics), draf AI |
| `uji-db`                  | Kebijakan RLS, hak role, kuota AI, hak seminimal `kumpul_app`, RLS rencana, tiket dan antrean; berjalan dalam transaksi yang di-rollback                                        |
| `search-eval.mjs`         | Hit@3 dan MRR untuk mode kata kunci, makna, dan gabungan pada korpus sintetis                                                                                                   |
| `ai-smoke.mjs`            | Tanya dengan kunci sungguhan: sumber ada, jawaban tidak kosong, isolasi catatan antar akun; sitasi dan kuota hanya dicetak                                                      |
| `load.mjs`                | Latensi p50/p95/p99 pada beban tetap                                                                                                                                            |
| `demo-check.mjs`          | Dua akun terhadap situs yang berjalan: B mendapat 404 untuk catatan A, tamu 401; catatan uji dihapus lagi di akhir                                                              |
| data contoh (`SEED_DEMO`) | `db/seed/demo.sql` mengisi acara dan rencana contoh setiap `migrate` jalan selama belum ada akun yang bisa masuk; jangan dipakai di produksi                                    |

Hasil lokal (laptop, Docker Compose, commit `8e69ee3`): uji API 28 dari 28 lulus; `uji-db` lulus seluruh
pemeriksaan RLS; beban 120 detik pada 5 permintaan per detik menghasilkan 600 permintaan tanpa galat dengan p50
34,71 ms, p95 63,15 ms, p99 80,79 ms. Suite uji untuk rencana, daftar tunggu, kehadiran, kalender, dan draf AI
ditambahkan setelah commit itu dan belum memiliki hasil yang dicatat di dokumen ini.

Hasil produksi (https://kumpul.mrramdn.com, commit `e1430b8`, 10 Desember 2026): deploy sukses dan keenam container
sehat; `demo-check.mjs` 11 dari 11 skenario sesuai (B mendapat 404 untuk catatan A, tamu 401); uji asap Tanya lulus
(isolasi terjaga, perintah yang disisipkan di catatan diabaikan, pembatalan bekerja); beban 180 detik pada 5 req/s
dari laptop lewat Cloudflare menghasilkan 900 permintaan tanpa galat dan tanpa tantangan, p50 47,4 ms, p95 68,86 ms,
p99 88,9 ms, dan Prometheus mencatat 900 permintaan `kumpul-web` (tanpa `/api/health`) pada jendela itu. Rincian
metode dan keluaran mentahnya ada di [docs/pengujian.md](docs/pengujian.md).

## API

Dokumentasi interaktif tersedia di `/api/docs`, dan spesifikasinya di `/api/openapi.json`
([src/lib/openapi.ts](src/lib/openapi.ts)).

| Method            | Path                                              | Keterangan                                                                                  |
| ----------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| GET               | `/api/health`                                     | Status web, database, dan antrean pengindeksan (200/503)                                    |
| POST              | `/api/users`                                      | Buat akun, langsung masuk                                                                   |
| DELETE            | `/api/users/me`                                   | Hapus akun sendiri beserta data miliknya                                                    |
| GET, POST, DELETE | `/api/session`                                    | Akun yang sedang masuk, masuk, keluar                                                       |
| GET               | `/api/me/events`                                  | Acara yang diselenggarakan dan diikuti                                                      |
| GET, POST         | `/api/events`                                     | Daftar acara (`when=upcoming\|past\|all`), buat acara (dengan `planId`: terbitkan rencana)  |
| GET, PUT, DELETE  | `/api/events/{id}`                                | Detail, ubah, hapus (ubah dan hapus: pemilik atau admin)                                    |
| GET               | `/api/events/{id}/similar`                        | Acara serupa menurut makna                                                                  |
| GET, POST         | `/api/events/{id}/registrations`                  | Daftar peserta, daftar ke acara (masuk daftar tunggu bila penuh)                            |
| DELETE            | `/api/events/{id}/registrations/{registrationId}` | Batalkan pendaftaran sendiri, atau pemilik menghapus peserta                                |
| GET               | `/api/events/{id}/ics`, `/api/plans/{id}/ics`     | Berkas kalender (.ics) acara, atau rencana yang sudah ditetapkan (hanya peserta)            |
| GET, DELETE       | `/api/events/{id}/waitlist[/{entryId}]`           | Daftar tunggu acara penuh; keluar dari antrean                                              |
| GET               | `/api/events/{id}/ticket`                         | Tiket sendiri: kode acak dan tautan check-in (isi QR)                                       |
| GET               | `/api/events/{id}/attendance`                     | Daftar hadir dan persentasenya (pemilik acara, admin)                                       |
| POST, DELETE      | `/api/events/{id}/checkin[/{registrationId}]`     | Catat hadir lewat `ticket` atau `registrationId`; batalkan (pemilik acara, admin)           |
| GET, POST         | `/api/plans`                                      | Rencana yang diikuti, buat rencana                                                          |
| GET, PUT, DELETE  | `/api/plans/{id}`                                 | Detail (peserta) atau pratinjau (selain peserta), ubah judul dan deskripsi, hapus (pembuat) |
| POST              | `/api/plans/{id}/participants`                    | Bergabung lewat tautan                                                                      |
| DELETE            | `/api/plans/{id}/participants/{userId}`           | Keluar, atau pembuat mengeluarkan peserta                                                   |
| POST, DELETE      | `/api/plans/{id}/slots[/{slotId}]`                | Tambah dan hapus usulan waktu (pembuat)                                                     |
| POST, DELETE      | `/api/plans/{id}/places[/{placeId}]`              | Usulkan tempat; hapus (pengusul atau pembuat)                                               |
| PUT               | `/api/plans/{id}/availability`                    | Jawaban sendiri untuk setiap waktu (bisa, mungkin, tidak)                                   |
| PUT               | `/api/plans/{id}/votes`                           | Pilihan tempat sendiri (boleh lebih dari satu)                                              |
| POST, DELETE      | `/api/plans/{id}/finalize`                        | Tetapkan waktu dan tempat; buka kembali (pembuat)                                           |
| POST              | `/api/ai/draft`                                   | Draf deskripsi acara atau rencana dari judul; memakai kuota AI harian                       |
| GET, POST         | `/api/notes`                                      | Daftar dan buat catatan pribadi                                                             |
| GET, PUT, DELETE  | `/api/notes/{id}`                                 | Baca, ubah, hapus catatan sendiri                                                           |
| GET               | `/api/search`                                     | Pencarian (`q`, `kind`, `mode=hybrid\|semantic\|keyword`)                                   |
| POST              | `/api/ask`                                        | Tanya: jawaban bertahap (SSE: sources, text, citation, done; refusal atau error bila gagal) |
| GET               | `/api/ai/quota`                                   | Sisa kuota pertanyaan hari ini                                                              |
| GET               | `/api/openapi.json?lang=id\|en`                   | Spesifikasi OpenAPI 3.1                                                                     |

Respons sukses berbentuk `{ "data": ... }`, dan respons gagal berbentuk `{ "error": { "code", "message", "fields" } }`.
Jam tanpa zona waktu (`2026-11-05T13:00`) dibaca sebagai WIB. Login memakai cookie HttpOnly `kumpul_session`. Dari
terminal, cookie disimpan dengan `curl -c cookie.txt` dan dikirim dengan `-b cookie.txt`.

## Keamanan

Catatan, rencana, indeks pencarian, dan pemakaian kuota dilindungi RLS di PostgreSQL. `web` berjalan sebagai
`kumpul_app` yang tidak dapat melewati RLS, dan `embed` berjalan sebagai `kumpul_worker` dengan hak sempit. Password
di-hash dengan scrypt, cookie sesi HttpOnly hanya berisi token acak, semua kueri SQL berparameter, kunci API hanya ada
di server, dan jaringan `backend` tidak punya akses keluar. Kebijakan lengkap, cara pengujiannya, dan batas yang
diketahui dijelaskan di [docs/keamanan.md](docs/keamanan.md).

## Pemantauan

`web` mengekspor metrik di port 9464 dan `embed` di port 8080. Kedua port itu internal. Prometheus mengambil metrik
setiap 15 detik, dan Grafana menampilkan dashboard Kumpul: layanan web (uid `kumpul`) di `/grafana/`. Grafana
memerlukan login; akses anonim dan dashboard publik dimatikan. Rinciannya ada di
[docs/pemantauan.md](docs/pemantauan.md).

## CI/CD dan deploy

```mermaid
flowchart LR
  P[push ke main] --> C[Checks<br/>lint, typecheck,<br/>stack arm64 dan x86]
  C -->|lulus| D[Deploy<br/>build lima image]
  D --> G[(GHCR)]
  D -->|SSH, perintah tetap| S[VPS: skrip deploy kumpul &lt;commit&gt;]
  S -->|tarik image + up --wait| A[kumpul.mrramdn.com]
```

Workflow Checks (`.github/workflows/checks.yml`) berjalan pada setiap push ke `main` dan setiap pull request. Job
pertama menjalankan lint, typecheck, dan pemeriksaan format. Job stack berjalan di `ubuntu-latest` dan
`ubuntu-24.04-arm`. Job ini membangun stack, lalu menjalankan `uji`, `uji-db`, uji persistensi, pemeriksaan
pemantauan, dan pemeriksaan kunci API. Pada pull request, job upgrade menjalankan versi `main` lebih dulu, lalu
menaikkannya ke versi cabang.

Workflow Deploy (`.github/workflows/deploy.yml`) berjalan setelah Checks lulus di `main`. Workflow ini membangun lima
image (`web`, `db`, `embed`, `prometheus`, `grafana`) bertag commit, mengirimnya ke GitHub Container Registry, lalu
masuk ke VPS lewat SSH. Kunci SSH-nya hanya dapat menjalankan satu perintah, yaitu skrip deploy di server dengan
argumen `kumpul <commit>`. Skrip itu menjalankan commit tersebut dengan `docker compose up --wait`. Secret deploy
disimpan di GitHub Environment `production`, yang hanya boleh dipakai branch `main`.

Server berarsitektur arm64. nginx menerima HTTPS (Cloudflare di depan, sertifikat Let's Encrypt) dan meneruskannya ke
port lokal `web`. Database tidak punya port di host. nginx juga membatasi percobaan masuk dan pembuatan akun per
alamat.

## Struktur folder

```
.
├── compose.yaml            # semua service, jaringan frontend dan backend, volume
├── compose.dev.yaml        # membuka port db dan embed untuk pnpm dev
├── Dockerfile              # image web: deps -> build -> runtime (standalone, user node)
├── .env.example            # contoh konfigurasi, tanpa nilai rahasia
├── db/
│   ├── Dockerfile          # image db: postgres:16 + pgvector + skrip migrasi
│   ├── roles.sql           # role kumpul_app dan kumpul_worker
│   ├── migrate.sh          # penerap migrasi (service migrate)
│   ├── migrations/         # 0001_baseline ... 0009_waitlist_checkin
│   ├── init/               # 00_roles.sql
│   └── seed/               # demo.sql (data contoh)
├── embed/                  # service embed: server.mjs, indexer.mjs, model.mjs
├── monitoring/
│   ├── prometheus/         # image dan prometheus.yml
│   └── grafana/            # image, provisioning, dashboards/kumpul.json
├── src/
│   ├── app/                # halaman (/, /acara/baru, /acara/[id], /acara/[id]/ubah, /acara/[id]/hadir, /rencana, /rencana/baru, /rencana/[id], /cari, /catatan, /tanya, /saya, /masuk, /daftar, /tentang, /api/docs) dan route API
│   ├── components/         # komponen antarmuka (design system Raster)
│   ├── i18n/               # teks Indonesia dan Inggris
│   ├── lib/                # database, query SQL, acara, rencana, kalender, pencarian, AI dan kuota, akun dan sesi, validasi, log, metrik, OpenAPI
│   └── proxy.ts            # mengarahkan halaman yang butuh akun ke /masuk
├── tests/                  # api.test.mjs, rls*.sql, search-eval, ai-smoke, load, demo-check
├── docs/                   # arsitektur, pengujian, keamanan, pemantauan
└── .github/workflows/      # Checks dan Deploy
```

## Berkontribusi

Kontribusi dilakukan dengan fork repository ini, membuat branch, commit dengan identitas Git masing-masing, lalu
membuka pull request ke `main`. Checks harus lulus sebelum di-merge. Deploy berjalan otomatis setelah merge.

## Batasan saat ini

- Email belum diverifikasi saat membuat akun, dan pendaftaran akun tidak dibatasi lajunya di aplikasi (di
  produksi dibatasi nginx).
- Identitas untuk RLS ditetapkan oleh lapisan web: siapa pun yang bisa menjalankan SQL sebagai `kumpul_app` dapat
  memilih identitas. Superuser dan cadangan membaca seluruh data; `embed` membaca teks semua acara, rencana, dan catatan
  di indeks pencarian.
- Kepemilikan acara, pendaftaran, daftar tunggu, dan kehadiran dijaga di kode aplikasi; RLS melindungi catatan,
  rencana, indeks pencarian, dan kuota.
- Teks yang diambil untuk Tanya, termasuk catatan pribadi bila kotaknya dicentang, dikirim ke penyedia AI. Judul dan
  poin untuk draf AI juga dikirim ke penyedia AI.
- Pencarian belum bisa memisahkan kueri tanpa jawaban: tidak ada ambang yang membuat kueri semacam itu kosong.
  Pada split uji lokal (laptop, Docker Compose, commit `2763877`), hit@3 parafrasa mode gabungan 0,71, di bawah target
  0,8.
- `/api/health` menampilkan jumlah antrean pengindeksan tanpa login.
- Pengukuran produksi terbatas (satu beban 180 detik pada 5 req/s dari satu laptop, dua akun uji, tiga panggilan
  Tanya). Perilaku saat `embed` mati dan biaya per hari belum diukur.
