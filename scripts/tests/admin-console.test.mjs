import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const page = await readFile(new URL("../../src/pages/admin.astro", import.meta.url), "utf8");
const script = await readFile(new URL("../../src/scripts/admin-console.js", import.meta.url), "utf8");
const monitoring = await readFile(new URL("../../src/scripts/admin-monitoring.js", import.meta.url), "utf8");
const admin = await readFile(new URL("../../worker/src/admin.ts", import.meta.url), "utf8");
const index = await readFile(new URL("../../worker/src/index.ts", import.meta.url), "utf8");
const headers = await readFile(new URL("../../public/_headers", import.meta.url), "utf8");

test("admin page is private, excluded from indexing, and separate from public navigation", () => {
  assert.match(page, /name="robots" content="noindex, nofollow, noarchive, nosnippet"/);
  assert.match(page, /id="auth-screen"/);
  assert.match(page, /id="owner-screen"/);
  assert.match(page, /id="logout-button"/);
  assert.match(page, /src="\.\.\/scripts\/admin-console\.js"/);
  assert.doesNotMatch(page, /<BaseLayout|primary-navigation|sitemap/i);
});

test("console calls only existing Worker admin endpoint contracts", () => {
  for (const path of [
    "/api/admin/enroll/start", "/api/admin/enroll/confirm", "/api/admin/login", "/api/admin/logout",
    "/api/admin/licenses", "/api/admin/audit", "/api/admin/monitoring", "/api/admin/config",
    "/api/admin/resend", "/api/admin/hwid-reset", "/api/admin/clock-recovery",
    "/api/admin/policies", "/api/admin/policies/history", "/api/admin/policies/validate",
    "/api/admin/policies/preview", "/api/admin/policies/apply"
  ]) {
    assert.ok(script.includes(path), "UI endpoint " + path);
    assert.ok(admin.includes('path === "' + path + '"') || admin.includes('path === "' + path + '"') ||
      path.endsWith("/licenses") || path.endsWith("/audit") || path.endsWith("/monitoring") || path.endsWith("/config"),
      "Worker contract " + path);
  }
  assert.match(index, /"GET \/api\/admin\/monitoring"/);
  assert.match(index, /"POST \/api\/admin\/clock-recovery"/);
  assert.match(index, /"POST \/api\/admin\/recovery\/request"/);
  assert.match(index, /"POST \/api\/admin\/recovery\/start"/);
  assert.match(index, /"POST \/api\/admin\/recovery\/confirm"/);
});

test("all console API calls use same-origin credentials, no-store, and CSRF on writes", () => {
  assert.match(script, /credentials:\s*"same-origin"/);
  assert.match(script, /cache:\s*"no-store"/);
  assert.match(script, /headers\.set\("X-CSRF-Token", state\.csrf\)/);
  assert.match(script, /csrf:\s*true/);
  assert.match(admin, /const write = method === "POST" \|\| method === "PUT"/);
  assert.match(admin, /requireSession\(request,env,write,now\)/);
});

test("browser console does not persist session, password, TOTP, recovery, or signed license material", () => {
  assert.doesNotMatch(script, /\b(?:localStorage|sessionStorage|indexedDB)\b/);
  assert.doesNotMatch(script, /\.innerHTML\s*=/);
  assert.match(script, /window\.addEventListener\("pagehide"/);
  assert.match(script, /state\.csrf = ""/);
  assert.match(script, /state\.recoveryCodes = null/);
  assert.match(script, /state\.licenseToken = ""/);
  assert.match(script, /copyOnce\(/);
});

test("initial KISS Admin defers self-service recovery UI but preserves the backend implementation", () => {
  for (const id of [
    'id="show-recovery-request-button"',
    'id="admin-recovery-request-form"',
    'id="account-recovery-panel"',
    'id="account-recovery-confirm-form"',
    'id="account-recovery-codes-panel"'
  ]) assert.ok(!page.includes(id), "deferred recovery UI must not be rendered: " + id);
  assert.doesNotMatch(script, /apiRequest\("\/api\/admin\/recovery\/(?:request|start|confirm)"/);
  assert.doesNotMatch(script, /function startAccountRecoveryFromFragment/);
  assert.match(script, /function discardDeferredRecoveryFragment/);
  assert.match(script, /window\.location\.hash\.startsWith\("#recover="/);
  assert.match(script, /window\.history\.replaceState\(null, "", window\.location\.pathname \+ window\.location\.search\)/);
  assert.match(index, /"POST \/api\/admin\/recovery\/request"/);
  assert.match(index, /"POST \/api\/admin\/recovery\/start"/);
  assert.match(index, /"POST \/api\/admin\/recovery\/confirm"/);
  assert.match(admin, /ADMIN_CREDENTIALS_RECOVERED/);
  assert.match(admin, /admin_sessions SET revoked_at/);
  assert.match(admin, /ADMIN_RECOVERY_EMAIL_SENT/);
  assert.ok(admin.includes("target_type='OWNER_EMAIL_HASH'"), "owner email is tracked by hash only");
  assert.ok(admin.includes("15 * 60 * 1000"), "recovery link/cooldown retains the 15-minute boundary");
});

test("initial owner console exposes only configuration, licence support, and audit", () => {
  assert.match(page, /data-view="config"/);
  assert.match(page, /data-view="licenses"/);
  assert.match(page, /data-view="audit"/);
  assert.doesNotMatch(page, /data-view="overview"|data-view="policies"/);
  const configSection = page.match(/<section class="admin-view" id="view-config"[^>]*>/)?.[0] || "";
  assert.ok(configSection, "initial config section exists");
  assert.doesNotMatch(configSection, /\shidden/);
  assert.match(page, /id="view-overview"[^>]*hidden/);
  assert.match(page, /id="view-policies"[^>]*hidden/);
  assert.match(script, /const INITIAL_ADMIN_VIEWS = new Set\(\["config", "licenses", "audit"\]\)/);
  const initialLoad = script.match(/async function loadAll\(\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.match(initialLoad, /loadLicenses\(\)/);
  assert.match(initialLoad, /loadAudit\(\)/);
  assert.match(initialLoad, /loadConfig\(\)/);
  assert.doesNotMatch(initialLoad, /loadMonitoring|loadPolicyLifecycle/);
});

test("license and audit rendering uses masked fields and omits raw audit payloads", () => {
  assert.match(script, /maskEmail\(license\.email_masked\)/);
  assert.match(script, /maskHwid\(license\.hwid_masked\)/);
  assert.doesNotMatch(script, /license\.email\b|license\.hwid\b/);
  assert.doesNotMatch(script, /entry\.old_value_json|entry\.new_value_json|entry\.alert_payload_json|entry\.actor_id/);
  assert.match(admin, /email_masked: maskEmail/);
  assert.match(admin, /hwid_masked: maskHwid/);
});

test("service monitoring reports unknown where evidence is absent and avoids rendering secret-bearing API fields", () => {
  assert.match(script, /"UNKNOWN"/);
  assert.match(script, /latest_health_record/);
  assert.match(script, /backup_runs/);
  assert.match(script, /cron_runs/);
  assert.match(script, /email_outbox/);
  assert.match(script, /webhook_events/);
  assert.doesNotMatch(script, /data\.(?:recovery_token|license_token|otpauth_uri|password_hash|totp_secret)/);
});

test("UI reauthentication forms match existing sensitive action contracts", () => {
  assert.match(page, /name="totp"/);
  assert.match(script, /body: \{ license_id: data\.license_id, new_hwid: data\.new_hwid, reason: data\.reason, totp: data\.totp \}/);
  assert.match(script, /body: \{ email: data\.email, hwid: data\.hwid, reason: data\.reason, totp: data\.totp \}/);
  assert.match(script, /price_monthly.*price_annual.*trial_days.*trial_enabled/);
});


test("Admin route headers enforce private no-store caching and a restrictive content security policy", () => {
  for (const route of ["/admin", "/admin/*"]) {
    const section = headers.split(route)[1]?.split(/\n\n/)[0] ?? "";
    assert.match(section, /Cache-Control: no-store, private/);
    assert.match(section, /X-Robots-Tag: noindex, nofollow, noarchive, nosnippet/);
    assert.match(section, /X-Frame-Options: DENY/);
    assert.match(section, /Content-Security-Policy: default-src 'none'/);
    assert.match(section, /frame-ancestors 'none'/);
  }
  const apiSection = headers.split("/api/admin/*")[1] ?? "";
  assert.match(apiSection, /Cache-Control: no-store, private/);
  assert.match(apiSection, /X-Content-Type-Options: nosniff/);
});

test("monitoring uses evidence-aware classification helpers for every operational indicator", () => {
  assert.match(script, /summarizeOutboxCounts/);
  assert.match(script, /summarizeWebhookCounts/);
  assert.match(script, /summarizeCronEvent/);
  assert.match(script, /summarizeBackupEvent/);
  assert.match(script, /summarizeHealthRecord/);
  assert.match(admin, /WHERE action LIKE 'BACKUP_%' ORDER BY created_at DESC LIMIT 10/);
  assert.match(admin, /WHERE action='WORKER_HEALTH' ORDER BY created_at DESC LIMIT 1/);
  assert.match(monitoring, /Catatan audit historis; bukan heartbeat realtime/);
  assert.match(monitoring, /event audit tercatat/i);
  assert.match(script, /Tidak ada health record khusus pada audit log/);
});

test("policy lifecycle UI uses authenticated validate/preview/apply/history routes and rollback-as-new-revision", () => {
  for (const path of [
    "/api/admin/policies", "/api/admin/policies/history",
    "/api/admin/policies/validate", "/api/admin/policies/preview", "/api/admin/policies/apply"
  ]) assert.ok(script.includes(path), "policy UI endpoint " + path);
  for (const selector of [
    'id="view-policies"', 'id="policy-preview-details"', 'id="policy-history-rows"',
    'id="policy-apply-form"', 'id="policy-totp"', 'id="policy-active-checksum"'
  ]) assert.ok(page.includes(selector), "deferred policy source view " + selector);
  assert.match(page, /id="view-policies"[^>]*hidden/);
  assert.doesNotMatch(page, /data-view="policies"/);
  assert.match(script, /INITIAL_ADMIN_VIEWS = new Set\(\["config", "licenses", "audit"\]\)/);
  assert.match(script, /Preview rollback/);
  assert.match(script, /Rollback as new revision from #/);
  assert.match(script, /SCHEDULED/);
  assert.match(script, /SUPERSEDED/);
  assert.match(script, /REJECTED/);
  assert.match(script, /ACTIVE/);
  assert.match(script, /idempotencyKey: newPolicyIdempotencyKey\(\)/);
  assert.match(script, /Coba lagi dengan idempotency key yang sama/);
  assert.match(script, /error\.code === "REVISION_CONFLICT"/);
  assert.match(script, /error\.code === "OWNER_ALERT_UNAVAILABLE"/);
  assert.match(script, /apiRequest\("\/api\/admin\/config"[\s\S]{0,140}method: "PUT"/);
  assert.match(script, /error\.code === "POLICY_API_REQUIRED"/);
});

test("owner pricing settings provide a simple save action with transient TOTP for sensitive values", () => {
  assert.match(page, /id="config-totp-field"/);
  assert.match(page, /Simpan perubahan/);
  assert.match(script, /syncConfigSaveTotpVisibility/);
  assert.ok(script.includes("body: { changes, totp }"));
  assert.match(script, /method: "PUT"/);
  assert.match(script, /csrf: true/);
  assert.match(script, /price_monthly", "price_annual", "trial_days", "trial_enabled/);
  const saveHandler = script.match(/\$\("#config-form"\)\.addEventListener\("submit",[\s\S]*?\n\}\);/)?.[0] || "";
  assert.match(saveHandler, /POLICY_API_REQUIRED/);
  assert.doesNotMatch(saveHandler, /createPolicyPreview\(changes\)/);
  assert.match(script, /config-totp/);
  assert.match(admin, /const write = method === "POST" \|\| method === "PUT"/);
  assert.match(admin, /if \(await policySchemaReady\(env\)\)/);
});

test("policy UI keeps TOTP transient and renders policy data with text nodes under no-store CSP", () => {
  assert.match(script, /cache:\s*"no-store"/);
  assert.match(script, /headers\.set\("X-CSRF-Token", state\.csrf\)/);
  assert.match(script, /\$\("#policy-totp"\)\.value = ""/);
  assert.match(script, /const totp = \$\("#policy-totp"\)\.value\.trim\(\)/);
  assert.doesNotMatch(script, /\b(?:localStorage|sessionStorage|indexedDB)\b/);
  assert.doesNotMatch(script, /\.innerHTML\s*=/);
  assert.doesNotMatch(page, /\sstyle=/);
  assert.match(page, /name="robots" content="noindex, nofollow, noarchive, nosnippet"/);
});
