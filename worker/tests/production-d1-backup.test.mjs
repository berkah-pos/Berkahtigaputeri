import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  APPLICATION_TABLES,
  PRODUCTION_D1,
  REQUIRED_MIGRATIONS,
  TEST_D1,
  formatBackupConfigDiagnostics,
  validateProductionBackupConfig,
  validateProductionD1Snapshot
} from "../scripts/production-d1-backup.mjs";
import { validateBackupManifest } from "../scripts/backup-manifest.mjs";

const read = async path => readFile(new URL(path, import.meta.url), "utf8");

function validConfig() {
  return {
    CLOUDFLARE_API_TOKEN: "synthetic-cloudflare-token",
    CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
    D1_DATABASE_NAME: PRODUCTION_D1.name,
    D1_DATABASE_ID: PRODUCTION_D1.id,
    R2_BACKUP_BUCKET: "berkah-pos-licensing-backups",
    R2_ACCESS_KEY_ID: "synthetic-r2-access-key",
    R2_SECRET_ACCESS_KEY: "synthetic-r2-secret",
    AGE_BACKUP_RECIPIENT: "age1qsyntheticpublicrecipient"
  };
}

const wranglerConfig = [
  '[[d1_databases]]',
  'binding = "DB"',
  'database_name = "berkah-pos-licensing-prod"',
  'database_id = "bb2eb170-a0e0-4efa-b29f-3b1ed61f029c"'
].join("\n");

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

test("Production backup config accepts the documented Environment secrets and variables", () => {
  const result = validateProductionBackupConfig(validConfig(), wranglerConfig);
  assert.deepEqual(result, { missing: [], invalid: [] });
});

test("missing configuration diagnostics list names only and never print values", () => {
  const env = { ...validConfig(), CLOUDFLARE_API_TOKEN: "", R2_SECRET_ACCESS_KEY: "" };
  const result = validateProductionBackupConfig(env, wranglerConfig);
  const diagnostic = formatBackupConfigDiagnostics(result);
  assert.deepEqual(result.missing, ["CLOUDFLARE_API_TOKEN", "R2_SECRET_ACCESS_KEY"]);
  assert.match(diagnostic, /CLOUDFLARE_API_TOKEN/);
  assert.match(diagnostic, /R2_SECRET_ACCESS_KEY/);
  assert.doesNotMatch(diagnostic, /synthetic-cloudflare-token|synthetic-r2-secret/);
});

test("invalid configuration reports only the affected setting names", () => {
  const env = {
    ...validConfig(),
    D1_DATABASE_NAME: "wrong-database",
    R2_BACKUP_BUCKET: "Not A Bucket",
    AGE_BACKUP_RECIPIENT: "not-a-recipient"
  };
  const result = validateProductionBackupConfig(env, wranglerConfig);
  assert.deepEqual(result.invalid, ["D1_DATABASE_NAME", "R2_BACKUP_BUCKET", "AGE_BACKUP_RECIPIENT"]);
  const diagnostic = formatBackupConfigDiagnostics(result);
  assert.doesNotMatch(diagnostic, /wrong-database|Not A Bucket|not-a-recipient/);
});

test("Production D1 preflight requires exact schema, all migrations, Child 04 schema, counts and zero FK violations", () => {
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

test("backup workflow keeps Production isolated and stores a manifest with the 90-day encrypted archive", async () => {
  const workflow = await read("../../.github/workflows/licensing-d1-backup.yml");
  assert.match(workflow, /CLOUDFLARE_ACCOUNT_ID:\s*\$\{\{\s*vars\.CLOUDFLARE_ACCOUNT_ID\s*\}\}/);
  assert.doesNotMatch(workflow, /CLOUDFLARE_ACCOUNT_ID:\s*\$\{\{\s*secrets\.CLOUDFLARE_ACCOUNT_ID\s*\}\}/);
  assert.match(workflow, /validate-production-backup-config\.mjs/);
  assert.match(workflow, /production-d1-backup\.mjs/);
  assert.match(workflow, /maxAgeSeconds === 7776000/);
  assert.ok(workflow.includes("--config worker/wrangler.toml --remote --skip-confirmation"));
  assert.match(workflow, /age --encrypt/);
  assert.match(workflow, /backup-manifest\.mjs/);
  assert.match(workflow, /manifest_key=/);
  assert.match(workflow, /cmp --silent "\$encrypted" "\$retrieved"/);
  assert.match(workflow, /cmp --silent "\$manifest" "\$manifest_retrieved"/);
  assert.match(workflow, /rm -f "\$raw"/);
  assert.match(workflow, /trap cleanup EXIT/);
  assert.doesNotMatch(workflow, /upload-artifact/);
  for (const table of APPLICATION_TABLES) {
    assert.match(workflow, new RegExp("--table " + table));
  }
  assert.doesNotMatch(workflow, /--table d1_migrations/);
});

test("restore helper accepts a validated backup manifest but its write path remains pinned to TEST D1", async () => {
  const restore = await read("../scripts/restore-test-d1.sh");
  const helper = await read("../scripts/d1-rest-test.mjs");
  assert.match(restore, /backup-manifest\.mjs/);
  assert.match(restore, /EXPECTED_TEST_D1_ID\s*=\s*"c482177c-fcbf-4082-abcc-f8e868a4347b"/);
  assert.match(restore, /EXPECTED_PRODUCTION_D1_ID\s*=\s*"bb2eb170-a0e0-4efa-b29f-3b1ed61f029c"/);
  assert.match(restore, /CONFIRM_TEST_D1_OVERWRITE/);
  assert.match(helper, /EXPECTED_TEST_D1_ID\s*=\s*"c482177c-fcbf-4082-abcc-f8e868a4347b"/);
  assert.match(helper, /EXPECTED_TEST_D1_ID\}\/query/);
  assert.doesNotMatch(helper, /PRODUCTION_D1_ID.*\/query/);
});


test("Production workflow, validator and owner guide agree on all eight Environment names and scopes", async () => {
  const workflow = await read("../../.github/workflows/licensing-d1-backup.yml");
  const guide = await read("../../docs/licensing-d1-backup-restore.md");
  const validator = await read("../scripts/production-d1-backup.mjs");
  const required = [
    ["CLOUDFLARE_API_TOKEN", "secrets"],
    ["CLOUDFLARE_ACCOUNT_ID", "vars"],
    ["D1_DATABASE_NAME", "vars"],
    ["D1_DATABASE_ID", "vars"],
    ["R2_BACKUP_BUCKET", "vars"],
    ["R2_ACCESS_KEY_ID", "secrets"],
    ["R2_SECRET_ACCESS_KEY", "secrets"],
    ["AGE_BACKUP_RECIPIENT", "vars"]
  ];
  for (const [name, scope] of required) {
    assert.match(workflow, new RegExp(name + ":\\s*\\$\\{\\{\\s*" + scope + "\\." + name + "\\s*\\}\\}"));
    assert.match(guide, new RegExp("-\\s+" + name + "\\s+—"));
    assert.ok(validator.includes('"' + name + '"'), "validator must require " + name);
  }
  assert.match(workflow, /AWS_ACCESS_KEY_ID:\\s*\\$\\{\\{\\s*secrets\\.R2_ACCESS_KEY_ID\\s*\\}\\}/);
  assert.match(workflow, /AWS_SECRET_ACCESS_KEY:\\s*\\$\\{\\{\\s*secrets\\.R2_SECRET_ACCESS_KEY\\s*\\}\\}/);
  assert.doesNotMatch(guide, /D1_BACKUP_BUCKET/);
  assert.match(guide, /latest observed Production backup run is #4/);
});
