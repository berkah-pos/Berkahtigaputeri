import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { handleAdminRoute } from "../src/admin.ts";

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
