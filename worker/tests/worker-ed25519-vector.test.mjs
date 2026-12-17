import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";

const vector = JSON.parse(
  await readFile(new URL("./fixtures/worker-ed25519-vector.json", import.meta.url), "utf8")
);
const payload = Buffer.from(vector.payloadBase64, "base64");
const signature = Buffer.from(vector.signatureBase64Url, "base64url");
const publicSpki = Buffer.from(vector.publicKeySpkiBase64, "base64");

test("shared WebCrypto Ed25519 vector has canonical .btplic bytes and verifies", async () => {
  assert.equal(payload.toString("utf8"), vector.canonicalJson);
  assert.equal(Buffer.from(vector.canonicalJson, "utf8").toString("base64"), vector.payloadBase64);
  assert.deepEqual(
    Object.keys(JSON.parse(vector.canonicalJson)),
    ["v", "email", "hwid", "plan", "modules", "exp", "issued"]
  );
  const parts = vector.licenseFile.split(".");
  assert.equal(parts.length, 2);
  assert.equal(parts[0], vector.payloadBase64);
  assert.equal(parts[1], vector.signatureBase64Url);
  assert.equal(signature.length, 64);

  const digest = await webcrypto.subtle.digest("SHA-256", publicSpki);
  assert.equal(Buffer.from(digest).toString("hex"), vector.publicKeySha256);
  const publicKey = await webcrypto.subtle.importKey(
    "spki", publicSpki, { name: "Ed25519" }, false, ["verify"]
  );
  assert.equal(
    await webcrypto.subtle.verify("Ed25519", publicKey, signature, payload),
    true
  );
});

test("shared vector rejects altered canonical bytes", async () => {
  const publicKey = await webcrypto.subtle.importKey(
    "spki", publicSpki, { name: "Ed25519" }, false, ["verify"]
  );
  const altered = payload.slice();
  altered[0] ^= 1;
  assert.equal(
    await webcrypto.subtle.verify("Ed25519", publicKey, signature, altered),
    false
  );
});

test("shared vector rejects a different Ed25519 public key", async () => {
  const other = await webcrypto.subtle.generateKey(
    { name: "Ed25519" }, true, ["sign", "verify"]
  );
  assert.equal(
    await webcrypto.subtle.verify("Ed25519", other.publicKey, signature, payload),
    false
  );
});
