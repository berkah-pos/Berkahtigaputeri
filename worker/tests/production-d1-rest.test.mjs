import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
  PRODUCTION_ACCOUNT_ID,
  verifyProductionD1TimeTravel,
  collectProductionD1Snapshot,
  getProductionD1ExportUrl
} from "../scripts/production-d1-rest.mjs";
import {
  APPLICATION_TABLES,
  POLICY_APPLICATION_TABLES,
  POLICY_REQUIRED_MIGRATIONS,
  PRODUCTION_D1,
  REQUIRED_MIGRATIONS
} from "../scripts/production-d1-backup.mjs";

const token = "synthetic-token-not-real";
const env = {
  CLOUDFLARE_API_TOKEN: token,
  CLOUDFLARE_ACCOUNT_ID: PRODUCTION_ACCOUNT_ID
};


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


function response(result, success = true, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return { success, result }; }
  };
}

test("Time Travel check validates the pinned Production database and reads its current bookmark", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).includes("?fields=")) {
      return response({
        uuid: PRODUCTION_D1.id,
        name: PRODUCTION_D1.name,
        version: "production"
      });
    }
    return response({ bookmark: "synthetic-current-bookmark" });
  };

  const result = await verifyProductionD1TimeTravel({ env, fetchImpl });
  assert.deepEqual(result, {
    database_name: PRODUCTION_D1.name,
    database_id: PRODUCTION_D1.id,
    version: "production",
    bookmark_available: true
  });
  assert.equal(calls.length, 2);
  assert.ok(calls[0].url.endsWith("/d1/database/" + PRODUCTION_D1.id + "?fields=uuid,name,version"));
  assert.ok(calls[1].url.endsWith("/d1/database/" + PRODUCTION_D1.id + "/time_travel/bookmark"));
  assert.ok(calls.every(call => call.options.method === "GET"));
  assert.ok(calls.every(call => call.options.headers.Authorization === "Bearer " + token));
});

test("Time Travel check rejects an alpha backend and does not call restore", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    return response({
      uuid: PRODUCTION_D1.id,
      name: PRODUCTION_D1.name,
      version: "alpha"
    });
  };

  await assert.rejects(
    verifyProductionD1TimeTravel({ env, fetchImpl }),
    /backend verification failed/
  );
  assert.equal(calls.length, 1);
  assert.ok(calls.every(call => !call.url.includes("/restore")));
});

test("D1 REST helper rejects a different Cloudflare account before making a request", async () => {
  let called = false;
  await assert.rejects(
    verifyProductionD1TimeTravel({
      env: { ...env, CLOUDFLARE_ACCOUNT_ID: "b".repeat(32) },
      fetchImpl: async () => { called = true; return response({}); }
    }),
    /unexpected Cloudflare account/
  );
  assert.equal(called, false);
});

test("read-only Production D1 snapshot checks schema, migrations, Child 04 columns/index, counts and foreign keys", async () => {
  const ordered = [...APPLICATION_TABLES].sort();
  const countRow = Object.fromEntries(ordered.map(name => [name, 0]));
  const fetchImpl = async (_url, options) => {
    const sql = JSON.parse(options.body).sql;
    let results;
    if (sql.includes("sqlite_schema") && sql.includes("type='table'") && sql.includes("name NOT LIKE")) {
      results = ordered.map(name => ({ name }));
    } else if (sql.includes("FROM d1_migrations")) {
      results = REQUIRED_MIGRATIONS.map(name => ({ name }));
    } else if (sql.includes("PRAGMA table_info(orders)")) {
      results = [{ name: "id" }, { name: "order_payload_hash" }, { name: "refund_at" }];
    } else if (sql.includes("name='orders'")) {
      results = [{
        sql: "CREATE TABLE orders (order_payload_hash TEXT CHECK(length(order_payload_hash)=64 AND order_payload_hash NOT GLOB '*[^0-9a-f]*'), refund_at TEXT)"
      }];
    } else if (sql.includes("idx_orders_refund_at")) {
      results = [{
        sql: "CREATE INDEX idx_orders_refund_at ON orders(refund_at) WHERE refund_at IS NOT NULL"
      }];
    } else if (sql.includes("PRAGMA foreign_key_check")) {
      results = [];
    } else if (sql.startsWith("SELECT (SELECT COUNT(*)")) {
      results = [countRow];
    } else {
      throw new Error("Unexpected SQL in test: " + sql);
    }
    return response([{ success: true, results }]);
  };

  const result = await collectProductionD1Snapshot({ env, fetchImpl });
  assert.equal(result.database_name, PRODUCTION_D1.name);
  assert.equal(result.database_id, PRODUCTION_D1.id);
  assert.deepEqual(result.schema_tables, ordered);
  assert.deepEqual(result.migrations, [...REQUIRED_MIGRATIONS]);
  assert.equal(result.table_counts_verified, true);
  assert.equal(result.foreign_key_violations, 0);
  assert.deepEqual(Object.keys(result.tables), ordered);
});

test("D1 export requests only the approved 12 application tables and polls until a signed URL is ready", async () => {
  const calls = [];
  let request = 0;
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), body: JSON.parse(options.body) });
    request += 1;
    if (request === 1) {
      return response({ status: "active", at_bookmark: "synthetic-export-bookmark" });
    }
    return response({
      status: "complete",
      at_bookmark: "synthetic-export-bookmark",
      result: {
        filename: "export.sql",
        signed_url: "https://download.example.invalid/export.sql"
      }
    });
  };

  const result = await getProductionD1ExportUrl({
    env,
    fetchImpl,
    pollIntervalMs: 0
  });
  assert.equal(result.filename, "export.sql");
  assert.equal(result.signed_url, "https://download.example.invalid/export.sql");
  assert.equal(calls.length, 2);
  assert.ok(calls.every(call => call.url.endsWith("/d1/database/" + PRODUCTION_D1.id + "/export")));
  assert.deepEqual(calls[0].body.dump_options.tables, APPLICATION_TABLES);
  assert.equal(calls[0].body.dump_options.no_schema, true);
  assert.equal(calls[0].body.output_format, "polling");
  assert.deepEqual(calls[1].body, {
    output_format: "polling",
    current_bookmark: "synthetic-export-bookmark"
  });
});

test("D1 export fails closed if Cloudflare reports an export error", async () => {
  await assert.rejects(
    getProductionD1ExportUrl({
      env,
      fetchImpl: async () => response({
        status: "error",
        error: "synthetic export failure"
      }),
      pollIntervalMs: 0
    }),
    /did not complete successfully/
  );
});

test("read-only Production snapshot recognizes the 15-table policy schema only with migration 0006 and intact policy objects", async () => {
  const ordered = [...POLICY_APPLICATION_TABLES].sort();
  const countRow = Object.fromEntries(ordered.map(name => [name, 0]));
  const schemaObjects = policySchemaObjects();
  const fetchImpl = async (_url, options) => {
    const sql = JSON.parse(options.body).sql;
    let results;
    if (sql.includes("sqlite_schema") && sql.includes("type='table'") && sql.includes("name NOT LIKE")) {
      results = ordered.map(name => ({ name }));
    } else if (sql.includes("FROM d1_migrations")) {
      results = POLICY_REQUIRED_MIGRATIONS.map(name => ({ name }));
    } else if (sql.includes("PRAGMA table_info(orders)")) {
      results = [{ name: "id" }, { name: "order_payload_hash" }, { name: "refund_at" }];
    } else if (sql.includes("name='orders'")) {
      results = [{
        sql: "CREATE TABLE orders (order_payload_hash TEXT CHECK(length(order_payload_hash)=64 AND order_payload_hash NOT GLOB '*[^0-9a-f]*'), refund_at TEXT)"
      }];
    } else if (sql.includes("idx_orders_refund_at")) {
      results = [{
        sql: "CREATE INDEX idx_orders_refund_at ON orders(refund_at) WHERE refund_at IS NOT NULL"
      }];
    } else if (sql.includes("name GLOB 'policy_*'")) {
      results = schemaObjects;
    } else if (sql.includes("PRAGMA foreign_key_check")) {
      results = [];
    } else if (sql.startsWith("SELECT (SELECT COUNT(*)")) {
      results = [countRow];
    } else {
      throw new Error("Unexpected SQL in policy-generation test: " + sql);
    }
    return response([{ success: true, results }]);
  };

  const result = await collectProductionD1Snapshot({ env, fetchImpl });
  assert.equal(result.version, 2);
  assert.equal(result.schema_generation, "policy-15-table");
  assert.equal(result.table_counts_verified, true);
  assert.deepEqual(result.schema_tables, ordered);
  assert.deepEqual(result.migrations, [...POLICY_REQUIRED_MIGRATIONS]);
  assert.equal(Object.keys(result.tables).length, 15);
  assert.equal(result.policy_schema_objects.length, 14);
});

test("read-only Production snapshot rejects a policy table set paired with legacy migration history", async () => {
  const ordered = [...POLICY_APPLICATION_TABLES].sort();
  const fetchImpl = async (_url, options) => {
    const sql = JSON.parse(options.body).sql;
    if (sql.includes("sqlite_schema") && sql.includes("type='table'") && sql.includes("name NOT LIKE")) {
      return response([{ success: true, results: ordered.map(name => ({ name })) }]);
    }
    if (sql.includes("FROM d1_migrations")) {
      return response([{
        success: true,
        results: REQUIRED_MIGRATIONS.map(name => ({ name }))
      }]);
    }
    throw new Error("Snapshot should reject before issuing additional SQL: " + sql);
  };
  await assert.rejects(
    collectProductionD1Snapshot({ env, fetchImpl }),
    /do not match an approved generation/
  );
});

test("D1 export requests exactly the verified 15-table policy generation when supplied its matching migration chain", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), body: JSON.parse(options.body) });
    return response({
      status: "complete",
      result: {
        filename: "policy-export.sql",
        signed_url: "https://download.example.invalid/policy-export.sql"
      }
    });
  };
  const result = await getProductionD1ExportUrl({
    env,
    fetchImpl,
    schema_tables: [...POLICY_APPLICATION_TABLES],
    migrations: [...POLICY_REQUIRED_MIGRATIONS],
    pollIntervalMs: 0
  });
  assert.equal(result.schema_generation, "policy-15-table");
  assert.deepEqual(result.tables, [...POLICY_APPLICATION_TABLES]);
  assert.deepEqual(calls[0].body.dump_options.tables, [...POLICY_APPLICATION_TABLES]);
  assert.equal(calls[0].body.dump_options.tables.length, 15);
});

test("D1 export refuses mixed schema and migration generations before any API request", async () => {
  let called = false;
  await assert.rejects(
    getProductionD1ExportUrl({
      env,
      fetchImpl: async () => {
        called = true;
        return response({});
      },
      schema_tables: [...POLICY_APPLICATION_TABLES],
      migrations: [...REQUIRED_MIGRATIONS]
    }),
    /do not match an approved generation/
  );
  assert.equal(called, false);
});

