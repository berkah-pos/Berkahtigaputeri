import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = async (path) => readFile(new URL(path, import.meta.url), "utf8");

test("Child 4 migration adds order idempotency, Snap state and hashed receipt tokens", async () => {
  const sql = await read("../migrations/0003_midtrans_checkout.sql");
  assert.match(sql, /ALTER TABLE orders ADD COLUMN snap_state TEXT NOT NULL DEFAULT 'NOT_CREATED'/);
  assert.match(sql, /request_idempotency_key_hash/);
  assert.match(sql, /CREATE UNIQUE INDEX idx_orders_request_idempotency/);
  assert.match(sql, /CREATE TABLE receipt_tokens/);
  assert.match(sql, /token_hash TEXT NOT NULL UNIQUE/);
  assert.match(sql, /expires_at TEXT NOT NULL/);
  assert.doesNotMatch(sql, /receipt_token TEXT|token_value TEXT|LICENSE_PRIVATE_KEY/);
});

test("Production and TEST migration guards verify the Child 4 table and both migration records", async () => {
  const production = await read("../scripts/migrate-production-d1.sh");
  const testScript = await read("../scripts/migrate-test-d1.sh");
  for (const script of [production, testScript]) {
    assert.match(script, /receipt_tokens/);
    assert.match(script, /0001_initial\.sql/);
    assert.match(script, /0003_midtrans_checkout\.sql/);
  }
  assert.match(production, /EXPECTED_PRODUCTION_D1_ID/);
  assert.match(production, /EXPECTED_TEST_D1_ID/);
  assert.match(production, /EXPECTED_QRIS_D1_ID/);
  assert.match(testScript, /EXPECTED_TEST_D1_ID/);
  assert.match(testScript, /EXPECTED_PRODUCTION_D1_ID/);
});

test("TEST restore clears ephemeral receipt tokens and does not add them to the backup allowlist", async () => {
  const restore = await read("../scripts/restore-test-d1.sh");
  const readme = await read("../README.md");
  assert.match(restore, /DELETE FROM receipt_tokens;/);
  assert.match(restore, /request_rate_limit_events/);
  assert.match(readme, /receipt.token table is deliberately excluded from the weekly data backup|receipt tokens are deliberately excluded from the weekly data backup/i);
});
