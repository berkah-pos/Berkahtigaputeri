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

Halaman produk website harus mengikuti fitur yang telah masuk ke branch `main` repository Android `berkah-pos/btp`, bukan semua fitur yang masih berada pada branch pengembangan.

Pada merge commit Android `5889ecb6b894511e1fe5ef7ef3ae570f8d8d0517` (29 November 2026), PR Android #5 Level 2 telah merged ke `main`. Source utama kini mencakup:
- POS Android offline-first dengan katalog produk, kategori, stok, kasir, checkout, transaksi, struk, dan backup/restore JSON lokal.
- Dashboard penjualan dan ringkasan operasional.
- **Sales Growth Candle** untuk perbandingan harian, mingguan, dan bulanan dengan Open–Close.
- **Insight Penjualan** lokal berbasis aturan deterministik yang menginterpretasikan omzet, jumlah transaksi, rata-rata omzet per transaksi, dan arah historis yang tersedia.
- **Prediksi omzet tujuh hari**: horizon tujuh hari kalender lokal lengkap berikutnya; memerlukan sedikitnya 56 hari kalender lengkap dan berurutan. Kandidat metode dievaluasi melalui rolling-origin backtesting kronologis memakai MAE.
- **Sales velocity dan estimasi cakupan stok bersyarat**: berdasarkan penjualan item pada 28 hari kalender lokal lengkap. Coverage hanya ditampilkan ketika bukti data mencukupi, produk aktif memiliki stok positif, dan penjualan muncul pada sedikitnya tiga tanggal berbeda. Tidak ada rekomendasi jumlah pembelian atau tanggal reorder.
- **Kandidat anomali statistik**: omzet dan jumlah transaksi dianalisis terpisah memakai baseline hari dalam minggu yang sama dan modified Z-score. Kandidat merupakan sinyal untuk ditinjau manusia, bukan deteksi fraud atau kesimpulan penyebab.
- Definisi omzet analitik tetap `subtotalRupiah - discountRupiah` (setelah diskon, sebelum pajak). Nilai ini bukan laba dan belum memperhitungkan retur/refund.

## Metode dan batas klaim Level 2

Level 2 menggunakan perhitungan statistik Kotlin yang deterministik dan berjalan pada perangkat. Fitur ini **bukan model machine learning terlatih, bukan LLM, dan bukan layanan AI cloud**. Data yang digunakan berasal dari transaksi dan produk lokal di Room. Aplikasi tidak memerlukan izin `INTERNET`, backend analitik, atau upload data untuk menghitung hasil tersebut.

- Prediksi omzet tidak ditampilkan sebelum tersedia 56 hari kalender lengkap berurutan; hari berjalan tidak digunakan sebagai observasi.
- Kandidat metode prediksi adalah seasonal-naive, median hingga delapan observasi terbaru pada weekday yang sama, dan rata-rata bergerak tujuh hari. Seleksi memakai MAE dari empat jendela validasi mingguan pada data minimum. MAE adalah kesalahan historis Rupiah per hari, bukan persentase akurasi.
- Estimasi cakupan stok adalah estimasi bersyarat dari penjualan tercatat. Skema saat ini tidak menyimpan stock movement ledger, stok historis, supplier lead-time, status retur/refund, atau tanggal pembuatan produk; karena itu sistem tidak menyimpulkan tanggal stockout, permintaan laten, atau jumlah pembelian.
- Anomali adalah kandidat pencilan statistik pada omzet atau jumlah transaksi. Nilai tersebut perlu diperiksa manusia dan bukan bukti fraud, pelanggaran, atau penyebab perubahan.

Pada head PR Android #5, Android CI #218 melaporkan 101 JVM unit tests lulus serta build/lint/AAB checks berhasil. Instrumentation #162 melaporkan 27 tes pada emulator API 36 lulus, termasuk tes Room/repository dan Compose. Catatan tersebut adalah bukti pada head PR yang diuji; status CI setelah merge harus dilihat langsung pada workflow commit `main`.

**Status rilis pengguna harus diperiksa terpisah.** Merge source ke Android `main` tidak otomatis menerbitkan versi aplikasi baru. Jangan menambahkan tautan Google Play, harga, integrasi, fitur online, multi-tenant SaaS, atau klaim AI generatif sebelum benar-benar tersedia dan dapat dibuktikan pada distribusi resmi.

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

## Materi visual AI Insight

Halaman `/ai-insight/` memuat galeri tangkapan layar aktual dari build Android yang diuji pada emulator API 36:
- Sales Growth Candle (Level 1)
- Prediksi omzet tujuh hari (Level 2)
- Sales velocity dan estimasi cakupan stok bersyarat (Level 2)
- Kandidat anomali statistik (Level 2)

Screenshot Level 2 dibuat oleh instrumentation screenshot test dari aplikasi Android yang berjalan. Seluruh nilai pada materi visual berasal dari fixture sintetis pada database uji terisolasi, bukan data pelanggan atau produksi; materi wajib mempertahankan disclosure ini. Jangan menampilkan hasil ilustratif sebagai metrik performa pelanggan atau bukti rilis publik. Ketersediaan fitur mengikuti versi aplikasi yang dirilis secara resmi.
