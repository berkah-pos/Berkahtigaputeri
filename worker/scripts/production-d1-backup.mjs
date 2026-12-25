import { spawnSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const PRODUCTION_D1 = Object.freeze({
  name: "berkah-pos-licensing-prod",
  id: "bb2eb170-a0e0-4efa-b29f-3b1ed61f029c"
});

export const TEST_D1 = Object.freeze({
  name: "berkah-pos-licensing-test",
  id: "c482177c-fcbf-4082-abcc-f8e868a4347b"
});

export const QRIS_D1_ID = "3ec94ad0-ed54-413c-82a8-3bc274e68b81";

// Preserve the original public aliases so the currently active migration,
// restore and readiness paths stay pinned to the legacy 12-table generation.
export const LEGACY_APPLICATION_TABLES = Object.freeze([
  "admin_auth",
  "admin_sessions",
  "audit_log",
  "clock_recovery_tokens",
  "customers",
  "email_outbox",
  "licence_config",
  "licenses",
  "orders",
  "reminders_log",
  "verification_tokens",
  "webhook_events"
]);

export const POLICY_APPLICATION_TABLES = Object.freeze([
  ...LEGACY_APPLICATION_TABLES,
  "policy_active_revisions",
  "policy_revision_events",
  "policy_revisions"
].sort());

export const LEGACY_REQUIRED_MIGRATIONS = Object.freeze([
  "0001_initial.sql",
  "0002_email_outbox_delivery_metadata.sql",
  "0003_midtrans_checkout.sql",
  "0004_child3_config_admin.sql",
  "0005_child04_payload_hash_refund_timestamp.sql"
]);

export const POLICY_REQUIRED_MIGRATIONS = Object.freeze([
  ...LEGACY_REQUIRED_MIGRATIONS,
  "0006_immutable_policy_revisions.sql"
]);

// Compatibility aliases intentionally remain on generation 1 until migration
// 0006 is moved into the active Wrangler directory in a separately gated PR.
export const APPLICATION_TABLES = LEGACY_APPLICATION_TABLES;
export const REQUIRED_MIGRATIONS = LEGACY_REQUIRED_MIGRATIONS;

const EXPECTED_LEGACY_TABLES = [...LEGACY_APPLICATION_TABLES].sort();
const EXPECTED_POLICY_TABLES = [...POLICY_APPLICATION_TABLES].sort();
const EXPECTED_LEGACY_MIGRATIONS = [...LEGACY_REQUIRED_MIGRATIONS];
const EXPECTED_POLICY_MIGRATIONS = [...POLICY_REQUIRED_MIGRATIONS];

export const POLICY_SCHEMA_OBJECTS = Object.freeze([
  ["table", "policy_revisions"],
  ["index", "idx_policy_revisions_scope_number"],
  ["trigger", "policy_revisions_validate_predecessor"],
  ["trigger", "policy_revisions_immutable_update"],
  ["trigger", "policy_revisions_immutable_delete"],
  ["table", "policy_revision_events"],
  ["index", "idx_policy_revision_events_order"],
  ["index", "idx_policy_revision_events_idempotency_key"],
  ["trigger", "policy_revision_events_next_sequence"],
  ["trigger", "policy_revision_events_immutable_update"],
  ["trigger", "policy_revision_events_immutable_delete"],
  ["table", "policy_active_revisions"],
  ["trigger", "policy_active_revisions_forward_only"],
  ["trigger", "policy_active_revisions_no_delete"]
].map(([type, name]) => Object.freeze({ type, name })));

function exactArray(actual, expected) {
  return Array.isArray(actual) &&
    actual.length === expected.length &&
    JSON.stringify(actual) === JSON.stringify(expected);
}

function exactSortedSet(actual, expected) {
  return Array.isArray(actual) &&
    JSON.stringify([...actual].sort()) === JSON.stringify([...expected].sort());
}

export function resolveD1SchemaGeneration(schemaTables, migrations) {
  const schema = Array.isArray(schemaTables) ? [...schemaTables].sort() : [];
  if (exactSortedSet(schema, EXPECTED_LEGACY_TABLES) &&
      exactArray(migrations, EXPECTED_LEGACY_MIGRATIONS)) {
    return Object.freeze({
      id: "legacy-12-table",
      manifest_version: 1,
      application_tables: LEGACY_APPLICATION_TABLES,
      required_migrations: LEGACY_REQUIRED_MIGRATIONS
    });
  }
  if (exactSortedSet(schema, EXPECTED_POLICY_TABLES) &&
      exactArray(migrations, EXPECTED_POLICY_MIGRATIONS)) {
    return Object.freeze({
      id: "policy-15-table",
      manifest_version: 2,
      application_tables: POLICY_APPLICATION_TABLES,
      required_migrations: POLICY_REQUIRED_MIGRATIONS
    });
  }
  throw new Error("D1 application schema and migration history do not match an approved generation.");
}

export function validatePolicySchemaObjects(objects) {
  if (!Array.isArray(objects)) {
    throw new Error("Policy schema evidence is missing for the 15-table generation.");
  }
  const normalized = objects.map(item => ({
    type: item?.type,
    name: item?.name,
    sql: typeof item?.sql === "string" ? item.sql : ""
  }));
  const actualKeys = normalized.map(item => item.type + ":" + item.name).sort();
  const expectedKeys = POLICY_SCHEMA_OBJECTS.map(item => item.type + ":" + item.name).sort();
  if (!exactArray(actualKeys, expectedKeys)) {
    throw new Error("Policy schema objects do not match the approved immutable revision schema.");
  }

  const byName = new Map(normalized.map(item => [item.name, item.sql]));
  const requirements = [
    ["policy_revisions", /snapshot_json\s+TEXT\s+NOT\s+NULL/i],
    ["policy_revisions", /json_valid\s*\(\s*snapshot_json\s*\)/i],
    ["policy_revisions", /snapshot_sha256\s+TEXT\s+NOT\s+NULL/i],
    ["policy_revisions", /json_type\s*\(\s*snapshot_json\s*\)\s*=\s*'object'/i],
    ["policy_revisions", /length\s*\(\s*snapshot_sha256\s*\)\s*=\s*64/i],
    ["policy_revisions", /domain\s+IN\s*\(\s*'LICENSING'\s*\)/i],
    ["policy_revisions", /scope_key\s*=\s*'GLOBAL'/i],
    ["policy_revisions", /FOREIGN\s+KEY\s*\(\s*previous_revision_id\s*,\s*domain\s*,\s*scope_key\s*\)/i],
    ["policy_revision_events", /event_type\s+TEXT\s+NOT\s+NULL/i],
    ["policy_revision_events", /ROLLBACK_CREATED/i],
    ["policy_revision_events", /UNIQUE\s*\(\s*revision_id\s*,\s*sequence_number\s*\)/i],
    ["policy_revision_events", /idempotency_key\s+TEXT/i],
    ["policy_revision_events", /request_sha256\s+TEXT/i],
    ["policy_revision_events", /idempotency_key\s+IS\s+NOT\s+NULL/i],
    ["policy_revision_events", /request_sha256\s+IS\s+NOT\s+NULL/i],
    ["idx_policy_revision_events_idempotency_key", /ON\s+policy_revision_events\s*\(\s*idempotency_key\s*\)/i],
    ["idx_policy_revision_events_idempotency_key", /WHERE\s+idempotency_key\s+IS\s+NOT\s+NULL/i],
    ["policy_revision_events", /json_valid\\s*\\(\\s*event_payload_json\\s*\\)/i],
    ["policy_active_revisions", /PRIMARY\s+KEY\s*\(\s*domain\s*,\s*scope_key\s*\)/i],
    ["policy_active_revisions", /FOREIGN\s+KEY\s*\(\s*revision_id\s*,\s*domain\s*,\s*scope_key\s*,\s*revision_number\s*\)/i],
    ["policy_revisions_immutable_update", /BEFORE\s+UPDATE\s+ON\s+policy_revisions/i],
    ["policy_revisions_immutable_update", /RAISE\s*\(\s*ABORT/i],
    ["policy_revisions_immutable_delete", /BEFORE\s+DELETE\s+ON\s+policy_revisions/i],
    ["policy_revisions_immutable_delete", /RAISE\s*\(\s*ABORT/i],
    ["policy_revision_events_immutable_update", /BEFORE\s+UPDATE\s+ON\s+policy_revision_events/i],
    ["policy_revision_events_immutable_update", /RAISE\s*\(\s*ABORT/i],
    ["policy_revision_events_immutable_delete", /BEFORE\s+DELETE\s+ON\s+policy_revision_events/i],
    ["policy_revision_events_immutable_delete", /RAISE\s*\(\s*ABORT/i],
    ["policy_revision_events_next_sequence", /BEFORE\s+INSERT\s+ON\s+policy_revision_events/i],
    ["policy_revision_events_next_sequence", /MAX\s*\(\s*sequence_number\s*\)/i],
    ["policy_revision_events_next_sequence", /RAISE\s*\(\s*ABORT/i],
    ["policy_active_revisions_forward_only", /BEFORE\s+UPDATE\s+ON\s+policy_active_revisions/i],
    ["policy_active_revisions_forward_only", /revision_number\s*<=\s*OLD\.revision_number/i],
    ["policy_active_revisions_forward_only", /RAISE\s*\(\s*ABORT/i],
    ["policy_active_revisions_no_delete", /BEFORE\s+DELETE\s+ON\s+policy_active_revisions/i],
    ["policy_active_revisions_no_delete", /RAISE\s*\(\s*ABORT/i],
    ["policy_revisions_validate_predecessor", /BEFORE\s+INSERT\s+ON\s+policy_revisions/i],
    ["policy_revisions_validate_predecessor", /previous_revision_id/i],
    ["idx_policy_revisions_scope_number", /ON\s+policy_revisions\s*\(\s*domain\s*,\s*scope_key\s*,\s*revision_number\s+DESC\s*\)/i],
    ["idx_policy_revision_events_order", /ON\s+policy_revision_events\s*\(\s*revision_id\s*,\s*sequence_number\s+DESC\s*\)/i]
  ];
  for (const [name, pattern] of requirements) {
    if (!pattern.test(byName.get(name) ?? "")) {
      throw new Error("Policy schema object failed its required integrity contract: " + name + ".");
    }
  }
  return normalized;
}

export function validateProductionD1Snapshot(snapshot) {
  const generation = resolveD1SchemaGeneration(snapshot.schema_tables, snapshot.migrations);

  const columns = new Set(snapshot.orders_columns ?? []);
  if (!columns.has("order_payload_hash") || !columns.has("refund_at")) {
    throw new Error("Production D1 orders table is missing migration 0005 columns.");
  }
  if (typeof snapshot.orders_sql !== "string" ||
      !/order_payload_hash\s+TEXT/i.test(snapshot.orders_sql) ||
      !/length\s*\(\s*order_payload_hash\s*\)\s*=\s*64/i.test(snapshot.orders_sql) ||
      !/order_payload_hash\s+NOT\s+GLOB\s+'\*\[\^0-9a-f\]\*'/i.test(snapshot.orders_sql) ||
      !/refund_at\s+TEXT/i.test(snapshot.orders_sql)) {
    throw new Error("Production D1 migration 0005 table constraints do not match.");
  }
  if (typeof snapshot.refund_index_sql !== "string" ||
      !/WHERE\s+refund_at\s+IS\s+NOT\s+NULL/i.test(snapshot.refund_index_sql)) {
    throw new Error("Production D1 migration 0005 partial refund index is missing or incorrect.");
  }
  if (!Array.isArray(snapshot.foreign_key_violations) || snapshot.foreign_key_violations.length !== 0) {
    throw new Error("Production D1 foreign-key check did not return zero violations.");
  }

  const counts = snapshot.table_counts;
  if (!counts || typeof counts !== "object" || Array.isArray(counts) ||
      !exactSortedSet(Object.keys(counts), [...generation.application_tables].sort())) {
    throw new Error("Production D1 row counts do not cover exactly the approved " +
      generation.application_tables.length + " application tables.");
  }
  for (const name of generation.application_tables) {
    if (!Number.isSafeInteger(Number(counts[name])) || Number(counts[name]) < 0) {
      throw new Error("Production D1 row count is invalid for " + name + ".");
    }
  }

  let policySchemaObjects;
  if (generation.id === "policy-15-table") {
    policySchemaObjects = validatePolicySchemaObjects(snapshot.policy_schema_objects);
  }

  return {
    version: generation.manifest_version,
    ...(generation.id === "policy-15-table" ? { schema_generation: generation.id } : {}),
    database_name: PRODUCTION_D1.name,
    database_id: PRODUCTION_D1.id,
    created_at_utc: new Date().toISOString(),
    schema_tables: [...generation.application_tables].sort(),
    migrations: [...generation.required_migrations],
    foreign_key_violations: 0,
    tables: Object.fromEntries(generation.application_tables.map(name => [name, Number(counts[name])])),
    ...(policySchemaObjects ? { policy_schema_objects: policySchemaObjects } : {})
  };
}

function flattenWranglerResults(raw, label) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Could not parse the Production D1 " + label + " response.");
  }
  const sets = Array.isArray(parsed) ? parsed : [parsed];
  if (!sets.length || sets.some(set => set?.success === false || !Array.isArray(set?.results))) {
    throw new Error("Production D1 read-only " + label + " query failed.");
  }
  return sets.flatMap(set => set.results);
}

function runReadOnlyQuery(workerDir, sql, label) {
  const result = spawnSync("npx", [
    "--yes",
    "wrangler@4.173.1",
    "d1",
    "execute",
    PRODUCTION_D1.name,
    "--remote",
    "--json",
    "--command",
    sql
  ], {
    cwd: workerDir,
    encoding: "utf8",
    env: process.env,
    maxBuffer: 8 * 1024 * 1024
  });

  if (result.error || result.status !== 0) {
    // Do not print stderr: tool diagnostics may contain account configuration.
    throw new Error("Production D1 read-only " + label + " query failed.");
  }
  return flattenWranglerResults(result.stdout, label);
}

export function collectProductionD1Snapshot(workerDir) {
  const schemaRows = runReadOnlyQuery(
    workerDir,
    "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT GLOB '_cf_*' AND name<>'d1_migrations' ORDER BY name;",
    "application schema"
  );
  const migrationRows = runReadOnlyQuery(
    workerDir,
    "SELECT name FROM d1_migrations ORDER BY name;",
    "migration history"
  );
  const schemaTables = schemaRows.map(row => row.name);
  const migrations = migrationRows.map(row => row.name);
  const generation = resolveD1SchemaGeneration(schemaTables, migrations);
  const columns = runReadOnlyQuery(workerDir, "PRAGMA table_info(orders);", "orders columns");
  const orderTable = runReadOnlyQuery(
    workerDir,
    "SELECT sql FROM sqlite_schema WHERE type='table' AND name='orders';",
    "orders table definition"
  );
  const refundIndex = runReadOnlyQuery(
    workerDir,
    "SELECT sql FROM sqlite_schema WHERE type='index' AND name='idx_orders_refund_at';",
    "refund index"
  );
  const foreignKeys = runReadOnlyQuery(workerDir, "PRAGMA foreign_key_check;", "foreign-key integrity");

  const tableSql = generation.id === "policy-15-table"
    ? runReadOnlyQuery(
      workerDir,
      "SELECT type,name,sql FROM sqlite_schema WHERE name GLOB 'policy_*' OR name GLOB 'idx_policy_*' ORDER BY type,name;",
      "policy schema integrity"
    )
    : [];
  const countSql = "SELECT " + generation.application_tables.map(name =>
    '(SELECT COUNT(*) FROM "' + name + '") AS "' + name + '"'
  ).join(", ") + ";";
  const countRows = runReadOnlyQuery(workerDir, countSql, "application row counts");

  if (orderTable.length !== 1 || typeof orderTable[0].sql !== "string") {
    throw new Error("Production D1 orders table definition could not be read.");
  }
  if (refundIndex.length !== 1 || typeof refundIndex[0].sql !== "string") {
    throw new Error("Production D1 migration 0005 refund index could not be read.");
  }
  if (countRows.length !== 1 || Object.keys(countRows[0]).length !== generation.application_tables.length) {
    throw new Error("Production D1 row-count query did not return exactly " +
      generation.application_tables.length + " table counts.");
  }

  const snapshot = {
    schema_tables: schemaTables,
    migrations,
    orders_columns: columns.map(row => row.name),
    orders_sql: orderTable[0].sql,
    refund_index_sql: refundIndex[0].sql,
    foreign_key_violations: foreignKeys,
    table_counts: Object.fromEntries(generation.application_tables.map(name => [name, countRows[0][name]])),
    ...(generation.id === "policy-15-table" ? { policy_schema_objects: tableSql } : {})
  };

  const manifest = validateProductionD1Snapshot(snapshot);
  return { ...manifest, schema_generation: generation.id, table_counts_verified: true };
}

async function main() {
  const outputPath = process.argv[2];
  if (!outputPath) {
    console.error("Usage: production-d1-backup.mjs <output-json>");
    process.exitCode = 2;
    return;
  }
  const workerDir = resolve(process.cwd(), "worker");
  try {
    const manifest = collectProductionD1Snapshot(workerDir);
    await writeFile(outputPath, JSON.stringify(manifest, null, 2) + "\n", { mode: 0o600 });
    console.log("Production D1 read-only preflight passed: " +
      Object.keys(manifest.tables).length + " tables, " +
      manifest.migrations.length + " migrations, schema generation " +
      (manifest.schema_generation ?? "legacy-12-table") + ", Child 04 schema, row counts, and zero foreign-key violations.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Production D1 read-only preflight failed.");
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
