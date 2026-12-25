import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { route } from "../src/index.ts";
import { decryptEnvelope } from "../src/crypto.ts";
import { addUtcDays } from "../src/dates.ts";
import { invalidateLicenseConfigCache } from "../src/config.ts";

class TestStatement {
  constructor(db, sql) { this.db = db; this.sql = sql; this.values = []; }
  bind(...values) { this.values = values; return this; }
  async first() {
    try { return this.db.sqlite.prepare(this.sql).get(...this.values) ?? null; }
    catch (error) { this.db.lastSqlError = { sql: this.sql, message: String(error) }; throw error; }
  }
  async all() {
    try { return { results: this.db.sqlite.prepare(this.sql).all(...this.values) }; }
    catch (error) { this.db.lastSqlError = { sql: this.sql, message: String(error) }; throw error; }
  }
  async run() {
    try {
      const result = this.db.sqlite.prepare(this.sql).run(...this.values);
      return { meta: { changes: Number(result.changes) } };
    } catch (error) {
      this.db.lastSqlError = { sql: this.sql, message: String(error) };
      throw error;
    }
  }
}
class TestDatabase {
  constructor() {
    this.sqlite = new DatabaseSync(":memory:");
    this.sqlite.exec("PRAGMA foreign_keys=ON");
    for (const name of [
      "0001_initial.sql",
      "0002_email_outbox_delivery_metadata.sql",
      "0003_midtrans_checkout.sql",
      "0004_child3_config_admin.sql",
      "0005_child04_payload_hash_refund_timestamp.sql"
    ]) {
      this.sqlite.exec(readFileSync(new URL("../migrations/" + name, import.meta.url), "utf8"));
    }
  }
  prepare(sql) { return new TestStatement(this, sql); }
  async batch(statements) {
    this.sqlite.exec("BEGIN IMMEDIATE");
    try {
      const results = statements.map(statement => {
        const result = this.sqlite.prepare(statement.sql).run(...statement.values);
        return { meta: { changes: Number(result.changes) } };
      });
      this.sqlite.exec("COMMIT");
      return results;
    } catch (error) {
      this.lastBatchError = { message: String(error) };
      this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }
  close() {
    invalidateLicenseConfigCache(this);
    this.sqlite.close();
  }
}

const vectors = JSON.parse(readFileSync(new URL("../../test-vectors.json", import.meta.url), "utf8"));
const derPrefixSpki = Buffer.from("302a300506032b6570032100", "hex");
const derPrefixPkcs8 = Buffer.from("302e020100300506032b657004220420", "hex");
const key2 = (() => {
  const vector = vectors.ed25519_keys["2"];
  const seed = Buffer.from(vector.seed_hex_test_only, "hex");
  const rawPublic = Buffer.from(vector.public_key_raw_base64url, "base64url");
  return {
    privateKey: Buffer.concat([derPrefixPkcs8, seed]).toString("base64"),
    publicKey: Buffer.concat([derPrefixSpki, rawPublic]).toString("base64")
  };
})();
const key2Fingerprint = createHash("sha256")
  .update(Buffer.from(key2.publicKey, "base64"))
  .digest("hex");
const OUTBOX_KEY = Buffer.alloc(32, 2).toString("base64");
const envFor = DB => ({
  DB,
  EMAIL_VERIFICATION_PEPPER: Buffer.alloc(32, 1).toString("base64"),
  EMAIL_OUTBOX_ENCRYPTION_KEY: OUTBOX_KEY,
  LICENSE_ACTIVE_KEY_VERSION: "2",
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V2: key2.privateKey,
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V2: key2.publicKey,
  LICENSE_PUBLIC_KEY_SHA256_V2: key2Fingerprint
});
const request = (path, method = "GET", body, headers = {}) => new Request(
  "https://berkahtigaputeri.co.id" + path,
  {
    method,
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...headers
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  }
);
const readJson = response => response.json();
const EMAIL = "trial-snapshot@example.com";
const HWID = "c".repeat(64);

async function createPendingTrial(db, env, email = EMAIL, hwid = HWID) {
  const response = await route(request("/api/license/trial-request", "POST", { email, hwid }), env);
  assert.equal(response.status, 202);
  const pending = db.sqlite.prepare(
    "SELECT * FROM verification_tokens WHERE email=? AND hwid=? AND status='PENDING' ORDER BY created_at DESC LIMIT 1"
  ).get(email, hwid);
  assert.ok(pending);
  const outbox = db.sqlite.prepare(
    "SELECT * FROM email_outbox WHERE event_type='TRIAL_VERIFICATION' AND trial_verification_id=? ORDER BY created_at DESC LIMIT 1"
  ).get(pending.id);
  assert.ok(outbox);
  const plaintext = await decryptEnvelope(
    OUTBOX_KEY,
    outbox.sensitive_payload_ciphertext,
    outbox.sensitive_payload_nonce,
    outbox.idempotency_key
  );
  return { pending, token: JSON.parse(plaintext).token };
}
async function confirmTrial(env, token) {
  const response = await route(request("/api/license/verify/confirm", "POST", { token }), env);
  if (response.status >= 500) {
    console.error("TRIAL_CONFIRM_DIAGNOSTIC", JSON.stringify({
      response: await response.clone().text(),
      lastSqlError: env.DB.lastSqlError?.message ?? null,
      lastSql: env.DB.lastSqlError?.sql ?? null,
      lastBatchError: env.DB.lastBatchError?.message ?? null
    }));
  }
  return response;
}
function count(db, sql, ...values) {
  return db.sqlite.prepare(sql).get(...values).count;
}

test("accepted trial snapshots survive policy changes and trial disablement before confirmation", async () => {
  const db = new TestDatabase();
  try {
    const env = envFor(db);
    const { pending, token } = await createPendingTrial(db, env);
    assert.equal(pending.trial_days_snapshot, 7);
    assert.equal(pending.verification_expiry_minutes_snapshot, 30);
    db.sqlite.prepare(
      "UPDATE licence_config SET trial_days=14,verification_expiry_minutes=60,grace_days=5,trial_enabled=0 WHERE id=1"
    ).run();

    const response = await confirmTrial(env, token);
    assert.equal(response.status, 200);
    const body = await readJson(response);
    const issuedDate = new Date().toISOString().slice(0, 10);
    assert.equal(body.data.exp, addUtcDays(issuedDate, 7));

    const storedPending = db.sqlite.prepare("SELECT status,trial_days_snapshot FROM verification_tokens WHERE id=?")
      .get(pending.id);
    assert.equal(storedPending.status, "CONSUMED");
    assert.equal(storedPending.trial_days_snapshot, 7);
    const license = db.sqlite.prepare(
      "SELECT exp,trial_days_snapshot,term_days_snapshot,config_snapshot_json FROM licenses WHERE plan_term='TRIAL'"
    ).get();
    assert.equal(license.exp, addUtcDays(issuedDate, 7));
    assert.equal(license.trial_days_snapshot, 7);
    assert.equal(license.term_days_snapshot, 7);
    const licenseConfig = JSON.parse(license.config_snapshot_json);
    assert.equal(licenseConfig.trial_days, 7);
    assert.equal(licenseConfig.grace_days, 5);
    assert.equal(licenseConfig.verification_expiry_minutes_at_issue, 30);
    assert.equal(count(db, "SELECT COUNT(*) AS count FROM audit_log WHERE action='TRIAL_ISSUED'"), 1);
    assert.equal(count(db, "SELECT COUNT(*) AS count FROM email_outbox WHERE event_type='TRIAL_WELCOME'"), 1);
    assert.equal(count(db, "SELECT COUNT(*) AS count FROM reminders_log WHERE reminder_type='TRIAL_WELCOME'"), 1);
  } finally { db.close(); }
});

test("verification resend preserves accepted snapshots after configuration changes and trial disablement", async () => {
  const db = new TestDatabase();
  try {
    const env = envFor(db);
    const { pending: original } = await createPendingTrial(db, env);
    db.sqlite.prepare(
      "UPDATE licence_config SET trial_days=14,verification_expiry_minutes=60,trial_enabled=0 WHERE id=1"
    ).run();

    const response = await route(request("/api/license/verification/resend", "POST", {
      email: EMAIL,
      hwid: HWID
    }), env);
    assert.equal(response.status, 202);
    const old = db.sqlite.prepare("SELECT status FROM verification_tokens WHERE id=?").get(original.id);
    assert.equal(old.status, "SUPERSEDED");
    const replacement = db.sqlite.prepare(
      "SELECT * FROM verification_tokens WHERE email=? AND hwid=? AND status='PENDING' ORDER BY created_at DESC LIMIT 1"
    ).get(EMAIL, HWID);
    assert.ok(replacement);
    assert.equal(replacement.trial_days_snapshot, 7);
    assert.equal(replacement.verification_expiry_minutes_snapshot, 30);

    const outbox = db.sqlite.prepare(
      "SELECT * FROM email_outbox WHERE event_type='TRIAL_VERIFICATION' AND trial_verification_id=?"
    ).get(replacement.id);
    const plaintext = await decryptEnvelope(
      OUTBOX_KEY,
      outbox.sensitive_payload_ciphertext,
      outbox.sensitive_payload_nonce,
      outbox.idempotency_key
    );
    const token = JSON.parse(plaintext).token;
    const confirmation = await confirmTrial(env, token);
    assert.equal(confirmation.status, 200);
    assert.equal(count(db, "SELECT COUNT(*) AS count FROM licenses WHERE plan_term='TRIAL' AND trial_days_snapshot=7"), 1);
  } finally { db.close(); }
});

test("replayed trial token cannot create a second license, welcome outbox or issuance audit", async () => {
  const db = new TestDatabase();
  try {
    const env = envFor(db);
    const { token } = await createPendingTrial(db, env);
    assert.equal((await confirmTrial(env, token)).status, 200);
    const replay = await confirmTrial(env, token);
    assert.equal(replay.status, 409);
    assert.equal((await readJson(replay)).error.code, "TOKEN_ALREADY_USED");
    assert.equal(count(db, "SELECT COUNT(*) AS count FROM licenses WHERE plan_term='TRIAL'"), 1);
    assert.equal(count(db, "SELECT COUNT(*) AS count FROM email_outbox WHERE event_type='TRIAL_WELCOME'"), 1);
    assert.equal(count(db, "SELECT COUNT(*) AS count FROM audit_log WHERE action='TRIAL_ISSUED'"), 1);
  } finally { db.close(); }
});

test("concurrent confirmations consume one pending trial exactly once", async () => {
  const db = new TestDatabase();
  try {
    const env = envFor(db);
    const { token } = await createPendingTrial(db, env);
    const responses = await Promise.all([confirmTrial(env, token), confirmTrial(env, token)]);
    assert.deepEqual(responses.map(x=>x.status).sort(), [200,409]);
    assert.equal(count(db, "SELECT COUNT(*) AS count FROM licenses WHERE plan_term='TRIAL'"), 1);
    assert.equal(count(db, "SELECT COUNT(*) AS count FROM email_outbox WHERE event_type='TRIAL_WELCOME'"), 1);
    assert.equal(count(db, "SELECT COUNT(*) AS count FROM audit_log WHERE action='TRIAL_ISSUED'"), 1);
  } finally { db.close(); }
});

test("expired pending trial cannot issue a license", async () => {
  const db = new TestDatabase();
  try {
    const env = envFor(db);
    const { pending, token } = await createPendingTrial(db, env);
    const expired = new Date(Date.now()-60_000).toISOString();
    db.sqlite.prepare("UPDATE verification_tokens SET expires_at=?,token_expires_at=? WHERE id=?")
      .run(expired,expired,pending.id);
    const response = await confirmTrial(env, token);
    assert.equal(response.status, 410);
    assert.equal((await readJson(response)).error.code, "TOKEN_EXPIRED");
    assert.equal(count(db, "SELECT COUNT(*) AS count FROM licenses WHERE plan_term='TRIAL'"), 0);
    assert.equal(db.sqlite.prepare("SELECT status FROM verification_tokens WHERE id=?").get(pending.id).status, "PENDING");
  } finally { db.close(); }
});

test("legacy pending verification with NULL trial snapshot is superseded, cancelled and audited", async () => {
  const db = new TestDatabase();
  try {
    const env = envFor(db);
    const { pending, token } = await createPendingTrial(db, env);
    db.sqlite.prepare("UPDATE verification_tokens SET trial_days_snapshot=NULL WHERE id=?").run(pending.id);
    const response = await confirmTrial(env, token);
    assert.equal(response.status, 409);
    assert.equal((await readJson(response)).error.code, "TRIAL_POLICY_SNAPSHOT_MISSING");
    assert.equal(db.sqlite.prepare("SELECT status FROM verification_tokens WHERE id=?").get(pending.id).status, "SUPERSEDED");
    const outbox = db.sqlite.prepare(
      "SELECT status,safe_error_code,sensitive_payload_ciphertext,sensitive_payload_nonce FROM email_outbox " +
      "WHERE event_type='TRIAL_VERIFICATION' AND trial_verification_id=?"
    ).get(pending.id);
    assert.equal(outbox.status, "FAILED");
    assert.equal(outbox.safe_error_code, "TRIAL_POLICY_SNAPSHOT_UNAVAILABLE");
    assert.equal(outbox.sensitive_payload_ciphertext, null);
    assert.equal(outbox.sensitive_payload_nonce, null);
    const audit = db.sqlite.prepare(
      "SELECT action,target_type,target_id,new_value_json,subject_hwid_hash FROM audit_log " +
      "WHERE action='TRIAL_POLICY_SNAPSHOT_REJECTED' AND target_id=?"
    ).get(pending.id);
    assert.equal(audit.action, "TRIAL_POLICY_SNAPSHOT_REJECTED");
    assert.equal(audit.target_type, "VERIFICATION");
    assert.match(audit.subject_hwid_hash, /^[0-9a-f]{64}$/);
    assert.equal(JSON.parse(audit.new_value_json).decision, "SUPERSEDED");
    assert.equal(count(db, "SELECT COUNT(*) AS count FROM licenses WHERE plan_term='TRIAL'"), 0);
  } finally { db.close(); }
});

test("invalid request-time verification expiry snapshot is also rejected", async () => {
  const db = new TestDatabase();
  try {
    const env = envFor(db);
    const { pending, token } = await createPendingTrial(db, env);
    db.sqlite.prepare("UPDATE verification_tokens SET verification_expiry_minutes_snapshot=0 WHERE id=?").run(pending.id);
    const response = await confirmTrial(env, token);
    assert.equal(response.status, 409);
    assert.equal((await readJson(response)).error.code, "TRIAL_POLICY_SNAPSHOT_INVALID");
    assert.equal(db.sqlite.prepare("SELECT status FROM verification_tokens WHERE id=?").get(pending.id).status, "SUPERSEDED");
    assert.equal(count(db, "SELECT COUNT(*) AS count FROM licenses WHERE plan_term='TRIAL'"), 0);
  } finally { db.close(); }
});

test("grace_days remains LIVE for status labels and never changes the expiry date", async () => {
  const db = new TestDatabase();
  try {
    const env = envFor(db);
    const { token } = await createPendingTrial(db, env);
    const confirmed = await confirmTrial(env, token);
    assert.equal(confirmed.status, 200);
    const issued = new Date().toISOString().slice(0, 10);
    const yesterday = addUtcDays(issued, -1);
    db.sqlite.prepare("UPDATE licenses SET exp=? WHERE plan_term='TRIAL'").run(yesterday);

    db.sqlite.prepare("UPDATE licence_config SET grace_days=5 WHERE id=1").run();
    invalidateLicenseConfigCache(db);
    const inGrace = await route(request("/api/license/check", "POST", {email:EMAIL,hwid:HWID}), env);
    assert.equal((await readJson(inGrace)).data.status, "EXPIRED_GRACE");

    db.sqlite.prepare("UPDATE licence_config SET grace_days=0 WHERE id=1").run();
    invalidateLicenseConfigCache(db);
    const expired = await route(request("/api/license/check", "POST", {email:EMAIL,hwid:HWID}), env);
    const body = await readJson(expired);
    assert.equal(body.data.status, "EXPIRED");
    assert.equal(db.sqlite.prepare("SELECT exp FROM licenses WHERE plan_term='TRIAL'").get().exp, yesterday);
  } finally { db.close(); }
});
