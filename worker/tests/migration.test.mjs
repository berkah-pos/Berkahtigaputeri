import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

test("initial D1 schema applies with required tables, constraints and foreign keys",()=>{
 const db=new DatabaseSync(":memory:");
 try {
  db.exec(readFileSync(new URL("../migrations/0001_initial.sql",import.meta.url),"utf8"));
  const names=db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(x=>x.name);
  for(const name of ["customers","orders","licenses","hwid_claims","trial_verifications","email_outbox","reminders","request_rate_limit_events"]) assert.ok(names.includes(name),name);
  const fk=db.prepare("PRAGMA foreign_key_check").all();
  assert.equal(fk.length,0);
  db.prepare("INSERT INTO customers(id,email,hwid,created_at,updated_at) VALUES(?,?,?,?,?)").run("c1","a@example.com","a".repeat(64),"now","now");
  db.prepare("INSERT INTO hwid_claims(hwid,customer_id,claim_type,created_at) VALUES(?,?,?,?)").run("a".repeat(64),"c1","TRIAL_ISSUED","now");
  assert.throws(()=>db.prepare("INSERT INTO hwid_claims(hwid,customer_id,claim_type,created_at) VALUES(?,?,?,?)").run("a".repeat(64),"c1","TRIAL_ISSUED","now"));
  const licenseSql = "INSERT INTO licenses(id,customer_id,order_id,payload,license_file,plan,modules,issued,exp,status,entitlement_type,created_at) VALUES(?,?,NULL,?,?,'COMPLETE',?,?,?,'ACTIVE','TRIAL',?)";
  db.prepare(licenseSql).run("l1","c1","{}","payload.signature",'["COMPLETE"]',"2026-12-17","2026-12-24","now");
  assert.throws(()=>db.prepare(licenseSql).run("l2","c1","{}","payload.signature",'["COMPLETE"]',"2026-12-17","2026-12-24","now"));
  assert.throws(()=>db.prepare("INSERT INTO request_rate_limit_events(id,rate_key,requested_at) VALUES(?,?,?)").run("e1","invalid","now"));
 } finally { db.close(); }
});
