import assert from "node:assert/strict";
import test from "node:test";
import { webcrypto } from "node:crypto";
import { CloudflareEs256DeviceCredentialSigner } from "../functions/api/ocde/credential-profile.ts";

Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });

const NOW = 1_800_000_000;
const input = {
  deviceId: "device-00000001",
  merchantId: "merchant-0001",
  storeId: "store-000001",
  installationId: "install-000001",
  deviceRole: "POS_REPLICA",
  publicKeyFingerprintSha256: "a".repeat(64),
  authorityEpoch: 7,
  credentialVersion: 1,
  challengeId: "challenge-000001",
  challengeNonceSha256: "A".repeat(43),
  issuedAtEpochSeconds: NOW
};

function decodeSegment(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  return JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
}
function decodeBytes(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  return Buffer.from(padded, "base64");
}
async function createSigner() {
  const pair = await webcrypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]
  );
  const privateJwk = await webcrypto.subtle.exportKey("jwk", pair.privateKey);
  const publicJwk = await webcrypto.subtle.exportKey("jwk", pair.publicKey);
  return {
    signer: new CloudflareEs256DeviceCredentialSigner(JSON.stringify(privateJwk), "ocde-test-issuer-1"),
    publicKey: await webcrypto.subtle.importKey(
      "jwk", publicJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]
    )
  };
}

test("credential signer emits a verified ES256 JWS with the exact profile and role capabilities", async () => {
  const { signer, publicKey } = await createSigner();
  const issued = await signer.sign(input);
  const token = issued.jws;
  const [protectedHeader, payload, signature] = token.split(".");
  assert.ok(protectedHeader && payload && signature);
  assert.equal(await webcrypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" }, publicKey, decodeBytes(signature),
    new TextEncoder().encode(protectedHeader + "." + payload)
  ), true);
  const header = decodeSegment(protectedHeader);
  const claims = decodeSegment(payload);
  assert.deepEqual(header, { alg: "ES256", typ: "JWT", kid: "ocde-test-issuer-1" });
  assert.deepEqual(Object.keys(claims), [
    "iss", "aud", "sub", "jti", "merchant_id", "store_id", "installation_id",
    "device_role", "capabilities", "authority_epoch", "device_key_sha256",
    "credential_version", "challenge_id", "challenge_nonce_sha256",
    "protocol_version", "iat", "nbf", "exp"
  ]);
  assert.equal(claims.iss, "https://berkahtigaputeri.co.id");
  assert.equal(claims.aud, "berkah-pos-device-peer");
  assert.equal(claims.sub, input.deviceId);
  assert.match(claims.jti, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(issued.serial, claims.jti);
  assert.equal(issued.credentialVersion, input.credentialVersion);
  assert.equal(claims.merchant_id, input.merchantId);
  assert.equal(claims.store_id, input.storeId);
  assert.equal(claims.installation_id, input.installationId);
  assert.equal(claims.device_role, "POS_REPLICA");
  assert.deepEqual(claims.capabilities, [
    "READ_CATALOG", "READ_STOCK_PROJECTION", "SUBMIT_STOCK_COMMAND"
  ]);
  assert.equal(claims.authority_epoch, input.authorityEpoch);
  assert.equal(claims.device_key_sha256, input.publicKeyFingerprintSha256);
  assert.equal(claims.credential_version, 1);
  assert.equal(claims.challenge_id, input.challengeId);
  assert.equal(claims.challenge_nonce_sha256, input.challengeNonceSha256);
  assert.equal(claims.protocol_version, 1);
  assert.equal(claims.iat, NOW);
  assert.equal(claims.nbf, NOW);
  assert.equal(claims.exp - claims.iat, 7 * 24 * 60 * 60);
});

test("Inventory Authority receives only the authority role capability profile", async () => {
  const { signer } = await createSigner();
  const issued = await signer.sign({ ...input, deviceRole: "INVENTORY_AUTHORITY" });
  assert.deepEqual(decodeSegment(issued.jws.split(".")[1]).capabilities, [
    "READ_CATALOG", "READ_STOCK_PROJECTION", "WRITE_CANONICAL_STOCK", "ACCEPT_STOCK_COMMANDS"
  ]);
});

test("signer rejects unsupported, malformed, or out-of-range profile fields", async () => {
  const { signer } = await createSigner();
  await assert.rejects(() => signer.sign({ ...input, deviceRole: "OWNER" }));
  await assert.rejects(() => signer.sign({ ...input, deviceId: "bad id" }));
  await assert.rejects(() => signer.sign({ ...input, publicKeyFingerprintSha256: "not-a-fingerprint" }));
  await assert.rejects(() => signer.sign({ ...input, challengeNonceSha256: "not-a-digest" }));
  await assert.rejects(() => signer.sign({ ...input, challengeNonceSha256: "B".repeat(43) }));
  await assert.rejects(() => signer.sign({ ...input, authorityEpoch: -1 }));
  await assert.rejects(() => signer.sign({ ...input, credentialVersion: 0 }));
  await assert.rejects(() => signer.sign({ ...input, issuedAtEpochSeconds: 1.5 }));
});

test("signer rejects invalid key IDs and non-P-256 or public-only signing keys", async () => {
  assert.throws(() => new CloudflareEs256DeviceCredentialSigner("{}", "bad key id"));
  assert.throws(() => new CloudflareEs256DeviceCredentialSigner("{", "issuer-1"));
  const pair = await webcrypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]
  );
  const publicJwk = await webcrypto.subtle.exportKey("jwk", pair.publicKey);
  assert.throws(() => new CloudflareEs256DeviceCredentialSigner(JSON.stringify(publicJwk), "issuer-1"));
});
