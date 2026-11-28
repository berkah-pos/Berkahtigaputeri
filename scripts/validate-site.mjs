import { access, stat, readFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve("dist");
const requiredFiles = [
  "index.html", "tentang-kami/index.html", "berkah-pos/index.html",
  "dukungan/index.html", "kontak/index.html", "kebijakan-privasi/index.html",
  "syarat-ketentuan/index.html", "robots.txt", "sitemap.xml", "favicon.svg"
];
const failures = [];

for (const file of requiredFiles) {
  try {
    const target = path.join(root, file);
    await access(target);
    const info = await stat(target);
    if (!info.isFile() || info.size === 0) failures.push(`File kosong atau bukan file: ${file}`);
  } catch {
    failures.push(`File wajib tidak ditemukan: ${file}`);
  }
}

try {
  const home = await readFile(path.join(root, "index.html"), "utf8");
  for (const marker of ['<html lang="id">', 'rel="canonical"', 'name="description"', "BERKAH POS", "Berkah Tiga Puteri"]) {
    if (!home.includes(marker)) failures.push(`Beranda tidak memuat elemen wajib: ${marker}`);
  }
} catch {
  failures.push("Beranda tidak dapat dibaca.");
}

try {
  const sitemap = await readFile(path.join(root, "sitemap.xml"), "utf8");
  if (!sitemap.includes("https://berkahtigaputeri.co.id/")) failures.push("Sitemap tidak menggunakan domain kanonis.");
} catch {
  // Missing sitemap is reported by the required-files check above.
}

if (failures.length) {
  console.error("Validasi website gagal:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`Validasi website lulus: ${requiredFiles.length} file wajib ditemukan dan metadata dasar tersedia.`);
}
