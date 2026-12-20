import { addUtcDays, entitlementStatus } from "./dates.ts";
import { base64ToBytes, base64Url, encryptEnvelope, hmacHex, sha256, signLicense } from "./crypto.ts";
import { persistTrialIssuance } from "./trial-issuance.ts";
import { purgeExpiredVerificationPayloads } from "./outbox.ts";
import { createPaidOrder, readOrderStatus, processMidtransNotification } from "./payments.ts";
import { dispatchPendingOutbox } from "./outbox-dispatch.ts";
import type { MidtransNotification } from "./midtrans.ts";

interface Statement { bind(...values: unknown[]): Statement; first<T=Record<string,unknown>>(): Promise<T|null>; all<T=Record<string,unknown>>(): Promise<{results:T[]}>; run(): Promise<{meta?:{changes?:number}}>; }
interface Database { prepare(sql:string):Statement; batch<T=unknown>(statements:Statement[]):Promise<T[]>; }
interface Env {
 DB:Database;
 LICENSE_PUBLIC_KEY_SPKI_BASE64:string;
 LICENSE_PRIVATE_KEY_PKCS8_BASE64?:string;
 EMAIL_VERIFICATION_PEPPER?:string;
 EMAIL_OUTBOX_ENCRYPTION_KEY?:string;
 PRODUCTION_VERSION_CODE?:string;
 PRODUCTION_VERSION_NAME?:string;
 PRODUCTION_APK_URL?:string;
 PRODUCTION_APK_SHA256?:string;
 PRODUCTION_RELEASE_NOTES?:string;
 MIDTRANS_ENVIRONMENT?:string;
 MIDTRANS_SANDBOX_SERVER_KEY?:string;
 MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY?:string;
 MIDTRANS_SANDBOX_CLIENT_KEY?:string;
 MIDTRANS_PRODUCTION_SERVER_KEY?:string;
 MIDTRANS_PRODUCTION_SIGNATURE_SECRET_KEY?:string;
 MIDTRANS_PRODUCTION_CLIENT_KEY?:string;
 MIDTRANS_MERCHANT_ID?:string;
 RESEND_API_KEY?:string;
 RESEND_FROM_ADDRESS?:string;
}
const ORIGIN="https://berkahtigaputeri.co.id";
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store, max-age=0","Pragma":"no-cache","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});
const error=(code:string,message:string,status:number)=>json({error:code,message},status);
const validHwid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v);
function normalizeEmail(value:unknown):string {
 if(typeof value!=="string") throw new Error("INVALID_EMAIL");
 const email=value.normalize("NFC").trim();
 if(email.length>254||/[\s\u0000-\u001f\u007f]/u.test(email)||email.split("@").length!==2) throw new Error("INVALID_EMAIL");
 const [local,domain]=email.split("@");
 if(!local||!domain||local.length>64||!domain.includes(".")||/[\\/:?#@]/.test(domain)) throw new Error("INVALID_EMAIL");
 if(/[^\x00-\x7f]/.test(local)) throw new Error("EMAIL_EAI_UNSUPPORTED");
 if(!/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local)||local.startsWith(".")||local.endsWith(".")||local.includes("..")) throw new Error("INVALID_EMAIL");
 let ascii:string;
 try { ascii=new URL("https://"+domain).hostname.toLowerCase(); } catch { throw new Error("INVALID_EMAIL"); }
 if(!ascii||ascii.length>253||ascii.split(".").some(x=>!x||x.length>63||x.startsWith("-")||x.endsWith("-"))) throw new Error("INVALID_EMAIL");
 return local+"@"+ascii;
}
async function bodyJson(request:Request) {
 const type=request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
 if(type!=="application/json") throw new Error("CONTENT_TYPE");
 const raw=await request.text();
 if(new TextEncoder().encode(raw).length>8192) throw new Error("BODY_TOO_LARGE");
 let value:unknown;
 try { value=JSON.parse(raw); } catch { throw new Error("INVALID_JSON"); }
 if(!value||typeof value!=="object"||Array.isArray(value)) throw new Error("INVALID_REQUEST");
 return value as Record<string,unknown>;
}
async function bodyForm(request:Request) {
 const type=request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
 if(type!=="application/x-www-form-urlencoded") throw new Error("CONTENT_TYPE");
 const raw=await request.text();
 if(new TextEncoder().encode(raw).length>8192) throw new Error("BODY_TOO_LARGE");
 const params=new URLSearchParams(raw),keys=[...params.keys()];
 if(keys.length!==2||new Set(keys).size!==2||!keys.includes("token")||!keys.includes("csrfNonce")) throw new Error("INVALID_REQUEST");
 return {token:params.get("token"),csrfNonce:params.get("csrfNonce")};
}
function exactKeys(value:unknown,keys:string[]):value is Record<string,unknown> {
 if(!value||typeof value!=="object"||Array.isArray(value)) return false;
 const actual=Object.keys(value);
 return actual.length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
}
function constantTimeEqual(a:string,b:string):boolean {
 if(a.length!==b.length) return false;
 let difference=0;
 for(let i=0;i<a.length;i++) difference|=a.charCodeAt(i)^b.charCodeAt(i);
 return difference===0;
}
async function consumeRateLimit(env:Env,scope:string,email:string,hwid:string,limit=3,nowEpoch=Date.now()) {
 const now=new Date(nowEpoch).toISOString();
 const cutoff=new Date(nowEpoch-3600000).toISOString();
 const cleanupBefore=new Date(nowEpoch-86400000).toISOString();
 const key=await sha256(scope+String.fromCharCode(0)+email+String.fromCharCode(0)+hwid);
 await env.DB.prepare("DELETE FROM request_rate_limit_events WHERE requested_at < ?").bind(cleanupBefore).run();
 const accepted=await env.DB.prepare(
  "INSERT INTO request_rate_limit_events(id,rate_key,requested_at) SELECT ?,?,? WHERE (SELECT COUNT(*) FROM request_rate_limit_events WHERE rate_key=? AND requested_at>?) < ? RETURNING id"
 ).bind(base64Url(randomBytes(18)),key,now,key,cutoff,limit).first<{id:string}>();
 if(!accepted) return null;
 const window=await env.DB.prepare(
  "SELECT MIN(requested_at) AS window_started_at FROM request_rate_limit_events WHERE rate_key=? AND requested_at>?"
 ).bind(key,cutoff).first<{window_started_at:string}>();
 return {window_started_at:window?.window_started_at??now};
}
function cors(request:Request,response:Response) {
 const origin=request.headers.get("Origin");
 if(origin===ORIGIN) {
  const h=new Headers(response.headers);h.set("Access-Control-Allow-Origin",ORIGIN);h.set("Vary","Origin");
  return new Response(response.body,{status:response.status,headers:h});
 }
 return response;
}
function randomBytes(n:number){return crypto.getRandomValues(new Uint8Array(n));}
function code8(){const limit=Math.floor(0x100000000/100000000)*100000000;let n=0;do{n=new DataView(randomBytes(4).buffer).getUint32(0);}while(n>=limit);return String(n%100000000).padStart(8,"0");}
async function version(env:Env) {
 const code=Number(env.PRODUCTION_VERSION_CODE);
 if(!Number.isSafeInteger(code)||code<1||!env.PRODUCTION_VERSION_NAME||!/^https:\/\/berkahtigaputeri\.co\.id\/.+\.apk$/.test(env.PRODUCTION_APK_URL??"")||! /^[0-9a-f]{64}$/.test(env.PRODUCTION_APK_SHA256??"")||!env.PRODUCTION_RELEASE_NOTES) return error("VERSION_UNAVAILABLE","Metadata Production belum tersedia.",503);
 if(/-qa|-debug/i.test(env.PRODUCTION_VERSION_NAME)) return error("VERSION_UNAVAILABLE","Metadata Production tidak valid.",503);
 return json({versionCode:code,versionName:env.PRODUCTION_VERSION_NAME,apkUrl:env.PRODUCTION_APK_URL,sha256:env.PRODUCTION_APK_SHA256,releaseNotes:env.PRODUCTION_RELEASE_NOTES});
}
async function order(request:Request,env:Env) {
 const b=await bodyJson(request);
 if(Object.hasOwn(b,"amount")||Object.hasOwn(b,"amountRupiah")) return error("CLIENT_PRICE_REJECTED","Harga dihitung oleh server.",400);
 if(!exactKeys(b,["storeName","email","whatsapp","hwid","term"])) return error("INVALID_REQUEST","Data pesanan tidak valid.",400);
 const email=normalizeEmail(b.email);
 const hwid=b.hwid;
 if(!validHwid(hwid)||typeof b.storeName!=="string"||!b.storeName.trim()||b.storeName.length>120||
    typeof b.whatsapp!=="string"||!/^\+[1-9][0-9]{7,14}$/.test(b.whatsapp)) {
  return error("INVALID_REQUEST","Data pesanan tidak valid.",400);
 }
 if(b.term!=="MONTHLY"&&b.term!=="ANNUAL") return error("INVALID_TERM","Pilihan masa berlaku tidak valid.",400);
 const result=await createPaidOrder(env,{
  storeName:b.storeName.trim(),
  email,
  whatsapp:b.whatsapp,
  hwid,
  term:b.term
 },request.headers.get("Idempotency-Key")??"");
 return json(result.body,result.status);
}
async function midtransWebhook(request:Request,env:Env) {
 const notification=await bodyJson(request) as unknown as MidtransNotification;
 const result=await processMidtransNotification(env,notification);
 return json({status:result.status,duplicate:result.duplicate??false});
}
async function orderStatus(request:Request,env:Env) {
 const result=await readOrderStatus(env,request.headers.get("Authorization"));
 if(!result) return error("ORDER_NOT_FOUND","Pesanan tidak ditemukan atau akses sudah kedaluwarsa.",404);
 return json(result);
}
async function trialRequest(request:Request,env:Env) {
 const b=await bodyJson(request);
 if(!exactKeys(b,["email","hwid"])) return error("INVALID_REQUEST","Data permintaan tidak valid.",400);
 const email=normalizeEmail(b.email),hwid=b.hwid;
 if(!validHwid(hwid)) return error("INVALID_HWID","HWID tidak valid.",400);
 if(!env.EMAIL_VERIFICATION_PEPPER||!env.EMAIL_OUTBOX_ENCRYPTION_KEY) return error("VERIFICATION_UNAVAILABLE","Verifikasi email belum dikonfigurasi.",503);
 if(await env.DB.prepare("SELECT hwid FROM hwid_claims WHERE hwid=?").bind(hwid).first()) return error("TRIAL_ALREADY_USED","Trial untuk perangkat ini sudah pernah digunakan.",409);
 const rate=await consumeRateLimit(env,"TRIAL_VERIFICATION",email,hwid,3);
 if(!rate) return error("RATE_LIMITED","Batas pengiriman verifikasi tercapai. Coba lagi nanti.",429);
 const pendingId=base64Url(randomBytes(18)),outboxId=base64Url(randomBytes(18));
 const now=Date.now(),iso=new Date(now).toISOString();
 const token=base64Url(randomBytes(32)),code=code8();
 const tokenHash=await sha256(token),codeHash=await hmacHex(env.EMAIL_VERIFICATION_PEPPER,code);
 const key="TRIAL_VERIFICATION:"+pendingId+":1";
 const csrfNonce=await hmacHex(env.EMAIL_VERIFICATION_PEPPER,"csrf:"+token);
 const payload=JSON.stringify({token,code,csrfNonce,verifyUrl:ORIGIN+"/api/license/verify?token="+token+"&csrf="+csrfNonce});
 const encrypted=await encryptEnvelope(env.EMAIL_OUTBOX_ENCRYPTION_KEY,payload,key);
 const templateVariables=JSON.stringify({template:"TRIAL_VERIFICATION",pendingVerificationId:pendingId});
 const results=await env.DB.batch([
  env.DB.prepare("INSERT INTO customers(id,store_name,email,whatsapp,hwid,created_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(email,hwid) DO NOTHING").bind(base64Url(randomBytes(18)),"",email,"",hwid,iso,iso),
  env.DB.prepare("INSERT INTO trial_verifications(id,customer_id,email,hwid,token_hash,code_hmac,token_generation,status,created_at,expires_at,token_expires_at,send_attempts,failed_code_attempts,delivery_state) SELECT ?,id,?,?,?,?,1,'PENDING',?,?,?,1,0,'QUEUED' FROM customers WHERE email=? AND hwid=? AND NOT EXISTS(SELECT 1 FROM hwid_claims WHERE hwid=?)").bind(pendingId,email,hwid,tokenHash,codeHash,iso,new Date(now+86400000).toISOString(),new Date(now+1800000).toISOString(),email,hwid,hwid),
  env.DB.prepare("UPDATE trial_verifications SET status='SUPERSEDED' WHERE email=? AND hwid=? AND status='PENDING' AND id<>? AND EXISTS(SELECT 1 FROM trial_verifications WHERE id=? AND status='PENDING')").bind(email,hwid,pendingId,pendingId),
  env.DB.prepare("UPDATE email_outbox SET status='FAILED',safe_error_code='VERIFICATION_SUPERSEDED',sensitive_payload_ciphertext=NULL,sensitive_payload_nonce=NULL,lease_until=NULL,updated_at=? WHERE event_type='TRIAL_VERIFICATION' AND status IN ('PENDING','FAILED') AND trial_verification_id IN (SELECT id FROM trial_verifications WHERE email=? AND hwid=? AND status='SUPERSEDED')").bind(iso,email,hwid),
  env.DB.prepare("INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,trial_verification_id,template_variables_json,recipient_email,sensitive_payload_ciphertext,sensitive_payload_nonce,encryption_key_version,status,attempt_count,created_at,updated_at) SELECT ?,?,'TRIAL_VERIFICATION',id,?,?,?,?,?,1,'PENDING',0,?,? FROM customers WHERE email=? AND hwid=? AND EXISTS(SELECT 1 FROM trial_verifications WHERE id=? AND status='PENDING')").bind(outboxId,key,pendingId,templateVariables,email,encrypted.ciphertext,encrypted.nonce,iso,iso,email,hwid,pendingId)
 ]);
 const verificationInsert=results[1] as {meta?:{changes?:number}};
 if((verificationInsert?.meta?.changes??0)!==1) {
  if(await env.DB.prepare("SELECT hwid FROM hwid_claims WHERE hwid=?").bind(hwid).first()) return error("TRIAL_ALREADY_USED","Trial untuk perangkat ini sudah pernah digunakan.",409);
  throw new Error("TRIAL_REQUEST_FAILED");
 }
 return json({status:"PENDING_VERIFICATION",deliveryState:"QUEUED",message:"Permintaan diterima. Periksa email Anda untuk menyelesaikan verifikasi; masa trial belum dimulai."},202);
}
async function verifyGet(request:Request) {
 const verifyUrl=new URL(request.url);
 const token=verifyUrl.searchParams.get("token");
 const csrf=verifyUrl.searchParams.get("csrf");
 if(!token||!/^[A-Za-z0-9_-]{43}$/.test(token)||!csrf||!/^[0-9a-f]{64}$/.test(csrf)) return new Response("Tautan verifikasi tidak valid.",{status:400,headers:{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
 return new Response("<!doctype html><html lang=\"id\"><meta charset=\"utf-8\"><meta name=\"referrer\" content=\"no-referrer\"><title>Verifikasi BERKAH POS</title><h1>Konfirmasi email</h1><p>Tekan tombol untuk mengonfirmasi email. Membuka tautan saja tidak mengaktifkan trial.</p><form method=\"post\" action=\"/api/license/verify\"><input type=\"hidden\" name=\"token\" value=\""+token.replace(/[^A-Za-z0-9_-]/g,"")+"\"><input type=\"hidden\" name=\"csrfNonce\" value=\""+csrf+"\"><button type=\"submit\">Konfirmasi email</button></form></html>",{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; form-action 'self'; style-src 'none'; base-uri 'none'; frame-ancestors 'none'"}});
}
async function verifyPost(request:Request,env:Env) {
 if(!env.EMAIL_VERIFICATION_PEPPER) return error("VERIFICATION_UNAVAILABLE","Verifikasi belum dikonfigurasi.",503);
 let b:Record<string,unknown>,tokenFlow=false;
 const contentType=request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
 if(contentType==="application/json") {
  b=await bodyJson(request);
  if(exactKeys(b,["token","csrfNonce"])) tokenFlow=true;
  else if(!exactKeys(b,["email","hwid","code"])) return error("INVALID_REQUEST","Data verifikasi tidak valid.",400);
 } else if(contentType==="application/x-www-form-urlencoded") {
  b=await bodyForm(request);tokenFlow=true;
 } else return error("CONTENT_TYPE","Tipe konten tidak didukung.",400);

 let row:any,email:string,hwid:string;
 if(tokenFlow) {
  const token=typeof b.token==="string"?b.token:"";
  if(!/^[A-Za-z0-9_-]{43}$/.test(token)) return error("TOKEN_INVALID","Tautan verifikasi tidak berlaku.",400);
  if(request.headers.get("Origin")!==ORIGIN||request.headers.get("Sec-Fetch-Site")!=="same-origin"||typeof b.csrfNonce!=="string"||!/^[0-9a-f]{64}$/.test(b.csrfNonce)||!constantTimeEqual(b.csrfNonce,await hmacHex(env.EMAIL_VERIFICATION_PEPPER,"csrf:"+token))) return error("CSRF_REJECTED","Konfirmasi tidak valid.",403);
  const tokenHash=await sha256(token);
  row=await env.DB.prepare("SELECT * FROM trial_verifications WHERE token_hash=?").bind(tokenHash).first<any>();
  if(!row) return error("TOKEN_INVALID","Tautan verifikasi tidak berlaku.",400);
  if(row.status==="CONSUMED") return error("TRIAL_ALREADY_USED","Trial untuk perangkat ini sudah pernah digunakan.",409);
  if(row.status!=="PENDING"||row.token_expires_at<=new Date().toISOString()||row.expires_at<=new Date().toISOString()) return error("TOKEN_INVALID","Tautan verifikasi tidak berlaku.",400);
  email=row.email;hwid=row.hwid;
 } else {
  email=normalizeEmail(b.email);hwid=typeof b.hwid==="string"?b.hwid:"";
  if(!validHwid(hwid)||typeof b.code!=="string"||!/^[0-9]{8}$/.test(b.code)) return error("INVALID_CODE","Email, HWID, atau kode verifikasi tidak valid.",400);
  if(await env.DB.prepare("SELECT hwid FROM hwid_claims WHERE hwid=?").bind(hwid).first()) return error("TRIAL_ALREADY_USED","Trial untuk perangkat ini sudah pernah digunakan.",409);
  row=await env.DB.prepare("SELECT * FROM trial_verifications WHERE email=? AND hwid=? ORDER BY created_at DESC LIMIT 1").bind(email,hwid).first<any>();
  if(row?.status==="CONSUMED") return error("TRIAL_ALREADY_USED","Trial untuk perangkat ini sudah pernah digunakan.",409);
  if(!row||row.status!=="PENDING"||row.expires_at<=new Date().toISOString()||row.token_expires_at<=new Date().toISOString()||row.failed_code_attempts>=5) return error("VERIFICATION_EXPIRED","Permintaan verifikasi tidak berlaku.",400);
  const candidate=await hmacHex(env.EMAIL_VERIFICATION_PEPPER,b.code);
  if(!constantTimeEqual(candidate,row.code_hmac)) {
   await env.DB.prepare("UPDATE trial_verifications SET failed_code_attempts=failed_code_attempts+1,status=CASE WHEN failed_code_attempts+1>=5 THEN 'LOCKED' ELSE status END WHERE id=? AND status='PENDING' AND failed_code_attempts<5").bind(row.id).run();
   return error("INVALID_CODE","Kode verifikasi tidak cocok.",400);
  }
 }
 if(!validHwid(hwid)||!email) return error("INVALID_VERIFICATION","Data verifikasi tidak valid.",400);
 const today=new Date().toISOString().slice(0,10);
 const signed=await signLicense(env,{v:1,email,hwid,plan:"COMPLETE",modules:["COMPLETE"],issued:today,exp:addUtcDays(today,7)});
 const ids={licenseId:base64Url(randomBytes(18)),outboxId:base64Url(randomBytes(18)),reminderId:base64Url(randomBytes(18))};
 const created=await persistTrialIssuance(env,{id:row.id,customer_id:row.customer_id,email,hwid},signed,ids,today);
 if(!created) {
  if(await env.DB.prepare("SELECT hwid FROM hwid_claims WHERE hwid=?").bind(hwid).first()) return error("TRIAL_ALREADY_USED","Trial untuk perangkat ini sudah pernah digunakan.",409);
  return error("VERIFICATION_EXPIRED","Permintaan verifikasi tidak berlaku.",400);
 }
 return json({status:"VERIFIED",message:"Email terverifikasi. File lisensi sedang diproses untuk dikirim."});
}
async function check(request:Request,env:Env) {
 const url=new URL(request.url),hwid=url.searchParams.get("hwid"),email=normalizeEmail(url.searchParams.get("email"));
 if(!validHwid(hwid)) return error("INVALID_HWID","HWID tidak valid.",400);
 const customer=await env.DB.prepare("SELECT id FROM customers WHERE email=? AND hwid=?").bind(email,hwid).first<{id:string}>();
 if(customer) {
  const license=await env.DB.prepare("SELECT exp,entitlement_type FROM licenses WHERE customer_id=? ORDER BY exp DESC LIMIT 1").bind(customer.id).first<{exp:string;entitlement_type:string}>();
  if(license) {
   const today=new Date().toISOString().slice(0,10),state=entitlementStatus(license.exp,today);
   return json({status:state==="ACTIVE"?(license.entitlement_type==="TRIAL"?"TRIAL_ACTIVE":"ACTIVE"):"EXPIRED",activeThrough:addUtcDays(license.exp,-1),renewalState:state==="EXPIRED_GRACE"?"EXPIRED_GRACE":"EXPIRED",writesLocked:state!=="ACTIVE"});
  }
 }
 if(await env.DB.prepare("SELECT hwid FROM hwid_claims WHERE hwid=?").bind(hwid).first()) return json({status:"TRIAL_ALREADY_USED"});
 if(customer) {
  const pending=await env.DB.prepare("SELECT id FROM trial_verifications WHERE customer_id=? AND status='PENDING' AND expires_at>? ORDER BY created_at DESC LIMIT 1").bind(customer.id,new Date().toISOString()).first();
  if(pending) return json({status:"PENDING_VERIFICATION"});
 }
 return json({status:"NOT_FOUND"});
}
async function resend(request:Request,env:Env) {
 const b=await bodyJson(request);
 if(!exactKeys(b,["email","hwid"])) return error("INVALID_REQUEST","Permintaan tidak valid.",400);
 const email=normalizeEmail(b.email),hwid=b.hwid;
 if(!validHwid(hwid)) return error("INVALID_HWID","Permintaan tidak valid.",400);
 const acknowledgement=()=>json({status:"ACCEPTED",message:"Jika lisensi aktif tersedia untuk data tersebut, permintaan pengiriman ulang akan diproses."},202);
 if(!env.EMAIL_OUTBOX_ENCRYPTION_KEY) return error("DELIVERY_UNAVAILABLE","Permintaan pengiriman ulang belum dapat diproses.",503);
 const rate=await consumeRateLimit(env,"LICENSE_RESEND",email,hwid,3);
 if(!rate) return acknowledgement();
 const today=new Date().toISOString().slice(0,10);
 const license=await env.DB.prepare("SELECT c.id AS customer_id,l.id AS license_id,l.license_file,l.order_id,o.term,o.amount_rupiah FROM customers c JOIN licenses l ON l.customer_id=c.id LEFT JOIN orders o ON o.id=l.order_id WHERE c.email=? AND c.hwid=? AND l.status='ACTIVE' AND l.exp>? ORDER BY l.exp DESC LIMIT 1").bind(email,hwid,today).first<any>();
 if(license) {
  const id=base64Url(randomBytes(18)),key="LICENSE_RESEND:"+license.license_id+":"+rate.window_started_at,now=new Date().toISOString();
  const payload={license:license.license_file,orderId:license.order_id??undefined,term:license.term??undefined,amountRupiah:license.amount_rupiah??undefined};
  const encrypted=await encryptEnvelope(env.EMAIL_OUTBOX_ENCRYPTION_KEY,JSON.stringify(payload),key);
  const templateVariables=JSON.stringify({template:"LICENSE_RESEND",licenseId:license.license_id});
  await env.DB.prepare("INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,trial_verification_id,template_variables_json,license_id,recipient_email,sensitive_payload_ciphertext,sensitive_payload_nonce,encryption_key_version,status,attempt_count,created_at,updated_at) VALUES(?,?,'LICENSE_RESEND',?,NULL,?,?,?,?,?,1,'PENDING',0,?,?) ON CONFLICT(idempotency_key) DO NOTHING").bind(id,key,license.customer_id,templateVariables,license.license_id,email,encrypted.ciphertext,encrypted.nonce,now,now).run();
 }
 return acknowledgement();
}
async function route(request:Request,env:Env):Promise<Response> {
 const url=new URL(request.url),path=url.pathname,method=request.method;
 if(method==="OPTIONS") {
  if(request.headers.get("Origin")!==ORIGIN) return error("CORS_ORIGIN_REJECTED","Origin tidak diizinkan.",403);
  return new Response(null,{status:204,headers:{"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Methods":"GET,POST,OPTIONS","Access-Control-Allow-Headers":"Content-Type,Authorization,Idempotency-Key","Access-Control-Max-Age":"600","Vary":"Origin","Cache-Control":"no-store"}});
 }
 const origin=request.headers.get("Origin");
 if(origin&&origin!==ORIGIN) return error("CORS_ORIGIN_REJECTED","Origin tidak diizinkan.",403);
 let response:Response;
 try {
  if(method==="GET"&&(path==="/api/version"||path==="/version.json")) response=await version(env);
  else if(method==="POST"&&path==="/api/order") response=await order(request,env);
  else if(method==="POST"&&path==="/api/midtrans-webhook") response=await midtransWebhook(request,env);
  else if(method==="GET"&&path==="/api/order/status") response=await orderStatus(request,env);
  else if(method==="POST"&&path==="/api/license/trial-request") response=await trialRequest(request,env);
  else if(method==="GET"&&path==="/api/license/verify") response=await verifyGet(request);
  else if(method==="POST"&&path==="/api/license/verify") response=await verifyPost(request,env);
  else if(method==="GET"&&path==="/api/license/check") response=await check(request,env);
  else if(method==="POST"&&path==="/api/license/resend") response=await resend(request,env);
  else response=error("NOT_FOUND","Endpoint tidak ditemukan.",404);
 } catch(e) {
  const code=e instanceof Error?e.message:"INTERNAL_ERROR";
  const unavailable=["SIGNING_KEY_UNAVAILABLE","PUBLIC_KEY_UNAVAILABLE","PUBLIC_KEY_FINGERPRINT_MISMATCH","SIGNING_KEY_MISMATCH","INVALID_ENCRYPTION_KEY","INVALID_VERIFICATION_PEPPER","VERIFICATION_UNAVAILABLE","DELIVERY_UNAVAILABLE","MIDTRANS_CREDENTIALS_UNAVAILABLE","MIDTRANS_ENVIRONMENT_INVALID"].includes(code);
  const invalid=["INVALID_EMAIL","CONTENT_TYPE","BODY_TOO_LARGE","INVALID_JSON","INVALID_REQUEST","INVALID_TERM","INVALID_HWID","EMAIL_EAI_UNSUPPORTED","IDEMPOTENCY_KEY_INVALID"].includes(code);
  const forbidden=["MIDTRANS_SIGNATURE_INVALID","MIDTRANS_MERCHANT_MISMATCH"].includes(code);
  const conflict=["IDEMPOTENCY_KEY_REUSED","MIDTRANS_TRANSACTION_REUSED","MIDTRANS_TRANSACTION_MISMATCH","ORDER_REQUIRES_NEW_KEY"].includes(code);
  const rejected=["MIDTRANS_AMOUNT_MISMATCH","MIDTRANS_NOTIFICATION_INVALID","MIDTRANS_ORDER_NOT_FOUND","MIDTRANS_ORDER_CURRENCY_INVALID","MIDTRANS_SNAP_CREATE_REJECTED","MIDTRANS_SNAP_RESPONSE_INVALID","MIDTRANS_ORDER_ID_INVALID"].includes(code);
  response=error(unavailable?code:invalid?code:forbidden?code:conflict?code:rejected?code:"INTERNAL_ERROR",
    unavailable?"Layanan belum dikonfigurasi untuk permintaan ini.":invalid?"Data permintaan tidak valid.":forbidden?"Notifikasi pembayaran tidak dapat diverifikasi.":conflict?"Status pesanan memerlukan pemeriksaan sebelum dicoba kembali.":rejected?"Notifikasi atau sesi pembayaran tidak sesuai dengan pesanan.":"Terjadi kesalahan layanan.",
    unavailable?503:invalid?400:forbidden?403:conflict?409:rejected?422:500);
 }
 }
 return cors(request,response);
}
export default {
 async fetch(request:Request,env:Env,ctx?:{waitUntil(promise:Promise<unknown>):void}) {
  const response=await route(request,env);
  const url=new URL(request.url);
  const shouldDispatch=request.method==="POST"&&[
   "/api/order",
   "/api/midtrans-webhook",
   "/api/license/trial-request",
   "/api/license/verify",
   "/api/license/resend"
  ].includes(url.pathname);
  if(shouldDispatch&&ctx?.waitUntil) {
   ctx.waitUntil(dispatchPendingOutbox(env).catch(()=>undefined));
  }
  return response;
 },
 scheduled(_controller:unknown,env:Env,ctx:{waitUntil(promise:Promise<unknown>):void}) {
  ctx.waitUntil(purgeExpiredVerificationPayloads({DB:env.DB}));
  ctx.waitUntil(dispatchPendingOutbox(env).catch(()=>undefined));
 }
};
export { route };
