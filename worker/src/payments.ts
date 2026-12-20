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
  LICENSE_ACTIVE_KEY_VERSION?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V1?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V1?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V2?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V2?: string;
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
  const existing = await env.DB.prepare(
    "SELECT o.id,o.customer_id,o.term,o.amount_rupiah,o.currency,o.payment_status,o.payment_state,o.provider_status," +
    "o.snap_state,o.snap_token,o.snap_redirect_url,o.updated_at,o.price_snapshot,o.term_days_snapshot," +
    "o.grace_days_snapshot,o.refund_window_days_snapshot,o.config_snapshot_json," +
    "c.store_name,c.email,c.hwid,c.whatsapp FROM orders o JOIN customers c ON c.id=o.customer_id " +
    "WHERE o.idempotency_key=?"
  ).bind(keyHash).first<OrderRow>();

  if (existing && (
    existing.term !== input.term ||
    existing.email !== email ||
    existing.hwid !== input.hwid
  )) throw new Error("IDEMPOTENCY_CONFLICT");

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

    // Legacy column amount_rupiah retains its original CHECK-constrained compatibility value.
    // price_snapshot is the sole authoritative current amount for all commercial operations.
    const legacyAmountRupiah = input.term === "MONTHLY" ? 99_900 : 999_000;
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
      "INSERT INTO orders(" +
      "id,customer_id,term,amount_rupiah,currency,payment_status,created_at,updated_at," +
      "request_idempotency_key_hash,snap_state,price_snapshot,term_days_snapshot,grace_days_snapshot," +
      "refund_window_days_snapshot,idempotency_key,payment_state,receipt_token_hash,receipt_token_expires_at,config_snapshot_json" +
      ") VALUES(?,?,?,?,'IDR','PENDING',?,? ,?,'NOT_CREATED',?,?,?,?,?,'PENDING',?,?,?) " +
      "ON CONFLICT(idempotency_key) DO NOTHING"
    ).bind(
      orderId, customer.id, input.term, legacyAmountRupiah, now, now, keyHash,
      priceSnapshot, termDaysSnapshot, config.grace_days, 7, keyHash,
      receiptHash, receiptExpires, snapshot
    ).run();

    order = await env.DB.prepare(
      "SELECT o.id,o.customer_id,o.term,o.amount_rupiah,o.currency,o.payment_status,o.payment_state,o.provider_status," +
      "o.snap_state,o.snap_token,o.snap_redirect_url,o.updated_at,o.price_snapshot,o.term_days_snapshot," +
      "o.grace_days_snapshot,o.refund_window_days_snapshot,o.config_snapshot_json," +
      "c.store_name,c.email,c.hwid,c.whatsapp FROM orders o JOIN customers c ON c.id=o.customer_id " +
      "WHERE o.idempotency_key=?"
    ).bind(keyHash).first<OrderRow>();
    if (!order) throw new Error("ORDER_WRITE_FAILED");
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
    "SELECT o.id,o.customer_id,o.term,o.amount_rupiah,o.currency,o.payment_status,o.payment_state," +
    "o.price_snapshot,o.term_days_snapshot,o.grace_days_snapshot,o.config_snapshot_json,o.provider_status," +
    "o.provider_transaction_id,c.email,c.hwid FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.id=?"
  ).bind(rawNotification.order_id).first<{
    id:string;customer_id:string;term:"MONTHLY"|"ANNUAL";amount_rupiah:number;currency:string;
    payment_status:string;payment_state:string;price_snapshot:number;term_days_snapshot:number;
    grace_days_snapshot:number;config_snapshot_json:string;provider_status:string|null;
    provider_transaction_id:string|null;email:string;hwid:string;
  }>();
  if (!order) throw new Error("MIDTRANS_ORDER_NOT_FOUND");
  if (order.currency !== "IDR") throw new Error("MIDTRANS_ORDER_CURRENCY_INVALID");
  if (parseIdrAmount(rawNotification.gross_amount) !== order.price_snapshot) throw new Error("MIDTRANS_AMOUNT_MISMATCH");

  const transactionId = safeProviderString(rawNotification.transaction_id, 120);
  if (order.provider_transaction_id && transactionId && order.provider_transaction_id !== transactionId) {
    throw new Error("MIDTRANS_TRANSACTION_MISMATCH");
  }
  if (transactionId) {
    const reused = await env.DB.prepare(
      "SELECT id FROM orders WHERE provider_transaction_id=? AND id<>?"
    ).bind(transactionId,order.id).first<{id:string}>();
    if (reused) throw new Error("MIDTRANS_TRANSACTION_REUSED");
  }

  const state = classifyMidtransStatus(rawNotification);
  const providerStatus = safeProviderString(rawNotification.transaction_status,40)?.toLowerCase() ?? "unknown";
  const paymentMethod = safeProviderString(rawNotification.payment_type,80);
  const providerTime = safeProviderString(rawNotification.transaction_time,40);
  const settlementAt = safeProviderString(rawNotification.settlement_time,40);
  const fee = parseIdrAmount(rawNotification.fee_amount);
  const net = parseIdrAmount(rawNotification.net_amount);
  const refund = parseIdrAmount((rawNotification as Record<string,unknown>).refund_amount);
  const now = new Date(nowEpochMillis).toISOString();

  const rawState = typeof rawNotification.transaction_status === "string"
    ? rawNotification.transaction_status.toLowerCase() : "";
  if (rawState === "refund" || rawState === "chargeback" ||
      rawState === "partial_refund" || rawState === "partial_chargeback") {
    const partial = rawState.startsWith("partial_");
    const paymentState = partial ? "NEEDS_MANUAL_REVIEW" :
      rawState === "refund" ? "REFUNDED" : "CHARGEBACK";
    await env.DB.prepare(
      "UPDATE orders SET payment_state=?,payment_status=CASE WHEN ?='REFUNDED' THEN 'REFUNDED' ELSE payment_status END," +
      "provider_status=?,provider_transaction_id=COALESCE(provider_transaction_id,?),payment_method=COALESCE(?,payment_method)," +
      "provider_transaction_time=COALESCE(?,provider_transaction_time),refund_amount=?,updated_at=? " +
      "WHERE id=? AND payment_state IN ('PAID','REFUNDED','CHARGEBACK','PARTIAL_REFUND','PARTIAL_CHARGEBACK','NEEDS_MANUAL_REVIEW')"
    ).bind(paymentState,paymentState,providerStatus,transactionId,paymentMethod,providerTime,refund,now,order.id).run();
    return { status: paymentState };
  }

  if (order.payment_state === "REFUNDED" || order.payment_state === "CHARGEBACK" ||
      order.payment_state === "PARTIAL_REFUND" || order.payment_state === "PARTIAL_CHARGEBACK" ||
      order.payment_state === "NEEDS_MANUAL_REVIEW") {
    return { status: order.payment_state, duplicate: true };
  }

  if (state !== "PAID") {
    const paymentState = rawState === "expire" ? "EXPIRED" :
      rawState === "cancel" ? "CANCELLED" :
      rawState === "deny" || rawState === "failure" ? "DENIED" : "PENDING";
    const oldStatus = paymentState === "EXPIRED" ? "EXPIRED" :
      paymentState === "CANCELLED" || paymentState === "DENIED" ? "FAILED" : "PENDING";
    await env.DB.prepare(
      "UPDATE orders SET payment_state=?,payment_status=CASE WHEN payment_status='PENDING' THEN ? ELSE payment_status END," +
      "provider_status=?,provider_transaction_id=COALESCE(provider_transaction_id,?),payment_method=COALESCE(?,payment_method)," +
      "provider_transaction_time=COALESCE(?,provider_transaction_time),updated_at=? " +
      "WHERE id=? AND payment_state='PENDING'"
    ).bind(paymentState,oldStatus,providerStatus,transactionId,paymentMethod,providerTime,now,order.id).run();
    return { status: paymentState };
  }

  if (order.payment_state !== "PENDING" && order.payment_state !== "PAID") {
    return { status: "NEEDS_MANUAL_REVIEW", duplicate: true };
  }
  const existingLicense = await env.DB.prepare("SELECT id FROM licenses WHERE order_id=?")
    .bind(order.id).first<{id:string}>();
  if (existingLicense) return { status: "PAID", duplicate: true };
  if (!env.EMAIL_OUTBOX_ENCRYPTION_KEY) throw new Error("INVALID_ENCRYPTION_KEY");

  const settlementCandidate = settlementAt ?? providerTime;
  let settlementDate = new Date(nowEpochMillis).toISOString().slice(0,10);
  if (settlementCandidate) {
    const parsed = new Date(settlementCandidate);
    if (!Number.isNaN(parsed.getTime())) settlementDate = parsed.toISOString().slice(0,10);
  }
  const trial = await env.DB.prepare(
    "SELECT MAX(exp) AS exp FROM licenses WHERE hwid=? AND plan_term='TRIAL'"
  ).bind(order.hwid).first<{exp:string|null}>();
  const paid = await env.DB.prepare(
    "SELECT MAX(l.exp) AS exp FROM licenses l JOIN orders o ON o.id=l.order_id " +
    "WHERE l.hwid=? AND l.plan_term IN ('MONTHLY','ANNUAL') AND " +
    "o.payment_state NOT IN ('REFUNDED','CHARGEBACK','PARTIAL_REFUND','PARTIAL_CHARGEBACK','NEEDS_MANUAL_REVIEW')"
  ).bind(order.hwid).first<{exp:string|null}>();
  const dates = calculateNewExpiry(settlementDate,order.term_days_snapshot as 30|365,trial?.exp,paid?.exp);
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
    ? await signLicense(env,payload,expectedPublicKeySha256)
    : await signLicense(env,payload);
  const outboxKey = "PAID_LICENSE:" + order.id;
  const envelope = await encryptEnvelope(
    env.EMAIL_OUTBOX_ENCRYPTION_KEY,
    JSON.stringify({
      license:signed.file,
      orderId:order.id,
      term:order.term,
      termDays:order.term_days_snapshot,
      amountRupiah:order.price_snapshot,
      aktifSampai:addUtcDays(dates.exp,-1)
    }),
    outboxKey
  );
  const licenseId=base64Url(randomBytes(18));
  const outboxId=base64Url(randomBytes(18));
  const configSnapshot=JSON.stringify({
    order_config_snapshot:JSON.parse(order.config_snapshot_json),
    term_days:order.term_days_snapshot,
    grace_days:order.grace_days_snapshot
  });
  const modulesJson=JSON.stringify(["COMPLETE"]);
  // A single D1 batch keeps payment transition, licence insertion and email-outbox
  // enqueue atomic. If any statement fails, D1 rolls back the complete batch.
  const committed = await env.DB.batch([
    env.DB.prepare(
      "UPDATE orders SET payment_status='PAID',payment_state='PAID',provider_status=?,provider_transaction_id=COALESCE(provider_transaction_id,?),"+
      "payment_method=?,provider_transaction_time=?,settlement_at=?,paid_at=?,settlement_date_utc=?,fee_amount=?,net_amount=?,fee_source=?,updated_at=? "+
      "WHERE id=? AND payment_state='PENDING'"
    ).bind(providerStatus,transactionId,paymentMethod,providerTime,settlementAt,settlementAt??providerTime,
      settlementDate,fee,net,fee===null?null:"MIDTRANS_WEBHOOK",now,order.id),
    env.DB.prepare(
      "INSERT INTO licenses(id,customer_id,order_id,payload,license_file,plan,modules,issued,exp,status,entitlement_type,created_at,"+
      "hwid,plan_term,key_version,config_snapshot_json,term_days_snapshot) "+
      "SELECT ?,?,?,?,?,'COMPLETE',?,?,?,'ACTIVE','PAID',?,?,?,?,?,? "+
      "WHERE EXISTS(SELECT 1 FROM orders WHERE id=? AND payment_state='PAID') "+
      "ON CONFLICT(order_id) DO NOTHING"
    ).bind(licenseId,order.customer_id,order.id,signed.canonical,signed.file,modulesJson,dates.issued,dates.exp,now,
      order.hwid,order.term,version,configSnapshot,order.term_days_snapshot,order.id),
    env.DB.prepare(
      "INSERT INTO email_outbox(id,idempotency_key,event_type,customer_id,trial_verification_id,template_variables_json,"+
      "license_id,order_id,recipient_email,sensitive_payload_ciphertext,sensitive_payload_nonce,encryption_key_version,status,attempt_count,created_at,updated_at) "+
      "SELECT ?,?,'PAID_LICENSE',o.customer_id,NULL,?,?,?,?,?,?,1,'PENDING',0,?,? FROM orders o "+
      "JOIN licenses l ON l.order_id=o.id WHERE o.id=? AND o.payment_state='PAID' "+
      "ON CONFLICT(idempotency_key) DO NOTHING"
    ).bind(outboxId,outboxKey,JSON.stringify({template:"PAID_LICENSE",licenseId}),licenseId,order.id,
      order.email,envelope.ciphertext,envelope.nonce,now,now,order.id)
  ]);
  if ((committed[0]?.meta?.changes??0)!==1) {
    const current=await env.DB.prepare("SELECT payment_state FROM orders WHERE id=?").bind(order.id).first<{payment_state:string}>();
    if (current?.payment_state==="PAID" &&
        await env.DB.prepare("SELECT id FROM licenses WHERE order_id=?").bind(order.id).first()) {
      return {status:"PAID",duplicate:true};
    }
    return {status:current?.payment_state??"NEEDS_MANUAL_REVIEW",duplicate:true};
  }
  if ((committed[1]?.meta?.changes??0)!==1) {
    throw new Error("LICENSE_ISSUANCE_ATOMICITY_FAILURE");
  }
  if ((committed[2]?.meta?.changes??0)!==1) {
    throw new Error("LICENSE_EMAIL_OUTBOX_ATOMICITY_FAILURE");
  }
  return {status:"PAID",duplicate:false};
}
