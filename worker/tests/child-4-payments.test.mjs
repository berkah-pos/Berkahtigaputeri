import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
  createPaidOrder,
  processMidtransNotification,
  readOrderStatusByReceipt
} from "../src/payments.ts";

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
const TEST_TIME = "2026-12-20T10:00:00.000Z";
const HWID = "a".repeat(64);

function createSigningEnvironment(DB) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const privateSpki = privateKey.export({ format: "der", type: "pkcs8" });
  const publicSpki = publicKey.export({ format: "der", type: "spki" });
  return {
    fingerprint: createHash("sha256").update(publicSpki).digest("hex"),
    env: {
      DB,
      ...MIDTRANS,
      LICENSE_ACTIVE_KEY_VERSION: "1",
      LICENSE_PRIVATE_KEY_PKCS8_BASE64_V1: privateSpki.toString("base64"),
      LICENSE_PUBLIC_KEY_SPKI_BASE64_V1: publicSpki.toString("base64"),
      EMAIL_OUTBOX_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64")
    }
  };
}
function signedNotification(secret, overrides = {}) {
  const notification = {
    order_id: "order-123",
    status_code: "200",
    gross_amount: "109900.00",
    currency: "IDR",
    merchant_id: "merchant-test",
    transaction_id: "transaction-123",
    transaction_status: "settlement",
    payment_type: "qris",
    transaction_time: TEST_TIME,
    settlement_time: TEST_TIME,
    fee_amount: "100.00",
    net_amount: "109800.00",
    ...overrides
  };
  notification.signature_key = createHash("sha512")
    .update(notification.order_id + notification.status_code + notification.gross_amount + secret)
    .digest("hex");
  return notification;
}
function seedPaidOrderPrerequisites(DB, receiptToken) {
  const now = TEST_TIME;
  DB.sqlite.prepare(
    "INSERT INTO customers(id,store_name,email,whatsapp,hwid,created_at,updated_at) VALUES(?,?,?,?,?,?,?)"
  ).run("customer-123","Warung Test","owner@example.com","+6281234567890",HWID,now,now);
  DB.sqlite.prepare(
    "INSERT INTO orders(id,customer_id,term,amount_rupiah,currency,payment_status,created_at,updated_at,"+
    "provider_transaction_id,payment_method,fee_amount,net_amount,settlement_at,paid_at,provider_status,"+
    "snap_state,price_snapshot,term_days_snapshot,grace_days_snapshot,refund_window_days_snapshot,"+
    "idempotency_key,payment_state,receipt_token_hash,receipt_token_expires_at,config_snapshot_json) "+
    "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)"
  ).run(
    "order-123","customer-123","MONTHLY",99900,"IDR","PENDING",now,now,
    null,null,null,null,null,null,null,"READY",109900,40,3,7,
    "b".repeat(64),"PENDING",
    createHash("sha256").update(receiptToken).digest("hex"),
    "2026-12-21T10:00:00.000Z",
    JSON.stringify({price_monthly:109900,monthly_days:40,grace_days:3,selected_term:"MONTHLY"})
  );
  DB.sqlite.prepare(
    "INSERT INTO licenses(id,customer_id,order_id,payload,license_file,plan,modules,issued,exp,status,entitlement_type,created_at,"+
    "hwid,plan_term,key_version,config_snapshot_json,term_days_snapshot,trial_days_snapshot) "+
    "VALUES(?,?,?,?,?,'COMPLETE',?,?,?,'ACTIVE','TRIAL',?,?,?,?,?,?,?)"
  ).run(
    "trial-123","customer-123",null,"{}","trial.payload.signature",'["COMPLETE"]',
    "2026-12-17","2026-12-24",now,HWID,"TRIAL",1,
    JSON.stringify({trial_days:7,grace_days:3}),7,7
  );
}

test("paid order validation rejects malformed idempotency/HWID/term before database access", async () => {
  let calls = 0;
  const DB = { prepare() { calls++; throw new Error("unexpected D1 access"); } };
  await assert.rejects(
    createPaidOrder({ DB, ...MIDTRANS },{email:"buyer@example.com",hwid:HWID,term:"MONTHLY"},"short"),
    /IDEMPOTENCY_KEY_INVALID/
  );
  await assert.rejects(
    createPaidOrder({ DB, ...MIDTRANS },{email:"buyer@example.com",hwid:"invalid",term:"MONTHLY"},"idempotency-key-0001"),
    /INVALID_HWID/
  );
  await assert.rejects(
    createPaidOrder({ DB, ...MIDTRANS },{email:"buyer@example.com",hwid:HWID,term:"TRIAL"},"idempotency-key-0002"),
    /INVALID_TERM/
  );
  assert.equal(calls,0);
});

test("valid paid notification atomically settles order, issues one snapshotted license and queues one encrypted email", async () => {
  const DB = new SqliteD1();
  try {
    const receipt = "R".repeat(43);
    seedPaidOrderPrerequisites(DB,receipt);
    const { env, fingerprint } = createSigningEnvironment(DB);
    const notification = signedNotification(MIDTRANS.MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY);
    const statusFetcher = async (url, init) => {
      assert.equal(String(url), "https://api.sandbox.midtrans.com/v2/order-123/status");
      assert.equal(init.method, "GET");
      assert.equal(init.headers.Authorization, "Basic " + btoa(MIDTRANS.MIDTRANS_SANDBOX_SERVER_KEY + ":"));
      return new Response(JSON.stringify({ ...notification }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    };
    const result = await processMidtransNotification(
      env,notification,Date.parse(TEST_TIME),fingerprint,statusFetcher
    );
    assert.deepEqual(result,{status:"PAID",duplicate:false});

    const order = DB.sqlite.prepare(
      "SELECT payment_status,payment_state,price_snapshot,term_days_snapshot,settlement_date_utc,fee_amount,net_amount FROM orders WHERE id='order-123'"
    ).get();
    assert.equal(order.payment_status,"PAID");
    assert.equal(order.payment_state,"PAID");
    assert.equal(order.price_snapshot,109900);
    assert.equal(order.term_days_snapshot,40);
    assert.equal(order.settlement_date_utc,"2026-12-20");
    assert.equal(order.fee_amount,100);
    assert.equal(order.net_amount,109800);

    const license = DB.sqlite.prepare(
      "SELECT plan,plan_term,issued,exp,term_days_snapshot,key_version,status FROM licenses WHERE order_id='order-123'"
    ).get();
    assert.deepEqual({...license},{
      plan:"COMPLETE",plan_term:"MONTHLY",issued:"2026-12-20",exp:"2027-02-02",
      term_days_snapshot:40,key_version:1,status:"ACTIVE"
    });
    const outbox = DB.sqlite.prepare(
      "SELECT event_type,idempotency_key,status,sensitive_payload_ciphertext,sensitive_payload_nonce " +
      "FROM email_outbox WHERE order_id='order-123' ORDER BY event_type"
    ).all();
    assert.deepEqual(outbox.map(row => row.event_type), ["PAID_LICENSE","PAYMENT_RECEIPT"]);
    assert.deepEqual(outbox.map(row => row.idempotency_key), ["PAID_LICENSE:order-123","PAYMENT_RECEIPT:order-123"]);
    assert.ok(outbox.every(row => row.status === "PENDING"));
    assert.ok(outbox.every(row => row.sensitive_payload_ciphertext));
    assert.ok(outbox.every(row => row.sensitive_payload_nonce));

    const status = await readOrderStatusByReceipt(env,"order-123",receipt,TEST_TIME);
    assert.equal(status.payment_state,"PAID");
    assert.equal(status.price_snapshot,109900);
    assert.equal(status.term_days_snapshot,40);
    assert.equal(status.aktif_sampai,"2027-02-01");
    assert.ok(status.license_token);

    const duplicate = await processMidtransNotification(
      env,notification,Date.parse(TEST_TIME)+1000,fingerprint,statusFetcher
    );
    assert.deepEqual(duplicate,{status:"PAID",duplicate:true});
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM licenses WHERE order_id='order-123'").get().count,1);
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM email_outbox WHERE order_id='order-123'").get().count,2);
  } finally {
    DB.close();
  }
});

test("invalid Midtrans signature is rejected before D1 reads or writes", async () => {
  let calls=0;
  const DB={prepare(){calls++;throw new Error("unexpected D1 access");}};
  const {env,fingerprint}=createSigningEnvironment(DB);
  const notification=signedNotification(MIDTRANS.MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY);
  notification.signature_key="0".repeat(128);
  await assert.rejects(processMidtransNotification(env,notification,Date.now(),fingerprint),/INVALID_SIGNATURE_MIDTRANS/);
  assert.equal(calls,0);
});

test("receipt access hashes the header token and does not return a license for an unknown order", async () => {
  const DB=new SqliteD1();
  try {
    const result=await readOrderStatusByReceipt({DB},"missing-order","R".repeat(43),TEST_TIME);
    assert.equal(result,null);
  } finally { DB.close(); }
});

test("malformed receipt tokens are rejected before D1 access", async () => {
  let calls=0;
  const DB={prepare(){calls++;throw new Error("unexpected D1 access");}};
  assert.equal(await readOrderStatusByReceipt({DB},"order-123","Bearer "+"R".repeat(43),TEST_TIME),null);
  assert.equal(await readOrderStatusByReceipt({DB},"order-123","R".repeat(42)+"=",TEST_TIME),null);
  assert.equal(calls,0);
});


test("same Idempotency-Key reuses one order and changed payload is rejected", async () => {
  const DB = new SqliteD1();
  try {
    const env = { DB, ...MIDTRANS };
    let snapCalls = 0;
    const snapFetcher = async () => {
      snapCalls++;
      return new Response(JSON.stringify({
        token: "snap_token_123456",
        redirect_url: "https://app.sandbox.midtrans.com/snap/v2/vtweb/snap_token_123456"
      }), { status: 201, headers: { "Content-Type": "application/json" } });
    };
    const key = "idempotency-key-monthly-0001";
    const first = await createPaidOrder(env, {
      email: "Buyer+Shop@Example.com",
      hwid: HWID,
      term: "MONTHLY"
    }, key, Date.parse(TEST_TIME), snapFetcher);
    const retry = await createPaidOrder(env, {
      email: "buyer+shop@example.com",
      hwid: HWID,
      term: "MONTHLY"
    }, key, Date.parse(TEST_TIME) + 1000, snapFetcher);

    assert.equal(first.body.order_id, retry.body.order_id);
    const persistedHash = DB.sqlite.prepare("SELECT order_payload_hash FROM orders WHERE id=?")
      .get(first.body.order_id).order_payload_hash;
    const expectedPayloadHash = createHash("sha256")
      .update(JSON.stringify({ email: "buyer+shop@example.com", hwid: HWID, term: "MONTHLY" }))
      .digest("hex");
    assert.equal(persistedHash, expectedPayloadHash);
    assert.equal(first.body.price_snapshot, 99900);
    assert.equal(retry.body.price_snapshot, 99900);
    assert.equal(snapCalls, 1);
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get().count, 1);
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM customers").get().count, 1);

    await assert.rejects(
      createPaidOrder(env, {
        email: "buyer+shop@example.com",
        hwid: HWID,
        term: "ANNUAL"
      }, key, Date.parse(TEST_TIME) + 2000, snapFetcher),
      /IDEMPOTENCY_CONFLICT/
    );
    assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get().count, 1);
  } finally { DB.close(); }
});

test("price and term-day changes affect new orders but never mutate an existing order snapshot", async () => {
  const DB = new SqliteD1();
  try {
    const env = { DB, ...MIDTRANS };
    const snapFetcher = async () => new Response(JSON.stringify({
      token: "snap_token_123456",
      redirect_url: "https://app.sandbox.midtrans.com/snap/v2/vtweb/snap_token_123456"
    }), { status: 201, headers: { "Content-Type": "application/json" } });
    const oldOrder = await createPaidOrder(env, {
      email: "old@example.com", hwid: "b".repeat(64), term: "MONTHLY"
    }, "idempotency-key-old-order-001", Date.parse(TEST_TIME), snapFetcher);
    DB.sqlite.prepare("UPDATE licence_config SET price_monthly=123456,monthly_days=45 WHERE id=1").run();
    const newOrder = await createPaidOrder(env, {
      email: "new@example.com", hwid: "c".repeat(64), term: "MONTHLY"
    }, "idempotency-key-new-order-001", Date.parse(TEST_TIME) + 1000, snapFetcher);

    const oldRow = DB.sqlite.prepare("SELECT price_snapshot,term_days_snapshot FROM orders WHERE id=?")
      .get(oldOrder.body.order_id);
    const newRow = DB.sqlite.prepare("SELECT price_snapshot,term_days_snapshot FROM orders WHERE id=?")
      .get(newOrder.body.order_id);
    assert.deepEqual({ ...oldRow }, { price_snapshot: 99900, term_days_snapshot: 30 });
    assert.deepEqual({ ...newRow }, { price_snapshot: 123456, term_days_snapshot: 45 });
  } finally { DB.close(); }
});
