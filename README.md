# Berkah Tiga Puteri — Website

Website resmi Berkah Tiga Puteri dan informasi produk BERKAH POS.

**Tagline resmi BERKAH POS: Kelola Lebih Cerdas. Berkembang Lebih Luas.**

## Arsitektur website
- Astro 7.4.13 menghasilkan website statis. Metadata halaman memakai canonical, Open Graph, Twitter card, dan structured data JSON-LD untuk organisasi serta website.
- Node.js 22.23.5 ditetapkan melalui .nvmrc.
- Konten website menggunakan Bahasa Indonesia.
- Domain kanonis: https://berkahtigaputeri.co.id
- Server produksi hanya memerlukan HTML/CSS/JavaScript hasil build; tidak memerlukan runtime Node.js.

## Hosting dan deployment

**Cloudflare Pages adalah satu-satunya platform hosting dan deployment website ini.** Repository GitHub `berkah-pos/Berkahtigaputeri` terhubung langsung ke Cloudflare Pages melalui Git integration.

- Branch produksi: `main`.
- Setiap pembaruan yang masuk ke `main` memicu deployment produksi melalui integrasi Cloudflare Pages.
- Pull request dan branch non-produksi mendapatkan deployment preview Cloudflare Pages.
- Domain produksi: https://berkahtigaputeri.co.id
- Domain Pages: https://berkahtigaputeri.pages.dev
- Status deployment ditampilkan sebagai check `Cloudflare Pages` pada commit/pull request terkait.

GitHub Actions pada repository ini hanya menjalankan **CI build dan validasi**, bukan deployment. Workflow `.github/workflows/pull-request-check.yml` memvalidasi perubahan pull request; workflow `.github/workflows/website.yml` memvalidasi push ke `main` dan dapat dijalankan manual. Keduanya membangun Astro, menjalankan `npm run check:site`, dan menyimpan artefak validasi. Tidak ada workflow publikasi ke branch deployment terpisah. Cloudflare Pages mengelola publikasi website secara langsung dari repository.

## Sumber kebenaran fitur Android

Sumber kebenaran fitur BERKAH POS adalah repository Android **`berkah-pos/btp`, branch `main`**. Halaman produk, panduan, kebijakan, dan klaim teknis website tidak boleh menyatakan fitur dari branch kerja atau pull request yang belum merged sebagai fitur Android utama.

**Snapshot Android main yang diverifikasi pada 11 Desember 2026:**
- Commit: [`257d7a247fe634b48fc7db7dcf14c18d10cb3411`](https://github.com/berkah-pos/btp/commit/257d7a247fe634b48fc7db7dcf14c18d10cb3411).
- Git tree: `41c5ce9a97d3106d9a733cd3718679a88c0e9271`.
- Commit tersebut adalah head branch `main` setelah PR Android #88 digabung. Validator website memeriksa pin commit dan tree ini; ketika Android `main` bergerak, perbarui pin pada README dan validator setelah memeriksa branch Android yang sebenarnya.

Source Android pada snapshot tersebut mencakup:

- **POS offline-first:** profil usaha, kategori, produk, harga pokok, barcode, persediaan, kasir, checkout, transaksi, struk, pembelian stok, biaya perolehan tambahan, biaya operasional, dan pencatatan kehilangan persediaan.
- **Retur penjualan:** retur dicatat dari transaksi berstatus `PAID`; kasir memilih item dan kuantitas yang belum diretur, lalu dapat memilih restock untuk barang yang layak jual. Aplikasi mencatat pembalikan penjualan dan pajak serta nilai pengembalian kas. Restock otomatis memerlukan produk dan HPP yang masih tersedia; pembalikan HPP dicatat untuk kuantitas yang direstok. Aplikasi mencatat nilai pengembalian, tetapi tidak mengirim uang atau menjalankan transfer refund kepada pelanggan.
- **Laporan laba-rugi:** menghitung penjualan bersih setelah pembalikan penjualan dari retur yang tercatat, HPP, laba kotor, biaya operasional, kerugian persediaan, dan laba bersih. Pembalikan HPP dari retur hanya diperhitungkan sesuai data biaya dan kuantitas yang direstok.
- **QRIS Statis dan rekonsiliasi offline:** checkout dapat dikonfirmasi manual oleh kasir setelah pembayaran diperiksa atau disimpan sebagai `PENDING_VERIFICATION`. Transaksi pending tersimpan dengan nilai dibayar dan kembalian nol; status tersebut bukan bukti dana telah diterima dan tidak masuk omzet/laba sampai dikonfirmasi. Statement dapat diimpor secara lokal atau dicatat manual; pencocokan menyarankan kandidat, sedangkan konfirmasi akhir memerlukan validasi dan tindakan eksplisit kasir. Aplikasi tidak menerima callback pembayaran atau konfirmasi otomatis dari bank.
- **Status CSV BRI — belum diverifikasi pada ekspor merchant asli:** source memuat adapter BRI provisional dengan daftar alias header yang dikonfigurasi di parser. Test `QrisStatementCsvParserTest` membuat fixture CSV sintetis di dalam kode dan membangkitkan kombinasi dari alias parser sendiri; test tersebut tidak menggunakan file ekspor BRImerchant asli. Tidak ada file ekspor merchant BRI asli yang tersedia sebagai fixture pada repository atau bahan peninjauan ini. Materi publik BRI menjelaskan unduhan laporan Transaksi dan Settlement; salah satu RIPLAY umum menyebut format CSV/PDF, tetapi materi yang ditemukan tidak menyediakan spesifikasi header CSV lengkap. Karena itu kompatibilitas dengan `BRImerchant Transaction Report`, `BRImerchant Settlement Report`, atau semua variasi ekspor belum terbukti. Jangan membuat klaim kompatibilitas sebelum contoh ekspor merchant asli yang telah disamarkan diuji.
- **Dashboard dan PDF:** enam kartu ringkasan mencakup nilai/jumlah transaksi lunas hari ini, total produk, stok rendah, jumlah QRIS pending, dan total tagihan QRIS pending. Dua angka pending mencakup semua transaksi yang masih pending, termasuk hari sebelumnya. PDF Ringkasan menggunakan state dashboard, menampilkan status pembayaran transaksi terbaru, dibuat di cache lokal, dan dibagikan melalui Android Sharesheet menggunakan FileProvider dengan izin baca sementara.
- **Sales Growth Candle:** perbandingan harian, mingguan, dan bulanan menggunakan Open–Close.
- **Insight Penjualan:** interpretasi deterministik di perangkat atas omzet, jumlah transaksi, rata-rata omzet per transaksi, dan arah historis yang tersedia.
- **Prediksi omzet tujuh hari:** horizon tujuh hari kalender lokal lengkap berikutnya; memerlukan sedikitnya 56 hari kalender lengkap dan berurutan. Kandidat metode dievaluasi melalui rolling-origin backtesting kronologis memakai MAE.
- **Sales velocity dan estimasi cakupan stok bersyarat:** menggunakan unit pada transaksi `PAID` selama 28 hari kalender lokal lengkap. Sales velocity tidak mengurangi kuantitas barang yang diretur. Estimasi coverage hanya ditampilkan jika syarat data terpenuhi; bukan tanggal pasti stok habis atau rekomendasi jumlah pembelian.
- **Kandidat anomali statistik:** omzet dan jumlah transaksi dianalisis terpisah menggunakan baseline hari dalam minggu yang sama dan modified Z-score. Hasil adalah kandidat untuk ditinjau manusia, bukan deteksi fraud atau kesimpulan penyebab.
- **Backup dan pemulihan lokal:** file JSON `BERKAH_POS_BACKUP` menggunakan schema backup versi 8, maksimum 25 MB, tidak dienkripsi oleh aplikasi, dan restore mendukung versi 2–8. Backup mencakup data retur (`salesReturns`, `salesReturnItems`) dan riwayat statement/rekonsiliasi QRIS (`qrisStatementBatches`, `qrisStatementEntries`, `qrisReconciliations`). Ini berbeda dari versi schema Room database, yang saat ini versi 7.

## Metode dan batas klaim analitik

Analitik menggunakan perhitungan Kotlin deterministik pada perangkat. Fitur ini **bukan model machine learning terlatih, bukan LLM, dan bukan layanan AI cloud**. Source Android yang diperiksa tidak mendeklarasikan izin Android `INTERNET`; pemrosesan POS, analitik, dan rekonsiliasi yang dijelaskan di atas berjalan pada data lokal.

- **Omzet Sales Growth Candle** adalah `subtotalRupiah - discountRupiah`: setelah diskon dan sebelum pajak, hanya dari transaksi `PAID`. Metrik ini tidak mengurangi pembalikan penjualan dari retur. Karena itu, omzet Candle bukan penjualan bersih pada laporan laba-rugi dan bukan laba.
- **Laporan laba-rugi** memperhitungkan pembalikan penjualan retur yang tercatat. HPP direvisi sesuai data HPP dan kuantitas retur yang benar-benar direstok; jangan menganggap semua barang retur otomatis masuk stok.
- **Sales velocity** menghitung unit dari transaksi lunas selama 28 hari kalender lokal lengkap dan tidak mengurangi unit yang diretur. Hasil ini bukan perhitungan permintaan bersih setelah retur.
- **Prediksi omzet** tidak ditampilkan sebelum tersedia 56 hari kalender lengkap berurutan; hari berjalan tidak digunakan sebagai observasi. Kandidat metode prediksi adalah seasonal-naive, median hingga delapan observasi terbaru pada weekday yang sama, dan rata-rata bergerak tujuh hari. Seleksi memakai MAE dari empat jendela validasi mingguan pada data minimum. MAE adalah kesalahan historis Rupiah per hari, bukan persentase akurasi.
- **Estimasi cakupan stok** merupakan estimasi bersyarat dari penjualan tercatat. Fitur tidak menyimpulkan tanggal stockout, lead-time pemasok, atau jumlah pembelian hanya dari cakupan tersebut.
- **Anomali statistik** adalah kandidat pencilan pada omzet atau jumlah transaksi. Nilai tersebut perlu diperiksa manusia dan bukan bukti fraud, pelanggaran, atau penyebab perubahan.

## Validasi Android main yang dirujuk

- **Android CI #886** berhasil pada push ke Android `main` dan commit `257d7a247fe634b48fc7db7dcf14c18d10cb3411`: [workflow Android CI #886](https://github.com/berkah-pos/btp/actions/runs/48744998300).
- **POS / Room Instrumentation #701** berhasil pada emulator API 36. Job tersebut berjalan pada commit `1537e7b7cd552332036df9a43ed1f90fb2da151f`, dengan Git tree `41c5ce9a97d3106d9a733cd3718679a88c0e9271` yang sama persis dengan Android `main` pada snapshot ini: [workflow POS / Room #701](https://github.com/berkah-pos/btp/actions/runs/48742412787).
- Android CI #886 adalah pemeriksaan pada commit head `main`; POS / Room #701 adalah bukti instrumentation pada tree yang identik, bukan commit SHA yang identik. Keduanya bukan bukti signing atau penerbitan aplikasi.
- **Status distribusi pengguna diperiksa terpisah.** Merge source ke Android `main` tidak otomatis menerbitkan versi aplikasi baru. Jangan menambahkan tautan Google Play, harga, integrasi, fitur online, multi-tenant SaaS, atau klaim AI generatif sebelum benar-benar tersedia dan dapat dibuktikan pada distribusi resmi.

## Branch dan alur kerja

- `main`: source code website Astro dan branch produksi yang terhubung dengan Cloudflare Pages.
- Branch `feat/*` atau branch kerja lain: perubahan website melalui pull request.
- Cloudflare Pages membuat preview untuk pull request/branch dan memublikasikan branch `main` ke domain produksi.
- GitHub Actions hanya menjalankan build dan validasi; workflow CI tidak memublikasikan atau mendorong hasil build ke branch lain.

Alur perubahan source:
1. Buat branch perubahan dari `main`.
2. Buka pull request ke `main`; GitHub Actions menjalankan build dan validasi, sementara Cloudflare Pages menyediakan preview.
3. Setelah pull request di-merge, Cloudflare Pages menangani deployment produksi dari `main`.
4. Verifikasi check Cloudflare Pages dan halaman produksi setelah deployment.

## Menjalankan secara lokal

Memerlukan Node.js versi yang ditentukan pada .nvmrc.

- Pengembangan: `npm install` lalu `npm run dev`.
- Build: `npm run build`.
- Validasi hasil build: `npm run check:site`.
- Preview: `npm run preview`.

## Kualitas dan batasan konten
- Tidak ada email, nomor telepon, alamat kantor, harga, statistik, atau tautan unduhan yang dikarang.
- Visual dashboard pada beranda adalah ilustrasi konsep, bukan tangkapan layar aplikasi produksi.
- Website membedakan fitur yang telah merged ke Android `main` dari fitur yang masih dalam review atau pengembangan.
- Kebijakan Privasi menjelaskan penyimpanan POS lokal, analitik deskriptif dan prediktif di perangkat, berbagi struk yang dimulai pengguna, serta backup JSON yang tidak dienkripsi aplikasi.
- Tautan Google Play baru ditambahkan setelah listing publik resmi dapat diverifikasi.
- Fitur online, akun, sinkronisasi, backend SaaS, atau layanan AI eksternal membutuhkan peninjauan arsitektur, keamanan, dan kebijakan privasi tersendiri.

## Keamanan repository publik

Jangan commit API key, access token, private key, credential, data pelanggan, konfigurasi produksi, dump database, atau dokumen internal. Jangan menyimpan data usaha nyata di issue, log, atau commit publik.

## Halaman AI Insight website

Website menyediakan halaman khusus `/ai-insight/` sebagai pusat penjelasan kemampuan analitik BERKAH POS:
- Level 1 / Descriptive Intelligence: Sales Growth Candle dan Insight Penjualan.
- Level 2 / Predictive Intelligence: forecast omzet tujuh hari, sales velocity/cakupan stok bersyarat, dan kandidat anomali statistik.
- Halaman harus menjelaskan batas metodologi, kebutuhan data minimum, pemrosesan on-device, dan status distribusi aplikasi secara transparan.
- Istilah AI Insight adalah nama pengalaman analitik produk; implementasi yang menjadi sumber kebenaran memakai aturan deterministik dan metode statistik Kotlin lokal, bukan LLM atau model ML terlatih.
