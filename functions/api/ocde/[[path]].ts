import { canAccessMerchantAction, hasSingleTenantMembership } from "./authorization.mjs";
import { LicenceIssuanceError, issueLicence, reissueActivationChallenge, revokeLicence } from "./licence-issuance.mjs";
import { CloudflareEs256DeviceCredentialSigner } from "./credential-profile.ts";
import {
  DEVICE_CREDENTIAL_TTL_SECONDS,
  REVOCATION_REASON_CODES,
  canReturnIdempotentCredentialRetry,
  createRevocationStatementClaims,
  createTrustSnapshotClaims,
  effectiveDeviceStatus,
  isCredentialRenewalDue,
  publicKeyFingerprintSha256Hex,
  signEs256Jws
} from "./credential-lifecycle.mjs";

interface D1Result<T = unknown> {
  success: boolean;
  results?: T[];
  meta?: { changes?: number };
}
interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}
interface D1Database {
  prepare(query: string): D1Statement;
  batch<T = unknown>(statements: D1Statement[]): Promise<D1Result<T>[]>;
}
interface Env {
  DB?: D1Database;
  OCDE_BOOTSTRAP_SECRET?: string;
  OCDE_ISSUER_PRIVATE_JWK_JSON?: string;
  OCDE_ISSUER_PUBLIC_JWK_JSON?: string;
  OCDE_ISSUER_KEY_ID?: string;
}
interface AdminSession {
  id: string;
  email: string;
  role: "PLATFORM_ADMIN" | "OWNER";
}
interface DeviceRow {
  id: string;
  merchant_id: string;
  store_id: string;
  installation_id: string | null;
  device_role: "INVENTORY_AUTHORITY" | "POS_REPLICA";
  status: string;
  public_key_spki_b64: string;
  public_key_fingerprint_sha256: string;
  authority_epoch: number;
  suspended_at_epoch_ms?: number | null;
  credential_serial?: string | null;
  credential_version?: number;
  credential_jws?: string | null;
  credential_key_id?: string | null;
  credential_challenge_id?: string | null;
  credential_expires_at_epoch_seconds?: number | null;
  revocation_reason_code?: string | null;
  revocation_version?: number | null;
  revocation_effective_at_epoch_ms?: number | null;
  revoked_at_epoch_ms?: number | null;
}
const encoder = new TextEncoder();
const SESSION_SECONDS = 12 * 60 * 60;
const INVITE_SECONDS = 10 * 60;
const CHALLENGE_SECONDS = 2 * 60;
const MAX_BODY_BYTES = 32 * 1024;
const PASSWORD_ITERATIONS = 310_000;

function json(data: unknown, status = 200, extra?: HeadersInit): Response {
  const headers = new Headers(extra);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store, max-age=0");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("Vary", "Cookie, Origin");
  return new Response(JSON.stringify(data), { status, headers });
}
function fail(message: string, status = 400): Response {
  return json({ ok: false, error: message }, status);
}
function base64Url(bytes: Uint8Array): string {
  let raw = "";
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return btoa(raw).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function fromBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length > 8192) throw new Error("Encoding tidak valid.");
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  const raw = atob(padded);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}
async function sha256(value: string | Uint8Array): Promise<Uint8Array> {
  const bytes = typeof value === "string" ? encoder.encode(value) : value;
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}
async function sha256Url(value: string | Uint8Array): Promise<string> {
  return base64Url(await sha256(value));
}
function randomToken(byteCount = 32): string {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  return base64Url(bytes);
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
function getCookie(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie") ?? "";
  for (const entry of header.split(";")) {
    const separator = entry.indexOf("=");
    if (separator < 0) continue;
    if (entry.slice(0, separator).trim() === name) return decodeURIComponent(entry.slice(separator + 1).trim());
  }
  return null;
}
function database(env: Env): D1Database {
  if (!env.DB) throw new Error("OCDE control-plane database belum dikonfigurasi.");
  return env.DB;
}
async function readBody(request: Request): Promise<Record<string, unknown>> {
  const length = Number(request.headers.get("Content-Length") ?? "0");
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) throw new Error("Permintaan terlalu besar.");
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > MAX_BODY_BYTES) throw new Error("Permintaan terlalu besar.");
  const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Format JSON tidak valid.");
  return parsed as Record<string, unknown>;
}
function stringField(body: Record<string, unknown>, key: string, min = 1, max = 256): string {
  const value = body[key];
  if (typeof value !== "string" || value.trim().length < min || value.length > max) {
    throw new Error(`Kolom ${key} tidak valid.`);
  }
  return value.trim();
}
function validOpaqueId(value: string): boolean {
  return /^[A-Za-z0-9_-]{8,128}$/.test(value);
}
async function derivePassword(password: string, salt: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: PASSWORD_ITERATIONS, hash: "SHA-256" },
    key,
    256
  ));
}
async function createPasswordHash(password: string): Promise<{ hash: string; salt: string }> {
  if (password.length < 14 || password.length > 256) {
    throw new Error("Kata sandi harus 14–256 karakter.");
  }
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  return { hash: base64Url(await derivePassword(password, salt)), salt: base64Url(salt) };
}
async function verifyPassword(password: string, saltText: string, expectedHash: string): Promise<boolean> {
  try {
    const actual = base64Url(await derivePassword(password, fromBase64Url(saltText)));
    return constantTimeEqual(actual, expectedHash);
  } catch {
    return false;
  }
}
function cookieHeader(name: string, value: string, maxAge: number, httpOnly: boolean): string {
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; Secure; SameSite=Strict${httpOnly ? "; HttpOnly" : ""}`;
}
function clearCookies(headers: Headers): void {
  headers.append("Set-Cookie", cookieHeader("__Host-ocde_session", "", 0, true));
  headers.append("Set-Cookie", cookieHeader("ocde_csrf", "", 0, false));
}
function hasSameOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  return origin !== null && origin === new URL(request.url).origin;
}

async function getAdminSession(request: Request, env: Env, needsCsrf: boolean): Promise<AdminSession | null> {
  const rawSession = getCookie(request, "__Host-ocde_session");
  if (!rawSession) return null;
  const db = database(env);
  const tokenHash = await sha256Url(rawSession);
  const row = await db.prepare(`
    SELECT s.csrf_token_hash, s.expires_at_epoch_ms, s.revoked_at_epoch_ms,
           u.id, u.email, u.role, u.status
    FROM ocde_admin_sessions AS s
    JOIN ocde_admin_users AS u ON u.id = s.admin_user_id
    WHERE s.session_hash = ?
    LIMIT 1
  `).bind(tokenHash).first<{
    csrf_token_hash: string; expires_at_epoch_ms: number; revoked_at_epoch_ms: number | null;
    id: string; email: string; role: AdminSession["role"]; status: string;
  }>();
  if (!row || row.status !== "ACTIVE" || row.revoked_at_epoch_ms !== null ||
      row.expires_at_epoch_ms <= Date.now()) return null;
  if (needsCsrf) {
    if (!hasSameOrigin(request)) return null;
    const cookieCsrf = getCookie(request, "ocde_csrf");
    const headerCsrf = request.headers.get("X-OCDE-CSRF");
    if (!cookieCsrf || !headerCsrf || !constantTimeEqual(cookieCsrf, headerCsrf)) return null;
    if (!constantTimeEqual(await sha256Url(headerCsrf), row.csrf_token_hash)) return null;
  }
  return { id: row.id, email: row.email, role: row.role };
}
async function requireMerchantAccess(
  request: Request,
  env: Env,
  merchantId: string,
  action: "READ_STATUS" | "VIEW_AUDIT" | "OWNER_ADMIN" | "READ_INVENTORY" | "READ_TRANSACTIONS",
  needsCsrf = true
): Promise<AdminSession | null> {
  const session = await getAdminSession(request, env, needsCsrf);
  if (!session) return null;

  let membershipRole: string | null = null;
  if (session.role !== "PLATFORM_ADMIN") {
    const membership = await database(env).prepare(`
      SELECT role,
             (SELECT COUNT(*) FROM ocde_owner_memberships AS tenant_scope
              WHERE tenant_scope.admin_user_id = ?) AS tenant_membership_count
      FROM ocde_owner_memberships
      WHERE admin_user_id = ? AND merchant_id = ?
      LIMIT 1
    `).bind(session.id, session.id, merchantId).first<{
      role: string;
      tenant_membership_count: number;
    }>();
    if (!membership ||
        !hasSingleTenantMembership(Number(membership.tenant_membership_count))) {
      return null;
    }
    membershipRole = membership.role;
  }

  return canAccessMerchantAction(session.role, membershipRole, action) ? session : null;
}

async function requireOwner(
  request: Request,
  env: Env,
  merchantId: string,
  needsCsrf = true
): Promise<AdminSession | null> {
  return requireMerchantAccess(request, env, merchantId, "OWNER_ADMIN", needsCsrf);
}
type AuditMetadata = {
  actorType?: "ADMIN" | "DEVICE" | "SYSTEM";
  actorDeviceId?: string | null;
  reasonCode?: string | null;
  credentialSerial?: string | null;
  authorityEpoch?: number | null;
  revocationVersion?: number | null;
  credentialAuthorityEpoch?: number | null;
  deviceKeySha256?: string | null;
  installationId?: string | null;
  effectiveAtEpochMillis?: number | null;
};

async function audit(
  db: D1Database,
  actorId: string | null,
  merchantId: string | null,
  storeId: string | null,
  deviceId: string | null,
  action: string,
  outcome: "SUCCESS" | "DENIED" | "FAILURE",
  metadata: AuditMetadata = {}
): Promise<string> {
  const eventId = crypto.randomUUID();
  const createdAt = Date.now();
  await db.prepare(`
    INSERT INTO ocde_admin_audit_events
      (id, actor_admin_id, merchant_id, store_id, subject_device_id, action, outcome,
       correlation_id, details_json, created_at_epoch_ms, actor_type, actor_device_id,
       reason_code, credential_serial, authority_epoch)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    eventId, actorId, merchantId, storeId, deviceId, action, outcome,
    crypto.randomUUID(), JSON.stringify(metadata), createdAt, metadata.actorType ?? "ADMIN",
    metadata.actorDeviceId ?? null, metadata.reasonCode ?? null,
    metadata.credentialSerial ?? null, metadata.authorityEpoch ?? null
  ).run();
  return eventId;
}
function derEcdsaToRaw(signature: Uint8Array): Uint8Array {
  // Android JCA emits ASN.1 DER; WebCrypto ECDSA verification expects fixed-width r||s.
  if (signature.length < 8 || signature[0] !== 0x30) throw new Error("Tanda tangan perangkat tidak valid.");
  let offset = 2;
  if (signature[1] & 0x80) throw new Error("Panjang tanda tangan DER tidak didukung.");
  if (signature[offset++] !== 0x02) throw new Error("Format tanda tangan DER tidak valid.");
  const rLength = signature[offset++];
  const r = signature.slice(offset, offset + rLength);
  offset += rLength;
  if (signature[offset++] !== 0x02) throw new Error("Format tanda tangan DER tidak valid.");
  const sLength = signature[offset++];
  const s = signature.slice(offset, offset + sLength);
  if (r.length > 33 || s.length > 33) throw new Error("Tanda tangan P-256 terlalu panjang.");
  const output = new Uint8Array(64);
  const normalizedR = r[0] === 0 ? r.slice(1) : r;
  const normalizedS = s[0] === 0 ? s.slice(1) : s;
  if (normalizedR.length > 32 || normalizedS.length > 32) throw new Error("Tanda tangan P-256 tidak valid.");
  output.set(normalizedR, 32 - normalizedR.length);
  output.set(normalizedS, 64 - normalizedS.length);
  return output;
}
async function verifyDeviceProof(
  publicKeySpkiBase64Url: string,
  message: string,
  signatureText: string
): Promise<boolean> {
  try {
    const spki = fromBase64Url(publicKeySpkiBase64Url);
    const publicKey = await crypto.subtle.importKey(
      "spki", spki, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]
    );
    const der = fromBase64Url(signatureText);
    const raw = derEcdsaToRaw(der);
    return await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" }, publicKey, raw, encoder.encode(message)
    );
  } catch {
    return false;
  }
}
type IssuedDeviceCredential = {
  jws: string;
  serial: string;
  credentialVersion: number;
};

function configuredIssuerKeyId(env: Env): string {
  const keyId = env.OCDE_ISSUER_KEY_ID;
  if (typeof keyId !== "string" || !/^[A-Za-z0-9._-]{1,64}$/.test(keyId)) {
    throw new Error("Issuer key ID belum dikonfigurasi atau tidak valid.");
  }
  return keyId;
}

async function issueDeviceCredential(
  env: Env,
  device: DeviceRow,
  challengeId: string,
  nonce: string,
  issuedAtSeconds?: number
): Promise<IssuedDeviceCredential> {
  if (!env.OCDE_ISSUER_PRIVATE_JWK_JSON) {
    throw new Error("Issuer signing key belum dikonfigurasi.");
  }
  const signer = new CloudflareEs256DeviceCredentialSigner(
    env.OCDE_ISSUER_PRIVATE_JWK_JSON,
    configuredIssuerKeyId(env)
  );
  return signer.sign({
    deviceId: device.id,
    merchantId: device.merchant_id,
    storeId: device.store_id,
    installationId: device.installation_id ?? "",
    deviceRole: device.device_role,
    publicKeyFingerprintSha256: device.public_key_fingerprint_sha256,
    authorityEpoch: device.authority_epoch,
    credentialVersion: device.credential_version ?? 0,
    challengeId,
    challengeNonceSha256: await sha256Url(nonce),
    issuedAtEpochSeconds: issuedAtSeconds ?? Math.floor(Date.now() / 1000)
  });
}

async function normalizeDeviceFingerprint(db: D1Database, device: DeviceRow): Promise<DeviceRow> {
  const spkiBytes = fromBase64Url(device.public_key_spki_b64);
  const canonicalFingerprint = await publicKeyFingerprintSha256Hex(spkiBytes);
  if (device.public_key_fingerprint_sha256 === canonicalFingerprint) return device;

  // Phase 08 previously stored SHA-256 as unpadded Base64URL. Convert only when the stored
  // value exactly matches that legacy digest of the enrolled SPKI; otherwise fail closed.
  const legacyFingerprint = await sha256Url(spkiBytes);
  if (device.public_key_fingerprint_sha256 !== legacyFingerprint) {
    throw new Error("Stored device public-key fingerprint does not match its enrolled key.");
  }
  const now = Date.now();
  const updated = await db.prepare(`
    UPDATE ocde_devices
    SET public_key_fingerprint_sha256 = ?, updated_at_epoch_ms = ?
    WHERE id = ? AND public_key_fingerprint_sha256 = ?
  `).bind(canonicalFingerprint, now, device.id, legacyFingerprint).run();
  if ((updated.meta?.changes ?? 0) === 1) {
    return { ...device, public_key_fingerprint_sha256: canonicalFingerprint };
  }

  const latest = await db.prepare("SELECT * FROM ocde_devices WHERE id = ? LIMIT 1")
    .bind(device.id).first<DeviceRow>();
  if (!latest || latest.public_key_fingerprint_sha256 !== canonicalFingerprint) {
    throw new Error("Device public-key fingerprint normalization conflicted.");
  }
  return latest;
}

async function issueTrustSnapshot(
  env: Env,
  db: D1Database,
  requester: DeviceRow,
  challengeId: string,
  nonce: string
): Promise<string | null> {
  if (!env.OCDE_ISSUER_PRIVATE_JWK_JSON) return null;
  const normalizedRequester = await normalizeDeviceFingerprint(db, requester);
  const rows = await db.prepare(`
    SELECT id, merchant_id, store_id, installation_id, status, device_role,
           public_key_spki_b64, authority_epoch, public_key_fingerprint_sha256, credential_serial,
           credential_version, suspended_at_epoch_ms, revocation_reason_code,
           revocation_version, revocation_effective_at_epoch_ms, revoked_at_epoch_ms
    FROM ocde_devices
    WHERE store_id = ? AND merchant_id = ?
      AND status IN ('APPROVED', 'REVOKED')
    ORDER BY id ASC LIMIT 129
  `).bind(requester.store_id, requester.merchant_id).all<DeviceRow>();
  const devices = await Promise.all((rows.results ?? []).map((row) => normalizeDeviceFingerprint(db, row)));
  // Fingerprint normalization may increment trust_version, so read the store scope after
  // normalizing the roster to ensure the signed snapshot carries the latest monotonic version.
  const store = await db.prepare(`
    SELECT id, merchant_id, authority_device_id, authority_epoch, trust_version
    FROM ocde_stores WHERE id = ? AND merchant_id = ? LIMIT 1
  `).bind(normalizedRequester.store_id, normalizedRequester.merchant_id)
    .first<{ id: string; merchant_id: string; authority_device_id: string | null; authority_epoch: number; trust_version: number }>();
  if (!store) throw new Error("Store trust scope is unavailable.");

  const lifecycleEvents = await db.prepare(`
    SELECT id, subject_device_id, action, outcome, reason_code, credential_serial,
           authority_epoch, details_json, created_at_epoch_ms
    FROM ocde_admin_audit_events
    WHERE merchant_id = ? AND store_id = ? AND outcome = 'SUCCESS'
      AND action IN ('DEVICE_SUSPENDED', 'DEVICE_RESUMED', 'DEVICE_REVOKED')
    ORDER BY created_at_epoch_ms DESC, id DESC
    LIMIT 512
  `).bind(requester.merchant_id, requester.store_id).all<{
    id: string;
    subject_device_id: string | null;
    action: string;
    outcome: string;
    reason_code: string | null;
    credential_serial: string | null;
    authority_epoch: number | null;
    details_json: string;
    created_at_epoch_ms: number;
  }>();
  const latestLifecycleEvent = new Map<string, (typeof lifecycleEvents.results extends Array<infer T> ? T : never)>();
  for (const event of lifecycleEvents.results ?? []) {
    if (event.subject_device_id && !latestLifecycleEvent.has(event.subject_device_id)) {
      latestLifecycleEvent.set(event.subject_device_id, event);
    }
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  const revocationStatements: string[] = [];
  for (const device of devices) {
    const status = effectiveDeviceStatus(device);
    if (status !== "SUSPENDED" && status !== "REVOKED") continue;

    const event = latestLifecycleEvent.get(String(device.id));
    const expectedAction = status === "REVOKED" ? "DEVICE_REVOKED" : "DEVICE_SUSPENDED";
    if (event && event.action !== expectedAction) {
      throw new Error("The latest Owner lifecycle event does not match the current device state.");
    }
    if (!event && status !== "REVOKED") {
      throw new Error("A suspended device is missing its canonical Owner lifecycle audit event.");
    }

    let details: Record<string, unknown> = {};
    if (event) {
      try {
        details = JSON.parse(event.details_json) as Record<string, unknown>;
      } catch {
        throw new Error("A revocation audit event has malformed canonical details.");
      }
    }

    const reasonCode = status === "REVOKED"
      ? (device.revocation_reason_code ?? event?.reason_code ?? details.reasonCode)
      : "OWNER_SUSPENDED_TERMINAL";
    const revocationVersion = status === "REVOKED"
      ? Number(device.revocation_version)
      : Number(details.revocationVersion ?? store.trust_version);
    const effectiveAtEpochMillis = status === "REVOKED"
      ? Number(device.revocation_effective_at_epoch_ms ?? device.revoked_at_epoch_ms)
      : Number(details.effectiveAtEpochMillis ?? event?.created_at_epoch_ms);
    const credentialAuthorityEpoch = Number(
      details.credentialAuthorityEpoch ?? event?.authority_epoch ?? device.authority_epoch
    );
    if (event && (
      (event.credential_serial ?? details.credentialSerial ?? null) !== (device.credential_serial ?? null) ||
      (details.deviceKeySha256 !== undefined &&
        details.deviceKeySha256 !== device.public_key_fingerprint_sha256) ||
      (details.installationId !== undefined && details.installationId !== device.installation_id)
    )) {
      throw new Error("A revocation audit event does not match the current device credential binding.");
    }

    const statementClaims = createRevocationStatementClaims({
      device,
      store,
      statementId: event?.id ?? `legacy-${device.id}-${revocationVersion}`,
      reasonCode,
      revocationVersion,
      credentialAuthorityEpoch,
      effectiveAtEpochMillis,
      nowSeconds
    });
    revocationStatements.push(await signEs256Jws({
      privateJwkJson: env.OCDE_ISSUER_PRIVATE_JWK_JSON!,
      keyId: configuredIssuerKeyId(env),
      typ: "ocde-revocation-statement+jwt",
      claims: statementClaims
    }));
  }

  const claims = createTrustSnapshotClaims({
    requester: normalizedRequester,
    store,
    devices,
    challengeId,
    nonceHash: await sha256Url(nonce),
    nowSeconds,
    revocationStatements
  });
  return signEs256Jws({
    privateJwkJson: env.OCDE_ISSUER_PRIVATE_JWK_JSON,
    keyId: configuredIssuerKeyId(env),
    typ: "ocde-trust-snapshot+jwt",
    claims
  });
}
function publicDevice(row: Record<string, unknown>): Record<string, unknown> {
  const credentialExpirySeconds = Number(row.credential_expires_at_epoch_seconds ?? 0);
  const lastCheckin = Number(row.last_signed_status_checkin_at_epoch_ms ?? 0);
  return {
    deviceId: row.id,
    deviceIdSuffix: String(row.id ?? "").slice(-8),
    displayLabel: row.display_label,
    role: row.device_role,
    status: effectiveDeviceStatus(row),
    isInventoryAuthority: row.authority_device_id === row.id,
    authorityEpoch: Number(row.authority_epoch ?? 0),
    protocolVersion: row.protocol_version,
    claimedAtEpochMillis: row.claimed_at_epoch_ms ?? null,
    approvedAtEpochMillis: row.approved_at_epoch_ms ?? null,
    lastControlPlaneCheckinAtEpochMillis: Number.isFinite(lastCheckin) && lastCheckin > 0 ? lastCheckin : null,
    credentialExpiresAtEpochMillis: Number.isSafeInteger(credentialExpirySeconds) && credentialExpirySeconds > 0
      ? credentialExpirySeconds * 1000
      : null,
    revokedAtEpochMillis: row.revoked_at_epoch_ms ?? null,
    publicKeyFingerprintSuffix: String(row.public_key_fingerprint_sha256 ?? "").slice(-12),
    keyRotationId: row.key_rotation_id ?? null,
    keyRotationStatus: row.key_rotation_status ?? null,
    pendingKeyFingerprintSuffix: String(row.pending_key_fingerprint_sha256 ?? "").slice(-12)
  };
}

async function controlPlaneHealth(env: Env): Promise<Response> {
  const databaseBindingConfigured = Boolean(env.DB);
  const privateJwkConfigured = Boolean(env.OCDE_ISSUER_PRIVATE_JWK_JSON);
  const publicJwkConfigured = Boolean(env.OCDE_ISSUER_PUBLIC_JWK_JSON);
  const issuerKeyIdConfigured = Boolean(env.OCDE_ISSUER_KEY_ID &&
    /^[A-Za-z0-9._-]{1,64}$/.test(env.OCDE_ISSUER_KEY_ID));
  let issuerSignerUsable = false;
  let issuerKeyPairMatches = false;
  let migration0006Ready = false;
  let migration0007Ready = false;
  let migration0008Ready = false;
  let migration0009Ready = false;
  let migration0010Ready = false;
  let migration0011Ready = false;
  let migration0012Ready = false;

  if (privateJwkConfigured) {
    try {
      const privateJwk = JSON.parse(env.OCDE_ISSUER_PRIVATE_JWK_JSON!) as JsonWebKey;
      await crypto.subtle.importKey(
        "jwk", privateJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]
      );
      // Reuse the exact runtime signer configuration validator used by credential issuance.
      new CloudflareEs256DeviceCredentialSigner(
        env.OCDE_ISSUER_PRIVATE_JWK_JSON!,
        env.OCDE_ISSUER_KEY_ID ?? ""
      );
      issuerSignerUsable = privateJwk.kty === "EC" && privateJwk.crv === "P-256" &&
        typeof privateJwk.d === "string" && typeof privateJwk.x === "string" &&
        typeof privateJwk.y === "string";
      if (publicJwkConfigured) {
        const publicJwk = JSON.parse(env.OCDE_ISSUER_PUBLIC_JWK_JSON!) as JsonWebKey;
        issuerKeyPairMatches = publicJwk.kty === "EC" && publicJwk.crv === "P-256" &&
          typeof publicJwk.x === "string" && typeof publicJwk.y === "string" &&
          !("d" in publicJwk) &&
          publicJwk.x === privateJwk.x && publicJwk.y === privateJwk.y;
      }
    } catch {
      issuerSignerUsable = false;
      issuerKeyPairMatches = false;
    }
  }

  if (env.DB) {
    try {
      const [deviceColumns, auditColumns, rotationColumns, schemaObjects] = await Promise.all([
        env.DB.prepare("PRAGMA table_info(ocde_devices)").all<{ name: string }>(),
        env.DB.prepare("PRAGMA table_info(ocde_admin_audit_events)").all<{ name: string }>(),
        env.DB.prepare("PRAGMA table_info(ocde_device_key_rotations)").all<{ name: string }>(),
        env.DB.prepare(
          "SELECT name FROM sqlite_master WHERE type IN ('table', 'index', 'trigger')"
        ).all<{ name: string }>()
      ]);
      const has = (rows: { results?: Array<{ name: string }> }, names: string[]) => {
        const available = new Set((rows.results ?? []).map((column) => column.name));
        return names.every((name) => available.has(name));
      };
      const objects = new Set((schemaObjects.results ?? []).map((object) => object.name));
      migration0006Ready =
        has(deviceColumns, ["credential_challenge_id", "credential_expires_at_epoch_seconds"]) &&
        has(auditColumns, ["actor_type", "actor_device_id", "reason_code", "credential_serial", "authority_epoch"]) &&
        [
          "index_ocde_devices_unique_credential_serial",
          "ocde_store_epoch_clear_credential_retry",
          "ocde_device_public_key_fingerprint_trust_version"
        ].every((name) => objects.has(name));
      migration0007Ready =
        has(rotationColumns, [
          "rotation_status", "old_key_fingerprint_sha256", "new_key_fingerprint_sha256",
          "candidate_credential_jws", "activation_nonce", "activated_at_epoch_ms"
        ]) &&
        [
          "index_ocde_key_rotations_one_open_per_device",
          "ocde_device_key_rotation_activate"
        ].every((name) => objects.has(name));
      migration0008Ready =
        has(deviceColumns, [
          "revocation_reason_code", "revocation_version", "revocation_effective_at_epoch_ms"
        ]) && [
          "index_ocde_devices_store_revocation_version",
          "ocde_device_revocation_is_immutable",
          "ocde_device_revocation_requires_statement_metadata",
          "ocde_device_revocation_advances_store_trust",
          "ocde_device_trust_state_advances_version",
          "ocde_store_authority_change_advances_trust"
        ].every((name) => objects.has(name));
      migration0009Ready =
        has(deviceColumns, ["last_signed_status_checkin_at_epoch_ms"]) &&
        objects.has("index_ocde_devices_store_last_signed_checkin");
      migration0010Ready = [
        "ocde_store_authority_handover_guard",
        "ocde_store_authority_handover_apply"
      ].every((name) => objects.has(name));
      migration0011Ready = [
        "ocde_licences", "ocde_licence_store_grants", "ocde_licence_store_scopes",
        "ocde_licence_installations", "ocde_licence_audit_events",
        "ocde_licence_state_transition_guard"
      ].every((name) => objects.has(name));
      migration0012Ready = [
        "ocde_activation_challenges", "ocde_activation_rate_limits",
        "index_ocde_activation_one_issued_per_licence",
        "ocde_activation_challenge_state_guard"
      ].every((name) => objects.has(name));
    } catch {
      migration0006Ready = false;
      migration0007Ready = false;
      migration0008Ready = false;
      migration0009Ready = false;
      migration0010Ready = false;
      migration0011Ready = false;
      migration0012Ready = false;
    }
  }

  const ready = databaseBindingConfigured && migration0006Ready && migration0007Ready && migration0008Ready &&
    migration0009Ready && migration0010Ready && migration0011Ready && migration0012Ready &&
    privateJwkConfigured && issuerSignerUsable && publicJwkConfigured &&
    issuerKeyPairMatches && issuerKeyIdConfigured;
  return json({
    ok: ready,
    service: "ocde-control-plane",
    operationalDataStored: false,
    checks: {
      databaseBindingConfigured,
      migration0006Ready,
      migration0007Ready,
      migration0008Ready,
      migration0009Ready,
      migration0010Ready,
      migration0011Ready,
      migration0012Ready,
      privateSigningKeyConfigured: privateJwkConfigured,
      issuerPublicKeyConfigured: publicJwkConfigured,
      issuerSignerUsable,
      issuerKeyPairMatches,
      issuerKeyIdConfigured
    }
  }, ready ? 200 : 503);
}

async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const parts = url.pathname.replace(/^\/api\/ocde\/?/, "").split("/").filter(Boolean);
  const method = request.method.toUpperCase();

  // Health must report missing D1/signing configuration without throwing in database().
  if (parts[0] === "health" && method === "GET") {
    return controlPlaneHealth(env);
  }
  const db = database(env);

  if (parts[0] === "bootstrap" && method === "POST") {
    if (!env.OCDE_BOOTSTRAP_SECRET) return fail("Bootstrap belum dikonfigurasi.", 503);
    const supplied = request.headers.get("X-OCDE-Bootstrap-Secret") ?? "";
    if (!constantTimeEqual(supplied, env.OCDE_BOOTSTRAP_SECRET)) return fail("Tidak diizinkan.", 403);
    const count = await db.prepare("SELECT COUNT(*) AS count FROM ocde_admin_users")
      .first<{ count: number }>();
    if ((count?.count ?? 0) !== 0) return fail("Bootstrap sudah pernah digunakan.", 409);
    const body = await readBody(request);
    const email = stringField(body, "email", 5, 254).toLowerCase();
    const password = stringField(body, "password", 14, 256);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Alamat email tidak valid.");
    const credentials = await createPasswordHash(password);
    await db.prepare(`
      INSERT INTO ocde_admin_users
        (id, email, password_hash, password_salt, role, status, created_at_epoch_ms, updated_at_epoch_ms)
      VALUES (?, ?, ?, ?, 'PLATFORM_ADMIN', 'ACTIVE', ?, ?)
    `).bind(crypto.randomUUID(), email, credentials.hash, credentials.salt, Date.now(), Date.now()).run();
    return json({ ok: true, message: "Administrator awal dibuat. Hapus secret bootstrap setelah langkah ini." }, 201);
  }

  if (parts[0] === "login" && method === "POST") {
    if (!hasSameOrigin(request)) return fail("Permintaan login tidak sah. Muat ulang halaman dan coba lagi.", 403);
    const body = await readBody(request);
    const email = stringField(body, "email", 5, 254).toLowerCase();
    const password = stringField(body, "password", 1, 256);
    const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
    const rateKey = await sha256Url(`${ip}| ${email}`);
    const now = Date.now();
    const rate = await db.prepare("SELECT window_start_epoch_ms, attempt_count FROM ocde_login_attempts WHERE key_hash = ?")
      .bind(rateKey).first<{ window_start_epoch_ms: number; attempt_count: number }>();
    if (rate && rate.window_start_epoch_ms > now - 10 * 60_000 && rate.attempt_count >= 8) {
      return fail("Login sementara dibatasi. Coba kembali beberapa menit lagi.", 429);
    }
    const user = await db.prepare(
      "SELECT id, email, password_hash, password_salt, role, status FROM ocde_admin_users WHERE email = ? LIMIT 1"
    ).bind(email).first<{
      id: string; email: string; password_hash: string; password_salt: string;
      role: AdminSession["role"]; status: string;
    }>();
    const valid = user && user.status === "ACTIVE"
      ? await verifyPassword(password, user.password_salt, user.password_hash)
      : await verifyPassword(password, "MDAwMDAwMDAwMDAwMDAwMA", base64Url(new Uint8Array(32)));
    if (!user || user.status !== "ACTIVE" || !valid) {
      await db.prepare(`
        INSERT INTO ocde_login_attempts (key_hash, window_start_epoch_ms, attempt_count)
        VALUES (?, ?, 1)
        ON CONFLICT(key_hash) DO UPDATE SET
          window_start_epoch_ms = CASE
            WHEN ocde_login_attempts.window_start_epoch_ms <= ? THEN ? 
            ELSE ocde_login_attempts.window_start_epoch_ms END,
          attempt_count = CASE
            WHEN ocde_login_attempts.window_start_epoch_ms <= ? THEN 1
            ELSE ocde_login_attempts.attempt_count + 1 END
      `).bind(rateKey, now, now - 10 * 60_000, now, now - 10 * 60_000).run();
      return fail("Email atau kata sandi tidak cocok.", 401);
    }
    await db.prepare("DELETE FROM ocde_login_attempts WHERE key_hash = ?").bind(rateKey).run();
    const rawSession = randomToken();
    const csrf = randomToken(24);
    const sessionHash = await sha256Url(rawSession);
    const csrfHash = await sha256Url(csrf);
    await db.prepare(`
      INSERT INTO ocde_admin_sessions
        (session_hash, admin_user_id, csrf_token_hash, expires_at_epoch_ms, created_at_epoch_ms)
      VALUES (?, ?, ?, ?, ?)
    `).bind(sessionHash, user.id, csrfHash, now + SESSION_SECONDS * 1000, now).run();
    const headers = new Headers();
    headers.append("Set-Cookie", cookieHeader("__Host-ocde_session", rawSession, SESSION_SECONDS, true));
    headers.append("Set-Cookie", cookieHeader("ocde_csrf", csrf, SESSION_SECONDS, false));
    return json({ ok: true, user: { id: user.id, email: user.email, role: user.role } }, 200, headers);
  }

  if (parts[0] === "device" && parts[1] === "enrollment" && parts[2] === "challenge" && method === "POST") {
    const body = await readBody(request);
    const token = stringField(body, "invitationToken", 43, 43);
    const deviceId = stringField(body, "deviceId", 8, 128);
    const installationId = stringField(body, "installationId", 8, 128);
    const publicKeyText = stringField(body, "publicKeySpkiBase64Url", 32, 512);
    if (!validOpaqueId(deviceId) || !validOpaqueId(installationId)) return fail("Identitas perangkat tidak valid.");
    const publicKeyBytes = fromBase64Url(publicKeyText);
    if (publicKeyBytes.length < 64 || publicKeyBytes.length > 256) return fail("Public key perangkat tidak valid.");
    try {
      await crypto.subtle.importKey(
        "spki", publicKeyBytes, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]
      );
    } catch {
      return fail("Public key perangkat bukan P-256 yang valid.");
    }
    const tokenHash = await sha256Url(token);
    const invite = await db.prepare(`
      SELECT token_hash, merchant_id, store_id, intended_role, display_label, expires_at_epoch_ms, status
      FROM ocde_enrollment_invites WHERE token_hash = ? LIMIT 1
    `).bind(tokenHash).first<{
      token_hash: string; merchant_id: string; store_id: string;
      intended_role: "INVENTORY_AUTHORITY" | "POS_REPLICA"; display_label: string;
      expires_at_epoch_ms: number; status: string;
    }>();
    if (!invite || invite.status !== "ISSUED") {
      return json({ ok: false, status: "RETRY_REQUIRED", error: "Undangan tidak valid, sudah digunakan, atau telah dibatalkan." }, 410);
    }
    const now = Date.now();
    if (invite.expires_at_epoch_ms <= now) {
      await db.prepare("UPDATE ocde_enrollment_invites SET status = 'EXPIRED' WHERE token_hash = ? AND status = 'ISSUED' AND expires_at_epoch_ms <= ?")
        .bind(tokenHash, now).run();
      return json({ ok: false, status: "EXPIRED", error: "Undangan sudah kedaluwarsa. Minta Owner membuat undangan baru." }, 410);
    }
    const fingerprint = await publicKeyFingerprintSha256Hex(publicKeyBytes);
    const existingKey = await db.prepare(`
      SELECT id FROM ocde_devices
      WHERE public_key_fingerprint_sha256 = ? AND status IN ('PENDING_APPROVAL', 'APPROVED')
      LIMIT 1
    `).bind(fingerprint).first<{ id: string }>();
    if (existingKey) return fail("Kunci perangkat sudah terdaftar pada perangkat lain.", 409);

    const challengeId = crypto.randomUUID();
    const nonce = randomToken(24);
    const challengeExpiry = now + CHALLENGE_SECONDS * 1000;
    await db.prepare(`
      INSERT INTO ocde_enrollment_claim_challenges
        (id, device_id, nonce_hash, created_at_epoch_ms, expires_at_epoch_ms,
         invitation_token_hash, installation_id, public_key_fingerprint_sha256, public_key_spki_b64)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      challengeId, deviceId, await sha256Url(nonce), now, challengeExpiry,
      tokenHash, installationId, fingerprint, publicKeyText
    ).run();
    return json({ ok: true, challengeId, nonce, expiresAtEpochMillis: challengeExpiry });
  }

  if (parts[0] === "device" && parts[1] === "claim" && method === "POST") {
    const body = await readBody(request);
    const deviceId = stringField(body, "deviceId", 8, 128);
    const challengeId = stringField(body, "challengeId", 8, 128);
    const nonce = stringField(body, "nonce", 16, 128);
    const signature = stringField(body, "signatureDerBase64Url", 32, 512);
    if (!validOpaqueId(deviceId)) return fail("Identitas perangkat tidak valid.");
    const challenge = await db.prepare(`
      SELECT c.id, c.device_id, c.nonce_hash, c.expires_at_epoch_ms, c.consumed_at_epoch_ms,
             c.invitation_token_hash, c.installation_id, c.public_key_fingerprint_sha256,
             c.public_key_spki_b64, i.merchant_id, i.store_id, i.intended_role,
             i.display_label, i.expires_at_epoch_ms AS invitation_expires_at_epoch_ms, i.status AS invitation_status
      FROM ocde_enrollment_claim_challenges c
      JOIN ocde_enrollment_invites i ON i.token_hash = c.invitation_token_hash
      WHERE c.id = ? AND c.device_id = ?
      LIMIT 1
    `).bind(challengeId, deviceId).first<{
      id: string; device_id: string; nonce_hash: string; expires_at_epoch_ms: number;
      consumed_at_epoch_ms: number | null; invitation_token_hash: string; installation_id: string;
      public_key_fingerprint_sha256: string; public_key_spki_b64: string; merchant_id: string;
      store_id: string; intended_role: "INVENTORY_AUTHORITY" | "POS_REPLICA"; display_label: string;
      invitation_expires_at_epoch_ms: number; invitation_status: string;
    }>();
    const now = Date.now();
    if (!challenge || challenge.consumed_at_epoch_ms !== null || challenge.expires_at_epoch_ms <= now ||
      challenge.invitation_status !== "ISSUED" || challenge.invitation_expires_at_epoch_ms <= now ||
      !constantTimeEqual(await sha256Url(nonce), challenge.nonce_hash)) {
      return fail("Bukti pendaftaran tidak valid, telah digunakan, atau kedaluwarsa.", 409);
    }
    const claimMessage = `BERKAH-POS-OCDE-ENROLLMENT-CLAIM-V1|${deviceId}|${challenge.installation_id}|${challengeId}|${nonce}|${challenge.invitation_token_hash}`;
    if (!(await verifyDeviceProof(challenge.public_key_spki_b64, claimMessage, signature))) {
      return fail("Bukti kepemilikan Android Keystore tidak valid.", 403);
    }

    const claimId = crypto.randomUUID();
    const results = await db.batch([
      db.prepare(`
        UPDATE ocde_enrollment_invites
        SET status = 'CLAIMED', claimed_at_epoch_ms = ?, consumed_at_epoch_ms = ?,
            claim_id = ?, claimed_by_device_id = ?
        WHERE token_hash = ? AND status = 'ISSUED' AND expires_at_epoch_ms > ?
      `).bind(now, now, claimId, deviceId, challenge.invitation_token_hash, now),
      db.prepare(`
        INSERT INTO ocde_devices
          (id, merchant_id, store_id, installation_id, display_label, device_role, status,
           public_key_spki_b64, public_key_fingerprint_sha256, protocol_version, authority_epoch,
           claimed_at_epoch_ms, created_at_epoch_ms, updated_at_epoch_ms)
        SELECT ?, merchant_id, store_id, ?, display_label, intended_role, 'PENDING_APPROVAL',
               ?, ?, 1, 0, ?, ?, ?
        FROM ocde_enrollment_invites
        WHERE token_hash = ? AND status = 'CLAIMED' AND claim_id = ? AND claimed_by_device_id = ?
      `).bind(
        deviceId, challenge.installation_id, challenge.public_key_spki_b64,
        challenge.public_key_fingerprint_sha256, now, now, now,
        challenge.invitation_token_hash, claimId, deviceId
      ),
      db.prepare(`
        UPDATE ocde_enrollment_claim_challenges SET consumed_at_epoch_ms = ?
        WHERE id = ? AND device_id = ?
          AND consumed_at_epoch_ms IS NULL AND expires_at_epoch_ms > ?
      `).bind(now, challengeId, deviceId, now)
    ]);
    if ((results[0]?.meta?.changes ?? 0) !== 1 ||
        (results[1]?.meta?.changes ?? 0) !== 1 ||
        (results[2]?.meta?.changes ?? 0) !== 1) {
      return fail("Undangan sudah diklaim atau terjadi konflik pendaftaran. Periksa status terminal lalu minta Owner membuat undangan baru bila diperlukan.", 409);
    }
    return json({
      ok: true,
      deviceId,
      installationId: challenge.installation_id,
      merchantId: challenge.merchant_id,
      storeId: challenge.store_id,
      displayLabel: challenge.display_label,
      role: challenge.intended_role,
      status: "PENDING_APPROVAL",
      message: "Perangkat menunggu persetujuan Owner."
    }, 201);
  }

  if (parts[0] === "device" && parts[1] === "enrollment" && parts[2] === "status-challenge" && method === "POST") {
    const body = await readBody(request);
    const deviceId = stringField(body, "deviceId", 8, 128);
    const installationId = stringField(body, "installationId", 8, 128);
    if (!validOpaqueId(deviceId) || !validOpaqueId(installationId)) return fail("Identitas perangkat tidak valid.");
    const device = await db.prepare(`
      SELECT id, installation_id FROM ocde_devices WHERE id = ? AND installation_id = ? LIMIT 1
    `).bind(deviceId, installationId).first<{ id: string; installation_id: string }>();
    if (!device) return fail("Identitas terminal tidak ditemukan.", 404);
    const challengeId = crypto.randomUUID();
    const nonce = randomToken(24);
    const now = Date.now();
    await db.prepare(`
      INSERT INTO ocde_device_challenges
        (id, device_id, nonce_hash, created_at_epoch_ms, expires_at_epoch_ms, purpose, installation_id)
      VALUES (?, ?, ?, ?, ?, 'ENROLLMENT_STATUS', ?)
    `).bind(challengeId, deviceId, await sha256Url(nonce), now, now + CHALLENGE_SECONDS * 1000, installationId).run();
    return json({
      ok: true, challengeId, nonce, issuedAtEpochMillis: now,
      expiresAtEpochMillis: now + CHALLENGE_SECONDS * 1000
    });
  }

  if (parts[0] === "device" && parts[1] === "enrollment" && parts[2] === "status" && method === "POST") {
    const body = await readBody(request);
    const deviceId = stringField(body, "deviceId", 8, 128);
    const installationId = stringField(body, "installationId", 8, 128);
    const challengeId = stringField(body, "challengeId", 8, 128);
    const nonce = stringField(body, "nonce", 16, 128);
    const signature = stringField(body, "signatureDerBase64Url", 32, 512);
    const challenge = await db.prepare(`
      SELECT c.nonce_hash, c.expires_at_epoch_ms, c.consumed_at_epoch_ms, c.installation_id,
             d.id, d.merchant_id, d.store_id, d.installation_id AS device_installation_id,
             d.display_label, d.device_role, d.status, d.public_key_spki_b64,
             d.public_key_fingerprint_sha256, d.authority_epoch,
             d.suspended_at_epoch_ms, d.credential_serial, d.credential_version
      FROM ocde_device_challenges c JOIN ocde_devices d ON d.id = c.device_id
      WHERE c.id = ? AND c.device_id = ? AND c.purpose = 'ENROLLMENT_STATUS'
      LIMIT 1
    `).bind(challengeId, deviceId).first<{
      nonce_hash: string; expires_at_epoch_ms: number; consumed_at_epoch_ms: number | null;
      installation_id: string; id: string; merchant_id: string; store_id: string;
      device_installation_id: string; display_label: string; device_role: string; status: string;
      public_key_spki_b64: string; public_key_fingerprint_sha256: string; authority_epoch: number;
      suspended_at_epoch_ms: number | null; credential_serial: string | null; credential_version: number;
    }>();
    const now = Date.now();
    if (!challenge || challenge.installation_id !== installationId ||
      challenge.device_installation_id !== installationId ||
      challenge.consumed_at_epoch_ms !== null || challenge.expires_at_epoch_ms <= now ||
      !constantTimeEqual(await sha256Url(nonce), challenge.nonce_hash)) {
      return fail("Verifikasi status perangkat tidak valid atau kedaluwarsa.", 403);
    }
    const statusMessage = `BERKAH-POS-OCDE-ENROLLMENT-STATUS-V1|${deviceId}|${installationId}|${challengeId}|${nonce}`;
    if (!(await verifyDeviceProof(challenge.public_key_spki_b64, statusMessage, signature))) {
      return fail("Bukti kepemilikan Android Keystore tidak valid.", 403);
    }
    const consumed = await db.prepare(`
      UPDATE ocde_device_challenges SET consumed_at_epoch_ms = ?
      WHERE id = ? AND device_id = ? AND purpose = 'ENROLLMENT_STATUS'
        AND consumed_at_epoch_ms IS NULL AND expires_at_epoch_ms > ?
    `).bind(now, challengeId, deviceId, now).run();
    if ((consumed.meta?.changes ?? 0) !== 1) return fail("Challenge status sudah digunakan.", 409);
    // A check-in is recorded only after both the challenge nonce and the installation's
    // Android Keystore proof have been verified by the control plane.
    const checkin = await db.prepare(`
      UPDATE ocde_devices
      SET last_signed_status_checkin_at_epoch_ms = ?, updated_at_epoch_ms = ?
      WHERE id = ? AND installation_id = ? AND merchant_id = ? AND store_id = ?
        AND public_key_fingerprint_sha256 = ?
    `).bind(
      now, now, deviceId, installationId, challenge.merchant_id, challenge.store_id,
      challenge.public_key_fingerprint_sha256
    ).run();
    if ((checkin.meta?.changes ?? 0) !== 1) {
      return fail("Identitas perangkat berubah sebelum check-in dapat dicatat.", 409);
    }
    const requester = {
      id: challenge.id,
      merchant_id: challenge.merchant_id,
      store_id: challenge.store_id,
      installation_id: challenge.device_installation_id,
      device_role: challenge.device_role,
      status: challenge.status,
      public_key_spki_b64: challenge.public_key_spki_b64,
      public_key_fingerprint_sha256: challenge.public_key_fingerprint_sha256,
      authority_epoch: challenge.authority_epoch,
      suspended_at_epoch_ms: challenge.suspended_at_epoch_ms,
      credential_serial: challenge.credential_serial,
      credential_version: challenge.credential_version
    } as DeviceRow;
    const trustSnapshotJws = await issueTrustSnapshot(env, db, requester, challengeId, nonce);
    const status = challenge.status === "DENIED" ? "REJECTED" :
      effectiveDeviceStatus({ status: challenge.status, suspended_at_epoch_ms: challenge.suspended_at_epoch_ms });
    const keyRotation = await db.prepare(`
      SELECT id, rotation_status
      FROM ocde_device_key_rotations
      WHERE device_id = ? AND rotation_status <> 'CHALLENGE_ISSUED'
      ORDER BY CASE WHEN rotation_status IN ('PENDING_OWNER_APPROVAL', 'OWNER_APPROVED', 'PREPARED')
        THEN 0 ELSE 1 END, created_at_epoch_ms DESC LIMIT 1
    `).bind(deviceId).first<{ id: string; rotation_status: string }>();
    return json({
      ok: true,
      keyRotationId: keyRotation?.id ?? null,
      keyRotationStatus: keyRotation?.rotation_status ?? null,
      deviceId,
      installationId,
      merchantId: challenge.merchant_id,
      storeId: challenge.store_id,
      displayLabel: challenge.display_label,
      role: challenge.device_role,
      status,
      authorityEpoch: challenge.authority_epoch,
      ...(trustSnapshotJws ? { trustSnapshotJws } : {})
    });
  }

  if (parts[0] === "device" && parts[1] === "key-rotation" && parts[2] === "challenge" && method === "POST") {
    const body = await readBody(request);
    const deviceId = stringField(body, "deviceId", 8, 128);
    const installationId = stringField(body, "installationId", 8, 128);
    const rotationId = stringField(body, "rotationId", 8, 128);
    const publicKeyText = stringField(body, "newPublicKeySpkiBase64Url", 32, 512);
    if (!validOpaqueId(deviceId) || !validOpaqueId(installationId) || !validOpaqueId(rotationId)) {
      return fail("Identitas rotasi tidak valid.");
    }
    const spki = fromBase64Url(publicKeyText);
    if (spki.length < 64 || spki.length > 256) return fail("Public key pengganti tidak valid.");
    try {
      await crypto.subtle.importKey("spki", spki, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    } catch {
      return fail("Public key pengganti bukan P-256 yang valid.");
    }
    const stored = await db.prepare(
      "SELECT * FROM ocde_devices WHERE id = ? AND installation_id = ? LIMIT 1"
    ).bind(deviceId, installationId).first<DeviceRow>();
    const device = stored ? await normalizeDeviceFingerprint(db, stored) : null;
    if (!device || effectiveDeviceStatus(device) !== "APPROVED") {
      return fail("Hanya perangkat approved yang dapat memulai rotasi kunci.", 403);
    }
    const newFingerprint = await publicKeyFingerprintSha256Hex(spki);
    if (newFingerprint === device.public_key_fingerprint_sha256) {
      return fail("Kunci pengganti harus berbeda dari kunci aktif.", 409);
    }
    const duplicateKey = await db.prepare(`
      SELECT id FROM ocde_devices
      WHERE public_key_fingerprint_sha256 = ? AND id <> ?
      LIMIT 1
    `).bind(newFingerprint, deviceId).first<{ id: string }>();
    if (duplicateKey) return fail("Kunci pengganti sudah terikat ke perangkat lain.", 409);

    const existing = await db.prepare(
      "SELECT * FROM ocde_device_key_rotations WHERE id = ? AND device_id = ? LIMIT 1"
    ).bind(rotationId, deviceId).first<Record<string, unknown>>();
    if (existing) {
      if (existing.old_key_fingerprint_sha256 !== device.public_key_fingerprint_sha256 ||
          existing.new_key_fingerprint_sha256 !== newFingerprint ||
          existing.installation_id !== installationId) {
        return fail("ID rotasi telah digunakan dengan binding yang berbeda.", 409);
      }
      const state = String(existing.rotation_status);
      if (state !== "CHALLENGE_ISSUED") {
        return json({ ok: true, rotationId, status: state, challengeIssued: false });
      }
      const nonce = randomToken(24);
      const now = Date.now();
      const expiresAt = now + INVITE_SECONDS * 1000;
      const refreshed = await db.prepare(`
        UPDATE ocde_device_key_rotations
        SET request_nonce_hash = ?, request_issued_at_epoch_ms = ?,
            request_expires_at_epoch_ms = ?, updated_at_epoch_ms = ?
        WHERE id = ? AND device_id = ? AND rotation_status = 'CHALLENGE_ISSUED'
      `).bind(await sha256Url(nonce), now, expiresAt, now, rotationId, deviceId).run();
      if ((refreshed.meta?.changes ?? 0) !== 1) return fail("Challenge rotasi berubah secara bersamaan.", 409);
      return json({
        ok: true, rotationId, nonce,
        oldKeySha256: device.public_key_fingerprint_sha256,
        newKeySha256: newFingerprint,
        issuedAtEpochMillis: now,
        expiresAtEpochMillis: expiresAt
      });
    }

    const open = await db.prepare(`
      SELECT id, rotation_status FROM ocde_device_key_rotations
      WHERE device_id = ? AND rotation_status IN
        ('PENDING_OWNER_APPROVAL', 'OWNER_APPROVED', 'PREPARED')
      ORDER BY created_at_epoch_ms DESC LIMIT 1
    `).bind(deviceId).first<{ id: string; rotation_status: string }>();
    if (open) {
      if (open.rotation_status === "CHALLENGE_ISSUED") {
        const now = Date.now();
        const expired = await db.prepare(`
          UPDATE ocde_device_key_rotations SET rotation_status = 'EXPIRED', updated_at_epoch_ms = ?
          WHERE id = ? AND rotation_status = 'CHALLENGE_ISSUED' AND request_expires_at_epoch_ms <= ?
        `).bind(now, open.id, now).run();
        if ((expired.meta?.changes ?? 0) !== 1) {
          return json({
            ok: false, status: "ROTATION_ALREADY_OPEN",
            error: "Masih ada challenge rotasi aktif. Lanjutkan journal rotasi yang sama."
          }, 409);
        }
      } else {
        return json({
          ok: false, status: "ROTATION_ALREADY_OPEN",
          error: "Sudah ada proses rotasi aktif untuk terminal ini."
        }, 409);
      }
    }

    const nonce = randomToken(24);
    const now = Date.now();
    const expiresAt = now + INVITE_SECONDS * 1000;
    await db.prepare(`
      INSERT INTO ocde_device_key_rotations
        (id, merchant_id, store_id, device_id, installation_id,
         old_key_fingerprint_sha256, new_key_fingerprint_sha256, new_public_key_spki_b64,
         request_nonce_hash, request_expires_at_epoch_ms, request_issued_at_epoch_ms,
         rotation_status, old_credential_serial, old_credential_version,
         created_at_epoch_ms, updated_at_epoch_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CHALLENGE_ISSUED', ?, ?, ?, ?)
    `).bind(
      rotationId, device.merchant_id, device.store_id, device.id, installationId,
      device.public_key_fingerprint_sha256, newFingerprint, publicKeyText,
      await sha256Url(nonce), expiresAt, now, device.credential_serial ?? null,
      device.credential_version ?? 0, now, now
    ).run();
    return json({
      ok: true, rotationId, nonce,
      oldKeySha256: device.public_key_fingerprint_sha256,
      newKeySha256: newFingerprint,
      issuedAtEpochMillis: now,
      expiresAtEpochMillis: expiresAt
    }, 201);
  }

  if (parts[0] === "device" && parts[1] === "key-rotation" && parts[2] === "request" && method === "POST") {
    const body = await readBody(request);
    const deviceId = stringField(body, "deviceId", 8, 128);
    const installationId = stringField(body, "installationId", 8, 128);
    const rotationId = stringField(body, "rotationId", 8, 128);
    const nonce = stringField(body, "nonce", 16, 128);
    const oldSignature = stringField(body, "oldSignatureDerBase64Url", 32, 512);
    const newSignature = stringField(body, "newSignatureDerBase64Url", 32, 512);
    const stored = await db.prepare(
      "SELECT * FROM ocde_devices WHERE id = ? AND installation_id = ? LIMIT 1"
    ).bind(deviceId, installationId).first<DeviceRow>();
    const device = stored ? await normalizeDeviceFingerprint(db, stored) : null;
    const rotation = await db.prepare(
      "SELECT * FROM ocde_device_key_rotations WHERE id = ? AND device_id = ? LIMIT 1"
    ).bind(rotationId, deviceId).first<Record<string, unknown>>();
    const now = Date.now();
    if (!device || !rotation || effectiveDeviceStatus(device) !== "APPROVED" ||
        rotation.installation_id !== installationId ||
        rotation.old_key_fingerprint_sha256 !== device.public_key_fingerprint_sha256 ||
        !constantTimeEqual(await sha256Url(nonce), String(rotation.request_nonce_hash))) {
      return fail("Challenge rotasi tidak valid atau binding kunci telah berubah.", 409);
    }
    const message = `BERKAH-POS-OCDE-KEY-ROTATION-REQUEST-V1|${deviceId}|${installationId}|${rotationId}|${rotation.old_key_fingerprint_sha256}|${rotation.new_key_fingerprint_sha256}|${nonce}`;
    const oldValid = await verifyDeviceProof(device.public_key_spki_b64, message, oldSignature);
    const newValid = await verifyDeviceProof(String(rotation.new_public_key_spki_b64), message, newSignature);
    if (!oldValid || !newValid) return fail("Bukti kepemilikan kunci lama dan baru tidak valid.", 403);
    if (["PENDING_OWNER_APPROVAL", "OWNER_APPROVED", "PREPARED"].includes(String(rotation.rotation_status))) {
      return json({ ok: true, rotationId, status: rotation.rotation_status });
    }
    if (rotation.rotation_status === "CHALLENGE_ISSUED" &&
        Number(rotation.request_expires_at_epoch_ms) <= now) {
      return json({
        ok: false,
        status: "ROTATION_CHALLENGE_EXPIRED",
        error: "Challenge rotasi kedaluwarsa sebelum proof diterima. Ambil challenge baru untuk rotation ID yang sama."
      }, 410);
    }
    if (rotation.rotation_status !== "CHALLENGE_ISSUED") {
      return fail("Status rotasi tidak mengizinkan pengiriman request.", 409);
    }

    const competingRotation = await db.prepare(`
      SELECT id FROM ocde_device_key_rotations
      WHERE device_id = ? AND id <> ?
        AND rotation_status IN ('PENDING_OWNER_APPROVAL', 'OWNER_APPROVED', 'PREPARED')
      LIMIT 1
    `).bind(deviceId, rotationId).first<{ id: string }>();
    if (competingRotation) {
      return json({ ok: false, status: "ROTATION_ALREADY_OPEN",
        error: "Request rotasi lain sudah lolos dual proof dan sedang aktif." }, 409);
    }
    let changed;
    try {
      changed = await db.prepare(`
        UPDATE ocde_device_key_rotations
        SET rotation_status = 'PENDING_OWNER_APPROVAL', request_consumed_at_epoch_ms = ?,
            updated_at_epoch_ms = ?
        WHERE id = ? AND device_id = ? AND rotation_status = 'CHALLENGE_ISSUED'
          AND request_expires_at_epoch_ms > ?
          AND old_key_fingerprint_sha256 = ?
      `).bind(now, now, rotationId, deviceId, now, device.public_key_fingerprint_sha256).run();
    } catch {
      return json({ ok: false, status: "ROTATION_ALREADY_OPEN",
        error: "Request rotasi lain baru saja diaktifkan. Kunci lama tidak berubah." }, 409);
    }
    if ((changed.meta?.changes ?? 0) !== 1) {
      const latest = await db.prepare("SELECT rotation_status FROM ocde_device_key_rotations WHERE id = ?")
        .bind(rotationId).first<{ rotation_status: string }>();
      if (latest?.rotation_status !== "PENDING_OWNER_APPROVAL") {
        return fail("Permintaan rotasi berkonflik. Kunci aktif tidak diubah.", 409);
      }
    } else {
      await audit(db, null, device.merchant_id, device.store_id, deviceId,
        "DEVICE_KEY_ROTATION_REQUESTED", "SUCCESS", {
          actorType: "DEVICE", actorDeviceId: deviceId,
          reasonCode: "DUAL_KEY_POSSESSION_PROVED",
          credentialSerial: device.credential_serial ?? null,
          authorityEpoch: device.authority_epoch
        });
    }
    return json({ ok: true, rotationId, status: "PENDING_OWNER_APPROVAL" });
  }

  if (parts[0] === "device" && parts[1] === "key-rotation" && parts[2] === "prepare" && method === "POST") {
    const body = await readBody(request);
    const deviceId = stringField(body, "deviceId", 8, 128);
    const installationId = stringField(body, "installationId", 8, 128);
    const rotationId = stringField(body, "rotationId", 8, 128);
    const nonce = stringField(body, "nonce", 16, 128);
    const oldSignature = stringField(body, "oldSignatureDerBase64Url", 32, 512);
    const newSignature = stringField(body, "newSignatureDerBase64Url", 32, 512);
    const stored = await db.prepare(
      "SELECT * FROM ocde_devices WHERE id = ? AND installation_id = ? LIMIT 1"
    ).bind(deviceId, installationId).first<DeviceRow>();
    const device = stored ? await normalizeDeviceFingerprint(db, stored) : null;
    const rotation = await db.prepare(
      "SELECT * FROM ocde_device_key_rotations WHERE id = ? AND device_id = ? LIMIT 1"
    ).bind(rotationId, deviceId).first<Record<string, unknown>>();
    const now = Date.now();
    if (!device || !rotation || effectiveDeviceStatus(device) !== "APPROVED" ||
        rotation.installation_id !== installationId ||
        !["OWNER_APPROVED", "PREPARED"].includes(String(rotation.rotation_status)) ||
        rotation.old_key_fingerprint_sha256 !== device.public_key_fingerprint_sha256 ||
        !constantTimeEqual(await sha256Url(nonce), String(rotation.request_nonce_hash))) {
      return json({ ok: false, status: "ROTATION_OWNER_APPROVAL_PENDING",
        error: "Owner belum menyetujui rotasi, atau binding kunci telah berubah." }, 409);
    }
    const requestMessage = `BERKAH-POS-OCDE-KEY-ROTATION-REQUEST-V1|${deviceId}|${installationId}|${rotationId}|${rotation.old_key_fingerprint_sha256}|${rotation.new_key_fingerprint_sha256}|${nonce}`;
    if (!(await verifyDeviceProof(device.public_key_spki_b64, requestMessage, oldSignature)) ||
        !(await verifyDeviceProof(String(rotation.new_public_key_spki_b64), requestMessage, newSignature))) {
      return fail("Bukti dua kunci untuk proses prepare tidak valid.", 403);
    }

    const currentCandidateExpiry = Number(rotation.candidate_credential_expires_at_epoch_seconds ?? 0);
    if (rotation.rotation_status === "PREPARED" &&
        currentCandidateExpiry > Math.floor(now / 1000) &&
        typeof rotation.activation_nonce === "string" &&
        typeof rotation.candidate_credential_jws === "string") {
      return json({
        ok: true, status: "PREPARED", rotationId,
        credentialJws: rotation.candidate_credential_jws,
        credentialKeyId: rotation.candidate_credential_key_id,
        credentialSerial: rotation.candidate_credential_serial,
        credentialVersion: rotation.candidate_credential_version,
        credentialExpiresAtEpochSeconds: currentCandidateExpiry,
        deviceKeySha256: rotation.new_key_fingerprint_sha256,
        activationNonce: rotation.activation_nonce,
        activationIssuedAtEpochMillis: rotation.activation_issued_at_epoch_ms
      });
    }

    const activationNonce = randomToken(24);
    const issuedAtSeconds = Math.floor(now / 1000);
    const nextVersion = (device.credential_version ?? 0) + 1;
    const candidateDevice: DeviceRow = {
      ...device,
      public_key_spki_b64: String(rotation.new_public_key_spki_b64),
      public_key_fingerprint_sha256: String(rotation.new_key_fingerprint_sha256),
      credential_version: nextVersion
    };
    let keyId: string;
    let signedCandidate: IssuedDeviceCredential;
    try {
      keyId = configuredIssuerKeyId(env);
      signedCandidate = await issueDeviceCredential(
        env, candidateDevice, rotationId, activationNonce, issuedAtSeconds
      );
    } catch {
      return fail("Issuer tidak dapat menyiapkan credential pengganti. Kunci lama tetap aktif.", 503);
    }
    // Persist exactly the serial embedded by the signer as the JWS jti.
    const serial = signedCandidate.serial;
    const candidateJws = signedCandidate.jws;
    const expiresAtSeconds = issuedAtSeconds + DEVICE_CREDENTIAL_TTL_SECONDS;
    const saved = await db.prepare(`
      UPDATE ocde_device_key_rotations
      SET rotation_status = 'PREPARED', candidate_credential_jws = ?,
          candidate_credential_key_id = ?, candidate_credential_serial = ?,
          candidate_credential_version = ?, candidate_credential_expires_at_epoch_seconds = ?,
          activation_nonce_hash = ?, activation_nonce = ?, activation_issued_at_epoch_ms = ?,
          old_credential_serial = ?, old_credential_version = ?, updated_at_epoch_ms = ?
      WHERE id = ? AND device_id = ? AND rotation_status IN ('OWNER_APPROVED', 'PREPARED')
        AND old_key_fingerprint_sha256 = ?
        AND EXISTS (
          SELECT 1 FROM ocde_devices d WHERE d.id = ? AND d.installation_id = ?
            AND d.status = 'APPROVED' AND d.suspended_at_epoch_ms IS NULL
            AND d.public_key_fingerprint_sha256 = ?
            AND d.authority_epoch = ?
            AND d.credential_version = ?
            AND d.credential_serial IS ?
        )
    `).bind(
      candidateJws, keyId, serial, nextVersion, expiresAtSeconds,
      await sha256Url(activationNonce), activationNonce, now,
      device.credential_serial ?? null, device.credential_version ?? 0, now,
      rotationId, deviceId, device.public_key_fingerprint_sha256,
      deviceId, installationId, device.public_key_fingerprint_sha256,
      device.authority_epoch, device.credential_version ?? 0, device.credential_serial ?? null
    ).run();
    if ((saved.meta?.changes ?? 0) !== 1) {
      return fail("Prepare berkonflik dengan perubahan identity atau credential aktif.", 409);
    }
    await audit(db, null, device.merchant_id, device.store_id, deviceId,
      "DEVICE_KEY_ROTATION_PREPARED", "SUCCESS", {
        actorType: "DEVICE", actorDeviceId: deviceId,
        reasonCode: "OWNER_APPROVED_TWO_PHASE_PREPARE",
        credentialSerial: serial,
        authorityEpoch: device.authority_epoch
      });
    return json({
      ok: true, status: "PREPARED", rotationId,
      credentialJws: candidateJws,
      credentialKeyId: keyId,
      credentialSerial: serial,
      credentialVersion: nextVersion,
      credentialExpiresAtEpochSeconds: expiresAtSeconds,
      deviceKeySha256: candidateDevice.public_key_fingerprint_sha256,
      activationNonce,
      activationIssuedAtEpochMillis: now
    });
  }

  if (parts[0] === "device" && parts[1] === "key-rotation" && parts[2] === "activate" && method === "POST") {
    const body = await readBody(request);
    const deviceId = stringField(body, "deviceId", 8, 128);
    const installationId = stringField(body, "installationId", 8, 128);
    const rotationId = stringField(body, "rotationId", 8, 128);
    const activationNonce = stringField(body, "activationNonce", 16, 128);
    const oldSignature = stringField(body, "oldSignatureDerBase64Url", 32, 512);
    const newSignature = stringField(body, "newSignatureDerBase64Url", 32, 512);
    const stored = await db.prepare(
      "SELECT * FROM ocde_devices WHERE id = ? AND installation_id = ? LIMIT 1"
    ).bind(deviceId, installationId).first<DeviceRow>();
    const device = stored ? await normalizeDeviceFingerprint(db, stored) : null;
    const rotation = await db.prepare(
      "SELECT * FROM ocde_device_key_rotations WHERE id = ? AND device_id = ? LIMIT 1"
    ).bind(rotationId, deviceId).first<Record<string, unknown>>();
    const now = Date.now();
    if (!device || !rotation || rotation.installation_id !== installationId ||
        !["PREPARED", "ACTIVATED"].includes(String(rotation.rotation_status)) ||
        !constantTimeEqual(await sha256Url(activationNonce), String(rotation.activation_nonce_hash)) ||
        !Number.isSafeInteger(rotation.candidate_credential_expires_at_epoch_seconds) ||
        (rotation.rotation_status === "PREPARED" &&
          Number(rotation.candidate_credential_expires_at_epoch_seconds) <= Math.floor(now / 1000)) ||
        typeof rotation.candidate_credential_jws !== "string" ||
        typeof rotation.candidate_credential_serial !== "string") {
      return json({ ok: false, status: "ROTATION_CANDIDATE_EXPIRED",
        error: "Candidate credential tidak tersedia atau telah kedaluwarsa." }, 409);
    }
    const activationMessage = `BERKAH-POS-OCDE-KEY-ROTATION-ACTIVATE-V1|${deviceId}|${installationId}|${rotationId}|${rotation.new_key_fingerprint_sha256}|${rotation.candidate_credential_serial}|${activationNonce}`;
    const newKeyValid = await verifyDeviceProof(
      String(rotation.new_public_key_spki_b64), activationMessage, newSignature
    );
    if (!newKeyValid) return fail("Bukti kepemilikan kunci baru untuk aktivasi tidak valid.", 403);

    if (rotation.rotation_status === "PREPARED") {
      if (!device || effectiveDeviceStatus(device) !== "APPROVED" ||
          device.public_key_fingerprint_sha256 !== rotation.old_key_fingerprint_sha256 ||
          !(await verifyDeviceProof(device.public_key_spki_b64, activationMessage, oldSignature))) {
        return fail("Bukti kunci lama atau status perangkat tidak lagi valid; kunci lama tetap aktif.", 403);
      }
      const activated = await db.prepare(`
        UPDATE ocde_device_key_rotations
        SET rotation_status = 'ACTIVATED', activated_at_epoch_ms = ?, updated_at_epoch_ms = ?
        WHERE id = ? AND device_id = ? AND rotation_status = 'PREPARED'
          AND activation_nonce_hash = ?
          AND EXISTS (
            SELECT 1 FROM ocde_devices d
            WHERE d.id = ? AND d.installation_id = ? AND d.status = 'APPROVED'
              AND d.suspended_at_epoch_ms IS NULL
              AND d.public_key_fingerprint_sha256 = ?
              AND d.authority_epoch = ?
              AND d.credential_version = ?
              AND d.credential_serial IS ?
          )
      `).bind(
        now, now, rotationId, deviceId, rotation.activation_nonce_hash,
        deviceId, installationId, rotation.old_key_fingerprint_sha256,
        device.authority_epoch, rotation.old_credential_version ?? (device.credential_version ?? 0),
        rotation.old_credential_serial ?? null
      ).run();
      if ((activated.meta?.changes ?? 0) !== 1) {
        const latest = await db.prepare("SELECT rotation_status FROM ocde_device_key_rotations WHERE id = ?")
          .bind(rotationId).first<{ rotation_status: string }>();
        if (latest?.rotation_status !== "ACTIVATED") {
          return fail("Aktivasi berkonflik. Kunci lama tetap menjadi identitas aktif.", 409);
        }
      } else {
        await audit(db, null, device.merchant_id, device.store_id, deviceId,
          "DEVICE_KEY_ROTATION_ACTIVATED", "SUCCESS", {
            actorType: "DEVICE", actorDeviceId: deviceId,
            reasonCode: "ATOMIC_OLD_KEY_RETIREMENT",
            credentialSerial: String(rotation.candidate_credential_serial),
            authorityEpoch: device.authority_epoch
          });
      }
    }

    const activatedDevice = await db.prepare(
      "SELECT * FROM ocde_devices WHERE id = ? AND installation_id = ? LIMIT 1"
    ).bind(deviceId, installationId).first<DeviceRow>();
    if (!activatedDevice ||
        activatedDevice.public_key_fingerprint_sha256 !== rotation.new_key_fingerprint_sha256 ||
        activatedDevice.credential_serial !== rotation.candidate_credential_serial) {
      return fail("Hasil aktivasi tidak dapat diverifikasi.", 409);
    }
    const trustSnapshotJws = await issueTrustSnapshot(env, db, activatedDevice, rotationId, activationNonce);
    return json({
      ok: true, status: "ACTIVATED", rotationId,
      trustSnapshotIssuedAtEpochMillis: Math.floor(Date.now() / 1000) * 1000,
      credentialJws: rotation.candidate_credential_jws,
      credentialKeyId: rotation.candidate_credential_key_id,
      credentialSerial: rotation.candidate_credential_serial,
      credentialVersion: rotation.candidate_credential_version,
      deviceKeySha256: rotation.new_key_fingerprint_sha256,
      activationIssuedAtEpochMillis: rotation.activation_issued_at_epoch_ms,
      trustSnapshotJws
    });
  }

  if (parts[0] === "device" && parts[1] === "challenge" && method === "POST") {
    const body = await readBody(request);
    const deviceId = stringField(body, "deviceId", 8, 128);
    const installationId = stringField(body, "installationId", 8, 128);
    if (!validOpaqueId(deviceId) || !validOpaqueId(installationId)) return fail("Identitas perangkat tidak valid.");
    const device = await db.prepare("SELECT id, status, suspended_at_epoch_ms FROM ocde_devices WHERE id = ? AND installation_id = ? LIMIT 1")
      .bind(deviceId, installationId).first<{ id: string; status: string; suspended_at_epoch_ms: number | null }>();
    if (!device || effectiveDeviceStatus(device) !== "APPROVED") {
      return fail("Perangkat belum disetujui Owner atau tidak aktif.", 403);
    }
    const challengeId = crypto.randomUUID();
    const nonce = randomToken(24);
    const now = Date.now();
    await db.prepare(`
      INSERT INTO ocde_device_challenges
        (id, device_id, nonce_hash, created_at_epoch_ms, expires_at_epoch_ms, purpose, installation_id)
      VALUES (?, ?, ?, ?, ?, 'CREDENTIAL', ?)
    `).bind(challengeId, deviceId, await sha256Url(nonce), now, now + CHALLENGE_SECONDS * 1000, installationId).run();
    return json({
      ok: true, challengeId, nonce, issuedAtEpochMillis: now,
      expiresAtEpochMillis: now + CHALLENGE_SECONDS * 1000
    });
  }

  if (parts[0] === "device" && parts[1] === "credential" && method === "POST") {
    const body = await readBody(request);
    const deviceId = stringField(body, "deviceId", 8, 128);
    const installationId = stringField(body, "installationId", 8, 128);
    const challengeId = stringField(body, "challengeId", 8, 128);
    const nonce = stringField(body, "nonce", 16, 128);
    const signature = stringField(body, "signatureDerBase64Url", 32, 512);
    const storedDevice = await db.prepare("SELECT * FROM ocde_devices WHERE id = ? AND installation_id = ? LIMIT 1")
      .bind(deviceId, installationId).first<DeviceRow>();
    const device = storedDevice ? await normalizeDeviceFingerprint(db, storedDevice) : null;
    const challenge = await db.prepare(`
      SELECT id, device_id, nonce_hash, expires_at_epoch_ms, consumed_at_epoch_ms,
             installation_id, purpose
      FROM ocde_device_challenges WHERE id = ? AND device_id = ? LIMIT 1
    `).bind(challengeId, deviceId).first<{
      id: string; device_id: string; nonce_hash: string; expires_at_epoch_ms: number;
      consumed_at_epoch_ms: number | null; installation_id: string; purpose: string;
    }>();
    const now = Date.now();
    if (!device || !challenge || effectiveDeviceStatus(device) !== "APPROVED" ||
      challenge.purpose !== "CREDENTIAL" || challenge.installation_id !== installationId ||
      !constantTimeEqual(await sha256Url(nonce), challenge.nonce_hash)) {
      return fail("Bukti kepemilikan perangkat tidak valid.", 403);
    }
    if (challenge.consumed_at_epoch_ms === null && challenge.expires_at_epoch_ms <= now) {
      return json({
        ok: false,
        status: "CHALLENGE_EXPIRED",
        error: "Challenge belum dikonsumsi dan telah kedaluwarsa. Buat challenge baru."
      }, 410);
    }
    const credentialMessage = `BERKAH-POS-OCDE-CHALLENGE-V1|${deviceId}|${challengeId}|${nonce}`;
    if (!(await verifyDeviceProof(device.public_key_spki_b64, credentialMessage, signature))) {
      return fail("Tanda tangan perangkat tidak valid.", 403);
    }
    if (!env.OCDE_ISSUER_PRIVATE_JWK_JSON) {
      return fail("Issuer signing key belum dikonfigurasi. Credential tidak dirotasi.", 503);
    }

    const nowSeconds = Math.floor(now / 1000);
    if (challenge.consumed_at_epoch_ms !== null) {
      if (!canReturnIdempotentCredentialRetry({
        device, challenge, challengeId, installationId, nowSeconds
      })) {
        return json({
          ok: false,
          status: "ISSUANCE_RETRY_UNAVAILABLE",
          error: "Receipt issuance tidak lagi menunjuk ke credential aktif. Mulai challenge baru setelah memeriksa status perangkat."
        }, 409);
      }
      const trustSnapshotJws = await issueTrustSnapshot(env, db, device, challengeId, nonce);
      await audit(
        db, null, device.merchant_id, device.store_id, deviceId,
        "DEVICE_CREDENTIAL_RETRY_RETURNED", "SUCCESS",
        {
          actorType: "DEVICE",
          actorDeviceId: deviceId,
          reasonCode: "IDEMPOTENT_ISSUANCE_RETRY",
          credentialSerial: device.credential_serial,
          authorityEpoch: device.authority_epoch
        }
      );
      return json({
        ok: true,
        credentialJws: device.credential_jws,
        credentialKeyId: device.credential_key_id ?? env.OCDE_ISSUER_KEY_ID ?? "ocde-issuer-1",
        credentialSerial: device.credential_serial,
        credentialVersion: device.credential_version,
        deviceKeySha256: device.public_key_fingerprint_sha256,
        trustSnapshotJws
      });
    }

    if (!isCredentialRenewalDue({
      credentialExpiresAtEpochSeconds: device.credential_expires_at_epoch_seconds ?? 0,
      nowSeconds
    })) {
      return json({
        ok: false,
        status: "RENEWAL_NOT_DUE",
        error: "Credential masih berlaku. Renewal dibuka dalam 24 jam sebelum kedaluwarsa."
      }, 409);
    }

    const consumed = await db.prepare(`
      UPDATE ocde_device_challenges SET consumed_at_epoch_ms = ?
      WHERE id = ? AND device_id = ? AND purpose = 'CREDENTIAL'
        AND consumed_at_epoch_ms IS NULL AND expires_at_epoch_ms > ?
    `).bind(now, challengeId, deviceId, now).run();
    if ((consumed.meta?.changes ?? 0) !== 1) {
      return fail("Challenge credential sedang diproses. Ulangi permintaan yang sama untuk mengambil hasilnya.", 409);
    }

    const nextCredentialVersion = (device.credential_version ?? 0) + 1;
    const candidateDevice: DeviceRow = {
      ...device,
      credential_version: nextCredentialVersion
    };
    const expiresAtEpochSeconds = nowSeconds + DEVICE_CREDENTIAL_TTL_SECONDS;
    let issuedCredential: IssuedDeviceCredential;
    try {
      issuedCredential = await issueDeviceCredential(
        env, candidateDevice, challengeId, nonce, nowSeconds
      );
    } catch {
      return fail("Credential tidak dapat ditandatangani. Credential aktif sebelumnya tidak diubah.", 503);
    }
    // The database serial and credential jti must be the same issuer-generated value.
    const serial = issuedCredential.serial;
    const credential = issuedCredential.jws;
    const keyId = env.OCDE_ISSUER_KEY_ID!;

    const saved = await db.prepare(`
      UPDATE ocde_devices
      SET credential_serial = ?, credential_version = ?, credential_jws = ?,
          credential_key_id = ?, credential_challenge_id = ?,
          credential_expires_at_epoch_seconds = ?, updated_at_epoch_ms = ?
      WHERE id = ? AND installation_id = ? AND merchant_id = ? AND store_id = ?
        AND status = 'APPROVED' AND suspended_at_epoch_ms IS NULL
        AND credential_version = ? AND authority_epoch = ? AND device_role = ?
        AND public_key_fingerprint_sha256 = ? AND credential_serial IS ?
    `).bind(
      serial, nextCredentialVersion, credential, keyId, challengeId,
      expiresAtEpochSeconds, now, deviceId, installationId, device.merchant_id,
      device.store_id, device.credential_version ?? 0, device.authority_epoch,
      device.device_role, device.public_key_fingerprint_sha256, device.credential_serial ?? null
    ).run();
    if ((saved.meta?.changes ?? 0) !== 1) {
      return fail("Status, public key, role, atau authority epoch berubah selama renewal. Credential lama tidak ditimpa.", 409);
    }

    const trustSnapshotJws = await issueTrustSnapshot(env, db, candidateDevice, challengeId, nonce);
    await audit(
      db, null, device.merchant_id, device.store_id, deviceId,
      device.credential_serial ? "DEVICE_CREDENTIAL_RENEWED" : "DEVICE_CREDENTIAL_ISSUED",
      "SUCCESS",
      {
        actorType: "DEVICE",
        actorDeviceId: deviceId,
        reasonCode: device.credential_serial ? "APPROVED_DEVICE_RENEWAL" : "APPROVED_DEVICE_INITIAL_ISSUANCE",
        credentialSerial: serial,
        authorityEpoch: device.authority_epoch
      }
    );
    return json({
      ok: true,
      credentialJws: credential,
      credentialKeyId: keyId,
      credentialSerial: serial,
      credentialVersion: nextCredentialVersion,
      deviceKeySha256: candidateDevice.public_key_fingerprint_sha256,
      trustSnapshotJws
    });
  }
 
  if (parts[0] === "invitations" && parts.length === 3 && parts[2] === "revoke" && method === "POST") {
    const invitationId = parts[1];
    if (!/^[A-Za-z0-9_-]{43}$/.test(invitationId)) return fail("Undangan tidak ditemukan atau Anda tidak memiliki hak Owner.", 404);
    const invitation = await db.prepare(
      "SELECT merchant_id, store_id FROM ocde_enrollment_invites WHERE token_hash = ? LIMIT 1"
    ).bind(invitationId).first<{ merchant_id: string; store_id: string }>();
    if (!invitation) return fail("Undangan tidak ditemukan atau Anda tidak memiliki hak Owner.", 404);
    const owner = await requireOwner(request, env, invitation.merchant_id, true);
    if (!owner) return fail("Undangan tidak ditemukan atau Anda tidak memiliki hak Owner.", 404);
    const result = await db.prepare(`
      UPDATE ocde_enrollment_invites SET status = 'REVOKED'
      WHERE token_hash = ? AND status = 'ISSUED' AND expires_at_epoch_ms > ?
    `).bind(invitationId, Date.now()).run();
    if ((result.meta?.changes ?? 0) !== 1) return fail("Undangan sudah diklaim, kedaluwarsa, atau sebelumnya dibatalkan.", 409);
    await audit(db, owner.id, invitation.merchant_id, invitation.store_id, null, "DEVICE_INVITATION_REVOKED", "SUCCESS");
    return json({ ok: true, status: "REVOKED" });
  }

  const needsSession = !(method === "GET" && parts[0] === "session");
  const session = await getAdminSession(request, env, needsSession && method !== "GET");
  if (!session) return fail("Autentikasi atau verifikasi CSRF diperlukan.", 401);

  if (parts[0] === "session" && method === "GET") {
    return json({ ok: true, user: { id: session.id, email: session.email, role: session.role } });
  }
  if (parts[0] === "logout" && method === "POST") {
    const rawSession = getCookie(request, "__Host-ocde_session");
    if (rawSession) await db.prepare("DELETE FROM ocde_admin_sessions WHERE session_hash = ?")
      .bind(await sha256Url(rawSession)).run();
    const headers = new Headers();
    clearCookies(headers);
    return json({ ok: true }, 200, headers);
  }

  if (parts[0] === "licences" && parts.length === 1 && method === "POST") {
    if (session.role !== "PLATFORM_ADMIN") {
      return fail("Penerbitan lisensi hanya tersedia untuk Application Owner.", 404);
    }
    const body = await readBody(request);
    const issued = await issueLicence({ db, actor: session, input: body });
    await audit(db, session.id, issued.merchantId, null, null,
      "LICENCE_ISSUED", "SUCCESS", { reasonCode: "OWNER_MANUAL_ISSUANCE" });
    return json({
      ok: true,
      licenceId: issued.licenceId,
      merchantId: issued.merchantId,
      storeGrants: issued.storeGrants,
      status: issued.status,
      activationReference: issued.activationReference,
      activationSecret: issued.activationSecret,
      activationSecretExpiresAtEpochMs: issued.activationSecretExpiresAtEpochMs,
      delivery: "ONE_TIME_RESPONSE",
      notice: "Rahasia aktivasi hanya ditampilkan pada respons penerbitan ini. Salin dan kirim melalui kanal yang dipilih Application Owner; jangan masukkan ke tiket atau log."
    }, 201);
  }

  if (parts[0] === "licences" && parts.length === 4 &&
      parts[2] === "activation" && parts[3] === "reissue" && method === "POST") {
    if (session.role !== "PLATFORM_ADMIN") {
      return fail("Penerbitan ulang rahasia lisensi hanya tersedia untuk Application Owner.", 404);
    }
    const licenceId = parts[1];
    const body = await readBody(request);
    const licence = await db.prepare(
      "SELECT merchant_id FROM ocde_licences WHERE id = ? LIMIT 1"
    ).bind(licenceId).first<{ merchant_id: string }>();
    if (!licence) return fail("Lisensi tidak ditemukan.", 404);
    const issued = await reissueActivationChallenge({
      db,
      actor: session,
      licenceId,
      activationSecretExpiresAtEpochMs: body.activationSecretExpiresAtEpochMs
    });
    await audit(db, session.id, licence.merchant_id, null, null,
      "LICENCE_ACTIVATION_SECRET_REISSUED", "SUCCESS", {
        reasonCode: "OWNER_REISSUED_ACTIVATION_SECRET"
      });
    return json({
      ok: true,
      licenceId: issued.licenceId,
      activationReference: issued.activationReference,
      activationSecret: issued.activationSecret,
      activationSecretExpiresAtEpochMs: issued.activationSecretExpiresAtEpochMs,
      delivery: "ONE_TIME_RESPONSE",
      notice: "Rahasia sebelumnya telah disupersede. Rahasia baru hanya ditampilkan pada respons ini."
    }, 201);
  }

  if (parts[0] === "licences" && parts.length === 3 &&
      parts[2] === "revoke" && method === "POST") {
    if (session.role !== "PLATFORM_ADMIN") {
      return fail("Pencabutan lisensi hanya tersedia untuk Application Owner.", 404);
    }
    const licenceId = parts[1];
    const body = await readBody(request);
    const revoked = await revokeLicence({
      db,
      actor: session,
      licenceId,
      expectedStateVersion: body.expectedStateVersion,
      reasonCode: body.reasonCode
    });
    const licence = await db.prepare(
      "SELECT merchant_id FROM ocde_licences WHERE id = ? LIMIT 1"
    ).bind(licenceId).first<{ merchant_id: string }>();
    await audit(db, session.id, licence?.merchant_id ?? null, null, null,
      "LICENCE_REVOKED", "SUCCESS", { reasonCode: String(body.reasonCode ?? "") });
    return json({ ok: true, ...revoked });
  }

  if (parts[0] === "merchants" && parts.length === 1 && method === "GET") {
    if (session.role !== "PLATFORM_ADMIN") {
      return fail("Daftar tenant hanya tersedia untuk administrator platform.", 404);
    }
    const rows = await db.prepare(
      "SELECT id, display_name, status, created_at_epoch_ms FROM ocde_merchants ORDER BY display_name"
    ).all<Record<string, unknown>>();
    return json({ ok: true, merchants: rows.results ?? [] });
  }
  if (parts[0] === "merchants" && parts.length === 3 && parts[2] === "stores" && method === "GET") {
    const merchantId = parts[1];
    const reader = await requireMerchantAccess(request, env, merchantId, "READ_STATUS", false);
    if (!reader) return fail("Usaha tidak ditemukan atau Anda tidak memiliki akses.", 404);
    const owner = await requireOwner(request, env, merchantId, false);
    const rows = await db.prepare(`
      SELECT id, display_name, status, created_at_epoch_ms
      FROM ocde_stores
      WHERE merchant_id = ?
      ORDER BY display_name COLLATE NOCASE, created_at_epoch_ms
    `).bind(merchantId).all<Record<string, unknown>>();
    return json({ ok: true, stores: rows.results ?? [], canManageDevices: Boolean(owner) });
  }

  if (parts[0] === "merchants" && method === "POST") {
    if (session.role !== "PLATFORM_ADMIN") {
      return fail("Pembuatan tenant hanya tersedia untuk administrator platform.", 404);
    }
    const body = await readBody(request);
    const name = stringField(body, "displayName", 2, 120);
    const merchantId = crypto.randomUUID().replace(/-/g, "");
    const now = Date.now();
    await db.batch([
      db.prepare(`
        INSERT INTO ocde_merchants (id, display_name, status, created_by_admin_id, created_at_epoch_ms, updated_at_epoch_ms)
        VALUES (?, ?, 'ACTIVE', ?, ?, ?)
      `).bind(merchantId, name, session.id, now, now),
      db.prepare(`
        INSERT INTO ocde_owner_memberships (admin_user_id, merchant_id, role, created_at_epoch_ms)
        VALUES (?, ?, 'OWNER', ?)
      `).bind(session.id, merchantId, now)
    ]);
    await audit(db, session.id, merchantId, null, null, "MERCHANT_CREATED", "SUCCESS");
    return json({ ok: true, merchantId, displayName: name }, 201);
  }

  if (parts[0] === "stores" && parts.length === 1 && method === "POST") {
    const body = await readBody(request);
    const merchantId = stringField(body, "merchantId", 8, 128);
    const name = stringField(body, "displayName", 2, 120);
    const city = typeof body.cityLabel === "string" ? body.cityLabel.slice(0, 80) : null;
    const owner = await requireOwner(request, env, merchantId, true);
    if (!owner) return fail("Usaha tidak ditemukan atau Anda tidak memiliki hak Owner.", 404);
    const storeId = crypto.randomUUID().replace(/-/g, "");
    const now = Date.now();
    await db.prepare(`
      INSERT INTO ocde_stores (id, merchant_id, display_name, city_label, status, authority_epoch, created_at_epoch_ms, updated_at_epoch_ms)
      VALUES (?, ?, ?, ?, 'ACTIVE', 0, ?, ?)
    `).bind(storeId, merchantId, name, city, now, now).run();
    await audit(db, owner.id, merchantId, storeId, null, "STORE_CREATED", "SUCCESS");
    return json({ ok: true, storeId, merchantId }, 201);
  }

  if (parts[0] === "stores" && parts.length === 2 && parts[2] === undefined && method === "GET") {
    const store = await db.prepare(`
      SELECT s.id, s.merchant_id, s.display_name, s.status,
             s.authority_device_id, s.authority_epoch
      FROM ocde_stores s
      WHERE s.id = ? LIMIT 1
    `).bind(parts[1]).first<{
      id: string; merchant_id: string; display_name: string; status: string;
      authority_device_id: string | null; authority_epoch: number;
    }>();
    if (!store) return fail("Toko tidak ditemukan atau Anda tidak memiliki akses.", 404);
    const reader = await requireMerchantAccess(request, env, store.merchant_id, "READ_STATUS", false);
    if (!reader) return fail("Toko tidak ditemukan atau Anda tidak memiliki akses.", 404);
    const owner = await requireOwner(request, env, store.merchant_id, false);
    const rows = await db.prepare(`
      SELECT d.id, d.display_label, d.device_role, d.status, d.suspended_at_epoch_ms,
             d.public_key_fingerprint_sha256, d.protocol_version, d.claimed_at_epoch_ms,
             d.approved_at_epoch_ms, d.revoked_at_epoch_ms,
             d.last_signed_status_checkin_at_epoch_ms, d.credential_expires_at_epoch_seconds,
             d.authority_epoch, s.authority_device_id,
             r.id AS key_rotation_id, r.rotation_status AS key_rotation_status,
             r.new_key_fingerprint_sha256 AS pending_key_fingerprint_sha256
      FROM ocde_devices d
      JOIN ocde_stores s ON s.id = d.store_id AND s.merchant_id = d.merchant_id
      LEFT JOIN ocde_device_key_rotations r ON r.id = (
        SELECT r2.id FROM ocde_device_key_rotations r2
        WHERE r2.device_id = d.id
        ORDER BY CASE
          WHEN r2.rotation_status IN ('PENDING_OWNER_APPROVAL', 'OWNER_APPROVED', 'PREPARED') THEN 0
          WHEN r2.rotation_status <> 'CHALLENGE_ISSUED' THEN 1
          ELSE 2
        END, r2.created_at_epoch_ms DESC
        LIMIT 1
      )
      WHERE d.store_id = ? ORDER BY d.created_at_epoch_ms DESC
    `).bind(store.id).all<Record<string, unknown>>();
    return json({
      ok: true,
      store: {
        storeId: store.id,
        merchantId: store.merchant_id,
        displayName: store.display_name,
        status: store.status,
        authorityDeviceId: store.authority_device_id,
        authorityEpoch: store.authority_epoch
      },
      canManageDevices: Boolean(owner),
      devices: (rows.results ?? []).map(publicDevice)
    });
  }

  if (parts[0] === "stores" && parts[2] === "invitations" && method === "POST") {
    const storeId = parts[1];
    const body = await readBody(request);
    const displayLabel = stringField(body, "displayLabel", 1, 64);
    const role = stringField(body, "role", 1, 32);
    if (role !== "INVENTORY_AUTHORITY" && role !== "POS_REPLICA") return fail("Peran terminal tidak valid.");
    const store = await db.prepare(`
      SELECT s.id, s.merchant_id, s.display_name AS store_display_name,
             m.display_name AS merchant_display_name, s.authority_device_id
      FROM ocde_stores s JOIN ocde_merchants m ON m.id = s.merchant_id
      WHERE s.id = ?
    `).bind(storeId).first<{
      id: string; merchant_id: string; store_display_name: string;
      merchant_display_name: string; authority_device_id: string | null;
    }>();
    if (!store) return fail("Toko tidak ditemukan atau Anda tidak memiliki hak Owner.", 404);
    const owner = await requireOwner(request, env, store.merchant_id, true);
    if (!owner) return fail("Toko tidak ditemukan atau Anda tidak memiliki hak Owner.", 404);
    if (role === "INVENTORY_AUTHORITY" && store.authority_device_id) {
      return fail("Toko sudah memiliki Inventory Authority. Gunakan proses handover.", 409);
    }
    const rawToken = randomToken(32);
    const tokenHash = await sha256Url(rawToken);
    const now = Date.now();
    const expiresAt = now + INVITE_SECONDS * 1000;
    await db.prepare(`
      INSERT INTO ocde_enrollment_invites
        (token_hash, merchant_id, store_id, intended_role, display_label, created_by_admin_id,
         created_at_epoch_ms, expires_at_epoch_ms, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ISSUED')
    `).bind(tokenHash, store.merchant_id, store.id, role, displayLabel, owner.id, now, expiresAt).run();
    await audit(db, owner.id, store.merchant_id, store.id, null, "DEVICE_INVITATION_ISSUED", "SUCCESS");
    return json({
      ok: true,
      invitationId: tokenHash,
      qrPayload: `berkahpos://enroll?v=1&token=${rawToken}`,
      merchantLabel: store.merchant_display_name,
      storeLabel: store.store_display_name,
      storeId: store.id,
      deviceLabel: displayLabel,
      role,
      expiresAtEpochMillis: expiresAt
    }, 201);
  }
  if (parts[0] === "devices" && parts.length === 5 &&
      parts[2] === "key-rotation" && method === "POST") {
    const deviceId = parts[1];
    const rotationId = parts[3];
    const action = parts[4];
    if (action !== "approve" && action !== "deny") return fail("Aksi rotasi tidak dikenal.", 404);
    const device = await db.prepare("SELECT * FROM ocde_devices WHERE id = ? LIMIT 1")
      .bind(deviceId).first<DeviceRow>();
    const rotation = await db.prepare(
      "SELECT * FROM ocde_device_key_rotations WHERE id = ? AND device_id = ? LIMIT 1"
    ).bind(rotationId, deviceId).first<Record<string, unknown>>();
    if (!device || !rotation) return fail("Permintaan rotasi tidak ditemukan atau Anda tidak memiliki hak Owner.", 404);
    const owner = await requireOwner(request, env, device.merchant_id, true);
    if (!owner) return fail("Permintaan rotasi tidak ditemukan atau Anda tidak memiliki hak Owner.", 404);
    if (rotation.rotation_status !== "PENDING_OWNER_APPROVAL") {
      return fail("Permintaan rotasi tidak lagi menunggu keputusan Owner.", 409);
    }
    if (device.status !== "APPROVED" || device.suspended_at_epoch_ms !== null ||
        device.installation_id !== rotation.installation_id ||
        device.public_key_fingerprint_sha256 !== rotation.old_key_fingerprint_sha256) {
      return fail("Identitas atau status terminal berubah. Rotasi ini tidak dapat disetujui.", 409);
    }
    const now = Date.now();
    const nextStatus = action === "approve" ? "OWNER_APPROVED" : "DENIED";
    const changed = await db.prepare(`
      UPDATE ocde_device_key_rotations
      SET rotation_status = ?, approved_by_admin_id = ?, approved_at_epoch_ms = ?,
          updated_at_epoch_ms = ?
      WHERE id = ? AND device_id = ? AND merchant_id = ? AND store_id = ?
        AND rotation_status = 'PENDING_OWNER_APPROVAL'
        AND installation_id = ? AND old_key_fingerprint_sha256 = ?
        AND EXISTS (
          SELECT 1 FROM ocde_devices current_device
          WHERE current_device.id = ? AND current_device.merchant_id = ?
            AND current_device.store_id = ? AND current_device.installation_id = ?
            AND current_device.status = 'APPROVED'
            AND current_device.suspended_at_epoch_ms IS NULL
            AND current_device.public_key_fingerprint_sha256 = ?
        )
    `).bind(
      nextStatus, owner.id, now, now, rotationId, deviceId,
      device.merchant_id, device.store_id, rotation.installation_id,
      rotation.old_key_fingerprint_sha256, deviceId, device.merchant_id,
      device.store_id, rotation.installation_id, rotation.old_key_fingerprint_sha256
    ).run();
    if ((changed.meta?.changes ?? 0) !== 1) {
      return fail("Keputusan Owner berkonflik dengan perubahan rotasi lainnya.", 409);
    }
    await audit(db, owner.id, device.merchant_id, device.store_id, deviceId,
      action === "approve" ? "DEVICE_KEY_ROTATION_OWNER_APPROVED" : "DEVICE_KEY_ROTATION_OWNER_DENIED",
      "SUCCESS", {
        actorType: "ADMIN",
        reasonCode: action === "approve" ? "EXPLICIT_OWNER_APPROVAL" : "EXPLICIT_OWNER_DENIAL",
        credentialSerial: device.credential_serial ?? null,
        authorityEpoch: device.authority_epoch
      });
    return json({ ok: true, rotationId, status: nextStatus });
  }

  if (parts[0] === "devices" && parts.length === 3 && method === "POST") {
    const deviceId = parts[1];
    const action = parts[2];
    const device = await db.prepare("SELECT * FROM ocde_devices WHERE id = ?")
      .bind(deviceId).first<DeviceRow>();
    if (!device) return fail("Perangkat tidak ditemukan atau Anda tidak memiliki hak Owner.", 404);
    const owner = await requireOwner(request, env, device.merchant_id, true);
    if (!owner) return fail("Perangkat tidak ditemukan atau Anda tidak memiliki hak Owner.", 404);
    const now = Date.now();
    if (action === "rename") {
      if (!["PENDING_APPROVAL", "APPROVED", "SUSPENDED"].includes(effectiveDeviceStatus(device)) ||
          !["INVENTORY_AUTHORITY", "POS_REPLICA"].includes(device.device_role)) {
        return fail("Label terminal tidak dapat diubah karena status atau peran perangkat tidak dikenali.", 409);
      }
      const body = await readBody(request);
      const displayLabel = stringField(body, "displayLabel", 1, 64);
      const changed = await db.prepare(`
        UPDATE ocde_devices
        SET display_label = ?, updated_at_epoch_ms = ?
        WHERE id = ? AND merchant_id = ? AND store_id = ?
          AND status IN ('PENDING_APPROVAL', 'APPROVED')
      `).bind(displayLabel, now, deviceId, device.merchant_id, device.store_id).run();
      if ((changed.meta?.changes ?? 0) !== 1) {
        return fail("Label perangkat tidak dapat diubah pada status saat ini.", 409);
      }
      await audit(db, owner.id, device.merchant_id, device.store_id, deviceId,
        "DEVICE_LABEL_RENAMED", "SUCCESS", {
          reasonCode: "OWNER_RENAMED_DEVICE_LABEL",
          authorityEpoch: device.authority_epoch
        });
      return json({ ok: true, deviceId, displayLabel });
    }
    if (action === "assign-replica") {
      if (!["PENDING_APPROVAL", "APPROVED"].includes(effectiveDeviceStatus(device))) {
        return fail("Hanya perangkat pending atau approved yang dapat diberi peran POS Replica.", 409);
      }
      const store = await db.prepare(`
        SELECT authority_device_id, authority_epoch
        FROM ocde_stores WHERE id = ? AND merchant_id = ?
      `).bind(device.store_id, device.merchant_id)
        .first<{ authority_device_id: string | null; authority_epoch: number }>();
      if (!store) return fail("Toko tidak ditemukan.", 404);
      if (store.authority_device_id === deviceId) {
        return fail("Inventory Authority aktif harus dipindahkan melalui handover sebelum menjadi POS Replica.", 409);
      }
      if (device.device_role === "POS_REPLICA") {
        return fail("Perangkat sudah memiliki peran POS Replica.", 409);
      }
      const changed = await db.prepare(`
        UPDATE ocde_devices
        SET device_role = 'POS_REPLICA',
            authority_epoch = ?,
            credential_jws = NULL,
            credential_key_id = NULL,
            credential_serial = NULL,
            credential_expires_at_epoch_seconds = NULL,
            credential_challenge_id = NULL,
            updated_at_epoch_ms = ?
        WHERE id = ? AND merchant_id = ? AND store_id = ?
          AND status IN ('PENDING_APPROVAL', 'APPROVED')
          AND suspended_at_epoch_ms IS NULL
          AND device_role = 'INVENTORY_AUTHORITY'
          AND EXISTS (
            SELECT 1 FROM ocde_stores s
            WHERE s.id = ? AND s.merchant_id = ?
              AND s.authority_device_id IS NOT ?
              AND s.authority_epoch = ?
          )
      `).bind(
        store.authority_epoch, now, deviceId, device.merchant_id, device.store_id,
        device.store_id, device.merchant_id, deviceId, store.authority_epoch
      ).run();
      if ((changed.meta?.changes ?? 0) !== 1) {
        return fail("Peran perangkat berubah. Muat ulang registri sebelum mencoba kembali.", 409);
      }
      await audit(db, owner.id, device.merchant_id, device.store_id, deviceId,
        "DEVICE_ROLE_ASSIGNED_REPLICA", "SUCCESS", {
          reasonCode: "OWNER_ASSIGNED_POS_REPLICA",
          credentialSerial: device.credential_serial ?? null,
          authorityEpoch: store.authority_epoch
        });
      return json({ ok: true, deviceId, role: "POS_REPLICA", authorityEpoch: store.authority_epoch });
    }
    if (action === "approve") {
      if (device.status !== "PENDING_APPROVAL") return fail("Status perangkat tidak lagi menunggu persetujuan.", 409);
      const isAuthority = device.device_role === "INVENTORY_AUTHORITY";
      const store = await db.prepare("SELECT authority_device_id, authority_epoch FROM ocde_stores WHERE id = ? AND merchant_id = ?")
        .bind(device.store_id, device.merchant_id)
        .first<{ authority_device_id: string | null; authority_epoch: number }>();
      if (!store) return fail("Toko tidak ditemukan.", 404);
      if (isAuthority && store.authority_device_id) return fail("Inventory Authority sudah ditetapkan. Gunakan proses handover.", 409);
      if (!isAuthority && !store.authority_device_id) {
        return fail("Setujui Inventory Authority toko terlebih dahulu sebelum menyetujui POS Replica.", 409);
      }

      // A single conditional UPDATE wins the pending->approved race. The D1 trigger in
      // migration 0004 atomically assigns the first Authority and increments its epoch.
      // Replicas inherit the store's current epoch in this same approval write.
      const approved = await db.prepare(`
        UPDATE ocde_devices
        SET status = 'APPROVED', approved_at_epoch_ms = ?, approved_by_admin_id = ?,
            authority_epoch = (SELECT authority_epoch FROM ocde_stores WHERE id = ? AND merchant_id = ?),
            updated_at_epoch_ms = ?
        WHERE id = ? AND merchant_id = ? AND store_id = ? AND status = 'PENDING_APPROVAL'
          AND device_role = ?
          AND EXISTS (
            SELECT 1 FROM ocde_stores s
            WHERE s.id = ? AND s.merchant_id = ?
              AND (
                (? = 'INVENTORY_AUTHORITY' AND s.authority_device_id IS NULL)
                OR (
                  ? = 'POS_REPLICA' AND EXISTS (
                    SELECT 1 FROM ocde_devices active_authority
                    WHERE active_authority.id = s.authority_device_id
                      AND active_authority.merchant_id = s.merchant_id
                      AND active_authority.store_id = s.id
                      AND active_authority.status = 'APPROVED'
                      AND active_authority.device_role = 'INVENTORY_AUTHORITY'
                      AND active_authority.suspended_at_epoch_ms IS NULL
                  )
                )
              )
          )
      `).bind(
        now, owner.id, device.store_id, device.merchant_id, now,
        deviceId, device.merchant_id, device.store_id, device.device_role,
        device.store_id, device.merchant_id, device.device_role, device.device_role
      ).run();
      if ((approved.meta?.changes ?? 0) !== 1) {
        return fail("Persetujuan berkonflik. Perangkat sudah diproses oleh tindakan Owner lain.", 409);
      }
      const currentStore = await db.prepare("SELECT authority_device_id, authority_epoch FROM ocde_stores WHERE id = ? AND merchant_id = ?")
        .bind(device.store_id, device.merchant_id).first<{ authority_device_id: string | null; authority_epoch: number }>();
      if (isAuthority && currentStore?.authority_device_id !== deviceId) {
        return fail("Penetapan Inventory Authority tidak dapat diverifikasi.", 409);
      }
      const epoch = currentStore?.authority_epoch ?? device.authority_epoch;
      await audit(db, owner.id, device.merchant_id, device.store_id, deviceId, "DEVICE_APPROVED", "SUCCESS", {
        reasonCode: "OWNER_APPROVED",
        authorityEpoch: epoch
      });
      return json({ ok: true, deviceId, status: "APPROVED", authorityEpoch: epoch });
    }
    if (action === "deny") {
      if (device.status !== "PENDING_APPROVAL") return fail("Perangkat bukan pending approval.", 409);
      const denied = await db.prepare("UPDATE ocde_devices SET status = 'DENIED', updated_at_epoch_ms = ? WHERE id = ? AND merchant_id = ? AND store_id = ? AND status = 'PENDING_APPROVAL'")
        .bind(now, deviceId, device.merchant_id, device.store_id).run();
      if ((denied.meta?.changes ?? 0) !== 1) return fail("Pendaftaran sudah diproses oleh tindakan Owner lain.", 409);
      await audit(db, owner.id, device.merchant_id, device.store_id, deviceId, "DEVICE_DENIED", "SUCCESS");
      return json({ ok: true, deviceId, status: "DENIED" });
    }
    if (action === "suspend") {
      if (effectiveDeviceStatus(device) !== "APPROVED") {
        return fail("Hanya perangkat approved yang dapat ditangguhkan.", 409);
      }
      const store = await db.prepare("SELECT authority_device_id FROM ocde_stores WHERE id = ?")
        .bind(device.store_id).first<{ authority_device_id: string | null }>();
      if (store?.authority_device_id === deviceId) {
        return fail("Lakukan authority handover sebelum menangguhkan Inventory Authority.", 409);
      }
      const suspended = await db.prepare(`
        UPDATE ocde_devices
        SET suspended_at_epoch_ms = ?, suspended_by_admin_id = ?, credential_jws = NULL,
            credential_expires_at_epoch_seconds = NULL, credential_challenge_id = NULL,
            updated_at_epoch_ms = ?
        WHERE id = ? AND merchant_id = ? AND store_id = ? AND status = 'APPROVED'
          AND suspended_at_epoch_ms IS NULL
          AND EXISTS (
            SELECT 1 FROM ocde_stores s
            WHERE s.id = ? AND s.merchant_id = ?
              AND s.authority_device_id IS NOT ?
          )
      `).bind(
        now, owner.id, now, deviceId, device.merchant_id, device.store_id,
        device.store_id, device.merchant_id, deviceId
      ).run();
      if ((suspended.meta?.changes ?? 0) !== 1) return fail("Status perangkat berubah. Muat ulang daftar perangkat.", 409);
      const trustState = await db.prepare(
        "SELECT trust_version FROM ocde_stores WHERE id = ? AND merchant_id = ?"
      ).bind(device.store_id, device.merchant_id).first<{ trust_version: number }>();
      if (!trustState) throw new Error("Store revocation version is unavailable.");
      await audit(db, owner.id, device.merchant_id, device.store_id, deviceId, "DEVICE_SUSPENDED", "SUCCESS", {
        reasonCode: "OWNER_SUSPENDED_TERMINAL",
        credentialSerial: device.credential_serial ?? null,
        authorityEpoch: device.authority_epoch,
        credentialAuthorityEpoch: device.authority_epoch,
        revocationVersion: trustState.trust_version,
        deviceKeySha256: device.public_key_fingerprint_sha256,
        installationId: device.installation_id,
        effectiveAtEpochMillis: now
      });
      return json({ ok: true, deviceId, status: "SUSPENDED" });
    }
    if (action === "resume") {
      if (effectiveDeviceStatus(device) !== "SUSPENDED") {
        return fail("Perangkat tidak sedang ditangguhkan.", 409);
      }
      const resumed = await db.prepare(`
        UPDATE ocde_devices
        SET suspended_at_epoch_ms = NULL, suspended_by_admin_id = NULL,
            credential_jws = NULL, credential_key_id = NULL, credential_serial = NULL,
            credential_expires_at_epoch_seconds = NULL, credential_challenge_id = NULL,
            updated_at_epoch_ms = ?
        WHERE id = ? AND merchant_id = ? AND store_id = ? AND status = 'APPROVED'
          AND suspended_at_epoch_ms IS NOT NULL
      `).bind(now, deviceId, device.merchant_id, device.store_id).run();
      if ((resumed.meta?.changes ?? 0) !== 1) return fail("Status perangkat berubah. Muat ulang daftar perangkat.", 409);
      await audit(db, owner.id, device.merchant_id, device.store_id, deviceId, "DEVICE_RESUMED", "SUCCESS", {
        reasonCode: "OWNER_RESUMED_REISSUANCE_REQUIRED",
        credentialSerial: device.credential_serial ?? null,
        authorityEpoch: device.authority_epoch
      });
      return json({ ok: true, deviceId, status: "APPROVED", credentialRotationRequired: true });
    }
    if (action === "revoke") {
      if (!["APPROVED", "SUSPENDED"].includes(effectiveDeviceStatus(device))) {
        return fail("Hanya perangkat approved atau suspended yang dapat dicabut.", 409);
      }
      const body = await readBody(request);
      const requestedReason = typeof body.reasonCode === "string"
        ? body.reasonCode
        : "OWNER_REVOKED_TERMINAL";
      const allowedOwnerReasons = new Set([
        "OWNER_REVOKED_TERMINAL", "DEVICE_LOST", "DEVICE_REPLACED",
        "SECURITY_COMPROMISE", "POLICY_VIOLATION"
      ]);
      if (!allowedOwnerReasons.has(requestedReason) ||
          !/^[a-f0-9]{64}$/.test(device.public_key_fingerprint_sha256 ?? "") ||
          ((device.credential_version ?? 0) > 0 &&
            (typeof device.credential_serial !== "string" ||
              !/^[A-Za-z0-9_-]{32,64}$/.test(device.credential_serial)))) {
        return fail("Binding atau reason code revocation tidak valid.", 409);
      }
      const store = await db.prepare(
        "SELECT authority_device_id FROM ocde_stores WHERE id = ? AND merchant_id = ?"
      ).bind(device.store_id, device.merchant_id)
        .first<{ authority_device_id: string | null }>();
      if (!store) return fail("Toko tidak ditemukan.", 404);
      if (store.authority_device_id === deviceId) {
        return fail("Lakukan authority handover sebelum mencabut perangkat Inventory Authority.", 409);
      }
      const revoked = await db.prepare(`
        UPDATE ocde_devices
        SET status = 'REVOKED', revoked_at_epoch_ms = ?, revoked_by_admin_id = ?,
            revocation_reason_code = ?, revocation_effective_at_epoch_ms = ?,
            revocation_version = NULL, credential_jws = NULL,
            credential_expires_at_epoch_seconds = NULL, credential_challenge_id = NULL,
            updated_at_epoch_ms = ?
        WHERE id = ? AND merchant_id = ? AND store_id = ? AND status IN ('APPROVED', 'SUSPENDED')
          AND EXISTS (
            SELECT 1 FROM ocde_stores s
            WHERE s.id = ? AND s.merchant_id = ?
              AND s.authority_device_id IS NOT ?
          )
      `).bind(
        now, owner.id, requestedReason, now, now,
        deviceId, device.merchant_id, device.store_id,
        device.store_id, device.merchant_id, deviceId
      ).run();
      if ((revoked.meta?.changes ?? 0) !== 1) return fail("Status perangkat berubah. Muat ulang daftar perangkat.", 409);
      const trustState = await db.prepare(
        "SELECT trust_version FROM ocde_stores WHERE id = ? AND merchant_id = ?"
      ).bind(device.store_id, device.merchant_id).first<{ trust_version: number }>();
      if (!trustState) throw new Error("Store revocation version is unavailable.");
      await audit(db, owner.id, device.merchant_id, device.store_id, deviceId, "DEVICE_REVOKED", "SUCCESS", {
        reasonCode: requestedReason,
        credentialSerial: device.credential_serial ?? null,
        authorityEpoch: device.authority_epoch,
        credentialAuthorityEpoch: device.authority_epoch,
        revocationVersion: trustState.trust_version,
        deviceKeySha256: device.public_key_fingerprint_sha256,
        installationId: device.installation_id,
        effectiveAtEpochMillis: now
      });
      return json({ ok: true, deviceId, status: "REVOKED" });
    }
  }

  if (parts[0] === "stores" && parts.length === 4 &&
      parts[2] === "authority" && parts[3] === "handover" && method === "POST") {
    const storeId = parts[1];
    const body = await readBody(request);
    const targetDeviceId = stringField(body, "targetDeviceId", 8, 128);
    const expectedEpoch = Number(body.expectedAuthorityEpoch);
    if (!Number.isSafeInteger(expectedEpoch) || expectedEpoch < 1) return fail("Authority epoch tidak valid.");
    const store = await db.prepare("SELECT id, merchant_id, authority_device_id, authority_epoch FROM ocde_stores WHERE id = ?")
      .bind(storeId).first<{ id: string; merchant_id: string; authority_device_id: string | null; authority_epoch: number }>();
    if (!store) return fail("Toko tidak ditemukan atau Anda tidak memiliki hak Owner.", 404);
    const owner = await requireOwner(request, env, store.merchant_id, true);
    if (!owner) return fail("Toko tidak ditemukan atau Anda tidak memiliki hak Owner.", 404);
    if (!store.authority_device_id || store.authority_epoch !== expectedEpoch ||
        store.authority_device_id === targetDeviceId) {
      return fail("Authority berubah. Muat ulang halaman.", 409);
    }
    const target = await db.prepare("SELECT id, status, device_role, suspended_at_epoch_ms, authority_epoch FROM ocde_devices WHERE id = ? AND store_id = ? AND merchant_id = ? LIMIT 1")
      .bind(targetDeviceId, storeId, store.merchant_id)
      .first<{ id: string; status: string; device_role: string; suspended_at_epoch_ms: number | null; authority_epoch: number }>();
    if (!target || effectiveDeviceStatus(target) !== "APPROVED" ||
        target.device_role !== "POS_REPLICA" || target.authority_epoch !== expectedEpoch) {
      return fail("Perangkat tujuan harus merupakan POS Replica approved dan aktif pada epoch toko saat ini.", 409);
    }

    // The store pointer/epoch compare-and-swap is the single handover write. Migration 0010
    // validates the current Authority and target, then changes both device roles in triggers.
    // Any failed invariant aborts the whole SQLite statement; no partial role change is possible.
    const nextEpoch = expectedEpoch + 1;
    const now = Date.now();
    const changed = await db.prepare(`
      UPDATE ocde_stores
      SET authority_device_id = ?, authority_epoch = ?, updated_at_epoch_ms = ?
      WHERE id = ? AND merchant_id = ?
        AND authority_epoch = ? AND authority_device_id = ?
        AND EXISTS (
          SELECT 1 FROM ocde_devices current_authority
          WHERE current_authority.id = ocde_stores.authority_device_id
            AND current_authority.merchant_id = ocde_stores.merchant_id
            AND current_authority.store_id = ocde_stores.id
            AND current_authority.status = 'APPROVED'
            AND current_authority.device_role = 'INVENTORY_AUTHORITY'
        )
        AND EXISTS (
          SELECT 1 FROM ocde_devices candidate
          WHERE candidate.id = ? AND candidate.merchant_id = ocde_stores.merchant_id
            AND candidate.store_id = ocde_stores.id
            AND candidate.status = 'APPROVED'
            AND candidate.device_role = 'POS_REPLICA'
            AND candidate.suspended_at_epoch_ms IS NULL
            AND candidate.authority_epoch = ocde_stores.authority_epoch
        )
    `).bind(
      targetDeviceId, nextEpoch, now, storeId, store.merchant_id,
      expectedEpoch, store.authority_device_id, targetDeviceId
    ).run();
    if ((changed.meta?.changes ?? 0) !== 1) {
      return fail("Authority handover berkonflik. Tidak ada perubahan otorisasi; muat ulang registri.", 409);
    }
    const updatedTarget = await db.prepare(
      "SELECT credential_serial FROM ocde_devices WHERE id = ? AND merchant_id = ? AND store_id = ?"
    ).bind(targetDeviceId, store.merchant_id, storeId)
      .first<{ credential_serial: string | null }>();
    await audit(db, owner.id, store.merchant_id, storeId, targetDeviceId, "AUTHORITY_HANDOVER", "SUCCESS", {
      reasonCode: "OWNER_AUTHORITY_HANDOVER",
      credentialSerial: updatedTarget?.credential_serial ?? null,
      authorityEpoch: nextEpoch
    });
    return json({ ok: true, authorityDeviceId: targetDeviceId, authorityEpoch: nextEpoch });
  }

  if (parts[0] === "stores" && parts[2] === "audit" && method === "GET") {
    const store = await db.prepare("SELECT merchant_id FROM ocde_stores WHERE id = ?")
      .bind(parts[1]).first<{ merchant_id: string }>();
    if (!store) return fail("Audit tidak ditemukan atau Anda tidak memiliki akses.", 404);
    const reader = await requireMerchantAccess(request, env, store.merchant_id, "VIEW_AUDIT", false);
    if (!reader) return fail("Audit tidak ditemukan atau Anda tidak memiliki akses.", 404);
    const rows = await db.prepare(`
      SELECT id, actor_admin_id, actor_type, actor_device_id, subject_device_id, action,
             outcome, reason_code, credential_serial, authority_epoch, correlation_id, created_at_epoch_ms
      FROM ocde_admin_audit_events WHERE store_id = ? ORDER BY created_at_epoch_ms DESC LIMIT 100
    `).bind(parts[1]).all<Record<string, unknown>>();
    return json({ ok: true, events: rows.results ?? [] });
  }

  return fail("Endpoint tidak ditemukan.", 404);
}

export async function onRequest(context: { request: Request; env: Env }): Promise<Response> {
  try {
    return await handle(context.request, context.env);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Terjadi kesalahan.";
    if (error instanceof LicenceIssuanceError) return fail(error.message, error.status);
    if (error instanceof Error && "status" in error) {
      const status = Number((error as Error & { status?: unknown }).status);
      if (Number.isInteger(status) && status >= 400 && status <= 599) return fail(message, status);
    }
    if (message.includes("OCDE_AUTHORITY_CONFLICT")) {
      return fail("Inventory Authority sudah ditetapkan oleh tindakan Owner lain. Muat ulang status toko.", 409);
    }
    if (message.includes("OCDE_AUTHORITY_HANDOVER_INVALID") ||
        message.includes("OCDE_AUTHORITY_HANDOVER_CONFLICT")) {
      return fail("Authority handover berkonflik. Tidak ada perubahan otorisasi; muat ulang registri.", 409);
    }
    if (message.includes("database belum dikonfigurasi") ||
        message.includes("Issuer signing key belum dikonfigurasi")) {
      return fail(message, 503);
    }
    if (message.includes("Format JSON") || message.includes("Kolom ") ||
        message.includes("Encoding") || message.includes("kata sandi")) {
      return fail(message, 400);
    }
    return fail("Permintaan gagal diproses.", 500);
  }
}
