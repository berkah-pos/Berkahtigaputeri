import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import {
  POLICY_APPLICATION_TABLES,
  POLICY_REQUIRED_MIGRATIONS,
  resolveD1SchemaGeneration,
  validatePolicySchemaObjects
} from "./production-d1-backup.mjs";

function readRows(directory, name) {
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(directory + "/" + name, "utf8"));
  } catch {
    throw new Error("Could not parse TEST policy migration evidence: " + name + ".");
  }
  const sets = Array.isArray(parsed) ? parsed : [parsed];
  if (!sets.length || sets.some(set => set?.success === false || !Array.isArray(set?.results))) {
    throw new Error("TEST policy migration query failed: " + name + ".");
  }
  return sets.flatMap(set => set.results);
}

function exactArray(actual, expected) {
  return Array.isArray(actual) &&
    actual.length === expected.length &&
    JSON.stringify(actual) === JSON.stringify(expected);
}

export function validateTestPolicyD1Snapshot(snapshot) {
  const generation = resolveD1SchemaGeneration(snapshot.schema_tables, snapshot.migrations);
  if (generation.id !== "policy-15-table") {
    throw new Error("TEST D1 migration did not produce the approved policy-15-table generation.");
  }

  const schemaTables = [...snapshot.schema_tables].sort();
  if (!exactArray(schemaTables, [...POLICY_APPLICATION_TABLES].sort())) {
    throw new Error("TEST D1 final schema does not contain exactly the approved 15 application tables.");
  }
  if (!exactArray(snapshot.migrations, [...POLICY_REQUIRED_MIGRATIONS])) {
    throw new Error("TEST D1 migration history must contain exactly migrations 0001 through 0006.");
  }

  const schemaObjects = validatePolicySchemaObjects(snapshot.policy_schema_objects);
  const columns = new Set(snapshot.orders_columns ?? []);
  for (const name of ["order_payload_hash", "refund_at"]) {
    if (!columns.has(name)) throw new Error("TEST D1 orders table is missing " + name + ".");
  }

  if (typeof snapshot.orders_sql !== "string" ||
      !/order_payload_hash\s+TEXT/i.test(snapshot.orders_sql) ||
      !/length\s*\(\s*order_payload_hash\s*\)\s*=\s*64/i.test(snapshot.orders_sql) ||
      !/order_payload_hash\s+NOT\s+GLOB\s+'\*\[\^0-9a-f\]\*'/i.test(snapshot.orders_sql) ||
      !/refund_at\s+TEXT/i.test(snapshot.orders_sql)) {
    throw new Error("TEST D1 orders migration 0005 constraints do not match.");
  }
  if (typeof snapshot.refund_index_sql !== "string" ||
      !/WHERE\s+refund_at\s+IS\s+NOT\s+NULL/i.test(snapshot.refund_index_sql)) {
    throw new Error("TEST D1 migration 0005 partial refund index is missing or incorrect.");
  }

  const configRows = snapshot.config_rows;
  if (!Array.isArray(configRows) || configRows.length !== 1) {
    throw new Error("TEST licence_config singleton is missing.");
  }
  const config = configRows[0];
  const expectedConfig = {
    trial_days: 7,
    monthly_days: 30,
    annual_days: 365,
    grace_days: 3,
    reminder_paid_days: "[7,3,1,0]",
    reminder_trial_days: "[3,1,0]",
    price_monthly: 99900,
    price_annual: 999000,
    hwid_reset_cooldown_days: 30,
    verification_expiry_minutes: 30,
    trial_enabled: 1
  };
  for (const [key, expected] of Object.entries(expectedConfig)) {
    if (config[key] !== expected) {
      throw new Error("Unexpected TEST licence_config seed value: " + key + ".");
    }
  }

  if (!Array.isArray(snapshot.foreign_key_violations) ||
      snapshot.foreign_key_violations.length !== 0) {
    throw new Error("TEST D1 foreign-key check did not return zero violations.");
  }

  return Object.freeze({
    schema_generation: generation.id,
    application_table_count: schemaTables.length,
    migration_count: snapshot.migrations.length,
    policy_schema_object_count: schemaObjects.length,
    foreign_key_violations: 0
  });
}

async function main() {
  const directory = process.argv[2];
  if (!directory) {
    console.error("Usage: validate-test-d1-policy-schema.mjs <evidence-directory>");
    process.exitCode = 2;
    return;
  }

  try {
    const schemaTables = readRows(directory, "schema.json").map(row => row.name);
    const migrations = readRows(directory, "migrations.json").map(row => row.name);
    const snapshot = {
      schema_tables: schemaTables,
      migrations,
      policy_schema_objects: readRows(directory, "policy-schema-objects.json"),
      orders_columns: readRows(directory, "orders-columns.json").map(row => row.name),
      orders_sql: readRows(directory, "orders-definition.json")[0]?.sql,
      refund_index_sql: readRows(directory, "refund-index.json")[0]?.sql,
      config_rows: readRows(directory, "licence-config.json"),
      foreign_key_violations: readRows(directory, "foreign-keys.json")
    };
    const result = validateTestPolicyD1Snapshot(snapshot);
    console.log(
      "TEST D1 policy schema verified: " + result.application_table_count +
      " application tables, " + result.migration_count + " migrations, " +
      result.policy_schema_object_count + " immutable policy schema objects, zero foreign-key violations."
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : "TEST D1 policy schema validation failed.");
    process.exitCode = 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  await main();
}
