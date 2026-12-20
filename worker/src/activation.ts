import { addUtcDays, entitlementStatus } from "./dates.ts";
import {
  base64Url, encryptEnvelope, hmacHex, sha256, signLicense
} from "./crypto.ts";
import { getLicenseConfig } from "./config.ts";
import { consumeRateLimit, normalizeEmail } from "./identity.ts";
import { persistTrialIssuance } from "./trial-issuance.ts";

interface Statement {
  bind(...values: unknown[]): Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
interface Database {
  prepare(sql: string): Statement;
  batch<T = unknown>(statements: Statement[]): Promise<T[]>;
}
export interface ActivationEnvironment {
  DB: Database;
  EMAIL_VERIFICATION_PEPPER?: string;
  EMAIL_OUTBOX_ENCRYPTION_KEY?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64?: string;
  LICENSE_ACTIVE_KEY_VERSION?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V1?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V1?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V2?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V2?: string;
}
export interface ApiResult {
  body: Record<string, unknown>;
  status: number;
}

const SITE_ORIGIN = "https://berkahtigaputeri.co.id";
const EMAIL_ACK = {
  status: "ACCEPTED",
  message: "Jika permintaan sesuai dengan akun yang terdaftar, email akan dikirim."
};
const encoder = new TextEncoder();

function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}
function exactKeys(value: unknown, keys: string[]): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const actual = Object.keys(value);
  return actual.length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
function validHwid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}
function fail(code: string, message: string, status: number): ApiResult {
  return { body: { error: code, message }, status };
}
function ok(data: Record<string, unknown>, status = 200): ApiResult {
  return { body: data, status };
}
async function readJson(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new Error("CONTENT_TYPE");
  }
  const raw = await request.text();
  if (encoder.encode(raw).length > 8192) throw new Error("BODY_TOO_LARGE");
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error("INVALID_JSON"); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("INVALID_REQUEST");
  return parsed as Record<string, unknown>;
}

async function hasTrialClaim(db: Database, hwid: string): Promise<boolean> {
  const digest = await sha256(hwid);
  const row = await db.prepare(
    "SELECT id FROM licenses WHERE license_plan='TRIAL' AND hwid=? LIMIT 1"
  ).bind(hwid).first<{ id: string }>();
  if (row) return true;
  const legacy = await db.prepare(
    "SELECT id FROM audit_log WHERE event_type='TRIAL_HWID_CLAIM' AND subject_hash=? LIMIT 1"
  ).bind(digest).first<{ id: string }>();
  return !!legacy;
}

async function queueVerification(
  env: ActivationEnvironment,
  email: string,
  hwid: string,
  nowEpochMillis: number,
  verificationExpiryMinutes: number
): Promise<boolean> {
  if (!env.EMAIL_VERIFICATION_PEPPER || !env.EMAIL_OUTBOX_ENCRYPTION_KEY) {
    throw new Error("VERIFICATION_UNAVAILABLE");
  }
  const now = new Date(nowEpochMillis).toISOString();
  const token = base64Url(randomBytes(32));
  const pendingId = base64Url(randomBytes(18));
  const outboxId = base64Url(randomBytes(18));
  const tokenHash = await sha256(token);
  const codeHash = await hmacHex(env.EMAIL_VERIFICATION_PEPPER, "token-only:" + token);
  const csrfNonce = await hmacHex(env.EMAIL_VERIFICATION_PEPPER, "csrf:" + token);
  const tokenExpires = new Date(nowEpochMillis + verificationExpiryMinutes * 60_000).toISOString();
  const requestExpires = new Date(nowEpochMillis + 24 * 60 * 60_000).toISOString();
  const key = "TRIAL_VERIFICATION:" + pendingId + ":1";
  const verifyUrl = SITE_ORIGIN + "/api/license/verify?token=" + token + "&csrf=" + csrfNonce;
  const encrypted = await encryptEnvelope(
    env.EMAIL_OUTBOX_ENCRYPTION_KEY,
    JSON.stringify({ token, csrfNonce, verifyUrl, verificationExpiryMinutes }),
    key
  );
  const templateVariables = JSON.stringify({
    template: "TRIAL_VERIFICATION",
    pendingVerificationId: pendingId,
    verificationExpiryMinutes
  });
  const recipientHash = await sha256(email);

  const results = await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO customers(id,store_name,email,whatsapp,hwid,created_at,updated_at) " +
      "VALUES(?, '', ?, '', ?, ?, ?) ON CONFLICT(email,hwid) DO NOTHING"
    ).bind(base64Url(randomBytes(18)), email, hwid, now, now),
    env.DB.prepare(
      "INSERT INTO verification_tokens(id,customer_id,email,hwid,token_hash,code_hmac,token_generation,status,created_at,expires_at,token_expires_at,send_attempts,failed_code_attempts,delivery_state) " +
      "SELECT ?,id,?,?,?,?,1,'PENDING',?,?,?,1,0,'QUEUED' FROM customers " +
      "WHERE email=? AND hwid=? AND NOT EXISTS(SELECT 1 FROM licenses WHERE license_plan='TRIAL' AND hwid=?) " +
      "AND NOT EXISTS(SELECT 1 FROM audit_log WHERE event_type='TRIAL_HWID_CLAIM' AND subject_hash=?)"
    ).bind(pendingId, email, hwid, tokenHash, codeHash, now, requestExpires, tokenExpires, email, hwid, hwid, await sha256(hwid)),
    env.DB.prepare(
      "UPDATE verification_tokens SET status='SUPERSEDED' WHERE email=? AND hwid=? AND status='PENDING' AND id<>? " +
      "AND EXISTS(SELECT 1 FROM verification_tokens WHERE id=? AND status='PENDING')"
    ).bind(email, hwid, pendingId, pendingId),
    env.DB.prepare(
      "UPDATE email_outbox SET status='FAILED',safe_error_code='VERIFICATION_SUPERSEDED',last_error_code='VERIFICATION_SUPERSEDED'," +
      "sensitive_payload_ciphertext=NULL,sensitive_payload_nonce=NULL,lease_until=NULL,updated_at=? " +
      "WHERE event_type='TRIAL_VERIFICATION' AND status IN ('PENDING','FAILED') " +
      "AND trial_verification_id IN (SELECT id FROM verification_tokens WHERE email=? AND hwid=? AND status='SUPERSEDED')"
    ).bind(now, email, hwid),
    env.DB.prepare(
      "INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,trial_verification_id,template_variables_json,recipient_email," +
      "sensitive_payload_ciphertext,sensitive_payload_nonce,encryption_key_version,status,attempt_count,created_at,updated_at," +
      "dedupe_key,template,recipient_hash,payload_json_minimal,attempts) " +
      "SELECT ?,?,'TRIAL_VERIFICATION',c.id,?, ?,c.email,?,?,1,'PENDING',0,?,?,?,'TRIAL_VERIFICATION',?,?,0 " +
      "FROM customers c WHERE c.email=? AND c.hwid=? AND EXISTS(SELECT 1 FROM verification_tokens v WHERE v.id=? AND v.status='PENDING') " +
      "ON CONFLICT(idempotency_key) DO NOTHING"
    ).bind(outboxId, key, pendingId, templateVariables, encrypted.ciphertext, encrypted.nonce,
      now, now, key, recipientHash, templateVariables, email, hwid, pendingId)
  ]);
  return ((results[1] as { meta?: { changes?: number } })?.meta?.changes ?? 0) === 1;
}

export async function requestTrial(
  request: Request,
  env: ActivationEnvironment,
  nowEpochMillis = Date.now()
): Promise<ApiResult> {
  const body = await readJson(request);
  if (!exactKeys(body, ["email", "hwid"])) return fail("INVALID_FORMAT", "Data permintaan tidak valid.", 400);
  const email = normalizeEmail(body.email);
  if (!validHwid(body.hwid)) return fail("INVALID_HWID", "HWID tidak valid.", 400);
  const config = await getLicenseConfig(env.DB, nowEpochMillis);
  if (!config.trial_enabled) return fail("TRIAL_DISABLED", "Trial baru sedang tidak tersedia.", 403);
  if (await hasTrialClaim(env.DB, body.hwid)) {
    return fail("TRIAL_ALREADY_USED", "Trial untuk perangkat ini sudah pernah digunakan.", 403);
  }
  const rate = await consumeRateLimit(env.DB, "TRIAL_VERIFICATION", email, body.hwid, 3, 60 * 60 * 1000, nowEpochMillis);
  if (!rate.allowed) return fail("RATE_LIMITED", "Batas permintaan verifikasi tercapai. Coba lagi nanti.", 429);
  const created = await queueVerification(env, email, body.hwid, nowEpochMillis, config.verification_expiry_minutes);
  if (!created) {
    if (await hasTrialClaim(env.DB, body.hwid)) return fail("TRIAL_ALREADY_USED", "Trial untuk perangkat ini sudah pernah digunakan.", 403);
    throw new Error("INVALID_CONFIG");
  }
  return ok({
    status: "PENDING_VERIFICATION",
    message: "Cek email untuk verifikasi. Trial mulai dihitung setelah konfirmasi berhasil."
  }, 202);
}

export async function resendVerification(
  request: Request,
  env: ActivationEnvironment,
  nowEpochMillis = Date.now()
): Promise<ApiResult> {
  const body = await readJson(request);
  if (!exactKeys(body, ["email", "hwid"])) return fail("INVALID_FORMAT", "Permintaan tidak valid.", 400);
  const email = normalizeEmail(body.email);
  if (!validHwid(body.hwid)) return fail("INVALID_HWID", "Permintaan tidak valid.", 400);
  const config = await getLicenseConfig(env.DB, nowEpochMillis);
  const rate = await consumeRateLimit(env.DB, "VERIFICATION_RESEND", email, body.hwid, 3, 60 * 60 * 1000, nowEpochMillis);
  if (rate.allowed) {
    const pending = await env.DB.prepare(
      "SELECT id FROM verification_tokens WHERE email=? AND hwid=? AND status='PENDING' AND expires_at>? AND token_expires_at>? ORDER BY created_at DESC LIMIT 1"
    ).bind(email, body.hwid, new Date(nowEpochMillis).toISOString(), new Date(nowEpochMillis).toISOString())
      .first<{ id: string }>();
    if (pending) await queueVerification(env, email, body.hwid, nowEpochMillis, config.verification_expiry_minutes);
  }
  return ok(EMAIL_ACK, 202);
}

export async function verificationPage(request: Request, env: ActivationEnvironment): Promise<Response> {
  const url = new URL(request.url);
  const token = url.searchParams.get("token") ?? "";
  const csrf = url.searchParams.get("csrf") ?? "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(token) || !/^[0-9a-f]{64}$/.test(csrf)) {
    return new Response("Tautan verifikasi tidak berlaku.", {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" }
    });
  }
  const tokenHash = await sha256(token);
  const row = await env.DB.prepare(
    "SELECT id,status,token_expires_at,expires_at FROM verification_tokens WHERE token_hash=?"
  ).bind(tokenHash).first<{ id: string; status: string; token_expires_at: string; expires_at: string }>();
  if (!row || row.status !== "PENDING" || row.token_expires_at <= new Date().toISOString() || row.expires_at <= new Date().toISOString()) {
    return new Response("Tautan verifikasi tidak berlaku atau telah kedaluwarsa.", {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" }
    });
  }
  const nonce = base64Url(randomBytes(18));
  const escapedToken = token.replace(/[^A-Za-z0-9_-]/g, "");
  const html = `<!doctype html><html lang="id"><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Verifikasi BERKAH POS</title>
  <main><h1>Konfirmasi email</h1><p>Membuka tautan ini tidak mengaktifkan trial. Tekan tombol untuk menyelesaikan verifikasi.</p>
  <button id="confirm" type="button">Konfirmasi email</button><p id="message" role="status"></p></main>
  <script nonce="${nonce}">
  document.getElementById("confirm").addEventListener("click", async () => {
    const button = document.getElementById("confirm");
    const message = document.getElementById("message");
    button.disabled = true;
    try {
      const response = await fetch("/api/license/verify/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ token: "${escapedToken}" })
      });
      const result = await response.json();
      message.textContent = response.ok && result.ok
        ? "Email terverifikasi. Lisensi trial telah diproses dan akan dikirim melalui email."
        : (result.error && result.error.message) || "Verifikasi tidak berhasil. Minta tautan baru.";
    } catch {
      message.textContent = "Layanan tidak dapat dihubungi. Coba lagi.";
    } finally {
      button.disabled = false;
    }
  });
  </script></html>`;
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; script-src 'nonce-" + nonce + "'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'"
    }
  });
}

export async function confirmVerification(
  request: Request,
  env: ActivationEnvironment,
  nowEpochMillis = Date.now()
): Promise<ApiResult> {
  if (request.headers.get("Origin") !== SITE_ORIGIN || request.headers.get("Sec-Fetch-Site") !== "same-origin") {
    return fail("UNAUTHORIZED", "Konfirmasi email hanya dapat dilakukan dari halaman resmi.", 401);
  }
  const body = await readJson(request);
  if (!exactKeys(body, ["token"]) || typeof body.token !== "string" ||
      !/^[A-Za-z0-9_-]{43}$/.test(body.token)) {
    return fail("INVALID_FORMAT", "Token verifikasi tidak valid.", 400);
  }
  const now = new Date(nowEpochMillis).toISOString();
  const tokenHash = await sha256(body.token);
  const row = await env.DB.prepare(
    "SELECT id,customer_id,email,hwid,status,expires_at,token_expires_at FROM verification_tokens WHERE token_hash=?"
  ).bind(tokenHash).first<{
    id: string; customer_id: string; email: string; hwid: string;
    status: string; expires_at: string; token_expires_at: string;
  }>();
  if (!row) return fail("TOKEN_INVALID", "Tautan verifikasi tidak berlaku.", 401);
  if (row.status === "CONSUMED") return fail("TOKEN_ALREADY_USED", "Tautan verifikasi sudah digunakan.", 409);
  if (row.status !== "PENDING") return fail("TOKEN_INVALID", "Tautan verifikasi tidak berlaku.", 401);
  if (row.expires_at <= now || row.token_expires_at <= now) {
    return fail("TOKEN_EXPIRED", "Tautan verifikasi telah kedaluwarsa. Minta tautan baru.", 410);
  }
  if (await hasTrialClaim(env.DB, row.hwid)) {
    return fail("TRIAL_ALREADY_USED", "Trial untuk perangkat ini sudah pernah digunakan.", 403);
  }

  const config = await getLicenseConfig(env.DB, nowEpochMillis);
  const today = now.slice(0, 10);
  const exp = addUtcDays(today, config.trial_days);
  const signed = await signLicense(env, {
    v: Number(env.LICENSE_ACTIVE_KEY_VERSION ?? "1") as 1 | 2,
    email: row.email,
    hwid: row.hwid,
    plan: "TRIAL",
    modules: ["COMPLETE"],
    issued: today,
    exp
  });
  const created = await persistTrialIssuance(
    env,
    row,
    signed,
    {
      licenseId: base64Url(randomBytes(18)),
      outboxId: base64Url(randomBytes(18)),
      reminderId: base64Url(randomBytes(18))
    },
    today,
    config.trial_days,
    config.grace_days,
    now
  );
  if (!created) return fail("TRIAL_ALREADY_USED", "Trial untuk perangkat ini sudah pernah digunakan.", 403);
  return ok({
    status: "VERIFIED",
    license_token: signed.file,
    plan: "TRIAL",
    exp,
    aktif_sampai: addUtcDays(exp, -1),
    message: "Email berhasil diverifikasi. Lisensi trial telah diterbitkan."
  });
}

export async function checkLicenseStatus(
  request: Request,
  env: ActivationEnvironment,
  nowEpochMillis = Date.now()
): Promise<ApiResult> {
  const body = await readJson(request);
  if (!exactKeys(body, ["email", "hwid"])) return fail("INVALID_FORMAT", "Data status lisensi tidak valid.", 400);
  const email = normalizeEmail(body.email);
  if (!validHwid(body.hwid)) return fail("INVALID_HWID", "HWID tidak valid.", 400);
  const config = await getLicenseConfig(env.DB, nowEpochMillis);
  const customer = await env.DB.prepare(
    "SELECT id,email_verified_at FROM customers WHERE email=? AND hwid=?"
  ).bind(email, body.hwid).first<{ id: string; email_verified_at: string | null }>();

  if (customer) {
    const license = await env.DB.prepare(
      "SELECT license_plan,exp,status,license_file FROM licenses WHERE customer_id=? AND hwid=? " +
      "AND status<>'CLAIM_ONLY' ORDER BY exp DESC,created_at DESC LIMIT 1"
    ).bind(customer.id, body.hwid).first<{ license_plan: string; exp: string; status: string; license_file: string }>();
    if (license) {
      const today = new Date(nowEpochMillis).toISOString().slice(0, 10);
      const entitlement = license.status === "ACTIVE"
        ? entitlementStatus(license.exp, today, config.grace_days)
        : "EXPIRED";
      const status = entitlement === "ACTIVE"
        ? license.license_plan === "TRIAL" ? "TRIAL_ACTIVE" : "ACTIVE"
        : entitlement;
      return ok({
        status,
        plan: license.license_plan,
        exp: license.exp,
        aktif_sampai: addUtcDays(license.exp, -1),
        email_verified: !!customer.email_verified_at,
        writes_locked: license.status !== "ACTIVE" || status !== "ACTIVE" && status !== "TRIAL_ACTIVE",
        payment_state: license.status === "ACTIVE" ? undefined : license.status,
        server_time_utc: new Date(nowEpochMillis).toISOString()
      });
    }
  }

  const pending = await env.DB.prepare(
    "SELECT id FROM verification_tokens WHERE email=? AND hwid=? AND status='PENDING' AND expires_at>? AND token_expires_at>? LIMIT 1"
  ).bind(email, body.hwid, new Date(nowEpochMillis).toISOString(), new Date(nowEpochMillis).toISOString()).first<{ id: string }>();
  if (pending) return ok({ status: "PENDING_VERIFICATION" });
  if (await hasTrialClaim(env.DB, body.hwid)) return ok({ status: "TRIAL_ALREADY_USED" });
  return ok({ status: "NOT_FOUND", server_time_utc: new Date(nowEpochMillis).toISOString() });
}

export async function resendLicense(
  request: Request,
  env: ActivationEnvironment,
  nowEpochMillis = Date.now()
): Promise<ApiResult> {
  const body = await readJson(request);
  if (!exactKeys(body, ["email", "hwid"])) return fail("INVALID_FORMAT", "Permintaan tidak valid.", 400);
  const email = normalizeEmail(body.email);
  if (!validHwid(body.hwid)) return fail("INVALID_HWID", "Permintaan tidak valid.", 400);
  const rate = await consumeRateLimit(env.DB, "LICENSE_RESEND", email, body.hwid, 3, 60 * 60 * 1000, nowEpochMillis);
  if (!rate.allowed) return ok(EMAIL_ACK, 202);
  if (!env.EMAIL_OUTBOX_ENCRYPTION_KEY) return ok(EMAIL_ACK, 202);

  const today = new Date(nowEpochMillis).toISOString().slice(0, 10);
  const license = await env.DB.prepare(
    "SELECT c.id AS customer_id,c.email,l.id AS license_id,l.license_file,l.order_id,l.license_plan," +
    "l.hwid,l.issued,l.exp,o.price_snapshot,o.term_days_snapshot " +
    "FROM customers c JOIN licenses l ON l.customer_id=c.id LEFT JOIN orders o ON o.id=l.order_id " +
    "WHERE c.email=? AND c.hwid=? AND l.status='ACTIVE' AND l.exp>? AND l.license_plan IN ('TRIAL','MONTHLY','ANNUAL') " +
    "ORDER BY l.exp DESC LIMIT 1"
  ).bind(email, body.hwid, today).first<{
    customer_id: string; email: string; license_id: string; license_file: string;
    order_id: string | null; license_plan: "TRIAL" | "MONTHLY" | "ANNUAL";
    hwid: string; issued: string; exp: string;
    price_snapshot: number | null; term_days_snapshot: number | null;
  }>();
  if (license && license.license_file) {
    const version = Number(env.LICENSE_ACTIVE_KEY_VERSION ?? "1");
    let signed: Awaited<ReturnType<typeof signLicense>>;
    try {
      signed = await signLicense(env, {
        v: version as 1 | 2,
        email: license.email,
        hwid: license.hwid,
        plan: license.license_plan,
        modules: ["COMPLETE"],
        issued: license.issued,
        exp: license.exp
      });
    } catch {
      // Keep the public response non-enumerating if an account exists but
      // delivery cannot be prepared with the active signing configuration.
      return ok(EMAIL_ACK, 202);
    }
    const key = "LICENSE_RESEND:" + license.license_id + ":" + rate.window_started_at;
    const now = new Date(nowEpochMillis).toISOString();
    const envelope = await encryptEnvelope(
      env.EMAIL_OUTBOX_ENCRYPTION_KEY,
      JSON.stringify({
        license: signed.file,
        orderId: license.order_id,
        term: license.license_plan,
        termDaysSnapshot: license.term_days_snapshot,
        trialDays: license.license_plan === "TRIAL" ? license.term_days_snapshot : undefined,
        amountRupiah: license.price_snapshot
      }),
      key
    );
    const recipientHash = await sha256(email);
    const variables = JSON.stringify({ template: "LICENSE_RESEND", licenseId: license.license_id });
    const batch = await env.DB.batch([
      env.DB.prepare("UPDATE licenses SET payload=?,license_file=? WHERE id=? AND status='ACTIVE' AND hwid=? AND exp=?")
        .bind(signed.canonical, signed.file, license.license_id, license.hwid, license.exp),
      env.DB.prepare(
        "INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,license_id,order_id,recipient_email," +
        "sensitive_payload_ciphertext,sensitive_payload_nonce,encryption_key_version,status,attempt_count,created_at,updated_at," +
        "dedupe_key,template,recipient_hash,payload_json_minimal,attempts) " +
        "SELECT ?,?,'LICENSE_RESEND',?,?,?,?,?,?,1,'PENDING',0,?,?,?,?,?,?,0 " +
        "WHERE EXISTS(SELECT 1 FROM licenses WHERE id=? AND status='ACTIVE' AND license_file=?) " +
        "ON CONFLICT(idempotency_key) DO NOTHING"
      ).bind(
        base64Url(randomBytes(18)), key, license.customer_id, license.license_id, license.order_id,
        email, envelope.ciphertext, envelope.nonce, now, now, key, "LICENSE_RESEND",
        recipientHash, variables, license.license_id, signed.file
      )
    ]);
    if (((batch[0] as { meta?: { changes?: number } })?.meta?.changes ?? 0) !== 1) {
      return ok(EMAIL_ACK, 202);
    }
  }
  return ok(EMAIL_ACK, 202);
}
