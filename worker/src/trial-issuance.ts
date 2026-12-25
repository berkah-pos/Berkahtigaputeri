import { addUtcDays } from "./dates.ts";
import { encryptEnvelope, sha256 } from "./crypto.ts";

interface Statement { bind(...values:unknown[]):Statement; }
interface Database { prepare(sql:string):Statement; batch<T=unknown>(statements:Statement[]):Promise<T[]>; }
interface Env { DB:Database; EMAIL_OUTBOX_ENCRYPTION_KEY?:string; }
interface PendingVerification { id:string; customer_id:string; email:string; hwid:string; }
interface SignedLicence { canonical:string; file:string; }

export interface TrialSnapshot {
  trialDays: number;
  graceDays: number;
  verificationExpiryMinutes: number;
}

/** Atomic one-time trial consumption, permanent customer claim, licence, outbox and reminder. */
export async function persistTrialIssuance(
  env:Env,
  pending:PendingVerification,
  signed:SignedLicence,
  ids:{licenseId:string;outboxId:string;reminderId:string},
  today:string,
  snapshot:TrialSnapshot,
  now=new Date().toISOString()
):Promise<boolean> {
  if(!env.EMAIL_OUTBOX_ENCRYPTION_KEY) throw new Error("INVALID_ENCRYPTION_KEY");
  if(!Number.isInteger(snapshot.trialDays)||snapshot.trialDays<1||snapshot.trialDays>30||
     !Number.isInteger(snapshot.graceDays)||snapshot.graceDays<0||snapshot.graceDays>14) {
    throw new Error("INVALID_CONFIG");
  }
  const exp=addUtcDays(today,snapshot.trialDays);
  const payload=JSON.parse(signed.canonical) as {v:number};
  if(payload.v!==1&&payload.v!==2) throw new Error("UNKNOWN_KEY_VERSION");
  const configSnapshot=JSON.stringify({
    trial_days:snapshot.trialDays,
    grace_days:snapshot.graceDays,
    verification_expiry_minutes_at_issue:snapshot.verificationExpiryMinutes
  });
  const welcomeKey="TRIAL_WELCOME:"+ids.licenseId;
  const envelope=await encryptEnvelope(
    env.EMAIL_OUTBOX_ENCRYPTION_KEY,
    JSON.stringify({license:signed.file,plan:"TRIAL",trialDays:snapshot.trialDays,welcome:"Selamat datang di BERKAH POS COMPLETE. Impor file lisensi terlampir."}),
    welcomeKey
  );
  const modulesJson=JSON.stringify(["COMPLETE"]);
  const hwidHash=await sha256(pending.hwid);
  const statements=[
    env.DB.prepare(
      "UPDATE verification_tokens SET status='CONSUMED',consumed_at=?,consumption_id=?,trial_days_snapshot=? " +
      "WHERE id=? AND status='PENDING' AND expires_at>? AND token_expires_at>? " +
      "AND NOT EXISTS(SELECT 1 FROM licenses WHERE hwid=? AND plan_term='TRIAL')"
    ).bind(now,ids.licenseId,snapshot.trialDays,pending.id,now,now,pending.hwid),
    env.DB.prepare(
      "UPDATE customers SET trial_issued_at=COALESCE(trial_issued_at,?),updated_at=? " +
      "WHERE id=? AND EXISTS(SELECT 1 FROM verification_tokens WHERE id=? AND status='CONSUMED' AND consumption_id=?)"
    ).bind(now,now,pending.customer_id,pending.id,ids.licenseId),
    env.DB.prepare(
      "INSERT INTO licenses(id,customer_id,order_id,payload,license_file,plan,modules,issued,exp,status,entitlement_type,created_at,hwid,plan_term,key_version,config_snapshot_json,term_days_snapshot,trial_days_snapshot) " +
      "SELECT ?,?,NULL,?,?,'COMPLETE',?,?,?,'ACTIVE','TRIAL',?,?,?,?,?,?,? " +
      "WHERE EXISTS(SELECT 1 FROM verification_tokens WHERE id=? AND status='CONSUMED' AND consumption_id=?) " +
      "AND EXISTS(SELECT 1 FROM customers WHERE id=? AND trial_issued_at IS NOT NULL) " +
      "AND NOT EXISTS(SELECT 1 FROM licenses WHERE hwid=? AND plan_term='TRIAL') " +
      "ON CONFLICT DO NOTHING"
    ).bind(ids.licenseId,pending.customer_id,signed.canonical,signed.file,modulesJson,today,exp,now,
      pending.hwid,"TRIAL",payload.v,configSnapshot,snapshot.trialDays,snapshot.trialDays,
      pending.id,ids.licenseId,pending.customer_id,pending.hwid),
    env.DB.prepare(
      "INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,trial_verification_id,template_variables_json,license_id,recipient_email,sensitive_payload_ciphertext,sensitive_payload_nonce,encryption_key_version,status,attempt_count,created_at,updated_at) " +
      "SELECT ?,?,'TRIAL_WELCOME',?,?,?,?,?,?,?,1,'PENDING',0,?,? FROM licenses WHERE id=? ON CONFLICT(idempotency_key) DO NOTHING"
    ).bind(ids.outboxId,welcomeKey,pending.customer_id,pending.id,
      JSON.stringify({template:"TRIAL_WELCOME",licenseId:ids.licenseId}),
      ids.licenseId,pending.email,envelope.ciphertext,envelope.nonce,now,now,ids.licenseId),
    env.DB.prepare(
      "INSERT INTO reminders_log(id,license_id,reminder_type,scheduled_utc_date,reminder_date_utc,outbox_idempotency_key,status,created_at) " +
      "SELECT ?,?,'TRIAL_WELCOME',?,?,?,'PENDING',? WHERE EXISTS(SELECT 1 FROM email_outbox WHERE idempotency_key=?) " +
      "ON CONFLICT(license_id,reminder_type,reminder_date_utc) DO NOTHING"
    ).bind(ids.reminderId,ids.licenseId,today,today,welcomeKey,now,welcomeKey),
    env.DB.prepare(
      "INSERT INTO audit_log(id,actor_type,actor_id,action,target_type,target_id,subject_hwid_hash,created_at) " +
      "SELECT ?,'SYSTEM',?,'TRIAL_ISSUED','LICENSE',?,?,? " +
      "WHERE EXISTS(SELECT 1 FROM licenses WHERE id=?)"
    ).bind("TRIAL:"+ids.licenseId,pending.customer_id,ids.licenseId,hwidHash,now,ids.licenseId)
  ];
  const results=await env.DB.batch(statements) as Array<{meta?:{changes?:number}}>;
  return (results[2]?.meta?.changes??0)===1;
}
