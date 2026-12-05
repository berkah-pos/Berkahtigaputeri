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
  ["404.html", "Halaman ini tidak tersedia"]
];
const requiredAssets = ["robots.txt", "sitemap.xml", "favicon.svg"];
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
    "Kalkulator biaya",
    "Lisensi beli putus",
    "Langganan SaaS per bulan",
    "https://wa.me/6288298980621",
    "href=\"/panduan/\"",
    "href=\"/#simulasi-biaya\""
  ]],
  ["panduan/index.html", [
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
    "Total nilai transaksi hari ini (termasuk pajak)",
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
    "Nama merchant sesuai registrasi BRI",
    "PNG, JPEG, atau WebP",
    "8 MB",
    "96 sampai 4.096 piksel",
    "Screenshot dari pelanggan bukan bukti",
    "konfirmasi manual kasir",
    "tidak menerima callback pembayaran",
    "Nomor referensi BRI (opsional)",
    "Tidak ada transaksi QRIS tersimpan dan stok tidak dikurangi.",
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
    "Nama merchant sesuai registrasi BRI",
    "Ekspor backup JSON",
    "Pulihkan dari file JSON",
    "berkah-pos-backup.json",
    "25 MB",
    "File JSON backup yang diekspor saat ini",
    "tidak dienkripsi oleh aplikasi",
    "biaya operasional",
    "penyesuaian persediaan",
    "QRIS Statis disimpan terpisah pada perangkat ini",
    "Ganti data POS lokal?",
    "seluruh data POS lokal yang aktif",
    "Baca Kebijakan Privasi lengkap di website",
    "Baca Syarat dan Ketentuan",
    "tidak mengirim data POS lokal atau hasil analisis ke server Berkah Tiga Puteri",
    "tidak memerlukan akun atau backend POS",
    "Syarat dan Ketentuan"
  ]],
  ["berkah-pos/index.html", [
    "Sales Growth Candle",
    "Insight Penjualan",
    "Prediksi omzet tujuh hari",
    "56 hari kalender lengkap",
    "rolling-origin backtesting",
    "Sales velocity",
    "cakupan stok",
    "kandidat pencilan statistik",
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
    "28 hari kalender lokal lengkap",
    "modified Z-score",
    "bukan model machine learning terlatih",
    "tidak menggunakan LLM",
    "tidak mengirim transaksi",
    "versi rilis resmi"
  ]],
  ["dukungan/index.html", [
    "Prediksi omzet",
    "56 hari kalender lengkap",
    "sales velocity",
    "kandidat pencilan statistik",
    "branch utama repository Android",
    "Google Play"
  ]],
  ["kebijakan-privasi/index.html", [
    "Versi:</strong> 1.5",
    "Terakhir diperbarui:</strong> 5 Desember 2026",
    "analisis prediktif pada perangkat",
    "cakupan stok bersyarat",
    "kandidat pencilan statistik",
    "tidak mengirim data POS lokal",
    "File JSON tidak dienkripsi oleh aplikasi",
    "cadangan versi lama",
    "pemilih dokumen Android",
    "Konfigurasi QRIS Statis disimpan terpisah pada perangkat"
  ]],
  ["syarat-ketentuan/index.html", [
    "Versi:</strong> 1.4",
    "Tanggal berlaku:</strong> 5 Desember 2026",
    "file JSON saat ini tidak dienkripsi oleh aplikasi",
    "pemilih file Android",
    "Konfigurasi QRIS Statis disimpan terpisah",
    "tidak sama dengan penjualan bersih pada laporan laba-rugi",
    "tidak memproses pembayaran atau transfer dana secara otomatis",
    "Berkah Tiga Puteri",
    "format JSON cadangan versi lama yang masih didukung",
    "Hukum Republik Indonesia",
    "hak konsumen",
    "admin@berkahtigaputeri.co.id",
    "+6288298980621"
  ]]
];
const forbiddenContent = [
  ["index.html", "model multi-tenant"],
  ["berkah-pos/index.html", "dirancang sebagai produk SaaS dengan pendekatan multi-tenant"],
  ["berkah-pos/index.html", "belum menjadi bagian dari branch utama Android"],
  ["berkah-pos/index.html", "masih berada pada tahap pengembangan dan review teknis"],
  ["dukungan/index.html", "belum merged ke Android main"],
  ["syarat-ketentuan/index.html", "kerangka awal"],
  ["syarat-ketentuan/index.html", "perlu ditinjau"],
  ["syarat-ketentuan/index.html", "Perlu peninjauan"],
  ["syarat-ketentuan/index.html", "Catatan penerapan"],
  ["kebijakan-privasi/index.html", "AES-256-GCM"],
  ["kebijakan-privasi/index.html", "PBKDF2-HMAC-SHA256"],
  ["kebijakan-privasi/index.html", ".btpbackup"],
  ["syarat-ketentuan/index.html", "AES-256-GCM"],
  ["syarat-ketentuan/index.html", "PBKDF2-HMAC-SHA256"],
  ["syarat-ketentuan/index.html", ".btpbackup"]
];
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

const allowedExternalSchemes = /^(https?:|mailto:|tel:|data:|#)/i;
for (const relativePath of htmlFiles) {
  const html = await readFile(path.join(root, relativePath), "utf8");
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
    "https://berkahtigaputeri.co.id/syarat-ketentuan/"
  ];
  for (const url of expectedUrls) {
    if (!sitemap.includes(url)) failures.push(`Sitemap tidak mencantumkan URL: ${url}`);
  }
} catch {
  // Missing sitemap is reported in the required-assets check.
}

if (failures.length) {
  console.error("Validasi website gagal:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`Validasi website lulus: ${pages.length} halaman, ${requiredAssets.length} aset, metadata, fitur Android Level 1 & 2, sitemap, dan tautan internal diperiksa.`);
}
