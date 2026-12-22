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

export const APPLICATION_TABLES = Object.freeze([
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

export const REQUIRED_MIGRATIONS = Object.freeze([
  "0001_initial.sql",
  "0002_email_outbox_delivery_metadata.sql",
  "0003_midtrans_checkout.sql",
  "0004_child3_config_admin.sql",
  "0005_child04_payload_hash_refund_timestamp.sql"
]);

const EXPECTED_TABLES = [...APPLICATION_TABLES].sort();
const EXPECTED_MIGRATIONS = [...REQUIRED_MIGRATIONS];

function hasValue(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function sortedEquals(actual, expected) {
  return Array.isArray(actual) &&
    JSON.stringify([...actual].sort()) === JSON.stringify([...expected].sort());
}

export function validateProductionBackupConfig(env, wranglerConfig) {
  const missing = [];
  const invalid = [];
  const required = [
    "CLOUDFLARE_API_TOKEN",
    "CLOUDFLARE_ACCOUNT_ID",
    "D1_DATABASE_NAME",
    "D1_DATABASE_ID",
    "R2_BACKUP_BUCKET",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
    "AGE_BACKUP_RECIPIENT"
  ];

  for (const name of required) {
    if (!hasValue(env[name])) missing.push(name);
  }

  const present = name => hasValue(env[name]);
  if (present("CLOUDFLARE_ACCOUNT_ID") && !/^[0-9a-f]{32}$/i.test(env.CLOUDFLARE_ACCOUNT_ID)) {
    invalid.push("CLOUDFLARE_ACCOUNT_ID");
  }
  if (present("D1_DATABASE_NAME") && env.D1_DATABASE_NAME !== PRODUCTION_D1.name) {
    invalid.push("D1_DATABASE_NAME");
  }
  if (present("D1_DATABASE_ID") && env.D1_DATABASE_ID !== PRODUCTION_D1.id) {
    invalid.push("D1_DATABASE_ID");
  }
  if (present("R2_BACKUP_BUCKET") && !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(env.R2_BACKUP_BUCKET)) {
    invalid.push("R2_BACKUP_BUCKET");
  }
  if (present("AGE_BACKUP_RECIPIENT") && !/^age1[0-9a-z]+$/.test(env.AGE_BACKUP_RECIPIENT)) {
    invalid.push("AGE_BACKUP_RECIPIENT");
  }

  const config = String(wranglerConfig);
  const bindingCount = (config.match(/^\s*\[\[d1_databases\]\]\s*$/gm) ?? []).length;
  if (bindingCount !== 1 ||
      !config.includes('database_name = "' + PRODUCTION_D1.name + '"') ||
      !config.includes('database_id = "' + PRODUCTION_D1.id + '"') ||
      !/^\s*binding\s*=\s*"DB"\s*$/m.test(config)) {
    invalid.push("worker/wrangler.toml Production D1 binding");
  }

  return { missing, invalid };
}

export function formatBackupConfigDiagnostics(result) {
  const lines = [];
  if (result.missing.length) {
    lines.push("Missing required GitHub Environment values: " + result.missing.join(", "));
  }
  if (result.invalid.length) {
    lines.push("Invalid GitHub Environment configuration: " + result.invalid.join(", "));
  }
  if (!lines.length) lines.push("Production backup configuration preflight passed; values were not logged.");
  return lines.join("\n");
}

export function validateProductionD1Snapshot(snapshot) {
  if (!sortedEquals(snapshot.schema_tables, EXPECTED_TABLES)) {
    throw new Error("Production D1 application schema is not exactly the approved 12-table allowlist.");
  }
  if (!sortedEquals(snapshot.migrations, EXPECTED_MIGRATIONS)) {
    throw new Error("Production D1 migration history is not exactly migrations 0001 through 0005.");
  }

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
      !sortedEquals(Object.keys(counts), EXPECTED_TABLES)) {
    throw new Error("Production D1 row counts do not cover exactly the 12 application tables.");
  }
  for (const name of EXPECTED_TABLES) {
    if (!Number.isSafeInteger(Number(counts[name])) || Number(counts[name]) < 0) {
      throw new Error("Production D1 row count is invalid for " + name + ".");
    }
  }

  return {
    version: 1,
    database_name: PRODUCTION_D1.name,
    database_id: PRODUCTION_D1.id,
    created_at_utc: new Date().toISOString(),
    schema_tables: EXPECTED_TABLES,
    migrations: EXPECTED_MIGRATIONS,
    foreign_key_violations: 0,
    tables: Object.fromEntries(EXPECTED_TABLES.map(name => [name, Number(counts[name])]))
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

  const countSql = "SELECT " + EXPECTED_TABLES.map(name =>
    '(SELECT COUNT(*) FROM "' + name + '") AS "' + name + '"'
  ).join(", ") + ";";
  const countRows = runReadOnlyQuery(workerDir, countSql, "application row counts");

  if (orderTable.length !== 1 || typeof orderTable[0].sql !== "string") {
    throw new Error("Production D1 orders table definition could not be read.");
  }
  if (refundIndex.length !== 1 || typeof refundIndex[0].sql !== "string") {
    throw new Error("Production D1 migration 0005 refund index could not be read.");
  }
  if (countRows.length !== 1 || Object.keys(countRows[0]).length !== EXPECTED_TABLES.length) {
    throw new Error("Production D1 row-count query did not return exactly 12 table counts.");
  }

  const snapshot = {
    schema_tables: schemaRows.map(row => row.name),
    migrations: migrationRows.map(row => row.name),
    orders_columns: columns.map(row => row.name),
    orders_sql: orderTable[0].sql,
    refund_index_sql: refundIndex[0].sql,
    foreign_key_violations: foreignKeys,
    table_counts: Object.fromEntries(EXPECTED_TABLES.map(name => [name, countRows[0][name]]))
  };

  const manifest = validateProductionD1Snapshot(snapshot);
  return { ...manifest, table_counts_verified: true };
}

async function main() {
  const outputPath = process.argv[2];
  if (!outputPath) {
    console.error("Usage: verify-production-d1-backup-preflight.mjs <output-json>");
    process.exitCode = 2;
    return;
  }
  const workerDir = resolve(process.cwd(), "worker");
  try {
    const manifest = collectProductionD1Snapshot(workerDir);
    await writeFile(outputPath, JSON.stringify(manifest, null, 2) + "\n", { mode: 0o600 });
    console.log("Production D1 read-only preflight passed: 12 tables, migrations 0001-0005, Child 04 schema, row counts, and zero foreign-key violations.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Production D1 read-only preflight failed.");
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
