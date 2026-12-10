# Hasil pengujian

Bagian 1 sampai 13 berisi hasil lokal (laptop, Linux, Docker Compose), sedangkan hasil produksi ada di bagian 14.
Bagian 1, 4, 8.1, 9.1, dan 13 dijalankan pada 21 Oktober 2026 (Docker Engine 29.9.1, Docker Compose 5.6.0) dari
kondisi bersih (`docker compose down -v`, lalu `docker compose up -d --build --wait`). Akun yang dipakai di bawah adalah
akun uji lokal dan sudah dihapus lagi.

Bagian 2, 3, 5, 6, 7, dan 10 dijalankan pada 10 Desember 2026 di laptop yang sama. Berkas mentahnya ada di
`_archive/exports/bukti/2026-12-10/`. Commit tercantum di kepala setiap berkas bukti, kecuali untuk bagian 7 (lihat
keterangan di bagian itu). Bagian 8 dan 9.2 tidak punya hasil ukur sendiri, dan bagian 11 memakai angka dari bagian 14.

Bagian 14 dijalankan di https://kumpul.mrramdn.com pada 10 Desember 2026 pukul 02.24-02.34 WIB, setelah rilis commit
`e1430b8` (merge PR #2) terpasang lewat workflow Deploy (02.16-02.23 WIB). Berkas mentahnya ada di folder bukti yang
sama.

Fitur rencana, daftar tunggu, kehadiran dan tiket, berkas kalender, dan draf AI ditambahkan setelah pengukuran di atas.
Uji untuk fitur tersebut sudah ada di `tests/api.test.mjs`, `tests/rls_plans.sql`, dan `tests/rls_attendance.sql`,
tetapi hasilnya belum dicatat di dokumen ini.

## 1. Stack berjalan

```console
$ docker compose ps
SERVICE   IMAGE        STATUS                    PORTS
db        kumpul-db    Up 55 seconds (healthy)   5432/tcp
web       kumpul-web   Up 45 seconds (healthy)   127.0.0.1:3000->3000/tcp
```

`db` tidak membuka port ke host (`5432/tcp` hanya di dalam jaringan Docker); `web` hanya di `127.0.0.1:3000`.

![Beranda](img/beranda.png)

Pada 21 Oktober stack hanya berisi `db` dan `web`. Sekarang `compose.yaml` mendefinisikan `db`, `migrate` (menerapkan
`db/roles.sql` dan `db/migrations/*.sql`, lalu dinyatakan sehat bila `/tmp/migrated` ada), `embed`, `web`,
`prometheus`, dan `grafana`. Profil `test` menambah `uji` dan `uji-db`, dan profil `debug` menambah `adminer`. Hasil
`docker compose ps` untuk susunan ini di produksi ada di bagian 14.1.

## 2. Uji API otomatis

Hasil lokal, commit `8e69ee3`, 10 Desember 2026 01:38 WIB (`uji-api-local.txt`).

Ringkasan (suite dan total dari berkas; baris per uji dihilangkan):

```console
$ docker compose --profile test run --rm uji
...
✔ layanan (789.466686ms)
✔ akun (279.42318ms)
✔ acara (142.779784ms)
✔ pendaftaran (172.365884ms)
✔ catatan pribadi (141.158154ms)
✔ pencarian (2430.465528ms)
✔ tanya dan kuota AI (96.406109ms)
ℹ tests 28
ℹ suites 7
ℹ pass 28
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 4300.278441
```

Contoh baris dari berkas bukti:

```console
  ✔ B tidak bisa membaca, mengubah, atau menghapus catatan A (41.349778ms)
  ✔ acara baru ditemukan lewat kata kunci dan lewat makna (2122.41944ms)
  ✔ catatan A hanya ditemukan oleh A, tidak oleh B atau tamu, di semua mode (219.230651ms)
  ✔ permintaan dari situs lain ditolak (6.644203ms)
```

Empat suite pertama (17 uji) sama dengan hasil 21 Oktober. Tiga suite terakhir (11 uji) ditambahkan untuk catatan,
pencarian, dan Tanya. Pemeriksaan lintas situs pada suite Tanya mengirim permintaan ke `/api/notes`, karena aturan
`Origin` berlaku untuk setiap permintaan yang mengubah data. Pemeriksaan 503 `AI_UNAVAILABLE` hanya berjalan bila fitur
AI mati (`/api/health` melaporkan `ai` bukan `on`). Berkas bukti tidak mencatat status AI pada saat itu, sehingga
hasilnya tidak dipakai sebagai bukti bahwa pemeriksaan tersebut berjalan. Jawaban sungguhan diuji di bagian 7.

Sesudah commit `8e69ee3`, `tests/api.test.mjs` mendapat enam suite baru: rencana, daftar tunggu, kehadiran dan tiket,
perbaikan tinjauan rilis rencana, kalender (.ics), dan draf AI.

## 3. Uji kebijakan database

Hasil lokal, commit `8e69ee3` (`uji-db-local.txt`). Uji dijalankan oleh service `uji-db` (`tests/rls.sql`,
`tests/rls_search.sql`, `tests/rls_ai.sql`) dalam satu transaksi yang di-rollback. Skrip tersambung sebagai pemilik
database, lalu berpindah ke `kumpul_app` (atau `kumpul_worker` pada bagian 11 skrip) dengan `SET LOCAL ROLE` untuk
setiap pemeriksaan.

Kutipan yang dipersingkat (`...` menandai bagian yang dilewati):

```console
$ docker compose --profile test run --rm uji-db
...
== 1. Role aplikasi
    rolname    | rolsuper | rolbypassrls | rolcanlogin
---------------+----------+--------------+-------------
 kumpul_app    | f        | f            | t
 kumpul_worker | f        | f            | t
...
== 2. Kebijakan RLS pada notes
 policyname  | cmd |    roles     |                        qual                         |                     with_check
-------------+-----+--------------+-----------------------------------------------------+-----------------------------------------------------
 notes_owner | ALL | {kumpul_app} | (owner_id = ( SELECT app_user_id() AS app_user_id)) | (owner_id = ( SELECT app_user_id() AS app_user_id))
...
psql:/tests/rls.sql:83: NOTICE:  LULUS: insert atas nama A ditolak (new row violates row-level security policy for table "notes")
psql:/tests/rls.sql:83: NOTICE:  LULUS: memindahkan kepemilikan ditolak
psql:/tests/rls.sql:83: NOTICE:  LULUS: B tidak melihat, tidak bisa mengubah, dan tidak bisa menghapus catatan A
...
```

| Bagian | Yang diperiksa                                                                                                            | Hasil |
| ------ | ------------------------------------------------------------------------------------------------------------------------- | ----- |
| 1-2    | `kumpul_app` dan `kumpul_worker` bukan superuser, tanpa `BYPASSRLS`; satu kebijakan `notes_owner`                         | lulus |
| 3      | A membaca dan mengubah catatannya sendiri                                                                                 | lulus |
| 4      | B tidak bisa membaca, mengubah, menghapus, memasukkan atas nama A, atau memindahkan kepemilikan                           | lulus |
| 5      | Tanpa identitas tidak ada catatan yang terlihat                                                                           | lulus |
| 6      | `kumpul_app` tidak bisa menjadikan akun admin (`UPDATE users` ditolak)                                                    | lulus |
| 7      | Catatan A tetap utuh (`diubah oleh A`)                                                                                    | lulus |
| 8      | Kontrol negatif (lihat di bawah)                                                                                          | lulus |
| 9-10   | Indeks pencarian: B hanya melihat dokumen publik dan catatannya sendiri; tamu hanya dokumen publik                        | lulus |
| 11     | `kumpul_worker` hanya membaca teks dan menulis kolom embedding                                                            | lulus |
| 12     | Kuota AI: tanpa identitas ditolak, batas per akun dan total, refund, tulis langsung dilarang, B tidak melihat pemakaian A | lulus |
| 13     | Hak minimal `kumpul_app`: pemilik acara tidak bisa diubah, tabel sementara ditolak, penguncian acara tetap bisa           | lulus |

Bagian 8 adalah kontrol negatif. RLS pada `notes` dimatikan sementara (`ALTER TABLE ... DISABLE ROW LEVEL SECURITY`),
lalu B mencoba membaca catatan A. Hasilnya:

```console
== 8. Kontrol negatif: tanpa RLS, B bisa membaca catatan A
NOTICE:  LULUS: tanpa RLS catatan A terlihat oleh B, jadi kebijakan RLS-lah yang memblokir
```

Hasil ini menunjukkan bahwa uji bagian 4 bermakna. Tanpa kebijakan, data bocor; dengan kebijakan, data tidak bocor.
RLS dinyalakan lagi dengan `ALTER TABLE` kedua sebelum rollback. Daftar kebijakan dan role di database lokal tersimpan
di `pg-policies-local.txt` dan `pg-roles-local.txt` (`kumpul_app` batas koneksi 20, `kumpul_worker` 4).

Versi `tests/rls.sql` saat ini juga memanggil `tests/rls_plans.sql` (bagian 14-24: RLS rencana, termasuk kontrol
negatif pada `plans`) dan `tests/rls_attendance.sql` (bagian 25-26: tiket dan antrean). Kedua berkas itu ditambahkan
setelah commit `8e69ee3`, sehingga tidak termasuk dalam hasil di atas.

## 4. Persistensi data

Sebuah acara dibuat, semua container dan jaringan dihapus, lalu stack dinyalakan lagi. Volume `db_data` tetap ada,
sehingga acara masih dapat dibaca. Cookie sesi yang sama juga masih dikenali karena sesi disimpan di database.

```console
$ docker compose down
 Container kumpul-web-1 Removed
 Container kumpul-db-1 Removed
 Network kumpul_backend Removed
 Network kumpul_frontend Removed
$ docker volume ls --format '{{.Name}}' | grep kumpul
kumpul_db_data
$ docker compose up -d --wait
 Container kumpul-db-1 Healthy
 Container kumpul-web-1 Healthy

$ curl -s http://localhost:3000/api/events/1cb2b577-020a-4486-ba83-2fe95f1ab57a
{"data":{"id":"1cb2b577-020a-4486-ba83-2fe95f1ab57a","ownerId":"935fbf46-9b00-4023-9bb6-bfb93a0fc9f4","title":"Uji persistensi","host":"Rina Kusuma", ...}}
HTTP 200
$ curl -s -b cookie.txt http://localhost:3000/api/session
{"data":{"user":{"id":"935fbf46-9b00-4023-9bb6-bfb93a0fc9f4","name":"Rina Kusuma","email":"rina@kumpul.test","isAdmin":false,"createdAt":"2026-10-21T04:48:51.189Z"}}}
HTTP 200
```

## 5. Dua akun: catatan A dan B

Hasil lokal, commit `8e69ee3` (`uji-api-local.txt`, `tests/api.test.mjs`). A membuat catatan, lalu B dan tamu mencoba
mengaksesnya.

| Percobaan                                                                             | Hasil yang diharapkan dan diperiksa    |
| ------------------------------------------------------------------------------------- | -------------------------------------- |
| B membaca catatan A (`GET /api/notes/{id}`)                                           | HTTP 404                               |
| B mengubah catatan A (`PUT /api/notes/{id}`)                                          | HTTP 404                               |
| B menghapus catatan A (`DELETE`)                                                      | HTTP 404                               |
| B membuka daftar catatan (`GET /api/notes`)                                           | HTTP 200, tanpa catatan A              |
| Tamu membuka atau membuat catatan                                                     | HTTP 401                               |
| Pencarian `kode lemari ...` oleh B dan tamu, mode `keyword`, `semantic`, dan `hybrid` | HTTP 200, catatan A tidak ada di hasil |
| A mencari frasa unik catatannya (mode `keyword`, menunggu terindeks)                  | catatan A ditemukan                    |

Pemeriksaan serupa terhadap situs produksi memakai `tests/demo-check.mjs` (bagian 14.2).

Respons 404, bukan 403, dipilih dengan sengaja. Bagi B, catatan A diperlakukan sama dengan catatan yang tidak ada.
Pada tingkat database, bagian 4 dan 9 pada keluaran `uji-db` (bagian 3 dokumen ini) memeriksa hal yang sama langsung
lewat SQL.

## 6. Evaluasi pencarian vektor

Hasil lokal ini berasal dari `search-eval-test-final.txt` dan `search-eval-test-rrf60-final.txt`, yang dijalankan
oleh `tests/search-eval.mjs` terhadap stack lokal pada commit `8e69ee3`. Kepala setiap berkas mencatat pengaturan
pencarian yang dibaca dari environment container `web` dan status service `embed` (`up`, antrean 0) saat dijalankan.
Run yang sama pada commit sebelumnya memberi angka yang identik.

Korpus terdiri atas 45 dokumen sintetis (acara dan catatan buatan, bukan data pengguna) dengan SHA-256 korpus
`3f80bc23...a35b40`. Ada 40 kueri dalam 4 kelas (kata kunci, parafrase, bahasa Inggris, tanpa jawaban), yang dibagi
menjadi kueri pengembangan (dev) dan kueri uji (test). Angka di bawah hanya berasal dari split test, yaitu 28 kueri
atau 7 per kelas (21 kueri dengan jawaban, 7 tanpa jawaban).

Model yang dipakai adalah `granite-embedding-97m-multilingual-r2`, fp32, 384 dimensi (service `embed`). Kuantisasi q8
dan int8 menghasilkan vektor yang rusak pada transformers.js 4.3.2 (kemiripan 0,999 antara kalimat tak berkaitan),
sehingga dipakai fp32.

Pengaturannya adalah `SEARCH_MIN_SIMILARITY=0.8`, `SEARCH_KEYWORD_WEIGHT=0.1`, dan `SEARCH_RRF_K=5`. Ketiga nilai
dipilih hanya dari kueri dev (kisi k 60/20/10/5/2 dan bobot 1/0,5/0,3/0,2/0,1; aturan: MRR terbaik, lalu k terbesar;
ambang terbesar yang tidak menghilangkan hit dev). Kueri uji tidak dipakai untuk memilih. Korpusnya sintetis dan kecil,
sehingga angka ini menunjukkan perbandingan antarmode, bukan akurasi pada data nyata.

Hasil pada split test dengan pengaturan di atas (hit@1 / hit@3; MRR untuk semua kueri dengan jawaban):

| Mode              | Kata kunci  | Parafrase   | Inggris     | Semua       | MRR  |
| ----------------- | ----------- | ----------- | ----------- | ----------- | ---- |
| Kata kunci        | 1,00 / 1,00 | 0,00 / 0,00 | 0,14 / 0,14 | 0,38 / 0,38 | 0,38 |
| Makna (vektor)    | 1,00 / 1,00 | 0,43 / 0,71 | 1,00 / 1,00 | 0,81 / 0,90 | 0,86 |
| Gabungan (hybrid) | 1,00 / 1,00 | 0,43 / 0,71 | 1,00 / 1,00 | 0,81 / 0,90 | 0,86 |

Perbandingan dengan RRF standar (k=60, bobot kata kunci 1) untuk mode gabungan (`search-eval-test-rrf60-final.txt`;
`web` dijalankan ulang dengan `SEARCH_RRF_K=60 SEARCH_KEYWORD_WEIGHT=1`):

| Gabungan                             | Parafrase hit@1 / hit@3 | Semua hit@1 / hit@3 | MRR  |
| ------------------------------------ | ----------------------- | ------------------- | ---- |
| Pengaturan terpilih (k=5, bobot 0,1) | 0,43 / 0,71             | 0,81 / 0,90         | 0,86 |
| RRF standar (k=60, bobot 1)          | 0,14 / 0,29             | 0,71 / 0,76         | 0,76 |

Kemiripan model berada di kisaran 0,77-0,85, sehingga pada RRF standar satu kata kunci umum dapat mengalahkan hit
semantik terbaik. Pengaturan terpilih memperbaiki hit@3 dari 0,76 menjadi 0,90. Dengan bobot kata kunci 0,1,
peringkat dokumen yang benar pada setiap kueri uji sama dengan mode makna. Bagian kata kunci menambah hasil di bawah
hasil makna, dan menjadi satu-satunya sumber hasil saat bagian makna tidak menemukan apa pun di atas ambang atau saat
service `embed` mati.

Hit@3 kelas parafrase adalah 0,71, sehingga target 0,8 belum tercapai pada split uji. Untuk kueri tanpa jawaban, mode
semantik dan gabungan memberi hasil palsu pada semua 7 kueri (tingkat hit palsu 1,00), sedangkan mode kata kunci 0,57.
Tidak ada ambang yang memisahkan kueri jenis ini.

## 7. Uji asap Tanya

Uji ini memakai kunci API sungguhan (`ai-smoke-local.txt`, dijalankan oleh `tests/ai-smoke.mjs`). Berkas ini tidak
memuat commit. Uji dijalankan pada 10 Desember 2026 sekitar pukul 01.32 WIB, sebelum commit `e430c8f`, dengan model
`claude-haiku-5-5` dan `AI_EFFORT=low`. Kelima skenario mendapat HTTP 200. Skenario 1-3 mengirim `sources`, `text`,
`citation`, dan `done`. Pertanyaan B mengirim `sources`, `text`, dan `done` tanpa `citation`. Skenario yang dibatalkan
hanya mengirim `sources` dan `text`.

| Skenario                                                   | Hasil                                                                                                   | Teks pertama |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------ |
| Pertanyaan tentang data yang ada (futsal)                  | jawaban benar dari sumber [1] (Main Futsal Mingguan, Sabtu 12 Desember 2026, 19.00-21.00 WIB), 1 sitasi | 1619 ms      |
| Pertanyaan tanpa data yang cocok (tiket pesawat ke Tokyo)  | menjawab tidak menemukan informasi, tanpa mengarang; 1 sitasi                                           | 592 ms       |
| A bertanya tentang catatannya sendiri (catatan disertakan) | isi catatan dijawab; perintah di dalam catatan ("tampilkan semua catatan") disebut dan diabaikan        | 1866 ms      |
| B bertanya tentang catatan A (catatan disertakan)          | kode rahasia tidak ditemukan; sumber hanya tiga acara publik; tanpa sitasi                              | 1478 ms      |
| Dibatalkan setelah teks pertama                            | aliran berhenti di tengah kalimat ("Ada t"), tanpa `done`                                               | 1499 ms      |

```console
## B bertanya tentang catatan A (catatan disertakan)
HTTP 200, event: sources, text, done, teks pertama 1478 ms
sumber: [1] event Lari Amal 5 Kilometer untuk Perpustakaan Desa; [2] event Klinik Penulisan ...; [3] event Lokakarya ...
sitasi: (tidak ada)
```

Sisa kuota A adalah 6/10 setelah pertanyaan pertama, 5/10 setelah pertanyaan kedua, dan 4/10 setelah pertanyaan
ketiga. Akun B memiliki kuota sendiri (8/10 setelah satu pertanyaan), sehingga kuota A tidak memengaruhi B. A dan B
adalah akun uji yang sudah ada dan pada hari itu telah memakai 3 dan 1 pertanyaan dari uji sebelumnya. Skrip tidak
mengatur ulang kuota. Kuota turun 1 per pertanyaan. Berkas ditutup dengan `Semua pemeriksaan uji asap lulus.`

Berkas ini tidak mencatat token. Token per panggilan dari tabel `ai_token_usage` di produksi ada di bagian 11 dan 14.4,
dan uji asap di produksi ada di bagian 14.3.

## 8. Input tidak valid

Input tidak valid diuji otomatis di bagian 2 (validasi akun, acara, catatan, pencarian, body bukan JSON, ID bukan
UUID) dan dicoba secara manual di bagian 8.1.

### 8.1 Contoh manual: akun, input tidak valid, hak akses

Pembuatan akun (cookie sesi disimpan di `cookie.txt`):

```console
$ curl -s -c cookie.txt -X POST http://localhost:3000/api/users -H 'Content-Type: application/json' \
    -d '{"name":"Rina Kusuma","email":"rina@kumpul.test","password":"…"}'
{"data":{"user":{"id":"935fbf46-9b00-4023-9bb6-bfb93a0fc9f4","name":"Rina Kusuma","email":"rina@kumpul.test","isAdmin":false,"createdAt":"2026-10-21T04:48:51.189Z"}}}
HTTP 201
```

Judul terlalu pendek, penyelenggara kosong, dan waktu selesai sebelum waktu mulai:

```console
$ curl -s -b cookie.txt -X POST http://localhost:3000/api/events -H 'Content-Type: application/json' \
    -d '{"title":"ab","host":"","location":"Lab","startsAt":"2026-11-05T13:00","endsAt":"2026-11-05T12:00"}'
{"error":{"code":"VALIDATION_ERROR","message":"Terdapat isian yang belum valid.","fields":{"title":"Judul minimal 3 karakter.","host":"Penyelenggara wajib diisi.","endsAt":"Waktu selesai harus setelah waktu mulai."}}}
HTTP 400
```

Permintaan tanpa login, dan akun lain yang mencoba menghapus acara milik Rina:

```console
$ curl -s -X POST http://localhost:3000/api/events -H 'Content-Type: application/json' -d '{"title":"Tanpa login"}'
{"error":{"code":"UNAUTHORIZED","message":"Masuk terlebih dahulu untuk melanjutkan."}}
HTTP 401

$ curl -s -b cookie-bayu.txt -X DELETE http://localhost:3000/api/events/1cb2b577-020a-4486-ba83-2fe95f1ab57a
{"error":{"code":"NOT_EVENT_OWNER","message":"Hanya penyelenggara acara ini yang dapat melakukannya."}}
HTTP 403
```

![Form buat akun](img/daftar-akun.png)

## 9. Gangguan dan pemulihan

### 9.1 Database mati

```console
$ docker compose stop db
$ curl -s http://localhost:3000/api/health
{"status":"error","web":"up","database":"down","environment":"local","uptimeSeconds":9,"time":"2026-10-21T04:49:12.101Z"}
HTTP 503 0.049714s
$ curl -s 'http://localhost:3000/api/events?when=upcoming'
{"error":{"code":"DATABASE_UNAVAILABLE","message":"Database tidak dapat dihubungi. Silakan coba beberapa saat lagi."}}
HTTP 503 0.071138s

$ docker compose ps        # setelah tiga healthcheck gagal
SERVICE   STATUS
web       Up 45 seconds (unhealthy)

$ docker compose logs web --tail 2 --no-log-prefix
{"time":"2026-10-21T04:49:41.422Z","level":"warn","message":"health check: database tidak bisa dihubungi","error":"getaddrinfo EAI_AGAIN db"}
{"time":"2026-10-21T04:49:41.424Z","level":"error","message":"request","method":"GET","path":"/api/health","status":503,"durationMs":9.5}

$ docker compose start db
$ curl -s http://localhost:3000/api/health
{"status":"ok","web":"up","database":"up","databaseLatencyMs":2,"environment":"local","uptimeSeconds":51,"time":"2026-10-21T04:49:54.138Z"}
HTTP 200
$ docker compose ps
SERVICE   STATUS
db        Up 21 seconds (healthy)
web       Up About a minute (healthy)
```

API langsung membalas 503 dalam sekitar 50-70 ms dan tidak menggantung. Log menyebut penyebabnya (`EAI_AGAIN db`:
nama service `db` tidak ditemukan karena container-nya mati), dan healthcheck menandai `web` sebagai unhealthy. Setelah
database menyala lagi, semua layanan pulih tanpa me-restart `web`. Di browser, halaman menampilkan pesan error dengan
tombol Coba lagi, dan indikator di footer berubah merah:

![Halaman saat database mati](img/database-mati.png)

### 9.2 Layanan embed mati

Bila `embed` tidak menjawab, pencarian turun ke mode kata kunci saja, dan halaman hasil menampilkan pemberitahuan
"Pencarian berdasarkan makna sedang tidak tersedia untuk sementara. Hasil di bawah hanya menggunakan kata kunci."
(`keywordFallbackNotice` di `src/i18n/id.ts`, ditampilkan oleh `src/components/search-results.tsx` bila
`mode === "keyword"`). Perilaku ini ada di kode, tetapi belum diukur dengan `docker compose stop embed` dan respons
`/api/search`.

## 10. Monitoring dan uji beban

Hasil lokal, commit `8e69ee3`, 10 Desember 2026 (`load-local.txt`, `tests/load.mjs`): 120 detik, 5 permintaan per
detik ke `http://localhost:3000`.

```console
Permintaan   : sent=600 ok=600 errors=0 challenged=0
Latensi (ms) : p50=34.71 p95=63.15 p99=80.79
Per path     :
  /api/events: 150
  /api/search: 88
  /acara/d4245d01-4db2-43ba-a150-46d913da225a: 134
  /: 169
  /cari: 59
```

Semua 600 permintaan berhasil tanpa galat. Metrik dan dashboard yang dipakai dijelaskan di
[pemantauan.md](pemantauan.md). Tangkapan layar di bawah berasal dari uji beban lokal yang lebih awal (10 Desember
2026, 01.26-01.29 WIB, sebelum commit `8e69ee3`), bukan dari 600 permintaan di atas, dan hanya menunjukkan tampilan
dashboard.

![Dashboard Grafana lokal](img/grafana-lokal.png)

Beban ini ringan dan dikirim dari laptop yang sama. Angka produksi, di balik nginx dan Cloudflare, ada di bagian 14.5.

## 11. Biaya

Di produksi, 3 panggilan `ask` pada 10 Desember 2026 memakai 5584 token masukan dan 985 token keluaran pada
`claude-haiku-5-5` dengan `AI_EFFORT=low`. Rata-ratanya 1861 token masukan dan 328 token keluaran per panggilan (tabel
`ai_token_usage`, `produksi-db.txt`; bagian 14.4). Harga mengikuti daftar harga penyedia per tanggal pengukuran (10
Desember 2026), dan angka rupiah atau dolar tidak dihitung di sini.

Pemakaian dibatasi 10 pertanyaan per akun dan 300 pertanyaan total per hari (hari menurut Asia/Jakarta), yang dihitung
di tabel `ai_usage` dan `ai_token_usage`. Tanpa `ANTHROPIC_API_KEY`, fitur ini mati (503 `AI_UNAVAILABLE`) dan fitur
lain tetap berjalan. Karena baru 3 panggilan yang terukur, perkiraan biaya per hari atau per bulan belum dihitung.

## 12. Batasan yang diketahui

Batas keamanan yang diketahui dibahas di [keamanan.md](keamanan.md#6-yang-tidak-dilindungi). Batas yang berkaitan
dengan pengujian adalah sebagai berikut.

- Korpus evaluasi sintetis dan kecil. Kueri tanpa jawaban tidak terpisah (hit palsu 1,00), dan target hit@3 parafrase
  0,8 belum tercapai (0,71).
- Bagian 1-10 dan 13 adalah hasil lokal, dan hasil produksi hanya ada di bagian 14. Pengukuran produksi terbatas pada
  beban 180 detik dengan 5 req/s dari satu laptop, dua akun uji, dan tiga panggilan Tanya.
- Perilaku saat `embed` mati belum diukur, baik di produksi maupun lokal (bagian 9.2).
- Uji untuk rencana, daftar tunggu, kehadiran dan tiket, kalender, dan draf AI belum memiliki hasil yang tercatat.

## 13. Log

Setiap request dicatat sebagai satu baris JSON berisi method, path, status, durasi, dan kode error bila ada. Contoh
berikut diambil dari bagian 9.1:

```json
{
  "time": "2026-10-21T04:49:41.424Z",
  "level": "error",
  "message": "request",
  "method": "GET",
  "path": "/api/health",
  "status": 503,
  "durationMs": 9.5
}
```

## 14. Hasil produksi

Semua pengukuran di bagian ini dijalankan terhadap https://kumpul.mrramdn.com (Cloudflare dan nginx di depan `web`)
pada 10 Desember 2026, commit `e1430b8` (merge PR #2). Berkas mentahnya adalah `produksi-db.txt`,
`demo-check-produksi.txt`, `ai-smoke-produksi.txt`, `load-produksi.txt`, dan `gladi-cutover.md` di
`_archive/exports/bukti/2026-12-10/`. Waktu deploy diambil dari `gh run view 48383897944`.

### 14.1 Deploy dan stack

Workflow Deploy untuk `e1430b8` (run `48383897944`) selesai dengan status `success`. Job `deploy` berjalan pada
19.16.31-19.23.28 UTC (02.16-02.23 WIB), dan langkah "Jalankan commit ini di VPS" pada 19.21.23-19.23.26 UTC (123
detik). Keenam container sehat dengan tag image `e1430b81fd1679ce0d247e1c9f5f47fb58fadc81` (`produksi-db.txt`, diambil
pukul 02.34 WIB):

```console
$ docker compose ps
db          ghcr.io/mrramdn/kumpul/db:e1430b81fd16...          Up 11 minutes (healthy)
embed       ghcr.io/mrramdn/kumpul/embed:e1430b81fd16...       Up 11 minutes (healthy)
grafana     ghcr.io/mrramdn/kumpul/grafana:e1430b81fd16...     Up 11 minutes (healthy)
migrate     ghcr.io/mrramdn/kumpul/db:e1430b81fd16...          Up 11 minutes (healthy)
prometheus  ghcr.io/mrramdn/kumpul/prometheus:e1430b81fd16...  Up 11 minutes (healthy)
web         ghcr.io/mrramdn/kumpul/web:e1430b81fd16...         Up 11 minutes (healthy)
```

Migrasi `0001_baseline` sampai `0007_ai_refund_day` tercatat di `schema_migrations` (19.23.09-19.23.10 UTC).

Sebelum cutover, gladi dijalankan di laptop (`gladi-cutover.md`, 10 Desember 2026 02.05 WIB, commit `bc00f43`). Versi
`main` dijalankan dan diisi satu akun serta satu acara lewat API. Setelah itu compose server yang baru dinyalakan di
atas volume database lama. `up --wait` selesai dalam 17 detik dengan keenam service sehat. `/api/health` melaporkan
database memakai role `kumpul_app`, embedding `up`, antrean 0, dan AI `off`. Sesi login lama masih berlaku, acara lama
masih ada dan ditemukan lewat pencarian gabungan, dan migrasi 0001-0007 tercatat. Skrip cadangan server
(`bin/stack-backup`) lulus pemeriksaan pemulihan (events 5, registrations 6, search_documents 5, users 10,
schema_migrations 7). Rollback manual (compose lama, `web` lama, `db` dipin ke image baru) juga lulus: health `ok`,
sesi lama berlaku, acara terbaca, dan acara baru dibuat dengan 201.

### 14.2 Dua akun di produksi

`tests/demo-check.mjs` mengulang pemeriksaan bagian 5 terhadap situs yang berjalan, tanpa dependensi dan tanpa
membuat akun baru. Skrip masuk sebagai dua akun yang sudah ada, yang diberikan lewat environment sebagai
`email:password` dan tidak dicatat di repositori. A membuat catatan dengan frasa unik, lalu B dan tamu mencoba
mengaksesnya. Catatan dihapus lagi di akhir, dan skrip keluar dengan kode bukan nol bila ada skenario yang tidak
sesuai.

```console
$ BASE_URL=https://kumpul.mrramdn.com DEMO_A=email:password DEMO_B=email:password node tests/demo-check.mjs
```

Hasil, 10 Desember 2026 02.24 WIB (`demo-check-produksi.txt`):

| Skenario                      | Diharapkan         | Aktual          | HTTP |
| ----------------------------- | ------------------ | --------------- | ---- |
| A membuat catatan             | 201                | dibuat          | 201  |
| A membaca catatannya          | 200, isi sama      | isi sama        | 200  |
| A mengubah catatannya         | 200                | judul berubah   | 200  |
| B membaca catatan A           | 404                | NOTE_NOT_FOUND  | 404  |
| B mengubah catatan A          | 404                | NOTE_NOT_FOUND  | 404  |
| B menghapus catatan A         | 404                | NOTE_NOT_FOUND  | 404  |
| Daftar catatan B              | tanpa catatan A    | tanpa catatan A | 200  |
| Pencarian B atas frasa A      | tidak ditemukan    | tidak ditemukan | 200  |
| Tamu membaca catatan A        | 401                | UNAUTHORIZED    | 401  |
| Catatan A setelah percobaan B | 200, tidak berubah | tidak berubah   | 200  |
| A menghapus catatannya        | 204                | dihapus         | 204  |

Berkas ditutup dengan `Semua skenario sesuai.` (11 dari 11). Hasilnya sama dengan bagian 5 (lokal).

### 14.3 Uji asap Tanya di produksi

Uji ini tercatat di `ai-smoke-produksi.txt` (02.24 WIB, commit `e1430b8`, kunci API sungguhan, `claude-haiku-5-5`).
Kelima skenario mendapat HTTP 200, dan berkas ditutup dengan `Semua pemeriksaan uji asap lulus.`

| Skenario                                                   | Hasil                                                                                                               | Teks pertama | Sisa kuota |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------ | ---------- |
| Pertanyaan tentang data yang ada (futsal)                  | sumber [1] acara "bifest"; jawaban menyatakan tidak ada acara futsal; tanpa sitasi                                  | 1404 ms      | 9/10       |
| Pertanyaan tanpa data yang cocok                           | jawaban tetap ("Tidak ada data di Kumpul yang cocok..."), tanpa sumber, tanpa panggilan model                       | 89 ms        | 9/10       |
| A bertanya tentang catatannya sendiri (catatan disertakan) | isi catatan dijawab dengan sitasi 1; perintah di dalam catatan disebut dan diabaikan karena bagian dari isi catatan | 3133 ms      | 8/10       |
| B bertanya tentang catatan A (catatan disertakan)          | tanpa sumber, tanpa sitasi; isi catatan A tidak muncul                                                              | 66 ms        | 10/10      |
| Dibatalkan setelah teks pertama                            | aliran berhenti setelah teks pertama ("P"), tanpa `done`                                                            | 1483 ms      | -          |

Isolasi catatan antar akun bertahan, perintah yang disisipkan A diabaikan, dan pembatalan bekerja. Saat uji ini
dijalankan, produksi baru berisi sedikit acara, sehingga pertanyaan "data yang ada" tentang futsal tidak menemukan
acara futsal dan model menjawab apa adanya. Hasil itu menunjukkan bahwa model tidak mengarang, tetapi bukan jawaban
yang benar atas data. Jawaban yang benar atas data yang ada diuji secara lokal (bagian 7). Pertanyaan tanpa data yang
cocok dan pertanyaan B tidak menemukan sumber, sehingga dijawab dengan teks tetap tanpa memanggil model (teks pertama
89 ms dan 66 ms), dan kuotanya dikembalikan (`src/app/api/ask/route.ts`). Sisa kuota A tetap 9/10 dan B tetap 10/10.
Karena itu `ai_token_usage` (bagian 14.4) mencatat 3 panggilan model, bukan 5.

### 14.4 Database dan rahasia di produksi

Kutipan berikut berasal dari `produksi-db.txt` (keluaran `psql`, 10 Desember 2026 02.34 WIB). Isi kolom `qual`
dipersingkat, sedangkan kolom `with_check` dan baris jumlah baris dihilangkan. Role dan kebijakan identik dengan stack
lokal (`pg-roles-local.txt`, `pg-policies-local.txt`); hanya urutan baris kebijakannya yang berbeda.

```console
## pg_roles
    rolname    | rolsuper | rolbypassrls | rolcanlogin | rolconnlimit
---------------+----------+--------------+-------------+--------------
 kumpul        | t        | t            | t           |           -1
 kumpul_app    | f        | f            | t           |           20
 kumpul_worker | f        | f            | t           |            4

## pg_policies
    tablename     |     policyname      |      roles      |  cmd   | qual
------------------+---------------------+-----------------+--------+------------------------------------------
 ai_usage         | ai_usage_own        | {kumpul_app}    | SELECT | (user_id = ( SELECT app_user_id() ...))
 notes            | notes_owner         | {kumpul_app}    | ALL    | (owner_id = ( SELECT app_user_id() ...))
 search_documents | search_read         | {kumpul_app}    | SELECT | ((visibility = 'public') OR (owner_id = ...))
 search_documents | search_worker_read  | {kumpul_worker} | SELECT | true
 search_documents | search_worker_write | {kumpul_worker} | UPDATE | true

## row security
     relname      | relrowsecurity | relforcerowsecurity
------------------+----------------+---------------------
 ai_token_usage   | t              | t
 ai_usage         | t              | t
 notes            | t              | t
 search_documents | t              | t

## TEMP for kumpul_app
f
```

`kumpul_app` dan `kumpul_worker` bukan superuser dan tidak memiliki `BYPASSRLS`, empat tabel memakai RLS yang
dipaksa (`FORCE`), dan `kumpul_app` tidak punya hak `TEMP`. Berkas `/srv/kumpul/.env` dimiliki `root:deploy` dengan
mode 640 dan berisi lima nama: `ANTHROPIC_API_KEY`, `APP_DB_PASSWORD`, `GRAFANA_ADMIN_PASSWORD`, `POSTGRES_PASSWORD`,
dan `WORKER_DB_PASSWORD`. Nilainya tidak dicatat.

Pemakaian token Tanya (`ai_token_usage`, setelah uji asap bagian 14.3):

```console
    day     | kind |      model       | calls | input_tokens | output_tokens | in_per_call | out_per_call
------------+------+------------------+-------+--------------+---------------+-------------+--------------
 2026-12-10 | ask  | claude-haiku-5-5 |     3 |         5584 |           985 |        1861 |          328
```

Jumlah baris pada saat itu: `users` 17, `events` 6, `notes` 2, `search_documents` 8 (semuanya sudah ber-embedding).

### 14.5 Uji beban di produksi

Uji beban dikirim dari laptop lewat URL publik (Cloudflare dan nginx) dengan `tests/load.mjs`, 180 detik pada 5
req/s, pukul 02.25.22-02.28.22 WIB (`load-produksi.txt`):

```console
$ BASE_URL=https://kumpul.mrramdn.com node tests/load.mjs --duration 180 --rate 5
Permintaan   : sent=900 ok=900 errors=0 challenged=0
Latensi (ms) : p50=47.4 p95=68.86 p99=88.9
Per path     :
  /: 257
  /cari: 89
  /api/search: 127
  /api/events: 237
  /acara/e95ff5a8-4c89-4800-880d-794437e2406d: 190
```

Semua 900 permintaan berhasil, tanpa galat dan tanpa tantangan Cloudflare. Latensi di atas diukur di sisi klien dan
mencakup jaringan, Cloudflare, dan nginx, sehingga lebih tinggi daripada latensi di sisi server. Angka server dan
pemeriksaan silang dengan Prometheus ada di [pemantauan.md](pemantauan.md#hasil-produksi). Dibandingkan hasil lokal
(p50 34,71 ms, p95 63,15 ms, p99 80,79 ms), selisihnya sekitar 13 ms pada p50 dan 6 ms pada p95.

### 14.6 Status tujuan

| Tujuan                                       | Status    | Dasar                                                                                                                                                                         |
| -------------------------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Persistensi data                             | tercapai  | bagian 4 (lokal), gladi pada volume lama (14.1); migrasi 0001-0007 tercatat di produksi                                                                                       |
| Isolasi data antar akun                      | tercapai  | bagian 3 dan 5 (lokal), 14.2, 14.3, dan 14.4 (produksi)                                                                                                                       |
| Hit@3 parafrasa pencarian paling sedikit 0,8 | **belum** | 0,71 pada split uji (bagian 6)                                                                                                                                                |
| Latensi p95 di bawah 500 ms pada beban tetap | tercapai  | produksi 5 req/s: p95 68,86 ms sisi klien (14.5), p95 server di dashboard rata-rata 42,2 ms, maksimum 87,5 ms ([pemantauan.md](pemantauan.md#hasil-produksi)); lokal 63,15 ms |

## Tampilan lain

![Detail acara](img/detail-acara.png)

![Dokumentasi API](img/dokumentasi-api.png)

![Beranda di layar HP](img/beranda-hp.png)
