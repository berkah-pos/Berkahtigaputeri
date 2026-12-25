import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = async path => readFile(new URL(path, import.meta.url), "utf8");

test("Child 4 migration adds checkout idempotency and provider state before Child 3 convergence", async () => {
  const checkout = await read("../migrations/0003_midtrans_checkout.sql");
  const final = await read("../migrations/0004_child3_config_admin.sql");
  const p0 = await read("../migrations/0005_child04_payload_hash_refund_timestamp.sql");
  assert.match(checkout, /ALTER TABLE orders ADD COLUMN snap_state TEXT NOT NULL DEFAULT 'NOT_CREATED'/);
  assert.match(checkout, /request_idempotency_key_hash/);
  assert.match(checkout, /CREATE UNIQUE INDEX idx_orders_request_idempotency/);
  assert.match(checkout, /CREATE TABLE receipt_tokens/);
  assert.match(checkout, /token_hash TEXT NOT NULL UNIQUE/);
  assert.match(checkout, /expires_at TEXT NOT NULL/);
  assert.match(final, /receipt_token_hash TEXT/);
  assert.match(final, /receipt_token_expires_at TEXT/);
  assert.match(final, /DROP TABLE receipt_tokens/);
  assert.doesNotMatch(final, /receipt_token TEXT|token_value TEXT|LICENSE_PRIVATE_KEY/);
  assert.match(p0, /ADD COLUMN order_payload_hash TEXT/);
  assert.match(p0, /ADD COLUMN refund_at TEXT/);
  assert.doesNotMatch(p0, /CREATE TABLE/);
});

test("TEST policy migration overlays staged 0006 while Production remains on legacy 0001–0005", async () => {
  const testMigration = await read("../scripts/migrate-test-d1.sh");
  const productionMigration = await read("../scripts/migrate-production-d1.sh");
  const stagedPolicyMigration = await read("../staged-migrations/0006_immutable_policy_revisions.sql");
  const workflow = await read("../../.github/workflows/licensing-d1-test-migration.yml");
  const productionConfig = await read("../wrangler.toml");
  await assert.rejects(read("../migrations/0006_immutable_policy_revisions.sql"), /ENOENT/);

  for (const migration of [
    "0001_initial.sql", "0002_email_outbox_delivery_metadata.sql",
    "0003_midtrans_checkout.sql", "0004_child3_config_admin.sql",
    "0005_child04_payload_hash_refund_timestamp.sql"
  ]) {
    assert.ok(testMigration.includes(migration));
    assert.ok(productionMigration.includes(migration));
  }

  assert.ok(testMigration.includes("staged-migrations/0006_immutable_policy_revisions.sql"));
  assert.match(testMigration, /migration_dir_relative/);
  assert.ok(testMigration.includes('migrations_dir = "$migration_dir_relative"'));
  assert.ok(testMigration.includes("validate-test-d1-policy-schema.mjs"));
  assert.match(testMigration, /15-table/);
  assert.match(testMigration, /APPLY_TEST_POLICY_MIGRATION/);
  assert.match(testMigration, /EXPECTED_TEST_D1_ID/);
  assert.match(testMigration, /EXPECTED_PRODUCTION_D1_ID/);
  assert.match(testMigration, /EXPECTED_QRIS_D1_ID/);

  assert.doesNotMatch(productionMigration, /0006_immutable_policy_revisions/);
  assert.doesNotMatch(productionMigration, /APPLY_TEST_POLICY_MIGRATION/);
  assert.match(productionMigration, /exactly 12 application tables/);
  assert.ok(stagedPolicyMigration.includes("CREATE TABLE policy_revisions"));
  assert.ok(stagedPolicyMigration.includes("CREATE TABLE policy_revision_events"));
  assert.ok(stagedPolicyMigration.includes("CREATE TABLE policy_active_revisions"));

  assert.match(workflow, /workflow_dispatch/);
  assert.ok(workflow.includes("if: github.ref == 'refs/heads/main'"));
  assert.match(workflow, /APPLY_TEST_POLICY_MIGRATION/);
  assert.match(workflow, /environment: licensing-d1-test-migration/);
  assert.match(workflow, /c482177c-fcbf-4082-abcc-f8e868a4347b/);
  assert.match(workflow, /bb2eb170-a0e0-4efa-b29f-3b1ed61f029c/);
  assert.doesNotMatch(workflow, /wrangler.*deploy/i);

  assert.match(productionConfig, /database_id = "bb2eb170-a0e0-4efa-b29f-3b1ed61f029c"/);
  assert.doesNotMatch(productionConfig, /c482177c-fcbf-4082-abcc-f8e868a4347b/);
});

test("TEST runtime Wrangler config is isolated to the pinned TEST D1 and has no public route", async () => {
  const testConfig = await read("../wrangler.test.toml");
  const productionConfig = await read("../wrangler.toml");
  assert.match(testConfig, /name = "berkah-pos-licensing-test-runtime"/);
  assert.match(testConfig, /workers_dev = false/);
  assert.match(testConfig, /binding = "DB"/);
  assert.match(testConfig, /database_name = "berkah-pos-licensing-test"/);
  assert.match(testConfig, /database_id = "c482177c-fcbf-4082-abcc-f8e868a4347b"/);
  assert.doesNotMatch(testConfig, /bb2eb170-a0e0-4efa-b29f-3b1ed61f029c|3ec94ad0-ed54-413c-82a8-3bc274e68b81/);
  assert.doesNotMatch(testConfig, /^routes?\s*=|workers\.dev|workers_dev\s*=\s*true/im);
  assert.doesNotMatch(testConfig, /RESEND_API_KEY|MIDTRANS|LICENSE_PRIVATE_KEY|ADMIN_TOTP/);
  assert.match(productionConfig, /database_id = "bb2eb170-a0e0-4efa-b29f-3b1ed61f029c"/);
  assert.doesNotMatch(productionConfig, /c482177c-fcbf-4082-abcc-f8e868a4347b/);
});

test("policy-15 TEST restore remains fail-closed until owner-authorized remote lifecycle acceptance", async () => {
  const restore = await read("../scripts/restore-test-d1.sh");
  const endpoint = await read("../src/test-restore.ts");
  const workerConfig = await read("../wrangler.test-restore.toml");
  assert.match(restore, /policy 15-table archives are not yet restorable/);
  assert.match(restore, /TEST-only immutable-policy reset contract/);
  assert.match(restore, /CONFIRM_TEST_D1_OVERWRITE/);
  assert.match(restore, /EXPECTED_TEST_D1_ID/);
  assert.match(endpoint, /RESTORE_DB/);
  assert.match(endpoint, /TEST_RESTORE_TOKEN/);
  assert.match(endpoint, /RESTORE_OUTCOME_UNCONFIRMED/);
  assert.match(workerConfig, /workers_dev = false/);
  assert.match(workerConfig, /binding = "RESTORE_DB"/);
  assert.match(workerConfig, /c482177c-fcbf-4082-abcc-f8e868a4347b/);
  assert.doesNotMatch(workerConfig, /routes\s*=|bb2eb170-a0e0-4efa-b29f-3b1ed61f029c|3ec94ad0-ed54-413c-82a8-3bc274e68b81/);
});

test("receipt token is stored only as a hash on the order and is not a separate final table", async () => {
  const final = await read("../migrations/0004_child3_config_admin.sql");
  assert.match(final, /ALTER TABLE orders ADD COLUMN receipt_token_hash TEXT/);
  assert.match(final, /CREATE UNIQUE INDEX idx_orders_receipt_token_hash/);
  assert.match(final, /DROP TABLE receipt_tokens/);
  assert.doesNotMatch(final, /CREATE TABLE receipt_tokens/);
});

test("TEST restore runner uses loopback-only preflight, encrypted local decode and explicit one-time confirmation", async () => {
  const endpoint = await read("../src/test-restore.ts");
  const config = await read("../wrangler.test-restore.toml");
  const runner = await read("../scripts/restore-test-d1-policy-v2.mjs");
  const contract = await read("../scripts/test-d1-restore-contract.mjs");
  assert.match(endpoint, /__test\/restore\/v2\/preflight/);
  assert.match(endpoint, /async function readOnlyPreflight/);
  assert.match(endpoint, /RESTORE_PREFLIGHT_UNAVAILABLE/);
  assert.match(config, /binding = "RESTORE_DB"/);
  assert.match(config, /workers_dev = false/);
  assert.match(config, /\\[secrets\\]\\s+required = \\["TEST_RESTORE_TOKEN"\\]/);
  assert.match(runner, /TEST_RESTORE_TOKEN/);
  assert.match(runner, /validateLoopbackRestoreUrl/);
  assert.match(runner, /age/);
  assert.match(runner, /mkdtemp/);
  assert.match(runner, /finally/);
  assert.match(runner, /--confirm-initial-import/);
  assert.match(runner, /RESTORE_POSTCHECK_UNCONFIRMED/);
  assert.doesNotMatch(runner, /wrangler.*deploy/i);
  assert.match(contract, /LEGACY_RESTORE_COLUMNS/);
  assert.match(contract, /maxRequestBodyBytes: 16 \* 1024 \* 1024/);
});

test("Production Time Travel and local encrypted archive support the two approved schema generations", async () => {
  const workflow = await read("../../.github/workflows/licensing-d1-backup.yml");
  const localBackup = await read("../scripts/local-production-d1-backup.mjs");
  const rest = await read("../scripts/production-d1-rest.mjs");
  const allowlist = await read("../scripts/production-d1-backup.mjs");
  const restore = await read("../scripts/restore-test-d1.sh");
  assert.match(workflow, /cron: "0 19/);
  assert.match(workflow, /production-d1-time-travel-check\.mjs/);
  assert.match(workflow, /CLOUDFLARE_D1_READONLY_PRODUCTION_API_TOKEN/);
  assert.doesNotMatch(workflow, /R2_|AWS_|upload-artifact|wrangler.*export/i);
  for (const table of [
    "customers","orders","licenses","verification_tokens","reminders_log","audit_log",
    "licence_config","admin_auth","webhook_events","admin_sessions","email_outbox","clock_recovery_tokens"
  ]) assert.ok(allowlist.includes('"' + table + '"'), "Production allowlist is missing " + table);
  assert.match(rest, /tables: \[\.\.\.generation\.application_tables\]/);
  assert.match(allowlist, /LEGACY_APPLICATION_TABLES/);
  assert.match(allowlist, /POLICY_APPLICATION_TABLES/);
  assert.match(allowlist, /resolveD1SchemaGeneration/);
  assert.match(localBackup, /--confirm-production-export/);
  assert.match(localBackup, /"--encrypt"/);
  assert.match(localBackup, /validateBackupManifest/);
  assert.match(restore, /CONFIRM_TEST_D1_OVERWRITE/);
  assert.match(restore, /0005_child04_payload_hash_refund_timestamp\.sql/);
  assert.match(restore, /order_payload_hash/);
  assert.match(restore, /refund_at/);
  assert.match(restore, /idx_orders_refund_at/);
  assert.match(restore, /exactly 12 application tables/);
  assert.match(restore, /foreign_key_check/);
  assert.doesNotMatch(restore, /DELETE FROM receipt_tokens/);
});
