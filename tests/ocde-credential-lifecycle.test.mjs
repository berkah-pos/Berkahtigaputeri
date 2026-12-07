import assert from "node:assert/strict";
import test from "node:test";
import { webcrypto } from "node:crypto";
import {
  DEVICE_CREDENTIAL_AUDIENCE,
  TRUST_SNAPSHOT_AUDIENCE,
  REVOCATION_REASON_CODES,
  createDeviceCredentialClaims,
  createRevocationStatementClaims,
  createTrustSnapshotClaims,
  effectiveDeviceStatus,
  isCredentialAuthorizedBySnapshot,
  isCredentialRenewalDue,
  canReturnIdempotentCredentialRetry,
  publicKeyFingerprintSha256Hex,
  signEs256Jws
} from "../functions/api/ocde/credential-lifecycle.mjs";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const ISSUER = "https://berkahtigaputeri.co.id";
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const decode = (value) => JSON.parse(Buffer.from(value, "base64url").toString("utf8"));

async function makeIssuer() {
  const pair = await webcrypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]
  );
  const privateJwk = await webcrypto.subtle.exportKey("jwk", pair.privateKey);
  const publicJwk = await webcrypto.subtle.exportKey("jwk", pair.publicKey);
  return { pair, privateJwk, publicJwk };
}

async function verifyJws(jws, publicKey) {
  const parts = jws.split(".");
  assert.equal(parts.length, 3);
  return webcrypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    publicKey,
    new Uint8Array(Buffer.from(parts[2], "base64url")),
    new TextEncoder().encode(parts[0] + "." + parts[1])
  );
}

function sampleDevice(overrides = {}) {
  return {
    id: "device-00000001",
    merchant_id: "merchant-0001",
    store_id: "store-000001",
    installation_id: "install-0000001",
    status: "APPROVED",
    suspended_at_epoch_ms: null,
    device_role: "POS_REPLICA",
    authority_epoch: 7,
    public_key_fingerprint_sha256: "a".repeat(64),
    credential_serial: "serial-0000001",
    credential_version: 1,
    ...overrides
  };
}

function sampleStore(overrides = {}) {
  return {
    authority_device_id: "authority-00001",
    authority_epoch: 7,
    trust_version: 12,
    ...overrides
  };
}

test("issued credential is issuer-signed, short-lived, key-bound and role-capability scoped", async () => {
  const issuer = await makeIssuer();
  const now = 1_800_000_000;
  const device = sampleDevice();
  const claims = await createDeviceCredentialClaims({
    device,
    serial: device.credential_serial,
    challengeId: "challenge-000001",
    nonceHash: "nonce-hash-000001",
    nowSeconds: now,
    credentialVersion: device.credential_version,
    // Untrusted caller-supplied role/capabilities must not override the enrollment record.
    requestedRole: "INVENTORY_AUTHORITY",
    requestedCapabilities: ["WRITE_CANONICAL_STOCK", "ACCEPT_STOCK_COMMANDS"]
  });
  const jws = await signEs256Jws({
    privateJwkJson: JSON.stringify(issuer.privateJwk),
    keyId: "ocde-issuer-test",
    typ: "JWT",
    claims
  });
  assert.equal(await verifyJws(jws, issuer.pair.publicKey), true);
  const parts = jws.split(".");
  assert.equal(decode(parts[0]).alg, "ES256");
  assert.equal(decode(parts[0]).kid, "ocde-issuer-test");
  const payload = decode(parts[1]);
  assert.equal(payload.iss, ISSUER);
  assert.equal(payload.aud, DEVICE_CREDENTIAL_AUDIENCE);
  assert.equal(payload.sub, device.id);
  assert.equal(payload.jti, device.credential_serial);
  assert.equal(payload.store_id, device.store_id);
  assert.equal(payload.device_key_sha256, device.public_key_fingerprint_sha256);
  assert.equal(payload.authority_epoch, 7);
  assert.equal(payload.exp - payload.iat, 7 * 24 * 60 * 60);
  assert.deepEqual(payload.capabilities, ["READ_CATALOG", "READ_STOCK_PROJECTION", "SUBMIT_STOCK_COMMAND"]);
  assert.equal(payload.device_role, "POS_REPLICA");
});

test("issuer refuses to issue for pending, suspended, or revoked devices", async () => {
  const base = sampleDevice();
  for (const device of [
    { ...base, status: "PENDING_APPROVAL" },
    { ...base, suspended_at_epoch_ms: Date.now() },
    { ...base, status: "REVOKED" }
  ]) {
    await assert.rejects(() => createDeviceCredentialClaims({
      device,
      serial: "new-serial",
      challengeId: "challenge-000001",
      nonceHash: "nonce-hash-000001",
      nowSeconds: 1_800_000_000,
      credentialVersion: 2
    }));
  }
});

test("trust snapshot is issuer-signed, scoped and includes only bounded identity metadata", async () => {
  const issuer = await makeIssuer();
  const now = 1_800_000_000;
  const authority = sampleDevice({
    id: "authority-00001",
    device_role: "INVENTORY_AUTHORITY",
    credential_serial: "authority-serial",
    public_key_fingerprint_sha256: "b".repeat(64)
  });
  const replica = sampleDevice();
  const claims = createTrustSnapshotClaims({
    requester: replica,
    store: sampleStore(),
    devices: [authority, replica],
    challengeId: "status-challenge-001",
    nonceHash: "status-nonce-hash",
    nowSeconds: now
  });
  const jws = await signEs256Jws({
    privateJwkJson: JSON.stringify(issuer.privateJwk),
    keyId: "ocde-issuer-test",
    typ: "ocde-trust-snapshot+jwt",
    claims
  });
  assert.equal(await verifyJws(jws, issuer.pair.publicKey), true);
  const parts = jws.split(".");
  assert.equal(decode(parts[0]).typ, "ocde-trust-snapshot+jwt");
  const payload = decode(parts[1]);
  assert.equal(payload.aud, TRUST_SNAPSHOT_AUDIENCE);
  assert.equal(payload.trust_version, 12);
  assert.equal(payload.authority_device_id, authority.id);
  assert.equal(payload.devices.length, 2);
  assert.equal(payload.exp - payload.iat, 300);
  assert.equal("stock" in payload, false);
  assert.equal("transactions" in payload, false);
  assert.equal("sales" in payload, false);
});

test("trust snapshot embeds a separately issuer-signed revocation statement bound to identity and monotonic version", async () => {
  const issuer = await makeIssuer();
  const now = 1_800_000_000;
  const authority = sampleDevice({
    id: "authority-00001",
    device_role: "INVENTORY_AUTHORITY",
    credential_serial: "a".repeat(32),
    public_key_fingerprint_sha256: "b".repeat(64)
  });
  const revoked = sampleDevice({
    status: "REVOKED",
    credential_serial: "c".repeat(32),
    credential_version: 4,
    revocation_reason_code: "DEVICE_LOST",
    revocation_version: 13,
    revocation_effective_at_epoch_ms: now * 1000,
    revoked_at_epoch_ms: now * 1000
  });
  const store = sampleStore({ trust_version: 13 });
  const statementClaims = createRevocationStatementClaims({
    device: revoked,
    store,
    statementId: "revocation-statement-0001",
    reasonCode: "DEVICE_LOST",
    revocationVersion: 13,
    credentialAuthorityEpoch: 7,
    effectiveAtEpochMillis: now * 1000,
    nowSeconds: now
  });
  const revocationJws = await signEs256Jws({
    privateJwkJson: JSON.stringify(issuer.privateJwk),
    keyId: "ocde-issuer-test",
    typ: "ocde-revocation-statement+jwt",
    claims: statementClaims
  });
  const claims = createTrustSnapshotClaims({
    requester: authority,
    store,
    devices: [authority, revoked],
    challengeId: "status-challenge-002",
    nonceHash: "status-nonce-hash-2",
    nowSeconds: now,
    revocationStatements: [revocationJws]
  });
  const jws = await signEs256Jws({
    privateJwkJson: JSON.stringify(issuer.privateJwk),
    keyId: "ocde-issuer-test",
    typ: "ocde-trust-snapshot+jwt",
    claims
  });
  assert.equal(await verifyJws(jws, issuer.pair.publicKey), true);
  assert.equal(await verifyJws(revocationJws, issuer.pair.publicKey), true);
  const payload = decode(jws.split(".")[1]);
  const statement = decode(revocationJws.split(".")[1]);
  const entry = payload.devices.find((item) => item.device_id === revoked.id);
  assert.equal(payload.iss, ISSUER);
  assert.ok(payload.jti);
  assert.equal(payload.merchant_id, revoked.merchant_id);
  assert.equal(payload.store_id, revoked.store_id);
  assert.equal(payload.authority_epoch, revoked.authority_epoch);
  assert.equal(payload.trust_version, 13);
  assert.equal(payload.revocation_version, 13);
  assert.deepEqual(payload.revocation_statements, [revocationJws]);
  assert.equal(entry.status, "REVOKED");
  assert.equal(entry.credential_serial, revoked.credential_serial);
  assert.equal(entry.device_key_sha256, revoked.public_key_fingerprint_sha256);
  assert.equal(entry.revocation_reason_code, "DEVICE_LOST");
  assert.equal(entry.revocation_version, 13);
  assert.equal(entry.revocation_effective_at_epoch_seconds, now);
  assert.equal(statement.aud, "berkah-pos-revocation-statement");
  assert.equal(statement.device_id, revoked.id);
  assert.equal(statement.installation_id, revoked.installation_id);
  assert.equal(statement.credential_serial, revoked.credential_serial);
  assert.equal(statement.device_key_sha256, revoked.public_key_fingerprint_sha256);
  assert.equal(statement.reason_code, "DEVICE_LOST");
  assert.equal(statement.revocation_version, 13);
  assert.equal(statement.credential_authority_epoch, 7);
  assert.equal(statement.effective_at, now);
});

test("suspended-device revocation statement uses the fixed Owner suspension reason", () => {
  const now = 1_800_000_000;
  const suspended = sampleDevice({
    suspended_at_epoch_ms: now * 1000,
    credential_serial: "s".repeat(32)
  });
  const claims = createRevocationStatementClaims({
    device: suspended,
    store: sampleStore({ trust_version: 13 }),
    statementId: "suspension-statement-0001",
    reasonCode: "OWNER_SUSPENDED_TERMINAL",
    revocationVersion: 13,
    credentialAuthorityEpoch: 7,
    effectiveAtEpochMillis: now * 1000,
    nowSeconds: now
  });
  assert.equal(claims.revocation_status, "SUSPENDED");
  assert.equal(claims.reason_code, "OWNER_SUSPENDED_TERMINAL");
  assert.equal(claims.revocation_version, 13);
  assert.equal(claims.credential_authority_epoch, 7);
  assert.throws(() => createRevocationStatementClaims({
    device: suspended,
    store: sampleStore({ trust_version: 13 }),
    statementId: "suspension-statement-0002",
    reasonCode: "DEVICE_LOST",
    revocationVersion: 13,
    credentialAuthorityEpoch: 7,
    effectiveAtEpochMillis: now * 1000,
    nowSeconds: now
  }));
});

test("trust snapshot refuses incomplete or conflicting revocation metadata", () => {
  const now = 1_800_000_000;
  const authority = sampleDevice({
    id: "authority-00001",
    device_role: "INVENTORY_AUTHORITY",
    credential_serial: "a".repeat(32),
    public_key_fingerprint_sha256: "b".repeat(64)
  });
  const base = sampleDevice({
    status: "REVOKED",
    credential_serial: "c".repeat(32),
    credential_version: 2,
    revocation_reason_code: "DEVICE_LOST",
    revocation_version: 13,
    revocation_effective_at_epoch_ms: now * 1000
  });
  const invalid = [
    { ...base, revocation_reason_code: "FREE_TEXT" },
    { ...base, revocation_version: 0 },
    { ...base, revocation_version: 14 },
    { ...base, revocation_effective_at_epoch_ms: null },
    { ...base, public_key_fingerprint_sha256: "bad" },
    { ...base, credential_serial: null }
  ];
  for (const device of invalid) {
    assert.throws(() => createTrustSnapshotClaims({
      requester: authority,
      store: sampleStore({ trust_version: 13 }),
      devices: [authority, device],
      challengeId: "status-challenge-003",
      nonceHash: "status-nonce-hash-3",
      nowSeconds: now
    }));
  }
  assert.equal(REVOCATION_REASON_CODES.has("DEVICE_LOST"), true);
  assert.equal(REVOCATION_REASON_CODES.has("FREE_TEXT"), false);
});

test("forged or modified token fails issuer signature verification", async () => {
  const issuer = await makeIssuer();
  const token = await signEs256Jws({
    privateJwkJson: JSON.stringify(issuer.privateJwk),
    keyId: "ocde-issuer-test",
    typ: "JWT",
    claims: { iss: ISSUER, sub: "device-00000001", exp: 1_800_000_100 }
  });
  assert.equal(await verifyJws(token, issuer.pair.publicKey), true);
  const parts = token.split(".");
  const tampered = parts[0] + "." + encode({ iss: ISSUER, sub: "device-forged", exp: 1_800_000_100 }) + "." + parts[2];
  assert.equal(await verifyJws(tampered, issuer.pair.publicKey), false);
  assert.equal(await verifyJws(token + "x", issuer.pair.publicKey), false);
});

test("signed trust state authorizes only matching approved serial, role, store and epoch", () => {
  const now = 1_800_000_000;
  const device = sampleDevice();
  const snapshot = {
    iss: ISSUER,
    aud: TRUST_SNAPSHOT_AUDIENCE,
    merchant_id: device.merchant_id,
    store_id: device.store_id,
    authority_epoch: 7,
    iat: now,
    nbf: now,
    exp: now + 300,
    devices: [{
      device_id: device.id,
      installation_id: device.installation_id,
      status: "APPROVED",
      device_role: device.device_role,
      authority_epoch: 7,
      device_key_sha256: device.public_key_fingerprint_sha256,
      credential_serial: device.credential_serial,
      credential_version: device.credential_version
    }]
  };
  const credential = {
    iss: ISSUER,
    aud: DEVICE_CREDENTIAL_AUDIENCE,
    sub: device.id,
    jti: device.credential_serial,
    installation_id: device.installation_id,
    merchant_id: device.merchant_id,
    store_id: device.store_id,
    device_role: device.device_role,
    device_key_sha256: device.public_key_fingerprint_sha256,
    authority_epoch: 7,
    credential_version: 1,
    capabilities: ["READ_CATALOG", "READ_STOCK_PROJECTION", "SUBMIT_STOCK_COMMAND"],
    iat: now - 1,
    nbf: now - 1,
    exp: now + 100
  };
  const input = {
    credential, snapshot, nowSeconds: now,
    expectedMerchantId: device.merchant_id,
    expectedStoreId: device.store_id,
    expectedDeviceId: device.id,
    expectedInstallationId: device.installation_id,
    expectedRole: device.device_role,
    expectedFingerprint: device.public_key_fingerprint_sha256
  };
  assert.equal(isCredentialAuthorizedBySnapshot(input), true);
  assert.equal(isCredentialAuthorizedBySnapshot({ ...input, nowSeconds: now + 301 }), false);
  assert.equal(isCredentialAuthorizedBySnapshot({ ...input, expectedStoreId: "store-foreign" }), false);
  assert.equal(isCredentialAuthorizedBySnapshot({ ...input, expectedRole: "INVENTORY_AUTHORITY" }), false);
  assert.equal(isCredentialAuthorizedBySnapshot({ ...input, expectedFingerprint: "forged" }), false);
  assert.equal(isCredentialAuthorizedBySnapshot({
    ...input,
    snapshot: { ...snapshot, devices: [{ ...snapshot.devices[0], status: "REVOKED" }] }
  }), false);
  assert.equal(isCredentialAuthorizedBySnapshot({
    ...input,
    snapshot: { ...snapshot, devices: [{ ...snapshot.devices[0], credential_serial: "rotated-serial" }] }
  }), false);
  assert.equal(isCredentialAuthorizedBySnapshot({
    ...input,
    credential: { ...credential, authority_epoch: 6 }
  }), false);
});

test("trust snapshot creation rejects duplicate active authority and oversized rosters", () => {
  const requester = sampleDevice();
  const authority = sampleDevice({ id: "authority-00001", device_role: "INVENTORY_AUTHORITY" });
  assert.throws(() => createTrustSnapshotClaims({
    requester,
    store: sampleStore(),
    devices: [authority, { ...authority, id: "authority-00002" }],
    challengeId: "challenge-000001",
    nonceHash: "nonce-hash",
    nowSeconds: 1_800_000_000
  }));
  assert.throws(() => createTrustSnapshotClaims({
    requester,
    store: sampleStore(),
    devices: Array.from({ length: 129 }, (_, index) =>
      sampleDevice({ id: "device-" + String(index).padStart(8, "0") })
    ),
    challengeId: "challenge-000001",
    nonceHash: "nonce-hash",
    nowSeconds: 1_800_000_000
  }));
});


test("public key SPKI fingerprint is canonical lowercase SHA-256 hex", async () => {
  const keyPair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]
  );
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", keyPair.publicKey));
  const fingerprint = await publicKeyFingerprintSha256Hex(spki);
  assert.match(fingerprint, /^[0-9a-f]{64}$/);
  assert.equal(fingerprint.length, 64);
});

test("credential renewal opens only inside the 24-hour expiry window", () => {
  const now = 1_800_000_000;
  assert.equal(isCredentialRenewalDue({
    credentialExpiresAtEpochSeconds: now + 24 * 60 * 60 + 1,
    nowSeconds: now
  }), false);
  assert.equal(isCredentialRenewalDue({
    credentialExpiresAtEpochSeconds: now + 24 * 60 * 60,
    nowSeconds: now
  }), true);
  assert.equal(isCredentialRenewalDue({
    credentialExpiresAtEpochSeconds: now - 1,
    nowSeconds: now
  }), true);
  assert.equal(isCredentialRenewalDue({
    credentialExpiresAtEpochSeconds: Number.NaN,
    nowSeconds: now
  }), true);
});

test("credential retry survives challenge expiry only for the exact current approved and unexpired serial", () => {
  const now = 1_800_000_000;
  const device = sampleDevice({
    credential_jws: "issuer.signed.current-credential",
    credential_challenge_id: "challenge-000001",
    credential_expires_at_epoch_seconds: now + 3_600
  });
  const challenge = {
    id: "challenge-000001",
    device_id: device.id,
    installation_id: device.installation_id,
    purpose: "CREDENTIAL",
    expires_at_epoch_ms: (now + 120) * 1000,
    consumed_at_epoch_ms: now * 1000 - 1
  };
  const input = {
    device, challenge, challengeId: challenge.id,
    installationId: device.installation_id, nowSeconds: now
  };
  assert.equal(canReturnIdempotentCredentialRetry(input), true);
  // The consumed challenge may be retried after its 2-minute TTL when the exact
  // current credential is still active; this recovers a response lost to process death.
  const afterChallengeTtl = {
    ...input,
    nowSeconds: now + 180,
    device: { ...device, credential_expires_at_epoch_seconds: now + 3_600 },
    challenge: { ...challenge, expires_at_epoch_ms: (now + 120) * 1000 }
  };
  assert.equal(canReturnIdempotentCredentialRetry(afterChallengeTtl), true);
  assert.equal(canReturnIdempotentCredentialRetry({
    ...input, challenge: { ...challenge, consumed_at_epoch_ms: (now + 1) * 1000 }
  }), false);
  assert.equal(canReturnIdempotentCredentialRetry({
    ...input, challenge: { ...challenge, consumed_at_epoch_ms: challenge.expires_at_epoch_ms + 1 }
  }), false);
  assert.equal(canReturnIdempotentCredentialRetry({
    ...input, challengeId: "challenge-foreign"
  }), false);
  assert.equal(canReturnIdempotentCredentialRetry({
    ...input, installationId: "install-foreign"
  }), false);
  assert.equal(canReturnIdempotentCredentialRetry({
    ...input, device: { ...device, status: "REVOKED" }
  }), false);
  assert.equal(canReturnIdempotentCredentialRetry({
    ...input, device: { ...device, suspended_at_epoch_ms: now * 1000 }
  }), false);
  assert.equal(canReturnIdempotentCredentialRetry({
    ...input, challenge: { ...challenge, consumed_at_epoch_ms: null }
  }), false);
  assert.equal(canReturnIdempotentCredentialRetry({
    ...input, device: { ...device, credential_challenge_id: "later-challenge" }
  }), false);
  assert.equal(canReturnIdempotentCredentialRetry({
    ...input, device: { ...device, credential_expires_at_epoch_seconds: now }
  }), false);
});

test("suspension remains a distinct effective state without changing legacy status enum", () => {
  assert.equal(effectiveDeviceStatus(sampleDevice()), "APPROVED");
  assert.equal(effectiveDeviceStatus(sampleDevice({ suspended_at_epoch_ms: 10 })), "SUSPENDED");
  assert.equal(effectiveDeviceStatus(sampleDevice({ status: "REVOKED", suspended_at_epoch_ms: null })), "REVOKED");
});
