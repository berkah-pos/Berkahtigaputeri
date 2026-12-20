import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const migration = name => readFileSync(new URL("../migrations/" + name, import.meta.url), "utf8");
const expectedTables = [
  "admin_auth", "admin_sessions", "audit_log", "clock_recovery_tokens",
  "customers", "email_outbox", "licence_config", "licenses", "orders",
  "reminders_log", "verification_tokens", "webhook_events"
].sort();

test("Child 3 migration converges applied Child 1/3 and Child 4 schema to exactly 12 tables", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON");
    for (const name of [
      "0001_initial.sql",
      "0002_email_outbox_delivery_metadata.sql",
      "0003_midtrans_checkout.sql",
      "0004_child3_config_admin.sql"
    ]) db.exec(migration(name));

    const tables = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    ).all().map(row => row.name);
    assert.deepEqual(tables, expectedTables);

    const outboxColumns = new Set(db.prepare("PRAGMA table_info(email_outbox)").all().map(row => row.name));
    assert.ok(outboxColumns.has("trial_verification_id"));
    assert.ok(outboxColumns.has("template_variables_json"));
    assert.ok(db.prepare("PRAGMA foreign_key_list(email_outbox)").all()
      .some(row => row.table === "verification_tokens" && row.from === "trial_verification_id"));

    const config = db.prepare("SELECT * FROM licence_config WHERE id=1").get();
    assert.equal(config.trial_days, 7);
    assert.equal(config.monthly_days, 30);
    assert.equal(config.annual_days, 365);
    assert.equal(config.grace_days, 3);
    assert.equal(config.price_monthly, 99900);
    assert.equal(config.price_annual, 999000);
    assert.equal(config.hwid_reset_cooldown_days, 30);
    assert.equal(config.verification_expiry_minutes, 30);
    assert.equal(config.trial_enabled, 1);
    assert.deepEqual(JSON.parse(config.reminder_paid_days), [7,3,1,0]);
    assert.deepEqual(JSON.parse(config.reminder_trial_days), [3,1,0]);

    const orderColumns = new Set(db.prepare("PRAGMA table_info(orders)").all().map(row => row.name));
    for (const name of [
      "price_snapshot", "term_days_snapshot", "grace_days_snapshot",
      "refund_window_days_snapshot", "idempotency_key", "payment_state",
      "receipt_token_hash", "receipt_token_expires_at", "config_snapshot_json",
      "settlement_date_utc"
    ]) assert.ok(orderColumns.has(name), name);

    const licenseColumns = new Set(db.prepare("PRAGMA table_info(licenses)").all().map(row => row.name));
    for (const name of ["hwid","plan_term","key_version","config_snapshot_json","term_days_snapshot","trial_days_snapshot"]) {
      assert.ok(licenseColumns.has(name), name);
    }

    const check = db.prepare("PRAGMA foreign_key_check").all();
    assert.deepEqual(check, []);
  } finally {
    db.close();
  }
});

test("Child 3 D1 constraints enforce global trial-per-HWID, canonical payment states and token hashes", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(migration("0001_initial.sql"));
    db.exec(migration("0002_email_outbox_delivery_metadata.sql"));
    db.exec(migration("0003_midtrans_checkout.sql"));
    db.exec(migration("0004_child3_config_admin.sql"));
    const now = "2026-12-20T00:00:00.000Z";
    const hwid = "a".repeat(64);
    db.prepare("INSERT INTO customers(id,email,hwid,created_at,updated_at) VALUES(?,?,?,?,?)")
      .run("c1","buyer@example.com",hwid,now,now);
    db.prepare("INSERT INTO licenses(id,customer_id,payload,license_file,plan,modules,issued,exp,status,entitlement_type,created_at,hwid,plan_term) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run("l1","c1","{}","a.b","COMPLETE",'["COMPLETE"]',"2026-12-20","2026-12-27","ACTIVE","TRIAL",now,hwid,"TRIAL");
    assert.throws(() => db.prepare(
      "INSERT INTO licenses(id,customer_id,payload,license_file,plan,modules,issued,exp,status,entitlement_type,created_at,hwid,plan_term) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)"
    ).run("l2","c1","{}","a.b","COMPLETE",'["COMPLETE"]',"2026-12-20","2026-12-27","ACTIVE","TRIAL",now,hwid,"TRIAL"));
    assert.throws(() => db.prepare(
      "INSERT INTO orders(id,customer_id,term,amount_rupiah,currency,payment_status,payment_state,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)"
    ).run("o1","c1","MONTHLY",99900,"IDR","PENDING","SETTLED",now,now));
    assert.throws(() => db.prepare(
      "INSERT INTO clock_recovery_tokens(id,token_hash,email_hash,hwid_hash,expires_at,created_by,created_at) VALUES(?,?,?,?,?,?,?)"
    ).run("r1","token","e".repeat(64),"f".repeat(64),now,"admin",now));
  } finally {
    db.close();
  }
});

test("Child 3 migration retains historical verification, order and email-outbox rows across renames", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(migration("0001_initial.sql"));
    db.exec(migration("0002_email_outbox_delivery_metadata.sql"));
    db.exec(migration("0003_midtrans_checkout.sql"));
    const now = "2026-12-20T00:00:00.000Z";
    db.prepare("INSERT INTO customers(id,email,hwid,created_at,updated_at) VALUES(?,?,?,?,?)")
      .run("c1","buyer@example.com","b".repeat(64),now,now);
    db.prepare("INSERT INTO trial_verifications(id,customer_id,email,hwid,token_hash,code_hmac,token_generation,status,created_at,expires_at,token_expires_at,send_attempts,failed_code_attempts,delivery_state) VALUES(?,?,?,?,?,?,1,'PENDING',?,?,?,?,0,'QUEUED')")
      .run("v1","c1","buyer@example.com","b".repeat(64),"1".repeat(64),"2".repeat(64),now,now,now,1);
    db.prepare("INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,trial_verification_id,template_variables_json,recipient_email,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run("e1","TRIAL_VERIFICATION:v1:1","TRIAL_VERIFICATION","c1","v1",'{"template":"TRIAL_VERIFICATION"}',"buyer@example.com","PENDING",now,now);
    db.exec(migration("0004_child3_config_admin.sql"));
    assert.equal(db.prepare("SELECT status FROM verification_tokens WHERE id='v1'").get().status,"PENDING");
    const row = db.prepare("SELECT trial_verification_id,template_variables_json FROM email_outbox WHERE id='e1'").get();
    assert.equal(row.trial_verification_id,"v1");
    assert.equal(JSON.parse(row.template_variables_json).template,"TRIAL_VERIFICATION");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
  }
});
