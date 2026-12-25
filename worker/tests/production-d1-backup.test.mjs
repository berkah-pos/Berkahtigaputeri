import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import {
  APPLICATION_TABLES,
  LEGACY_REQUIRED_MIGRATIONS,
  POLICY_APPLICATION_TABLES,
  POLICY_REQUIRED_MIGRATIONS,
  PRODUCTION_D1,
  REQUIRED_MIGRATIONS,
  TEST_D1,
  resolveD1SchemaGeneration,
  validateProductionD1Snapshot
} from "../scripts/production-d1-backup.mjs";
import { validateBackupManifest } from "../scripts/backup-manifest.mjs";

const read = async path => readFile(new URL(path, import.meta.url), "utf8");

function policySchemaObjects() {
  const db = new DatabaseSync(":memory:");
  try {
    const sql = readFileSync(new URL("../staged-migrations/0006_immutable_policy_revisions.sql", import.meta.url), "utf8");
    db.exec(sql);
    return db.prepare(
      "SELECT type,name,sql FROM sqlite_schema " +
      "WHERE name GLOB 'policy_*' OR name GLOB 'idx_policy_*' ORDER BY type,name"
    ).all();
  } finally {
    db.close();
  }
}

function validSnapshot() {
  return {
    schema_tables: [...APPLICATION_TABLES],
    migrations: [...REQUIRED_MIGRATIONS],
    orders_columns: ["id", "order_payload_hash", "refund_at"],
    orders_sql: "CREATE TABLE orders (order_payload_hash TEXT CHECK(length(order_payload_hash)=64 AND order_payload_hash NOT GLOB '*[^0-9a-f]*'), refund_at TEXT)",
    refund_index_sql: "CREATE INDEX idx_orders_refund_at ON orders(refund_at) WHERE refund_at IS NOT NULL",
    foreign_key_violations: [],
    table_counts: Object.fromEntries(APPLICATION_TABLES.map(name => [name, 0]))
  };
}

function validPolicySnapshot() {
  return {
    ...validSnapshot(),
    schema_tables: [...POLICY_APPLICATION_TABLES],
    migrations: [...POLICY_REQUIRED_MIGRATIONS],
    table_counts: Object.fromEntries(POLICY_APPLICATION_TABLES.map(name => [name, 0])),
    policy_schema_objects: policySchemaObjects()
  };
}

function validProductionManifest(digest = "a".repeat(64)) {
  return {
    version: 1,
    database_name: PRODUCTION_D1.name,
    database_id: PRODUCTION_D1.id,
    schema_tables: [...APPLICATION_TABLES].sort(),
    migrations: [...REQUIRED_MIGRATIONS],
    foreign_key_violations: 0,
    tables: Object.fromEntries(APPLICATION_TABLES.map(name => [name, 0])),
    encrypted_sha256: digest
  };
}

function validPolicyManifest(digest = "d".repeat(64)) {
  return {
    ...validateProductionD1Snapshot(validPolicySnapshot()),
    encrypted_sha256: digest
  };
}

test("legacy Production D1 preflight preserves the exact 12-table / 0001-0005 contract", () => {
  const manifest = validateProductionD1Snapshot(validSnapshot());
  assert.equal(manifest.database_name, PRODUCTION_D1.name);
  assert.equal(manifest.database_id, PRODUCTION_D1.id);
  assert.deepEqual(manifest.schema_tables, [...APPLICATION_TABLES].sort());
  assert.deepEqual(manifest.migrations, [...REQUIRED_MIGRATIONS]);
  assert.deepEqual(Object.keys(manifest.tables), [...APPLICATION_TABLES].sort());
  assert.equal(manifest.foreign_key_violations, 0);
  assert.equal(manifest.version, 1);
  assert.equal(manifest.schema_generation, undefined);
});

test("schema generation resolver accepts only the two exact table/migration combinations", () => {
  assert.equal(
    resolveD1SchemaGeneration(APPLICATION_TABLES, LEGACY_REQUIRED_MIGRATIONS).id,
    "legacy-12-table"
  );
  assert.equal(
    resolveD1SchemaGeneration(POLICY_APPLICATION_TABLES, POLICY_REQUIRED_MIGRATIONS).id,
    "policy-15-table"
  );
  assert.throws(
    () => resolveD1SchemaGeneration(POLICY_APPLICATION_TABLES, LEGACY_REQUIRED_MIGRATIONS),
    /do not match an approved generation/
  );
  assert.throws(
    () => resolveD1SchemaGeneration([...POLICY_APPLICATION_TABLES, "unapproved_table"], POLICY_REQUIRED_MIGRATIONS),
    /do not match an approved generation/
  );
});

test("policy-generation preflight validates all 15 tables, migrations, schema objects, counts and foreign keys", () => {
  const manifest = validateProductionD1Snapshot(validPolicySnapshot());
  assert.equal(manifest.version, 2);
  assert.equal(manifest.schema_generation, "policy-15-table");
  assert.deepEqual(manifest.schema_tables, [...POLICY_APPLICATION_TABLES].sort());
  assert.deepEqual(manifest.migrations, [...POLICY_REQUIRED_MIGRATIONS]);
  assert.deepEqual(Object.keys(manifest.tables), [...POLICY_APPLICATION_TABLES].sort());
  assert.equal(manifest.policy_schema_objects.length, 14);
  assert.equal(manifest.foreign_key_violations, 0);
});

test("policy-generation preflight rejects missing immutable triggers or altered policy schema objects", () => {
  const missingTrigger = validPolicySnapshot();
  missingTrigger.policy_schema_objects = missingTrigger.policy_schema_objects.filter(
    item => item.name !== "policy_revisions_immutable_delete"
  );
  assert.throws(
    () => validateProductionD1Snapshot(missingTrigger),
    /do not match the approved immutable revision schema/
  );

  const changedTrigger = validPolicySnapshot();
  changedTrigger.policy_schema_objects = changedTrigger.policy_schema_objects.map(item =>
    item.name === "policy_active_revisions_forward_only"
      ? { ...item, sql: "CREATE TRIGGER policy_active_revisions_forward_only BEFORE UPDATE ON policy_active_revisions BEGIN SELECT 1; END" }
      : item
  );
  assert.throws(
    () => validateProductionD1Snapshot(changedTrigger),
    /required integrity contract/
  );
});

test("legacy preflight rejects unknown schema and mismatched migration history", () => {
  const unknown = validSnapshot();
  unknown.schema_tables.pop();
  unknown.schema_tables.push("unexpected_table");
  assert.throws(() => validateProductionD1Snapshot(unknown), /do not match an approved generation/);

  const missingMigration = validSnapshot();
  missingMigration.migrations.pop();
  assert.throws(() => validateProductionD1Snapshot(missingMigration), /do not match an approved generation/);

  const missingIndex = validSnapshot();
  missingIndex.refund_index_sql = "CREATE INDEX idx_orders_refund_at ON orders(refund_at)";
  assert.throws(() => validateProductionD1Snapshot(missingIndex), /partial refund index/);
});

test("both generations reject foreign-key violations and incomplete row counts", () => {
  const brokenForeignKey = validSnapshot();
  brokenForeignKey.foreign_key_violations = [{ table: "orders" }];
  assert.throws(() => validateProductionD1Snapshot(brokenForeignKey), /zero violations/);

  const missingLegacyCount = validSnapshot();
  delete missingLegacyCount.table_counts.orders;
  assert.throws(() => validateProductionD1Snapshot(missingLegacyCount), /exactly the approved 12 application tables/);

  const missingPolicyCount = validPolicySnapshot();
  delete missingPolicyCount.table_counts.policy_revisions;
  assert.throws(() => validateProductionD1Snapshot(missingPolicyCount), /exactly the approved 15 application tables/);
});

test("legacy Production manifest validation and encrypted digest remain backward compatible", () => {
  const manifest = validProductionManifest();
  assert.deepEqual(validateBackupManifest(manifest, "a".repeat(64)), {
    source: "Production",
    tables: 12
  });
  assert.throws(() => validateBackupManifest(manifest, "b".repeat(64)), /SHA-256/);
  assert.throws(() => validateBackupManifest({ ...manifest, database_id: TEST_D1.id }, "a".repeat(64)), /source/);
  assert.throws(() => validateBackupManifest({
    ...manifest,
    migrations: LEGACY_REQUIRED_MIGRATIONS.slice(0, 4)
  }, "a".repeat(64)), /schema and migration history do not match/);
  assert.throws(() => validateBackupManifest({
    ...manifest,
    foreign_key_violations: 1
  }, "a".repeat(64)), /foreign-key/);
});

test("version 2 policy manifest validates full 15-table evidence and rejects generation mismatches", () => {
  const manifest = validPolicyManifest();
  assert.deepEqual(validateBackupManifest(manifest, "d".repeat(64)), {
    source: "Production",
    tables: 15,
    schema_generation: "policy-15-table"
  });
  assert.throws(() => validateBackupManifest({
    ...manifest,
    schema_generation: "legacy-12-table"
  }, "d".repeat(64)), /must declare policy-15-table/);
  assert.throws(() => validateBackupManifest({
    ...manifest,
    policy_schema_objects: manifest.policy_schema_objects.filter(
      item => item.name !== "policy_revision_events_immutable_delete"
    )
  }, "d".repeat(64)), /do not match the approved immutable revision schema/);
});

test("historical 12-table TEST manifests remain valid while 15-table archives are explicitly distinct", () => {
  const legacyTestManifest = {
    version: 1,
    database_name: TEST_D1.name,
    database_id: TEST_D1.id,
    tables: Object.fromEntries(APPLICATION_TABLES.map(name => [name, 0])),
    encrypted_sha256: "c".repeat(64)
  };
  assert.deepEqual(validateBackupManifest(legacyTestManifest, "c".repeat(64)), {
    source: "TEST",
    tables: 12
  });
  const policyTest = {
    ...validPolicyManifest("e".repeat(64)),
    database_name: TEST_D1.name,
    database_id: TEST_D1.id
  };
  assert.deepEqual(validateBackupManifest(policyTest, "e".repeat(64)), {
    source: "TEST",
    tables: 15,
    schema_generation: "policy-15-table"
  });
  assert.throws(() => validateBackupManifest({
    ...legacyTestManifest,
    database_name: PRODUCTION_D1.name,
    database_id: PRODUCTION_D1.id
  }, "c".repeat(64)), /missing schema, migration, or foreign-key evidence/);
});

test("scheduled GitHub workflow checks Time Travel only and uses no R2 or GitHub artifact storage", async () => {
  const workflow = await read("../../.github/workflows/licensing-d1-backup.yml");
  assert.match(workflow, /schedule:/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /licensing-d1-backup/);
  assert.match(workflow, /CLOUDFLARE_API_TOKEN:\s*\$\{\{\s*secrets\.CLOUDFLARE_D1_READONLY_PRODUCTION_API_TOKEN\s*\}\}/);
  assert.match(workflow, /production-d1-time-travel-check\.mjs/);
  assert.match(workflow, /persist-credentials: false/);
  assert.doesNotMatch(workflow, /R2_|AWS_|AGE_BACKUP_RECIPIENT|upload-artifact|wrangler.*export/i);
});

test("local Production backup requires explicit confirmation, preflights and encrypts before local storage", async () => {
  const script = await read("../scripts/local-production-d1-backup.mjs");
  assert.match(script, /--confirm-production-export/);
  assert.match(script, /verifyProductionD1TimeTravel/);
  assert.match(script, /collectProductionD1Snapshot/);
  assert.match(script, /getProductionD1ExportUrl/);
  assert.match(script, /schema_tables: snapshot\.schema_tables/);
  assert.match(script, /snapshot\.version/);
  assert.match(script, /"--passphrase"/);
  assert.match(script, /AGE_BACKUP_RECIPIENT/);
  assert.match(script, /validateBackupManifest/);
  assert.match(script, /sha256/);
  assert.match(script, /berkah-pos-backups/);
  assert.match(script, /outside the Git repository/);
  assert.match(script, /rm\(temporaryDir/);
  assert.doesNotMatch(script, /aws s3|r2\.cloudflarestorage\.com|upload-artifact/i);
});

test("TEST restore remains pinned to TEST D1 and rejects policy-generation archives before any D1 mutation", async () => {
  const restore = await read("../scripts/restore-test-d1.sh");
  const helper = await read("../scripts/d1-rest-test.mjs");
  assert.match(restore, /EXPECTED_TEST_D1_ID\s*=\s*"c482177c-fcbf-4082-abcc-f8e868a4347b"/);
  assert.match(restore, /EXPECTED_PRODUCTION_D1_ID\s*=\s*"bb2eb170-a0e0-4efa-b29f-3b1ed61f029c"/);
  assert.match(restore, /CONFIRM_TEST_D1_OVERWRITE/);
  assert.match(restore, /not yet restorable/);
  assert.match(restore, /age --decrypt --identity/);
  assert.match(restore, /age --decrypt --output/);
  assert.match(helper, /EXPECTED_TEST_D1_ID\s*=\s*"c482177c-fcbf-4082-abcc-f8e868a4347b"/);
  assert.match(helper, /EXPECTED_TEST_D1_ID\}\/query/);
  assert.doesNotMatch(helper, /PRODUCTION_D1_ID.*\/query/);
});

test("backup guide describes the no-R2 design and keeps Production restore separate", async () => {
  const guide = await read("../../docs/licensing-d1-backup-restore.md");
  assert.match(guide, /Time Travel/);
  assert.match(guide, /Local encrypted Production archive/i);
  assert.match(guide, /--confirm-production-export/);
  assert.match(guide, /age/i);
  assert.match(guide, /TEST-only restore/i);
  assert.doesNotMatch(guide, /R2_BACKUP_BUCKET|R2_ACCESS_KEY_ID|R2_SECRET_ACCESS_KEY/);
});
