import test from "node:test";
import assert from "node:assert/strict";
import {
  runSourcePreflight,
  isReadOnlyTestSql,
  validateTestSnapshot
} from "../scripts/production-readiness-preflight.mjs";
import {
  APPLICATION_TABLES,
  REQUIRED_MIGRATIONS
} from "../scripts/production-d1-backup.mjs";

const validConfig = () => ({
  trial_days:7,
  monthly_days:30,
  annual_days:365,
  grace_days:3,
  reminder_paid_days:"[7,3,1,0]",
  reminder_trial_days:"[3,1,0]",
  price_monthly:99900,
  price_annual:999000,
  hwid_reset_cooldown_days:30,
  verification_expiry_minutes:30,
  trial_enabled:1,
  updated_at:"2026-12-20T00:00:00.000Z",
  updated_by:"SYSTEM"
});

const validSnapshot = () => ({
  schema:[...APPLICATION_TABLES],
  migrations:[...REQUIRED_MIGRATIONS],
  foreignKeyViolations:[],
  legacyClaimsTablePresent:false,
  configRow:validConfig(),
  adminRow:{
    status:"ACTIVE",
    password_hash_ready:1,
    totp_ciphertext_present:1,
    totp_nonce_present:1,
    recovery_hash_present:1
  },
  adminSessionColumns:["token_hash","csrf_hash","expires_at","revoked_at"].map(name=>({name})),
  alertCounts:[{alert_status:"SENT",count:2},{alert_status:"PENDING",count:1}]
});

test("TEST D1 readiness SQL accepts only one SELECT or PRAGMA statement",()=>{
  assert.equal(isReadOnlyTestSql("SELECT name FROM sqlite_schema"),true);
  assert.equal(isReadOnlyTestSql("PRAGMA foreign_key_check"),true);
  for(const sql of [
    "UPDATE licence_config SET trial_enabled=0",
    "DELETE FROM orders",
    "INSERT INTO audit_log(id) VALUES('x')",
    "DROP TABLE hwid_claims",
    "SELECT 1; DELETE FROM orders",
    "SELECT 1 -- comment",
    "SELECT 1 /* comment */",
    "PRAGMA writable_schema=ON",
    "PRAGMA foreign_keys=OFF",
    "",
    "CREATE TABLE x(id INTEGER)"
  ]) assert.equal(isReadOnlyTestSql(sql),false,sql);
});

test("TEST readiness reports 12-table schema, migration 0001-0005, finalizer, valid config, admin markers and session schema",async()=>{
  const results=await validateTestSnapshot(validSnapshot());
  for(const id of [
    "test-d1-schema",
    "test-d1-migrations",
    "test-d1-foreign-keys",
    "test-d1-legacy-hwid-finalizer",
    "test-d1-license-config",
    "test-d1-admin-record",
    "test-d1-admin-session-schema"
  ]) {
    const item=results.find(result=>result.id===id);
    assert.ok(item,id);
    assert.equal(item.status,"TEST-VERIFIED",id);
  }
  const alert=results.find(result=>result.id==="test-d1-alert-history");
  assert.equal(alert.status,"TEST-OBSERVED");
  assert.match(alert.evidence,/no email was sent/);
});

test("TEST readiness fails closed on schema, migration, FK, finalizer and config failures",async()=>{
  const snapshot=validSnapshot();
  snapshot.schema.pop();
  snapshot.migrations.pop();
  snapshot.foreignKeyViolations=[{table:"orders"}];
  snapshot.legacyClaimsTablePresent=true;
  snapshot.configRow.trial_days=0;
  const results=await validateTestSnapshot(snapshot);
  for(const id of [
    "test-d1-schema",
    "test-d1-migrations",
    "test-d1-foreign-keys",
    "test-d1-legacy-hwid-finalizer",
    "test-d1-license-config"
  ]) {
    assert.equal(results.find(result=>result.id===id).status,"FAILED",id);
  }
});

test("absence of an active TEST admin record does not infer a Production admin state",async()=>{
  const snapshot=validSnapshot();
  snapshot.adminRow=null;
  const results=await validateTestSnapshot(snapshot);
  const admin=results.find(result=>result.id==="test-d1-admin-record");
  assert.equal(admin.status,"OWNER-BLOCKED");
  assert.match(admin.evidence,/does not establish Production admin status/);
});

test("source readiness proves Android v1 fingerprint and keeps Production v2 OWNER-BLOCKED by default",async()=>{
  const results=await runSourcePreflight();
  const failed=results.filter(result=>result.status==="FAILED");
  assert.deepEqual(failed,[]);
  assert.equal(results.find(result=>result.id==="android-production-ed25519-v1").status,"SOURCE-VERIFIED");
  assert.equal(results.find(result=>result.id==="ed25519-v2-fingerprint-gate").status,"SOURCE-VERIFIED");
  assert.equal(results.find(result=>result.id==="repository-default-key-state").status,"SOURCE-VERIFIED");
  assert.equal(results.find(result=>result.id==="production-ed25519-v2-activation").status,"OWNER-BLOCKED");
  assert.equal(results.find(result=>result.id==="production-owner-admin-totp").status,"OWNER-BLOCKED");
  assert.equal(results.find(result=>result.id==="production-d1-runtime-state").status,"OWNER-BLOCKED");
});


test("manual readiness workflow is isolated to pinned TEST D1 and uses a dedicated read-only Environment token",async()=>{
  const fs = await import("node:fs/promises");
  const workflow = await fs.readFile(new URL("../../.github/workflows/licensing-production-readiness-test.yml",import.meta.url),"utf8");
  assert.match(workflow,/workflow_dispatch/);
  assert.match(workflow,/refs\/heads\/main/);
  assert.match(workflow,/CHECK_TEST_READINESS/);
  assert.match(workflow,/licensing-d1-readiness-test/);
  assert.match(workflow,/CLOUDFLARE_D1_READONLY_TEST_API_TOKEN/);
  assert.match(workflow,/CLOUDFLARE_ACCOUNT_ID/);
  assert.doesNotMatch(workflow,/bb2eb170-a0e0-4efa-b29f-3b1ed61f029c/);
  assert.doesNotMatch(workflow,/PRODUCTION_D1_DATABASE_ID/);
  assert.doesNotMatch(workflow,/wrangler.*migrations apply|wrangler.*deploy|age --decrypt|api\.resend\.com|api\.midtrans\.com/i);
});


test("Production runtime prerequisites remain OWNER-BLOCKED until independent owner evidence exists", async () => {
  const results = await runSourcePreflight();
  const byId = new Map(results.map(result => [result.id, result]));
  const requiredOwnerGates = [
    "production-worker-secrets-and-vars",
    "production-d1-runtime-state",
    "production-owner-admin-totp",
    "production-admin-csrf-session-runtime",
    "production-alert-delivery",
    "midtrans-production-credentials",
    "production-backup-restore-and-retention",
    "production-ed25519-v2-activation"
  ];
  for (const id of requiredOwnerGates) {
    assert.equal(byId.get(id)?.status, "OWNER-BLOCKED", id);
  }
  assert.equal(byId.get("android-production-ed25519-v1")?.status, "SOURCE-VERIFIED");
  assert.equal(byId.get("ed25519-v2-fingerprint-gate")?.status, "SOURCE-VERIFIED");
  assert.equal(byId.get("repository-default-key-state")?.status, "SOURCE-VERIFIED");
});

test("readiness source recognizes dual-generation backup validation and deliberately fail-closed policy restore", async () => {
  const results = await runSourcePreflight();
  const byId = new Map(results.map(result => [result.id, result]));
  assert.equal(byId.get("dual-generation-backup-validation")?.status, "SOURCE-VERIFIED");
  assert.equal(byId.get("policy-archive-restore-fail-closed")?.status, "SOURCE-VERIFIED");
  assert.equal(byId.get("dual-generation-test-backup-source")?.status, "SOURCE-VERIFIED");

  // Runtime TEST readiness remains bound to the currently established legacy
  // 12-table / 0001-0005 environment until migration 0006 is separately applied.
  const liveTestResults = await validateTestSnapshot(validSnapshot());
  assert.equal(byId.get("migration-files-0001-0005")?.status, "SOURCE-VERIFIED");
  assert.equal(liveTestResults.find(item => item.id === "test-d1-schema")?.status, "TEST-VERIFIED");
  assert.equal(liveTestResults.find(item => item.id === "test-d1-migrations")?.status, "TEST-VERIFIED");
});

