export type MidtransEnvironment = "sandbox" | "production";

export interface MidtransEnvironmentVariables {
  MIDTRANS_ENVIRONMENT?: string;
  MIDTRANS_SANDBOX_SERVER_KEY?: string;
  MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY?: string;
  MIDTRANS_SANDBOX_CLIENT_KEY?: string;
  MIDTRANS_PRODUCTION_SERVER_KEY?: string;
  MIDTRANS_PRODUCTION_SIGNATURE_SECRET_KEY?: string;
  MIDTRANS_PRODUCTION_CLIENT_KEY?: string;
  MIDTRANS_SIGNATURE_SECRET_KEY_PREVIOUS?: string;
}

export interface MidtransCredentials {
  environment: MidtransEnvironment;
  serverKey: string;
  signatureSecretKey: string;
  clientKey: string;
  previousSignatureSecretKey?: string;
}

export interface MidtransOrderInput {
  orderId: string;
  term: "MONTHLY" | "ANNUAL";
  storeName: string;
  email: string;
  whatsapp: string;
  amountRupiah?: number;
  termDays?: number;
}

export interface MidtransSnapSession {
  token: string;
  redirectUrl: string;
  clientKey: string;
  environment: MidtransEnvironment;
}

export interface MidtransNotification {
  order_id?: unknown;
  status_code?: unknown;
  gross_amount?: unknown;
  signature_key?: unknown;
  transaction_status?: unknown;
  fraud_status?: unknown;
  transaction_id?: unknown;
  payment_type?: unknown;
  transaction_time?: unknown;
  settlement_time?: unknown;
  currency?: unknown;
  merchant_id?: unknown;
  fee_amount?: unknown;
  net_amount?: unknown;
  refund_amount?: unknown;
  refund_chargeback_id?: unknown;
  refunds?: unknown;
}

const encoder = new TextEncoder();

export function readMidtransCredentials(env: MidtransEnvironmentVariables): MidtransCredentials {
  const environment = (env.MIDTRANS_ENVIRONMENT ?? "sandbox").trim().toLowerCase();
  if (environment !== "sandbox" && environment !== "production") {
    throw new Error("MIDTRANS_ENVIRONMENT_INVALID");
  }
  const prefix = environment === "sandbox" ? "MIDTRANS_SANDBOX" : "MIDTRANS_PRODUCTION";
  const serverKey = env[prefix + "_SERVER_KEY"];
  const signatureSecretKey = env[prefix + "_SIGNATURE_SECRET_KEY"];
  const clientKey = env[prefix + "_CLIENT_KEY"];
  if (!serverKey || !signatureSecretKey || !clientKey) {
    throw new Error("MIDTRANS_CREDENTIALS_UNAVAILABLE");
  }
  return {
    environment,
    serverKey,
    signatureSecretKey,
    clientKey,
    ...(env.MIDTRANS_SIGNATURE_SECRET_KEY_PREVIOUS
      ? { previousSignatureSecretKey: env.MIDTRANS_SIGNATURE_SECRET_KEY_PREVIOUS }
      : {})
  };
}

export function amountForTerm(term: "MONTHLY" | "ANNUAL"): number {
  return term === "MONTHLY" ? 99_900 : 999_000;
}

export function parseIdrAmount(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value);
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const parts = text.split(".");
  if (parts[1] && /[1-9]/.test(parts[1])) return null;
  const amount = Number(parts[0]);
  return Number.isSafeInteger(amount) && amount >= 0 ? amount : null;
}

function toBasicAuthorization(serverKey: string): string {
  if (!/^[\x21-\x7e]+$/.test(serverKey)) throw new Error("MIDTRANS_SERVER_KEY_INVALID");
  return "Basic " + btoa(serverKey + ":");
}

function approvedSnapRedirect(value: unknown, environment: MidtransEnvironment): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    const expectedHost = environment === "sandbox" ? "app.sandbox.midtrans.com" : "app.midtrans.com";
    return url.protocol === "https:" && url.hostname === expectedHost &&
      (url.port === "" || url.port === "443") && url.username === "" &&
      url.password === "" && url.pathname.startsWith("/snap/v2/vtweb/");
  } catch {
    return false;
  }
}

export async function createSnapTransaction(
  credentials: MidtransCredentials,
  order: MidtransOrderInput,
  fetcher: typeof fetch = fetch
): Promise<MidtransSnapSession> {
  if (!/^[A-Za-z0-9._~-]{1,50}$/.test(order.orderId)) throw new Error("MIDTRANS_ORDER_ID_INVALID");
  const amount = order.amountRupiah ?? amountForTerm(order.term);
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error("INVALID_CONFIG");
  const termDays = order.termDays ?? (order.term === "MONTHLY" ? 30 : 365);
  if (!Number.isSafeInteger(termDays) || termDays <= 0) throw new Error("INVALID_CONFIG");
  const endpoint = credentials.environment === "sandbox"
    ? "https://app.sandbox.midtrans.com/snap/v1/transactions"
    : "https://app.midtrans.com/snap/v1/transactions";
  const body = {
    transaction_details: { order_id: order.orderId, gross_amount: amount },
    item_details: [{
      id: "BERKAH-POS-COMPLETE",
      price: amount,
      quantity: 1,
      name: "BERKAH POS COMPLETE - " + termDays + " hari"
    }],
    customer_details: { first_name: order.storeName.slice(0, 50), email: order.email, phone: order.whatsapp }
  };
  let response: Response;
  try {
    response = await fetcher(endpoint, {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: toBasicAuthorization(credentials.serverKey),
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    });
  } catch {
    throw new Error("MIDTRANS_SNAP_RESULT_UNKNOWN");
  }
  if (!response.ok) {
    throw new Error(response.status >= 500 ? "MIDTRANS_SNAP_RESULT_UNKNOWN" : "MIDTRANS_SNAP_CREATE_REJECTED");
  }
  let payload: unknown;
  try { payload = await response.json(); } catch { throw new Error("MIDTRANS_SNAP_RESULT_UNKNOWN"); }
  if (!payload || typeof payload !== "object") throw new Error("MIDTRANS_SNAP_RESPONSE_INVALID");
  const record = payload as Record<string, unknown>;
  if (typeof record.token !== "string" || !/^[A-Za-z0-9_-]{8,200}$/.test(record.token) ||
      !approvedSnapRedirect(record.redirect_url, credentials.environment)) {
    throw new Error("MIDTRANS_SNAP_RESPONSE_INVALID");
  }
  return { token: record.token, redirectUrl: record.redirect_url as string, clientKey: credentials.clientKey, environment: credentials.environment };
}

export async function verifyMidtransNotificationSignature(
  notification: MidtransNotification,
  signatureSecretKey: string
): Promise<boolean> {
  if (typeof notification.order_id !== "string" ||
      typeof notification.status_code !== "string" ||
      typeof notification.gross_amount !== "string" ||
      typeof notification.signature_key !== "string" ||
      !/^[0-9a-f]{128}$/i.test(notification.signature_key) || !signatureSecretKey) return false;
  const source = notification.order_id + notification.status_code + notification.gross_amount + signatureSecretKey;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-512", encoder.encode(source)));
  const expected = Array.from(digest, value => value.toString(16).padStart(2, "0")).join("");
  const received = notification.signature_key.toLowerCase();
  if (expected.length !== received.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index++) difference |= expected.charCodeAt(index) ^ received.charCodeAt(index);
  return difference === 0;
}


/** Verify a notification using the current key, then the owner-configured overlap key. */
export async function verifyMidtransNotificationSignatureWithKeys(
  notification: MidtransNotification,
  currentSecret: string,
  previousSecret?: string
): Promise<"CURRENT" | "PREVIOUS" | null> {
  if (await verifyMidtransNotificationSignature(notification, currentSecret)) return "CURRENT";
  if (previousSecret && await verifyMidtransNotificationSignature(notification, previousSecret)) return "PREVIOUS";
  return null;
}

export async function getMidtransTransactionStatus(
  credentials: MidtransCredentials,
  orderId: string,
  fetcher: typeof fetch = fetch
): Promise<MidtransNotification> {
  if (!/^[A-Za-z0-9._~-]{1,50}$/.test(orderId)) throw new Error("MIDTRANS_ORDER_ID_INVALID");
  const host = credentials.environment === "sandbox"
    ? "api.sandbox.midtrans.com"
    : "api.midtrans.com";
  const endpoint = "https://" + host + "/v2/" + encodeURIComponent(orderId) + "/status";
  let response: Response;
  try {
    response = await fetcher(endpoint, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: toBasicAuthorization(credentials.serverKey)
      },
      signal: AbortSignal.timeout(8_000)
    });
  } catch {
    throw new Error("MIDTRANS_STATUS_UNAVAILABLE");
  }
  if (!response.ok) throw new Error("MIDTRANS_STATUS_UNAVAILABLE");
  let payload: unknown;
  try { payload = await response.json(); } catch {
    throw new Error("MIDTRANS_STATUS_UNVERIFIED");
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("MIDTRANS_STATUS_UNVERIFIED");
  }
  return payload as MidtransNotification;
}

/** Midtrans timestamps without an offset are GMT+7; persist their UTC instant/date. */
export function midtransTimestampToUtc(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const text = value.trim();
  let date: Date;
  const local = text.match(/^(\\d{4})-(\\d{2})-(\\d{2})[ T](\\d{2}):(\\d{2}):(\\d{2})(?:\\.(\\d{1,3}))?$/);
  if (local) {
    const [, year, month, day, hour, minute, second, fraction = "0"] = local;
    date = new Date(Date.UTC(
      Number(year), Number(month) - 1, Number(day),
      Number(hour) - 7, Number(minute), Number(second), Number(fraction.padEnd(3, "0"))
    ));
  } else {
    date = new Date(text);
  }
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function classifyMidtransStatus(notification: MidtransNotification):
  "PAID" | "PENDING" | "EXPIRED" | "FAILED" | "REFUNDED" | "PARTIALLY_REFUNDED" | "UNKNOWN" {
  const status = typeof notification.transaction_status === "string" ? notification.transaction_status.toLowerCase() : "";
  if (status === "settlement") return "PAID";
  if (status === "capture") {
    if (notification.fraud_status === "accept") return "PAID";
    if (notification.fraud_status === "deny") return "FAILED";
    return "PENDING";
  }
  if (status === "pending" || status === "authorize") return "PENDING";
  if (status === "expire") return "EXPIRED";
  if (status === "refund" || status === "chargeback") return "REFUNDED";
  if (status === "partial_refund" || status === "partial_chargeback") return "PARTIALLY_REFUNDED";
  if (status === "cancel" || status === "deny" || status === "failure") return "FAILED";
  return "UNKNOWN";
}
