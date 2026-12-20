import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";
import {
  createPaidOrder,
  processMidtransNotification,
  readOrderStatus
} from "../src/payments.ts";
import { sha256 } from "../src/crypto.ts";

class FakeStatement {
  constructor(db, sql) {
    this.db = db;
    this.sql = sql;
    this.values = [];
  }
  bind(...values) { this.values = values; return this; }
  first() { return this.db.first(this.sql, this.values); }
  run() { return this.db.run(this.sql, this.values); }
  all() { return this.db.all(this.sql, this.values); }
}

class FakeDatabase {
  constructor() {
    this.customers = new Map();
    this.orders = new Map();
    this.receipts = [];
    this.existingLicense = null;
    this.emailEvent = { status: "SENT" };
    this.orderForWebhook = null;
    this.trialExpiry = null;
    this.paidExpiry = null;
    this.batchCalls = [];
  }
  prepare(sql) { return new FakeStatement(this, sql); }
  async first(sql, values) {
    if (sql.includes("FROM orders o JOIN customers c") && sql.includes("request_idempotency_key_hash")) {
      const order = this.orders.get(values[0]);
      return order ? { ...order } : null;
    }
    if (sql.includes("FROM orders o JOIN customers c") && sql.includes("WHERE o.id=?")) {
      return this.orderForWebhook ? { ...this.orderForWebhook } : null;
    }
    if (sql.includes("SELECT id FROM customers WHERE email=? AND hwid=?")) {
      const customer = this.customers.get(values[0] + "|" + values[1]);
      return customer ? { id: customer.id } : null;
    }
    if (sql.startsWith("UPDATE orders SET snap_state='CREATING'")) {
      const order = [...this.orders.values()].find(item => item.id === values[1]);
      if (!order || order.snap_state !== "NOT_CREATED") return null;
      order.snap_state = "CREATING";
      return { id: order.id };
    }
    if (sql.includes("SELECT id FROM orders WHERE provider_transaction_id=?")) return null;
    if (sql.includes("SELECT id FROM licenses WHERE order_id=?")) {
      return this.existingLicense ? { id: this.existingLicense.id } : null;
    }
    if (sql.includes("entitlement_type='TRIAL'")) {
      return this.trialExpiry ? { exp: this.trialExpiry } : null;
    }
    if (sql.includes("entitlement_type='PAID'")) {
      return this.paidExpiry ? { exp: this.paidExpiry } : null;
    }
    if (sql.includes("FROM receipt_tokens r JOIN orders o")) {
      const receipt = this.receipts.find(item => item.token_hash === values[0] && item.expires_at > values[1]);
      if (!receipt) return null;
      return {
        id: receipt.order_id,
        term: "MONTHLY",
        amount_rupiah: 99900,
        currency: "IDR",
        payment_status: this.orderForWebhook?.payment_status ?? "PAID",
        provider_status: this.orderForWebhook?.provider_status ?? "settlement",
        payment_method: "qris",
        settlement_at: "2026-12-20T00:00:00.000Z",
        snap_state: "READY",
        receipt_expires_at: receipt.expires_at
      };
    }
    if (sql.includes("SELECT license_file,exp,status FROM licenses WHERE order_id=?")) {
      return this.existingLicense ? { ...this.existingLicense } : null;
    }
    if (sql.includes("SELECT status FROM email_outbox WHERE order_id=?")) return this.emailEvent;
    return null;
  }
  async run(sql, values) {
    if (sql.startsWith("INSERT INTO customers")) {
      const [id, store_name, email, whatsapp, hwid] = values;
      const key = email + "|" + hwid;
      if (!this.customers.has(key)) this.customers.set(key, { id, store_name, email, whatsapp, hwid });
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("INSERT INTO orders")) {
      const [id, customer_id, term, amount_rupiah, created_at, updated_at, keyHash] = values;
      if (!this.orders.has(keyHash)) {
        const customer = [...this.customers.values()].find(value => value.id === customer_id);
        this.orders.set(keyHash, {
          id, customer_id, term, amount_rupiah, currency: "IDR",
          payment_status: "PENDING", provider_status: null,
          snap_state: "NOT_CREATED", snap_token: null, snap_redirect_url: null,
          store_name: customer.store_name, email: customer.email, hwid: customer.hwid,
          whatsapp: customer.whatsapp, created_at, updated_at
        });
      }
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("INSERT INTO receipt_tokens")) {
      this.receipts.push({
        id: values[0],
        order_id: values[1],
        token_hash: values[2],
        created_at: values[3],
        expires_at: values[4]
      });
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("UPDATE orders SET snap_state='READY'")) {
      const order = [...this.orders.values()].find(item => item.id === values[3]);
      if (order) {
        order.snap_state = "READY";
        order.snap_token = values[0];
        order.snap_redirect_url = values[1];
        order.provider_status = "pending";
      }
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith("UPDATE orders SET snap_state=?,provider_status=?,payment_status=?")) {
      const order = [...this.orders.values()].find(item => item.id === values[4]);
      if (order) {
        order.snap_state = values[0];
        order.provider_status = values[1];
        order.payment_status = values[2];
      }
      return { meta: { changes: 1 } };
    }
    return { meta: { changes: 1 } };
  }
  async all() { return { results: [] }; }
  async batch(statements) {
    this.batchCalls.push(statements);
    const paidUpdate = statements.find(item => item.sql.includes("UPDATE orders SET payment_status='PAID'"));
    if (paidUpdate && this.orderForWebhook) {
      this.orderForWebhook.payment_status = "PAID";
      this.orderForWebhook.provider_status = paidUpdate.values[0];
    }
    const licenseInsert = statements.find(item => item.sql.includes("INSERT INTO licenses"));
    if (licenseInsert) {
      this.existingLicense = {
        id: licenseInsert.values[0],
        license_file: licenseInsert.values[3],
        exp: licenseInsert.values[6],
        status: "ACTIVE"
      };
    }
    const refundUpdate = statements.find(item => item.sql.includes("UPDATE licenses SET status=?"));
    if (refundUpdate && this.existingLicense) this.existingLicense.status = refundUpdate.values[0];
    return statements.map(() => ({ meta: { changes: 1 } }));
  }
}

const input = {
  storeName: "Warung Test",
  email: "owner@example.com",
  whatsapp: "+6281234567890",
  hwid: "a".repeat(64),
  term: "MONTHLY"
};
const testEnv = {
  MIDTRANS_ENVIRONMENT: "sandbox",
  MIDTRANS_SANDBOX_SERVER_KEY: "SB-Mid-server-test",
  MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY: "SB-Mid-signature-test",
  MIDTRANS_SANDBOX_CLIENT_KEY: "SB-Mid-client-test"
};
const fetchSnap = async () => new Response(JSON.stringify({
  token: "snap_token_123456",
  redirect_url: "https://app.sandbox.midtrans.com/snap/v2/vtweb/snap_token_123456"
}), { status: 201 });

test("POST order domain creates one fixed-price Snap order and reuses idempotency", async () => {
  const db = new FakeDatabase();
  let snapCalls = 0;
  const result = await createPaidOrder(
    { DB: db, ...testEnv },
    input,
    "owner-request-idempotency-0001",
    Date.parse("2026-12-20T10:00:00.000Z"),
    async (...args) => { snapCalls++; return fetchSnap(...args); }
  );
  assert.equal(result.status, 201);
  assert.equal(result.body.amountRupiah, 99900);
  assert.equal(result.body.currency, "IDR");
  assert.equal(result.body.clientKey, testEnv.MIDTRANS_SANDBOX_CLIENT_KEY);
  assert.equal(snapCalls, 1);
  assert.equal(db.orders.size, 1);
  assert.equal(db.receipts.length, 1);

  const retry = await createPaidOrder(
    { DB: db, ...testEnv },
    input,
    "owner-request-idempotency-0001",
    Date.parse("2026-12-20T10:01:00.000Z"),
    async (...args) => { snapCalls++; return fetchSnap(...args); }
  );
  assert.equal(retry.status, 200);
  assert.equal(retry.body.orderId, result.body.orderId);
  assert.notEqual(retry.body.receiptToken, result.body.receiptToken);
  assert.equal(snapCalls, 1);
  assert.equal(db.receipts.length, 2);
});

test("reusing an idempotency key for a different purchase is rejected", async () => {
  const db = new FakeDatabase();
  await createPaidOrder({ DB: db, ...testEnv }, input, "owner-request-idempotency-0002", Date.now(), fetchSnap);
  const mismatch = await createPaidOrder(
    { DB: db, ...testEnv },
    { ...input, term: "ANNUAL" },
    "owner-request-idempotency-0002",
    Date.now(),
    fetchSnap
  );
  assert.equal(mismatch.status, 409);
  assert.equal(mismatch.body.error, "IDEMPOTENCY_KEY_REUSED");
});

test("ambiguous Snap creation is returned as pending and cannot create a second Snap session", async () => {
  const db = new FakeDatabase();
  let snapCalls = 0;
  const fetcher = async () => {
    snapCalls++;
    throw new Error("connection dropped after request");
  };
  const first = await createPaidOrder(
    { DB: db, ...testEnv },
    input,
    "owner-request-idempotency-0003",
    Date.now(),
    fetcher
  );
  assert.equal(first.status, 202);
  assert.equal(first.body.checkoutState, "UNKNOWN");

  const retry = await createPaidOrder(
    { DB: db, ...testEnv },
    input,
    "owner-request-idempotency-0003",
    Date.now(),
    fetcher
  );
  assert.equal(retry.status, 202);
  assert.equal(retry.body.checkoutState, "UNKNOWN");
  assert.equal(snapCalls, 1);
});

function makeNotification(secret, extra = {}) {
  const notification = {
    order_id: "order-123",
    status_code: "200",
    gross_amount: "99900.00",
    currency: "IDR",
    merchant_id: "merchant-test",
    transaction_id: "transaction-123",
    transaction_status: "settlement",
    payment_type: "qris",
    settlement_time: "2026-12-20T10:00:00.000Z",
    ...extra
  };
  notification.signature_key = createHash("sha512")
    .update(notification.order_id + notification.status_code + notification.gross_amount + secret)
    .digest("hex");
  return notification;
}

function createTestSigningEnvironment(db) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const privatePkcs8 = privateKey.export({ format: "der", type: "pkcs8" });
  const publicSpki = publicKey.export({ format: "der", type: "spki" });
  const fingerprint = createHash("sha256").update(publicSpki).digest("hex");
  return {
    fingerprint,
    env: {
      DB: db,
      ...testEnv,
      MIDTRANS_MERCHANT_ID: "merchant-test",
      LICENSE_PRIVATE_KEY_PKCS8_BASE64: privatePkcs8.toString("base64"),
      LICENSE_PUBLIC_KEY_SPKI_BASE64: publicSpki.toString("base64"),
      EMAIL_OUTBOX_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64")
    }
  };
}

test("verified paid webhook issues one canonical licence and one encrypted mail event", async () => {
  const db = new FakeDatabase();
  db.orderForWebhook = {
    id: "order-123",
    customer_id: "customer-123",
    term: "MONTHLY",
    amount_rupiah: 99900,
    currency: "IDR",
    payment_status: "PENDING",
    provider_status: null,
    store_name: "Warung Test",
    email: "owner@example.com",
    hwid: "a".repeat(64)
  };
  db.trialExpiry = "2026-12-24";
  const { env, fingerprint } = createTestSigningEnvironment(db);
  const notification = makeNotification(testEnv.MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY);
  const result = await processMidtransNotification(
    env,
    notification,
    Date.parse("2026-12-20T10:00:00.000Z"),
    fingerprint
  );

  assert.deepEqual(result, { status: "PAID", duplicate: false });
  assert.equal(db.batchCalls.length, 1);
  const [orderUpdate, licenseInsert, mailInsert] = db.batchCalls[0];
  assert.match(orderUpdate.sql, /payment_status='PAID'/);
  assert.match(licenseInsert.sql, /INSERT INTO licenses/);
  assert.equal(licenseInsert.values[4], '["COMPLETE"]');
  assert.equal(licenseInsert.values[5], "2026-12-20");
  assert.equal(licenseInsert.values[6], "2027-01-23");
  assert.equal(mailInsert.values[1], "PAID_LICENSE:order-123");
  assert.equal(db.existingLicense.status, "ACTIVE");

  const duplicate = await processMidtransNotification(
    env,
    notification,
    Date.parse("2026-12-20T10:00:01.000Z"),
    fingerprint
  );
  assert.deepEqual(duplicate, { status: "PAID", duplicate: true });
  assert.equal(db.batchCalls.length, 1);
});

test("invalid webhook signature is rejected before D1 access", async () => {
  const db = new FakeDatabase();
  const { env, fingerprint } = createTestSigningEnvironment(db);
  const notification = makeNotification(testEnv.MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY);
  notification.signature_key = "0".repeat(128);
  await assert.rejects(
    processMidtransNotification(env, notification, Date.now(), fingerprint),
    /MIDTRANS_SIGNATURE_INVALID/
  );
  assert.equal(db.batchCalls.length, 0);
  assert.equal(db.orderForWebhook, null);
});

test("receipt token is required and the licence is returned only for the paid receipt", async () => {
  const db = new FakeDatabase();
  const token = "R".repeat(43);
  const tokenHash = await sha256(token);
  db.receipts.push({
    order_id: "order-123",
    token_hash: tokenHash,
    expires_at: "2026-12-21T00:00:00.000Z"
  });
  db.orderForWebhook = {
    id: "order-123",
    payment_status: "PAID",
    provider_status: "settlement"
  };
  db.existingLicense = {
    id: "license-123",
    license_file: "payload.signature",
    exp: "2027-01-23",
    status: "ACTIVE"
  };
  const env = { DB: db };
  assert.equal(await readOrderStatus(env, null, "2026-12-20T10:00:00.000Z"), null);
  const status = await readOrderStatus(env, "Bearer " + token, "2026-12-20T10:00:00.000Z");
  assert.equal(status.licenseFile, "payload.signature");
  assert.equal(status.activeThrough, "2027-01-22");

  db.orderForWebhook.provider_status = "refund";
  const refunded = await readOrderStatus(env, "Bearer " + token, "2026-12-20T10:00:00.000Z");
  assert.equal(refunded.licenseFile, null);
});
