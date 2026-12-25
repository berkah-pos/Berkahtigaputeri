import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { acceptMidtransWebhook, dispatchPendingMidtransEvents } from "../src/midtrans-events.ts";

class SqliteStatement {
  constructor(db, sql) { this.db = db; this.sql = sql; this.values = []; }
  bind(...values) { this.values = values; return this; }
  async first() { return this.db.sqlite.prepare(this.sql).get(...this.values) ?? null; }
  async all() { return { results: this.db.sqlite.prepare(this.sql).all(...this.values) }; }
  async run() {
    const result = this.db.sqlite.prepare(this.sql).run(...this.values);
    return { meta: { changes: Number(result.changes) } };
  }
}
class SqliteD1 {
  constructor() {
    this.sqlite = new DatabaseSync(":memory:");
    this.sqlite.exec("PRAGMA foreign_keys=ON");
    for (const migration of [
      "0001_initial.sql",
      "0002_email_outbox_delivery_metadata.sql",
      "0003_midtrans_checkout.sql",
      "0004_child3_config_admin.sql","0005_child04_payload_hash_refund_timestamp.sql"
    ]) {
      this.sqlite.exec(readFileSync(new URL("../migrations/" + migration, import.meta.url), "utf8"));
    }
    this.sqlite.exec("DROP TABLE hwid_claims");
  }
  prepare(sql) { return new SqliteStatement(this, sql); }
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

const MIDTRANS = {
  MIDTRANS_ENVIRONMENT: "sandbox",
  MIDTRANS_SANDBOX_SERVER_KEY: "SB-Mid-server-test",
  MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY: "SB-Mid-signature-test",
  MIDTRANS_SANDBOX_CLIENT_KEY: "SB-Mid-client-test",
  MIDTRANS_MERCHANT_ID: "merchant-test"
};
const HWID = "a".repeat(64);
const NOW = "2026-12-20T10:00:00.000Z";

function notification(overrides = {}, secret = MIDTRANS.MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY) {
  const value = {
    order_id: "order-queue-123",
    status_code: "200",
    gross_amount: "99900.00",
    currency: "IDR",
    merchant_id: "merchant-test",
    transaction_id: "transaction-queue-123",
    transaction_status: "settlement",
    payment_type: "qris",
    transaction_time: "2026-12-20 10:00:00",
    settlement_time: "2026-12-20 10:00:00",
    fee_amount: "100.00",
    net_amount: "99800.00",
    ...overrides
  };
  value.signature_key = createHash("sha512")
    .update(value.order_id + value.status_code + value.gross_amount + secret)
    .digest("hex");
  return value;
}
function envFor(DB) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicSpki = publicKey.export({ format: "der", type: "spki" });
  return {
    DB,
    ...MIDTRANS,
    LICENSE_ACTIVE_KEY_VERSION: "1",
    LICENSE_PRIVATE_KEY_PKCS8_BASE64_V1: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"),
    LICENSE_PUBLIC_KEY_SPKI_BASE64_V1: publicSpki.toString("base64"),
    TEST_EXPECTED_PUBLIC_KEY_SHA256: createHash("sha256").update(publicSpki).digest("hex"),
    EMAIL_OUTBOX_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64")
  };
}
async function dispatchForTest(env, limit, fetcher, nowEpochMillis) {
  return dispatchPendingMidtransEvents(
    env, limit, fetcher, nowEpochMillis, env.TEST_EXPECTED_PUBLIC_KEY_SHA256
  );
}
function seedOrder(DB, id = "order-queue-123", state = "PENDING") {
  DB.sqlite.prepare(
    "INSERT INTO customers(id,store_name,email,whatsapp,hwid,created_at,updated_at) VALUES(?,?,?,?,?,?,?)"
  ).run("customer-queue", "Warung Queue", "owner@example.com", "+6281234567890", HWID, NOW, NOW);
  DB.sqlite.prepare(
    "INSERT INTO orders(id,customer_id,term,amount_rupiah,currency,payment_status,created_at,updated_at," +
    "price_snapshot,term_days_snapshot,grace_days_snapshot,refund_window_days_snapshot,idempotency_key,payment_state,config_snapshot_json) " +
    "VALUES(?,?, 'MONTHLY',99900,'IDR',?,?,?,99900,30,3,7,?,?,?)"
  ).run(
    id, "customer-queue", state === "PAID" ? "PAID" : "PENDING", NOW, NOW,
    "idempotency-hash-" + id, state,
    JSON.stringify({ price_monthly: 99900, monthly_days: 30, grace_days: 3, selected_term: "MONTHLY" })
  );
}

function statusFetcher(value) {
  return async (url, init) => {
    assert.equal(String(url), "https://api.sandbox.midtrans.com/v2/" + value.order_id + "/status");
    assert.equal(init.method, "GET");
    assert.equal(init.headers.Authorization, "Basic " + btoa(MIDTRANS.MIDTRANS_SANDBOX_SERVER_KEY + ":"));
    return new Response(JSON.stringify(value), { status: 200, headers: { "Content-Type": "application/json" } });
  };
}

test("webhook before order is durably queued; duplicate delivery is deduplicated without storing signature", async () => {
  const DB = new SqliteD1();
  try {
    const env = envFor(DB);
    const event = notification();
    const first = await acceptMidtransWebhook(env, event, Date.parse(NOW));
    const second = await acceptMidtransWebhook(env, event, Date.parse(NOW) + 1);
    assert.equal(first.accepted, true);
    assert.equal(first.processing_status, "WAITING_FOR_ORDER");
    assert.equal(first.duplicate, false);
    assert.equal(second.duplicate, true);
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM webhook_events").get().count, 1);
    const stored = DB.sqlite.prepare(
      "SELECT processing_status,signature_key_verified,normalized_event_json FROM webhook_events"
    ).get();
    assert.equal(stored.signature_key_verified, 1);
    assert.equal(stored.processing_status, "WAITING_FOR_ORDER");
    assert.equal(stored.normalized_event_json.includes('"signature_key":'), false);
    assert.equal(stored.normalized_event_json.includes("SB-Mid-signature-test"), false);
  } finally { DB.close(); }
});

test("waiting webhook is retried after its order appears and GET Status controls the result", async () => {
  const DB = new SqliteD1();
  try {
    const env = envFor(DB);
    const event = notification({
      status_code: "201",
      transaction_status: "pending",
      settlement_time: undefined,
      fee_amount: undefined,
      net_amount: undefined
    });
    const queued = await acceptMidtransWebhook(env, event, Date.parse(NOW));
    assert.equal(queued.processing_status, "WAITING_FOR_ORDER");

    seedOrder(DB);
    DB.sqlite.prepare("UPDATE webhook_events SET next_retry_at=? WHERE event_key=?")
      .run("2026-12-20T09:59:00.000Z", queued.event_key);
    const remote = {
      status_code: "201",
      order_id: event.order_id,
      transaction_id: event.transaction_id,
      transaction_status: "pending",
      gross_amount: "99900.00",
      currency: "IDR",
      merchant_id: "merchant-test",
      payment_type: "qris",
      transaction_time: "2026-12-20 10:00:00"
    };
    await dispatchForTest(env, 10, statusFetcher(remote), Date.parse(NOW));
    assert.equal(DB.sqlite.prepare("SELECT payment_state FROM orders WHERE id=?").get(event.order_id).payment_state, "PENDING");
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM licenses").get().count, 0);
    assert.equal(DB.sqlite.prepare("SELECT processing_status FROM webhook_events WHERE event_key=?").get(queued.event_key).processing_status, "PROCESSED");
  } finally { DB.close(); }
});

test("GET Status mismatch is retried and never issues a license", async () => {
  const DB = new SqliteD1();
  try {
    const env = envFor(DB);
    seedOrder(DB);
    const event = notification();
    const queued = await acceptMidtransWebhook(env, event, Date.parse(NOW));
    const conflictingStatus = {
      status_code: "201",
      order_id: event.order_id,
      transaction_id: event.transaction_id,
      transaction_status: "pending",
      gross_amount: "99900.00",
      currency: "IDR",
      merchant_id: "merchant-test",
      payment_type: "qris",
      transaction_time: "2026-12-20 10:00:00"
    };
    await dispatchForTest(env, 10, statusFetcher(conflictingStatus), Date.parse(NOW));
    assert.equal(DB.sqlite.prepare("SELECT payment_state FROM orders WHERE id=?").get(event.order_id).payment_state, "PENDING");
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM licenses").get().count, 0);
    assert.equal(DB.sqlite.prepare("SELECT processing_status FROM webhook_events WHERE event_key=?").get(queued.event_key).processing_status, "RETRY");
  } finally { DB.close(); }
});

test("authoritative settlement issues one license and one email outbox entry", async () => {
  const DB = new SqliteD1();
  try {
    const env = envFor(DB);
    seedOrder(DB);
    const event = notification();
    const queued = await acceptMidtransWebhook(env, event, Date.parse(NOW));
    const remote = { ...event };
    await dispatchForTest(env, 10, statusFetcher(remote), Date.parse(NOW));
    const paidState = DB.sqlite.prepare("SELECT payment_state FROM orders WHERE id=?").get(event.order_id).payment_state;
    if (paidState !== "PAID") {
      const diagnostic = {
        event: DB.sqlite.prepare("SELECT processing_status,attempts FROM webhook_events WHERE event_key=?").get(queued.event_key),
        audit: DB.sqlite.prepare("SELECT id,action,alert_payload_json FROM audit_log").all()
      };
      assert.equal(paidState, "PAID", JSON.stringify(diagnostic));
    }
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM licenses WHERE order_id=?").get(event.order_id).count, 1);
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM email_outbox WHERE order_id=?").get(event.order_id).count, 2);
    assert.equal(DB.sqlite.prepare("SELECT processing_status FROM webhook_events WHERE event_key=?").get(queued.event_key).processing_status, "PROCESSED");
  } finally { DB.close(); }
});


test("partial refund metadata rolls back atomically if its refund timestamp write fails", async () => {
  const DB = new SqliteD1();
  try {
    const env = envFor(DB);
    seedOrder(DB, "order-queue-123", "PAID");
    DB.sqlite.exec(
      "CREATE TRIGGER reject_partial_refund_timestamp BEFORE UPDATE OF refund_at ON orders " +
      "WHEN NEW.refund_at IS NOT NULL BEGIN SELECT RAISE(ABORT, 'simulated refund timestamp write failure'); END"
    );
    const event = notification({
      transaction_status: "partial_refund",
      refund_amount: "25000.00",
      refund_chargeback_id: "refund-atomic-001",
      refunds: [{ refund_chargeback_id: "refund-atomic-001", created_at: "2026-12-20 11:30:00" }]
    });
    const queued = await acceptMidtransWebhook(env, event, Date.parse(NOW));
    await dispatchForTest(env, 10, statusFetcher({ ...event }), Date.parse(NOW));

    const order = DB.sqlite.prepare(
      "SELECT payment_state,refund_amount,refund_at FROM orders WHERE id=?"
    ).get(event.order_id);
    assert.equal(order.payment_state, "NEEDS_MANUAL_REVIEW");
    assert.equal(order.refund_amount, null);
    assert.equal(order.refund_at, null);
    assert.equal(
      DB.sqlite.prepare("SELECT processing_status FROM webhook_events WHERE event_key=?").get(queued.event_key).processing_status,
      "NEEDS_MANUAL_REVIEW"
    );
  } finally { DB.close(); }
});

test("partial refund after payment requires manual review and creates a pending owner alert", async () => {
  const DB = new SqliteD1();
  try {
    const env = envFor(DB);
    seedOrder(DB, "order-queue-123", "PAID");
    const event = notification({
      transaction_status: "partial_refund",
      refund_amount: "25000.00",
      refund_chargeback_id: "refund-001",
      refunds: [{ refund_chargeback_id: "refund-001", created_at: "2026-12-20 11:30:00" }]
    });
    const queued = await acceptMidtransWebhook(env, event, Date.parse(NOW));
    await dispatchForTest(env, 10, statusFetcher({ ...event }), Date.parse(NOW));
    const reviewedOrder = DB.sqlite.prepare(
      "SELECT payment_state,refund_amount,refund_at,provider_transaction_time FROM orders WHERE id=?"
    ).get(event.order_id);
    assert.equal(reviewedOrder.payment_state, "NEEDS_MANUAL_REVIEW");
    assert.equal(reviewedOrder.refund_amount, 25000);
    assert.equal(reviewedOrder.refund_at, "2026-12-20T04:30:00.000Z");
    assert.equal(reviewedOrder.provider_transaction_time, "2026-12-20T04:30:00.000Z");
    const audit = DB.sqlite.prepare(
      "SELECT action,alert_status,alert_payload_json FROM audit_log WHERE id=?"
    ).get("MIDTRANS-REVIEW:" + queued.event_key);
    assert.equal(audit.action, "MIDTRANS_NEEDS_MANUAL_REVIEW");
    assert.equal(audit.alert_status, "PENDING");
    assert.match(audit.alert_payload_json, /MIDTRANS_NEEDS_MANUAL_REVIEW/);
    assert.equal(DB.sqlite.prepare("SELECT processing_status FROM webhook_events WHERE event_key=?").get(queued.event_key).processing_status, "NEEDS_MANUAL_REVIEW");
  } finally { DB.close(); }
});


test("chargeback is terminal; a late settlement is reviewed and cannot reopen or reissue", async () => {
  const DB = new SqliteD1();
  try {
    const env = envFor(DB);
    seedOrder(DB, "order-queue-123", "PAID");
    const chargeback = notification({
      transaction_status: "chargeback",
      refund_chargeback_id: "chargeback-001"
    });
    const first = await acceptMidtransWebhook(env, chargeback, Date.parse(NOW));
    await dispatchForTest(env, 10, statusFetcher({ ...chargeback }), Date.parse(NOW));
    assert.equal(DB.sqlite.prepare("SELECT payment_state FROM orders WHERE id=?").get(chargeback.order_id).payment_state, "CHARGEBACK");
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM licenses").get().count, 0);

    const lateSettlement = notification({ transaction_status: "settlement" });
    const second = await acceptMidtransWebhook(env, lateSettlement, Date.parse(NOW) + 1000);
    await dispatchForTest(env, 10, statusFetcher({ ...lateSettlement }), Date.parse(NOW) + 1000);

    assert.equal(DB.sqlite.prepare("SELECT payment_state FROM orders WHERE id=?").get(chargeback.order_id).payment_state, "CHARGEBACK");
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM licenses").get().count, 0);
    assert.equal(DB.sqlite.prepare("SELECT processing_status FROM webhook_events WHERE event_key=?").get(second.event_key).processing_status, "NEEDS_MANUAL_REVIEW");
    assert.equal(DB.sqlite.prepare("SELECT alert_status FROM audit_log WHERE id=?").get("MIDTRANS-REVIEW:" + second.event_key).alert_status, "PENDING");
    assert.notEqual(first.event_key, second.event_key);
  } finally { DB.close(); }
});


test("capture followed by settlement updates final settlement metadata without issuing twice", async () => {
  const DB = new SqliteD1();
  try {
    const env = envFor(DB);
    seedOrder(DB);
    const capture = notification({
      transaction_status: "capture",
      payment_type: "credit_card",
      fraud_status: "accept",
      settlement_time: undefined
    });
    const first = await acceptMidtransWebhook(env, capture, Date.parse(NOW));
    await dispatchForTest(env, 10, statusFetcher({ ...capture }), Date.parse(NOW));
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM licenses").get().count, 1);

    const settlement = notification({
      transaction_status: "settlement",
      payment_type: "credit_card",
      fraud_status: "accept",
      settlement_time: "2026-12-20 11:30:00"
    });
    const second = await acceptMidtransWebhook(env, settlement, Date.parse(NOW) + 1000);
    await dispatchForTest(env, 10, statusFetcher({ ...settlement }), Date.parse(NOW) + 1000);

    const order = DB.sqlite.prepare("SELECT payment_state,provider_status,settlement_at FROM orders WHERE id=?")
      .get(settlement.order_id);
    assert.equal(order.payment_state, "PAID");
    assert.equal(order.provider_status, "settlement");
    assert.equal(order.settlement_at, "2026-12-20T04:30:00.000Z");
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM licenses WHERE order_id=?").get(settlement.order_id).count, 1);
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM email_outbox WHERE order_id=?").get(settlement.order_id).count, 2);
    assert.notEqual(first.event_key, second.event_key);
  } finally { DB.close(); }
});

test("paid status without authoritative provider timestamps retries and never issues a license", async () => {
  const DB = new SqliteD1();
  try {
    const env = envFor(DB);
    seedOrder(DB);
    const event = notification({
      transaction_time: undefined,
      settlement_time: undefined
    });
    const queued = await acceptMidtransWebhook(env,event,Date.parse(NOW));
    await dispatchForTest(env,10,statusFetcher({ ...event }),Date.parse(NOW) + 5000);

    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM licenses WHERE order_id=?")
      .get(event.order_id).count,0);
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM email_outbox WHERE order_id=?")
      .get(event.order_id).count,0);
    assert.equal(DB.sqlite.prepare("SELECT payment_state FROM orders WHERE id=?")
      .get(event.order_id).payment_state,"PENDING");
    assert.equal(DB.sqlite.prepare("SELECT processing_status FROM webhook_events WHERE event_key=?")
      .get(queued.event_key).processing_status,"RETRY");
  } finally {
    DB.close();
  }
});

test("settlement close to Jakarta midnight uses UTC settlement date for license issuance", async () => {
  const DB = new SqliteD1();
  try {
    const env = envFor(DB);
    seedOrder(DB);
    const event = notification({
      transaction_time: "2026-12-21 00:30:00",
      settlement_time: "2026-12-21 00:30:00"
    });
    const queued = await acceptMidtransWebhook(env, event, Date.parse(NOW));
    const processedAt = Date.parse("2026-12-20T18:00:00.000Z");
    await dispatchForTest(env, 10, statusFetcher({ ...event }), processedAt);

    const order = DB.sqlite.prepare("SELECT settlement_date_utc FROM orders WHERE id=?").get(event.order_id);
    const license = DB.sqlite.prepare("SELECT issued FROM licenses WHERE order_id=?").get(event.order_id);
    assert.equal(order.settlement_date_utc, "2026-12-20");
    assert.equal(license.issued, "2026-12-20");
    assert.equal(DB.sqlite.prepare("SELECT processing_status FROM webhook_events WHERE event_key=?").get(queued.event_key).processing_status, "PROCESSED");
  } finally { DB.close(); }
});


test("full refund is terminal; late settlement cannot restore PAID and legacy payment_status remains valid", async () => {
  const DB = new SqliteD1();
  try {
    const env = envFor(DB);
    seedOrder(DB, "order-queue-123", "PAID");
    const refund = notification({
      transaction_status: "refund",
      refund_amount: "99900.00",
      refund_chargeback_id: "refund-full-001"
    });
    const first = await acceptMidtransWebhook(env, refund, Date.parse(NOW));
    await dispatchForTest(env, 10, statusFetcher({ ...refund }), Date.parse(NOW));
    const afterRefund = DB.sqlite.prepare("SELECT payment_state,payment_status FROM orders WHERE id=?").get(refund.order_id);
    assert.equal(afterRefund.payment_state, "REFUNDED");
    assert.equal(afterRefund.payment_status, "PAID");

    const lateSettlement = notification({ transaction_status: "settlement" });
    const second = await acceptMidtransWebhook(env, lateSettlement, Date.parse(NOW) + 1000);
    await dispatchForTest(env, 10, statusFetcher({ ...lateSettlement }), Date.parse(NOW) + 1000);

    const afterLateEvent = DB.sqlite.prepare("SELECT payment_state,payment_status FROM orders WHERE id=?").get(refund.order_id);
    assert.equal(afterLateEvent.payment_state, "REFUNDED");
    assert.equal(afterLateEvent.payment_status, "PAID");
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM licenses").get().count, 0);
    assert.equal(DB.sqlite.prepare("SELECT processing_status FROM webhook_events WHERE event_key=?").get(second.event_key).processing_status, "NEEDS_MANUAL_REVIEW");
    assert.equal(DB.sqlite.prepare("SELECT alert_status FROM audit_log WHERE id=?").get("MIDTRANS-REVIEW:" + second.event_key).alert_status, "PENDING");
    assert.notEqual(first.event_key, second.event_key);
  } finally { DB.close(); }
});


test("invalid signature is rejected before any webhook row is written", async () => {
  const DB = new SqliteD1();
  try {
    const env = envFor(DB);
    const event = notification();
    event.signature_key = "0".repeat(128);
    await assert.rejects(
      acceptMidtransWebhook(env, event, Date.parse(NOW)),
      /INVALID_SIGNATURE_MIDTRANS/
    );
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM webhook_events").get().count, 0);
  } finally { DB.close(); }
});

test("previous Signature Secret Key is accepted during the configured overlap", async () => {
  const DB = new SqliteD1();
  try {
    const env = envFor(DB);
    env.MIDTRANS_SIGNATURE_SECRET_KEY_PREVIOUS = "previous-signature-secret";
    const event = notification({}, "previous-signature-secret");
    const accepted = await acceptMidtransWebhook(env, event, Date.parse(NOW));
    assert.equal(accepted.accepted, true);
    const stored = DB.sqlite.prepare("SELECT normalized_event_json FROM webhook_events WHERE event_key=?")
      .get(accepted.event_key);
    assert.match(stored.normalized_event_json, /signature_key_verified_by/);
    assert.match(stored.normalized_event_json, /PREVIOUS/);
    assert.equal(stored.normalized_event_json.includes("previous-signature-secret"), false);
  } finally { DB.close(); }
});

test("settlement or capture with a non-accepted fraud_status is rejected before persistence", async () => {
  const DB = new SqliteD1();
  try {
    const env = envFor(DB);
    for (const event of [
      notification({ fraud_status: "challenge" }),
      notification({ transaction_status: "capture", payment_type: "credit_card", fraud_status: "deny" })
    ]) {
      await assert.rejects(
        acceptMidtransWebhook(env, event, Date.parse(NOW)),
        /MIDTRANS_NOTIFICATION_INVALID/
      );
    }
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM webhook_events").get().count, 0);
  } finally { DB.close(); }
});

test("pending, authorize, expire, cancel, and deny never issue a license", async () => {
  const cases = [
    ["pending", "PENDING"],
    ["authorize", "PENDING"],
    ["expire", "EXPIRED"],
    ["cancel", "CANCELLED"],
    ["deny", "DENIED"]
  ];
  for (const [transactionStatus, expectedState] of cases) {
    const DB = new SqliteD1();
    try {
      const env = envFor(DB);
      seedOrder(DB);
      const event = notification({
        transaction_status: transactionStatus,
        settlement_time: undefined,
        fee_amount: undefined,
        net_amount: undefined
      });
      const accepted = await acceptMidtransWebhook(env, event, Date.parse(NOW));
      await dispatchPendingMidtransEvents(
        env,
        10,
        statusFetcher({
          status_code: "200",
          order_id: event.order_id,
          transaction_id: event.transaction_id,
          transaction_status: transactionStatus,
          gross_amount: event.gross_amount,
          currency: "IDR",
          merchant_id: "merchant-test",
          payment_type: "qris"
        }),
        Date.parse(NOW)
      );
      assert.equal(DB.sqlite.prepare("SELECT payment_state FROM orders WHERE id=?").get(event.order_id).payment_state, expectedState);
      assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM licenses").get().count, 0);
      assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM email_outbox").get().count, 0);
      assert.equal(DB.sqlite.prepare("SELECT processing_status FROM webhook_events WHERE event_key=?").get(accepted.event_key).processing_status, "PROCESSED");
    } finally { DB.close(); }
  }
});

test("GET Status transport failure is durably retried and never issues a license", async () => {
  const DB = new SqliteD1();
  try {
    const env = envFor(DB);
    seedOrder(DB);
    const event = notification();
    const accepted = await acceptMidtransWebhook(env, event, Date.parse(NOW));
    await dispatchPendingMidtransEvents(
      env,
      10,
      async () => { throw new Error("network unavailable"); },
      Date.parse(NOW)
    );
    assert.equal(DB.sqlite.prepare("SELECT payment_state FROM orders WHERE id=?").get(event.order_id).payment_state, "PENDING");
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM licenses").get().count, 0);
    assert.equal(DB.sqlite.prepare("SELECT processing_status FROM webhook_events WHERE event_key=?").get(accepted.event_key).processing_status, "RETRY");
  } finally { DB.close(); }
});

test("deny or cancel after PAID requires manual review and owner alert", async () => {
  for (const transactionStatus of ["deny", "cancel"]) {
    const DB = new SqliteD1();
    try {
      const env = envFor(DB);
      seedOrder(DB, "order-queue-123", "PAID");
      const event = notification({
        transaction_status: transactionStatus,
        settlement_time: undefined,
        fee_amount: undefined,
        net_amount: undefined
      });
      const accepted = await acceptMidtransWebhook(env, event, Date.parse(NOW));
      await dispatchPendingMidtransEvents(
        env,
        10,
        statusFetcher({
          status_code: "200",
          order_id: event.order_id,
          transaction_id: event.transaction_id,
          transaction_status: transactionStatus,
          gross_amount: event.gross_amount,
          currency: "IDR",
          merchant_id: "merchant-test",
          payment_type: "qris"
        }),
        Date.parse(NOW)
      );
      assert.equal(DB.sqlite.prepare("SELECT payment_state FROM orders WHERE id=?").get(event.order_id).payment_state, "NEEDS_MANUAL_REVIEW");
      assert.equal(DB.sqlite.prepare("SELECT alert_status FROM audit_log WHERE id=?").get("MIDTRANS-REVIEW:" + accepted.event_key).alert_status, "PENDING");
      assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM licenses").get().count, 0);
    } finally { DB.close(); }
  }
});


test("non-paid webhook status code is not required to equal the GET Status response code", async () => {
  const DB = new SqliteD1();
  try {
    const env = envFor(DB);
    seedOrder(DB);
    const event = notification({
      status_code: "202",
      transaction_status: "deny",
      settlement_time: undefined,
      fee_amount: undefined,
      net_amount: undefined
    });
    const accepted = await acceptMidtransWebhook(env, event, Date.parse(NOW));
    await dispatchForTest(env, 10, statusFetcher({
      status_code: "200",
      order_id: event.order_id,
      transaction_id: event.transaction_id,
      transaction_status: "deny",
      gross_amount: event.gross_amount,
      currency: "IDR",
      merchant_id: "merchant-test",
      payment_type: "qris"
    }), Date.parse(NOW));
    assert.equal(DB.sqlite.prepare("SELECT payment_state FROM orders WHERE id=?").get(event.order_id).payment_state, "DENIED");
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM licenses").get().count, 0);
    assert.equal(DB.sqlite.prepare("SELECT processing_status FROM webhook_events WHERE event_key=?").get(accepted.event_key).processing_status, "PROCESSED");
  } finally { DB.close(); }
});
