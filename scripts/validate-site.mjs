import { access, readFile, stat } from "node:fs/promises";
import path from "node:path";

const root = path.resolve("dist");
const pages = [
  ["index.html", "BERKAH POS"],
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
    "Level 2"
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
    "Versi:</strong> 1.2",
    "analisis prediktif Level 2",
    "cakupan stok bersyarat",
    "kandidat pencilan statistik",
    "tidak mengirim data POS lokal"
  ]],
  ["syarat-ketentuan/index.html", [
    "Versi:</strong> 1.1",
    "Tanggal berlaku:</strong> 30 November 2026",
    "Berkah Tiga Puteri",
    "File backup JSON tidak dienkripsi oleh aplikasi",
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
  ["syarat-ketentuan/index.html", "Catatan penerapan"]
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
  if (relativePath === "kontak/index.html" && !html.includes('href="mailto:admin@berkahtigaputeri.co.id"')) {
    failures.push("kontak/index.html: tautan email resmi tidak ditemukan.");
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

const cssSource = await readFile(path.resolve("src/styles/global.css"), "utf8");

function cssRuleColor(selector) {
  const ruleStart = cssSource.indexOf(selector + "{");
  const ruleEnd = cssSource.indexOf("}", ruleStart);
  if (ruleStart < 0 || ruleEnd < 0) return null;
  const rule = cssSource.slice(ruleStart, ruleEnd);
  const match = rule.match(/(?:^|;)\s*color:\s*(#[0-9a-f]{6})/i);
  return match?.[1] ?? null;
}

function luminance(hex) {
  const rgb = [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset + 1, offset + 3), 16) / 255);
  const linear = rgb.map((channel) => channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(foreground, background) {
  const [lighter, darker] = [luminance(foreground), luminance(background)]
    .sort((left, right) => right - left);
  return (lighter + 0.05) / (darker + 0.05);
}

const paperSurface = cssSource.match(/--paper:\s*(#[0-9a-f]{6})/i)?.[1] ?? "#f8f8f3";
const contrastChecks = [
  [".hero-note", [paperSurface, "#e9f0ec"]],
  [".dashboard-foot", ["#ffffff"]],
  [".illustration-note", [paperSurface, "#f5f8e8"]]
];

for (const [selector, backgrounds] of contrastChecks) {
  const foreground = cssRuleColor(selector);
  if (!foreground) {
    failures.push("global.css: warna teks tidak ditemukan untuk " + selector);
    continue;
  }
  for (const background of backgrounds) {
    const ratio = contrastRatio(foreground, background);
    if (ratio < 4.5) {
      failures.push(
        "global.css: kontras " + selector + " " + ratio.toFixed(2) +
        ":1 di bawah WCAG AA 4.5:1 (latar " + background + ")"
      );
    }
  }
}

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
