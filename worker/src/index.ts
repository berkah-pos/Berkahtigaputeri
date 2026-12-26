import { addUtcDays, entitlementStatus } from "./dates.ts";
import {
  activeLicenseKeyVersion,
  base64Url,
  encryptEnvelope,
  hmacHex,
  sha256,
  signLicense
} from "./crypto.ts";
import { loadLicenseConfig, publicLicenseConfig } from "./config.ts";
import { normalizeEmail, validHwid } from "./validation.ts";
import { persistTrialIssuance } from "./trial-issuance.ts";
import { purgeExpiredVerificationPayloads } from "./outbox.ts";
import { createPaidOrder, readOrderStatusByReceipt } from "./payments.ts";
import { acceptMidtransWebhook, dispatchPendingMidtransEvents } from "./midtrans-events.ts";
import { dispatchPendingOutbox } from "./outbox-dispatch.ts";
import { enqueueDueLicenseReminders } from "./reminders.ts";
import { activateDuePolicyRevisions, dispatchPendingAdminAlerts, handleAdminRoute, redeemClockRecovery } from "./admin.ts";
import type { MidtransNotification } from "./midtrans.ts";

interface Statement {
  bind(...values: unknown[]): Statement;
  first<T=Record<string,unknown>>(): Promise<T|null>;
  all<T=Record<string,unknown>>(): Promise<{results:T[]}>;
  run(): Promise<{meta?:{changes?:number}}>;
}
interface Database {
  prepare(sql:string): Statement;
  batch<T=unknown>(statements:Statement[]): Promise<T[]>;
}
type Env = {
  DB: Database;
  EMAIL_VERIFICATION_PEPPER?: string;
  EMAIL_OUTBOX_ENCRYPTION_KEY?: string;
  PRODUCTION_VERSION_CODE?: string;
  PRODUCTION_VERSION_NAME?: string;
  PRODUCTION_APK_URL?: string;
  PRODUCTION_APK_SHA256?: string;
  PRODUCTION_RELEASE_NOTES?: string;
  WORKER_VERSION?: string;
  LICENSE_ACTIVE_KEY_VERSION?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V1?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V1?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V2?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V2?: string;
  LICENSE_PUBLIC_KEY_SHA256_V2?: string;
  ADMIN_ENROLLMENT_SETUP_TOKEN?: string;
  ADMIN_TOTP_ENCRYPTION_KEY?: string;
  ADMIN_RECOVERY_PEPPER?: string;
  MIDTRANS_ENVIRONMENT?: string;
  MIDTRANS_SANDBOX_SERVER_KEY?: string;
  MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY?: string;
  MIDTRANS_SANDBOX_CLIENT_KEY?: string;
  MIDTRANS_PRODUCTION_SERVER_KEY?: string;
  MIDTRANS_PRODUCTION_SIGNATURE_SECRET_KEY?: string;
  MIDTRANS_PRODUCTION_CLIENT_KEY?: string;
  MIDTRANS_SIGNATURE_SECRET_KEY_PREVIOUS?: string;
  MIDTRANS_MERCHANT_ID?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM_ADDRESS?: string;
  OWNER_ALERT_EMAIL?: string;
};

const ORIGIN = "https://berkahtigaputeri.co.id";
const encoder = new TextEncoder();
const json = (data:unknown,status=200,extraHeaders?:Record<string,string>) => {
  const headers = new Headers({
    "Content-Type":"application/json; charset=utf-8",
    "Cache-Control":"no-store, max-age=0",
    "Pragma":"no-cache",
    "X-Content-Type-Options":"nosniff",
    "Referrer-Policy":"no-referrer"
  });
  for (const [key,value] of Object.entries(extraHeaders??{})) headers.set(key,value);
  return new Response(JSON.stringify({ok:true,data}),{status,headers});
};
const rawJson = (body:unknown,status=200,cache="no-store, max-age=0") => new Response(
  JSON.stringify(body),
  {status,headers:{
    "Content-Type":"application/json; charset=utf-8",
    "Cache-Control":cache,
    "X-Content-Type-Options":"nosniff",
    "Referrer-Policy":"no-referrer"
  }}
);
const error = (code:string,message:string,status:number) => new Response(
  JSON.stringify({ok:false,error:{code,message}}),
  {status,headers:{
    "Content-Type":"application/json; charset=utf-8",
    "Cache-Control":"no-store, max-age=0",
    "Pragma":"no-cache",
    "X-Content-Type-Options":"nosniff",
    "Referrer-Policy":"no-referrer"
  }}
);
function randomBytes(n:number):Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n));
}
function constantTimeEqual(a:string,b:string):boolean {
  if(a.length!==b.length) return false;
  let difference=0;
  for(let i=0;i<a.length;i++) difference|=a.charCodeAt(i)^b.charCodeAt(i);
  return difference===0;
}
async function bodyJson(request:Request):Promise<Record<string,unknown>> {
  const type=request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if(type!=="application/json") throw new Error("CONTENT_TYPE");
  const raw=await request.text();
  if(encoder.encode(raw).length>8192) throw new Error("BODY_TOO_LARGE");
  let value:unknown;
  try { value=JSON.parse(raw); } catch { throw new Error("INVALID_JSON"); }
  if(!value||typeof value!=="object"||Array.isArray(value)) throw new Error("INVALID_FORMAT");
  return value as Record<string,unknown>;
}
function exactKeys(value:unknown,keys:string[]):value is Record<string,unknown> {
  if(!value||typeof value!=="object"||Array.isArray(value)) return false;
  const actual=Object.keys(value);
  return actual.length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
}
function cors(request:Request,response:Response):Response {
  const origin=request.headers.get("Origin");
  if(origin!==ORIGIN) return response;
  const headers=new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin",ORIGIN);
  headers.set("Vary","Origin");
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
async function consumeRateLimit(
  env:Env,scope:string,email:string,hwid:string,limit=3,nowEpoch=Date.now()
):Promise<{window_started_at:string}|null> {
  const now=new Date(nowEpoch).toISOString();
  const cutoff=new Date(nowEpoch-60*60*1000).toISOString();
  const key=await sha256(scope+"\u0000"+email+"\u0000"+hwid);
  const hwidHash=await sha256(hwid);
  const count=await env.DB.prepare(
    "SELECT COUNT(*) AS count,MIN(created_at) AS window_started_at FROM audit_log " +
    "WHERE action='RATE_LIMIT_ATTEMPT' AND rate_key_hash=? AND created_at>?"
  ).bind(key,cutoff).first<{count:number;window_started_at:string|null}>();
  if((count?.count??0)>=limit) return null;
  await env.DB.prepare(
    "INSERT INTO audit_log(id,actor_type,action,rate_key_hash,subject_hwid_hash,created_at) " +
    "VALUES(?,'SYSTEM','RATE_LIMIT_ATTEMPT',?,?,?)"
  ).bind(base64Url(randomBytes(18)),key,hwidHash,now).run();
  return {window_started_at:count?.window_started_at??now};
}
function responseForError(errorValue:unknown):Response {
  const code=errorValue instanceof Error?errorValue.message:"INTERNAL_ERROR";
  const statusMap:Record<string,number>={
    CONTENT_TYPE:400,BODY_TOO_LARGE:413,INVALID_JSON:400,INVALID_FORMAT:400,
    INVALID_REQUEST:400,INVALID_EMAIL:400,INVALID_HWID:400,INVALID_TERM:400,
    EMAIL_EAI_UNSUPPORTED:400,INVALID_CONFIG:400,INVALID_SIGNATURE:401,
    UNKNOWN_KEY_VERSION:400,HWID_MISMATCH:403,HWID_UNAVAILABLE:403,
    CLOCK_TAMPERED:403,TRIAL_ALREADY_USED:403,TRIAL_DISABLED:403,
    EMAIL_NOT_VERIFIED:403,ORDER_NOT_FOUND:404,INVALID_SIGNATURE_MIDTRANS:403,
    MIDTRANS_STATUS_UNVERIFIED:503,MIDTRANS_STATUS_UNAVAILABLE:503,
    MIDTRANS_NOTIFICATION_INVALID:400,
    MIDTRANS_MERCHANT_MISMATCH:403,MIDTRANS_AMOUNT_MISMATCH:422,
    MIDTRANS_ORDER_CURRENCY_INVALID:422,MIDTRANS_ORDER_NOT_FOUND:404,
    MIDTRANS_TRANSACTION_MISMATCH:409,MIDTRANS_TRANSACTION_REUSED:409,
    UNAUTHORIZED:401,RATE_LIMITED:429,
    TOKEN_INVALID:401,TOKEN_ALREADY_USED:409,TOKEN_EXPIRED:410,
    IDEMPOTENCY_CONFLICT:409,IDEMPOTENCY_KEY_INVALID:400,
    ENROLLMENT_CLOSED:409,RECOVERY_TOKEN_INVALID:401,
    MIDTRANS_SNAP_CREATE_REJECTED:503,MIDTRANS_SNAP_RESPONSE_INVALID:503,
    MIDTRANS_SNAP_RESULT_UNKNOWN:503,MIDTRANS_CREDENTIALS_UNAVAILABLE:503,
    MIDTRANS_ENVIRONMENT_INVALID:503,SIGNING_KEY_UNAVAILABLE:503,
    PUBLIC_KEY_UNAVAILABLE:503,SIGNING_KEY_MISMATCH:503,
    PUBLIC_KEY_FINGERPRINT_MISMATCH:503,PUBLIC_KEY_FINGERPRINT_UNAVAILABLE:503,INVALID_ENCRYPTION_KEY:503,
    INVALID_VERIFICATION_PEPPER:503,VERIFICATION_UNAVAILABLE:503,
    DELIVERY_UNAVAILABLE:503,CHECKOUT_CREATION_FAILED:503
  };
  const known=new Set(Object.keys(statusMap));
  const userMessage=known.has(code)
    ? (statusMap[code]===503?"Layanan belum tersedia untuk permintaan ini.":"Data permintaan atau status tidak valid.")
    : "Terjadi kesalahan layanan.";
  return error(known.has(code)?code:"INTERNAL_ERROR",userMessage,statusMap[code]??500);
}
async function version(env:Env):Promise<Response> {
  const code=Number(env.PRODUCTION_VERSION_CODE);
  if(!Number.isSafeInteger(code)||code<1||!env.PRODUCTION_VERSION_NAME||
     !/^https:\/\/berkahtigaputeri\.co\.id\/.+\.apk$/.test(env.PRODUCTION_APK_URL??"")||
     !/^[0-9a-f]{64}$/.test(env.PRODUCTION_APK_SHA256??"")||!env.PRODUCTION_RELEASE_NOTES||
     /-qa|-debug/i.test(env.PRODUCTION_VERSION_NAME)) {
    return error("INVALID_CONFIG","Metadata versi Production belum tersedia.",503);
  }
  return rawJson({
    versionCode:code,
    versionName:env.PRODUCTION_VERSION_NAME,
    apkUrl:env.PRODUCTION_APK_URL,
    sha256:env.PRODUCTION_APK_SHA256,
    releaseNotes:env.PRODUCTION_RELEASE_NOTES
  },200,"public, max-age=300");
}
async function config(request:Request,env:Env):Promise<Response> {
  const loaded=await loadLicenseConfig(env);
  const serverTime=new Date().toISOString();
  return json({
    ...publicLicenseConfig(loaded.config,serverTime),
    config_source:loaded.source
  });
}
async function health(env:Env):Promise<Response> {
  let dbOk=false;
  try {
    await env.DB.prepare("SELECT 1 AS ok").first();
    dbOk=true;
  } catch { dbOk=false; }
  const loaded=await loadLicenseConfig(env);
  const status=dbOk&&loaded.valid?"OK":"DEGRADED";
  return json({
    status,
    server_time_utc:new Date().toISOString(),
    worker_version:env.WORKER_VERSION??"unknown",
    database:dbOk?"OK":"UNAVAILABLE",
    configuration:loaded.valid?"OK":"DEFAULT_FALLBACK"
  },dbOk?200:503);
}
async function order(request:Request,env:Env):Promise<Response> {
  const body=await bodyJson(request);
  if(Object.hasOwn(body,"amount")||Object.hasOwn(body,"amountRupiah")||
     Object.hasOwn(body,"price")||Object.hasOwn(body,"price_snapshot")) {
    return error("INVALID_FORMAT","Harga tidak boleh ditentukan oleh browser.",400);
  }
  if(!exactKeys(body,["email","hwid","term"])) {
    return error("INVALID_FORMAT","Pesanan harus memuat email, HWID, dan term saja.",400);
  }
  const email=normalizeEmail(body.email);
  if(!validHwid(body.hwid)) return error("INVALID_HWID","HWID tidak valid.",400);
  if(body.term!=="MONTHLY"&&body.term!=="ANNUAL") return error("INVALID_TERM","Pilihan masa berlaku tidak valid.",400);
  const idempotencyKey=request.headers.get("Idempotency-Key")??"";
  if(!/^[A-Za-z0-9._~-]{16,128}$/.test(idempotencyKey)) return error("INVALID_FORMAT","Idempotency-Key wajib diisi.",400);
  const created=await createPaidOrder(env,{email,hwid:body.hwid,term:body.term},idempotencyKey);
  return json(created.body,created.status);
}
async function midtransWebhook(request:Request,env:Env):Promise<Response> {
  const notification=await bodyJson(request) as unknown as MidtransNotification;
  const result=await acceptMidtransWebhook(env,notification);
  // Acknowledge only after the normalized, signature-verified event is durable in D1.
  // GET Status, state transitions, license issuance and email run in waitUntil/cron.
  return rawJson({
    ok:true,
    status:"ACCEPTED",
    duplicate:result.duplicate,
    event_key:result.event_key,
    processing_status:result.processing_status
  },200);
}
async function orderStatus(request:Request,env:Env):Promise<Response> {
  const url=new URL(request.url);
  if(url.searchParams.has("token")||url.searchParams.has("receipt_token")) {
    return error("INVALID_FORMAT","Receipt token hanya boleh dikirim melalui X-Receipt-Token.",400);
  }
  const body=await bodyJson(request);
  if(!exactKeys(body,["order_id"])||typeof body.order_id!=="string"||body.order_id.length>128) {
    return error("INVALID_FORMAT","Request status pesanan tidak valid.",400);
  }
  const token=request.headers.get("X-Receipt-Token")??"";
  if(!/^[A-Za-z0-9_-]{43}$/.test(token)) return error("ORDER_NOT_FOUND","Pesanan tidak ditemukan atau receipt token sudah tidak berlaku.",404);
  const result=await readOrderStatusByReceipt(env,body.order_id,token);
  if(!result) return error("ORDER_NOT_FOUND","Pesanan tidak ditemukan atau receipt token sudah tidak berlaku.",404);
  return json(result);
}
async function hwidTrialAlreadyUsed(env:Env,hwid:string):Promise<boolean> {
  const hash=await sha256(hwid);
  const [license,history]=await Promise.all([
    env.DB.prepare("SELECT id FROM licenses WHERE hwid=? AND plan_term='TRIAL' LIMIT 1").bind(hwid).first(),
    env.DB.prepare("SELECT id FROM audit_log WHERE subject_hwid_hash=? AND action IN ('TRIAL_ISSUED','HWID_RESET') LIMIT 1").bind(hash).first()
  ]);
  return !!license||!!history;
}
function isoAfterMinutes(now:number,minutes:number):string {
  return new Date(now+minutes*60_000).toISOString();
}
async function createVerificationAttempt(
  env:Env,email:string,hwid:string,configSnapshot:{trialDays:number;graceDays:number;verificationExpiryMinutes:number},
  replacePending:boolean,nowEpoch=Date.now()
):Promise<boolean> {
  if(!env.EMAIL_VERIFICATION_PEPPER||!env.EMAIL_OUTBOX_ENCRYPTION_KEY) throw new Error("VERIFICATION_UNAVAILABLE");
  const now=new Date(nowEpoch).toISOString();
  const customerId=base64Url(randomBytes(18));
  await env.DB.prepare(
    "INSERT INTO customers(id,store_name,email,whatsapp,hwid,created_at,updated_at) VALUES(?,?,?,?,?,?,?) " +
    "ON CONFLICT(email,hwid) DO UPDATE SET updated_at=excluded.updated_at"
  ).bind(customerId,"Pelanggan BERKAH POS",email,"",hwid,now,now).run();
  const customer=await env.DB.prepare("SELECT id FROM customers WHERE email=? AND hwid=?")
    .bind(email,hwid).first<{id:string}>();
  if(!customer) throw new Error("CUSTOMER_WRITE_FAILED");

  const prior=replacePending
    ? await env.DB.prepare("SELECT MAX(token_generation) AS generation FROM verification_tokens WHERE email=? AND hwid=?")
        .bind(email,hwid).first<{generation:number|null}>()
    : null;
  const generation=(prior?.generation??0)+1;
  const pendingId=base64Url(randomBytes(18));
  const outboxId=base64Url(randomBytes(18));
  const token=base64Url(randomBytes(32));
  const tokenHash=await sha256(token);
  const codePlaceholder=await hmacHex(env.EMAIL_VERIFICATION_PEPPER,"RETIRED-CODE-FIELD:"+pendingId);
  const idempotencyKey="TRIAL_VERIFICATION:"+pendingId+":"+generation;
  const encrypted=await encryptEnvelope(
    env.EMAIL_OUTBOX_ENCRYPTION_KEY,
    JSON.stringify({token,verifyUrl:ORIGIN+"/api/license/verify?token="+token}),
    idempotencyKey
  );
  const expires=isoAfterMinutes(nowEpoch,configSnapshot.verificationExpiryMinutes);
  const templates=JSON.stringify({template:"TRIAL_VERIFICATION"});
  const statements:Statement[]=[];
  if(replacePending) {
    statements.push(
      env.DB.prepare("UPDATE verification_tokens SET status='SUPERSEDED' WHERE email=? AND hwid=? AND status='PENDING'")
        .bind(email,hwid),
      env.DB.prepare(
        "UPDATE email_outbox SET status='FAILED',safe_error_code='VERIFICATION_SUPERSEDED'," +
        "sensitive_payload_ciphertext=NULL,sensitive_payload_nonce=NULL,lease_until=NULL,updated_at=? " +
        "WHERE event_type='TRIAL_VERIFICATION' AND status IN ('PENDING','FAILED') AND trial_verification_id IN " +
        "(SELECT id FROM verification_tokens WHERE email=? AND hwid=? AND status='SUPERSEDED')"
      ).bind(now,email,hwid)
    );
  }
  statements.push(
    env.DB.prepare(
      "INSERT INTO verification_tokens(id,customer_id,email,hwid,token_hash,code_hmac,token_generation,status,created_at," +
      "expires_at,token_expires_at,send_attempts,failed_code_attempts,delivery_state,verification_expiry_minutes_snapshot,trial_days_snapshot) " +
      "SELECT ?,?,?,?,?,?,?, 'PENDING',?,?,?,?,0,'QUEUED',?,? " +
      "WHERE NOT EXISTS(SELECT 1 FROM licenses WHERE hwid=? AND plan_term='TRIAL')"
    ).bind(pendingId,customer.id,email,hwid,tokenHash,codePlaceholder,generation,now,expires,expires,1,
      configSnapshot.verificationExpiryMinutes,configSnapshot.trialDays,hwid),
    env.DB.prepare(
      "INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,trial_verification_id,template_variables_json," +
      "recipient_email,sensitive_payload_ciphertext,sensitive_payload_nonce,encryption_key_version,status,attempt_count,created_at,updated_at) " +
      "SELECT ?,?,'TRIAL_VERIFICATION',?,? ,?,?,?,?,1,'PENDING',0,?,? FROM verification_tokens " +
      "WHERE id=? AND status='PENDING' ON CONFLICT(idempotency_key) DO NOTHING"
    ).bind(outboxId,idempotencyKey,customer.id,pendingId,templates,email,encrypted.ciphertext,encrypted.nonce,now,now,pendingId)
  );
  const result=await env.DB.batch(statements);
  const insertIndex=statements.length-2;
  return ((result[insertIndex] as {meta?:{changes?:number}})?.meta?.changes??0)===1;
}
function isValidTrialDaysSnapshot(value:unknown):value is number {
  return typeof value==="number"&&Number.isSafeInteger(value)&&value>=1&&value<=30;
}
function isValidVerificationExpirySnapshot(value:unknown):value is number {
  return typeof value==="number"&&Number.isSafeInteger(value)&&value>=5&&value<=1440;
}
async function supersedeUnverifiablePendingTrialSnapshot(
  env:Env,pendingId:string,hwid:string,reason:string
):Promise<boolean> {
  const now=new Date().toISOString();
  const auditId="TRIAL-POLICY-SNAPSHOT:"+base64Url(randomBytes(18));
  const hwidHash=await sha256(hwid);
  const decision=JSON.stringify({
    decision:"SUPERSEDED",
    reason,
    retry_requires_new_trial_request:true
  });
  const results=await env.DB.batch([
    env.DB.prepare(
      "UPDATE verification_tokens SET status='SUPERSEDED' " +
      "WHERE id=? AND status='PENDING' AND (" +
      "trial_days_snapshot IS NULL OR trial_days_snapshot NOT BETWEEN 1 AND 30 OR " +
      "verification_expiry_minutes_snapshot IS NULL OR verification_expiry_minutes_snapshot NOT BETWEEN 5 AND 1440)"
    ).bind(pendingId),
    env.DB.prepare(
      "UPDATE email_outbox SET status='FAILED',safe_error_code='TRIAL_POLICY_SNAPSHOT_UNAVAILABLE'," +
      "sensitive_payload_ciphertext=NULL,sensitive_payload_nonce=NULL,lease_until=NULL,updated_at=? " +
      "WHERE event_type='TRIAL_VERIFICATION' AND trial_verification_id=? AND status IN ('PENDING','FAILED') " +
      "AND EXISTS(SELECT 1 FROM verification_tokens WHERE id=? AND status='SUPERSEDED')"
    ).bind(now,pendingId,pendingId),
    env.DB.prepare(
      "INSERT INTO audit_log(id,actor_type,actor_id,action,target_type,target_id,new_value_json,subject_hwid_hash,created_at) " +
      "SELECT ?,'SYSTEM','SYSTEM','TRIAL_POLICY_SNAPSHOT_REJECTED','VERIFICATION',?,?,?,? " +
      "WHERE EXISTS(SELECT 1 FROM verification_tokens WHERE id=? AND status='SUPERSEDED') " +
      "AND NOT EXISTS(SELECT 1 FROM audit_log WHERE action='TRIAL_POLICY_SNAPSHOT_REJECTED' " +
      "AND target_type='VERIFICATION' AND target_id=?)"
    ).bind(auditId,pendingId,decision,hwidHash,now,pendingId,pendingId)
  ]) as Array<{meta?:{changes?:number}}>;
  return (results[0]?.meta?.changes??0)===1;
}
async function trialRequest(request:Request,env:Env):Promise<Response> {
  const body=await bodyJson(request);
  if(!exactKeys(body,["email","hwid"])) return error("INVALID_FORMAT","Data permintaan tidak valid.",400);
  const email=normalizeEmail(body.email);
  if(!validHwid(body.hwid)) return error("INVALID_HWID","HWID tidak valid.",400);
  const loaded=await loadLicenseConfig(env,Date.now(),true);
  if(!loaded.valid) return error("INVALID_CONFIG","Konfigurasi lisensi tidak valid.",400);
  if(!loaded.config.trial_enabled) return error("TRIAL_DISABLED","Permintaan trial baru sedang dinonaktifkan.",403);
  if(await hwidTrialAlreadyUsed(env,body.hwid)) return error("TRIAL_ALREADY_USED","Trial untuk perangkat ini sudah pernah digunakan.",403);
  const rate=await consumeRateLimit(env,"TRIAL_VERIFICATION",email,body.hwid,3);
  if(!rate) return error("RATE_LIMITED","Batas pengiriman verifikasi tercapai. Coba lagi nanti.",429);
  const created=await createVerificationAttempt(env,email,body.hwid,{
    trialDays:loaded.config.trial_days,
    graceDays:loaded.config.grace_days,
    verificationExpiryMinutes:loaded.config.verification_expiry_minutes
  },true);
  if(!created) return error("TRIAL_ALREADY_USED","Trial untuk perangkat ini sudah pernah digunakan.",403);
  return json({status:"PENDING_VERIFICATION",message:"Permintaan diterima. Periksa email untuk mengonfirmasi trial."},202);
}
async function verifyGet(request:Request):Promise<Response> {
  const token=new URL(request.url).searchParams.get("token");
  if(!token||!/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return new Response("Tautan verifikasi tidak valid.",{
      status:400,headers:{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer"}
    });
  }
  const nonce=base64Url(randomBytes(18));
  const safeToken=token.replace(/[^A-Za-z0-9_-]/g,"");
  const html="<!doctype html><html lang=\"id\"><meta charset=\"utf-8\"><meta name=\"referrer\" content=\"no-referrer\">" +
    "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Verifikasi BERKAH POS</title>" +
    "<h1>Konfirmasi email</h1><p>Konfirmasi untuk menerbitkan lisensi trial. Membuka tautan ini saja tidak menerbitkan lisensi.</p>" +
    "<button id=\"confirm\" type=\"button\">Konfirmasi email</button><p id=\"result\" role=\"status\"></p>" +
    "<script nonce=\""+nonce+"\">document.getElementById('confirm').addEventListener('click',async()=>{" +
    "const r=document.getElementById('result');r.textContent='Memproses konfirmasi…';" +
    "try{const response=await fetch('/api/license/verify/confirm',{method:'POST',headers:{'Content-Type':'application/json'}," +
    "body:JSON.stringify({token:'"+safeToken+"'})});const body=await response.json();" +
    "r.textContent=response.ok?'Email terverifikasi. Lisensi dikirim melalui email.':(body.error?.message||'Konfirmasi gagal.');" +
    "}catch{r.textContent='Konfirmasi tidak dapat diproses. Coba kembali.';}});</script></html>";
  return new Response(html,{headers:{
    "Content-Type":"text/html; charset=utf-8",
    "Cache-Control":"no-store",
    "Referrer-Policy":"no-referrer",
    "Content-Security-Policy":"default-src 'none'; script-src 'nonce-"+nonce+"'; connect-src 'self'; style-src 'none'; base-uri 'none'; frame-ancestors 'none'"
  }});
}
async function verifyConfirm(request:Request,env:Env):Promise<Response> {
  const body=await bodyJson(request);
  if(!exactKeys(body,["token"])||typeof body.token!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(body.token)) {
    return error("INVALID_FORMAT","Token verifikasi tidak valid.",400);
  }
  if(!env.EMAIL_VERIFICATION_PEPPER||!env.EMAIL_OUTBOX_ENCRYPTION_KEY) {
    return error("VERIFICATION_UNAVAILABLE","Verifikasi email belum dikonfigurasi.",503);
  }
  const tokenHash=await sha256(body.token);
  const now=new Date().toISOString();
  const row=await env.DB.prepare("SELECT * FROM verification_tokens WHERE token_hash=?")
    .bind(tokenHash).first<Record<string,unknown>>();
  if(!row) return error("TOKEN_INVALID","Token verifikasi tidak valid.",401);
  if(row.status==="CONSUMED") return error("TOKEN_ALREADY_USED","Token verifikasi sudah digunakan.",409);
  if(row.status!=="PENDING") return error("TOKEN_INVALID","Token verifikasi tidak berlaku.",401);
  if(typeof row.expires_at!=="string"||row.expires_at<=now||
     typeof row.token_expires_at!=="string"||row.token_expires_at<=now) {
    return error("TOKEN_EXPIRED","Token verifikasi sudah kedaluwarsa.",410);
  }
  const trialDaysSnapshot=row.trial_days_snapshot;
  const verificationExpirySnapshot=row.verification_expiry_minutes_snapshot;
  if(!isValidTrialDaysSnapshot(trialDaysSnapshot)||
     !isValidVerificationExpirySnapshot(verificationExpirySnapshot)) {
    const missing=trialDaysSnapshot===null||trialDaysSnapshot===undefined;
    const superseded=await supersedeUnverifiablePendingTrialSnapshot(
      env,String(row.id),String(row.hwid),
      missing?"MISSING_TRIAL_DAYS_SNAPSHOT":"INVALID_REQUEST_TIME_POLICY_SNAPSHOT"
    );
    if(!superseded) return error("TOKEN_ALREADY_USED","Token verifikasi sudah digunakan atau tidak lagi pending.",409);
    return error(
      missing?"TRIAL_POLICY_SNAPSHOT_MISSING":"TRIAL_POLICY_SNAPSHOT_INVALID",
      "Permintaan verifikasi ini tidak memiliki snapshot kebijakan yang valid saat diajukan dan tidak dapat diterbitkan otomatis. Ajukan permintaan Trial baru jika Trial tersedia.",
      409
    );
  }
  const loaded=await loadLicenseConfig(env,Date.now(),true);
  if(!loaded.valid) return error("INVALID_CONFIG","Konfigurasi lisensi tidak valid.",400);
  const email=String(row.email),hwid=String(row.hwid);
  if(await hwidTrialAlreadyUsed(env,hwid)) return error("TRIAL_ALREADY_USED","Trial untuk perangkat ini sudah pernah digunakan.",403);
  const issued=new Date().toISOString().slice(0,10);
  const keyVersion=activeLicenseKeyVersion(env);
  const trialDays=trialDaysSnapshot;
  const verificationExpiryMinutes=verificationExpirySnapshot;
  const exp=addUtcDays(issued,trialDays);
  const signed=await signLicense(env,{
    v:keyVersion,email,hwid,plan:"TRIAL",modules:["COMPLETE"],issued,exp
  });
  const created=await persistTrialIssuance(env,{
    id:String(row.id),customer_id:String(row.customer_id),email,hwid
  },signed,{
    licenseId:base64Url(randomBytes(18)),
    outboxId:base64Url(randomBytes(18)),
    reminderId:base64Url(randomBytes(18))
  },issued,{
    trialDays,
    graceDays:loaded.config.grace_days,
    verificationExpiryMinutes
  },new Date().toISOString());
  if(!created) return error("TOKEN_ALREADY_USED","Token verifikasi sudah digunakan atau trial telah dipakai.",409);
  return json({
    license_token:signed.file,
    plan:"TRIAL",
    exp,
    aktif_sampai:addUtcDays(exp,-1),
    server_time_utc:new Date().toISOString()
  });
}
async function verificationResend(request:Request,env:Env):Promise<Response> {
  const body=await bodyJson(request);
  if(!exactKeys(body,["email","hwid"])) return error("INVALID_FORMAT","Permintaan tidak valid.",400);
  const email=normalizeEmail(body.email);
  if(!validHwid(body.hwid)) return error("INVALID_HWID","Permintaan tidak valid.",400);
  const accepted=()=>json({status:"ACCEPTED",message:"Jika ada permintaan verifikasi aktif, email konfirmasi akan dikirim ulang."},202);
  const rate=await consumeRateLimit(env,"VERIFICATION_RESEND",email,body.hwid,3);
  if(!rate) return accepted();
  const loaded=await loadLicenseConfig(env,Date.now(),true);
  if(!loaded.valid) return error("INVALID_CONFIG","Konfigurasi lisensi tidak valid.",400);
  const pending=await env.DB.prepare(
    "SELECT id,trial_days_snapshot,verification_expiry_minutes_snapshot FROM verification_tokens " +
    "WHERE email=? AND hwid=? AND status='PENDING' AND expires_at>? AND token_expires_at>? " +
    "ORDER BY created_at DESC LIMIT 1"
  ).bind(email,body.hwid,new Date().toISOString(),new Date().toISOString())
    .first<{id:string;trial_days_snapshot:number|null;verification_expiry_minutes_snapshot:number|null}>();
  if(!pending) return accepted();
  if(!isValidTrialDaysSnapshot(pending.trial_days_snapshot)||
     !isValidVerificationExpirySnapshot(pending.verification_expiry_minutes_snapshot)) {
    await supersedeUnverifiablePendingTrialSnapshot(
      env,pending.id,body.hwid,
      pending.trial_days_snapshot===null?"MISSING_TRIAL_DAYS_SNAPSHOT":"INVALID_REQUEST_TIME_POLICY_SNAPSHOT"
    );
    return accepted();
  }
  // A resend is delivery of an accepted offer, not a new policy acceptance.
  const created=await createVerificationAttempt(env,email,body.hwid,{
    trialDays:pending.trial_days_snapshot,
    graceDays:loaded.config.grace_days,
    verificationExpiryMinutes:pending.verification_expiry_minutes_snapshot
  },true);
  return created?accepted():accepted();
}
async function check(request:Request,env:Env):Promise<Response> {
  const body=await bodyJson(request);
  if(!exactKeys(body,["email","hwid"])) return error("INVALID_FORMAT","Permintaan pemeriksaan tidak valid.",400);
  const email=normalizeEmail(body.email);
  if(!validHwid(body.hwid)) return error("INVALID_HWID","HWID tidak valid.",400);
  const loaded=await loadLicenseConfig(env);
  const today=new Date().toISOString().slice(0,10);
  const customer=await env.DB.prepare("SELECT id FROM customers WHERE email=? AND hwid=?")
    .bind(email,body.hwid).first<{id:string}>();
  if(customer) {
    const license=await env.DB.prepare(
      "SELECT id,exp,issued,plan_term,status,key_version FROM licenses WHERE customer_id=? AND hwid=? " +
      "ORDER BY exp DESC LIMIT 1"
    ).bind(customer.id,body.hwid).first<Record<string,unknown>>();
    if(license) {
      if(typeof license.issued==="string"&&today<addUtcDays(license.issued,-1)) {
        return json({status:"CLOCK_TAMPERED",writes_locked:true,server_time_utc:new Date().toISOString()});
      }
      const status=entitlementStatus(String(license.exp),today,loaded.config.grace_days);
      const licenseState=status==="ACTIVE"
        ? (license.plan_term==="TRIAL"?"TRIAL_ACTIVE":"ACTIVE")
        : status;
      return json({
        status:licenseState,
        plan:license.plan_term,
        exp:license.exp,
        aktif_sampai:addUtcDays(String(license.exp),-1),
        server_time_utc:new Date().toISOString(),
        writes_locked:licenseState!=="ACTIVE"&&licenseState!=="TRIAL_ACTIVE",
        key_version:license.key_version
      });
    }
  }
  if(await hwidTrialAlreadyUsed(env,body.hwid)) return json({status:"TRIAL_ALREADY_USED"});
  if(customer) {
    const pending=await env.DB.prepare(
      "SELECT id FROM verification_tokens WHERE customer_id=? AND status='PENDING' AND expires_at>? AND token_expires_at>? " +
      "ORDER BY created_at DESC LIMIT 1"
    ).bind(customer.id,new Date().toISOString(),new Date().toISOString()).first();
    if(pending) return json({status:"PENDING_VERIFICATION"});
  }
  return json({status:"NOT_FOUND"});
}
async function resend(request:Request,env:Env):Promise<Response> {
  const body=await bodyJson(request);
  if(!exactKeys(body,["email","hwid"])) return error("INVALID_FORMAT","Permintaan tidak valid.",400);
  const email=normalizeEmail(body.email);
  if(!validHwid(body.hwid)) return error("INVALID_HWID","Permintaan tidak valid.",400);
  const accepted=()=>json({status:"ACCEPTED",message:"Jika lisensi tersedia, email akan dikirim ulang."},202);
  if(!env.EMAIL_OUTBOX_ENCRYPTION_KEY) return error("DELIVERY_UNAVAILABLE","Pengiriman email belum dikonfigurasi.",503);
  const rate=await consumeRateLimit(env,"LICENSE_RESEND",email,body.hwid,3);
  if(!rate) return accepted();
  const today=new Date().toISOString().slice(0,10),now=new Date().toISOString();
  const license=await env.DB.prepare(
    "SELECT c.id AS customer_id,l.id AS license_id,l.license_file,l.plan_term,l.term_days_snapshot,l.exp,l.issued,l.key_version,o.price_snapshot " +
    "FROM customers c JOIN licenses l ON l.customer_id=c.id WHERE c.email=? AND l.hwid=? " +
    "AND l.status='ACTIVE' AND l.exp>? ORDER BY l.exp DESC LIMIT 1"
  ).bind(email,body.hwid,today).first<Record<string,unknown>>();
  if(license&&typeof license.license_file==="string") {
    const key="LICENSE_RESEND:"+String(license.license_id)+":"+rate.window_started_at;
    const envelope=await encryptEnvelope(
      env.EMAIL_OUTBOX_ENCRYPTION_KEY,
      JSON.stringify({license:license.license_file,term:license.plan_term,termDays:license.term_days_snapshot??undefined,amountRupiah:license.price_snapshot??undefined,exp:license.exp,aktifSampai:addUtcDays(String(license.exp),-1)}),
      key
    );
    await env.DB.prepare(
      "INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,trial_verification_id,template_variables_json,"+
      "license_id,order_id,recipient_email,sensitive_payload_ciphertext,sensitive_payload_nonce,encryption_key_version,status,attempt_count,created_at,updated_at) "+
      "VALUES(?,?,'LICENSE_RESEND',?,NULL,?,?,NULL,?,?,?,?,1,'PENDING',0,?,?) ON CONFLICT(idempotency_key) DO NOTHING"
    ).bind(base64Url(randomBytes(18)),key,license.customer_id,
      JSON.stringify({template:"LICENSE_RESEND",licenseId:license.license_id}),
      license.license_id,email,envelope.ciphertext,envelope.nonce,now,now).run();
  }
  return accepted();
}
async function route(request:Request,env:Env):Promise<Response> {
  const url=new URL(request.url),path=url.pathname,method=request.method;
  if(method==="OPTIONS") {
    if(request.headers.get("Origin")!==ORIGIN) return error("INVALID_FORMAT","Origin tidak diizinkan.",403);
    return new Response(null,{status:204,headers:{
      "Access-Control-Allow-Origin":ORIGIN,
      "Access-Control-Allow-Methods":"GET,POST,PUT,OPTIONS",
      "Access-Control-Allow-Headers":"Content-Type,Idempotency-Key,X-Receipt-Token,X-CSRF-Token",
      "Access-Control-Max-Age":"600","Vary":"Origin","Cache-Control":"no-store"
    }});
  }
  const origin=request.headers.get("Origin");
  if(origin&&origin!==ORIGIN) return error("INVALID_FORMAT","Origin tidak diizinkan.",403);
  let response:Response;
  try {
    if(method==="GET"&&(path==="/api/version"||path==="/version.json")) response=await version(env);
    else if(method==="GET"&&path==="/api/config") response=await config(request,env);
    else if(method==="GET"&&path==="/api/health") response=await health(env);
    else if(method==="POST"&&path==="/api/order") response=await order(request,env);
    else if(method==="POST"&&path==="/api/midtrans-webhook") response=await midtransWebhook(request,env);
    else if(method==="POST"&&path==="/api/order/status") response=await orderStatus(request,env);
    else if(method==="POST"&&path==="/api/license/trial-request") response=await trialRequest(request,env);
    else if(method==="GET"&&path==="/api/license/verify") response=await verifyGet(request);
    else if(method==="POST"&&path==="/api/license/verify/confirm") response=await verifyConfirm(request,env);
    else if(method==="POST"&&path==="/api/license/verification/resend") response=await verificationResend(request,env);
    else if(method==="POST"&&path==="/api/license/check") response=await check(request,env);
    else if(method==="POST"&&path==="/api/license/resend") response=await resend(request,env);
    else if(method==="POST"&&path==="/api/license/clock-recovery/redeem") response=await redeemClockRecovery(request,env);
    else {
      if (knownRoutePath(path) && !knownRoute(path,method)) {
        response=error("INVALID_FORMAT","Method tidak diizinkan untuk route ini.",405);
      } else {
        const adminResponse=await handleAdminRoute(request,env,path,method);
        if(adminResponse) response=adminResponse;
        else if(knownRoute(path,method)) response=error("INTERNAL_ERROR","Route Worker belum terhubung.",500);
        else response=error("INVALID_FORMAT","Endpoint tidak ditemukan.",404);
      }
    }
  } catch(caught) {
    response=responseForError(caught);
  }
  return cors(request,response);
}
export const WORKER_ROUTE_MANIFEST = [
  "GET /api/config",
  "GET /api/health",
  "POST /api/order",
  "POST /api/midtrans-webhook",
  "POST /api/license/trial-request",
  "GET /api/license/verify",
  "POST /api/license/verify/confirm",
  "POST /api/license/verification/resend",
  "POST /api/license/check",
  "POST /api/license/resend",
  "POST /api/order/status",
  "GET /api/version",
  "POST /api/admin/enroll/start",
  "POST /api/admin/enroll/confirm",
  "POST /api/admin/login",
  "POST /api/admin/recovery/request",
  "POST /api/admin/recovery/start",
  "POST /api/admin/recovery/confirm",
  "POST /api/admin/logout",
  "GET /api/admin/licenses",
  "POST /api/admin/resend",
  "POST /api/admin/hwid-reset",
  "POST /api/admin/clock-recovery",
  "POST /api/license/clock-recovery/redeem",
  "GET /api/admin/audit",
  "GET /api/admin/monitoring",
  "GET /api/admin/config",
  "PUT /api/admin/config",
  "GET /api/admin/policies",
  "GET /api/admin/policies/history",
  "POST /api/admin/policies/validate",
  "POST /api/admin/policies/preview",
  "POST /api/admin/policies/apply",
  "POST /api/admin/policies/schedule",
  "POST /api/admin/policies/schedule/cancel",
  "GET /api/admin/policies/feature-flags"
] as const;
const WORKER_ROUTE_KEYS = new Set<string>(WORKER_ROUTE_MANIFEST);
const WORKER_ROUTE_PATHS = new Set<string>(WORKER_ROUTE_MANIFEST.map(route => route.slice(route.indexOf(" ") + 1)));
function knownRoute(path:string,method:string):boolean {
  if (path === "/version.json") return method === "GET";
  return WORKER_ROUTE_KEYS.has(method + " " + path);
}
function knownRoutePath(path:string):boolean {
  return path === "/version.json" || WORKER_ROUTE_PATHS.has(path);
}
export default {
  async fetch(request:Request,env:Env,ctx?:{waitUntil(promise:Promise<unknown>):void}) {
    const response=await route(request,env);
    const pathname=new URL(request.url).pathname;
    if(ctx?.waitUntil) {
      if(request.method==="POST"&&[
        "/api/order","/api/midtrans-webhook","/api/license/trial-request",
        "/api/license/verify/confirm","/api/license/verification/resend",
        "/api/license/resend","/api/admin/config","/api/admin/hwid-reset",
        "/api/admin/clock-recovery","/api/admin/resend","/api/admin/recovery/confirm","/api/admin/policies/apply",
        "/api/admin/policies/schedule","/api/admin/policies/schedule/cancel"
      ].includes(pathname)) {
        if(pathname==="/api/midtrans-webhook") {
          ctx.waitUntil((async()=>{
            await dispatchPendingMidtransEvents(env);
            await dispatchPendingOutbox(env);
            await dispatchPendingAdminAlerts(env);
          })().catch(()=>undefined));
        } else {
          ctx.waitUntil(dispatchPendingOutbox(env).catch(()=>undefined));
          ctx.waitUntil(dispatchPendingAdminAlerts(env).catch(()=>undefined));
        }
      }
    }
    return response;
  },
  scheduled(controller:{cron?:string;scheduledTime?:number},env:Env,ctx:{waitUntil(promise:Promise<unknown>):void}) {
    ctx.waitUntil((async()=>{
      const now = new Date().toISOString();
      if (controller?.cron === "* * * * *") {
        await activateDuePolicyRevisions(env, now);
        await dispatchPendingAdminAlerts(env).catch(()=>undefined);
        return;
      }
      if (controller?.cron && controller.cron !== "0 1 * * *") return;
      await activateDuePolicyRevisions(env, now);
      try {
        await purgeExpiredVerificationPayloads({DB:env.DB}, now);
        await dispatchPendingMidtransEvents(env);
        await enqueueDueLicenseReminders(env, Date.parse(now));
        await dispatchPendingOutbox(env);
        await env.DB.prepare(
          "INSERT INTO audit_log(id,actor_type,action,target_type,target_id,new_value_json,created_at) " +
          "VALUES(?,'SYSTEM','CRON_DAILY_SUCCESS','CRON','DAILY',?,?)"
        ).bind("CRON-DAILY:" + now.slice(0,10),
          JSON.stringify({ completed_at_utc: now }), now).run();
      } catch (caught) {
        const safeCode = caught instanceof Error && /^[A-Z0-9_]{3,80}$/.test(caught.message)
          ? caught.message : "CRON_DAILY_FAILED";
        await env.DB.prepare(
          "INSERT OR IGNORE INTO audit_log(id,actor_type,action,target_type,target_id,new_value_json,alert_payload_json,alert_status,created_at) " +
          "VALUES(?,'SYSTEM','CRON_DAILY_FAILED','CRON','DAILY',?,?,'PENDING',?)"
        ).bind("CRON-DAILY-FAILED:" + now.slice(0,10),
          JSON.stringify({ error_code: safeCode }),
          JSON.stringify({ action: "CRON_DAILY_FAILED", error_code: safeCode, occurred_at_utc: now }), now).run();
      }
      await dispatchPendingOutbox(env).catch(()=>undefined);
      await dispatchPendingAdminAlerts(env).catch(()=>undefined);
    })().catch(()=>undefined));
  }
};
export { route };
