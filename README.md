# Berkah Tiga Puteri — Website

Website resmi Berkah Tiga Puteri dan informasi produk BERKAH POS.

**Tagline resmi BERKAH POS: Kelola Lebih Cerdas. Berkembang Lebih Luas.**

## Arsitektur
- Astro 7.4.13 menghasilkan website statis. Metadata halaman memakai canonical, Open Graph, Twitter card, dan structured data JSON-LD untuk organisasi serta website.
- Node.js 22.23.5 ditetapkan melalui .nvmrc.
- Konten website menggunakan Bahasa Indonesia.
- Domain kanonis: https://berkahtigaputeri.co.id
- Hosting produksi: Hostinger, menggunakan HTML/CSS/JavaScript hasil build.
- Server produksi tidak memerlukan runtime Node.js.

## Branch

| Branch | Isi |
| --- | --- |
| main | Source code website Astro |
| feat/astro-company-website | Branch pengembangan implementasi awal |
| hostinger | Hanya hasil build statis (dist/) untuk deployment Hostinger |

Alur perubahan:
1. Perubahan dibuat melalui branch fitur.
2. Pull request ke main menjalankan build dan validasi.
3. Setelah perubahan masuk ke main, GitHub Actions membangun situs dan menerbitkan isi folder dist/ ke branch hostinger.
4. Hostinger dihubungkan ke branch hostinger dan direktori tujuan public_html.

Branch hostinger dibuat atau diperbarui otomatis. Isinya merupakan output build; jangan mengedit branch tersebut secara manual.

## Menjalankan secara lokal

Memerlukan Node.js versi yang ditentukan pada .nvmrc.

- Pengembangan: npm install lalu npm run dev.
- Build: npm run build.
- Validasi hasil build: npm run check:site.
- Preview: npm run preview.

## Deployment GitHub Actions

Workflow .github/workflows/website.yml menjalankan instalasi dependency, build Astro, pemeriksaan halaman dan metadata, upload artifact, serta publikasi output tervalidasi ke branch hostinger setelah push ke main.

Workflow menggunakan GITHUB_TOKEN bawaan untuk memperbarui branch hasil build. Tidak perlu menyimpan kredensial Hostinger dalam repository atau GitHub Secrets.

## Menyambungkan Hostinger

Setelah workflow pertama berhasil membuat branch hostinger:
1. Buka hPanel → Websites → Manage site untuk domain berkahtigaputeri.co.id.
2. Buka Advanced → Git.
3. Hubungkan akun GitHub dan pilih repository berkah-pos/Berkahtigaputeri.
4. Pilih branch hostinger.
5. Pilih direktori instalasi public_html hanya setelah memastikan direktori tersebut memang disiapkan untuk website ini.
6. Jalankan deployment awal dan verifikasi domain serta HTTPS.

Ketersediaan menu Git bergantung pada jenis paket dan jenis website di akun Hostinger. Pastikan paket mendukung Git deployment untuk website HTML/PHP.

## Halaman
- Beranda
- Tentang Kami
- BERKAH POS
- Dukungan
- Kontak
- Kebijakan Privasi
- Syarat dan Ketentuan

## Kualitas dan batasan konten
- Tidak ada email, nomor telepon, alamat kantor, harga, statistik, atau tautan unduhan yang dikarang.
- Visual dashboard pada beranda adalah ilustrasi konsep, bukan tangkapan layar aplikasi produksi.
- Fitur produk dijelaskan sebagai arah pengembangan, bukan jaminan seluruh fitur telah tersedia.
- Kebijakan Privasi dan Syarat dan Ketentuan masih merupakan kerangka awal. Sebelum dipakai sebagai dokumen final, cocokkan dengan implementasi backend, aplikasi Android, SDK, vendor, proses pembayaran, praktik retensi, identitas badan hukum, dan kanal kontak sebenarnya.
- Tautan Google Play baru ditambahkan setelah listing publik resmi dapat diverifikasi.

## Keamanan repository publik

Jangan commit API key, access token, private key, credential, data pelanggan, konfigurasi produksi, dump database, atau dokumen internal. Saat ini workflow deployment tidak membutuhkan kredensial Hostinger.

## Status implementasi

Fondasi awal website dikerjakan pada branch feat/astro-company-website. Perubahan harus lulus CI melalui pull request sebelum masuk ke main.
