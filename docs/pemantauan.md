# Pemantauan

Kumpul memakai Prometheus untuk mengumpulkan metrik dan Grafana untuk menampilkannya. Keduanya didefinisikan sebagai
layanan di `compose.yaml`. Setelah `.env` disalin dari `.env.example`, perintah `docker compose up -d --build --wait`
menjalankan seluruh stack beserta dashboard-nya.

## 1. Metrik yang diukur dan alasannya

| Yang diukur                                     | Alasan                                                                           |
| ----------------------------------------------- | -------------------------------------------------------------------------------- |
| Laju permintaan, latensi, rasio error 5xx       | Menunjukkan apakah pengguna terlayani dengan cepat dan benar.                    |
| CPU, memori, event-loop lag                     | Menunjukkan beban proses web dan embed (metrik host tidak dikumpulkan).          |
| Durasi kueri dan koneksi pool database          | Database adalah titik tersempit; pool web maksimal 10 koneksi (`src/lib/db.ts`). |
| Pencarian per mode dan waktu panggilan embed    | Pencarian semantik bergantung pada layanan embed yang berjalan di CPU.           |
| Antrean indeks dan waktu inferensi              | Dokumen baru baru bisa dicari secara semantik setelah diberi vektor.             |
| Permintaan, token, dan waktu ke teks pertama AI | Tanya dan draf AI memakai API pihak ketiga yang berbayar dan punya kuota.        |

## 2. Daftar metrik

Kedua layanan juga mengekspor metrik bawaan proses Node (`collectDefaultMetrics`), misalnya
`process_cpu_seconds_total`, `process_resident_memory_bytes`, dan `nodejs_eventloop_lag_p99_seconds`.

### Layanan web (`src/instrumentation-node.ts`, `src/lib/metrics.ts`)

Metrik web disajikan di `GET /metrics` pada port 9464. Port ini internal dan tidak dibuka ke host. Nilai 9464 ditulis
di `compose.yaml` dan `monitoring/prometheus/prometheus.yml`, sehingga bila diubah, kedua berkas harus diubah
bersamaan. Permintaan ke server metrik itu sendiri tidak dihitung.

| Nama                                    | Tipe      | Label                                    | Keterangan                                    |
| --------------------------------------- | --------- | ---------------------------------------- | --------------------------------------------- |
| `http_requests_total`                   | counter   | `method`, `route`, `status`              | Jumlah permintaan HTTP.                       |
| `http_request_duration_seconds`         | histogram | `method`, `route`, `status`              | Durasi permintaan, 5 ms sampai 120 s.         |
| `http_requests_in_flight`               | gauge     | -                                        | Permintaan yang sedang berjalan.              |
| `kumpul_db_query_duration_seconds`      | histogram | `op` (`query`, `transaction`)            | Durasi kueri atau transaksi, 1 ms sampai 5 s. |
| `kumpul_db_pool_connections`            | gauge     | `state` (`total`, `idle`, `waiting`)     | Koneksi pool PostgreSQL.                      |
| `kumpul_search_requests_total`          | counter   | `mode` (`keyword`, `semantic`, `hybrid`) | Permintaan pencarian per mode.                |
| `kumpul_embed_request_duration_seconds` | histogram | -                                        | Durasi panggilan web ke layanan embed.        |
| `kumpul_embed_failures_total`           | counter   | -                                        | Panggilan embed yang gagal.                   |
| `kumpul_ai_requests_total`              | counter   | `kind` (`ask`, `draft`), `outcome`       | Permintaan AI per hasil.                      |
| `kumpul_ai_tokens_total`                | counter   | `model`, `type` (`input`, `output`)      | Token AI yang terpakai.                       |
| `kumpul_ai_time_to_first_token_seconds` | histogram | -                                        | Waktu sampai teks pertama jawaban AI.         |

Nilai `outcome`: `ok`, `refused`, `truncated`, `error`, `quota`, `no_match`, `unavailable`, `aborted`.

Label `method` dibatasi pada metode HTTP umum; metode lain dicatat sebagai `OTHER`. Label `route` dinormalkan agar
jumlah nilainya tetap kecil. ID (UUID atau angka) menjadi `:id`. Berkas statis menjadi `/static`, `/_next/static`,
`/_next/image`, atau `/_next` (untuk path `/_next/...` lainnya). Jawaban 404 menjadi `not_found`. Setelah 200 rute
berbeda tercatat, rute berikutnya menjadi `other`.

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

Konfigurasi ada di `monitoring/prometheus/prometheus.yml`, dan image dibangun dari `monitoring/prometheus/Dockerfile`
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

Sandi admin hanya dipakai saat volume `grafana_data` pertama kali dibuat. Bila `.env` diubah setelahnya, volume perlu
dihapus atau sandi diganti lewat Grafana.

Sumber data dan dashboard disiapkan lewat berkas provisioning, tanpa langkah manual:

- `monitoring/grafana/provisioning/datasources/prometheus.yml`: sumber data `Prometheus` (uid `prometheus`,
  `http://prometheus:9090`, bawaan, tidak dapat diedit, `timeInterval` 15 detik).
- `monitoring/grafana/provisioning/dashboards/kumpul.yml`: memuat berkas di `/etc/grafana/dashboards` ke folder
  `Kumpul`, dibaca ulang tiap 30 detik, tidak dapat dihapus atau diubah dari antarmuka.
- `monitoring/grafana/dashboards/kumpul.json`: dashboard `Kumpul: layanan web`, uid `kumpul`, rentang awal 30 menit,
  segar kembali tiap 10 detik.

## 5. Panel dashboard

Kueri laju dan histogram memakai `$__rate_interval`, sedangkan gauge dibaca langsung. Panel Ringkasan dan Lalu
lintas HTTP, kecuali "Laju per rute", tidak menghitung rute `/api/health` dan `/api/ask`. Rute pertama dipanggil oleh
healthcheck, dan rute kedua mengirim jawaban secara bertahap dengan durasi panjang. Keduanya akan membuat angka
latensi menyesatkan bila ikut dihitung.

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
2. Jalankan stack dengan `docker compose up -d --build --wait`.
3. Buka <http://localhost:3001/grafana/> dan masuk sebagai `admin` dengan sandi dari `.env`.
4. Dashboard `Kumpul: layanan web` (uid `kumpul`) terbuka sebagai halaman awal.

![Dashboard Grafana lokal](img/grafana-lokal.png)

Tangkapan layar ini diambil di laptop dengan Docker Compose pada 2026-12-10 pukul 01:25-01:29 WIB, saat beban singkat.
Tangkapan ini bukan dari run yang tercantum pada tabel Hasil lokal di bawah.

## 7. Membuat beban

`tests/load.mjs` mengirim permintaan dengan laju tetap (model terbuka) ke `/`, `/cari`, `/api/events`,
`/api/search`, dan halaman detail acara pertama. Skrip ini tidak memiliki dependensi dan membutuhkan Node 22 atau
lebih baru.

```console
$ BASE_URL=http://localhost:3000 node tests/load.mjs --duration 120 --rate 5
```

| Opsi         | Bawaan                  | Arti                  |
| ------------ | ----------------------- | --------------------- |
| `--duration` | 120                     | Lama uji dalam detik. |
| `--rate`     | 5                       | Permintaan per detik. |
| `BASE_URL`   | `http://localhost:3000` | Alamat target.        |

Skrip membatasi 50 permintaan bersamaan dengan waktu tunggu 30 detik per permintaan. Hasilnya dihitung sebagai
berikut:

- `ok`: status 2xx atau 3xx.
- `errors`: status 5xx, gagal tersambung, atau melewati waktu tunggu.
- `challenged`: permintaan yang dijawab tantangan Cloudflare (header `cf-mitigated`, atau 403 yang memuat
  `/cdn-cgi/challenge-platform`). Permintaan ini dihitung terpisah dan tidak termasuk `ok`, sehingga beban yang
  diblokir tidak tampak sebagai keberhasilan.

Status 4xx selain tantangan tidak masuk hitungan mana pun. Bila 50 permintaan masih berjalan, jadwal berikutnya
dilewati dan tidak diantrekan, sehingga jumlah permintaan terkirim dapat lebih kecil dari durasi dikali laju. Skrip
keluar dengan kode 1 bila `errors` atau `challenged` melebihi 1% dari permintaan.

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
diukur di sisi klien dan sudah mencakup jaringan, Cloudflare, dan nginx. Target p95 di bawah 500 ms terpenuhi.

Hasil klien diperiksa silang dengan Prometheus. Setelah beban selesai, Prometheus dikueri untuk jumlah permintaan yang
dihitung `kumpul-web` dalam 180 detik terakhir, tanpa `/api/health`:

```text
sum(increase(http_requests_total{job="kumpul-web",route!="/api/health"}[180s]))
```

Dua baris terakhir `load-produksi.txt` memuat jendela waktu klien (`from`/`to`, ms epoch) dan hasil kueri. Kueri
dievaluasi pada `1796844505000` (02.28.25 WIB, tiga detik setelah beban selesai):

```console
from=1796844322215 to=1796844502388
[[1796844505000],[899.9999999999999]]
```

Nilai 899,99... (900 setelah pembulatan; pecahan berasal dari ekstrapolasi `increase`) cocok dengan `sent=900` dan
`ok=900` di klien.

Gambar dan tabel berikut menunjukkan dashboard `Kumpul: layanan web` pada rentang 2026-12-10 02:24:22 sampai 02:29:22
WIB. Rentang lima menit ini mencakup 180 detik beban dan sedikit waktu sebelum dan sesudahnya, sehingga nilai
rata-rata ikut menghitung waktu sepi.

![Dashboard Grafana produksi selama uji beban](img/grafana-produksi.png)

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

Selama beban, laju permintaan datar di 5 req/s. Tidak ada permintaan 4xx, tidak ada permintaan yang menunggu di pool
(`waiting` 0), dan antrean indeks tetap 0. Panel permintaan dan token AI bernilai 0 pada rentang ini karena uji beban
tidak memanggil Tanya. Uji asap Tanya (02.24 WIB) tampak sebagai satu titik di panel waktu ke teks pertama p95, yaitu
4,70 s. Angka ini adalah perkiraan `histogram_quantile` dari bucket histogram, bukan waktu yang diukur klien (paling
lama 3133 ms di `ai-smoke-produksi.txt`).

Tautan dashboard untuk rentang yang sama (wajib login sebagai pengguna Grafana):
<https://kumpul.mrramdn.com/grafana/d/kumpul?orgId=1&from=1796844262000&to=1796844562000&timezone=Asia%2FJakarta>

Dua hal belum diukur: perilaku dashboard saat `embed` mati, dan beban di atas 5 req/s di produksi.
