const encoder = new TextEncoder();

export const DEVICE_CREDENTIAL_AUDIENCE = "berkah-pos-device-peer";
export const TRUST_SNAPSHOT_AUDIENCE = "berkah-pos-trust-snapshot";
export const DEVICE_CREDENTIAL_TTL_SECONDS = 7 * 24 * 60 * 60;
export const DEVICE_CREDENTIAL_RENEWAL_WINDOW_SECONDS = 24 * 60 * 60;
export const TRUST_SNAPSHOT_TTL_SECONDS = 5 * 60;
export const MAX_TRUSTED_DEVICES = 128;
export const REVOCATION_REASON_CODES = new Set([
  "OWNER_REVOKED_TERMINAL",
  "OWNER_SUSPENDED_TERMINAL",
  "DEVICE_LOST",
  "DEVICE_REPLACED",
  "SECURITY_COMPROMISE",
  "POLICY_VIOLATION",
  "LEGACY_REVOCATION_REASON_UNRECORDED"
]);

export async function publicKeyFingerprintSha256Hex(spkiBytes) {
  if (!(spkiBytes instanceof Uint8Array) || spkiBytes.length < 64 || spkiBytes.length > 256) {
    throw new Error("Device public key encoding is invalid.");
  }
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", spkiBytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function isCredentialRenewalDue({ credentialExpiresAtEpochSeconds, nowSeconds }) {
  if (!Number.isSafeInteger(nowSeconds) || nowSeconds < 1 ||
      !Number.isSafeInteger(credentialExpiresAtEpochSeconds) || credentialExpiresAtEpochSeconds < 1) {
    return true;
  }
  return credentialExpiresAtEpochSeconds <= nowSeconds + DEVICE_CREDENTIAL_RENEWAL_WINDOW_SECONDS;
}

/**
 * A consumed challenge can only replay the exact current, still-valid credential that it
 * created. It cannot mint a new serial or revive a credential superseded by a later request.
 */
export function canReturnIdempotentCredentialRetry({
  device, challenge, challengeId, installationId, nowSeconds
}) {
  return Boolean(
    device && challenge &&
    effectiveDeviceStatus(device) === "APPROVED" &&
    device.installation_id === installationId &&
    challenge.id === challengeId &&
    challenge.device_id === device.id &&
    challenge.installation_id === installationId &&
    challenge.purpose === "CREDENTIAL" &&
    Number.isSafeInteger(challenge.consumed_at_epoch_ms) &&
    challenge.consumed_at_epoch_ms > 0 &&
    challenge.consumed_at_epoch_ms <= nowSeconds * 1000 &&
    Number.isSafeInteger(challenge.expires_at_epoch_ms) &&
    challenge.consumed_at_epoch_ms <= challenge.expires_at_epoch_ms &&
    device.credential_challenge_id === challengeId &&
    typeof device.credential_jws === "string" && device.credential_jws.length > 0 &&
    typeof device.credential_serial === "string" && device.credential_serial.length > 0 &&
    Number.isSafeInteger(device.credential_version) && device.credential_version > 0 &&
    Number.isSafeInteger(device.credential_expires_at_epoch_seconds) &&
    device.credential_expires_at_epoch_seconds > nowSeconds
  );
}

function base64Url(bytes) {
  let raw = "";
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return btoa(raw).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function parsePrivateJwk(value, keyId) {
  if (typeof value !== "string" || value.length < 1 || value.length > 4096) {
    throw new Error("Issuer signing key configuration is invalid.");
  }
  const parsed = JSON.parse(value);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Issuer signing key configuration is invalid.");
  }
  const jwk = parsed;
  const allowedFields = new Set([
    "kty", "crv", "x", "y", "d", "key_ops", "ext", "alg", "use", "kid"
  ]);
  if (Object.keys(jwk).some((field) => !allowedFields.has(field)) ||
      jwk.kty !== "EC" || jwk.crv !== "P-256" ||
      typeof jwk.d !== "string" || typeof jwk.x !== "string" || typeof jwk.y !== "string") {
    throw new Error("Issuer key must be a private P-256 EC JWK.");
  }
  for (const coordinate of [jwk.d, jwk.x, jwk.y]) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(coordinate)) {
      throw new Error("Issuer key material is malformed.");
    }
    const binary = atob(coordinate.replace(/-/g, "+").replace(/_/g, "/") + "=");
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    if (bytes.byteLength !== 32 || base64Url(bytes) !== coordinate) {
      throw new Error("Issuer key material is malformed.");
    }
  }
  if (jwk.kid !== undefined && jwk.kid !== keyId) {
    throw new Error("Issuer private JWK key ID does not match the configured key ID.");
  }
  if (jwk.key_ops !== undefined &&
      (!Array.isArray(jwk.key_ops) || jwk.key_ops.length !== 1 || jwk.key_ops[0] !== "sign")) {
    throw new Error("Issuer key operations are invalid.");
  }
  if (jwk.ext !== undefined && jwk.ext !== true) {
    throw new Error("Issuer key extractability metadata is invalid.");
  }
  if (jwk.use !== undefined && jwk.use !== "sig") {
    throw new Error("Issuer key use is invalid.");
  }
  if (jwk.alg !== undefined && jwk.alg !== "ES256") {
    throw new Error("Issuer key algorithm is invalid.");
  }
  return jwk;
}

export async function signEs256Jws({ privateJwkJson, keyId, typ, claims }) {
  if (typeof keyId !== "string" || !/^[A-Za-z0-9._-]{1,64}$/.test(keyId) ||
      typeof typ !== "string" || !/^[A-Za-z0-9._+-]{1,64}$/.test(typ) ||
      !privateJwkJson) {
    throw new Error("Issuer configuration is incomplete.");
  }
  const jwk = parsePrivateJwk(privateJwkJson, keyId);
  const privateKey = await crypto.subtle.importKey(
    "jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]
  );
  const header = base64Url(encoder.encode(JSON.stringify({ alg: "ES256", typ, kid: keyId })));
  const payload = base64Url(encoder.encode(JSON.stringify(claims)));
  const input = header + "." + payload;
  const signature = new Uint8Array(await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, privateKey, encoder.encode(input)
  ));
  return input + "." + base64Url(signature);
}

export function effectiveDeviceStatus(row) {
  if (row.status === "APPROVED" && row.suspended_at_epoch_ms !== null &&
      row.suspended_at_epoch_ms !== undefined) return "SUSPENDED";
  return row.status;
}

export function capabilitiesForRole(role) {
  if (role === "INVENTORY_AUTHORITY") {
    return ["READ_CATALOG", "READ_STOCK_PROJECTION", "WRITE_CANONICAL_STOCK", "ACCEPT_STOCK_COMMANDS"];
  }
  if (role === "POS_REPLICA") {
    return ["READ_CATALOG", "READ_STOCK_PROJECTION", "SUBMIT_STOCK_COMMAND"];
  }
  throw new Error("Unsupported device role.");
}

export async function createDeviceCredentialClaims({
  device, serial, challengeId, nonceHash, nowSeconds, credentialVersion
}) {
  if (!device || effectiveDeviceStatus(device) !== "APPROVED" ||
      !device.installation_id || !serial || !challengeId || !nonceHash) {
    throw new Error("Device is not eligible for credential issuance.");
  }
  return {
    iss: "https://berkahtigaputeri.co.id",
    aud: DEVICE_CREDENTIAL_AUDIENCE,
    sub: device.id,
    jti: serial,
    merchant_id: device.merchant_id,
    store_id: device.store_id,
    installation_id: device.installation_id,
    device_role: device.device_role,
    capabilities: capabilitiesForRole(device.device_role),
    authority_epoch: device.authority_epoch,
    device_key_sha256: device.public_key_fingerprint_sha256,
    credential_version: credentialVersion,
    challenge_id: challengeId,
    challenge_nonce_sha256: nonceHash,
    protocol_version: 1,
    iat: nowSeconds,
    nbf: nowSeconds,
    exp: nowSeconds + DEVICE_CREDENTIAL_TTL_SECONDS
  };
}

export function createRevocationStatementClaims({
  device, store, statementId, reasonCode, revocationVersion, credentialAuthorityEpoch,
  effectiveAtEpochMillis, nowSeconds
}) {
  if (!device || !store || !statementId ||
      !Number.isSafeInteger(revocationVersion) || revocationVersion < 1 ||
      revocationVersion > store.trust_version ||
      !Number.isSafeInteger(credentialAuthorityEpoch) || credentialAuthorityEpoch < 0 ||
      credentialAuthorityEpoch > store.authority_epoch ||
      !Number.isSafeInteger(effectiveAtEpochMillis) || effectiveAtEpochMillis < 0 ||
      !Number.isSafeInteger(nowSeconds) || nowSeconds < Math.floor(effectiveAtEpochMillis / 1000)) {
    throw new Error("Revocation statement context is incomplete or out of range.");
  }
  const status = effectiveDeviceStatus(device);
  const reasonIsValid = status === "REVOKED"
    ? REVOCATION_REASON_CODES.has(reasonCode) && reasonCode !== "OWNER_SUSPENDED_TERMINAL"
    : status === "SUSPENDED" && reasonCode === "OWNER_SUSPENDED_TERMINAL";
  if (!reasonIsValid || !device.installation_id ||
      typeof device.credential_serial !== "string" ||
      !/^[A-Za-z0-9_-]{32,64}$/.test(device.credential_serial) ||
      !/^[a-f0-9]{64}$/.test(device.public_key_fingerprint_sha256 ?? "")) {
    throw new Error("Revocation statement does not match an identity-bound suspended/revoked device.");
  }
  return {
    iss: "https://berkahtigaputeri.co.id",
    aud: "berkah-pos-revocation-statement",
    sub: device.id,
    jti: statementId,
    merchant_id: device.merchant_id,
    store_id: device.store_id,
    device_id: device.id,
    installation_id: device.installation_id,
    credential_serial: device.credential_serial,
    device_key_sha256: device.public_key_fingerprint_sha256,
    revocation_status: status,
    reason_code: reasonCode,
    revocation_version: revocationVersion,
    authority_epoch: store.authority_epoch,
    credential_authority_epoch: credentialAuthorityEpoch,
    protocol_version: 1,
    effective_at: Math.floor(effectiveAtEpochMillis / 1000),
    iat: nowSeconds,
    nbf: Math.floor(effectiveAtEpochMillis / 1000)
  };
}

export function createTrustSnapshotClaims({
  requester, store, devices, challengeId, nonceHash, nowSeconds, revocationStatements = []
}) {
  if (!requester || !store || !challengeId || !nonceHash) {
    throw new Error("Trust snapshot request context is incomplete.");
  }
  if (devices.length > MAX_TRUSTED_DEVICES) {
    throw new Error("Store device roster exceeds the supported limit.");
  }
  const entries = devices.map((row) => {
    const status = effectiveDeviceStatus(row);
    const revoked = status === "REVOKED";
    const reasonCode = revoked ? row.revocation_reason_code : null;
    const revocationVersion = revoked ? row.revocation_version : null;
    const effectiveAtMillis = revoked
      ? (row.revocation_effective_at_epoch_ms ?? row.revoked_at_epoch_ms)
      : null;
    const credentialVersion = row.credential_version ?? 0;
    if (revoked) {
      if (!REVOCATION_REASON_CODES.has(reasonCode) ||
          !Number.isSafeInteger(revocationVersion) || revocationVersion < 1 ||
          revocationVersion > store.trust_version ||
          !Number.isSafeInteger(effectiveAtMillis) || effectiveAtMillis < 1 ||
          Math.floor(effectiveAtMillis / 1000) > nowSeconds + 60 ||
          !/^[a-f0-9]{64}$/.test(row.public_key_fingerprint_sha256 ?? "") ||
          (credentialVersion > 0 &&
            (typeof row.credential_serial !== "string" ||
              !/^[A-Za-z0-9_-]{32,64}$/.test(row.credential_serial)))) {
        throw new Error("Revoked device is missing a valid signed revocation binding.");
      }
    }
    return {
      device_id: row.id,
      installation_id: row.installation_id,
      status,
      device_role: row.device_role,
      authority_epoch: row.authority_epoch,
      device_key_sha256: row.public_key_fingerprint_sha256,
      credential_serial: row.credential_serial ?? null,
      credential_version: credentialVersion,
      revocation_reason_code: revoked ? reasonCode : null,
      revocation_version: revoked ? revocationVersion : null,
      revocation_effective_at_epoch_seconds: revoked
        ? Math.floor(effectiveAtMillis / 1000)
        : null
    };
  });
  const activeAuthorities = entries.filter(
    (entry) => entry.status === "APPROVED" && entry.device_role === "INVENTORY_AUTHORITY"
  );
  if (activeAuthorities.length > 1) throw new Error("Store has more than one active Inventory Authority.");
  const authorityId = store.authority_device_id ?? null;
  if (authorityId && (activeAuthorities.length !== 1 || activeAuthorities[0].device_id !== authorityId)) {
    throw new Error("Store authority assignment does not match the approved device roster.");
  }
  if (!authorityId && activeAuthorities.length !== 0) {
    throw new Error("Approved Inventory Authority is missing from the store assignment.");
  }
  return {
    iss: "https://berkahtigaputeri.co.id",
    aud: TRUST_SNAPSHOT_AUDIENCE,
    sub: requester.id,
    jti: crypto.randomUUID(),
    merchant_id: requester.merchant_id,
    store_id: requester.store_id,
    requester_installation_id: requester.installation_id,
    challenge_id: challengeId,
    challenge_nonce_sha256: nonceHash,
    authority_device_id: authorityId,
    authority_epoch: store.authority_epoch,
    trust_version: store.trust_version,
    revocation_version: store.trust_version,
    revocation_statements: revocationStatements,
    protocol_version: 1,
    iat: nowSeconds,
    nbf: nowSeconds,
    exp: nowSeconds + TRUST_SNAPSHOT_TTL_SECONDS,
    devices: entries
  };
}

/** Server-side decision helper used by tests and protocol adapters. */
export function isCredentialAuthorizedBySnapshot({
  credential, snapshot, nowSeconds, expectedMerchantId, expectedStoreId,
  expectedDeviceId, expectedInstallationId, expectedRole, expectedFingerprint
}) {
  if (!credential || !snapshot || !Array.isArray(snapshot.devices)) return false;
  if (snapshot.iss !== "https://berkahtigaputeri.co.id" ||
      snapshot.aud !== TRUST_SNAPSHOT_AUDIENCE ||
      snapshot.merchant_id !== expectedMerchantId || snapshot.store_id !== expectedStoreId ||
      snapshot.exp <= nowSeconds || snapshot.nbf > nowSeconds ||
      snapshot.exp - snapshot.iat > TRUST_SNAPSHOT_TTL_SECONDS) return false;
  if (credential.iss !== "https://berkahtigaputeri.co.id" ||
      credential.aud !== DEVICE_CREDENTIAL_AUDIENCE ||
      credential.sub !== expectedDeviceId || credential.installation_id !== expectedInstallationId ||
      credential.merchant_id !== expectedMerchantId || credential.store_id !== expectedStoreId ||
      credential.device_role !== expectedRole || credential.device_key_sha256 !== expectedFingerprint ||
      credential.exp <= nowSeconds || credential.nbf > nowSeconds ||
      credential.exp - credential.iat > DEVICE_CREDENTIAL_TTL_SECONDS) return false;
  const entry = snapshot.devices.find((item) =>
    item.device_id === expectedDeviceId && item.installation_id === expectedInstallationId
  );
  return Boolean(entry && entry.status === "APPROVED" &&
    entry.device_role === expectedRole &&
    entry.device_key_sha256 === expectedFingerprint &&
    entry.authority_epoch === credential.authority_epoch &&
    entry.credential_serial === credential.jti &&
    entry.credential_version === credential.credential_version &&
    snapshot.authority_epoch === credential.authority_epoch &&
    Array.isArray(credential.capabilities) &&
    credential.capabilities.length === capabilitiesForRole(expectedRole).length &&
    capabilitiesForRole(expectedRole).every((capability) => credential.capabilities.includes(capability)));
}
