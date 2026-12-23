import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  APPLICATION_TABLES,
  PRODUCTION_D1,
  REQUIRED_MIGRATIONS,
  TEST_D1,
  validateProductionD1Snapshot
} from "../scripts/production-d1-backup.mjs";
import { validateBackupManifest } from "../scripts/backup-manifest.mjs";

const read = async path => readFile(new URL(path, import.meta.url), "utf8");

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

test("Production D1 preflight requires the exact 12-table schema, migrations, Child 04 schema, counts and zero FK violations", () => {
  const manifest = validateProductionD1Snapshot(validSnapshot());
  assert.equal(manifest.database_name, PRODUCTION_D1.name);
  assert.equal(manifest.database_id, PRODUCTION_D1.id);
  assert.deepEqual(manifest.schema_tables, [...APPLICATION_TABLES].sort());
  assert.deepEqual(manifest.migrations, [...REQUIRED_MIGRATIONS]);
  assert.deepEqual(Object.keys(manifest.tables), [...APPLICATION_TABLES].sort());
  assert.equal(manifest.foreign_key_violations, 0);
});

test("Production D1 preflight rejects an extra or missing application table", () => {
  const snapshot = validSnapshot();
  snapshot.schema_tables.pop();
  snapshot.schema_tables.push("unexpected_table");
  assert.throws(() => validateProductionD1Snapshot(snapshot), /exactly the approved 12-table allowlist/);
});

test("Production D1 preflight rejects missing migration 0005 and missing refund integrity", () => {
  const missingMigration = validSnapshot();
  missingMigration.migrations.pop();
  assert.throws(() => validateProductionD1Snapshot(missingMigration), /migration history/);

  const missingIndex = validSnapshot();
  missingIndex.refund_index_sql = "CREATE INDEX idx_orders_refund_at ON orders(refund_at)";
  assert.throws(() => validateProductionD1Snapshot(missingIndex), /partial refund index/);
});

test("Production D1 preflight rejects foreign-key violations and incomplete row counts", () => {
  const brokenForeignKey = validSnapshot();
  brokenForeignKey.foreign_key_violations = [{ table: "orders" }];
  assert.throws(() => validateProductionD1Snapshot(brokenForeignKey), /zero violations/);

  const missingCount = validSnapshot();
  delete missingCount.table_counts.orders;
  assert.throws(() => validateProductionD1Snapshot(missingCount), /exactly the 12 application tables/);
});

test("Production backup manifest validates source identity, schema, migration history, FK state and encrypted digest", () => {
  const manifest = validProductionManifest();
  assert.deepEqual(validateBackupManifest(manifest, "a".repeat(64)), {
    source: "Production",
    tables: 12
  });
  assert.throws(() => validateBackupManifest(manifest, "b".repeat(64)), /SHA-256/);
  assert.throws(() => validateBackupManifest({ ...manifest, database_id: TEST_D1.id }, "a".repeat(64)), /source/);
  assert.throws(() => validateBackupManifest({
    ...manifest,
    migrations: REQUIRED_MIGRATIONS.slice(0, 4)
  }, "a".repeat(64)), /migration history/);
  assert.throws(() => validateBackupManifest({
    ...manifest,
    foreign_key_violations: 1
  }, "a".repeat(64)), /foreign-key/);
});

test("legacy TEST manifests remain restorable, while Production manifests require extended evidence", () => {
  const testManifest = {
    version: 1,
    database_name: TEST_D1.name,
    database_id: TEST_D1.id,
    tables: Object.fromEntries(APPLICATION_TABLES.map(name => [name, 0])),
    encrypted_sha256: "c".repeat(64)
  };
  assert.deepEqual(validateBackupManifest(testManifest, "c".repeat(64)), {
    source: "TEST",
    tables: 12
  });
  assert.throws(() => validateBackupManifest({
    ...testManifest,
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
  assert.match(script, /"--passphrase"/);
  assert.match(script, /AGE_BACKUP_RECIPIENT/);
  assert.match(script, /validateBackupManifest/);
  assert.match(script, /sha256/);
  assert.match(script, /berkah-pos-backups/);
  assert.match(script, /outside the Git repository/);
  assert.match(script, /rm\(temporaryDir/);
  assert.doesNotMatch(script, /aws s3|r2\.cloudflarestorage\.com|upload-artifact/i);
});

test("TEST restore remains pinned to TEST D1 and supports owner-prompted age passphrase decryption", async () => {
  const restore = await read("../scripts/restore-test-d1.sh");
  const helper = await read("../scripts/d1-rest-test.mjs");
  assert.match(restore, /EXPECTED_TEST_D1_ID\s*=\s*"c482177c-fcbf-4082-abcc-f8e868a4347b"/);
  assert.match(restore, /EXPECTED_PRODUCTION_D1_ID\s*=\s*"bb2eb170-a0e0-4efa-b29f-3b1ed61f029c"/);
  assert.match(restore, /CONFIRM_TEST_D1_OVERWRITE/);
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
  assert.doesNotMatch(guide, /R2_BACKUP_BUCKET|R2_ACCESS_KEY_ID|R2_SECRET_ACCESS_KEY|Object Lock/);
});
