# Berkah Tiga Puteri — Website

Website resmi Berkah Tiga Puteri dan informasi produk BERKAH POS.

**Tagline resmi BERKAH POS: Kelola Lebih Cerdas. Berkembang Lebih Luas.**

## Arsitektur website
- Astro 7.4.13 menghasilkan website statis. Metadata halaman memakai canonical, Open Graph, Twitter card, dan structured data JSON-LD untuk organisasi serta website.
- Node.js 22.23.5 ditetapkan melalui .nvmrc.
- Konten website menggunakan Bahasa Indonesia.
- Domain kanonis: https://berkahtigaputeri.co.id
- Server produksi hanya memerlukan HTML/CSS/JavaScript hasil build; tidak memerlukan runtime Node.js.

### Deployment
Integrasi **Cloudflare Pages** terdeteksi pada repository melalui check `Cloudflare Pages`. Preview Cloudflare untuk PR #10 berhasil dibangun pada commit `56b65afee61af49a4ff49e14710d6269ef054180` dan menyediakan preview URL per-commit serta per-branch. Domain `berkahtigaputeri.co.id` dan `berkahtigaputeri.pages.dev` juga berhasil dimuat saat audit 30 November 2026, tetapi saat itu masih menampilkan konten sebelum PR #10.

Repository masih memiliki workflow `.github/workflows/website.yml` bernama `Website CI and Hostinger publish` yang menyiapkan output ke branch `hostinger`. Ini merupakan jalur otomasi terpisah/legacy dan **bukan bukti bahwa Hostinger adalah hosting produksi yang aktif**. Pada audit 30 November 2026, branch `hostinger` tidak muncul pada daftar branch GitHub dan run workflow tersebut berakhir dengan `startup_failure` serta nol job. Jangan menghubungkan atau mengubah hosting, DNS, maupun target deployment hanya berdasarkan workflow lama. Setelah PR website di-merge, verifikasi custom domain, HTTPS, dan konten live melalui Cloudflare Pages serta browser eksternal.

## Sumber kebenaran fitur Android

Halaman produk website harus mengikuti fitur yang telah masuk ke branch `main` repository Android `berkah-pos/btp`, bukan semua fitur yang masih berada pada branch pengembangan.

Pada commit Android `4fde84acb5a2fefe8d13806a89064a17b15f4111` (29 November 2026), implementasi utama mencakup:
- POS Android offline-first dengan katalog produk, kategori, stok, kasir, checkout, transaksi, struk, dan backup/restore JSON lokal.
- Dashboard penjualan dan ringkasan operasional.
- **Sales Growth Candle** untuk perbandingan harian, mingguan, dan bulanan dengan Open–Close.
- **Insight Penjualan** lokal berbasis aturan deterministik yang menginterpretasikan omzet, jumlah transaksi, rata-rata omzet per transaksi, dan arah historis yang tersedia.
- Analisis omzet menggunakan `subtotalRupiah - discountRupiah` (setelah diskon, sebelum pajak). Angka ini bukan laba dan belum memperhitungkan retur/refund.

Insight Penjualan yang sudah terintegrasi bukan LLM atau layanan AI cloud. Perhitungan berjalan di perangkat dan tidak mengirim data transaksi ke layanan eksternal pada implementasi utama yang diperiksa.

**Fitur yang belum boleh ditampilkan sebagai tersedia:** prediksi omzet, sales velocity/cakupan stok bersyarat, dan kandidat anomali statistik berada pada PR #5 `feat/level2-predictive-intelligence` yang masih open dan belum merged per 30 November 2026. Bila kelak merged atau berubah status, periksa source Android `main` dan hasil CI terbaru sebelum mengubah klaim website.

Status ketersediaan unduhan publik harus diverifikasi terpisah. Jangan menambahkan tautan Google Play, harga, integrasi, fitur online, multi-tenant SaaS, atau klaim AI generatif sebelum benar-benar tersedia dan dapat dibuktikan.

## Branch
- `main`: source code website Astro.
- Branch `feat/*`: perubahan website melalui pull request.
- `hostinger`: target output statis yang diharapkan workflow deployment; bukan branch source yang diedit manual.

Alur perubahan source:
1. Buat branch fitur dari `main`.
2. Pull request ke `main` menjalankan build dan validasi website.
3. Setelah merge, workflow push `main` membangun situs.
4. Deployment branch/hosting harus diverifikasi setelah workflow berhasil.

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
- Kebijakan Privasi menjelaskan penyimpanan POS lokal, analisis penjualan di perangkat, berbagi struk yang dimulai pengguna, serta backup JSON yang tidak dienkripsi aplikasi.
- Tautan Google Play baru ditambahkan setelah listing publik resmi dapat diverifikasi.
- Fitur online, akun, sinkronisasi, backend SaaS, atau layanan AI eksternal membutuhkan peninjauan arsitektur, keamanan, dan kebijakan privasi tersendiri.

## Keamanan repository publik

Jangan commit API key, access token, private key, credential, data pelanggan, konfigurasi produksi, dump database, atau dokumen internal. Jangan menyimpan data usaha nyata di issue, log, atau commit publik.
