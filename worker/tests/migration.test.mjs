import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

test("initial D1 schema applies with required tables, constraints and foreign keys",()=>{
 const db=new DatabaseSync(":memory:");
 try {
  db.exec(readFileSync(new URL("../migrations/0001_initial.sql",import.meta.url),"utf8"));
  db.exec(readFileSync(new URL("../migrations/0002_email_outbox_delivery_metadata.sql",import.meta.url),"utf8"));
  const names=db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(x=>x.name);
  for(const name of ["customers","orders","licenses","hwid_claims","trial_verifications","email_outbox","reminders","request_rate_limit_events"]) assert.ok(names.includes(name),name);
  const outboxColumns=db.prepare("PRAGMA table_info(email_outbox)").all().map(x=>x.name);
  assert.ok(outboxColumns.includes("trial_verification_id"));
  assert.ok(outboxColumns.includes("template_variables_json"));
  const outboxForeignKeys=db.prepare("PRAGMA foreign_key_list(email_outbox)").all();
  assert.ok(outboxForeignKeys.some(x=>x.table==="trial_verifications"&&x.from==="trial_verification_id"));
  assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_email_outbox_trial_verification'").get()?.name,"idx_email_outbox_trial_verification");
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
 assert.match(migrate,/0002_email_outbox_delivery_metadata/);
 assert.match(migrate,/trial_verification_id/);
 assert.match(migrate,/template_variables_json/);
 assert.match(migrate,/foreign_key_list\(email_outbox\)/);
 assert.match(migrate,/0003_midtrans_checkout/);
 assert.match(migrate,/receipt_tokens/);
 assert.match(restore,/0002_email_outbox_delivery_metadata/);
 assert.match(restore,/trial_verification_id/);
 assert.match(restore,/0003_midtrans_checkout/);
 assert.match(restore,/receipt_tokens/);
 assert.match(restore,/DELETE FROM receipt_tokens/);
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
 assert.match(prod,/0002_email_outbox_delivery_metadata/);
 assert.match(prod,/trial_verification_id/);
 assert.match(prod,/template_variables_json/);
 assert.match(prod,/foreign_key_list\(email_outbox\)/);
 assert.match(prod,/0003_midtrans_checkout/);
 assert.match(prod,/receipt_tokens/);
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


test("verification email generations are invalidated and expired UNKNOWN payloads are scheduled for cleanup",()=>{
 const index=readFileSync(new URL("../src/index.ts",import.meta.url),"utf8");
 const outbox=readFileSync(new URL("../src/outbox.ts",import.meta.url),"utf8");
 const config=readFileSync(new URL("../wrangler.toml",import.meta.url),"utf8");
 const dryRun=readFileSync(new URL("../../.github/workflows/licensing-worker-dry-run.yml",import.meta.url),"utf8");
 assert.match(index,/VERIFICATION_SUPERSEDED/);
 assert.match(index,/purgeExpiredVerificationPayloads/);
 assert.match(index,/ctx\.waitUntil\(purgeExpiredVerificationPayloads/);
 assert.match(outbox,/status='UNKNOWN'/);
 assert.match(outbox,/v\.expires_at<=\?/);
 assert.match(config,/crons = \["0 \* \* \* \*"\]/);
 assert.match(dryRun,/"triggers"/);
 assert.match(dryRun,/0002_email_outbox_delivery_metadata\.sql/);
 assert.match(dryRun,/0003_midtrans_checkout\.sql/);
 assert.match(dryRun,/CREATE TABLE receipt_tokens/);
 assert.match(dryRun,/hourly expired-verification cleanup cron/);
});
