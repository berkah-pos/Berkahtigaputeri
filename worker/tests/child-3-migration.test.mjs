import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const migration = name => readFileSync(new URL("../migrations/" + name, import.meta.url), "utf8");
const expectedTables = [
  "admin_auth", "admin_sessions", "audit_log", "clock_recovery_tokens",
  "customers", "email_outbox", "licence_config", "licenses", "orders",
  "reminders_log", "verification_tokens", "webhook_events"
].sort();

function hash(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/**
 * Mirrors the guarded remote migration finalizer. The legacy table is retained
 * by migration 0004 until its HWIDs are SHA-256 hashed outside SQLite and
 * persisted as audit markers. INSERT OR IGNORE makes interrupted finalization
 * resumable; only then is the legacy plaintext-identifier table dropped.
 */
function finalizeLegacyHwidClaims(db) {
  const rows = db.prepare(
    "SELECT hwid,customer_id,claim_type,created_at FROM hwid_claims ORDER BY created_at,hwid"
  ).all();
  for (const row of rows) {
    assert.match(row.hwid, /^[0-9a-f]{64}$/);
    assert.ok(["TRIAL_ISSUED","OWNER_RESET_BINDING"].includes(row.claim_type));
    const action = row.claim_type === "TRIAL_ISSUED" ? "TRIAL_ISSUED" : "HWID_RESET";
    const subjectHash = hash(row.hwid);
    const id = "LEGACY-HWID-CLAIM:" + hash(
      row.hwid + "|" + row.customer_id + "|" + row.claim_type + "|" + row.created_at
    );
    db.prepare(
      "INSERT OR IGNORE INTO audit_log(id,actor_type,actor_id,action,target_type,target_id,subject_hwid_hash,created_at) " +
      "VALUES(?,'SYSTEM',?,?,'HWID',?,?,?)"
    ).run(id,row.customer_id,action,row.customer_id,subjectHash,row.created_at);
  }
  db.exec("DROP TABLE hwid_claims");
  return rows.length;
}

function applyFinalSchema(db) {
  db.exec("PRAGMA foreign_keys=ON");
  for (const name of [
    "0001_initial.sql",
    "0002_email_outbox_delivery_metadata.sql",
    "0003_midtrans_checkout.sql",
    "0004_child3_config_admin.sql",
    "0005_child04_payload_hash_refund_timestamp.sql"
  ]) db.exec(migration(name));
  return finalizeLegacyHwidClaims(db);
}

test("Child 3 migration finalizes to exactly 12 tables and preserves permanent hashed HWID claims", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON");
    db.exec(migration("0001_initial.sql"));
    const now = "2026-12-20T00:00:00.000Z";
    db.prepare("INSERT INTO customers(id,store_name,email,whatsapp,hwid,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
      .run("c1","Warung Test","buyer@example.com","+628111111111","a".repeat(64),now,now);
    const oldTrialHwid = "a".repeat(64);
    const resetHwid = "b".repeat(64);
    db.prepare("INSERT INTO hwid_claims(hwid,customer_id,claim_type,created_at) VALUES(?,?,?,?)")
      .run(oldTrialHwid,"c1","TRIAL_ISSUED",now);
    db.prepare("INSERT INTO hwid_claims(hwid,customer_id,claim_type,created_at) VALUES(?,?,?,?)")
      .run(resetHwid,"c1","OWNER_RESET_BINDING",now);

    db.exec(migration("0002_email_outbox_delivery_metadata.sql"));
    db.exec(migration("0003_midtrans_checkout.sql"));
    db.exec(migration("0004_child3_config_admin.sql"));
    db.exec(migration("0005_child04_payload_hash_refund_timestamp.sql"));
    assert.equal(finalizeLegacyHwidClaims(db),2);

    const tables = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    ).all().map(row => row.name).sort();
    assert.deepEqual(tables,expectedTables);
    const claims = db.prepare(
      "SELECT action,subject_hwid_hash FROM audit_log WHERE action IN ('TRIAL_ISSUED','HWID_RESET') ORDER BY action"
    ).all();
    assert.deepEqual(claims.map(row => ({
      action: row.action,
      subject_hwid_hash: row.subject_hwid_hash
    })),[
      {action:"HWID_RESET",subject_hwid_hash:hash(resetHwid)},
      {action:"TRIAL_ISSUED",subject_hwid_hash:hash(oldTrialHwid)}
    ]);
    for (const claim of claims) {
      assert.equal(claim.subject_hwid_hash.length,64);
      assert.notEqual(claim.subject_hwid_hash,oldTrialHwid);
      assert.notEqual(claim.subject_hwid_hash,resetHwid);
    }
    assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='hwid_claims'").get(),undefined);
    assert.equal(db.prepare("SELECT trial_issued_at FROM customers WHERE id='c1'").get().trial_issued_at,now);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
  } finally { db.close(); }
});

test("Child 3 D1 constraints enforce trial-per-HWID, canonical payment states and token hashes", () => {
  const db = new DatabaseSync(":memory:");
  try {
    applyFinalSchema(db);
    const now = "2026-12-20T00:00:00.000Z";
    const hwid = "c".repeat(64);
    db.prepare("INSERT INTO customers(id,store_name,email,whatsapp,hwid,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
      .run("c2","Warung Test 2","buyer2@example.com","+628222222222",hwid,now,now);
    db.prepare(
      "INSERT INTO licenses(id,customer_id,payload,license_file,plan,modules,issued,exp,status,entitlement_type,created_at,hwid,plan_term,key_version,config_snapshot_json,term_days_snapshot,trial_days_snapshot) " +
      "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)"
    ).run("l1","c2","{}","a.b","COMPLETE",'["COMPLETE"]',"2026-12-20","2026-12-27","ACTIVE","TRIAL",now,hwid,"TRIAL",1,"{}",7,7);
    assert.throws(() => db.prepare(
      "INSERT INTO licenses(id,customer_id,payload,license_file,plan,modules,issued,exp,status,entitlement_type,created_at,hwid,plan_term,key_version,config_snapshot_json,term_days_snapshot,trial_days_snapshot) " +
      "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)"
    ).run("l2","c2","{}","a.b","COMPLETE",'["COMPLETE"]',"2026-12-20","2026-12-27","ACTIVE","TRIAL",now,hwid,"TRIAL",1,"{}",7,7));
    assert.throws(() => db.prepare(
      "INSERT INTO orders(id,customer_id,term,amount_rupiah,currency,payment_status,payment_state,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)"
    ).run("o1","c2","MONTHLY",99900,"IDR","PENDING","SETTLED",now,now));
    assert.throws(() => db.prepare(
      "INSERT INTO clock_recovery_tokens(id,token_hash,email_hash,hwid_hash,expires_at,created_by,created_at) VALUES(?,?,?,?,?,?,?)"
    ).run("r1","token","e".repeat(64),"f".repeat(64),now,"admin",now));
  } finally { db.close(); }
});

test("Child 3 migration retains verification, order and outbox rows across legacy table renames", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(migration("0001_initial.sql"));
    const now = "2026-12-20T00:00:00.000Z";
    db.prepare("INSERT INTO customers(id,store_name,email,whatsapp,hwid,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
      .run("c3","Warung Test 3","buyer3@example.com","+628333333333","d".repeat(64),now,now);
    db.prepare("INSERT INTO trial_verifications(id,customer_id,email,hwid,token_hash,code_hmac,token_generation,status,created_at,expires_at,token_expires_at,send_attempts,failed_code_attempts,delivery_state) VALUES(?,?,?,?,?,?,1,'PENDING',?,?,?,?,0,'QUEUED')")
      .run("v1","c3","buyer3@example.com","d".repeat(64),"1".repeat(64),"2".repeat(64),now,now,now,1);
    db.exec(migration("0002_email_outbox_delivery_metadata.sql"));
    db.prepare("INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,trial_verification_id,template_variables_json,recipient_email,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run("e1","TRIAL_VERIFICATION:v1:1","TRIAL_VERIFICATION","c3","v1",'{"template":"TRIAL_VERIFICATION"}',"buyer3@example.com","PENDING",now,now);
    db.exec(migration("0003_midtrans_checkout.sql"));
    db.exec(migration("0004_child3_config_admin.sql"));
    db.exec(migration("0005_child04_payload_hash_refund_timestamp.sql"));
    finalizeLegacyHwidClaims(db);
    assert.equal(db.prepare("SELECT status FROM verification_tokens WHERE id='v1'").get().status,"PENDING");
    const row = db.prepare("SELECT trial_verification_id,template_variables_json FROM email_outbox WHERE id='e1'").get();
    assert.equal(row.trial_verification_id,"v1");
    assert.equal(JSON.parse(row.template_variables_json).template,"TRIAL_VERIFICATION");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
  } finally { db.close(); }
});


test("Production guarded migration uses a private temporary directory for legacy HWID finalizer SQL", () => {
  const productionScript = readFileSync(new URL("../scripts/migrate-production-d1.sh", import.meta.url), "utf8");
  assert.match(productionScript, /finalizer_dir="\$\(mktemp -d "\$worker_dir\/\.finalize-production\.XXXXXX"\)"/);
  assert.match(productionScript, /trap cleanup EXIT INT TERM/);
  assert.match(productionScript, /\$finalizer_dir\/finalize-legacy-hwid-claims\.sql/);
  assert.doesNotMatch(productionScript, /\$config_dir/);
  assert.match(productionScript, /finalize-child3-legacy-hwid-claims\.mjs/);
});
