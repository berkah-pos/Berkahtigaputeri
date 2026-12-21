import {
  parseIdrAmount,
  readMidtransCredentials,
  verifyMidtransNotificationSignatureWithKeys,
  type MidtransNotification
} from "./midtrans.ts";
import { processStoredMidtransEvent } from "./payments.ts";

interface Statement {
  bind(...values: unknown[]): Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
interface QueryStatement {
  bind(...values: unknown[]): QueryStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
interface Database {
  prepare(sql: string): QueryStatement;
  batch<T = unknown>(statements: Statement[]): Promise<T[]>;
}
export interface MidtransWebhookEnvironment {
  DB: Database;
  MIDTRANS_ENVIRONMENT?: string;
  MIDTRANS_SANDBOX_SERVER_KEY?: string;
  MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY?: string;
  MIDTRANS_SANDBOX_CLIENT_KEY?: string;
  MIDTRANS_PRODUCTION_SERVER_KEY?: string;
  MIDTRANS_PRODUCTION_SIGNATURE_SECRET_KEY?: string;
  MIDTRANS_PRODUCTION_CLIENT_KEY?: string;
  MIDTRANS_SIGNATURE_SECRET_KEY_PREVIOUS?: string;
  MIDTRANS_MERCHANT_ID?: string;
  LICENSE_ACTIVE_KEY_VERSION?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V1?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V1?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V2?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V2?: string;
  EMAIL_OUTBOX_ENCRYPTION_KEY?: string;
  OWNER_ALERT_EMAIL?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM_ADDRESS?: string;
}
interface StoredWebhookEvent {
  id: string;
  event_key: string;
  order_id: string;
  normalized_event_json: string;
  signature_key_verified: number;
  processing_status: string;
  attempts: number;
}
const MAX_ATTEMPTS = 20;
const PROCESSING_LEASE_MS = 120_000;

function safeText(value: unknown, max = 160): string | null {
  return typeof value === "string" && value.trim()
    ? value.trim().slice(0, max)
    : null;
}
function safeAmount(value: unknown): number | null {
  return parseIdrAmount(value);
}
function normalizedRefunds(value: unknown): Array<Record<string, string | number>> {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 20).flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const row = item as Record<string, unknown>;
    const result: Record<string, string | number> = {};
    for (const key of ["refund_chargeback_id", "refund_amount", "created_at", "bank_confirmed_at"]) {
      const raw = row[key];
      if (typeof raw === "string" && raw.length <= 80) result[key] = raw;
      else if (typeof raw === "number" && Number.isSafeInteger(raw)) result[key] = raw;
    }
    return Object.keys(result).length ? [result] : [];
  });
}
function normalizedEvent(notification: MidtransNotification): Record<string, unknown> {
  const raw = notification as Record<string, unknown>;
  return {
    order_id: safeText(raw.order_id, 128),
    transaction_id: safeText(raw.transaction_id, 120),
    transaction_status: safeText(raw.transaction_status, 40)?.toLowerCase(),
    status_code: safeText(raw.status_code, 8),
    gross_amount: safeText(raw.gross_amount, 32),
    currency: safeText(raw.currency, 8)?.toUpperCase(),
    merchant_id: safeText(raw.merchant_id, 80),
    payment_type: safeText(raw.payment_type, 80)?.toLowerCase(),
    fraud_status: safeText(raw.fraud_status, 32)?.toLowerCase(),
    transaction_time: safeText(raw.transaction_time, 40),
    settlement_time: safeText(raw.settlement_time, 40),
    fee_amount: safeAmount(raw.fee_amount),
    net_amount: safeAmount(raw.net_amount),
    refund_amount: safeAmount(raw.refund_amount),
    refund_chargeback_id: safeText(raw.refund_chargeback_id, 120),
    refunds: normalizedRefunds(raw.refunds)
  };
}
function refundIdentity(event: Record<string, unknown>): string {
  const refunds = Array.isArray(event.refunds) ? event.refunds as Array<Record<string, unknown>> : [];
  const first = refunds[0] ?? {};
  return String(event.refund_chargeback_id ?? first.refund_chargeback_id ?? "");
}
function utcNow(epoch = Date.now()): string { return new Date(epoch).toISOString(); }
function retryAt(attempts: number, nowEpoch: number): string {
  const delay = Math.min(6 * 60 * 60 * 1000, 30_000 * (2 ** Math.min(attempts, 10)));
  return new Date(nowEpoch + delay).toISOString();
}
async function addReviewAlert(
  env: MidtransWebhookEnvironment,
  event: StoredWebhookEvent,
  reason: string,
  now: string
): Promise<void> {
  const id = "MIDTRANS-REVIEW:" + event.event_key;
  const payload = JSON.stringify({
    action: "MIDTRANS_NEEDS_MANUAL_REVIEW",
    target_type: "ORDER",
    target_id: event.order_id,
    event_key: event.event_key,
    reason: reason.slice(0, 160)
  });
  await env.DB.prepare(
    "INSERT INTO audit_log(id,actor_type,action,target_type,target_id,new_value_json," +
    "alert_payload_json,alert_status,alert_attempts,created_at) " +
    "VALUES(?,'SYSTEM','MIDTRANS_NEEDS_MANUAL_REVIEW','ORDER',?,?,?,'PENDING',0,?) " +
    "ON CONFLICT(id) DO NOTHING"
  ).bind(id, event.order_id, JSON.stringify({ reason: reason.slice(0, 160), event_key: event.event_key }),
    payload, now).run();
}

/** Persist an authenticated, secret-free webhook before acknowledging Midtrans. */
export async function acceptMidtransWebhook(
  env: MidtransWebhookEnvironment,
  notification: MidtransNotification,
  nowEpochMillis = Date.now()
): Promise<{ accepted: true; duplicate: boolean; event_key: string; processing_status: string }> {
  const credentials = readMidtransCredentials(env);
  const keySource = await verifyMidtransNotificationSignatureWithKeys(
    notification, credentials.signatureSecretKey, credentials.previousSignatureSecretKey
  );
  if (!keySource) throw new Error("INVALID_SIGNATURE_MIDTRANS");

  const event = normalizedEvent(notification);
  if (
    typeof event.order_id !== "string" ||
    typeof event.transaction_id !== "string" ||
    typeof event.transaction_status !== "string" ||
    typeof event.status_code !== "string" || !/^\d{3}$/.test(event.status_code) ||
    typeof event.gross_amount !== "string" || safeAmount(event.gross_amount) === null || safeAmount(event.gross_amount)! <= 0 ||
    event.currency !== "IDR" ||
    typeof event.merchant_id !== "string" ||
    !env.MIDTRANS_MERCHANT_ID || event.merchant_id !== env.MIDTRANS_MERCHANT_ID ||
    typeof event.payment_type !== "string"
  ) {
    throw new Error("MIDTRANS_NOTIFICATION_INVALID");
  }
  if (
    (event.transaction_status === "settlement" || event.transaction_status === "capture") &&
    (event.status_code !== "200" ||
      (event.fraud_status !== undefined && event.fraud_status !== null && event.fraud_status !== "accept"))
  ) {
    throw new Error("MIDTRANS_NOTIFICATION_INVALID");
  }

  // Keep this digest stable across redelivery; the signature itself is never stored.
  const material = [
    event.transaction_id,
    event.transaction_status,
    event.status_code,
    event.settlement_time ?? refundIdentity(event),
    event.refund_amount ?? ""
  ].join("\\u0000");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(material));
  const eventKey = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
  const now = utcNow(nowEpochMillis);
  const order = await env.DB.prepare("SELECT id FROM orders WHERE id=?")
    .bind(event.order_id).first<{ id: string }>();
  const initialStatus = order ? "PENDING" : "WAITING_FOR_ORDER";
  const normalizedJson = JSON.stringify({ ...event, signature_key_verified_by: keySource });

  const inserted = await env.DB.prepare(
    "INSERT OR IGNORE INTO webhook_events(id,event_key,order_id,transaction_id,transaction_status,status_code," +
    "gross_amount,payment_type,settlement_time,refund_chargeback_id,refund_amount,signature_key_verified," +
    "normalized_event_json,processing_status,attempts,next_retry_at,received_at) " +
    "VALUES(?,?,?,?,?,?,?,?,?,?,?,1,?,?,0,?,?)"
  ).bind(
    crypto.randomUUID(), eventKey, event.order_id, event.transaction_id,
    event.transaction_status, event.status_code, event.gross_amount, event.payment_type,
    event.settlement_time, refundIdentity(event) || null, event.refund_amount,
    normalizedJson, initialStatus, now, now
  ).run();

  const duplicate = (inserted.meta?.changes ?? 0) !== 1;
  const stored = await env.DB.prepare(
    "SELECT processing_status FROM webhook_events WHERE event_key=?"
  ).bind(eventKey).first<{ processing_status: string }>();
  if (!stored) throw new Error("MIDTRANS_EVENT_PERSIST_FAILED");
  return { accepted: true, duplicate, event_key: eventKey, processing_status: stored.processing_status };
}

/** Retry durable webhook work; no customer-facing request waits for Midtrans GET Status or email. */
export async function dispatchPendingMidtransEvents(
  env: MidtransWebhookEnvironment,
  limit = 10,
  fetcher: typeof fetch = fetch,
  nowEpochMillis = Date.now(),
  expectedPublicKeySha256?: string
): Promise<void> {
  const now = utcNow(nowEpochMillis);
  const rows = await env.DB.prepare(
    "SELECT id,event_key,order_id,normalized_event_json,signature_key_verified,processing_status,attempts " +
    "FROM webhook_events WHERE processing_status IN ('WAITING_FOR_ORDER','PENDING','RETRY','PROCESSING') " +
    "AND next_retry_at IS NOT NULL AND next_retry_at<=? ORDER BY received_at ASC LIMIT ?"
  ).bind(now, Math.max(1, Math.min(25, Math.trunc(limit)))).all<StoredWebhookEvent>();

  for (const event of rows.results) {
    const claimed = await env.DB.prepare(
      "UPDATE webhook_events SET processing_status='PROCESSING',attempts=attempts+1,next_retry_at=? " +
      "WHERE id=? AND processing_status=? AND next_retry_at<=? RETURNING attempts"
    ).bind(new Date(nowEpochMillis + PROCESSING_LEASE_MS).toISOString(),
      event.id, event.processing_status, now).first<{ attempts: number }>();
    if (!claimed) continue;
    const currentAttempt = claimed.attempts;

    if (event.signature_key_verified !== 1) {
      const updated = utcNow(nowEpochMillis);
      await env.DB.prepare(
        "UPDATE webhook_events SET processing_status='NEEDS_MANUAL_REVIEW',next_retry_at=NULL,processed_at=? WHERE id=?"
      ).bind(updated, event.id).run();
      await addReviewAlert(env, event, "Persisted webhook did not have a verified signature marker.", updated);
      continue;
    }

    let notification: MidtransNotification;
    try {
      notification = JSON.parse(event.normalized_event_json) as MidtransNotification;
    } catch {
      const updated = utcNow(nowEpochMillis);
      await env.DB.prepare(
        "UPDATE webhook_events SET processing_status='NEEDS_MANUAL_REVIEW',next_retry_at=NULL,processed_at=? WHERE id=?"
      ).bind(updated, event.id).run();
      await addReviewAlert(env, event, "Persisted normalized webhook JSON is invalid.", updated);
      continue;
    }

    try {
      const order = await env.DB.prepare("SELECT id FROM orders WHERE id=?")
        .bind(event.order_id).first<{ id: string }>();
      if (!order) {
        if (currentAttempt >= MAX_ATTEMPTS) {
          const updated = utcNow(nowEpochMillis);
          await env.DB.prepare(
            "UPDATE webhook_events SET processing_status='NEEDS_MANUAL_REVIEW',next_retry_at=NULL,processed_at=? WHERE id=?"
          ).bind(updated, event.id).run();
          await addReviewAlert(env, event, "Webhook remained unmatched because its order was not recorded.", updated);
        } else {
          await env.DB.prepare(
            "UPDATE webhook_events SET processing_status='WAITING_FOR_ORDER',next_retry_at=? WHERE id=?"
          ).bind(retryAt(currentAttempt, nowEpochMillis), event.id).run();
        }
        continue;
      }

      const result = await processStoredMidtransEvent(env, notification, nowEpochMillis, expectedPublicKeySha256, fetcher, event.event_key);
      const processedAt = utcNow(nowEpochMillis);
      const review = result.status === "NEEDS_MANUAL_REVIEW";
      const terminal = result.status === "REFUNDED" || result.status === "CHARGEBACK";
      await env.DB.prepare(
        "UPDATE webhook_events SET processing_status=?,next_retry_at=NULL,processed_at=? WHERE id=?"
      ).bind(review ? "NEEDS_MANUAL_REVIEW" : terminal ? "TERMINAL" : "PROCESSED",
        processedAt, event.id).run();
    } catch (error) {
      const code = error instanceof Error ? error.message : "MIDTRANS_PROCESSING_FAILED";
      const retryable = code === "MIDTRANS_STATUS_UNAVAILABLE" ||
        code === "MIDTRANS_STATUS_UNVERIFIED" ||
        code === "MIDTRANS_ORDER_NOT_FOUND";
      if (retryable && currentAttempt < MAX_ATTEMPTS) {
        await env.DB.prepare(
          "UPDATE webhook_events SET processing_status=?,next_retry_at=? WHERE id=?"
        ).bind(code === "MIDTRANS_ORDER_NOT_FOUND" ? "WAITING_FOR_ORDER" : "RETRY",
          retryAt(currentAttempt, nowEpochMillis), event.id).run();
        continue;
      }
      const processedAt = utcNow(nowEpochMillis);
      await env.DB.prepare(
        "UPDATE webhook_events SET processing_status='NEEDS_MANUAL_REVIEW',next_retry_at=NULL,processed_at=? WHERE id=?"
      ).bind(processedAt, event.id).run();
      await env.DB.prepare(
        "UPDATE orders SET payment_state='NEEDS_MANUAL_REVIEW',updated_at=? " +
        "WHERE id=? AND payment_state NOT IN ('REFUNDED','CHARGEBACK')"
      ).bind(processedAt, event.order_id).run();
      await addReviewAlert(env, event, code, processedAt);
    }
  }
}
