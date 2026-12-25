import {
  executeTestD1RestoreBatch,
  validateTestD1RestorePlan
} from "../scripts/test-d1-restore-batch.mjs";

interface PreparedStatement {
  bind(...values: unknown[]): PreparedStatement;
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

export async function handleTestRestore(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname !== PATH) return response({ ok: false, error: { code: "NOT_FOUND" } }, 404);
  if (request.method !== "POST") {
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

  const contentType = request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    return response({ ok: false, error: { code: "UNSUPPORTED_MEDIA_TYPE" } }, 415);
  }

  const declaredLength = request.headers.get("Content-Length");
  if (declaredLength !== null &&
      (!/^[0-9]+$/.test(declaredLength) || Number(declaredLength) > MAX_BODY_BYTES)) {
    return response({ ok: false, error: { code: "PAYLOAD_TOO_LARGE" } }, 413);
  }

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return response({ ok: false, error: { code: "INVALID_BODY" } }, 400);
  }
  if (encoder.encode(raw).length > MAX_BODY_BYTES) {
    return response({ ok: false, error: { code: "PAYLOAD_TOO_LARGE" } }, 413);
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
