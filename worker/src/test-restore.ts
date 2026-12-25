import {
  executeTestD1RestoreBatch,
  validateTestD1RestorePlan
} from "../scripts/test-d1-restore-batch.mjs";
import {
  LEGACY_RESTORE_TABLES,
  POLICY_HISTORY_TABLES
} from "../scripts/test-d1-restore-contract.mjs";

interface PreparedStatement {
  bind(...values: unknown[]): PreparedStatement;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
}
interface D1RestoreBinding {
  prepare(sql: string): PreparedStatement;
  batch<T = unknown>(statements: PreparedStatement[]): Promise<T[]>;
}
interface Env {
  RESTORE_DB?: D1RestoreBinding;
  TEST_RESTORE_DATABASE_ID?: string;
  TEST_RESTORE_TOKEN?: string;
}

const TEST_DATABASE_ID = "c482177c-fcbf-4082-abcc-f8e868a4347b";
const MAX_BODY_BYTES = 16 * 1024 * 1024;
const PATH = "/__test/restore/v2";
const PREFLIGHT_PATH = "/__test/restore/v2/preflight";
const encoder = new TextEncoder();

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      "Pragma": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    }
  });
}

function constantTimeEqual(left: string, right: string): boolean {
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return difference === 0;
}

function exactKeys(value: unknown, keys: string[]): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const actual = Object.keys(value);
  return actual.length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

export async function readLimitedRequestBody(
  request: Request,
  maxBytes = MAX_BODY_BYTES
): Promise<string> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0 || !request.body) {
    if (!request.body) return "";
    throw new Error("INVALID_BODY_LIMIT");
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        try { await reader.cancel(); } catch { /* cancellation is best-effort */ }
        throw new Error("PAYLOAD_TOO_LARGE");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("INVALID_BODY_ENCODING");
  }
}

async function readOnlyPreflight(db: D1RestoreBinding) {
  const all = async <T = Record<string, unknown>>(sql: string): Promise<T[]> => {
    const result = await db.prepare(sql).all<T>();
    if (!result || !Array.isArray(result.results)) {
      throw new Error("TEST restore preflight query returned an invalid result.");
    }
    return result.results;
  };

  const schemaRows = await all<{ name: string }>(
    "SELECT name FROM sqlite_schema WHERE type='table' " +
    "AND name NOT LIKE 'sqlite_%' AND name NOT GLOB '_cf_*' " +
    "AND name<>'d1_migrations' ORDER BY name"
  );
  const migrationRows = await all<{ name: string }>(
    "SELECT name FROM d1_migrations ORDER BY name"
  );
  const foreignKeyViolations = await all(
    "PRAGMA foreign_key_check"
  );
  const legacyClaims = await all<{ name: string }>(
    "SELECT name FROM sqlite_schema WHERE type='table' AND name='hwid_claims'"
  );
  const policySchemaObjects = await all<{ type: string; name: string; sql: string }>(
    "SELECT type,name,sql FROM sqlite_schema " +
    "WHERE name GLOB 'policy_*' OR name GLOB 'idx_policy_*' ORDER BY type,name"
  );

  const tableNames = [...LEGACY_RESTORE_TABLES, ...POLICY_HISTORY_TABLES];
  const counts = await Promise.all(tableNames.map(async table => {
    const rows = await all<{ count: number }>('SELECT COUNT(*) AS count FROM "' + table + '"');
    if (rows.length !== 1 || !Number.isSafeInteger(Number(rows[0].count))) {
      throw new Error("TEST restore preflight row count could not be read.");
    }
    return [table, Number(rows[0].count)] as const;
  }));
  const tableCounts = Object.fromEntries(counts);
  const policyTableCounts = Object.fromEntries(
    POLICY_HISTORY_TABLES.map(table => [table, tableCounts[table]])
  );
  const restoreReceipts = await all<{
    id: string;
    action: string;
    target_type: string;
    target_id: string;
    actor_type: string;
    new_value_json: string;
  }>(
    "SELECT id,action,target_type,target_id,actor_type,new_value_json " +
    "FROM audit_log WHERE action='TEST_POLICY_ARCHIVE_INITIAL_IMPORT' " +
    "AND target_type='D1_DATABASE' AND target_id='" + TEST_DATABASE_ID + "' " +
    "AND actor_type='SYSTEM' ORDER BY created_at,id"
  );

  return {
    database_name: "berkah-pos-licensing-test",
    database_id: TEST_DATABASE_ID,
    schema_tables: schemaRows.map(row => row.name),
    migrations: migrationRows.map(row => row.name),
    foreign_key_violations: foreignKeyViolations,
    legacy_claims_table_present: legacyClaims.length > 0,
    policy_schema_objects: policySchemaObjects,
    table_counts: tableCounts,
    policy_table_counts: policyTableCounts,
    restore_receipts: restoreReceipts
  };
}

export async function handleTestRestore(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const isPreflight = url.pathname === PREFLIGHT_PATH;
  if (url.pathname !== PATH && !isPreflight) {
    return response({ ok: false, error: { code: "NOT_FOUND" } }, 404);
  }
  if ((isPreflight && request.method !== "GET") ||
      (!isPreflight && request.method !== "POST")) {
    return response({ ok: false, error: { code: "METHOD_NOT_ALLOWED" } }, 405);
  }

  if (env.TEST_RESTORE_DATABASE_ID !== TEST_DATABASE_ID ||
      !env.RESTORE_DB ||
      typeof env.TEST_RESTORE_TOKEN !== "string" ||
      env.TEST_RESTORE_TOKEN.length < 32) {
    return response({ ok: false, error: { code: "TEST_RESTORE_NOT_CONFIGURED" } }, 503);
  }

  const authorization = request.headers.get("Authorization") ?? "";
  const prefix = "Bearer ";
  if (!authorization.startsWith(prefix) ||
      !constantTimeEqual(authorization.slice(prefix.length), env.TEST_RESTORE_TOKEN)) {
    // Do not disclose endpoint state to unauthenticated callers.
    return response({ ok: false, error: { code: "NOT_FOUND" } }, 404);
  }

  if (isPreflight) {
    try {
      const snapshot = await readOnlyPreflight(env.RESTORE_DB);
      return response({ ok: true, data: snapshot });
    } catch {
      return response({ ok: false, error: { code: "RESTORE_PREFLIGHT_UNAVAILABLE" } }, 503);
    }
  }

  const contentType = request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    return response({ ok: false, error: { code: "UNSUPPORTED_MEDIA_TYPE" } }, 415);
  }

  const declaredLength = request.headers.get("Content-Length");
  if (declaredLength !== null) {
    const parsedLength = /^[0-9]+$/.test(declaredLength) ? Number(declaredLength) : NaN;
    if (!Number.isSafeInteger(parsedLength) || parsedLength > MAX_BODY_BYTES) {
      return response({ ok: false, error: { code: "PAYLOAD_TOO_LARGE" } }, 413);
    }
  }

  let raw: string;
  try {
    raw = await readLimitedRequestBody(request);
  } catch (error) {
    const code = error instanceof Error && error.message === "PAYLOAD_TOO_LARGE"
      ? "PAYLOAD_TOO_LARGE"
      : "INVALID_BODY";
    return response({ ok: false, error: { code } }, code === "PAYLOAD_TOO_LARGE" ? 413 : 400);
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return response({ ok: false, error: { code: "INVALID_JSON" } }, 400);
  }
  if (!exactKeys(body, ["confirmation", "plan"])) {
    return response({ ok: false, error: { code: "INVALID_RESTORE_REQUEST" } }, 400);
  }

  const confirmation = typeof body.confirmation === "string" ? body.confirmation : "";
  try {
    // Validate before preparing statements or touching the TEST D1 binding.
    await validateTestD1RestorePlan(body.plan, confirmation);
  } catch {
    return response({ ok: false, error: { code: "RESTORE_PLAN_REJECTED" } }, 422);
  }

  try {
    const result = await executeTestD1RestoreBatch({
      db: env.RESTORE_DB,
      bindingName: "RESTORE_DB",
      configuredDatabaseId: env.TEST_RESTORE_DATABASE_ID,
      confirmation,
      plan: body.plan
    });
    return response({ ok: true, data: result });
  } catch {
    // A batch/network error can have an uncertain caller-visible outcome.
    // Never echo SQL, parameters, provider diagnostics, or restore payload data.
    return response({
      ok: false,
      error: {
        code: "RESTORE_OUTCOME_UNCONFIRMED",
        message: "Stop and reconcile the TEST restore receipt and table counts through read-only checks before any retry."
      }
    }, 503);
  }
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleTestRestore(request, env);
  }
};
