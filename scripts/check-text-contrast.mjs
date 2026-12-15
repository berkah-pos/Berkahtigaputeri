import { readFile } from "node:fs/promises";
import path from "node:path";

const [globalCss, homepageSource, aiInsightSource] = await Promise.all([
  readFile(path.resolve("src/styles/global.css"), "utf8"),
  readFile(path.resolve("src/pages/index.astro"), "utf8"),
  readFile(path.resolve("src/pages/ai-insight.astro"), "utf8")
]);

function extractStyles(source, file) {
  const blocks = [...source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)]
    .map((match) => match[1]);
  if (blocks.length === 0) throw new Error("Blok style tidak ditemukan: " + file);
  return blocks.join("\n");
}

const homepageCss = extractStyles(homepageSource, "src/pages/index.astro");
const aiInsightCss = extractStyles(aiInsightSource, "src/pages/ai-insight.astro");

function splitSelectorList(value) {
  const selectors = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] === "(") depth += 1;
    else if (value[index] === ")") depth -= 1;
    else if (value[index] === "," && depth === 0) {
      selectors.push(value.slice(start, index).trim());
      start = index + 1;
    }
  }
  selectors.push(value.slice(start).trim());
  return selectors;
}

function getBlock(source, selector) {
  let matchingBlock = null;
  for (const match of source.matchAll(/([^{}]+)\\{([^{}]*)\\}/gs)) {
    if (splitSelectorList(match[1].trim()).includes(selector)) matchingBlock = match[2];
  }
  if (matchingBlock === null) throw new Error("Selector wajib tidak ditemukan: " + selector);
  return matchingBlock;
}

function getDeclaration(source, selector, property) {
  let declaration = null;
  const pattern = new RegExp("(?:^|;)\\s*" + property + "\\s*:\\s*([^;]+)");
  for (const match of source.matchAll(/([^{}]+)\\{([^{}]*)\\}/gs)) {
    if (!splitSelectorList(match[1].trim()).includes(selector)) continue;
    const found = match[2].match(pattern);
    if (found) declaration = found[1].trim();
  }
  if (declaration === null) {
    throw new Error("Deklarasi " + property + " tidak ditemukan pada " + selector);
  }
  return declaration;
}

function parseColor(value) {
  const normalized = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(normalized)) {
    return { rgb: [1, 3, 5].map((offset) => Number.parseInt(normalized.slice(offset, offset + 2), 16) / 255), alpha: 1 };
  }
  if (/^#[0-9a-f]{3}$/.test(normalized)) {
    return { rgb: [...normalized.slice(1)].map((part) => Number.parseInt(part + part, 16) / 255), alpha: 1 };
  }
  const functional = normalized.match(/^rgba?\(([^)]+)\)$/);
  if (functional) {
    const parts = functional[1].split(",").map((part) => Number(part.trim()));
    if (parts.length !== 3 && parts.length !== 4) throw new Error("Warna CSS tidak valid: " + value);
    if (parts.some((part) => !Number.isFinite(part))) throw new Error("Warna CSS tidak valid: " + value);
    return {
      rgb: parts.slice(0, 3).map((part) => part / 255),
      alpha: parts.length === 4 ? parts[3] : 1
    };
  }
  throw new Error("Format warna CSS belum didukung: " + value);
}

const rootBlock = getBlock(globalCss, ":root");
const variables = Object.fromEntries(
  [...rootBlock.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)].map((match) => [match[1], match[2].trim()])
);

function resolveColor(value) {
  const normalized = value.trim();
  const variable = normalized.match(/^var\((--[\w-]+)\)$/);
  if (!variable) return parseColor(normalized);
  if (!variables[variable[1]]) throw new Error("Variabel warna CSS tidak ditemukan: " + variable[1]);
  return resolveColor(variables[variable[1]]);
}

function colorTokens(value) {
  return value.match(/rgba?\([^)]+\)|var\(--[\w-]+\)|#[0-9a-f]{3,8}\b/gi) ?? [];
}

function lastColorToken(value, selector, property) {
  const tokens = colorTokens(value);
  if (tokens.length === 0) throw new Error("Warna tidak ditemukan pada " + selector + " (" + property + ")");
  return tokens[tokens.length - 1];
}

function composite(foreground, backgroundRgb) {
  return foreground.rgb.map((channel, index) =>
    foreground.alpha * channel + (1 - foreground.alpha) * backgroundRgb[index]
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

function toHex(rgb) {
  return "#" + rgb.map((channel) =>
    Math.round(Math.max(0, Math.min(1, channel)) * 255).toString(16).padStart(2, "0")
  ).join("");
}

function candidate(label, color) {
  return { label, rgb: color.rgb ?? color };
}

function gradientEndpoints(source, selector) {
  const declaration = getDeclaration(source, selector, "background");
  const tokens = colorTokens(declaration);
  if (tokens.length === 0) throw new Error("Warna latar tidak ditemukan pada " + selector);
  const base = resolveColor(tokens[tokens.length - 1]);
  const overlay = tokens.length > 1 ? resolveColor(tokens[0]) : parseColor("rgba(0,0,0,0)");
  return [
    candidate(selector + " base", base),
    candidate(selector + " gradient highlight endpoint", composite(overlay, base.rgb))
  ];
}

const paper = candidate("global paper", resolveColor("var(--paper)"));
const whiteSurface = candidate("global white surface", resolveColor("var(--surface)"));
const lime = resolveColor("var(--lime)");
const white = resolveColor("#ffffff");

const savingsSurfaces = gradientEndpoints(homepageCss, ".savings-results");
const savingsCardPaint = resolveColor(getDeclaration(homepageCss, ".savings-cost-card", "background"));
const savingsCardSurfaces = savingsSurfaces.map((surface) =>
  candidate(surface.label + " + savings-card translucent fill", composite(savingsCardPaint, surface.rgb))
);
const savingsVerdict = candidate(
  "savings verdict lime surface",
  resolveColor(getDeclaration(homepageCss, ".savings-verdict", "background"))
);
const homeAiSurfaces = gradientEndpoints(homepageCss, ".home-ai__card--level2");

const aiLevelSurface = candidate(
  "AI level-2 dark surface",
  resolveColor(getDeclaration(aiInsightCss, ".ai-level--dark", "background"))
);
const aiCardSurface = candidate(
  "AI dark card surface",
  resolveColor(getDeclaration(aiInsightCss, ".ai-card--dark", "background"))
);
const aiTrustSurface = candidate(
  "AI trust green surface",
  resolveColor(getDeclaration(aiInsightCss, ".ai-trust", "background"))
);
const aiTrustCardPaint = resolveColor(getDeclaration(aiInsightCss, ".ai-trust__grid article", "background"));
const aiTrustCardSurface = candidate(
  "AI trust card translucent fill",
  composite(aiTrustCardPaint, aiTrustSurface.rgb)
);
const aiDisclosurePaint = resolveColor(getDeclaration(aiInsightCss, ".ai-disclosure", "background"));
const aiDisclosureSurface = candidate(
  "AI disclosure translucent fill",
  composite(aiDisclosurePaint, aiTrustSurface.rgb)
);
const footerSurface = candidate(
  "site footer dark surface",
  resolveColor(getDeclaration(globalCss, ".site-footer", "background"))
);

const failures = [];

function checkText(file, source, selector, backgrounds) {
  const foregroundValue = getDeclaration(source, selector, "color");
  const foreground = resolveColor(foregroundValue);
  for (const background of backgrounds) {
    const renderedForeground = composite(foreground, background.rgb);
    const ratio = contrastRatio(renderedForeground, background.rgb);
    const result = file + " " + selector + ": " + toHex(renderedForeground) +
      " on " + toHex(background.rgb) + " (" + background.label + ") = " + ratio.toFixed(2) + ":1";
    console.log(result);
    if (ratio < 4.5) failures.push(result + " [minimum 4.5:1]");
  }
}

function checkFocus(file, source, selector, property, backgrounds, minimum = 3) {
  const value = getDeclaration(source, selector, property);
  const token = lastColorToken(value, selector, property);
  const color = resolveColor(token);
  for (const background of backgrounds) {
    const renderedColor = composite(color, background.rgb);
    const ratio = contrastRatio(renderedColor, background.rgb);
    const result = file + " " + selector + " " + property + ": " +
      toHex(renderedColor) + " vs " + toHex(background.rgb) +
      " (" + background.label + ") = " + ratio.toFixed(2) + ":1";
    console.log(result);
    if (ratio < minimum) failures.push(result + " [minimum " + minimum.toFixed(1) + ":1]");
  }
}

const globalTextChecks = [
  { selector: ".hero-note", backgrounds: [paper, candidate("lime surface", lime)] },
  { selector: ".illustration-note", backgrounds: [paper, candidate("lime surface", lime)] },
  { selector: ".dashboard-foot", backgrounds: [candidate("dashboard white surface", white)] },
  { selector: ".footer-bottom", backgrounds: [footerSurface] }
];
for (const check of globalTextChecks) {
  checkText("src/styles/global.css", globalCss, check.selector, check.backgrounds);
}

const homepageTextChecks = [
  { selector: ".savings-form__intro span", backgrounds: [whiteSurface] },
  { selector: ".savings-field em", backgrounds: [whiteSurface] },
  { selector: ".savings-field small", backgrounds: [whiteSurface] },
  { selector: ".savings-form__hint", backgrounds: [whiteSurface] },
  { selector: ".savings-input-wrap>span", backgrounds: [candidate("savings input light fill", resolveColor("#fbfcf9"))] },
  { selector: ".savings-cost-card span", backgrounds: savingsCardSurfaces },
  { selector: ".savings-cost-card small", backgrounds: savingsCardSurfaces },
  { selector: ".savings-results__label", backgrounds: savingsSurfaces },
  { selector: ".savings-results__period", backgrounds: savingsSurfaces },
  { selector: ".savings-break-even span", backgrounds: savingsSurfaces },
  { selector: ".savings-disclaimer", backgrounds: savingsSurfaces },
  { selector: ".savings-verdict__eyebrow", backgrounds: [savingsVerdict] },
  { selector: ".savings-verdict p", backgrounds: [savingsVerdict] },
  { selector: ".savings-product-note p", backgrounds: [candidate("product note light surface", resolveColor("#fbfdf6"))] },
  { selector: ".home-ai__card--level2 .home-ai__topline", backgrounds: homeAiSurfaces },
  { selector: ".home-ai__card--level2 p", backgrounds: homeAiSurfaces },
  { selector: ".home-ai__card--level2 a", backgrounds: homeAiSurfaces }
];
for (const check of homepageTextChecks) {
  checkText("src/pages/index.astro", homepageCss, check.selector, check.backgrounds);
}

const aiInsightTextChecks = [
  { selector: ".ai-level--dark .ai-section-heading p", backgrounds: [aiLevelSurface] },
  { selector: ".ai-card--dark .ai-card__eyebrow", backgrounds: [aiCardSurface] },
  { selector: ".ai-card--dark p", backgrounds: [aiCardSurface] },
  { selector: ".ai-card--dark li", backgrounds: [aiCardSurface] },
  { selector: ".ai-card--dark .ai-card__note", backgrounds: [aiCardSurface] },
  { selector: ".ai-trust .eyebrow", backgrounds: [aiTrustSurface] },
  { selector: ".ai-trust__intro p", backgrounds: [aiTrustSurface] },
  { selector: ".ai-trust__grid strong", backgrounds: [aiTrustCardSurface] },
  { selector: ".ai-trust__grid span", backgrounds: [aiTrustCardSurface] },
  { selector: ".ai-disclosure", backgrounds: [aiDisclosureSurface] },
  { selector: ".ai-disclosure strong", backgrounds: [aiDisclosureSurface] }
];
for (const check of aiInsightTextChecks) {
  checkText("src/pages/ai-insight.astro", aiInsightCss, check.selector, check.backgrounds);
}

const lightFocusSelector = ":where(a,button,input,select,textarea,summary,[tabindex]):focus-visible";
checkFocus("src/styles/global.css", globalCss, lightFocusSelector, "outline", [
  paper,
  whiteSurface,
  candidate("light green surface", resolveColor("var(--green-soft)"))
]);

const darkFocusSelector = ":where(.site-footer,.ai-level--dark,.ai-trust) :where(a,button,input,select,textarea,summary,[tabindex]):focus-visible";
checkFocus("src/styles/global.css", globalCss, darkFocusSelector, "outline", [
  footerSurface,
  aiLevelSurface,
  aiTrustSurface
]);
checkFocus("src/styles/global.css", globalCss, darkFocusSelector, "box-shadow", [
  paper,
  whiteSurface
]);

const savingsDarkFocus = ".savings-results :where(a,button,input,select,textarea,summary,[tabindex]):focus-visible";
const homeAiDarkFocus = ".home-ai__card--level2 :where(a,button,input,select,textarea,summary,[tabindex]):focus-visible";
checkFocus("src/pages/index.astro", homepageCss, savingsDarkFocus, "outline", savingsSurfaces);
checkFocus("src/pages/index.astro", homepageCss, savingsDarkFocus, "box-shadow", [
  paper,
  candidate("savings section light surface", resolveColor("#edf4e9"))
]);
checkFocus("src/pages/index.astro", homepageCss, homeAiDarkFocus, "outline", homeAiSurfaces);
checkFocus("src/pages/index.astro", homepageCss, homeAiDarkFocus, "box-shadow", [
  paper,
  candidate("savings section light surface", resolveColor("#edf4e9"))
]);

for (const selector of [":where(.savings-results,.home-ai__card--level2):focus-within"]) {
  checkFocus("src/pages/index.astro", homepageCss, selector, "outline", [
    paper,
    candidate("light green section surface", resolveColor("#edf4e9"))
  ]);
}

checkFocus("src/pages/index.astro", homepageCss, ".savings-input-wrap:focus-within", "outline", [
  candidate("savings input light fill", resolveColor("#fbfcf9")),
  whiteSurface,
  candidate("light green section surface", resolveColor("#edf4e9"))
]);
checkFocus("src/pages/index.astro", homepageCss, ".savings-field select:focus-visible", "outline", [
  candidate("savings select light fill", resolveColor("#fbfcf9")),
  whiteSurface,
  candidate("light green section surface", resolveColor("#edf4e9"))
]);

if (failures.length > 0) {
  console.error("Pemeriksaan kontras gagal:");
  for (const failure of failures) console.error("- " + failure);
  process.exitCode = 1;
} else {
  console.log("Pemeriksaan lulus: pasangan teks memenuhi WCAG AA 4.5:1 dan indikator fokus memenuhi minimum kontras 3:1.");
}
