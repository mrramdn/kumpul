# Arsitektur Kumpul

Ringkasan service, port, dan volume ada di [README](../README.md#arsitektur). Dokumen ini menjelaskan jalur request
(termasuk pencarian dan Tanya), model data, migrasi, embedding dan pencarian hibrida, serta alasan di balik pilihan
teknisnya.

## Jalur request

Di laptop, browser langsung ke container `web`. Di server, request lewat Cloudflare dan nginx dulu, lalu ke container
yang sama.

```mermaid
flowchart LR
  subgraph laptop[Laptop]
    B1[Browser] -->|http://localhost:3000| W1[web]
  end
  subgraph server[Server: kumpul.mrramdn.com]
    B2[Browser] -->|HTTPS| CF[Cloudflare<br/>DNS + proxy]
    CF -->|HTTPS :443| NX[nginx<br/>TLS, rate limit login]
    NX -->|http://127.0.0.1:3450| W2[web]
  end
  W1 -->|db:5432| D1[(db)]
  W2 -->|db:5432| D2[(db)]
```

`web` adalah satu proses Next.js yang melayani dua hal: halaman (dirender di server, membaca database langsung) dan
REST API di `/api/...` (dipakai browser untuk semua perubahan data). `web` menghubungi `db` lewat nama service `db`
yang di-resolve oleh DNS internal Docker. Dengan `compose.yaml`, port 5432 tidak dibuka ke host; hanya `compose.dev.yaml` (untuk `pnpm dev`) membukanya di 127.0.0.1.

Selain `web` dan `db`, stack memuat `migrate` (menyiapkan skema, lihat [Migrasi](#migrasi-dan-sidecar-migrate)),
`embed` (mengubah teks menjadi vektor), `prometheus`, dan `grafana`. `web` memanggil `embed` lewat HTTP di jaringan
`backend` yang internal, jadi teks pengguna tidak dikirim ke luar server untuk dibuat embedding-nya. Hanya Tanya yang
memanggil layanan luar, yaitu Claude API.

```mermaid
flowchart LR
  B[Browser] --> W[web]
  W -->|SQL sebagai kumpul_app| D[(db)]
  W -->|POST /embed| E[embed]
  E -->|SQL sebagai kumpul_worker| D
  W -.->|HTTPS, hanya Tanya| C[Claude API]
  M[migrate] -->|SQL sebagai kumpul| D
  P[prometheus] -->|scrape :9464| W
  P -->|scrape :8080| E
  G[grafana] --> P
```

## Contoh: mendaftar ke acara

```mermaid
sequenceDiagram
  participant B as Browser
  participant W as web (Next.js)
  participant D as db (PostgreSQL)
  B->>W: POST /api/events/{id}/registrations (cookie kumpul_session)
  W->>D: SELECT user FROM sessions JOIN users WHERE token_hash = sha256(cookie)
  D-->>W: akun yang sedang masuk
  W->>D: BEGIN; SELECT ... FROM events WHERE id = $1 FOR UPDATE
  Note over W,D: baris acara dikunci, jadi dua pendaftaran<br/>bersamaan tidak bisa melewati kuota
  W->>D: cek sudah terdaftar, cek kuota, INSERT INTO registrations
  W->>D: COMMIT
  W-->>B: 201 { data: pendaftaran }
  Note over W: satu baris log JSON: method, path, status, durasi
```

Kalau ada aturan yang dilanggar, transaksi dibatalkan dan API membalas 409 (`ALREADY_REGISTERED`, `EVENT_FULL`,
`EVENT_ENDED`). Kalau database tidak bisa dihubungi, pool koneksi menyerah setelah 3 detik dan API membalas 503.

## Contoh: pencarian dan Tanya

Pencarian (`GET /api/search`) dan Tanya (`POST /api/ask`) memakai jalur yang sama sampai hasil pencarian, lalu
Tanya meneruskan hasilnya ke model.

```mermaid
sequenceDiagram
  participant B as Browser
  participant W as web (Next.js)
  participant E as embed
  participant D as db (PostgreSQL)
  participant C as Claude API
  B->>W: POST /api/ask { question, includeNotes } (cookie kumpul_session)
  W->>D: ai_consume(batas akun, batas total)
  D-->>W: ok, user_limit, atau global_limit
  W->>E: POST /embed { texts: [pertanyaan], kind: query }
  E-->>W: vektor 384 dimensi (null bila embed mati: hanya kata kunci)
  W->>D: BEGIN; set_config app.user_id; pencarian hibrida; COMMIT
  Note over W,D: RLS menyaring dokumen, jadi catatan akun lain<br/>tidak pernah sampai ke web
  W->>C: messages.stream dengan blok search_result dan citations aktif
  Note over W,D: koneksi database sudah dikembalikan ke pool,<br/>tidak ada yang tertahan selama aliran
  C-->>W: teks dan sitasi bertahap
  W-->>B: SSE: sources, text, citation, done
  W->>D: ai_record(token masukan dan keluaran); ai_refund bila gagal sebelum ada jawaban
```

Langkahnya, sesuai `src/app/api/ask/route.ts`:

1. **Kuota.** Sebelum kuota: tanpa `ANTHROPIC_API_KEY` API langsung membalas 503 `AI_UNAVAILABLE` tanpa memakai kuota, dan pertanyaan divalidasi (paling banyak 500 karakter). `ai_consume` memakai satu kuota dan menjawab `ok`, `user_limit`, atau `global_limit`. Dua batas terakhir
   menjadi 429 (`AI_QUOTA_EXCEEDED`, `AI_BUSY`). Bagian lain aplikasi tetap berjalan tanpa kunci itu.
2. **Embedding kueri.** `web` meminta vektor ke `embed` dengan batas waktu 2 detik. Kalau gagal, pencarian turun ke
   mode kata kunci.
3. **Pencarian di bawah RLS.** `searchDocuments` berjalan di dalam `withUser`: satu transaksi pendek dengan
   `set_config('app.user_id', ..., true)`. Jenis dokumen hanya `event`, ditambah `note` bila pengguna mencentang
   `includeNotes`. Enam dokumen teratas dipakai.
4. **Claude API.** Dokumen dikirim sebagai blok `search_result` dengan `citations: { enabled: true }`, seolah-olah hasil
   dari alat `search_workspace` yang sudah dipanggil (`tool_choice: none`, model hanya menjawab). Model dibatasi
   `AI_MODEL` (bawaan `claude-haiku-5-5`) dan `AI_EFFORT` (bawaan `low`). Isi dokumen diperlakukan sebagai data, bukan
   perintah.
5. **Aliran SSE.** Jawaban dikirim sebagai event `sources`, `text`, `citation`, lalu `done`; ada juga `refusal`,
   `truncated`, dan `error`. Error sebelum aliran dimulai berupa JSON biasa. Detak `: tetap terhubung` dikirim tiap
   15 detik, dan pembatalan oleh browser menghentikan panggilan ke model.
6. **Catat token.** Setelah aliran selesai, `ai_record` menambah jumlah panggilan dan token ke `ai_token_usage`.
   Kuota dikembalikan (`ai_refund`, untuk hari saat kuota dipakai) bila tidak ada dokumen yang cocok pencarian atau panggilan gagal sebelum ada jawaban (tidak dikembalikan bila pengguna membatalkan setelah jawaban mulai ditulis). Bila pengguna sudah pergi selama pencarian, model tidak dipanggil dan kuota dikembalikan.

Semua pekerjaan database (langkah 1 sampai 3) selesai sebelum model dipanggil, dan langkah 6 memakai transaksi
barunya sendiri. Selama jawaban ditulis, tidak ada koneksi database yang tertahan; pool tidak habis walaupun banyak
jawaban sedang mengalir.

## Model data

```mermaid
erDiagram
  users ||--o{ sessions : "masuk"
  users ||--o{ events : "membuat"
  users ||--o{ registrations : "mendaftar"
  users ||--o{ notes : "menulis"
  users ||--o{ search_documents : "memiliki"
  events ||--o{ registrations : "punya peserta"
  events |o--o{ notes : "dikaitkan"
  events ||--o| search_documents : "diindeks (trigger)"
  notes ||--o| search_documents : "diindeks (trigger)"
  users {
    uuid id PK
    varchar name
    varchar email UK
    text password_hash "scrypt, NULL untuk akun contoh"
    boolean is_admin
  }
  sessions {
    char token_hash PK "SHA-256 token cookie"
    uuid user_id FK
    timestamptz expires_at
  }
  events {
    uuid id PK
    uuid owner_id FK
    varchar title
    varchar host
    text description
    varchar location
    timestamptz starts_at
    timestamptz ends_at "harus setelah starts_at"
    integer capacity "NULL = tidak dibatasi"
  }
  registrations {
    uuid id PK
    uuid event_id FK
    uuid user_id FK
    timestamptz created_at
  }
  notes {
    uuid id PK
    uuid owner_id FK
    varchar title
    text body "paling banyak 4000 karakter"
    uuid event_id FK "NULL bila tidak dikaitkan"
    timestamptz updated_at
  }
  search_documents {
    uuid id PK
    text kind "event, note, plan"
    uuid ref_id "id acara atau catatan"
    uuid owner_id FK
    text visibility "public, private, members"
    text title
    text body
    text content_hash
    tsvector tsv "dihasilkan, bahasa indonesian"
    vector embedding "384 dimensi, NULL sampai diisi"
    text embedding_model
  }
  ai_usage {
    uuid user_id PK "tanpa foreign key"
    date day PK "hari WIB"
    int requests
  }
  ai_token_usage {
    date day PK
    text kind PK "ask, draft"
    text model PK
    int calls
    bigint input_tokens
    bigint output_tokens
  }
  schema_migrations {
    text version PK "nama file migrasi"
    timestamptz applied_at
  }
```

Semua foreign key memakai `ON DELETE CASCADE`: menghapus akun ikut menghapus acara, catatan, pendaftaran, sesi, dan
dokumen pencariannya; menghapus acara ikut menghapus pesertanya. Satu pengecualian: `notes.event_id` memakai
`ON DELETE SET NULL`, jadi catatan tetap ada dan hanya kaitannya yang lepas. `UNIQUE (event_id, user_id)` menjaga satu
akun hanya terdaftar sekali per acara, walaupun pengecekan di aplikasi terlewat.

Catatan per tabel baru:

- **`notes`**: catatan pribadi. Row Level Security aktif dan dipaksakan (`FORCE`); satu kebijakan `notes_owner` hanya
  mengizinkan baris dengan `owner_id` sama dengan pengguna transaksi, untuk semua perintah.
- **`search_documents`**: satu baris per acara atau catatan, berisi teks, `tsvector` untuk kata kunci, dan embedding
  pgvector. Trigger pada `events` dan `notes` menjaganya lewat fungsi `search_doc_upsert`, jadi tidak ada jalur tulis
  di aplikasi yang bisa lupa memperbarui indeks. Embedding dikosongkan hanya bila `content_hash` berubah. Acara
  `public`; catatan `private`, terlihat hanya oleh pemiliknya (kebijakan `search_read`). Nilai `plan` dan `members`
  dicadangkan untuk rilis berikutnya. Indeks: GIN pada `tsv`, HNSW (`vector_cosine_ops`) pada `embedding`, dan indeks
  parsial untuk baris yang belum punya embedding.
- **`ai_usage`**: jumlah pertanyaan per akun per hari (hari dalam WIB). Tanpa foreign key ke `users`, jadi menghapus
  akun lalu membuat yang baru tidak mengembalikan kuota hari itu. Aplikasi hanya boleh membaca baris miliknya; menulis
  lewat `ai_consume` dan `ai_refund` (`SECURITY DEFINER`, memakai `app_user_id()`).
- **`ai_token_usage`**: jumlah panggilan dan token per hari, jenis, dan model, untuk menghitung biaya. Tidak terhubung
  ke akun mana pun. Tanpa kebijakan dan tanpa hak langsung; hanya `ai_record` yang bisa mengisinya.
- **`schema_migrations`**: daftar migrasi yang sudah dijalankan, dibuat oleh `migrate` (bagian berikut).

Peran database dipisah menurut kebutuhan: `kumpul` (pemilik, dipakai migrasi), `kumpul_app` (dipakai `web`; bukan
superuser, tanpa `BYPASSRLS`, batas 20 koneksi), dan `kumpul_worker` (pengindeks di `embed`; membaca kolom teks
`search_documents` dan hanya mengubah kolom embedding; batas 4 koneksi). Identitas untuk RLS dikirim `web` per
transaksi lewat `withUser` (`set_config('app.user_id', id, true)`), dan kebijakan membacanya dengan `app_user_id()`.

## Migrasi dan sidecar `migrate`

Skema tidak lagi dimuat lewat `/docker-entrypoint-initdb.d`, yang hanya berjalan pada volume kosong. Service `migrate`
(`db/migrate.sh`) berjalan setiap stack dinyalakan, dan `web`, `embed`, dan `uji-db` menunggunya sehat. Urutannya:

1. Menunggu `db` siap (sampai 120 detik).
2. Menjalankan `db/roles.sql`: membuat atau memperbarui peran dengan password dari `APP_DB_PASSWORD` dan
   `WORKER_DB_PASSWORD`.
3. Mengambil kunci penasihat (`pg_advisory_lock`), membuat `schema_migrations` bila belum ada, lalu menjalankan tiap
   `db/migrations/*.sql` yang belum tercatat, masing-masing dalam satu transaksi bersama baris pencatatannya.
4. Bila `SEED_DEMO=1` dan belum ada akun dengan password, mengisi data contoh.

Migrasi yang sudah ada: `0001_baseline` (tabel awal), `0002_access` (hak akses `kumpul_app`/`kumpul_worker` dan fungsi `app_user_id()`), `0003_notes`,
`0004_search`, `0005_ai_usage`, `0006_hardening`, `0007_ai_refund_day`. Migrasi yang gagal membatalkan transaksinya, jadi tidak ada skema
setengah jadi. Database lama dari rilis sebelumnya naik ke skema terbaru tanpa kehilangan data; CI memeriksanya
dengan menaikkan stack dari `main`.

**Mengapa skripnya tidak pernah keluar.** Service ini berstatus sehat bila `/tmp/migrated` ada. Kalau skrip keluar,
kebijakan restart Docker menjalankannya lagi terus-menerus, dan `docker compose up --wait` menunggu selamanya karena
container yang sudah keluar tidak pernah menjadi sehat. Maka setelah selesai skrip tetap hidup (`tail -f /dev/null`,
dengan `trap` supaya SIGTERM langsung menghentikannya). Bila gagal, skrip membuat `/tmp/failed` dan container tetap
hidup dalam keadaan tidak sehat, sehingga kegagalan terlihat jelas dan log-nya bisa dibaca.

## Embedding dan pencarian hibrida

**Embedding.** Service `embed` memuat model `granite-embedding-97m-multilingual-r2` (presisi fp32, 384 dimensi) dengan
transformers.js. Ia punya dua tugas: melayani `POST /embed` (kueri dari `web`; `/health` dan `/metrics` untuk status)
dan menjalankan loop pengindeks sebagai `kumpul_worker`, yang mengambil 16 dokumen tanpa embedding (atau dengan
`embedding_model` lain), mengisi kolom embedding, dan mengubah baris hanya bila `content_hash` masih sama. Jadi acara
atau catatan baru bisa dicari dengan kata kunci seketika, dan dengan makna beberapa saat kemudian. `/api/health`
menampilkan jumlah antrean yang belum diindeks. Bila `embed` mati, pencarian turun ke kata kunci.

Presisi q8 dan int8 tidak dipakai karena menghasilkan vektor yang rusak pada transformers.js 4.3.2 (kemiripan 0,999
antara kalimat yang tidak berhubungan); fp32 memberi hasil yang wajar.

**Pencarian hibrida.** `src/lib/search.ts` menggabungkan dua peringkat dalam satu query SQL:

- kata kunci: full-text search PostgreSQL (konfigurasi `indonesian`), diurutkan `ts_rank_cd`, 30 teratas;
- makna: jarak kosinus pgvector (indeks HNSW), 30 teratas, dengan ambang kemiripan minimum `SEARCH_MIN_SIMILARITY`
  (0,8).

Keduanya digabung dengan reciprocal rank fusion (RRF): skor dokumen adalah jumlah `bobot / (k + peringkat)` dari tiap
daftar. Bobot peringkat makna 1, bobot kata kunci `SEARCH_KEYWORD_WEIGHT` (0,1), dan `k` adalah `SEARCH_RRF_K` (5).
Tidak ada filter visibilitas di SQL: RLS pada `search_documents` yang menentukan dokumen mana yang terlihat, di dalam
pencarian kata kunci maupun vektor. Karena filter RLS diterapkan setelah pemindaian HNSW, `hnsw.iterative_scan` diatur
`strict_order` supaya pemindaian berlanjut sampai hasil cukup.

**Mengapa k = 5 dan bobot 0,1.** Kemiripan model ini berkumpul di kisaran 0,77 sampai 0,85, jadi selisih peringkat
makna kecil. Dengan RRF biasa (k = 60, bobot kata kunci 1), kecocokan kata kunci pada kata umum mengalahkan hasil
makna terbaik. Nilai dipilih dari kueri dev saja (kisi k 60/20/10/5/2 dan bobot 1/0,5/0,3/0,2/0,1; aturan: MRR
terbaik, lalu k yang lebih besar), lalu diuji pada kueri test yang tidak dipakai untuk memilih. Hasil lokal
(laptop, Docker Compose, commit `2763877`, 45 dokumen sintetis, 21 kueri test yang punya jawaban):

| Mode                        | hit@3 | MRR  | hit@3 parafrasa |
| --------------------------- | ----- | ---- | --------------- |
| Kata kunci saja             | 0,38  | 0,38 | 0,00            |
| Hibrida, k = 5, bobot 0,1   | 0,90  | 0,86 | 0,71            |
| Hibrida, RRF biasa (k = 60) | 0,76  | 0,76 | 0,29            |

Batasnya: tidak ada ambang yang memisahkan kueri tanpa jawaban (tingkat hasil salah 1,0 untuk makna dan hibrida), dan
hit@3 parafrasa 0,71 belum mencapai target 0,8. Rincian metode dan keluaran mentah ada di
[docs/pengujian.md](pengujian.md). Hasil produksi (commit `e1430b8`, 10 Desember 2026) ada di bagian 14 dokumen itu:
enam container sehat, migrasi 0001-0007 tercatat, pemeriksaan dua akun 11 dari 11 sesuai, dan 900 permintaan pada
5 req/s dengan p95 68,86 ms di sisi klien. Hasil pencarian di atas hanya diukur lokal.

## Keputusan desain

| Keputusan                                     | Alasan                                                                                                                                                                                 |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Halaman dan API dalam satu service Next.js    | Satu image dan satu container lebih sederhana dioperasikan; API tetap terpisah di `/api` dan terdokumentasi, jadi bisa dipakai klien lain.                                             |
| SQL ditulis langsung dengan `pg`, tanpa ORM   | Query terlihat apa adanya dan bisa dibaca bersama skemanya; semua nilai tetap lewat parameter `$1`, `$2`.                                                                              |
| Id UUID                                       | Alamat acara tidak bisa ditebak berurutan (`/acara/1`, `/acara/2`, ...).                                                                                                               |
| Sesi disimpan di database                     | Keluar benar-benar mencabut sesi, dan sesi tetap berlaku setelah container dibuat ulang.                                                                                               |
| Jaringan `backend` dibuat `internal`          | Database tidak punya jalan keluar ke internet dan tidak bisa membuka port.                                                                                                             |
| Tanpa cache (Redis)                           | Data kecil dan sisa kuota harus selalu terbaru; cache belum sebanding dengan risiko data basi.                                                                                         |
| Migrasi bertahap lewat service `migrate`      | Skema berubah di rilis ini; `initdb.d` hanya berjalan pada volume kosong. Migrasi tercatat di `schema_migrations` dan berjalan sekali.                                                 |
| Service `migrate` tidak pernah keluar         | Supaya restart policy tidak mengulangnya dan `up --wait` tidak menunggu selamanya; gagal tampak sebagai container tidak sehat.                                                         |
| Keamanan catatan di database (RLS)            | Aturan "hanya pemilik" tetap berlaku walaupun ada query aplikasi yang lupa menyaring; pencarian pun tidak bisa membocorkannya.                                                         |
| Tiga peran database                           | `kumpul_app` tanpa `BYPASSRLS`, `kumpul_worker` hanya mengisi embedding, `kumpul` (pemilik/superuser) untuk migrasi dan pencadangan, tidak dipakai `web`: hak sekecil yang dibutuhkan. |
| pgvector di PostgreSQL, bukan database vektor | Satu database untuk semua; RLS ikut berlaku pada pencarian vektor, dan tidak ada data yang disalin ke sistem lain.                                                                     |
| Embedding di service sendiri (`embed`)        | Teks pengguna tidak keluar dari server; model multibahasa yang berjalan di CPU cukup untuk data sekecil ini.                                                                           |
| Pencarian hibrida RRF dengan k = 5, bobot 0,1 | Dipilih dari pengukuran pada kueri dev dan diuji pada kueri test (lihat bagian pencarian hibrida).                                                                                     |
| Tanya memakai `search_result` dan sitasi      | Jawaban hanya dari dokumen yang boleh dilihat penanya, dengan nomor sumber yang bisa diperiksa.                                                                                        |
| Tanya: tidak ada koneksi database saat aliran | Pekerjaan database selesai sebelum model dipanggil, jadi jawaban yang lambat tidak menghabiskan pool.                                                                                  |
| Kuota Tanya di database, hari WIB             | Penghitungan atomik (kunci penasihat) dan tahan restart `web`; fitur ini hanya demo, jadi dibatasi 10 per akun dan 300 total per hari.                                                 |

## Batas keamanan

- Rahasia aplikasi ada di `.env` (lokal) dan berkas `.env` di server; secret deploy di GitHub Environment `production`. Repository hanya berisi `.env.example`.
- Password akun disimpan sebagai hash scrypt dengan salt acak; cookie sesi HttpOnly hanya berisi token acak.
- Hak akses dicek di server: hanya pemilik acara atau admin yang bisa mengubah dan menghapus, akun lain mendapat 403.
  Peran admin hanya bisa diberikan lewat SQL.
- Email peserta hanya terlihat oleh pemilik acara dan admin.
- Container `web` berjalan sebagai user biasa (`node`), bukan root.
- Di server, nginx membatasi percobaan masuk dan pembuatan akun per alamat.
- Catatan dan dokumen pencarian dilindungi RLS di database, bukan hanya di kode aplikasi.
- Batas yang diketahui: identitas RLS dikirim oleh `web`, jadi siapa pun yang bisa menjalankan SQL sebagai `kumpul_app`
  dapat memilih identitas; superuser dan cadangan membaca semua data; pengindeks membaca teks semua dokumen pencarian, termasuk catatan pribadi; kepemilikan acara dijaga di kode
  aplikasi; teks hasil pencarian untuk Tanya (termasuk catatan pribadi bila pengguna mencentang pilihannya) dikirim ke
  penyedia AI; pendaftaran akun tidak dibatasi lajunya di aplikasi (di server dibatasi nginx); `/api/health` menampilkan jumlah antrean indeks tanpa login.
