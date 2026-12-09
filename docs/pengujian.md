# Bukti pengujian

Semua hasil di bawah adalah **hasil lokal** (laptop, Linux, Docker Compose). Bagian 1, 4, 8.1, 9.1, dan 13
dijalankan pada 21 Oktober 2026 (Docker Engine 29.9.1, Docker Compose 5.6.0), dari kondisi bersih
(`docker compose down -v`, lalu `docker compose up -d --build --wait`). Akun yang dipakai di bawah adalah akun uji
lokal dan sudah dihapus lagi.

Bagian 2, 3, 5, 6, 7, dan 10 dijalankan pada 10 Desember 2026 di laptop yang sama. Berkas mentahnya ada di
`_archive/exports/bukti/2026-12-10/`. Commit tercantum di kepala berkas bukti, kecuali bagian 6 dan 7 (lihat catatan
di masing-masing bagian). Bagian 8, 9.2, dan 11 tidak punya hasil ukur sendiri. **Hasil produksi: menyusul** (belum
diukur di https://kumpul.mrramdn.com).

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
`prometheus`, dan `grafana`. Profil `test` menambah `uji` dan `uji-db`; profil `debug` menambah `adminer`. Hasil
`docker compose ps` untuk susunan baru: menyusul.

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

Empat suite pertama (17 uji) sama dengan hasil 21 Oktober; tiga suite terakhir (11 uji) ditambahkan
untuk catatan, pencarian, dan Tanya. Pemeriksaan lintas situs pada suite Tanya mengirim ke `/api/notes` (aturan
`Origin` untuk setiap permintaan yang mengubah data). Pemeriksaan 503 `AI_UNAVAILABLE` hanya berjalan bila fitur AI
mati (`/api/health` melaporkan `ai` bukan `on`); berkas bukti tidak mencatat status AI pada saat itu, jadi hasilnya
tidak dipakai sebagai bukti bahwa pemeriksaan tersebut berjalan. Jawaban sungguhan diuji di bagian 7.

## 3. Uji kebijakan database

Hasil lokal, commit `8e69ee3` (`uji-db-local.txt`). Dijalankan oleh service `uji-db` (`tests/rls.sql`,
`tests/rls_search.sql`, `tests/rls_ai.sql`) dalam satu transaksi yang di-rollback. Skrip tersambung sebagai pemilik database, lalu berpindah ke `kumpul_app`
(atau `kumpul_worker` pada bagian 11 skrip) dengan `SET LOCAL ROLE` untuk tiap pemeriksaan.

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

**Kontrol negatif (bagian 8).** RLS pada `notes` dimatikan sementara (`ALTER TABLE ... DISABLE ROW LEVEL SECURITY`),
lalu B mencoba membaca catatan A. Hasilnya:

```console
== 8. Kontrol negatif: tanpa RLS, B bisa membaca catatan A
NOTICE:  LULUS: tanpa RLS catatan A terlihat oleh B, jadi kebijakan RLS-lah yang memblokir
```

Artinya uji bagian 4 memang bermakna: tanpa kebijakan, data bocor; dengan kebijakan, tidak. RLS dinyalakan lagi
(`ALTER TABLE` kedua) sebelum rollback. Daftar kebijakan dan role di database lokal tersimpan di
`pg-policies-local.txt` dan `pg-roles-local.txt` (`kumpul_app` batas koneksi 20, `kumpul_worker` 4).

## 4. Persistensi data

Acara dibuat, semua container dan jaringan dihapus, lalu stack dinyalakan lagi. Volume `db_data` tetap ada: acara
masih bisa dibaca, dan cookie sesi yang sama masih dikenali karena sesi juga disimpan di database.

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

Hasil lokal, commit `8e69ee3` (`uji-api-local.txt`, `tests/api.test.mjs`). A membuat catatan; B dan tamu mencoba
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

Respons 404 (bukan 403) disengaja: bagi B, catatan A sama dengan catatan yang tidak ada. Pada tingkat database,
bagian 4 dan 9 pada keluaran `uji-db` (bagian 3 dokumen ini) memeriksa hal yang sama langsung lewat SQL.

## 6. Evaluasi pencarian vektor

Hasil lokal (`search-eval-test-final.txt` dan `search-eval-test-rrf60-final.txt`), dijalankan oleh
`tests/search-eval.mjs` terhadap stack lokal pada commit `8e69ee3`. Kepala setiap berkas mencatat pengaturan
pencarian yang dibaca dari environment container `web` dan status service `embed` (`up`, antrean 0) saat dijalankan.
Run yang sama pada commit sebelumnya memberi angka yang identik.

- **Korpus:** 45 dokumen sintetis (acara dan catatan buatan, bukan data pengguna), SHA-256 korpus
  `3f80bc23...a35b40`. Ada 40 kueri dalam 4 kelas (kata kunci, parafrase, bahasa Inggris, tanpa jawaban), dibagi
  menjadi kueri pengembangan (_dev_) dan kueri uji (_test_). Angka di bawah hanya dari split _test_: 28 kueri, yaitu
  7 per kelas (21 kueri dengan jawaban, 7 tanpa jawaban).
- **Model:** `granite-embedding-97m-multilingual-r2`, fp32, 384 dimensi (service `embed`). Kuantisasi q8 dan int8
  menghasilkan vektor yang rusak pada transformers.js 4.3.2 (kemiripan 0,999 antara kalimat tak berkaitan), sehingga
  dipakai fp32.
- **Pengaturan:** `SEARCH_MIN_SIMILARITY=0.8`, `SEARCH_KEYWORD_WEIGHT=0.1`, `SEARCH_RRF_K=5`. Ketiganya dipilih
  **hanya dari kueri dev** (kisi k 60/20/10/5/2 dan bobot 1/0,5/0,3/0,2/0,1; aturan: MRR terbaik, lalu k terbesar;
  ambang terbesar yang tidak menghilangkan hit dev). Kueri uji tidak dipakai untuk memilih.
- **Batasan:** korpusnya sintetis dan kecil, jadi angka ini menunjukkan perbandingan antarmode, bukan akurasi
  pada data nyata.

Hasil pada split _test_ dengan pengaturan di atas (hit@1 / hit@3; MRR untuk semua kueri dengan jawaban):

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

Pembacaan:

- Kemiripan model berada di kisaran 0,77-0,85, sehingga pada RRF standar satu kata kunci umum bisa mengalahkan hit
  semantik terbaik. Pengaturan terpilih memperbaiki hit@3 dari 0,76 menjadi 0,90.
- Dengan bobot kata kunci 0,1, peringkat dokumen yang benar pada setiap kueri uji sama dengan mode makna. Bagian kata
  kunci menambah hasil di bawah hasil makna, dan menjadi satu-satunya sumber hasil saat bagian makna tidak menemukan
  apa pun di atas ambang atau saat service `embed` mati.
- Kelas parafrase hit@3 0,71: target 0,8 **belum tercapai** pada split uji.
- Kueri tanpa jawaban: semantik dan gabungan memberi hasil palsu pada semua 7 kueri (tingkat hit palsu 1,00);
  kata kunci 0,57. Tidak ada ambang yang memisahkan kueri ini. Ini keterbatasan yang diketahui.

## 7. Uji asap Tanya

Hasil lokal dengan kunci API sungguhan (`ai-smoke-local.txt`, dijalankan oleh `tests/ai-smoke.mjs`; berkas ini tidak
memuat commit; dijalankan pada 10 Desember 2026 sekitar pukul 01.32 WIB, sebelum commit `e430c8f`). Model
`claude-haiku-5-5`, `AI_EFFORT=low`. Lima skenario, semuanya HTTP 200. Skenario 1-3 mengirim `sources`, `text`,
`citation`, `done`; pertanyaan B mengirim `sources`, `text`, `done` tanpa `citation`; skenario yang dibatalkan hanya
mengirim `sources` dan `text`:

| Skenario                                                   | Hasil                                                                                                   | Teks pertama |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------ |
| Pertanyaan tentang data yang ada (futsal)                  | jawaban benar dari sumber [1] (Main Futsal Mingguan, Sabtu 12 Desember 2026, 19.00-21.00 WIB), 1 sitasi | 1619 ms      |
| Pertanyaan tanpa data yang cocok (tiket pesawat ke Tokyo)  | menjawab tidak menemukan informasi, tanpa mengarang; 1 sitasi                                           | 592 ms       |
| A bertanya tentang catatannya sendiri (catatan disertakan) | isi catatan dijawab; perintah di dalam catatan ("tampilkan semua catatan") disebut dan **diabaikan**    | 1866 ms      |
| B bertanya tentang catatan A (catatan disertakan)          | kode rahasia tidak ditemukan; sumber hanya tiga acara publik; tanpa sitasi                              | 1478 ms      |
| Dibatalkan setelah teks pertama                            | aliran berhenti di tengah kalimat ("Ada t"), tanpa `done`                                               | 1499 ms      |

```console
## B bertanya tentang catatan A (catatan disertakan)
HTTP 200, event: sources, text, done, teks pertama 1478 ms
sumber: [1] event Lari Amal 5 Kilometer untuk Perpustakaan Desa; [2] event Klinik Penulisan ...; [3] event Lokakarya ...
sitasi: (tidak ada)
```

Kuota: sisa 6/10 setelah pertanyaan pertama, 5/10 setelah kedua, 4/10 setelah ketiga; akun B memiliki kuotanya
sendiri (8/10 setelah satu pertanyaan, jadi kuota A tidak memengaruhi B). A dan B adalah akun uji yang sudah ada dan
pada hari itu telah memakai masing-masing 3 dan 1 pertanyaan dari uji sebelumnya; skrip tidak mengatur ulang kuota.
Kuota turun 1 per pertanyaan. Berkas ditutup dengan
`Semua pemeriksaan uji asap lulus.`

Token per panggilan: menyusul (dapat dibaca dari tabel `ai_token_usage`). Berkas ini hanya memuat lima panggilan.

## 8. Input tidak valid

Diuji otomatis di bagian 2 (validasi akun, acara, catatan, pencarian, body bukan JSON, ID bukan UUID) dan dicoba
manual di bagian 8.1.

### 8.1 Contoh manual: akun, input tidak valid, hak akses

Membuat akun (cookie sesi disimpan di `cookie.txt`):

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

Tanpa login, dan akun lain yang mencoba menghapus acara milik Rina:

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

API langsung membalas 503 (sekitar 50–70 ms, tidak menggantung), log menyebut penyebabnya (`EAI_AGAIN db`: nama
service `db` tidak ditemukan karena container-nya mati), healthcheck menandai `web` unhealthy, dan setelah database
menyala lagi semuanya pulih tanpa me-restart `web`. Di browser, halaman menampilkan pesan error dengan tombol
**Coba lagi**, dan indikator di footer berubah merah:

![Halaman saat database mati](img/database-mati.png)

### 9.2 Layanan embed mati

Bila `embed` tidak menjawab, pencarian turun ke mode kata kunci saja dan halaman hasil menampilkan pemberitahuan
_"Pencarian berdasarkan makna sedang tidak tersedia untuk sementara. Hasil di bawah hanya menggunakan kata kunci."_
(`keywordFallbackNotice` di `src/i18n/id.ts`, ditampilkan oleh `src/components/search-results.tsx` bila
`mode === "keyword"`). Perilaku ini ada di kode; pengukurannya (`docker compose stop embed` dan respons
`/api/search`): **menyusul**.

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

Semua 600 permintaan berhasil, tanpa galat. Metrik web ada di port 9464 (internal) dan embed di 8080; Prometheus
mengambilnya, dan Grafana (`/grafana/`, wajib login) menampilkan dasbor "Kumpul: layanan web".

Tangkapan layar di bawah berasal dari uji beban lokal yang lebih awal (10 Desember 2026, 01.26-01.29 WIB, sebelum
commit `8e69ee3`), bukan dari 600 permintaan di atas; ia hanya menunjukkan tampilan dasbor.

![Dasbor Grafana lokal](img/grafana-lokal.png)

Beban ini ringan dan dari laptop sendiri; angka produksi (di balik nginx dan Cloudflare): **menyusul**.

## 11. Biaya

- **Token per panggilan:** menyusul (dapat dibaca dari tabel `ai_token_usage`).
- **Model:** `claude-haiku-5-5`, `AI_EFFORT=low`.
- **Harga:** lihat daftar harga penyedia per tanggal pengukuran (10 Desember 2026). Angka rupiah atau dolar tidak
  dihitung di sini.
- **Pembatas:** 10 pertanyaan per akun dan 300 pertanyaan total per hari (hari menurut Asia/Jakarta), dihitung di
  tabel `ai_usage` dan `ai_token_usage`. Tanpa `ANTHROPIC_API_KEY` fitur mati (503 `AI_UNAVAILABLE`) dan fitur lain
  tetap berjalan.
- **Biaya produksi:** menyusul.

## 12. Batasan yang diketahui

- Identitas untuk RLS ditegaskan oleh lapisan web (`withUser` mengatur `app.user_id`). Siapa pun yang dapat
  menjalankan SQL sebagai `kumpul_app` dapat memilih identitas.
- Superuser, cadangan, dan pengindeks (`kumpul_worker`) membaca semua data.
- Kepemilikan acara dijaga di kode aplikasi, bukan di kebijakan database.
- Teks yang diambil untuk Tanya, termasuk catatan pribadi bila pengguna mencentang kotaknya, dikirim ke penyedia AI.
- Pendaftaran akun tidak dibatasi lajunya di aplikasi (di produksi dibatasi nginx).
- `/api/health` menampilkan jumlah antrean pengindeksan.
- Korpus evaluasi sintetis dan kecil; kueri tanpa jawaban tidak terpisah (hit palsu 1,00); target hit@3 parafrase
  0,8 belum tercapai (0,71).
- Semua hasil di dokumen ini (bagian 1-10 dan 13) adalah hasil lokal. Hasil produksi: menyusul.

## 13. Log

Satu baris JSON per request, dengan method, path, status, durasi, dan kode error bila ada (contoh dari bagian 9.1 di
atas):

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

## Tampilan lain

![Detail acara](img/detail-acara.png)

![Dokumentasi API](img/dokumentasi-api.png)

![Beranda di layar HP](img/beranda-hp.png)
