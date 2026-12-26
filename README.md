# Berkah Tiga Puteri — Website

Website resmi Berkah Tiga Puteri dan informasi produk BERKAH POS.

**Tagline resmi BERKAH POS: Kelola Lebih Cerdas. Berkembang Lebih Luas.**

## Arsitektur website
- Astro 7.5.3 menghasilkan website statis. Metadata halaman memakai canonical, Open Graph, Twitter card, dan structured data JSON-LD untuk organisasi serta website.
- Jalur SVG memakai SVGO 4.1.0 dengan override teruji `css-select` 7.0.0 dan `domutils` 4.1.2 untuk menghindari rantai dependency rentan; regression test selector dijalankan bersama test situs.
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

GitHub Actions pada repository ini hanya menjalankan **CI build dan validasi**, bukan deployment. Workflow `.github/workflows/pull-request-check.yml` memvalidasi perubahan pull request; workflow `.github/workflows/website.yml` memvalidasi push ke `main` dan dapat dijalankan manual. Keduanya membangun Astro dan menjalankan `npm run check:site`; keduanya tidak mengunggah atau menyimpan artefak build/validasi. Tidak ada workflow publikasi ke branch deployment terpisah. Cloudflare Pages mengelola publikasi website secara langsung dari repository.

## Sumber kebenaran fitur Android

Sumber kebenaran fitur BERKAH POS adalah repository Android **`berkah-pos/btp`, branch `main`**. Halaman produk, panduan, kebijakan, dan klaim teknis website tidak boleh menyatakan fitur dari branch kerja atau pull request yang belum merged sebagai fitur Android utama.

**Android main terkini (26 Desember 2026, setelah merge PR #178):**
- Current commit: [`437c9182bda75022e26724b91db32f9559761ead`](https://github.com/berkah-pos/btp/commit/437c9182bda75022e26724b91db32f9559761ead).
- Android post-merge CI [run 51937009172](https://github.com/berkah-pos/btp/actions/runs/51937009172) selesai **SUCCESS** pada exact current-main SHA.
- Unit/lint/release-bundle job [160578765178](https://github.com/berkah-pos/btp/actions/runs/51937009172/job/160578765178) dan clean strict dependency verification [160580873322](https://github.com/berkah-pos/btp/actions/runs/51937009172/job/160580873322) keduanya **SUCCESS**.
- Room historical schema-generation/baseline-writer steps dan signed direct-APK candidate job dilewati (**SKIPPED**), bukan PASS.
- Ini hanya bukti source/CI. Tidak membuktikan Production Signed APK, signer certificate, HTTPS hosting, instalasi/update atau penerimaan perangkat fisik.
- Source main memakai Room schema v8 dengan migrasi yang diuji pada workflow yang relevan.

Source Android pada snapshot tersebut mencakup:

- **POS offline-first:** profil usaha, kategori, produk, harga pokok, barcode, persediaan, kasir, checkout, transaksi, struk, pembelian stok, biaya perolehan tambahan, biaya operasional, dan pencatatan kehilangan persediaan.
- **Printer thermal Bluetooth:** aplikasi membaca perangkat yang telah dipasangkan dan menggunakan Bluetooth Classic RFCOMM/SPP untuk mengirim byte ESC/POS. Kompatibilitas dengan setiap model printer tidak dijamin hanya dari jenis koneksi dan tetap memerlukan pengujian perangkat fisik.
- **Retur penjualan:** retur dicatat dari transaksi berstatus `PAID`; kasir memilih item dan kuantitas yang belum diretur, lalu dapat memilih restock untuk barang yang layak jual bila produk asal dan HPP historis tersedia. Aplikasi mencatat pembalikan penjualan dan pajak serta nilai pengembalian kas. Nilai pengembalian adalah catatan; aplikasi tidak mengirim uang atau menjalankan transfer refund.
- **Laporan laba-rugi dan Profit Intelligence:** penjualan bersih mengurangi pembalikan penjualan retur yang tercatat pada periode retur. Pembalikan HPP hanya diperhitungkan untuk kuantitas yang benar-benar direstock dengan data biaya historis. HPP atau nilai kerugian yang tidak diketahui tidak diperlakukan sebagai nol; estimasi laba operasional hanya tersedia bila bukti kelengkapannya terpenuhi.
- **QRIS Statis provider-neutral dan rekonsiliasi offline:** kasir dapat mengonfirmasi setelah memeriksa dana melalui kanal resmi merchant atau menyimpan transaksi sebagai `PENDING_VERIFICATION`. Transaksi pending menyimpan nilai dibayar dan kembalian nol; status pending bukan bukti dana diterima dan tidak masuk omzet/laba sampai dikonfirmasi. Rekonsiliasi V1 memakai pencatatan statement manual dan tindakan konfirmasi eksplisit kasir. Tidak ada impor file CSV/XLS/XLSX aktif, API bank/PJP, gateway, atau konfirmasi otomatis; aplikasi tidak menerima callback pembayaran.
- **QRIS Transfer personal (pemindaian QR dinamis):** kasir memindai QR penerimaan yang dibuat melalui aplikasi pembayaran resmi pemilik rekening penerima dan menyetujui pernyataan manual bahwa QR baru dibuat dalam 30 detik terakhir sebelum kamera diaktifkan. Aplikasi memvalidasi struktur QR dan nominal secara lokal. Pernyataan tersebut bukan verifikasi independen waktu pembuatan atau bukti dana diterima. Sesi QR bersifat sementara di memori proses dan tidak membuat/mengubah transaksi penjualan atau stok serta tidak disimpan ke Room maupun backup.
- **Metadata QRIS historis:** batch atau entri lama yang sudah tersimpan dapat mempertahankan metadata sumber lama, termasuk penanda CSV, nama file, hash, dan jumlah baris bila tersedia. Hal tersebut bukan dukungan impor file pada V1. Byte atau salinan isi CSV asli tidak disimpan.
- **Dashboard dan PDF:** enam kartu ringkasan mencakup nilai/jumlah transaksi lunas hari ini, total produk, stok rendah, jumlah QRIS pending, dan total tagihan QRIS pending. Dua angka pending mencakup seluruh transaksi yang masih pending, termasuk hari sebelumnya. PDF Ringkasan menampilkan jumlah serta total tagihan pending, catatan bahwa pending belum masuk omzet/laba, dan status pembayaran transaksi terbaru; PDF dibuat di `cache/reports` dan dibagikan melalui Android Sharesheet menggunakan FileProvider dengan izin baca sementara. Startup cleanup hanya menghapus PDF laporan yang cocok pola nama dan berumur sedikitnya 30 hari.
- **Riwayat transaksi:** tampilan riwayat memuat data secara bertahap dalam batas 50 transaksi dan menyediakan tindakan muat lebih banyak. Pengurutan stabil memakai waktu transaksi menurun dan ID sebagai tie-breaker; seluruh hasil pencarian tetap dihitung terpisah dari halaman yang sedang ditampilkan.
- **Sales Growth Candle:** perbandingan harian, mingguan, dan bulanan memakai Open–Close. Omzet adalah `subtotalRupiah - discountRupiah`, setelah diskon dan sebelum pajak, hanya dari transaksi `PAID`, dan tidak mengurangi pembalikan penjualan dari retur.
- **Insight Penjualan:** interpretasi deterministik di perangkat atas omzet, jumlah transaksi, rata-rata omzet per transaksi, dan arah historis yang tersedia.
- **Prediksi omzet tujuh hari:** horizon tujuh hari kalender lokal lengkap berikutnya; memerlukan sedikitnya 56 hari kalender lengkap dan berurutan. Kandidat metode dievaluasi melalui rolling-origin backtesting kronologis memakai MAE. MAE adalah kesalahan historis Rupiah per hari, bukan persentase akurasi.
- **Sales velocity dan estimasi cakupan stok bersyarat:** menggunakan kuantitas item pada transaksi `PAID` selama 28 hari kalender lokal lengkap. Sales velocity tidak mengurangi kuantitas yang diretur. Estimasi coverage hanya ditampilkan bila syarat data terpenuhi; bukan tanggal pasti stok habis atau rekomendasi jumlah pembelian.
- **Kandidat anomali statistik:** omzet dan jumlah transaksi dianalisis terpisah menggunakan baseline hari dalam minggu yang sama dan modified Z-score. Hasil adalah kandidat untuk ditinjau manusia, bukan deteksi fraud atau kesimpulan penyebab.
- **Backup dan pemulihan lokal:** ekspor baru menggunakan file `.btpbackup` dengan payload JSON `BERKAH_POS_BACKUP` schema versi 10 yang dienkripsi AES-256-GCM. Kunci diturunkan dengan PBKDF2-HMAC-SHA256 sebanyak 600.000 iterasi dari kata sandi pengguna 12–128 karakter; aplikasi tidak menyimpan atau memulihkan kata sandi. Payload JSON dibatasi 25 MiB. Restore mendukung schema versi 2–10 dan JSON plaintext legacy; file legacy tetap tidak dienkripsi. Transaksi legacy tanpa `paymentStatus` dipulihkan sebagai `PAID`. Backup mencakup data POS dan retur, batch statement QRIS (`qrisStatementBatches`), entri statement QRIS (`qrisStatementEntries`), rekonsiliasi (`qrisReconciliations`), nilai carrying persediaan, dan ambang stok rendah. Byte CSV asli, konfigurasi QRIS merchant/gambar QR, dan pilihan tema tidak termasuk. Schema backup v10 berbeda dari Room database schema v8.

## Metode dan batas klaim analitik

Analitik menggunakan perhitungan Kotlin deterministik pada perangkat. Fitur ini **bukan model machine learning terlatih, bukan LLM, dan bukan layanan AI cloud**. Source Android pada snapshot yang dirujuk mendeklarasikan izin Android `INTERNET` untuk akses HTTPS terbatas ke layanan lisensi: mengambil konfigurasi/waktu server dan menebus token pemulihan jam satu kali. Permintaan pemulihan tersebut dapat mengirim token, email dan HWID; permintaan ini tidak membawa data transaksi, katalog, stok, laporan, analitik, atau backup. Source yang diperiksa tidak menunjukkan upload otomatis data POS ke backend. Tindakan berbagi atau ekspor yang dipilih pengguna dapat menyerahkan konten kepada aplikasi/layanan eksternal.

- **Omzet Sales Growth Candle** adalah `subtotalRupiah - discountRupiah`: setelah diskon dan sebelum pajak, hanya dari transaksi `PAID`. Metrik ini tidak mengurangi pembalikan penjualan dari retur. Karena itu, omzet Candle bukan penjualan bersih pada laporan laba-rugi dan bukan laba.
- **Laporan laba-rugi** memperhitungkan pembalikan penjualan retur yang tercatat. HPP direvisi sesuai data HPP dan kuantitas retur yang benar-benar direstok; jangan menganggap semua barang retur otomatis masuk stok.
- **Sales velocity** menghitung unit dari transaksi lunas selama 28 hari kalender lokal lengkap dan tidak mengurangi unit yang diretur. Hasil ini bukan perhitungan permintaan bersih setelah retur.
- **Prediksi omzet** tidak ditampilkan sebelum tersedia 56 hari kalender lengkap berurutan; hari berjalan tidak digunakan sebagai observasi. Kandidat metode prediksi adalah seasonal-naive, median hingga delapan observasi terbaru pada weekday yang sama, dan rata-rata bergerak tujuh hari. Seleksi memakai MAE dari empat jendela validasi mingguan pada data minimum. MAE adalah kesalahan historis Rupiah per hari, bukan persentase akurasi.
- **Estimasi cakupan stok** merupakan estimasi bersyarat dari penjualan tercatat. Fitur tidak menyimpulkan tanggal stockout, lead-time pemasok, atau jumlah pembelian hanya dari cakupan tersebut.
- **Anomali statistik** adalah kandidat pencilan pada omzet atau jumlah transaksi. Nilai tersebut perlu diperiksa manusia dan bukan bukti fraud, pelanggaran, atau penyebab perubahan.

## Android main source snapshot and CI evidence

- Last exact Android source snapshot pinned by the website validator: [`d2a84b4dbf2f7a03c7ba5f3004c500add8844318`](https://github.com/berkah-pos/btp/commit/d2a84b4dbf2f7a03c7ba5f3004c500add8844318), tree `1a8582914c775bab7a6f7346f23d2d41c6d28dbf`.
- Android CI run `51701682544` completed **SUCCESS** for that pinned source snapshot: https://github.com/berkah-pos/btp/actions/runs/51701682544. This is a dated CI snapshot and does not assert that the commit remains current `main`.
- The earlier checkpoint's Android main tip `a6601a22194a9cfde8e51c1ce2a602664e48a8c6` was superseded by the owner-merged release-ledger PR #178; it is retained only as historical provenance.
- Current Android `main` after PR #178 is [`437c9182bda75022e26724b91db32f9559761ead`](https://github.com/berkah-pos/btp/commit/437c9182bda75022e26724b91db32f9559761ead). Current exact-main Android CI [run 51937009172](https://github.com/berkah-pos/btp/actions/runs/51937009172) completed **SUCCESS**, including clean strict dependency verification. The signed direct-APK candidate and Room baseline writer jobs were **SKIPPED**.
- **POS/Room Instrumentation #832** and Android CI #1059 are historical results for earlier source trees, not current-main acceptance evidence.
- A successful Android CI run does not prove signed customer APK, Production hosting, installation/update acceptance, or five-device acceptance.

## Validasi Android main yang dirujuk

- **Android CI #1171** berhasil pada source tree `2f858e7a010b106dcc619a21cd2e974826ff5145`: [workflow Android CI #1171](https://github.com/berkah-pos/btp/actions/runs/50610310525). Workflow selesai sukses pada commit main yang dipin di atas, tetapi signed release job dilewati.
- **POS/Room Instrumentation #832** dan **Android CI #1059** adalah bukti historis untuk tree sebelumnya; referensinya dipertahankan dalam riwayat proyek tetapi tidak dianggap sebagai acceptance evidence untuk tree saat ini.
- Signed release AAB/APK, keamanan keystore Production, publikasi aplikasi, dan uji pada lima perangkat fisik tidak dibuktikan oleh Android CI #1171.
- **Status distribusi pengguna diperiksa terpisah.** Merge source ke Android `main` tidak otomatis menerbitkan versi aplikasi baru. Distribusi yang dipilih adalah direct Production Signed APK melalui HTTPS perusahaan; Google Play/Play Console/Play Billing bukan bagian dari jalur ini. Social-commerce adalah kanal penemuan, komunikasi, dan koordinasi order, bukan host binary. Jangan menampilkan tautan unduhan sebelum release ledger, APK final, checksum, dan dua manifest versi tervalidasi.


## Current source and API baseline — 26 December 2026

**Website/Worker current main:** [`d7fb371b2b9954669b6753dfcc22fdac7dd24bb3`](https://github.com/berkah-pos/Berkahtigaputeri/commit/d7fb371b2b9954669b6753dfcc22fdac7dd24bb3), after Website readiness PR #249. The earlier Owner Recovery V1 runtime source was merged by PR #241 at [`1e01f9bcc44686f00f0a017606828a6feb8d310c`](https://github.com/berkah-pos/Berkahtigaputeri/commit/1e01f9bcc44686f00f0a017606828a6feb8d310c). **Android current main:** [`437c9182bda75022e26724b91db32f9559761ead`](https://github.com/berkah-pos/btp/commit/437c9182bda75022e26724b91db32f9559761ead), after Android release-ledger PR #178.

**Worker API inventory:** 36 unique method/path entries, enforced by `worker/tests/index.test.mjs`; `GET /version.json` is an alias of `GET /api/version`, not route 37. The current inventory includes eight Admin policy lifecycle/feature-flag endpoints. The immutable policy-history migration 0006 remains staged and is not part of the active 12-table migration chain. Owner Recovery V1's three source routes are merged by PR #241; migration 0007 remains staged after 0006. The merge commit's Pages and Workers Builds checks passed, but active Worker Version/source mapping and traffic are not verified, and the recovery schema has not been applied.

## Peta dependensi dan traceability end-to-end

Dokumentasi source yang memetakan 33-route historical map snapshot, 12 tabel D1 aktif, call-site website/Android/admin/provider/cron, state domains, sequence flows, boundary Room-versus-D1, dan requirement-to-test traceability tersedia di [docs/CHILD-07-END-TO-END-DEPENDENCY-MAP.md](docs/CHILD-07-END-TO-END-DEPENDENCY-MAP.md). Dokumen dipin ke commit website dan Android yang terverifikasi serta memisahkan source/test evidence dari acceptance dan Production runtime evidence yang belum tersedia.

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

## Penjualan social-commerce Indonesia dan distribusi direct APK

- [Blueprint Penjualan Social-Commerce Indonesia dan Distribusi Direct APK](docs/INDONESIA_SOCIAL_COMMERCE_DIRECT_APK_BLUEPRINT.md)
- [Kontrak route Worker terkini — 36 route source manifest](docs/licensing-api.md)
- [Proses Release dan Distribusi Direct APK Android](https://github.com/berkah-pos/btp/blob/main/docs/RELEASE_PROCESS.md)
- [Kajian Android Developer Verification Indonesia — Prompt 11](docs/ANDROID_DEVELOPER_VERIFICATION_POLICY_2026-12-24.md)
- Kanal social-commerce digunakan untuk promosi, kontak, dan koordinasi; checkout/order resmi dan sumber binary kanonis tetap website/domain HTTPS perusahaan.
- Model komersial owner-confirmed: BERKAH POS COMPLETE berbayar, prepaid, tanpa perpanjangan otomatis. Trial tujuh hari hanya evaluasi sementara setelah email verification dan explicit confirmation; tidak ada tier Basic permanen gratis.

## Kualitas dan batasan konten
- Tidak ada email, nomor telepon, alamat kantor, harga, statistik, atau tautan unduhan yang dikarang.
- Visual dashboard pada beranda adalah ilustrasi konsep, bukan tangkapan layar aplikasi produksi.
- Website membedakan fitur yang telah merged ke Android `main` dari fitur yang masih dalam review atau pengembangan.
- Kebijakan Privasi menjelaskan penyimpanan POS lokal, analitik deskriptif dan prediktif di perangkat, penyerahan konten melalui Sharesheet yang dimulai pengguna, retensi PDF sementara, serta backup baru terenkripsi dan kompatibilitas restore JSON legacy yang tetap plaintext.
- Penerimaan website menggunakan Node built-in tests serta pemeriksaan hasil build statis. Tidak ada browser automation; pengujian ini tidak mengklaim validasi rendering visual atau sertifikasi aksesibilitas manual.
- Tautan unduhan pelanggan hanya boleh diarahkan ke APK Production Signed pada HTTPS perusahaan setelah source SHA/versionCode disetujui, APK final dan signer/checksum diverifikasi, URL kanonis tersedia, serta `/version.json` dan `/api/version` mengembalikan manifest byte-identik. Tidak ada tautan Google Play atau file APK sebagai lampiran social-commerce.
- Fitur sinkronisasi POS, akun pelanggan umum, pemrosesan transaksi POS di server, atau layanan AI eksternal belum tersedia; perubahan yang mengirim data POS memerlukan peninjauan arsitektur, keamanan, dan kebijakan privasi tersendiri.

## Keamanan repository publik

Jangan commit API key, access token, private key, credential, data pelanggan, konfigurasi produksi, dump database, atau dokumen internal. Jangan menyimpan data usaha nyata di issue, log, atau commit publik.

## Halaman AI Insight website

Website menyediakan halaman khusus `/ai-insight/` sebagai pusat penjelasan kemampuan analitik BERKAH POS:
- Level 1 / Descriptive Intelligence: Sales Growth Candle dan Insight Penjualan.
- Level 2 / Predictive Intelligence: forecast omzet tujuh hari, sales velocity/cakupan stok bersyarat, dan kandidat anomali statistik.
- Halaman harus menjelaskan batas metodologi, kebutuhan data minimum, pemrosesan on-device, dan status distribusi aplikasi secara transparan.
- Istilah AI Insight adalah nama pengalaman analitik produk; implementasi yang menjadi sumber kebenaran memakai aturan deterministik dan metode statistik Kotlin lokal, bukan LLM atau model ML terlatih.


**Owner Account Recovery V1:** source/UI/API/tests are merged by [PR #241](https://github.com/berkah-pos/Berkahtigaputeri/pull/241), merge commit [`1e01f9b`](https://github.com/berkah-pos/Berkahtigaputeri/commit/1e01f9bcc44686f00f0a017606828a6feb8d310c). Post-merge Website CI, Cloudflare Pages and Cloudflare Workers Builds checks passed. Migrations 0006/0007 remain staged; active Worker Version/traffic mapping and live owner acceptance are not verified. No live Admin reset, real email, or D1 migration was performed.
