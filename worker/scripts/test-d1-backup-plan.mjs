import {
  LEGACY_APPLICATION_TABLES,
  POLICY_APPLICATION_TABLES,
  PRODUCTION_D1,
  TEST_D1,
  resolveD1SchemaGeneration,
  validatePolicySchemaObjects
} from "./production-d1-backup.mjs";

function exactSortedSet(actual, expected) {
  return Array.isArray(actual) &&
    actual.length === expected.length &&
    JSON.stringify([...actual].sort()) === JSON.stringify([...expected].sort());
}

function validateOrdersEvidence(snapshot) {
  const columns = new Set(snapshot.orders_columns ?? []);
  if (!columns.has("order_payload_hash") || !columns.has("refund_at")) {
    throw new Error("TEST D1 orders table is missing migration 0005 columns.");
  }
  if (typeof snapshot.orders_sql !== "string" ||
      !/order_payload_hash\\s+TEXT/i.test(snapshot.orders_sql) ||
      !/length\\s*\\(\\s*order_payload_hash\\s*\\)\\s*=\\s*64/i.test(snapshot.orders_sql) ||
      !/order_payload_hash\\s+NOT\\s+GLOB\\s+'\\*\\[\\^0-9a-f\\]\\*'/i.test(snapshot.orders_sql) ||
      !/refund_at\\s+TEXT/i.test(snapshot.orders_sql)) {
    throw new Error("TEST D1 orders migration 0005 constraints do not match.");
  }
  if (typeof snapshot.refund_index_sql !== "string" ||
      !/WHERE\\s+refund_at\\s+IS\\s+NOT\\s+NULL/i.test(snapshot.refund_index_sql)) {
    throw new Error("TEST D1 migration 0005 partial refund index is missing or incorrect.");
  }
}

export function buildTestD1TableCountSql(schemaTables, migrations) {
  const generation = resolveD1SchemaGeneration(schemaTables, migrations);
  return "SELECT " + generation.application_tables.map(name =>
    '(SELECT COUNT(*) FROM "' + name + '") AS "' + name + '"'
  ).join(", ") + ";";
}

export function buildTestD1BackupPlan(snapshot) {
  if (!snapshot ||
      snapshot.database_name !== TEST_D1.name ||
      snapshot.database_id !== TEST_D1.id) {
    throw new Error("TEST backup plan source is not the pinned TEST licensing D1.");
  }
  if (snapshot.database_id === PRODUCTION_D1.id ||
      snapshot.database_id === "3ec94ad0-ed54-413c-82a8-3bc274e68b81") {
    throw new Error("Refusing a non-TEST D1 backup source.");
  }

  const generation = resolveD1SchemaGeneration(snapshot.schema_tables, snapshot.migrations);
  validateOrdersEvidence(snapshot);

  if (!Array.isArray(snapshot.foreign_key_violations) ||
      snapshot.foreign_key_violations.length !== 0) {
    throw new Error("TEST D1 foreign-key check did not return zero violations.");
  }

  const expectedTables = [...generation.application_tables].sort();
  const counts = snapshot.table_counts;
  if (!counts || typeof counts !== "object" || Array.isArray(counts) ||
      !exactSortedSet(Object.keys(counts), expectedTables)) {
    throw new Error("TEST D1 row counts do not cover exactly the approved " +
      expectedTables.length + " application tables.");
  }
  for (const name of expectedTables) {
    if (!Number.isSafeInteger(Number(counts[name])) || Number(counts[name]) < 0) {
      throw new Error("TEST D1 row count is invalid for " + name + ".");
    }
  }

  const policySchemaObjects = generation.id === "policy-15-table"
    ? validatePolicySchemaObjects(snapshot.policy_schema_objects)
    : undefined;

  return Object.freeze({
    schema_generation: generation.id,
    manifest_version: generation.manifest_version,
    table_names: [...generation.application_tables],
    migration_names: [...generation.required_migrations],
    count_sql: buildTestD1TableCountSql(snapshot.schema_tables, snapshot.migrations),
    table_count: expectedTables.length,
    manifest_fields: Object.freeze({
      version: generation.manifest_version,
      ...(generation.id === "policy-15-table" ? { schema_generation: generation.id } : {}),
      database_name: TEST_D1.name,
      database_id: TEST_D1.id,
      created_at_utc: snapshot.created_at_utc ?? new Date().toISOString(),
      schema_tables: expectedTables,
      migrations: [...generation.required_migrations],
      foreign_key_violations: 0,
      tables: Object.fromEntries(expectedTables.map(name => [name, Number(counts[name])])),
      ...(policySchemaObjects ? { policy_schema_objects: policySchemaObjects } : {})
    })
  });
}

export function createTestD1BackupManifest(snapshot, encryptedSha256) {
  if (typeof encryptedSha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(encryptedSha256)) {
    throw new Error("Encrypted TEST backup SHA-256 must be 64 lowercase hexadecimal characters.");
  }
  const plan = buildTestD1BackupPlan(snapshot);
  return {
    ...plan.manifest_fields,
    encrypted_sha256: encryptedSha256,
    encryption_mode: "age-recipient"
  };
}
