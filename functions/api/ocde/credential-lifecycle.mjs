const encoder = new TextEncoder();

export const DEVICE_CREDENTIAL_AUDIENCE = "berkah-pos-device-peer";
export const TRUST_SNAPSHOT_AUDIENCE = "berkah-pos-trust-snapshot";
export const DEVICE_CREDENTIAL_TTL_SECONDS = 7 * 24 * 60 * 60;
export const TRUST_SNAPSHOT_TTL_SECONDS = 5 * 60;
export const MAX_TRUSTED_DEVICES = 128;

function base64Url(bytes) {
  let raw = "";
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return btoa(raw).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function parsePrivateJwk(value) {
  const jwk = JSON.parse(value);
  if (jwk.kty !== "EC" || jwk.crv !== "P-256" || typeof jwk.d !== "string" ||
      typeof jwk.x !== "string" || typeof jwk.y !== "string") {
    throw new Error("Issuer key must be a private P-256 EC JWK.");
  }
  return jwk;
}

export async function signEs256Jws({ privateJwkJson, keyId, typ, claims }) {
  if (!privateJwkJson || !/^[A-Za-z0-9._-]{1,64}$/.test(keyId)) {
    throw new Error("Issuer configuration is incomplete.");
  }
  const jwk = parsePrivateJwk(privateJwkJson);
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
  if (!device || !store || !statementId || !Number.isSafeInteger(revocationVersion) ||
      revocationVersion < 1 || revocationVersion > store.trust_version ||
      !Number.isSafeInteger(credentialAuthorityEpoch) || credentialAuthorityEpoch < 0 ||
      credentialAuthorityEpoch > store.authority_epoch ||
      !Number.isSafeInteger(effectiveAtEpochMillis) || effectiveAtEpochMillis < 0 ||
      !Number.isSafeInteger(nowSeconds) || nowSeconds < Math.floor(effectiveAtEpochMillis / 1000)) {
    throw new Error("Revocation statement context is incomplete or out of range.");
  }
  const status = effectiveDeviceStatus(device);
  const expectedReason = status === "REVOKED" ? "OWNER_REVOKED_TERMINAL" :
    status === "SUSPENDED" ? "OWNER_SUSPENDED_TERMINAL" : null;
  if (!expectedReason || reasonCode !== expectedReason || !device.installation_id ||
      !device.credential_serial || !device.public_key_fingerprint_sha256) {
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
  const entries = devices.map((row) => ({
    device_id: row.id,
    installation_id: row.installation_id,
    status: effectiveDeviceStatus(row),
    device_role: row.device_role,
    authority_epoch: row.authority_epoch,
    device_key_sha256: row.public_key_fingerprint_sha256,
    credential_serial: row.credential_serial ?? null,
    credential_version: row.credential_version ?? 0
  }));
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
