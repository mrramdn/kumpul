# Arsitektur Kumpul

Ringkasan service, port, dan volume ada di [README](../README.md#arsitektur). Dokumen ini membahas jalur request,
termasuk pencarian dan Tanya, model data, migrasi, embedding dan pencarian hibrida, serta alasan pilihan teknisnya.

## Jalur request

Di laptop, browser langsung terhubung ke container `web`. Di server, request melewati Cloudflare dan nginx lebih dulu,
lalu sampai ke container yang sama.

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

`web` adalah satu proses Next.js dengan dua fungsi. Fungsi pertama adalah merender halaman di server dengan membaca
database secara langsung. Fungsi kedua adalah melayani REST API di `/api/...`, yang dipakai browser untuk semua
perubahan data. `web` menghubungi `db` lewat nama service `db`, yang di-resolve oleh DNS internal Docker. Dengan
`compose.yaml`, port 5432 tidak dibuka ke host. Hanya `compose.dev.yaml` (untuk `pnpm dev`) yang membukanya di
127.0.0.1.

Selain `web` dan `db`, stack berisi `migrate` untuk menyiapkan skema (lihat
[Migrasi](#migrasi-dan-sidecar-migrate)), `embed` untuk mengubah teks menjadi vektor, `prometheus`, dan `grafana`.
`web` memanggil `embed` lewat HTTP di jaringan `backend` yang internal, sehingga teks pengguna tidak dikirim ke luar
server untuk dibuat embedding-nya. Layanan luar hanya dipanggil oleh Tanya dan draf AI, yaitu Claude API.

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

Bila akun sudah terdaftar, sudah ada di daftar tunggu, atau acaranya sudah selesai, transaksi dibatalkan dan API
membalas 409 (`ALREADY_REGISTERED`, `ALREADY_WAITLISTED`, `EVENT_ENDED`). Bila kuota sudah penuh, baris dimasukkan ke
`event_waitlist`, bukan ke `registrations`, dan API tetap membalas 201 dengan `status: "waitlisted"`. Saat ada kursi
kosong karena pembatalan, kapasitas dinaikkan, atau akun peserta dihapus, `promoteWaitlist` (`src/lib/events.ts`)
memindahkan orang dari daftar tunggu ke pendaftar menurut urutan `created_at`. Pemindahan ini terjadi di transaksi
yang sama, dengan baris acara masih terkunci. Acara yang sudah selesai tidak menaikkan siapa pun. Bila database tidak
dapat dihubungi, pool koneksi menyerah setelah 3 detik dan API membalas 503.

## Contoh: pencarian dan Tanya

Pencarian (`GET /api/search`) dan Tanya (`POST /api/ask`) melewati jalur yang sama sampai hasil pencarian. Setelah
itu Tanya meneruskan hasilnya ke model.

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

Langkah-langkahnya mengikuti `src/app/api/ask/route.ts`:

1. Pemeriksaan awal dan kuota. Tanpa `ANTHROPIC_API_KEY`, API langsung membalas 503 `AI_UNAVAILABLE` tanpa memakai
   kuota. Pertanyaan divalidasi dengan panjang paling banyak 500 karakter. Setelah itu `ai_consume` memakai satu kuota
   dan menjawab `ok`, `user_limit`, atau `global_limit`. Dua jawaban terakhir diubah menjadi 429 (`AI_QUOTA_EXCEEDED`,
   `AI_BUSY`). Bagian lain aplikasi tetap berjalan tanpa kunci API.
2. Embedding kueri. `web` meminta vektor ke `embed` dengan batas waktu 2 detik. Bila gagal, pencarian turun ke mode
   kata kunci.
3. Pencarian di bawah RLS. `searchDocuments` berjalan di dalam `withUser`, yaitu satu transaksi pendek dengan
   `set_config('app.user_id', ..., true)`. Jenis dokumen yang dicari hanya `event`, ditambah `note` bila pengguna
   mencentang `includeNotes`. Dokumen rencana tidak dipakai oleh Tanya. Enam dokumen teratas diteruskan ke model.
4. Claude API. Dokumen dikirim sebagai blok `search_result` dengan `citations: { enabled: true }`, seolah-olah hasil
   dari alat `search_workspace` yang sudah dipanggil (`tool_choice: none`, model hanya menjawab). Model diatur oleh
   `AI_MODEL` (bawaan `claude-haiku-5-5`) dan `AI_EFFORT` (bawaan `low`). Isi dokumen diperlakukan sebagai data, bukan
   perintah.
5. Aliran SSE. Jawaban dikirim sebagai event `sources`, `text`, `citation`, lalu `done`. Event lain yang mungkin
   muncul adalah `refusal`, `truncated`, dan `error`. Error sebelum aliran dimulai dikirim sebagai JSON biasa. Detak
   `: tetap terhubung` dikirim setiap 15 detik, dan pembatalan dari browser menghentikan panggilan ke model.
6. Pencatatan token. Setelah aliran selesai, `ai_record` menambah jumlah panggilan dan token ke `ai_token_usage`.
   Kuota dikembalikan dengan `ai_refund` untuk hari saat kuota dipakai, bila tidak ada dokumen yang cocok atau
   panggilan gagal sebelum ada jawaban. Kuota tidak dikembalikan bila pengguna membatalkan setelah jawaban mulai
   ditulis. Bila pengguna sudah pergi selama pencarian, model tidak dipanggil dan kuota dikembalikan.

Semua pekerjaan database pada langkah 1 sampai 3 selesai sebelum model dipanggil, dan langkah 6 memakai transaksi
baru. Selama jawaban ditulis, tidak ada koneksi database yang tertahan, sehingga pool tidak habis walaupun banyak
jawaban sedang mengalir.

Draf AI (`POST /api/ai/draft`, `src/app/api/ai/draft/route.ts`) memakai kuota yang sama. Endpoint ini memanggil model
satu kali tanpa pencarian, dengan batas waktu 45 detik dan tanpa percobaan ulang. Kuota dikembalikan bila panggilan
gagal, ditolak, atau tidak menghasilkan draf yang dapat dipakai. Token dicatat di `ai_token_usage` dengan jenis
`draft`.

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

Migrasi `0008_plans` dan `0009_waitlist_checkin` menambah tabel rencana, daftar tunggu, dan kolom tiket. Diagram
berikut hanya memuat tabel dan kolom baru tersebut.

```mermaid
erDiagram
  users ||--o{ plans : "membuat"
  plans ||--o{ plan_participants : "punya peserta"
  plans ||--o{ plan_removed : "mengeluarkan"
  plans ||--o{ plan_slots : "usulan waktu"
  plans ||--o{ plan_places : "usulan tempat"
  plan_slots ||--o{ plan_availability : "dijawab"
  plan_places ||--o{ plan_place_votes : "dipilih"
  plans |o--o| events : "diterbitkan sebagai"
  plans |o--o{ notes : "dikaitkan"
  events ||--o{ event_waitlist : "antrean"
  plans {
    uuid id PK
    uuid owner_id FK
    varchar title
    text description "paling banyak 2000 karakter"
    text status "open, final"
    uuid final_slot_id FK "wajib bila final"
    uuid final_place_id FK
    uuid event_id FK "NULL sampai diterbitkan"
  }
  plan_participants {
    uuid plan_id PK
    uuid user_id PK
  }
  plan_slots {
    uuid id PK
    uuid plan_id FK
    timestamptz starts_at
    timestamptz ends_at
  }
  plan_places {
    uuid id PK
    uuid plan_id FK
    varchar name
    varchar detail
    uuid created_by FK
  }
  plan_availability {
    uuid slot_id PK
    uuid user_id PK
    uuid plan_id FK
    text answer "yes, maybe, no"
  }
  plan_place_votes {
    uuid place_id PK
    uuid user_id PK
    uuid plan_id FK
  }
  event_waitlist {
    uuid id PK
    uuid event_id FK
    uuid user_id FK
    timestamptz created_at "urutan antrean"
  }
  registrations {
    text ticket UK "32 karakter heksadesimal"
    timestamptz checked_in_at "NULL bila belum hadir"
  }
```

Foreign key pada umumnya memakai `ON DELETE CASCADE`. Menghapus akun ikut menghapus acara, rencana, catatan,
pendaftaran, sesi, dan dokumen pencariannya, dan menghapus acara ikut menghapus peserta dan antreannya. Ada beberapa
pengecualian yang memakai `ON DELETE SET NULL`: `notes.event_id` dan `notes.plan_id` (catatan tetap ada dan hanya
kaitannya yang lepas), `plans.event_id` (rencana tetap ada bila acaranya dihapus), `plans.final_place_id`, dan `plan_places.created_by`.
`UNIQUE (event_id, user_id)` menjaga satu akun hanya terdaftar sekali per acara walaupun pengecekan di aplikasi
terlewat. Constraint yang sama ada pada `event_waitlist`.

Keterangan per tabel:

- `notes` berisi catatan pribadi. Row Level Security aktif dan dipaksakan (`FORCE`). Satu kebijakan, `notes_owner`,
  hanya mengizinkan baris dengan `owner_id` sama dengan pengguna transaksi, untuk semua perintah. Catatan boleh
  dikaitkan dengan satu acara atau satu rencana, tidak keduanya (`notes_single_link`).
- `search_documents` berisi satu baris per acara, catatan, atau rencana. Setiap baris memuat teks, `tsvector` untuk
  kata kunci, dan embedding pgvector. Trigger pada `events`, `notes`, `plans`, dan `plan_places` menjaganya lewat
  fungsi `search_doc_upsert`, sehingga tidak ada jalur tulis di aplikasi yang bisa lupa memperbarui indeks. Embedding
  hanya dikosongkan bila `content_hash` berubah. Acara berstatus `public`, catatan `private` dan hanya terlihat oleh
  pemiliknya, dan rencana `members` dan hanya terlihat oleh pesertanya (kebijakan `search_read`). Dokumen rencana
  berisi judul, deskripsi, dan nama tempat yang diusulkan. Indeksnya adalah GIN pada `tsv`, HNSW (`vector_cosine_ops`)
  pada `embedding`, dan indeks parsial untuk baris yang belum punya embedding.
- `plans` dan enam tabel pendampingnya menyimpan rencana. Ketujuh tabel memakai RLS yang dipaksakan. Peserta membaca
  seluruh isi rencana. Hanya pembuat yang mengubah, menetapkan, dan menghapus rencana serta menambah atau menghapus
  usulan waktu. Setiap peserta hanya menulis jawaban dan suaranya sendiri, dan hanya selama rencana masih `open`.
  Bergabung dilakukan lewat fungsi `plan_join`, yang membatasi rencana pada 50 peserta dan menolak akun yang pernah
  dikeluarkan (`plan_removed`). Trigger `plan_check_limit` membatasi 12 waktu dan 12 tempat per rencana. Foreign key
  gabungan memastikan rencana hanya dapat ditetapkan pada waktu dan tempat miliknya sendiri. Rincian kebijakannya ada
  di [keamanan.md](keamanan.md#2-row-level-security).
- `event_waitlist` berisi antrean acara yang penuh. Tabel ini tidak memakai RLS. Seperti `registrations`, aksesnya
  dijaga oleh kode aplikasi (`src/lib/events.ts`) dan constraint.
- `registrations.ticket` adalah kode tiket 32 karakter heksadesimal dari pembangkit acak PostgreSQL, unik per
  pendaftaran. `checked_in_at` diisi saat pemilik acara mencatat kehadiran. `kumpul_app` hanya boleh mengubah kolom
  ini pada `registrations`.
- `ai_usage` mencatat jumlah pertanyaan per akun per hari (hari dalam WIB). Tabel ini tidak memiliki foreign key ke
  `users`, sehingga menghapus akun lalu membuat akun baru tidak mengembalikan kuota hari itu. Aplikasi hanya boleh
  membaca baris miliknya. Penulisan dilakukan lewat `ai_consume` dan `ai_refund` (`SECURITY DEFINER`, memakai
  `app_user_id()`).
- `ai_token_usage` mencatat jumlah panggilan dan token per hari, jenis (`ask` atau `draft`), dan model, untuk
  menghitung biaya. Tabel ini tidak terhubung ke akun mana pun, tidak memiliki kebijakan, dan tidak memberi hak
  langsung. Hanya `ai_record` yang dapat mengisinya.
- `schema_migrations` mendaftar migrasi yang sudah dijalankan. Tabel ini dibuat oleh `migrate` (bagian berikut).

Peran database dipisah menurut kebutuhan. `kumpul` adalah pemilik dan dipakai migrasi. `kumpul_app` dipakai `web`,
bukan superuser, tanpa `BYPASSRLS`, dan dibatasi 20 koneksi. `kumpul_worker` dipakai pengindeks di `embed`, membaca
kolom teks `search_documents`, hanya mengubah kolom embedding, dan dibatasi 4 koneksi. Identitas untuk RLS dikirim
`web` per transaksi lewat `withUser` (`set_config('app.user_id', id, true)`), dan kebijakan membacanya dengan
`app_user_id()`.

## Migrasi dan sidecar `migrate`

Skema tidak dimuat lewat `/docker-entrypoint-initdb.d`, karena mekanisme itu hanya berjalan pada volume kosong.
Service `migrate` (`db/migrate.sh`) berjalan setiap kali stack dinyalakan, dan `web`, `embed`, serta `uji-db` menunggu
service ini sehat. Urutan kerjanya:

1. Menunggu `db` siap, paling lama 120 detik.
2. Menjalankan `db/roles.sql` untuk membuat atau memperbarui peran dengan password dari `APP_DB_PASSWORD` dan
   `WORKER_DB_PASSWORD`.
3. Mengambil kunci penasihat (`pg_advisory_lock`), membuat `schema_migrations` bila belum ada, lalu menjalankan setiap
   `db/migrations/*.sql` yang belum tercatat. Setiap migrasi berjalan dalam satu transaksi bersama baris
   pencatatannya.
4. Mengisi data contoh bila `SEED_DEMO=1` dan belum ada akun dengan password.

Migrasi yang ada saat ini:

| Migrasi                 | Isi                                                                                 |
| ----------------------- | ----------------------------------------------------------------------------------- |
| `0001_baseline`         | Tabel awal                                                                          |
| `0002_access`           | Hak akses `kumpul_app`/`kumpul_worker` dan fungsi `app_user_id()`                   |
| `0003_notes`            | Catatan pribadi                                                                     |
| `0004_search`           | Indeks pencarian                                                                    |
| `0005_ai_usage`         | Kuota dan pemakaian token AI                                                        |
| `0006_hardening`        | Pengetatan hak akses                                                                |
| `0007_ai_refund_day`    | Pengembalian kuota ke hari saat kuota dipakai                                       |
| `0008_plans`            | Rencana, kebijakan RLS-nya, kaitan catatan ke rencana, dan dokumen pencarian `plan` |
| `0009_waitlist_checkin` | Daftar tunggu, kode tiket, dan waktu hadir                                          |

Migrasi yang gagal membatalkan transaksinya, sehingga tidak ada skema setengah jadi. Database dari rilis sebelumnya
naik ke skema terbaru tanpa kehilangan data. CI memeriksa hal ini dengan menjalankan versi `main` lebih dulu, lalu
menaikkan stack ke versi cabang di volume yang sama.

Skrip `migrate` sengaja tidak pernah keluar. Service ini dinyatakan sehat bila `/tmp/migrated` ada. Bila skrip keluar,
kebijakan restart Docker akan menjalankannya lagi terus-menerus, dan `docker compose up --wait` menunggu selamanya
karena container yang sudah keluar tidak pernah menjadi sehat. Karena itu, setelah selesai skrip tetap hidup dengan
`tail -f /dev/null`, dan `trap` dipasang agar SIGTERM langsung menghentikannya. Bila gagal, skrip membuat
`/tmp/failed` dan container tetap hidup dalam keadaan tidak sehat. Dengan cara ini kegagalan terlihat dan log-nya
dapat dibaca.

## Embedding dan pencarian hibrida

Service `embed` memuat model `granite-embedding-97m-multilingual-r2` (presisi fp32, 384 dimensi) dengan
transformers.js. Service ini punya dua fungsi. Fungsi pertama adalah melayani `POST /embed` untuk kueri dari `web`,
ditambah `/health` dan `/metrics` untuk status. Fungsi kedua adalah menjalankan loop pengindeks sebagai `kumpul_worker`.
Loop ini mengambil 16 dokumen yang belum punya embedding (atau yang punya `embedding_model` lain), mengisi kolom
embedding, dan hanya mengubah baris bila `content_hash` masih sama. Akibatnya, acara, catatan, atau rencana baru dapat
langsung dicari dengan kata kunci, dan dapat dicari berdasarkan makna beberapa saat kemudian. `/api/health`
menampilkan jumlah antrean yang belum diindeks. Bila `embed` mati, pencarian turun ke kata kunci.

Presisi q8 dan int8 tidak dipakai karena menghasilkan vektor yang rusak pada transformers.js 4.3.2 (kemiripan 0,999
antara kalimat yang tidak berhubungan). Presisi fp32 memberi hasil yang wajar.

`src/lib/search.ts` menggabungkan dua peringkat dalam satu kueri SQL:

- kata kunci: full-text search PostgreSQL (konfigurasi `indonesian`), diurutkan `ts_rank_cd`, 30 teratas;
- makna: jarak kosinus pgvector (indeks HNSW), 30 teratas, dengan ambang kemiripan minimum `SEARCH_MIN_SIMILARITY`
  (0,8).

Kedua peringkat digabung dengan reciprocal rank fusion (RRF). Skor sebuah dokumen adalah jumlah `bobot / (k + peringkat)`
dari setiap daftar. Bobot peringkat makna adalah 1, bobot kata kunci adalah `SEARCH_KEYWORD_WEIGHT` (0,1), dan `k`
adalah `SEARCH_RRF_K` (5). Kueri SQL tidak memuat filter visibilitas. RLS pada `search_documents` yang menentukan
dokumen mana yang terlihat, baik pada pencarian kata kunci maupun vektor. Karena filter RLS diterapkan setelah
pemindaian HNSW, `hnsw.iterative_scan` diatur ke `strict_order` agar pemindaian berlanjut sampai hasilnya cukup.

Nilai k = 5 dan bobot 0,1 dipilih karena kemiripan model ini berkumpul di kisaran 0,77 sampai 0,85, sehingga selisih
peringkat makna kecil. Dengan RRF biasa (k = 60, bobot kata kunci 1), kecocokan kata kunci pada kata umum mengalahkan
hasil makna terbaik. Nilai dipilih dari kueri dev saja (kisi k 60/20/10/5/2 dan bobot 1/0,5/0,3/0,2/0,1; aturan: MRR
terbaik, lalu k yang lebih besar), lalu diuji pada kueri test yang tidak dipakai untuk memilih. Hasil lokal (laptop,
Docker Compose, commit `2763877`, 45 dokumen sintetis, 21 kueri test yang punya jawaban):

| Mode                        | hit@3 | MRR  | hit@3 parafrasa |
| --------------------------- | ----- | ---- | --------------- |
| Kata kunci saja             | 0,38  | 0,38 | 0,00            |
| Hibrida, k = 5, bobot 0,1   | 0,90  | 0,86 | 0,71            |
| Hibrida, RRF biasa (k = 60) | 0,76  | 0,76 | 0,29            |

Ada dua batasan. Tidak ada ambang yang memisahkan kueri tanpa jawaban (tingkat hasil salah 1,0 untuk makna dan
hibrida), dan hit@3 parafrasa 0,71 belum mencapai target 0,8. Hasil pencarian ini hanya diukur secara lokal. Metode,
keluaran mentah, dan hasil produksi lainnya ada di [pengujian.md](pengujian.md).

## Keputusan desain

| Keputusan                                      | Alasan                                                                                                                                                                                 |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Halaman dan API dalam satu service Next.js     | Satu image dan satu container lebih sederhana dioperasikan; API tetap terpisah di `/api` dan terdokumentasi, jadi bisa dipakai klien lain.                                             |
| SQL ditulis langsung dengan `pg`, tanpa ORM    | Query terlihat apa adanya dan bisa dibaca bersama skemanya; semua nilai tetap lewat parameter `$1`, `$2`.                                                                              |
| Id UUID                                        | Alamat acara tidak bisa ditebak berurutan (`/acara/1`, `/acara/2`, ...).                                                                                                               |
| Sesi disimpan di database                      | Keluar benar-benar mencabut sesi, dan sesi tetap berlaku setelah container dibuat ulang.                                                                                               |
| Jaringan `backend` dibuat `internal`           | Database tidak punya jalan keluar ke internet dan tidak bisa membuka port.                                                                                                             |
| Tanpa cache (Redis)                            | Data kecil dan sisa kuota harus selalu terbaru; cache belum sebanding dengan risiko data basi.                                                                                         |
| Migrasi bertahap lewat service `migrate`       | Skema berubah antarrilis; `initdb.d` hanya berjalan pada volume kosong. Migrasi tercatat di `schema_migrations` dan berjalan sekali.                                                   |
| Service `migrate` tidak pernah keluar          | Supaya restart policy tidak mengulangnya dan `up --wait` tidak menunggu selamanya; gagal tampak sebagai container tidak sehat.                                                         |
| Keamanan catatan dan rencana di database (RLS) | Aturan "hanya pemilik" atau "hanya peserta" tetap berlaku walaupun ada query aplikasi yang lupa menyaring; pencarian pun tidak bisa membocorkannya.                                    |
| Tiga peran database                            | `kumpul_app` tanpa `BYPASSRLS`, `kumpul_worker` hanya mengisi embedding, `kumpul` (pemilik/superuser) untuk migrasi dan pencadangan, tidak dipakai `web`: hak sekecil yang dibutuhkan. |
| pgvector di PostgreSQL, bukan database vektor  | Satu database untuk semua; RLS ikut berlaku pada pencarian vektor, dan tidak ada data yang disalin ke sistem lain.                                                                     |
| Embedding di service sendiri (`embed`)         | Teks pengguna tidak keluar dari server; model multibahasa yang berjalan di CPU cukup untuk data sekecil ini.                                                                           |
| Pencarian hibrida RRF dengan k = 5, bobot 0,1  | Dipilih dari pengukuran pada kueri dev dan diuji pada kueri test (lihat bagian pencarian hibrida).                                                                                     |
| Tanya memakai `search_result` dan sitasi       | Jawaban hanya dari dokumen yang boleh dilihat penanya, dengan nomor sumber yang bisa diperiksa.                                                                                        |
| Tanya: tidak ada koneksi database saat aliran  | Pekerjaan database selesai sebelum model dipanggil, jadi jawaban yang lambat tidak menghabiskan pool.                                                                                  |
| Kuota AI di database, hari WIB                 | Penghitungan atomik (kunci penasihat) dan tahan restart `web`; fitur ini hanya demo, jadi dibatasi 10 per akun dan 300 total per hari.                                                 |

## Batas keamanan

Rahasia aplikasi disimpan di `.env` (lokal) dan berkas `.env` di server. Secret deploy disimpan di GitHub Environment
`production`, dan repository hanya berisi `.env.example`. Hak akses dicek di server: hanya pemilik acara atau admin
yang dapat mengubah dan menghapus acara, dan akun lain mendapat 403. Peran admin hanya dapat diberikan lewat SQL. Email
peserta hanya terlihat oleh pemilik acara dan admin. Container `web` berjalan sebagai user biasa (`node`), bukan root.
Perlindungan lain dan batas yang diketahui dibahas di [keamanan.md](keamanan.md).
