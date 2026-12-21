import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { enqueueDueLicenseReminders } from "../src/reminders.ts";

class Statement {
  constructor(db, sql) { this.db = db; this.sql = sql; this.values = []; }
  bind(...values) { this.values = values; return this; }
  async first() { return this.db.prepare(this.sql).get(...this.values) ?? null; }
  async all() { return { results: this.db.prepare(this.sql).all(...this.values) }; }
  async run() {
    const result = this.db.prepare(this.sql).run(...this.values);
    return { meta: { changes: Number(result.changes) } };
  }
}
class D1 {
  constructor() {
    this.sqlite = new DatabaseSync(":memory:");
    this.sqlite.exec("PRAGMA foreign_keys=ON");
    for (const migration of [
      "0001_initial.sql",
      "0002_email_outbox_delivery_metadata.sql",
      "0003_midtrans_checkout.sql",
      "0004_child3_config_admin.sql",
      "0005_child04_payload_hash_refund_timestamp.sql"
    ]) {
      this.sqlite.exec(readFileSync(new URL("../migrations/" + migration, import.meta.url), "utf8"));
    }
  }
  prepare(sql) { return new Statement(this.sqlite, sql); }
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
      this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }
  close() { this.sqlite.close(); }
}
const NOW = "2026-12-20T01:00:00.000Z";
const TODAY = "2026-12-20";
const EXP = "2026-12-20";

function seedCustomer(db, id, email, hwid, now = NOW) {
  db.sqlite.prepare(
    "INSERT INTO customers(id,store_name,email,whatsapp,hwid,created_at,updated_at) VALUES(?,?,?,?,?,?,?)"
  ).run(id, "Warung " + id, email, "", hwid, now, now);
}
function seedPaidOrder(db, id, customerId, state = "PAID", now = NOW) {
  db.sqlite.prepare(
    "INSERT INTO orders(id,customer_id,term,amount_rupiah,currency,payment_status,payment_state,created_at,updated_at," +
    "price_snapshot,term_days_snapshot,grace_days_snapshot,refund_window_days_snapshot,config_snapshot_json) " +
    "VALUES(?,?,'MONTHLY',99900,'IDR',?,?,?, ?,99900,30,3,7,'{}')"
  ).run(id, customerId, state === "PAID" ? "PAID" : "FAILED", state, now, now);
}
function seedLicense(db, {
  id, customerId, orderId = null, hwid, planTerm = "TRIAL", status = "ACTIVE", exp = EXP
}) {
  db.sqlite.prepare(
    "INSERT INTO licenses(id,customer_id,order_id,payload,license_file,plan,modules,issued,exp,status," +
    "entitlement_type,created_at,hwid,plan_term,key_version,config_snapshot_json,term_days_snapshot,trial_days_snapshot) " +
    "VALUES(?,?,?,'{}','payload.signature','COMPLETE','[\"COMPLETE\"]','2026-12-01',?,?,?,? ,?,?,1,'{}',?,?)"
  ).run(id, customerId, orderId, exp, status, planTerm === "TRIAL" ? "TRIAL" : "PAID",
    NOW, hwid, planTerm, planTerm === "TRIAL" ? 7 : 30, planTerm === "TRIAL" ? 7 : null);
}

test("daily reminders use configured dates, encrypt outbox payload and deduplicate exact UTC date", async () => {
  const DB = new D1();
  try {
    const paidHwid = "a".repeat(64);
    const trialHwid = "b".repeat(64);
    const convertedHwid = "c".repeat(64);
    const refundedHwid = "d".repeat(64);
    const chargebackHwid = "f".repeat(64);
    const manualReviewHwid = "1".repeat(64);

    seedCustomer(DB, "cust-paid", "paid@example.com", paidHwid);
    seedPaidOrder(DB, "order-paid", "cust-paid", "PAID");
    seedLicense(DB, { id: "license-paid", customerId: "cust-paid", orderId: "order-paid", hwid: paidHwid, planTerm: "MONTHLY" });

    seedCustomer(DB, "cust-trial", "trial@example.com", trialHwid);
    seedLicense(DB, { id: "license-trial", customerId: "cust-trial", hwid: trialHwid });

    seedCustomer(DB, "cust-converted-trial", "converted-trial@example.com", convertedHwid);
    seedLicense(DB, { id: "license-converted-trial", customerId: "cust-converted-trial", hwid: convertedHwid });
    seedCustomer(DB, "cust-converted-paid", "converted-paid@example.com", convertedHwid);
    seedPaidOrder(DB, "order-converted-paid", "cust-converted-paid", "PAID");
    seedLicense(DB, {
      id: "license-converted-paid", customerId: "cust-converted-paid",
      orderId: "order-converted-paid", hwid: convertedHwid, planTerm: "MONTHLY"
    });

    seedCustomer(DB, "cust-refunded", "refunded@example.com", refundedHwid);
    seedPaidOrder(DB, "order-refunded", "cust-refunded", "REFUNDED");
    seedLicense(DB, {
      id: "license-refunded", customerId: "cust-refunded",
      orderId: "order-refunded", hwid: refundedHwid, planTerm: "MONTHLY"
    });

    seedCustomer(DB, "cust-chargeback", "chargeback@example.com", chargebackHwid);
    seedPaidOrder(DB, "order-chargeback", "cust-chargeback", "CHARGEBACK");
    seedLicense(DB, {
      id: "license-chargeback", customerId: "cust-chargeback",
      orderId: "order-chargeback", hwid: chargebackHwid, planTerm: "MONTHLY"
    });

    seedCustomer(DB, "cust-manual-review", "manual-review@example.com", manualReviewHwid);
    seedPaidOrder(DB, "order-manual-review", "cust-manual-review", "NEEDS_MANUAL_REVIEW");
    seedLicense(DB, {
      id: "license-manual-review", customerId: "cust-manual-review",
      orderId: "order-manual-review", hwid: manualReviewHwid, planTerm: "MONTHLY"
    });

    const env = {
      DB,
      EMAIL_OUTBOX_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64")
    };
    const first = await enqueueDueLicenseReminders(env, Date.parse(NOW));
    assert.deepEqual(first, { scanned: 7, enqueued: 3 });

    const reminders = DB.sqlite.prepare(
      "SELECT license_id,reminder_type,reminder_date_utc,status,outbox_idempotency_key " +
      "FROM reminders_log ORDER BY license_id"
    ).all();
    assert.deepEqual(reminders.map(row => row.license_id), ["license-converted-paid", "license-paid", "license-trial"]);
    assert.equal(reminders.some(row => ["license-refunded","license-chargeback","license-manual-review"].includes(row.license_id)), false);
    assert.ok(reminders.every(row => row.reminder_date_utc === TODAY && row.status === "PENDING"));

    const outbox = DB.sqlite.prepare(
      "SELECT event_type,idempotency_key,recipient_email,sensitive_payload_ciphertext,sensitive_payload_nonce " +
      "FROM email_outbox ORDER BY idempotency_key"
    ).all();
    assert.equal(outbox.length, 3);
    assert.ok(outbox.every(row => row.event_type === "LICENSE_REMINDER"));
    assert.ok(outbox.every(row => row.sensitive_payload_ciphertext && row.sensitive_payload_nonce));
    assert.ok(outbox.every(row => row.idempotency_key.endsWith(TODAY)));

    const second = await enqueueDueLicenseReminders(env, Date.parse(NOW) + 60_000);
    assert.deepEqual(second, { scanned: 7, enqueued: 0 });
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM reminders_log").get().count, 3);
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM email_outbox WHERE event_type='LICENSE_REMINDER'").get().count, 3);
  } finally {
    DB.close();
  }
});

test("reminder schedules are live configuration and do not emit H+0 when it is removed", async () => {
  const DB = new D1();
  try {
    const hwid = "e".repeat(64);
    seedCustomer(DB, "cust-config", "config@example.com", hwid);
    seedPaidOrder(DB, "order-config", "cust-config", "PAID");
    seedLicense(DB, { id: "license-config", customerId: "cust-config", orderId: "order-config", hwid, planTerm: "MONTHLY" });
    DB.sqlite.prepare("UPDATE licence_config SET reminder_paid_days='[7,3,1]' WHERE id=1").run();

    const result = await enqueueDueLicenseReminders({
      DB,
      EMAIL_OUTBOX_ENCRYPTION_KEY: Buffer.alloc(32, 8).toString("base64")
    }, Date.parse(NOW));
    assert.deepEqual(result, { scanned: 1, enqueued: 0 });
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM reminders_log").get().count, 0);
  } finally {
    DB.close();
  }
});
