import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
  TEST_D1,
  POLICY_APPLICATION_TABLES,
  POLICY_REQUIRED_MIGRATIONS
} from "../scripts/production-d1-backup.mjs";
import {
  validateLoopbackRestoreUrl,
  verifyTargetSnapshot,
  verifyImportedSnapshot
} from "../scripts/restore-test-d1-policy-v2.mjs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

function policy15Snapshot() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  for (const name of [
    "0001_initial.sql",
    "0002_email_outbox_delivery_metadata.sql",
    "0003_midtrans_checkout.sql",
    "0004_child3_config_admin.sql",
    "0005_child04_payload_hash_refund_timestamp.sql"
  ]) db.exec(read("../migrations/" + name));
  db.exec("DROP TABLE hwid_claims");
  db.exec(read("../staged-migrations/0006_immutable_policy_revisions.sql"));
  const schemaTables = db.prepare(
    "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' " +
    "AND name NOT GLOB '_cf_*' AND name<>'d1_migrations' ORDER BY name"
  ).all().map(row => row.name);
  const policySchemaObjects = db.prepare(
    "SELECT type,name,sql FROM sqlite_schema " +
    "WHERE name GLOB 'policy_*' OR name GLOB 'idx_policy_*' ORDER BY type,name"
  ).all();
  const tableCounts = Object.fromEntries(POLICY_APPLICATION_TABLES.map(table => [
    table, Number(db.prepare('SELECT COUNT(*) AS count FROM "' + table + '"').get().count)
  ]));
  db.close();
  return {
    database_name: TEST_D1.name,
    database_id: TEST_D1.id,
    schema_tables: schemaTables,
    migrations: [...POLICY_REQUIRED_MIGRATIONS],
    foreign_key_violations: [],
    legacy_claims_table_present: false,
    policy_schema_objects: policySchemaObjects,
    table_counts: tableCounts,
    policy_table_counts: {
      policy_revisions: 0,
      policy_revision_events: 0,
      policy_active_revisions: 0
    },
    restore_receipts: []
  };
}

test("restore runner accepts only an HTTP loopback origin", () => {
  assert.equal(validateLoopbackRestoreUrl("http://127.0.0.1:8788").hostname, "127.0.0.1");
  assert.equal(validateLoopbackRestoreUrl("http://localhost:8788").hostname, "localhost");
  assert.throws(() => validateLoopbackRestoreUrl("https://example.com"), /loopback/);
  assert.throws(() => validateLoopbackRestoreUrl("http://192.0.2.10:8788"), /loopback/);
  assert.throws(() => validateLoopbackRestoreUrl("http://127.0.0.1:8788/public"), /loopback/);
  assert.throws(() => validateLoopbackRestoreUrl("http://user@127.0.0.1:8788"), /loopback/);
  assert.throws(() => validateLoopbackRestoreUrl("http://127.0.0.1:8788/?token=value"), /loopback/);
});

test("restore runner accepts only the complete policy-15 TEST preflight", () => {
  const snapshot = policy15Snapshot();
  const generation = verifyTargetSnapshot(snapshot);
  assert.equal(generation.id, "policy-15-table");
  assert.equal(generation.application_tables.length, 15);

  assert.throws(() => verifyTargetSnapshot({
    ...snapshot,
    database_id: "bb2eb170-a0e0-4efa-b29f-3b1ed61f029c"
  }), /pinned TEST/);
  assert.throws(() => verifyTargetSnapshot({
    ...snapshot,
    foreign_key_violations: [{ table: "orders" }]
  }), /foreign-key/);
  assert.throws(() => verifyTargetSnapshot({
    ...snapshot,
    legacy_claims_table_present: true
  }), /legacy HWID/);
});

test("restore runner reconciles one receipt and all 15 final row counts", () => {
  const target = policy15Snapshot();
  const plan = {
    receipt_id: "TEST-RESTORE-V2:" + "a".repeat(64),
    archive_sha256: "a".repeat(64),
    table_counts: { ...target.table_counts }
  };
  const expectedFinalCounts = {
    ...plan.table_counts,
    audit_log: plan.table_counts.audit_log + 1
  };
  const payload = {
    receipt_role: "TARGET_V2_IMPORT",
    encrypted_sha256: plan.archive_sha256,
    schema_generation: "policy-15-table",
    policy_revision_count: 0,
    policy_event_count: 0
  };
  const after = {
    ...target,
    table_counts: expectedFinalCounts,
    restore_receipts: [{
      id: plan.receipt_id,
      action: "TEST_POLICY_ARCHIVE_INITIAL_IMPORT",
      target_type: "D1_DATABASE",
      target_id: TEST_D1.id,
      actor_type: "SYSTEM",
      new_value_json: JSON.stringify(payload)
    }]
  };
  assert.deepEqual(verifyImportedSnapshot(plan, after), {
    receipt_id: plan.receipt_id,
    application_table_count: 15,
    foreign_key_violations: 0
  });

  assert.throws(() => verifyImportedSnapshot(plan, {
    ...after,
    table_counts: { ...expectedFinalCounts, orders: 1 }
  }), /row counts/);
  assert.throws(() => verifyImportedSnapshot(plan, {
    ...after,
    restore_receipts: []
  }), /receipt/);
  assert.throws(() => verifyImportedSnapshot(plan, {
    ...after,
    restore_receipts: [{
      ...after.restore_receipts[0],
      new_value_json: JSON.stringify({ ...payload, encrypted_sha256: "b".repeat(64) })
    }]
  }), /receipt payload/);
});
