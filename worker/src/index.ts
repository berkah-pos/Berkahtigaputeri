import { addUtcDays, entitlementStatus } from "./dates.ts";
import { base64ToBytes, base64Url, encryptEnvelope, hmacHex, sha256, signLicense } from "./crypto.ts";

interface Statement { bind(...values: unknown[]): Statement; first<T=Record<string,unknown>>(): Promise<T|null>; all<T=Record<string,unknown>>(): Promise<{results:T[]}>; run(): Promise<unknown>; }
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
 const raw=await request.text(); if(new TextEncoder().encode(raw).length>8192) throw new Error("BODY_TOO_LARGE");
 return JSON.parse(raw);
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
 const email=normalizeEmail(b.email), hwid=b.hwid;
 if(!validHwid(hwid)||typeof b.storeName!=="string"||!b.storeName.trim()||b.storeName.length>120||typeof b.whatsapp!=="string"||! /^\+[1-9][0-9]{7,14}$/.test(b.whatsapp)) return error("INVALID_REQUEST","Data pesanan tidak valid.",400);
 if(b.term!=="MONTHLY"&&b.term!=="ANNUAL") return error("INVALID_TERM","Pilihan masa berlaku tidak valid.",400);
 if(Object.hasOwn(b,"amount")||Object.hasOwn(b,"amountRupiah")) return error("CLIENT_PRICE_REJECTED","Harga dihitung oleh server.",400);
 const id=base64Url(randomBytes(24)), now=new Date().toISOString();
 const amount=b.term==="MONTHLY"?99900:999000;
 await env.DB.prepare("INSERT INTO customers(id,store_name,email,whatsapp,hwid,created_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(email,hwid) DO UPDATE SET store_name=excluded.store_name,whatsapp=excluded.whatsapp,updated_at=excluded.updated_at").bind(id,b.storeName.trim(),email,b.whatsapp,hwid,now,now).run();
 const customer=await env.DB.prepare("SELECT id FROM customers WHERE email=? AND hwid=?").bind(email,hwid).first<{id:string}>();
 if(!customer) throw new Error("DB_WRITE_FAILED");
 await env.DB.prepare("INSERT INTO orders(id,customer_id,term,amount_rupiah,currency,payment_status,created_at,updated_at) VALUES(?,?,?,?,?,'PENDING',?,?)").bind(id,customer.id,b.term,amount,"IDR",now,now).run();
 return json({orderId:id,status:"PENDING",amountRupiah:amount,currency:"IDR"},201);
}
async function trialRequest(request:Request,env:Env) {
 const b=await bodyJson(request), email=normalizeEmail(b.email), hwid=b.hwid;
 if(!validHwid(hwid)) return error("INVALID_HWID","HWID tidak valid.",400);
 if(!env.EMAIL_VERIFICATION_PEPPER||!env.EMAIL_OUTBOX_ENCRYPTION_KEY) return error("VERIFICATION_UNAVAILABLE","Verifikasi email belum dikonfigurasi.",503);
 const claimed=await env.DB.prepare("SELECT hwid FROM hwid_claims WHERE hwid=?").bind(hwid).first();
 if(claimed) return error("TRIAL_ALREADY_USED","Trial untuk perangkat ini sudah pernah digunakan.",409);
 const customerId=base64Url(randomBytes(18)), now=Date.now(), iso=new Date(now).toISOString();
 const existing=await env.DB.prepare("SELECT id,send_attempts,created_at FROM trial_verifications WHERE email=? AND hwid=? AND status='PENDING' AND expires_at> ?").bind(email,hwid,iso).first<{id:string;send_attempts:number;created_at:string}>();
 const since=new Date(now-3600000).toISOString();
 const recent=await env.DB.prepare("SELECT COUNT(*) AS n FROM trial_verifications WHERE email=? AND hwid=? AND created_at>?").bind(email,hwid,since).first<{n:number}>();
 if((recent?.n??0)>=3) return error("RATE_LIMITED","Batas pengiriman verifikasi tercapai. Coba lagi nanti.",429);
 const pendingId=existing?.id??base64Url(randomBytes(18)), generation=(existing?.send_attempts??0)+1;
 const token=base64Url(randomBytes(32)), code=code8(), tokenHash=await sha256(token), codeHash=await hmacHex(env.EMAIL_VERIFICATION_PEPPER,code);
 const outboxId=base64Url(randomBytes(18)), key="TRIAL_VERIFICATION:"+pendingId+":"+generation;
 const csrfNonce=await hmacHex(env.EMAIL_VERIFICATION_PEPPER,"csrf:"+token);
 const payload=JSON.stringify({token,code,csrfNonce,verifyUrl:ORIGIN+"/api/license/verify?token="+token+"&csrf="+csrfNonce});
 const encrypted=await encryptEnvelope(env.EMAIL_OUTBOX_ENCRYPTION_KEY,payload,key);
 await env.DB.batch([
  env.DB.prepare("INSERT INTO customers(id,store_name,email,whatsapp,hwid,created_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(email,hwid) DO NOTHING").bind(customerId,"",email,"",hwid,iso,iso),
  env.DB.prepare("UPDATE trial_verifications SET status='SUPERSEDED' WHERE email=? AND hwid=? AND status='PENDING'").bind(email,hwid),
  env.DB.prepare("INSERT INTO trial_verifications(id,customer_id,email,hwid,token_hash,code_hmac,token_generation,status,created_at,expires_at,token_expires_at,send_attempts,failed_code_attempts,delivery_state) SELECT ?,id,?,?,?,?,?,'PENDING',?,?,?,? ,0,'PROVIDER_UNAVAILABLE' FROM customers WHERE email=? AND hwid=?").bind(pendingId,email,hwid,tokenHash,codeHash,generation,iso,new Date(now+86400000).toISOString(),new Date(now+1800000).toISOString(),generation,email,hwid),
  env.DB.prepare("INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,recipient_email,sensitive_payload_ciphertext,sensitive_payload_nonce,encryption_key_version,status,attempt_count,created_at,updated_at) SELECT ?,?,'TRIAL_VERIFICATION',id,?,?,?,1,'PENDING',0,?,? FROM customers WHERE email=? AND hwid=?").bind(outboxId,key,email,encrypted.ciphertext,encrypted.nonce,iso,iso,email,hwid)
 ]);
 return json({status:"PENDING_VERIFICATION",deliveryState:"PROVIDER_UNAVAILABLE",message:"Permintaan diterima. Pengiriman email belum tersedia; trial belum dimulai."});
}
async function verifyGet(request:Request) {
 const verifyUrl=new URL(request.url);
 const token=verifyUrl.searchParams.get("token");
 const csrf=verifyUrl.searchParams.get("csrf");
 if(!token||token.length>128||!csrf||!/^[0-9a-f]{64}$/.test(csrf)) return new Response("Tautan verifikasi tidak valid.",{status:400,headers:{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
 return new Response("<!doctype html><html lang=\"id\"><meta charset=\"utf-8\"><meta name=\"referrer\" content=\"no-referrer\"><title>Verifikasi BERKAH POS</title><h1>Konfirmasi email</h1><p>Tekan tombol untuk mengonfirmasi email. Membuka tautan saja tidak mengaktifkan trial.</p><form method=\"post\" action=\"/api/license/verify\"><input type=\"hidden\" name=\"token\" value=\""+token.replace(/[^A-Za-z0-9_-]/g,"")+"\"><input type=\"hidden\" name=\"csrfNonce\" value=\""+csrf+"\"><button type=\"submit\">Konfirmasi email</button></form></html>",{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; form-action 'self'; style-src 'none'; base-uri 'none'; frame-ancestors 'none'"}});
}
async function verifyPost(request:Request,env:Env) {
 if(!env.EMAIL_VERIFICATION_PEPPER) return error("VERIFICATION_UNAVAILABLE","Verifikasi belum dikonfigurasi.",503);
 let b:any;
 if(request.headers.get("Content-Type")?.includes("application/json")) b=await bodyJson(request);
 else {const form=await request.formData();b={token:form.get("token"),csrfNonce:form.get("csrfNonce")};}
 const token=typeof b.token==="string"?b.token:"", email=b.email?normalizeEmail(b.email):null, hwid=b.hwid, code=b.code;
 if(token) {
  if(request.headers.get("Origin")!==ORIGIN||typeof b.csrfNonce!=="string"||b.csrfNonce!==await hmacHex(env.EMAIL_VERIFICATION_PEPPER,"csrf:"+token)) return error("CSRF_REJECTED","Konfirmasi tidak valid.",403);
  const tokenHash=await sha256(token), row=await env.DB.prepare("SELECT * FROM trial_verifications WHERE token_hash=? AND status='PENDING'").bind(tokenHash).first<any>();
  if(!row||row.token_expires_at<=new Date().toISOString()||row.expires_at<=new Date().toISOString()) return error("TOKEN_INVALID","Tautan verifikasi tidak berlaku.",400);
  b.email=row.email;b.hwid=row.hwid;b.row=row;
 } else {
  if(!email||!validHwid(hwid)||typeof code!=="string"||!/^[0-9]{8}$/.test(code)) return error("INVALID_CODE","Email, HWID, atau kode verifikasi tidak valid.",400);
  const row=await env.DB.prepare("SELECT * FROM trial_verifications WHERE email=? AND hwid=? AND status='PENDING' ORDER BY created_at DESC LIMIT 1").bind(email,hwid).first<any>();
  if(!row||row.expires_at<=new Date().toISOString()||row.token_expires_at<=new Date().toISOString()||row.failed_code_attempts>=5) return error("VERIFICATION_EXPIRED","Permintaan verifikasi tidak berlaku.",400);
  const candidate=await hmacHex(env.EMAIL_VERIFICATION_PEPPER,code);
  if(candidate!==row.code_hmac) {
   await env.DB.prepare("UPDATE trial_verifications SET failed_code_attempts=failed_code_attempts+1,status=CASE WHEN failed_code_attempts+1>=5 THEN 'LOCKED' ELSE status END WHERE id=? AND status='PENDING'").bind(row.id).run();
   return error("INVALID_CODE","Kode verifikasi tidak cocok.",400);
  }
  b.row=row;
 }
 if(!validHwid(b.hwid)||!b.email) return error("INVALID_VERIFICATION","Data verifikasi tidak valid.",400);
 const today=new Date().toISOString().slice(0,10), exp=addUtcDays(today,7);
 const signed=await signLicense(env,{v:1,email:b.email,hwid:b.hwid,plan:"COMPLETE",modules:["COMPLETE"],issued:today,exp});
 const licenseId=base64Url(randomBytes(18)), welcomeId=base64Url(randomBytes(18)), now=new Date().toISOString();
 const welcomeKey="TRIAL_WELCOME:"+licenseId;
 const encrypted=await encryptEnvelope(env.EMAIL_OUTBOX_ENCRYPTION_KEY??"",JSON.stringify({license:signed.file,welcome:"Selamat datang di BERKAH POS COMPLETE. Impor file lisensi terlampir."}),welcomeKey);
 const statements=[
  env.DB.prepare("UPDATE trial_verifications SET status='CONSUMED',consumed_at=? WHERE id=? AND status='PENDING'").bind(now,b.row.id),
  env.DB.prepare("INSERT INTO hwid_claims(hwid,customer_id,claim_type,created_at) VALUES(?,?,'TRIAL_ISSUED',?)").bind(b.hwid,b.row.customer_id,now),
  env.DB.prepare("INSERT INTO licenses(id,customer_id,order_id,payload,license_file,plan,modules,issued,exp,status,entitlement_type,created_at) VALUES(?,?,NULL,?,?, 'COMPLETE','[\"COMPLETE\"]',?,?,'ACTIVE','TRIAL',?)").bind(licenseId,b.row.customer_id,signed.canonical,signed.file,today,exp,now),
  env.DB.prepare("INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,license_id,recipient_email,sensitive_payload_ciphertext,sensitive_payload_nonce,encryption_key_version,status,attempt_count,created_at,updated_at) VALUES(?,?, 'TRIAL_WELCOME',?,?,?,?,?,1,'PENDING',0,?,?)").bind(welcomeId,welcomeKey,b.row.customer_id,licenseId,b.email,encrypted.ciphertext,encrypted.nonce,now,now),
  env.DB.prepare("INSERT INTO reminders(id,license_id,reminder_type,scheduled_utc_date,outbox_idempotency_key,status,created_at) VALUES(?,?, 'TRIAL_WELCOME',?,?,'PENDING',?)").bind(base64Url(randomBytes(18)),licenseId,today,welcomeKey,now)
 ];
 await env.DB.batch(statements);
 return json({status:"VERIFIED",message:"Email terverifikasi. Pengiriman file lisensi menunggu konfigurasi email."});
}
async function check(request:Request,env:Env) {
 const url=new URL(request.url), hwid=url.searchParams.get("hwid"), email=normalizeEmail(url.searchParams.get("email"));
 if(!validHwid(hwid)) return error("INVALID_HWID","HWID tidak valid.",400);
 const customer=await env.DB.prepare("SELECT id FROM customers WHERE email=? AND hwid=?").bind(email,hwid).first<{id:string}>();
 if(!customer) return json({status:"NOT_FOUND"});
 const license=await env.DB.prepare("SELECT exp,entitlement_type FROM licenses WHERE customer_id=? ORDER BY exp DESC LIMIT 1").bind(customer.id).first<{exp:string;entitlement_type:string}>();
 if(!license) return json({status:"NOT_FOUND"});
 const today=new Date().toISOString().slice(0,10), state=entitlementStatus(license.exp,today);
 return json({status:state==="ACTIVE"?(license.entitlement_type==="TRIAL"?"TRIAL_ACTIVE":"ACTIVE"):"EXPIRED",activeThrough:addUtcDays(license.exp,-1),renewalState:state==="EXPIRED_GRACE"?"EXPIRED_GRACE":"EXPIRED",writesLocked:state!=="ACTIVE"});
}
async function resend(request:Request,env:Env) {
 const b=await bodyJson(request),email=normalizeEmail(b.email);
 if(!validHwid(b.hwid)) return error("INVALID_HWID","HWID tidak valid.",400);
 if(!env.EMAIL_OUTBOX_ENCRYPTION_KEY) return error("DELIVERY_UNAVAILABLE","Permintaan pengiriman ulang belum dapat diproses.",503);
 const today=new Date().toISOString().slice(0,10);
 const license=await env.DB.prepare("SELECT c.id AS customer_id,l.id AS license_id,l.license_file FROM customers c JOIN licenses l ON l.customer_id=c.id WHERE c.email=? AND c.hwid=? AND l.exp>? ORDER BY l.exp DESC LIMIT 1").bind(email,b.hwid,today).first<any>();
 if(license) {
  const id=base64Url(randomBytes(18)),key="LICENSE_RESEND:"+license.license_id+":"+id,now=new Date().toISOString();
  const encrypted=await encryptEnvelope(env.EMAIL_OUTBOX_ENCRYPTION_KEY,JSON.stringify({license:license.license_file}),key);
  await env.DB.prepare("INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,license_id,recipient_email,sensitive_payload_ciphertext,sensitive_payload_nonce,encryption_key_version,status,attempt_count,created_at,updated_at) VALUES(?,?,'LICENSE_RESEND',?,?,?,?,?,1,'PENDING',0,?,?)").bind(id,key,license.customer_id,license.license_id,email,encrypted.ciphertext,encrypted.nonce,now,now).run();
 }
 return json({status:"ACCEPTED",message:"Jika lisensi aktif tersedia untuk data tersebut, permintaan pengiriman ulang akan diproses."});
}
async function route(request:Request,env:Env):Promise<Response> {
 const url=new URL(request.url),path=url.pathname,method=request.method;
 if(method==="OPTIONS") {
  if(request.headers.get("Origin")!==ORIGIN) return error("CORS_ORIGIN_REJECTED","Origin tidak diizinkan.",403);
  return new Response(null,{status:204,headers:{"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Methods":"GET,POST,OPTIONS","Access-Control-Allow-Headers":"Content-Type,Authorization","Access-Control-Max-Age":"600","Vary":"Origin","Cache-Control":"no-store"}});
 }
 const origin=request.headers.get("Origin");
 if(origin&&origin!==ORIGIN) return error("CORS_ORIGIN_REJECTED","Origin tidak diizinkan.",403);
 let response:Response;
 try {
  if(method==="GET"&&(path==="/api/version"||path==="/version.json")) response=await version(env);
  else if(method==="POST"&&path==="/api/order") response=await order(request,env);
  else if(method==="POST"&&path==="/api/license/trial-request") response=await trialRequest(request,env);
  else if(method==="GET"&&path==="/api/license/verify") response=await verifyGet(request);
  else if(method==="POST"&&path==="/api/license/verify") response=await verifyPost(request,env);
  else if(method==="GET"&&path==="/api/license/check") response=await check(request,env);
  else if(method==="POST"&&path==="/api/license/resend") response=await resend(request,env);
  else response=error("NOT_FOUND","Endpoint tidak ditemukan.",404);
 } catch(e) {
  const code=e instanceof Error?e.message:"INTERNAL_ERROR";
  const unavailable=["SIGNING_KEY_UNAVAILABLE","PUBLIC_KEY_UNAVAILABLE","PUBLIC_KEY_FINGERPRINT_MISMATCH","SIGNING_KEY_MISMATCH","INVALID_ENCRYPTION_KEY","INVALID_VERIFICATION_PEPPER","VERIFICATION_UNAVAILABLE","DELIVERY_UNAVAILABLE"].includes(code);
  const invalid=["INVALID_EMAIL","CONTENT_TYPE","BODY_TOO_LARGE","INVALID_TERM","INVALID_HWID","EMAIL_EAI_UNSUPPORTED"].includes(code);
  response=error(unavailable?code:invalid?code:"INTERNAL_ERROR",unavailable?"Layanan belum dikonfigurasi untuk permintaan ini.":invalid?"Data permintaan tidak valid.":"Terjadi kesalahan layanan.",unavailable?503:invalid?400:500);
 }
 return cors(request,response);
}
export default { fetch(request:Request,env:Env) { return route(request,env); } };
export { route };
