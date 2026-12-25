import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const guide = await readFile(new URL("../../src/pages/panduan.astro", import.meta.url), "utf8");

test("public Demo Mode guide states the real entitlement and trusted-clock boundary", () => {
  assert.match(guide, /Mode Demo tidak menerbitkan atau menyimulasikan lisensi/);
  assert.match(guide, /lisensi asli yang valid berstatus <code>ACTIVE<\/code> atau <code>TRIAL_ACTIVE<\/code>/);
  assert.match(guide, /pemeriksaan jam tepercaya yang siap/);
  assert.match(guide, /Kasir, checkout, dan operasi tulis tetap terkunci/);
  assert.match(guide, /perubahan selama demonstrasi hanya menyentuh database demo yang terpisah/);
});

test("public Demo Mode guide describes the available synthetic read-only preview", () => {
  assert.match(guide, /dashboard, katalog, dan histori transaksi sintetis/);
  assert.match(guide, /AI Insight Level 1–2/);
  assert.match(guide, /Kasir\/checkout serta operasi tulis tetap memerlukan lisensi asli yang valid dan jam tepercaya/);
});

test("public Demo Mode guide does not promise full unlicensed POS workflow access", () => {
  assert.doesNotMatch(guide, /membuka alur POS dengan produk serta transaksi sintetis/);
  assert.doesNotMatch(guide, /Anda dapat mencoba layar POS, dashboard, dan analisis Level 1–2/);
});
