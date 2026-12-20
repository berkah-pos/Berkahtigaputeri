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
  plan: "COMPLETE",
  modules: ["COMPLETE"],
  issued: "2026-12-01",
  exp: "2026-12-31"
};
const licenceFile = btoa(JSON.stringify(signedPayload)) + ".c2lnbmF0dXJl";

test("trial verification email contains only the explicit confirmation action and code", () => {
  const token = "T".repeat(43);
  const csrf = "a".repeat(64);
  const rendered = renderOutboxEmail({
    to: "owner@example.com",
    eventType: "TRIAL_VERIFICATION",
    payload: {
      token,
      code: "00123456",
      csrfNonce: csrf,
      verifyUrl: "https://berkahtigaputeri.co.id/api/license/verify?token=" + token + "&csrf=" + csrf
    }
  });
  assert.match(rendered.subject, /Konfirmasi email/);
  assert.match(rendered.text, /00123456/);
  assert.match(rendered.html, /Konfirmasi email/);
  assert.match(rendered.html, /trial 7 hari baru dimulai setelah konfirmasi berhasil/i);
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
