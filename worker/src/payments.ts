import {
  encryptEnvelope,
  base64Url,
  sha256,
  signLicense
} from "./crypto.ts";
import { addUtcDays, calculateNewExpiry } from "./dates.ts";
import {
  amountForTerm,
  classifyMidtransStatus,
  createSnapTransaction,
  parseIdrAmount,
  readMidtransCredentials,
  verifyMidtransNotificationSignature,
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
  LICENSE_PRIVATE_KEY_PKCS8_BASE64?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64?: string;
  EMAIL_OUTBOX_ENCRYPTION_KEY?: string;
  MIDTRANS_ENVIRONMENT?: string;
  MIDTRANS_SANDBOX_SERVER_KEY?: string;
  MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY?: string;
  MIDTRANS_SANDBOX_CLIENT_KEY?: string;
  MIDTRANS_PRODUCTION_SERVER_KEY?: string;
  MIDTRANS_PRODUCTION_SIGNATURE_SECRET_KEY?: string;
  MIDTRANS_PRODUCTION_CLIENT_KEY?: string;
  MIDTRANS_MERCHANT_ID?: string;
}
export interface PaidOrderInput {
  storeName: string;
  email: string;
  whatsapp: string;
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
  provider_status: string | null;
  snap_state: string;
  snap_token: string | null;
  snap_redirect_url: string | null;
  store_name: string;
  email: string;
  hwid: string;
  whatsapp: string;
  updated_at: string;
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
 * Creates one server-priced Snap order. The caller must supply a unique
 * Idempotency-Key for each intentional purchase attempt.
 */
export async function createPaidOrder(
  env: PaymentsEnvironment,
  input: PaidOrderInput,
  idempotencyKey: string,
  nowEpochMillis = Date.now(),
  fetcher: typeof fetch = fetch
): Promise<{ body: Record<string, unknown>; status: number }> {
  if (!/^[A-Za-z0-9._~-]{16,128}$/.test(idempotencyKey)) {
    throw new Error("IDEMPOTENCY_KEY_INVALID");
  }
  const credentials = readMidtransCredentials(env);
  const keyHash = await sha256(idempotencyKey);
  const existing = await env.DB.prepare(
    "SELECT o.id,o.customer_id,o.term,o.amount_rupiah,o.currency,o.payment_status,o.provider_status," +
    "o.snap_state,o.snap_token,o.snap_redirect_url,c.store_name,c.email,c.hwid,c.whatsapp,o.updated_at " +
    "FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.request_idempotency_key_hash=?"
  ).bind(keyHash).first<OrderRow>();

  if (existing && (
    existing.term !== input.term ||
    existing.store_name !== input.storeName.trim() ||
    existing.email !== input.email ||
    existing.hwid !== input.hwid ||
    existing.whatsapp !== input.whatsapp
  )) {
    return {
      body: { error: "IDEMPOTENCY_KEY_REUSED", message: "Kunci idempotensi sudah digunakan untuk data pesanan yang berbeda." },
      status: 409
    };
  }

  let order = existing;
  if (!order) {
    const now = new Date(nowEpochMillis).toISOString();
    const customerId = base64Url(randomBytes(18));
    const orderId = base64Url(randomBytes(24));
    await env.DB.prepare(
      "INSERT INTO customers(id,store_name,email,whatsapp,hwid,created_at,updated_at) VALUES(?,?,?,?,?,?,?) " +
      "ON CONFLICT(email,hwid) DO UPDATE SET store_name=excluded.store_name,whatsapp=excluded.whatsapp,updated_at=excluded.updated_at"
    ).bind(customerId, input.storeName.trim(), input.email, input.whatsapp, input.hwid, now, now).run();
    const customer = await env.DB.prepare(
      "SELECT id FROM customers WHERE email=? AND hwid=?"
    ).bind(input.email, input.hwid).first<{ id: string }>();
    if (!customer) throw new Error("CUSTOMER_WRITE_FAILED");

    await env.DB.prepare(
      "INSERT INTO orders(id,customer_id,term,amount_rupiah,currency,payment_status,created_at,updated_at,request_idempotency_key_hash,snap_state) " +
      "VALUES(?,?,?,?,'IDR','PENDING',?,?,?,'NOT_CREATED') ON CONFLICT(request_idempotency_key_hash) DO NOTHING"
    ).bind(orderId, customer.id, input.term, amountForTerm(input.term), now, now, keyHash).run();

    order = await env.DB.prepare(
      "SELECT o.id,o.customer_id,o.term,o.amount_rupiah,o.currency,o.payment_status,o.provider_status," +
      "o.snap_state,o.snap_token,o.snap_redirect_url,c.store_name,c.email,c.hwid,c.whatsapp " +
      "FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.request_idempotency_key_hash=?"
    ).bind(keyHash).first<OrderRow>();
    if (!order) throw new Error("ORDER_WRITE_FAILED");
  }

  const receiptToken = base64Url(randomBytes(32));
  const receiptHash = await sha256(receiptToken);
  const now = new Date(nowEpochMillis).toISOString();
  const expires = new Date(nowEpochMillis + 24 * 60 * 60 * 1000).toISOString();
  await env.DB.prepare(
    "INSERT INTO receipt_tokens(id,order_id,token_hash,created_at,expires_at) VALUES(?,?,?,?,?)"
  ).bind(base64Url(randomBytes(18)), order.id, receiptHash, now, expires).run();

  if (order.snap_state === "READY" && order.snap_token && order.snap_redirect_url) {
    return {
      body: {
        orderId: order.id,
        status: order.payment_status,
        amountRupiah: order.amount_rupiah,
        currency: order.currency,
        snapToken: order.snap_token,
        redirectUrl: order.snap_redirect_url,
        clientKey: credentials.clientKey,
        environment: credentials.environment,
        receiptToken
      },
      status: 200
    };
  }

  if (order.snap_state === "CREATING" &&
      Date.now() - Date.parse(order.updated_at) >= 120_000) {
    await env.DB.prepare(
      "UPDATE orders SET snap_state='CREATE_UNKNOWN',provider_status='SNAP_CREATE_UNKNOWN',updated_at=? " +
      "WHERE id=? AND snap_state='CREATING' AND updated_at=?"
    ).bind(utcNow(), order.id, order.updated_at).run();
    return {
      body: {
        orderId: order.id,
        status: "PENDING",
        amountRupiah: order.amount_rupiah,
        currency: order.currency,
        checkoutState: "UNKNOWN",
        receiptToken
      },
      status: 202
    };
  }
  if (order.snap_state === "CREATE_UNKNOWN" || order.snap_state === "CREATING") {
    return {
      body: {
        orderId: order.id,
        status: "PENDING",
        amountRupiah: order.amount_rupiah,
        currency: order.currency,
        checkoutState: order.snap_state === "CREATING" ? "PROCESSING" : "UNKNOWN",
        receiptToken
      },
      status: 202
    };
  }
  if (order.snap_state === "CREATE_FAILED") {
    return {
      body: { error: "CHECKOUT_CREATION_FAILED", message: "Sesi pembayaran tidak berhasil dibuat. Buat pesanan baru setelah memeriksa status pesanan ini." },
      status: 409
    };
  }

  const claim = await env.DB.prepare(
    "UPDATE orders SET snap_state='CREATING',updated_at=? WHERE id=? AND snap_state='NOT_CREATED' RETURNING id"
  ).bind(now, order.id).first<{ id: string }>();
  if (!claim) {
    return {
      body: { orderId: order.id, status: "PENDING", amountRupiah: order.amount_rupiah, currency: "IDR", receiptToken, checkoutState: "PROCESSING" },
      status: 202
    };
  }

  try {
    const snap = await createSnapTransaction(credentials, {
      orderId: order.id,
      term: input.term,
      storeName: input.storeName,
      email: input.email,
      whatsapp: input.whatsapp
    }, fetcher);
    await env.DB.prepare(
      "UPDATE orders SET snap_state='READY',snap_token=?,snap_redirect_url=?,provider_status='pending',updated_at=? " +
      "WHERE id=? AND snap_state='CREATING'"
    ).bind(snap.token, snap.redirectUrl, utcNow(), order.id).run();

    return {
      body: {
        orderId: order.id,
        status: "PENDING",
        amountRupiah: order.amount_rupiah,
        currency: "IDR",
        snapToken: snap.token,
        redirectUrl: snap.redirectUrl,
        clientKey: snap.clientKey,
        environment: snap.environment,
        receiptToken
      },
      status: 201
    };
  } catch (error) {
    const unknown = error instanceof Error && error.message === "MIDTRANS_SNAP_RESULT_UNKNOWN";
    await env.DB.prepare(
      "UPDATE orders SET snap_state=?,provider_status=?,payment_status=?,updated_at=? WHERE id=? AND snap_state='CREATING'"
    ).bind(
      unknown ? "CREATE_UNKNOWN" : "CREATE_FAILED",
      unknown ? "SNAP_CREATE_UNKNOWN" : "SNAP_CREATE_FAILED",
      unknown ? "PENDING" : "FAILED",
      utcNow(),
      order.id
    ).run();
    if (unknown) {
      return {
        body: {
          orderId: order.id,
          status: "PENDING",
          amountRupiah: order.amount_rupiah,
          currency: "IDR",
          checkoutState: "UNKNOWN",
          receiptToken
        },
        status: 202
      };
    }
    throw error;
  }
}

export async function readOrderStatus(
  env: PaymentsEnvironment,
  authorization: string | null,
  now = utcNow()
): Promise<Record<string, unknown> | null> {
  const match = authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/);
  if (!match) return null;
  const tokenHash = await sha256(match[1]);
  const row = await env.DB.prepare(
    "SELECT o.id,o.term,o.amount_rupiah,o.currency,o.payment_status,o.provider_status,o.payment_method,o.settlement_at," +
    "o.snap_state,r.expires_at AS receipt_expires_at " +
    "FROM receipt_tokens r JOIN orders o ON o.id=r.order_id " +
    "WHERE r.token_hash=? AND r.expires_at>?"
  ).bind(tokenHash, now).first<{
    id: string; term: string; amount_rupiah: number; currency: string;
    payment_status: string; provider_status: string | null; payment_method: string | null;
    settlement_at: string | null; snap_state: string; receipt_expires_at: string;
  }>();
  if (!row) return null;

  const license = await env.DB.prepare(
    "SELECT license_file,exp,status FROM licenses WHERE order_id=?"
  ).bind(row.id).first<{ license_file: string; exp: string; status: string }>();
  const emailEvent = await env.DB.prepare(
    "SELECT status FROM email_outbox WHERE order_id=? AND event_type='PAID_LICENSE' ORDER BY created_at DESC LIMIT 1"
  ).bind(row.id).first<{ status: string }>();

  const refunded = isRefundedStatus(row.provider_status);
  const canCopy = row.payment_status === "PAID" && !refunded &&
    license?.status === "ACTIVE" && !!license.license_file;
  return {
    orderId: row.id,
    paymentStatus: row.payment_status,
    providerStatus: row.provider_status,
    checkoutState: row.snap_state,
    term: row.term,
    amountRupiah: row.amount_rupiah,
    currency: row.currency,
    paymentMethod: row.payment_method,
    settlementAt: row.settlement_at,
    emailDeliveryStatus: emailEvent?.status ?? "NOT_QUEUED",
    activeThrough: canCopy && license ? addUtcDays(license.exp, -1) : null,
    licenseFile: canCopy ? license?.license_file : null
  };
}

export async function processMidtransNotification(
  env: PaymentsEnvironment,
  rawNotification: MidtransNotification,
  nowEpochMillis = Date.now(),
  expectedPublicKeySha256?: string
): Promise<{ status: string; duplicate?: boolean }> {
  const credentials = readMidtransCredentials(env);
  if (!await verifyMidtransNotificationSignature(rawNotification, credentials.signatureSecretKey)) {
    throw new Error("MIDTRANS_SIGNATURE_INVALID");
  }
  if (typeof rawNotification.order_id !== "string" ||
      typeof rawNotification.currency !== "string" || rawNotification.currency !== "IDR") {
    throw new Error("MIDTRANS_NOTIFICATION_INVALID");
  }
  if (env.MIDTRANS_MERCHANT_ID && rawNotification.merchant_id !== env.MIDTRANS_MERCHANT_ID) {
    throw new Error("MIDTRANS_MERCHANT_MISMATCH");
  }
  const order = await env.DB.prepare(
    "SELECT o.id,o.customer_id,o.term,o.amount_rupiah,o.currency,o.payment_status,o.provider_status,o.provider_transaction_id," +
    "c.store_name,c.email,c.hwid FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.id=?"
  ).bind(rawNotification.order_id).first<{
    id: string; customer_id: string; term: "MONTHLY" | "ANNUAL"; amount_rupiah: number;
    currency: string; payment_status: string; provider_status: string | null;
    provider_transaction_id: string | null;
    store_name: string; email: string; hwid: string;
  }>();
  if (!order) throw new Error("MIDTRANS_ORDER_NOT_FOUND");
  if (order.currency !== "IDR") throw new Error("MIDTRANS_ORDER_CURRENCY_INVALID");
  if (parseIdrAmount(rawNotification.gross_amount) !== order.amount_rupiah) {
    throw new Error("MIDTRANS_AMOUNT_MISMATCH");
  }

  const transactionId = safeProviderString(rawNotification.transaction_id, 120);
  if (order.provider_transaction_id && transactionId && order.provider_transaction_id !== transactionId) {
    throw new Error("MIDTRANS_TRANSACTION_MISMATCH");
  }
  if (transactionId) {
    const reused = await env.DB.prepare(
      "SELECT id FROM orders WHERE provider_transaction_id=? AND id<>?"
    ).bind(transactionId, order.id).first<{ id: string }>();
    if (reused) throw new Error("MIDTRANS_TRANSACTION_REUSED");
  }

  const state = classifyMidtransStatus(rawNotification);
  const providerStatus = safeProviderString(rawNotification.transaction_status, 40)?.toLowerCase() ?? "unknown";
  const paymentMethod = safeProviderString(rawNotification.payment_type, 80);
  const providerTime = safeProviderString(rawNotification.transaction_time, 40);
  const settlementAt = safeProviderString(rawNotification.settlement_time, 40);
  const fee = parseIdrAmount(rawNotification.fee_amount);
  const net = parseIdrAmount(rawNotification.net_amount);
  const refund = parseIdrAmount((rawNotification as Record<string, unknown>).refund_amount);
  const now = new Date(nowEpochMillis).toISOString();

  if (state === "REFUNDED" || state === "PARTIALLY_REFUNDED") {
    const licenseStatus = state === "REFUNDED" ? "REFUNDED" : "PARTIALLY_REFUNDED";
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE orders SET provider_status=?,provider_transaction_id=COALESCE(provider_transaction_id,?)," +
        "payment_method=COALESCE(?,payment_method),provider_transaction_time=COALESCE(?,provider_transaction_time)," +
        "refund_amount=?,updated_at=? WHERE id=? AND payment_status='PAID'"
      ).bind(providerStatus, transactionId, paymentMethod, providerTime, refund, now, order.id),
      env.DB.prepare(
        "UPDATE licenses SET status=? WHERE order_id=? AND status='ACTIVE'"
      ).bind(licenseStatus, order.id)
    ]);
    return { status: licenseStatus };
  }

  if (state !== "PAID") {
    const mappedPaymentStatus = state === "EXPIRED" ? "EXPIRED" : state === "FAILED" ? "FAILED" : "PENDING";
    await env.DB.prepare(
      "UPDATE orders SET provider_status=?,provider_transaction_id=COALESCE(provider_transaction_id,?)," +
      "payment_method=COALESCE(?,payment_method),provider_transaction_time=COALESCE(?,provider_transaction_time)," +
      "payment_status=CASE WHEN payment_status='PENDING' THEN ? " +
      "WHEN payment_status IN ('FAILED','EXPIRED') AND ?='PENDING' THEN payment_status " +
      "ELSE ? END,updated_at=? WHERE id=? AND payment_status<>'PAID'"
    ).bind(providerStatus, transactionId, paymentMethod, providerTime, mappedPaymentStatus, mappedPaymentStatus, now, order.id).run();
    return { status: mappedPaymentStatus };
  }

  if (isRefundedStatus(order.provider_status)) return { status: "REFUNDED", duplicate: true };
  const existingLicense = await env.DB.prepare(
    "SELECT id FROM licenses WHERE order_id=?"
  ).bind(order.id).first<{ id: string }>();
  if (existingLicense) {
    return { status: "PAID", duplicate: true };
  }
  if (!env.EMAIL_OUTBOX_ENCRYPTION_KEY) throw new Error("INVALID_ENCRYPTION_KEY");

  const today = new Date(nowEpochMillis).toISOString().slice(0, 10);
  const trial = await env.DB.prepare(
    "SELECT exp FROM licenses WHERE customer_id=? AND entitlement_type='TRIAL' AND status='ACTIVE' ORDER BY exp DESC LIMIT 1"
  ).bind(order.customer_id).first<{ exp: string }>();
  const paid = await env.DB.prepare(
    "SELECT exp FROM licenses WHERE customer_id=? AND entitlement_type='PAID' AND status='ACTIVE' ORDER BY exp DESC LIMIT 1"
  ).bind(order.customer_id).first<{ exp: string }>();
  const termDays = order.term === "MONTHLY" ? 30 : 365;
  const dates = calculateNewExpiry(today, termDays as 30 | 365, trial?.exp, paid?.exp);
  const payload = {
    v: 1 as const,
    email: order.email,
    hwid: order.hwid,
    plan: "COMPLETE" as const,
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
      amountRupiah: order.amount_rupiah
    }),
    outboxKey
  );
  const licenseId = base64Url(randomBytes(18));
  const outboxId = base64Url(randomBytes(18));
  const modulesJson = JSON.stringify(["COMPLETE"]);
  const feeSource = fee === null ? null : "MIDTRANS_WEBHOOK";

  await env.DB.batch([
    env.DB.prepare(
      "UPDATE orders SET payment_status='PAID',provider_status=?,provider_transaction_id=COALESCE(provider_transaction_id,?)," +
      "payment_method=?,provider_transaction_time=?,settlement_at=?,paid_at=?,fee_amount=?,net_amount=?,fee_source=?,updated_at=? " +
      "WHERE id=? AND payment_status IN ('PENDING','FAILED','EXPIRED')"
    ).bind(providerStatus, transactionId, paymentMethod, providerTime, settlementAt, settlementAt ?? providerTime, fee, net, feeSource, now, order.id),
    env.DB.prepare(
      "INSERT INTO licenses(id,customer_id,order_id,payload,license_file,plan,modules,issued,exp,status,entitlement_type,created_at) " +
      "SELECT ?,?,o.id,?,?,'COMPLETE',?,?,?,'ACTIVE','PAID',? FROM orders o " +
      "WHERE o.id=? AND o.payment_status='PAID' AND NOT EXISTS(SELECT 1 FROM licenses WHERE order_id=o.id) " +
      "ON CONFLICT(order_id) DO NOTHING"
    ).bind(licenseId, order.customer_id, signed.canonical, signed.file, modulesJson, dates.issued, dates.exp, now, order.id),
    env.DB.prepare(
      "INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,license_id,order_id,recipient_email," +
      "sensitive_payload_ciphertext,sensitive_payload_nonce,encryption_key_version,status,attempt_count,created_at,updated_at) " +
      "SELECT ?,?,'PAID_LICENSE',c.id,l.id,o.id,c.email,?,?,1,'PENDING',0,?,? " +
      "FROM orders o JOIN customers c ON c.id=o.customer_id JOIN licenses l ON l.order_id=o.id WHERE o.id=? " +
      "ON CONFLICT(idempotency_key) DO NOTHING"
    ).bind(outboxId, outboxKey, envelope.ciphertext, envelope.nonce, now, now, order.id)
  ]);
  return { status: "PAID", duplicate: false };
}

