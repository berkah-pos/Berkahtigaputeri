import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

test("initial D1 schema applies with required tables, constraints and foreign keys",()=>{
 const db=new DatabaseSync(":memory:");
 try {
  db.exec(readFileSync(new URL("../migrations/0001_initial.sql",import.meta.url),"utf8"));
  const names=db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(x=>x.name);
  for(const name of ["customers","orders","licenses","hwid_claims","trial_verifications","email_outbox","reminders"]) assert.ok(names.includes(name),name);
  const fk=db.prepare("PRAGMA foreign_key_check").all();
  assert.equal(fk.length,0);
  db.prepare("INSERT INTO customers(id,email,hwid,created_at,updated_at) VALUES(?,?,?,?,?)").run("c1","a@example.com","a".repeat(64),"now","now");
  db.prepare("INSERT INTO hwid_claims(hwid,customer_id,claim_type,created_at) VALUES(?,?,?,?)").run("a".repeat(64),"c1","TRIAL_ISSUED","now");
  assert.throws(()=>db.prepare("INSERT INTO hwid_claims(hwid,customer_id,claim_type,created_at) VALUES(?,?,?,?)").run("a".repeat(64),"c1","TRIAL_ISSUED","now"));
 } finally { db.close(); }
});
