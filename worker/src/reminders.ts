import { base64Url, encryptEnvelope } from "./crypto.ts";
import { loadLicenseConfig } from "./config.ts";
import { addUtcDays } from "./dates.ts";

interface Statement {
  bind(...values: unknown[]): Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
interface Database {
  prepare(sql: string): Statement;
  batch<T = unknown>(statements: Statement[]): Promise<T[]>;
}
export interface ReminderEnvironment {
  DB: Database;
  EMAIL_OUTBOX_ENCRYPTION_KEY?: string;
}
interface ReminderLicense {
  id: string;
  customer_id: string;
  order_id: string | null;
  plan_term: "TRIAL" | "MONTHLY" | "ANNUAL";
  exp: string;
  hwid: string;
  email: string;
  term_days_snapshot: number | null;
  payment_state: string | null;
}
const DAY_MS = 86_400_000;

function randomId(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(18)));
}

function daysUntil(exp: string, today: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(exp) || !/^\d{4}-\d{2}-\d{2}$/.test(today)) return null;
  const expMs = Date.parse(exp + "T00:00:00.000Z");
  const todayMs = Date.parse(today + "T00:00:00.000Z");
  if (!Number.isFinite(expMs) || !Number.isFinite(todayMs)) return null;
  return Math.round((expMs - todayMs) / DAY_MS);
}

/** Enqueue daily config-driven reminders. D1 unique keys make repeated cron runs safe. */
export async function enqueueDueLicenseReminders(
  env: ReminderEnvironment,
  nowEpochMillis = Date.now()
): Promise<{ scanned: number; enqueued: number }> {
  if (!env.EMAIL_OUTBOX_ENCRYPTION_KEY) throw new Error("INVALID_ENCRYPTION_KEY");

  const loaded = await loadLicenseConfig(env, nowEpochMillis, true);
  if (!loaded.valid) throw new Error("INVALID_CONFIG");

  const config = loaded.config;
  const now = new Date(nowEpochMillis).toISOString();
  const today = now.slice(0, 10);
  const maxDays = Math.max(0, ...config.reminder_paid_days, ...config.reminder_trial_days);
  const lastReminderDate = addUtcDays(today, maxDays);

  const rows = await env.DB.prepare(
    "SELECT l.id,l.customer_id,l.order_id,l.plan_term,l.exp,l.hwid,l.term_days_snapshot," +
    "c.email,o.payment_state FROM licenses l " +
    "JOIN customers c ON c.id=l.customer_id LEFT JOIN orders o ON o.id=l.order_id " +
    "WHERE l.status='ACTIVE' AND l.exp>=? AND l.exp<=? " +
    "ORDER BY l.exp,l.id"
  ).bind(today, lastReminderDate).all<ReminderLicense>();

  let enqueued = 0;
  for (const license of rows.results) {
    const trial = license.plan_term === "TRIAL";

    if (trial) {
      const converted = await env.DB.prepare(
        "SELECT 1 AS found FROM licenses p JOIN orders po ON po.id=p.order_id " +
        "WHERE p.hwid=? AND p.plan_term IN ('MONTHLY','ANNUAL') " +
        "AND po.payment_state='PAID' AND p.status='ACTIVE' LIMIT 1"
      ).bind(license.hwid).first<{ found: number }>();
      if (converted) continue;
    } else if (license.payment_state !== "PAID") {
      // This also excludes full/partial refunds, chargebacks and manual-review orders.
      continue;
    }

    const daysRemaining = daysUntil(license.exp, today);
    if (daysRemaining === null) continue;

    const schedule = trial ? config.reminder_trial_days : config.reminder_paid_days;
    if (!schedule.includes(daysRemaining)) continue;

    const reminderType = trial ? "TRIAL" : "PAID";
    const idempotencyKey = "LICENSE_REMINDER:" + license.id + ":" + reminderType + ":" + today;
    const payload = {
      reminderType,
      plan: license.plan_term,
      orderId: license.order_id,
      termDays: license.term_days_snapshot,
      daysRemaining,
      exp: license.exp,
      aktifSampai: addUtcDays(license.exp, -1),
      reminderDateUtc: today
    };
    const encrypted = await encryptEnvelope(
      env.EMAIL_OUTBOX_ENCRYPTION_KEY,
      JSON.stringify(payload),
      idempotencyKey
    );

    const results = await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,trial_verification_id," +
        "template_variables_json,license_id,order_id,recipient_email,sensitive_payload_ciphertext," +
        "sensitive_payload_nonce,encryption_key_version,status,attempt_count,created_at,updated_at) " +
        "VALUES(?,?,'LICENSE_REMINDER',?,NULL,?,?,?,?,?,?,1,'PENDING',0,?,?) " +
        "ON CONFLICT(idempotency_key) DO NOTHING"
      ).bind(
        randomId(),
        idempotencyKey,
        license.customer_id,
        JSON.stringify({ template: "LICENSE_REMINDER", reminderType }),
        license.id,
        license.order_id,
        license.email,
        encrypted.ciphertext,
        encrypted.nonce,
        now,
        now
      ),
      env.DB.prepare(
        "INSERT INTO reminders_log(id,license_id,reminder_type,scheduled_utc_date,reminder_date_utc," +
        "outbox_idempotency_key,status,created_at) " +
        "SELECT ?,?,?,?,?,?,'PENDING',? FROM email_outbox WHERE idempotency_key=? " +
        "ON CONFLICT(license_id,reminder_type,reminder_date_utc) DO NOTHING"
      ).bind(
        randomId(),
        license.id,
        reminderType,
        today,
        today,
        idempotencyKey,
        now,
        idempotencyKey
      )
    ]);

    if ((results[1]?.meta?.changes ?? 0) === 1) enqueued++;
  }

  return { scanned: rows.results.length, enqueued };
}
