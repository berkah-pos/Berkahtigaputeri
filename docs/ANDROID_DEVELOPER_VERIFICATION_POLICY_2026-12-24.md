# Kajian Android Developer Verification untuk Distribusi Direct APK di Indonesia

**Versi dokumen:** 1.0  
**Tanggal bukti kebijakan:** 24 Desember 2026 (Asia/Jakarta)  
**Gate:** PROMPT-11-ANDROID-DEVELOPER-VERIFICATION-POLICY  
**Klasifikasi utama:** OWNER_POLICY_DECISION_REQUIRED  
**Temuan kanal saat ini:** NO_IMMEDIATE_DIRECT_SIDELOAD_ENFORCEMENT_FOUND  
**Jenis pekerjaan:** riset kebijakan resmi dan rekonsiliasi readiness; bukan pendaftaran atau tindakan identitas.

## 1. Ringkasan keputusan

BERKAH POS tidak memilih Google Play sebagai kanal publikasi. Rencana yang telah disetujui adalah promosi/penjualan melalui social-commerce Indonesia dan pengunduhan Production Signed APK dari website HTTPS yang dikelola perusahaan.

Dua produk Google harus dibedakan:

- **Google Play Console** mengelola publikasi di Google Play. Tidak diperlukan untuk jalur direct APK yang dipilih dan tetap berada di luar ruang lingkup proyek.
- **Android Developer Console** adalah produk terpisah bagi developer yang mendistribusikan aplikasi di luar Google Play. Konsol ini mengelola identitas developer dan registrasi nama paket Android. Kebijakan ini tidak mengubah keputusan tanpa Google Play/Play Console.

### Temuan untuk kanal yang benar-benar direncanakan

Alur yang dinilai adalah: tautan promosi di social-commerce → halaman perusahaan pada HTTPS → pelanggan mengunduh APK dari website perusahaan → Android memasang APK secara langsung. Tidak ada marketplace/aplikasi store yang menjadi perantara distribusi file.

FAQ resmi Google menyatakan bahwa fase awal 30 September 2026 hanya berlaku untuk toko aplikasi yang secara khusus berpartisipasi. Ketika pengguna melakukan sideload langsung dari website, kewajiban verifikasi baru tersebut belum diterapkan pada fase awal; Google tetap menyarankan developer menyiapkan verifikasi sebelum perluasan global pada 2027. FAQ yang ditinjau terakhir diperbarui 15 Juli 2026 untuk jawaban tersebut; halaman FAQ kini menunjukkan keseluruhan dokumen terakhir diperbarui 3 Desember 2026. Panduan utama Android Developer Verification diperbarui 30 November 2026.

Karena itu, pada tanggal bukti 24 Desember 2026, untuk kanal direct-download perusahaan yang dijelaskan di atas:

**NO_IMMEDIATE_DIRECT_SIDELOAD_ENFORCEMENT_FOUND** — tidak ditemukan kewajiban enforcement fase awal yang memblokir direct sideload dari website pada perangkat di Indonesia.

Temuan tersebut bukan jaminan bahwa direct APK akan tetap bebas dari persyaratan verifikasi pada 2027. Google menyatakan perluasan perlindungan secara global ke aplikasi pada perangkat Android bersertifikasi akan berlangsung pada 2027. Tanggal efektif global dan urutan rollout per negara belum diumumkan secara spesifik. Panduan utama yang diperbarui 30 November 2026 menyatakan verifikasi berlaku pada perangkat Android bersertifikasi terlepas dari sumber unduhan setelah cakupan diperluas.

### Status keputusan bisnis

**OWNER_POLICY_DECISION_REQUIRED.** Owner telah memilih tanpa Google Play dan tanpa kebutuhan Google Play Console. Bukti keputusan yang tersedia belum menyatakan secara eksplisit apakah perusahaan juga menolak produk yang berbeda, yaitu Android Developer Console. Keputusan itu tidak boleh diasumsikan oleh engineer atau agen.

Untuk distribusi komersial luas di masa depan, jalur yang didokumentasikan Google adalah akun Android Developer Console bertipe full distribution, verifikasi identitas organisasi, dan registrasi package name. Jika perusahaan menolak semua akun developer-console, risiko ketersediaan instalasi/update normal pada perluasan global 2027 harus diterima secara eksplisit oleh owner. Broad customer rollout sebaiknya ditahan sampai keputusan patuh tersebut dibuat oleh perwakilan perusahaan yang berwenang.

## 2. Lingkup enforcement yang diumumkan Google

### Fase awal 30 September 2026

Google menyatakan bahwa fase awal dimulai di Brasil, Indonesia, Singapura, dan Thailand. Enforcement awal ditujukan pada instalasi aplikasi dari toko yang berpartisipasi di perangkat Android bersertifikasi. Daftar yang dipublikasikan meliputi:

- Google Play;
- HONOR App Market;
- OPPO App Market;
- Samsung Galaxy Store;
- Transsion Palm Store;
- vivo V-Appstore; dan
- Xiaomi GetApps.

FAQ menyebut persyaratan September 2026 tidak berlaku pada fase awal apabila developer menggunakan toko yang tidak tercantum atau pengguna melakukan sideload aplikasi secara langsung. Dengan demikian, tautan di social-commerce yang hanya mengarahkan pelanggan ke download website perusahaan tidak sama dengan distribusi lewat salah satu toko di atas.

Jika aplikasi yang sama kemudian didistribusikan melalui salah satu toko yang berpartisipasi, scope penilaiannya berubah. Package yang tidak terdaftar oleh developer terverifikasi dapat menjadi tidak tersedia untuk instalasi baru pada perangkat bersertifikasi di wilayah yang tercakup.

FAQ Google yang diperbarui 10 November 2026 menyatakan enforcement verifikasi berlaku pada perangkat Android bersertifikasi yang menjalankan Android 8 (API level 26) atau lebih baru. Source Android BERKAH POS memakai minSdk 24 (Android 7.0), sehingga minimum Android aplikasi tidak sama dengan cakupan enforcement verifikasi. Perangkat API 24–25 berada di bawah ambang yang disebut FAQ saat ini. Cakupan aktual tetap bergantung pada sertifikasi perangkat dan rollout platform.

### Pengalaman pengguna saat ini

Untuk unduhan APK langsung dari website, tidak ditemukan enforcement developer-verification baru pada fase awal. Namun mekanisme instalasi aplikasi dari sumber selain toko tepercaya tetap merupakan kontrol Android tersendiri. Dokumentasi distribusi alternatif Android menyatakan pengguna perlu memberi persetujuan instalasi aplikasi dari sumber tersebut. Persetujuan itu bukan registrasi developer, bukan pengganti verifikasi developer, dan tidak boleh disamakan dengan bukti bahwa APK telah diverifikasi oleh Google.

Jika aplikasi didistribusikan melalui participating app store pada fase awal dan developer/package belum memenuhi registrasi, Google menyatakan aplikasi dapat tidak tersedia untuk instalasi baru pada perangkat bersertifikasi di wilayah yang dikenai aturan. Kondisi tersebut berbeda dari direct sideload yang sedang direncanakan.

## 3. Perubahan yang diumumkan untuk 2027

Google menyatakan akan memperluas perlindungan verifikasi secara global untuk semua aplikasi pada perangkat Android bersertifikasi selama 2027. Panduan utama menyebut cakupan perangkat bersertifikasi berlaku tanpa bergantung pada sumber unduhan. FAQ menyarankan developer yang mendistribusikan melalui sideload langsung menyelesaikan persiapan sebelum global rollout dimulai; tanggal global spesifik belum diumumkan.

Implikasi bagi BERKAH POS:

1. Kanal direct-download website dapat digunakan tanpa enforcement fase awal pada tanggal laporan ini, tetapi tidak boleh dianggap sebagai pengecualian permanen.
2. Jika perluasan global mencakup sideload langsung sebagaimana diumumkan, package yang tidak terdaftar berisiko kehilangan jalur instalasi/update standar pada perangkat bersertifikasi.
3. Google menyatakan aplikasi dari developer yang belum menyelesaikan verifikasi/registrasi dapat menjadi tidak tersedia untuk instalasi baru pada perangkat bersertifikasi yang tercakup. FAQ juga menyatakan update aplikasi yang tidak terdaftar dapat gagal ketika jalur instalasi normal mensyaratkan verifikasi.
4. Pengalaman instalasi dengan developer terverifikasi dirancang tetap seperti pengalaman saat ini. Ini menjadi alasan teknis dan komersial untuk menilai full distribution sebelum perluasan global.
5. Tanggal pelaksanaan, urutan rollout per negara, dan cakupan rinci enforcement untuk sideload langsung pada 2027 belum ditetapkan secara presisi oleh sumber yang ditinjau. Jangan menulis tanggal final yang belum diumumkan.

Jangan menjadikan jalur instalasi pengecualian untuk pengguna berpengalaman atau alur pengembangan sebagai strategi customer distribution. Jangan menyuruh pelanggan melewati kontrol keamanan, menggunakan alat pengembangan, atau mengabaikan peringatan. Tidak ada instruksi bypass yang diperlukan untuk rencana bisnis ini.

## 4. Pilihan akun dan biaya

### Android Developer Console — full distribution

Google secara eksplisit mengarahkan organisasi/profesional yang mendistribusikan ke audiens luas ke full distribution. Informasi resmi yang ditinjau menyebut biaya registrasi satu kali sebesar USD 25 dan kemampuan distribusi penuh tanpa batas jumlah instalasi. Ini adalah biaya Android Developer Console, bukan Google Play Console fee dan bukan biaya untuk menerbitkan aplikasi di Play Store.

Akun ini merupakan jalur yang paling sesuai untuk distribusi direct APK komersial yang luas bila perusahaan menerima proses verifikasi Android. Developer terverifikasi tetap dapat mendistribusikan aplikasi langsung kepada pengguna maupun melalui kanal toko pilihan; tidak ada keharusan berpindah ke Google Play.

### Android Developer Console — limited distribution

Google menggambarkan limited distribution untuk siswa, penghobi, pembelajaran, dan kelompok koneksi tepercaya yang tertutup. Akun tersebut tidak berbiaya, tetapi bukan model distribusi komersial publik.

Panduan Android Developers dan halaman bantuan Console yang ditinjau saat ini menyebut limited distribution tanpa biaya hingga 50 perangkat tertentu/tepercaya. Jenis ini ditujukan untuk siswa, penghobi, pengujian, penggunaan pribadi, dan kelompok tertutup; bukan model distribusi komersial publik dan bukan pengganti full distribution untuk organisasi yang menjual aplikasi secara luas.

Jangan gunakan limited distribution sebagai workaround untuk BERKAH POS, dan jangan memecah basis pelanggan massal menjadi kelompok kecil untuk menghindari persyaratan verifikasi.

### Jenis akun organisasi

Untuk kegiatan bisnis perusahaan, jenis akun yang sesuai menurut panduan Google adalah **Organization**, bukan Personal. Persyaratan yang diterbitkan mencakup:

- D-U-N-S number untuk organisasi;
- nama dan alamat organisasi yang konsisten dengan Google payments profile;
- website organisasi;
- dokumen resmi organisasi;
- identitas pemerintah dari orang yang berwenang mewakili organisasi;
- contact name, email dan nomor telepon yang dapat diverifikasi, serta informasi organisasi lainnya.

Google menyatakan website organisasi perlu diverifikasi menggunakan Google Search Console pada panduan full distribution. Persyaratan dokumen organisasi bersifat spesifik negara; contoh dokumen yang ditampilkan untuk negara lain tidak boleh dianggap sebagai daftar dokumen final untuk Indonesia. Nama pada dokumen pendaftaran harus cocok dengan profil resmi D-U-N-S. Google juga menyatakan D-U-N-S dapat diminta tanpa biaya langsung dari Dun & Bradstreet.

Identitas, pembayaran, Google payments profile, dan dokumen korporasi adalah keputusan legal perusahaan. Jika kelak dipilih, tanggung jawab harus berada pada perwakilan perusahaan dewasa yang sah dan berwenang. Jangan memakai identitas pribadi anggota tim yang tidak berwenang atau mengirim dokumen melalui issue, PR, chat publik, atau repository.

## 5. Package name, signing certificate, dan update compatibility

### Identitas BERKAH POS yang diperiksa

Cross-check pada Android repository saat laporan ini dibuat:

| Elemen | Nilai source |
|---|---|
| Application ID / package name | id.co.berkahtigaputeri.btp |
| Kotlin namespace | id.berkahtigaputeri.basicpos |
| Model distribusi | direct_signed_apk |

Gradle menetapkan Application ID perusahaan dan menolak nilai alternatif yang berbeda dari ID permanen tersebut. Release version ledger menyimpan Application ID dan model direct APK.

### Hubungan dengan registrasi developer

Android Developer Console menghubungkan nama paket dengan identitas developer yang telah diverifikasi dan signing key publik yang digunakan aplikasi.

Google menjelaskan:
- Untuk nama paket baru yang belum pernah terpasang, registrasi memerlukan public key certificate dari pasangan kunci signing aplikasi.
- Untuk nama paket yang sudah memiliki install, developer perlu membuktikan kepemilikan signing key yang dikenal. Kelayakan kunci bergantung pada data nama paket/install yang tersedia di sistem Google.
- Jika paket memiliki beberapa kunci atau dipakai oleh beberapa developer, proses pemilihan key dapat bergantung pada aturan kelayakan dan prioritas yang dipublikasikan Google.

Registrasi nama paket tidak sama dengan mengganti Application ID atau membuat signing key baru. Pendaftaran menghubungkan package yang sudah dipilih dengan developer dan kunci yang benar.

### Hubungan dengan update APK

Identitas package dan signing certificate tetap merupakan persyaratan update Android, terlepas dari kewajiban verifikasi developer:

- APK update harus memakai Application ID yang sama dengan aplikasi terpasang.
- Sertifikat penandatangan harus cocok dengan aplikasi yang terpasang atau memenuhi mekanisme proof-of-rotation yang sah.
- Version code update harus memenuhi aturan update Android; BERKAH POS menggunakan release ledger internal yang monotonik dan updater source menawarkan update hanya bila versi manifest lebih baru.
- Jika Application ID atau signer tidak cocok, Android tidak memperlakukannya sebagai update yang kompatibel atas aplikasi yang sama.

Source Android BERKAH POS memiliki pemeriksaan yang sesuai dengan prinsip tersebut: updater memvalidasi Application ID yang diharapkan, package name APK yang diunduh, version code/name, checksum SHA-256, kondisi non-debuggable, dan kesamaan sertifikat signer antara aplikasi terpasang dan APK yang diunduh. Pemeriksaan ini tidak membuktikan bahwa identitas developer sudah terdaftar di Android Developer Console; itu gate kebijakan terpisah.

### Status release ledger saat review

Release ledger Android saat ini masih mencatat:
- distribution_history_confirmed=false;
- first_release_confirmed=false;
- next_approved_version_code kosong;
- belum ada source release record yang memverifikasi APK pelanggan, SHA-256 final, signer certificate fingerprint, dan URL download kanonis.

Karena release history belum dikonfirmasi, laporan ini tidak mengasumsikan apakah Google akan mengklasifikasikan nama paket tersebut sebagai package baru atau package existing. Klasifikasi itu harus ditentukan pada proses resmi oleh perwakilan perusahaan jika owner kelak menyetujui registrasi. Tidak ada key, certificate fingerprint privat, atau signing material yang dibaca atau diungkapkan dalam kajian ini.

## 6. Keputusan yang diperlukan dan rekomendasi

### Keputusan owner

Tentukan secara tertulis apakah preferensi “tanpa Google Console” berarti:
- hanya tidak menggunakan Google Play Console/Play Store; atau
- juga menolak Android Developer Console full distribution.

Dua keputusan tersebut memiliki dampak berbeda. Tidak ada alasan teknis untuk membuka Play Store hanya demi Android Developer Verification: Android Developer Console adalah jalur terpisah bagi distribusi non-Play.

### Jika owner menerima registrasi yang compliant

Perwakilan perusahaan yang berwenang dapat menilai full-distribution Organization account, kesiapan data legal perusahaan, D-U-N-S, website, official documents, dan biaya satu kali. Setelah itu, package name dan public signing certificate yang sudah dipilih dapat dinilai/diurus melalui proses registrasi resmi. Keputusan ini harus dipisahkan dari signing dispatch, APK publication, dan perubahan Production yang masing-masing memerlukan approval tersendiri.

### Jika owner menolak semua akun Google developer-console

Direct sideload tidak menemukan enforcement baru pada fase awal Indonesia per 24 Desember 2026, sehingga keputusan tersebut tidak menghentikan development atau CI saat ini. Namun untuk penjualan massal jangka panjang, terdapat risiko bahwa setelah global rollout 2027 menjangkau direct sideload, pelanggan pada perangkat bersertifikasi akan mengalami friction atau tidak dapat melakukan instalasi/update normal pada package yang tidak terdaftar.

Jika perusahaan menolak semua jalur registrasi, rekomendasi readiness adalah **menahan broad customer rollout** sampai ada keputusan compliant yang disetujui perwakilan perusahaan dewasa yang berwenang. Jangan mengganti keputusan tersebut dengan akun limited distribution, akun pribadi yang tidak mewakili PT, atau alur instalasi khusus pelanggan.

### Yang dapat dilanjutkan tanpa keputusan akun

- Source development, unit tests, lint, build/CI non-release, dokumentasi, dan analisis package/signing.
- Penyusunan bukti release ledger dari bukti yang sudah ada, tanpa menebak riwayat atau versionCode.
- Penyiapan materi pelanggan yang menjelaskan bahwa distribusi langsung melalui HTTPS memerlukan persetujuan instalasi Android normal dan tidak boleh mengabaikan kontrol keamanan.

Jangan melakukan signing, package registration, upload verification APK, customer APK publication, atau update Production release metadata sebelum ada approval spesifik untuk tindakan tersebut.

## 7. Status Prompt 11 dan tindakan yang tidak dilakukan

**Klasifikasi Prompt 11: OWNER_POLICY_DECISION_REQUIRED.**

Alasan:
- Kanal yang dipilih saat ini adalah direct website sideload, bukan participating app store.
- FAQ resmi menyatakan direct sideload belum masuk enforcement fase awal 30 September 2026.
- Global expansion diumumkan untuk 2027, tetapi tanggal dan enforcement detail sideload belum ditentukan.
- Full-distribution Android Developer Console adalah jalur Google yang didokumentasikan untuk developer organisasi/profesional dengan audiens luas.
- Owner belum memberikan keputusan eksplisit bahwa Android Developer Console berbeda ini diterima atau ditolak.

Dalam kajian ini tidak dilakukan:
- pembuatan/login/konfigurasi akun Android Developer Console atau Google Play Console;
- pembayaran biaya apa pun;
- pengiriman identitas, alamat, D-U-N-S, dokumen perusahaan, Google payments profile, atau informasi pribadi;
- registrasi package name atau public signing key;
- signing, pembuatan, atau upload verification APK;
- akses ke private key, keystore, secret, credential, atau fingerprint privat;
- perubahan Android source, Application ID, signing configuration, version ledger, Worker, D1, deployment, traffic, atau Production;
- instalasi atau pengujian pada perangkat fisik.

Status ini adalah hasil riset kebijakan dan bukan persetujuan distribusi pelanggan. Tidak ada gate teknis PASS yang diubah, dan tidak ada pekerjaan operasional owner-confirmed yang diulang.

## 8. Sumber resmi Google/Android

Semua rujukan berikut diperiksa pada 24 Desember 2026. Halaman Developer Verification utama menunjukkan pembaruan 30 November 2026; FAQ secara keseluruhan menunjukkan pembaruan 3 Desember 2026 dan mencatat tanggal pembaruan per jawaban. Kebijakan rollout dapat berubah; lakukan revalidasi sebelum keputusan release/customer rollout jika Google menerbitkan jadwal 2027 yang lebih spesifik.

1. Android Developer Verification overview — https://developer.android.com/developer-verification
2. Android Developer Verification guides and scope — https://developer.android.com/developer-verification/guides
3. Android Developer Verification FAQ — https://developer.android.com/developer-verification/guides/faq
4. Register on Android Developer Console — https://developer.android.com/developer-verification/guides/android-developer-console
5. Full distribution guide — https://developer.android.com/developer-verification/guides/full-distribution
6. Limited distribution guide — https://developer.android.com/developer-verification/guides/limited-distribution
7. Understanding Android developer verification — https://support.google.com/android-developer-console/answer/16561738
8. Get started with Android Developer Console — https://support.google.com/android-developer-console/answer/16604405
9. Choose a developer account type — https://support.google.com/android-developer-console/answer/16641046
10. Required information for Android Developer Console account — https://support.google.com/android-developer-console/answer/16640818
11. Verify Android developer identity information — https://support.google.com/android-developer-console/answer/16641416
12. Registering Android package names — https://support.google.com/android-developer-console/answer/16640821
13. Alternative distribution options — https://developer.android.com/distribute/marketing-tools/alternative-distribution
14. Prepare your app for release — https://developer.android.com/studio/publish/preparing
15. Sign your app — https://developer.android.com/studio/publish/app-signing
16. Configure the Android app module and Application ID — https://developer.android.com/build/configure-app-module
