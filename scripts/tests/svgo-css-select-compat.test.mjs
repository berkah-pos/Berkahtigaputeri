import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { optimize } from "svgo";

const require = createRequire(import.meta.url);

function installedVersion(packageName) {
  let directory = dirname(require.resolve(packageName));
  while (directory !== dirname(directory)) {
    const manifestPath = join(directory, "package.json");
    if (existsSync(manifestPath)) {
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
      if (manifest.name === packageName) return manifest.version;
    }
    directory = dirname(directory);
  }
  throw new Error("Unable to resolve installed package " + packageName);
}

test("Astro SVG selector dependency chain remains on the audited versions", () => {
  assert.equal(installedVersion("astro"), "7.5.3");
  assert.equal(installedVersion("svgo"), "4.1.0");
  assert.equal(installedVersion("css-select"), "7.0.0");
  assert.equal(installedVersion("domutils"), "4.1.2");
  assert.equal(installedVersion("domhandler"), "6.0.1");
  assert.equal(installedVersion("css-what"), "8.1.0");
  assert.equal(installedVersion("nth-check"), "3.0.1");
  assert.equal(installedVersion("boolbase"), "2.0.0");
});

test("SVGO inlineStyles resolves a scoped SVG class and attribute selector", () => {
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg">',
    "<style>.container > rect.marked[data-state=ready] { fill: #123456; }</style>",
    '<g class="container"><rect class="marked" data-state="ready" width="10" height="10"/></g>',
    "</svg>"
  ].join("");
  const result = optimize(svg, { plugins: [{ name: "inlineStyles" }] });
  assert.match(result.data, /style="fill:#123456"/);
  assert.doesNotMatch(result.data, /<style/);
});
