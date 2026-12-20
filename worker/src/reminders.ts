import { addUtcDays } from "./dates.ts";
import { getLicenseConfig } from "./config.ts";
import { encryptEnvelope, sha256, base64Url } from "./crypto.ts";

interface Statement {
  bind(...values: unknown[]): Statement;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
}
interface Database {
  prepare(sql: string): Statement;
  batch<T = unknown>(statements: Statement[]): Promise<unknown[]>;
}
interface ReminderEnvironment {
  DB: Database;
  EMAIL_OUTBOX_ENCRYPTION_KEY?: string;
}
function dayDifference(from: string, to: string): number {
  const fromDate = new Date(from + "T00:00:00.000Z");
  const toDate = new Date(to + "T00:00:00.000Z");
  if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) throw new Error("INVALID_DATE");
  return Math.round((toDate.getTime() - fromDate.getTime()) / 86_400_000);
}

/**
 * Queue due prepaid-license reminders once per license and UTC date.
 * Only commercially necessary recipient data is stored in the outbox;
 * reminder payloads contain no POS data and no license signing material.
 */
export async function queueDueLicenseReminders(
  env: ReminderEnvironment,
  nowEpochMillis = Date.now()
): Promise<number> {
  if (!env.EMAIL_OUTBOX_ENCRYPTION_KEY) return 0;
  const now = new Date(nowEpochMillis).toISOString();
  const today = now.slice(0, 10);
  const config = await getLicenseConfig(env.DB, nowEpochMillis);
  const rows = await env.DB.prepare(
    "SELECT l.id AS license_id,l.license_plan,l.issued,l.exp,l.status,c.id AS customer_id,c.email " +
    "FROM licenses l JOIN customers c ON c.id=l.customer_id " +
    "WHERE l.status='ACTIVE' AND l.license_plan IN ('TRIAL','MONTHLY','ANNUAL') AND l.exp>=?"
  ).bind(today).all<{
    license_id: string; license_plan: string; issued: string; exp: string; status: string;
    customer_id: string; email: string;
  }>();
  let queued = 0;
  for (const row of rows.results) {
    const daysUntilExp = dayDifference(today, row.exp);
    const isTrial = row.license_plan === "TRIAL";
    const schedule = isTrial ? config.reminder_trial_days : config.reminder_paid_days;
    if (!schedule.includes(daysUntilExp)) continue;
    const reminderType = (isTrial ? "TRIAL" : "PAID") + "_" + daysUntilExp + "_DAY";
    const eventType = isTrial ? "TRIAL_REMINDER" : "PAID_REMINDER";
    const key = "REMINDER:" + row.license_id + ":" + reminderType + ":" + today;
    const id = base64Url(crypto.getRandomValues(new Uint8Array(18)));
    const activeUntil = addUtcDays(row.exp, -1);
    const payload = JSON.stringify({
      plan: row.license_plan,
      days_until_exp: daysUntilExp,
      exp: row.exp,
      aktif_sampai: activeUntil
    });
    const encrypted = await encryptEnvelope(env.EMAIL_OUTBOX_ENCRYPTION_KEY, payload, key);
    const recipientHash = await sha256(row.email);
    const variables = JSON.stringify({
      template: eventType,
      plan: row.license_plan,
      daysUntilExp,
      activeUntil
    });
    const outboxId = base64Url(crypto.getRandomValues(new Uint8Array(18)));
    const reminderId = base64Url(crypto.getRandomValues(new Uint8Array(18)));
    const statements = [
      env.DB.prepare(
        "INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,trial_verification_id,template_variables_json,license_id," +
        "recipient_email,sensitive_payload_ciphertext,sensitive_payload_nonce,encryption_key_version,status,attempt_count,created_at,updated_at," +
        "dedupe_key,template,recipient_hash,payload_json_minimal,attempts) " +
        "VALUES(?,?,?, ?,NULL,?,?, ?,?,?,1,'PENDING',0,?,?,?,?,?,?,0) ON CONFLICT(idempotency_key) DO NOTHING"
      ).bind(
        outboxId, key, eventType, row.customer_id, variables, row.license_id,
        row.email, encrypted.ciphertext, encrypted.nonce, now, now,
        key, eventType, recipientHash, variables
      ),
      env.DB.prepare(
        "INSERT INTO reminders_log(id,license_id,reminder_type,scheduled_utc_date,outbox_idempotency_key,status,created_at) " +
        "SELECT ?,?,?,?,?, 'PENDING',? WHERE EXISTS(SELECT 1 FROM email_outbox WHERE idempotency_key=?) " +
        "ON CONFLICT(license_id,reminder_type,scheduled_utc_date) DO NOTHING"
      ).bind(reminderId, row.license_id, reminderType, today, key, now, key)
    ];
    const result = await env.DB.batch(statements) as Array<{ meta?: { changes?: number } }>;
    if ((result[1]?.meta?.changes ?? 0) === 1) queued++;
  }
  return queued;
}
