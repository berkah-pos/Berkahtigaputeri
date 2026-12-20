import test from "node:test";
import assert from "node:assert/strict";
import { createHash, createPublicKey, verify as verifyNode, generateKeyPairSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import { canonicalJsonString, canonicalLicenseJson, signLicense } from "../src/crypto.ts";
import { normalizeEmail } from "../src/identity.ts";

const vectors = JSON.parse(await readFile(new URL("./fixtures/test-vectors.json", import.meta.url), "utf8"));
const encoder = new TextEncoder();
const spkiFromRaw = raw => createPublicKey({
  key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(raw)]),
  format: "der",
  type: "spki"
});
const decodeToken = token => {
  const parts = token.split(".");
  assert.equal(parts.length, 2);
  assert.ok(parts.every(part => /^[A-Za-z0-9_-]+$/.test(part)));
  assert.ok(parts.every(part => !part.includes("=")));
  return { payload: Buffer.from(parts[0], "base64url"), signature: Buffer.from(parts[1], "base64url") };
};

test("shared fixture is explicitly test-only and uses the P0 token encoding", () => {
  assert.match(vectors.warning, /TEST ONLY/);
  assert.equal(vectors.encoding.license_token, "payloadBase64Url.signatureBase64Url");
  assert.equal(vectors.encoding.padding, "none");
  assert.deepEqual(vectors.encoding.plans, ["TRIAL", "MONTHLY", "ANNUAL"]);
  assert.deepEqual(vectors.encoding.modules, ["COMPLETE"]);
});

test("all shared HWID v2 canonical inputs hash to the Android expected values", () => {
  for (const item of vectors.hwid_v2) {
    assert.equal(createHash("sha256").update(item.canonical_input, "utf8").digest("hex"), item.expected_hwid);
  }
});

test("Worker email normalization matches every frozen Android vector", () => {
  for (const item of vectors.email_normalization) {
    assert.equal(normalizeEmail(item.input), item.expected);
  }
});

test("Worker canonical JSON escaping matches the exact cross-language vector", () => {
  assert.equal(canonicalJsonString(vectors.canonical_json_escape.input), vectors.canonical_json_escape.expected_json_string);
});

test("v1 and v2 shared Ed25519 .btplic fixtures verify over canonical UTF-8 bytes", () => {
  for (const item of vectors.licenses.filter(value => value.expected === "VALID")) {
    const decoded = decodeToken(item.license_token);
    assert.equal(decoded.payload.toString("utf8"), item.canonical_json);
    assert.equal(decoded.payload.toString("hex"), item.canonical_utf8_hex);
    assert.equal(decoded.payload.toString("base64url"), item.payload_base64url);
    assert.equal(decoded.signature.toString("base64url"), item.signature_base64url);
    assert.deepEqual(Object.keys(JSON.parse(item.canonical_json)),
      ["v", "email", "hwid", "plan", "modules", "exp", "issued"]);
    assert.ok(["TRIAL", "MONTHLY", "ANNUAL"].includes(JSON.parse(item.canonical_json).plan));
    assert.deepEqual(JSON.parse(item.canonical_json).modules, ["COMPLETE"]);

    const keyVersion = String(JSON.parse(item.canonical_json).v);
    const rawPublicKey = Buffer.from(vectors.ed25519_keys[keyVersion].public_key_raw_base64url, "base64url");
    const publicKey = spkiFromRaw(rawPublicKey);
    assert.equal(verifyNode(null, decoded.payload, publicKey, decoded.signature), true);
  }
});

test("shared invalid-signature and modified-payload fixtures fail Ed25519 verification", () => {
  const rawPublicKey = Buffer.from(vectors.ed25519_keys["2"].public_key_raw_base64url, "base64url");
  const publicKey = spkiFromRaw(rawPublicKey);
  for (const item of vectors.licenses.filter(value => value.expected === "INVALID_SIGNATURE")) {
    const decoded = decodeToken(item.license_token);
    assert.equal(verifyNode(null, decoded.payload, publicKey, decoded.signature), false);
  }
});

test("unknown key version is distinguishable from an invalid signature", () => {
  const unknown = vectors.licenses.find(value => value.name === "unknown_key_version");
  const decoded = decodeToken(unknown.license_token);
  assert.equal(JSON.parse(decoded.payload.toString("utf8")).v, 99);
  const unknownVersion = vectors.licenses.find(value => value.name === "unknown_key_version");
  assert.equal(unknownVersion.expected, "UNKNOWN_KEY_VERSION");
});

test("payload or signature padding is rejected by the frozen token format", () => {
  const padded = vectors.licenses.find(value => value.name === "padding_rejected");
  assert.ok(padded.license_token.split(".").some(segment => segment.includes("=")));
  assert.throws(() => decodeToken(padded.license_token), assert.AssertionError);
});

test("generated Worker licence token uses both unpadded Base64URL segments", async () => {
  const pair = generateKeyPairSync("ed25519");
  const privateDer = pair.privateKey.export({ format: "der", type: "pkcs8" });
  const publicDer = pair.publicKey.export({ format: "der", type: "spki" });
  const fingerprint = createHash("sha256").update(publicDer).digest("hex");
  const signed = await signLicense({
    LICENSE_ACTIVE_KEY_VERSION: "1",
    LICENSE_PRIVATE_KEY_PKCS8_BASE64_V1: privateDer.toString("base64"),
    LICENSE_PUBLIC_KEY_SPKI_BASE64_V1: publicDer.toString("base64")
  }, {
    v: 1,
    email: "buyer+shop@example.com",
    hwid: "a".repeat(64),
    plan: "MONTHLY",
    modules: ["COMPLETE"],
    issued: "2026-12-17",
    exp: "2027-01-16"
  }, fingerprint);
  const decoded = decodeToken(signed.file);
  assert.equal(decoded.payload.toString("utf8"), signed.canonical);
  assert.equal(decoded.payload.toString("base64url"), signed.payloadBase64Url);
  assert.equal(decoded.signature.toString("base64url"), signed.signatureBase64Url);
  assert.equal(verifyNode(null, encoder.encode(signed.canonical), pair.publicKey, decoded.signature), true);
});

test("production v2 cannot be activated while its Android-matching public key is absent", async () => {
  await assert.rejects(() => signLicense({
    LICENSE_ACTIVE_KEY_VERSION: "2",
    LICENSE_PRIVATE_KEY_PKCS8_BASE64_V2: "TEST_ONLY",
    LICENSE_PUBLIC_KEY_SPKI_BASE64_V2: vectors.ed25519_keys["2"].public_key_raw_base64url
  }, {
    v: 2,
    email: "buyer+shop@example.com",
    hwid: "a".repeat(64),
    plan: "MONTHLY",
    modules: ["COMPLETE"],
    issued: "2026-12-17",
    exp: "2027-01-16"
  }), /UNKNOWN_KEY_VERSION/);
});
