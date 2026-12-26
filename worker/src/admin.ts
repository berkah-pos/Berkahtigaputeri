import {
  activeLicenseKeyVersion,
  base64Url,
  decryptEnvelope,
  encryptEnvelope,
  hmacHex,
  sha256,
  signLicense
} from "./crypto.ts";
import {
  adminLicenseConfig,
  invalidateLicenseConfigCache,
  loadLicenseConfig,
  validateLicenseConfigChanges
} from "./config.ts";
import { addUtcDays } from "./dates.ts";
import { normalizeEmail, validHwid } from "./validation.ts";
import type { LicenseConfig } from "./config.ts";
import { listFeatureFlags } from "./feature-flags.ts";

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
  ADMIN_ENROLLMENT_SETUP_TOKEN?: string;
  ADMIN_TOTP_ENCRYPTION_KEY?: string;
  ADMIN_RECOVERY_PEPPER?: string;
  LICENSE_ACTIVE_KEY_VERSION?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V1?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V1?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V2?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V2?: string;
  EMAIL_OUTBOX_ENCRYPTION_KEY?: string;
  OWNER_ALERT_EMAIL?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM_ADDRESS?: string;
}

const encoder = new TextEncoder();
const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;
const PASSWORD_ITERATIONS = 310_000;
const SESSION_HOURS = 8;
const json = (data: unknown, status = 200) => new Response(JSON.stringify({ ok: true, data }), {
  status,
  headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store, max-age=0",
    "Pragma": "no-cache",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer"
  }
});
const error = (code: string, message: string, status: number) => new Response(
  JSON.stringify({ ok: false, error: { code, message } }),
  { status, headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store, max-age=0",
    "Pragma": "no-cache",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer"
  } }
);
const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index++) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}
async function requestJson(request: Request): Promise<Record<string, unknown>> {
  const contentType = request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") throw new Error("CONTENT_TYPE");
  const raw = await request.text();
  if (encoder.encode(raw).length > 8192) throw new Error("BODY_TOO_LARGE");
  let body: unknown;
  try { body = JSON.parse(raw); } catch { throw new Error("INVALID_JSON"); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("INVALID_REQUEST");
  return body as Record<string, unknown>;
}
function exactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  const actual = Object.keys(value);
  return actual.length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
function ipAddress(request: Request): string {
  const candidate = request.headers.get("CF-Connecting-IP") ?? "";
  return candidate.length > 128 ? "" : candidate;
}
function maskIp(value: string): string | null {
  if (!value) return null;
  if (value.includes(".")) {
    const parts = value.split(".");
    return parts.length === 4 ? parts.slice(0, 3).join(".") + ".0/24" : "masked";
  }
  if (value.includes(":")) return value.split(":").slice(0, 3).join(":") + "::/48";
  return "masked";
}
async function requestAuditIdentity(request: Request) {
  return {
    ipMask: maskIp(ipAddress(request)),
    userAgentHash: request.headers.get("User-Agent")
      ? await sha256(request.headers.get("User-Agent")!.slice(0, 512))
      : null
  };
}
function base32Encode(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let output = "";
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += alphabet[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += alphabet[(buffer << (5 - bits)) & 31];
  return output;
}
function base32Decode(value: string): Uint8Array {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let buffer = 0;
  let bits = 0;
  const output: number[] = [];
  for (const character of value.replace(/=+$/g, "").toUpperCase()) {
    const index = alphabet.indexOf(character);
    if (index < 0) throw new Error("TOTP_SECRET_INVALID");
    buffer = (buffer << 5) | index;
    bits += 5;
    if (bits >= 8) {
      output.push((buffer >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Uint8Array.from(output);
}
async function totpAt(secret: string, unixSeconds: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", base32Decode(secret), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]
  );
  const counter = BigInt(Math.floor(unixSeconds / TOTP_PERIOD_SECONDS));
  const message = new Uint8Array(8);
  let value = counter;
  for (let index = 7; index >= 0; index--) {
    message[index] = Number(value & 255n);
    value >>= 8n;
  }
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, message));
  const offset = mac[mac.length - 1] & 0x0f;
  const binary = ((mac[offset] & 0x7f) << 24) |
    ((mac[offset + 1] & 0xff) << 16) |
    ((mac[offset + 2] & 0xff) << 8) |
    (mac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(TOTP_DIGITS, "0");
}
async function verifyTotp(secret: string, supplied: unknown, nowEpochMillis = Date.now()): Promise<boolean> {
  if (typeof supplied !== "string" || !/^\d{6}$/.test(supplied)) return false;
  for (const drift of [-30, 0, 30]) {
    if (constantTimeEqual(await totpAt(secret, Math.floor(nowEpochMillis / 1000) + drift), supplied)) return true;
  }
  return false;
}
function passwordStrength(value: unknown): value is string {
  return typeof value === "string" && value.length >= 16 && value.length <= 256 &&
    /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value) && /[^A-Za-z0-9]/.test(value);
}
async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const base = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2", salt, iterations: PASSWORD_ITERATIONS, hash: "SHA-256"
  }, base, 256);
  return "pbkdf2-sha256$" + PASSWORD_ITERATIONS + "$" + base64Url(salt) + "$" + base64Url(new Uint8Array(bits));
}
async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2-sha256") return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 200_000 || iterations > 1_000_000) return false;
  try {
    const salt = decodeBase64Url(parts[2]);
    const expected = decodeBase64Url(parts[3]);
    const base = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = new Uint8Array(await crypto.subtle.deriveBits({
      name: "PBKDF2", salt, iterations, hash: "SHA-256"
    }, base, expected.length * 8));
    let difference = bits.length ^ expected.length;
    for (let index = 0; index < Math.max(bits.length, expected.length); index++) {
      difference |= (bits[index] ?? 0) ^ (expected[index] ?? 0);
    }
    return difference === 0;
  } catch {
    return false;
  }
}
function decodeBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("INVALID_FORMAT");
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}
async function secretKeyReady(value: string | undefined): Promise<boolean> {
  if (!value) return false;
  try { return atob(value).length === 32; } catch { return false; }
}
async function authRow(env: AdminEnvironment): Promise<Record<string, unknown> | null> {
  return env.DB.prepare("SELECT * FROM admin_auth WHERE id=1").first<Record<string, unknown>>();
}
async function setupTokenValid(env: AdminEnvironment, supplied: unknown): Promise<boolean> {
  return typeof supplied === "string" && !!env.ADMIN_ENROLLMENT_SETUP_TOKEN &&
    constantTimeEqual(supplied, env.ADMIN_ENROLLMENT_SETUP_TOKEN);
}
async function audit(
  env: AdminEnvironment,
  request: Request,
  action: string,
  targetType: string | null,
  targetId: string | null,
  oldValue: unknown = null,
  newValue: unknown = null,
  alertPayload: unknown = null,
  alertStatus: "NOT_REQUIRED" | "PENDING" = "NOT_REQUIRED",
  actorId: string | null = null
): Promise<string> {
  const id = base64Url(randomBytes(18));
  const identity = await requestAuditIdentity(request);
  await env.DB.prepare(
    "INSERT INTO audit_log(id,actor_type,actor_id,action,target_type,target_id,old_value_json,new_value_json,ip_mask,user_agent_hash,alert_payload_json,alert_status,created_at) " +
    "VALUES(?,'ADMIN',?,?,?,?,?,?,?,?,?,?,?)"
  ).bind(
    id, actorId, action, targetType, targetId,
    oldValue === null ? null : JSON.stringify(oldValue),
    newValue === null ? null : JSON.stringify(newValue),
    identity.ipMask, identity.userAgentHash,
    alertPayload === null ? null : JSON.stringify(alertPayload), alertStatus, new Date().toISOString()
  ).run();
  return id;
}
async function passwordAndTotp(
  env: AdminEnvironment,
  body: Record<string, unknown>,
  nowEpochMillis = Date.now()
): Promise<boolean> {
  const row = await authRow(env);
  if (!row || row.status !== "ACTIVE" ||
      typeof row.totp_secret_encrypted !== "string" ||
      typeof row.totp_secret_nonce !== "string" ||
      !await secretKeyReady(env.ADMIN_TOTP_ENCRYPTION_KEY)) return false;
  try {
    const secret = await decryptEnvelope(
      env.ADMIN_TOTP_ENCRYPTION_KEY!,
      row.totp_secret_encrypted,
      row.totp_secret_nonce,
      "ADMIN_TOTP:1"
    );
    return verifyTotp(secret, body.totp, nowEpochMillis);
  } catch {
    return false;
  }
}
interface AdminSession {
  id: string;
  token_hash: string;
  csrf_hash: string;
  expires_at: string;
  last_seen_at: string | null;
}
async function requireSession(request: Request, env: AdminEnvironment, requireCsrf: boolean, now: string): Promise<AdminSession | null> {
  const cookie = request.headers.get("Cookie") ?? "";
  const match = cookie.split(";").map(item => item.trim()).find(item => item.startsWith("berkah_pos_admin="));
  const token = match?.slice("berkah_pos_admin=".length) ?? "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const tokenHash = await sha256(token);
  const row = await env.DB.prepare(
    "SELECT id,token_hash,csrf_hash,expires_at,last_seen_at FROM admin_sessions " +
    "WHERE token_hash=? AND revoked_at IS NULL AND expires_at>?"
  ).bind(tokenHash, now).first<AdminSession>();
  if (!row) return null;
  if (requireCsrf) {
    const supplied = request.headers.get("X-CSRF-Token") ?? "";
    if (!/^[A-Za-z0-9_-]{43}$/.test(supplied) ||
        !constantTimeEqual(await sha256(supplied), row.csrf_hash)) return null;
  }
  await env.DB.prepare("UPDATE admin_sessions SET last_seen_at=? WHERE id=? AND revoked_at IS NULL")
    .bind(now, row.id).run();
  return row;
}
function adminCookie(token: string, expires: Date): string {
  return "berkah_pos_admin=" + token +
    "; Path=/api/admin; HttpOnly; Secure; SameSite=Lax; Expires=" + expires.toUTCString();
}
function clearedAdminCookie(): string {
  return "berkah_pos_admin=; Path=/api/admin; HttpOnly; Secure; SameSite=Lax; Max-Age=0";
}
async function queueAlert(
  env: AdminEnvironment,
  request: Request,
  action: string,
  actorId: string | null,
  targetType: string,
  targetId: string,
  oldValue: unknown,
  newValue: unknown,
  detail: Record<string, unknown>
): Promise<string> {
  const id = base64Url(randomBytes(18));
  const identity = await requestAuditIdentity(request);
  const payload = {
    to: env.OWNER_ALERT_EMAIL,
    action,
    time_utc: new Date().toISOString(),
    actor: actorId ?? "OWNER",
    target_type: targetType,
    target_id: targetId,
    old_value: oldValue,
    new_value: newValue,
    ip_mask: identity.ipMask,
    detail
  };
  await env.DB.prepare(
    "INSERT INTO audit_log(id,actor_type,actor_id,action,target_type,target_id,old_value_json,new_value_json,ip_mask,user_agent_hash,alert_payload_json,alert_status,created_at) " +
    "VALUES(?,'ADMIN',?,?,?,?,?,?,?,?,?,'PENDING',?)"
  ).bind(
    id, actorId, action, targetType, targetId,
    oldValue === null ? null : JSON.stringify(oldValue),
    newValue === null ? null : JSON.stringify(newValue),
    identity.ipMask, identity.userAgentHash,
    JSON.stringify(payload), new Date().toISOString()
  ).run();
  return id;
}
export async function dispatchPendingAdminAlerts(
  env: AdminEnvironment,
  limit = 10,
  fetcher: typeof fetch = fetch
): Promise<void> {
  if (!env.OWNER_ALERT_EMAIL || !env.RESEND_API_KEY || !env.RESEND_FROM_ADDRESS) return;
  const rows = await env.DB.prepare(
    "SELECT id,alert_payload_json,alert_attempts FROM audit_log " +
    "WHERE alert_status IN ('PENDING','FAILED') AND (alert_next_retry_at IS NULL OR alert_next_retry_at<=?) " +
    "ORDER BY created_at LIMIT ?"
  ).bind(new Date().toISOString(), Math.min(25, Math.max(1, limit))).all<{
    id: string; alert_payload_json: string; alert_attempts: number;
  }>();
  for (const row of rows.results) {
    const now = new Date().toISOString();
    const claim = await env.DB.prepare(
      "UPDATE audit_log SET alert_status='SENDING',alert_attempts=alert_attempts+1 WHERE id=? AND alert_status IN ('PENDING','FAILED')"
    ).bind(row.id).run();
    if ((claim.meta?.changes ?? 0) !== 1) continue;
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(row.alert_payload_json) as Record<string, unknown>;
    } catch {
      await env.DB.prepare("UPDATE audit_log SET alert_status='FAILED',alert_next_retry_at=? WHERE id=?")
        .bind(new Date(Date.now() + 60 * 60 * 1000).toISOString(), row.id).run();
      continue;
    }
    let response: Response;
    try {
      response = await fetcher("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + env.RESEND_API_KEY,
          "Content-Type": "application/json",
          "Idempotency-Key": "BERKAH-ADMIN-ALERT:" + row.id
        },
        body: JSON.stringify({
          from: env.RESEND_FROM_ADDRESS,
          to: [env.OWNER_ALERT_EMAIL],
          subject: "[BERKAH POS] " + String(payload.action ?? "Admin alert"),
          text: JSON.stringify(payload, null, 2)
        })
      });
    } catch {
      await env.DB.prepare("UPDATE audit_log SET alert_status='UNKNOWN',alert_next_retry_at=NULL WHERE id=?")
        .bind(row.id).run();
      continue;
    }
    if (response.ok) {
      await env.DB.prepare("UPDATE audit_log SET alert_status='SENT',alert_sent_at=?,alert_next_retry_at=NULL WHERE id=?")
        .bind(new Date().toISOString(), row.id).run();
    } else if (response.status >= 500) {
      await env.DB.prepare("UPDATE audit_log SET alert_status='UNKNOWN',alert_next_retry_at=NULL WHERE id=?")
        .bind(row.id).run();
    } else {
      const retryAt = new Date(Date.now() + Math.min(6, row.alert_attempts + 1) * 15 * 60 * 1000).toISOString();
      await env.DB.prepare("UPDATE audit_log SET alert_status='FAILED',alert_next_retry_at=? WHERE id=?")
        .bind(retryAt, row.id).run();
    }
  }
}

async function enrollStart(request: Request, env: AdminEnvironment, now: string): Promise<Response> {
  const body = await requestJson(request);
  if (!exactKeys(body, ["setup_token"]) || !await setupTokenValid(env, body.setup_token)) {
    return error("UNAUTHORIZED", "Token enrolment tidak valid.", 401);
  }
  if (!await secretKeyReady(env.ADMIN_TOTP_ENCRYPTION_KEY)) {
    return error("ADMIN_ENROLLMENT_UNAVAILABLE", "Enrolment admin belum dikonfigurasi.", 503);
  }
  const existing = await authRow(env);
  if (existing?.status === "ACTIVE") return error("ENROLLMENT_CLOSED", "Enrolment admin pertama sudah ditutup.", 409);
  if (existing?.status === "PENDING" && typeof existing.pending_expires_at === "string" && existing.pending_expires_at > now) {
    return error("ENROLLMENT_CLOSED", "Sesi enrolment admin masih aktif.", 409);
  }
  const enrollmentId = base64Url(randomBytes(18));
  const secret = base32Encode(randomBytes(20));
  const encrypted = await encryptEnvelope(env.ADMIN_TOTP_ENCRYPTION_KEY!, secret, "ADMIN_TOTP:1");
  const expires = new Date(Date.parse(now) + 15 * 60 * 1000).toISOString();
  await env.DB.prepare(
    "INSERT INTO admin_auth(id,status,pending_enrollment_id,pending_totp_secret_encrypted,pending_totp_secret_nonce,pending_expires_at,created_at,updated_at) " +
    "VALUES(1,'PENDING',?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status='PENDING',pending_enrollment_id=excluded.pending_enrollment_id," +
    "pending_totp_secret_encrypted=excluded.pending_totp_secret_encrypted,pending_totp_secret_nonce=excluded.pending_totp_secret_nonce," +
    "pending_expires_at=excluded.pending_expires_at,updated_at=excluded.updated_at WHERE admin_auth.status<>'ACTIVE'"
  ).bind(enrollmentId, encrypted.ciphertext, encrypted.nonce, expires, now, now).run();
  const otpauth = "otpauth://totp/" + encodeURIComponent("BERKAH POS:owner") +
    "?secret=" + secret + "&issuer=" + encodeURIComponent("BERKAH POS") +
    "&algorithm=SHA1&digits=6&period=30";
  return json({ enrollment_id: enrollmentId, otpauth_uri: otpauth, expires_at: expires });
}

async function enrollConfirm(request: Request, env: AdminEnvironment, now: string): Promise<Response> {
  const body = await requestJson(request);
  if (!exactKeys(body, ["setup_token", "enrollment_id", "password", "totp"]) ||
      !await setupTokenValid(env, body.setup_token)) {
    return error("UNAUTHORIZED", "Konfirmasi enrolment tidak valid.", 401);
  }
  if (!passwordStrength(body.password)) return error("PASSWORD_TOO_WEAK", "Password harus kuat dan minimal 16 karakter.", 400);
  if (!await secretKeyReady(env.ADMIN_TOTP_ENCRYPTION_KEY) ||
      !await secretKeyReady(env.ADMIN_RECOVERY_PEPPER)) {
    return error("ADMIN_ENROLLMENT_UNAVAILABLE", "Enrolment admin belum dikonfigurasi.", 503);
  }
  const row = await authRow(env);
  if (!row || row.status !== "PENDING" ||
      row.pending_enrollment_id !== body.enrollment_id ||
      typeof row.pending_expires_at !== "string" || row.pending_expires_at <= now ||
      typeof row.pending_totp_secret_encrypted !== "string" ||
      typeof row.pending_totp_secret_nonce !== "string") {
    return error("TOKEN_EXPIRED", "Sesi enrolment sudah kedaluwarsa.", 410);
  }
  let secret: string;
  try {
    secret = await decryptEnvelope(
      env.ADMIN_TOTP_ENCRYPTION_KEY!,
      row.pending_totp_secret_encrypted,
      row.pending_totp_secret_nonce,
      "ADMIN_TOTP:1"
    );
  } catch {
    return error("ADMIN_ENROLLMENT_UNAVAILABLE", "Secret TOTP tidak dapat dibaca.", 503);
  }
  if (!await verifyTotp(secret, body.totp, Date.parse(now))) return error("UNAUTHORIZED", "Kode TOTP tidak valid.", 401);
  const passwordHash = await hashPassword(body.password as string);
  const recoveryCodes = Array.from({ length: 10 }, () => base64Url(randomBytes(9)).toUpperCase());
  const recoveryHashes = await Promise.all(recoveryCodes.map(code => hmacHex(env.ADMIN_RECOVERY_PEPPER!, code)));
  const recoveryJson = JSON.stringify(recoveryHashes);
  const changed = await env.DB.prepare(
    "UPDATE admin_auth SET status='ACTIVE',password_hash=?,totp_secret_encrypted=pending_totp_secret_encrypted," +
    "totp_secret_nonce=pending_totp_secret_nonce,recovery_codes_hash=?,failed_login_count=0,failed_login_window_started_at=NULL," +
    "locked_until=NULL,pending_enrollment_id=NULL,pending_totp_secret_encrypted=NULL,pending_totp_secret_nonce=NULL," +
    "pending_expires_at=NULL,updated_at=? WHERE id=1 AND status='PENDING' AND pending_enrollment_id=? AND pending_expires_at>?"
  ).bind(passwordHash, recoveryJson, now, body.enrollment_id, now).run();
  if ((changed.meta?.changes ?? 0) !== 1) return error("TOKEN_ALREADY_USED", "Sesi enrolment sudah dipakai.", 409);
  await env.DB.prepare(
    "INSERT INTO audit_log(id,actor_type,action,target_type,target_id,created_at) VALUES(?,'OWNER','ADMIN_ENROLLED','ADMIN','1',?)"
  ).bind(base64Url(randomBytes(18)), now).run();
  return json({ enrolled: true, recovery_codes: recoveryCodes, message: "Simpan recovery codes sekarang; kode hanya ditampilkan sekali." });
}

async function adminLogin(request: Request, env: AdminEnvironment, now: string): Promise<Response> {
  const body = await requestJson(request);
  if (!exactKeys(body, ["password", "totp"]) || typeof body.password !== "string" || typeof body.totp !== "string") {
    return error("INVALID_FORMAT", "Password dan TOTP wajib diisi.", 400);
  }
  const row = await authRow(env);
  if (!row || row.status !== "ACTIVE" || typeof row.password_hash !== "string" ||
      typeof row.totp_secret_encrypted !== "string" || typeof row.totp_secret_nonce !== "string") {
    return error("UNAUTHORIZED", "Kredensial admin tidak valid.", 401);
  }
  const ipHash = await sha256("ADMIN_LOGIN|" + ipAddress(request));
  if (row.locked_ip_hash === ipHash &&
      typeof row.locked_until === "string" && row.locked_until > now) {
    return error("RATE_LIMITED", "Login dari alamat ini terkunci selama 15 menit.", 429);
  }
  const cutoff = new Date(Date.parse(now) - 15 * 60 * 1000).toISOString();
  const failures = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM audit_log WHERE action='ADMIN_LOGIN_FAILED' AND rate_key_hash=? AND created_at>?"
  ).bind(ipHash, cutoff).first<{ count: number }>();
  if ((failures?.count ?? 0) >= 5) return error("RATE_LIMITED", "Maksimal 5 percobaan login per 15 menit.", 429);
  let passwordOk = false;
  try { passwordOk = await verifyPassword(body.password, row.password_hash); } catch { passwordOk = false; }
  let totpOk = false;
  if (passwordOk && await secretKeyReady(env.ADMIN_TOTP_ENCRYPTION_KEY)) {
    try {
      const secret = await decryptEnvelope(
        env.ADMIN_TOTP_ENCRYPTION_KEY!,
        row.totp_secret_encrypted,
        row.totp_secret_nonce,
        "ADMIN_TOTP:1"
      );
      totpOk = await verifyTotp(secret, body.totp, Date.parse(now));
    } catch { totpOk = false; }
  }
  if (!passwordOk || !totpOk) {
    const identity = await requestAuditIdentity(request);
    const total = (failures?.count ?? 0) + 1;
    const locked = total >= 5 ? new Date(Date.parse(now) + 15 * 60 * 1000).toISOString() : null;
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE admin_auth SET failed_login_count=?,failed_login_window_started_at=CASE WHEN ?>=5 THEN ? ELSE failed_login_window_started_at END," +
        "locked_ip_hash=CASE WHEN ?>=5 THEN ? ELSE locked_ip_hash END," +
        "locked_until=CASE WHEN ?>=5 THEN ? ELSE locked_until END,updated_at=? WHERE id=1 AND status='ACTIVE'"
      ).bind(total, total, now, total, ipHash, total, locked, now),
      env.DB.prepare(
        "INSERT INTO audit_log(id,actor_type,action,ip_mask,user_agent_hash,rate_key_hash,created_at) " +
        "VALUES(?,'ADMIN','ADMIN_LOGIN_FAILED',?,?,?,?)"
      ).bind(base64Url(randomBytes(18)), identity.ipMask, identity.userAgentHash, ipHash, now)
    ]);
    if ((failures?.count ?? 0) === 4) {
      await queueAlert(env, request, "ADMIN_LOGIN_FAILURE_THRESHOLD", null, "ADMIN", "1",
        null, { attempts_in_15_minutes: 5 }, { rate_key_hash: ipHash });
    }
    return error("UNAUTHORIZED", "Kredensial admin tidak valid.", 401);
  }

  const sessionToken = base64Url(randomBytes(32));
  const csrfToken = base64Url(randomBytes(32));
  const sessionId = base64Url(randomBytes(18));
  const expires = new Date(Date.parse(now) + SESSION_HOURS * 60 * 60 * 1000);
  const hashes = await Promise.all([sha256(sessionToken), sha256(csrfToken)]);
  const identity = await requestAuditIdentity(request);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO admin_sessions(id,token_hash,csrf_hash,created_at,expires_at,last_seen_at,ip_mask,user_agent_hash) VALUES(?,?,?,?,?,?,?,?)"
    ).bind(sessionId, hashes[0], hashes[1], now, expires.toISOString(), now, identity.ipMask, identity.userAgentHash),
    env.DB.prepare(
      "UPDATE admin_auth SET failed_login_count=0,failed_login_window_started_at=NULL," +
      "locked_until=CASE WHEN locked_ip_hash=? THEN NULL ELSE locked_until END," +
      "locked_ip_hash=CASE WHEN locked_ip_hash=? THEN NULL ELSE locked_ip_hash END,updated_at=? WHERE id=1"
    ).bind(ipHash, ipHash, now),
    env.DB.prepare(
      "INSERT INTO audit_log(id,actor_type,actor_id,action,target_type,target_id,ip_mask,user_agent_hash,created_at) VALUES(?,'ADMIN',?,'ADMIN_LOGIN','ADMIN','1',?,?,?)"
    ).bind(base64Url(randomBytes(18)), sessionId, identity.ipMask, identity.userAgentHash, now)
  ]);
  return new Response(JSON.stringify({ ok: true, data: { csrf_token: csrfToken, expires_at: expires.toISOString() } }), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      "Set-Cookie": adminCookie(sessionToken, expires),
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    }
  });
}



function adminRecoveryAccepted(): Response {
  return json({
    accepted: true,
    message: "Jika akun owner tersedia dan pemulihan dapat diproses, tautan akan dikirim ke email owner terdaftar."
  }, 202);
}

async function adminRecoveryRequest(
  request: Request,
  env: AdminEnvironment,
  now: string,
  fetcher: typeof fetch
): Promise<Response> {
  const body = await requestJson(request);
  if (!exactKeys(body, [])) return error("INVALID_FORMAT", "Permintaan pemulihan tidak valid.", 400);

  const identity = await requestAuditIdentity(request);
  const ipHash = await sha256("ADMIN_RECOVERY_REQUEST|" + ipAddress(request));
  const cutoff = new Date(Date.parse(now) - 60 * 60 * 1000).toISOString();
  const previous = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM audit_log WHERE action='ADMIN_RECOVERY_REQUEST' AND rate_key_hash=? AND created_at>?"
  ).bind(ipHash, cutoff).first<{ count: number }>();
  if ((previous?.count ?? 0) >= 3) return adminRecoveryAccepted();

  await env.DB.prepare(
    "INSERT INTO audit_log(id,actor_type,action,ip_mask,user_agent_hash,rate_key_hash,created_at) " +
    "VALUES(?,'SYSTEM','ADMIN_RECOVERY_REQUEST',?,?,?,?)"
  ).bind(base64Url(randomBytes(18)), identity.ipMask, identity.userAgentHash, ipHash, now).run();

  const auth = await authRow(env);
  let ownerEmail: string;
  try {
    ownerEmail = normalizeEmail(env.OWNER_ALERT_EMAIL);
  } catch {
    return adminRecoveryAccepted();
  }
  if (!auth || auth.status !== "ACTIVE" ||
      !await secretKeyReady(env.ADMIN_TOTP_ENCRYPTION_KEY) ||
      !await secretKeyReady(env.ADMIN_RECOVERY_PEPPER) ||
      !env.RESEND_API_KEY || !env.RESEND_FROM_ADDRESS) {
    return adminRecoveryAccepted();
  }

  const emailHash = await sha256(ownerEmail);
  const emailCooldownCutoff = new Date(Date.parse(now) - 15 * 60 * 1000).toISOString();
  const recentEmailRequests = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM audit_log WHERE action='ADMIN_RECOVERY_EMAIL_SENT' " +
    "AND target_type='OWNER_EMAIL_HASH' AND target_id=? AND created_at>?"
  ).bind(emailHash, emailCooldownCutoff).first<{ count: number }>();
  if ((recentEmailRequests?.count ?? 0) > 0) return adminRecoveryAccepted();

  const token = base64Url(randomBytes(32));
  const tokenHash = await sha256(token);
  const requestId = base64Url(randomBytes(18));
  const expires = new Date(Date.parse(now) + 15 * 60 * 1000).toISOString();
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE admin_recovery_tokens SET revoked_at=? WHERE completed_at IS NULL AND revoked_at IS NULL"
    ).bind(now),
    env.DB.prepare(
      "INSERT INTO admin_recovery_tokens(id,token_hash,email_hash,request_ip_hash,created_at,expires_at) VALUES(?,?,?,?,?,?)"
    ).bind(requestId, tokenHash, emailHash, ipHash, now, expires)
  ]);

  const recoveryUrl = "https://berkahtigaputeri.co.id/admin/#recover=" + token;
  let delivered = false;
  try {
    const response = await fetcher("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + env.RESEND_API_KEY,
        "Content-Type": "application/json",
        "Idempotency-Key": "BERKAH-ADMIN-RECOVERY:" + requestId
      },
      body: JSON.stringify({
        from: env.RESEND_FROM_ADDRESS,
        to: [ownerEmail],
        subject: "[BERKAH POS] Tautan pemulihan Admin Console",
        text: [
          "Permintaan pemulihan akses Owner Admin Console BERKAH POS diterima.",
          "",
          "Buka tautan berikut untuk membuat password dan authenticator baru:",
          recoveryUrl,
          "",
          "Tautan berlaku 15 menit, hanya dapat digunakan sekali, dan akan menggantikan authenticator lama.",
          "Jika Anda tidak meminta pemulihan ini, abaikan email ini. Tidak ada perubahan akun sampai proses konfirmasi selesai."
        ].join("\n")
      })
    });
    delivered = response.ok;
  } catch {
    delivered = false;
  }

  if (!delivered) {
    await env.DB.batch([
      env.DB.prepare("UPDATE admin_recovery_tokens SET revoked_at=? WHERE id=? AND completed_at IS NULL")
        .bind(now, requestId),
      env.DB.prepare(
        "INSERT INTO audit_log(id,actor_type,action,target_type,target_id,new_value_json,ip_mask,user_agent_hash,created_at) " +
        "VALUES(?,'SYSTEM','ADMIN_RECOVERY_EMAIL_FAILED','ADMIN','1',?,?,?,?)"
      ).bind(base64Url(randomBytes(18)), JSON.stringify({ request_id: requestId }), identity.ipMask, identity.userAgentHash, now)
    ]);
    return adminRecoveryAccepted();
  }

  await env.DB.prepare(
    "INSERT INTO audit_log(id,actor_type,action,target_type,target_id,new_value_json,ip_mask,user_agent_hash,created_at) " +
    "VALUES(?,'SYSTEM','ADMIN_RECOVERY_EMAIL_SENT','OWNER_EMAIL_HASH',?,?,?,?,?)"
  ).bind(base64Url(randomBytes(18)), emailHash,
    JSON.stringify({ request_id: requestId, expires_at: expires }),
    identity.ipMask, identity.userAgentHash, now).run();
  return adminRecoveryAccepted();
}

async function adminRecoveryStart(request: Request, env: AdminEnvironment, now: string): Promise<Response> {
  const body = await requestJson(request);
  if (!exactKeys(body, ["token"]) || typeof body.token !== "string" ||
      !/^[A-Za-z0-9_-]{43}$/.test(body.token)) {
    return error("RECOVERY_TOKEN_INVALID", "Tautan pemulihan tidak valid.", 401);
  }
  if (!await secretKeyReady(env.ADMIN_TOTP_ENCRYPTION_KEY)) {
    return error("RECOVERY_UNAVAILABLE", "Pemulihan akun belum dikonfigurasi.", 503);
  }
  const auth = await authRow(env);
  if (!auth || auth.status !== "ACTIVE") return error("RECOVERY_TOKEN_INVALID", "Tautan pemulihan tidak valid.", 401);

  const tokenHash = await sha256(body.token);
  const row = await env.DB.prepare(
    "SELECT id,expires_at,claimed_at,completed_at,revoked_at FROM admin_recovery_tokens WHERE token_hash=?"
  ).bind(tokenHash).first<{
    id: string; expires_at: string; claimed_at: string | null;
    completed_at: string | null; revoked_at: string | null;
  }>();
  if (!row) return error("RECOVERY_TOKEN_INVALID", "Tautan pemulihan tidak valid.", 401);
  if (row.expires_at <= now) return error("TOKEN_EXPIRED", "Tautan pemulihan sudah kedaluwarsa.", 410);
  if (row.claimed_at || row.completed_at || row.revoked_at) {
    return error("TOKEN_ALREADY_USED", "Tautan pemulihan sudah digunakan atau dibatalkan.", 409);
  }

  const secret = base32Encode(randomBytes(20));
  const encrypted = await encryptEnvelope(env.ADMIN_TOTP_ENCRYPTION_KEY!, secret, "ADMIN_TOTP:1");
  const recoveryId = base64Url(randomBytes(32));
  const recoveryIdHash = await sha256(recoveryId);
  const claimExpires = new Date(Date.parse(now) + 15 * 60 * 1000).toISOString();
  const claimed = await env.DB.prepare(
    "UPDATE admin_recovery_tokens SET claimed_at=?,claim_expires_at=?,recovery_id_hash=?," +
    "pending_totp_secret_encrypted=?,pending_totp_secret_nonce=? " +
    "WHERE id=? AND claimed_at IS NULL AND completed_at IS NULL AND revoked_at IS NULL AND expires_at>? "
  ).bind(now, claimExpires, recoveryIdHash, encrypted.ciphertext, encrypted.nonce, row.id, now).run();
  if ((claimed.meta?.changes ?? 0) !== 1) {
    return error("TOKEN_ALREADY_USED", "Tautan pemulihan sudah digunakan atau dibatalkan.", 409);
  }

  const otpauth = "otpauth://totp/" + encodeURIComponent("BERKAH POS:owner") +
    "?secret=" + secret + "&issuer=" + encodeURIComponent("BERKAH POS") +
    "&algorithm=SHA1&digits=6&period=30";
  return json({ recovery_id: recoveryId, otpauth_uri: otpauth, expires_at: claimExpires });
}

async function adminRecoveryConfirm(request: Request, env: AdminEnvironment, now: string): Promise<Response> {
  const body = await requestJson(request);
  if (!exactKeys(body, ["recovery_id", "password", "totp"]) ||
      typeof body.recovery_id !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(body.recovery_id) ||
      typeof body.totp !== "string" || !/^[0-9]{6}$/.test(body.totp)) {
    return error("INVALID_FORMAT", "Data konfirmasi pemulihan tidak valid.", 400);
  }
  if (!passwordStrength(body.password)) {
    return error("PASSWORD_TOO_WEAK", "Password baru harus kuat dan minimal 16 karakter.", 400);
  }
  if (!await secretKeyReady(env.ADMIN_TOTP_ENCRYPTION_KEY) ||
      !await secretKeyReady(env.ADMIN_RECOVERY_PEPPER)) {
    return error("RECOVERY_UNAVAILABLE", "Pemulihan akun belum dikonfigurasi.", 503);
  }

  const recoveryIdHash = await sha256(body.recovery_id);
  const row = await env.DB.prepare(
    "SELECT id,claim_expires_at,pending_totp_secret_encrypted,pending_totp_secret_nonce,failed_attempts," +
    "completed_at,revoked_at FROM admin_recovery_tokens WHERE recovery_id_hash=?"
  ).bind(recoveryIdHash).first<{
    id: string; claim_expires_at: string | null; pending_totp_secret_encrypted: string | null;
    pending_totp_secret_nonce: string | null; failed_attempts: number;
    completed_at: string | null; revoked_at: string | null;
  }>();
  if (!row) return error("RECOVERY_TOKEN_INVALID", "Sesi pemulihan tidak valid.", 401);
  if (row.claim_expires_at && row.claim_expires_at <= now) {
    return error("TOKEN_EXPIRED", "Sesi pemulihan sudah kedaluwarsa.", 410);
  }
  if (row.completed_at || row.revoked_at || row.failed_attempts >= 5 ||
      !row.pending_totp_secret_encrypted || !row.pending_totp_secret_nonce ||
      !row.claim_expires_at) {
    return error("TOKEN_ALREADY_USED", "Sesi pemulihan sudah digunakan atau dibatalkan.", 409);
  }

  let newTotpSecret: string;
  try {
    newTotpSecret = await decryptEnvelope(
      env.ADMIN_TOTP_ENCRYPTION_KEY!,
      row.pending_totp_secret_encrypted,
      row.pending_totp_secret_nonce,
      "ADMIN_TOTP:1"
    );
  } catch {
    return error("RECOVERY_UNAVAILABLE", "Authenticator pemulihan tidak dapat diverifikasi.", 503);
  }
  if (!await verifyTotp(newTotpSecret, body.totp, Date.parse(now))) {
    await env.DB.prepare(
      "UPDATE admin_recovery_tokens SET failed_attempts=failed_attempts+1," +
      "revoked_at=CASE WHEN failed_attempts+1>=5 THEN ? ELSE revoked_at END " +
      "WHERE recovery_id_hash=? AND completed_at IS NULL AND revoked_at IS NULL AND claim_expires_at>? AND failed_attempts<5"
    ).bind(now, recoveryIdHash, now).run();
    return error("UNAUTHORIZED", "Kode authenticator baru tidak valid.", 401);
  }

  const auth = await authRow(env);
  if (!auth || auth.status !== "ACTIVE") return error("RECOVERY_TOKEN_INVALID", "Sesi pemulihan tidak valid.", 401);
  const passwordHash = await hashPassword(body.password as string);
  const recoveryCodes = Array.from({ length: 10 }, () => base64Url(randomBytes(9)).toUpperCase());
  const recoveryHashes = await Promise.all(
    recoveryCodes.map(code => hmacHex(env.ADMIN_RECOVERY_PEPPER!, code))
  );
  const identity = await requestAuditIdentity(request);
  const completionId = base64Url(randomBytes(18));
  const auditId = base64Url(randomBytes(18));
  const results = await env.DB.batch([
    env.DB.prepare(
      "UPDATE admin_recovery_tokens SET completed_at=?,completion_id=?,pending_totp_secret_encrypted=NULL," +
      "pending_totp_secret_nonce=NULL WHERE recovery_id_hash=? AND completed_at IS NULL AND revoked_at IS NULL " +
      "AND claim_expires_at>? AND failed_attempts<5 AND EXISTS(SELECT 1 FROM admin_auth WHERE id=1 AND status='ACTIVE')"
    ).bind(now, completionId, recoveryIdHash, now),
    env.DB.prepare(
      "UPDATE admin_auth SET password_hash=?,totp_secret_encrypted=?,totp_secret_nonce=?,recovery_codes_hash=?," +
      "failed_login_count=0,failed_login_window_started_at=NULL,locked_until=NULL,locked_ip_hash=NULL,updated_at=? " +
      "WHERE id=1 AND status='ACTIVE' AND EXISTS(" +
      "SELECT 1 FROM admin_recovery_tokens WHERE recovery_id_hash=? AND completion_id=? AND completed_at=?)"
    ).bind(passwordHash, row.pending_totp_secret_encrypted, row.pending_totp_secret_nonce,
      JSON.stringify(recoveryHashes), now, recoveryIdHash, completionId, now),
    env.DB.prepare(
      "UPDATE admin_sessions SET revoked_at=? WHERE revoked_at IS NULL AND EXISTS(" +
      "SELECT 1 FROM admin_recovery_tokens WHERE recovery_id_hash=? AND completion_id=? AND completed_at=?)"
    ).bind(now, recoveryIdHash, completionId, now),
    env.DB.prepare(
      "INSERT INTO audit_log(id,actor_type,action,target_type,target_id,new_value_json,ip_mask,user_agent_hash,created_at) " +
      "SELECT ?,'OWNER','ADMIN_CREDENTIALS_RECOVERED','ADMIN','1',?,?,?,? " +
      "WHERE EXISTS(SELECT 1 FROM admin_recovery_tokens WHERE recovery_id_hash=? AND completion_id=? AND completed_at=?)"
    ).bind(auditId, JSON.stringify({
      password_reset: true, authenticator_rotated: true, sessions_revoked: true, recovery_codes_reissued: 10
    }), identity.ipMask, identity.userAgentHash, now, recoveryIdHash, completionId, now)
  ]);
  if ((results[0]?.meta?.changes ?? 0) !== 1 || (results[1]?.meta?.changes ?? 0) !== 1) {
    return error("RECOVERY_TOKEN_INVALID", "Sesi pemulihan tidak dapat diselesaikan. Minta tautan baru.", 409);
  }

  await queueAlert(
    env, request, "ADMIN_CREDENTIALS_RECOVERED", null, "ADMIN", "1", null,
    { password_reset: true, authenticator_rotated: true, sessions_revoked: true },
    { recovery_channel: "OWNER_EMAIL", recovery_codes_reissued: 10 }
  ).catch(() => undefined);

  return new Response(JSON.stringify({
    ok: true,
    data: {
      recovered: true,
      recovery_codes: recoveryCodes,
      message: "Password dan authenticator berhasil diperbarui. Semua sesi lama telah dicabut; simpan recovery codes sekarang."
    }
  }), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      "Pragma": "no-cache",
      "Set-Cookie": clearedAdminCookie(),
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    }
  });
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}
export function serializeAccountingCsv(rows: Array<Record<string, unknown>>): string {
  const columns = [
    "order_id","term","payment_state","provider_status","gross_idr","fee_idr","net_idr",
    "payment_method","transaction_id","settlement_at_utc","settlement_date_utc",
    "refund_at_utc","refund_amount_idr","email_masked"
  ];
  return [columns.join(","), ...rows.map(row => columns.map(column =>
    csvCell(column === "email_masked" ? maskEmail(String(row.customer_email ?? "")) : row[column])
  ).join(","))].join("\r\n") + "\r\n";
}
async function readAccountingCsv(env: AdminEnvironment, month: string): Promise<Response> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return error("INVALID_FORMAT","Parameter month wajib berformat YYYY-MM.",400);
  }
  const [year, monthNumber] = month.split("-").map(Number);
  const start = new Date(Date.UTC(year, monthNumber - 1, 1)).toISOString();
  const end = new Date(Date.UTC(year, monthNumber, 1)).toISOString();
  const rows = await env.DB.prepare(
    "SELECT o.id AS order_id,o.term,o.payment_state,o.provider_status,o.price_snapshot AS gross_idr," +
    "o.fee_amount AS fee_idr,o.net_amount AS net_idr,o.payment_method," +
    "o.provider_transaction_id AS transaction_id,o.settlement_at AS settlement_at_utc," +
    "o.settlement_date_utc,o.refund_at AS refund_at_utc,o.refund_amount AS refund_amount_idr,c.email AS customer_email " +
    "FROM orders o JOIN customers c ON c.id=o.customer_id " +
    "WHERE (o.settlement_at>=? AND o.settlement_at<?) OR (o.refund_at>=? AND o.refund_at<?) " +
    "ORDER BY COALESCE(o.settlement_at,o.refund_at,o.created_at),o.id"
  ).bind(start,end,start,end).all<Record<string,unknown>>();
  return new Response(serializeAccountingCsv(rows.results), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="berkah-pos-accounting-' + month + '.csv"',
      "Cache-Control": "no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    }
  });
}
async function readAdminLicenses(request: Request, env: AdminEnvironment): Promise<Response> {
  const url = new URL(request.url);
  if (url.searchParams.get("format") === "csv" || url.searchParams.get("export") === "accounting-csv") {
    return readAccountingCsv(env,url.searchParams.get("month") ?? "");
  }
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") ?? 25) || 25));
  const offset = Math.max(0, Number(url.searchParams.get("offset") ?? 0) || 0);
  const status = url.searchParams.get("status");
  const params: unknown[] = [];
  let where = "";
  if (status && ["ACTIVE","EXPIRED","REFUNDED","CHARGEBACK","PARTIALLY_REFUNDED"].includes(status)) {
    where = "WHERE l.status=?";
    params.push(status);
  }
  const rows = await env.DB.prepare(
    "SELECT l.id,l.plan_term,l.issued,l.exp,l.status,l.key_version,l.order_id,c.email,l.hwid " +
    "FROM licenses l JOIN customers c ON c.id=l.customer_id " + where +
    " ORDER BY l.created_at DESC LIMIT ? OFFSET ?"
  ).bind(...params, limit, offset).all<Record<string, unknown>>();
  const data = rows.results.map(row => ({
    id: row.id,
    email_masked: maskEmail(String(row.email)),
    hwid_masked: maskHwid(String(row.hwid)),
    plan: row.plan_term,
    issued: row.issued,
    exp: row.exp,
    active_through: addUtcDays(String(row.exp), -1),
    status: row.status,
    key_version: row.key_version,
    order_id: row.order_id
  }));
  return json({ licenses: data, limit, offset });
}
function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  return !domain ? "***" : (local.slice(0, 1) + "***@" + domain);
}
function maskHwid(hwid: string): string {
  return hwid.length === 64 ? hwid.slice(0, 6) + "…" + hwid.slice(-4) : "***";
}
async function readAdminAudit(request: Request, env: AdminEnvironment): Promise<Response> {
  const url = new URL(request.url);
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") ?? 50) || 50));
  const offset = Math.max(0, Number(url.searchParams.get("offset") ?? 0) || 0);
  const action = url.searchParams.get("action");
  const filter = action ? "WHERE action=?" : "";
  const args = action ? [action, limit, offset] : [limit, offset];
  const rows = await env.DB.prepare(
    "SELECT id,actor_type,actor_id,action,target_type,target_id,old_value_json,new_value_json,ip_mask,created_at,alert_status " +
    "FROM audit_log " + filter + " ORDER BY created_at DESC LIMIT ? OFFSET ?"
  ).bind(...args).all<Record<string, unknown>>();
  return json({ entries: rows.results, limit, offset });
}
async function readMonitoring(env: AdminEnvironment): Promise<Response> {
  const [outbox, webhook, cron, backup, health] = await Promise.all([
    env.DB.prepare("SELECT status,COUNT(*) AS count FROM email_outbox GROUP BY status").all(),
    env.DB.prepare("SELECT processing_status,COUNT(*) AS count FROM webhook_events GROUP BY processing_status").all(),
    env.DB.prepare("SELECT action,created_at FROM audit_log WHERE action LIKE 'CRON_%' ORDER BY created_at DESC LIMIT 10").all(),
    env.DB.prepare("SELECT action,created_at FROM audit_log WHERE action LIKE 'BACKUP_%' ORDER BY created_at DESC LIMIT 10").all(),
    env.DB.prepare("SELECT new_value_json,created_at FROM audit_log WHERE action='WORKER_HEALTH' ORDER BY created_at DESC LIMIT 1").first()
  ]);
  let latestHealthRecord: { status: string; created_at: string } | null = null;
  if (health) {
    let status = "UNKNOWN";
    if (typeof health.new_value_json === "string") {
      try {
        const parsed = JSON.parse(health.new_value_json) as { status?: unknown };
        if (typeof parsed.status === "string" && parsed.status.trim()) status = parsed.status;
      } catch {
        // A malformed/missing event payload is not evidence of a healthy Worker.
      }
    }
    latestHealthRecord = { status, created_at: health.created_at };
  }
  return json({
    worker: { status: "OK", server_time_utc: new Date().toISOString() },
    email_outbox: outbox.results,
    webhook_events: webhook.results,
    cron_runs: cron.results,
    backup_runs: backup.results,
    latest_health_record: latestHealthRecord
  });
}
async function adminConfigPut(
  request: Request,
  env: AdminEnvironment,
  session: AdminSession,
  now: string
): Promise<Response> {
  if (await policySchemaReady(env)) {
    return error("POLICY_API_REQUIRED", "Gunakan policy API berversi untuk mengubah konfigurasi.", 409);
  }
  const body = await requestJson(request);
  if (!exactKeys(body, ["changes", "totp"])) return error("INVALID_FORMAT", "Perubahan konfigurasi tidak valid.", 400);
  const validated = validateLicenseConfigChanges(body.changes);
  if (validated.error) return error("INVALID_CONFIG", "Nilai konfigurasi di luar rentang yang diizinkan.", 400);
  const keys = Object.keys(validated.changes);
  if (!keys.length) return error("INVALID_CONFIG", "Tidak ada perubahan konfigurasi.", 400);
  const sensitive = ["price_monthly","price_annual","trial_days","trial_enabled"].some(key => keys.includes(key));
  if (sensitive && !await passwordAndTotp(env, body, Date.parse(now))) {
    return error("UNAUTHORIZED", "TOTP ulang wajib untuk perubahan konfigurasi sensitif.", 401);
  }
  if (!env.OWNER_ALERT_EMAIL || !env.RESEND_API_KEY || !env.RESEND_FROM_ADDRESS) {
    return error("OWNER_ALERT_UNAVAILABLE", "Alert owner belum dikonfigurasi; perubahan tidak disimpan.", 503);
  }
  const loaded = await loadLicenseConfig(env, Date.parse(now), true);
  if (!loaded.valid) return error("INVALID_CONFIG", "Konfigurasi D1 tidak valid; perubahan ditolak.", 400);
  const oldValue = Object.fromEntries(keys.map(key => [key, loaded.config[key as keyof typeof loaded.config]]));
  const newValue = Object.fromEntries(keys.map(key => [key, validated.changes[key as keyof typeof validated.changes]]));
  const setParts: string[] = [];
  const values: unknown[] = [];
  for (const key of keys) {
    setParts.push(key + "=?");
    const value = validated.changes[key as keyof typeof validated.changes];
    values.push(Array.isArray(value) ? JSON.stringify(value) : typeof value === "boolean" ? (value ? 1 : 0) : value);
  }
  setParts.push("updated_at=?","updated_by=?");
  values.push(now, session.id);
  const auditId = base64Url(randomBytes(18));
  const identity = await requestAuditIdentity(request);
  const alertPayload = {
    to: env.OWNER_ALERT_EMAIL,
    action: "CONFIG_CHANGED",
    time_utc: now,
    actor: session.id,
    old_value: oldValue,
    new_value: newValue,
    ip_mask: identity.ipMask
  };
  await env.DB.batch([
    env.DB.prepare("UPDATE licence_config SET " + setParts.join(",") + " WHERE id=1").bind(...values),
    env.DB.prepare(
      "INSERT INTO audit_log(id,actor_type,actor_id,action,target_type,target_id,old_value_json,new_value_json,ip_mask,user_agent_hash,alert_payload_json,alert_status,created_at) " +
      "VALUES(?,'ADMIN',?,'CONFIG_CHANGED','LICENCE_CONFIG','1',?,?,?,?,?,'PENDING',?)"
    ).bind(auditId, session.id, JSON.stringify(oldValue), JSON.stringify(newValue),
      identity.ipMask, identity.userAgentHash, JSON.stringify(alertPayload), now)
  ]);
  invalidateLicenseConfigCache(env.DB);
  const current = await loadLicenseConfig(env, Date.parse(now), true);
  return json({ config: adminLicenseConfig(current.config), audit_id: auditId, alert_status: "PENDING" });
}

async function adminResend(
  request: Request,
  env: AdminEnvironment,
  session: AdminSession,
  now: string
): Promise<Response> {
  const body = await requestJson(request);
  if (!exactKeys(body, ["license_id"])) return error("INVALID_FORMAT", "Permintaan tidak valid.", 400);
  if (typeof body.license_id !== "string" || body.license_id.length > 128) return error("INVALID_FORMAT", "Lisensi tidak ditemukan.", 400);
  const row = await env.DB.prepare(
    "SELECT l.id,l.license_file,l.status,l.order_id,l.plan_term,l.term_days_snapshot,c.id AS customer_id,c.email " +
    "FROM licenses l JOIN customers c ON c.id=l.customer_id WHERE l.id=?"
  ).bind(body.license_id).first<Record<string, unknown>>();
  if (!row || typeof row.license_file !== "string" || typeof row.email !== "string") {
    return error("ORDER_NOT_FOUND", "Lisensi tidak ditemukan.", 404);
  }
  if (!env.EMAIL_OUTBOX_ENCRYPTION_KEY) return error("DELIVERY_UNAVAILABLE", "Pengiriman email belum dikonfigurasi.", 503);
  const day = now.slice(0, 10);
  const key = "ADMIN_LICENSE_RESEND:" + row.id + ":" + day;
  const payload = JSON.stringify({ license: row.license_file, orderId: row.order_id ?? undefined, term: row.plan_term, termDays: row.term_days_snapshot ?? undefined });
  const encrypted = await encryptEnvelope(env.EMAIL_OUTBOX_ENCRYPTION_KEY, payload, key);
  const outboxId = base64Url(randomBytes(18));
  await env.DB.prepare(
    "INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,trial_verification_id,template_variables_json,license_id,recipient_email,sensitive_payload_ciphertext,sensitive_payload_nonce,encryption_key_version,status,attempt_count,created_at,updated_at) " +
    "VALUES(?,?,'LICENSE_RESEND',?,NULL,?,?,?,?,?,1,'PENDING',0,?,?) ON CONFLICT(idempotency_key) DO NOTHING"
  ).bind(outboxId,key,row.customer_id,JSON.stringify({template:"LICENSE_RESEND",licenseId:row.id}),
    row.id,row.email,encrypted.ciphertext,encrypted.nonce,now,now).run();
  await queueAlert(env, request, "ADMIN_RESEND", session.id, "LICENSE", String(row.id), null, { queued: true }, { recipient_masked: maskEmail(String(row.email)) });
  return json({ queued: true });
}

async function adminHwidReset(
  request: Request,
  env: AdminEnvironment,
  session: AdminSession,
  now: string
): Promise<Response> {
  const body = await requestJson(request);
  if (!exactKeys(body, ["license_id","new_hwid","reason","totp"]) ||
      typeof body.license_id !== "string" || typeof body.reason !== "string" ||
      body.reason.trim().length < 8 || body.reason.length > 500 || !validHwid(body.new_hwid)) {
    return error("INVALID_FORMAT", "Data reset HWID tidak valid.", 400);
  }
  if (!await passwordAndTotp(env, body, Date.parse(now))) return error("UNAUTHORIZED", "TOTP ulang wajib untuk reset HWID.", 401);
  const loaded = await loadLicenseConfig(env, Date.parse(now));
  if (!loaded.valid) return error("INVALID_CONFIG", "Konfigurasi D1 tidak valid.", 400);
  const license = await env.DB.prepare(
    "SELECT l.id,l.customer_id,l.hwid,l.plan_term,l.issued,l.exp,l.key_version,l.status,c.email " +
    "FROM licenses l JOIN customers c ON c.id=l.customer_id WHERE l.id=?"
  ).bind(body.license_id).first<Record<string, unknown>>();
  if (!license || typeof license.hwid !== "string" || typeof license.email !== "string" ||
      typeof license.plan_term !== "string" || typeof license.issued !== "string" || typeof license.exp !== "string") {
    return error("ORDER_NOT_FOUND", "Lisensi tidak ditemukan.", 404);
  }
  if (body.new_hwid === license.hwid) return error("INVALID_HWID", "HWID baru sama dengan HWID saat ini.", 400);
  const cooldownCutoff = new Date(Date.parse(now) - loaded.config.hwid_reset_cooldown_days * 86400_000).toISOString();
  const recent = await env.DB.prepare(
    "SELECT id FROM audit_log WHERE action='HWID_RESET' AND target_id=? AND created_at>? LIMIT 1"
  ).bind(license.id,cooldownCutoff).first();
  if (recent) return error("RATE_LIMITED", "Reset HWID masih dalam masa cooldown.", 429);
  const newHash = await sha256(body.new_hwid);
  const oldHash = await sha256(String(license.hwid));
  const alreadyTrial = await env.DB.prepare(
    "SELECT id FROM licenses WHERE hwid=? AND plan_term='TRIAL' AND id<>? LIMIT 1"
  ).bind(body.new_hwid,license.id).first();
  const previousBinding = await env.DB.prepare(
    "SELECT id FROM audit_log WHERE action='HWID_RESET' AND " +
    "(subject_hwid_hash=? OR json_extract(new_value_json,'$.new_hwid_hash')=?) LIMIT 1"
  ).bind(newHash,newHash).first();
  if (alreadyTrial || previousBinding) {
    return error("TRIAL_ALREADY_USED", "HWID tujuan pernah memakai trial dan tidak dapat digunakan untuk reset.", 403);
  }
  if (await env.DB.prepare("SELECT id FROM customers WHERE email=? AND hwid=? AND id<>?")
      .bind(license.email,body.new_hwid,license.customer_id).first()) {
    return error("HWID_MISMATCH", "HWID sudah terikat pada pelanggan lain.", 409);
  }
  const version = activeLicenseKeyVersion(env);
  const signed = await signLicense(env, {
    v: version,
    email: String(license.email),
    hwid: body.new_hwid as string,
    plan: license.plan_term as "TRIAL" | "MONTHLY" | "ANNUAL",
    modules: ["COMPLETE"],
    exp: String(license.exp),
    issued: String(license.issued)
  });
  const auditId = base64Url(randomBytes(18));
  const identity = await requestAuditIdentity(request);
  if (!env.OWNER_ALERT_EMAIL || !env.RESEND_API_KEY || !env.RESEND_FROM_ADDRESS) {
    return error("OWNER_ALERT_UNAVAILABLE", "Alert owner belum dikonfigurasi; reset tidak disimpan.", 503);
  }
  const alertPayload = {
    to: env.OWNER_ALERT_EMAIL, action: "HWID_RESET", time_utc: now, actor: session.id,
    license_id: license.id, old_hwid_hash: oldHash, new_hwid_hash: newHash,
    reason: body.reason, ip_mask: identity.ipMask
  };
  await env.DB.batch([
    env.DB.prepare("UPDATE licenses SET hwid=?,payload=?,license_file=?,key_version=? WHERE id=? AND hwid=?")
      .bind(body.new_hwid,signed.canonical,signed.file,version,license.id,license.hwid),
    env.DB.prepare("UPDATE customers SET hwid=?,updated_at=? WHERE id=? AND hwid=?")
      .bind(body.new_hwid,now,license.customer_id,license.hwid),
    env.DB.prepare(
      "INSERT INTO audit_log(id,actor_type,actor_id,action,target_type,target_id,old_value_json,new_value_json,subject_hwid_hash,ip_mask,user_agent_hash,alert_payload_json,alert_status,created_at) " +
      "VALUES(?,'ADMIN',?,'HWID_RESET','LICENSE',?,?,?,?,?,?,?,'PENDING',?)"
    ).bind(auditId,session.id,license.id,
      JSON.stringify({ old_hwid_hash: oldHash }),
      JSON.stringify({ new_hwid_hash: newHash, reason: body.reason }),
      oldHash,identity.ipMask,identity.userAgentHash,JSON.stringify(alertPayload),now)
  ]);
  return json({ license_token: signed.file, exp: license.exp, aktif_sampai: addUtcDays(String(license.exp),-1), audit_id: auditId });
}

async function adminClockRecovery(
  request: Request,
  env: AdminEnvironment,
  session: AdminSession,
  now: string
): Promise<Response> {
  const body = await requestJson(request);
  if (!exactKeys(body, ["email","hwid","reason","totp"]) ||
      typeof body.reason !== "string" || body.reason.trim().length < 8 || body.reason.length > 500 ||
      !validHwid(body.hwid)) return error("INVALID_FORMAT", "Data pemulihan jam tidak valid.", 400);
  if (!await passwordAndTotp(env,body,Date.parse(now))) return error("UNAUTHORIZED", "TOTP ulang wajib untuk pemulihan jam.", 401);
  if (!await secretKeyReady(env.ADMIN_RECOVERY_PEPPER)) return error("RECOVERY_UNAVAILABLE", "Pemulihan jam belum dikonfigurasi.", 503);
  if (!env.OWNER_ALERT_EMAIL || !env.RESEND_API_KEY || !env.RESEND_FROM_ADDRESS) {
    return error("OWNER_ALERT_UNAVAILABLE", "Alert owner belum dikonfigurasi; token tidak diterbitkan.", 503);
  }
  const email = normalizeEmail(body.email);
  const token = base64Url(randomBytes(32));
  const tokenHash = await sha256(token);
  const emailHash = await sha256(email);
  const hwidHash = await sha256(body.hwid);
  const expires = new Date(Date.parse(now) + 24 * 60 * 60 * 1000).toISOString();
  const id = base64Url(randomBytes(18));
  const auditId = base64Url(randomBytes(18));
  const identity = await requestAuditIdentity(request);
  const alertPayload = {
    to: env.OWNER_ALERT_EMAIL, action: "CLOCK_RECOVERY_TOKEN_CREATED", time_utc: now,
    actor: session.id, email_hash: emailHash, hwid_hash: hwidHash,
    reason: body.reason, expires_at: expires, ip_mask: identity.ipMask
  };
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO clock_recovery_tokens(id,token_hash,email_hash,hwid_hash,expires_at,created_by,created_at) VALUES(?,?,?,?,?,?,?)"
    ).bind(id,tokenHash,emailHash,hwidHash,expires,session.id,now),
    env.DB.prepare(
      "INSERT INTO audit_log(id,actor_type,actor_id,action,target_type,target_id,new_value_json,subject_hwid_hash,ip_mask,user_agent_hash,alert_payload_json,alert_status,created_at) " +
      "VALUES(?,'ADMIN',?,'CLOCK_RECOVERY_CREATED','CLOCK_RECOVERY',?,?,?,?,?,?,'PENDING',?)"
    ).bind(auditId,session.id,id,JSON.stringify({email_hash:emailHash,hwid_hash:hwidHash,expires_at:expires,reason:body.reason}),
      hwidHash,identity.ipMask,identity.userAgentHash,JSON.stringify(alertPayload),now)
  ]);
  return json({ recovery_token: token, expires_at: expires, message: "Token hanya ditampilkan sekali dan berlaku 24 jam." });
}

export async function redeemClockRecovery(
  request: Request,
  env: AdminEnvironment,
  now = new Date().toISOString()
): Promise<Response> {
  const body = await requestJson(request);
  if (!exactKeys(body, ["token","email","hwid"]) ||
      typeof body.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(body.token) ||
      !validHwid(body.hwid)) return error("INVALID_FORMAT", "Data pemulihan jam tidak valid.", 400);
  let email: string;
  try { email = normalizeEmail(body.email); } catch { return error("INVALID_FORMAT", "Data pemulihan jam tidak valid.", 400); }
  const tokenHash = await sha256(body.token);
  const emailHash = await sha256(email);
  const hwidHash = await sha256(body.hwid);
  const row = await env.DB.prepare(
    "SELECT id,expires_at,used_at FROM clock_recovery_tokens WHERE token_hash=? AND email_hash=? AND hwid_hash=?"
  ).bind(tokenHash,emailHash,hwidHash).first<{id:string;expires_at:string;used_at:string|null}>();
  if (!row) return error("RECOVERY_TOKEN_INVALID", "Token pemulihan tidak valid.", 401);
  if (row.used_at) return error("TOKEN_ALREADY_USED", "Token pemulihan sudah digunakan.", 409);
  if (row.expires_at <= now) return error("TOKEN_EXPIRED", "Token pemulihan sudah kedaluwarsa.", 410);
  const consumed = await env.DB.prepare(
    "UPDATE clock_recovery_tokens SET used_at=? WHERE id=? AND used_at IS NULL AND expires_at>?"
  ).bind(now,row.id,now).run();
  if ((consumed.meta?.changes ?? 0) !== 1) return error("TOKEN_ALREADY_USED", "Token pemulihan sudah digunakan.", 409);
  const date = now.slice(0,10);
  await env.DB.prepare(
    "INSERT INTO audit_log(id,actor_type,action,target_type,target_id,new_value_json,subject_hwid_hash,created_at) VALUES(?,'SYSTEM','CLOCK_RECOVERY_REDEEMED','CLOCK_RECOVERY',?,?,?,?)"
  ).bind(base64Url(randomBytes(18)),row.id,JSON.stringify({server_date:date}),hwidHash,now).run();
  return json({ server_time_utc: now, server_date: date });
}


type PolicyValues = Omit<LicenseConfig, "updated_at" | "updated_by">;
interface PolicySnapshot {
  schema_version: 1;
  policy: PolicyValues;
}
interface PolicyActiveRow {
  revision_id: string;
  revision_number: number;
  activated_at: string;
}
interface PolicyRevisionRow {
  id: string;
  revision_number: number;
  schema_version: number;
  snapshot_json: string;
  snapshot_sha256: string;
  previous_revision_id: string | null;
  actor_type: string;
  actor_id: string;
  reason: string;
  created_at: string;
  effective_at: string | null;
  expires_at: string | null;
}
const POLICY_VALUE_KEYS = [
  "annual_days", "grace_days", "hwid_reset_cooldown_days", "monthly_days",
  "price_annual", "price_monthly", "reminder_paid_days", "reminder_trial_days",
  "trial_days", "trial_enabled", "verification_expiry_minutes"
] as const;

function canonicalPolicyValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalPolicyValue);
  if (value && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) result[key] = canonicalPolicyValue(source[key]);
    return result;
  }
  return value;
}
function canonicalPolicyJson(value: unknown): string {
  return JSON.stringify(canonicalPolicyValue(value));
}
function policyValuesFromConfig(config: LicenseConfig): PolicyValues {
  return {
    annual_days: config.annual_days,
    grace_days: config.grace_days,
    hwid_reset_cooldown_days: config.hwid_reset_cooldown_days,
    monthly_days: config.monthly_days,
    price_annual: config.price_annual,
    price_monthly: config.price_monthly,
    reminder_paid_days: [...config.reminder_paid_days],
    reminder_trial_days: [...config.reminder_trial_days],
    trial_days: config.trial_days,
    trial_enabled: config.trial_enabled,
    verification_expiry_minutes: config.verification_expiry_minutes
  };
}
function policySnapshot(config: LicenseConfig): PolicySnapshot {
  return { schema_version: 1, policy: policyValuesFromConfig(config) };
}
function policyConfigMatchValues(config: LicenseConfig): unknown[] {
  return [
    config.trial_days, config.monthly_days, config.annual_days, config.grace_days,
    JSON.stringify(config.reminder_paid_days), JSON.stringify(config.reminder_trial_days),
    config.price_monthly, config.price_annual, config.hwid_reset_cooldown_days,
    config.verification_expiry_minutes, config.trial_enabled ? 1 : 0,
    config.updated_at, config.updated_by
  ];
}
const POLICY_CONFIG_MATCH_SQL =
  "trial_days=? AND monthly_days=? AND annual_days=? AND grace_days=? AND " +
  "reminder_paid_days=? AND reminder_trial_days=? AND price_monthly=? AND price_annual=? AND " +
  "hwid_reset_cooldown_days=? AND verification_expiry_minutes=? AND trial_enabled=? AND " +
  "updated_at IS ? AND updated_by IS ?";

function normalizedPolicyChanges(input: unknown): { changes: Partial<PolicyValues>; error: string | null } {
  const validated = validateLicenseConfigChanges(input);
  return { changes: validated.changes as Partial<PolicyValues>, error: validated.error };
}
function policySnapshotPolicy(value: unknown): PolicyValues | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.schema_version !== 1 || !record.policy || typeof record.policy !== "object" ||
      Array.isArray(record.policy)) return null;
  const policy = record.policy as Record<string, unknown>;
  if (Object.keys(policy).length !== POLICY_VALUE_KEYS.length ||
      POLICY_VALUE_KEYS.some(key => !Object.hasOwn(policy, key))) return null;
  const validated = normalizedPolicyChanges(policy);
  if (validated.error || canonicalPolicyJson(validated.changes) !== canonicalPolicyJson(policy)) return null;
  return validated.changes as PolicyValues;
}
async function policySchemaReady(env: AdminEnvironment): Promise<boolean> {
  try {
    await env.DB.prepare("SELECT id FROM policy_revisions LIMIT 1").first();
    await env.DB.prepare("SELECT revision_id FROM policy_active_revisions LIMIT 1").first();
    await env.DB.prepare("SELECT idempotency_key,request_sha256 FROM policy_revision_events LIMIT 1").first();
    return true;
  } catch {
    return false;
  }
}
async function readPolicyActive(env: AdminEnvironment): Promise<{
  active: PolicyActiveRow | null;
  revision: PolicyRevisionRow | null;
  snapshot: PolicySnapshot | null;
  revisionCount: number;
}> {
  const active = await env.DB.prepare(
    "SELECT revision_id,revision_number,activated_at FROM policy_active_revisions " +
    "WHERE domain='LICENSING' AND scope_key='GLOBAL'"
  ).first<PolicyActiveRow>();
  const count = await env.DB.prepare("SELECT COUNT(*) AS count FROM policy_revisions").first<{ count: number }>();
  const revisionCount = Number(count?.count ?? 0);
  if (!active) {
    if (revisionCount !== 0) throw new Error("POLICY_STATE_INCONSISTENT");
    return { active: null, revision: null, snapshot: null, revisionCount };
  }
  const revision = await env.DB.prepare(
    "SELECT id,revision_number,schema_version,snapshot_json,snapshot_sha256,previous_revision_id," +
    "actor_type,actor_id,reason,created_at,effective_at,expires_at FROM policy_revisions WHERE id=?"
  ).bind(active.revision_id).first<PolicyRevisionRow>();
  if (!revision || revision.revision_number !== active.revision_number || revision.schema_version !== 1) {
    throw new Error("POLICY_STATE_INCONSISTENT");
  }
  let parsed: unknown;
  try { parsed = JSON.parse(revision.snapshot_json); } catch { throw new Error("POLICY_SNAPSHOT_INVALID"); }
  const policy = policySnapshotPolicy(parsed);
  if (!policy || await sha256(revision.snapshot_json) !== revision.snapshot_sha256) {
    throw new Error("POLICY_SNAPSHOT_INVALID");
  }
  return {
    active,
    revision,
    snapshot: { schema_version: 1, policy },
    revisionCount
  };
}
async function readPolicyRevision(env: AdminEnvironment, id: string): Promise<{
  revision: PolicyRevisionRow;
  snapshot: PolicySnapshot;
} | null> {
  const revision = await env.DB.prepare(
    "SELECT id,revision_number,schema_version,snapshot_json,snapshot_sha256,previous_revision_id," +
    "actor_type,actor_id,reason,created_at,effective_at,expires_at FROM policy_revisions WHERE id=?"
  ).bind(id).first<PolicyRevisionRow>();
  if (!revision) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(revision.snapshot_json); } catch { throw new Error("POLICY_SNAPSHOT_INVALID"); }
  const policy = policySnapshotPolicy(parsed);
  if (!policy || await sha256(revision.snapshot_json) !== revision.snapshot_sha256) {
    throw new Error("POLICY_SNAPSHOT_INVALID");
  }
  return { revision, snapshot: { schema_version: 1, policy } };
}
async function policyCurrent(
  env: AdminEnvironment
): Promise<Response> {
  if (!await policySchemaReady(env)) return error("POLICY_SCHEMA_UNAVAILABLE", "Skema kebijakan belum diaktifkan melalui release terpisah.", 503);
  const loaded = await loadLicenseConfig(env, Date.now(), true);
  if (!loaded.valid) return error("INVALID_CONFIG", "Konfigurasi aktif tidak valid; policy API ditutup.", 503);
  const state = await readPolicyActive(env);
  if (state.active && state.snapshot &&
      canonicalPolicyJson(state.snapshot.policy) !== canonicalPolicyJson(policyValuesFromConfig(loaded.config))) {
    return error("POLICY_COMPATIBILITY_DRIFT", "Konfigurasi kompatibilitas berbeda dari revision aktif; pembacaan ditutup.", 409);
  }
  return json({
    initialized: !!state.active,
    active_revision: state.active ? {
      id: state.active.revision_id,
      revision_number: state.active.revision_number,
      activated_at: state.active.activated_at,
      snapshot_sha256: state.revision?.snapshot_sha256
    } : null,
    active_snapshot: state.snapshot,
    compatibility_config: adminLicenseConfig(loaded.config)
  });
}
async function policyValidate(request: Request, env: AdminEnvironment): Promise<Response> {
  const body = await requestJson(request);
  if (!exactKeys(body, ["changes"])) return error("INVALID_FORMAT", "Format validasi kebijakan tidak benar.", 400);
  const validated = normalizedPolicyChanges(body.changes);
  if (validated.error) return error("INVALID_CONFIG", "Nilai kebijakan di luar tipe atau rentang yang diizinkan.", 400);
  return json({ valid: true, normalized_changes: validated.changes });
}
async function policyPreview(request: Request, env: AdminEnvironment): Promise<Response> {
  const body = await requestJson(request);
  if (!exactKeys(body, ["changes"])) return error("INVALID_FORMAT", "Format preview kebijakan tidak benar.", 400);
  const validated = normalizedPolicyChanges(body.changes);
  if (validated.error || !Object.keys(validated.changes).length) {
    return error("INVALID_CONFIG", "Perubahan kebijakan kosong atau di luar rentang.", 400);
  }
  if (!await policySchemaReady(env)) return error("POLICY_SCHEMA_UNAVAILABLE", "Skema kebijakan belum diaktifkan melalui release terpisah.", 503);
  const loaded = await loadLicenseConfig(env, Date.now(), true);
  if (!loaded.valid) return error("INVALID_CONFIG", "Konfigurasi aktif tidak valid; preview ditolak.", 503);
  const state = await readPolicyActive(env);
  if (state.active && state.snapshot &&
      canonicalPolicyJson(state.snapshot.policy) !== canonicalPolicyJson(policyValuesFromConfig(loaded.config))) {
    return error("POLICY_COMPATIBILITY_DRIFT", "Konfigurasi kompatibilitas berbeda dari revision aktif; preview ditutup.", 409);
  }
  const base = state.snapshot ?? policySnapshot(loaded.config);
  const proposed: PolicySnapshot = {
    schema_version: 1,
    policy: { ...base.policy, ...validated.changes }
  };
  const diff = Object.keys(validated.changes).sort().map(key => ({
    key,
    before: base.policy[key as keyof PolicyValues],
    after: proposed.policy[key as keyof PolicyValues]
  }));
  return json({
    side_effects: false,
    expected_revision: state.active?.revision_number ?? 0,
    current_revision_id: state.active?.revision_id ?? null,
    current_snapshot: base,
    proposed_snapshot: proposed,
    diff
  });
}
async function findPendingPolicySchedule(
  env: AdminEnvironment,
  activeRevisionId: string
): Promise<{ id: string; revision_number: number; previous_revision_id: string; effective_at: string } | null> {
  return env.DB.prepare(
    "SELECT r.id,r.revision_number,r.previous_revision_id,r.effective_at FROM policy_revisions r " +
    "WHERE r.previous_revision_id=? AND r.effective_at IS NOT NULL " +
    "AND EXISTS(SELECT 1 FROM policy_revision_events e WHERE e.revision_id=r.id AND e.event_type='SCHEDULED') " +
    "AND NOT EXISTS(SELECT 1 FROM policy_revision_events t WHERE t.revision_id=r.id " +
    "AND t.event_type IN ('ACTIVATED','SUPERSEDED','REJECTED')) " +
    "ORDER BY r.revision_number DESC LIMIT 1"
  ).bind(activeRevisionId).first();
}
async function policyHistory(request: Request, env: AdminEnvironment): Promise<Response> {
  if (!await policySchemaReady(env)) return error("POLICY_SCHEMA_UNAVAILABLE", "Skema kebijakan belum diaktifkan melalui release terpisah.", 503);
  const url = new URL(request.url);
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") ?? 25) || 25));
  const before = url.searchParams.get("before_revision");
  if (before !== null && !/^[1-9]\d{0,8}$/.test(before)) return error("INVALID_FORMAT", "before_revision tidak valid.", 400);
  const rows = await env.DB.prepare(
    "SELECT id,revision_number,schema_version,snapshot_json,snapshot_sha256,previous_revision_id,actor_type,actor_id,reason," +
    "created_at,effective_at,expires_at FROM policy_revisions " +
    (before === null ? "" : "WHERE revision_number<? ") +
    "ORDER BY revision_number DESC LIMIT ?"
  ).bind(...(before === null ? [limit] : [Number(before), limit])).all<PolicyRevisionRow>();
  const events = await env.DB.prepare(
    "SELECT e.id,e.revision_id,e.sequence_number,e.event_type,e.actor_type,e.actor_id,e.reason," +
    "e.event_payload_json,e.idempotency_key,e.request_sha256,e.created_at FROM policy_revision_events e " +
    "JOIN policy_revisions r ON r.id=e.revision_id " +
    (before === null ? "" : "WHERE r.revision_number<? ") +
    "ORDER BY r.revision_number DESC,e.sequence_number DESC LIMIT ?"
  ).bind(...(before === null ? [limit * 10] : [Number(before), limit * 10])).all<Record<string, unknown>>();
  const revisions = await Promise.all(rows.results.map(async row => {
    let parsed: unknown;
    try { parsed = JSON.parse(row.snapshot_json); } catch { throw new Error("POLICY_SNAPSHOT_INVALID"); }
    const policy = policySnapshotPolicy(parsed);
    if (!policy || await sha256(row.snapshot_json) !== row.snapshot_sha256) {
      throw new Error("POLICY_SNAPSHOT_INVALID");
    }
    const { snapshot_json: _snapshotJson, ...metadata } = row;
    return { ...metadata, snapshot: { schema_version: 1, policy } };
  }));
  return json({ revisions, events: events.results, limit });
}
async function policyApply(
  request: Request,
  env: AdminEnvironment,
  session: AdminSession,
  now: string
): Promise<Response> {
  const body = await requestJson(request);
  const required = ["changes", "expected_revision", "idempotency_key", "reason"];
  const keys = Object.keys(body);
  if (keys.some(key => !required.includes(key) && key !== "totp" && key !== "rollback_from_revision_id") ||
      required.some(key => !Object.hasOwn(body, key))) {
    return error("INVALID_FORMAT", "Data apply kebijakan tidak lengkap.", 400);
  }
  if (!Number.isSafeInteger(body.expected_revision) || Number(body.expected_revision) < 0 ||
      typeof body.idempotency_key !== "string" ||
      !/^[A-Za-z0-9._:-]{16,200}$/.test(body.idempotency_key) ||
      typeof body.reason !== "string" || body.reason.trim().length < 8 || body.reason.length > 500) {
    return error("INVALID_FORMAT", "Revision, idempotency key atau alasan tidak valid.", 400);
  }
  const rollbackFromRevisionId = body.rollback_from_revision_id === undefined
    ? null : body.rollback_from_revision_id;
  if (rollbackFromRevisionId !== null &&
      (typeof rollbackFromRevisionId !== "string" || rollbackFromRevisionId.trim().length < 1 ||
       rollbackFromRevisionId.length > 128)) {
    return error("INVALID_FORMAT", "Sumber revision rollback tidak valid.", 400);
  }
  const validated = normalizedPolicyChanges(body.changes);
  if (validated.error || !Object.keys(validated.changes).length) {
    return error("INVALID_CONFIG", "Nilai kebijakan kosong atau di luar rentang.", 400);
  }
  const sensitive = ["price_monthly", "price_annual", "trial_days", "trial_enabled"]
    .some(key => Object.hasOwn(validated.changes, key));
  if (sensitive && !await passwordAndTotp(env, body, Date.parse(now))) {
    return error("UNAUTHORIZED", "TOTP ulang wajib untuk perubahan kebijakan sensitif.", 401);
  }
  if (!env.OWNER_ALERT_EMAIL || !env.RESEND_API_KEY || !env.RESEND_FROM_ADDRESS) {
    return error("OWNER_ALERT_UNAVAILABLE", "Alert owner belum dikonfigurasi; apply tidak disimpan.", 503);
  }
  if (!await policySchemaReady(env)) return error("POLICY_SCHEMA_UNAVAILABLE", "Skema kebijakan belum diaktifkan melalui release terpisah.", 503);

  const requestSha = await sha256(canonicalPolicyJson({
    expected_revision: body.expected_revision,
    reason: body.reason.trim(),
    changes: validated.changes,
    rollback_from_revision_id: rollbackFromRevisionId
  }));
  const existing = await env.DB.prepare(
    "SELECT revision_id,request_sha256 FROM policy_revision_events WHERE idempotency_key=?"
  ).bind(body.idempotency_key).first<{ revision_id: string; request_sha256: string }>();
  if (existing) {
    if (existing.request_sha256 !== requestSha) {
      return error("IDEMPOTENCY_CONFLICT", "Idempotency key telah digunakan untuk permintaan berbeda.", 409);
    }
    const prior = await readPolicyRevision(env, existing.revision_id);
    if (!prior) return error("POLICY_STATE_INCONSISTENT", "Hasil idempotensi tidak dapat diverifikasi.", 503);
    return json({
      revision_id: prior.revision.id,
      revision_number: prior.revision.revision_number,
      snapshot_sha256: prior.revision.snapshot_sha256,
      replayed: true,
      alert_status: "RECORDED"
    });
  }

  const loaded = await loadLicenseConfig(env, Date.parse(now), true);
  if (!loaded.valid) return error("INVALID_CONFIG", "Konfigurasi aktif tidak valid; apply ditolak.", 503);
  let state: Awaited<ReturnType<typeof readPolicyActive>>;
  try { state = await readPolicyActive(env); }
  catch { return error("POLICY_STATE_INCONSISTENT", "Riwayat kebijakan tidak konsisten; apply ditutup.", 503); }
  const expected = Number(body.expected_revision);
  if (state.active && state.snapshot) {
    if (state.active.revision_number !== expected) {
      return error("REVISION_CONFLICT", "Revision aktif berubah; muat ulang preview sebelum apply.", 409);
    }
    if (canonicalPolicyJson(state.snapshot.policy) !== canonicalPolicyJson(policyValuesFromConfig(loaded.config))) {
      return error("POLICY_COMPATIBILITY_DRIFT", "Konfigurasi kompatibilitas berbeda dari revision aktif; apply ditutup.", 409);
    }
  } else if (expected !== 0 || state.revisionCount !== 0) {
    return error("REVISION_CONFLICT", "Baseline kebijakan belum tersedia atau berubah; muat ulang preview.", 409);
  }

  if (state.active) {
    const pendingSchedule = await findPendingPolicySchedule(env, state.active.revision_id);
    if (pendingSchedule) {
      return error("POLICY_SCHEDULE_PENDING", "Ada policy terjadwal yang belum aktif. Batalkan atau reschedule terlebih dahulu.", 409);
    }
  }
  let rollbackSource: Awaited<ReturnType<typeof readPolicyRevision>> = null;
  if (rollbackFromRevisionId !== null) {
    if (!state.active || expected < 1) {
      return error("ROLLBACK_BASELINE_REQUIRED", "Rollback memerlukan active revision.", 409);
    }
    rollbackSource = await readPolicyRevision(env, rollbackFromRevisionId);
    if (!rollbackSource || rollbackSource.revision.revision_number >= expected) {
      return error("ROLLBACK_SOURCE_INVALID", "Sumber rollback harus berupa revision historis yang lebih lama.", 400);
    }
  }
  const baselineId = state.active ? state.active.revision_id : base64Url(randomBytes(18));
  const configMatchValues = policyConfigMatchValues(loaded.config);
  const baselineSnapshot = state.snapshot ?? policySnapshot(loaded.config);
  const baseRevisionNumber = state.active?.revision_number ?? 1;
  const maxRevision = await env.DB.prepare(
    "SELECT COALESCE(MAX(revision_number),0) AS max_revision FROM policy_revisions WHERE domain='LICENSING' AND scope_key='GLOBAL'"
  ).first<{ max_revision: number }>();
  const nextNumber = state.active ? Number(maxRevision?.max_revision ?? expected) + 1 : 2;
  const nextId = base64Url(randomBytes(18));
  const eventId = base64Url(randomBytes(18));
  const auditId = base64Url(randomBytes(18));
  const nextSnapshot: PolicySnapshot = {
    schema_version: 1,
    policy: { ...baselineSnapshot.policy, ...validated.changes }
  };
  if (canonicalPolicyJson(nextSnapshot) === canonicalPolicyJson(baselineSnapshot)) {
    return error("NO_POLICY_CHANGE", "Perubahan tidak mengubah nilai kebijakan aktif.", 400);
  }
  if (rollbackSource &&
      canonicalPolicyJson(nextSnapshot) !== canonicalPolicyJson(rollbackSource.snapshot)) {
    return error("ROLLBACK_SNAPSHOT_MISMATCH", "Perubahan apply tidak sama dengan snapshot historis yang dipilih.", 400);
  }
  const eventType = rollbackSource ? "ROLLBACK_CREATED" : "ACTIVATED";
  const auditAction = rollbackSource ? "POLICY_REVISION_ROLLED_BACK" : "POLICY_REVISION_APPLIED";
  const eventPayloadJson = rollbackSource
    ? canonicalPolicyJson({
        source_revision_id: rollbackSource.revision.id,
        source_revision_number: rollbackSource.revision.revision_number,
        source_snapshot_sha256: rollbackSource.revision.snapshot_sha256
      })
    : "{}";
  const snapshotJson = canonicalPolicyJson(nextSnapshot);
  const snapshotSha = await sha256(snapshotJson);
  const oldSnapshotJson = canonicalPolicyJson(baselineSnapshot);
  const alertPayload = {
    action: auditAction,
    revision_id: nextId,
    rollback_from_revision_id: rollbackSource?.revision.id ?? null,
    revision_number: nextNumber,
    snapshot_sha256: snapshotSha,
    actor: session.id,
    reason: body.reason.trim(),
    occurred_at_utc: now
  };
  const identity = await requestAuditIdentity(request);
  const p = nextSnapshot.policy;
  const statements: Statement[] = [];
  if (!state.active) {
    const baselineJson = canonicalPolicyJson(baselineSnapshot);
    const baselineSha = await sha256(baselineJson);
    statements.push(
      env.DB.prepare(
        "INSERT INTO policy_revisions(id,domain,scope_key,revision_number,schema_version,snapshot_json,snapshot_sha256," +
        "previous_revision_id,actor_type,actor_id,reason,created_at) " +
        "SELECT ?,'LICENSING','GLOBAL',1,1,?,?,NULL,'SYSTEM','policy-bootstrap',?,? " +
        "WHERE EXISTS(SELECT 1 FROM licence_config WHERE id=1 AND " + POLICY_CONFIG_MATCH_SQL + ")"
      ).bind(baselineId, baselineJson, baselineSha, "Initialize from existing licence_config", now, ...configMatchValues),
      env.DB.prepare(
        "INSERT INTO policy_revision_events(id,revision_id,sequence_number,event_type,actor_type,actor_id,reason,created_at) " +
        "SELECT ?,?,1,'ACTIVATED','SYSTEM','policy-bootstrap','Initial compatibility snapshot',? " +
        "WHERE EXISTS(SELECT 1 FROM policy_revisions WHERE id=?)"
      ).bind(base64Url(randomBytes(18)), baselineId, now, baselineId),
      env.DB.prepare(
        "INSERT INTO policy_active_revisions(domain,scope_key,revision_id,revision_number,activated_at,updated_at) " +
        "SELECT 'LICENSING','GLOBAL',?,1,?,? WHERE EXISTS(SELECT 1 FROM policy_revisions WHERE id=?)"
      ).bind(baselineId, now, now, baselineId)
    );
  }
  statements.push(
    env.DB.prepare(
      "INSERT INTO policy_revisions(id,domain,scope_key,revision_number,schema_version,snapshot_json,snapshot_sha256," +
      "previous_revision_id,actor_type,actor_id,reason,created_at) " +
      "SELECT ?,'LICENSING','GLOBAL',?,1,?,?,?,'ADMIN',?,?,? WHERE EXISTS(" +
      "SELECT 1 FROM policy_active_revisions WHERE domain='LICENSING' AND scope_key='GLOBAL' AND revision_id=? AND revision_number=?) " +
      "AND EXISTS(SELECT 1 FROM licence_config WHERE id=1 AND " + POLICY_CONFIG_MATCH_SQL + ")"
    ).bind(nextId, nextNumber, snapshotJson, snapshotSha, baselineId, session.id,
      body.reason.trim(), now, baselineId, baseRevisionNumber, ...configMatchValues),
    env.DB.prepare(
      "INSERT INTO policy_revision_events(id,revision_id,sequence_number,event_type,actor_type,actor_id,reason," +
      "event_payload_json,idempotency_key,request_sha256,created_at) " +
      "SELECT ?,?,1,?,'ADMIN',?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM policy_revisions WHERE id=?)"
    ).bind(eventId, nextId, eventType, session.id, body.reason.trim(), eventPayloadJson,
      body.idempotency_key, requestSha, now, nextId),
    env.DB.prepare(
      "UPDATE licence_config SET trial_days=?,monthly_days=?,annual_days=?,grace_days=?," +
      "reminder_paid_days=?,reminder_trial_days=?,price_monthly=?,price_annual=?,hwid_reset_cooldown_days=?," +
      "verification_expiry_minutes=?,trial_enabled=?,updated_at=?,updated_by=? " +
      "WHERE id=1 AND EXISTS(SELECT 1 FROM policy_revisions WHERE id=?)"
    ).bind(p.trial_days, p.monthly_days, p.annual_days, p.grace_days,
      JSON.stringify(p.reminder_paid_days), JSON.stringify(p.reminder_trial_days),
      p.price_monthly, p.price_annual, p.hwid_reset_cooldown_days,
      p.verification_expiry_minutes, p.trial_enabled ? 1 : 0, now, session.id, nextId),
    env.DB.prepare(
      "UPDATE policy_active_revisions SET revision_id=?,revision_number=?,activated_at=?,updated_at=? " +
      "WHERE domain='LICENSING' AND scope_key='GLOBAL' AND revision_id=? AND revision_number=? " +
      "AND EXISTS(SELECT 1 FROM policy_revisions WHERE id=?) AND EXISTS(" +
      "SELECT 1 FROM licence_config WHERE id=1 AND trial_days=? AND monthly_days=? AND annual_days=? AND grace_days=? AND " +
      "reminder_paid_days=? AND reminder_trial_days=? AND price_monthly=? AND price_annual=? AND " +
      "hwid_reset_cooldown_days=? AND verification_expiry_minutes=? AND trial_enabled=? AND updated_at=? AND updated_by=?)"
    ).bind(nextId, nextNumber, now, now, baselineId, baseRevisionNumber, nextId,
      p.trial_days, p.monthly_days, p.annual_days, p.grace_days,
      JSON.stringify(p.reminder_paid_days), JSON.stringify(p.reminder_trial_days),
      p.price_monthly, p.price_annual, p.hwid_reset_cooldown_days,
      p.verification_expiry_minutes, p.trial_enabled ? 1 : 0, now, session.id),
    env.DB.prepare(
      "INSERT INTO audit_log(id,actor_type,actor_id,action,target_type,target_id,old_value_json,new_value_json," +
      "ip_mask,user_agent_hash,alert_payload_json,alert_status,created_at) " +
      "SELECT ?,'ADMIN',?,?,'POLICY_REVISION',?,?,?,?,?,?,'PENDING',? " +
      "WHERE EXISTS(SELECT 1 FROM policy_active_revisions WHERE revision_id=?)"
    ).bind(auditId, session.id, auditAction, nextId, oldSnapshotJson, snapshotJson,
      identity.ipMask, identity.userAgentHash, JSON.stringify(alertPayload), now, nextId)
  );
  try {
    await env.DB.batch(statements);
  } catch {
    const raced = await env.DB.prepare(
      "SELECT revision_id,request_sha256 FROM policy_revision_events WHERE idempotency_key=?"
    ).bind(body.idempotency_key).first<{ revision_id: string; request_sha256: string }>();
    if (raced?.request_sha256 === requestSha) {
      const prior = await readPolicyRevision(env, raced.revision_id);
      if (prior) return json({
        revision_id: prior.revision.id,
        revision_number: prior.revision.revision_number,
        snapshot_sha256: prior.revision.snapshot_sha256,
        replayed: true,
        alert_status: "RECORDED"
      });
    }
    if (raced) return error("IDEMPOTENCY_CONFLICT", "Idempotency key telah digunakan untuk permintaan berbeda.", 409);
    return error("REVISION_CONFLICT", "Apply gagal karena revision berubah atau transaksi ditolak; tidak ada perubahan parsial.", 409);
  }
  const committed = await env.DB.prepare(
    "SELECT revision_id,revision_number FROM policy_active_revisions WHERE domain='LICENSING' AND scope_key='GLOBAL'"
  ).first<{ revision_id: string; revision_number: number }>();
  const event = await env.DB.prepare(
    "SELECT revision_id,request_sha256 FROM policy_revision_events WHERE idempotency_key=?"
  ).bind(body.idempotency_key).first<{ revision_id: string; request_sha256: string }>();
  if (!committed || committed.revision_id !== nextId || !event || event.request_sha256 !== requestSha) {
    return error("REVISION_CONFLICT", "Revision berubah saat apply; muat ulang preview. Tidak ada hasil parsial.", 409);
  }
  invalidateLicenseConfigCache(env.DB);
  return json({
    revision_id: nextId,
    revision_number: nextNumber,
    snapshot_sha256: snapshotSha,
    replayed: false,
    alert_status: "PENDING",
    rolled_back_from_revision_id: rollbackSource?.revision.id ?? null
  });
}


async function policySchedule(
  request: Request,
  env: AdminEnvironment,
  session: AdminSession,
  now: string
): Promise<Response> {
  const body = await requestJson(request);
  const required = ["changes", "expected_revision", "effective_at", "idempotency_key", "reason"];
  const allowed = [...required, "totp", "reschedule_revision_id"];
  const keys = Object.keys(body);
  if (keys.some(key => !allowed.includes(key)) || required.some(key => !Object.hasOwn(body, key))) {
    return error("INVALID_FORMAT", "Data schedule kebijakan tidak lengkap.", 400);
  }
  if (!Number.isSafeInteger(body.expected_revision) || Number(body.expected_revision) < 1 ||
      typeof body.idempotency_key !== "string" || !/^[A-Za-z0-9._:-]{16,200}$/.test(body.idempotency_key) ||
      typeof body.reason !== "string" || body.reason.trim().length < 8 || body.reason.length > 500 ||
      typeof body.effective_at !== "string") {
    return error("INVALID_FORMAT", "Revision, idempotency key, effective time atau alasan tidak valid.", 400);
  }
  let effectiveAt: string;
  try { effectiveAt = new Date(body.effective_at).toISOString(); }
  catch { return error("INVALID_EFFECTIVE_TIME", "Effective time harus berupa timestamp UTC ISO-8601.", 400); }
  const effectiveMillis = Date.parse(effectiveAt);
  if (effectiveAt !== body.effective_at || effectiveMillis < Date.parse(now) + 60_000 ||
      effectiveMillis > Date.parse(now) + 365 * 24 * 60 * 60 * 1000) {
    return error("INVALID_EFFECTIVE_TIME", "Effective time harus UTC kanonis, minimal satu menit di depan dan maksimal 365 hari.", 400);
  }
  const validated = normalizedPolicyChanges(body.changes);
  if (validated.error) return error("INVALID_CONFIG", "Nilai kebijakan di luar tipe atau rentang yang diizinkan.", 400);
  const rescheduleId = typeof body.reschedule_revision_id === "string" ? body.reschedule_revision_id : null;
  if (!Object.keys(validated.changes).length && !rescheduleId) {
    return error("INVALID_CONFIG", "Schedule baru memerlukan perubahan kebijakan.", 400);
  }
  if (rescheduleId && (rescheduleId.length < 1 || rescheduleId.length > 128)) {
    return error("INVALID_FORMAT", "reschedule_revision_id tidak valid.", 400);
  }
  if (!env.OWNER_ALERT_EMAIL || !env.RESEND_API_KEY || !env.RESEND_FROM_ADDRESS) {
    return error("OWNER_ALERT_UNAVAILABLE", "Alert owner belum siap; schedule tidak disimpan.", 503);
  }
  if (!await policySchemaReady(env)) return error("POLICY_SCHEMA_UNAVAILABLE", "Skema kebijakan belum diaktifkan.", 503);

  const requestSha = await sha256(canonicalPolicyJson({
    expected_revision: body.expected_revision,
    effective_at: effectiveAt,
    reason: body.reason.trim(),
    changes: validated.changes,
    reschedule_revision_id: rescheduleId
  }));
  const existing = await env.DB.prepare(
    "SELECT revision_id,request_sha256 FROM policy_revision_events WHERE idempotency_key=?"
  ).bind(body.idempotency_key).first<{ revision_id: string; request_sha256: string }>();
  if (existing) {
    if (existing.request_sha256 !== requestSha) return error("IDEMPOTENCY_CONFLICT", "Idempotency key telah dipakai untuk schedule berbeda.", 409);
    const prior = await readPolicyRevision(env, existing.revision_id);
    if (!prior) return error("POLICY_STATE_INCONSISTENT", "Schedule replay tidak dapat diverifikasi.", 503);
    return json({
      revision_id: prior.revision.id,
      revision_number: prior.revision.revision_number,
      effective_at: prior.revision.effective_at,
      snapshot_sha256: prior.revision.snapshot_sha256,
      replayed: true
    });
  }

  const loaded = await loadLicenseConfig(env, Date.parse(now), true);
  if (!loaded.valid) return error("INVALID_CONFIG", "Konfigurasi aktif tidak valid; schedule ditolak.", 503);
  let state: Awaited<ReturnType<typeof readPolicyActive>>;
  try { state = await readPolicyActive(env); }
  catch { return error("POLICY_STATE_INCONSISTENT", "Riwayat kebijakan tidak konsisten.", 503); }
  if (!state.active || !state.snapshot) return error("POLICY_BASELINE_REQUIRED", "Apply pertama harus membuat baseline sebelum schedule.", 409);
  if (state.active.revision_number !== Number(body.expected_revision)) {
    return error("REVISION_CONFLICT", "Revision aktif berubah; muat ulang sebelum schedule.", 409);
  }
  if (canonicalPolicyJson(state.snapshot.policy) !== canonicalPolicyJson(policyValuesFromConfig(loaded.config))) {
    return error("POLICY_COMPATIBILITY_DRIFT", "Konfigurasi kompatibilitas berbeda dari revision aktif.", 409);
  }
  const pending = await findPendingPolicySchedule(env, state.active.revision_id);
  if (pending && pending.id !== rescheduleId) {
    return error("POLICY_SCHEDULE_EXISTS", "Sudah ada schedule aktif. Kirim reschedule_revision_id yang sama untuk menggantinya.", 409);
  }
  if (!pending && rescheduleId) return error("POLICY_SCHEDULE_NOT_FOUND", "Schedule yang akan di-reschedule tidak ditemukan.", 404);
  let nextBase = state.snapshot;
  if (pending && rescheduleId) {
    const pendingRevision = await readPolicyRevision(env, pending.id);
    if (!pendingRevision) return error("POLICY_STATE_INCONSISTENT", "Snapshot schedule lama tidak valid.", 503);
    if (!Object.keys(validated.changes).length) nextBase = pendingRevision.snapshot;
  }
  const nextSnapshot: PolicySnapshot = {
    schema_version: 1,
    policy: { ...state.snapshot.policy, ...validated.changes }
  };
  if (pending && rescheduleId && !Object.keys(validated.changes).length) {
    nextSnapshot.policy = { ...nextBase.policy };
  }
  if (canonicalPolicyJson(nextSnapshot) === canonicalPolicyJson(state.snapshot)) {
    return error("NO_POLICY_CHANGE", "Schedule tidak mengubah policy aktif.", 400);
  }
  const sensitive = ["price_monthly", "price_annual", "trial_days", "trial_enabled"]
    .some(key => nextSnapshot.policy[key as keyof PolicyValues] !== state.snapshot!.policy[key as keyof PolicyValues]);
  if (sensitive && !await passwordAndTotp(env, body, Date.parse(now))) {
    return error("UNAUTHORIZED", "TOTP ulang wajib untuk schedule perubahan sensitif.", 401);
  }

  const maxRow = await env.DB.prepare(
    "SELECT COALESCE(MAX(revision_number),0) AS max_revision FROM policy_revisions WHERE domain='LICENSING' AND scope_key='GLOBAL'"
  ).first<{ max_revision: number }>();
  const nextNumber = Number(maxRow?.max_revision ?? state.active.revision_number) + 1;
  const nextId = base64Url(randomBytes(18));
  const eventId = base64Url(randomBytes(18));
  const auditId = base64Url(randomBytes(18));
  const snapshotJson = canonicalPolicyJson(nextSnapshot);
  const snapshotSha = await sha256(snapshotJson);
  const identity = await requestAuditIdentity(request);
  const action = pending ? "POLICY_SCHEDULE_RESCHEDULED" : "POLICY_SCHEDULE_CREATED";
  const alertPayload = {
    action,
    revision_id: nextId,
    revision_number: nextNumber,
    effective_at_utc: effectiveAt,
    rescheduled_from_revision_id: pending?.id ?? null,
    snapshot_sha256: snapshotSha,
    actor: session.id,
    reason: body.reason.trim(),
    occurred_at_utc: now
  };
  const configMatchValues = policyConfigMatchValues(loaded.config);
  const statements: Statement[] = [
    env.DB.prepare(
      "INSERT INTO policy_revisions(id,domain,scope_key,revision_number,schema_version,snapshot_json,snapshot_sha256," +
      "previous_revision_id,actor_type,actor_id,reason,created_at,effective_at) " +
      "SELECT ?,'LICENSING','GLOBAL',?,1,?,?,?,'ADMIN',?,?,?,? WHERE EXISTS(" +
      "SELECT 1 FROM policy_active_revisions WHERE domain='LICENSING' AND scope_key='GLOBAL' AND revision_id=? AND revision_number=?) " +
      "AND EXISTS(SELECT 1 FROM licence_config WHERE id=1 AND " + POLICY_CONFIG_MATCH_SQL + ")"
    ).bind(nextId, nextNumber, snapshotJson, snapshotSha, state.active.revision_id, session.id,
      body.reason.trim(), now, effectiveAt, state.active.revision_id, state.active.revision_number, ...configMatchValues)
  ];
  if (pending) {
    const cancelPayload = canonicalPolicyJson({
      action: "RESCHEDULED",
      replacement_revision_id: nextId,
      replacement_effective_at_utc: effectiveAt,
      occurred_at_utc: now
    });
    statements.push(env.DB.prepare(
      "INSERT INTO policy_revision_events(id,revision_id,sequence_number,event_type,actor_type,actor_id,reason,event_payload_json,created_at) " +
      "SELECT ?,?,2,'SUPERSEDED','ADMIN',?,?,?,? WHERE EXISTS(SELECT 1 FROM policy_revisions WHERE id=?) " +
      "AND EXISTS(SELECT 1 FROM policy_active_revisions WHERE revision_id=? AND revision_number=?) " +
      "AND NOT EXISTS(SELECT 1 FROM policy_revision_events WHERE revision_id=? AND event_type IN ('ACTIVATED','SUPERSEDED','REJECTED'))"
    ).bind(base64Url(randomBytes(18)), pending.id, session.id,
      "Schedule superseded by a new effective time", cancelPayload, now, nextId,
      state.active.revision_id, state.active.revision_number, pending.id));
  }
  const schedulePayload = canonicalPolicyJson({
    effective_at_utc: effectiveAt,
    rescheduled_from_revision_id: pending?.id ?? null
  });
  statements.push(
    env.DB.prepare(
      "INSERT INTO policy_revision_events(id,revision_id,sequence_number,event_type,actor_type,actor_id,reason," +
      "event_payload_json,idempotency_key,request_sha256,created_at) " +
      "SELECT ?,?,1,'SCHEDULED','ADMIN',?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM policy_revisions WHERE id=?) " +
      "AND EXISTS(SELECT 1 FROM policy_active_revisions WHERE revision_id=? AND revision_number=?)"
    ).bind(eventId, nextId, session.id, body.reason.trim(), schedulePayload,
      body.idempotency_key, requestSha, now, nextId, state.active.revision_id, state.active.revision_number),
    env.DB.prepare(
      "INSERT INTO audit_log(id,actor_type,actor_id,action,target_type,target_id,old_value_json,new_value_json," +
      "ip_mask,user_agent_hash,alert_payload_json,alert_status,created_at) " +
      "SELECT ?,'ADMIN',?,?, 'POLICY_REVISION',?,?,?,?,?,?,'PENDING',? " +
      "WHERE EXISTS(SELECT 1 FROM policy_revision_events WHERE id=?)"
    ).bind(auditId, session.id, action, nextId, canonicalPolicyJson(state.snapshot),
      snapshotJson, identity.ipMask, identity.userAgentHash, JSON.stringify(alertPayload), now, eventId)
  );
  try {
    await env.DB.batch(statements);
  } catch {
    const raced = await env.DB.prepare(
      "SELECT revision_id,request_sha256 FROM policy_revision_events WHERE idempotency_key=?"
    ).bind(body.idempotency_key).first<{ revision_id: string; request_sha256: string }>();
    if (raced?.request_sha256 === requestSha) {
      const prior = await readPolicyRevision(env, raced.revision_id);
      if (prior) return json({
        revision_id: prior.revision.id,
        revision_number: prior.revision.revision_number,
        effective_at: prior.revision.effective_at,
        snapshot_sha256: prior.revision.snapshot_sha256,
        replayed: true
      });
    }
    if (raced) return error("IDEMPOTENCY_CONFLICT", "Idempotency key telah dipakai untuk schedule berbeda.", 409);
    return error("POLICY_SCHEDULE_CONFLICT", "Schedule berubah bersamaan atau transaksi ditolak; tidak ada perubahan parsial.", 409);
  }
  const created = await env.DB.prepare(
    "SELECT revision_id FROM policy_revision_events WHERE idempotency_key=?"
  ).bind(body.idempotency_key).first<{ revision_id: string }>();
  if (!created || created.revision_id !== nextId) return error("POLICY_SCHEDULE_CONFLICT", "Schedule tidak dapat dikomit karena revision berubah.", 409);
  return json({
    revision_id: nextId,
    revision_number: nextNumber,
    effective_at: effectiveAt,
    snapshot_sha256: snapshotSha,
    rescheduled_from_revision_id: pending?.id ?? null,
    replayed: false,
    alert_status: "PENDING"
  });
}

async function policyCancelSchedule(
  request: Request,
  env: AdminEnvironment,
  session: AdminSession,
  now: string
): Promise<Response> {
  const body = await requestJson(request);
  const cancelRequired = ["schedule_revision_id", "expected_revision", "idempotency_key", "reason"];
  const cancelAllowed = [...cancelRequired, "totp"];
  if (Object.keys(body).some(key => !cancelAllowed.includes(key)) ||
      cancelRequired.some(key => !Object.hasOwn(body, key)) ||
      typeof body.schedule_revision_id !== "string" ||
      !Number.isSafeInteger(body.expected_revision) || Number(body.expected_revision) < 1 ||
      typeof body.idempotency_key !== "string" || !/^[A-Za-z0-9._:-]{16,200}$/.test(body.idempotency_key) ||
      typeof body.reason !== "string" || body.reason.trim().length < 8 || body.reason.length > 500) {
    return error("INVALID_FORMAT", "Data pembatalan schedule tidak valid.", 400);
  }
  if (!env.OWNER_ALERT_EMAIL || !env.RESEND_API_KEY || !env.RESEND_FROM_ADDRESS) {
    return error("OWNER_ALERT_UNAVAILABLE", "Alert owner belum siap; pembatalan tidak disimpan.", 503);
  }
  if (!await policySchemaReady(env)) return error("POLICY_SCHEMA_UNAVAILABLE", "Skema kebijakan belum diaktifkan.", 503);
  const requestSha = await sha256(canonicalPolicyJson({
    schedule_revision_id: body.schedule_revision_id,
    expected_revision: body.expected_revision,
    reason: body.reason.trim()
  }));
  const existing = await env.DB.prepare(
    "SELECT revision_id,request_sha256 FROM policy_revision_events WHERE idempotency_key=?"
  ).bind(body.idempotency_key).first<{ revision_id: string; request_sha256: string }>();
  if (existing) {
    if (existing.request_sha256 !== requestSha) return error("IDEMPOTENCY_CONFLICT", "Idempotency key telah dipakai untuk pembatalan berbeda.", 409);
    return json({ revision_id: existing.revision_id, cancelled: true, replayed: true });
  }
  const state = await readPolicyActive(env);
  if (!state.active || state.active.revision_number !== Number(body.expected_revision)) {
    return error("REVISION_CONFLICT", "Revision aktif berubah; muat ulang sebelum membatalkan schedule.", 409);
  }
  const scheduled = await readPolicyRevision(env, body.schedule_revision_id);
  if (!scheduled || scheduled.revision.previous_revision_id !== state.active.revision_id || !scheduled.revision.effective_at) {
    return error("POLICY_SCHEDULE_NOT_FOUND", "Schedule tidak ditemukan untuk revision aktif ini.", 404);
  }
  const status = await env.DB.prepare(
    "SELECT event_type FROM policy_revision_events WHERE revision_id=? ORDER BY sequence_number DESC LIMIT 1"
  ).bind(body.schedule_revision_id).first<{ event_type: string }>();
  if (status?.event_type !== "SCHEDULED") return error("POLICY_SCHEDULE_TERMINAL", "Schedule sudah diaktifkan, dibatalkan atau ditolak.", 409);
  const sensitive = ["price_monthly", "price_annual", "trial_days", "trial_enabled"]
    .some(key => scheduled.snapshot.policy[key as keyof PolicyValues] !== state.snapshot?.policy[key as keyof PolicyValues]);
  if (sensitive && !await passwordAndTotp(env, body, Date.parse(now))) {
    return error("UNAUTHORIZED", "TOTP ulang wajib untuk membatalkan schedule perubahan sensitif.", 401);
  }
  const eventId = base64Url(randomBytes(18));
  const auditId = base64Url(randomBytes(18));
  const identity = await requestAuditIdentity(request);
  const payload = canonicalPolicyJson({ action: "CANCELLED", cancelled_at_utc: now });
  const alertPayload = {
    action: "POLICY_SCHEDULE_CANCELLED",
    revision_id: body.schedule_revision_id,
    revision_number: scheduled.revision.revision_number,
    actor: session.id,
    reason: body.reason.trim(),
    occurred_at_utc: now
  };
  try {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO policy_revision_events(id,revision_id,sequence_number,event_type,actor_type,actor_id,reason," +
        "event_payload_json,idempotency_key,request_sha256,created_at) " +
        "SELECT ?,?,2,'SUPERSEDED','ADMIN',?,?,?, ?,?,? WHERE EXISTS(" +
        "SELECT 1 FROM policy_active_revisions WHERE revision_id=? AND revision_number=?) " +
        "AND NOT EXISTS(SELECT 1 FROM policy_revision_events WHERE revision_id=? AND event_type IN ('ACTIVATED','SUPERSEDED','REJECTED'))"
      ).bind(eventId, body.schedule_revision_id, session.id, body.reason.trim(), payload,
        body.idempotency_key, requestSha, now, state.active.revision_id, state.active.revision_number, body.schedule_revision_id),
      env.DB.prepare(
        "INSERT INTO audit_log(id,actor_type,actor_id,action,target_type,target_id,new_value_json,ip_mask,user_agent_hash," +
        "alert_payload_json,alert_status,created_at) SELECT ?,'ADMIN',?,'POLICY_SCHEDULE_CANCELLED','POLICY_REVISION',?,?,?,?,?,'PENDING',? " +
        "WHERE EXISTS(SELECT 1 FROM policy_revision_events WHERE id=?)"
      ).bind(auditId, session.id, body.schedule_revision_id, payload,
        identity.ipMask, identity.userAgentHash, JSON.stringify(alertPayload), now, eventId)
    ]);
  } catch {
    const latest = await env.DB.prepare(
      "SELECT event_type FROM policy_revision_events WHERE revision_id=? ORDER BY sequence_number DESC LIMIT 1"
    ).bind(body.schedule_revision_id).first<{ event_type: string }>();
    if (latest?.event_type === "ACTIVATED") return error("POLICY_SCHEDULE_ALREADY_ACTIVATED", "Schedule sudah aktif dan tidak dapat dibatalkan.", 409);
    return error("POLICY_SCHEDULE_TERMINAL", "Schedule berubah bersamaan; muat ulang status.", 409);
  }
  return json({ revision_id: body.schedule_revision_id, cancelled: true, replayed: false, alert_status: "PENDING" });
}

async function policyFeatureFlags(): Promise<Response> {
  return json({ registry: listFeatureFlags(), unknown_flags_fail_closed: true, scope: "GLOBAL" });
}

export async function activateDuePolicyRevisions(
  env: AdminEnvironment,
  now = new Date().toISOString()
): Promise<{ due: number; activated: number; rejected: number; skipped: number }> {
  if (!await policySchemaReady(env)) return { due: 0, activated: 0, rejected: 0, skipped: 0 };
  const dueRows = await env.DB.prepare(
    "SELECT r.id,r.revision_number,r.snapshot_json,r.snapshot_sha256,r.previous_revision_id,r.effective_at " +
    "FROM policy_revisions r WHERE r.effective_at IS NOT NULL AND r.effective_at<=? " +
    "AND EXISTS(SELECT 1 FROM policy_revision_events e WHERE e.revision_id=r.id AND e.event_type='SCHEDULED') " +
    "AND NOT EXISTS(SELECT 1 FROM policy_revision_events t WHERE t.revision_id=r.id " +
    "AND t.event_type IN ('ACTIVATED','SUPERSEDED','REJECTED')) " +
    "ORDER BY r.effective_at ASC,r.revision_number ASC LIMIT 50"
  ).bind(now).all<PolicyRevisionRow>();
  let activated = 0, rejected = 0, skipped = 0;
  for (const row of dueRows.results) {
    const state = await readPolicyActive(env);
    if (!state.active || !state.snapshot || state.active.revision_id !== row.previous_revision_id) {
      const eventId = base64Url(randomBytes(18));
      const auditId = base64Url(randomBytes(18));
      const requestSha = await sha256(canonicalPolicyJson({ revision_id: row.id, outcome: "REJECTED", now }));
      const payload = canonicalPolicyJson({ outcome: "ACTIVE_REVISION_CONFLICT", active_revision_id: state.active?.revision_id ?? null, checked_at_utc: now });
      const alertPayload = JSON.stringify({ action: "POLICY_SCHEDULE_REJECTED", revision_id: row.id, reason: "ACTIVE_REVISION_CONFLICT", occurred_at_utc: now });
      try {
        await env.DB.batch([
          env.DB.prepare(
            "INSERT INTO policy_revision_events(id,revision_id,sequence_number,event_type,actor_type,actor_id,reason," +
            "event_payload_json,idempotency_key,request_sha256,created_at) " +
            "SELECT ?,?,2,'REJECTED','SYSTEM','policy-scheduler','Active revision changed before scheduled activation',?,?,?,? " +
            "WHERE NOT EXISTS(SELECT 1 FROM policy_revision_events WHERE revision_id=? AND event_type IN ('ACTIVATED','SUPERSEDED','REJECTED'))"
          ).bind(eventId, row.id, payload, "policy-reject:" + row.id, requestSha, now, row.id),
          env.DB.prepare(
            "INSERT INTO audit_log(id,actor_type,actor_id,action,target_type,target_id,new_value_json,alert_payload_json,alert_status,created_at) " +
            "SELECT ?,'SYSTEM','policy-scheduler','POLICY_SCHEDULE_REJECTED','POLICY_REVISION',?,?,?,'PENDING',? " +
            "WHERE EXISTS(SELECT 1 FROM policy_revision_events WHERE id=?)"
          ).bind(auditId, row.id, payload, alertPayload, now, eventId)
        ]);
        rejected++;
      } catch { skipped++; }
      continue;
    }
    const loaded = await loadLicenseConfig(env, Date.parse(now), true);
    const scheduled = await readPolicyRevision(env, row.id);
    if (!loaded.valid || !scheduled ||
        canonicalPolicyJson(state.snapshot.policy) !== canonicalPolicyJson(policyValuesFromConfig(loaded.config))) {
      const eventId = base64Url(randomBytes(18));
      const auditId = base64Url(randomBytes(18));
      const requestSha = await sha256(canonicalPolicyJson({ revision_id: row.id, outcome: "REJECTED", reason: "COMPATIBILITY_DRIFT" }));
      const payload = canonicalPolicyJson({ outcome: "COMPATIBILITY_DRIFT", checked_at_utc: now });
      const alertPayload = JSON.stringify({ action: "POLICY_SCHEDULE_REJECTED", revision_id: row.id, reason: "COMPATIBILITY_DRIFT", occurred_at_utc: now });
      try {
        await env.DB.batch([
          env.DB.prepare(
            "INSERT INTO policy_revision_events(id,revision_id,sequence_number,event_type,actor_type,actor_id,reason," +
            "event_payload_json,idempotency_key,request_sha256,created_at) " +
            "SELECT ?,?,2,'REJECTED','SYSTEM','policy-scheduler','Compatibility configuration drift before scheduled activation',?,?,?,? " +
            "WHERE NOT EXISTS(SELECT 1 FROM policy_revision_events WHERE revision_id=? AND event_type IN ('ACTIVATED','SUPERSEDED','REJECTED'))"
          ).bind(eventId, row.id, payload, "policy-reject:" + row.id, requestSha, now, row.id),
          env.DB.prepare(
            "INSERT INTO audit_log(id,actor_type,actor_id,action,target_type,target_id,new_value_json,alert_payload_json,alert_status,created_at) " +
            "SELECT ?,'SYSTEM','policy-scheduler','POLICY_SCHEDULE_REJECTED','POLICY_REVISION',?,?,?,'PENDING',? " +
            "WHERE EXISTS(SELECT 1 FROM policy_revision_events WHERE id=?)"
          ).bind(auditId, row.id, payload, alertPayload, now, eventId)
        ]);
        rejected++;
      } catch { skipped++; }
      continue;
    }
    const identity = { ipMask: null, userAgentHash: null };
    const eventId = base64Url(randomBytes(18));
    const auditId = base64Url(randomBytes(18));
    const requestSha = await sha256(canonicalPolicyJson({ revision_id: row.id, effective_at: row.effective_at }));
    const activationKey = "policy-activate:" + row.id;
    const p = scheduled.snapshot.policy;
    const old = state.snapshot;
    const configMatchValues = policyConfigMatchValues(loaded.config);
    const alertPayload = {
      action: "POLICY_SCHEDULE_ACTIVATED",
      revision_id: row.id,
      revision_number: row.revision_number,
      effective_at_utc: row.effective_at,
      activated_at_utc: now,
      snapshot_sha256: row.snapshot_sha256
    };
    try {
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE licence_config SET trial_days=?,monthly_days=?,annual_days=?,grace_days=?," +
          "reminder_paid_days=?,reminder_trial_days=?,price_monthly=?,price_annual=?,hwid_reset_cooldown_days=?," +
          "verification_expiry_minutes=?,trial_enabled=?,updated_at=?,updated_by='policy-scheduler' " +
          "WHERE id=1 AND EXISTS(SELECT 1 FROM policy_active_revisions WHERE revision_id=? AND revision_number=?) " +
          "AND EXISTS(SELECT 1 FROM policy_revision_events WHERE revision_id=? AND event_type='SCHEDULED') " +
          "AND " + POLICY_CONFIG_MATCH_SQL
        ).bind(p.trial_days, p.monthly_days, p.annual_days, p.grace_days,
          JSON.stringify(p.reminder_paid_days), JSON.stringify(p.reminder_trial_days),
          p.price_monthly, p.price_annual, p.hwid_reset_cooldown_days,
          p.verification_expiry_minutes, p.trial_enabled ? 1 : 0, now,
          state.active.revision_id, state.active.revision_number, row.id, ...configMatchValues),
        env.DB.prepare(
          "UPDATE policy_active_revisions SET revision_id=?,revision_number=?,activated_at=?,updated_at=? " +
          "WHERE domain='LICENSING' AND scope_key='GLOBAL' AND revision_id=? AND revision_number=? " +
          "AND EXISTS(SELECT 1 FROM licence_config WHERE id=1 AND trial_days=? AND monthly_days=? AND annual_days=? AND grace_days=? " +
          "AND reminder_paid_days=? AND reminder_trial_days=? AND price_monthly=? AND price_annual=? AND hwid_reset_cooldown_days=? " +
          "AND verification_expiry_minutes=? AND trial_enabled=? AND updated_at=? AND updated_by='policy-scheduler')"
        ).bind(row.id, row.revision_number, now, now, state.active.revision_id, state.active.revision_number,
          p.trial_days, p.monthly_days, p.annual_days, p.grace_days,
          JSON.stringify(p.reminder_paid_days), JSON.stringify(p.reminder_trial_days),
          p.price_monthly, p.price_annual, p.hwid_reset_cooldown_days,
          p.verification_expiry_minutes, p.trial_enabled ? 1 : 0, now),
        env.DB.prepare(
          "INSERT INTO policy_revision_events(id,revision_id,sequence_number,event_type,actor_type,actor_id,reason," +
          "event_payload_json,idempotency_key,request_sha256,created_at) " +
          "SELECT ?,?,2,'ACTIVATED','SYSTEM','policy-scheduler','Scheduled policy activated by server cron',?,?,?,? " +
          "WHERE EXISTS(SELECT 1 FROM policy_active_revisions WHERE revision_id=? AND revision_number=?) " +
          "AND NOT EXISTS(SELECT 1 FROM policy_revision_events WHERE idempotency_key=?)"
        ).bind(eventId, row.id,
          canonicalPolicyJson({ effective_at_utc: row.effective_at, activated_at_utc: now, late_by_ms: Math.max(0, Date.parse(now) - Date.parse(row.effective_at!)) }),
          activationKey, requestSha, now, row.id, row.revision_number, activationKey),
        env.DB.prepare(
          "INSERT INTO audit_log(id,actor_type,actor_id,action,target_type,target_id,old_value_json,new_value_json," +
          "ip_mask,user_agent_hash,alert_payload_json,alert_status,created_at) " +
          "SELECT ?,'SYSTEM','policy-scheduler','POLICY_SCHEDULE_ACTIVATED','POLICY_REVISION',?,?,?,?,?,?,'PENDING',? " +
          "WHERE EXISTS(SELECT 1 FROM policy_revision_events WHERE id=?)"
        ).bind(auditId, row.id, canonicalPolicyJson(old), row.snapshot_json,
          identity.ipMask, identity.userAgentHash, JSON.stringify(alertPayload), now, eventId)
      ]);
      const active = await env.DB.prepare(
        "SELECT revision_id FROM policy_active_revisions WHERE domain='LICENSING' AND scope_key='GLOBAL'"
      ).first<{ revision_id: string }>();
      const activationEvent = await env.DB.prepare(
        "SELECT id FROM policy_revision_events WHERE idempotency_key=?"
      ).bind(activationKey).first<{ id: string }>();
      if (active?.revision_id === row.id && activationEvent?.id === eventId) {
        invalidateLicenseConfigCache(env.DB);
        activated++;
      } else {
        skipped++;
      }
    } catch {
      const terminal = await env.DB.prepare(
        "SELECT event_type FROM policy_revision_events WHERE revision_id=? ORDER BY sequence_number DESC LIMIT 1"
      ).bind(row.id).first<{ event_type: string }>();
      if (terminal?.event_type === "ACTIVATED") skipped++;
      else skipped++;
    }
  }
  return { due: dueRows.results.length, activated, rejected, skipped };
}

export async function handleAdminRoute(
  request: Request,
  env: AdminEnvironment,
  path: string,
  method: string,
  fetcher: typeof fetch = fetch
): Promise<Response | null> {
  if (!path.startsWith("/api/admin/")) return null;
  const now = new Date().toISOString();
  try {
    if (method === "POST" && path === "/api/admin/enroll/start") return await enrollStart(request,env,now);
    if (method === "POST" && path === "/api/admin/enroll/confirm") return await enrollConfirm(request,env,now);
    if (method === "POST" && path === "/api/admin/login") return await adminLogin(request,env,now);
    if (method === "POST" && path === "/api/admin/recovery/request") return await adminRecoveryRequest(request,env,now,fetcher);
    if (method === "POST" && path === "/api/admin/recovery/start") return await adminRecoveryStart(request,env,now);
    if (method === "POST" && path === "/api/admin/recovery/confirm") return await adminRecoveryConfirm(request,env,now);

    const write = method === "POST" || method === "PUT";
    const session = await requireSession(request,env,write,now);
    if (!session) return error("UNAUTHORIZED","Sesi admin tidak valid atau telah berakhir.",401);

    if (method === "POST" && path === "/api/admin/logout") {
      await env.DB.prepare("UPDATE admin_sessions SET revoked_at=? WHERE id=? AND revoked_at IS NULL")
        .bind(now,session.id).run();
      await audit(env,request,"ADMIN_LOGOUT","ADMIN","1",null,{revoked:true});
      return new Response(JSON.stringify({ok:true,data:{logged_out:true}}),{
        status:200,headers:{
          "Content-Type":"application/json; charset=utf-8",
          "Cache-Control":"no-store, max-age=0",
          "Set-Cookie":clearedAdminCookie(),
          "X-Content-Type-Options":"nosniff",
          "Referrer-Policy":"no-referrer"
        }
      });
    }
    if (method === "GET" && path === "/api/admin/policies") return await policyCurrent(env);
    if (method === "GET" && path === "/api/admin/policies/history") return await policyHistory(request,env);
    if (method === "POST" && path === "/api/admin/policies/validate") return await policyValidate(request,env);
    if (method === "POST" && path === "/api/admin/policies/preview") return await policyPreview(request,env);
    if (method === "POST" && path === "/api/admin/policies/apply") return await policyApply(request,env,session,now);
    if (method === "POST" && path === "/api/admin/policies/schedule") return await policySchedule(request,env,session,now);
    if (method === "POST" && path === "/api/admin/policies/schedule/cancel") return await policyCancelSchedule(request,env,session,now);
    if (method === "GET" && path === "/api/admin/policies/feature-flags") return await policyFeatureFlags();
    if (method === "GET" && path === "/api/admin/licenses") return await readAdminLicenses(request,env);
    if (method === "GET" && path === "/api/admin/audit") return await readAdminAudit(request,env);
    if (method === "GET" && path === "/api/admin/monitoring") return await readMonitoring(env);
    if (method === "GET" && path === "/api/admin/config") {
      const loaded = await loadLicenseConfig(env);
      if (!loaded.valid) return error("INVALID_CONFIG","Konfigurasi D1 tidak valid.",400);
      return json(adminLicenseConfig(loaded.config));
    }
    if (method === "PUT" && path === "/api/admin/config") return await adminConfigPut(request,env,session,now);
    if (method === "POST" && path === "/api/admin/resend") return await adminResend(request,env,session,now);
    if (method === "POST" && path === "/api/admin/hwid-reset") return await adminHwidReset(request,env,session,now);
    if (method === "POST" && path === "/api/admin/clock-recovery") return await adminClockRecovery(request,env,session,now);
    return null;
  } catch (caught) {
    const code = caught instanceof Error ? caught.message : "INTERNAL_ERROR";
    const invalid = ["CONTENT_TYPE","BODY_TOO_LARGE","INVALID_JSON","INVALID_REQUEST","INVALID_FORMAT","INVALID_CONFIG","INVALID_EMAIL","INVALID_HWID","EMAIL_EAI_UNSUPPORTED"].includes(code);
    const unavailable = [
      "ADMIN_ENROLLMENT_UNAVAILABLE","RECOVERY_UNAVAILABLE","INVALID_ENCRYPTION_KEY",
      "INVALID_VERIFICATION_PEPPER","POLICY_SCHEMA_UNAVAILABLE","POLICY_STATE_INCONSISTENT",
      "POLICY_SNAPSHOT_INVALID"
    ].includes(code);
    return error(invalid ? code : unavailable ? code : "INTERNAL_ERROR",
      invalid ? "Data permintaan tidak valid." : unavailable ? "Fitur admin belum dikonfigurasi." : "Terjadi kesalahan layanan admin.",
      invalid ? 400 : unavailable ? 503 : 500);
  }
}
