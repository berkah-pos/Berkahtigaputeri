import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
  LEGACY_APPLICATION_TABLES,
  LEGACY_REQUIRED_MIGRATIONS,
  POLICY_APPLICATION_TABLES,
  POLICY_REQUIRED_MIGRATIONS,
  TEST_D1
} from "../scripts/production-d1-backup.mjs";
import {
  buildTestD1BackupPlan,
  buildTestD1TableCountSql,
  createTestD1BackupManifest
} from "../scripts/test-d1-backup-plan.mjs";
import { validateBackupManifest } from "../scripts/backup-manifest.mjs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const migrations = [
  "0001_initial.sql",
  "0002_email_outbox_delivery_metadata.sql",
  "0003_midtrans_checkout.sql",
  "0004_child3_config_admin.sql",
  "0005_child04_payload_hash_refund_timestamp.sql"
];

function fixture(policyGeneration = false) {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const name of migrations) {
    db.exec(read("../migrations/" + name));
  }
  db.exec("DROP TABLE hwid_claims");
  if (policyGeneration) {
    db.exec(read("../staged-migrations/0006_immutable_policy_revisions.sql"));
  }

  const schemaTables = db.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' " +
    "AND name NOT GLOB '_cf_*' AND name<>'d1_migrations' ORDER BY name"
  ).all().map(row => row.name);
  const ordersColumns = db.prepare("PRAGMA table_info(orders)").all().map(row => row.name);
  const ordersSql = db.prepare(
    "SELECT sql FROM sqlite_master WHERE type='table' AND name='orders'"
  ).get().sql;
  const refundIndexSql = db.prepare(
    "SELECT sql FROM sqlite_master WHERE type='index' AND name='idx_orders_refund_at'"
  ).get().sql;
  const foreignKeyViolations = db.prepare("PRAGMA foreign_key_check").all();
  const policySchemaObjects = policyGeneration
    ? db.prepare(
      "SELECT type,name,sql FROM sqlite_master " +
      "WHERE name GLOB 'policy_*' OR name GLOB 'idx_policy_*' ORDER BY type,name"
    ).all()
    : [];
  const migrationNames = policyGeneration
    ? [...POLICY_REQUIRED_MIGRATIONS]
    : [...LEGACY_REQUIRED_MIGRATIONS];
  const tables = policyGeneration ? POLICY_APPLICATION_TABLES : LEGACY_APPLICATION_TABLES;
  const tableCounts = Object.fromEntries(tables.map(name => [
    name,
    Number(db.prepare('SELECT COUNT(*) AS count FROM "' + name + '"').get().count)
  ]));
  return {
    db,
    snapshot: {
      database_name: TEST_D1.name,
      database_id: TEST_D1.id,
      created_at_utc: "2026-12-25T07:00:00.000Z",
      schema_tables: schemaTables,
      migrations: migrationNames,
      orders_columns: ordersColumns,
      orders_sql: ordersSql,
      refund_index_sql: refundIndexSql,
      foreign_key_violations: foreignKeyViolations,
      policy_schema_objects: policySchemaObjects,
      table_counts: tableCounts
    }
  };
}

test("legacy TEST backup plan retains 12 tables and produces a version 1 manifest", () => {
  const { db, snapshot } = fixture(false);
  try {
    const plan = buildTestD1BackupPlan(snapshot);
    assert.equal(plan.schema_generation, "legacy-12-table");
    assert.equal(plan.manifest_version, 1);
    assert.equal(plan.table_count, 12);
    assert.deepEqual([...plan.table_names].sort(), [...LEGACY_APPLICATION_TABLES].sort());
    assert.deepEqual(plan.migration_names, [...LEGACY_REQUIRED_MIGRATIONS]);
    assert.match(plan.count_sql, /^SELECT /);
    assert.match(plan.count_sql, /FROM "customers"/);
    assert.match(plan.count_sql, /FROM "clock_recovery_tokens"/);

    const manifest = createTestD1BackupManifest(snapshot, "a".repeat(64));
    assert.equal(manifest.version, 1);
    assert.equal(manifest.schema_generation, undefined);
    assert.deepEqual(validateBackupManifest(manifest, "a".repeat(64)), {
      source: "TEST",
      tables: 12
    });
  } finally {
    db.close();
  }
});

test("policy TEST backup plan retains all 15 tables and creates a version 2 manifest with schema evidence", () => {
  const { db, snapshot } = fixture(true);
  try {
    const plan = buildTestD1BackupPlan(snapshot);
    assert.equal(plan.schema_generation, "policy-15-table");
    assert.equal(plan.manifest_version, 2);
    assert.equal(plan.table_count, 15);
    assert.deepEqual([...plan.table_names].sort(), [...POLICY_APPLICATION_TABLES].sort());
    assert.deepEqual(plan.migration_names, [...POLICY_REQUIRED_MIGRATIONS]);
    assert.match(plan.count_sql, /FROM "policy_revisions"/);

    const manifest = createTestD1BackupManifest(snapshot, "b".repeat(64));
    assert.equal(manifest.version, 2);
    assert.equal(manifest.schema_generation, "policy-15-table");
    assert.equal(manifest.policy_schema_objects.length, 13);
    assert.deepEqual(validateBackupManifest(manifest, "b".repeat(64)), {
      source: "TEST",
      tables: 15,
      schema_generation: "policy-15-table"
    });
  } finally {
    db.close();
  }
});

test("TEST backup plan refuses mixed/partial generation and non-TEST identities", () => {
  const { db, snapshot } = fixture(true);
  try {
    assert.throws(
      () => buildTestD1BackupPlan({ ...snapshot, migrations: [...LEGACY_REQUIRED_MIGRATIONS] }),
      /do not match an approved generation/
    );
    assert.throws(
      () => buildTestD1BackupPlan({ ...snapshot, schema_tables: [...snapshot.schema_tables, "unapproved_table"] }),
      /do not match an approved generation/
    );
    assert.throws(
      () => buildTestD1BackupPlan({ ...snapshot, database_id: "bb2eb170-a0e0-4efa-b29f-3b1ed61f029c" }),
      /pinned TEST licensing D1/
    );
  } finally {
    db.close();
  }
});

test("TEST backup plan rejects broken policy schema, foreign keys and table counts", () => {
  const { db, snapshot } = fixture(true);
  try {
    assert.throws(
      () => buildTestD1BackupPlan({
        ...snapshot,
        policy_schema_objects: snapshot.policy_schema_objects.filter(
          item => item.name !== "policy_revision_events_immutable_delete"
        )
      }),
      /do not match the approved immutable revision schema/
    );
    assert.throws(
      () => buildTestD1BackupPlan({ ...snapshot, foreign_key_violations: [{ table: "orders" }] }),
      /zero violations/
    );
    const missingCount = { ...snapshot, table_counts: { ...snapshot.table_counts } };
    delete missingCount.table_counts.policy_revisions;
    assert.throws(() => buildTestD1BackupPlan(missingCount), /exactly the approved 15 application tables/);
    const invalidCount = { ...snapshot, table_counts: { ...snapshot.table_counts, policy_revisions: -1 } };
    assert.throws(() => buildTestD1BackupPlan(invalidCount), /row count is invalid/);
    assert.throws(() => createTestD1BackupManifest(snapshot, "NOT-A-HASH"), /64 lowercase hexadecimal/);
  } finally {
    db.close();
  }
});

test("TEST backup count query is generation-bound and never accepts an arbitrary table list", () => {
  assert.match(
    buildTestD1TableCountSql(LEGACY_APPLICATION_TABLES, LEGACY_REQUIRED_MIGRATIONS),
    /FROM "customers"/
  );
  assert.match(
    buildTestD1TableCountSql(POLICY_APPLICATION_TABLES, POLICY_REQUIRED_MIGRATIONS),
    /FROM "policy_revisions"/
  );
  assert.throws(
    () => buildTestD1TableCountSql(POLICY_APPLICATION_TABLES, LEGACY_REQUIRED_MIGRATIONS),
    /do not match an approved generation/
  );
});

test("manual TEST backup workflow remains confirmation-gated, TEST-only and age-encrypted", () => {
  const workflow = read("../../.github/workflows/licensing-d1-test-backup.yml");
  const script = read("../scripts/test-d1-backup-export.mjs");
  const plan = read("../scripts/test-d1-backup-plan.mjs");
  assert.ok(workflow.includes("workflow_dispatch:"));
  assert.ok(workflow.includes("inputs.confirm_test_backup == 'EXPORT_TEST_BACKUP'"));
  assert.ok(workflow.includes("refs/heads/main"));
  assert.ok(workflow.includes("environment: licensing-d1-test-migration"));
  assert.ok(workflow.includes("c482177c-fcbf-4082-abcc-f8e868a4347b"));
  assert.ok(workflow.includes("test-d1-backup-export.mjs"));
  assert.ok(workflow.includes("CONFIRM_TEST_BACKUP"));
  assert.ok(workflow.includes("age 1.4.0"));
  assert.ok(workflow.includes("retention-days: 7"));
  assert.ok(workflow.includes("steps.export.outputs.encrypted_file"));
  assert.ok(workflow.includes("steps.export.outputs.manifest_file"));
  assert.ok(!/schedule:|push:|pull_request:/.test(workflow));
  assert.ok(script.includes("EXPORT_TEST_BACKUP"));
  assert.ok(script.includes("TEST_D1.id"));
  assert.ok(script.includes("PRODUCTION_D1.id"));
  assert.ok(script.includes("QRIS_D1_ID"));
  assert.ok(script.includes("buildTestD1BackupPlan"));
  assert.ok(script.includes("createTestD1BackupManifest"));
  assert.ok(script.includes("validateRestoreSql"));
  assert.ok(script.includes("--skip-confirmation"));
  assert.ok(script.includes("--no-schema"));
  assert.ok(plan.includes("resolveD1SchemaGeneration"));
  assert.ok(plan.includes("validatePolicySchemaObjects"));
  assert.ok(!script.includes("migrations apply"));
  assert.ok(!script.includes("wrangler deploy"));
  assert.ok(!script.includes("api.resend.com"));
  assert.ok(!script.includes("api.midtrans.com"));
});

test("TEST backup export script suppresses Wrangler diagnostics and deletes plaintext SQL", () => {
  const script = read("../scripts/test-d1-backup-export.mjs");
  assert.ok(script.includes('throw new Error("TEST D1 " + label + " failed.");'));
  assert.ok(script.includes("temporary plaintext will be removed"));
  assert.ok(script.includes("await rm(rawPath"));
  assert.ok(script.includes("if (!completed)"));
  assert.ok(script.includes("validateBackupManifest"));
  assert.ok(script.includes("CLOUDFLARE_API_TOKEN"));
  assert.ok(!script.includes("migrations apply"));
  assert.ok(!script.includes("wrangler deploy"));
  assert.ok(!script.includes("api.resend.com"));
  assert.ok(!script.includes("api.midtrans.com"));
});
