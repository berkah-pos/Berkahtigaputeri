import { readFile } from "node:fs/promises";
import path from "node:path";

const cssPath = path.resolve("src/styles/global.css");
const css = await readFile(cssPath, "utf8");

function getBlock(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`));
  if (!match) throw new Error(`Selector wajib tidak ditemukan: ${selector}`);
  return match[1];
}

function getDeclaration(block, property, selector) {
  const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = block.match(new RegExp(`(?:^|;)\\s*${escaped}\\s*:\\s*([^;]+)`));
  if (!match) throw new Error(`Deklarasi ${property} tidak ditemukan pada ${selector}`);
  return match[1].trim();
}

function parseColor(value) {
  const normalized = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(normalized)) {
    return { rgb: [1, 3, 5].map((offset) => Number.parseInt(normalized.slice(offset, offset + 2), 16) / 255), alpha: 1 };
  }
  if (/^#[0-9a-f]{3}$/.test(normalized)) {
    return { rgb: [...normalized.slice(1)].map((part) => Number.parseInt(part + part, 16) / 255), alpha: 1 };
  }
  const rgba = normalized.match(/^rgba?\(([^)]+)\)$/);
  if (rgba) {
    const parts = rgba[1].split(",").map((part) => Number(part.trim()));
    if (parts.length !== 3 && parts.length !== 4) throw new Error(`Warna CSS tidak valid: ${value}`);
    return {
      rgb: parts.slice(0, 3).map((part) => part / 255),
      alpha: parts.length === 4 ? parts[3] : 1
    };
  }
  throw new Error(`Format warna CSS belum didukung: ${value}`);
}

function composite(foreground, background) {
  return foreground.rgb.map((channel, index) =>
    foreground.alpha * channel + (1 - foreground.alpha) * background.rgb[index]
  );
}

function luminance(rgb) {
  const linear = rgb.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  );
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(foreground, background) {
  const fg = luminance(foreground);
  const bg = luminance(background);
  const lighter = Math.max(fg, bg);
  const darker = Math.min(fg, bg);
  return (lighter + 0.05) / (darker + 0.05);
}

const rootBlock = getBlock(":root");
const variables = Object.fromEntries(
  [...rootBlock.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)].map((match) => [match[1], match[2].trim()])
);

function resolveBackground(value) {
  const variable = value.match(/^var\((--[\w-]+)\)$/);
  return parseColor(variable ? variables[variable[1]] : value);
}

const checks = [
  { selector: ".hero-note", backgrounds: ["var(--paper)", "var(--lime)"] },
  { selector: ".illustration-note", backgrounds: ["var(--paper)", "var(--lime)"] },
  { selector: ".dashboard-foot", backgrounds: ["#ffffff"] },
  { selector: ".footer-bottom", backgrounds: ["#102b21"] }
];

const failures = [];
for (const check of checks) {
  const foreground = parseColor(getDeclaration(getBlock(check.selector), "color", check.selector));
  for (const backgroundValue of check.backgrounds) {
    const background = resolveBackground(backgroundValue);
    const ratio = contrastRatio(composite(foreground, background), background.rgb);
    const result = `${check.selector} on ${backgroundValue}: ${ratio.toFixed(2)}:1`;
    console.log(result);
    if (ratio < 4.5) failures.push(result);
  }
}


const adminPage = await readFile(path.resolve("src/pages/admin/perangkat.astro"), "utf8");
const adminCss = adminPage.match(/<style>([\\s\\S]*?)<\\/style>/)?.[1];
if (!adminCss) throw new Error("Style admin registry tidak ditemukan.");

function getAdminBlock(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\if (failures.length) {
  console.error("Kontras teks gagal WCAG AA (minimum 4.5:1):");");
  const match = adminCss.match(new RegExp(`(?:^|\\\\})\\\\s*${escaped}\\\\s*\\\\{([^}]*)\\\\}`));
  if (!match) throw new Error(`Selector admin wajib tidak ditemukan: ${selector}`);
  return match[1];
}

function getAdminDeclaration(selector, property) {
  const block = getAdminBlock(selector);
  const escaped = property.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\if (failures.length) {
  console.error("Kontras teks gagal WCAG AA (minimum 4.5:1):");");
  const match = block.match(new RegExp(`(?:^|;)\\\\s*${escaped}\\\\s*:\\\\s*([^;]+)`));
  if (!match) throw new Error(`Deklarasi ${property} tidak ditemukan pada admin ${selector}`);
  return match[1].trim();
}

const adminRoot = getAdminBlock(":root");
const adminVariables = Object.fromEntries(
  [...adminRoot.matchAll(/(--[\\w-]+)\\s*:\\s*([^;]+)/g)].map((match) => [match[1], match[2].trim()])
);
function resolveAdminColor(value) {
  const variable = value.match(/^var\\((--[\\w-]+)\\)$/);
  return parseColor(variable ? adminVariables[variable[1]] : value);
}

const adminPairs = [
  ["admin body text", getAdminDeclaration("body", "color"), getAdminDeclaration("body", "background")],
  ["admin paragraph text", getAdminDeclaration("p", "color"), "#ffffff"],
  ["admin paragraph text on page background", getAdminDeclaration("p", "color"), getAdminDeclaration("body", "background")],
  ["admin eyebrow", getAdminDeclaration(".eyebrow", "color"), getAdminDeclaration("body", "background")],
  ["admin status", getAdminDeclaration(".status", "color"), getAdminDeclaration(".status", "background")],
  ["admin error status", getAdminDeclaration(".status.error", "color"), getAdminDeclaration(".status.error", "background")],
  ["admin warning note", getAdminDeclaration("p", "color"), getAdminDeclaration(".warning", "background")],
  ["admin primary button", getAdminDeclaration("button", "color"), getAdminDeclaration("button", "background")],
  ["admin secondary button", getAdminDeclaration(".secondary", "color"), getAdminDeclaration(".secondary", "background")],
  ["admin danger button", getAdminDeclaration(".danger", "color"), getAdminDeclaration(".danger", "background")],
  ["admin device metadata label", getAdminDeclaration("dl.meta dt", "color"), "#ffffff"],
  ["admin empty state", getAdminDeclaration(".empty", "color"), getAdminDeclaration(".empty", "background")],
  ["admin neutral status pill", getAdminDeclaration(".pill", "color"), getAdminDeclaration(".pill", "background")],
  ["admin pending status pill", getAdminDeclaration(".pill.pending", "color"), getAdminDeclaration(".pill.pending", "background")],
  ["admin suspended status pill", getAdminDeclaration(".pill.suspended", "color"), getAdminDeclaration(".pill.suspended", "background")],
  ["admin revoked status pill", getAdminDeclaration(".pill.revoked", "color"), getAdminDeclaration(".pill.revoked", "background")],
  ["admin approved status pill", getAdminDeclaration(".pill.approved", "color"), getAdminDeclaration(".pill.approved", "background")]
];

for (const [label, foregroundValue, backgroundValue] of adminPairs) {
  const foreground = resolveAdminColor(foregroundValue);
  const background = resolveAdminColor(backgroundValue);
  const ratio = contrastRatio(composite(foreground, background), background.rgb);
  const result = `${label}: ${ratio.toFixed(2)}:1`;
  console.log(result);
  if (ratio < 4.5) failures.push(result);
}

if (failures.length) {
  console.error("Kontras teks gagal WCAG AA (minimum 4.5:1):");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log("Pemeriksaan kontras teks lulus: seluruh pasangan normal-text yang ditetapkan memenuhi WCAG AA 4.5:1.");
}
