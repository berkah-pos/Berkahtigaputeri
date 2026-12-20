import { addUtcDays } from "./dates.ts";
import { encryptEnvelope, sha256 } from "./crypto.ts";

interface Statement {
  bind(...values: unknown[]): Statement;
}
interface Database {
  prepare(sql: string): Statement;
  batch<T = unknown>(statements: Statement[]): Promise<T[]>;
}
interface Env { DB: Database; EMAIL_OUTBOX_ENCRYPTION_KEY?: string; }
interface PendingVerification { id: string; customer_id: string; email: string; hwid: string; }
interface SignedLicence { canonical: string; file: string; }
interface BatchResult { meta?: { changes?: number }; }

/**
 * Consumes one verification, permanently claims the HWID, creates the
 * configured TRIAL entitlement, queues the welcome email and writes its
 * reminder in one D1 batch. The token itself is never stored in D1.
 */
export async function persistTrialIssuance(
  env: Env,
  pending: PendingVerification,
  signed: SignedLicence,
  ids: { licenseId: string; outboxId: string; reminderId: string },
  today: string,
  trialDays: number,
  graceDays: number,
  now = new Date().toISOString()
): Promise<boolean> {
  if (!env.EMAIL_OUTBOX_ENCRYPTION_KEY) throw new Error("INVALID_ENCRYPTION_KEY");
  if (!Number.isInteger(trialDays) || trialDays < 1 || trialDays > 30 ||
      !Number.isInteger(graceDays) || graceDays < 0 || graceDays > 14) {
    throw new Error("INVALID_CONFIG");
  }
  const exp = addUtcDays(today, trialDays);
  const welcomeKey = "TRIAL_WELCOME:" + ids.licenseId;
  const envelope = await encryptEnvelope(
    env.EMAIL_OUTBOX_ENCRYPTION_KEY,
    JSON.stringify({
      license: signed.file,
      trialDays,
      orderId: null
    }),
    welcomeKey
  );
  const hwidHash = await sha256(pending.hwid);
  const verificationIdHash = await sha256("verification:" + pending.id);
  const recipientHash = await sha256(pending.email);
  const configSnapshot = JSON.stringify({ trial_days: trialDays, grace_days: graceDays });
  const templateVariables = JSON.stringify({
    template: "TRIAL_WELCOME",
    licenseId: ids.licenseId,
    trialDays
  });

  const statements = [
    env.DB.prepare(
      "UPDATE verification_tokens SET status='CONSUMED',consumed_at=?,consumption_id=? " +
      "WHERE id=? AND status='PENDING' AND expires_at>? AND token_expires_at>?"
    ).bind(now, ids.licenseId, pending.id, now, now),
    env.DB.prepare(
      "UPDATE customers SET email_verified_at=? WHERE id=? AND EXISTS(" +
      "SELECT 1 FROM verification_tokens WHERE id=? AND status='CONSUMED' AND consumption_id=?)"
    ).bind(now, pending.customer_id, pending.id, ids.licenseId),
    env.DB.prepare(
      "INSERT INTO audit_log(id,actor_type,actor_id_hash,event_type,target_type,target_id_hash,subject_hash,metadata_json,created_at) " +
      "SELECT ?,'SYSTEM',?,'TRIAL_HWID_CLAIM','VERIFICATION',?,?,?,? " +
      "WHERE EXISTS(SELECT 1 FROM verification_tokens WHERE id=? AND status='CONSUMED' AND consumption_id=?) " +
      "ON CONFLICT DO NOTHING"
    ).bind(
      "trial-claim-" + ids.licenseId,
      verificationIdHash,
      verificationIdHash,
      hwidHash,
      JSON.stringify({ source: "VERIFIED_TRIAL", verification_id_hash: verificationIdHash }),
      now,
      pending.id,
      ids.licenseId
    ),
    env.DB.prepare(
      "INSERT INTO licenses(id,customer_id,order_id,payload,license_file,plan,modules,issued,exp,status,entitlement_type,created_at,hwid,license_plan,trial_days_snapshot,grace_days_snapshot,config_snapshot_json) " +
      "SELECT ?,?,NULL,?,?,'COMPLETE','[\"COMPLETE\"]',?,?,'ACTIVE','TRIAL',?,?,'TRIAL',?,?,? " +
      "WHERE EXISTS(SELECT 1 FROM verification_tokens WHERE id=? AND status='CONSUMED' AND consumption_id=?) " +
      "AND EXISTS(SELECT 1 FROM audit_log WHERE event_type='TRIAL_HWID_CLAIM' AND subject_hash=? AND target_id_hash=?) " +
      "AND NOT EXISTS(SELECT 1 FROM licenses WHERE license_plan='TRIAL' AND hwid=?) " +
      "ON CONFLICT DO NOTHING"
    ).bind(
      ids.licenseId,
      pending.customer_id,
      signed.canonical,
      signed.file,
      today,
      exp,
      now,
      pending.hwid,
      trialDays,
      graceDays,
      configSnapshot,
      pending.id,
      ids.licenseId,
      hwidHash,
      verificationIdHash,
      pending.hwid
    ),
    env.DB.prepare(
      "INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,trial_verification_id,template_variables_json,license_id,recipient_email,sensitive_payload_ciphertext,sensitive_payload_nonce,encryption_key_version,status,attempt_count,created_at,updated_at,dedupe_key,template,recipient_hash,payload_json_minimal,attempts) " +
      "SELECT ?,?,'TRIAL_WELCOME',?,?,?,?,?,?,?,1,'PENDING',0,?,?,?,?,?,?,0 " +
      "FROM licenses WHERE id=? AND status='ACTIVE' " +
      "ON CONFLICT(idempotency_key) DO NOTHING"
    ).bind(
      ids.outboxId,
      welcomeKey,
      pending.customer_id,
      pending.id,
      templateVariables,
      ids.licenseId,
      pending.email,
      envelope.ciphertext,
      envelope.nonce,
      now,
      now,
      welcomeKey,
      "TRIAL_WELCOME",
      recipientHash,
      templateVariables,
      ids.licenseId
    ),
    env.DB.prepare(
      "INSERT INTO reminders_log(id,license_id,reminder_type,scheduled_utc_date,outbox_idempotency_key,status,created_at) " +
      "SELECT ?,?,'TRIAL_WELCOME',?,?,'PENDING',? " +
      "WHERE EXISTS(SELECT 1 FROM email_outbox WHERE idempotency_key=?) " +
      "ON CONFLICT(license_id,reminder_type,scheduled_utc_date) DO NOTHING"
    ).bind(ids.reminderId, ids.licenseId, today, welcomeKey, now, welcomeKey)
  ];

  const results = await env.DB.batch(statements) as BatchResult[];
  return (results[2]?.meta?.changes ?? 0) === 1;
}
