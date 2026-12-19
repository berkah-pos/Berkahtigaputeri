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


test("Child 4 checkout migration applies with unique idempotency and expiring receipt-token constraints",()=>{
 const db=new DatabaseSync(":memory:");
 try {
  db.exec(readFileSync(new URL("../migrations/0001_initial.sql",import.meta.url),"utf8"));
  db.exec(readFileSync(new URL("../migrations/0002_midtrans_checkout.sql",import.meta.url),"utf8"));
  const names=db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(x=>x.name);
  assert.ok(names.includes("receipt_tokens"));
  const customer="child4-customer",order="child4-order";
  const now="2026-12-20T10:00:00.000Z";
  db.prepare("INSERT INTO customers(id,store_name,email,whatsapp,hwid,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
   .run(customer,"Warung","buyer@example.com","+6281234567890","a".repeat(64),now,now);
  const hash="b".repeat(64);
  const orderSql="INSERT INTO orders(id,customer_id,term,amount_rupiah,currency,payment_status,created_at,updated_at,request_idempotency_key_hash,snap_state) VALUES(?,?,?,?,'IDR','PENDING',?,?,?,'NOT_CREATED')";
  db.prepare(orderSql).run(order,customer,"MONTHLY",99900,now,now,hash);
  assert.throws(()=>db.prepare(orderSql).run("child4-order-duplicate",customer,"MONTHLY",99900,now,now,hash));
  const receiptSql="INSERT INTO receipt_tokens(id,order_id,token_hash,created_at,expires_at) VALUES(?,?,?,?,?)";
  db.prepare(receiptSql).run("receipt-1",order,"c".repeat(64),now,"2026-12-21T10:00:00.000Z");
  assert.throws(()=>db.prepare(receiptSql).run("receipt-2",order,"c".repeat(64),now,"2026-12-21T10:00:00.000Z"));
  assert.equal(db.prepare("SELECT COUNT(*) n FROM receipt_tokens WHERE order_id=?").get(order).n,1);
  db.prepare("DELETE FROM orders WHERE id=?").run(order);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM receipt_tokens").get().n,0);
  assert.equal(db.prepare("PRAGMA foreign_key_check").all().length,0);
 } finally { db.close(); }
});

test("encrypted backup exports only allowlisted licensing rows, without schema or migration metadata",()=>{
 const workflow=readFileSync(new URL("../../.github/workflows/licensing-d1-backup.yml",import.meta.url),"utf8");
 assert.match(workflow,/--no-schema/);
 for(const table of ["customers","orders","licenses","hwid_claims","trial_verifications","email_outbox","reminders","request_rate_limit_events"]) {
  assert.match(workflow,new RegExp(`--table ${table}\\b`));
 }
 assert.doesNotMatch(workflow,/--table d1_migrations/);
});

test("TEST D1 migration and restore scripts reject non-owned database IDs",()=>{
 const migrate=readFileSync(new URL("../scripts/migrate-test-d1.sh",import.meta.url),"utf8");
 const restore=readFileSync(new URL("../scripts/restore-test-d1.sh",import.meta.url),"utf8");
 for(const script of [migrate,restore]) {
  assert.match(script,/c482177c-fcbf-4082-abcc-f8e868a4347b/);
  assert.match(script,/bb2eb170-a0e0-4efa-b29f-3b1ed61f029c/);
  assert.match(script,/berkah-pos-licensing-test/);
 }
 assert.match(restore,/CONFIRM_TEST_D1_OVERWRITE/);
 assert.match(restore,/--no-schema|application-data-only/);
 assert.ok(restore.indexOf("d1 migrations apply") < restore.indexOf("DELETE FROM reminders;"));
 assert.ok(restore.indexOf("DELETE FROM reminders;") < restore.indexOf('--file "$sql_file"'));
});

test("Production D1 migration helper pins only the Production database and requires Wrangler config match",()=>{
 const prod=readFileSync(new URL("../scripts/migrate-production-d1.sh",import.meta.url),"utf8");
 const config=readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8");
 assert.match(prod,/bb2eb170-a0e0-4efa-b29f-3b1ed61f029c/);
 assert.match(prod,/c482177c-fcbf-4082-abcc-f8e868a4347b/);
 assert.match(prod,/3ec94ad0-ed54-413c-82a8-3bc274e68b81/);
 assert.match(prod,/berkah-pos-qris/);
 assert.match(prod,/grep -c .*d1_databases.*config/);
 assert.match(prod,/d1 migrations apply/);
 assert.match(prod,/CONFIRM_PRODUCTION_D1_MIGRATION/);
 assert.match(prod,/APPLY_PRODUCTION_MIGRATION/);
 assert.match(prod,/--force/);
 assert.match(prod,/if \[\[ -n "\$\{CONFIRM_PRODUCTION_D1_MIGRATION:-\}" \]\]; then[\s\S]*\[\[ "\$CONFIRM_PRODUCTION_D1_MIGRATION" == "APPLY_PRODUCTION_MIGRATION" \]\][\s\S]*npx .* --force/);
 assert.match(config,/database_name = "berkah-pos-licensing-prod"/);
 assert.match(config,/database_id = "bb2eb170-a0e0-4efa-b29f-3b1ed61f029c"/);
 assert.doesNotMatch(config,/c482177c-fcbf-4082-abcc-f8e868a4347b/);
 assert.doesNotMatch(config,/berkah-pos-qris/);
});


test("Production migration workflow has one complete preflight and one scope summary",()=>{
 const workflow=readFileSync(new URL("../../.github/workflows/licensing-d1-production-migration.yml",import.meta.url),"utf8");
 assert.equal((workflow.match(/grep -Fxc '\[\[d1_databases\]\]'/g) ?? []).length,1);
 assert.equal((workflow.match(/- name: Record scope/g) ?? []).length,1);
 assert.match(workflow,/confirm_production_migration/);
 assert.match(workflow,/APPLY_PRODUCTION_MIGRATION/);
 assert.match(workflow,/environment: licensing-d1-production-migration/);
 assert.match(workflow,/database_name = "berkah-pos-licensing-prod"/);
 assert.match(workflow,/database_id = "bb2eb170-a0e0-4efa-b29f-3b1ed61f029c"/);
 assert.match(workflow,/c482177c-fcbf-4082-abcc-f8e868a4347b/);
 assert.match(workflow,/3ec94ad0-ed54-413c-82a8-3bc274e68b81/);
 assert.doesNotMatch(workflow,/^ worker\/wrangler\.toml\)/m);
});
