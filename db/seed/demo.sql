-- Data demo untuk menampilkan contoh acara komunitas dan pendaftaran di Kumpul.
-- Skrip ini bersifat idempoten dan hanya menyentuh akun contoh berakhiran @sampel.kumpul.example.
-- Akun contoh tidak memiliki password (password_hash NULL), sehingga tidak dapat dipakai masuk.
-- Waktu acara dihitung relatif terhadap tanggal hari ini dalam WIB (Asia/Jakarta).

INSERT INTO users (name, email) VALUES
    ('Komunitas Lari Pagi Bintaro', 'lari.bintaro@sampel.kumpul.example'),
    ('Klub Buku Senja', 'buku.senja@sampel.kumpul.example'),
    ('Jelajah Alam Bogor', 'jelajah.bogor@sampel.kumpul.example'),
    ('Dapur Bersama Kemang', 'dapur.kemang@sampel.kumpul.example'),
    ('Lingkar Kode Jakarta', 'lingkar.kode@sampel.kumpul.example'),
    ('Fajar Prakoso', 'fajar.prakoso@sampel.kumpul.example'),
    ('Rani Wulandari', 'rani.wulandari@sampel.kumpul.example'),
    ('Teguh Santosa', 'teguh.santosa@sampel.kumpul.example'),
    ('Mila Kartika', 'mila.kartika@sampel.kumpul.example'),
    ('Gilang Permana', 'gilang.permana@sampel.kumpul.example')
ON CONFLICT (email) DO NOTHING;

WITH base AS (
    SELECT date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AS today
)
INSERT INTO events (owner_id, title, host, description, location, starts_at, ends_at, capacity)
SELECT u.id, v.title, v.host, v.description, v.location,
       (base.today + v.starts_in) AT TIME ZONE 'Asia/Jakarta',
       (base.today + v.ends_in) AT TIME ZONE 'Asia/Jakarta',
       v.capacity
FROM base
CROSS JOIN (VALUES
    -- 12 acara mendatang (1 sampai 45 hari ke depan)
    (
        'fajar.prakoso@sampel.kumpul.example',
        'Main Futsal Mingguan Lapangan Senayan',
        'Fajar Prakoso',
        'Pertandingan futsal santai rutin setiap pekan untuk segala tingkat kemampuan, termasuk pemula yang ingin berolahraga sepulang kerja. Harap membawa sepatu futsal, kaus ganti, dan botol minum pribadi. Biaya sewa lapangan dibagi rata sekitar Rp35.000 per peserta di lokasi.',
        'Lapangan Futsal Gelora, Senayan, Jakarta Pusat',
        interval '2 days' + interval '19 hours',
        interval '2 days' + interval '21 hours',
        16
    ),
    (
        'buku.senja@sampel.kumpul.example',
        'Diskusi Bulanan Klub Buku Senja: Sastra Kota',
        'Klub Buku Senja',
        'Pertemuan rutin pembaca buku fiksi untuk membahas tema kehidupan perkotaan dari berbagai novel Indonesia modern. Terbuka bagi pembaca baru maupun lama, termasuk yang belum selesai membaca buku pilihan bulan ini. Tidak ada biaya pendaftaran, cukup memesan minuman masing-masing di kedai.',
        'Kedai Kopi Halaman, Tebet, Jakarta Selatan',
        interval '4 days' + interval '16 hours',
        interval '4 days' + interval '18 hours 30 minutes',
        25
    ),
    (
        'teguh.santosa@sampel.kumpul.example',
        'Kerja Bakti Bersih Taman dan Saluran Air RW 05',
        'Pengurus Lingkungan RW 05 Ciputat',
        'Kegiatan gotong royong membersihkan saluran drainase, memangkas dahan kering, dan merapikan area bermain anak sebelum puncak musim hujan. Warga disarankan membawa sarung tangan kerja, sapu lidi, atau cangkul kecil bila memiliki. Konsumsi pagi berupa teh hangat dan jajanan pasar disediakan secara sukarela.',
        'Taman Warga RW 05, Ciputat, Tangerang Selatan',
        interval '6 days' + interval '7 hours',
        interval '6 days' + interval '10 hours',
        NULL
    ),
    (
        'dapur.kemang@sampel.kumpul.example',
        'Kelas Memasak Kue Tradisional Pasar',
        'Dapur Bersama Kemang',
        'Belajar langsung membuat klepon, kue lumpur, dan nagasari dari bahan segar tanpa pengawet bersama juru masak rumahan berpengalaman. Seluruh bahan baku, celemek, dan kotak kue untuk dibawa pulang sudah termasuk dalam iuran Rp120.000 per orang. Cocok bagi pemula yang baru mulai memasak di rumah.',
        'Studio Dapur Kemang Selatan, Jakarta Selatan',
        interval '9 days' + interval '9 hours 30 minutes',
        interval '9 days' + interval '12 hours 30 minutes',
        18
    ),
    (
        'gilang.permana@sampel.kumpul.example',
        'Malam Permainan Papan dan Strategi',
        'Klub Papan Main Bandung',
        'Sesi bermain berbagai permainan papan bertema strategi ringan hingga kerja sama tim dalam suasana akrab. Tersedia pemandu aturan bagi peserta yang baru pertama kali mencoba sehingga tidak perlu takut bingung. Iuran ruang sebesar Rp25.000 per orang sudah termasuk minuman dingin.',
        'Ruang Komunitas Cihapit, Bandung',
        interval '11 days' + interval '18 hours 30 minutes',
        interval '11 days' + interval '22 hours',
        20
    ),
    (
        'rani.wulandari@sampel.kumpul.example',
        'Jalan Foto Pagi Menyusuri Kota Tua',
        'Komunitas Lensa Jalanan',
        'Jalan santai sambil memotret detail bangunan bersejarah dan aktivitas warga pagi hari di sekitar kawasan Kota Tua. Peserta bebas membawa kamera saku, kamera lensa lepas, maupun ponsel pintar, serta disarankan memakai alas kaki yang nyaman. Kegiatan gratis dan ditutup dengan sarapan bersama secara patungan.',
        'Pelataran Museum Sejarah, Kota Tua, Jakarta Barat',
        interval '14 days' + interval '6 hours 30 minutes',
        interval '14 days' + interval '10 hours',
        30
    ),
    (
        'lingkar.kode@sampel.kumpul.example',
        'Lokakarya Membangun Situs Web Statis untuk Pemula',
        'Lingkar Kode Jakarta',
        'Sesi praktik menyusun halaman profil pribadi dan katalog sederhana menggunakan HTML serta CSS yang rapi di layar ponsel maupun desktop. Peserta wajib membawa laptop dan pengisi daya sendiri, sedangkan panduan tertulis dibagikan gratis saat acara. Terbuka untuk masyarakat umum yang ingin mengenal dasar pembuatan web.',
        'Ruang Kerja Bersama Menteng, Jakarta Pusat',
        interval '17 days' + interval '13 hours',
        interval '17 days' + interval '16 hours 30 minutes',
        24
    ),
    (
        'lari.bintaro@sampel.kumpul.example',
        'Lari Amal 5 Kilometer untuk Perpustakaan Desa',
        'Komunitas Lari Pagi Bintaro',
        'Acara lari santai sejauh lima kilometer untuk menggalang dana pengadaan buku anak bagi tiga taman baca di pedesaan Jawa Barat. Donasi sukarela minimal Rp50.000 per peserta atau dapat membawa minimal dua buku cerita layak baca di titik kumpul. Tersedia pos air minum di kilometer ketiga serta peregangan bersama setelah finis.',
        'Taman Sektor 7 Bintaro, Tangerang Selatan',
        interval '21 days' + interval '6 hours',
        interval '21 days' + interval '9 hours',
        150
    ),
    (
        'mila.kartika@sampel.kumpul.example',
        'Makan Malam Reuni Angkatan SMA 2015',
        'Panitia Reuni Angkatan 2015',
        'Temu kangen lintas kelas angkatan 2015 dengan makan malam prasmanan, pemutaran arsip foto lama, dan sesi berbagi kabar terbaru. Biaya konsumsi sebesar Rp135.000 per orang dapat dibayarkan melalui bendahara angkatan paling lambat tiga hari sebelum acara. Peserta diperbolehkan membawa pasangan atau keluarga.',
        'Rumah Makan Pendopo Rasa, Braga, Bandung',
        interval '25 days' + interval '18 hours 30 minutes',
        interval '25 days' + interval '21 hours 30 minutes',
        60
    ),
    (
        'jelajah.bogor@sampel.kumpul.example',
        'Pendakian Santai Jalur Curug Cilember',
        'Jelajah Alam Bogor',
        'Perjalanan lintas alam jarak menengah menyusuri jalur hutan menuju rangkaian air terjun dengan tempo santai dan ramah bagi pendaki pemula. Peserta wajib membawa jas hujan, sepatu lintas alam, air minum minimal satu setengah liter, serta bekal makan siang sendiri. Biaya tiket masuk kawasan dan pemandu lokal sebesar Rp65.000 per orang.',
        'Pos Masuk Wisata Curug Cilember, Cisarua, Bogor',
        interval '30 days' + interval '6 hours',
        interval '30 days' + interval '14 hours',
        25
    ),
    (
        'gilang.permana@sampel.kumpul.example',
        'Malam Karaoke Lagu Pop Indonesia Era 2000-an',
        'Gilang Permana',
        'Bernyanyi bersama membawakan lagu-lagu pop dan band Indonesia populer tahun 2000-an di ruang karaoke berkapasitas besar. Terbuka untuk teman dan kenalan baru yang ingin melepas penat di akhir pekan tanpa perlu jago bernyanyi. Biaya sewa ruangan dan camilan dibagi rata sekitar Rp55.000 per peserta.',
        'Ruang Musik Melodi, Serpong, Tangerang Selatan',
        interval '36 days' + interval '19 hours',
        interval '36 days' + interval '22 hours',
        15
    ),
    (
        'teguh.santosa@sampel.kumpul.example',
        'Silaturahmi dan Arisan Keluarga Besar RT 03',
        'Keluarga Besar RT 03 Pajajaran',
        'Pertemuan triwulanan warga RT 03 untuk mempererat silaturahmi, mengundi arisan kas warga, serta ramah tamah bersama keluarga. Setiap keluarga dipersilakan membawa satu hidangan ringan atau buah-buahan untuk dinikmati bersama secara potluck. Anak-anak diperbolehkan ikut karena tersedia halaman rumput yang aman.',
        'Balai Pertemuan Warga Pajajaran, Bogor',
        interval '42 days' + interval '10 hours',
        interval '42 days' + interval '14 hours',
        NULL
    ),

    -- 4 acara yang sudah lewat
    (
        'lari.bintaro@sampel.kumpul.example',
        'Latihan Lari Tempo Pagi Bintaro',
        'Komunitas Lari Pagi Bintaro',
        'Sesi latihan terstruktur berjarak delapan kilometer dengan dua kelompok kecepatan untuk menjaga kebugaran akhir pekan. Peserta diminta datang lima belas menit lebih awal untuk pemanasan dinamis dan membawa botol minum sendiri. Latihan gratis dan terbuka bagi pelari yang sudah terbiasa menempuh lima kilometer.',
        'Jalur Lari Boulevard Bintaro, Tangerang Selatan',
        interval '-3 days' + interval '6 hours',
        interval '-3 days' + interval '8 hours',
        40
    ),
    (
        'lingkar.kode@sampel.kumpul.example',
        'Klinik Penulisan Pengujian Otomatis untuk Layanan Backend',
        'Lingkar Kode Jakarta',
        'Diskusi teknis mengenai strategi menyusun pengujian unit dan integrasi agar perubahan kode lebih aman sebelum dirilis. Sesi berlangsung secara daring dengan demonstrasi langsung serta tanya jawab studi kasus dari peserta. Gratis tanpa biaya pendaftaran, tautan ruang pertemuan dibagikan setelah mendaftar.',
        'Ruang Pertemuan Daring via Panggilan Video',
        interval '-10 days' + interval '19 hours',
        interval '-10 days' + interval '21 hours',
        50
    ),
    (
        'buku.senja@sampel.kumpul.example',
        'Tukar Buku dan Bincang Bacaan Ringan',
        'Klub Buku Senja',
        'Acara santai di bawah rindang pohon untuk saling menukar buku koleksi pribadi yang masih terawat baik. Setiap peserta membawa minimal satu buku fiksi atau nonfiksi beserta secarik catatan singkat tentang kesan membacanya. Gratis dan disarankan membawa tikar lipat serta minuman sendiri.',
        'Taman Suropati, Menteng, Jakarta Pusat',
        interval '-18 days' + interval '15 hours 30 minutes',
        interval '-18 days' + interval '18 hours',
        NULL
    ),
    (
        'dapur.kemang@sampel.kumpul.example',
        'Kelas Dasar Seduh Kopi Manual di Rumah',
        'Dapur Bersama Kemang',
        'Pengenalan rasio air, ukuran gilingan, dan suhu seduhan untuk menghasilkan secangkir kopi yang seimbang memakai alat seduh tuang sederhana. Peserta mencicipi tiga jenis biji kopi nusantara dan mempraktikkan langsung teknik penyeduhan. Biaya Rp95.000 per peserta sudah mencakup biji kopi sampel untuk dibawa pulang.',
        'Ruang Seduh Cikini, Jakarta Pusat',
        interval '-26 days' + interval '10 hours',
        interval '-26 days' + interval '12 hours 30 minutes',
        12
    )
) AS v (owner_email, title, host, description, location, starts_in, ends_in, capacity)
JOIN users u ON u.email = v.owner_email
WHERE u.email LIKE '%@sampel.kumpul.example'
  AND NOT EXISTS (
      SELECT 1
      FROM events e
      WHERE e.owner_id = u.id
        AND e.title = v.title
  );

INSERT INTO registrations (event_id, user_id)
SELECT e.id, ua.id
FROM (VALUES
    ('fajar.prakoso@sampel.kumpul.example', 'Main Futsal Mingguan Lapangan Senayan', 'gilang.permana@sampel.kumpul.example'),
    ('fajar.prakoso@sampel.kumpul.example', 'Main Futsal Mingguan Lapangan Senayan', 'teguh.santosa@sampel.kumpul.example'),
    ('fajar.prakoso@sampel.kumpul.example', 'Main Futsal Mingguan Lapangan Senayan', 'lari.bintaro@sampel.kumpul.example'),
    ('buku.senja@sampel.kumpul.example', 'Diskusi Bulanan Klub Buku Senja: Sastra Kota', 'rani.wulandari@sampel.kumpul.example'),
    ('buku.senja@sampel.kumpul.example', 'Diskusi Bulanan Klub Buku Senja: Sastra Kota', 'mila.kartika@sampel.kumpul.example'),
    ('teguh.santosa@sampel.kumpul.example', 'Kerja Bakti Bersih Taman dan Saluran Air RW 05', 'fajar.prakoso@sampel.kumpul.example'),
    ('teguh.santosa@sampel.kumpul.example', 'Kerja Bakti Bersih Taman dan Saluran Air RW 05', 'rani.wulandari@sampel.kumpul.example'),
    ('dapur.kemang@sampel.kumpul.example', 'Kelas Memasak Kue Tradisional Pasar', 'mila.kartika@sampel.kumpul.example'),
    ('dapur.kemang@sampel.kumpul.example', 'Kelas Memasak Kue Tradisional Pasar', 'rani.wulandari@sampel.kumpul.example'),
    ('gilang.permana@sampel.kumpul.example', 'Malam Permainan Papan dan Strategi', 'fajar.prakoso@sampel.kumpul.example'),
    ('gilang.permana@sampel.kumpul.example', 'Malam Permainan Papan dan Strategi', 'lingkar.kode@sampel.kumpul.example'),
    ('rani.wulandari@sampel.kumpul.example', 'Jalan Foto Pagi Menyusuri Kota Tua', 'gilang.permana@sampel.kumpul.example'),
    ('rani.wulandari@sampel.kumpul.example', 'Jalan Foto Pagi Menyusuri Kota Tua', 'buku.senja@sampel.kumpul.example'),
    ('lingkar.kode@sampel.kumpul.example', 'Lokakarya Membangun Situs Web Statis untuk Pemula', 'fajar.prakoso@sampel.kumpul.example'),
    ('lingkar.kode@sampel.kumpul.example', 'Lokakarya Membangun Situs Web Statis untuk Pemula', 'mila.kartika@sampel.kumpul.example'),
    ('lari.bintaro@sampel.kumpul.example', 'Lari Amal 5 Kilometer untuk Perpustakaan Desa', 'fajar.prakoso@sampel.kumpul.example'),
    ('lari.bintaro@sampel.kumpul.example', 'Lari Amal 5 Kilometer untuk Perpustakaan Desa', 'teguh.santosa@sampel.kumpul.example'),
    ('lari.bintaro@sampel.kumpul.example', 'Lari Amal 5 Kilometer untuk Perpustakaan Desa', 'jelajah.bogor@sampel.kumpul.example'),
    ('mila.kartika@sampel.kumpul.example', 'Makan Malam Reuni Angkatan SMA 2015', 'rani.wulandari@sampel.kumpul.example'),
    ('mila.kartika@sampel.kumpul.example', 'Makan Malam Reuni Angkatan SMA 2015', 'gilang.permana@sampel.kumpul.example'),
    ('jelajah.bogor@sampel.kumpul.example', 'Pendakian Santai Jalur Curug Cilember', 'lari.bintaro@sampel.kumpul.example'),
    ('jelajah.bogor@sampel.kumpul.example', 'Pendakian Santai Jalur Curug Cilember', 'rani.wulandari@sampel.kumpul.example'),
    ('gilang.permana@sampel.kumpul.example', 'Malam Karaoke Lagu Pop Indonesia Era 2000-an', 'mila.kartika@sampel.kumpul.example'),
    ('lari.bintaro@sampel.kumpul.example', 'Latihan Lari Tempo Pagi Bintaro', 'fajar.prakoso@sampel.kumpul.example'),
    ('buku.senja@sampel.kumpul.example', 'Tukar Buku dan Bincang Bacaan Ringan', 'mila.kartika@sampel.kumpul.example'),
    ('dapur.kemang@sampel.kumpul.example', 'Kelas Dasar Seduh Kopi Manual di Rumah', 'teguh.santosa@sampel.kumpul.example')
) AS r (owner_email, title, attendee_email)
JOIN users uo ON uo.email = r.owner_email
JOIN events e ON e.owner_id = uo.id AND e.title = r.title
JOIN users ua ON ua.email = r.attendee_email
WHERE uo.email LIKE '%@sampel.kumpul.example'
  AND ua.email LIKE '%@sampel.kumpul.example'
ON CONFLICT (event_id, user_id) DO NOTHING;
