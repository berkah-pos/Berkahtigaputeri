import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, createHash, generateKeyPairSync } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { dispatchPendingAdminAlerts, handleAdminRoute, redeemClockRecovery } from "../src/admin.ts";
import worker from "../src/index.ts";

class Statement {
  constructor(db,sql){this.db=db;this.sql=sql;this.values=[];}
  bind(...values){this.values=values;return this;}
  async first(){return this.db.sqlite.prepare(this.sql).get(...this.values)??null;}
  async all(){return {results:this.db.sqlite.prepare(this.sql).all(...this.values)};}
  async run(){const r=this.db.sqlite.prepare(this.sql).run(...this.values);return {meta:{changes:Number(r.changes)}};}
}
class D1 {
  constructor(){
    this.sqlite=new DatabaseSync(":memory:");
    this.sqlite.exec("PRAGMA foreign_keys=ON");
    for(const migration of ["0001_initial.sql","0002_email_outbox_delivery_metadata.sql","0003_midtrans_checkout.sql","0004_child3_config_admin.sql","0005_child04_payload_hash_refund_timestamp.sql"]){
      this.sqlite.exec(readFileSync(new URL("../migrations/"+migration,import.meta.url),"utf8"));
    }
  }
  prepare(sql){return new Statement(this,sql);}
  async batch(statements){
    this.sqlite.exec("BEGIN IMMEDIATE");
    try{
      const results=statements.map(s=>{const r=this.sqlite.prepare(s.sql).run(...s.values);return {meta:{changes:Number(r.changes)}};});
      this.sqlite.exec("COMMIT");return results;
    }catch(e){this.sqlite.exec("ROLLBACK");throw e;}
  }
  close(){this.sqlite.close();}
}
const base32Alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32Decode(value){
  let buffer=0,bits=0;const out=[];
  for(const ch of value){buffer=(buffer<<5)|base32Alphabet.indexOf(ch);bits+=5;if(bits>=8){out.push((buffer>>(bits-8))&255);bits-=8;}}
  return Buffer.from(out);
}
function totp(secret,now=Date.now()){
  const counter=BigInt(Math.floor(now/30000));
  const message=Buffer.alloc(8);let current=counter;
  for(let i=7;i>=0;i--){message[i]=Number(current&255n);current>>=8n;}
  const mac=createHmac("sha1",base32Decode(secret)).update(message).digest();
  const offset=mac[mac.length-1]&15;
  const binary=((mac[offset]&127)<<24)|((mac[offset+1]&255)<<16)|((mac[offset+2]&255)<<8)|(mac[offset+3]&255);
  return String(binary%1_000_000).padStart(6,"0");
}
const request=(path,method,body,ip,extra={})=>new Request("https://berkahtigaputeri.co.id"+path,{
  method,
  headers:{
    ...(body===undefined?{}:{"Content-Type":"application/json"}),
    ...(ip?{"CF-Connecting-IP":ip}:{}),
    ...extra
  },
  ...(body===undefined?{}:{body:JSON.stringify(body)})
});
const secrets={
  ADMIN_ENROLLMENT_SETUP_TOKEN:"one-time-setup-secret",
  ADMIN_TOTP_ENCRYPTION_KEY:Buffer.alloc(32,11).toString("base64"),
  ADMIN_RECOVERY_PEPPER:Buffer.alloc(32,12).toString("base64")
};

async function enrollFirstAdmin(DB){
  const env={DB,...secrets};
  const start=await handleAdminRoute(request("/api/admin/enroll/start","POST",{setup_token:secrets.ADMIN_ENROLLMENT_SETUP_TOKEN},"198.51.100.20"),env,"/api/admin/enroll/start","POST");
  assert.equal(start.status,200);
  const started=await start.json();
  const secret=new URL(started.data.otpauth_uri).searchParams.get("secret");
  assert.ok(secret);
  const confirm=await handleAdminRoute(request("/api/admin/enroll/confirm","POST",{
    setup_token:secrets.ADMIN_ENROLLMENT_SETUP_TOKEN,
    enrollment_id:started.data.enrollment_id,
    password:"Strong!Password123456",
    totp:totp(secret)
  },"198.51.100.20"),env,"/api/admin/enroll/confirm","POST");
  assert.equal(confirm.status,200);
  const confirmation=await confirm.json();
  assert.equal(confirmation.data.enrolled,true);
  assert.equal(confirmation.data.recovery_codes.length,10);
  return {env,secret,password:"Strong!Password123456"};
}

test("admin login throttling is per IP and a threshold lock does not lock out a different IP",async()=>{
  const DB=new D1();
  try{
    const {env}=await enrollFirstAdmin(DB);
    const login=(ip,password="wrong-password",code="000000")=>
      handleAdminRoute(request("/api/admin/login","POST",{password,totp:code},ip),env,"/api/admin/login","POST");
    for(let i=0;i<5;i++){
      const failed=await login("198.51.100.31");
      assert.equal(failed.status,401,"failed attempt "+(i+1));
    }
    const locked=await login("198.51.100.31");
    assert.equal(locked.status,429);
    const otherIp=await login("198.51.100.32");
    assert.equal(otherIp.status,401,"a different IP can still attempt login");
    const auth=DB.sqlite.prepare("SELECT locked_ip_hash,locked_until FROM admin_auth WHERE id=1").get();
    assert.match(auth.locked_ip_hash,/^[0-9a-f]{64}$/);
    assert.ok(auth.locked_until);
    const failureCounts=DB.sqlite.prepare(
      "SELECT rate_key_hash,COUNT(*) AS count FROM audit_log WHERE action='ADMIN_LOGIN_FAILED' GROUP BY rate_key_hash"
    ).all();
    assert.equal(failureCounts.length,2);
    assert.deepEqual(failureCounts.map(row=>row.count).sort((a,b)=>a-b),[1,5]);
  }finally{DB.close();}
});

test("admin logout revokes the server-side session and requires CSRF",async()=>{
  const DB=new D1();
  try{
    const {env,secret,password}=await enrollFirstAdmin(DB);
    const code=totp(secret);
    const login=await handleAdminRoute(request("/api/admin/login","POST",{password,totp:code},"203.0.113.44"),env,"/api/admin/login","POST");
    assert.equal(login.status,200);
    const cookie=login.headers.get("Set-Cookie").split(";")[0];
    const loginBody=await login.json();
    const csrf=loginBody.data.csrf_token;

    const noCsrf=await handleAdminRoute(request("/api/admin/logout","POST",{}, "203.0.113.44",{"Cookie":cookie}),env,"/api/admin/logout","POST");
    assert.equal(noCsrf.status,401);

    const logout=await handleAdminRoute(request("/api/admin/logout","POST",{}, "203.0.113.44",{
      "Cookie":cookie,"X-CSRF-Token":csrf
    }),env,"/api/admin/logout","POST");
    assert.equal(logout.status,200);
    assert.equal((await logout.json()).data.logged_out,true);

    const revoked=await handleAdminRoute(request("/api/admin/monitoring","GET",undefined,"203.0.113.44",{"Cookie":cookie}),env,"/api/admin/monitoring","GET");
    assert.equal(revoked.status,401);
    assert.equal(DB.sqlite.prepare("SELECT revoked_at FROM admin_sessions").get().revoked_at!==null,true);
  }finally{DB.close();}
});


async function loginAdmin(env, secret, password, ip = "203.0.113.44") {
  const login = await handleAdminRoute(
    request("/api/admin/login","POST",{password,totp:totp(secret)},ip),
    env,"/api/admin/login","POST"
  );
  assert.equal(login.status,200);
  const body = await login.json();
  return {
    cookie: login.headers.get("Set-Cookie").split(";")[0],
    csrf: body.data.csrf_token
  };
}

function seedCustomer(DB,id,email,hwid,now=new Date().toISOString()) {
  DB.sqlite.prepare(
    "INSERT INTO customers(id,store_name,email,whatsapp,hwid,created_at,updated_at) VALUES(?,?,?,?,?,?,?)"
  ).run(id,"Warung "+id,email,"",hwid,now,now);
}

function seedLicense(DB,{id,customerId,hwid,planTerm="MONTHLY",exp="2027-01-01",issued="2026-12-01"}) {
  DB.sqlite.prepare(
    "INSERT INTO licenses(id,customer_id,order_id,payload,license_file,plan,modules,issued,exp,status," +
    "entitlement_type,created_at,hwid,plan_term,key_version,config_snapshot_json,term_days_snapshot,trial_days_snapshot) " +
    "VALUES(?,?,NULL,'{}','payload.signature','COMPLETE','[\"COMPLETE\"]',?,?,'ACTIVE',?, ?,?,?,1,'{}',?,?)"
  ).run(id,customerId,issued,exp,planTerm==="TRIAL"?"TRIAL":"PAID",new Date().toISOString(),
    hwid,planTerm,planTerm==="TRIAL"?7:30,planTerm==="TRIAL"?7:null);
}



test("admin license resend queues one durable email, audits action and dispatches owner alert",async()=>{
  const DB=new D1();
  try{
    const {env,secret,password}=await enrollFirstAdmin(DB);
    env.EMAIL_OUTBOX_ENCRYPTION_KEY=Buffer.alloc(32,7).toString("base64");
    env.OWNER_ALERT_EMAIL="owner@example.com";
    env.RESEND_API_KEY="re_test_key";
    env.RESEND_FROM_ADDRESS="BERKAH POS <admin@example.com>";
    const hwid="7".repeat(64);
    seedCustomer(DB,"resend-customer","resend-target@example.com",hwid);
    seedLicense(DB,{id:"license-resend",customerId:"resend-customer",hwid});
    const session=await loginAdmin(env,secret,password);
    const response=await handleAdminRoute(
      request("/api/admin/resend","POST",{license_id:"license-resend"},"203.0.113.44",{
        "Cookie":session.cookie,"X-CSRF-Token":session.csrf
      }),
      env,"/api/admin/resend","POST"
    );
    assert.equal(response.status,200,await response.clone().text());
    assert.equal((await response.json()).data.queued,true);
    const outbox=DB.sqlite.prepare(
      "SELECT event_type,idempotency_key,recipient_email,status,sensitive_payload_ciphertext FROM email_outbox"
    ).get();
    assert.equal(outbox.event_type,"LICENSE_RESEND");
    assert.match(outbox.idempotency_key,/^ADMIN_LICENSE_RESEND:license-resend:/);
    assert.equal(outbox.recipient_email,"resend-target@example.com");
    assert.equal(outbox.status,"PENDING");
    assert.ok(outbox.sensitive_payload_ciphertext);
    const audit=DB.sqlite.prepare(
      "SELECT action,alert_status,old_value_json,new_value_json,alert_payload_json FROM audit_log WHERE action='ADMIN_RESEND'"
    ).get();
    assert.ok(audit);
    assert.equal(audit.alert_status,"PENDING");
    assert.equal(JSON.parse(audit.new_value_json).queued,true);
    assert.equal(JSON.parse(audit.alert_payload_json).to,"owner@example.com");
    assert.equal(JSON.stringify(audit).includes("resend-target@example.com"),false);
    let sent=0;
    await dispatchPendingAdminAlerts(env,10,async(url,init)=>{
      sent++;
      assert.equal(String(url),"https://api.resend.com/emails");
      const body=JSON.parse(init.body);
      assert.deepEqual(body.to,["owner@example.com"]);
      assert.match(body.subject,/ADMIN_RESEND/);
      return new Response(JSON.stringify({id:"admin-resend-alert"}),{status:200});
    });
    assert.equal(sent,1);
    assert.equal(DB.sqlite.prepare(
      "SELECT alert_status FROM audit_log WHERE action='ADMIN_RESEND'"
    ).get().alert_status,"SENT");
    // Same-day repeated request cannot create a second resend outbox item.
    const again=await handleAdminRoute(
      request("/api/admin/resend","POST",{license_id:"license-resend"},"203.0.113.44",{
        "Cookie":session.cookie,"X-CSRF-Token":session.csrf
      }),
      env,"/api/admin/resend","POST"
    );
    assert.equal(again.status,200);
    assert.equal(DB.sqlite.prepare(
      "SELECT COUNT(*) AS count FROM email_outbox WHERE event_type='LICENSE_RESEND'"
    ).get().count,1);
  }finally{DB.close();}
});

test("first-admin enrolment is closed after one successful enrolment",async()=>{
  const DB=new D1();
  try{
    const {env}=await enrollFirstAdmin(DB);
    const closed=await handleAdminRoute(
      request("/api/admin/enroll/start","POST",{setup_token:secrets.ADMIN_ENROLLMENT_SETUP_TOKEN},"198.51.100.20"),
      env,"/api/admin/enroll/start","POST"
    );
    assert.equal(closed.status,409);
    assert.equal((await closed.json()).error.code,"ENROLLMENT_CLOSED");
  }finally{DB.close();}
});

test("login without a valid TOTP is rejected with a general authentication error",async()=>{
  const DB=new D1();
  try{
    const {env,password}=await enrollFirstAdmin(DB);
    const response=await handleAdminRoute(
      request("/api/admin/login","POST",{password,totp:""},"198.51.100.51"),
      env,"/api/admin/login","POST"
    );
    assert.equal(response.status,401);
    const payload=await response.json();
    assert.equal(payload.error.code,"UNAUTHORIZED");
    assert.doesNotMatch(payload.error.message,/password|totp|kode/i);
  }finally{DB.close();}
});

test("admin monitoring reports missed daily cron, failed webhook, email bounce, backup failure and health",async()=>{
  const DB=new D1();
  try{
    const {env,secret,password}=await enrollFirstAdmin(DB);
    const session=await loginAdmin(env,secret,password);
    const now=Date.now();
    const nowIso=new Date(now).toISOString();
    const oldSuccess=new Date(now-26*60*60*1000).toISOString();
    const oldWebhookSuccess=new Date(now-10*60*1000).toISOString();
    const failedWebhook=new Date(now-60*1000).toISOString();
    DB.sqlite.prepare(
      "INSERT INTO audit_log(id,actor_type,action,created_at) VALUES('cron-ok','SYSTEM','CRON_DAILY_SUCCESS',?)"
    ).run(oldSuccess);
    DB.sqlite.prepare(
      "INSERT INTO audit_log(id,actor_type,action,alert_payload_json,alert_status,created_at) " +
      "VALUES('cron-fail','SYSTEM','CRON_DAILY_FAILED','{}','PENDING',?)"
    ).run(nowIso);
    DB.sqlite.prepare(
      "INSERT INTO audit_log(id,actor_type,action,created_at) VALUES('backup-fail','SYSTEM','BACKUP_FAILED',?)"
    ).run(nowIso);
    DB.sqlite.prepare(
      "INSERT INTO webhook_events(id,event_key,signature_key_verified,normalized_event_json,processing_status,received_at,processed_at) " +
      "VALUES('hook-ok','hook-key-ok',1,'{}','PROCESSED',?,?)"
    ).run(oldWebhookSuccess,oldWebhookSuccess);
    DB.sqlite.prepare(
      "INSERT INTO webhook_events(id,event_key,signature_key_verified,normalized_event_json,processing_status,received_at) " +
      "VALUES('hook-retry','hook-key-retry',1,'{}','RETRY',?)"
    ).run(failedWebhook);
    seedCustomer(DB,"monitor-customer","private-monitor@example.com","a".repeat(64),nowIso);
    for(const [id,key,errorCode] of [
      ["mail-failed","MAIL-FAILED","RESEND_REQUEST_REJECTED"],
      ["mail-bounce","MAIL-BOUNCE","RESEND_BOUNCE_REPORTED"]
    ]){
      DB.sqlite.prepare(
        "INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,recipient_email,status,attempt_count," +
        "safe_error_code,created_at,updated_at) VALUES(?,?,'LICENSE_REMINDER',?,'private-monitor@example.com','FAILED',1,?,?,?)"
      ).run(id,key,"monitor-customer",errorCode,nowIso,nowIso);
    }
    const response=await handleAdminRoute(
      request("/api/admin/monitoring","GET",undefined,"203.0.113.44",{
        "Cookie":session.cookie
      }),env,"/api/admin/monitoring","GET"
    );
    assert.equal(response.status,200);
    const data=(await response.json()).data;
    assert.equal(data.cron.status,"FAILED");
    assert.equal(data.cron.missed_24h,true);
    assert.equal(data.cron.last_failure_after_success,true);
    assert.equal(data.webhook.status,"FAILED");
    assert.equal(data.email.status,"FAILED");
    assert.equal(data.email.pending_count,0);
    assert.equal(data.email.failed_count,2);
    assert.equal(data.email.last_bounce.error_code,"RESEND_BOUNCE_REPORTED");
    assert.equal(data.backup.status,"FAILED");
    assert.equal(data.health.status,"OK");
    const serialized=JSON.stringify(data);
    assert.equal(serialized.includes("private-monitor@example.com"),false);
    assert.equal(serialized.includes("a".repeat(64)),false);
  }finally{DB.close();}
});

test("sensitive config changes require TOTP, validate ranges, record old/new audit and dispatch owner alert",async()=>{
  const DB=new D1();
  try{
    const {env,secret,password}=await enrollFirstAdmin(DB);
    env.OWNER_ALERT_EMAIL="owner@example.com";
    env.RESEND_API_KEY="re_test_key";
    env.RESEND_FROM_ADDRESS="BERKAH POS <admin@example.com>";
    const session=await loginAdmin(env,secret,password);
    const headers={"Cookie":session.cookie,"X-CSRF-Token":session.csrf};
    const denied=await handleAdminRoute(
      request("/api/admin/config","PUT",{changes:{price_monthly:123456},totp:""}, "203.0.113.44",headers),
      env,"/api/admin/config","PUT"
    );
    assert.equal(denied.status,401);
    assert.equal((await denied.json()).error.code,"UNAUTHORIZED");
    const outOfRange=await handleAdminRoute(
      request("/api/admin/config","PUT",{changes:{monthly_days:1},totp:""}, "203.0.113.44",headers),
      env,"/api/admin/config","PUT"
    );
    assert.equal(outOfRange.status,400);
    assert.equal((await outOfRange.json()).error.code,"INVALID_CONFIG");

    const updated=await handleAdminRoute(
      request("/api/admin/config","PUT",{
        changes:{price_monthly:123456,trial_days:9,reminder_paid_days:[5,2,0]},totp:totp(secret)
      },"203.0.113.44",headers),
      env,"/api/admin/config","PUT"
    );
    assert.equal(updated.status,200);
    const result=(await updated.json()).data;
    assert.equal(result.alert_status,"PENDING");
    assert.ok(result.audit_id);
    const row=DB.sqlite.prepare("SELECT old_value_json,new_value_json,alert_status FROM audit_log WHERE id=?").get(result.audit_id);
    assert.deepEqual(JSON.parse(row.old_value_json),{
      price_monthly:99900,trial_days:7,reminder_paid_days:[7,3,1,0]
    });
    assert.deepEqual(JSON.parse(row.new_value_json),{
      price_monthly:123456,trial_days:9,reminder_paid_days:[5,2,0]
    });
    assert.equal(row.alert_status,"PENDING");
    let delivered=0;
    await dispatchPendingAdminAlerts(env,10,async(url,init)=>{
      delivered++;
      assert.equal(String(url),"https://api.resend.com/emails");
      assert.deepEqual(JSON.parse(init.body).to,["owner@example.com"]);
      return new Response(JSON.stringify({id:"alert-message-1"}),{status:200});
    });
    assert.equal(delivered,1);
    assert.equal(DB.sqlite.prepare("SELECT alert_status FROM audit_log WHERE id=?").get(result.audit_id).alert_status,"SENT");
    const active=DB.sqlite.prepare("SELECT price_monthly,trial_days,reminder_paid_days FROM licence_config WHERE id=1").get();
    assert.deepEqual({...active},{price_monthly:123456,trial_days:9,reminder_paid_days:"[5,2,0]"});
  }finally{DB.close();}
});

test("HWID reset requires TOTP, writes a masked audit alert, respects cooldown and preserves active-through",async()=>{
  const DB=new D1();
  try{
    const {env,secret,password}=await enrollFirstAdmin(DB);
    env.OWNER_ALERT_EMAIL="owner@example.com";
    env.RESEND_API_KEY="re_test_key";
    env.RESEND_FROM_ADDRESS="BERKAH POS <admin@example.com>";
    env.LICENSE_ACTIVE_KEY_VERSION="2";
    const pair=generateKeyPairSync("ed25519");
    env.LICENSE_PRIVATE_KEY_PKCS8_BASE64_V2=pair.privateKey.export({format:"der",type:"pkcs8"}).toString("base64");
    env.LICENSE_PUBLIC_KEY_SPKI_BASE64_V2=pair.publicKey.export({format:"der",type:"spki"}).toString("base64");
    const oldHwid="b".repeat(64),newHwid="c".repeat(64);
    seedCustomer(DB,"reset-customer","reset@example.com",oldHwid);
    seedLicense(DB,{id:"license-reset",customerId:"reset-customer",hwid:oldHwid,planTerm:"MONTHLY",issued:"2026-12-01",exp:"2027-01-01"});
    const session=await loginAdmin(env,secret,password);
    const headers={"Cookie":session.cookie,"X-CSRF-Token":session.csrf};
    const noTotp=await handleAdminRoute(
      request("/api/admin/hwid-reset","POST",{license_id:"license-reset",new_hwid:newHwid,reason:"Perangkat pelanggan berganti",totp:""},"203.0.113.44",headers),
      env,"/api/admin/hwid-reset","POST"
    );
    assert.equal(noTotp.status,401);
    const reset=await handleAdminRoute(
      request("/api/admin/hwid-reset","POST",{license_id:"license-reset",new_hwid:newHwid,reason:"Perangkat pelanggan berganti",totp:totp(secret)},"203.0.113.44",headers),
      env,"/api/admin/hwid-reset","POST"
    );
    assert.equal(reset.status,200);
    const result=(await reset.json()).data;
    assert.equal(result.exp,"2027-01-01");
    assert.equal(result.aktif_sampai,"2026-12-31");
    assert.ok(result.license_token.includes("."));
    const updated=DB.sqlite.prepare("SELECT hwid,exp,plan_term,key_version FROM licenses WHERE id='license-reset'").get();
    assert.deepEqual({...updated},{hwid:newHwid,exp:"2027-01-01",plan_term:"MONTHLY",key_version:2});
    const audit=DB.sqlite.prepare("SELECT old_value_json,new_value_json,subject_hwid_hash,alert_status FROM audit_log WHERE id=?").get(result.audit_id);
    assert.equal(audit.alert_status,"PENDING");
    assert.equal(JSON.parse(audit.old_value_json).old_hwid_hash.length,64);
    assert.equal(JSON.parse(audit.new_value_json).new_hwid_hash.length,64);
    assert.equal(JSON.stringify(audit).includes(newHwid),false);
    let sent=0;
    await dispatchPendingAdminAlerts(env,10,async()=>{sent++;return new Response("{}",{status:200});});
    assert.equal(sent,1);
    assert.equal(DB.sqlite.prepare("SELECT alert_status FROM audit_log WHERE id=?").get(result.audit_id).alert_status,"SENT");

    const cooldown=await handleAdminRoute(
      request("/api/admin/hwid-reset","POST",{license_id:"license-reset",new_hwid:"d".repeat(64),reason:"Percobaan kedua reset",totp:totp(secret)},"203.0.113.44",headers),
      env,"/api/admin/hwid-reset","POST"
    );
    assert.equal(cooldown.status,429);
    assert.equal((await cooldown.json()).error.code,"RATE_LIMITED");
  }finally{DB.close();}
});

test("HWID reset cannot target a device that has previously used trial",async()=>{
  const DB=new D1();
  try{
    const {env,secret,password}=await enrollFirstAdmin(DB);
    const currentHwid="e".repeat(64),trialHwid="f".repeat(64);
    seedCustomer(DB,"paid-current","current@example.com",currentHwid);
    seedLicense(DB,{id:"license-current",customerId:"paid-current",hwid:currentHwid});
    seedCustomer(DB,"trial-target","trial@example.com",trialHwid);
    seedLicense(DB,{id:"license-trial-target",customerId:"trial-target",hwid:trialHwid,planTerm:"TRIAL"});
    const session=await loginAdmin(env,secret,password);
    const response=await handleAdminRoute(
      request("/api/admin/hwid-reset","POST",{
        license_id:"license-current",new_hwid:trialHwid,reason:"Pindah perangkat pelanggan",totp:totp(secret)
      },"203.0.113.44",{"Cookie":session.cookie,"X-CSRF-Token":session.csrf}),
      env,"/api/admin/hwid-reset","POST"
    );
    assert.equal(response.status,403);
    assert.equal((await response.json()).error.code,"TRIAL_ALREADY_USED");
    assert.equal(DB.sqlite.prepare("SELECT hwid FROM licenses WHERE id='license-current'").get().hwid,currentHwid);
  }finally{DB.close();}
});

test("clock recovery token is tied to email and HWID, hashed at rest, alerted and single-use",async()=>{
  const DB=new D1();
  try{
    const {env,secret,password}=await enrollFirstAdmin(DB);
    env.OWNER_ALERT_EMAIL="owner@example.com";
    env.RESEND_API_KEY="re_test_key";
    env.RESEND_FROM_ADDRESS="BERKAH POS <admin@example.com>";
    const session=await loginAdmin(env,secret,password);
    const email="customer@example.com",hwid="9".repeat(64);
    const issued=await handleAdminRoute(
      request("/api/admin/clock-recovery","POST",{
        email,hwid,reason:"Jam perangkat pelanggan berubah",totp:totp(secret)
      },"203.0.113.44",{"Cookie":session.cookie,"X-CSRF-Token":session.csrf}),
      env,"/api/admin/clock-recovery","POST"
    );
    assert.equal(issued.status,200);
    const data=(await issued.json()).data;
    assert.match(data.recovery_token,/^[A-Za-z0-9_-]{43}$/);
    assert.equal(Date.parse(data.expires_at)-Date.now()<=24*60*60*1000,true);
    const stored=DB.sqlite.prepare("SELECT token_hash,email_hash,hwid_hash,used_at FROM clock_recovery_tokens").get();
    assert.equal(stored.token_hash,createHash("sha256").update(data.recovery_token).digest("hex"));
    assert.notEqual(stored.token_hash,data.recovery_token);
    assert.equal(stored.email_hash,createHash("sha256").update(email).digest("hex"));
    assert.equal(stored.hwid_hash,createHash("sha256").update(hwid).digest("hex"));
    assert.equal(stored.used_at,null);
    let sent=0;
    await dispatchPendingAdminAlerts(env,10,async()=>{sent++;return new Response("{}",{status:200});});
    assert.equal(sent,1);

    const redeemRequest=()=>request("/api/license/clock-recovery/redeem","POST",{
      token:data.recovery_token,email,hwid
    },"203.0.113.44");
    const redeemed=await redeemClockRecovery(redeemRequest(),env);
    assert.equal(redeemed.status,200);
    assert.equal((await redeemed.json()).data.server_date,new Date().toISOString().slice(0,10));
    assert.ok(DB.sqlite.prepare("SELECT used_at FROM clock_recovery_tokens").get().used_at);
    const reused=await redeemClockRecovery(redeemRequest(),env);
    assert.equal(reused.status,409);
    assert.equal((await reused.json()).error.code,"TOKEN_ALREADY_USED");
  }finally{DB.close();}
});


test("daily cron failure is audited, alerts the owner and appears as failed in monitoring",async()=>{
  const DB=new D1();
  const oldFetch=globalThis.fetch;
  try{
    const {env,secret,password}=await enrollFirstAdmin(DB);
    env.OWNER_ALERT_EMAIL="owner@example.com";
    env.RESEND_API_KEY="re_test_key";
    env.RESEND_FROM_ADDRESS="BERKAH POS <admin@example.com>";
    // Missing reminder encryption key is an intentional, safe failure injection.
    delete env.EMAIL_OUTBOX_ENCRYPTION_KEY;
    const session=await loginAdmin(env,secret,password);
    let scheduledPromise=null;
    globalThis.fetch=async(url,init)=>{
      assert.equal(String(url),"https://api.resend.com/emails");
      assert.deepEqual(JSON.parse(init.body).to,["owner@example.com"]);
      return new Response(JSON.stringify({id:"cron-failure-alert"}),{status:200});
    };
    worker.scheduled({},env,{waitUntil(promise){scheduledPromise=promise;}});
    assert.ok(scheduledPromise);
    await scheduledPromise;
    const cron=DB.sqlite.prepare(
      "SELECT id,action,new_value_json,alert_status FROM audit_log WHERE action='CRON_DAILY_FAILED' ORDER BY created_at DESC LIMIT 1"
    ).get();
    assert.ok(cron);
    assert.equal(JSON.parse(cron.new_value_json).error_code,"INVALID_ENCRYPTION_KEY");
    assert.equal(cron.alert_status,"SENT");
    const monitoring=await handleAdminRoute(
      request("/api/admin/monitoring","GET",undefined,"203.0.113.44",{"Cookie":session.cookie}),
      env,"/api/admin/monitoring","GET"
    );
    assert.equal(monitoring.status,200,await monitoring.clone().text());
    const data=(await monitoring.json()).data;
    assert.equal(data.cron.status,"FAILED");
    assert.equal(data.cron.last_failure_at!==null,true);
    assert.equal(data.cron.missed_24h,true);
  }finally{
    globalThis.fetch=oldFetch;
    DB.close();
  }
});


test("daily backup monitoring reports recent success and fails after 24 hours without a new event",async()=>{
  const DB=new D1();
  try{
    const {env,secret,password}=await enrollFirstAdmin(DB);
    const session=await loginAdmin(env,secret,password);
    const recent=new Date(Date.now()-2*60*60*1000).toISOString();
    DB.sqlite.prepare(
      "INSERT INTO audit_log(id,actor_type,action,target_type,target_id,created_at) " +
      "VALUES('backup-recent','SYSTEM','BACKUP_DAILY_SUCCESS','BACKUP','PRODUCTION',?)"
    ).run(recent);
    const requestMonitoring=()=>handleAdminRoute(
      request("/api/admin/monitoring","GET",undefined,"203.0.113.44",{"Cookie":session.cookie}),
      env,"/api/admin/monitoring","GET"
    );
    const healthy=await requestMonitoring();
    assert.equal(healthy.status,200,await healthy.clone().text());
    const healthyData=(await healthy.json()).data;
    assert.equal(healthyData.backup.status,"OK");
    assert.equal(healthyData.backup.missed_24h,false);

    const stale=new Date(Date.now()-25*60*60*1000).toISOString();
    DB.sqlite.prepare("UPDATE audit_log SET created_at=? WHERE id='backup-recent'").run(stale);
    const missed=await requestMonitoring();
    assert.equal(missed.status,200);
    const missedData=(await missed.json()).data;
    assert.equal(missedData.backup.status,"FAILED");
    assert.equal(missedData.backup.missed_24h,true);
  }finally{DB.close();}
});
