import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  createPaidOrder,
  processMidtransNotification,
  readOrderStatusByReceipt
} from "../src/payments.ts";

class NoAccessDatabase {
  constructor() { this.calls = 0; }
  prepare() {
    this.calls++;
    return {
      bind() { return this; },
      async first() { return null; },
      async run() { return { meta: { changes: 0 } }; }
    };
  }
  async batch() { this.calls++; return []; }
}

const environment = {
  MIDTRANS_ENVIRONMENT: "sandbox",
  MIDTRANS_SANDBOX_SERVER_KEY: "SB-Mid-server-test",
  MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY: "SB-Mid-signature-test",
  MIDTRANS_SANDBOX_CLIENT_KEY: "SB-Mid-client-test",
  MIDTRANS_MERCHANT_ID: "merchant-test"
};
const validOrder = {
  email: "buyer+shop@example.com",
  hwid: "a".repeat(64),
  term: "MONTHLY"
};

function signedNotification(secret, overrides = {}) {
  const notification = {
    order_id: "order-123",
    status_code: "200",
    gross_amount: "99900.00",
    currency: "IDR",
    merchant_id: "merchant-test",
    transaction_id: "transaction-123",
    transaction_status: "settlement",
    payment_type: "qris",
    ...overrides
  };
  notification.signature_key = createHash("sha512")
    .update(notification.order_id + notification.status_code + notification.gross_amount + secret)
    .digest("hex");
  return notification;
}

test("paid order domain rejects missing/invalid idempotency before D1 access", async () => {
  const db = new NoAccessDatabase();
  await assert.rejects(
    createPaidOrder({ DB: db, ...environment }, validOrder, "short"),
    /IDEMPOTENCY_KEY_INVALID/
  );
  assert.equal(db.calls, 0);
});

test("paid order domain rejects invalid HWID and unsupported term before D1 access", async () => {
  const db = new NoAccessDatabase();
  await assert.rejects(
    createPaidOrder({ DB: db, ...environment }, { ...validOrder, hwid: "not-a-hwid" }, "idempotency-key-0001"),
    /INVALID_HWID/
  );
  await assert.rejects(
    createPaidOrder({ DB: db, ...environment }, { ...validOrder, term: "TRIAL" }, "idempotency-key-0002"),
    /INVALID_TERM/
  );
  assert.equal(db.calls, 0);
});

test("receipt lookup accepts a header-derived opaque token and only hashes it in D1 lookup", async () => {
  const db = new NoAccessDatabase();
  const result = await readOrderStatusByReceipt(
    { DB: db },
    "order-123",
    "R".repeat(43),
    "2026-12-20T10:00:00.000Z"
  );
  assert.equal(result, null);
  assert.equal(db.calls, 1);
});

test("receipt lookup rejects malformed tokens before D1 access", async () => {
  const db = new NoAccessDatabase();
  assert.equal(await readOrderStatusByReceipt({ DB: db }, "order-123", "Bearer " + "R".repeat(43)), null);
  assert.equal(await readOrderStatusByReceipt({ DB: db }, "order-123", "R".repeat(42) + "="), null);
  assert.equal(db.calls, 0);
});

test("invalid Midtrans signature is rejected before D1 access", async () => {
  const db = new NoAccessDatabase();
  const notification = signedNotification(environment.MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY);
  notification.signature_key = "0".repeat(128);
  await assert.rejects(
    processMidtransNotification({ DB: db, ...environment }, notification),
    /MIDTRANS_SIGNATURE_INVALID/
  );
  assert.equal(db.calls, 0);
});

test("Midtrans signature uses the separate Signature Secret Key, not Server Key", async () => {
  const db = new NoAccessDatabase();
  const notification = signedNotification(environment.MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY);
  await assert.rejects(
    processMidtransNotification({
      DB: db,
      ...environment,
      MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY: undefined,
      MIDTRANS_SANDBOX_SERVER_KEY: "SB-Mid-server-test"
    }, notification),
    /MIDTRANS_SIGNATURE_INVALID/
  );
  assert.equal(db.calls, 0);
});
