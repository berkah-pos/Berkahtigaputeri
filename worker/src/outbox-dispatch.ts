import { deliverOutboxEvent, type OutboxRow } from "./outbox.ts";
import { createResendMailSender } from "./resend.ts";

interface QueryStatement {
  bind(...values: unknown[]): QueryStatement;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
interface DispatchDatabase {
  prepare(sql: string): QueryStatement;
}
export interface DispatchEnvironment {
  DB: DispatchDatabase;
  EMAIL_OUTBOX_ENCRYPTION_KEY?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM_ADDRESS?: string;
}

export async function dispatchPendingOutbox(
  env: DispatchEnvironment,
  limit = 10,
  fetcher: typeof fetch = fetch
): Promise<void> {
  if (!env.EMAIL_OUTBOX_ENCRYPTION_KEY || !env.RESEND_API_KEY || !env.RESEND_FROM_ADDRESS) return;
  const rows = await env.DB.prepare(
    "SELECT id,idempotency_key,event_type,trial_verification_id,template_variables_json,recipient_email,sensitive_payload_ciphertext,sensitive_payload_nonce,status,safe_error_code,attempt_count " +
    "FROM email_outbox WHERE status IN ('PENDING','FAILED') " +
    "AND event_type IN ('TRIAL_VERIFICATION','TRIAL_WELCOME','PAID_LICENSE','LICENSE_RESEND','TRIAL_REMINDER','PAID_REMINDER','ADMIN_ALERT') " +
    "AND (event_type<>'TRIAL_VERIFICATION' OR EXISTS (" +
    "SELECT 1 FROM verification_tokens v WHERE email_outbox.idempotency_key LIKE 'TRIAL_VERIFICATION:' || v.id || ':%' " +
    "AND v.status='PENDING' AND v.token_expires_at>? AND v.expires_at>?)) " +
    "ORDER BY created_at ASC LIMIT ?"
  ).bind(new Date().toISOString(), new Date().toISOString(), Math.max(1, Math.min(25, Math.trunc(limit)))).all<OutboxRow>();
  const sender = createResendMailSender(env, fetcher);
  for (const row of rows.results) {
    const result = await deliverOutboxEvent(env, row, sender);
    if (row.event_type === "TRIAL_VERIFICATION" && result !== "BUSY") {
      const parts = row.idempotency_key.split(":");
      const pendingId = parts.length === 3 ? parts[1] : "";
      if (pendingId) {
        await env.DB.prepare(
          "UPDATE verification_tokens SET delivery_state=? WHERE id=?"
        ).bind(result, pendingId).run();
      }
    }
    if ((row.event_type === "TRIAL_REMINDER" || row.event_type === "PAID_REMINDER") && result !== "BUSY") {
      const delivered = result === "SENT";
      await env.DB.prepare(
        "UPDATE reminders_log SET status=?,delivered_at=CASE WHEN ? THEN ? ELSE delivered_at END " +
        "WHERE outbox_idempotency_key=?"
      ).bind(result, delivered ? 1 : 0, delivered ? new Date().toISOString() : null, row.idempotency_key).run();
    }
  }
}
