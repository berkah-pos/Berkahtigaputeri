import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHwidV2 } from "../src/hwid.ts";
import { normalizeEmail } from "../src/validation.ts";
import {
  base64Url,
  canonicalLicenseJson,
  signLicense,
  verifyLicenseToken
} from "../src/crypto.ts";
import { addUtcDays, entitlementStatus } from "../src/dates.ts";

const vectors = JSON.parse(await readFile(new URL("../../test-vectors.json", import.meta.url), "utf8"));
const derPrefixSpki = Buffer.from("302a300506032b6570032100", "hex");
const derPrefixPkcs8 = Buffer.from("302e020100300506032b657004220420", "hex");
const keyFor = version => {
  const item = vectors.ed25519_keys[String(version)];
  const seed = Buffer.from(item.seed_hex_test_only, "hex");
  const rawPublic = Buffer.from(item.public_key_raw_base64url, "base64url");
  return {
    privateKey: Buffer.concat([derPrefixPkcs8, seed]).toString("base64"),
    publicKey: Buffer.concat([derPrefixSpki, rawPublic]).toString("base64")
  };
};
const key1 = keyFor(1);
const key2 = keyFor(2);
const signingEnv = {
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V1: key1.privateKey,
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V1: key1.publicKey,
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V2: key2.privateKey,
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V2: key2.publicKey
};

test("all shared HWID v2 vectors match Android canonical input and SHA-256", async () => {
  for (const vector of vectors.hwid_v2) {
    const result = await createHwidV2(
      vector.android_id_input,
      vector.model_input,
      vector.manufacturer_input
    );
    assert.equal(result.available, true);
    assert.equal(result.canonical, vector.canonical_input);
    assert.equal(result.hwid, vector.expected_hwid);
  }
});

test("all shared email normalization vectors preserve plus tags and NFC", () => {
  for (const vector of vectors.email_normalization) {
    assert.equal(normalizeEmail(vector.input), vector.expected);
  }
});

test("canonical string escaping matches the exact shared UTF-8 JSON vector", () => {
  const item = vectors.canonical_json_escape;
  const json = canonicalLicenseJson({
    v: 1,
    email: item.input,
    hwid: vectors.hwid_v2[0].expected_hwid,
    plan: "TRIAL",
    modules: ["COMPLETE"],
    exp: "2026-12-24",
    issued: "2026-12-17"
  });
  const parsed = JSON.parse(json);
  assert.equal(JSON.stringify(parsed.email), item.expected_json_string);
  assert.equal(json.includes("slash/"), true);
  assert.equal(Buffer.from(json, "utf8").includes(Buffer.from("\\u0001")), true);
});

test("Worker Ed25519 signer emits byte-exact canonical v1 and v2 shared licenses", async () => {
  for (const vector of vectors.licenses.filter(item => item.expected === "VALID")) {
    const version = vector.payload.v;
    const expectedKey = version === 1 ? key1.publicKey : key2.publicKey;
    const expectedFingerprint = requireFingerprint(expectedKey);
    const result = await signLicense(signingEnv, vector.payload, expectedFingerprint);
    assert.equal(result.canonical, vector.canonical_json);
    assert.equal(result.file, vector.license_token);
    const verified = await verifyLicenseToken(result.file, signingEnv);
    assert.deepEqual(verified.payload, vector.payload);
  }
});

test("shared license vectors map invalid, modified, unknown-version and padded tokens to final errors", async () => {
  for (const vector of vectors.licenses) {
    if (vector.expected === "VALID") continue;
    await assert.rejects(
      () => verifyLicenseToken(vector.license_token, signingEnv),
      new RegExp(vector.expected)
    );
  }
});

test("date-only UTC, exclusive exp, grace boundary and active-through match shared vector", () => {
  for (const vector of vectors.date_rules) {
    if (vector.exp && vector.effective_today) {
      assert.equal(addUtcDays(vector.exp, -1), vector.aktif_sampai ?? "2026-12-23");
      const expected = vector.expected === "ACTIVE_OR_TRIAL_ACTIVE"
        ? "ACTIVE"
        : vector.expected;
      assert.equal(entitlementStatus(vector.exp, vector.effective_today, vector.grace_days), expected);
    }
  }
  assert.equal(addUtcDays("2026-12-24", 7), "2026-12-31");
});

function requireFingerprint(publicSpkiBase64) {
  const { createHash } = require("node:crypto");
  return createHash("sha256").update(Buffer.from(publicSpkiBase64, "base64")).digest("hex");
}
