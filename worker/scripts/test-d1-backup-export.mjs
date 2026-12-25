#!/usr/bin/env node
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmod, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { TEST_D1, PRODUCTION_D1, QRIS_D1_ID, resolveD1SchemaGeneration } from "./production-d1-backup.mjs";
import { buildTestD1BackupPlan, buildTestD1TableCountSql, createTestD1BackupManifest } from "./test-d1-backup-plan.mjs";
import { validateRestoreSql } from "./d1-rest-test.mjs";
import { validateBackupManifest } from "./backup-manifest.mjs";

const EXPECTED_ACCOUNT_ID = "151c6548f787c6ccb240876d2a747140";

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (!key.startsWith("--") || args[key]) {
      throw new Error("Invalid or duplicate backup option.");
    }
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) {
      throw new Error("Backup option requires a value: " + key);
    }
    args[key] = value;
    index += 1;
  }
  const required = [
    "--confirm-test-export",
    "--database-name",
    "--database-id",
    "--production-database-id",
    "--worker-dir",
    "--config",
    "--output-dir",
    "--run-id"
  ];
  for (const key of required) {
    if (!args[key]) throw new Error("Missing required TEST backup option: " + key);
  }
  if (Object.keys(args).some(key => !required.includes(key))) {
    throw new Error("Unrecognized TEST backup option.");
  }
  if (args["--confirm-test-export"] !== "EXPORT_TEST_BACKUP") {
    throw new Error("Explicit TEST backup confirmation is required.");
  }
  if (!/^\\d{1,30}$/.test(args["--run-id"])) {
    throw new Error("GitHub run ID must contain only decimal digits.");
  }
  return args;
}

function parseWranglerResults(raw, label) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Could not parse TEST D1 " + label + " response.");
  }
  const sets = Array.isArray(parsed) ? parsed : [parsed];
  if (!sets.length || sets.some(set => set?.success !== true || !Array.isArray(set?.results))) {
    throw new Error("TEST D1 " + label + " query did not return successful result sets.");
  }
  return sets.flatMap(set => set.results);
}

function runWrangler(workerDir, configPath, databaseName, args, label) {
  const result = spawnSync("npx", [
    "--yes",
    "wrangler@4.173.1",
    "d1",
    ...args
  ], {
    cwd: workerDir,
    encoding: "utf8",
    env: process.env,
    maxBuffer: 32 * 1024 * 1024
  });
  if (result.error || result.status !== 0) {
    // Provider stderr/stdout is intentionally suppressed; never echo tokens/config values.
    throw new Error("TEST D1 " + label + " failed.");
  }
  return result.stdout;
}

function query(workerDir, configPath, databaseName, sql, label) {
  const raw = runWrangler(workerDir, configPath, databaseName, [
    "execute",
    databaseName,
    "--config",
    configPath,
    "--remote",
    "--json",
    "--command",
    sql
  ], label);
  return parseWranglerResults(raw, label);
}

async function sha256File(path) {
  const hash = createHash("sha256");
  const bytes = await readFile(path);
  hash.update(bytes);
  return hash.digest("hex");
}

function encryptWithAge(rawPath, encryptedPath, recipient) {
  const result = spawnSync("age", [
    "--encrypt",
    "--recipient",
    recipient,
    "--output",
    encryptedPath,
    rawPath
  ], { encoding: "utf8", env: process.env, maxBuffer: 1024 * 1024 });
  if (result.error || result.status !== 0) {
    throw new Error("age encryption failed; temporary plaintext will be removed.");
  }
}

function assertPinnedTestConfiguration(args, configText, env) {
  if (args["--database-name"] !== TEST_D1.name ||
      args["--database-id"] !== TEST_D1.id ||
      env.TEST_D1_DATABASE_NAME !== TEST_D1.name ||
      env.TEST_D1_DATABASE_ID !== TEST_D1.id) {
    throw new Error("Refusing an unexpected TEST licensing D1 identity.");
  }
  if (args["--production-database-id"] !== PRODUCTION_D1.id ||
      env.PRODUCTION_D1_DATABASE_ID !== PRODUCTION_D1.id ||
      TEST_D1.id === PRODUCTION_D1.id ||
      TEST_D1.id === QRIS_D1_ID) {
    throw new Error("TEST, Production and QRIS D1 identities are not safely isolated.");
  }
  if (!configText.includes('database_name = "' + TEST_D1.name + '"') ||
      !configText.includes('database_id = "' + TEST_D1.id + '"') ||
      configText.includes(PRODUCTION_D1.id) ||
      configText.includes(QRIS_D1_ID)) {
    throw new Error("Temporary Wrangler configuration is not exclusively pinned to TEST D1.");
  }
  if (env.CLOUDFLARE_ACCOUNT_ID !== EXPECTED_ACCOUNT_ID ||
      typeof env.CLOUDFLARE_API_TOKEN !== "string" ||
      !env.CLOUDFLARE_API_TOKEN.trim()) {
    throw new Error("The expected Cloudflare account and API token are required.");
  }
  if (typeof env.AGE_BACKUP_RECIPIENT !== "string" ||
      !/^age1[0-9a-z]+$/.test(env.AGE_BACKUP_RECIPIENT)) {
    throw new Error("AGE_BACKUP_RECIPIENT must be a valid age public recipient.");
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const workerDir = resolve(args["--worker-dir"]);
  const configPath = resolve(args["--config"]);
  const outputDir = resolve(args["--output-dir"]);
  const configText = await readFile(configPath, "utf8");
  assertPinnedTestConfiguration(args, configText, process.env);

  await mkdir(outputDir, { recursive: true, mode: 0o700 });
  await chmod(outputDir, 0o700);

  const runId = args["--run-id"];
  const rawPath = join(outputDir, "berkah-pos-test-d1-" + runId + ".sql");
  const encryptedPath = join(outputDir, "berkah-pos-test-d1-" + runId + ".sql.age");
  const manifestPath = join(outputDir, "berkah-pos-test-d1-" + runId + ".manifest.json");
  let completed = false;

  try {
    const schemaRows = query(
      workerDir, configPath, TEST_D1.name,
      "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT GLOB '_cf_*' AND name<>'d1_migrations' ORDER BY name;",
      "application schema"
    );
    const migrationRows = query(
      workerDir, configPath, TEST_D1.name,
      "SELECT name FROM d1_migrations ORDER BY name;",
      "migration history"
    );
    const schemaTables = schemaRows.map(row => row.name);
    const migrations = migrationRows.map(row => row.name);
    const generation = resolveD1SchemaGeneration(schemaTables, migrations);

    const ordersColumns = query(workerDir, configPath, TEST_D1.name, "PRAGMA table_info(orders);", "orders columns");
    const ordersTable = query(
      workerDir, configPath, TEST_D1.name,
      "SELECT sql FROM sqlite_schema WHERE type='table' AND name='orders';",
      "orders table definition"
    );
    const refundIndex = query(
      workerDir, configPath, TEST_D1.name,
      "SELECT sql FROM sqlite_schema WHERE type='index' AND name='idx_orders_refund_at';",
      "refund index"
    );
    const foreignKeys = query(workerDir, configPath, TEST_D1.name, "PRAGMA foreign_key_check;", "foreign-key check");
    const policySchemaObjects = generation.id === "policy-15-table"
      ? query(
        workerDir, configPath, TEST_D1.name,
        "SELECT type,name,sql FROM sqlite_schema WHERE name GLOB 'policy_*' OR name GLOB 'idx_policy_*' ORDER BY type,name;",
        "policy schema definitions"
      )
      : [];

    if (ordersTable.length !== 1 || typeof ordersTable[0].sql !== "string" ||
        refundIndex.length !== 1 || typeof refundIndex[0].sql !== "string") {
      throw new Error("TEST D1 orders table or migration 0005 refund index could not be inspected.");
    }

    const countSql = buildTestD1TableCountSql(schemaTables, migrations);
    const countRows = query(workerDir, configPath, TEST_D1.name, countSql, "application row counts");
    if (countRows.length !== 1 || Object.keys(countRows[0]).length !== generation.application_tables.length) {
      throw new Error("TEST D1 row-count query did not return exactly the detected generation's table count.");
    }

    const snapshot = {
      database_name: TEST_D1.name,
      database_id: TEST_D1.id,
      schema_tables: schemaTables,
      migrations,
      orders_columns: ordersColumns.map(row => row.name),
      orders_sql: ordersTable[0].sql,
      refund_index_sql: refundIndex[0].sql,
      foreign_key_violations: foreignKeys,
      policy_schema_objects: policySchemaObjects,
      table_counts: Object.fromEntries(
        generation.application_tables.map(name => [name, countRows[0][name]])
      )
    };
    const plan = buildTestD1BackupPlan(snapshot);

    const exportArgs = [
      "export",
      TEST_D1.name,
      "--config",
      configPath,
      "--remote",
      "--skip-confirmation",
      "--no-schema",
      "--output",
      rawPath
    ];
    for (const table of plan.table_names) exportArgs.push("--table", table);
    runWrangler(workerDir, configPath, TEST_D1.name, exportArgs, "data-only export");

    const rawInfo = await stat(rawPath).catch(() => null);
    if (!rawInfo || !rawInfo.isFile() || rawInfo.size === 0) {
      throw new Error("TEST D1 data-only export produced no SQL archive.");
    }
    const originalSql = await readFile(rawPath, "utf8");
    const validatedSql = validateRestoreSql(originalSql, { allowedTables: plan.table_names });
    await writeFile(rawPath, validatedSql.sql, { encoding: "utf8", mode: 0o600 });

    encryptWithAge(rawPath, encryptedPath, process.env.AGE_BACKUP_RECIPIENT);
    const encryptedInfo = await stat(encryptedPath);
    if (!encryptedInfo.isFile() || encryptedInfo.size === 0) {
      throw new Error("Encrypted TEST backup is empty.");
    }
    await rm(rawPath, { force: true });

    const digest = await sha256File(encryptedPath);
    const manifest = createTestD1BackupManifest(snapshot, digest);
    const manifestCheck = validateBackupManifest(manifest, digest);
    if (manifestCheck.tables !== plan.table_count ||
        manifestCheck.source !== "TEST") {
      throw new Error("TEST backup manifest does not match the verified export plan.");
    }
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n", {
      encoding: "utf8",
      mode: 0o600,
      flag: "wx"
    });
    completed = true;

    process.stdout.write(JSON.stringify({
      schema_generation: plan.schema_generation,
      manifest_version: plan.manifest_version,
      table_count: plan.table_count,
      migration_count: plan.migration_names.length,
      encrypted_file: encryptedPath,
      manifest_file: manifestPath,
      encrypted_sha256: digest
    }) + "\n");
  } finally {
    await rm(rawPath, { force: true });
    if (!completed) {
      await rm(encryptedPath, { force: true });
      await rm(manifestPath, { force: true });
    }
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : "TEST D1 backup failed.");
  process.exitCode = 1;
});
