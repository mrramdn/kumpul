# Kumpul

Aplikasi untuk mengatur acara kumpul. Siapa pun dapat membuat akun, menerbitkan acara dengan jadwal, lokasi, dan
kuota, lalu mendaftar ke acara lain dengan satu klik. Selain itu tersedia catatan pribadi yang hanya terlihat oleh
pemiliknya, pencarian berdasarkan makna (bukan hanya kata kunci), fitur **Tanya** yang menjawab dari data yang boleh
Anda lihat lengkap dengan sumber bernomor, dan pemantauan layanan dengan Prometheus dan Grafana.

- Aplikasi: https://kumpul.mrramdn.com
- Dokumentasi API: https://kumpul.mrramdn.com/api/docs
- Status layanan: https://kumpul.mrramdn.com/api/health
- Dashboard Grafana: https://kumpul.mrramdn.com/grafana/ (wajib login; aktif setelah rilis berikutnya)

## Fitur

- Akun pengguna: daftar, masuk, keluar, dan hapus akun. Password disimpan sebagai hash scrypt; sesi disimpan di
  database sehingga keluar benar-benar mencabut sesi.
- Membuat, menampilkan, mengubah, dan menghapus acara. Hanya pemilik acara (atau admin) yang boleh mengubah dan
  menghapusnya.
- Mendaftar ke acara dengan satu klik dan membatalkannya. Kuota, pendaftaran ganda, dan acara yang sudah selesai
  dicek di server. Pemilik acara melihat email peserta dan bisa menghapus peserta.
- Halaman **Acara saya**: acara yang diselenggarakan dan yang diikuti.
- **Catatan pribadi** (`/catatan`): hanya pemilik yang bisa membaca. Pembatasan dijaga di database dengan Row Level
  Security (RLS), bukan hanya di kode aplikasi.
- **Pencarian** (`/cari`): gabungan kata kunci dan kemiripan makna (pgvector) atas acara dan catatan Anda sendiri.
  Acara serupa ditampilkan di halaman detail acara.
- **Tanya** (`/tanya`): pertanyaan bebas dijawab model Claude hanya dari hasil pencarian yang boleh dilihat akun
  Anda. Jawaban dikirim bertahap dan memuat sumber bernomor. Catatan baru disertakan bila kotaknya dicentang.
  Pemakaian dibatasi per akun dan total per hari.
- **Pemantauan**: metrik `web` dan `embed` diambil Prometheus dan ditampilkan di dashboard Grafana.
- REST API dengan spesifikasi OpenAPI 3.1 dan halaman dokumentasi interaktif di `/api/docs`.
- Validasi input di server dan di database, pemeriksaan kesehatan layanan, dan log JSON per request.
- Dua bahasa (Indonesia dan Inggris) di seluruh halaman, dokumentasi API, dan pesan error; tema terang dan gelap.

## Arsitektur

Jalur request, model data, dan alasan setiap pilihan teknis ada di [docs/arsitektur.md](docs/arsitektur.md).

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

**Dua jaringan.** `frontend` menampung layanan yang membuka port ke host (`web`, `grafana`). `backend` dibuat
`internal: true`: container di dalamnya tidak punya akses keluar dan tidak bisa membuka port. `db`, `migrate`,
`embed`, dan `prometheus` hanya ada di `backend`, jadi teks catatan tidak pernah keluar lewat `embed`. Model
embedding dibundel di image, sehingga `embed` tidak perlu internet.

**Tiga role database.**

| Role            | Dipakai oleh | Hak                                                                                                                     |
| --------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `kumpul`        | `migrate`    | Pemilik dan superuser; menerapkan migrasi                                                                               |
| `kumpul_app`    | `web`        | `NOSUPERUSER NOBYPASSRLS`, batas 20 koneksi, insert `users` per kolom, tanpa `TEMPORARY`, ubah `events` hanya kolom isi |
| `kumpul_worker` | `embed`      | Membaca kolom teks `search_documents`, hanya mengubah kolom embedding; batas 4 koneksi                                  |

**Volume.** Data PostgreSQL ada di volume `db_data`, metrik di `prometheus_data`, data Grafana di `grafana_data`.
Semuanya tetap ada saat container dihapus; hanya `docker compose down -v` yang menghapusnya.

**Healthcheck.** `web` dicek lewat `/api/health` (koneksi database dan memastikan role-nya tidak bisa melewati RLS; status embed dan jumlah antrean pengindeksan hanya informasi), `embed`
lewat `/health`, dan `migrate` sehat setelah semua migrasi diterapkan. `web` dan `embed` baru dijalankan setelah
`migrate` sehat.

## Menjalankan

Prasyarat: Docker Desktop (Windows/macOS) atau Docker Engine dengan Compose v2 (Linux). Node.js tidak dibutuhkan.

```bash
git clone https://github.com/mrramdn/kumpul.git
cd kumpul
cp .env.example .env        # lalu ganti semua nilai "ganti-..."
docker compose up -d --build
docker compose ps           # semua service harus (healthy)
```

Buka http://localhost:3000, lalu buat akun lewat menu **Daftar**. Grafana ada di http://localhost:3001/grafana/
(pengguna `admin`, kata sandi dari `GRAFANA_ADMIN_PASSWORD`). Akun contoh dari data awal tidak punya password, jadi
tidak bisa dipakai masuk. Fitur Tanya aktif setelah `ANTHROPIC_API_KEY` diisi; tanpa itu aplikasi tetap berjalan
dan Tanya membalas 503 `AI_UNAVAILABLE`.

Admin dapat mengubah dan menghapus acara siapa pun, misalnya untuk menghapus spam. Peran ini hanya bisa diberikan
lewat SQL, tidak lewat aplikasi:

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

Butuh Node.js 26 dan pnpm. Basis data, migrasi, dan layanan embed tetap berjalan di Docker; hanya `web` yang
dijalankan langsung di laptop.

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

Salin `.env.example` ke `.env`. Nilai bawaan di bawah berasal dari `.env.example`, `compose.yaml`, dan `compose.dev.yaml`.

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
| `ANTHROPIC_API_KEY`                 | kosong                           | Kunci API Claude; kosong = Tanya mati, aplikasi tetap jalan                                                                                                  | `web`                          |
| `AI_MODEL`                          | `claude-haiku-5-5`               | Model untuk Tanya                                                                                                                                            | `web`                          |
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

Variabel yang diatur `compose.yaml` sendiri untuk `web` (bukan dari `.env`): `DB_HOST=db`, `DB_PORT=5432`,
`DB_NAME`, `DB_USER=kumpul_app`, `EMBED_URL=http://embed:8080`, `METRICS_PORT=9464`. Untuk `embed`:
`DB_HOST`, `DB_NAME`, `DB_USER=kumpul_worker`. Model embedding diatur lewat build argument `embed/Dockerfile`
(`EMBED_MODEL`, `EMBED_REVISION`, `EMBED_DTYPE` bawaan `fp32`, `EMBED_POOLING`, `EMBED_QUERY_PREFIX`, `EMBED_PASSAGE_PREFIX`;
lihat `embed/model.mjs`). Ubah dengan `--build-arg` lalu bangun ulang image; model harus menghasilkan vektor 384 dimensi.

## Pengujian

```bash
docker compose --profile test run --rm uji        # uji API (tests/api.test.mjs)
docker compose --profile test run --rm uji-db     # uji RLS dan hak role di database (tests/rls*.sql)

BASE_URL=http://localhost:3000 node tests/search-eval.mjs --split test   # evaluasi pencarian (45 dokumen; split uji 28 dari 40 kueri)
BASE_URL=http://localhost:3000 SMOKE_A=email:sandi SMOKE_B=email:sandi node tests/ai-smoke.mjs   # uji asap Tanya, memakai kunci API sungguhan
BASE_URL=http://localhost:3000 node tests/load.mjs --duration 120 --rate 5   # beban steady
BASE_URL=https://kumpul.mrramdn.com DEMO_A=email:sandi DEMO_B=email:sandi node tests/demo-check.mjs   # dua akun terhadap situs yang berjalan
```

| Perintah                  | Yang diuji                                                                                                                       |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `uji`                     | Health, dokumentasi API, akun, validasi, CRUD acara, hak pemilik, pendaftaran, catatan, pencarian, Tanya                         |
| `uji-db`                  | Kebijakan RLS, hak role, kuota AI, hak seminimal `kumpul_app`; berjalan dalam transaksi yang di-rollback                         |
| `search-eval.mjs`         | Hit@3 dan MRR untuk mode kata kunci, makna, dan gabungan pada korpus sintetis                                                    |
| `ai-smoke.mjs`            | Tanya dengan kunci sungguhan: sumber ada, jawaban tidak kosong, isolasi catatan antar akun; sitasi dan kuota hanya dicetak       |
| `load.mjs`                | Latensi p50/p95/p99 pada beban tetap                                                                                             |
| `demo-check.mjs`          | Dua akun terhadap situs yang berjalan: B mendapat 404 untuk catatan A, tamu 401; catatan uji dihapus lagi di akhir               |
| data contoh (`SEED_DEMO`) | `db/seed/demo.sql` mengisi acara contoh setiap `migrate` jalan selama belum ada akun yang bisa masuk; jangan dipakai di produksi |

Hasil lokal (laptop, Docker Compose, commit `8e69ee3`): uji API 28 dari 28 lulus; `uji-db` lulus seluruh
pemeriksaan RLS; beban 120 detik pada 5 permintaan per detik menghasilkan 600 permintaan tanpa galat dengan p50
34,71 ms, p95 63,15 ms, p99 80,79 ms.

Hasil produksi (https://kumpul.mrramdn.com, commit `e1430b8`, 10 Desember 2026): deploy sukses dan keenam container
sehat; `demo-check.mjs` 11 dari 11 skenario sesuai (B mendapat 404 untuk catatan A, tamu 401); uji asap Tanya lulus
(isolasi terjaga, perintah yang disisipkan di catatan diabaikan, pembatalan bekerja); beban 180 detik pada 5 req/s
dari laptop lewat Cloudflare menghasilkan 900 permintaan tanpa galat dan tanpa tantangan, p50 47,4 ms, p95 68,86 ms,
p99 88,9 ms, dan Prometheus mencatat 900 permintaan `kumpul-web` (tanpa `/api/health`) pada jendela itu. Penjelasan lengkap ada di
[docs/pengujian.md](docs/pengujian.md).

Workflow **Checks** di GitHub Actions menjalankan lint, typecheck, seluruh stack, `uji`, `uji-db`, uji persistensi,
pemeriksaan pemantauan, dan pemeriksaan kunci API pada setiap push ke `main` dan setiap pull request.

## API

Dokumentasi lengkap dan interaktif ada di `/api/docs`; spesifikasinya di `/api/openapi.json`
([src/lib/openapi.ts](src/lib/openapi.ts)).

| Method            | Path                                              | Keterangan                                                                                  |
| ----------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| GET               | `/api/health`                                     | Status web, database, dan antrean pengindeksan (200/503)                                    |
| POST              | `/api/users`                                      | Buat akun, langsung masuk                                                                   |
| DELETE            | `/api/users/me`                                   | Hapus akun sendiri beserta data miliknya                                                    |
| GET, POST, DELETE | `/api/session`                                    | Akun yang sedang masuk, masuk, keluar                                                       |
| GET               | `/api/me/events`                                  | Acara yang diselenggarakan dan diikuti                                                      |
| GET, POST         | `/api/events`                                     | Daftar acara (`when=upcoming\|past\|all`), buat acara                                       |
| GET, PUT, DELETE  | `/api/events/{id}`                                | Detail, ubah, hapus (ubah dan hapus: pemilik atau admin)                                    |
| GET               | `/api/events/{id}/similar`                        | Acara serupa menurut makna                                                                  |
| GET, POST         | `/api/events/{id}/registrations`                  | Daftar peserta, daftar ke acara                                                             |
| DELETE            | `/api/events/{id}/registrations/{registrationId}` | Batalkan pendaftaran sendiri, atau pemilik menghapus peserta                                |
| GET               | `/api/events/{id}/ics`, `/api/plans/{id}/ics`     | Berkas kalender (.ics) acara, atau rencana yang sudah ditetapkan (hanya peserta)            |
| GET, DELETE       | `/api/events/{id}/waitlist[/{entryId}]`           | Daftar tunggu acara penuh; keluar dari antrean                                              |
| GET               | `/api/events/{id}/ticket`                         | Tiket sendiri: kode acak dan tautan check-in (isi QR)                                       |
| GET               | `/api/events/{id}/attendance`                     | Daftar hadir dan persentasenya (pemilik acara, admin)                                       |
| POST, DELETE      | `/api/events/{id}/checkin[/{registrationId}]`     | Catat hadir lewat `ticket` atau `registrationId`; batalkan (pemilik acara, admin)           |
| POST              | `/api/ai/draft`                                   | Draf deskripsi acara atau rencana dari judul; memakai kuota AI harian                       |
| GET, POST         | `/api/notes`                                      | Daftar dan buat catatan pribadi                                                             |
| GET, PUT, DELETE  | `/api/notes/{id}`                                 | Baca, ubah, hapus catatan sendiri                                                           |
| GET               | `/api/search`                                     | Pencarian (`q`, `kind`, `mode=hybrid\|semantic\|keyword`)                                   |
| POST              | `/api/ask`                                        | Tanya: jawaban bertahap (SSE: sources, text, citation, done; refusal atau error bila gagal) |
| GET               | `/api/ai/quota`                                   | Sisa kuota pertanyaan hari ini                                                              |
| GET               | `/api/openapi.json?lang=id\|en`                   | Spesifikasi OpenAPI 3.1                                                                     |

Format respons: `{ "data": ... }` untuk sukses, `{ "error": { "code", "message", "fields" } }` untuk gagal. Jam
tanpa zona waktu (`2026-11-05T13:00`) dibaca sebagai WIB. Login memakai cookie HttpOnly `kumpul_session`; dari
terminal pakai `curl -c cookie.txt` untuk menyimpan dan `-b cookie.txt` untuk mengirimnya.

## Keamanan

- Catatan, indeks pencarian, dan pemakaian kuota dilindungi RLS di PostgreSQL; `web` berjalan sebagai `kumpul_app` yang tidak bisa
  melewati RLS, dan `embed` sebagai `kumpul_worker` dengan hak sempit.
- Password di-hash scrypt, cookie sesi HttpOnly hanya berisi token acak, semua query berparameter, kunci API
  hanya ada di server, dan jaringan `backend` tidak punya akses keluar.
- Kebijakan lengkap, pengujian, dan batas yang diketahui ada di [docs/keamanan.md](docs/keamanan.md).

## Pemantauan

`web` mengekspor metrik di port 9464 dan `embed` di port 8080 (keduanya internal). Prometheus mengambilnya setiap
15 detik, dan Grafana menampilkan dashboard **Kumpul: layanan web** (uid `kumpul`) di `/grafana/`. Akses Grafana
memerlukan login; akses anonim dan dashboard publik dimatikan. Detailnya ada di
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

- **Checks** (`.github/workflows/checks.yml`) berjalan pada setiap push ke `main` dan setiap pull request: lint, typecheck, dan
  format; lalu job stack di `ubuntu-latest` dan `ubuntu-24.04-arm` yang membangun stack, menjalankan `uji`,
  `uji-db`, uji persistensi, pemeriksaan pemantauan, dan pemeriksaan kunci API. Pada pull request, job upgrade
  memulai dari versi `main` lalu naik ke cabang ini.
- **Deploy** (`.github/workflows/deploy.yml`) berjalan setelah Checks lulus di `main`: membangun lima image
  (`web`, `db`, `embed`, `prometheus`, `grafana`) bertag commit, mengirimnya ke GitHub Container Registry, lalu
  masuk ke VPS lewat SSH. Kunci SSH-nya hanya bisa menjalankan satu perintah, skrip deploy di server dengan argumen `kumpul <commit>`, yang
  menjalankan commit itu dengan `docker compose up --wait`.
- Secret deploy disimpan di GitHub Environment `production`, yang hanya boleh dipakai branch `main`.
- Di server (arm64), nginx menerima HTTPS (Cloudflare di depan, sertifikat Let's Encrypt) dan meneruskan ke
  port lokal web. Database tidak punya port di host. nginx membatasi percobaan masuk dan pembuatan akun per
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
│   ├── migrations/         # 0001_baseline ... 0007_ai_refund_day
│   ├── init/               # 00_roles.sql
│   └── seed/               # demo.sql (data contoh)
├── embed/                  # service embed: server.mjs, indexer.mjs, model.mjs
├── monitoring/
│   ├── prometheus/         # image dan prometheus.yml
│   └── grafana/            # image, provisioning, dashboards/kumpul.json
├── src/
│   ├── app/                # halaman (/, /acara/baru, /acara/[id], /cari, /catatan, /tanya, /saya, /masuk, /daftar, /tentang, /api/docs) dan route API
│   ├── components/         # komponen antarmuka (design system Raster)
│   ├── i18n/               # teks Indonesia dan Inggris
│   ├── lib/                # database, query SQL, pencarian, AI dan kuota, akun dan sesi, validasi, log, metrik, OpenAPI
│   └── proxy.ts            # mengarahkan halaman yang butuh akun ke /masuk
├── tests/                  # api.test.mjs, rls*.sql, search-eval, ai-smoke, load, demo-check
├── docs/                   # arsitektur, pengujian, keamanan, pemantauan
└── .github/workflows/      # Checks dan Deploy
```

## Berkontribusi

Fork repository ini, buat branch, commit dengan identitas Git masing-masing, lalu buka pull request ke `main`.
Checks harus lulus sebelum di-merge; deploy berjalan otomatis setelah merge.

## Batasan saat ini

- Email belum diverifikasi saat membuat akun, dan pendaftaran akun tidak dibatasi lajunya di aplikasi (di
  produksi dibatasi nginx).
- Identitas untuk RLS ditetapkan oleh lapisan web: siapa pun yang bisa menjalankan SQL sebagai `kumpul_app` dapat
  memilih identitas. Superuser dan cadangan membaca seluruh data; `embed` membaca teks semua acara dan catatan di indeks pencarian.
- Kepemilikan acara dijaga di kode aplikasi; RLS saat ini melindungi catatan, indeks pencarian, dan kuota.
- Teks yang diambil untuk Tanya, termasuk catatan pribadi bila kotaknya dicentang, dikirim ke penyedia AI.
- Pencarian belum bisa memisahkan kueri tanpa jawaban: tidak ada ambang yang membuat kueri semacam itu kosong.
  Pada split uji lokal (laptop, Docker Compose, commit `2763877`), hit@3 parafrasa mode gabungan 0,71 (di bawah target 0,8).
- `/api/health` menampilkan jumlah antrean pengindeksan.
- Pengukuran produksi terbatas (satu beban 180 detik pada 5 req/s dari satu laptop, dua akun uji, tiga panggilan
  Tanya); perilaku saat `embed` mati dan biaya per hari belum diukur. Target hit@3 parafrasa 0,8 belum tercapai
  (0,71).
