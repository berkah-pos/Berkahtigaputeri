import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  classifyMidtransStatus,
  createSnapTransaction,
  parseIdrAmount,
  readMidtransCredentials,
  verifyMidtransNotificationSignature,
  verifyMidtransNotificationSignatureWithKeys,
  getMidtransTransactionStatus,
  midtransTimestampToUtc
} from "../src/midtrans.ts";

const credentials = {
  environment: "sandbox",
  serverKey: "SB-Mid-server-secret",
  signatureSecretKey: "SB-Mid-signature-secret",
  clientKey: "SB-Mid-client-public"
};

test("IDR parser accepts whole-rupiah values without defining commercial prices", () => {
  assert.equal(parseIdrAmount("99900.00"), 99900);
  assert.equal(parseIdrAmount("99900.01"), null);
  assert.equal(parseIdrAmount("99900.1"), null);
  assert.equal(parseIdrAmount("not-an-amount"), null);
});

test("sandbox and production use separate Server, Signature Secret and Client keys", () => {
  assert.deepEqual(readMidtransCredentials({
    MIDTRANS_ENVIRONMENT: "sandbox",
    MIDTRANS_SANDBOX_SERVER_KEY: "SB-server",
    MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY: "SB-signature",
    MIDTRANS_SANDBOX_CLIENT_KEY: "SB-client"
  }), {
    environment: "sandbox",
    serverKey: "SB-server",
    signatureSecretKey: "SB-signature",
    clientKey: "SB-client"
  });
  assert.throws(() => readMidtransCredentials({
    MIDTRANS_ENVIRONMENT: "production",
    MIDTRANS_PRODUCTION_SERVER_KEY: "P-server",
    MIDTRANS_PRODUCTION_CLIENT_KEY: "P-client"
  }), /MIDTRANS_CREDENTIALS_UNAVAILABLE/);
});

test("Snap creation rejects missing price or duration snapshots instead of applying a fallback", async () => {
  let calls = 0;
  await assert.rejects(
    createSnapTransaction(credentials, {
      orderId: "order-no-price-snapshot-123456",
      term: "MONTHLY",
      storeName: "Warung Test",
      email: "owner@example.com",
      whatsapp: "+6281234567890"
    }, async () => {
      calls++;
      return new Response("unexpected", { status: 500 });
    }),
    /INVALID_CONFIG/
  );
  assert.equal(calls, 0);
});

test("Snap request uses only server-derived amount and the sandbox endpoint", async () => {
  let requestUrl = "";
  let requestOptions;
  const result = await createSnapTransaction(credentials, {
    orderId: "dQw4w9WgXcQ12345678901234567890",
    term: "MONTHLY",
    storeName: "Warung Test",
    email: "owner@example.com",
    whatsapp: "+6281234567890",
    amountRupiah: 123456,
    termDays: 45
  }, async (url, options) => {
    requestUrl = String(url);
    requestOptions = options;
    return new Response(JSON.stringify({
      token: "snap_token_123456",
      redirect_url: "https://app.sandbox.midtrans.com/snap/v2/vtweb/snap_token_123456"
    }), { status: 201, headers: { "Content-Type": "application/json" } });
  });

  assert.equal(requestUrl, "https://app.sandbox.midtrans.com/snap/v1/transactions");
  assert.equal(requestOptions.method, "POST");
  assert.equal(requestOptions.headers.Authorization, "Basic " + btoa(credentials.serverKey + ":"));
  const body = JSON.parse(requestOptions.body);
  assert.equal(body.transaction_details.gross_amount, 123456);
  assert.equal(body.item_details[0].price, 123456);
  assert.equal(body.customer_details.email, "owner@example.com");
  assert.equal(body.callbacks.finish, "https://berkahtigaputeri.co.id/beli/");
  assert.equal(result.token, "snap_token_123456");
  assert.equal(result.clientKey, credentials.clientKey);
  assert.equal(result.environment, "sandbox");
});

test("Snap response rejects redirects to an unapproved host", async () => {
  await assert.rejects(
    createSnapTransaction(credentials, {
      orderId: "order-12345678901234567890",
      term: "ANNUAL",
      storeName: "Warung Test",
      email: "owner@example.com",
      whatsapp: "+6281234567890",
      amountRupiah: 999000,
      termDays: 365
    }, async () => new Response(JSON.stringify({
      token: "snap_token_123456",
      redirect_url: "https://evil.example/snap/v2/vtweb/fake"
    }), { status: 201 })),
    /MIDTRANS_SNAP_RESPONSE_INVALID/
  );
});

test("Snap transport ambiguity is not treated as a safe failure", async () => {
  await assert.rejects(
    createSnapTransaction(credentials, {
      orderId: "order-12345678901234567890",
      term: "MONTHLY",
      storeName: "Warung Test",
      email: "owner@example.com",
      whatsapp: "+6281234567890",
      amountRupiah: 99900,
      termDays: 30
    }, async () => { throw new Error("socket closed"); }),
    /MIDTRANS_SNAP_RESULT_UNKNOWN/
  );
});

test("webhook signature uses SHA-512 and rejects modified fields", async () => {
  const secret = "signature-secret";
  const notification = {
    order_id: "order-123",
    status_code: "200",
    gross_amount: "99900.00"
  };
  const signature = createHash("sha512")
    .update(notification.order_id + notification.status_code + notification.gross_amount + secret)
    .digest("hex");
  const signed = { ...notification, signature_key: signature };
  assert.equal(await verifyMidtransNotificationSignature(signed, secret), true);
  assert.equal(await verifyMidtransNotificationSignature({ ...signed, gross_amount: "1.00" }, secret), false);
  assert.equal(await verifyMidtransNotificationSignature({ ...signed, signature_key: "x" }, secret), false);
});

test("Midtrans statuses only become paid after accepted settlement/capture", () => {
  assert.equal(classifyMidtransStatus({ transaction_status: "settlement" }), "PAID");
  assert.equal(classifyMidtransStatus({ transaction_status: "capture", fraud_status: "accept" }), "PAID");
  assert.equal(classifyMidtransStatus({ transaction_status: "capture", fraud_status: "challenge" }), "PENDING");
  assert.equal(classifyMidtransStatus({ transaction_status: "capture", fraud_status: "deny" }), "FAILED");
  assert.equal(classifyMidtransStatus({ transaction_status: "pending" }), "PENDING");
  assert.equal(classifyMidtransStatus({ transaction_status: "expire" }), "EXPIRED");
  assert.equal(classifyMidtransStatus({ transaction_status: "cancel" }), "FAILED");
  assert.equal(classifyMidtransStatus({ transaction_status: "refund" }), "REFUNDED");
  assert.equal(classifyMidtransStatus({ transaction_status: "partial_refund" }), "PARTIALLY_REFUNDED");
  assert.equal(classifyMidtransStatus({ transaction_status: "unrecognised" }), "UNKNOWN");
});


test("previous Signature Secret Key is accepted only as an explicitly configured overlap key", async () => {
  const secret = "previous-signature-secret";
  const notification = {
    order_id: "order-previous",
    status_code: "200",
    gross_amount: "99900.00"
  };
  notification.signature_key = createHash("sha512")
    .update(notification.order_id + notification.status_code + notification.gross_amount + secret)
    .digest("hex");
  assert.equal(
    await verifyMidtransNotificationSignatureWithKeys(notification, "current-secret", secret),
    "PREVIOUS"
  );
  assert.equal(
    await verifyMidtransNotificationSignatureWithKeys(notification, "current-secret"),
    null
  );
});

test("GET Status uses the environment-specific API and Server Key Basic authentication", async () => {
  let requestedUrl = "";
  let requestedInit;
  const result = await getMidtransTransactionStatus(credentials, "order-123", async (url, init) => {
    requestedUrl = String(url);
    requestedInit = init;
    return new Response(JSON.stringify({
      status_code: "200",
      order_id: "order-123",
      transaction_id: "transaction-123",
      transaction_status: "settlement",
      gross_amount: "99900.00",
      currency: "IDR",
      merchant_id: "merchant-123",
      payment_type: "qris"
    }), { status: 200 });
  });
  assert.equal(requestedUrl, "https://api.sandbox.midtrans.com/v2/order-123/status");
  assert.equal(requestedInit.method, "GET");
  assert.equal(requestedInit.headers.Authorization, "Basic " + btoa(credentials.serverKey + ":"));
  assert.equal(result.transaction_status, "settlement");
});

test("Midtrans status timestamps without offsets are interpreted as GMT+7 before UTC persistence", () => {
  assert.equal(
    midtransTimestampToUtc("2026-12-20 00:30:00"),
    "2026-12-19T17:30:00.000Z"
  );
  assert.equal(
    midtransTimestampToUtc("2026-12-20T00:30:00.000Z"),
    "2026-12-20T00:30:00.000Z"
  );
});
