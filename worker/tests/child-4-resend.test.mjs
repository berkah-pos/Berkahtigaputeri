import test from "node:test";
import assert from "node:assert/strict";
import {
  createResendMailSender,
  renderOutboxEmail
} from "../src/resend.ts";

const hwid = "a".repeat(64);
const signedPayload = {
  v: 1,
  email: "owner@example.com",
  hwid,
  plan: "MONTHLY",
  modules: ["COMPLETE"],
  issued: "2026-12-01",
  exp: "2026-12-31"
};
const payloadBase64Url = Buffer.from(JSON.stringify(signedPayload), "utf8").toString("base64url");
const licenceFile = payloadBase64Url + ".c2lnbmF0dXJl";

test("trial verification email contains only the explicit confirmation action", () => {
  const token = "T".repeat(43);
  const rendered = renderOutboxEmail({
    to: "owner@example.com",
    eventType: "TRIAL_VERIFICATION",
    payload: {
      token,
      verifyUrl: "https://berkahtigaputeri.co.id/api/license/verify?token=" + token
    }
  });
  assert.match(rendered.subject, /Konfirmasi email/);
  assert.match(rendered.html, /Konfirmasi email/);
  assert.match(rendered.html, /Trial dimulai setelah konfirmasi berhasil/i);
});

test("licence email attaches the exact btp licence and displays exp minus one day", () => {
  const rendered = renderOutboxEmail({
    to: "owner@example.com",
    eventType: "PAID_LICENSE",
    payload: {
      license: licenceFile,
      orderId: "order-123",
      term: "MONTHLY",
      amountRupiah: 99900
    }
  });
  assert.match(rendered.html, /Aktif sampai: 2026-12-30/);
  assert.match(rendered.text, /Rp99\.900/);
  assert.ok(rendered.html.includes("/aktivasi"));
  assert.equal(rendered.attachments.length, 1);
  assert.equal(atob(rendered.attachments[0].content), licenceFile);
  assert.ok(rendered.attachments[0].filename.endsWith(".btplic"));
});

test("paid licence email displays a copyable .btplic payload in HTML and text", () => {
  const rendered = renderOutboxEmail({
    to: "admin@berkahtigaputeri.co.id",
    eventType: "PAID_LICENSE",
    payload: { license: licenceFile, orderId: "order-copy-123", term: "MONTHLY", termDays: 30 }
  });
  assert.match(rendered.html, /Salin Lisensi/);
  assert.match(rendered.html, new RegExp(licenceFile.replace(/[.*+?^${}()|[\]\\]/g, "\\test("licence emails reject a recipient that differs from the signed payload", () => {")));
  assert.match(rendered.text, /Salin Lisensi/);
  assert.ok(rendered.text.includes(licenceFile));
  assert.match(rendered.html, /prabayar/i);
  assert.match(rendered.html, /tidak ada penagihan atau perpanjangan otomatis/i);
});

test("payment receipt includes snapshot gross, fee, net, transaction and settlement time", () => {
  const rendered = renderOutboxEmail({
    to: "admin@berkahtigaputeri.co.id",
    eventType: "PAYMENT_RECEIPT",
    payload: {
      orderId: "order-receipt-123",
      term: "MONTHLY",
      termDays: 42,
      currency: "IDR",
      grossAmountRupiah: 123456,
      feeAmountRupiah: 2500,
      netAmountRupiah: 120956,
      paymentMethod: "qris",
      transactionId: "midtrans-tx-123",
      settlementAt: "2026-12-20T10:15:00.000Z",
      paymentConfirmedAt: "2026-12-20T10:15:00.000Z"
    }
  });
  assert.match(rendered.subject, /order-receipt-123/);
  for (const value of ["Gross", "Rp123.456", "Fee", "Rp2.500", "Net", "Rp120.956",
    "qris", "midtrans-tx-123", "2026-12-20T10:15:00.000Z"]) {
    assert.ok(rendered.html.includes(value), value);
    assert.ok(rendered.text.includes(value), value);
  }
});

test("license reminder displays H+0 write-lock date and active-through date", () => {
  const rendered = renderOutboxEmail({
    to: "admin@berkahtigaputeri.co.id",
    eventType: "LICENSE_REMINDER",
    payload: {
      reminderType: "PAID",
      daysRemaining: 0,
      exp: "2026-12-21",
      aktifSampai: "2026-12-20"
    }
  });
  assert.match(rendered.html, /fitur tulis terkunci mulai tanggal exp/i);
  assert.match(rendered.html, /Aktif sampai: 2026-12-20/);
  assert.match(rendered.text, /2026-12-21/);
});

test("licence emails reject a recipient that differs from the signed payload", () => {
  assert.throws(() => renderOutboxEmail({
    to: "attacker@example.com",
    eventType: "LICENSE_RESEND",
    payload: { license: licenceFile }
  }), /OUTBOX_RECIPIENT_MISMATCH/);
});

test("Resend sender uses its idempotency key and returns provider message ID", async () => {
  let sentBody;
  let sentHeaders;
  const sender = createResendMailSender({
    RESEND_API_KEY: "re_test_key",
    RESEND_FROM_ADDRESS: "Berkah POS <lisensi@berkahtigaputeri.co.id>"
  }, async (url, init) => {
    assert.equal(String(url), "https://api.resend.com/emails");
    sentHeaders = init.headers;
    sentBody = JSON.parse(init.body);
    return new Response(JSON.stringify({ id: "resend-message-123" }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  });

  const result = await sender.send({
    to: "owner@example.com",
    eventType: "PAID_LICENSE",
    payload: { license: licenceFile, term: "MONTHLY", amountRupiah: 99900 }
  }, "PAID_LICENSE:order-123");

  assert.deepEqual(result, { status: "SENT", providerMessageId: "resend-message-123" });
  assert.equal(sentHeaders["Idempotency-Key"], "PAID_LICENSE:order-123");
  assert.deepEqual(sentBody.to, ["owner@example.com"]);
  assert.equal(sentBody.from, "Berkah POS <lisensi@berkahtigaputeri.co.id>");
  assert.equal(atob(sentBody.attachments[0].content), licenceFile);
});

test("Resend transport ambiguity is UNKNOWN, not FAILED", async () => {
  const sender = createResendMailSender({
    RESEND_API_KEY: "re_test_key",
    RESEND_FROM_ADDRESS: "lisensi@berkahtigaputeri.co.id"
  }, async () => { throw new Error("connection dropped"); });

  const result = await sender.send({
    to: "owner@example.com",
    eventType: "PAID_LICENSE",
    payload: { license: licenceFile }
  }, "PAID_LICENSE:order-456");

  assert.deepEqual(result, {
    status: "UNKNOWN",
    safeErrorCode: "RESEND_TRANSPORT_UNKNOWN"
  });
});

test("Resend rejects provider validation errors without exposing provider details", async () => {
  const sender = createResendMailSender({
    RESEND_API_KEY: "re_test_key",
    RESEND_FROM_ADDRESS: "lisensi@berkahtigaputeri.co.id"
  }, async () => new Response("secret provider detail", { status: 401 }));

  const result = await sender.send({
    to: "owner@example.com",
    eventType: "PAID_LICENSE",
    payload: { license: licenceFile }
  }, "PAID_LICENSE:order-789");

  assert.deepEqual(result, {
    status: "FAILED",
    safeErrorCode: "RESEND_REQUEST_REJECTED"
  });
});
