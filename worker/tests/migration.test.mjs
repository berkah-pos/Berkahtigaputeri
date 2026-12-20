import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const migration = name => readFileSync(new URL("../migrations/" + name, import.meta.url), "utf8");
const expectedTables = [
  "admin_auth", "admin_sessions", "audit_log", "clock_recovery_tokens",
  "customers", "email_outbox", "licence_config", "licenses", "orders",
  "reminders_log", "verification_tokens", "webhook_events"
].sort();

function createMigratedDatabase() {
  const db = new DatabaseSync(":memory:");
  db.exec(migration("0001_initial.sql"));
  db.exec(migration("0002_email_outbox_delivery_metadata.sql"));
  db.exec(migration("0003_midtrans_checkout.sql"));
  db.exec(migration("0004_child3_p0_schema.sql"));
  return db;
}

test("ordered Child 1/3/4 migrations converge to exactly twelve Child 3 tables", () => {
  const db = createMigratedDatabase();
  try {
    const actual = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    ).all().map(row => row.name);
    assert.deepEqual(actual, expectedTables);

    const outboxColumns = db.prepare("PRAGMA table_info(email_outbox)").all().map(row => row.name);
    for (const column of [
      "dedupe_key", "template", "recipient_hash", "payload_json_minimal",
      "status", "attempts", "next_retry_at", "created_at", "sent_at", "last_error_code"
    ]) assert.ok(outboxColumns.includes(column), column);

    const outboxForeignKeys = db.prepare("PRAGMA foreign_key_list(email_outbox)").all();
    assert.ok(outboxForeignKeys.some(row =>
      row.table === "verification_tokens" && row.from === "trial_verification_id"
    ));

    const indexes = new Set(db.prepare(
      "SELECT name FROM sqlite_master WHERE type='index'"
    ).all().map(row => row.name));
    for (const index of [
      "idx_email_outbox_dedupe_key",
      "idx_orders_request_idempotency",
      "idx_licenses_one_trial_per_hwid",
      "idx_licenses_hwid_status_exp",
      "idx_audit_one_trial_claim_per_hwid"
    ]) assert.ok(indexes.has(index), index);

    const config = Object.fromEntries(db.prepare(
      "SELECT config_key,value_json FROM licence_config"
    ).all().map(row => [row.config_key, JSON.parse(row.value_json)]));
    assert.deepEqual(config, {
      trial_days: 7,
      monthly_days: 30,
      annual_days: 365,
      grace_days: 3,
      reminder_paid_days: [7, 3, 1, 0],
      reminder_trial_days: [3, 1, 0],
      price_monthly: 99900,
      price_annual: 999000,
      hwid_reset_cooldown_days: 30,
      verification_expiry_minutes: 30,
      trial_enabled: true
    });
    const fkViolations = db.prepare("PRAGMA foreign_key_check").all();
    assert.equal(fkViolations.length, 0);
  } finally {
    db.close();
  }
});

test("Child 3 migration preserves legacy trial claims, receipts and verification rows", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(migration("0001_initial.sql"));
    db.exec(migration("0002_email_outbox_delivery_metadata.sql"));
    db.exec(migration("0003_midtrans_checkout.sql"));

    const now = "2026-12-20T00:00:00.000Z";
    const hwidWithLicense = "a".repeat(64);
    const hwidClaimOnly = "b".repeat(64);
    db.prepare(
      "INSERT INTO customers(id,store_name,email,whatsapp,hwid,created_at,updated_at) VALUES(?,?,?,?,?,?,?)"
    ).run("c1", "Store", "owner@example.com", "", hwidWithLicense, now, now);
    db.prepare(
      "INSERT INTO customers(id,store_name,email,whatsapp,hwid,created_at,updated_at) VALUES(?,?,?,?,?,?,?)"
    ).run("c2", "Store 2", "owner2@example.com", "", hwidClaimOnly, now, now);

    db.prepare(
      "INSERT INTO hwid_claims(hwid,customer_id,claim_type,created_at) VALUES(?,?,?,?)"
    ).run(hwidWithLicense, "c1", "TRIAL_ISSUED", now);
    db.prepare(
      "INSERT INTO hwid_claims(hwid,customer_id,claim_type,created_at) VALUES(?,?,?,?)"
    ).run(hwidClaimOnly, "c2", "TRIAL_ISSUED", now);

    db.prepare(
      "INSERT INTO licenses(id,customer_id,order_id,payload,license_file,plan,modules,issued,exp,status,entitlement_type,created_at) " +
      "VALUES(?,?,NULL,?,?,'COMPLETE','[\"COMPLETE\"]',?,?,'ACTIVE','TRIAL',?)"
    ).run("l1", "c1", "{}", "legacy.payload", "2026-12-20", "2026-12-27", now);

    db.prepare(
      "INSERT INTO trial_verifications(id,customer_id,email,hwid,token_hash,code_hmac,token_generation,status,created_at,expires_at,token_expires_at,send_attempts,failed_code_attempts,delivery_state) " +
      "VALUES(?,?,?,?,?,?,1,'PENDING',?,?,?,1,0,'QUEUED')"
    ).run("v1", "c1", "owner@example.com", hwidWithLicense, "1".repeat(64), "2".repeat(64),
      now, "2026-12-21T00:00:00.000Z", "2026-12-20T00:30:00.000Z");

    db.prepare(
      "INSERT INTO orders(id,customer_id,term,amount_rupiah,currency,payment_status,created_at,updated_at,provider_transaction_id) " +
      "VALUES(?,?, 'MONTHLY',99900,'IDR','PENDING',?,?,NULL)"
    ).run("o1", "c1", now, now);

    db.prepare(
      "INSERT INTO receipt_tokens(id,order_id,token_hash,created_at,expires_at) VALUES(?,?,?,?,?)"
    ).run("r1", "o1", "3".repeat(64), now, "2026-12-21T00:00:00.000Z");

    db.exec(migration("0004_child3_p0_schema.sql"));

    const licenseRows = db.prepare(
      "SELECT hwid,license_plan,status FROM licenses ORDER BY id"
    ).all();
    assert.equal(licenseRows.length, 2);
    assert.ok(licenseRows.some(row => row.hwid === hwidWithLicense && row.license_plan === "TRIAL" && row.status === "ACTIVE"));
    assert.ok(licenseRows.some(row => row.hwid === hwidClaimOnly && row.license_plan === "TRIAL" && row.status === "CLAIM_ONLY"));

    const verification = db.prepare("SELECT id,status FROM verification_tokens WHERE id='v1'").get();
    assert.deepEqual(verification, { id: "v1", status: "PENDING" });

    const order = db.prepare("SELECT idempotency_key,receipt_token_hash,receipt_token_expires_at,price_snapshot,term_days_snapshot,payment_state FROM orders WHERE id='o1'").get();
    assert.equal(order.receipt_token_hash, "3".repeat(64));
    assert.equal(order.receipt_token_expires_at, "2026-12-21T00:00:00.000Z");
    assert.equal(order.price_snapshot, 99900);
    assert.equal(order.term_days_snapshot, 30);
    assert.equal(order.payment_state, "PENDING");
    assert.equal(order.idempotency_key, null);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('hwid_claims','trial_verifications','reminders','request_rate_limit_events','receipt_tokens')").get().n, 0);
    assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
  } finally {
    db.close();
  }
});

test("backup exports only the canonical twelve application tables at 02:00 WIB", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/licensing-d1-backup.yml", import.meta.url), "utf8");
  assert.match(workflow, /cron: "0 19 \* \* \*"/);
  for (const table of expectedTables) assert.match(workflow, new RegExp("--table " + table + "\\b"));
  assert.match(workflow, /--no-schema/);
  assert.doesNotMatch(workflow, /--table d1_migrations/);
  assert.match(workflow, /BACKUP_SUCCESS/);
  assert.match(workflow, /age --encrypt/);
  assert.match(workflow, /cmp --silent/);
});

test("TEST and Production migration verifiers require migration 0004 and the twelve-table schema", () => {
  const migrateTest = readFileSync(new URL("../scripts/migrate-test-d1.sh", import.meta.url), "utf8");
  const migrateProduction = readFileSync(new URL("../scripts/migrate-production-d1.sh", import.meta.url), "utf8");
  const restore = readFileSync(new URL("../scripts/restore-test-d1.sh", import.meta.url), "utf8");
  for (const script of [migrateTest, migrateProduction, restore]) {
    assert.match(script, /0004_child3_p0_schema\.sql/);
    assert.match(script, /verification_tokens/);
    assert.match(script, /reminders_log/);
    assert.match(script, /licence_config/);
    assert.match(script, /clock_recovery_tokens/);
    assert.match(script, /foreign_key_check/);
  }
  for (const script of [migrateTest, restore]) {
    assert.match(script, /c482177c-fcbf-4082-abcc-f8e868a4347b/);
    assert.match(script, /bb2eb170-a0e0-4efa-b29f-3b1ed61f029c/);
  }
  assert.match(restore, /CONFIRM_TEST_D1_OVERWRITE/);
  assert.match(restore, /--no-schema|application-data-only/);
  assert.match(restore, /DELETE FROM reminders_log/);
  assert.ok(restore.indexOf("d1 migrations apply") < restore.indexOf("DELETE FROM reminders_log"));
});

test("Production migration helper remains owner-confirmed and pinned to Production D1 only", () => {
  const prod = readFileSync(new URL("../scripts/migrate-production-d1.sh", import.meta.url), "utf8");
  const config = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  assert.match(prod, /bb2eb170-a0e0-4efa-b29f-3b1ed61f029c/);
  assert.match(prod, /c482177c-fcbf-4082-abcc-f8e868a4347b/);
  assert.match(prod, /3ec94ad0-ed54-413c-82a8-3bc274e68b81/);
  assert.match(prod, /CONFIRM_PRODUCTION_D1_MIGRATION/);
  assert.match(prod, /APPLY_PRODUCTION_MIGRATION/);
  assert.match(prod, /--force/);
  assert.match(config, /database_name = "berkah-pos-licensing-prod"/);
  assert.match(config, /database_id = "bb2eb170-a0e0-4efa-b29f-3b1ed61f029c"/);
  assert.doesNotMatch(config, /c482177c-fcbf-4082-abcc-f8e868a4347b/);
  assert.doesNotMatch(config, /berkah-pos-qris/);
});

test("Worker reminder cron runs at 08:00 WIB and staging binds only TEST D1", () => {
  const config = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  const staging = readFileSync(new URL("../wrangler.staging.toml", import.meta.url), "utf8");
  assert.match(config, /crons = \["0 1 \* \* \*"\]/);
  assert.match(staging, /berkah-pos-licensing-test/);
  assert.match(staging, /c482177c-fcbf-4082-abcc-f8e868a4347b/);
  assert.match(staging, /MIDTRANS_ENVIRONMENT = "sandbox"/);
  assert.doesNotMatch(staging, /bb2eb170-a0e0-4efa-b29f-3b1ed61f029c/);
});

test("dry-run workflow verifies P0 migrations and isolated staging configuration without deployment", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/licensing-worker-dry-run.yml", import.meta.url), "utf8");
  assert.match(workflow, /0004_child3_p0_schema\.sql/);
  assert.match(workflow, /wrangler\.staging\.toml/);
  assert.match(workflow, /deploy --dry-run/);
  assert.doesNotMatch(workflow, /wrangler@4\.173\.1 deploy --config/);
});
