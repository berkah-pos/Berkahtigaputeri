import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createHmac } from "node:crypto";
import { route } from "../src/index.ts";
import { persistTrialIssuance } from "../src/trial-issuance.ts";
import { addUtcDays } from "../src/dates.ts";
import { sha256 } from "../src/crypto.ts";
import { writeLicenseConfig, DEFAULT_LICENSE_CONFIG } from "../src/config.ts";
import { createPaidOrder, readOrderStatus } from "../src/payments.ts";

class TestStatement {
  constructor(db, sql) { this.db = db; this.sql = sql; this.values = []; }
  bind(...values) { this.values = values; return this; }
  async first() { return this.db.sqlite.prepare(this.sql).get(...this.values) ?? null; }
  async all() { return { results: this.db.sqlite.prepare(this.sql).all(...this.values) }; }
  async run() {
    const result = this.db.sqlite.prepare(this.sql).run(...this.values);
    return { meta: { changes: Number(result.changes) } };
  }
}
class TestDatabase {
  constructor() {
    this.sqlite = new DatabaseSync(":memory:");
    for (const name of [
      "0001_initial.sql",
      "0002_email_outbox_delivery_metadata.sql",
      "0003_midtrans_checkout.sql",
      "0004_child3_p0_schema.sql"
    ]) {
      this.sqlite.exec(readFileSync(new URL("../migrations/" + name, import.meta.url), "utf8"));
    }
  }
  prepare(sql) { return new TestStatement(this, sql); }
  async batch(statements) {
    this.sqlite.exec("BEGIN IMMEDIATE");
    try {
      const results = statements.map(statement =>
        this.sqlite.prepare(statement.sql).run(...statement.values)
      ).map(result => ({ meta: { changes: Number(result.changes) } }));
      this.sqlite.exec("COMMIT");
      return results;
    } catch (error) {
      this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }
  close() { this.sqlite.close(); }
}
const pepper = Buffer.alloc(32, 1).toString("base64");
const encryption = Buffer.alloc(32, 2).toString("base64");
const envFor = DB => ({
  DB,
  EMAIL_VERIFICATION_PEPPER: pepper,
  EMAIL_OUTBOX_ENCRYPTION_KEY: encryption,
  ADMIN_TOTP_ENCRYPTION_KEY: encryption,
  ADMIN_SETUP_TOKEN: "setup-token-for-tests-only",
  OWNER_ALERT_EMAIL: "owner-alert@example.test",
  RESEND_API_KEY: "re_test_only",
  RESEND_FROM_ADDRESS: "BERKAH POS <test@example.test>",
  MIDTRANS_ENVIRONMENT: "sandbox",
  MIDTRANS_SANDBOX_SERVER_KEY: "SB-Mid-server-test",
  MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY: "SB-Mid-signature-test",
  MIDTRANS_SANDBOX_CLIENT_KEY: "SB-Mid-client-test",
  MIDTRANS_MERCHANT_ID: "MIDTRANS-TEST-MERCHANT"
});
const post = (path, body, headers = {}) => new Request(
  "https://berkahtigaputeri.co.id" + path,
  { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) }
);
async function seedCustomer(db, id, email, hwid, now = new Date().toISOString()) {
  await db.prepare(
    "INSERT INTO customers(id,store_name,email,whatsapp,hwid,created_at,updated_at) VALUES(?,?,?,?,?,?,?)"
  ).bind(id, "Store", email, "+6281234567890", hwid, now, now).run();
}
async function seedPending(db, { id, customerId, email, hwid, now = new Date().toISOString() }) {
  await db.prepare(
    "INSERT INTO verification_tokens(id,customer_id,email,hwid,token_hash,code_hmac,token_generation,status,created_at,expires_at,token_expires_at,send_attempts,failed_code_attempts,delivery_state) " +
    "VALUES(?,?,?,?,?,?,1,'PENDING',?,?,?,1,0,'QUEUED')"
  ).bind(
    id, customerId, email, hwid, "1".repeat(64), "2".repeat(64), now,
    addUtcDays(now.slice(0, 10), 1) + "T23:59:59.000Z",
    addUtcDays(now.slice(0, 10), 1) + "T23:59:59.000Z"
  ).run();
}
async function seedLicense(db, input) {
  const now = input.now ?? new Date().toISOString();
  await db.prepare(
    "INSERT INTO licenses(id,customer_id,order_id,payload,license_file,plan,modules,issued,exp,status,entitlement_type,created_at,hwid,license_plan,trial_days_snapshot,grace_days_snapshot,config_snapshot_json) " +
    "VALUES(?,?,NULL,?,?,'COMPLETE','[\\\"COMPLETE\\\"]',?,?,?,'TRIAL',?,?, 'TRIAL',?,?,?)"
  ).bind(
    input.id, input.customerId, "{}", "test.payload.signature",
    input.issued, input.exp, input.status ?? "ACTIVE", now,
    input.hwid, input.trialDays ?? 7, input.graceDays ?? 3,
    JSON.stringify({ trial_days: input.trialDays ?? 7, grace_days: input.graceDays ?? 3 })
  ).run();
}
function totp(secretBase32, epochMillis) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, value = 0;
  const bytes = [];
  for (const character of secretBase32) {
    value = (value << 5) | alphabet.indexOf(character);
    bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  const counter = Math.floor(epochMillis / 30000);
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", Buffer.from(bytes)).update(message).digest();
  const offset = digest[digest.length - 1] & 15;
  const binary = ((digest[offset] & 127) << 24) |
    ((digest[offset + 1] & 255) << 16) |
    ((digest[offset + 2] & 255) << 8) |
    (digest[offset + 3] & 255);
  return String(binary % 1000000).padStart(6, "0");
}

test("public config and health use the standard envelope with server time", async () => {
  const db = new TestDatabase();
  try {
    const env = envFor(db);
    const config = await route(new Request("https://berkahtigaputeri.co.id/api/config"), env);
    assert.equal(config.status, 200);
    const configBody = await config.json();
    assert.equal(configBody.ok, true);
    assert.equal(configBody.data.trial_days, 7);
    assert.equal(configBody.data.monthly_days, 30);
    assert.equal(configBody.data.annual_days, 365);
    assert.equal(configBody.data.grace_days, 3);
    assert.equal(configBody.data.price_monthly, 99900);
    assert.equal(configBody.data.price_annual, 999000);
    assert.ok(Number.isFinite(Date.parse(configBody.data.server_time_utc)));

    const health = await route(new Request("https://berkahtigaputeri.co.id/api/health"), env);
    const healthBody = await health.json();
    assert.equal(health.status, 200);
    assert.equal(healthBody.ok, true);
    assert.equal(healthBody.data.status, "ok");
    assert.ok(Number.isFinite(Date.parse(healthBody.data.server_time_utc)));
  } finally { db.close(); }
});

test("trial requests are pending, rate-limited, supersede old tokens, and store only hashed rate identifiers", async () => {
  const db = new TestDatabase();
  try {
    const env = envFor(db), hwid = "a".repeat(64);
    const responses = await Promise.all(Array.from({ length: 8 }, () =>
      route(post("/api/license/trial-request", { email: "buyer@example.com", hwid }), env)
    ));
    assert.equal(responses.filter(response => response.status === 202).length, 3);
    assert.equal(responses.filter(response => response.status === 429).length, 5);
    const successBodies = await Promise.all(responses.filter(response => response.status === 202).map(response => response.json()));
    assert.ok(successBodies.every(body => body.ok === true && body.data.status === "PENDING_VERIFICATION"));
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM verification_tokens").get().n, 3);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM email_outbox WHERE event_type='TRIAL_VERIFICATION'").get().n, 3);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM licenses").get().n, 0);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM verification_tokens WHERE status='PENDING'").get().n, 1);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM verification_tokens WHERE status='SUPERSEDED'").get().n, 2);
    const rate = db.sqlite.prepare("SELECT subject_hash,COUNT(*) AS n FROM audit_log WHERE event_type='RATE_LIMIT' GROUP BY subject_hash").get();
    assert.equal(rate.n, 3);
    assert.match(rate.subject_hash, /^[0-9a-f]{64}$/);
    assert.doesNotMatch(JSON.stringify(db.sqlite.prepare("SELECT metadata_json FROM audit_log WHERE event_type='RATE_LIMIT'").all()), /buyer@example.com|a{64}/);
    const staleOutbox = db.sqlite.prepare(
      "SELECT o.status,o.last_error_code,o.sensitive_payload_ciphertext,o.sensitive_payload_nonce " +
      "FROM email_outbox o JOIN verification_tokens v ON v.id=o.trial_verification_id WHERE v.status='SUPERSEDED'"
    ).all();
    assert.equal(staleOutbox.length, 2);
    assert.ok(staleOutbox.every(row => row.status === "FAILED" && row.last_error_code === "VERIFICATION_SUPERSEDED"));
    assert.ok(staleOutbox.every(row => row.sensitive_payload_ciphertext === null && row.sensitive_payload_nonce === null));
  } finally { db.close(); }
});

test("verification GET is read-only and confirmation cannot occur from a cross-site request", async () => {
  const db = new TestDatabase();
  try {
    const env = envFor(db), hwid = "b".repeat(64), now = new Date().toISOString();
    await seedCustomer(db, "customer-verify", "verify@example.com", hwid, now);
    await seedPending(db, { id: "verify-token", customerId: "customer-verify", email: "verify@example.com", hwid, now });
    const html = await route(new Request(
      "https://berkahtigaputeri.co.id/api/license/verify?token=" + "A".repeat(43) + "&csrf=" + "b".repeat(64)
    ), env);
    assert.equal(html.status, 200);
    assert.equal(html.headers.get("Cache-Control"), "no-store");
    assert.equal(html.headers.get("Referrer-Policy"), "no-referrer");
    assert.match(html.headers.get("Content-Security-Policy"), /default-src 'none'/);
    assert.match(await html.text(), /api\\/license\\/verify\\/confirm/);
    assert.equal(db.sqlite.prepare("SELECT status FROM verification_tokens WHERE id='verify-token'").get().status, "PENDING");

    const crossSite = await route(post(
      "/api/license/verify/confirm", { token: "A".repeat(43) },
      { Origin: "https://attacker.example", "Sec-Fetch-Site": "cross-site" }
    ), env);
    assert.equal(crossSite.status, 403);
    assert.equal(db.sqlite.prepare("SELECT status FROM verification_tokens WHERE id='verify-token'").get().status, "PENDING");

    const missingFetchMetadata = await route(post(
      "/api/license/verify/confirm", { token: "A".repeat(43) },
      { Origin: "https://berkahtigaputeri.co.id" }
    ), env);
    assert.equal(missingFetchMetadata.status, 401);
  } finally { db.close(); }
});

test("status check is POST-only, read-only, and returns EXPIRED_GRACE with writes locked", async () => {
  const db = new TestDatabase();
  try {
    const env = envFor(db), now = new Date("2026-12-20T12:00:00.000Z"), today = now.toISOString().slice(0, 10);
    const hwid = "c".repeat(64), email = "grace@example.com";
    await seedCustomer(db, "customer-grace", email, hwid, now.toISOString());
    await seedLicense(db, {
      id: "license-grace", customerId: "customer-grace", hwid,
      issued: addUtcDays(today, -10), exp: addUtcDays(today, -1),
      status: "ACTIVE", now: now.toISOString()
    });
    const beforeTrials = db.sqlite.prepare("SELECT COUNT(*) n FROM licenses WHERE license_plan='TRIAL'").get().n;
    const check = await route(post("/api/license/check", { email, hwid }), env);
    assert.equal(check.status, 200);
    const body = await check.json();
    assert.equal(body.ok, true);
    assert.equal(body.data.status, "EXPIRED_GRACE");
    assert.equal(body.data.aktif_sampai, addUtcDays(today, -2));
    assert.equal(body.data.writes_locked, true);
    assert.ok(Number.isFinite(Date.parse(body.data.server_time_utc)));
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM licenses WHERE license_plan='TRIAL'").get().n, beforeTrials);

    const get = await route(new Request(
      "https://berkahtigaputeri.co.id/api/license/check?email=" + encodeURIComponent(email) + "&hwid=" + hwid
    ), env);
    assert.equal(get.status, 405);

    const claimedHwid = "d".repeat(64);
    await seedCustomer(db, "customer-claimed", "claimed@example.com", claimedHwid, now.toISOString());
    await seedLicense(db, {
      id: "license-claim", customerId: "customer-claimed", hwid: claimedHwid,
      issued: today, exp: addUtcDays(today, 7), status: "CLAIM_ONLY", now: now.toISOString()
    });
    const claimed = await route(post("/api/license/check", { email: "other@example.com", hwid: claimedHwid }), env);
    assert.equal((await claimed.json()).data.status, "TRIAL_ALREADY_USED");
  } finally { db.close(); }
});

test("trial issuance snapshots configured duration and consumes a verification only once", async () => {
  const db = new TestDatabase();
  try {
    const env = envFor(db), now = "2026-12-20T12:00:00.000Z", today = now.slice(0, 10), hwid = "e".repeat(64);
    await seedCustomer(db, "customer-trial", "trial@example.com", hwid, now);
    await seedPending(db, { id: "pending-trial", customerId: "customer-trial", email: "trial@example.com", hwid, now });
    const signed = { canonical: "{\"v\":1,\"plan\":\"TRIAL\"}", file: "signed.payload" };
    const created = await persistTrialIssuance(
      env,
      { id: "pending-trial", customer_id: "customer-trial", email: "trial@example.com", hwid },
      signed,
      { licenseId: "license-trial", outboxId: "outbox-trial", reminderId: "reminder-trial" },
      today,
      5,
      2,
      now
    );
    assert.equal(created, true);
    const license = db.sqlite.prepare(
      "SELECT license_plan,issued,exp,trial_days_snapshot,grace_days_snapshot,config_snapshot_json,hwid FROM licenses WHERE id='license-trial'"
    ).get();
    assert.equal(license.license_plan, "TRIAL");
    assert.equal(license.issued, today);
    assert.equal(license.exp, addUtcDays(today, 5));
    assert.equal(license.trial_days_snapshot, 5);
    assert.equal(license.grace_days_snapshot, 2);
    assert.equal(license.hwid, hwid);
    assert.deepEqual(JSON.parse(license.config_snapshot_json), { trial_days: 5, grace_days: 2 });
    assert.equal(db.sqlite.prepare("SELECT email_verified_at FROM customers WHERE id='customer-trial'").get().email_verified_at, now);
    assert.equal(db.sqlite.prepare("SELECT status FROM verification_tokens WHERE id='pending-trial'").get().status, "CONSUMED");
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM email_outbox WHERE event_type='TRIAL_WELCOME'").get().n, 1);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM reminders_log WHERE license_id='license-trial'").get().n, 1);
    const replay = await persistTrialIssuance(
      env,
      { id: "pending-trial", customer_id: "customer-trial", email: "trial@example.com", hwid },
      signed,
      { licenseId: "license-trial-replay", outboxId: "outbox-trial-replay", reminderId: "reminder-trial-replay" },
      today,
      9,
      3,
      now
    );
    assert.equal(replay, false);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM licenses WHERE license_plan='TRIAL'").get().n, 1);
  } finally { db.close(); }
});

test("clock recovery redemption is tied to email and HWID, expires, and is one-time", async () => {
  const db = new TestDatabase();
  try {
    const env = envFor(db);
    const token = "Q".repeat(43), email = "owner@example.com", hwid = "f".repeat(64);
    const tokenHash = await sha256(token), emailHash = await sha256(email), hwidHash = await sha256(hwid);
    const now = new Date().toISOString(), expires = new Date(Date.now() + 24 * 60 * 60_000).toISOString();
    await db.prepare(
      "INSERT INTO clock_recovery_tokens(id,token_hash,email_hash,hwid_hash,expires_at,created_by,created_at) VALUES(?,?,?,?,?,'ADMIN',?)"
    ).bind("recovery-1", tokenHash, emailHash, hwidHash, expires, now).run();

    const mismatch = await route(post("/api/license/clock-recovery/redeem", {
      token, email: "other@example.com", hwid
    }), env);
    assert.equal(mismatch.status, 401);
    assert.equal(db.sqlite.prepare("SELECT used_at FROM clock_recovery_tokens WHERE id='recovery-1'").get().used_at, null);

    const redeemed = await route(post("/api/license/clock-recovery/redeem", { token, email, hwid }), env);
    assert.equal(redeemed.status, 200);
    const body = await redeemed.json();
    assert.equal(body.ok, true);
    assert.ok(Number.isFinite(Date.parse(body.data.server_time_utc)));
    assert.equal(body.data.server_date, body.data.server_time_utc.slice(0, 10));

    const replay = await route(post("/api/license/clock-recovery/redeem", { token, email, hwid }), env);
    assert.equal(replay.status, 409);
    assert.equal((await replay.json()).error.code, "TOKEN_ALREADY_USED");
  } finally { db.close(); }
});

test("order price and term are snapshotted from admin config and receipt token stays header-only", async () => {
  const db = new TestDatabase();
  try {
    const env = envFor(db);
    const config = { ...DEFAULT_LICENSE_CONFIG, price_monthly: 123456, monthly_days: 42 };
    await writeLicenseConfig(db, config, "TEST_ADMIN");
    let snapBody;
    const created = await createPaidOrder(
      env,
      { email: "buyer@example.com", hwid: "1".repeat(64), term: "MONTHLY", storeName: "Warung A", whatsapp: "+6281234567890" },
      "test-idempotency-key-0001",
      Date.parse("2026-12-20T12:00:00.000Z"),
      async (_url, options) => {
        snapBody = JSON.parse(options.body);
        return new Response(JSON.stringify({
          token: "snap_token_123456",
          redirect_url: "https://app.sandbox.midtrans.com/snap/v2/vtweb/snap_token_123456"
        }), { status: 201 });
      }
    );
    assert.equal(created.status, 201);
    assert.equal(created.body.price_snapshot, 123456);
    assert.equal(created.body.term_days_snapshot, 42);
    assert.equal(snapBody.transaction_details.gross_amount, 123456);
    assert.equal(snapBody.item_details[0].price, 123456);
    const row = db.sqlite.prepare("SELECT idempotency_key,price_snapshot,term_days_snapshot,grace_days_snapshot,config_snapshot_json FROM orders").get();
    assert.equal(row.price_snapshot, 123456);
    assert.equal(row.term_days_snapshot, 42);
    assert.ok(row.idempotency_key);
    assert.equal(JSON.parse(row.config_snapshot_json).monthly_days, 42);

    const reused = await createPaidOrder(
      env,
      { email: "buyer@example.com", hwid: "1".repeat(64), term: "MONTHLY", storeName: "Warung A", whatsapp: "+6281234567890" },
      "test-idempotency-key-0001",
      Date.parse("2026-12-20T12:01:00.000Z"),
      async () => { throw new Error("Existing Snap transaction must be reused"); }
    );
    assert.equal(reused.status, 200);
    assert.equal(reused.body.order_id, created.body.order_id);

    const conflict = await createPaidOrder(
      env,
      { email: "buyer@example.com", hwid: "1".repeat(64), term: "ANNUAL", storeName: "Warung A", whatsapp: "+6281234567890" },
      "test-idempotency-key-0001",
      Date.parse("2026-12-20T12:02:00.000Z"),
      async () => { throw new Error("Conflict must not create Snap"); }
    );
    assert.equal(conflict.status, 409);

    const status = await route(post("/api/order/status", { order_id: created.body.order_id }, {
      "X-Receipt-Token": reused.body.receipt_token
    }), env);
    assert.equal(status.status, 200);
    const statusBody = await status.json();
    assert.equal(statusBody.ok, true);
    assert.equal(statusBody.data.payment_state, "PENDING");
    assert.equal(statusBody.data.license_token, null);

    const tokenInBody = await route(post("/api/order/status", {
      order_id: created.body.order_id, receipt_token: reused.body.receipt_token
    }), env);
    assert.equal(tokenInBody.status, 400);
    const tokenInQuery = await route(new Request(
      "https://berkahtigaputeri.co.id/api/order/status?receipt_token=" + reused.body.receipt_token,
      { method: "POST", headers: { "Content-Type": "application/json", "X-Receipt-Token": reused.body.receipt_token }, body: JSON.stringify({ order_id: created.body.order_id }) }
    ), env);
    assert.equal(tokenInQuery.status, 400);

    await writeLicenseConfig(db, { ...config, price_monthly: 456789, monthly_days: 55 }, "TEST_ADMIN");
    const unchanged = db.sqlite.prepare("SELECT price_snapshot,term_days_snapshot FROM orders WHERE id=?").get(created.body.order_id);
    assert.equal(unchanged.price_snapshot, 123456);
    assert.equal(unchanged.term_days_snapshot, 42);
  } finally { db.close(); }
});

test("public resend endpoints are non-enumerating and use independent rate limits", async () => {
  const db = new TestDatabase();
  try {
    const env = envFor(db);
    const first = await route(post("/api/license/resend", { email: "nobody@example.com", hwid: "2".repeat(64) }), env);
    const second = await route(post("/api/license/resend", { email: "nobody@example.com", hwid: "2".repeat(64) }), env);
    assert.equal(first.status, 202);
    assert.deepEqual(await first.json(), await second.json());

    const verify = await route(post("/api/license/verification/resend", { email: "nobody@example.com", hwid: "3".repeat(64) }), env);
    assert.equal(verify.status, 202);
    const rates = db.sqlite.prepare("SELECT target_type,COUNT(*) AS count FROM audit_log WHERE event_type='RATE_LIMIT' GROUP BY target_type ORDER BY target_type").all();
    assert.deepEqual(rates.map(row => row.target_type), ["LICENSE_RESEND", "VERIFICATION_RESEND"]);
  } finally { db.close(); }
});

test("invalid JSON, unknown paths, invalid methods, and untrusted CORS origins fail closed", async () => {
  const db = new TestDatabase();
  try {
    const env = envFor(db);
    const malformed = await route(new Request("https://berkahtigaputeri.co.id/api/license/trial-request", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: "{"
    }), env);
    assert.equal(malformed.status, 400);
    const unknown = await route(post("/api/license/not-a-route", {}), env);
    assert.equal(unknown.status, 404);
    assert.equal((await unknown.json()).error.code, "INVALID_FORMAT");
    const wrongMethod = await route(new Request("https://berkahtigaputeri.co.id/api/license/check"), env);
    assert.equal(wrongMethod.status, 405);
    const cors = await route(post("/api/license/trial-request", {
      email: "buyer@example.com", hwid: "4".repeat(64)
    }, { Origin: "https://attacker.example" }), env);
    assert.equal(cors.status, 403);
  } finally { db.close(); }
});

test("version paths return byte-identical manifest bodies and matching headers", async () => {
  const db = new TestDatabase();
  try {
    const env = {
      ...envFor(db),
      PRODUCTION_VERSION_CODE: "12",
      PRODUCTION_VERSION_NAME: "1.2.0",
      PRODUCTION_APK_URL: "https://berkahtigaputeri.co.id/releases/berkah-pos.apk",
      PRODUCTION_APK_SHA256: "a".repeat(64),
      PRODUCTION_RELEASE_NOTES: "Release"
    };
    const first = await route(new Request("https://berkahtigaputeri.co.id/api/version"), env);
    const second = await route(new Request("https://berkahtigaputeri.co.id/version.json"), env);
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(await first.text(), await second.text());
    assert.equal(first.headers.get("Content-Type"), second.headers.get("Content-Type"));
    assert.equal(first.headers.get("Cache-Control"), second.headers.get("Cache-Control"));
  } finally { db.close(); }
});

test("admin enrolment is one-time, TOTP is mandatory, CSRF is checked, and logout revokes the session", async () => {
  const db = new TestDatabase();
  try {
    const env = envFor(db);
    const enrollStart = await route(post("/api/admin/enroll/start", { setup_token: env.ADMIN_SETUP_TOKEN }), env);
    assert.equal(enrollStart.status, 200);
    const startData = (await enrollStart.json()).data;
    const secret = new URL(startData.otpauth_uri).searchParams.get("secret");
    assert.ok(secret);
    const base = Date.now();
    const password = "ValidAdmin-Password-2026!";
    const confirm = await route(post("/api/admin/enroll/confirm", {
      setup_token: env.ADMIN_SETUP_TOKEN,
      enrollment_id: startData.enrollment_id,
      password,
      totp: totp(secret, base + 30000)
    }), env);
    assert.equal(confirm.status, 200);
    const confirmData = (await confirm.json()).data;
    assert.equal(confirmData.recovery_codes.length, 10);
    const storedHashes = JSON.parse(db.sqlite.prepare("SELECT recovery_codes_hash FROM admin_auth WHERE id='primary'").get().recovery_codes_hash);
    assert.equal(storedHashes.length, 10);
    assert.ok(storedHashes.every(hash => /^[0-9a-f]{64}$/.test(hash)));
    assert.ok(storedHashes.every(hash => !confirmData.recovery_codes.includes(hash)));

    const login = await route(post("/api/admin/login", {
      password, totp: totp(secret, base + 60000)
    }), env);
    assert.equal(login.status, 200);
    const loginBody = await login.json();
    const cookie = login.headers.get("Set-Cookie").split(";")[0];
    const csrf = loginBody.data.csrf_token;
    assert.ok(cookie.startsWith("__Host-btp_admin_session="));
    assert.ok(csrf);

    const noSessionMonitoring = await route(new Request("https://berkahtigaputeri.co.id/api/admin/monitoring"), env);
    assert.equal(noSessionMonitoring.status, 401);
    const monitoring = await route(new Request("https://berkahtigaputeri.co.id/api/admin/monitoring", {
      headers: { Cookie: cookie }
    }), env);
    assert.equal(monitoring.status, 200);

    const config = await route(post("/api/admin/config", {
      config: { ...DEFAULT_LICENSE_CONFIG, grace_days: 4 }
    }, { Cookie: cookie, "X-CSRF-Token": csrf }), env);
    assert.equal(config.status, 405); // Config updates are PUT only.
    const update = await route(new Request("https://berkahtigaputeri.co.id/api/admin/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: cookie, "X-CSRF-Token": csrf },
      body: JSON.stringify({ config: { ...DEFAULT_LICENSE_CONFIG, grace_days: 4 } })
    }), env);
    assert.equal(update.status, 200);
    assert.equal((await update.json()).data.config.grace_days, 4);

    const noCsrf = await route(new Request("https://berkahtigaputeri.co.id/api/admin/config", {
      method: "PUT", headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ config: { ...DEFAULT_LICENSE_CONFIG, grace_days: 5 } })
    }), env);
    assert.equal(noCsrf.status, 401);

    const logout = await route(post("/api/admin/logout", {}, { Cookie: cookie, "X-CSRF-Token": csrf }), env);
    assert.equal(logout.status, 200);
    const revoked = await route(new Request("https://berkahtigaputeri.co.id/api/admin/config", {
      headers: { Cookie: cookie }
    }), env);
    assert.equal(revoked.status, 401);

    const secondEnroll = await route(post("/api/admin/enroll/start", { setup_token: env.ADMIN_SETUP_TOKEN }), env);
    assert.equal(secondEnroll.status, 409);
  } finally { db.close(); }
});

test("scheduled reminders use configured offsets and remain idempotent per UTC date", async () => {
  const db = new TestDatabase();
  try {
    const env = envFor(db), base = Date.parse("2026-12-20T01:00:00.000Z"), today = "2026-12-20";
    const hwid = "5".repeat(64);
    await seedCustomer(db, "customer-reminder", "reminder@example.com", hwid, new Date(base).toISOString());
    await seedLicense(db, {
      id: "license-reminder", customerId: "customer-reminder", hwid,
      issued: "2026-12-13", exp: addUtcDays(today, 7), now: new Date(base).toISOString()
    });
    const { queueDueLicenseReminders } = await import("../src/reminders.ts");
    const first = await queueDueLicenseReminders(env, base);
    const second = await queueDueLicenseReminders(env, base);
    assert.equal(first, 1);
    assert.equal(second, 0);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM reminders_log WHERE license_id='license-reminder'").get().n, 1);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM email_outbox WHERE event_type='TRIAL_REMINDER'").get().n, 1);
  } finally { db.close(); }
});

test("public licence-generation route does not exist and legacy GET status route is disabled", async () => {
  const db = new TestDatabase();
  try {
    const env = envFor(db);
    const generate = await route(post("/api/license/generate", {}), env);
    assert.equal(generate.status, 404);
    assert.equal((await generate.json()).error.code, "INVALID_FORMAT");
    const oldGet = await route(new Request("https://berkahtigaputeri.co.id/api/license/check?email=x%40example.com&hwid=" + "a".repeat(64)), env);
    assert.equal(oldGet.status, 405);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM licenses").get().n, 0);
  } finally { db.close(); }
});
