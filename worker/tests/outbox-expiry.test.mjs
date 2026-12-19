import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { deliverOutboxEvent, purgeExpiredVerificationPayloads } from "../src/outbox.ts";

test("superseded verification outbox rows are not sent again", async () => {
  const row = {
    id: "outbox-superseded",
    idempotency_key: "TRIAL_VERIFICATION:pending:1",
    event_type: "TRIAL_VERIFICATION",
    trial_verification_id: "pending",
    template_variables_json: '{"template":"TRIAL_VERIFICATION"}',
    recipient_email: "buyer@example.com",
    sensitive_payload_ciphertext: null,
    sensitive_payload_nonce: null,
    status: "FAILED",
    safe_error_code: "VERIFICATION_SUPERSEDED",
    attempt_count: 0
  };
  const DB = {
    prepare() {
      throw new Error("A superseded event must not access the database or sender.");
    }
  };
  let sends = 0;
  const result = await deliverOutboxEvent({ DB }, row, {
    async send() {
      sends += 1;
      return { status: "SENT" };
    }
  });
  assert.equal(result, "FAILED");
  assert.equal(sends, 0);
});

test("expired UNKNOWN verification envelopes are wiped without changing other event types", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    sqlite.exec(`
      CREATE TABLE trial_verifications(id TEXT PRIMARY KEY, expires_at TEXT NOT NULL);
      CREATE TABLE email_outbox(
        id TEXT PRIMARY KEY,
        event_type TEXT NOT NULL,
        trial_verification_id TEXT,
        status TEXT NOT NULL,
        sensitive_payload_ciphertext TEXT,
        sensitive_payload_nonce TEXT,
        safe_error_code TEXT,
        updated_at TEXT NOT NULL
      );
    `);
    sqlite.prepare("INSERT INTO trial_verifications(id,expires_at) VALUES(?,?)")
      .run("expired-verification", "2026-12-18T23:59:59.000Z");
    sqlite.prepare("INSERT INTO trial_verifications(id,expires_at) VALUES(?,?)")
      .run("active-verification", "2026-12-20T00:00:00.000Z");
    const insert = sqlite.prepare("INSERT INTO email_outbox VALUES(?,?,?,?,?,?,?,?)");
    insert.run("expired-event", "TRIAL_VERIFICATION", "expired-verification", "UNKNOWN", "encrypted-a", "nonce-a", null, "2026-12-19T00:00:00.000Z");
    insert.run("active-event", "TRIAL_VERIFICATION", "active-verification", "UNKNOWN", "encrypted-b", "nonce-b", null, "2026-12-19T00:00:00.000Z");
    insert.run("paid-event", "PAID_LICENSE", null, "UNKNOWN", "encrypted-c", "nonce-c", null, "2026-12-19T00:00:00.000Z");

    const DB = {
      prepare(sql) {
        let values = [];
        return {
          bind(...args) { values = args; return this; },
          async run() {
            const result = sqlite.prepare(sql).run(...values);
            return { meta: { changes: Number(result.changes) } };
          }
        };
      }
    };
    const purged = await purgeExpiredVerificationPayloads(
      { DB },
      "2026-12-19T00:00:00.000Z"
    );
    assert.equal(purged, 1);
    const expired = sqlite.prepare("SELECT * FROM email_outbox WHERE id='expired-event'").get();
    assert.equal(expired.sensitive_payload_ciphertext, null);
    assert.equal(expired.sensitive_payload_nonce, null);
    assert.equal(expired.safe_error_code, "VERIFICATION_EXPIRED");
    const active = sqlite.prepare("SELECT * FROM email_outbox WHERE id='active-event'").get();
    assert.equal(active.sensitive_payload_ciphertext, "encrypted-b");
    assert.equal(active.sensitive_payload_nonce, "nonce-b");
    const paid = sqlite.prepare("SELECT * FROM email_outbox WHERE id='paid-event'").get();
    assert.equal(paid.sensitive_payload_ciphertext, "encrypted-c");
    assert.equal(paid.sensitive_payload_nonce, "nonce-c");
  } finally {
    sqlite.close();
  }
});
