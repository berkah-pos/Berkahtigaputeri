import {
  base64ToBytes, base64Url, base64UrlToBytes, bytesToBase64, decryptEnvelope,
  encryptEnvelope, hmacHex, sha256, signLicense
} from "./crypto.ts";
import {
  DEFAULT_LICENSE_CONFIG, LICENSE_CONFIG_RANGES, getLicenseConfig, writeLicenseConfig,
  validateLicenseConfig
} from "./config.ts";
import { normalizeEmail } from "./identity.ts";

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
export interface AdminEnvironment {
  DB: Database;
  ADMIN_SETUP_TOKEN?: string;
  ADMIN_TOTP_ENCRYPTION_KEY?: string;
  LICENSE_ACTIVE_KEY_VERSION?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V1?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V1?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V2?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V2?: string;
  EMAIL_OUTBOX_ENCRYPTION_KEY?: string;
  OWNER_ALERT_EMAIL?: string;
}
export interface AdminApiResult {
  body: Record<string, unknown>;
  status: number;
  headers?: Record<string, string>;
}
interface AdminSession {
  id: string;
  token_hash: string;
  csrf_hash: string;
  expires_at: string;
}
interface LicenseRow {
  id: string;
  customer_id: string;
  email: string;
  hwid: string;
  license_plan: "TRIAL" | "MONTHLY" | "ANNUAL";
  issued: string;
  exp: string;
  status: string;
  license_file: string;
  order_id: string | null;
}
const COOKIE = "__Host-btp_admin_session";
const SESSION_MS = 8 * 60 * 60 * 1000;
const ENROLL_MS = 10 * 60 * 1000;
const RECOVERY_MS = 24 * 60 * 60 * 1000;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

const ok = (data: Record<string, unknown>, status = 200, headers?: Record<string, string>): AdminApiResult =>
  ({ body: { ok: true, data }, status, headers });
const fail = (code: string, message: string, status: number): AdminApiResult =>
  ({ body: { ok: false, error: { code, message } }, status });

function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index++) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}
function cookieValue(request: Request, name: string): string | null {
  const cookie = request.headers.get("Cookie") ?? "";
  for (const item of cookie.split(";")) {
    const separator = item.indexOf("=");
    if (separator < 0) continue;
    if (item.slice(0, separator).trim() === name) return item.slice(separator + 1).trim();
  }
  return null;
}
function maskedIp(request: Request): string {
  const raw = request.headers.get("CF-Connecting-IP") ?? "";
  if (/^\\d{1,3}(?:\\.\\d{1,3}){3}$/.test(raw)) return raw.split(".").slice(0, 3).join(".") + ".0/24";
  if (/^[0-9a-f:]+$/i.test(raw) && raw.includes(":")) {
    return raw.split(":").slice(0, 4).join(":") + "::/64";
  }
  return "unknown";
}
async function readJson(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new Error("CONTENT_TYPE");
  }
  const raw = await request.text();
  if (encoder.encode(raw).length > 8192) throw new Error("BODY_TOO_LARGE");
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error("INVALID_JSON"); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("INVALID_FORMAT");
  return value as Record<string, unknown>;
}
function validHwid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}
function exactKeys(value: Record<string, unknown>, required: string[], optional: string[] = []): boolean {
  const allowed = new Set([...required, ...optional]);
  const keys = Object.keys(value);
  return required.every(key => Object.hasOwn(value, key)) && keys.every(key => allowed.has(key));
}
function base32Encode(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, value = 0, output = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += alphabet[(value << (5 - bits)) & 31];
  return output;
}
function base32Decode(text: string): Uint8Array {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, value = 0;
  const output: number[] = [];
  for (const character of text.replace(/=+$/g, "").toUpperCase()) {
    const index = alphabet.indexOf(character);
    if (index < 0) throw new Error("TOTP_SECRET_INVALID");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(output);
}
async function totpAt(secret: string, step: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", base32Decode(secret), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]
  );
  const counter = new Uint8Array(8);
  let remaining = BigInt(step);
  for (let index = 7; index >= 0; index--) {
    counter[index] = Number(remaining & 255n);
    remaining >>= 8n;
  }
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter));
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}
async function validTotp(secret: string, supplied: unknown, nowEpoch = Date.now()): Promise<number | null> {
  if (typeof supplied !== "string" || !/^\\d{6}$/.test(supplied)) return null;
  const step = Math.floor(nowEpoch / 30_000);
  for (const candidate of [step, step - 1, step + 1]) {
    if (candidate < 0) continue;
    if (constantTimeEqual(await totpAt(secret, candidate), supplied)) return candidate;
  }
  return null;
}
function strongPassword(value: unknown): value is string {
  return typeof value === "string" && value.length >= 14 && value.length <= 256 &&
    /[a-z]/.test(value) && /[A-Z]/.test(value) && /[0-9]/.test(value) && /[^A-Za-z0-9]/.test(value);
}
async function passwordHash(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 310_000, hash: "SHA-256" }, key, 256
  );
  return "pbkdf2-sha256$310000$" + base64Url(salt) + "$" + base64Url(new Uint8Array(bits));
}
async function verifyPassword(password: string, saved: string): Promise<boolean> {
  const parts = saved.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2-sha256" || parts[1] !== "310000") return false;
  try {
    const salt = base64UrlToBytes(parts[2]);
    const expected = base64UrlToBytes(parts[3]);
    const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = new Uint8Array(await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt, iterations: 310_000, hash: "SHA-256" }, key, 256
    ));
    return bits.length === expected.length && bits.every((byte, index) => byte === expected[index]);
  } catch { return false; }
}
async function getTotpSecret(env: AdminEnvironment, row: Record<string, unknown>): Promise<string> {
  if (!env.ADMIN_TOTP_ENCRYPTION_KEY) throw new Error("ADMIN_AUTH_NOT_CONFIGURED");
  const ciphertext = String(row.totp_secret_encrypted ?? row.totp_secret_ciphertext ?? "");
  const nonce = String(row.totp_secret_nonce ?? "");
  if (!ciphertext || !nonce) throw new Error("ADMIN_AUTH_NOT_CONFIGURED");
  const plaintext = await decryptEnvelope(env.ADMIN_TOTP_ENCRYPTION_KEY, ciphertext, nonce, "admin-totp-primary");
  return JSON.parse(plaintext).secret as string;
}
async function consumeTotpStep(db: Database, step: number): Promise<boolean> {
  const result = await db.prepare(
    "UPDATE admin_auth SET last_totp_step=? WHERE id='primary' AND (last_totp_step IS NULL OR last_totp_step<?)"
  ).bind(step, step).run();
  return (result.meta?.changes ?? 0) === 1;
}
async function appendAudit(
  db: Database,
  eventType: string,
  ipMask: string,
  metadata: Record<string, unknown>,
  actorType = "ADMIN",
  targetHash: string | null = null,
  now = new Date().toISOString()
): Promise<void> {
  await db.prepare(
    "INSERT INTO audit_log(id,actor_type,event_type,target_type,target_id_hash,metadata_json,ip_mask,created_at) " +
    "VALUES(? ,?,?,?, ?,?,?,?)"
  ).bind(
    base64Url(randomBytes(18)), actorType, eventType, targetHash ? "HASHED_TARGET" : null,
    targetHash, JSON.stringify(metadata), ipMask, now
  ).run();
}
export async function queueAlert(
  env: AdminEnvironment,
  eventType: string,
  actor: string,
  oldValues: unknown,
  newValues: unknown,
  ipMask: string,
  idempotencySuffix: string
): Promise<void> {
  if (!env.OWNER_ALERT_EMAIL || !env.EMAIL_OUTBOX_ENCRYPTION_KEY) throw new Error("ADMIN_ALERT_NOT_CONFIGURED");
  const key = "ADMIN_ALERT:" + eventType + ":" + idempotencySuffix;
  const now = new Date().toISOString();
  const systemHwid = "0".repeat(64);
  await env.DB.prepare(
    "INSERT INTO customers(id,store_name,email,whatsapp,hwid,created_at,updated_at) " +
    "VALUES('system-owner-alert','OWNER_ALERT_SYSTEM',?,'',?,?,?) " +
    "ON CONFLICT(id) DO UPDATE SET email=excluded.email,updated_at=excluded.updated_at"
  ).bind(env.OWNER_ALERT_EMAIL, systemHwid, now, now).run();
  const systemCustomer = await env.DB.prepare(
    "SELECT id FROM customers WHERE id='system-owner-alert' AND email=? AND hwid=?"
  ).bind(env.OWNER_ALERT_EMAIL, systemHwid).first<{ id: string }>();
  if (!systemCustomer) throw new Error("ADMIN_ALERT_RECIPIENT_UNAVAILABLE");
  const payload = {
    event_type: eventType,
    actor,
    old_values: oldValues,
    new_values: newValues,
    ip_mask: ipMask,
    occurred_at: now
  };
  const encrypted = await encryptEnvelope(env.EMAIL_OUTBOX_ENCRYPTION_KEY, JSON.stringify(payload), key);
  const recipientHash = await sha256(env.OWNER_ALERT_EMAIL);
  const variables = JSON.stringify({ template: "ADMIN_ALERT", eventType });
  await env.DB.prepare(
    "INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,trial_verification_id,template_variables_json,recipient_email," +
    "sensitive_payload_ciphertext,sensitive_payload_nonce,encryption_key_version,status,attempt_count,created_at,updated_at," +
    "dedupe_key,template,recipient_hash,payload_json_minimal,attempts) " +
    "VALUES(?,?, 'ADMIN_ALERT',?,NULL,?,?,?, ?,1,'PENDING',0,?,?,?,?,?,?,0) ON CONFLICT(idempotency_key) DO NOTHING"
  ).bind(
    base64Url(randomBytes(18)), key, systemCustomer.id, variables, env.OWNER_ALERT_EMAIL,
    encrypted.ciphertext, encrypted.nonce, now, now, key, "ADMIN_ALERT", recipientHash, variables
  ).run();
}
async function currentSession(request: Request, env: AdminEnvironment): Promise<AdminSession | null> {
  const token = cookieValue(request, COOKIE);
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const hash = await sha256(token);
  const now = new Date().toISOString();
  return env.DB.prepare(
    "SELECT id,token_hash,csrf_hash,expires_at FROM admin_sessions " +
    "WHERE token_hash=? AND revoked_at IS NULL AND expires_at>? LIMIT 1"
  ).bind(hash, now).first<AdminSession>();
}
async function requireSession(
  request: Request,
  env: AdminEnvironment,
  csrfRequired: boolean
): Promise<{ session?: AdminSession; response?: AdminApiResult }> {
  const session = await currentSession(request, env);
  if (!session) return { response: fail("UNAUTHORIZED", "Sesi admin tidak berlaku. Silakan login kembali.", 401) };
  if (csrfRequired) {
    const token = request.headers.get("X-CSRF-Token") ?? "";
    if (!token || !constantTimeEqual(await sha256(token), session.csrf_hash)) {
      return { response: fail("UNAUTHORIZED", "Token CSRF tidak valid.", 401) };
    }
  }
  await env.DB.prepare("UPDATE admin_sessions SET last_seen_at=? WHERE id=? AND revoked_at IS NULL")
    .bind(new Date().toISOString(), session.id).run();
  return { session };
}
async function requireFreshTotp(
  request: Request,
  env: AdminEnvironment,
  body: Record<string, unknown>
): Promise<AdminApiResult | null> {
  const row = await env.DB.prepare("SELECT * FROM admin_auth WHERE id='primary'").first<Record<string, unknown>>();
  if (!row) return fail("UNAUTHORIZED", "Akun admin belum tersedia.", 401);
  const secret = await getTotpSecret(env, row);
  const step = await validTotp(secret, body.totp);
  if (step === null || !await consumeTotpStep(env.DB, step)) {
    await appendAudit(env.DB, "ADMIN_REAUTH_FAILED", maskedIp(request), { purpose: "SENSITIVE_ACTION" }, "SYSTEM");
    return fail("UNAUTHORIZED", "Kode TOTP tidak valid atau sudah digunakan.", 401);
  }
  return null;
}

export async function adminEnrollStart(
  request: Request,
  env: AdminEnvironment,
  nowEpochMillis = Date.now()
): Promise<AdminApiResult> {
  const body = await readJson(request);
  if (!exactKeys(body, ["setup_token"]) || typeof body.setup_token !== "string") return fail("INVALID_FORMAT", "Data enrolment tidak valid.", 400);
  if (!env.ADMIN_SETUP_TOKEN || !env.ADMIN_TOTP_ENCRYPTION_KEY ||
      !constantTimeEqual(body.setup_token, env.ADMIN_SETUP_TOKEN)) {
    return fail("UNAUTHORIZED", "Setup token tidak valid.", 401);
  }
  const row = await env.DB.prepare("SELECT password_hash,enrollment_expires_at FROM admin_auth WHERE id='primary'")
    .first<{ password_hash: string | null; enrollment_expires_at: string | null }>();
  if (!row || row.password_hash) return fail("ENROLLMENT_CLOSED", "Enrolment admin sudah ditutup.", 409);
  if (row.enrollment_expires_at && row.enrollment_expires_at > new Date(nowEpochMillis).toISOString()) {
    return fail("ENROLLMENT_CLOSED", "Sesi enrolment sebelumnya masih berlaku.", 409);
  }
  const enrollmentId = base64Url(randomBytes(24));
  const secret = base32Encode(randomBytes(20));
  const encrypted = await encryptEnvelope(env.ADMIN_TOTP_ENCRYPTION_KEY, JSON.stringify({ secret }), "admin-totp-pending");
  const expires = new Date(nowEpochMillis + ENROLL_MS).toISOString();
  await env.DB.prepare(
    "UPDATE admin_auth SET enrollment_id_hash=?,enrollment_expires_at=?,pending_totp_secret_ciphertext=?,pending_totp_secret_nonce=?,updated_at=? " +
    "WHERE id='primary' AND password_hash IS NULL"
  ).bind(await sha256(enrollmentId), expires, encrypted.ciphertext, encrypted.nonce, new Date(nowEpochMillis).toISOString()).run();
  const issuer = encodeURIComponent("BERKAH POS Admin");
  const account = encodeURIComponent("owner@berkahtigaputeri.co.id");
  const otpauthUri = "otpauth://totp/" + issuer + ":" + account +
    "?secret=" + secret + "&issuer=" + issuer + "&algorithm=SHA1&digits=6&period=30";
  return ok({ enrollment_id: enrollmentId, otpauth_uri: otpauthUri, expires_at: expires });
}

export async function adminEnrollConfirm(
  request: Request,
  env: AdminEnvironment,
  nowEpochMillis = Date.now()
): Promise<AdminApiResult> {
  const body = await readJson(request);
  if (!exactKeys(body, ["setup_token", "enrollment_id", "password", "totp"]) ||
      typeof body.setup_token !== "string" || typeof body.enrollment_id !== "string" ||
      !strongPassword(body.password)) return fail("INVALID_FORMAT", "Data enrolment atau password tidak memenuhi ketentuan.", 400);
  if (!env.ADMIN_SETUP_TOKEN || !env.ADMIN_TOTP_ENCRYPTION_KEY ||
      !constantTimeEqual(body.setup_token, env.ADMIN_SETUP_TOKEN)) {
    return fail("UNAUTHORIZED", "Setup token tidak valid.", 401);
  }
  const row = await env.DB.prepare("SELECT * FROM admin_auth WHERE id='primary'")
    .first<Record<string, unknown>>();
  const now = new Date(nowEpochMillis).toISOString();
  if (!row || row.password_hash) return fail("ENROLLMENT_CLOSED", "Enrolment admin sudah ditutup.", 409);
  if (row.enrollment_expires_at == null || String(row.enrollment_expires_at) <= now ||
      !constantTimeEqual(String(row.enrollment_id_hash ?? ""), await sha256(body.enrollment_id))) {
    return fail("TOKEN_EXPIRED", "Sesi enrolment tidak berlaku atau telah kedaluwarsa.", 410);
  }
  const encrypted = String(row.pending_totp_secret_ciphertext ?? "");
  const nonce = String(row.pending_totp_secret_nonce ?? "");
  if (!encrypted || !nonce) return fail("INVALID_CONFIG", "Secret TOTP belum tersedia.", 503);
  const pending = JSON.parse(await decryptEnvelope(env.ADMIN_TOTP_ENCRYPTION_KEY, encrypted, nonce, "admin-totp-pending")) as { secret: string };
  const step = await validTotp(pending.secret, body.totp, nowEpochMillis);
  if (step === null) return fail("UNAUTHORIZED", "Kode TOTP tidak valid.", 401);
  const codes = Array.from({ length: 10 }, () =>
    base64Url(randomBytes(9)).toUpperCase().slice(0, 12).replace(/(.{4})(.{4})/, "$1-$2")
  );
  const codeHashes = await Promise.all(codes.map(code => sha256("BERKAH-POS-ADMIN-RECOVERY:" + code)));
  const password = await passwordHash(body.password as string);
  const totp = await encryptEnvelope(env.ADMIN_TOTP_ENCRYPTION_KEY, JSON.stringify({ secret: pending.secret }), "admin-totp-primary");
  const changes = await env.DB.prepare(
    "UPDATE admin_auth SET password_hash=?,totp_secret_encrypted=?,totp_secret_ciphertext=?,totp_secret_nonce=?," +
    "recovery_codes_hash=?,recovery_codes_hash_json=?,last_totp_step=?,setup_consumed_at=?,enrollment_id_hash=NULL," +
    "enrollment_expires_at=NULL,pending_totp_secret_ciphertext=NULL,pending_totp_secret_nonce=NULL,created_at=?,updated_at=? " +
    "WHERE id='primary' AND password_hash IS NULL AND enrollment_id_hash=?"
  ).bind(
    password, totp.ciphertext, totp.ciphertext, totp.nonce,
    JSON.stringify(codeHashes), JSON.stringify(codeHashes), step, now,
    now, now, await sha256(body.enrollment_id)
  ).run();
  if ((changes.meta?.changes ?? 0) !== 1) return fail("ENROLLMENT_CLOSED", "Enrolment telah digunakan.", 409);
  await appendAudit(env.DB, "ADMIN_ENROLLED", maskedIp(request), { totp_enabled: true, recovery_codes_issued: codes.length }, "SYSTEM", null, now);
  try {
    await queueAlert(env, "ADMIN_ENROLLED", "SYSTEM", null, { totp_enabled: true }, maskedIp(request), await sha256(now));
  } catch { /* Initial enrolment is still usable; alert failure is visible in audit. */ }
  return ok({ enrolled: true, recovery_codes: codes, message: "Simpan recovery codes. Kode hanya ditampilkan sekali." });
}

export async function adminLogin(
  request: Request,
  env: AdminEnvironment,
  nowEpochMillis = Date.now()
): Promise<AdminApiResult> {
  const body = await readJson(request);
  if (!exactKeys(body, ["password", "totp"]) || typeof body.password !== "string") {
    return fail("INVALID_FORMAT", "Data login tidak valid.", 400);
  }
  const ip = maskedIp(request);
  const now = new Date(nowEpochMillis).toISOString();
  const failed = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM audit_log WHERE event_type='ADMIN_LOGIN_FAILED' AND ip_mask=? AND created_at>?"
  ).bind(ip, new Date(nowEpochMillis - 15 * 60_000).toISOString()).first<{ count: number }>();
  if (Number(failed?.count ?? 0) >= 5) return fail("RATE_LIMITED", "Login dikunci selama 15 menit. Coba kembali nanti.", 429);

  const row = await env.DB.prepare("SELECT * FROM admin_auth WHERE id='primary'")
    .first<Record<string, unknown>>();
  if (!row || !row.password_hash || !row.totp_secret_encrypted) return fail("UNAUTHORIZED", "Admin belum dikonfigurasi.", 401);
  if (row.locked_until && String(row.locked_until) > now) {
    return fail("RATE_LIMITED", "Login dikunci selama 15 menit. Coba kembali nanti.", 429);
  }
  let passwordValid = false;
  try { passwordValid = await verifyPassword(body.password, String(row.password_hash)); } catch {}
  let totpStep: number | null = null;
  if (passwordValid) {
    try { totpStep = await validTotp(await getTotpSecret(env, row), body.totp, nowEpochMillis); } catch {}
  }
  if (!passwordValid || totpStep === null || !await consumeTotpStep(env.DB, totpStep)) {
    await appendAudit(env.DB, "ADMIN_LOGIN_FAILED", ip, { password_valid: passwordValid, totp_valid: totpStep !== null }, "SYSTEM", null, now);
    const count = Number(failed?.count ?? 0) + 1;
    if (count >= 5) {
      await env.DB.prepare("UPDATE admin_auth SET failed_login_count=?,failed_login_window_started_at=?,locked_until=? WHERE id='primary'")
        .bind(count, new Date(nowEpochMillis - 15 * 60_000).toISOString(), new Date(nowEpochMillis + 15 * 60_000).toISOString()).run();
      try { await queueAlert(env, "ADMIN_LOGIN_FAILURE_LIMIT", "SYSTEM", null, { failed_attempts: count }, ip, await sha256(ip + now)); } catch {}
    }
    return fail("UNAUTHORIZED", "Password atau kode TOTP tidak valid.", 401);
  }

  const sessionToken = base64Url(randomBytes(32));
  const csrfToken = base64Url(randomBytes(32));
  const sessionId = base64Url(randomBytes(18));
  const expires = new Date(nowEpochMillis + SESSION_MS).toISOString();
  await env.DB.prepare(
    "INSERT INTO admin_sessions(id,token_hash,csrf_hash,created_at,expires_at,last_seen_at,ip_mask,user_agent_hash) VALUES(?,?,?,?,?,?,?,?)"
  ).bind(
    sessionId, await sha256(sessionToken), await sha256(csrfToken), now, expires, now, ip,
    await sha256(request.headers.get("User-Agent") ?? "")
  ).run();
  await appendAudit(env.DB, "ADMIN_LOGIN_SUCCESS", ip, { expires_at: expires }, "SYSTEM", null, now);
  await env.DB.prepare("UPDATE admin_auth SET failed_login_count=0,failed_login_window_started_at=NULL,locked_until=NULL,updated_at=? WHERE id='primary'")
    .bind(now).run();
  return ok(
    { logged_in: true, csrf_token: csrfToken, expires_at: expires },
    200,
    { "Set-Cookie": COOKIE + "=" + sessionToken + "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=28800" }
  );
}

export async function adminLogout(request: Request, env: AdminEnvironment): Promise<AdminApiResult> {
  const auth = await requireSession(request, env, true);
  if (!auth.session) return auth.response!;
  const now = new Date().toISOString();
  await env.DB.prepare("UPDATE admin_sessions SET revoked_at=? WHERE id=? AND revoked_at IS NULL")
    .bind(now, auth.session.id).run();
  await appendAudit(env.DB, "ADMIN_LOGOUT", maskedIp(request), {}, "SYSTEM");
  return ok({ logged_out: true }, 200, {
    "Set-Cookie": COOKIE + "=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0"
  });
}

export async function adminConfigGet(request: Request, env: AdminEnvironment): Promise<AdminApiResult> {
  const auth = await requireSession(request, env, false);
  if (!auth.session) return auth.response!;
  const config = await getLicenseConfig(env.DB);
  return ok({
    config,
    defaults: DEFAULT_LICENSE_CONFIG,
    ranges: LICENSE_CONFIG_RANGES,
    classification: {
      snapshot: ["trial_days", "monthly_days", "annual_days", "price_monthly", "price_annual", "verification_expiry_minutes_at_issue"],
      live: ["grace_days", "reminder_paid_days", "reminder_trial_days", "trial_enabled", "hwid_reset_cooldown_days"]
    }
  });
}
export async function adminConfigPut(request: Request, env: AdminEnvironment): Promise<AdminApiResult> {
  const auth = await requireSession(request, env, true);
  if (!auth.session) return auth.response!;
  const body = await readJson(request);
  if (!body.config || typeof body.config !== "object" || Array.isArray(body.config)) {
    return fail("INVALID_CONFIG", "Config baru tidak valid.", 400);
  }
  let next;
  try { next = validateLicenseConfig(body.config); }
  catch { return fail("INVALID_CONFIG", "Nilai config di luar rentang atau format tidak valid.", 400); }
  const previous = await getLicenseConfig(env.DB);
  const sensitive = ["price_monthly", "price_annual", "trial_days", "trial_enabled"] as const;
  const requiresTotp = sensitive.some(key => previous[key] !== next[key]);
  if (requiresTotp) {
    if (!env.OWNER_ALERT_EMAIL || !env.EMAIL_OUTBOX_ENCRYPTION_KEY) {
      return fail("INVALID_CONFIG", "Alert owner belum dikonfigurasi; perubahan config diblokir.", 503);
    }
    const reauth = await requireFreshTotp(request, env, body);
    if (reauth) return reauth;
  }
  const now = new Date().toISOString();
  await writeLicenseConfig(env.DB, next, "ADMIN", now);
  const auditId = base64Url(randomBytes(18));
  await env.DB.prepare(
    "INSERT INTO audit_log(id,actor_type,event_type,target_type,target_id_hash,old_values_json,new_values_json,ip_mask,created_at) " +
    "VALUES(?,'ADMIN','LICENSE_CONFIG_UPDATED','LICENCE_CONFIG',NULL,?,?,?,?)"
  ).bind(
    auditId, JSON.stringify(previous), JSON.stringify(next), maskedIp(request), now
  ).run();
  if (requiresTotp) {
    await queueAlert(env, "LICENSE_CONFIG_UPDATED", "ADMIN", previous, next, maskedIp(request), auditId);
  } else if (env.OWNER_ALERT_EMAIL && env.EMAIL_OUTBOX_ENCRYPTION_KEY) {
    await queueAlert(env, "LICENSE_CONFIG_UPDATED", "ADMIN", previous, next, maskedIp(request), auditId);
  }
  return ok({ config: next, audit_id: auditId });
}

export async function adminLicensesGet(request: Request, env: AdminEnvironment): Promise<AdminApiResult> {
  const auth = await requireSession(request, env, false);
  if (!auth.session) return auth.response!;
  const url = new URL(request.url);
  const limit = Math.max(1, Math.min(50, Number(url.searchParams.get("limit") ?? 25) || 25));
  const offset = Math.max(0, Math.min(100_000, Number(url.searchParams.get("offset") ?? 0) || 0));
  const status = url.searchParams.get("status");
  if (status && !["ACTIVE", "EXPIRED", "REFUNDED", "CHARGEBACK", "NEEDS_MANUAL_REVIEW"].includes(status)) {
    return fail("INVALID_FORMAT", "Filter status tidak valid.", 400);
  }
  const rows = await env.DB.prepare(
    "SELECT l.id,l.license_plan,l.exp,l.issued,l.status,l.order_id,c.email,c.hwid " +
    "FROM licenses l JOIN customers c ON c.id=l.customer_id " +
    "WHERE l.status<>'CLAIM_ONLY' AND (? IS NULL OR l.status=?) " +
    "ORDER BY l.created_at DESC LIMIT ? OFFSET ?"
  ).bind(status, status, limit, offset).all<{
    id: string; license_plan: string; exp: string; issued: string; status: string;
    order_id: string | null; email: string; hwid: string;
  }>();
  return ok({
    items: rows.results.map(row => ({
      license_id: row.id.slice(0, 6) + "…" + row.id.slice(-4),
      plan: row.license_plan,
      status: row.status,
      aktif_sampai: addUtcDay(row.exp, -1),
      issued: row.issued,
      email: maskEmail(row.email),
      hwid: maskHwid(row.hwid),
      has_order: !!row.order_id
    })),
    limit, offset
  });
}
function maskEmail(email: string): string {
  const parts = email.split("@");
  if (parts.length !== 2) return "***";
  return parts[0].slice(0, 1) + "***@" + parts[1];
}
function maskHwid(hwid: string): string {
  return hwid.slice(0, 4) + "****" + hwid.slice(-4);
}
function addUtcDay(value: string, days: number): string {
  const date = new Date(value + "T00:00:00.000Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export async function adminResendLicense(request: Request, env: AdminEnvironment): Promise<AdminApiResult> {
  const auth = await requireSession(request, env, true);
  if (!auth.session) return auth.response!;
  const body = await readJson(request);
  if (!exactKeys(body, ["license_id"]) || typeof body.license_id !== "string") return fail("INVALID_FORMAT", "Lisensi tidak valid.", 400);
  if (!env.EMAIL_OUTBOX_ENCRYPTION_KEY || !env.OWNER_ALERT_EMAIL) return fail("INVALID_CONFIG", "Layanan email/alert belum dikonfigurasi.", 503);
  const row = await env.DB.prepare(
    "SELECT l.id,l.customer_id,l.hwid,l.license_plan,l.issued,l.exp,l.status,l.order_id,c.email,o.price_snapshot,o.term " +
    "FROM licenses l JOIN customers c ON c.id=l.customer_id LEFT JOIN orders o ON o.id=l.order_id WHERE l.id=?"
  ).bind(body.license_id).first<LicenseRow & { price_snapshot: number | null; term: string | null }>();
  if (!row || row.status !== "ACTIVE" || row.exp <= new Date().toISOString().slice(0, 10)) {
    return fail("ORDER_NOT_FOUND", "Lisensi aktif tidak ditemukan.", 404);
  }
  const signed = await signLicense(env, {
    v: Number(env.LICENSE_ACTIVE_KEY_VERSION ?? "1") as 1 | 2,
    email: row.email,
    hwid: row.hwid,
    plan: row.license_plan,
    modules: ["COMPLETE"],
    exp: row.exp,
    issued: row.issued
  });
  await env.DB.prepare("UPDATE licenses SET payload=?,license_file=? WHERE id=? AND status='ACTIVE'")
    .bind(signed.canonical, signed.file, row.id).run();
  const key = "LICENSE_RESEND:ADMIN:" + row.id + ":" + base64Url(randomBytes(12));
  const payload = JSON.stringify({
    license: signed.file,
    orderId: row.order_id,
    term: row.license_plan,
    amountRupiah: row.price_snapshot
  });
  const envelope = await encryptEnvelope(env.EMAIL_OUTBOX_ENCRYPTION_KEY, payload, key);
  const recipientHash = await sha256(row.email);
  const variables = JSON.stringify({ template: "LICENSE_RESEND", licenseId: row.id });
  await env.DB.prepare(
    "INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,license_id,order_id,recipient_email," +
    "sensitive_payload_ciphertext,sensitive_payload_nonce,encryption_key_version,status,attempt_count,created_at,updated_at," +
    "dedupe_key,template,recipient_hash,payload_json_minimal,attempts) " +
    "VALUES(?,?,'LICENSE_RESEND',?,?,?, ?,?,?,1,'PENDING',0,?,?,?,?,?,?,0) ON CONFLICT(idempotency_key) DO NOTHING"
  ).bind(
    base64Url(randomBytes(18)), key, row.customer_id, row.id, row.order_id, row.email,
    envelope.ciphertext, envelope.nonce, new Date().toISOString(), new Date().toISOString(),
    key, "LICENSE_RESEND", recipientHash, variables
  ).run();
  await appendAudit(env.DB, "ADMIN_LICENSE_RESEND", maskedIp(request), { license_id_hash: await sha256(row.id) }, "ADMIN", await sha256(row.id));
  await queueAlert(env, "ADMIN_LICENSE_RESEND", "ADMIN", null, { license_id_hash: await sha256(row.id) }, maskedIp(request), await sha256(key));
  return ok({ queued: true });
}

export async function adminHwidReset(request: Request, env: AdminEnvironment): Promise<AdminApiResult> {
  const auth = await requireSession(request, env, true);
  if (!auth.session) return auth.response!;
  const body = await readJson(request);
  if (!exactKeys(body, ["license_id", "new_hwid", "reason", "totp"]) ||
      typeof body.license_id !== "string" || !validHwid(body.new_hwid) ||
      typeof body.reason !== "string" || body.reason.trim().length < 8 || body.reason.length > 500) {
    return fail("INVALID_FORMAT", "Data reset HWID tidak valid.", 400);
  }
  if (!env.OWNER_ALERT_EMAIL || !env.EMAIL_OUTBOX_ENCRYPTION_KEY) return fail("INVALID_CONFIG", "Alert owner belum dikonfigurasi.", 503);
  const reauth = await requireFreshTotp(request, env, body);
  if (reauth) return reauth;
  const row = await env.DB.prepare(
    "SELECT l.id,l.customer_id,l.hwid,l.license_plan,l.issued,l.exp,l.status,l.order_id,c.email " +
    "FROM licenses l JOIN customers c ON c.id=l.customer_id WHERE l.id=?"
  ).bind(body.license_id).first<LicenseRow>();
  if (!row || row.status !== "ACTIVE") return fail("ORDER_NOT_FOUND", "Lisensi aktif tidak ditemukan.", 404);
  if (row.hwid === body.new_hwid) return fail("INVALID_FORMAT", "HWID baru sama dengan HWID saat ini.", 400);
  const config = await getLicenseConfig(env.DB);
  const recent = await env.DB.prepare(
    "SELECT created_at FROM audit_log WHERE event_type='ADMIN_HWID_RESET' AND target_id_hash=? ORDER BY created_at DESC LIMIT 1"
  ).bind(await sha256(row.id)).first<{ created_at: string }>();
  const now = new Date().toISOString();
  if (recent && Date.parse(now) - Date.parse(recent.created_at) < config.hwid_reset_cooldown_days * 86_400_000) {
    return fail("RATE_LIMITED", "Reset HWID masih dalam masa cooldown.", 429);
  }
  if (row.license_plan === "TRIAL") {
    const claimed = await env.DB.prepare(
      "SELECT id FROM licenses WHERE license_plan='TRIAL' AND hwid=? UNION ALL " +
      "SELECT id FROM audit_log WHERE event_type='TRIAL_HWID_CLAIM' AND subject_hash=? LIMIT 1"
    ).bind(body.new_hwid, await sha256(body.new_hwid)).first<{ id: string }>();
    if (claimed) return fail("TRIAL_ALREADY_USED", "HWID baru pernah menggunakan trial.", 403);
  }
  const existingCustomer = await env.DB.prepare("SELECT id FROM customers WHERE email=? AND hwid=?")
    .bind(row.email, body.new_hwid).first<{ id: string }>();
  const newCustomerId = existingCustomer?.id ?? base64Url(randomBytes(18));
  if (!existingCustomer) {
    await env.DB.prepare(
      "INSERT INTO customers(id,store_name,email,whatsapp,hwid,created_at,updated_at) " +
      "SELECT ?,store_name,email,whatsapp,?, ?,? FROM customers WHERE id=?"
    ).bind(newCustomerId, body.new_hwid, now, now, row.customer_id).run();
  }
  const signed = await signLicense(env, {
    v: Number(env.LICENSE_ACTIVE_KEY_VERSION ?? "1") as 1 | 2,
    email: row.email,
    hwid: body.new_hwid,
    plan: row.license_plan,
    modules: ["COMPLETE"],
    exp: row.exp,
    issued: row.issued
  });
  const oldHash = await sha256(row.hwid);
  const newHash = await sha256(body.new_hwid);
  const batch = [
    env.DB.prepare("UPDATE licenses SET customer_id=?,hwid=?,payload=?,license_file=? WHERE id=? AND status='ACTIVE' AND hwid=?")
      .bind(newCustomerId, body.new_hwid, signed.canonical, signed.file, row.id, row.hwid),
    env.DB.prepare(
      "INSERT INTO audit_log(id,actor_type,event_type,target_type,target_id_hash,subject_hash,old_values_json,new_values_json,metadata_json,ip_mask,created_at) " +
      "VALUES(?,'ADMIN','ADMIN_HWID_RESET','LICENSE',?,?,?,?,?,?,?)"
    ).bind(
      base64Url(randomBytes(18)), await sha256(row.id), oldHash,
      JSON.stringify({ hwid_hash: oldHash }), JSON.stringify({ hwid_hash: newHash, reason: body.reason.trim() }),
      JSON.stringify({ cooldown_days: config.hwid_reset_cooldown_days }), maskedIp(request), now
    )
  ];
  if (row.license_plan === "TRIAL") {
    batch.push(env.DB.prepare(
      "INSERT INTO audit_log(id,actor_type,event_type,target_type,target_id_hash,subject_hash,metadata_json,ip_mask,created_at) " +
      "VALUES(?,'SYSTEM','TRIAL_HWID_CLAIM','HWID',?,?,?,?,?) ON CONFLICT DO NOTHING"
    ).bind(base64Url(randomBytes(18)), await sha256(row.id), newHash, JSON.stringify({ source: "ADMIN_HWID_RESET" }), maskedIp(request), now));
  }
  await env.DB.batch(batch);
  await queueAlert(env, "ADMIN_HWID_RESET", "ADMIN", { hwid_hash: oldHash }, { hwid_hash: newHash, reason: body.reason.trim() }, maskedIp(request), await sha256(row.id + now));
  return ok({ license_token: signed.file, exp: row.exp, aktif_sampai: addUtcDay(row.exp, -1) });
}

export async function adminClockRecovery(
  request: Request,
  env: AdminEnvironment,
  nowEpochMillis = Date.now()
): Promise<AdminApiResult> {
  const auth = await requireSession(request, env, true);
  if (!auth.session) return auth.response!;
  const body = await readJson(request);
  if (!exactKeys(body, ["email", "hwid", "reason", "totp"]) ||
      typeof body.email !== "string" || !validHwid(body.hwid) ||
      typeof body.reason !== "string" || body.reason.trim().length < 8 || body.reason.length > 500) {
    return fail("INVALID_FORMAT", "Data pemulihan jam tidak valid.", 400);
  }
  if (!env.OWNER_ALERT_EMAIL || !env.EMAIL_OUTBOX_ENCRYPTION_KEY) return fail("INVALID_CONFIG", "Alert owner belum dikonfigurasi.", 503);
  const reauth = await requireFreshTotp(request, env, body);
  if (reauth) return reauth;
  const email = normalizeEmail(body.email);
  const customer = await env.DB.prepare("SELECT id FROM customers WHERE email=? AND hwid=?").bind(email, body.hwid)
    .first<{ id: string }>();
  if (!customer) return fail("ORDER_NOT_FOUND", "Pasangan email dan HWID tidak ditemukan.", 404);
  const token = base64Url(randomBytes(32));
  const tokenHash = await sha256(token);
  const emailHash = await sha256(email);
  const hwidHash = await sha256(body.hwid);
  const now = new Date(nowEpochMillis).toISOString();
  const expires = new Date(nowEpochMillis + RECOVERY_MS).toISOString();
  await env.DB.prepare(
    "INSERT INTO clock_recovery_tokens(id,token_hash,email_hash,hwid_hash,expires_at,created_by,created_at) VALUES(?,?,?,?,?,'ADMIN',?)"
  ).bind(base64Url(randomBytes(18)), tokenHash, emailHash, hwidHash, expires, now).run();
  await appendAudit(env.DB, "CLOCK_RECOVERY_ISSUED", maskedIp(request), {
    email_hash: emailHash, hwid_hash: hwidHash, reason: body.reason.trim(), expires_at: expires
  }, "ADMIN", hwidHash, now);
  await queueAlert(env, "CLOCK_RECOVERY_ISSUED", "ADMIN", null, {
    email_hash: emailHash, hwid_hash: hwidHash, reason: body.reason.trim(), expires_at: expires
  }, maskedIp(request), await sha256(tokenHash));
  return ok({ recovery_token: token, expires_at: expires });
}

export async function redeemClockRecovery(
  request: Request,
  env: AdminEnvironment,
  nowEpochMillis = Date.now()
): Promise<AdminApiResult> {
  const body = await readJson(request);
  if (!exactKeys(body, ["token", "email", "hwid"]) ||
      typeof body.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(body.token) ||
      !validHwid(body.hwid)) return fail("INVALID_FORMAT", "Data pemulihan jam tidak valid.", 400);
  const email = normalizeEmail(body.email);
  const now = new Date(nowEpochMillis).toISOString();
  const tokenHash = await sha256(body.token);
  const emailHash = await sha256(email);
  const hwidHash = await sha256(body.hwid);
  const consumed = await env.DB.prepare(
    "UPDATE clock_recovery_tokens SET used_at=? WHERE token_hash=? AND email_hash=? AND hwid_hash=? " +
    "AND used_at IS NULL AND expires_at>? RETURNING id"
  ).bind(now, tokenHash, emailHash, hwidHash, now).first<{ id: string }>();
  if (!consumed) {
    const existing = await env.DB.prepare("SELECT used_at,expires_at FROM clock_recovery_tokens WHERE token_hash=?")
      .bind(tokenHash).first<{ used_at: string | null; expires_at: string }>();
    if (existing?.used_at) return fail("TOKEN_ALREADY_USED", "Token pemulihan sudah digunakan.", 409);
    if (existing && existing.expires_at <= now) return fail("TOKEN_EXPIRED", "Token pemulihan telah kedaluwarsa.", 410);
    return fail("RECOVERY_TOKEN_INVALID", "Token tidak cocok dengan email dan perangkat.", 401);
  }
  return ok({ server_time_utc: now, server_date: now.slice(0, 10) });
}

export async function adminAuditGet(request: Request, env: AdminEnvironment): Promise<AdminApiResult> {
  const auth = await requireSession(request, env, false);
  if (!auth.session) return auth.response!;
  const url = new URL(request.url);
  const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit") ?? 50) || 50));
  const offset = Math.max(0, Math.min(100_000, Number(url.searchParams.get("offset") ?? 0) || 0));
  const rows = await env.DB.prepare(
    "SELECT event_type,actor_type,metadata_json,old_values_json,new_values_json,ip_mask,created_at " +
    "FROM audit_log ORDER BY created_at DESC LIMIT ? OFFSET ?"
  ).bind(limit, offset).all<Record<string, unknown>>();
  return ok({
    items: rows.results.map(row => ({
      event_type: row.event_type,
      actor: row.actor_type,
      metadata: safeJson(row.metadata_json),
      old_values: safeJson(row.old_values_json),
      new_values: safeJson(row.new_values_json),
      ip_mask: row.ip_mask,
      created_at: row.created_at
    })),
    limit, offset
  });
}
function safeJson(value: unknown): unknown {
  if (typeof value !== "string") return null;
  try { return JSON.parse(value); } catch { return null; }
}
export async function adminMonitoringGet(request: Request, env: AdminEnvironment): Promise<AdminApiResult> {
  const auth = await requireSession(request, env, false);
  if (!auth.session) return auth.response!;
  const [cron, backups, webhook, email] = await Promise.all([
    env.DB.prepare("SELECT event_type,created_at,metadata_json FROM audit_log WHERE event_type IN ('CRON_SUCCESS','CRON_FAILED') ORDER BY created_at DESC LIMIT 5")
      .all<Record<string, unknown>>(),
    env.DB.prepare("SELECT event_type,created_at,metadata_json FROM audit_log WHERE event_type IN ('BACKUP_SUCCESS','BACKUP_FAILED') ORDER BY created_at DESC LIMIT 5")
      .all<Record<string, unknown>>(),
    env.DB.prepare("SELECT processing_status,COUNT(*) AS count FROM webhook_events GROUP BY processing_status")
      .all<{ processing_status: string; count: number }>(),
    env.DB.prepare("SELECT status,COUNT(*) AS count FROM email_outbox GROUP BY status")
      .all<{ status: string; count: number }>()
  ]);
  return ok({
    server_time_utc: new Date().toISOString(),
    cron: cron.results,
    backup: backups.results,
    webhook: webhook.results,
    email_outbox: email.results
  });
}
