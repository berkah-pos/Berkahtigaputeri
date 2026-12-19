import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { route } from "../src/index.ts";
import { persistTrialIssuance } from "../src/trial-issuance.ts";
import { addUtcDays } from "../src/dates.ts";

class TestStatement {
  constructor(db,sql){this.db=db;this.sql=sql;this.values=[];}
  bind(...values){this.values=values;return this;}
  async first(){return this.db.prepare(this.sql).get(...this.values)??null;}
  async all(){return {results:this.db.prepare(this.sql).all(...this.values)};}
  async run(){const result=this.db.prepare(this.sql).run(...this.values);return {meta:{changes:Number(result.changes)}};}
}
class TestDatabase {
  constructor(){
    this.sqlite=new DatabaseSync(":memory:");
    this.sqlite.exec(readFileSync(new URL("../migrations/0001_initial.sql",import.meta.url),"utf8"));
    this.sqlite.exec(readFileSync(new URL("../migrations/0002_email_outbox_delivery_metadata.sql",import.meta.url),"utf8"));
  }
  prepare(sql){return new TestStatement(this.sqlite,sql);}
  async batch(statements){
    this.sqlite.exec("BEGIN IMMEDIATE");
    try{
      const results=statements.map(statement=>this.sqlite.prepare(statement.sql).run(...statement.values)).map(result=>({meta:{changes:Number(result.changes)}}));
      this.sqlite.exec("COMMIT");
      return results;
    }catch(error){
      this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }
  close(){this.sqlite.close();}
}
const pepper=Buffer.alloc(32,1).toString("base64");
const encryption=Buffer.alloc(32,2).toString("base64");
const envFor=DB=>({DB,EMAIL_VERIFICATION_PEPPER:pepper,EMAIL_OUTBOX_ENCRYPTION_KEY:encryption});
const post=(path,body,headers={})=>new Request("https://berkahtigaputeri.co.id"+path,{method:"POST",headers:{"Content-Type":"application/json",...headers},body:JSON.stringify(body)});
async function seedCustomer(db,id,email,hwid){
  const now=new Date().toISOString();
  await db.prepare("INSERT INTO customers(id,store_name,email,whatsapp,hwid,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").bind(id,"Store",email,"+6281234567890",hwid,now,now).run();
}
function seedPending(db,{id,customerId,email,hwid,now=new Date().toISOString()}){
  db.sqlite.prepare("INSERT INTO trial_verifications(id,customer_id,email,hwid,token_hash,code_hmac,token_generation,status,created_at,expires_at,token_expires_at,send_attempts,failed_code_attempts,delivery_state) VALUES(?,?,?,?,?,?,1,'PENDING',?,?,?,1,0,'PROVIDER_UNAVAILABLE')").run(id,customerId,email,hwid,"1".repeat(64),"2".repeat(64),now,addUtcDays(now.slice(0,10),1)+"T23:59:59.000Z",addUtcDays(now.slice(0,10),1)+"T23:59:59.000Z");
}

test("trial requests enforce at most three sends per rolling hour and supersede prior tokens",async()=>{
  const db=new TestDatabase();
  try{
    const env=envFor(db),hwid="a".repeat(64);
    const responses=await Promise.all(Array.from({length:8},()=>route(post("/api/license/trial-request",{email:"buyer@example.com",hwid}),env)));
    assert.equal(responses.filter(response=>response.status===202).length,3);
    assert.equal(responses.filter(response=>response.status===429).length,5);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM trial_verifications").get().n,3);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM email_outbox WHERE event_type='TRIAL_VERIFICATION'").get().n,3);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM licenses").get().n,0);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM hwid_claims").get().n,0);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM trial_verifications WHERE status='PENDING'").get().n,1);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM trial_verifications WHERE status='SUPERSEDED'").get().n,2);
    const rate=db.sqlite.prepare("SELECT rate_key,COUNT(*) AS n FROM request_rate_limit_events GROUP BY rate_key").get();
    assert.equal(rate.n,3);
    assert.match(rate.rate_key,/^[0-9a-f]{64}$/);
    const outbox=db.sqlite.prepare("SELECT o.trial_verification_id,o.template_variables_json,o.sensitive_payload_ciphertext,o.sensitive_payload_nonce FROM email_outbox o JOIN trial_verifications v ON v.id=o.trial_verification_id WHERE o.event_type='TRIAL_VERIFICATION' AND v.status='PENDING'").all();
    assert.equal(outbox.length,1);
    assert.ok(outbox.every(row=>row.sensitive_payload_ciphertext&&row.sensitive_payload_nonce));
    assert.ok(outbox.every(row=>row.trial_verification_id));
    assert.ok(outbox.every(row=>JSON.parse(row.template_variables_json).template==="TRIAL_VERIFICATION"));
    const staleOutbox=db.sqlite.prepare("SELECT o.status,o.safe_error_code,o.sensitive_payload_ciphertext,o.sensitive_payload_nonce FROM email_outbox o JOIN trial_verifications v ON v.id=o.trial_verification_id WHERE v.status='SUPERSEDED'").all();
    assert.equal(staleOutbox.length,2);
    assert.ok(staleOutbox.every(row=>row.status==="FAILED"&&row.safe_error_code==="VERIFICATION_SUPERSEDED"));
    assert.ok(staleOutbox.every(row=>row.sensitive_payload_ciphertext===null&&row.sensitive_payload_nonce===null));
  }finally{db.close();}
});

test("resend is rate limited, non-enumerating and idempotent within the active rolling window",async()=>{
  const db=new TestDatabase();
  try{
    const env=envFor(db),hwid="b".repeat(64),now=new Date().toISOString(),today=now.slice(0,10);
    await seedCustomer(db,"c1","buyer@example.com",hwid);
    db.sqlite.prepare("INSERT INTO licenses(id,customer_id,payload,license_file,plan,modules,issued,exp,status,entitlement_type,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run("l1","c1","{}","payload.signature","COMPLETE",'["COMPLETE"]',today,addUtcDays(today,10),"ACTIVE","TRIAL",now);
    const responses=await Promise.all(Array.from({length:6},()=>route(post("/api/license/resend",{email:"buyer@example.com",hwid}),env)));
    assert.ok(responses.every(response=>response.status===202));
    const bodies=await Promise.all(responses.map(response=>response.json()));
    assert.ok(bodies.every(body=>JSON.stringify(body)===JSON.stringify(bodies[0])));
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM email_outbox WHERE event_type='LICENSE_RESEND'").get().n,1);
    const resendEvent=db.sqlite.prepare("SELECT trial_verification_id,template_variables_json FROM email_outbox WHERE event_type='LICENSE_RESEND'").get();
    assert.equal(resendEvent.trial_verification_id,null);
    assert.equal(JSON.parse(resendEvent.template_variables_json).template,"LICENSE_RESEND");
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM request_rate_limit_events").get().n,3);
    const unknown=await route(post("/api/license/resend",{email:"nobody@example.com",hwid:"c".repeat(64)}),env);
    assert.equal(unknown.status,202);
    assert.deepEqual(await unknown.json(),bodies[0]);
  }finally{db.close();}
});

test("status check distinguishes pending verification and a globally claimed HWID",async()=>{
  const db=new TestDatabase();
  try{
    const env=envFor(db),now=new Date().toISOString(),today=now.slice(0,10),hwid="d".repeat(64);
    await seedCustomer(db,"c1","pending@example.com",hwid);
    seedPending(db,{id:"v1",customerId:"c1",email:"pending@example.com",hwid,now});
    const pending=await route(new Request("https://berkahtigaputeri.co.id/api/license/check?email=pending%40example.com&hwid="+hwid),env);
    assert.equal((await pending.json()).status,"PENDING_VERIFICATION");
    db.sqlite.prepare("INSERT INTO hwid_claims(hwid,customer_id,claim_type,created_at) VALUES(?,?,?,?)").run(hwid,"c1","TRIAL_ISSUED",now);
    const claimed=await route(new Request("https://berkahtigaputeri.co.id/api/license/check?email=other%40example.com&hwid="+hwid),env);
    assert.equal((await claimed.json()).status,"TRIAL_ALREADY_USED");
    const graceHwid="e".repeat(64);
    await seedCustomer(db,"c2","grace@example.com",graceHwid);
    db.sqlite.prepare("INSERT INTO licenses(id,customer_id,payload,license_file,plan,modules,issued,exp,status,entitlement_type,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run("l2","c2","{}","payload.signature","COMPLETE",'["COMPLETE"]',addUtcDays(today,-10),addUtcDays(today,-2),"ACTIVE","TRIAL",now);
    const grace=await route(new Request("https://berkahtigaputeri.co.id/api/license/check?email=grace%40example.com&hwid="+graceHwid),env);
    const graceBody=await grace.json();
    assert.equal(graceBody.status,"EXPIRED");
    assert.equal(graceBody.renewalState,"EXPIRED_GRACE");
    assert.equal(graceBody.writesLocked,true);
  }finally{db.close();}
});

test("trial issuance has one successful winner under concurrent confirmation replay",async()=>{
  const db=new TestDatabase();
  try{
    const env=envFor(db),now=new Date().toISOString(),today=now.slice(0,10),hwid="f".repeat(64);
    await seedCustomer(db,"c1","trial@example.com",hwid);
    seedPending(db,{id:"v1",customerId:"c1",email:"trial@example.com",hwid,now});
    const signed={canonical:"canonical-seven-field-payload",file:"payload.signature"};
    const attempts=await Promise.all(Array.from({length:6},(_,index)=>persistTrialIssuance(
      env,
      {id:"v1",customer_id:"c1",email:"trial@example.com",hwid},
      signed,
      {licenseId:"license-"+index,outboxId:"outbox-"+index,reminderId:"reminder-"+index},
      today,
      now
    )));
    assert.equal(attempts.filter(Boolean).length,1);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM hwid_claims WHERE claim_type='TRIAL_ISSUED'").get().n,1);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM licenses WHERE entitlement_type='TRIAL'").get().n,1);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM email_outbox WHERE event_type='TRIAL_WELCOME'").get().n,1);
    const welcome=db.sqlite.prepare("SELECT trial_verification_id,template_variables_json FROM email_outbox WHERE event_type='TRIAL_WELCOME'").get();
    assert.equal(welcome.trial_verification_id,"v1");
    assert.equal(JSON.parse(welcome.template_variables_json).template,"TRIAL_WELCOME");
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM reminders WHERE reminder_type='TRIAL_WELCOME'").get().n,1);
  }finally{db.close();}
});

test("malformed JSON, additional request fields and untrusted CORS origins are rejected",async()=>{
  const db=new TestDatabase();
  try{
    const env=envFor(db);
    const malformed=await route(new Request("https://berkahtigaputeri.co.id/api/license/trial-request",{method:"POST",headers:{"Content-Type":"application/json"},body:"{"}),env);
    assert.equal(malformed.status,400);
    const extra=await route(post("/api/license/trial-request",{email:"buyer@example.com",hwid:"a".repeat(64),extra:"not-accepted"}),env);
    assert.equal(extra.status,400);
    const cors=await route(post("/api/license/trial-request",{email:"buyer@example.com",hwid:"a".repeat(64)},{Origin:"https://attacker.example"}),env);
    assert.equal(cors.status,403);
  }finally{db.close();}
});

test("verification GET is read-only and sends no-store, no-referrer and CSP headers",async()=>{
  const db=new TestDatabase();
  try{
    const env=envFor(db),now=new Date().toISOString(),hwid="1".repeat(64),token="A".repeat(43);
    await seedCustomer(db,"c1","verify@example.com",hwid);
    seedPending(db,{id:"v1",customerId:"c1",email:"verify@example.com",hwid,now});
    const response=await route(new Request("https://berkahtigaputeri.co.id/api/license/verify?token="+token+"&csrf="+"a".repeat(64)),env);
    assert.equal(response.status,200);
    assert.match(response.headers.get("Content-Security-Policy"),/default-src 'none'/);
    assert.equal(response.headers.get("Cache-Control"),"no-store");
    assert.equal(response.headers.get("Referrer-Policy"),"no-referrer");
    assert.equal(db.sqlite.prepare("SELECT status FROM trial_verifications WHERE id='v1'").get().status,"PENDING");
  }finally{db.close();}
});

test("token confirmation rejects missing Fetch Metadata",async()=>{
  const db=new TestDatabase();
  try{
    const env=envFor(db),token="B".repeat(43);
    const response=await route(post("/api/license/verify",{token,csrfNonce:"a".repeat(64)},{Origin:"https://berkahtigaputeri.co.id"}),env);
    assert.equal(response.status,403);
    assert.equal((await response.json()).error,"CSRF_REJECTED");
  }finally{db.close();}
});

test("version paths return byte-identical Worker-generated manifests",async()=>{
  const db=new TestDatabase();
  try{
    const env={DB:db,PRODUCTION_VERSION_CODE:"12",PRODUCTION_VERSION_NAME:"1.2.0",PRODUCTION_APK_URL:"https://berkahtigaputeri.co.id/releases/berkah-pos.apk",PRODUCTION_APK_SHA256:"a".repeat(64),PRODUCTION_RELEASE_NOTES:"Release"};
    const first=await route(new Request("https://berkahtigaputeri.co.id/api/version"),env);
    const second=await route(new Request("https://berkahtigaputeri.co.id/version.json"),env);
    assert.equal(first.status,200);assert.equal(second.status,200);
    assert.equal(await first.text(),await second.text());
  }finally{db.close();}
});


test("orders use fixed COMPLETE prices, reject client amounts, and never issue licences",async()=>{
  const db=new TestDatabase();
  try{
    const env=envFor(db);
    const cases=[
      {email:"monthly@example.com",hwid:"8".repeat(64),term:"MONTHLY",amount:99900},
      {email:"annual@example.com",hwid:"9".repeat(64),term:"ANNUAL",amount:999000}
    ];
    for(const item of cases){
      const response=await route(post("/api/order",{
        storeName:"Toko Uji",email:item.email,whatsapp:"+6281234567890",
        hwid:item.hwid,term:item.term
      }),env);
      assert.equal(response.status,201);
      const body=await response.json();
      assert.equal(body.status,"PENDING");
      assert.equal(body.amountRupiah,item.amount);
      assert.equal(body.currency,"IDR");
      assert.ok(body.orderId);
    }
    assert.deepEqual(
      db.sqlite.prepare("SELECT amount_rupiah FROM orders ORDER BY amount_rupiah").all().map(row=>row.amount_rupiah),
      [99900,999000]
    );
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM licenses").get().n,0);
    const rejected=await route(post("/api/order",{
      storeName:"Toko Uji",email:"price@example.com",whatsapp:"+6281234567890",
      hwid:"a".repeat(64),term:"MONTHLY",amountRupiah:1
    }),env);
    assert.equal(rejected.status,400);
    assert.equal((await rejected.json()).error,"CLIENT_PRICE_REJECTED");
    const extra=await route(post("/api/order",{
      storeName:"Toko Uji",email:"extra@example.com",whatsapp:"+6281234567890",
      hwid:"b".repeat(64),term:"MONTHLY",unexpected:"not-accepted"
    }),env);
    assert.equal(extra.status,400);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM orders").get().n,2);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM licenses").get().n,0);
  }finally{db.close();}
});

test("verification code locks a pending generation after five incorrect attempts",async()=>{
  const db=new TestDatabase();
  try{
    const env=envFor(db),hwid="c".repeat(64),email="lock@example.com",now=new Date().toISOString();
    await seedCustomer(db,"lock-customer",email,hwid);
    seedPending(db,{id:"lock-pending",customerId:"lock-customer",email,hwid,now});
    const cryptoModule=await import("../src/crypto.ts");
    const codeHash=await cryptoModule.hmacHex(pepper,"12345678");
    db.sqlite.prepare("UPDATE trial_verifications SET code_hmac=? WHERE id='lock-pending'").run(codeHash);
    for(let attempt=1;attempt<=5;attempt++){
      const response=await route(post("/api/license/verify",{email,hwid,code:"87654321"}),env);
      assert.equal(response.status,400);
      assert.equal((await response.json()).error,"INVALID_CODE");
      assert.equal(db.sqlite.prepare("SELECT failed_code_attempts n FROM trial_verifications WHERE id='lock-pending'").get().n,attempt);
    }
    assert.equal(db.sqlite.prepare("SELECT status FROM trial_verifications WHERE id='lock-pending'").get().status,"LOCKED");
    const sixth=await route(post("/api/license/verify",{email,hwid,code:"87654321"}),env);
    assert.equal(sixth.status,400);
    assert.equal((await sixth.json()).error,"VERIFICATION_EXPIRED");
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM licenses").get().n,0);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM hwid_claims").get().n,0);
  }finally{db.close();}
});

test("public licence-generation route does not exist",async()=>{
  const db=new TestDatabase();
  try{
    const response=await route(post("/api/license/generate",{}),envFor(db));
    assert.equal(response.status,404);
    assert.equal((await response.json()).error,"NOT_FOUND");
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM licenses").get().n,0);
  }finally{db.close();}
});
