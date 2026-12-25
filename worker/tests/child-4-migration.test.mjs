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

test("final schema migrates the transitional receipt table into orders and uses exactly 12 tables", async () => {
  const testMigration = await read("../scripts/migrate-test-d1.sh");
  const productionMigration = await read("../scripts/migrate-production-d1.sh");
  for (const script of [testMigration, productionMigration]) {
    assert.match(script, /0003_midtrans_checkout\.sql/);
    assert.match(script, /0004_child3_config_admin\.sql/);
    assert.match(script, /0005_child04_payload_hash_refund_timestamp\.sql/);
    assert.match(script, /exactly 12 application tables/);
    assert.match(script, /CONFIRM_/);
    assert.doesNotMatch(script, /CREATE TABLE receipt_tokens/);
  }
  assert.match(testMigration, /EXPECTED_TEST_D1_ID/);
  assert.match(testMigration, /EXPECTED_PRODUCTION_D1_ID/);
  assert.match(productionMigration, /EXPECTED_PRODUCTION_D1_ID/);
  assert.match(productionMigration, /EXPECTED_TEST_D1_ID/);
});

test("receipt token is stored only as a hash on the order and is not a separate final table", async () => {
  const final = await read("../migrations/0004_child3_config_admin.sql");
  assert.match(final, /ALTER TABLE orders ADD COLUMN receipt_token_hash TEXT/);
  assert.match(final, /CREATE UNIQUE INDEX idx_orders_receipt_token_hash/);
  assert.match(final, /DROP TABLE receipt_tokens/);
  assert.doesNotMatch(final, /CREATE TABLE receipt_tokens/);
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
