import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const page = readFileSync(
  new URL("../src/pages/admin/perangkat.astro", import.meta.url),
  "utf8"
);

test("visible status text has separate atomic polite and assertive announcement channels", () => {
  assert.match(page, /<div id="status" class="status" aria-live="off">/);
  assert.match(page, /id="status-announcement"[^>]*role="status"[^>]*aria-live="polite"[^>]*aria-atomic="true"/);
  assert.match(page, /id="error-announcement"[^>]*role="alert"[^>]*aria-live="assertive"[^>]*aria-atomic="true"/);
  assert.match(page, /const target = error \? errorAnnouncementBox : statusAnnouncementBox/);
  assert.match(page, /const inactive = error \? statusAnnouncementBox : errorAnnouncementBox/);
  assert.match(page, /window\.clearTimeout\(announcementTimer\)/);
  assert.match(page, /target\.textContent = message/);
});

test("large changing registry and audit content are not announced as whole live regions", () => {
  const registry = page.match(/<div id="devices-output"[^>]*>/)?.[0] ?? "";
  const audit = page.match(/<pre id="audit-output"[^>]*>/)?.[0] ?? "";
  assert.ok(registry.length > 0);
  assert.ok(audit.length > 0);
  assert.doesNotMatch(registry, /aria-live|role="alert"|role="status"/);
  assert.doesNotMatch(audit, /aria-live|role="alert"|role="status"/);
  assert.match(audit, /tabindex="0"/);
  assert.match(audit, /aria-label="Riwayat audit administratif untuk toko yang dipilih"/);
  assert.match(page, /setStatus\("Registri perangkat berhasil dimuat untuk "[\s\S]*?devices\.length \+ " perangkat tersedia\."/);
  assert.match(page, /setStatus\("Audit administratif dimuat\. " \+ events\.length \+ " catatan tersedia\."/);
});

test("keyboard focus is restored to stable destinations after login, logout, and destructive updates", () => {
  assert.match(page, /<h2 id="login-title" tabindex="-1">/);
  assert.match(page, /<h2 id="context-title" tabindex="-1">/);
  assert.match(page, /<h2 id="invite-title" tabindex="-1">/);
  assert.match(page, /<h2 id="registry-title" tabindex="-1">/);
  assert.match(page, /focusElementById\("context-title"\)/);
  assert.match(page, /focusElementById\("login-title"\)/);
  assert.match(page, /focusElementById\("invite-title"\)/);
  assert.equal((page.match(/focusElementById\("registry-title"\);\s*const refreshed = await loadSelectedStore\(\);/g) ?? []).length, 3);
  assert.match(page, /function focusElementById\(id\)[\s\S]*?target\.focus\(\)/);
});

test("visible focus indicators cover all interactive controls and programmatic heading targets", () => {
  assert.match(page, /:where\(button,input,select,textarea,a\[href\],\[tabindex\]\):focus-visible\{outline:3px solid #276b4a;outline-offset:3px\}/);
  assert.match(page, /h2\[tabindex="-1"\]:focus\{outline:3px solid #276b4a;outline-offset:5px/);
});

test("tenant accounts are routed away from the administrative registry with an accessible denial state", () => {
  assert.match(page, /id="restricted-access"[^>]*aria-labelledby="restricted-title"/);
  assert.match(page, /<h2 id="restricted-title" tabindex="-1">/);
  assert.match(page, /id="restricted-logout"[^>]*type="button"/);
  assert.match(page, /payload\.user\.role !== "PLATFORM_ADMIN"/);
  assert.match(page, /result\.user\.role !== "PLATFORM_ADMIN"/);
  assert.match(page, /focusElementById\("restricted-title"\)/);
  assert.match(page, /id="status-announcement"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(page, /id="error-announcement"[^>]*role="alert"[^>]*aria-live="assertive"/);
  assert.match(page, /Portal baca stok dan riwayat transaksi belum tersedia/);
});


test("Licence ID controls expose only the two read permissions", () => {
  assert.match(page, /id="licence-check-form"/);
  assert.match(page, /id="licence-check-id"/);
  assert.match(page, /id="issue-licence"/);
  assert.match(page, /api\("licences\/check"/);
  assert.match(page, /"READ_INVENTORY"/);
  assert.match(page, /"READ_TRANSACTIONS"/);
  assert.doesNotMatch(page, /activationSecret|activationReference|purchaseReference/);
});
