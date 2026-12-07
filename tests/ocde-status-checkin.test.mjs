import assert from "node:assert/strict";
import test from "node:test";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { onRequest } from "../functions/api/ocde/[[path]].ts";

const ORIGIN = "https://berkahtigaputeri.co.id";
const DEVICE_ID = "device-checkin-0001";
const INSTALLATION_ID = "installation-checkin-01";
const CHALLENGE_ID = "challenge-checkin-0001";
const NONCE = "one-time-status-nonce-0001";

const keyPair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const publicSpki = keyPair.publicKey.export({ type: "spki", format: "der" });
const publicKeyBase64Url = Buffer.from(publicSpki).toString("base64url");
const nonceHash = createHash("sha256").update(NONCE).digest("base64url");

class Statement {
  constructor(db, sql) {
    this.db = db;
    this.sql = sql;
    this.values = [];
  }

  bind(...values) {
    this.values = values;
    return this;
  }

  first() {
    return this.db.first(this.sql, this.values);
  }

  run() {
    return this.db.run(this.sql, this.values);
  }

  all() {
    return this.db.all(this.sql, this.values);
  }
}

class CheckinDatabase {
  constructor({ rotateKeyAfterProof = false } = {}) {
    this.rotateKeyAfterProof = rotateKeyAfterProof;
    this.device = {
      id: DEVICE_ID,
      merchant_id: "merchant-checkin-01",
      store_id: "store-checkin-01",
      installation_id: INSTALLATION_ID,
      display_label: "Terminal check-in",
      device_role: "POS_REPLICA",
      status: "APPROVED",
      public_key_spki_b64: publicKeyBase64Url,
      public_key_fingerprint_sha256: "a".repeat(64),
      authority_epoch: 3,
      suspended_at_epoch_ms: null,
      credential_serial: "serial-checkin-00000000000000000001",
      credential_version: 1
    };
    this.challenge = {
      id: CHALLENGE_ID,
      device_id: DEVICE_ID,
      nonce_hash: nonceHash,
      expires_at_epoch_ms: Date.now() + 60_000,
      consumed_at_epoch_ms: null,
      installation_id: INSTALLATION_ID
    };
    this.lastCheckinAt = null;
    this.consumptions = 0;
    this.checkinWrites = 0;
  }

  prepare(sql) {
    return new Statement(this, sql);
  }

  async first(sql, values) {
    const query = sql.replace(/\s+/g, " ").trim();
    if (query.includes("FROM ocde_device_challenges c JOIN ocde_devices d ON d.id = c.device_id")) {
      const [challengeId, deviceId] = values;
      if (challengeId !== this.challenge.id || deviceId !== this.device.id) return null;
      return {
        ...this.challenge,
        id: this.device.id,
        merchant_id: this.device.merchant_id,
        store_id: this.device.store_id,
        device_installation_id: this.device.installation_id,
        display_label: this.device.display_label,
        device_role: this.device.device_role,
        status: this.device.status,
        public_key_spki_b64: this.device.public_key_spki_b64,
        public_key_fingerprint_sha256: this.device.public_key_fingerprint_sha256,
        authority_epoch: this.device.authority_epoch,
        suspended_at_epoch_ms: this.device.suspended_at_epoch_ms,
        credential_serial: this.device.credential_serial,
        credential_version: this.device.credential_version
      };
    }
    if (query.includes("FROM ocde_device_key_rotations")) return null;
    return null;
  }

  async all() {
    return { results: [] };
  }

  async run(sql, values) {
    const query = sql.replace(/\s+/g, " ").trim();
    if (query.startsWith("UPDATE ocde_device_challenges SET consumed_at_epoch_ms")) {
      const [now, challengeId, deviceId, expiresAfter] = values;
      if (challengeId !== this.challenge.id || deviceId !== this.device.id ||
          this.challenge.consumed_at_epoch_ms !== null ||
          this.challenge.expires_at_epoch_ms <= expiresAfter) {
        return { success: true, meta: { changes: 0 } };
      }
      this.challenge.consumed_at_epoch_ms = now;
      this.consumptions += 1;
      if (this.rotateKeyAfterProof) {
        this.device.public_key_fingerprint_sha256 = "b".repeat(64);
        this.rotateKeyAfterProof = false;
      }
      return { success: true, meta: { changes: 1 } };
    }
    if (query.startsWith("UPDATE ocde_devices SET last_signed_status_checkin_at_epoch_ms")) {
      const [timestamp, , deviceId, installationId, merchantId, storeId, fingerprint] = values;
      if (deviceId !== this.device.id || installationId !== this.device.installation_id ||
          merchantId !== this.device.merchant_id || storeId !== this.device.store_id ||
          fingerprint !== this.device.public_key_fingerprint_sha256) {
        return { success: true, meta: { changes: 0 } };
      }
      this.lastCheckinAt = timestamp;
      this.checkinWrites += 1;
      return { success: true, meta: { changes: 1 } };
    }
    return { success: true, meta: { changes: 1 } };
  }
}

function statusMessage(nonce = NONCE) {
  return `BERKAH-POS-OCDE-ENROLLMENT-STATUS-V1|${DEVICE_ID}|${INSTALLATION_ID}|${CHALLENGE_ID}|${nonce}`;
}

function signedProof(nonce = NONCE) {
  return sign("sha256", Buffer.from(statusMessage(nonce)), keyPair.privateKey).toString("base64url");
}

async function requestStatus(db, { nonce = NONCE, signature = signedProof(nonce) } = {}) {
  const request = new Request(`${ORIGIN}/api/ocde/device/enrollment/status`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      deviceId: DEVICE_ID,
      installationId: INSTALLATION_ID,
      challengeId: CHALLENGE_ID,
      nonce,
      signatureDerBase64Url: signature
    })
  });
  const response = await onRequest({ request, env: { DB: db } });
  return { response, payload: await response.json() };
}

test("status check-in is written only after a fresh nonce and valid installation signature; replay is rejected", async () => {
  const db = new CheckinDatabase();

  const invalidProof = await requestStatus(db, { signature: Buffer.alloc(48, 1).toString("base64url") });
  assert.equal(invalidProof.response.status, 403);
  assert.equal(db.lastCheckinAt, null);
  assert.equal(db.checkinWrites, 0);
  assert.equal(db.challenge.consumed_at_epoch_ms, null);

  const validProof = await requestStatus(db);
  assert.equal(validProof.response.status, 200);
  assert.equal(validProof.payload.ok, true);
  assert.ok(db.lastCheckinAt > 0);
  assert.equal(db.checkinWrites, 1);
  assert.equal(db.consumptions, 1);
  assert.equal(typeof validProof.payload.status, "string");
  assert.equal("lanRevocationDelivered" in validProof.payload, false);

  const replay = await requestStatus(db);
  assert.equal(replay.response.status, 403);
  assert.equal(db.checkinWrites, 1);
  assert.equal(db.consumptions, 1);
  assert.equal(replay.payload.ok, false);
});

test("a mismatched nonce cannot consume a challenge or update the check-in timestamp", async () => {
  const db = new CheckinDatabase();
  const invalidNonce = "different-status-nonce-0001";
  const result = await requestStatus(db, { nonce: invalidNonce });

  assert.equal(result.response.status, 403);
  assert.equal(db.challenge.consumed_at_epoch_ms, null);
  assert.equal(db.lastCheckinAt, null);
  assert.equal(db.checkinWrites, 0);
});

test("check-in is not persisted when the device key changes after proof verification", async () => {
  const db = new CheckinDatabase({ rotateKeyAfterProof: true });
  const result = await requestStatus(db);

  assert.equal(result.response.status, 409);
  assert.equal(result.payload.ok, false);
  assert.equal(db.consumptions, 1);
  assert.equal(db.lastCheckinAt, null);
  assert.equal(db.checkinWrites, 0);
});

test("expired status challenges do not consume the challenge or update the check-in timestamp", async () => {
  const db = new CheckinDatabase();
  db.challenge.expires_at_epoch_ms = Date.now() - 1;
  const result = await requestStatus(db);

  assert.equal(result.response.status, 403);
  assert.equal(result.payload.ok, false);
  assert.equal(db.challenge.consumed_at_epoch_ms, null);
  assert.equal(db.consumptions, 0);
  assert.equal(db.lastCheckinAt, null);
  assert.equal(db.checkinWrites, 0);
});
