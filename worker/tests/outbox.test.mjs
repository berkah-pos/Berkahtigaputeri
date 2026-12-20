import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { encryptEnvelope } from "../src/crypto.ts";
import { deliverOutboxEvent } from "../src/outbox.ts";

function makeDatabase() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("CREATE TABLE customers(id TEXT PRIMARY KEY,email TEXT NOT NULL,hwid TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL); CREATE TABLE verification_tokens(id TEXT PRIMARY KEY); CREATE TABLE email_outbox(id TEXT PRIMARY KEY,idempotency_key TEXT NOT NULL UNIQUE,event_type TEXT NOT NULL,customer_id TEXT NOT NULL REFERENCES customers(id),trial_verification_id TEXT REFERENCES verification_tokens(id),template_variables_json TEXT NOT NULL DEFAULT '{}',recipient_email TEXT NOT NULL,sensitive_payload_ciphertext TEXT,sensitive_payload_nonce TEXT,status TEXT NOT NULL,attempt_count INTEGER NOT NULL DEFAULT 0,lease_until TEXT,provider_message_id TEXT,safe_error_code TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,sent_at TEXT);");
  const adapter = {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async run() {
          const result = sqlite.prepare(sql).run(...values);
          return { meta: { changes: Number(result.changes) } };
        }
      };
    }
  };
  return { sqlite, DB: adapter };
}
async function seed(db, key) {
  const now = new Date().toISOString();
  const aad = "TRIAL_VERIFICATION:pending:1";
  const encrypted = await encryptEnvelope(key, JSON.stringify({ code: "01234567", token: "private-token" }), aad);
  db.sqlite.prepare("INSERT INTO customers VALUES(?,?,?,?,?)").run("customer-1","buyer@example.com","a".repeat(64),now,now);
  db.sqlite.prepare("INSERT INTO verification_tokens(id) VALUES(?)").run("pending");
  db.sqlite.prepare("INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,trial_verification_id,template_variables_json,recipient_email,sensitive_payload_ciphertext,sensitive_payload_nonce,status,attempt_count,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,'PENDING',0,?,?)")
    .run("outbox-1",aad,"TRIAL_VERIFICATION","customer-1","pending",JSON.stringify({template:"TRIAL_VERIFICATION",pendingVerificationId:"pending"}),"buyer@example.com",encrypted.ciphertext,encrypted.nonce,now,now);
  return {
    id:"outbox-1",idempotency_key:aad,event_type:"TRIAL_VERIFICATION",
    trial_verification_id:"pending",template_variables_json:JSON.stringify({template:"TRIAL_VERIFICATION",pendingVerificationId:"pending"}),
    recipient_email:"buyer@example.com",sensitive_payload_ciphertext:encrypted.ciphertext,
    sensitive_payload_nonce:encrypted.nonce,status:"PENDING",attempt_count:0
  };
}

test("accepted provider send marks SENT and wipes delivery-only ciphertext",async()=>{
  const {sqlite,DB}=makeDatabase(),key=randomBytes(32).toString("base64");
  try {
    const row=await seed({sqlite},key);let sent;
    const state=await deliverOutboxEvent({DB,EMAIL_OUTBOX_ENCRYPTION_KEY:key},row,{
      async send(message,idempotencyKey){sent={message,idempotencyKey};return {status:"SENT",providerMessageId:"provider-1"};}
    },Date.now());
    assert.equal(state,"SENT");
    assert.equal(sent.idempotencyKey,row.idempotency_key);
    assert.equal(sent.message.payload.code,"01234567");
    assert.equal(sent.message.templateVariables.template,"TRIAL_VERIFICATION");
    assert.equal(sent.message.templateVariables.pendingVerificationId,"pending");
    const stored=sqlite.prepare("SELECT * FROM email_outbox WHERE id=?").get(row.id);
    assert.equal(stored.status,"SENT");
    assert.equal(stored.provider_message_id,"provider-1");
    assert.equal(stored.sensitive_payload_ciphertext,null);
    assert.equal(stored.sensitive_payload_nonce,null);
  } finally { sqlite.close(); }
});

test("ambiguous provider timeout is UNKNOWN and retains encrypted payload",async()=>{
  const {sqlite,DB}=makeDatabase(),key=randomBytes(32).toString("base64");
  try {
    const row=await seed({sqlite},key);
    const state=await deliverOutboxEvent({DB,EMAIL_OUTBOX_ENCRYPTION_KEY:key},row,{
      async send(){throw new Error("simulated timeout");}
    },Date.now());
    assert.equal(state,"UNKNOWN");
    const stored=sqlite.prepare("SELECT * FROM email_outbox WHERE id=?").get(row.id);
    assert.equal(stored.status,"UNKNOWN");
    assert.ok(stored.sensitive_payload_ciphertext);
    assert.ok(stored.sensitive_payload_nonce);
  } finally { sqlite.close(); }
});

test("FAILED retry reuses the same idempotency key and exact encrypted envelope",async()=>{
  const {sqlite,DB}=makeDatabase(),key=randomBytes(32).toString("base64");
  try {
    const row=await seed({sqlite},key),ciphertext=row.sensitive_payload_ciphertext;
    const first=await deliverOutboxEvent({DB,EMAIL_OUTBOX_ENCRYPTION_KEY:key},row,{
      async send(){return {status:"FAILED",safeErrorCode:"TEMPORARY_FAILURE"};}
    },Date.now());
    assert.equal(first,"FAILED");
    assert.equal(sqlite.prepare("SELECT sensitive_payload_ciphertext FROM email_outbox WHERE id=?").get(row.id).sensitive_payload_ciphertext,ciphertext);
    const second=await deliverOutboxEvent({DB,EMAIL_OUTBOX_ENCRYPTION_KEY:key},row,{
      async send(_message,idempotencyKey){assert.equal(idempotencyKey,row.idempotency_key);return {status:"SENT"};}
    },Date.now()+1000);
    assert.equal(second,"SENT");
  } finally { sqlite.close(); }
});
