import {
  LEGACY_APPLICATION_TABLES,
  LEGACY_REQUIRED_MIGRATIONS,
  PRODUCTION_D1,
  resolveD1SchemaGeneration,
  validateProductionD1Snapshot
} from "./production-d1-backup.mjs";

export const PRODUCTION_ACCOUNT_ID = "151c6548f787c6ccb240876d2a747140";
const API_ROOT = "https://api.cloudflare.com/client/v4/accounts/";

function credentials(env) {
  const token = env.CLOUDFLARE_API_TOKEN;
  const accountId = env.CLOUDFLARE_ACCOUNT_ID || PRODUCTION_ACCOUNT_ID;
  if (typeof token !== "string" || !token.trim()) {
    throw new Error("CLOUDFLARE_API_TOKEN is required.");
  }
  if (accountId !== PRODUCTION_ACCOUNT_ID) {
    throw new Error("Refusing an unexpected Cloudflare account ID.");
  }
  return { token, accountId };
}

async function callD1(path, options = {}, env = process.env, fetchImpl = fetch) {
  const { token, accountId } = credentials(env);
  let response;
  try {
    response = await fetchImpl(
      API_ROOT + accountId + "/d1/database/" + PRODUCTION_D1.id + path,
      {
        ...options,
        headers: {
          Authorization: "Bearer " + token,
          ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...(options.headers ?? {})
        },
        signal: options.signal ?? AbortSignal.timeout(60_000)
      }
    );
  } catch {
    throw new Error("Cloudflare D1 API request could not be completed.");
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Cloudflare D1 API returned an invalid response.");
  }
  if (!response.ok || payload?.success !== true) {
    throw new Error("Cloudflare D1 API request failed (HTTP " + response.status + ").");
  }
  return payload.result;
}

export async function verifyProductionD1TimeTravel(options = {}) {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;
  const database = await callD1(
    "?fields=uuid,name,version",
    { method: "GET" },
    env,
    fetchImpl
  );

  if (database?.uuid !== PRODUCTION_D1.id ||
      database?.name !== PRODUCTION_D1.name ||
      database?.version !== "production") {
    throw new Error("Pinned Production D1 identity or Time Travel backend verification failed.");
  }

  const bookmark = await callD1(
    "/time_travel/bookmark",
    { method: "GET" },
    env,
    fetchImpl
  );
  if (typeof bookmark?.bookmark !== "string" || !bookmark.bookmark.trim()) {
    throw new Error("Production D1 Time Travel did not return a current bookmark.");
  }

  return {
    database_name: database.name,
    database_id: database.uuid,
    version: database.version,
    bookmark_available: true
  };
}

async function queryRows(sql, env, fetchImpl) {
  const result = await callD1(
    "/query",
    {
      method: "POST",
      body: JSON.stringify({ sql })
    },
    env,
    fetchImpl
  );

  if (!Array.isArray(result) ||
      result.some(item => item?.success !== true || !Array.isArray(item?.results))) {
    throw new Error("Production D1 read-only preflight query failed.");
  }
  return result.flatMap(item => item.results);
}

export async function collectProductionD1Snapshot(options = {}) {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;

  const schemaRows = await queryRows(
    "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT GLOB '_cf_*' AND name<>'d1_migrations' ORDER BY name;",
    env,
    fetchImpl
  );
  const migrationRows = await queryRows(
    "SELECT name FROM d1_migrations ORDER BY name;",
    env,
    fetchImpl
  );
  const schemaTables = schemaRows.map(row => row.name);
  const migrations = migrationRows.map(row => row.name);
  const generation = resolveD1SchemaGeneration(schemaTables, migrations);
  const columns = await queryRows("PRAGMA table_info(orders);", env, fetchImpl);
  const orderTable = await queryRows(
    "SELECT sql FROM sqlite_schema WHERE type='table' AND name='orders';",
    env,
    fetchImpl
  );
  const refundIndex = await queryRows(
    "SELECT sql FROM sqlite_schema WHERE type='index' AND name='idx_orders_refund_at';",
    env,
    fetchImpl
  );
  const foreignKeys = await queryRows("PRAGMA foreign_key_check;", env, fetchImpl);
  const policySchemaObjects = generation.id === "policy-15-table"
    ? await queryRows(
      "SELECT type,name,sql FROM sqlite_schema WHERE name GLOB 'policy_*' OR name GLOB 'idx_policy_*' ORDER BY type,name;",
      env,
      fetchImpl
    )
    : [];
  const countSql = "SELECT " + generation.application_tables.map(name =>
    '(SELECT COUNT(*) FROM "' + name + '") AS "' + name + '"'
  ).join(", ") + ";";
  const countRows = await queryRows(countSql, env, fetchImpl);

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
    ...(generation.id === "policy-15-table" ? { policy_schema_objects: policySchemaObjects } : {})
  };

  return {
    ...validateProductionD1Snapshot(snapshot),
    schema_generation: generation.id,
    table_counts_verified: true
  };
}

export async function getProductionD1ExportUrl(options = {}) {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;
  const generation = resolveD1SchemaGeneration(
    options.schema_tables ?? LEGACY_APPLICATION_TABLES,
    options.migrations ?? LEGACY_REQUIRED_MIGRATIONS
  );
  const timeoutMs = options.timeoutMs ?? 30 * 60 * 1000;
  const pollIntervalMs = options.pollIntervalMs ?? 2_000;
  const startedAt = Date.now();

  const initial = await callD1(
    "/export",
    {
      method: "POST",
      body: JSON.stringify({
        output_format: "polling",
        dump_options: {
          compatibility: "d1",
          no_schema: true,
          tables: [...generation.application_tables]
        }
      })
    },
    env,
    fetchImpl
  );

  let result = initial;
  if (result?.status === "error") {
    throw new Error("Production D1 export did not complete successfully.");
  }
  let bookmark = initial?.at_bookmark;
  if (result?.status === "active" &&
      (typeof bookmark !== "string" || !bookmark)) {
    throw new Error("Production D1 export did not return a polling bookmark.");
  }

  while (result?.status === "active") {
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error("Production D1 export exceeded the 30-minute polling limit.");
    }
    await new Promise(resolve => setTimeout(resolve, pollIntervalMs));
    result = await callD1(
      "/export",
      {
        method: "POST",
        body: JSON.stringify({
          output_format: "polling",
          current_bookmark: bookmark
        })
      },
      env,
      fetchImpl
    );
    bookmark = result?.at_bookmark ?? bookmark;
  }

  if (result?.status !== "complete" ||
      typeof result.result?.signed_url !== "string" ||
      !result.result.signed_url.startsWith("https://")) {
    throw new Error("Production D1 export did not complete successfully.");
  }

  return {
    signed_url: result.result.signed_url,
    filename: result.result.filename ?? "production-d1-export.sql",
    schema_generation: generation.id,
    tables: [...generation.application_tables]
  };
}

export function expectedProductionBackupTables(
  schemaTables = LEGACY_APPLICATION_TABLES,
  migrations = LEGACY_REQUIRED_MIGRATIONS
) {
  return [...resolveD1SchemaGeneration(schemaTables, migrations).application_tables].sort();
}

export function expectedProductionBackupMigrations(
  schemaTables = LEGACY_APPLICATION_TABLES,
  migrations = LEGACY_REQUIRED_MIGRATIONS
) {
  return [...resolveD1SchemaGeneration(schemaTables, migrations).required_migrations];
}
