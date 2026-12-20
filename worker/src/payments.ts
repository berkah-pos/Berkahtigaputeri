import { base64Url, encryptEnvelope, sha256, signLicense } from "./crypto.ts";
import { addUtcDays } from "./dates.ts";
import { getLicenseConfig } from "./config.ts";
import { queueAlert } from "./admin.ts";
import { readMidtransCredentials, createSnapTransaction, parseIdrAmount, verifyMidtransNotificationSignature, fetchMidtransTransactionStatus, classifyMidtransStatus, type MidtransNotification, type MidtransStatus } from "./midtrans.ts";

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
export interface PaymentsEnvironment {
  DB: Database;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64?: string;
  LICENSE_ACTIVE_KEY_VERSION?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V1?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V1?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V2?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V2?: string;
  EMAIL_OUTBOX_ENCRYPTION_KEY?: string;
  MIDTRANS_ENVIRONMENT?: string;
  MIDTRANS_SANDBOX_SERVER_KEY?: string;
  MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY?: string;
  MIDTRANS_SIGNATURE_SECRET_KEY_PREVIOUS?: string;
  MIDTRANS_SANDBOX_CLIENT_KEY?: string;
  MIDTRANS_PRODUCTION_SERVER_KEY?: string;
  MIDTRANS_PRODUCTION_SIGNATURE_SECRET_KEY?: string;
  MIDTRANS_PRODUCTION_CLIENT_KEY?: string;
  MIDTRANS_MERCHANT_ID?: string;
  OWNER_ALERT_EMAIL?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM_ADDRESS?: string;
}
export interface NewOrderInput {
  email: string;
  hwid: string;
  term: "MONTHLY" | "ANNUAL";
  storeName?: string;
  whatsapp?: string;
}
interface OrderRow {
  id: string;
  customer_id: string;
  email: string;
  hwid: string;
  store_name: string;
  whatsapp: string;
  email_verified_at: string | null;
  term: "MONTHLY" | "ANNUAL";
  price_snapshot: number;
  term_days_snapshot: number;
  grace_days_snapshot: number;
  currency: string;
  payment_state: string;
  payment_status: string;
  snap_state: string;
  snap_token: string | null;
  snap_redirect_url: string | null;
  provider_transaction_id: string | null;
  provider_status: string | null;
  settlement_at: string | null;
  merchant_order_id: string;
  updated_at: string;
}
interface WebhookEventRow {
  id: string;
  event_key: string;
  order_id: string | null;
  normalized_event_json: string;
  processing_status: string;
  attempts: number;
}
interface BatchResult { meta?: { changes?: number }; }
export interface ApiResult { body: Record<string, unknown>; status: number; }
const encoder = new TextEncoder();
function randomBytes(length: number): Uint8Array { return crypto.getRandomValues(new Uint8Array(length)); }
function nowIso(epoch = Date.now()): string { return new Date(epoch).toISOString(); }
function dateFromTimestamp(value: unknown, fallback: string): string {
  if (typeof value !== "string" || !value) return fallback;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return fallback;
  return parsed.toISOString().slice(0, 10);
}
function safeText(value: unknown, max = 120): string | null {
  return typeof value === "string" && value.length > 0 ? value.slice(0, max) : null;
}
function error(code: string, message: string, status: number): ApiResult {
  return { body: { error: code, message }, status };
}
function success(data: Record<string, unknown>, status = 200): ApiResult {
  return { body: data, status };
}
function invoiceId(): string {
  return "BTP-" + base64Url(randomBytes(18));
}
function stateFromProvider(status: string): "PENDING" | "EXPIRED" | "CANCELLED" | "DENIED" | "REFUNDED" | "CHARGEBACK" | "PARTIAL_REFUND" | "PARTIAL_CHARGEBACK" | "NEEDS_MANUAL_REVIEW" {
  switch (status.toLowerCase()) {
    case "expire": return "EXPIRED";
    case "cancel": return "CANCELLED";
    case "deny":
    case "failure": return "DENIED";
    case "refund": return "REFUNDED";
    case "chargeback": return "CHARGEBACK";
    case "partial_refund": return "PARTIAL_REFUND";
    case "partial_chargeback": return "PARTIAL_CHARGEBACK";
    default: return "PENDING";
  }
}
function legacyPaymentStatus(state: string): "PENDING" | "PAID" | "EXPIRED" | "FAILED" {
  if (state === "PAID") return "PAID";
  if (state === "EXPIRED") return "EXPIRED";
  if (state === "PENDING") return "PENDING";
  return "FAILED";
}
function statusNeedsManualReview(orderState: string, providerStatus: string): boolean {
  const reversals = new Set(["refund", "chargeback", "partial_refund", "partial_chargeback", "cancel", "deny", "failure"]);
  return orderState === "REFUNDED" || orderState === "CHARGEBACK" || reversals.has(orderState.toLowerCase()) ||
    (orderState === "PAID" && reversals.has(providerStatus.toLowerCase()));
}

/** Server-owned pricing: amount and term days are frozen into the order at creation. */
export async function createPaidOrder(
  env: PaymentsEnvironment,
  input: NewOrderInput,
  idempotencyKey: string,
  nowEpochMillis = Date.now(),
  fetcher: typeof fetch = fetch
): Promise<ApiResult> {
  if (!/^[A-Za-z0-9._~-]{16,128}$/.test(idempotencyKey)) return error("INVALID_FORMAT", "Idempotency-Key tidak valid.", 400);
  if (!/^[0-9a-f]{64}$/.test(input.hwid) || !["MONTHLY", "ANNUAL"].includes(input.term)) {
    return error("INVALID_FORMAT", "Data pesanan tidak valid.", 400);
  }
  const config = await getLicenseConfig(env.DB, nowEpochMillis);
  const credentials = readMidtransCredentials(env);
  if (!credentials.merchantId) throw new Error("MIDTRANS_CREDENTIALS_UNAVAILABLE");
  const keyHash = await sha256(idempotencyKey);
  const existing = await env.DB.prepare(
    "SELECT o.id,o.customer_id,c.email,c.hwid,c.store_name,c.whatsapp,c.email_verified_at,o.term,o.price_snapshot,o.term_days_snapshot," +
    "o.grace_days_snapshot,o.currency,o.payment_state,o.payment_status,o.snap_state,o.snap_token,o.snap_redirect_url," +
    "o.provider_transaction_id,o.provider_status,o.settlement_at,o.merchant_order_id,o.updated_at " +
    "FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.idempotency_key=?"
  ).bind(keyHash).first<OrderRow>();

  if (existing) {
    if (existing.email !== input.email || existing.hwid !== input.hwid || existing.term !== input.term ||
        existing.store_name !== (input.storeName ?? "") || existing.whatsapp !== (input.whatsapp ?? "")) {
      return error("IDEMPOTENCY_CONFLICT", "Idempotency-Key telah digunakan untuk data pesanan yang berbeda.", 409);
    }
    const token = base64Url(randomBytes(32));
    const tokenHash = await sha256(token);
    const expires = new Date(nowEpochMillis + 24 * 60 * 60_000).toISOString();
    await env.DB.prepare(
      "UPDATE orders SET receipt_token_hash=?,receipt_token_expires_at=? WHERE id=?"
    ).bind(tokenHash, expires, existing.id).run();
    return checkoutResponse(env, existing, token, credentials, fetcher, nowEpochMillis);
  }

  const storeName = (input.storeName ?? "").trim().slice(0, 120);
  const whatsapp = (input.whatsapp ?? "").trim().slice(0, 30);
  const now = nowIso(nowEpochMillis);
  await env.DB.prepare(
    "INSERT INTO customers(id,store_name,email,whatsapp,hwid,created_at,updated_at) VALUES(?,?,?,?,?,?,?) " +
    "ON CONFLICT(email,hwid) DO UPDATE SET store_name=excluded.store_name,whatsapp=excluded.whatsapp,updated_at=excluded.updated_at"
  ).bind(base64Url(randomBytes(18)), storeName, input.email, whatsapp, input.hwid, now, now).run();
  const customer = await env.DB.prepare(
    "SELECT id,email,hwid FROM customers WHERE email=? AND hwid=?"
  ).bind(input.email, input.hwid).first<{ id: string; email: string; hwid: string }>();
  if (!customer) throw new Error("CUSTOMER_WRITE_FAILED");
  const price = input.term === "MONTHLY" ? config.price_monthly : config.price_annual;
  const termDays = input.term === "MONTHLY" ? config.monthly_days : config.annual_days;
  const amountLegacy = input.term === "MONTHLY" ? 99_900 : 999_000;
  const id = invoiceId();
  const merchantOrderId = id;
  const now = nowIso(nowEpochMillis);
  const receiptToken = base64Url(randomBytes(32));
  const receiptHash = await sha256(receiptToken);
  const receiptExpires = new Date(nowEpochMillis + 24 * 60 * 60_000).toISOString();
  const configSnapshot = JSON.stringify({
    price_monthly: config.price_monthly, price_annual: config.price_annual,
    monthly_days: config.monthly_days, annual_days: config.annual_days,
    grace_days: config.grace_days
  });
  await env.DB.prepare(
    "INSERT INTO orders(id,customer_id,term,amount_rupiah,currency,payment_status,created_at,updated_at," +
    "idempotency_key,price_snapshot,term_days_snapshot,grace_days_snapshot,payment_state,merchant_order_id," +
    "receipt_token_hash,receipt_token_expires_at,config_snapshot_json,snap_state) " +
    "VALUES(?,?,?,?,'IDR','PENDING',?,?,?,?,?,?,'PENDING',?,?,?,?,'NOT_CREATED')"
  ).bind(
    id, customer.id, input.term, amountLegacy, now, now, keyHash, price, termDays, config.grace_days,
    merchantOrderId, receiptHash, receiptExpires, configSnapshot
  ).run();

  const order = await env.DB.prepare(
    "SELECT o.id,o.customer_id,c.email,c.hwid,c.store_name,c.whatsapp,c.email_verified_at,o.term,o.price_snapshot,o.term_days_snapshot," +
    "o.grace_days_snapshot,o.currency,o.payment_state,o.payment_status,o.snap_state,o.snap_token,o.snap_redirect_url," +
    "o.provider_transaction_id,o.provider_status,o.settlement_at,o.merchant_order_id,o.updated_at " +
    "FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.id=?"
  ).bind(id).first<OrderRow>();
  if (!order) throw new Error("ORDER_WRITE_FAILED");
  return checkoutResponse(env, order, receiptToken, credentials, fetcher, nowEpochMillis);
}

async function checkoutResponse(
  env: PaymentsEnvironment,
  order: OrderRow,
  receiptToken: string,
  credentials: ReturnType<typeof readMidtransCredentials>,
  fetcher: typeof fetch,
  nowEpochMillis: number
): Promise<ApiResult> {
  if (order.snap_state === "READY" && order.snap_token && order.snap_redirect_url) {
    return success({
      order_id: order.id,
      payment_state: order.payment_state,
      price_snapshot: order.price_snapshot,
      term_days_snapshot: order.term_days_snapshot,
      currency: order.currency,
      snap_token: order.snap_token,
      redirect_url: order.snap_redirect_url,
      client_key: credentials.clientKey,
      environment: credentials.environment,
      receipt_token: receiptToken
    }, 200);
  }
  if (order.snap_state === "CREATING" || order.snap_state === "CREATE_UNKNOWN" || order.snap_state === "CREATE_FAILED") {
    return error(order.snap_state === "CREATE_FAILED" ? "MIDTRANS_STATUS_UNVERIFIED" : "MIDTRANS_STATUS_UNVERIFIED",
      "Status pembuatan sesi pembayaran sedang diperiksa. Gunakan halaman status pesanan.", 409);
  }

  const now = nowIso(nowEpochMillis);
  const claim = await env.DB.prepare(
    "UPDATE orders SET snap_state='CREATING',updated_at=? WHERE id=? AND snap_state='NOT_CREATED' RETURNING id"
  ).bind(now, order.id).first<{ id: string }>();
  if (!claim) return error("MIDTRANS_STATUS_UNVERIFIED", "Sesi pembayaran sedang dibuat. Coba periksa status pesanan.", 409);

  try {
    const snap = await createSnapTransaction(credentials, {
      orderId: order.merchant_order_id,
      term: order.term,
      termDaysSnapshot: order.term_days_snapshot,
      priceSnapshot: order.price_snapshot,
      email: order.email,
      storeName: order.store_name,
      whatsapp: order.whatsapp
    }, fetcher);
    await env.DB.prepare(
      "UPDATE orders SET snap_state='READY',snap_token=?,snap_redirect_url=?,provider_status='pending',updated_at=? WHERE id=? AND snap_state='CREATING'"
    ).bind(snap.token, snap.redirectUrl, nowIso(), order.id).run();
    return success({
      order_id: order.id,
      payment_state: order.payment_state,
      price_snapshot: order.price_snapshot,
      term_days_snapshot: order.term_days_snapshot,
      currency: order.currency,
      snap_token: snap.token,
      redirect_url: snap.redirectUrl,
      client_key: snap.clientKey,
      environment: snap.environment,
      receipt_token: receiptToken
    }, 201);
  } catch (cause) {
    const unknown = cause instanceof Error && cause.message === "MIDTRANS_SNAP_RESULT_UNKNOWN";
    await env.DB.prepare(
      "UPDATE orders SET snap_state=?,provider_status=?,updated_at=? WHERE id=? AND snap_state='CREATING'"
    ).bind(unknown ? "CREATE_UNKNOWN" : "CREATE_FAILED", unknown ? "SNAP_CREATE_UNKNOWN" : "SNAP_CREATE_FAILED", nowIso(), order.id).run();
    throw cause;
  }
}

export async function readOrderStatus(
  env: PaymentsEnvironment,
  orderId: string,
  receiptToken: string | null,
  now = nowIso()
): Promise<ApiResult> {
  if (!orderId || orderId.length > 100 || !receiptToken || !/^[A-Za-z0-9_-]{43}$/.test(receiptToken)) {
    return error("ORDER_NOT_FOUND", "Pesanan tidak ditemukan.", 404);
  }
  const tokenHash = await sha256(receiptToken);
  const row = await env.DB.prepare(
    "SELECT o.id,o.term,o.price_snapshot,o.term_days_snapshot,o.currency,o.payment_state,o.provider_status," +
    "o.payment_method,o.settlement_at,o.snap_state,o.receipt_token_expires_at," +
    "c.email_verified_at FROM orders o JOIN customers c ON c.id=o.customer_id " +
    "WHERE o.id=? AND o.receipt_token_hash=? AND o.receipt_token_expires_at>?"
  ).bind(orderId, tokenHash, now).first<{
    id: string; term: string; price_snapshot: number; term_days_snapshot: number; currency: string;
    payment_state: string; provider_status: string | null; payment_method: string | null;
    settlement_at: string | null; snap_state: string; receipt_token_expires_at: string;
    email_verified_at: string | null;
  }>();
  if (!row) return error("ORDER_NOT_FOUND", "Pesanan tidak ditemukan.", 404);
  const license = await env.DB.prepare(
    "SELECT license_file,exp,status FROM licenses WHERE order_id=?"
  ).bind(orderId).first<{ license_file: string; exp: string; status: string }>();
  const outbox = await env.DB.prepare(
    "SELECT status FROM email_outbox WHERE order_id=? AND event_type='PAID_LICENSE' ORDER BY created_at DESC LIMIT 1"
  ).bind(orderId).first<{ status: string }>();
  const isCurrentPaid = row.payment_state === "PAID" &&
    license?.status === "ACTIVE" && !!license.license_file;
  return success({
    order_id: row.id,
    payment_state: row.payment_state,
    term: row.term,
    price_snapshot: row.price_snapshot,
    term_days_snapshot: row.term_days_snapshot,
    currency: row.currency,
    payment_method: row.payment_method,
    settlement_time: row.settlement_at,
    aktif_sampai: isCurrentPaid && license ? addUtcDays(license.exp, -1) : null,
    license_token: isCurrentPaid ? license?.license_file : null,
    email_delivery_status: outbox?.status ?? "NOT_QUEUED"
  });
}

/** Verify signed webhook then persist a normalized event for asynchronous processing. */
export async function acceptMidtransWebhook(
  env: PaymentsEnvironment,
  notification: MidtransNotification,
  nowEpochMillis = Date.now()
): Promise<ApiResult> {
  const credentials = readMidtransCredentials(env);
  if (!credentials.merchantId) throw new Error("MIDTRANS_CREDENTIALS_UNAVAILABLE");
  if (!await verifyMidtransNotificationSignature(
    notification, credentials.signatureSecretKey, credentials.previousSignatureSecretKey
  )) return error("INVALID_SIGNATURE_MIDTRANS", "Signature notifikasi pembayaran tidak valid.", 401);
  const required = ["order_id", "transaction_id", "status_code", "transaction_status", "gross_amount", "payment_type", "currency", "merchant_id"] as const;
  if (required.some(key => typeof notification[key] !== "string" || String(notification[key]).length === 0)) {
    return error("INVALID_FORMAT", "Field notifikasi pembayaran tidak lengkap.", 400);
  }
  if (notification.currency !== "IDR" || notification.merchant_id !== credentials.merchantId) {
    return error("INVALID_SIGNATURE_MIDTRANS", "Identitas merchant atau mata uang tidak cocok.", 401);
  }
  const normalized = {
    order_id: notification.order_id,
    transaction_id: notification.transaction_id,
    status_code: notification.status_code,
    transaction_status: notification.transaction_status,
    fraud_status: notification.fraud_status ?? null,
    gross_amount: notification.gross_amount,
    currency: notification.currency,
    merchant_id: notification.merchant_id,
    payment_type: notification.payment_type,
    transaction_time: notification.transaction_time ?? null,
    settlement_time: notification.settlement_time ?? null,
    fee_amount: notification.fee_amount ?? null,
    net_amount: notification.net_amount ?? null,
    refund_amount: notification.refund_amount ?? null,
    refund_transaction_id: notification.refund_transaction_id ?? null
  };
  const eventKey = await sha256([
    normalized.transaction_id, normalized.transaction_status, normalized.status_code,
    normalized.settlement_time ?? "", normalized.refund_transaction_id ?? "", normalized.refund_amount ?? ""
  ].join("|"));
  const now = nowIso(nowEpochMillis);
  const order = await env.DB.prepare("SELECT id FROM orders WHERE merchant_order_id=?").bind(normalized.order_id)
    .first<{ id: string }>();
  await env.DB.prepare(
    "INSERT INTO webhook_events(id,event_key,order_id,transaction_id,transaction_status,status_code,gross_amount,payment_type," +
    "settlement_time,refund_chargeback_id,signature_key_verified,normalized_event_json,processing_status,attempts,received_at) " +
    "VALUES(?,?,?,?,?,?,?,?,?,?,1,?,'RECEIVED',0,?) ON CONFLICT(event_key) DO NOTHING"
  ).bind(
    base64Url(randomBytes(18)), eventKey, order?.id ?? null, normalized.transaction_id,
    normalized.transaction_status, normalized.status_code, normalized.gross_amount, normalized.payment_type,
    normalized.settlement_time, normalized.refund_transaction_id, JSON.stringify(normalized), now
  ).run();
  return success({ accepted: true }, 202);
}

async function markEventRetry(
  env: PaymentsEnvironment,
  event: WebhookEventRow,
  code: string,
  nowEpochMillis: number,
  manual = false
): Promise<void> {
  const attempts = event.attempts + 1;
  const terminal = manual || attempts >= 8;
  const next = new Date(nowEpochMillis + Math.min(60 * 60_000, 30_000 * (2 ** Math.min(attempts, 7)))).toISOString();
  await env.DB.prepare(
    "UPDATE webhook_events SET processing_status=?,attempts=?,next_retry_at=?,safe_error_code=?," +
    "processed_at=CASE WHEN ? THEN ? ELSE NULL END WHERE id=? AND processing_status IN ('RECEIVED','RETRY','WAITING_FOR_ORDER')"
  ).bind(terminal ? "NEEDS_MANUAL_REVIEW" : "RETRY", attempts, terminal ? null : next, code, terminal ? 1 : 0,
    terminal ? nowIso(nowEpochMillis) : null, event.id).run();
  if (terminal) {
    await env.DB.prepare(
      "INSERT INTO audit_log(id,actor_type,event_type,target_type,target_id_hash,metadata_json,created_at) " +
      "VALUES(?, 'SYSTEM','WEBHOOK_NEEDS_MANUAL_REVIEW','WEBHOOK_EVENT',?,?,?)"
    ).bind(base64Url(randomBytes(18)), await sha256(event.id), JSON.stringify({ code, attempts }), nowIso(nowEpochMillis)).run();
    if (env.OWNER_ALERT_EMAIL && env.EMAIL_OUTBOX_ENCRYPTION_KEY) {
      await queueAlert(
        env, "WEBHOOK_NEEDS_MANUAL_REVIEW", "SYSTEM", null,
        { event_id_hash: await sha256(event.id), safe_error_code: code, attempts },
        "unknown", await sha256("webhook-event:" + event.id)
      ).catch(() => undefined);
    }
  }
}

async function issuePaidLicence(
  env: PaymentsEnvironment,
  order: OrderRow,
  confirmed: MidtransStatus,
  nowEpochMillis: number
): Promise<void> {
  if (!env.EMAIL_OUTBOX_ENCRYPTION_KEY) throw new Error("INVALID_CONFIG");
  const settlementAt = dateFromTimestamp(confirmed.settlement_time ?? confirmed.transaction_time, nowIso(nowEpochMillis));
  const latest = await env.DB.prepare(
    "SELECT MAX(exp) AS exp FROM licenses WHERE customer_id=? AND hwid=? AND status='ACTIVE' " +
    "AND entitlement_type IN ('TRIAL','PAID') AND license_plan IN ('TRIAL','MONTHLY','ANNUAL')"
  ).bind(order.customer_id, order.hwid).first<{ exp: string | null }>();
  const base = latest?.exp && latest.exp > settlementAt ? latest.exp : settlementAt;
  const exp = addUtcDays(base, order.term_days_snapshot);
  const plan = order.term;
  const version = Number(env.LICENSE_ACTIVE_KEY_VERSION ?? "1");
  const signed = await signLicense(env, {
    v: version as 1 | 2,
    email: order.email,
    hwid: order.hwid,
    plan,
    modules: ["COMPLETE"],
    issued: settlementAt,
    exp
  });
  const now = nowIso(nowEpochMillis);
  const configSnapshot = JSON.stringify({
    price_snapshot: order.price_snapshot,
    term_days_snapshot: order.term_days_snapshot,
    grace_days_snapshot: order.grace_days_snapshot
  });
  const licenseId = base64Url(randomBytes(18));
  const outboxId = base64Url(randomBytes(18));
  const outboxKey = "PAID_LICENSE:" + order.id;
  const recipientHash = await sha256(order.email);
  const templateVariables = JSON.stringify({ template: "PAID_LICENSE", licenseId, orderId: order.id });
  const payload = {
    license: signed.file,
    orderId: order.merchant_order_id,
    term: order.term,
    termDaysSnapshot: order.term_days_snapshot,
    amountRupiah: order.price_snapshot,
    settlementTime: typeof confirmed.settlement_time === "string" ? confirmed.settlement_time : now,
    paymentMethod: typeof confirmed.payment_type === "string" ? confirmed.payment_type : null,
    feeAmount: parseIdrAmount(confirmed.fee_amount),
    netAmount: parseIdrAmount(confirmed.net_amount)
  };
  const encrypted = await encryptEnvelope(env.EMAIL_OUTBOX_ENCRYPTION_KEY, JSON.stringify(payload), outboxKey);
  const batch = [
    env.DB.prepare(
      "UPDATE orders SET payment_state='PAID',payment_status='PAID',provider_status=?,provider_transaction_id=?,payment_method=?," +
      "provider_transaction_time=?,settlement_at=?,fee_amount=?,net_amount=?,fee_source='MIDTRANS_GET_STATUS',updated_at=? " +
      "WHERE id=? AND payment_state='PENDING'"
    ).bind(
      String(confirmed.transaction_status), String(confirmed.transaction_id), String(confirmed.payment_type),
      confirmed.transaction_time ?? now, confirmed.settlement_time ?? now,
      parseIdrAmount(confirmed.fee_amount), parseIdrAmount(confirmed.net_amount), now, order.id
    ),
    env.DB.prepare(
      "INSERT INTO licenses(id,customer_id,order_id,payload,license_file,plan,modules,issued,exp,status,entitlement_type,created_at,hwid,license_plan,trial_days_snapshot,grace_days_snapshot,config_snapshot_json) " +
      "SELECT ?,?,o.id,?,?,'COMPLETE','[\"COMPLETE\"]',?,?,'ACTIVE','PAID',?,?,?,NULL,?,? FROM orders o " +
      "WHERE o.id=? AND o.payment_state='PAID' AND NOT EXISTS(SELECT 1 FROM licenses WHERE order_id=o.id) ON CONFLICT(order_id) DO NOTHING"
    ).bind(licenseId, order.customer_id, signed.canonical, signed.file, settlementAt, exp, now, order.hwid, order.term,
      order.grace_days_snapshot, configSnapshot, order.id),
    env.DB.prepare(
      "INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,trial_verification_id,template_variables_json,license_id,order_id,recipient_email," +
      "sensitive_payload_ciphertext,sensitive_payload_nonce,encryption_key_version,status,attempt_count,created_at,updated_at," +
      "dedupe_key,template,recipient_hash,payload_json_minimal,attempts) " +
      "SELECT ?,?,'PAID_LICENSE',o.customer_id,NULL,?,?,?,c.email,?,?,1,'PENDING',0,?,?,?,?,?,?,0 " +
      "FROM orders o JOIN customers c ON c.id=o.customer_id JOIN licenses l ON l.order_id=o.id WHERE o.id=? " +
      "ON CONFLICT(idempotency_key) DO NOTHING"
    ).bind(outboxId, outboxKey, templateVariables, licenseId, order.id, encrypted.ciphertext, encrypted.nonce,
      now, now, outboxKey, "PAID_LICENSE", recipientHash, templateVariables, order.id)
  ];
  const results = await env.DB.batch(batch) as BatchResult[];
  if ((results[1]?.meta?.changes ?? 0) !== 1) {
    const already = await env.DB.prepare("SELECT id FROM licenses WHERE order_id=?").bind(order.id).first<{ id: string }>();
    if (already) return;
    throw new Error("LICENSE_ISSUANCE_FAILED");
  }
}

async function updateNonPaidState(
  env: PaymentsEnvironment,
  order: OrderRow,
  state: string,
  status: string,
  nowEpochMillis: number
): Promise<void> {
  if (state === "PAID") return;
  const nextState = stateFromProvider(status);
  if (order.payment_state === "REFUNDED" || order.payment_state === "CHARGEBACK" || order.payment_state === "NEEDS_MANUAL_REVIEW") {
    if (state === "PAID") {
      await markManualReview(env, order, "LATE_PAYMENT_CONFLICT", nowEpochMillis);
    }
    return;
  }
  if (order.payment_state === "PAID" &&
      ["PENDING", "EXPIRED", "CANCELLED", "DENIED"].includes(nextState)) {
    await env.DB.batch([
      env.DB.prepare("UPDATE orders SET payment_state='NEEDS_MANUAL_REVIEW',payment_status='PAID',provider_status=?,updated_at=? WHERE id=? AND payment_state='PAID'")
        .bind(status, nowIso(nowEpochMillis), order.id),
      env.DB.prepare("UPDATE licenses SET status='NEEDS_MANUAL_REVIEW' WHERE order_id=? AND status='ACTIVE'")
        .bind(order.id)
    ]);
    await markManualReview(env, order, "PAYMENT_STATUS_REVERSAL_CONFLICT", nowEpochMillis);
    return;
  }
  if (nextState === "PARTIAL_REFUND" || nextState === "PARTIAL_CHARGEBACK") {
    await env.DB.batch([
      env.DB.prepare("UPDATE orders SET payment_state='NEEDS_MANUAL_REVIEW',provider_status=?,payment_status='PAID',updated_at=? WHERE id=?")
        .bind(status, nowIso(nowEpochMillis), order.id),
      env.DB.prepare("UPDATE licenses SET status='NEEDS_MANUAL_REVIEW' WHERE order_id=? AND status='ACTIVE'")
        .bind(order.id)
    ]);
    await markManualReview(env, order, nextState, nowEpochMillis);
    return;
  }
  const paymentStatus = legacyPaymentStatus(nextState);
  await env.DB.prepare(
    "UPDATE orders SET payment_state=?,payment_status=?,provider_status=?,provider_transaction_id=COALESCE(provider_transaction_id,?)," +
    "payment_method=COALESCE(?,payment_method),provider_transaction_time=COALESCE(?,provider_transaction_time),updated_at=? " +
    "WHERE id=? AND payment_state NOT IN ('REFUNDED','CHARGEBACK','NEEDS_MANUAL_REVIEW')"
  ).bind(nextState, paymentStatus, status, order.provider_transaction_id, order.id).run();
  if (nextState === "REFUNDED" || nextState === "CHARGEBACK") {
    await env.DB.prepare("UPDATE licenses SET status=? WHERE order_id=? AND status='ACTIVE'")
      .bind(nextState, order.id).run();
  }
}
async function markManualReview(
  env: PaymentsEnvironment,
  order: OrderRow,
  reason: string,
  nowEpochMillis: number
): Promise<void> {
  const now = nowIso(nowEpochMillis);
  await env.DB.prepare(
    "UPDATE orders SET payment_state=CASE WHEN payment_state IN ('REFUNDED','CHARGEBACK') THEN payment_state ELSE 'NEEDS_MANUAL_REVIEW' END,updated_at=? WHERE id=?"
  ).bind(now, order.id).run();
  await env.DB.prepare(
    "INSERT INTO audit_log(id,actor_type,event_type,target_type,target_id_hash,metadata_json,created_at) VALUES(?,'SYSTEM','PAYMENT_NEEDS_MANUAL_REVIEW','ORDER',?,?,?)"
  ).bind(base64Url(randomBytes(18)), await sha256(order.id), JSON.stringify({ reason }), now).run();
  if (env.OWNER_ALERT_EMAIL && env.EMAIL_OUTBOX_ENCRYPTION_KEY) {
    await queueAlert(
      env, "PAYMENT_NEEDS_MANUAL_REVIEW", "SYSTEM", null,
      { order_id_hash: await sha256(order.id), reason },
      "unknown", await sha256("payment-manual-review:" + order.id)
    ).catch(() => undefined);
  }
}

async function processWebhookEvent(
  env: PaymentsEnvironment,
  event: WebhookEventRow,
  nowEpochMillis: number,
  fetcher: typeof fetch
): Promise<void> {
  const webhook = JSON.parse(event.normalized_event_json) as MidtransNotification;
  const order = await env.DB.prepare(
    "SELECT o.id,o.customer_id,c.email,c.hwid,c.email_verified_at,o.term,o.price_snapshot,o.term_days_snapshot,o.grace_days_snapshot," +
    "o.currency,o.payment_state,o.payment_status,o.snap_state,o.provider_transaction_id,o.provider_status,o.merchant_order_id,o.updated_at " +
    "FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.merchant_order_id=?"
  ).bind(String(webhook.order_id)).first<OrderRow>();
  if (!order) {
    await env.DB.prepare(
      "UPDATE webhook_events SET processing_status='WAITING_FOR_ORDER',attempts=attempts+1,next_retry_at=? WHERE id=?"
    ).bind(new Date(nowEpochMillis + 30_000).toISOString(), event.id).run();
    return;
  }
  const credentials = readMidtransCredentials(env);
  if (!credentials.merchantId || parseIdrAmount(webhook.gross_amount) !== order.price_snapshot ||
      webhook.currency !== "IDR" || webhook.merchant_id !== credentials.merchantId) {
    await markEventRetry(env, event, "WEBHOOK_ORDER_SNAPSHOT_MISMATCH", nowEpochMillis, true);
    await markManualReview(env, order, "WEBHOOK_ORDER_SNAPSHOT_MISMATCH", nowEpochMillis);
    return;
  }
  const actual = await fetchMidtransTransactionStatus(readMidtransCredentials(env), order.merchant_order_id, fetcher);
  const statusCode = String(actual.status_code ?? "");
  if (String(actual.order_id ?? "") !== String(webhook.order_id) ||
      String(actual.transaction_id ?? "") !== String(webhook.transaction_id) ||
      parseIdrAmount(actual.gross_amount) !== order.price_snapshot ||
      actual.currency !== "IDR" ||
      actual.merchant_id !== credentials.merchantId ||
      String(actual.status_code ?? "") !== String(webhook.status_code ?? "") ||
      String(actual.payment_type ?? "") !== String(webhook.payment_type ?? "")) {
    await markEventRetry(env, event, "MIDTRANS_STATUS_UNVERIFIED", nowEpochMillis, true);
    await markManualReview(env, order, "MIDTRANS_STATUS_UNVERIFIED", nowEpochMillis);
    return;
  }
  const status = String(actual.transaction_status ?? "");
  const webhookStatus = String(webhook.transaction_status ?? "");
  if (actual.transaction_status !== webhook.transaction_status &&
      !((actual.transaction_status === "settlement") && webhookStatus === "capture")) {
    await markManualReview(env, order, "WEBHOOK_STATUS_CONFLICT", nowEpochMillis);
    await markEventRetry(env, event, "WEBHOOK_STATUS_CONFLICT", nowEpochMillis, true);
    return;
  }
  if (status === "capture" && (actual.fraud_status !== "accept" || actual.payment_type !== "credit_card")) {
    await updateNonPaidState(env, order, "PENDING", status, nowEpochMillis);
    return;
  }
  const classified = classifyMidtransStatus(actual);
  if (classified === "PAID") {
    if (statusCode !== "200" ||
        (typeof actual.fraud_status === "string" && actual.fraud_status !== "accept")) {
      await markEventRetry(env, event, "MIDTRANS_STATUS_UNVERIFIED", nowEpochMillis, true);
      await markManualReview(env, order, "MIDTRANS_SUCCESS_STATUS_NOT_CONFIRMED", nowEpochMillis);
      return;
    }
    if (order.payment_state === "REFUNDED" || order.payment_state === "CHARGEBACK" || order.payment_state === "NEEDS_MANUAL_REVIEW") {
      await markManualReview(env, order, "LATE_PAID_EVENT_AFTER_TERMINAL", nowEpochMillis);
      await markEventRetry(env, event, "LATE_PAID_EVENT_AFTER_TERMINAL", nowEpochMillis, true);
      return;
    }
    const existing = await env.DB.prepare("SELECT id FROM licenses WHERE order_id=?").bind(order.id).first<{ id: string }>();
    if (existing) {
      await env.DB.prepare("UPDATE webhook_events SET processing_status='PROCESSED',processed_at=? WHERE id=?")
        .bind(nowIso(nowEpochMillis), event.id).run();
      return;
    }
    await issuePaidLicence(env, order, actual, nowEpochMillis);
  } else if (classified === "UNKNOWN") {
    await markEventRetry(env, event, "MIDTRANS_STATUS_UNVERIFIED", nowEpochMillis, false);
    return;
  } else {
    await updateNonPaidState(env, order, classified, status, nowEpochMillis);
  }
  await env.DB.prepare("UPDATE webhook_events SET processing_status='PROCESSED',processed_at=?,safe_error_code=NULL WHERE id=?")
    .bind(nowIso(nowEpochMillis), event.id).run();
}

export async function processPendingWebhookEvents(
  env: PaymentsEnvironment,
  limit = 10,
  nowEpochMillis = Date.now(),
  fetcher: typeof fetch = fetch
): Promise<void> {
  const events = await env.DB.prepare(
    "SELECT id,event_key,order_id,normalized_event_json,processing_status,attempts FROM webhook_events " +
    "WHERE processing_status IN ('RECEIVED','RETRY','WAITING_FOR_ORDER') " +
    "AND (next_retry_at IS NULL OR next_retry_at<=?) ORDER BY received_at ASC LIMIT ?"
  ).bind(nowIso(nowEpochMillis), Math.max(1, Math.min(25, Math.trunc(limit)))).all<WebhookEventRow>();
  for (const event of events.results) {
    try {
      await processWebhookEvent(env, event, nowEpochMillis, fetcher);
    } catch (cause) {
      await markEventRetry(env, event, cause instanceof Error ? cause.message : "WEBHOOK_PROCESSING_FAILED", nowEpochMillis);
    }
  }
}
