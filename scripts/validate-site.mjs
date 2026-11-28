import { access, readFile, stat } from "node:fs/promises";
import path from "node:path";

const root = path.resolve("dist");
const pages = [
  ["index.html", "BERKAH POS"],
  ["tentang-kami/index.html", "Siapa kami"],
  ["berkah-pos/index.html", "Arsitektur dan pendekatan"],
  ["dukungan/index.html", "Pertanyaan umum"],
  ["kontak/index.html", "admin@berkahtigaputeri.co.id"],
  ["kebijakan-privasi/index.html", "Kebijakan Privasi"],
  ["syarat-ketentuan/index.html", "Syarat dan Ketentuan"],
  ["404.html", "Halaman ini tidak tersedia"]
];
const requiredAssets = ["robots.txt", "sitemap.xml", "favicon.svg"];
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
  console.log(`Validasi website lulus: ${pages.length} halaman, ${requiredAssets.length} aset, metadata, sitemap, dan tautan internal diperiksa.`);
}
