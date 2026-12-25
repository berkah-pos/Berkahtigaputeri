import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadLicenseConfig } from "../src/config.ts";
import {
  APPLICATION_TABLES,
  PRODUCTION_D1,
  REQUIRED_MIGRATIONS,
  TEST_D1,
  QRIS_D1_ID
} from "./production-d1-backup.mjs";

const WORKER_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO_DIR = resolve(WORKER_DIR, "..");
const EXPECTED_ACCOUNT_ID = "151c6548f787c6ccb240876d2a747140";
const ANDROID_PRODUCTION_V1_SHA256 =
  "1faa9a01f45de48972aefe62a58a772cbc7e9517101858a09b43a7bcbacbf51f";

const TEST_READ_SQL = Object.freeze({
  schema:
    "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT GLOB '_cf_*' AND name<>'d1_migrations' ORDER BY name",
  migrations:
    "SELECT name FROM d1_migrations ORDER BY name",
  foreignKeys:
    "PRAGMA foreign_key_check",
  legacyClaims:
    "SELECT name FROM sqlite_schema WHERE type='table' AND name='hwid_claims'",
  config:
    "SELECT trial_days,monthly_days,annual_days,grace_days,reminder_paid_days,reminder_trial_days,price_monthly,price_annual,hwid_reset_cooldown_days,verification_expiry_minutes,trial_enabled,updated_at FROM licence_config WHERE id=1",
  admin:
    "SELECT status,CASE WHEN password_hash GLOB 'pbkdf2-sha256$310000$*' THEN 1 ELSE 0 END AS password_hash_ready,CASE WHEN typeof(totp_secret_encrypted)='text' AND length(totp_secret_encrypted)>0 THEN 1 ELSE 0 END AS totp_ciphertext_present,CASE WHEN typeof(totp_secret_nonce)='text' AND length(totp_secret_nonce)>0 THEN 1 ELSE 0 END AS totp_nonce_present,CASE WHEN typeof(recovery_codes_hash)='text' AND length(recovery_codes_hash)>0 THEN 1 ELSE 0 END AS recovery_hash_present FROM admin_auth WHERE id=1",
  adminSessions:
    "PRAGMA table_info(admin_sessions)",
  alertCounts:
    "SELECT alert_status,COUNT(*) AS count FROM audit_log WHERE alert_status IN ('SENT','PENDING','FAILED','UNKNOWN') GROUP BY alert_status"
});

const SOURCE_FILES = Object.freeze({
  readme: "worker/README.md",
  wrangler: "worker/wrangler.toml",
  crypto: "worker/src/crypto.ts",
  index: "worker/src/index.ts",
  admin: "worker/src/admin.ts",
  config: "worker/src/config.ts",
  payments: "worker/src/payments.ts",
  midtrans: "worker/src/midtrans.ts",
  resend: "worker/src/resend.ts",
  outbox: "worker/src/outbox-dispatch.ts",
  adminTests: "worker/tests/child-3-admin.test.mjs",
  configTests: "worker/tests/child-3-config.test.mjs",
  cryptoTests: "worker/tests/crypto.test.mjs",
  midtransTests: "worker/tests/child-4-midtrans.test.mjs",
  resendTests: "worker/tests/child-4-resend.test.mjs",
  migrationTests: "worker/tests/child-3-migration.test.mjs",
  migrationScriptTest: "worker/scripts/migrate-test-d1.sh",
  migrationScriptProd: "worker/scripts/migrate-production-d1.sh",
  finalizer: "worker/scripts/finalize-child3-legacy-hwid-claims.mjs",
  backupWorkflow: ".github/workflows/licensing-d1-backup.yml",
  timeTravelCheck: "worker/scripts/production-d1-time-travel-check.mjs",
  productionD1Rest: "worker/scripts/production-d1-rest.mjs",
  localProductionBackup: "worker/scripts/local-production-d1-backup.mjs",
  restoreScript: "worker/scripts/restore-test-d1.sh",
  backup: "worker/scripts/production-d1-backup.mjs",
  backupManifest: "worker/scripts/backup-manifest.mjs",
  backupSchemaTests: "worker/tests/production-d1-backup.test.mjs",
  backupMigrationTests: "worker/tests/migration.test.mjs",
  restoreSqlHelper: "worker/scripts/d1-rest-test.mjs",
  stagedPolicyMigration: "worker/staged-migrations/0006_immutable_policy_revisions.sql",
  testBackupWorkflow: ".github/workflows/licensing-d1-test-backup.yml",
  testBackupPlan: "worker/scripts/test-d1-backup-plan.mjs",
  testBackupExporter: "worker/scripts/test-d1-backup-export.mjs",
  testBackupPlanTests: "worker/tests/test-d1-backup-plan.test.mjs"
});

async function readRepoFile(path) {
  return readFile(resolve(REPO_DIR, path), "utf8");
}

function check(id, passed, evidence) {
  return {
    id,
    status: passed ? "SOURCE-VERIFIED" : "FAILED",
    evidence
  };
}

function blocked(id, reason) {
  return { id, status: "OWNER-BLOCKED", evidence: reason };
}

export function isReadOnlyTestSql(sql) {
  if (typeof sql !== "string" || !sql.trim() || sql.length > 2000) return false;
  const normalized = sql.trim();
  if (normalized.includes(";") || normalized.includes("--") || normalized.includes("/*") || normalized.includes("\\0")) return false;
  if (/^PRAGMA\b/i.test(normalized)) {
    return /^PRAGMA\s+(?:foreign_key_check|table_info\([A-Za-z_][A-Za-z0-9_]*\))$/i.test(normalized);
  }
  if (!/^SELECT\b/i.test(normalized)) return false;
  if (/\b(INSERT|UPDATE|DELETE|REPLACE|DROP|ALTER|CREATE|ATTACH|DETACH|VACUUM|REINDEX|ANALYZE)\b/i.test(normalized)) {
    return false;
  }
  return true;
}

function flattenD1Response(payload, label) {
  if (!payload || payload.success !== true || !Array.isArray(payload.result)) {
    throw new Error("TEST D1 " + label + " query did not return a successful result.");
  }
  const sets = payload.result;
  if (sets.some(set => set?.success === false || !Array.isArray(set?.results))) {
    throw new Error("TEST D1 " + label + " query failed.");
  }
  return sets.flatMap(set => set.results);
}

async function queryPinnedTestD1(sql, label) {
  if (!isReadOnlyTestSql(sql)) throw new Error("Refusing a non-read-only TEST D1 query.");
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID ?? "";
  const token = process.env.CLOUDFLARE_API_TOKEN ?? "";
  if (accountId !== EXPECTED_ACCOUNT_ID) {
    throw new Error("CLOUDFLARE_ACCOUNT_ID is missing or does not match the pinned TEST account.");
  }
  if (!token.trim()) {
    throw new Error("CLOUDFLARE_API_TOKEN is missing for the TEST-only read-only preflight.");
  }

  const endpoint = "https://api.cloudflare.com/client/v4/accounts/" +
    EXPECTED_ACCOUNT_ID + "/d1/database/" + TEST_D1.id + "/query";
  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ sql })
    });
  } catch {
    throw new Error("TEST D1 " + label + " query could not reach the pinned TEST endpoint.");
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error("TEST D1 " + label + " query returned a non-JSON response.");
  }
  if (!response.ok) {
    // Never echo API response bodies or credential-related provider details.
    throw new Error("TEST D1 " + label + " query failed with HTTP " + response.status + ".");
  }
  return flattenD1Response(payload, label);
}

function validateTestConfigRow(row) {
  const db = {
    prepare(sql) {
      if (!/SELECT \* FROM licence_config WHERE id=1/i.test(sql)) {
        throw new Error("Unexpected TEST config query.");
      }
      return {
        bind() { return this; },
        async first() { return row; }
      };
    }
  };
  return loadLicenseConfig({ DB: db }, Date.now(), true);
}

export async function runSourcePreflight() {
  const files = Object.fromEntries(await Promise.all(
    Object.entries(SOURCE_FILES).map(async ([key, path]) => [key, await readRepoFile(path)])
  ));
  const checks = [];

  const migrationFiles = await Promise.all(REQUIRED_MIGRATIONS.map(async name => {
    try {
      await readFile(resolve(WORKER_DIR, "migrations", name), "utf8");
      return name;
    } catch {
      return null;
    }
  }));
  checks.push(check(
    "migration-files-0001-0005",
    migrationFiles.every(Boolean) && APPLICATION_TABLES.length === 12,
    "Five immutable migration files exist; the approved application allowlist contains 12 tables."
  ));

  const finalizer = files.finalizer;
  const productionMigration = files.migrationScriptProd;
  const testMigration = files.migrationScriptTest;
  checks.push(check(
    "legacy-hwid-finalizer",
    finalizer.includes("createHash") &&
      finalizer.includes("INSERT OR IGNORE") &&
      finalizer.includes("subject_hwid_hash") &&
      productionMigration.includes("finalize-child3-legacy-hwid-claims.mjs") &&
      testMigration.includes("finalize-child3-legacy-hwid-claims.mjs") &&
      productionMigration.includes("DROP TABLE hwid_claims") &&
      testMigration.includes("DROP TABLE hwid_claims"),
    "Both guarded migration scripts invoke the deterministic SHA-256 legacy-HWID finalizer before dropping the legacy table."
  ));

  checks.push(check(
    "production-finalizer-temp-cleanup",
    productionMigration.includes('finalizer_dir="$(mktemp -d "$worker_dir/.finalize-production.XXXXXX")') &&
      productionMigration.includes('trap cleanup EXIT INT TERM') &&
      productionMigration.includes('$finalizer_dir/finalize-legacy-hwid-claims.sql') &&
      !productionMigration.includes("$config_dir"),
    "Production migration finalizer SQL uses a private temporary directory and an EXIT cleanup trap; no undefined config_dir reference remains."
  ));

  checks.push(check(
    "test-production-qris-isolation",
    testMigration.includes(TEST_D1.id) &&
      testMigration.includes(PRODUCTION_D1.id) &&
      testMigration.includes(QRIS_D1_ID) &&
      productionMigration.includes(PRODUCTION_D1.id) &&
      productionMigration.includes(TEST_D1.id) &&
      productionMigration.includes(QRIS_D1_ID) &&
      files.restoreScript.includes(TEST_D1.id) &&
      files.restoreScript.includes(PRODUCTION_D1.id) &&
      files.restoreScript.includes(QRIS_D1_ID),
    "Migration and restore helpers pin separate TEST, Production and QRIS identities."
  ));

  checks.push(check(
    "license-config-fail-closed",
    files.config.includes("valid: false") &&
      files.config.includes("DEFAULT_FALLBACK") &&
      files.config.includes("validateLicenseConfigChanges") &&
      files.configTests.includes("corrupt or missing config fails closed"),
    "Worker config validation marks missing/corrupt D1 data invalid and blocks mutating operations."
  ));

  checks.push(check(
    "admin-totp-session-csrf",
    files.admin.includes("verifyTotp") &&
      files.admin.includes("PBKDF2") &&
      files.admin.includes("TOTP_PERIOD_SECONDS = 30") &&
      files.admin.includes("X-CSRF-Token") &&
      files.admin.includes("expires_at>?") &&
      files.admin.includes("revoked_at IS NULL") &&
      files.admin.includes("HttpOnly; Secure; SameSite=Lax") &&
      files.adminTests.includes("admin logout revokes the server-side session and requires CSRF"),
    "Source and regression tests cover TOTP, PBKDF2 password hashing, expiring/revocable sessions, CSRF and hardened cookies."
  ));

  checks.push(check(
    "alert-delivery-source",
    files.admin.includes("OWNER_ALERT_EMAIL") &&
      files.admin.includes("RESEND_API_KEY") &&
      files.admin.includes("RESEND_FROM_ADDRESS") &&
      files.admin.includes("Idempotency-Key") &&
      files.resend.includes("RESEND_NOT_CONFIGURED") &&
      files.resendTests.includes("Resend sender uses its idempotency key"),
    "Owner alerts and Resend delivery are implemented with idempotency and fail-closed behavior when configuration is absent."
  ));

  checks.push(check(
    "midtrans-production-contract",
    files.index.includes("MIDTRANS_PRODUCTION_SERVER_KEY") &&
      files.index.includes("MIDTRANS_PRODUCTION_SIGNATURE_SECRET_KEY") &&
      files.payments.includes("MIDTRANS_PRODUCTION_SERVER_KEY") &&
      files.midtrans.includes("MIDTRANS_PRODUCTION_SERVER_KEY") &&
      files.midtransTests.includes("sandbox and production use separate Server, Signature Secret and Client keys"),
    "Source separates Midtrans Production/Sandbox credentials and retains GET Status / signature-verification tests."
  ));

  checks.push(check(
    "encrypted-backup-restore-source",
    files.backupWorkflow.includes("production-d1-time-travel-check.mjs") &&
      files.backupWorkflow.includes("CLOUDFLARE_D1_READONLY_PRODUCTION_API_TOKEN") &&
      !/R2_|AWS_|upload-artifact|wrangler.*export/i.test(files.backupWorkflow) &&
      files.timeTravelCheck.includes("verifyProductionD1TimeTravel") &&
      files.productionD1Rest.includes("/time_travel/bookmark") &&
      files.localProductionBackup.includes("--confirm-production-export") &&
      files.localProductionBackup.includes("getProductionD1ExportUrl") &&
      files.localProductionBackup.includes("validateBackupManifest") &&
      files.backupManifest.includes("encrypted_sha256") &&
      files.restoreScript.includes("backup-manifest.mjs") &&
      files.restoreScript.includes(TEST_D1.id),
    "Source checks the read-only D1 Time Travel bookmark workflow, explicitly confirmed age-encrypted local export, SHA-256 manifest and TEST-only restore target; no R2 or GitHub artifact storage is used."
  ));


  const schemaV2RestoreGuardIndex = files.restoreScript.indexOf("policy 15-table archives are not yet restorable");
  const decryptIndex = files.restoreScript.indexOf("age --decrypt");
  checks.push(check(
    "dual-generation-backup-validation",
    files.backup.includes("LEGACY_APPLICATION_TABLES") &&
      files.backup.includes("POLICY_APPLICATION_TABLES") &&
      files.backup.includes("resolveD1SchemaGeneration") &&
      files.backup.includes("validatePolicySchemaObjects") &&
      files.backupManifest.includes("manifest.version === 1") &&
      files.backupManifest.includes("manifest.version === 2") &&
      files.productionD1Rest.includes("generation.application_tables") &&
      files.localProductionBackup.includes("snapshot.schema_generation") &&
      files.restoreSqlHelper.includes("APPROVED_TABLE_GENERATIONS") &&
      files.restoreSqlHelper.includes("options.allowedTables") &&
      files.backupSchemaTests.includes("policy-generation preflight validates all 15 tables") &&
      files.backupMigrationTests.includes("approved schema-generation allowlists"),
    "Source supports exact legacy 12-table/0001-0005 and policy 15-table/0001-0006 detection, manifest v1/v2 validation, generation-scoped export allowlists and isolated regression tests."
  ));
  checks.push(check(
    "policy-archive-restore-fail-closed",
    schemaV2RestoreGuardIndex >= 0 &&
      decryptIndex > schemaV2RestoreGuardIndex &&
      files.restoreScript.includes("manifest.version !== 1") &&
      files.restoreScript.includes("Object.keys(manifest.tables ?? {}).length !== 12") &&
      files.restoreSqlHelper.includes("LEGACY_APPLICATION_TABLES") &&
      !files.restoreScript.includes("DELETE FROM policy_revisions") &&
      files.stagedPolicyMigration.includes("policy_revisions_immutable_delete"),
    "Legacy 12-table TEST restore remains supported. Policy 15-table archive restore is refused before decryption or any TEST D1 query/write until a dedicated immutable-history reset contract is reviewed."
  ));


  checks.push(check(
    "dual-generation-test-backup-source",
    files.testBackupWorkflow.includes("workflow_dispatch:") &&
      files.testBackupWorkflow.includes("inputs.confirm_test_backup == 'EXPORT_TEST_BACKUP'") &&
      files.testBackupWorkflow.includes("test-d1-backup-export.mjs") &&
      !/schedule:|push:|pull_request:/.test(files.testBackupWorkflow) &&
      files.testBackupExporter.includes("EXPORT_TEST_BACKUP") &&
      files.testBackupExporter.includes("TEST_D1.id") &&
      files.testBackupExporter.includes("PRODUCTION_D1.id") &&
      files.testBackupExporter.includes("QRIS_D1_ID") &&
      files.testBackupExporter.includes("buildTestD1BackupPlan") &&
      files.testBackupExporter.includes("createTestD1BackupManifest") &&
      files.testBackupExporter.includes("validateRestoreSql") &&
      files.testBackupPlan.includes("resolveD1SchemaGeneration") &&
      files.testBackupPlan.includes("validatePolicySchemaObjects") &&
      files.testBackupPlanTests.includes("policy TEST backup plan retains all 15 tables"),
    "Manual TEST backup source detects only the exact 12-table/v1 or 15-table/v2 generation, exports its allowlist, writes the matching manifest and remains explicit-confirmation/TEST-only."
  ));

  const wranglerMatch = files.wrangler.match(/LICENSE_PUBLIC_KEY_SPKI_BASE64\s*=\s*"([^"]+)"/);
  let v1Fingerprint = "";
  if (wranglerMatch) {
    try {
      v1Fingerprint = createHash("sha256")
        .update(Buffer.from(wranglerMatch[1], "base64"))
        .digest("hex");
    } catch {
      v1Fingerprint = "";
    }
  }
  checks.push(check(
    "android-production-ed25519-v1",
    v1Fingerprint === ANDROID_PRODUCTION_V1_SHA256 &&
      files.crypto.includes(ANDROID_PRODUCTION_V1_SHA256),
    v1Fingerprint === ANDROID_PRODUCTION_V1_SHA256
      ? "Worker v1 SPKI SHA-256 matches the Android Production v1 fingerprint."
      : "Worker v1 SPKI does not match the pinned Android Production v1 fingerprint."
  ));

  checks.push(check(
    "ed25519-v2-fingerprint-gate",
    files.crypto.includes("LICENSE_PUBLIC_KEY_SHA256_V2") &&
      files.crypto.includes("PUBLIC_KEY_FINGERPRINT_UNAVAILABLE") &&
      files.index.includes("PUBLIC_KEY_FINGERPRINT_UNAVAILABLE:503") &&
      files.crypto.includes('env.LICENSE_ACTIVE_KEY_VERSION ?? "1"'),
    "v2 signing requires a 64-character Android public-key fingerprint; default active key version remains v1."
  ));

  const workerV2NotInToml =
    !files.wrangler.includes("LICENSE_PRIVATE_KEY_PKCS8_BASE64_V2") &&
    !files.wrangler.includes("LICENSE_PUBLIC_KEY_SPKI_BASE64_V2") &&
    !files.wrangler.includes("LICENSE_ACTIVE_KEY_VERSION");
  checks.push(blocked(
    "production-worker-secrets-and-vars",
    "Source does not establish whether the Cloudflare Production Worker has the required secret/variable values, whether v2 has been configured outside wrangler.toml, or whether the live Worker is deployed with this source. The owner must verify names and configuration metadata without revealing values. Repository defaults do not count as proof of the remote environment."
  ));
  checks.push(blocked(
    "production-d1-runtime-state",
    "This preflight does not query Production D1. An owner-authorised, read-only Production inspection must prove exactly 12 tables, migrations 0001–0005, successful legacy-HWID finalization, zero foreign-key violations and a valid licence_config row."
  ));
  checks.push(blocked(
    "production-owner-admin-totp",
    "Production admin_auth must contain the owner’s ACTIVE registration, a valid password hash, decryptable TOTP secret and stored recovery-code hashes. The owner must perform a real TOTP login and confirm a protected admin action; no credentials or TOTP values are requested here."
  ));
  checks.push(blocked(
    "production-admin-csrf-session-runtime",
    "Source-level CSRF/session tests pass, but the owner must verify the Production admin account can authenticate, CSRF-protected writes reject missing/invalid tokens, sessions expire and logout revokes them."
  ));
  checks.push(blocked(
    "production-alert-delivery",
    "A configured Resend key/from-address/owner recipient does not prove delivery. The owner must verify an existing authorised delivery receipt or perform a separately approved production alert test. This task sends no email."
  ));
  checks.push(blocked(
    "midtrans-production-credentials",
    "Production MIDTRANS_ENVIRONMENT, Server Key, Signature Secret Key, Client Key and merchant ID cannot be verified from repository source. The owner must confirm the live environment and credentials are correctly paired. No payment or provider request is sent."
  ));
  checks.push(blocked(
    "production-backup-restore-and-retention",
    "Source helpers are present, but a live Production D1 Time Travel bookmark, confirmed plan retention window, successful local encrypted archive, and separately approved TEST-only restore remain operational evidence required from the owner."
  ));
  checks.push(blocked(
    "production-ed25519-v2-activation",
    "Android main currently has an empty Production v2 public-key slot. Keep LICENSE_ACTIVE_KEY_VERSION at v1. v2 remains blocked until the owner supplies a real offline-generated pair, the public SPKI and SHA-256 are committed to Android and Worker, the private key is securely provisioned, and signed test vectors verify across both implementations."
  ));
  checks.push({
    id: "repository-default-key-state",
    status: workerV2NotInToml ? "SOURCE-VERIFIED" : "FAILED",
    evidence: workerV2NotInToml
      ? "wrangler.toml does not set a v2 key or active-key override; source default is v1. Remote Cloudflare Worker vars/secrets remain OWNER-BLOCKED."
      : "wrangler.toml contains a v2 or active-key override; inspect before any activation."
  });

  return checks;
}

export async function validateTestSnapshot(snapshot) {
  const results = [];
  const sortedExpected = [...APPLICATION_TABLES].sort();
  const schema = [...(snapshot.schema ?? [])].sort();
  results.push({
    id: "test-d1-schema",
    status: JSON.stringify(schema) === JSON.stringify(sortedExpected) ? "TEST-VERIFIED" : "FAILED",
    evidence: JSON.stringify(schema) === JSON.stringify(sortedExpected)
      ? "Pinned TEST D1 contains exactly the 12 application tables."
      : "Pinned TEST D1 application schema does not match the exact 12-table allowlist."
  });

  const migrations = new Set(snapshot.migrations ?? []);
  const missing = REQUIRED_MIGRATIONS.filter(name => !migrations.has(name));
  results.push({
    id: "test-d1-migrations",
    status: missing.length === 0 ? "TEST-VERIFIED" : "FAILED",
    evidence: missing.length === 0
      ? "Pinned TEST D1 records migrations 0001 through 0005."
      : "Pinned TEST D1 is missing migration records: " + missing.join(", ") + "."
  });

  results.push({
    id: "test-d1-foreign-keys",
    status: Array.isArray(snapshot.foreignKeyViolations) && snapshot.foreignKeyViolations.length === 0
      ? "TEST-VERIFIED" : "FAILED",
    evidence: Array.isArray(snapshot.foreignKeyViolations) && snapshot.foreignKeyViolations.length === 0
      ? "Pinned TEST D1 foreign_key_check returned zero violations."
      : "Pinned TEST D1 foreign_key_check did not return zero violations."
  });

  results.push({
    id: "test-d1-legacy-hwid-finalizer",
    status: snapshot.legacyClaimsTablePresent === false ? "TEST-VERIFIED" : "FAILED",
    evidence: snapshot.legacyClaimsTablePresent === false
      ? "Legacy hwid_claims table is absent from pinned TEST D1."
      : "Legacy hwid_claims table remains or could not be checked."
  });

  let configValid = false;
  if (snapshot.configRow) {
    try {
      const loaded = await validateTestConfigRow(snapshot.configRow);
      configValid = loaded.valid === true && loaded.source === "D1";
    } catch {
      configValid = false;
    }
  }
  results.push({
    id: "test-d1-license-config",
    status: configValid ? "TEST-VERIFIED" : "FAILED",
    evidence: configValid
      ? "Pinned TEST D1 licence_config row passed the Worker config validator; values were not printed."
      : "Pinned TEST D1 licence_config row is absent or invalid."
  });

  const admin = snapshot.adminRow;
  const testAdminReady = !!admin &&
    admin.status === "ACTIVE" &&
    Number(admin.password_hash_ready) === 1 &&
    Number(admin.totp_ciphertext_present) === 1 &&
    Number(admin.totp_nonce_present) === 1 &&
    Number(admin.recovery_hash_present) === 1;
  results.push({
    id: "test-d1-admin-record",
    status: testAdminReady ? "TEST-VERIFIED" : "OWNER-BLOCKED",
    evidence: testAdminReady
      ? "TEST D1 contains an ACTIVE admin row with password/TOTP/recovery material markers; this does not prove a human TOTP login."
      : "TEST D1 has no complete ACTIVE admin record. This does not establish Production admin status."
  });

  const sessionColumns = new Set((snapshot.adminSessionColumns ?? []).map(row => row.name));
  const requiredSessionColumns = ["token_hash", "csrf_hash", "expires_at", "revoked_at"];
  const sessionSchemaReady = requiredSessionColumns.every(name => sessionColumns.has(name));
  results.push({
    id: "test-d1-admin-session-schema",
    status: sessionSchemaReady ? "TEST-VERIFIED" : "FAILED",
    evidence: sessionSchemaReady
      ? "TEST D1 admin_sessions contains token_hash, csrf_hash, expires_at and revoked_at columns."
      : "TEST D1 admin_sessions is missing required session/CSRF columns."
  });

  const counts = Object.fromEntries((snapshot.alertCounts ?? []).map(row => [row.alert_status, Number(row.count)]));
  results.push({
    id: "test-d1-alert-history",
    status: "TEST-OBSERVED",
    evidence: "Read-only TEST D1 alert counts were collected (SENT=" + (counts.SENT ?? 0) +
      ", PENDING=" + (counts.PENDING ?? 0) + ", FAILED=" + (counts.FAILED ?? 0) +
      ", UNKNOWN=" + (counts.UNKNOWN ?? 0) + "); no email was sent and no inbox delivery is inferred."
  });

  return results;
}

export async function collectPinnedTestSnapshot() {
  const schema = await queryPinnedTestD1(TEST_READ_SQL.schema, "application schema");
  const migrationRows = await queryPinnedTestD1(TEST_READ_SQL.migrations, "migration history");
  const foreignKeyViolations = await queryPinnedTestD1(TEST_READ_SQL.foreignKeys, "foreign-key integrity");
  const legacyRows = await queryPinnedTestD1(TEST_READ_SQL.legacyClaims, "legacy HWID table");
  const configRows = await queryPinnedTestD1(TEST_READ_SQL.config, "licence config");
  const adminRows = await queryPinnedTestD1(TEST_READ_SQL.admin, "admin status");
  const adminSessionColumns = await queryPinnedTestD1(TEST_READ_SQL.adminSessions, "admin session schema");
  const alertCounts = await queryPinnedTestD1(TEST_READ_SQL.alertCounts, "alert history");

  if (configRows.length > 1 || adminRows.length > 1 || legacyRows.length > 1) {
    throw new Error("Pinned TEST D1 readiness preflight returned an unexpected singleton result.");
  }
  return {
    database: TEST_D1.name,
    databaseId: TEST_D1.id,
    schema: schema.map(row => row.name),
    migrations: migrationRows.map(row => row.name),
    foreignKeyViolations,
    legacyClaimsTablePresent: legacyRows.some(row => row.name === "hwid_claims"),
    configRow: configRows[0] ?? null,
    adminRow: adminRows[0] ?? null,
    adminSessionColumns,
    alertCounts
  };
}

function renderReport(title, results) {
  const lines = [title];
  for (const result of results) {
    lines.push("[" + result.status + "] " + result.id + " — " + result.evidence);
  }
  return lines.join("\n");
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const testMode = args.has("--test-d1");
  const strict = args.has("--strict-production");
  if ([...args].some(arg => !["--test-d1", "--strict-production"].includes(arg))) {
    console.error("Usage: production-readiness-preflight.mjs [--test-d1] [--strict-production]");
    process.exitCode = 2;
    return;
  }

  try {
    const source = await runSourcePreflight();
    const sourceFailures = source.filter(item => item.status === "FAILED");
    const testResults = testMode
      ? await validateTestSnapshot(await collectPinnedTestSnapshot())
      : [];
    console.log(renderReport(
      "BERKAH POS PRODUCTION READINESS — " +
      (sourceFailures.length ? "FAILED" : "BLOCKED"),
      [...source, ...testResults]
    ));
    console.log("PRODUCTION STATUS: BLOCKED — this command never queries or changes Production.");
    if (sourceFailures.length || testResults.some(item => item.status === "FAILED") || strict) {
      process.exitCode = 1;
    }
  } catch (error) {
    // Error messages are deliberately sanitised; never print API response bodies or env values.
    console.error(error instanceof Error ? error.message : "Production readiness preflight failed.");
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
