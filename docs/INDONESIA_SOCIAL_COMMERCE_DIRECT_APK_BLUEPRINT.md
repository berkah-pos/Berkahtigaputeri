# Blueprint Penjualan Social-Commerce Indonesia dan Distribusi Direct APK — BERKAH POS

**Versi dokumen:** 1.1  
**Review awal:** 24 Desember 2026 (Asia/Jakarta)  
**Addendum current-main:** 26 Desember 2026 (Asia/Jakarta)  
**Gate:** PROMPT-10-SOCIAL-COMMERCE-DIRECT-APK  
**Klasifikasi:** Blueprint internal; bukan bukti kanal jual aktif, transaksi, lisensi pelanggan, atau rilis APK.  
**Repositori:** `berkah-pos/Berkahtigaputeri`  
**Source snapshot awal (24 Desember; historis):** Website/Worker `b3464ff678021300ca4a17f4b104985d31d40c64`; Android `a2db57fbd80d4fc6ddf74f2e1a2d8a0c526694c8`. Baseline current-main terbaru ada pada Section 12.

## 1. Keputusan bisnis yang menjadi dasar

Keputusan owner yang dikonfirmasi pada 24 Desember 2026:

- **BERKAH POS adalah produk berbayar.** Tidak ada tier Basic permanen gratis dan tidak ada tier gratis yang tetap dapat mencatat transaksi.
- Produk yang dijual pada source saat ini adalah **BERKAH POS COMPLETE**, plan `COMPLETE`, modules `COMPLETE`.
- Trial tujuh hari yang tersedia adalah evaluasi sementara, bukan produk gratis atau hak penggunaan permanen. Aktivasi trial memerlukan permintaan, verifikasi email, dan konfirmasi eksplisit; membuka tautan verifikasi saja tidak memulai trial.
- Pembelian lisensi dibayar di muka (prepaid), dilakukan atas keputusan pelanggan, dan tidak memiliki debit atau perpanjangan otomatis.
- Harga dan durasi final dibaca server dari konfigurasi lisensi saat order dibuat dan disimpan sebagai snapshot order. Nilai default atau fallback bukan bukti harga aktif Production.
- Penjualan dan promosi online dilakukan melalui kanal social-commerce Indonesia yang dipilih/diotorisasi perusahaan. **Social-commerce adalah jalur penemuan, komunikasi, dan koordinasi order, bukan sumber APK kanonis.**
- Produk tidak dijual atau didistribusikan melalui Google Play. Google Play Console, Play Billing, listing, dan proses submission bukan bagian dari model ini. Android Developer Verification tetap merupakan kajian kebijakan terpisah pada Prompt 11; blueprint ini tidak menyatakan akun/verifikasi apa pun sudah diselesaikan.

Tidak ada bagian blueprint ini yang mengubah harga, trial, entitlement, aturan refund, Worker/D1, atau perilaku Production.

## 2. Bukti implementasi saat ini

### 2.1 Website dan Worker

Source yang diperiksa:

- Website `src/pages/harga.astro`: menampilkan informasi trial dan opsi prepaid berdasarkan konfigurasi publik `GET /api/config`. Jika konfigurasi tidak dapat dimuat/tervalidasi, angka fallback ditandai sebagai perkiraan dan bukan penawaran final.
- Website `src/pages/beli.astro`: meminta email, HWID perangkat, pilihan term, dan persetujuan Terms/Privacy. Form tidak mengirim nominal harga. Ia mengirim order ke server dengan idempotency key.
- Worker `POST /api/order`: menerima hanya email, HWID, dan term `MONTHLY` atau `ANNUAL`, menolak nominal harga dari browser, memvalidasi konfigurasi server, dan membentuk order dengan snapshot harga/durasi. Permintaan berulang dengan idempotency key yang sama dicegah dari pembuatan order ganda atau konflik payload.
- Worker membuat alur checkout Midtrans Snap melalui source `worker/src/payments.ts`. Source code mendukung alur ini, tetapi peninjauan source tidak membuktikan kredensial Production, readiness merchant, atau keberhasilan transaksi nyata.
- Worker `POST /api/midtrans-webhook` memvalidasi tanda tangan dan identitas transaksi, menormalisasi event, lalu menyimpan event yang terverifikasi secara durable sebelum acknowledgement. Worker memproses event melalui retry queue, memeriksa status provider dan konsistensi order/nominal/mata uang/merchant, lalu memisahkan state yang perlu pemeriksaan manual.
- Redirect kembali dari halaman pembayaran **bukan** bukti pembayaran. Status `PAID` hanya boleh ditampilkan setelah server mengonfirmasi status dari alur provider yang berwenang.
- Worker `POST /api/order/status` memerlukan order ID dan receipt token melalui header `X-Receipt-Token`; token berumur terbatas (24 jam) dan pada website disimpan pada session storage browser yang membuat order. Receipt token tidak boleh disalin ke chat publik atau dimasukkan ke URL.
- Setelah status pembayaran tervalidasi, source membuat lisensi bertanda tangan untuk entitlement yang sesuai, menyimpan catatan komersial/lisensi, dan memasukkan email delivery ke outbox. Status email dapat berupa pending/failed/sent; status `PAID` tidak boleh dipresentasikan sebagai bukti email sudah diterima pelanggan.
- Halaman status order dapat menampilkan status email, masa aktif, serta aksi salin/unduh file `.btplic` apabila payment state, status lisensi, dan kondisi provider memungkinkan.

### 2.2 Trial dan aktivasi

- Website `POST /api/license/trial-request` membuat permintaan `PENDING_VERIFICATION`; ini belum memberikan entitlement.
- Email verifikasi membawa langkah konfirmasi. Hanya konfirmasi eksplisit melalui `POST /api/license/verify/confirm` yang mengonsumsi token, memeriksa eligibility/one-time HWID claim, dan menerbitkan lisensi trial bertanda tangan.
- Trial terikat pada HWID dan hanya boleh diberikan satu kali menurut aturan source saat ini.
- Aktivasi, pemeriksaan status, pengiriman ulang, konfigurasi/waktu tepercaya, dan pembaruan membutuhkan internet pada langkah terkait. Setelah entitlement dan waktu tepercaya siap, data POS dan analitik harian tetap lokal pada perangkat.

### 2.3 Distribusi APK dan Android

- Customer artifact yang direncanakan adalah **Production Signed APK**, bukan AAB.
- Website `/harga/#download-aplikasi` hanya menampilkan tombol/QR unduh jika `/version.json` dan `/api/version` berhasil diperiksa, mengembalikan manifest yang byte-identik, dan field manifest Production valid.
- Manifest lima field yang digunakan saat ini adalah `versionCode`, `versionName`, `apkUrl`, `sha256`, dan `releaseNotes`. APK URL wajib HTTPS pada host perusahaan. Android updater menolak redirect ke host lain dan memverifikasi checksum, Application ID, versi, serta kesinambungan sertifikat sebelum membuka installer Android untuk konfirmasi pengguna.
- Informasi tambahan untuk halaman rilis pelanggan—ukuran file, package ID, fingerprint sertifikat publik yang boleh diumumkan, tanggal rilis, minimum Android, dan panduan instalasi—harus diambil dari artefak final dan catatan release yang telah disetujui. Jangan mengarang nilai atau menganggap semua informasi tersebut sudah berada di manifest lima field.
- `release/version-ledger.properties` saat source ini ditinjau menyatakan `distribution_history_confirmed=false`, `first_release_confirmed=false`, dan `next_approved_version_code` kosong. Karena itu belum ada bukti first release, versionCode berikutnya yang disetujui, SHA-256 APK pelanggan, atau URL unduhan kanonis yang dapat dinyatakan tersedia.
- Google Play bukan jalur distribusi. Android Developer Verification, jika relevan terhadap pola distribusi langsung dan kebijakan terkini, tetap gate terpisah Prompt 11. Jangan membuat akun, membayar biaya, mengirim identitas, atau melewati kontrol verifikasi pada pekerjaan blueprint ini.

## 3. Customer journey yang disarankan

| Tahap | Kanal/tindakan pelanggan | Jalur sistem yang didukung source | Bukti/keluaran yang boleh diklaim |
|---|---|---|---|
| 1. Penemuan | Melihat konten pada kanal social-commerce resmi perusahaan | Postingan/tautan mengarahkan ke domain resmi | Informasi produk dan tautan resmi; bukan APK yang dikirim sebagai lampiran |
| 2. Tanya-jawab | Menghubungi akun/kanal perusahaan yang telah ditetapkan | Operator menjawab berdasarkan website, Terms, Privacy, dan panduan resmi | Jawaban berdasarkan source; tidak menjanjikan fitur, harga, atau diskon yang tidak disetujui |
| 3. Evaluasi produk | Membuka `/berkah-pos/`, `/harga/`, video/demo yang benar-benar tersedia | Website menyediakan info fitur, batas offline, harga konfigurasi, dan kebijakan | Harga final harus berasal dari server; angka fallback diberi label perkiraan |
| 4. Unduh aplikasi | Membuka `/harga/#download-aplikasi` melalui HTTPS | Website memeriksa kesamaan manifest `/version.json` dan `/api/version` | Download hanya jika manifest valid dan menunjuk Production Signed APK yang sama; jika tidak, tautan tidak tersedia |
| 5. Pemasangan | Memasang APK melalui file manager/installer Android | Installer dan kontrol keamanan Android menampilkan konfirmasi | Pengguna mengikuti prompt Android. Jangan menyuruh menonaktifkan Play Protect, mengabaikan peringatan, atau menghindari verifikasi |
| 6. Identitas perangkat | Membuka menu Lisensi & Aktivasi lalu menyalin HWID | App menyediakan HWID untuk alur lisensi | HWID adalah data identifikasi perangkat yang harus diberikan hanya pada form/kanal resmi |
| 7. Trial (opsional) | Memilih trial pada halaman `/beli/` dan memverifikasi email | `POST /api/license/trial-request` → email → konfirmasi eksplisit → lisensi trial bertanda tangan | Trial hanya aktif sesudah konfirmasi berhasil; satu kali per HWID; durasi mengikuti konfigurasi layanan yang ditampilkan |
| 8. Pembelian | Memilih bulanan atau tahunan, mengisi email/HWID, dan menyetujui Terms/Privacy pada `/beli/` | `POST /api/order` membuat order dengan server-derived price/term snapshot dan idempotency control | Order ID, status checkout, dan receipt token sesi; belum berarti pembayaran terkonfirmasi |
| 9. Pembayaran | Menyelesaikan checkout pada provider yang dipanggil alur website, bila tersedia | Midtrans Snap menurut implementasi saat ini; webhook terverifikasi disimpan dan diproses oleh Worker | Status pembayaran dari server, bukan bukti screenshot transfer atau redirect browser |
| 10. Lisensi dan bukti order | Memeriksa status melalui halaman order/receipt pada sesi yang membuat order dan memeriksa email | `POST /api/order/status` dengan `X-Receipt-Token`; Worker menampilkan status order, lisensi jika memenuhi syarat, dan email outbox status | Lisensi `.btplic` dapat disalin/diunduh jika status benar-benar mengizinkan; email delivery tetap status tersendiri |
| 11. Onboarding | Mengimpor lisensi di aplikasi dan mempelajari penggunaan | Verifikasi tanda tangan/HWID/lisensi di perangkat; data POS tetap lokal | Panduan aktivasi, operasi offline, backup/restore, dan batas fitur sesuai build Production |
| 12. Dukungan/perpanjangan | Menghubungi kanal resmi bila ada masalah; membeli masa aktif lagi bila menghendaki | Pemeriksaan status lisensi, alur prepaid customer-initiated, dan Terms | Tidak ada debit/perpanjangan otomatis; permintaan refund mengikuti syarat tertulis dan pemeriksaan pengelola |

**Pemisahan penting:** pelanggan boleh datang dari social-commerce, tetapi form order, harga final, status pembayaran, receipt token, file lisensi, dan download APK harus mengarah ke website/Worker atau URL HTTPS resmi yang ditetapkan perusahaan. Jangan membuat proses manual lewat chat yang melewati validasi order, idempotency, provider callback, atau license issuance.

## 4. Harga, pembayaran, receipt, invoice, refund, dan komisi

### Harga dan order

- Penawaran saat ini hanya `BERKAH POS COMPLETE / COMPLETE`.
- Website menampilkan harga/durasi dari konfigurasi layanan. Worker menyimpan snapshot harga, term days, grace, dan refund-window pada saat order dibuat sehingga perubahan konfigurasi di kemudian hari tidak mengubah order yang sudah ada.
- Nilai default di source Worker adalah fallback untuk konfigurasi yang belum dapat dimuat; bukan bukti harga aktif Production. Gunakan harga server yang diperlihatkan pada halaman/checkout resmi.
- Form order tidak menerima amount dari browser. Jangan menerima nominal harga yang diketik atau diubah melalui DM/chat sebagai sumber harga final.

### Pembayaran dan status

- Source implementasi menggunakan Midtrans Snap untuk checkout. Ketersediaan kredensial Production, status merchant, dan penerimaan transaksi nyata tidak dibuktikan oleh review source ini.
- Webhook signature, merchant, currency IDR, gross amount, transaction identity, dan status provider diperiksa sebelum event diproses. Event yang valid disimpan durable dan dapat di-retry. Konflik/ketidaksesuaian dapat masuk `NEEDS_MANUAL_REVIEW`.
- Jangan mengaktifkan lisensi berdasarkan screenshot, bukti transfer yang dikirim melalui chat, redirect success, atau pesan pelanggan. Gunakan status order dari Worker dan bukti provider yang telah diverifikasi.
- Receipt status page bukan otomatis invoice pajak atau dokumen faktur resmi. Prosedur invoice/kwitansi pajak, nama badan usaha yang menerbitkan, format, nomor, pajak, dan arsip akuntansi belum dibuktikan oleh source yang ditinjau; perlu keputusan owner/finance dan review akuntan/pihak berwenang setempat sebelum dijanjikan kepada pelanggan.

### Refund, chargeback, dan keluhan

- Customer-facing Terms saat ini menyebut permintaan refund paling lambat tujuh hari sejak pembelian hanya apabila aplikasi tidak dapat berjalan pada perangkat pelanggan, disertai bukti relevan dan pemeriksaan pengelola. Refund tidak otomatis disetujui dan bukan refund umum karena berubah pikiran; hak konsumen yang wajib menurut hukum tetap berlaku.
- Alur source mengelola event refund/chargeback dan manual-review state pada data order. Tidak ditemukan jalur publik self-service yang otomatis menyetujui dan mengirim refund uang ke pelanggan. Jangan menjanjikan refund otomatis atau pencairan instan.
- Keluhan/permintaan refund harus melalui kanal kontak resmi yang diterbitkan perusahaan. Minta hanya informasi yang diperlukan menurut Terms: nomor pesanan (bila ada), email pembelian, versi app, model perangkat, versi Android, HWID V2, dan bukti yang relevan.
- Jangan meminta database POS, backup, password backup, seluruh transaksi, atau data pelanggan usaha untuk menyelesaikan masalah lisensi/pembayaran.

### Referral dan mitra

Dokumen strategi pemasaran internal 2026 memuat contoh komisi mitra dan bonus referral serta target funnel. Itu adalah **rencana internal**, bukan bukti bahwa program telah diimplementasikan atau besaran komisinya telah disetujui. Source Worker yang diperiksa tidak menunjukkan API/referral ledger yang dapat dianggap aktif untuk menghitung komisi mitra.

Sebelum mempublikasikan program mitra/referral, owner harus menyetujui tertulis: eligibility, atribusi pelanggan, kapan komisi menjadi payable (hanya setelah payment final), periode retur/chargeback, pembatalan/refund, batas bonus, pajak/administrasi, larangan self-referral, dan proses sengketa. Jangan mempublikasikan angka komisi dari PDF internal sebagai penawaran aktif.

## 5. Batas data, privasi, dan komunikasi

### Data yang berpindah

| Data | Ke mana | Alasan/batas |
|---|---|---|
| Email dan HWID V2 (hash) | Website dan Worker lisensi/order | Trial, verifikasi, status lisensi, pembelian dan penerbitan lisensi |
| Term dan price/term snapshot | Worker/D1 dan payment provider melalui checkout | Order prepaid dan rekonsiliasi pembayaran |
| Provider transaction/status, payment method, settlement/refund metadata | Worker/D1 | Verifikasi event, idempotency, audit, reversal/chargeback dan status order |
| Token verifikasi/receipt | Alur terbatas di website/email/session | Konfirmasi trial dan pemeriksaan order; tidak untuk dikirim di media sosial atau URL publik |
| POS products, stock, sales, transactions, cashier activity, reports, analytics and backups | Tetap di perangkat Android | Tidak disinkronkan atau diunggah ke Worker untuk penjualan/aktivasi lisensi |
| Materi chat/pertanyaan pelanggan | Kanal social-commerce dan akun yang dipilih pelanggan | Diproses mengikuti kebijakan platform dan tindakan pelanggan/operator; simpan seminimal mungkin |

### Aturan praktis social-commerce

- Gunakan akun perusahaan yang secara eksplisit ditetapkan owner; nama platform/handle yang aktif belum diverifikasi oleh blueprint ini.
- Berikan pemberitahuan yang jelas sebelum meminta email, HWID, atau bukti refund. Arahkan pengumpulan data lisensi/order ke domain resmi.
- Jangan meminta password, OTP, token receipt, token verifikasi, private key, file lisensi pelanggan, backup, atau database POS melalui DM.
- Jangan mengirim pesan pemasaran massal tanpa dasar/consent yang sesuai dengan fitur dan aturan platform. Hormati opt-out, blokir, dan permintaan berhenti.
- Jangan unggah kontak, daftar pelanggan, order export, tangkapan layar payment, token, atau data perangkat ke repository, Issue publik, atau log CI.
- Jangan menambahkan Firebase, pixel, remote AI, telemetry SDK, atau sinkronisasi data POS ke aplikasi sebagai bagian dari strategi penjualan ini.

### Batas privasi POS

Aplikasi beroperasi local-first setelah aktivasi dan trusted-time setup. Worker memproses metadata komersial/lisensi, bukan data operasional POS. Berbagi struk/PDF atau mengekspor backup ke provider eksternal hanya terjadi atas tindakan pengguna; penerima dapat menerapkan kebijakan sendiri.

## 6. Informasi rilis yang wajib ada di halaman HTTPS

Sebelum suatu APK diumumkan tersedia, perusahaan harus memegang release record yang disetujui dan menampilkan setidaknya:

| Item | Sumber/aturan |
|---|---|
| Nama produk dan channel distribusi | BERKAH POS COMPLETE; direct signed APK |
| Application ID | `id.co.berkahtigaputeri.btp` |
| Version name dan version code | Internal version ledger yang sudah disetujui; monotonic, tidak berasal dari CI run |
| Source SHA | Commit Android `main` yang benar-benar dibangun |
| Ukuran APK | Hasil file APK final yang di-host |
| APK SHA-256 | Hash dari byte APK final yang sama dengan file HTTPS |
| Signing identity | Fingerprint sertifikat yang disetujui untuk dipublikasikan; jangan bocorkan material private key |
| Release notes dan tanggal rilis | Catatan rilis yang disetujui |
| Minimum Android/API | Sesuai manifest/build final; nilai saat ini minSdk 24 adalah konfigurasi build, bukan sertifikasi setiap perangkat |
| URL unduh | Satu URL HTTPS perusahaan; tidak melalui lampiran social-commerce atau mirror personal |
| Update metadata | `/version.json` dan `/api/version` harus byte-identical dan menunjuk ke APK final yang sama |

**Keadaan saat review:** internal release ledger masih memiliki `distribution_history_confirmed=false`, `first_release_confirmed=false`, `next_approved_version_code` kosong, dan belum mencatat SHA-256/URL APK pelanggan. Karena itu link unduhan tetap harus tersembunyi sampai semua gate release disetujui. Blueprint ini tidak menghasilkan APK, mengisi version ledger, menghosting binary, atau mengubah Worker metadata.

### Prosedur aman instalasi dan update untuk pelanggan

1. Arahkan hanya ke website resmi melalui HTTPS.
2. Periksa nama aplikasi, version name/code, ukuran, tanggal rilis, SHA-256, dan release notes yang dipublikasikan perusahaan.
3. Pasang dengan mengikuti prompt Android. Jangan mematikan Play Protect, mengabaikan warning, atau menggunakan sumber tidak tepercaya.
4. Update hanya melalui pemeriksaan update yang dimulai pengguna di aplikasi atau halaman resmi; Android akan meminta konfirmasi installer.
5. Jika hash, package ID, versi, atau signer tidak cocok, hentikan pemasangan dan hubungi kanal resmi.
6. Jangan menginstal binary lama untuk “rollback” jika dapat menyebabkan downgrade aplikasi atau database. Pemulihan rilis dilakukan melalui perbaikan/forward release dengan versionCode yang lebih tinggi dan migrasi yang kompatibel, setelah persetujuan owner.

## 7. RACI minimum dan keputusan yang masih dibutuhkan

| Aktivitas | Accountable (A) | Responsible (R) | Consulted (C) | Evidence |
|---|---|---|---|---|
| Produk, harga, promo, refund, dan Terms | Owner perusahaan | Operator kanal resmi yang ditunjuk | Finance/legal/support | Keputusan tertulis dan halaman resmi |
| Postingan, pesan, DM, dan penanganan lead | Owner | Operator social-commerce yang ditunjuk | Support | Log agregat non-PII dan konten yang disetujui |
| Order, payment status, dan rekonsiliasi | Owner | Alur website/Worker yang ada; operator hanya membantu pelanggan mengikuti alur | Finance/support/provider | Order ID, status Worker, event provider terverifikasi |
| Trial, lisensi, resend, dan dukungan aktivasi | Owner | Alur Worker/email dan support resmi yang ditunjuk | Android maintainer | Status verifikasi, status lisensi, status outbox |
| APK build, signing, release approval, dan hosting | Owner/release approver | Maintainer/authorized release operator | Security/reviewer | Source SHA, ledger approval, APK SHA, signer, HTTPS URL |
| Privasi, incident response, dan complaint escalation | Owner | Support/security contact yang ditunjuk | Platform, counsel, provider | Incident/complaint log tanpa POS customer data |
| Invoice, pajak, komisi mitra dan aturan referral | Owner | Finance yang ditunjuk | Accountant/local counsel | Policy/invoice template dan approval |

Roles dalam tabel adalah **fungsi yang harus ditunjuk**, bukan klaim bahwa akun atau personel tertentu sudah aktif.

### Keputusan owner/penanggung jawab sebelum dipasarkan lebih luas

- Pilih dan catat platform serta handle resmi social-commerce yang benar-benar dikelola perusahaan, operatornya, jam layanan, dan proses eskalasi. Blueprint tidak membuat akun atau mengirim pesan.
- Tetapkan apakah transaksi harus selalu diselesaikan di website `/beli/` dengan checkout provider yang aktif; jangan menambahkan transfer manual atau social checkout tanpa desain rekonsiliasi dan approval terpisah.
- Tetapkan penerbitan invoice/kwitansi dan rekonsiliasi akuntansi bersama finance/accountant.
- Putuskan tertulis apakah program referral/mitra benar-benar akan diluncurkan; jangan menggunakan komisi/bonus dari dokumen internal sebagai janji.
- Tentukan support owner, waktu respons yang mampu dipenuhi, dan incident contact untuk tautan APK yang salah/terkompromi.
- Selesaikan release ledger, customer APK, HTTPS hosting, dan Prompt 11 Android Developer Verification sebelum mengumumkan unduhan massal.

Local counsel/akuntan perlu meninjau kewajiban perlindungan konsumen, refund/chargeback, faktur/pajak, privasi data dan komunikasi pemasaran, serta perjanjian mitra. Blueprint tidak menyatakan bahwa proses telah memperoleh penilaian kepatuhan hukum.

## 8. Ukuran funnel yang tidak mengambil data POS

Laporan pemasaran cukup memakai angka agregat dari kanal yang digunakan dan website:

- post/reach per kanal, click-through ke website, kunjungan halaman harga, pertanyaan berkualitas, dan sumber referral;
- trial request, trial email verified, trial issued, dan conversion ke paid order;
- paid order, status provider final, licence issued, email outbox outcome, renewal, refund/chargeback dan complaint;
- dukungan: jumlah permintaan, kategori, waktu penyelesaian yang benar-benar terukur;
- biaya kanal/komisi yang disetujui, biaya akuisisi aktual, dan penerimaan kas aktual.

Target funnel dalam PDF Marketing Strategy 2026 adalah hipotesis perencanaan, bukan angka aktual atau janji. Jangan menciptakan metrik in-app, mengunggah omzet/stock/transaction pelanggan, atau menganggap jumlah download/DM sama dengan transaksi berbayar.

## 9. Respons terhadap insiden APK atau distribusi

- Jika tautan salah, hash tidak cocok, atau ada indikasi APK palsu/terkompromi, operator menghentikan promosi tautan tersebut dan meneruskan insiden ke owner/release/security contact.
- Owner yang berwenang mengisolasi/menonaktifkan jalur unduhan atau metadata update melalui prosedur change-control yang disetujui. Jangan melakukan perubahan Worker/Cloudflare/D1/traffic sebagai tindakan otomatis dalam blueprint ini.
- Simpan bukti minimum (URL, waktu, versi yang terdampak, hash yang dilihat, pesan keluhan) tanpa membagikan token, private key, database, atau data POS pelanggan.
- Beri tahu pelanggan melalui kanal resmi yang disetujui. Jangan menyuruh memasang mirror atau menonaktifkan kontrol Android.
- Jika signing identity dicurigai bocor, hentikan distribusi dan eskalasi sebagai insiden kunci. Jangan membuat/merotasi key atau mengubah keystore tanpa approval terpisah; perubahan signer dapat memutus update kompatibel.
- Pemulihan versi dilakukan dengan forward-fix/versionCode yang meningkat dan migrasi aman. Jangan mendorong downgrade APK atau database.

## 10. Gap aktual, acceptance, dan dampak tindakan

| Gap | Acceptance criteria | Pemilik tindakan | Dampak |
|---|---|---|---|
| Daftar akun/handle social-commerce aktif tidak tercatat dalam source yang diperiksa | Owner menunjuk akun resmi, operator, jam layanan, dan jalur eskalasi | Owner | Tidak ada akun dibuat atau pesan dikirim oleh blueprint |
| Invoice/kwitansi dan prosedur pajak tidak dibuktikan oleh source | Finance/accountant menyetujui dokumen dan alur pencatatan | Owner/finance | Tidak mengklaim order-status page sebagai faktur pajak |
| Midtrans Production/merchant configuration perlu bukti otorisasi dan runtime terbaru | Gunakan evidence yang sudah ada atau owner/provider-authorized gate; redirect bukan bukti paid | Owner/provider | Tidak melakukan transaksi uji ulang |
| Komisi mitra/referral belum terbukti aktif/diotorisasi | Kebijakan atribusi, tarif, payable event, refund/chargeback dan pajak disetujui; implementasi diuji sebelum dijual | Owner | Tidak mempublikasikan angka komisi |
| First direct APK release, versionCode, APK hash dan canonical HTTPS URL belum disahkan di ledger | Owner mengonfirmasi riwayat, menyetujui versionCode/source SHA, signed APK, checksum, signer continuity, URL dan dua manifest yang identik | Owner/release approver | Tidak signing, hosting atau publikasi |
| Android Developer Verification | Kajian Prompt 11 memakai sumber resmi terbaru dan keputusan oleh pihak berwenang | Owner/policy reviewer | Tidak mendaftar/membayar atau bypass |
| Peran support, release dan incident belum dipetakan ke akun/personel terverifikasi | RACI diisi dengan penanggung jawab resmi dan escalation route | Owner | Tidak menganggap role telah aktif |

## 11. Batas tugas Prompt 10 dan keputusan

Blueprint ini adalah **dokumentasi saja**. Dalam pekerjaan ini tidak dilakukan:

- pembuatan akun social-commerce, WhatsApp Business, marketplace, atau akun perusahaan;
- pengiriman posting, DM, pesan massal, penawaran, atau komunikasi ke pelanggan/mitra;
- penerimaan/pemrosesan pembayaran nyata, checkout sandbox/Production, refund, atau email ke pelanggan;
- perubahan harga, term, referral/commission, entitlement, trial, atau Terms;
- perubahan D1/Worker secret/config, database, route, deployment, promotion, atau traffic;
- signing, build/publikasi APK pelanggan, hosting file, atau pengubahan release/version ledger;
- uji ulang backup/restore, RPO/RTO, keys, staging, pembayaran/email, atau perangkat fisik.

**Kesimpulan:** jalur source yang sudah ada mendukung penemuan melalui social-commerce, informasi dan order pada website, order prepaid server-priced, Midtrans Snap/webhook verification, signed licence, dan distribusi APK langsung melalui HTTPS ketika release metadata valid. Aktivasi akun/kanal media sosial, finance/invoice, partner commission, payment-provider runtime, signed APK pertama, release URL, serta Android Developer Verification tetap memerlukan penanggung jawab dan bukti yang terpisah. Tidak ada tugas operasional yang perlu diulang hanya untuk menyelesaikan blueprint.

## 12. Addendum current-main dan status operasional — 26 Desember 2026

Addendum ini menyegarkan bukti source/CI dan status owner yang dapat diverifikasi pada 26 Desember 2026. Sections 1–11 tetap dipertahankan sebagai blueprint dan analisis awal; tidak ada keputusan harga, refund, komisi, kebijakan trial, metode pembayaran, maupun distribusi yang diubah oleh addendum ini.

### 12.1 Baseline source dan CI

| Repositori / bukti | Current source / run | Hasil dan batas bukti |
|---|---|---|
| Website + Worker | `berkah-pos/Berkahtigaputeri` main [`39f3fc585950067f561a30603635d811f77b8796`](https://github.com/berkah-pos/Berkahtigaputeri/commit/39f3fc585950067f561a30603635d811f77b8796) | Website CI [run 51848985853](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51848985853) **SUCCESS**; Cloudflare Pages [check 160282566595](https://github.com/berkah-pos/Berkahtigaputeri/runs/160282566595) and Workers Build [check 160282435770](https://github.com/berkah-pos/Berkahtigaputeri/runs/160282435770) **SUCCESS**. Workers Build does not prove active version, Production promotion, traffic allocation, or live provider acceptance. |
| Android | `berkah-pos/btp` main [`d2a84b4dbf2f7a03c7ba5f3004c500add8844318`](https://github.com/berkah-pos/btp/commit/d2a84b4dbf2f7a03c7ba5f3004c500add8844318) | Android CI [run 51701682544](https://github.com/berkah-pos/btp/actions/runs/51701682544) **SUCCESS** for unit/lint/release-bundle quality and strict dependency verification. Signed customer release candidate was **SKIPPED**, not PASS. |
| Worker source contract | [Current route manifest](https://github.com/berkah-pos/Berkahtigaputeri/blob/39f3fc585950067f561a30603635d811f77b8796/worker/src/index.ts) and [route regression test](https://github.com/berkah-pos/Berkahtigaputeri/blob/39f3fc585950067f561a30603635d811f77b8796/worker/tests/index.test.mjs) | 33 unique method/path entries; `/version.json` is an alias for `/api/version`, not route 34. Eight policy lifecycle/feature-flag endpoints are source-present. Active D1 remains migrations 0001–0005 / 12 tables; migration 0006 remains staged, so source route presence is not remote TEST/Production schema acceptance. |

### 12.2 Distribusi, order dan pembayaran — source versus live operation

- Direct customer artifact remains **Production Signed APK** delivered from a company-controlled HTTPS URL. Social-commerce is for discovery, customer questions and coordination; it is not the canonical APK host, licence authority, or a substitute for the server-side order/receipt path.
- Website `/harga/#download-aplikasi` displays the download control only after `/version.json` and `/api/version` pass byte-parity and Production manifest validation. The five manifest values are `versionCode`, `versionName`, `apkUrl`, `sha256`, and `releaseNotes`; APK URL must use the company-approved HTTPS host.
- Android release ledger at current main still records `distribution_history_confirmed=false`, `first_release_confirmed=false`, and blank `next_approved_version_code`, `last_distributed_apk_sha256`, signer fingerprint and canonical download URL. No customer Production Signed APK / release URL / artifact hash is evidenced by this refresh. Therefore no public APK availability is claimed.
- Build configuration sets the stable Application ID `id.co.berkahtigaputeri.btp` and minimum API 24; this is a build configuration value, not a certification or guarantee for every Android device.
- Website pricing source has display defaults/fallbacks, but explicitly labels them estimated if server configuration cannot be loaded. The server-derived price and term snapshot at order creation remains authoritative; do not turn fallback figures into an unconditional live offer.
- The current website paid order path is `/beli/` → Worker `POST /api/order` → Midtrans Snap and verified provider status processing. No direct bank-transfer/QR/DM collection path is approved by this blueprint. Production merchant credentials, live settlement and provider delivery are not established by source/CI evidence.
- Customer checkout must not be declared PAID from a social-commerce conversation, screenshot, browser redirect, or chat evidence. The Worker order status/receipt path and provider-verified final status remain the system of record.

### 12.3 Customer-facing policy and support snapshot

- The website currently publishes trial, prepaid monthly/yearly offer descriptions and the conditional seven-day refund-request wording. Trial remains one-time per HWID after email verification and explicit confirmation; there is no automatic billing/renewal. Prices/durations can change only through approved server configuration; this blueprint does not edit them.
- Current Terms state refund requests may be considered within seven days only in the stated case where the application cannot run on the customer's device, subject to administrator review and relevant evidence. The statement does not remove mandatory consumer rights under applicable law. The source does not show a public self-service automatic refund payout; do not promise instant or unconditional refunds.
- `/dukungan/` publishes `admin@berkahtigaputeri.co.id` and `+6288298980621`. This verifies that contact details are present in website source, not that an operator is staffed, response hours are guaranteed, or a support SLA is approved. The named support owner, operating hours, response target and escalation coverage still need owner confirmation.
- Do not request POS database, full backup, customer sales history, merchant passwords, OTPs, receipt tokens, verification tokens, or signing material through social-commerce messages. Collect only the minimum information required by the published Terms and support procedure.

### 12.4 Owner decisions and open assumptions — unchanged

| Item | Current evidence | Required owner action before wider marketing/release |
|---|---|---|
| Social-commerce platform, official handles and operators | The owner-selected channel category is local Indonesian social-commerce; current source/blueprint does not establish a specific approved handle or staffed account. | Record the official platform(s), verified handle(s), account owner, authorized operator, service hours and escalation contact. Do not invent or create accounts in this task. |
| Support/RACI staffing | Website contact details and generic RACI roles exist; individual role assignments and service levels are not evidenced. | Appoint named/authorized support, finance, release and incident contacts; approve service coverage and response targets. |
| Invoice, tax and bookkeeping | Order-status/receipt flow exists; the blueprint/source does not establish a tax invoice policy or accountant-approved reconciliation procedure. | Owner/finance/accountant approves receipt versus tax invoice, issuer identity, numbering, tax treatment and retention before promising it to customers. |
| Referral/partner commission | Marketing target/commission examples remain internal plans; no active Worker referral ledger/API is evidenced by this source snapshot. | Do not advertise rates until eligibility, attribution, payable event, refund/chargeback clawback, tax and dispute policy are approved and implemented. |
| Midtrans Production readiness | Checkout and webhook source/tests exist; CI does not prove live merchant account, Production credential, successful live settlement or refund handling. | Use existing owner/provider evidence and separate authorized acceptance. Do not create a payment to generate evidence. |
| APK first release and hosting | Release ledger unconfirmed; no approved first distribution version, signed APK digest, signer continuity evidence or canonical company HTTPS object recorded. | Owner/release approver supplies historical release reference, approves monotonic versionCode/source SHA and separately authorizes signed build/hosting/publication. No Play Console requirement. |
| Android Developer Verification | Separate Prompt 11 policy review; no console identity/package registration operation is claimed. | Follow the owner-approved organization/full-distribution decision and current official policy. Account, identity and package registration remain a separate owner-controlled gate; no account/payment/identity action in this blueprint. |

### 12.5 Acceptance boundary and operational impact

- This addendum is source/documentation reconciliation only. It does not establish that an account, platform handle, operator, provider merchant, invoice process, referral program, customer APK, HTTPS file object, or live Production checkout is active.
- No social-commerce post/DM/customer contact, account creation, payment, refund, email, APK build/signing/publication/hosting, Worker deployment/promotion/traffic, Production/TEST D1 operation, backup/restore, RPO/RTO drill, key operation, staging operation, or physical-device action was performed.
- Existing `PASS` and `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY` states remain unchanged. Do not repeat owner-confirmed Production archive/restore, Time Travel/RPO/RTO, Ed25519 V2 or staging E2E.

**Kesimpulan:** Prompt 10's operating blueprint already covers the end-to-end customer journey, payment/receipt/refund boundaries, data minimization, RACI, funnel measurement, APK release checklist and incident response. This 26 December addendum refreshes the source baseline and separates verified website contact details/source code from actual owner approval and live operations. Overall Production remains **NO-GO / BLOCKED**.

---

## 13. CURRENT-SOURCE UPDATE — first APK history, Prompt 08 preflight and Android verification implications — 26 December 2026

This dated addendum preserves Sections 1–12 and their historical source snapshots.

### 13.1 Current source and first-release history

- Website/Worker `main`: [`d7fb371b2b9954669b6753dfcc22fdac7dd24bb3`](https://github.com/berkah-pos/Berkahtigaputeri/commit/d7fb371b2b9954669b6753dfcc22fdac7dd24bb3).
- Android `main`: [`437c9182bda75022e26724b91db32f9559761ead`](https://github.com/berkah-pos/btp/commit/437c9182bda75022e26724b91db32f9559761ead).
- Owner confirmed no previous Production/direct APK distribution: [Issue #134 comment #8090507235](https://github.com/berkah-pos/Berkahtigaputeri/issues/134#issuecomment-8090507235). Android PR [#178](https://github.com/berkah-pos/btp/pull/178) records first-release history as confirmed.
- All `last_distributed_*` and `next_approved_version_code` / approval-reference fields remain empty. First Production code is expected to be 1, but is not assigned or approved. CI validation code 1 is not a release allocation.
- Android CI [run 51937009172](https://github.com/berkah-pos/btp/actions/runs/51937009172) passed unit/lint/release-bundle and strict dependency verification. Signed APK candidate [job 160582877740](https://github.com/berkah-pos/btp/actions/runs/51937009172/job/160582877740) was SKIPPED, not PASS. No signed customer APK, signer fingerprint, APK hash or download URL is evidenced.

### 13.2 Customer payment and binary handoff

Social-commerce promotes the product, answers initial questions and coordinates customers. The official order flow stays on website `/beli/` and its server-side provider-verified order/receipt/licence path. A DM, screenshot, QR image, redirect or verbal statement is not proof of PAID. The customer binary is Production Signed APK served only from company HTTPS after the two manifest endpoints pass byte parity and the five-field contract validates. No APK object or live endpoint parity was established by this update.

A read-only GET attempt could not resolve the company domain from the current execution environment; it failed before receiving an HTTP response. This is a local network limitation, not proof of a Production outage. Do not advertise a customer download as live based on source alone.

Customers should stop and contact official support if Android presents a developer identity/security warning. Do not recommend disabling Play Protect, ADB or advanced-flow bypasses as the normal customer install procedure. POS business data remains on-device; do not request a POS DB/backup, sales history, customer list, password, OTP, receipt token or signing material through social messaging.

### 13.3 Android Developer Verification — current official-source scope

The official Help Center says the 30 September 2026 initial rollout includes Indonesia and begins by checking installations from participating app stores, then expands to additional stores. It also explains that the identity check is about the developer rather than app content/download source, and verified developers may distribute directly. Google says verification capability expands globally to all apps on certified Android devices in 2027. The official pages do not set one precise cutover date for every direct-company-website APK scenario in the initial regional phase; do not claim either an immediate categorical block for every website APK in Indonesia or a permanent sideload exemption.

For broad commercial distribution, Android Developer Console Full Distribution is the path intended for a wide audience, with a one-time USD 25 fee and no install cap. Organization accounts for businesses require D-U-N-S and identity/website verification; Google states the D-U-N-S number itself is free. Limited Distribution is free but intended for small trusted groups and capped at 50 authorized devices, so it is not the commercial-scale substitute.

Official sources:
- https://developer.android.com/developer-verification/guides
- https://support.google.com/android-developer-console/answer/16561738
- https://support.google.com/android-developer-console/answer/16640817
- https://support.google.com/android-developer-console/answer/16641046
- https://support.google.com/android-developer-console/answer/17131204

**Owner decision (24 December 2026):** PT BERKAH TIGA PUTERI has already approved Android Developer Console Organization / Full Distribution for broad commercial direct-APK distribution ([owner decision in Issue #134](https://github.com/berkah-pos/Berkahtigaputeri/issues/134#issuecomment-8034582174); [merged policy decision PR #163](https://github.com/berkah-pos/Berkahtigaputeri/pull/163)). This approval does not include Google Play or Google Play Console and does not mean onboarding is complete. Android Developer Console Organization account onboarding, organization identity/D-U-N-S and Google payments profile verification, and Application ID/public signing-certificate registration remain `NOT_STARTED`. These steps must be completed by an authorized adult company representative through Google's official process. No account, fee, identity document or package registration was performed by this documentation update.

### 13.4 Support and open commercial assignments

Published Terms remain prepaid/no-auto-renewal and conditional, administrator-reviewed refund requests; this does not mean instant or automatic refund payouts. Website support details exist in source, but staffed service hours, response SLA and escalation coverage are not evidenced. Official social-commerce handles/operators, invoice/tax/bookkeeping procedures, complaint/refund ownership and referral/commission terms remain owner or qualified-local-review assumptions. This blueprint does not claim legal/tax compliance.

**Distribution state:** no customer Production APK or verified HTTPS download is available in the evidence set. Social-commerce remains promotion/contact/coordination only. No application runtime, Worker/D1, payment/email, signing, publication or physical-device operation occurred in this documentation update.
