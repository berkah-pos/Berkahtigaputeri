import {
  activeLicenseKeyVersion,
  encryptEnvelope,
  base64Url,
  sha256,
  signLicense
} from "./crypto.ts";
import { loadLicenseConfig } from "./config.ts";
import { normalizeEmail, validHwid } from "./validation.ts";
import { addUtcDays, calculateNewExpiry } from "./dates.ts";
import {
  classifyMidtransStatus,
  createSnapTransaction,
  parseIdrAmount,
  readMidtransCredentials,
  getMidtransTransactionStatus,
  midtransTimestampToUtc,
  verifyMidtransNotificationSignatureWithKeys,
  type MidtransNotification
} from "./midtrans.ts";

interface Statement {
  bind(...values: unknown[]): Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
interface Database {
  prepare(sql: string): Statement;
  batch<T = unknown>(statements: Statement[]): Promise<T[]>;
}
export interface PaymentsEnvironment {
  DB: Database;
  LICENSE_ACTIVE_KEY_VERSION?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V1?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V1?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V2?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V2?: string;
  LICENSE_PUBLIC_KEY_SHA256_V2?: string;
  EMAIL_OUTBOX_ENCRYPTION_KEY?: string;
  MIDTRANS_ENVIRONMENT?: string;
  MIDTRANS_SANDBOX_SERVER_KEY?: string;
  MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY?: string;
  MIDTRANS_SANDBOX_CLIENT_KEY?: string;
  MIDTRANS_PRODUCTION_SERVER_KEY?: string;
  MIDTRANS_PRODUCTION_SIGNATURE_SECRET_KEY?: string;
  MIDTRANS_PRODUCTION_CLIENT_KEY?: string;
  MIDTRANS_SIGNATURE_SECRET_KEY_PREVIOUS?: string;
  MIDTRANS_MERCHANT_ID?: string;
}
export interface PaidOrderInput {
  email: string;
  hwid: string;
  term: "MONTHLY" | "ANNUAL";
}
interface OrderRow {
  id: string;
  customer_id: string;
  term: "MONTHLY" | "ANNUAL";
  amount_rupiah: number;
  currency: string;
  payment_status: string;
  payment_state: string;
  provider_status: string | null;
  snap_state: string;
  snap_token: string | null;
  snap_redirect_url: string | null;
  store_name: string;
  email: string;
  hwid: string;
  whatsapp: string;
  updated_at: string;
  price_snapshot: number;
  term_days_snapshot: number;
  grace_days_snapshot: number;
  refund_window_days_snapshot: number;
  config_snapshot_json: string;
  order_payload_hash: string | null;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store, max-age=0",
    "Pragma": "no-cache",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer"
  }
});
function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}
function utcNow(): string {
  return new Date().toISOString();
}
function safeProviderString(value: unknown, max = 120): string | null {
  return typeof value === "string" && value.length > 0 ? value.slice(0, max) : null;
}
function isRefundedStatus(value: string | null | undefined): boolean {
  return value === "refund" || value === "partial_refund" ||
    value === "chargeback" || value === "partial_chargeback";
}

/**
 * Server-priced order creation. Price, duration, grace and refund-window values
 * are copied from the validated D1 config at order creation; later config edits
 * do not mutate existing orders.
 */
export async function createPaidOrder(
  env: PaymentsEnvironment,
  input: PaidOrderInput,
  idempotencyKey: string,
  nowEpochMillis = Date.now(),
  fetcher: typeof fetch = fetch
): Promise<{ body: Record<string, unknown>; status: number }> {
  if (!/^[A-Za-z0-9._~-]{16,128}$/.test(idempotencyKey)) throw new Error("IDEMPOTENCY_KEY_INVALID");
  const email = normalizeEmail(input.email);
  if (!validHwid(input.hwid)) throw new Error("INVALID_HWID");
  if (input.term !== "MONTHLY" && input.term !== "ANNUAL") throw new Error("INVALID_TERM");

  const loaded = await loadLicenseConfig(env, nowEpochMillis, true);
  if (!loaded.valid) throw new Error("INVALID_CONFIG");
  const config = loaded.config;
  const priceSnapshot = input.term === "MONTHLY" ? config.price_monthly : config.price_annual;
  const termDaysSnapshot = input.term === "MONTHLY" ? config.monthly_days : config.annual_days;
  const keyHash = await sha256(idempotencyKey);
  const payloadHash = await sha256(JSON.stringify({ email, hwid: input.hwid, term: input.term }));
  const existing = await env.DB.prepare(
    "SELECT o.id,o.customer_id,o.term,o.amount_rupiah,o.currency,o.payment_status,o.payment_state,o.provider_status," +
    "o.snap_state,o.snap_token,o.snap_redirect_url,o.updated_at,o.price_snapshot,o.term_days_snapshot," +
    "o.grace_days_snapshot,o.refund_window_days_snapshot,o.config_snapshot_json,o.order_payload_hash," +
    "c.store_name,c.email,c.hwid,c.whatsapp FROM orders o JOIN customers c ON c.id=o.customer_id " +
    "WHERE o.idempotency_key=?"
  ).bind(keyHash).first<OrderRow>();

  if (existing && (
    (existing.order_payload_hash !== null && existing.order_payload_hash !== payloadHash) ||
    (existing.order_payload_hash === null && (
      existing.term !== input.term || existing.email !== email || existing.hwid !== input.hwid
    ))
  )) throw new Error("IDEMPOTENCY_CONFLICT");
  if (existing && existing.order_payload_hash === null) {
    await env.DB.prepare(
      "UPDATE orders SET order_payload_hash=? WHERE id=? AND order_payload_hash IS NULL"
    ).bind(payloadHash, existing.id).run();
  }

  const now = new Date(nowEpochMillis).toISOString();
  const receiptToken = base64Url(randomBytes(32));
  const receiptHash = await sha256(receiptToken);
  const receiptExpires = new Date(nowEpochMillis + 24 * 60 * 60 * 1000).toISOString();
  let order = existing;

  if (!order) {
    const customerId = base64Url(randomBytes(18));
    const orderId = base64Url(randomBytes(24));
    await env.DB.prepare(
      "INSERT INTO customers(id,store_name,email,whatsapp,hwid,created_at,updated_at) VALUES(?,?,?,?,?,?,?) " +
      "ON CONFLICT(email,hwid) DO UPDATE SET updated_at=excluded.updated_at"
    ).bind(customerId, "Pelanggan BERKAH POS", email, "", input.hwid, now, now).run();
    const customer = await env.DB.prepare(
      "SELECT id FROM customers WHERE email=? AND hwid=?"
    ).bind(email, input.hwid).first<{ id: string }>();
    if (!customer) throw new Error("CUSTOMER_WRITE_FAILED");

    // Compatibility placeholder only: the pre-existing amount_rupiah CHECK accepts only
    // the original catalog values. This column is not read for checkout, receipts, renewals,
    // accounting or license issuance; those use the immutable price/term snapshots below.
    const legacyConstraintAmountRupiah = input.term === "MONTHLY" ? 99_900 : 999_000;
    const snapshot = JSON.stringify({
      price_monthly: config.price_monthly,
      price_annual: config.price_annual,
      monthly_days: config.monthly_days,
      annual_days: config.annual_days,
      grace_days: config.grace_days,
      refund_window_days: 7,
      selected_term: input.term,
      selected_price: priceSnapshot,
      selected_term_days: termDaysSnapshot
    });
    await env.DB.prepare(
      "INSERT OR IGNORE INTO orders(" +
      "id,customer_id,term,amount_rupiah,currency,payment_status,created_at,updated_at," +
      "request_idempotency_key_hash,snap_state,price_snapshot,term_days_snapshot,grace_days_snapshot," +
      "refund_window_days_snapshot,idempotency_key,payment_state,receipt_token_hash,receipt_token_expires_at,config_snapshot_json,order_payload_hash" +
      ") VALUES(?,?,?, ?,'IDR','PENDING',?,? ,?,'NOT_CREATED',?,?,?,?,?,'PENDING',?,?,?,?)"
    ).bind(
      orderId, customer.id, input.term, legacyConstraintAmountRupiah, now, now, keyHash,
      priceSnapshot, termDaysSnapshot, config.grace_days, 7, keyHash,
      receiptHash, receiptExpires, snapshot, payloadHash
    ).run();

    order = await env.DB.prepare(
      "SELECT o.id,o.customer_id,o.term,o.amount_rupiah,o.currency,o.payment_status,o.payment_state,o.provider_status," +
      "o.snap_state,o.snap_token,o.snap_redirect_url,o.updated_at,o.price_snapshot,o.term_days_snapshot," +
      "o.grace_days_snapshot,o.refund_window_days_snapshot,o.config_snapshot_json,o.order_payload_hash," +
      "c.store_name,c.email,c.hwid,c.whatsapp FROM orders o JOIN customers c ON c.id=o.customer_id " +
      "WHERE o.idempotency_key=?"
    ).bind(keyHash).first<OrderRow>();
    if (!order) throw new Error("ORDER_WRITE_FAILED");
    if (order.order_payload_hash !== payloadHash) {
      if (order.order_payload_hash !== null) throw new Error("IDEMPOTENCY_CONFLICT");
      const backfilled = await env.DB.prepare(
        "UPDATE orders SET order_payload_hash=? WHERE id=? AND order_payload_hash IS NULL"
      ).bind(payloadHash, order.id).run();
      if ((backfilled.meta?.changes ?? 0) !== 1) {
        const refreshed = await env.DB.prepare("SELECT order_payload_hash FROM orders WHERE id=?")
          .bind(order.id).first<{ order_payload_hash: string | null }>();
        if (refreshed?.order_payload_hash !== payloadHash) throw new Error("IDEMPOTENCY_CONFLICT");
      }
    }
  } else {
    await env.DB.prepare(
      "UPDATE orders SET receipt_token_hash=?,receipt_token_expires_at=? WHERE id=?"
    ).bind(receiptHash, receiptExpires, order.id).run();
  }

  const credentials = readMidtransCredentials(env);
  const responseBase = {
    order_id: order.id,
    payment_state: order.payment_state,
    price_snapshot: order.price_snapshot,
    term_days_snapshot: order.term_days_snapshot,
    currency: order.currency,
    receipt_token: receiptToken
  };
  if (order.snap_state === "READY" && order.snap_token && order.snap_redirect_url) {
    return {
      body: {
        ...responseBase,
        snap_token: order.snap_token,
        redirect_url: order.snap_redirect_url,
        client_key: credentials.clientKey,
        environment: credentials.environment
      },
      status: 200
    };
  }
  if (order.snap_state === "CREATING" && nowEpochMillis - Date.parse(order.updated_at) >= 120_000) {
    await env.DB.prepare(
      "UPDATE orders SET snap_state='CREATE_UNKNOWN',provider_status='SNAP_CREATE_UNKNOWN',updated_at=? " +
      "WHERE id=? AND snap_state='CREATING' AND updated_at=?"
    ).bind(utcNow(), order.id, order.updated_at).run();
    return { body: { ...responseBase, checkout_state: "UNKNOWN" }, status: 202 };
  }
  if (order.snap_state === "CREATE_UNKNOWN" || order.snap_state === "CREATING") {
    return {
      body: { ...responseBase, checkout_state: order.snap_state === "CREATING" ? "PROCESSING" : "UNKNOWN" },
      status: 202
    };
  }
  if (order.snap_state === "CREATE_FAILED") throw new Error("MIDTRANS_SNAP_CREATE_REJECTED");

  const claim = await env.DB.prepare(
    "UPDATE orders SET snap_state='CREATING',updated_at=? WHERE id=? AND snap_state='NOT_CREATED' RETURNING id"
  ).bind(now, order.id).first<{ id: string }>();
  if (!claim) return { body: { ...responseBase, checkout_state: "PROCESSING" }, status: 202 };

  try {
    const snap = await createSnapTransaction(credentials, {
      orderId: order.id,
      term: input.term,
      storeName: order.store_name,
      email: order.email,
      whatsapp: order.whatsapp,
      amountRupiah: order.price_snapshot,
      termDays: order.term_days_snapshot
    }, fetcher);
    await env.DB.prepare(
      "UPDATE orders SET snap_state='READY',snap_token=?,snap_redirect_url=?,provider_status='pending',updated_at=? " +
      "WHERE id=? AND snap_state='CREATING'"
    ).bind(snap.token, snap.redirectUrl, utcNow(), order.id).run();
    return {
      body: {
        ...responseBase,
        snap_token: snap.token,
        redirect_url: snap.redirectUrl,
        client_key: snap.clientKey,
        environment: snap.environment
      },
      status: 201
    };
  } catch (caught) {
    const unknown = caught instanceof Error && caught.message === "MIDTRANS_SNAP_RESULT_UNKNOWN";
    await env.DB.prepare(
      "UPDATE orders SET snap_state=?,provider_status=?,payment_status='FAILED',updated_at=? WHERE id=? AND snap_state='CREATING'"
    ).bind(unknown ? "CREATE_UNKNOWN" : "CREATE_FAILED",
      unknown ? "SNAP_CREATE_UNKNOWN" : "SNAP_CREATE_FAILED", utcNow(), order.id).run();
    if (unknown) return { body: { ...responseBase, checkout_state: "UNKNOWN" }, status: 202 };
    throw caught;
  }
}

export async function readOrderStatusByReceipt(
  env: PaymentsEnvironment,
  orderId: string,
  receiptToken: string,
  now = utcNow()
): Promise<Record<string, unknown> | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(receiptToken)) return null;
  const tokenHash = await sha256(receiptToken);
  const row = await env.DB.prepare(
    "SELECT id,term,price_snapshot,term_days_snapshot,currency,payment_state,provider_status,payment_method," +
    "settlement_at,snap_state,receipt_token_expires_at FROM orders " +
    "WHERE id=? AND receipt_token_hash=? AND receipt_token_expires_at>?"
  ).bind(orderId,tokenHash,now).first<{
    id:string;term:string;price_snapshot:number;term_days_snapshot:number;currency:string;
    payment_state:string;provider_status:string|null;payment_method:string|null;
    settlement_at:string|null;snap_state:string;receipt_token_expires_at:string;
  }>();
  if (!row) return null;
  const license = await env.DB.prepare(
    "SELECT license_file,exp,status,plan_term FROM licenses WHERE order_id=?"
  ).bind(row.id).first<{license_file:string;exp:string;status:string;plan_term:string}>();
  const emailEvent = await env.DB.prepare(
    "SELECT status FROM email_outbox WHERE order_id=? AND event_type='PAID_LICENSE' ORDER BY created_at DESC LIMIT 1"
  ).bind(row.id).first<{status:string}>();
  const canCopy = row.payment_state === "PAID" && !isRefundedStatus(row.provider_status) &&
    license?.status === "ACTIVE" && !!license.license_file;
  return {
    order_id: row.id,
    payment_state: row.payment_state,
    provider_status: row.provider_status,
    checkout_state: row.snap_state,
    term: row.term,
    price_snapshot: row.price_snapshot,
    term_days_snapshot: row.term_days_snapshot,
    currency: row.currency,
    payment_method: row.payment_method,
    settlement_at: row.settlement_at,
    email_delivery_status: emailEvent?.status ?? "NOT_QUEUED",
    aktif_sampai: canCopy && license ? addUtcDays(license.exp,-1) : null,
    license_token: canCopy ? license?.license_file : null
  };
}


async function paymentEventKey(notification: MidtransNotification): Promise<string> {
  const value = notification as Record<string, unknown>;
  const refunds = Array.isArray(value.refunds) ? value.refunds as Array<Record<string, unknown>> : [];
  const refundId = value.refund_chargeback_id ?? refunds[0]?.refund_chargeback_id ?? "";
  return sha256([
    String(value.transaction_id ?? ""),
    String(value.transaction_status ?? "").toLowerCase(),
    String(value.status_code ?? ""),
    String(value.settlement_time ?? refundId ?? ""),
    String(value.refund_amount ?? "")
  ].join("\u0000"));
}

async function markPaymentManualReview(
  env: PaymentsEnvironment,
  order: { id: string; payment_state: string },
  eventKey: string,
  providerStatus: string,
  reason: string,
  now: string,
  providerValues: {
    transactionId?: string | null;
    paymentMethod?: string | null;
    providerTime?: string | null;
    refundAmount?: number | null;
  } = {},
  preserveTerminal = false
): Promise<string> {
  const nextState = preserveTerminal ? order.payment_state : "NEEDS_MANUAL_REVIEW";
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE orders SET payment_state=?,provider_status=?,provider_transaction_id=COALESCE(provider_transaction_id,?)," +
      "payment_method=COALESCE(?,payment_method),provider_transaction_time=COALESCE(?,provider_transaction_time)," +
      "refund_amount=COALESCE(?,refund_amount),updated_at=? WHERE id=? AND payment_state=?"
    ).bind(
      nextState, providerStatus, providerValues.transactionId ?? null,
      providerValues.paymentMethod ?? null, providerValues.providerTime ?? null,
      providerValues.refundAmount ?? null, now, order.id, order.payment_state
    ),
    env.DB.prepare(
      "INSERT INTO audit_log(id,actor_type,action,target_type,target_id,old_value_json,new_value_json," +
      "alert_payload_json,alert_status,alert_attempts,created_at) " +
      "VALUES(?,'SYSTEM','MIDTRANS_NEEDS_MANUAL_REVIEW','ORDER',?,?,?,?, 'PENDING',0,?) " +
      "ON CONFLICT(id) DO NOTHING"
    ).bind(
      "MIDTRANS-REVIEW:" + eventKey,
      order.id,
      JSON.stringify({ payment_state: order.payment_state }),
      JSON.stringify({ payment_state: nextState, provider_status: providerStatus, reason }),
      JSON.stringify({
        action: "MIDTRANS_NEEDS_MANUAL_REVIEW",
        target_type: "ORDER",
        target_id: order.id,
        event_key: eventKey,
        reason: reason.slice(0, 160),
        provider_status: providerStatus
      }),
      now
    )
  ]);
  return nextState;
}

async function processVerifiedMidtransStatus(
  env: PaymentsEnvironment,
  webhook: MidtransNotification,
  verified: MidtransNotification,
  nowEpochMillis = Date.now(),
  expectedPublicKeySha256?: string,
  persistedEventKey?: string
): Promise<{ status: string; duplicate?: boolean }> {
  const event = webhook as Record<string, unknown>;
  const provider = verified as Record<string, unknown>;
  const orderId = safeProviderString(event.order_id, 128);
  const transactionId = safeProviderString(provider.transaction_id, 120);
  const providerStatus = safeProviderString(provider.transaction_status, 40)?.toLowerCase() ?? "unknown";
  const notificationStatus = safeProviderString(event.transaction_status, 40)?.toLowerCase() ?? "";
  const paymentMethod = safeProviderString(provider.payment_type, 80)?.toLowerCase();
  const currency = safeProviderString(provider.currency, 8)?.toUpperCase();
  const merchantId = safeProviderString(provider.merchant_id, 80);
  const grossAmount = parseIdrAmount(provider.gross_amount);
  const now = new Date(nowEpochMillis).toISOString();

  if (!orderId || safeProviderString(provider.order_id, 128) !== orderId ||
      !transactionId || !paymentMethod || currency !== "IDR" ||
      !env.MIDTRANS_MERCHANT_ID || merchantId !== env.MIDTRANS_MERCHANT_ID ||
      grossAmount === null || notificationStatus !== providerStatus ||
      safeProviderString(event.transaction_id, 120) !== transactionId ||
      safeProviderString(event.payment_type, 80)?.toLowerCase() !== paymentMethod ||
      safeProviderString(event.merchant_id, 80) !== merchantId ||
      safeProviderString(event.currency, 8)?.toUpperCase() !== currency ||
      parseIdrAmount(event.gross_amount) !== grossAmount ||
      !/^2\d{2}$/.test(String(provider.status_code ?? ""))) {
    throw new Error("MIDTRANS_STATUS_UNVERIFIED");
  }

  const state = classifyMidtransStatus(verified);
  const paidCandidate = state === "PAID";
  if (paidCandidate) {
    if (String(provider.status_code) !== "200" || String(event.status_code) !== "200") {
      throw new Error("MIDTRANS_STATUS_UNVERIFIED");
    }
    if ((typeof provider.fraud_status === "string" && provider.fraud_status.toLowerCase() !== "accept") ||
        (typeof event.fraud_status === "string" && event.fraud_status.toLowerCase() !== "accept")) {
      throw new Error("MIDTRANS_STATUS_UNVERIFIED");
    }
    if (providerStatus === "capture" &&
        (paymentMethod !== "credit_card" || provider.fraud_status !== "accept")) {
      throw new Error("MIDTRANS_STATUS_UNVERIFIED");
    }
  }

  const order = await env.DB.prepare(
    "SELECT o.id,o.customer_id,o.term,o.amount_rupiah,o.currency,o.payment_status,o.payment_state," +
    "o.price_snapshot,o.term_days_snapshot,o.grace_days_snapshot,o.config_snapshot_json,o.provider_status," +
    "o.provider_transaction_id,c.email,c.hwid FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.id=?"
  ).bind(orderId).first<{
    id:string;customer_id:string;term:"MONTHLY"|"ANNUAL";amount_rupiah:number;currency:string;
    payment_status:string;payment_state:string;price_snapshot:number;term_days_snapshot:number;
    grace_days_snapshot:number;config_snapshot_json:string;provider_status:string|null;
    provider_transaction_id:string|null;email:string;hwid:string;
  }>();
  if (!order) throw new Error("MIDTRANS_ORDER_NOT_FOUND");
  if (order.currency !== "IDR" || grossAmount !== order.price_snapshot) {
    throw new Error("MIDTRANS_STATUS_UNVERIFIED");
  }
  if (order.provider_transaction_id && order.provider_transaction_id !== transactionId) {
    throw new Error("MIDTRANS_TRANSACTION_MISMATCH");
  }
  const reused = await env.DB.prepare(
    "SELECT id FROM orders WHERE provider_transaction_id=? AND id<>?"
  ).bind(transactionId, order.id).first<{ id: string }>();
  if (reused) throw new Error("MIDTRANS_TRANSACTION_REUSED");

  const webhookRefund = parseIdrAmount(event.refund_amount);
  const providerRefund = parseIdrAmount(provider.refund_amount);
  const refundAmount = providerRefund ?? webhookRefund;
  const refunds = Array.isArray(provider.refunds)
    ? provider.refunds as Array<Record<string, unknown>>
    : [];
  const refundTime = refunds
    .map(item => midtransTimestampToUtc(item.created_at ?? item.bank_confirmed_at))
    .filter((value): value is string => value !== null)
    .sort()
    .at(-1) ?? null;
  const providerTransactionTime = midtransTimestampToUtc(provider.transaction_time);
  const settlementAt = midtransTimestampToUtc(provider.settlement_time);
  const settlementCandidate = providerStatus === "settlement"
    ? settlementAt
    : providerStatus === "capture" && paymentMethod === "credit_card"
      ? providerTransactionTime
      : null;
  const settlementDate = settlementCandidate?.slice(0, 10) ?? null;
  const fee = parseIdrAmount(provider.fee_amount);
  const net = parseIdrAmount(provider.net_amount);
  if (state === "PAID" && (!settlementCandidate || !settlementDate)) {
    throw new Error("MIDTRANS_STATUS_UNVERIFIED");
  }
  const eventKey = persistedEventKey ?? await paymentEventKey(webhook);

  const terminal = order.payment_state === "REFUNDED" || order.payment_state === "CHARGEBACK";
  const fullRefund = providerStatus === "refund";
  const chargeback = providerStatus === "chargeback";
  const partial = providerStatus === "partial_refund" || providerStatus === "partial_chargeback";
  const reversal = ["deny", "cancel", "expire", "failure"].includes(providerStatus);

  if (terminal) {
    const expectedTerminal = order.payment_state === "REFUNDED" ? fullRefund : chargeback;
    if (expectedTerminal && !partial) {
      return { status: order.payment_state, duplicate: true };
    }
    await markPaymentManualReview(
      env, order, eventKey, providerStatus,
      "Conflicting Midtrans status arrived after a terminal refund or chargeback; terminal order state was preserved.",
      now,
      { transactionId, paymentMethod, providerTime: refundTime ?? providerTransactionTime, refundAmount },
      true
    );
    return { status: "NEEDS_MANUAL_REVIEW", duplicate: true };
  }

  if (partial) {
    const next = await markPaymentManualReview(
      env, order, eventKey, providerStatus,
      "Partial refund or partial chargeback requires owner review; automatic renewal is blocked.",
      now,
      { transactionId, paymentMethod, providerTime: refundTime ?? providerTransactionTime, refundAmount }
    );
    await env.DB.prepare(
      "UPDATE orders SET refund_amount=COALESCE(?,refund_amount),refund_at=COALESCE(?,refund_at) WHERE id=?"
    ).bind(refundAmount, refundTime, order.id).run();
    return { status: next };
  }

  if (reversal && order.payment_state === "PAID") {
    const next = await markPaymentManualReview(
      env, order, eventKey, providerStatus,
      "Midtrans reversal or non-paid status conflicts with an order already marked PAID.",
      now,
      { transactionId, paymentMethod, providerTime: providerTransactionTime, refundAmount }
    );
    return { status: next };
  }

  if (fullRefund || chargeback) {
    const nextState = fullRefund ? "REFUNDED" : "CHARGEBACK";
    const changed = await env.DB.batch([
      env.DB.prepare(
        "UPDATE orders SET payment_state=?,provider_status=?,provider_transaction_id=COALESCE(provider_transaction_id,?),payment_method=COALESCE(?,payment_method)," +
        "provider_transaction_time=COALESCE(?,provider_transaction_time),refund_amount=?,refund_at=COALESCE(?,refund_at),updated_at=? " +
        "WHERE id=? AND payment_state NOT IN ('REFUNDED','CHARGEBACK')"
      ).bind(nextState, providerStatus, transactionId, paymentMethod,
        providerTransactionTime, refundAmount, fullRefund ? refundTime : null, now, order.id),
      env.DB.prepare(
        "INSERT OR IGNORE INTO audit_log(id,actor_type,action,target_type,target_id,old_value_json,new_value_json," +
        "alert_payload_json,alert_status,alert_attempts,created_at) " +
        "VALUES(?,'SYSTEM',?,'ORDER',?,?,?,?,?,0,?)"
      ).bind(
        "MIDTRANS-AUDIT:" + eventKey,
        fullRefund ? "MIDTRANS_FULL_REFUND" : "MIDTRANS_CHARGEBACK",
        order.id,
        JSON.stringify({ payment_state: order.payment_state }),
        JSON.stringify({ payment_state: nextState, refund_amount: refundAmount, transaction_id: transactionId }),
        chargeback ? JSON.stringify({
          action: "MIDTRANS_CHARGEBACK",
          target_type: "ORDER",
          target_id: order.id,
          event_key: eventKey
        }) : null,
        chargeback ? "PENDING" : "NOT_REQUIRED",
        now
      )
    ]);
    return { status: nextState, duplicate: (changed[0]?.meta?.changes ?? 0) !== 1 };
  }

  if (state !== "PAID") {
    if (order.payment_state === "PAID") {
      const next = await markPaymentManualReview(
        env, order, eventKey, providerStatus,
        "A non-paid Midtrans state conflicts with a previously paid order.",
        now,
        { transactionId, paymentMethod, providerTime: providerTransactionTime, refundAmount }
      );
      return { status: next };
    }
    const paymentState = providerStatus === "expire" ? "EXPIRED" :
      providerStatus === "cancel" ? "CANCELLED" :
      providerStatus === "deny" || providerStatus === "failure" ? "DENIED" : "PENDING";
    const legacyStatus = paymentState === "EXPIRED" ? "EXPIRED" :
      paymentState === "CANCELLED" || paymentState === "DENIED" ? "FAILED" : "PENDING";
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE orders SET payment_state=?,payment_status=CASE WHEN payment_status='PENDING' THEN ? ELSE payment_status END," +
        "provider_status=?,provider_transaction_id=COALESCE(provider_transaction_id,?),payment_method=COALESCE(?,payment_method)," +
        "provider_transaction_time=COALESCE(?,provider_transaction_time),updated_at=? " +
        "WHERE id=? AND payment_state='PENDING'"
      ).bind(paymentState, legacyStatus, providerStatus, transactionId, paymentMethod,
        providerTransactionTime, now, order.id),
      env.DB.prepare(
        "INSERT OR IGNORE INTO audit_log(id,actor_type,action,target_type,target_id,new_value_json,created_at) " +
        "VALUES(?,'SYSTEM','MIDTRANS_PAYMENT_STATUS','ORDER',?,?,?)"
      ).bind("MIDTRANS-AUDIT:" + eventKey, order.id,
        JSON.stringify({ payment_state: paymentState, provider_status: providerStatus }), now)
    ]);
    return { status: paymentState };
  }

  if (order.payment_state === "NEEDS_MANUAL_REVIEW") {
    return { status: "NEEDS_MANUAL_REVIEW", duplicate: true };
  }

  const existingLicense = await env.DB.prepare("SELECT id FROM licenses WHERE order_id=?")
    .bind(order.id).first<{ id: string }>();
  if (existingLicense) {
    await env.DB.prepare(
      "UPDATE orders SET payment_status='PAID',payment_state='PAID',provider_status=?," +
      "provider_transaction_id=COALESCE(provider_transaction_id,?),payment_method=COALESCE(?,payment_method)," +
      "provider_transaction_time=COALESCE(?,provider_transaction_time),settlement_at=COALESCE(?,settlement_at)," +
      "paid_at=COALESCE(?,paid_at),settlement_date_utc=COALESCE(?,settlement_date_utc)," +
      "fee_amount=COALESCE(?,fee_amount),net_amount=COALESCE(?,net_amount)," +
      "fee_source=CASE WHEN ? IS NOT NULL THEN 'MIDTRANS_STATUS_API' ELSE fee_source END,updated_at=? " +
      "WHERE id=? AND payment_state='PAID'"
    ).bind(providerStatus, transactionId, paymentMethod, providerTransactionTime,
      settlementAt, settlementAt ?? providerTransactionTime, settlementDate,
      fee, net, fee, now, order.id).run();
    return { status: "PAID", duplicate: true };
  }

  if (!env.EMAIL_OUTBOX_ENCRYPTION_KEY) throw new Error("INVALID_ENCRYPTION_KEY");
  if (!settlementCandidate) throw new Error("MIDTRANS_STATUS_UNVERIFIED");

  const trial = await env.DB.prepare(
    "SELECT MAX(exp) AS exp FROM licenses WHERE hwid=? AND plan_term='TRIAL'"
  ).bind(order.hwid).first<{ exp: string | null }>();
  const paid = await env.DB.prepare(
    "SELECT MAX(l.exp) AS exp FROM licenses l JOIN orders o ON o.id=l.order_id " +
    "WHERE l.hwid=? AND l.plan_term IN ('MONTHLY','ANNUAL') AND " +
    "o.payment_state NOT IN ('REFUNDED','CHARGEBACK','PARTIAL_REFUND','PARTIAL_CHARGEBACK','NEEDS_MANUAL_REVIEW')"
  ).bind(order.hwid).first<{ exp: string | null }>();
  const dates = calculateNewExpiry(settlementDate, order.term_days_snapshot as 30 | 365, trial?.exp, paid?.exp);
  const version = activeLicenseKeyVersion(env);
  const payload = {
    v: version,
    email: order.email,
    hwid: order.hwid,
    plan: order.term,
    modules: ["COMPLETE"] as ["COMPLETE"],
    issued: dates.issued,
    exp: dates.exp
  };
  const signed = expectedPublicKeySha256
    ? await signLicense(env, payload, expectedPublicKeySha256)
    : await signLicense(env, payload);
  const outboxKey = "PAID_LICENSE:" + order.id;
  const envelope = await encryptEnvelope(
    env.EMAIL_OUTBOX_ENCRYPTION_KEY,
    JSON.stringify({
      license: signed.file,
      orderId: order.id,
      term: order.term,
      termDays: order.term_days_snapshot,
      amountRupiah: order.price_snapshot,
      aktifSampai: addUtcDays(dates.exp, -1)
    }),
    outboxKey
  );
  const receiptKey = "PAYMENT_RECEIPT:" + order.id;
  const receiptEnvelope = await encryptEnvelope(
    env.EMAIL_OUTBOX_ENCRYPTION_KEY,
    JSON.stringify({
      orderId: order.id,
      term: order.term,
      termDays: order.term_days_snapshot,
      currency: "IDR",
      grossAmountRupiah: order.price_snapshot,
      feeAmountRupiah: fee,
      netAmountRupiah: net,
      paymentMethod,
      transactionId,
      settlementAt,
      paymentConfirmedAt: settlementCandidate
    }),
    receiptKey
  );
  const licenseId = base64Url(randomBytes(18));
  const outboxId = base64Url(randomBytes(18));
  const receiptOutboxId = base64Url(randomBytes(18));
  const configSnapshot = JSON.stringify({
    order_config_snapshot: JSON.parse(order.config_snapshot_json),
    term_days: order.term_days_snapshot,
    grace_days: order.grace_days_snapshot
  });
  const modulesJson = JSON.stringify(["COMPLETE"]);
  const committed = await env.DB.batch([
    env.DB.prepare(
      "UPDATE orders SET payment_status='PAID',payment_state='PAID',provider_status=?,provider_transaction_id=COALESCE(provider_transaction_id,?)," +
      "payment_method=?,provider_transaction_time=?,settlement_at=?,paid_at=?,settlement_date_utc=?,fee_amount=?,net_amount=?,fee_source=?,updated_at=? " +
      "WHERE id=? AND payment_state IN ('PENDING','PAID')"
    ).bind(providerStatus, transactionId, paymentMethod, providerTransactionTime,
      settlementAt, settlementAt ?? providerTransactionTime, settlementDate,
      fee, net, fee === null ? null : "MIDTRANS_STATUS_API", now, order.id),
    env.DB.prepare(
      "INSERT INTO licenses(id,customer_id,order_id,payload,license_file,plan,modules,issued,exp,status,entitlement_type,created_at," +
      "hwid,plan_term,key_version,config_snapshot_json,term_days_snapshot) " +
      "SELECT ?,?,?,?,?,'COMPLETE',?,?,?,'ACTIVE','PAID',?,?,?,?,?,? " +
      "WHERE EXISTS(SELECT 1 FROM orders WHERE id=? AND payment_state='PAID') " +
      "ON CONFLICT(order_id) DO NOTHING"
    ).bind(licenseId, order.customer_id, order.id, signed.canonical, signed.file, modulesJson,
      dates.issued, dates.exp, now, order.hwid, order.term, version, configSnapshot,
      order.term_days_snapshot, order.id),
    env.DB.prepare(
      "INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,trial_verification_id,template_variables_json," +
      "license_id,order_id,recipient_email,sensitive_payload_ciphertext,sensitive_payload_nonce,encryption_key_version,status,attempt_count,created_at,updated_at) " +
      "SELECT ?,?,'PAID_LICENSE',o.customer_id,NULL,?,?,?,?,?,?,1,'PENDING',0,?,? FROM orders o " +
      "JOIN licenses l ON l.order_id=o.id WHERE o.id=? AND o.payment_state='PAID' " +
      "ON CONFLICT(idempotency_key) DO NOTHING"
    ).bind(outboxId, outboxKey, JSON.stringify({ template: "PAID_LICENSE", licenseId }),
      licenseId, order.id, order.email, envelope.ciphertext, envelope.nonce, now, now, order.id),
    env.DB.prepare(
      "INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,trial_verification_id,template_variables_json," +
      "license_id,order_id,recipient_email,sensitive_payload_ciphertext,sensitive_payload_nonce,encryption_key_version,status,attempt_count,created_at,updated_at) " +
      "SELECT ?,?,'PAYMENT_RECEIPT',o.customer_id,NULL,?,NULL,o.id,c.email,?,?,1,'PENDING',0,?,? " +
      "FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.id=? AND o.payment_state='PAID' " +
      "ON CONFLICT(idempotency_key) DO NOTHING"
    ).bind(receiptOutboxId, receiptKey, JSON.stringify({ template: "PAYMENT_RECEIPT" }),
      receiptEnvelope.ciphertext, receiptEnvelope.nonce, now, now, order.id),
    env.DB.prepare(
      "INSERT OR IGNORE INTO audit_log(id,actor_type,action,target_type,target_id,new_value_json,created_at) " +
      "SELECT ?,'SYSTEM','MIDTRANS_PAYMENT_PAID','ORDER',?,?,? FROM orders WHERE id=? AND payment_state='PAID'"
    ).bind("MIDTRANS-AUDIT:" + eventKey, order.id,
      JSON.stringify({ payment_state: "PAID", provider_status: providerStatus, transaction_id: transactionId,
        settlement_date_utc: settlementDate, price_snapshot: order.price_snapshot }), now, order.id)
  ]);

  const licenseInsert = committed[1]?.meta?.changes ?? 0;
  if (licenseInsert !== 1) {
    const current = await env.DB.prepare("SELECT payment_state FROM orders WHERE id=?")
      .bind(order.id).first<{ payment_state: string }>();
    const license = await env.DB.prepare("SELECT id FROM licenses WHERE order_id=?")
      .bind(order.id).first<{ id: string }>();
    if (current?.payment_state === "PAID" && license) return { status: "PAID", duplicate: true };
    return { status: current?.payment_state ?? "NEEDS_MANUAL_REVIEW", duplicate: true };
  }
  if ((committed[0]?.meta?.changes ?? 0) !== 1) {
    throw new Error("PAYMENT_TRANSITION_ATOMICITY_FAILURE");
  }
  // A duplicate outbox idempotency key is safe: the unique key prevents a second email.
  return { status: "PAID", duplicate: false };
}

/** Direct test/one-off path: authenticate the webhook, then require authoritative GET Status. */
export async function processMidtransNotification(
  env: PaymentsEnvironment,
  rawNotification: MidtransNotification,
  nowEpochMillis = Date.now(),
  expectedPublicKeySha256?: string,
  fetcher: typeof fetch = fetch
): Promise<{ status: string; duplicate?: boolean }> {
  const credentials = readMidtransCredentials(env);
  const keySource = await verifyMidtransNotificationSignatureWithKeys(
    rawNotification, credentials.signatureSecretKey, credentials.previousSignatureSecretKey
  );
  if (!keySource) throw new Error("INVALID_SIGNATURE_MIDTRANS");
  const orderId = safeProviderString((rawNotification as Record<string, unknown>).order_id, 128);
  if (!orderId) throw new Error("MIDTRANS_NOTIFICATION_INVALID");
  const status = await getMidtransTransactionStatus(credentials, orderId, fetcher);
  return processVerifiedMidtransStatus(env, rawNotification, status, nowEpochMillis, expectedPublicKeySha256);
}

/** Stored queue events have already passed signature verification before persistence. */
export async function processStoredMidtransEvent(
  env: PaymentsEnvironment,
  normalizedEvent: MidtransNotification,
  nowEpochMillis = Date.now(),
  expectedPublicKeySha256?: string,
  fetcher: typeof fetch = fetch,
  persistedEventKey?: string
): Promise<{ status: string; duplicate?: boolean }> {
  const credentials = readMidtransCredentials(env);
  const orderId = safeProviderString((normalizedEvent as Record<string, unknown>).order_id, 128);
  if (!orderId) throw new Error("MIDTRANS_NOTIFICATION_INVALID");
  const status = await getMidtransTransactionStatus(credentials, orderId, fetcher);
  return processVerifiedMidtransStatus(env, normalizedEvent, status, nowEpochMillis, expectedPublicKeySha256, persistedEventKey);
}
