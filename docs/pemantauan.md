# Pemantauan

Kumpul memakai Prometheus untuk mengumpulkan metrik dan Grafana untuk menampilkannya. Keduanya berjalan sebagai
layanan di `compose.yaml`, jadi setelah `.env` disalin dari `.env.example`, satu `docker compose up -d --build --wait` sudah menjalankan seluruh stack beserta dashboardnya.

## 1. Apa yang diukur dan mengapa

| Yang diukur                                     | Alasan                                                                           |
| ----------------------------------------------- | -------------------------------------------------------------------------------- |
| Laju permintaan, latensi, rasio error 5xx       | Menunjukkan apakah pengguna terlayani dengan cepat dan benar.                    |
| CPU, memori, event-loop lag                     | Menunjukkan beban proses web dan embed (metrik host tidak dikumpulkan).          |
| Durasi kueri dan koneksi pool database          | Database adalah titik tersempit; pool web maksimal 10 koneksi (`src/lib/db.ts`). |
| Pencarian per mode dan waktu panggilan embed    | Pencarian semantik bergantung pada layanan embed yang berjalan di CPU.           |
| Antrean indeks dan waktu inferensi              | Dokumen baru baru bisa dicari secara semantik setelah diberi vektor.             |
| Permintaan, token, dan waktu ke teks pertama AI | Fitur Tanya memakai API pihak ketiga yang berbayar dan punya kuota.              |

## 2. Daftar metrik

Metrik bawaan proses Node (`collectDefaultMetrics`, misalnya `process_cpu_seconds_total`,
`process_resident_memory_bytes`, `nodejs_eventloop_lag_p99_seconds`) ada di kedua layanan.

### Layanan web (`src/instrumentation-node.ts`, `src/lib/metrics.ts`)

Metrik web disajikan di `GET /metrics` pada port 9464 (port internal, tidak dibuka ke host). Port tetap 9464 di
`compose.yaml` dan `monitoring/prometheus/prometheus.yml`; jika diubah, kedua berkas harus diubah bersamaan. Permintaan ke server metrik itu sendiri tidak dihitung.

| Nama                                    | Tipe      | Label                                                               | Keterangan                                    |
| --------------------------------------- | --------- | ------------------------------------------------------------------- | --------------------------------------------- |
| `http_requests_total`                   | counter   | `method`, `route`, `status`                                         | Jumlah permintaan HTTP.                       |
| `http_request_duration_seconds`         | histogram | `method`, `route`, `status`                                         | Durasi permintaan, 5 ms sampai 120 s.         |
| `http_requests_in_flight`               | gauge     | -                                                                   | Permintaan yang sedang berjalan.              |
| `kumpul_db_query_duration_seconds`      | histogram | `op` (`query`, `transaction`)                                       | Durasi kueri atau transaksi, 1 ms sampai 5 s. |
| `kumpul_db_pool_connections`            | gauge     | `state` (`total`, `idle`, `waiting`)                                | Koneksi pool PostgreSQL.                      |
| `kumpul_search_requests_total`          | counter   | `mode` (`keyword`, `semantic`, `hybrid`)                            | Permintaan pencarian per mode.                |
| `kumpul_embed_request_duration_seconds` | histogram | -                                                                   | Durasi panggilan web ke layanan embed.        |
| `kumpul_embed_failures_total`           | counter   | -                                                                   | Panggilan embed yang gagal.                   |
| `kumpul_ai_requests_total`              | counter   | `kind` (`ask`; `draft` disiapkan di kode, belum dipakai), `outcome` | Permintaan AI per hasil.                      |
| `kumpul_ai_tokens_total`                | counter   | `model`, `type` (`input`, `output`)                                 | Token AI yang terpakai.                       |
| `kumpul_ai_time_to_first_token_seconds` | histogram | -                                                                   | Waktu sampai teks pertama jawaban AI.         |

Nilai `outcome`: `ok`, `refused`, `truncated`, `error`, `quota`, `no_match`, `unavailable`, `aborted`.

Label `method` dibatasi ke metode HTTP umum (selain itu `OTHER`). Label `route` dinormalkan agar jumlah nilainya
kecil: ID (UUID atau angka) menjadi `:id`, berkas statis menjadi `/static`, `/_next/static`, `/_next/image`, `/_next` (path `/_next/...` lainnya),
jawaban 404 menjadi `not_found`, dan setelah 200 rute berbeda sisanya menjadi `other`.

### Layanan embed (`embed/server.mjs`, `embed/indexer.mjs`)

Disajikan di `GET /metrics` pada port 8080 layanan `embed`.

| Nama                         | Tipe      | Label                       | Keterangan                                                                        |
| ---------------------------- | --------- | --------------------------- | --------------------------------------------------------------------------------- |
| `embed_requests_total`       | counter   | `kind`, `status`            | Permintaan ke `/embed` per jenis (`query`, `passage`, `unknown`) dan status HTTP. |
| `embed_inference_seconds`    | histogram | `source` (`query`, `index`) | Durasi inferensi model, 5 ms sampai 10 s.                                         |
| `embed_queue_depth`          | gauge     | -                           | Pekerjaan embedding yang menunggu di antrean.                                     |
| `embed_indexed_total`        | counter   | -                           | Dokumen yang berhasil diberi vektor oleh indexer.                                 |
| `embed_index_backlog`        | gauge     | -                           | Dokumen yang belum punya vektor untuk model aktif.                                |
| `embed_index_failures_total` | counter   | -                           | Dokumen yang dilewati setelah gagal diindeks tiga kali.                           |

## 3. Prometheus

Konfigurasi ada di `monitoring/prometheus/prometheus.yml`, image dibangun dari `monitoring/prometheus/Dockerfile`
(Prometheus v3.16.0). Berkas konfigurasi diperiksa dengan `promtool check config` saat image dibangun.

| Pengaturan            | Nilai                                         |
| --------------------- | --------------------------------------------- |
| `scrape_interval`     | 15 detik                                      |
| `evaluation_interval` | 15 detik                                      |
| Retensi data          | 15 hari (`--storage.tsdb.retention.time=15d`) |
| Batas ukuran data     | 1 GB (`--storage.tsdb.retention.size=1GB`)    |
| Penyimpanan           | volume `prometheus_data`                      |

| Job            | Target       | Path       | Label tambahan   |
| -------------- | ------------ | ---------- | ---------------- |
| `kumpul-web`   | `web:9464`   | `/metrics` | `service: web`   |
| `kumpul-embed` | `embed:8080` | `/metrics` | `service: embed` |

Prometheus hanya ada di jaringan `backend` (internal) dan tidak membuka port ke host.

## 4. Grafana

Image dibangun dari `monitoring/grafana/Dockerfile` (Grafana 13.4.0). Pengaturan penting di `compose.yaml`:

| Pengaturan                          | Nilai                                                             |
| ----------------------------------- | ----------------------------------------------------------------- |
| Alamat                              | `127.0.0.1:${GRAFANA_PORT:-3001}` di host                         |
| Sub-path                            | `GF_SERVER_SERVE_FROM_SUB_PATH=true`, jadi diakses di `/grafana/` |
| `GF_SERVER_ROOT_URL`                | dari `GRAFANA_ROOT_URL` (bawaan `http://localhost:3001/grafana/`) |
| Pengguna admin                      | `admin`; sandi dari `GRAFANA_ADMIN_PASSWORD` di `.env`            |
| Login                               | wajib: akses anonim, pendaftaran, dan dashboard publik dimatikan  |
| Telemetri dan pemeriksaan pembaruan | dimatikan                                                         |
| Halaman awal                        | `/etc/grafana/dashboards/kumpul.json`                             |

Sandi admin hanya dipakai saat volume `grafana_data` pertama kali dibuat. Jika `.env` diubah setelahnya, hapus
volume atau ganti sandi lewat Grafana.

Provisioning (file, tanpa klik manual):

- `monitoring/grafana/provisioning/datasources/prometheus.yml`: sumber data `Prometheus` (uid `prometheus`,
  `http://prometheus:9090`, bawaan, tidak dapat diedit, `timeInterval` 15 detik).
- `monitoring/grafana/provisioning/dashboards/kumpul.yml`: memuat berkas di `/etc/grafana/dashboards` ke folder
  `Kumpul`, dibaca ulang tiap 30 detik, tidak dapat dihapus atau diubah dari antarmuka.
- `monitoring/grafana/dashboards/kumpul.json`: dashboard `Kumpul: layanan web`, uid `kumpul`, rentang awal 30 menit,
  segar kembali tiap 10 detik.

## 5. Panel dashboard

Kueri laju dan histogram memakai `$__rate_interval`; gauge dibaca langsung. Panel Ringkasan dan Lalu lintas HTTP,
kecuali "Laju per rute", mengecualikan rute `/api/health` (dipanggil healthcheck) dan `/api/ask` (jawaban yang
di-stream, durasinya panjang) agar latensi tidak menyesatkan.

### Ringkasan

| Panel                   | Kueri                                                                                                       | Satuan       |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- | ------------ |
| Laju permintaan (req/s) | `sum(rate(http_requests_total{job="kumpul-web",route!~"/api/health\|/api/ask"}[$__rate_interval]))`         | req/s        |
| Latensi p95 (s)         | `histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket{...}[$__rate_interval])))` | detik        |
| Rasio error 5xx (%)     | jumlah laju `status=~"5.."` dibagi jumlah laju semua status (penyebut minimal 1e-9)                         | persen (0-1) |
| CPU (core)              | `rate(process_cpu_seconds_total{job="kumpul-web"}[$__rate_interval])`                                       | core         |
| Memori RSS (bytes)      | `process_resident_memory_bytes{job="kumpul-web"}`                                                           | bytes        |

### Lalu lintas HTTP

| Panel                     | Kueri                                                                                                                             | Satuan |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Laju permintaan (req/s)   | `sum(rate(http_requests_total{...}[$__rate_interval]))`, empat seri: Total, `status=~"2.."`, `"4.."`, `"5.."`                     | req/s  |
| Laju per rute (req/s)     | `sum by (route) (rate(http_requests_total{job="kumpul-web"}[$__rate_interval]))`                                                  | req/s  |
| Waktu respons (s)         | `histogram_quantile(q, sum by (le) (rate(http_request_duration_seconds_bucket{...}[$__rate_interval])))` untuk q 0,50, 0,95, 0,99 | detik  |
| Permintaan berjalan (req) | `http_requests_in_flight{job="kumpul-web"}`                                                                                       | jumlah |

### Sumber daya

| Panel                     | Kueri                                                                                | Satuan |
| ------------------------- | ------------------------------------------------------------------------------------ | ------ |
| Penggunaan CPU (core)     | `rate(process_cpu_seconds_total{job=~"kumpul-web\|kumpul-embed"}[$__rate_interval])` | core   |
| Penggunaan memori (bytes) | `process_resident_memory_bytes{job=~"kumpul-web\|kumpul-embed"}`                     | bytes  |
| Event-loop lag p99 (s)    | `nodejs_eventloop_lag_p99_seconds{job="kumpul-web"}`                                 | detik  |

### Database

| Panel                           | Kueri                                                                                                                           | Satuan |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Waktu kueri database p95 (s)    | `histogram_quantile(0.95, sum by (op, le) (rate(kumpul_db_query_duration_seconds_bucket{job="kumpul-web"}[$__rate_interval])))` | detik  |
| Koneksi pool database (koneksi) | `kumpul_db_pool_connections{job="kumpul-web"}` (per `state`)                                                                    | jumlah |

### Pencarian dan embedding

| Panel                             | Kueri                                                                                                                            | Satuan |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Pencarian per mode (req/s)        | `sum by (mode) (rate(kumpul_search_requests_total{job="kumpul-web"}[$__rate_interval]))`                                         | req/s  |
| Waktu panggilan embedding p95 (s) | `histogram_quantile(0.95, sum by (le) (rate(kumpul_embed_request_duration_seconds_bucket{job="kumpul-web"}[$__rate_interval])))` | detik  |
| Antrean indeks (dokumen)          | `embed_index_backlog{job="kumpul-embed"}`                                                                                        | jumlah |
| Waktu inferensi embed p95 (s)     | `histogram_quantile(0.95, sum by (le) (rate(embed_inference_seconds_bucket{job="kumpul-embed"}[$__rate_interval])))`             | detik  |

### Layanan AI

| Panel                             | Kueri                                                                                                                            | Satuan    |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | --------- |
| Permintaan AI per hasil (req/min) | `sum by (outcome) (rate(kumpul_ai_requests_total{job="kumpul-web"}[$__rate_interval])) * 60`                                     | per menit |
| Pemakaian token AI (token/min)    | `sum by (type) (rate(kumpul_ai_tokens_total{job="kumpul-web"}[$__rate_interval])) * 60`                                          | per menit |
| Waktu ke teks pertama AI p95 (s)  | `histogram_quantile(0.95, sum by (le) (rate(kumpul_ai_time_to_first_token_seconds_bucket{job="kumpul-web"}[$__rate_interval])))` | detik     |

## 6. Membuka dashboard secara lokal

1. Salin `.env.example` menjadi `.env`, lalu isi semua sandi, termasuk `GRAFANA_ADMIN_PASSWORD`.
2. Jalankan stack: `docker compose up -d --build --wait`.
3. Buka <http://localhost:3001/grafana/>, masuk sebagai `admin` dengan sandi dari `.env`.
4. Dashboard `Kumpul: layanan web` (uid `kumpul`) terbuka sebagai halaman awal.

![Dashboard Grafana lokal](img/grafana-lokal.png)

Tangkapan lokal (laptop, Docker Compose), 2026-12-10 01:25-01:29 WIB, saat beban singkat; bukan run pada tabel Hasil lokal.

## 7. Membuat beban

`tests/load.mjs` mengirim permintaan dengan laju tetap (model terbuka, tanpa dependensi, butuh Node 22+) ke
`/`, `/cari`, `/api/events`, `/api/search`, dan halaman detail acara pertama.

```console
$ BASE_URL=http://localhost:3000 node tests/load.mjs --duration 120 --rate 5
```

| Opsi         | Bawaan                  | Arti                  |
| ------------ | ----------------------- | --------------------- |
| `--duration` | 120                     | Lama uji dalam detik. |
| `--rate`     | 5                       | Permintaan per detik. |
| `BASE_URL`   | `http://localhost:3000` | Alamat target.        |

Batas: maksimal 50 permintaan bersamaan, waktu tunggu 30 detik per permintaan. Hitungan hasil:

- `ok`: status 2xx atau 3xx.
- `errors`: status 5xx, gagal tersambung, atau melewati waktu tunggu.
- `challenged`: permintaan yang dijawab tantangan Cloudflare (header `cf-mitigated`, atau 403 yang memuat
  `/cdn-cgi/challenge-platform`). Ini dihitung terpisah dan bukan `ok`, sehingga beban yang diblokir tidak
  tampak sebagai keberhasilan.

Status 4xx selain tantangan tidak masuk hitungan mana pun, dan saat 50 permintaan masih berjalan, jadwal berikutnya
dilewati (tidak diantrekan), sehingga jumlah terkirim bisa lebih kecil dari durasi dikali laju.

Skrip keluar dengan kode 1 jika `errors` atau `challenged` melebihi 1% dari permintaan.

### Hasil lokal

Dijalankan di laptop dengan Docker Compose, commit `8e69ee3` (`_archive/exports/bukti/2026-12-10/load-local.txt`),
target `http://localhost:3000`, 120 detik pada 5 req/s.

| Ukuran      | Nilai                                       |
| ----------- | ------------------------------------------- |
| Permintaan  | 600 terkirim, 600 ok, 0 error, 0 challenged |
| Latensi p50 | 34,71 ms                                    |
| Latensi p95 | 63,15 ms                                    |
| Latensi p99 | 80,79 ms                                    |

Sebaran per path: `/` 169, `/api/events` 150, halaman detail acara 134, `/api/search` 88, `/cari` 59.

### Hasil produksi

Dijalankan dari laptop terhadap https://kumpul.mrramdn.com (lewat Cloudflare dan nginx), commit `e1430b8`
(`_archive/exports/bukti/2026-12-10/load-produksi.txt`), 180 detik pada 5 req/s, 10 Desember 2026
02.25.22-02.28.22 WIB.

```console
$ BASE_URL=https://kumpul.mrramdn.com node tests/load.mjs --duration 180 --rate 5
Permintaan   : sent=900 ok=900 errors=0 challenged=0
Latensi (ms) : p50=47.4 p95=68.86 p99=88.9
```

| Ukuran      | Nilai                                       |
| ----------- | ------------------------------------------- |
| Permintaan  | 900 terkirim, 900 ok, 0 error, 0 challenged |
| Latensi p50 | 47,4 ms (sisi klien)                        |
| Latensi p95 | 68,86 ms (sisi klien)                       |
| Latensi p99 | 88,9 ms (sisi klien)                        |

Sebaran per path: `/` 257, `/api/events` 237, halaman detail acara 190, `/api/search` 127, `/cari` 89. Latensi ini
diukur klien dan sudah mencakup jaringan, Cloudflare, dan nginx; targetnya (p95 di bawah 500 ms) terpenuhi dengan
selisih besar.

**Silang periksa dengan Prometheus.** Setelah beban selesai, Prometheus ditanya berapa permintaan yang dihitung
`kumpul-web` dalam 180 detik terakhir, tanpa `/api/health`:

```text
sum(increase(http_requests_total{job="kumpul-web",route!="/api/health"}[180s]))
```

Dua baris terakhir `load-produksi.txt` memuat jendela klien (`from`/`to`, ms epoch) dan hasil kueri, dievaluasi pada
`1796844505000` (02.28.25 WIB, tiga detik setelah beban selesai):

```console
from=1796844322215 to=1796844502388
[[1796844505000],[899.9999999999999]]
```

Nilai 899,99... (900 setelah pembulatan; pecahan berasal dari ekstrapolasi `increase`) cocok dengan `sent=900` dan
`ok=900` di klien.

**Dasbor selama beban.** Dasbor `Kumpul: layanan web` pada rentang 2026-12-10 02:24:22 sampai 02:29:22 WIB
(lima menit, mencakup 180 detik beban dan sedikit waktu di kedua sisinya, jadi rata-rata di bawah ikut menghitung
waktu sepi):

![Dasbor Grafana produksi selama uji beban](img/grafana-produksi.png)

| Panel                           | Rata-rata  | Maksimum |
| ------------------------------- | ---------- | -------- |
| Laju permintaan                 | 3,20 req/s | 5 req/s  |
| Waktu respons p50 (server)      | 19,2 ms    | 40,6 ms  |
| Waktu respons p95 (server)      | 42,2 ms    | 87,5 ms  |
| Waktu respons p99 (server)      | 58,1 ms    | 97,5 ms  |
| CPU `kumpul-web` (core)         | 0,0541     | 0,0850   |
| CPU `kumpul-embed` (core)       | 0,0334     | 0,0599   |
| Memori `kumpul-web`             | 175 MiB    | 203 MiB  |
| Memori `kumpul-embed`           | 680 MiB    | 736 MiB  |
| Waktu kueri database p95        | 9,36 ms    | 77,5 ms  |
| Koneksi pool (total)            | 1,76       | 2        |
| Antrean indeks (`kumpul-embed`) | -          | 0        |
| Rasio error 5xx                 | 0 %        | 0 %      |

Laju permintaan membentuk dataran di 5 req/s selama beban, tanpa permintaan 4xx, tanpa permintaan yang menunggu di
pool (`waiting` 0), dan antrean indeks tetap 0. Panel permintaan dan token AI bernilai 0 pada rentang ini karena uji beban tidak
memanggil Tanya. Uji asap Tanya (02.24 WIB) tampak sebagai satu titik di panel waktu ke teks pertama p95, 4,70 s;
angka ini perkiraan `histogram_quantile` dari bucket histogram, bukan waktu yang diukur klien (paling lama 3133 ms di
`ai-smoke-produksi.txt`).

Tautan dasbor untuk rentang yang sama (wajib login sebagai pengguna Grafana):
<https://kumpul.mrramdn.com/grafana/d/kumpul?orgId=1&from=1796844262000&to=1796844562000&timezone=Asia%2FJakarta>

Yang belum diukur dan tetap terbuka: perilaku dasbor saat `embed` mati, dan beban di atas 5 req/s di produksi.
