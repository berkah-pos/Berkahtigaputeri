import { existsSync as salesPageExistsSync } from "node:fs";
import { access, readFile, stat } from "node:fs/promises";
import path from "node:path";

const root = path.resolve("dist");
const pages = [
  ["index.html", "BERKAH POS"],
  ["panduan/index.html", "Panduan Pengguna"],
  ["tentang-kami/index.html", "Siapa kami"],
  ["berkah-pos/index.html", "Sales Growth Candle"],
  ["ai-insight/index.html", "AI INSIGHT ENGINE"],
  ["dukungan/index.html", "Pertanyaan umum"],
  ["kontak/index.html", "admin@berkahtigaputeri.co.id"],
  ["kebijakan-privasi/index.html", "Kebijakan Privasi"],
  ["syarat-ketentuan/index.html", "Syarat dan Ketentuan"],
  ["harga/index.html", "Harga resmi BERKAH POS"],
  ["beli/index.html", "Data pemilik dan perangkat"],
  ["404.html", "Halaman ini tidak tersedia"]
];

const pageMetadata = new Map([
  ["index.html", {
    title: "BERKAH POS — POS Android Offline dan AI Insight | Berkah Tiga Puteri",
    canonical: "https://berkahtigaputeri.co.id/"
  }],
  ["panduan/index.html", {
    title: "Panduan Pengguna BERKAH POS — Produk, Kasir, Persediaan, dan Laporan | Berkah Tiga Puteri",
    canonical: "https://berkahtigaputeri.co.id/panduan/"
  }],
  ["tentang-kami/index.html", {
    title: "Tentang Kami | Berkah Tiga Puteri",
    canonical: "https://berkahtigaputeri.co.id/tentang-kami/"
  }],
  ["berkah-pos/index.html", {
    title: "BERKAH POS — POS Android Offline, QRIS, Retur, dan Profit Intelligence | Berkah Tiga Puteri",
    canonical: "https://berkahtigaputeri.co.id/berkah-pos/"
  }],
  ["ai-insight/index.html", {
    title: "BERKAH POS AI Insight — Analisis Penjualan dan Prediksi Lokal | Berkah Tiga Puteri",
    canonical: "https://berkahtigaputeri.co.id/ai-insight/"
  }],
  ["dukungan/index.html", {
    title: "Pusat Dukungan | Berkah Tiga Puteri",
    canonical: "https://berkahtigaputeri.co.id/dukungan/"
  }],
  ["kontak/index.html", {
    title: "Kontak | Berkah Tiga Puteri",
    canonical: "https://berkahtigaputeri.co.id/kontak/"
  }],
  ["kebijakan-privasi/index.html", {
    title: "Kebijakan Privasi BERKAH POS | Berkah Tiga Puteri",
    canonical: "https://berkahtigaputeri.co.id/kebijakan-privasi/"
  }],
  ["syarat-ketentuan/index.html", {
    title: "Syarat dan Ketentuan BERKAH POS | Berkah Tiga Puteri",
    canonical: "https://berkahtigaputeri.co.id/syarat-ketentuan/"
  }],
  ["harga/index.html", {
    title: "Harga BERKAH POS — Trial, Bulanan, dan Tahunan | Berkah Tiga Puteri",
    canonical: "https://berkahtigaputeri.co.id/harga/"
  }],
  ["beli/index.html", {
    title: "Beli atau Mulai Trial BERKAH POS | Berkah Tiga Puteri",
    canonical: "https://berkahtigaputeri.co.id/beli/"
  }],
  ["404.html", {
    title: "Halaman Tidak Ditemukan | Berkah Tiga Puteri",
    canonical: "https://berkahtigaputeri.co.id/404/"
  }]
]);
const requiredAssets = ["robots.txt", "sitemap.xml", "favicon.svg", "_redirects"];
const requiredContent = [
  ["index.html", [
    "Sales Growth Candle",
    "Prediksi omzet",
    "velocity",
    "anomali statistik",
    "offline-first",
    "AI Insight",
    "Level 1",
    "Level 2",
    "Lihat Harga",
    "Mulai / Beli",
    'href="/harga/"',
    'href="/beli/"',
    "https://wa.me/6288298980621",
    "href=\"/panduan/\"",
  ]],
  ["harga/index.html", [
    "Harga resmi BERKAH POS",
    "Pilih masa aktif yang sesuai kebutuhan usaha.",
    "Trial",
    "Bulanan",
    "Tahunan",
    "Production Signed APK",
    "Tiga langkah pemasangan",
    "Prepaid, tanpa penagihan otomatis",
    "Data POS tetap di HP Anda",
    "Kenapa Berkah POS berjalan offline?",
    "Server digunakan untuk aktivasi lisensi dan proses pembelian terkait.",
    "Trial dimulai setelah verifikasi email berhasil.",
    "Durasi trial mengikuti informasi yang ditampilkan dari konfigurasi layanan.",
    "Pengingat sebelum masa aktif berakhir",
    "Perpanjangan dilakukan atas keputusan Anda."
  ]],
  ["beli/index.html", [
    "Mulai trial atau lanjutkan dengan lisensi prepaid.",
    "Data pemilik dan perangkat",
    "Email",
    "HWID perangkat",
    "64 karakter hexadecimal",
    "Trial dimulai setelah email diverifikasi",
    "Tidak ada penagihan atau perpanjangan otomatis",
    "Syarat dan Ketentuan",
    "Kebijakan Privasi",
    "Periksa Status Lagi"
  ]],
  ["panduan/index.html", [
    "Menghubungkan printer thermal Bluetooth",
    "sudah dipasangkan melalui pengaturan Android",
    "halaman tes ESC/POS",
    "pencetakan otomatis struk dari transaksi selesai belum tersedia",
    "Bluetooth Classic RFCOMM/SPP",
    "Panduan Pengguna",
    "Mulai dari Sini",
    "Mulai Menggunakan BERKAH POS",
    "Produk dan Kategori",
    "Barcode dan Persediaan",
    "Pembelian Stok dan Kehilangan Persediaan",
    "Kasir dan Pembayaran",
    "Transaksi dan Struk",
    "Ringkasan dan Analisis Penjualan",
    "Prediksi dan Pemantauan",
    "Mulai menggunakan BERKAH POS",
    "Sebelum mulai",
    "Nama toko *",
    "Simpan profil toko",
    "Total nilai transaksi terkonfirmasi hari ini (termasuk pajak)",
    "Transaksi terkonfirmasi hari ini",
    "Total produk",
    "Stok rendah",
    "QRIS menunggu verifikasi",
    "Total tagihan QRIS menunggu verifikasi",
    "seluruh transaksi QRIS berstatus",
    "termasuk transaksi dari hari sebelumnya",
    "tidak masuk omzet atau laba sampai pembayaran dikonfirmasi",
    "Menunggu verifikasi QRIS",
    "Bagikan Ringkasan",
    "Membagikan Ringkasan sebagai PDF",
    "Laporan Ringkasan Usaha",
    "Menyiapkan Ringkasan…",
    "Sharesheet",
    "cache/reports",
    "FileProvider",
    "izin baca sementara",
    "BERKAH POS tidak mengunggah PDF ke server Berkah Tiga Puteri secara otomatis",
    "Omzet setelah diskon (sebelum pajak)",
    "subtotalRupiah - discountRupiah",
    "Berdasarkan transaksi yang tersimpan di perangkat.",
    "Belum ada transaksi. Transaksi yang disimpan akan muncul di sini.",
    "Tambah produk pertama",
    "Buka kasir",
    "Coba dengan data contoh",
    "Kasir, pembayaran, transaksi, dan struk",
    "Pilih produk",
    "Cari nama, SKU, atau barcode",
    "Scan barcode",
    "Stok tidak mencukupi",
    "Diskon (Rupiah, opsional)",
    "Pajak (Rupiah, opsional)",
    "Total = Subtotal − Diskon + Pajak",
    "Uang diterima",
    "Kembalian",
    "Metode pembayaran",
    "QRIS Statis",
    "Pengaturan → Pembayaran QRIS Statis",
    "Nama merchant sesuai data pendaftaran QRIS",
    "PNG, JPEG, atau WebP",
    "V1 tidak mengimpor file CSV/XLS/XLSX",
    "Mencatat retur barang dan pengembalian dana",
    "Retur hanya dapat dicatat dari transaksi yang sudah berstatus",
    "Nilai tersebut bukan bukti transfer uang",
    "25 MiB",
    "schema versi 10",
    "restore schema versi 2 sampai 10",
    "AES-256-GCM",
    "PBKDF2-HMAC-SHA256 600.000 iterasi",
    "JSON plaintext dari versi lama tetap dapat dipulihkan",
    "tidak dapat dipulihkan",
    "8 MB",
    "96 sampai 4.096 piksel",
    "Screenshot dari pelanggan bukan bukti",
    "konfirmasi manual kasir",
    "tidak menerima callback pembayaran",
    "Nomor referensi provider (opsional)",
    "Konfirmasi sekarang",
    "Simpan menunggu verifikasi",
    "PENDING_VERIFICATION",
    "Menunggu verifikasi",
    "Dibayar Rp0",
    "Kembalian Rp0",
    "stok tetap dikurangi dalam transaksi penyimpanan yang sama",
    "tidak masuk omzet atau laba",
    "Rekonsiliasi QRIS",
    "Transaksi tersimpan",
    "Riwayat transaksi",
    "Cari nomor transaksi",
    "Struk transaksi",
    "Dikonfirmasi kasir",
    "Bagikan",
    "Android share chooser",
    "snapshot nama toko",
    "Perubahan nama/alamat toko atau perubahan data produk sesudah transaksi tidak menulis ulang snapshot",
    "56 hari kalender lengkap dan berurutan",
    "Open — Periode pembanding",
    "Close — Periode terpilih",
    "Mingguan menggunakan kalender lokal",
    "awal minggu pada",
    "Senin",
    "delapan perbandingan mingguan",
    "dua belas perbandingan bulanan",
    "High",
    "Low",
    "omzet = subtotalRupiah - discountRupiah",
    "rata-rata omzet per transaksi",
    "rolling-origin backtesting",
    "MAE pengujian historis",
    "kesalahan historis dalam Rupiah per hari",
    "seasonal-naive",
    "median weekday",
    "rata-rata bergerak tujuh hari",
    "28 hari kalender lokal yang lengkap",
    "tiga tanggal berbeda",
    "Estimasi cakupan hari",
    "bukan purchase order",
    "kandidat pola tidak biasa",
    "kandidat pencilan statistik",
    "modified Z-score",
    "lebih besar dari 3,5",
    "MODE DEMO • DATA SINTETIS",
    "Mulai demonstrasi AI Insight",
    "Keluar dari mode demo",
    "Reset data demonstrasi",
    "berkah-pos-demo.db",
    "berkah_pos_demo_settings",
    "24 produk",
    "enam kategori",
    "120 hari kalender lokal lengkap",
    "tiga transaksi pada hari kalender berjalan",
    "Lebih dari 500 transaksi historis",
    "bukan transaksi pelanggan",
    "database usaha utama tidak terpengaruh",
    "/ai-insight/#level-1",
    "/ai-insight/#level-2",
    "Keuangan dan Profit Intelligence",
    "Pengaturan, Mode Demo, dan Backup",
    "Pertama kali menggunakan aplikasi",
    "Mengisi kembali persediaan",
    "Menyelesaikan penjualan",
    "Memahami hasil usaha",
    "Mencoba aplikasi dengan data demo",
    "Mencadangkan atau memulihkan data",
    "admin@berkahtigaputeri.co.id",
    "https://wa.me/6288298980621",
    "Keuangan dan Profit Intelligence",
    "Laporan laba-rugi",
    "Harian",
    "Mingguan",
    "Bulanan",
    "Pilih periode kustom",
    "Tanggal awal (YYYY-MM-DD)",
    "Tanggal akhir (YYYY-MM-DD)",
    "Terapkan periode",
    "Tanggal awal",
    "YYYY-MM-DD",
    "setelah diskon dan retur",
    "Pajak yang dipungut dari pelanggan bukan pendapatan usaha",
    "Pembelian barang untuk persediaan menambah aset persediaan",
    "Pembalikan HPP dari retur yang direstock",
    "Tambah Biaya",
    "Sewa",
    "Listrik &amp; Air",
    "Gaji",
    "Transportasi",
    "Pemasaran",
    "Pemeliharaan",
    "Keterangan (opsional)",
    "Tanggal:",
    "Jumlah (Rupiah)",
    "maksimal 500 karakter",
    "Kategori Biaya",
    "Ubah",
    "Hapus",
    "jejak audit",
    "void",
    "Kinerja keuangan",
    "HPP lengkap",
    "Kerugian persediaan belum lengkap",
    "Perbandingan periode setara",
    "Tren omzet dan laba kotor",
    "Insight profitabilitas produk",
    "Profitabilitas produk",
    "Estimasi laba operasional",
    "mengganti data tidak diketahui dengan nol",
    "tidak memprediksi laba masa depan",
    "Tampilan aplikasi",
    "Ambang stok rendah (unit)",
    "Nama merchant sesuai data pendaftaran QRIS",
    "Ekspor backup terenkripsi",
    "Pulihkan dari file backup",
    "berkah-pos-backup.btpbackup",
    "25 MiB",
    ".btpbackup",
    "AES-256-GCM",
    "PBKDF2-HMAC-SHA256 600.000 iterasi",
    "biaya operasional",
    "penyesuaian persediaan",
    "status QRIS aktif/nonaktif, dan gambar QR merchant disimpan terpisah",
    "Ganti data POS lokal?",
    "seluruh data POS lokal yang aktif",
    "Baca Kebijakan Privasi lengkap di website",
    "Baca Syarat dan Ketentuan",
    
    "konten dapat diteruskan ke aplikasi atau layanan eksternal yang Anda pilih",
    "Fitur POS inti tidak memerlukan akun atau backend POS",
    "Syarat dan Ketentuan",
    'id="produk"',
    'id="barcode"',
    'id="pembelian"',
    "Nama kategori",
    "Harga Pokok (HPP)",
    "Kosong berarti HPP",
    "EAN-13",
    "Pindai barcode",
    "CameraX",
    "Pembelian &amp; persediaan",
    "Harga beli/unit",
    "Biaya perolehan tambahan (Rupiah)",
    "Simpan pembelian &amp; perbarui persediaan",
    "Modal stok lama belum diketahui",
    "Kehilangan persediaan",
    "Jumlah hilang/rusak",
    "Alasan wajib diisi",
    "Catat kehilangan stok",
    "nilai kerugian yang belum diketahui",
    "Nilai tidak diketahui bukan nol",
    'href="#panduan-awal-detail"',
    'href="/panduan/"'
  ]],
  ["berkah-pos/index.html", [
    "Bluetooth Classic RFCOMM/SPP",
    "halaman tes ESC/POS",
    "Pencetakan otomatis struk dari transaksi yang selesai belum diimplementasikan.",
    "tidak ada model printer yang disertifikasi",
    'href="/panduan/"',
    "Sales Growth Candle",
    "Insight Penjualan",
    "Prediksi omzet tujuh hari",
    "56 hari kalender lengkap",
    "rolling-origin backtesting",
    "Sales velocity",
    "cakupan stok",
    "kandidat pencilan statistik",
    "Retur dan restock",
    "pembalikan penjualan dan pajak",
    "Nilai pengembalian kas adalah catatan retur",
    "tidak mengirim uang atau menjalankan transfer refund",
    "QRIS Statis V1 — provider-neutral dan manual-first",
    "pencatatan statement secara manual",
    "tidak mengimpor file CSV",
    "Kompatibilitas BRImerchant Transaction Report atau Settlement Report belum diverifikasi terhadap ekspor merchant asli",
    "PENDING_VERIFICATION",
    "offline-first",
    "tidak mengirim transaksi",
    "AI Insight",
    "Level 1",
    "Level 2"
  ]],
  ["ai-insight/index.html", [
    "DESCRIPTIVE INTELLIGENCE",
    "PREDICTIVE INTELLIGENCE",
    "Sales Growth Candle",
    "Insight Penjualan",
    "56 hari kalender lengkap",
    "rolling-origin backtesting",
    "empat jendela validasi tujuh harian",
    "jumlah jendela bertambah satu",
    "28 hari kalender lokal lengkap",
    "hanya dari transaksi PAID",
    "Metrik ini tidak mengurangi pembalikan penjualan dari retur",
    "Kuantitas item yang diretur tidak dikurangkan",
    "modified Z-score",
    "bukan model machine learning terlatih",
    "tidak menggunakan LLM",
    "tidak mengirim transaksi",
    "versi rilis resmi"
  ]],
  ["dukungan/index.html", [
    'href="/panduan/"',
    "Prediksi omzet",
    "56 hari kalender lengkap",
    "sales velocity",
    "kandidat pencilan statistik",
    "branch utama repository Android",
    "Production Signed APK",
    "Tombol unduh dan QR hanya ditampilkan",
    "SHA-256",
    "Jangan menerima APK dari lampiran chat",
    "Bluetooth Classic RFCOMM/SPP",
    "halaman tes ESC/POS",
    "tidak ada model printer yang disertifikasi"
  ]],
  ["kebijakan-privasi/index.html", [
    
    
    "analisis prediktif pada perangkat",
    "cakupan stok bersyarat",
    "kandidat pencilan statistik",
    
    "cache/reports",
    "sedikitnya 30 hari",
    "File JSON plaintext dari versi lama tetap dapat dipulihkan",
    "Pemulihan mendukung schema backup versi 2 sampai 10",
    "AES-256-GCM",
    "PBKDF2-HMAC-SHA256 sebanyak 600.000 iterasi",
    "BRImerchant Transaction Report",
    "belum diverifikasi terhadap ekspor merchant asli",
    "pemilih dokumen Android",
    "Penyedia hosting dapat memproses informasi teknis",
    "Konfigurasi QRIS merchant—nama, MID",
    "QRIS Statis dan rekonsiliasi",
    "provider-neutral dan manual-first",
    "provider-neutral dan manual-first",
    "PENDING_VERIFICATION",
    "hash SHA-256",
    "Tidak ada alur impor file CSV/XLS/XLSX atau parser file statement yang aktif pada V1",
    "Byte atau salinan isi file CSV asli tidak disimpan",
    "tidak menyimpan kredensial login bank",
    "qrisStatementBatches",
    "qrisStatementEntries",
    "qrisReconciliations",
    "BERKAH_POS_BACKUP",
    "schema versi 10",
    "25 MiB",
    "tidak dapat dipulihkan",
    "JSON plaintext legacy v2–v10",
    "tidak termasuk payload JSON",
    
    "URL WhatsApp yang telah diisi sebelumnya",
    
    "tidak memiliki implementasi enkripsi app-layer",
    "konten diserahkan kepada aplikasi tersebut",
    "Izin kamera Android digunakan ketika pengguna membuka pemindai barcode/QR",
    "Bluetooth Classic RFCOMM/SPP",
    "halaman tes ESC/POS",
    "Pencetakan otomatis struk penjualan belum tersedia",
    "tidak ada model printer yang disertifikasi",
    "bukan klaim dukungan BLE atau USB",
    "Aplikasi meminta izin Android",
    "GET /api/config",
    "POST /api/license/trial-request",
    "/api/license/verification/resend",
    "/api/license/resend",
    "/api/license/check",
    "POST /api/license/clock-recovery/redeem",
    "bukti foto/video singkat",
    "tidak mengirim katalog produk, stok, transaksi",
    "Data untuk pembelian dan lisensi",
    "Tidak ada sinkronisasi data POS atau unggahan otomatis backup",
  ]],
  ["syarat-ketentuan/index.html", [
    "AES-256-GCM",
    "PBKDF2-HMAC-SHA256 600.000 iterasi",
    "pemilih dokumen Android",
    "Konfigurasi QRIS merchant—nama",
    "tidak sama dengan penjualan bersih pada laporan laba-rugi",
    "tidak memproses pembayaran atau transfer dana secara otomatis",
    "Berkah Tiga Puteri",
    "Restore mendukung schema backup versi 2 sampai 10",
    "Hukum Republik Indonesia",
    "hak konsumen",
    "admin@berkahtigaputeri.co.id",
    "+6288298980621",
    "QRIS Statis dan rekonsiliasi statement",
    "Rekonsiliasi QRIS V1 menggunakan pencatatan statement secara manual",
    "bukan persyaratan checkout QRIS V1",
    "status provider yang dinormalisasi, dan teks status provider asli",
    "tidak menghubungi API bank",
    "PENDING_VERIFICATION",
    "konfirmasi eksplisit kasir",
    "hash SHA-256",
    "qrisStatementBatches",
    "qrisStatementEntries",
    "qrisReconciliations",
    "BERKAH_POS_BACKUP",
    "schema versi 10",
    "25 MiB",
    "hash SHA-256",
    "status provider yang dinormalisasi",
    "teks status provider asli",
    "File JSON plaintext legacy schema v2–v10 tetap dapat dipulihkan tetapi tidak dienkripsi oleh aplikasi",
    "Kata sandi tidak disimpan",
    "tidak termasuk file JSON",
    "Trial diberikan satu kali untuk setiap HWID yang memenuhi syarat",
    "tidak ada penagihan atau perpanjangan otomatis",
    "Harga dan durasi mengikuti konfigurasi saat order dibuat",
    "Production Signed APK",
    "Google Play, Play Store, Play Billing, dan akun Google Play Console bukan bagian",
    "minimum konfigurasi Android API 24",
    "SHA-256 yang ditampilkan harus cocok",
    "7 hari sejak pembelian",
    "refund tidak otomatis",
    "salinan lisensi offline dapat tetap berlaku",
  ]]
];
const forbiddenContent = [
  ["panduan/index.html", "<strong>Total nilai transaksi hari ini (termasuk pajak)</strong>"],
  ["panduan/index.html", "Tidak ada transaksi QRIS tersimpan dan stok tidak dikurangi."],
  ["index.html", "model multi-tenant"],
  ["berkah-pos/index.html", "dirancang sebagai produk SaaS dengan pendekatan multi-tenant"],
  ["berkah-pos/index.html", "belum menjadi bagian dari branch utama Android"],
  ["berkah-pos/index.html", "masih berada pada tahap pengembangan dan review teknis"],
  ["dukungan/index.html", "belum merged ke Android main"],
  ["ai-insight/index.html", "empat jendela validasi mingguan"],
  ["syarat-ketentuan/index.html", "kerangka awal"],
  ["syarat-ketentuan/index.html", "perlu ditinjau"],
  ["syarat-ketentuan/index.html", "Perlu peninjauan"],
  ["syarat-ketentuan/index.html", "Catatan penerapan"],
  ["panduan/index.html", "Nama merchant sesuai registrasi BRI"],
  ["panduan/index.html", "Nomor referensi BRI (opsional)"],
  ["panduan/index.html", "kanal resmi merchant BRI"],
  ["kebijakan-privasi/index.html", "File CSV dibaca dan diproses di perangkat"],
  ["kebijakan-privasi/index.html", "pengguna dapat memilih file statement melalui pemilih dokumen Android"],
  ["syarat-ketentuan/index.html", "mengimpor file statement melalui pemilih dokumen Android"],
  ["berkah-pos/index.html", "Aplikasi saat ini belum memiliki pencatatan status retur/refund"]
];
// Pinned Android source snapshot. Update this and README.md together only after
// confirming the actual head SHA and tree SHA of berkah-pos/btp:main.
const ANDROID_MAIN_SOURCE = {
  repository: "berkah-pos/btp",
  branch: "main",
  commit: "186d6d85327beedf94aa74fd7c073e598ab2f00a",
  tree: "2f858e7a010b106dcc619a21cd2e974826ff5145"
};

const failures = [];
const htmlFiles = [];

async function assertFile(relativePath) {
  const target = path.join(root, relativePath);
  try {
    await access(target);
    const info = await stat(target);
    if (!info.isFile() || info.size === 0) failures.push(`File kosong atau bukan file: ${relativePath}`);
    return target;
  } catch {
    failures.push(`File wajib tidak ditemukan: ${relativePath}`);
    return null;
  }
}

for (const [relativePath, expectedText] of pages) {
  const target = await assertFile(relativePath);
  if (!target) continue;
  htmlFiles.push(relativePath);
  const html = await readFile(target, "utf8");
  if (!html.includes('href="https://wa.me/6288298980621')) failures.push(relativePath + ": tautan WhatsApp bisnis tidak ditemukan.");
  if (relativePath === "kontak/index.html" && !html.includes('href="mailto:admin@berkahtigaputeri.co.id"')) {
    failures.push("kontak/index.html: tautan email resmi tidak ditemukan.");
  }
  if (relativePath === "kontak/index.html") {
    const contactMarkers = [
      'href="https://wa.me/6288298980621?text=',
      'aria-label="Hubungi Berkah Tiga Puteri melalui WhatsApp Business"',
      "Kanal kontak resmi",
      "Kontak alternatif",
      'href="tel:+6288298980621"'
    ];
    for (const marker of contactMarkers) {
      if (!html.includes(marker)) failures.push("kontak/index.html: elemen kontak wajib tidak ditemukan: " + marker);
    }
  }
  for (const marker of ['<html lang="id">', 'rel="canonical"', 'name="description"', expectedText]) {
    if (!html.includes(marker)) failures.push(`${relativePath}: elemen wajib tidak ditemukan: ${marker}`);
  }

  const metadata = pageMetadata.get(relativePath);
  if (!metadata) {
    failures.push(relativePath + ": metadata route tidak didefinisikan.");
  } else {
    const actualTitle = html.match(/<title>([\s\S]*?)<\/title>/i)?.[1]?.trim();
    if (actualTitle !== metadata.title) {
      failures.push(`${relativePath}: title tidak sesuai. Expected "${metadata.title}", found "${actualTitle ?? "missing"}".`);
    }
    const canonicalHref = html.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i)?.[1];
    if (canonicalHref !== metadata.canonical) {
      failures.push(`${relativePath}: canonical tidak sesuai. Expected "${metadata.canonical}", found "${canonicalHref ?? "missing"}".`);
    }
  }
}

// Current legal-page version/date markers are validated separately from feature wording.
const legalPageMetadata = [
  ["kebijakan-privasi/index.html", /<strong>Versi:<\\/strong>\\s*\\d+\\.\\d+/, /<strong>Terakhir diperbarui:<\\/strong>\\s*\\d{1,2} [A-Za-z]+ 20\\d{2}/],
  ["syarat-ketentuan/index.html", /<strong>Versi:<\\/strong>\\s*\\d+\\.\\d+/, /<strong>Tanggal berlaku:<\\/strong>\\s*\\d{1,2} [A-Za-z]+ 20\\d{2}/]
];
for (const [relativePath, versionPattern, datePattern] of legalPageMetadata) {
  try {
    const html = await readFile(path.join(root, relativePath), "utf8");
    if (!versionPattern.test(html)) failures.push(relativePath + ": nomor versi dokumen legal tidak ditemukan.");
    if (!datePattern.test(html)) failures.push(relativePath + ": tanggal berlaku/pembaruan tidak ditemukan.");
  } catch {
    failures.push(relativePath + ": gagal membaca versi/tanggal dokumen legal.");
  }
}
for (const [relativePath, markers] of requiredContent) {");
    const datePattern = new RegExp("<strong>" + escapedLabel + ":<\\/strong>\\s*\\d{1,2} [A-Za-z]+ 20\\d{2}");
    if (!datePattern.test(html)) failures.push(relativePath + ": tanggal berlaku/pembaruan tidak ditemukan.");
  } catch {
    failures.push(relativePath + ": gagal membaca versi/tanggal dokumen legal.");
  }
}

for (const [relativePath, markers] of requiredContent) {
  const target = await assertFile(relativePath);
  if (!target) continue;
  const html = await readFile(target, "utf8");
  for (const marker of markers) {
    if (!html.toLowerCase().includes(marker.toLowerCase())) failures.push(`${relativePath}: konten produk wajib tidak ditemukan: ${marker}`);
  }
}

for (const [relativePath, marker] of forbiddenContent) {
  const target = await assertFile(relativePath);
  if (!target) continue;
  const html = await readFile(target, "utf8");
  if (html.includes(marker)) failures.push(`${relativePath}: klaim yang tidak sesuai implementasi Android ditemukan: ${marker}`);
}

for (const asset of requiredAssets) await assertFile(asset);
try {
  await access(path.join(root, "INTERNAL-Ringkasan-Logika-Income-Pasif-Berkah-POS.pdf"));
  failures.push("PDF perencanaan internal tidak boleh dipublikasikan di dist.");
} catch {}
try {
  await access(path.join(root, "version.json"));
  failures.push("version.json tidak boleh menjadi file statis Pages; alias harus dilayani Worker.");
} catch {}
for (const privateFixture of ["INTERNAL-Ringkasan-Logika-Income-Pasif-Berkah-POS.pdf", "test-vectors.json", "MANIFEST.json"]) {
  try {
    await access(path.join(root, privateFixture));
    failures.push(privateFixture + " tidak boleh dipublikasikan sebagai aset statis.");
  } catch {}
}


try {
  const redirects = await readFile(path.join(root, "_redirects"), "utf8");
  const requiredRedirects = [
    "/privacy /kebijakan-privasi/ 301",
    "/privacy/ /kebijakan-privasi/ 301",
    "/terms /syarat-ketentuan/ 301",
    "/terms/ /syarat-ketentuan/ 301"
  ];
  for (const rule of requiredRedirects) {
    if (!redirects.split(/\r?\n/).some(line => line.trim() === rule)) {
      failures.push("_redirects: alias halaman pelanggan wajib tidak ditemukan: " + rule);
    }
  }
} catch {
  failures.push("_redirects: tidak dapat dibaca untuk validasi alias /privacy dan /terms.");
}

const allowedExternalSchemes = /^(https?:|mailto:|tel:|data:|#)/i;
const htmlByRoute = new Map();
const idsByRoute = new Map();
for (const relativePath of htmlFiles) {
  const html = await readFile(path.join(root, relativePath), "utf8");
  htmlByRoute.set(relativePath, html);
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  idsByRoute.set(relativePath, new Set(ids));

  const references = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((match) => match[1]);
  for (const reference of references) {
    if (allowedExternalSchemes.test(reference) || !reference.startsWith("/")) continue;
    const pathname = decodeURIComponent(reference.split(/[?#]/, 1)[0]);
    const relativeTarget = pathname.endsWith("/")
      ? path.join(pathname, "index.html")
      : pathname;
    const target = path.join(root, relativeTarget);
    try {
      await access(target);
    } catch {
      failures.push(`${relativePath}: tautan internal tidak ditemukan: ${reference}`);
    }
  }
}

// Public website must not expose owner-only financial planning or prohibited business claims.
const forbiddenPublicPhrases = [
  "income pasif",
  "target pendapatan",
  "jumlah pelanggan owner",
  "net owner",
  "e-faktur otomatis",
  "saas"
];
for (const [relativePath, html] of htmlByRoute) {
  const lowerHtml = html.toLowerCase();
  for (const phrase of forbiddenPublicPhrases) {
    if (lowerHtml.includes(phrase)) {
      failures.push(relativePath + ": materi internal/klaim terlarang ditemukan: " + phrase);
    }
  }
}
// Validate in-page and cross-route fragments, not just destination files.
for (const [relativePath, html] of htmlByRoute) {
  const routeBase = pageMetadata.get(relativePath)?.canonical ?? "https://berkahtigaputeri.co.id/";
  const references = [...html.matchAll(/href="([^"]*#[^"]+)"/g)].map((match) => match[1]);
  for (const reference of references) {
    try {
      const resolved = new URL(reference, routeBase);
      if (resolved.origin !== "https://berkahtigaputeri.co.id" || !resolved.hash) continue;
      const pathname = decodeURIComponent(resolved.pathname);
      const normalizedPath = pathname.replace(/^\/+|\/+$/g, "");
      const targetRoute = normalizedPath === "404"
        ? "404.html"
        : normalizedPath === ""
          ? "index.html"
          : path.join(normalizedPath, "index.html");
      const targetIds = idsByRoute.get(targetRoute);
      if (!targetIds) {
        failures.push(`${relativePath}: fragment target route tidak ditemukan: ${reference}`);
      } else if (!targetIds.has(decodeURIComponent(resolved.hash.slice(1)))) {
        failures.push(`${relativePath}: fragment target tidak ditemukan: ${reference}`);
      }
    } catch {
      failures.push(`${relativePath}: URL tautan internal tidak valid: ${reference}`);
    }
  }
}

try {
  const sitemap = await readFile(path.join(root, "sitemap.xml"), "utf8");
  const expectedUrls = [
    "https://berkahtigaputeri.co.id/",
    "https://berkahtigaputeri.co.id/tentang-kami/",
    "https://berkahtigaputeri.co.id/berkah-pos/",
    "https://berkahtigaputeri.co.id/panduan/",
    "https://berkahtigaputeri.co.id/ai-insight/",
    "https://berkahtigaputeri.co.id/dukungan/",
    "https://berkahtigaputeri.co.id/kontak/",
    "https://berkahtigaputeri.co.id/kebijakan-privasi/",
    "https://berkahtigaputeri.co.id/syarat-ketentuan/",
    "https://berkahtigaputeri.co.id/harga/",
    "https://berkahtigaputeri.co.id/beli/"
  ];
  const sitemapUrls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  for (const url of expectedUrls) {
    if (!sitemapUrls.includes(url)) failures.push(`Sitemap tidak mencantumkan URL: ${url}`);
  }
  for (const url of sitemapUrls) {
    if (!expectedUrls.includes(url)) failures.push(`Sitemap mencantumkan URL di luar route kanonis: ${url}`);
  }
  if (new Set(sitemapUrls).size !== sitemapUrls.length) {
    failures.push("Sitemap memiliki URL duplikat.");
  }
} catch {
  // Missing sitemap is reported in the required-assets check.
}

try {
  const robots = await readFile(path.join(root, "robots.txt"), "utf8");
  if (!robots.includes("User-agent: *") || !robots.includes("Allow: /")) {
    failures.push("robots.txt: aturan crawling dasar tidak lengkap.");
  }
  if (!robots.includes("Sitemap: https://berkahtigaputeri.co.id/sitemap.xml")) {
    failures.push("robots.txt: sitemap URL tidak konsisten dengan domain kanonis.");
  }
} catch {
  // Missing robots.txt is reported in the required-assets check.
}


const guideOutputPath = path.join(root, "panduan/index.html");
try {
  const guideHtml = await readFile(guideOutputPath, "utf8");
  const ids = [...guideHtml.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  const duplicatedIds = ids.filter((id, index) => ids.indexOf(id) !== index);
  for (const id of [...new Set(duplicatedIds)]) {
    failures.push("panduan/index.html: ID elemen duplikat: " + id);
  }

  const fragments = [...guideHtml.matchAll(/\bhref="#([^"]+)"/g)].map((match) => match[1]);
  for (const fragment of fragments) {
    if (!ids.includes(fragment)) {
      failures.push("panduan/index.html: anchor tidak memiliki target: #" + fragment);
    }
  }

  const headingLevels = [...guideHtml.matchAll(/<h([1-6])\b[^>]*>/gi)].map((match) => Number(match[1]));
  const h1Count = headingLevels.filter((level) => level === 1).length;
  if (h1Count !== 1) failures.push("panduan/index.html: harus memiliki tepat satu H1; ditemukan " + h1Count);
  for (let index = 1; index < headingLevels.length; index += 1) {
    if (headingLevels[index] > headingLevels[index - 1] + 1) {
      failures.push("panduan/index.html: urutan heading melompat dari H" +
        headingLevels[index - 1] + " ke H" + headingLevels[index]);
      break;
    }
  }

  const topicCards = [...guideHtml.matchAll(/<article class="feature-card">([\s\S]*?)<\/article>/g)];
  if (topicCards.length !== 10) {
    failures.push("panduan/index.html: indeks topik harus memiliki tepat 10 kartu; ditemukan " + topicCards.length);
  }
  for (const [index, card] of topicCards.entries()) {
    if (!/<a\b[^>]*href="#[^"]+"[^>]*>[^<]+<\/a>/.test(card[1])) {
      failures.push("panduan/index.html: kartu topik nomor " + (index + 1) + " tidak memiliki link ke bagian panduan.");
    }
  }

  const nav = guideHtml.match(/<nav\b[^>]*>([\s\S]*?)<\/nav>/i)?.[1] ?? "";
  const navGuideLinks = [...nav.matchAll(/<a\b[^>]*href="\/panduan\/"[^>]*>\s*Panduan Pengguna\s*<\/a>/gi)].length;
  if (navGuideLinks !== 1) failures.push("panduan/index.html: navigasi utama harus memiliki tepat satu link Panduan Pengguna.");

  const footer = guideHtml.match(/<footer\b[^>]*>([\s\S]*?)<\/footer>/i)?.[1] ?? "";
  const footerGuideLinks = [...footer.matchAll(/<a\b[^>]*href="\/panduan\/"[^>]*>\s*Panduan Pengguna\s*<\/a>/gi)].length;
  if (footerGuideLinks !== 1) failures.push("panduan/index.html: footer harus memiliki tepat satu link Panduan Pengguna.");

  const seoMarkers = [
    '<link rel="canonical" href="https://berkahtigaputeri.co.id/panduan/"',
    '<meta name="description"',
    '<meta property="og:title"',
    '<meta property="og:description"',
    '<meta property="og:url" content="https://berkahtigaputeri.co.id/panduan/"',
    '<html lang="id">'
  ];
  for (const marker of seoMarkers) {
    if (!guideHtml.includes(marker)) failures.push("panduan/index.html: metadata SEO wajib tidak ditemukan: " + marker);
  }
  for (const marker of [
    'href="mailto:admin@berkahtigaputeri.co.id',
    'href="https://wa.me/6288298980621',
    "Berdasarkan transaksi yang tersimpan di perangkat.",
    "AES-256-GCM",
    "konfirmasi manual kasir",
    "tidak memverifikasi pembayaran QRIS secara otomatis",
    "nilai kerugian yang belum diketahui",
    "bukan tanggal pasti"
  ]) {
    if (!guideHtml.toLowerCase().includes(marker.toLowerCase())) {
      failures.push("panduan/index.html: disclosure/kontak penting tidak ditemukan: " + marker);
    }
  }
} catch {
  failures.push("panduan/index.html: tidak dapat dibaca untuk pemeriksaan struktur, anchor, dan SEO.");
}

const readmePath = path.resolve("README.md");
try {
  const readme = await readFile(readmePath, "utf8");
  const requiredReadmeContent = [
    "Sumber kebenaran fitur Android",
    "`berkah-pos/btp`, branch `main`",
    ANDROID_MAIN_SOURCE.commit,
    ANDROID_MAIN_SOURCE.tree,
    "Android CI #1171",
    "POS/Room Instrumentation #832",
    "Retur penjualan",
    "QRIS Statis provider-neutral dan rekonsiliasi offline",
    "PENDING_VERIFICATION",
    "qrisStatementBatches",
    "Sales Growth Candle",
    "tidak mengurangi pembalikan penjualan dari retur",
    "Laporan laba-rugi",
    "Sales velocity tidak mengurangi kuantitas yang diretur",

    "Riwayat transaksi",
    "batas 50 transaksi",
    "cache/reports",
    "30 hari",
    "Tidak ada browser automation"
  ];
  for (const marker of requiredReadmeContent) {
    if (!readme.includes(marker)) failures.push("README.md: referensi Android main atau fitur terkini tidak ditemukan: " + marker);
  }

  const forbiddenReadmeContent = [
    "5889ecb6b894511e1fe5ef7ef3ae570f8d8d0517",
    "Android CI #218",
    "Instrumentation #162",
    "Skema saat ini tidak menyimpan stock movement ledger",
    "status retur/refund, atau tanggal pembuatan produk",
    "Aplikasi saat ini belum memiliki pencatatan status retur/refund",
    "Parser statement BRI",
    "Statement dapat diimpor secara lokal"
  ];
  for (const marker of forbiddenReadmeContent) {
    if (readme.includes(marker)) failures.push("README.md: informasi Android yang sudah usang masih ditemukan: " + marker);
  }

  if (!readme.includes(`https://github.com/${ANDROID_MAIN_SOURCE.repository}/commit/${ANDROID_MAIN_SOURCE.commit}`)) {
    failures.push("README.md: tautan commit Android main tidak sesuai dengan pin validator.");
  }
  if (!readme.includes("https://github.com/berkah-pos/btp/actions/runs/50610310525")) {
    failures.push("README.md: tautan Android CI #1171 pada source tree saat ini tidak ditemukan.");
  }
  if (!readme.includes("POS/Room Instrumentation #832")) {
    failures.push("README.md: bukti POS/Room historis tidak diberi konteks.");
  }
} catch {
  failures.push("README.md: tidak dapat dibaca untuk validasi sinkronisasi Android main.");
}

const guideStyle = await readFile(path.resolve("src/styles/global.css"), "utf8").catch(() => "");
if (!guideStyle.includes(":focus-visible")) failures.push("global.css: gaya keyboard focus-visible tidak ditemukan.");
if (!guideStyle.includes("prefers-reduced-motion:reduce")) failures.push("global.css: preferensi reduced motion tidak ditemukan.");

const homepageSource = await readFile(path.resolve("src/pages/index.astro"), "utf8").catch(() => "");
const homepageHtml = htmlByRoute.get("index.html") ?? "";
for (const route of ["/harga/", "/beli/"]) {
  if (!homepageSource.includes(`href="${route}"`) || !homepageHtml.includes(`href="${route}"`)) {
    failures.push("Homepage: tautan menuju halaman pelanggan wajib tidak ditemukan: " + route);
  }
}
if (/\b(?:fetch|XMLHttpRequest)\s*\(/.test(homepageSource) ||
    /\.submit\s*\(/.test(homepageSource)) {
  failures.push("Homepage: ditemukan pola pengiriman otomatis yang tidak diharapkan.");
}

// Static CSS checks are a proxy only; no browser rendering or keyboard interaction is executed.
for (const breakpoint of ["@media(max-width:960px)", "@media(max-width:900px)", "@media(max-width:700px)"]) {
  if (!guideStyle.includes(breakpoint) && !homepageSource.includes(breakpoint)) {
    failures.push("Responsive CSS: breakpoint tidak ditemukan: " + breakpoint);
  }
}
if (!guideStyle.includes(":focus-visible")) {
  failures.push("CSS global tidak menyediakan selector focus-visible.");
}

if (failures.length) {
  console.error("Validasi website gagal:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`Validasi website lulus: ${pages.length} halaman, ${requiredAssets.length} aset, metadata, README Android main ${ANDROID_MAIN_SOURCE.commit.slice(0, 7)}, fitur website, sitemap, dan tautan internal diperiksa.`);
}

const salesPagesRequired = [
  new URL("../src/pages/harga.astro", import.meta.url),
  new URL("../src/pages/beli.astro", import.meta.url)
];
for (const page of salesPagesRequired) {
  if (!salesPageExistsSync(page)) throw new Error("Required public sales page source missing: " + page.pathname);
}
console.log("PASS: /harga/ and /beli/ public pages are present.");
