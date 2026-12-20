import { decryptEnvelope } from "./crypto.ts";

interface Statement {
  bind(...values: unknown[]): Statement;
  run(): Promise<{ meta?: { changes?: number } }>;
}
interface Database { prepare(sql: string): Statement; }

export interface OutboxRow {
  id: string;
  idempotency_key: string;
  event_type: string;
  trial_verification_id: string | null;
  template_variables_json: string;
  recipient_email: string;
  sensitive_payload_ciphertext: string | null;
  sensitive_payload_nonce: string | null;
  status: "PENDING" | "SENDING" | "SENT" | "FAILED" | "UNKNOWN";
  safe_error_code?: string | null;
  attempt_count: number;
}
export interface MailMessage {
  to: string;
  eventType: string;
  templateVariables: Record<string, unknown>;
  payload: Record<string, unknown>;
}
export type MailResult =
  | { status: "SENT"; providerMessageId?: string }
  | { status: "FAILED"; safeErrorCode: string }
  | { status: "UNKNOWN"; safeErrorCode: string };
export interface MailSender {
  send(message: MailMessage, idempotencyKey: string): Promise<MailResult>;
}
export interface OutboxEnvironment {
  DB: Database;
  EMAIL_OUTBOX_ENCRYPTION_KEY?: string;
}


/**
 * Remove expired delivery-only verification material after an ambiguous send.
 * The commercial/outbox audit row remains; only the encrypted token/code envelope
 * and nonce are wiped. Other event types are left for their own reconciliation.
 */
export async function purgeExpiredVerificationPayloads(
  env: OutboxEnvironment,
  now = new Date().toISOString()
): Promise<number> {
  const result = await env.DB.prepare(
    "UPDATE email_outbox SET sensitive_payload_ciphertext=NULL,sensitive_payload_nonce=NULL,safe_error_code=COALESCE(safe_error_code,'VERIFICATION_EXPIRED'),updated_at=? WHERE status='UNKNOWN' AND event_type='TRIAL_VERIFICATION' AND trial_verification_id IS NOT NULL AND EXISTS(SELECT 1 FROM verification_tokens v WHERE v.id=email_outbox.trial_verification_id AND v.expires_at<=?)"
  ).bind(now, now).run();
  return result.meta?.changes ?? 0;
}

/**
 * Provider-neutral outbox dispatcher. A provider acceptance timeout is UNKNOWN,
 * not FAILED; UNKNOWN payloads are retained for provider-side reconciliation.
 * Retries of FAILED rows reuse the same idempotency key and encrypted payload.
 */
export async function deliverOutboxEvent(
  env: OutboxEnvironment,
  row: OutboxRow,
  sender: MailSender,
  nowEpochMillis = Date.now()
): Promise<"SENT" | "FAILED" | "UNKNOWN" | "BUSY"> {
  const now = new Date(nowEpochMillis).toISOString();
  if (row.safe_error_code === "VERIFICATION_SUPERSEDED") return "FAILED";
  const leaseUntil = new Date(nowEpochMillis + 120_000).toISOString();

  const expiredLease = await env.DB.prepare(
    "UPDATE email_outbox SET status='UNKNOWN',safe_error_code='SENDING_LEASE_EXPIRED',lease_until=NULL,updated_at=? WHERE id=? AND status='SENDING' AND lease_until<=?"
  ).bind(now, row.id, now).run();
  if ((expiredLease.meta?.changes ?? 0) > 0) return "UNKNOWN";

  const claimed = await env.DB.prepare(
    "UPDATE email_outbox SET status='SENDING',attempt_count=attempt_count+1,lease_until=?,updated_at=? WHERE id=? AND status IN ('PENDING','FAILED') AND (lease_until IS NULL OR lease_until<=?)"
  ).bind(leaseUntil, now, row.id, now).run();
  if ((claimed.meta?.changes ?? 0) !== 1) return "BUSY";

  let payload: Record<string, unknown>;
  let templateVariables: Record<string, unknown>;
  try {
    const parsedTemplateVariables: unknown = JSON.parse(row.template_variables_json || "{}");
    if (!parsedTemplateVariables || typeof parsedTemplateVariables !== "object" || Array.isArray(parsedTemplateVariables)) {
      throw new Error("OUTBOX_TEMPLATE_VARIABLES_INVALID");
    }
    templateVariables = parsedTemplateVariables as Record<string, unknown>;
    if (!env.EMAIL_OUTBOX_ENCRYPTION_KEY || !row.sensitive_payload_ciphertext || !row.sensitive_payload_nonce) {
      throw new Error("OUTBOX_PAYLOAD_UNAVAILABLE");
    }
    const plaintext = await decryptEnvelope(
      env.EMAIL_OUTBOX_ENCRYPTION_KEY,
      row.sensitive_payload_ciphertext,
      row.sensitive_payload_nonce,
      row.idempotency_key
    );
    payload = JSON.parse(plaintext) as Record<string, unknown>;
  } catch {
    await env.DB.prepare(
      "UPDATE email_outbox SET status='FAILED',safe_error_code='OUTBOX_PAYLOAD_INVALID',lease_until=NULL,updated_at=? WHERE id=? AND status='SENDING'"
    ).bind(now, row.id).run();
    return "FAILED";
  }

  let result: MailResult;
  try {
    result = await sender.send(
      { to: row.recipient_email, eventType: row.event_type, templateVariables, payload },
      row.idempotency_key
    );
  } catch {
    // The provider may have accepted the message before the connection failed.
    result = { status: "UNKNOWN", safeErrorCode: "PROVIDER_TIMEOUT_OR_UNKNOWN_ACCEPTANCE" };
  }

  if (result.status === "SENT") {
    await env.DB.prepare(
      "UPDATE email_outbox SET status='SENT',provider_message_id=?,safe_error_code=NULL,sensitive_payload_ciphertext=NULL,sensitive_payload_nonce=NULL,lease_until=NULL,sent_at=?,updated_at=? WHERE id=? AND status='SENDING'"
    ).bind(result.providerMessageId ?? null, now, now, row.id).run();
    return "SENT";
  }

  await env.DB.prepare(
    "UPDATE email_outbox SET status=?,safe_error_code=?,lease_until=NULL,updated_at=? WHERE id=? AND status='SENDING'"
  ).bind(result.status, result.safeErrorCode, now, row.id).run();
  return result.status;
}
