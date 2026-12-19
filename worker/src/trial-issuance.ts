import { addUtcDays } from "./dates.ts";
import { encryptEnvelope } from "./crypto.ts";

interface Statement { bind(...values:unknown[]):Statement; }
interface Database { prepare(sql:string):Statement; batch<T=unknown>(statements:Statement[]):Promise<T[]>; }
interface Env { DB:Database; EMAIL_OUTBOX_ENCRYPTION_KEY?:string; }
interface PendingVerification { id:string; customer_id:string; email:string; hwid:string; }
interface SignedLicence { canonical:string; file:string; }

/**
 * One D1 batch consumes the pending verification, claims the HWID, inserts
 * one trial licence, and creates the linked welcome outbox event and reminder.
 * A per-attempt consumption ID plus unique database constraints prevents replay.
 */
export async function persistTrialIssuance(
  env:Env,
  pending:PendingVerification,
  signed:SignedLicence,
  ids:{licenseId:string;outboxId:string;reminderId:string},
  today:string,
  now=new Date().toISOString()
):Promise<boolean> {
  if(!env.EMAIL_OUTBOX_ENCRYPTION_KEY) throw new Error("INVALID_ENCRYPTION_KEY");
  const exp=addUtcDays(today,7);
  const welcomeKey="TRIAL_WELCOME:"+ids.licenseId;
  const envelope=await encryptEnvelope(
    env.EMAIL_OUTBOX_ENCRYPTION_KEY,
    JSON.stringify({
      license:signed.file,
      welcome:"Selamat datang di BERKAH POS COMPLETE. Impor file lisensi terlampir."
    }),
    welcomeKey
  );
  const statements=[
    env.DB.prepare(
      "UPDATE trial_verifications SET status='CONSUMED',consumed_at=?,consumption_id=? WHERE id=? AND status='PENDING' AND expires_at>? AND token_expires_at>?"
    ).bind(now,ids.licenseId,pending.id,now,now),
    env.DB.prepare(
      "INSERT INTO hwid_claims(hwid,customer_id,claim_type,created_at) SELECT ?,?,'TRIAL_ISSUED',? WHERE EXISTS(SELECT 1 FROM trial_verifications WHERE id=? AND status='CONSUMED' AND consumption_id=?) ON CONFLICT(hwid) DO NOTHING"
    ).bind(pending.hwid,pending.customer_id,now,pending.id,ids.licenseId),
    env.DB.prepare(
      "INSERT INTO licenses(id,customer_id,order_id,payload,license_file,plan,modules,issued,exp,status,entitlement_type,created_at) SELECT ?,?,NULL,?,?,'COMPLETE','[\"COMPLETE\"]',?,?, 'ACTIVE','TRIAL',? WHERE EXISTS(SELECT 1 FROM trial_verifications WHERE id=? AND status='CONSUMED' AND consumption_id=?) AND EXISTS(SELECT 1 FROM hwid_claims WHERE hwid=? AND customer_id=? AND claim_type='TRIAL_ISSUED') AND NOT EXISTS(SELECT 1 FROM licenses WHERE customer_id=? AND entitlement_type='TRIAL') ON CONFLICT DO NOTHING"
    ).bind(ids.licenseId,pending.customer_id,signed.canonical,signed.file,today,exp,now,pending.id,ids.licenseId,pending.hwid,pending.customer_id,pending.customer_id),
    env.DB.prepare(
      "INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,trial_verification_id,template_variables_json,license_id,recipient_email,sensitive_payload_ciphertext,sensitive_payload_nonce,encryption_key_version,status,attempt_count,created_at,updated_at) SELECT ?,?,'TRIAL_WELCOME',?,?,?,?,?,?,?,1,'PENDING',0,?,? FROM licenses WHERE id=? ON CONFLICT(idempotency_key) DO NOTHING"
    ).bind(ids.outboxId,welcomeKey,pending.customer_id,pending.id,JSON.stringify({template:"TRIAL_WELCOME",licenseId:ids.licenseId}),ids.licenseId,pending.email,envelope.ciphertext,envelope.nonce,now,now,ids.licenseId),
    env.DB.prepare(
      "INSERT INTO reminders(id,license_id,reminder_type,scheduled_utc_date,outbox_idempotency_key,status,created_at) SELECT ?,?,'TRIAL_WELCOME',?,?,'PENDING',? WHERE EXISTS(SELECT 1 FROM email_outbox WHERE idempotency_key=?) ON CONFLICT(license_id,reminder_type,scheduled_utc_date) DO NOTHING"
    ).bind(ids.reminderId,ids.licenseId,today,welcomeKey,now,welcomeKey)
  ];
  const results=await env.DB.batch(statements) as Array<{meta?:{changes?:number}}>;
  return (results[2]?.meta?.changes??0)===1;
}
