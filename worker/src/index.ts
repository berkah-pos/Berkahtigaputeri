import { addUtcDays } from "./dates.ts";
import { getLicenseConfig, publicLicenseConfig } from "./config.ts";
import { normalizeEmail } from "./identity.ts";
import {
  requestTrial, resendVerification, verificationPage, confirmVerification,
  checkLicenseStatus, resendLicense
} from "./activation.ts";
import {
  createPaidOrder, readOrderStatus, acceptMidtransWebhook, processPendingWebhookEvents
} from "./payments.ts";
import {
  adminEnrollStart, adminEnrollConfirm, adminLogin, adminLogout, adminConfigGet,
  adminConfigPut, adminLicensesGet, adminResendLicense, adminHwidReset,
  adminClockRecovery, redeemClockRecovery, adminAuditGet, adminMonitoringGet, queueAlert
} from "./admin.ts";
import { purgeExpiredVerificationPayloads } from "./outbox.ts";
import { dispatchPendingOutbox } from "./outbox-dispatch.ts";
import { queueDueLicenseReminders } from "./reminders.ts";

interface Statement {
  bind(...values: unknown[]): Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
interface Database {
  prepare(sql: string): Statement;
  batch<T = unknown>(statements: Statement[]): Promise<T[]>;
}
export interface Env {
  DB: Database;
  LICENSE_ACTIVE_KEY_VERSION?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V1?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V1?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V2?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V2?: string;
  EMAIL_VERIFICATION_PEPPER?: string;
  EMAIL_OUTBOX_ENCRYPTION_KEY?: string;
  ADMIN_SETUP_TOKEN?: string;
  ADMIN_TOTP_ENCRYPTION_KEY?: string;
  OWNER_ALERT_EMAIL?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM_ADDRESS?: string;
  MIDTRANS_ENVIRONMENT?: string;
  MIDTRANS_SANDBOX_SERVER_KEY?: string;
  MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY?: string;
  MIDTRANS_SIGNATURE_SECRET_KEY_PREVIOUS?: string;
  MIDTRANS_SANDBOX_CLIENT_KEY?: string;
  MIDTRANS_PRODUCTION_SERVER_KEY?: string;
  MIDTRANS_PRODUCTION_SIGNATURE_SECRET_KEY?: string;
  MIDTRANS_PRODUCTION_CLIENT_KEY?: string;
  MIDTRANS_MERCHANT_ID?: string;
  PRODUCTION_VERSION_CODE?: string;
  PRODUCTION_VERSION_NAME?: string;
  PRODUCTION_APK_URL?: string;
  PRODUCTION_APK_SHA256?: string;
  PRODUCTION_RELEASE_NOTES?: string;
  WORKER_VERSION?: string;
}
interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}
const ORIGIN = "https://berkahtigaputeri.co.id";
const API_PATHS = new Set([
  "/api/config",
  "/api/health",
  "/api/order",
  "/api/midtrans-webhook",
  "/api/license/trial-request",
  "/api/license/verify",
  "/api/license/verify/confirm",
  "/api/license/verification/resend",
  "/api/license/check",
  "/api/license/resend",
  "/api/order/status",
  "/api/version",
  "/api/admin/enroll/start",
  "/api/admin/enroll/confirm",
  "/api/admin/login",
  "/api/admin/logout",
  "/api/admin/licenses",
  "/api/admin/resend",
  "/api/admin/hwid-reset",
  "/api/admin/clock-recovery",
  "/api/license/clock-recovery/redeem",
  "/api/admin/audit",
  "/api/admin/monitoring",
  "/api/admin/config"
]);
const jsonHeaders = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store, max-age=0",
  "Pragma": "no-cache",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer"
};
function json(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...jsonHeaders, ...extraHeaders } });
}
function envelope(data: Record<string, unknown>, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return json({ ok: true, data }, status, extraHeaders);
}
function apiError(code: string, message: string, status: number): Response {
  return json({ ok: false, error: { code, message } }, status);
}
function htmlResponse(response: Response): boolean {
  return (response.headers.get("Content-Type") ?? "").toLowerCase().includes("text/html");
}
function fromApiResult(
  result: { body: Record<string, unknown>; status: number; headers?: Record<string, string> },
  raw = false
): Response {
  const headers = result.headers ?? {};
  if (raw) return json(result.body, result.status, headers);
  if (result.body.ok === true || result.body.ok === false) return json(result.body, result.status, headers);
  if (typeof result.body.error === "string") {
    return apiError(
      result.body.error,
      typeof result.body.message === "string" ? result.body.message : "Permintaan tidak dapat diproses.",
      result.status
    );
  }
  return envelope(result.body, result.status, headers);
}
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function allowedCors(request: Request, response: Response): Response {
  const origin = request.headers.get("Origin");
  if (!origin) return response;
  if (origin !== ORIGIN) return apiError("UNAUTHORIZED", "Origin tidak diizinkan.", 403);
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", ORIGIN);
  headers.set("Access-Control-Allow-Credentials", "true");
  headers.set("Access-Control-Allow-Methods", "GET,POST,PUT,OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type,Idempotency-Key,X-Receipt-Token,X-CSRF-Token");
  headers.set("Access-Control-Max-Age", "600");
  headers.set("Vary", "Origin");
  return new Response(response.body, { status: response.status, headers });
}
async function readJson(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new Error("CONTENT_TYPE");
  }
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > 8192) throw new Error("BODY_TOO_LARGE");
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error("INVALID_JSON"); }
  if (!isObject(value)) throw new Error("INVALID_FORMAT");
  return value;
}
function exactKeys(body: Record<string, unknown>, required: string[], optional: string[] = []): boolean {
  const allowed = new Set([...required, ...optional]);
  const keys = Object.keys(body);
  return required.every(key => Object.hasOwn(body, key)) && keys.every(key => allowed.has(key));
}
function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}
function versionResponse(env: Env): Response {
  const versionCode = Number(env.PRODUCTION_VERSION_CODE);
  const apkUrl = env.PRODUCTION_APK_URL ?? "";
  const valid = Number.isSafeInteger(versionCode) && versionCode > 0 &&
    !!env.PRODUCTION_VERSION_NAME && !/-qa|-debug/i.test(env.PRODUCTION_VERSION_NAME) &&
    (() => { try { const u = new URL(apkUrl); return u.protocol === "https:" && u.hostname === "berkahtigaputeri.co.id" && !u.username && !u.password && (u.port === "" || u.port === "443") && u.pathname.toLowerCase().endsWith(".apk"); } catch { return false; } })() &&
    /^[0-9a-f]{64}$/.test(env.PRODUCTION_APK_SHA256 ?? "") &&
    !!env.PRODUCTION_RELEASE_NOTES;
  if (!valid) {
    return new Response(JSON.stringify({ error: "VERSION_UNAVAILABLE", message: "Metadata Production belum tersedia." }), {
      status: 503,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store, max-age=0",
        "X-Content-Type-Options": "nosniff"
      }
    });
  }
  const body = {
    versionCode,
    versionName: env.PRODUCTION_VERSION_NAME,
    apkUrl,
    sha256: env.PRODUCTION_APK_SHA256,
    releaseNotes: env.PRODUCTION_RELEASE_NOTES
  };
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=300, must-revalidate",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
async function configResponse(env: Env): Promise<Response> {
  const config = await getLicenseConfig(env.DB);
  return envelope(publicLicenseConfig(config, new Date().toISOString()));
}
async function orderRoute(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  if (Object.hasOwn(body, "amount") || Object.hasOwn(body, "amountRupiah") ||
      Object.hasOwn(body, "price") || Object.hasOwn(body, "price_snapshot")) {
    return apiError("INVALID_FORMAT", "Harga tidak boleh ditentukan oleh aplikasi.", 400);
  }
  if (!exactKeys(body, ["email", "hwid", "term"], ["store_name", "whatsapp"])) {
    return apiError("INVALID_FORMAT", "Data order tidak valid.", 400);
  }
  const idempotencyKey = request.headers.get("Idempotency-Key") ?? "";
  const result = await createPaidOrder(
    env,
    {
      email: normalizeEmail(body.email),
      hwid: String(body.hwid),
      term: body.term as "MONTHLY" | "ANNUAL",
      storeName: typeof body.store_name === "string" ? body.store_name : "",
      whatsapp: typeof body.whatsapp === "string" ? body.whatsapp : ""
    },
    idempotencyKey
  );
  return fromApiResult(result);
}
async function orderStatusRoute(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  const url = new URL(request.url);
  const receiptToken = request.headers.get("X-Receipt-Token");
  if (!exactKeys(body, ["order_id"]) || url.search.length > 0) {
    return apiError("INVALID_FORMAT", "Status order hanya menerima order_id pada body dan receipt token pada header.", 400);
  }
  const result = await readOrderStatus(env, String(body.order_id), receiptToken);
  return fromApiResult(result);
}
async function webhookRoute(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  const result = await acceptMidtransWebhook(env, body);
  if (result.body.ok === true) return json({ accepted: true }, result.status);
  if (typeof result.body.error === "string") {
    return apiError(result.body.error, String(result.body.message ?? "Notifikasi pembayaran ditolak."), result.status);
  }
  return json({ accepted: true }, result.status);
}
function mapError(error: unknown): Response {
  const code = error instanceof Error ? error.message : "INTERNAL_ERROR";
  const unavailable = new Set([
    "SIGNING_KEY_UNAVAILABLE", "PUBLIC_KEY_UNAVAILABLE", "PUBLIC_KEY_FINGERPRINT_MISMATCH",
    "SIGNING_KEY_MISMATCH", "INVALID_ENCRYPTION_KEY", "INVALID_VERIFICATION_PEPPER",
    "VERIFICATION_UNAVAILABLE", "ADMIN_AUTH_NOT_CONFIGURED", "ADMIN_ALERT_NOT_CONFIGURED",
    "MIDTRANS_CREDENTIALS_UNAVAILABLE", "MIDTRANS_ENVIRONMENT_INVALID", "INVALID_CONFIG"
  ]);
  const invalid = new Set([
    "INVALID_EMAIL", "EMAIL_EAI_UNSUPPORTED", "INVALID_HWID", "INVALID_FORMAT",
    "CONTENT_TYPE", "BODY_TOO_LARGE", "INVALID_JSON", "INVALID_TERM",
    "IDEMPOTENCY_KEY_INVALID", "INVALID_LICENSE_PAYLOAD"
  ]);
  const conflict = new Set([
    "IDEMPOTENCY_CONFLICT", "TOKEN_ALREADY_USED", "ENROLLMENT_CLOSED",
    "IDEMPOTENCY_KEY_REUSED", "MIDTRANS_TRANSACTION_REUSED", "MIDTRANS_TRANSACTION_MISMATCH"
  ]);
  const unauthorized = new Set([
    "UNAUTHORIZED", "TOKEN_INVALID", "RECOVERY_TOKEN_INVALID", "INVALID_SIGNATURE_MIDTRANS",
    "MIDTRANS_SIGNATURE_INVALID", "MIDTRANS_MERCHANT_MISMATCH"
  ]);
  const gone = new Set(["TOKEN_EXPIRED"]);
  const limited = new Set(["RATE_LIMITED"]);
  const status = unavailable.has(code) ? 503 :
    invalid.has(code) ? 400 :
    conflict.has(code) ? 409 :
    unauthorized.has(code) ? 401 :
    gone.has(code) ? 410 :
    limited.has(code) ? 429 :
    code === "ORDER_NOT_FOUND" ? 404 :
    code === "TRIAL_ALREADY_USED" || code === "TRIAL_DISABLED" || code === "EMAIL_NOT_VERIFIED" ? 403 :
    500;
  const message = status === 500 ? "Terjadi kesalahan layanan." :
    status === 503 ? "Layanan belum dikonfigurasi untuk permintaan ini." :
    status === 429 ? "Batas permintaan tercapai. Coba lagi nanti." :
    status === 401 ? "Permintaan tidak dapat diotorisasi." :
    status === 410 ? "Token telah kedaluwarsa." :
    status === 404 ? "Data tidak ditemukan." :
    status === 403 ? "Permintaan tidak diizinkan untuk data ini." :
    "Data permintaan tidak valid.";
  return apiError(code, message, status);
}

export async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  if (method === "OPTIONS") {
    if (request.headers.get("Origin") !== ORIGIN) return apiError("UNAUTHORIZED", "Origin tidak diizinkan.", 403);
    return allowedCors(request, new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } }));
  }
  const origin = request.headers.get("Origin");
  if (origin && origin !== ORIGIN) return apiError("UNAUTHORIZED", "Origin tidak diizinkan.", 403);
  if (path === "/api/version" || path === "/version.json") {
    if (method !== "GET") return apiError("INVALID_FORMAT", "Method tidak didukung.", 405);
    return versionResponse(env);
  }
  if (!API_PATHS.has(path)) return apiError("INVALID_FORMAT", "Endpoint tidak ditemukan.", 404);
  try {
    let response: Response;
    if (path === "/api/config" && method === "GET") response = await configResponse(env);
    else if (path === "/api/health" && method === "GET") {
      response = envelope({
        status: "ok",
        server_time_utc: new Date().toISOString(),
        worker_version: env.WORKER_VERSION ?? "unknown"
      });
    } else if (path === "/api/order" && method === "POST") response = await orderRoute(request, env);
    else if (path === "/api/midtrans-webhook" && method === "POST") response = await webhookRoute(request, env);
    else if (path === "/api/license/trial-request" && method === "POST") response = fromApiResult(await requestTrial(request, env));
    else if (path === "/api/license/verify" && method === "GET") response = await verificationPage(request, env);
    else if (path === "/api/license/verify/confirm" && method === "POST") response = fromApiResult(await confirmVerification(request, env));
    else if (path === "/api/license/verification/resend" && method === "POST") response = fromApiResult(await resendVerification(request, env));
    else if (path === "/api/license/check" && method === "POST") response = fromApiResult(await checkLicenseStatus(request, env));
    else if (path === "/api/license/resend" && method === "POST") response = fromApiResult(await resendLicense(request, env));
    else if (path === "/api/order/status" && method === "POST") response = await orderStatusRoute(request, env);
    else if (path === "/api/admin/enroll/start" && method === "POST") response = fromApiResult(await adminEnrollStart(request, env));
    else if (path === "/api/admin/enroll/confirm" && method === "POST") response = fromApiResult(await adminEnrollConfirm(request, env));
    else if (path === "/api/admin/login" && method === "POST") response = fromApiResult(await adminLogin(request, env));
    else if (path === "/api/admin/logout" && method === "POST") response = fromApiResult(await adminLogout(request, env));
    else if (path === "/api/admin/licenses" && method === "GET") response = fromApiResult(await adminLicensesGet(request, env));
    else if (path === "/api/admin/resend" && method === "POST") response = fromApiResult(await adminResendLicense(request, env));
    else if (path === "/api/admin/hwid-reset" && method === "POST") response = fromApiResult(await adminHwidReset(request, env));
    else if (path === "/api/admin/clock-recovery" && method === "POST") response = fromApiResult(await adminClockRecovery(request, env));
    else if (path === "/api/license/clock-recovery/redeem" && method === "POST") response = fromApiResult(await redeemClockRecovery(request, env));
    else if (path === "/api/admin/audit" && method === "GET") response = fromApiResult(await adminAuditGet(request, env));
    else if (path === "/api/admin/monitoring" && method === "GET") response = fromApiResult(await adminMonitoringGet(request, env));
    else if (path === "/api/admin/config" && method === "GET") response = fromApiResult(await adminConfigGet(request, env));
    else if (path === "/api/admin/config" && method === "PUT") response = fromApiResult(await adminConfigPut(request, env));
    else {
      return apiError("INVALID_FORMAT", "Method tidak didukung untuk endpoint ini.", 405);
    }
    return allowedCors(request, response);
  } catch (error) {
    return allowedCors(request, mapError(error));
  }
}

async function writeCronAudit(env: Env, eventType: "CRON_SUCCESS" | "CRON_FAILED", metadata: Record<string, unknown>) {
  const now = new Date().toISOString();
  await env.DB.prepare(
    "INSERT INTO audit_log(id,actor_type,event_type,metadata_json,created_at) VALUES(?,'SYSTEM',?,?,?)"
  ).bind(base64Url(randomBytes(18)), eventType, JSON.stringify(metadata), now).run();
}

export default {
  async fetch(request: Request, env: Env, ctx?: ExecutionContext) {
    const response = await route(request, env);
    const path = new URL(request.url).pathname;
    const dispatchable = request.method === "POST" && [
      "/api/order", "/api/midtrans-webhook", "/api/license/trial-request",
      "/api/license/verify/confirm", "/api/license/verification/resend",
      "/api/license/resend", "/api/admin/resend", "/api/admin/hwid-reset",
      "/api/admin/clock-recovery", "/api/admin/config"
    ].includes(path);
    if (dispatchable && ctx?.waitUntil) {
      ctx.waitUntil(dispatchPendingOutbox(env).catch(() => undefined));
    }
    return response;
  },
  scheduled(_controller: unknown, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil((async () => {
      try {
        const [queuedReminders] = await Promise.all([
          queueDueLicenseReminders(env),
          purgeExpiredVerificationPayloads({ DB: env.DB }),
          processPendingWebhookEvents(env, 10),
          dispatchPendingOutbox(env)
        ]);
        await writeCronAudit(env, "CRON_SUCCESS", { queued_reminders: queuedReminders });
      } catch (error) {
        const safeCode = error instanceof Error ? error.message.slice(0, 80) : "CRON_FAILED";
        await writeCronAudit(env, "CRON_FAILED", { code: safeCode }).catch(() => undefined);
        if (env.OWNER_ALERT_EMAIL && env.EMAIL_OUTBOX_ENCRYPTION_KEY) {
          await queueAlert(
            env, "CRON_FAILED", "SYSTEM", null, { code: safeCode },
            "unknown", base64Url(randomBytes(18))
          ).catch(() => undefined);
          await dispatchPendingOutbox(env).catch(() => undefined);
        }
      }
    })());
  }
};
