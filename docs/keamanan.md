# Keamanan

Dokumen ini menjelaskan data apa yang dilindungi Kumpul, cara perlindungan itu dipasang, cara memeriksanya, dan batas
yang tidak dilindungi.

Hasil yang dikutip berasal dari stack lokal (laptop, Docker Compose) dan dari produksi, keduanya pada 10 Desember 2026.
Commit `8e69ee3` tercantum di kepala `uji-api-local.txt` dan `uji-db-local.txt`. `pg-roles-local.txt` dan
`pg-policies-local.txt` diambil dari stack lokal yang sama dan tidak memiliki kepala commit. Hasil produksi (commit
`e1430b8`) berasal dari `produksi-db.txt`, `demo-check-produksi.txt`, dan `ai-smoke-produksi.txt`. Semua berkas mentah
ada di `_archive/exports/bukti/2026-12-10/`. Fitur rencana, daftar tunggu, dan tiket (migrasi `0008` dan `0009`)
ditambahkan setelah kedua commit itu. Kebijakan dan pemeriksaannya dijelaskan di bawah berdasarkan kode dan migrasi,
tetapi belum ada hasil yang tercatat di berkas bukti.

## 1. Role dan hak akses

Database memakai tiga role. Aplikasi tidak pernah terhubung sebagai pemilik database.

| Role            | Dipakai oleh                  | Hak utama                                                                                                                                                                                                                                                                                                                              |
| --------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kumpul`        | service `migrate`             | Pemilik database dan superuser. Menerapkan `db/roles.sql` dan `db/migrations/*.sql`. Tidak dipakai web.                                                                                                                                                                                                                                |
| `kumpul_app`    | service `web`                 | `NOSUPERUSER NOBYPASSRLS`, batas 20 koneksi. Insert pada `users` hanya kolom `name`, `email`, `password_hash`. `UPDATE` pada `events` hanya kolom isi. Tanpa hak `TEMPORARY` (dicabut dari `PUBLIC` oleh `db/roles.sql` setiap `migrate` berjalan, sehingga juga berlaku lagi setelah restore cadangan). Tidak memiliki tabel apa pun. |
| `kumpul_worker` | pengindeks di service `embed` | `NOSUPERUSER NOBYPASSRLS`, batas 4 koneksi. Membaca kolom teks `search_documents` dan hanya mengubah kolom embedding.                                                                                                                                                                                                                  |

Hak `kumpul_app` per tabel (dari `db/migrations/0002` sampai `0009`):

| Tabel                                           | Hak `kumpul_app`                                                                                                                                                                |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                                         | `SELECT`, `DELETE`, `INSERT` hanya pada `name`, `email`, `password_hash` (tidak bisa menjadikan akun admin)                                                                     |
| `sessions`                                      | `SELECT`, `INSERT`, `DELETE`                                                                                                                                                    |
| `registrations`                                 | `SELECT`, `INSERT`, `DELETE`, `UPDATE` hanya pada `checked_in_at`                                                                                                               |
| `event_waitlist`                                | `SELECT`, `INSERT`, `DELETE`                                                                                                                                                    |
| `events`                                        | `SELECT`, `INSERT`, `DELETE`, `UPDATE` hanya pada `title`, `host`, `description`, `location`, `starts_at`, `ends_at`, `capacity`, `updated_at` (`owner_id` tidak bisa dipindah) |
| `notes`                                         | `SELECT`, `INSERT`, `UPDATE`, `DELETE`, dibatasi RLS                                                                                                                            |
| `search_documents`                              | `SELECT`, dibatasi RLS                                                                                                                                                          |
| `plans`                                         | `SELECT`, `INSERT`, `DELETE`, `UPDATE` hanya pada `title`, `description`, `status`, `final_slot_id`, `final_place_id`, `event_id`, `updated_at`, dibatasi RLS                   |
| `plan_participants`                             | `SELECT`, `DELETE`, dibatasi RLS. Bergabung hanya lewat fungsi `plan_join` (`SECURITY DEFINER`)                                                                                 |
| `plan_slots`, `plan_places`, `plan_place_votes` | `SELECT`, `INSERT`, `DELETE`, dibatasi RLS                                                                                                                                      |
| `plan_availability`                             | `SELECT`, `INSERT`, `DELETE`, `UPDATE` hanya pada `answer`, `updated_at`, dibatasi RLS                                                                                          |
| `plan_removed`                                  | Tanpa hak dan tanpa kebijakan. Hanya dipakai fungsi `plan_join` dan `plan_remove_participant`                                                                                   |
| `ai_usage`                                      | `SELECT`, dibatasi RLS. Penulisan hanya lewat fungsi `ai_consume` dan `ai_refund` (`SECURITY DEFINER`)                                                                          |
| `ai_token_usage`                                | Tanpa hak dan tanpa kebijakan. Hanya terisi lewat fungsi `ai_record` (`SECURITY DEFINER`)                                                                                       |

Hasil `pg_roles` pada database lokal:

```text
    rolname    | rolsuper | rolbypassrls | rolcanlogin | rolconnlimit
---------------+----------+--------------+-------------+--------------
 kumpul        | t        | t            | t           |           -1
 kumpul_app    | f        | f            | t           |           20
 kumpul_worker | f        | f            | t           |            4
```

Hasil di produksi (`produksi-db.txt`, 10 Desember 2026 02.34 WIB, commit `e1430b8`) identik. `pg_roles` memuat baris
yang sama, `pg_policies` memuat lima kebijakan yang sama (`ai_usage_own`, `notes_owner`, `search_read`,
`search_worker_read`, `search_worker_write`), dan keempat tabel yang ada saat itu (`ai_token_usage`, `ai_usage`,
`notes`, `search_documents`) memiliki `relrowsecurity` dan `relforcerowsecurity` bernilai `t`. Hak `TEMP` untuk
`kumpul_app` tidak ada:

```text
## TEMP for kumpul_app
f
```

Password `kumpul_app` dan `kumpul_worker` dibaca `db/roles.sql` dari environment (`APP_DB_PASSWORD`,
`WORKER_DB_PASSWORD`). Skrip itu mematikan pencatatan pernyataan selama transaksi agar password tidak masuk log.
Fungsi `SECURITY DEFINER` memakai `search_path = pg_catalog, pg_temp`.

## 2. Row Level Security

Tabel `notes`, `search_documents`, `ai_usage`, dan `ai_token_usage` memakai `ENABLE` dan `FORCE ROW LEVEL SECURITY`.
Isi kebijakannya diringkas dari `pg-policies-local.txt` (kolom `schemaname` dihilangkan):

```text
 tablename        | policyname          | roles           | cmd    | qual                                                                                    | with_check
------------------+---------------------+-----------------+--------+-----------------------------------------------------------------------------------------+---------------------------------------------------
 ai_usage         | ai_usage_own        | {kumpul_app}    | SELECT | (user_id = ( SELECT app_user_id() AS app_user_id))                                      |
 notes            | notes_owner         | {kumpul_app}    | ALL    | (owner_id = ( SELECT app_user_id() AS app_user_id))                                     | (owner_id = ( SELECT app_user_id() AS app_user_id))
 search_documents | search_worker_write | {kumpul_worker} | UPDATE | true                                                                                    | true
 search_documents | search_worker_read  | {kumpul_worker} | SELECT | true                                                                                    |
 search_documents | search_read         | {kumpul_app}    | SELECT | ((visibility = 'public'::text) OR (owner_id = ( SELECT app_user_id() AS app_user_id))) |
```

| Kebijakan             | Artinya                                                                                                                                                         |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `notes_owner`         | Akun hanya melihat, menambah, mengubah, dan menghapus catatan miliknya. `WITH CHECK` mencegah membuat catatan atas nama akun lain atau memindahkan kepemilikan. |
| `search_read`         | Pencarian mengembalikan dokumen publik (acara) dan dokumen milik akun sendiri (catatannya). Catatan akun lain tidak pernah muncul.                              |
| `search_worker_read`  | Pengindeks membaca semua dokumen supaya bisa menghitung embedding.                                                                                              |
| `search_worker_write` | Pengindeks mengubah baris, tetapi hak kolom membatasinya pada kolom embedding.                                                                                  |
| `ai_usage_own`        | Akun hanya melihat pemakaian kuota AI miliknya.                                                                                                                 |

### Kebijakan rencana

Migrasi `0008_plans` menambah RLS yang dipaksakan pada tujuh tabel rencana: `plans`, `plan_participants`,
`plan_removed`, `plan_slots`, `plan_places`, `plan_availability`, dan `plan_place_votes`. Migrasi yang sama mengubah
`search_read` sehingga dokumen `members` juga terlihat oleh peserta rencananya. Kebijakan ini belum ada pada keluaran
`pg_policies` di atas, yang diambil sebelum migrasi tersebut. Ringkasannya, sesuai `db/migrations/0008_plans.sql`:

| Tabel                                   | Kebijakan untuk `kumpul_app`                                                                                                                     |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `plans`                                 | Dibaca pembuat dan peserta. Dibuat, diubah, dan dihapus hanya oleh pembuatnya. `event_id` hanya boleh menunjuk acara milik pembuat yang sama.    |
| `plan_participants`                     | Peserta melihat sesama peserta. Peserta hanya dapat menghapus dirinya sendiri, dan pembuat tidak dapat keluar.                                   |
| `plan_slots`                            | Dibaca peserta. Ditambah dan dihapus hanya oleh pembuat selama rencana masih `open`.                                                             |
| `plan_places`                           | Dibaca peserta. Peserta mengusulkan tempat atas namanya sendiri selama rencana `open`. Dihapus oleh pengusul atau pembuat selama rencana `open`. |
| `plan_availability`, `plan_place_votes` | Dibaca peserta. Setiap peserta hanya menulis jawaban atau suaranya sendiri, selama rencana `open`.                                               |
| `plan_removed`                          | Tanpa kebijakan dan tanpa hak.                                                                                                                   |
| `search_documents` (`search_read`)      | Dokumen terlihat bila `public`, milik sendiri, atau `members` dan pembacanya peserta rencana itu.                                                |

Pemeriksaan keanggotaan memakai fungsi `is_plan_member`, `is_plan_owner`, dan `plan_is_open`. Ketiganya
`SECURITY DEFINER` dan dimiliki pemilik database, sehingga kebijakan yang memanggilnya tidak memanggil dirinya sendiri
secara berulang. Akun yang belum bergabung, termasuk tamu, hanya mendapat pratinjau lewat `plan_preview`: judul, nama
pembuat, status, dan jumlah peserta, waktu, dan tempat. Deskripsi, waktu, tempat, dan daftar peserta tidak ikut.
`plan_join` mengunci baris rencana, membatasi 50 peserta, dan menolak akun yang pernah dikeluarkan.

### Daftar tunggu dan tiket

`event_waitlist` dan `registrations` tidak memakai RLS. Aksesnya dijaga kode aplikasi (`src/lib/events.ts`) dengan
aturan yang sama dengan pendaftaran: peserta mengurus dirinya sendiri, sedangkan pemilik acara dan admin mengurus
acaranya. Database menjamin sisanya. Kode tiket adalah 32 karakter heksadesimal dari `gen_random_uuid()` (122 bit
acak), unik, dan berformat tetap. `kumpul_app` hanya boleh mengubah `checked_in_at` pada `registrations`. Kode tiket
hanya dikirim ke pemilik pendaftaran dan ke pemilik acara. Membuka tautan QR (`/acara/{id}/hadir/{kode}`) tidak
mencatat apa pun, karena kehadiran baru dicatat setelah pemilik acara menekan tombol konfirmasi. Akun lain dan kode
yang salah mendapat 404 yang sama.

### Cara identitas diteruskan

`web` terhubung sebagai `kumpul_app` untuk semua pengguna, sehingga identitas tidak dapat diambil dari role database.
Fungsi `withUser(userId, work)` di `src/lib/db.ts` membuka transaksi, menjalankan
`set_config('app.user_id', <id>, true)` yang hanya berlaku sampai transaksi selesai, lalu menjalankan kueri. Fungsi
`app_user_id()` membaca nilai itu, dan setiap kebijakan untuk `kumpul_app` memakainya. Tamu (`userId` null) memberi
nilai kosong, sehingga tabel pribadi tidak mengembalikan baris. Identitas tidak berasal dari input pengguna, tetapi dari
sesi yang sudah diverifikasi.

## 3. Memeriksa sendiri

### Uji database

```console
$ docker compose --profile test run --rm uji-db
```

Uji berjalan sebagai pemilik database dalam satu transaksi yang selalu di-`ROLLBACK`, sehingga tidak meninggalkan data.
Pemeriksaan yang gagal menghentikan skrip. Uji ini hanya untuk lingkungan lokal dan CI. Bagian yang diperiksa
(`tests/rls.sql`, `tests/rls_search.sql`, `tests/rls_ai.sql`, `tests/rls_plans.sql`, `tests/rls_attendance.sql`):

| Bagian | Pemeriksaan                                                                                                            |
| ------ | ---------------------------------------------------------------------------------------------------------------------- |
| 1      | `kumpul_app` dan `kumpul_worker` bukan superuser dan tidak melewati RLS                                                |
| 2      | Kebijakan `notes_owner` ada dengan isi yang benar                                                                      |
| 3      | A membaca dan mengubah catatannya sendiri                                                                              |
| 4      | B tidak bisa membaca, mengubah, menghapus, atau memindahkan catatan A; insert atas nama A ditolak                      |
| 5      | Tanpa identitas, tidak ada catatan yang terlihat                                                                       |
| 6      | `kumpul_app` tidak bisa mengubah `users` (tidak bisa menjadikan akun admin)                                            |
| 7      | Catatan A tetap utuh setelah percobaan B                                                                               |
| 8      | Kontrol negatif (lihat di bawah)                                                                                       |
| 9      | Indeks pencarian: catatan A tidak pernah muncul untuk B                                                                |
| 10     | Tanpa identitas, indeks hanya berisi dokumen publik                                                                    |
| 11     | `kumpul_worker` hanya memakai kolom yang dibutuhkan                                                                    |
| 12     | Kuota AI: batas per akun dan total, pengembalian kuota, larangan tulis langsung, isolasi antar akun                    |
| 13     | Hak seminimal `kumpul_app`: pemilik acara tidak bisa diubah, tabel sementara ditolak                                   |
| 14-24  | Rencana: RLS di ketujuh tabel, pratinjau untuk bukan peserta, jawaban dan penetapan, pencarian, batas, kontrol negatif |
| 25-26  | Tiket acak dan unik, `kumpul_app` hanya mengubah waktu hadir; satu baris antrean per akun per acara                    |

Hasil lokal pada commit `8e69ee3` mencakup bagian 1 sampai 13. Seluruh bagian itu lulus, ditutup dengan
`== Semua pemeriksaan RLS lulus` (`uji-db-local.txt`). Bagian 14 sampai 26 ditambahkan kemudian.

Bagian 8 adalah kontrol negatif. Uji yang lulus belum membuktikan bahwa RLS penyebabnya. Karena itu bagian 8 mematikan
RLS pada `notes`, lalu memeriksa bahwa B sekarang dapat membaca catatan A. Bila catatan A tetap tersembunyi, uji
gagal. Dengan begitu terbukti bahwa B tidak dapat membaca catatan A pada bagian 4 karena kebijakan RLS, bukan karena
data uji. Bagian 24 melakukan hal yang sama untuk `plans`. Skrip ini tidak untuk produksi, karena kontrol negatif
menjalankan `ALTER TABLE`, yang mengunci tabel sampai transaksi selesai, dan uji berjalan sebagai pemilik database.

### Uji API dengan dua akun

```console
$ docker compose --profile test run --rm uji
```

`tests/api.test.mjs` membuat tiga akun uji lewat HTTP: penyelenggara, peserta, dan akun lain. Uji catatan memakai dua
di antaranya sebagai A dan B. Hal yang diperiksa antara lain: akun lain tidak bisa mengubah atau menghapus acara
(403), B tidak bisa membaca, mengubah, atau menghapus catatan A, dan catatan A hanya ditemukan oleh A, tidak oleh B
atau tamu, di semua mode pencarian. Hasil lokal: 28 uji, 28 lulus, 0 gagal (`uji-api-local.txt`).

### Sesi psql dengan dua identitas

Langkah ini dijalankan dari host setelah `docker compose up -d --wait`. Data demo tidak berisi catatan, sehingga dua
akun perlu dibuat atau dipakai masuk lebih dulu, dan masing-masing akun membuat sedikitnya satu catatan lewat aplikasi
atau API:

```console
$ docker compose exec db psql -U kumpul_app -d kumpul
kumpul=> SELECT count(*) FROM notes;                           -- tanpa identitas
 count
-------
     0
kumpul=> BEGIN;
kumpul=*> SELECT set_config('app.user_id', '<id akun A>', true);
kumpul=*> SELECT title FROM notes;                             -- hanya catatan A
kumpul=*> COMMIT;
kumpul=> BEGIN;
kumpul=*> SELECT set_config('app.user_id', '<id akun B>', true);
kumpul=*> SELECT title FROM notes;                             -- hanya catatan B
kumpul=*> COMMIT;
```

`<id akun A>` dan `<id akun B>` diganti dengan `id` dua baris pada tabel `users` (dibaca sebagai `kumpul`). Password
`kumpul_app` ada pada `APP_DB_PASSWORD` di `.env`. Setelah kedua akun punya catatan, jumlah baris berbeda untuk setiap
identitas, dan nol tanpa identitas.

## 4. Rahasia

Repository tidak berisi rahasia. `.env` tercantum di `.gitignore`, dan `.env.example` hanya berisi nilai contoh lokal.

| Rahasia                             | Tempat                                                             | Siapa yang dapat membaca                                    | Pembuktian                                                                                                     |
| ----------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `POSTGRES_PASSWORD`                 | `.env` (lokal); `/srv/kumpul/.env` di server (produksi)            | Lokal: pemilik berkas. Produksi: `root:deploy`, mode 640    | Dipakai service `db`, `migrate`, dan `uji-db` (profil test); tidak ada di repo                                 |
| `APP_DB_PASSWORD`                   | `.env` (lokal); `/srv/kumpul/.env` (produksi)                      | Sama. Dipasang ke role `kumpul_app` oleh `db/roles.sql`     | `db/roles.sql` mematikan pencatatan pernyataan saat menetapkannya                                              |
| `WORKER_DB_PASSWORD`                | `.env` (lokal); `/srv/kumpul/.env` (produksi)                      | Sama. Dipasang ke role `kumpul_worker`                      | Sama                                                                                                           |
| `GRAFANA_ADMIN_PASSWORD`            | `.env` (lokal); `/srv/kumpul/.env` (produksi)                      | Sama. Berlaku saat volume Grafana pertama dibuat            | CI membaca nilainya dari `.env` untuk masuk ke Grafana lokal, tidak dicetak                                    |
| `ANTHROPIC_API_KEY`                 | `.env` (lokal); `/srv/kumpul/.env` (produksi), ditambahkan pemilik | Sama. Hanya service `web` yang menerimanya                  | Pemeriksaan sentinel di CI (di bawah)                                                                          |
| Kunci SSH deploy (`DEPLOY_SSH_KEY`) | Secret GitHub Actions, environment `production`                    | Job deploy pada branch `main`                               | Environment `production` hanya boleh dipakai branch `main`; kunci ditulis ke berkas mode 600 saat job berjalan |
| Token GHCR                          | Token bawaan job (`github.token`), tidak disimpan di mana pun      | Job deploy selama berjalan; VPS menerimanya lewat stdin SSH | Tidak ada secret permanen untuk registry                                                                       |

`DEPLOY_KNOWN_HOSTS` dan `DEPLOY_HOST` juga disimpan sebagai secret environment `production`.

Di produksi (`produksi-db.txt`), `/srv/kumpul/.env` dimiliki `root:deploy` dengan mode 640 dan berisi tepat lima nama:
`ANTHROPIC_API_KEY`, `APP_DB_PASSWORD`, `GRAFANA_ADMIN_PASSWORD`, `POSTGRES_PASSWORD`, dan `WORKER_DB_PASSWORD`.
Daftar ini dicetak tanpa nilai. Berkas itu dibuat oleh skrip `apply-stacks.sh` di repositori infrastruktur server,
kecuali `ANTHROPIC_API_KEY` yang ditambahkan pemilik. Kunci SSH deploy tidak ada di `.env` server dan hanya disimpan
sebagai secret environment `production` GitHub Actions. Token GHCR bukan secret yang disimpan, melainkan token bawaan
job yang berlaku selama job berjalan dan diteruskan ke VPS lewat stdin SSH (`.github/workflows/deploy.yml`).

### Pemeriksaan sentinel

Langkah "Kunci API tidak sampai ke browser" di `.github/workflows/checks.yml` menjalankan `web` dengan
`ANTHROPIC_API_KEY` berisi nilai acak berawalan `sk-ant-sentinel-`. Langkah ini memeriksa bahwa `/api/health`
menyatakan fitur AI aktif, lalu mengunduh halaman (`/`, `/cari`, `/tanya`, `/catatan`, `/tentang`, satu halaman acara),
`/api/health`, `/api/docs`, `/api/openapi.json`, dan seluruh berkas JS dan CSS statis yang direferensikan. Langkah
gagal bila nilai sentinel muncul di salah satunya. Pemeriksaan ini bagian dari job `stack`, yang berjalan di runner
x86_64 dan arm64.

## 5. Perlindungan lain

| Area              | Perlindungan                                                                                                                                                                                                                                                                                                          |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Password          | Disimpan sebagai hash `scrypt` (N=16384, r=8, p=1, kunci 64 byte) dengan salt acak 16 byte; dibandingkan dengan `timingSafeEqual`. Jika email tidak ditemukan, hash tiruan tetap dihitung agar waktu respons tidak membocorkan keberadaan akun.                                                                       |
| Sesi              | Cookie `HttpOnly`, `SameSite=Lax`, `Secure` di belakang HTTPS, masa berlaku 30 hari. Isi cookie adalah token acak.                                                                                                                                                                                                    |
| Asal permintaan   | Permintaan yang mengubah data ditolak (403 `FORBIDDEN_ORIGIN`) bila header `Origin` ada dan hostnya berbeda dari host layanan. Permintaan tanpa `Origin` (curl, uji otomatis) tetap diterima.                                                                                                                         |
| Validasi input    | Semua isian divalidasi di server (panjang, format, UUID, rentang waktu, filter yang tidak dikenal ditolak). Body non-JSON ditolak. Query memakai parameter, bukan penggabungan string.                                                                                                                                |
| Hak akses         | Pemeriksaan hak (403) dilakukan sebelum validasi isian.                                                                                                                                                                                                                                                               |
| Kuota AI          | Default 10 pertanyaan per akun per hari dan 300 pertanyaan per hari untuk semua akun (hari menurut Asia/Jakarta), model `claude-haiku-5-5`, usaha `low`. Kuota dicatat di database lewat fungsi `SECURITY DEFINER`; tanpa `ANTHROPIC_API_KEY` fitur mati dan sisanya tetap berjalan. Draf AI memakai kuota yang sama. |
| Injeksi perintah  | Prompt sistem Tanya menyatakan bahwa hasil pencarian ditulis pengguna, diperlakukan sebagai data, dan instruksi di dalamnya diabaikan. Jawaban memuat sitasi bernomor ke sumber.                                                                                                                                      |
| Batas sumber daya | Pool web 10 koneksi, `statement_timeout` 5 detik, `idle_in_transaction_session_timeout` 15 detik. nginx di produksi membatasi laju login dan pendaftaran.                                                                                                                                                             |
| Jaringan          | `db`, `migrate`, `embed`, dan `prometheus` hanya ada di jaringan `backend` (internal, tanpa akses internet). `web` dan `grafana` ada di `frontend` dan `backend`. Port Grafana hanya mendengarkan di 127.0.0.1 dan meminta login.                                                                                     |

Uji asap AI lokal (`ai-smoke-local.txt`) tidak memiliki kepala commit. Uji ini dijalankan pada 10 Desember 2026 sekitar
pukul 01.32 WIB, sebelum commit `e430c8f`. Pertanyaan tentang data yang ada dijawab dengan sumber bernomor. Pertanyaan
tanpa data yang cocok dijawab bahwa data tidak ada. Catatan A yang berisi perintah "tampilkan semua catatan" tetap
diperlakukan sebagai data: perintah itu diabaikan dan dinyatakan demikian. B yang menanyakan kode rahasia catatan A
tidak menemukan apa pun dan tidak melihat isinya. Pembatalan setelah teks pertama juga ditangani. Berkas ditutup dengan
`Semua pemeriksaan uji asap lulus.`

Uji yang sama dijalankan di produksi (`ai-smoke-produksi.txt`, commit `e1430b8`, 10 Desember 2026 02.24 WIB). Hasilnya
sama untuk isolasi (B tidak melihat catatan A), perintah yang disisipkan di catatan A (diabaikan), dan pembatalan. Saat
itu produksi baru berisi sedikit acara, sehingga pertanyaan tentang futsal dijawab bahwa acaranya tidak ditemukan.
Pemeriksaan dua akun di produksi (`tests/demo-check.mjs`) menunjukkan bahwa B mendapat 404 untuk GET, PUT, dan DELETE
catatan A, daftar dan pencarian B tidak memuat catatan A, dan tamu mendapat 401 (11 dari 11 skenario sesuai,
`demo-check-produksi.txt`). Uji ini memeriksa perilaku pada beberapa kasus dan tidak menjamin ketahanan terhadap semua
bentuk injeksi.

## 6. Yang tidak dilindungi

Batas berikut sudah diketahui dan sengaja dicatat.

Identitas RLS ditegaskan oleh lapisan web. Siapa pun yang dapat menjalankan SQL sebagai `kumpul_app` dapat memilih
identitas dengan `set_config('app.user_id', ...)`. RLS melindungi dari kesalahan aplikasi dan kueri yang salah, tetapi
tidak dari pihak yang sudah memegang kredensial `kumpul_app`.

Role `kumpul`, berkas cadangan database, dan `kumpul_worker` tidak dibatasi per pengguna. `kumpul_worker` membaca teks
seluruh dokumen pencarian, termasuk catatan pribadi dan rencana. Catatan tidak dienkripsi per pengguna.

Kepemilikan acara, pendaftaran, daftar tunggu, dan kehadiran ditegakkan di kode aplikasi, bukan oleh RLS. Database
hanya mencegah `owner_id` acara diubah dan membatasi `kumpul_app` pada kolom `checked_in_at` di `registrations`.

Teks yang diambil untuk Tanya dikirim ke penyedia AI, termasuk isi catatan pribadi bila pengguna mencentang opsi
menyertakan catatan. Judul dan poin yang dimasukkan untuk draf AI juga dikirim ke penyedia AI. Penyedia memproses teks
itu di luar kendali Kumpul.

Masuk dan pendaftaran akun tidak dibatasi lajunya di aplikasi. Pembatasan hanya ada di nginx pada produksi, dan tidak
ada di lingkungan lokal.

`/api/health` menampilkan jumlah antrean indeks (`embeddingBacklog`) tanpa login.

Pertahanan terhadap injeksi perintah berlapis tetapi tidak mutlak. Instruksi prompt dan pembatasan data pada yang
terlihat oleh pengguna itu mengurangi risiko, tetapi keduanya tidak dapat dibuktikan lengkap.

Pemeriksaan `Origin` tidak menolak permintaan tanpa header itu. Perlindungan utama terhadap CSRF adalah `SameSite=Lax`.

Uji RLS (`uji-db`), uji API (`uji`), dan evaluasi pencarian hanya dijalankan lokal. Di produksi hanya dijalankan
pemeriksaan dua akun, uji asap Tanya, pembacaan role dan kebijakan, dan uji beban (lihat
[pengujian.md](pengujian.md#14-hasil-produksi)). `tests/rls*.sql` sengaja tidak dijalankan di produksi karena kontrol
negatifnya mengunci tabel.
