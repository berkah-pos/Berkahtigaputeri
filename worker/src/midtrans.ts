export type MidtransEnvironment = "sandbox" | "production";
export interface MidtransEnvironmentVariables {
  MIDTRANS_ENVIRONMENT?: string;
  MIDTRANS_SANDBOX_SERVER_KEY?: string;
  MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY?: string;
  MIDTRANS_SIGNATURE_SECRET_KEY_PREVIOUS?: string;
  MIDTRANS_SANDBOX_CLIENT_KEY?: string;
  MIDTRANS_PRODUCTION_SERVER_KEY?: string;
  MIDTRANS_PRODUCTION_SIGNATURE_SECRET_KEY?: string;
  MIDTRANS_PRODUCTION_CLIENT_KEY?: string;
  MIDTRANS_MERCHANT_ID?: string;
}
export interface MidtransCredentials {
  environment: MidtransEnvironment;
  serverKey: string;
  signatureSecretKey: string;
  previousSignatureSecretKey?: string;
  clientKey: string;
  merchantId?: string;
}
export interface MidtransOrderInput {
  orderId: string;
  term: "MONTHLY" | "ANNUAL";
  termDaysSnapshot: number;
  priceSnapshot: number;
  email: string;
  storeName?: string;
  whatsapp?: string;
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
  refund_transaction_id?: unknown;
}
export interface MidtransStatus {
  order_id?: unknown;
  transaction_id?: unknown;
  transaction_status?: unknown;
  fraud_status?: unknown;
  status_code?: unknown;
  gross_amount?: unknown;
  currency?: unknown;
  merchant_id?: unknown;
  payment_type?: unknown;
  settlement_time?: unknown;
  transaction_time?: unknown;
  fee_amount?: unknown;
  net_amount?: unknown;
  refund_amount?: unknown;
  [key: string]: unknown;
}
const encoder = new TextEncoder();

export function readMidtransCredentials(env: MidtransEnvironmentVariables): MidtransCredentials {
  const environment = (env.MIDTRANS_ENVIRONMENT ?? "sandbox").trim().toLowerCase();
  if (environment !== "sandbox" && environment !== "production") throw new Error("MIDTRANS_ENVIRONMENT_INVALID");
  const prefix = environment === "sandbox" ? "MIDTRANS_SANDBOX" : "MIDTRANS_PRODUCTION";
  const serverKey = environment === "sandbox" ? env.MIDTRANS_SANDBOX_SERVER_KEY : env.MIDTRANS_PRODUCTION_SERVER_KEY;
  const signatureSecretKey = environment === "sandbox"
    ? env.MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY
    : env.MIDTRANS_PRODUCTION_SIGNATURE_SECRET_KEY;
  const clientKey = environment === "sandbox" ? env.MIDTRANS_SANDBOX_CLIENT_KEY : env.MIDTRANS_PRODUCTION_CLIENT_KEY;
  if (!serverKey || !signatureSecretKey || !clientKey) throw new Error("MIDTRANS_CREDENTIALS_UNAVAILABLE");
  return {
    environment,
    serverKey,
    signatureSecretKey,
    clientKey,
    ...(env.MIDTRANS_SIGNATURE_SECRET_KEY_PREVIOUS
      ? { previousSignatureSecretKey: env.MIDTRANS_SIGNATURE_SECRET_KEY_PREVIOUS }
      : {}),
    ...(env.MIDTRANS_MERCHANT_ID ? { merchantId: env.MIDTRANS_MERCHANT_ID } : {})
  };
}
export function parseIdrAmount(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value);
  if (!/^\\d+(?:\\.\\d{1,2})?$/.test(text)) return null;
  const parts = text.split(".");
  if (parts[1] && /[1-9]/.test(parts[1])) return null;
  const amount = Number(parts[0]);
  return Number.isSafeInteger(amount) && amount >= 0 ? amount : null;
}
function toBasicAuthorization(serverKey: string): string {
  if (!/^[\\x21-\\x7e]+$/.test(serverKey)) throw new Error("MIDTRANS_SERVER_KEY_INVALID");
  return "Basic " + btoa(serverKey + ":");
}
function approvedSnapRedirect(value: unknown, environment: MidtransEnvironment): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    const host = environment === "sandbox" ? "app.sandbox.midtrans.com" : "app.midtrans.com";
    return url.protocol === "https:" && url.hostname === host && (url.port === "" || url.port === "443") &&
      url.username === "" && url.password === "" && url.pathname.startsWith("/snap/v2/vtweb/");
  } catch { return false; }
}
export async function createSnapTransaction(
  credentials: MidtransCredentials,
  order: MidtransOrderInput,
  fetcher: typeof fetch = fetch
): Promise<MidtransSnapSession> {
  if (!/^[A-Za-z0-9._~-]{1,50}$/.test(order.orderId) ||
      !Number.isSafeInteger(order.priceSnapshot) || order.priceSnapshot < 1 ||
      !Number.isSafeInteger(order.termDaysSnapshot) || order.termDaysSnapshot < 1) {
    throw new Error("MIDTRANS_ORDER_SNAPSHOT_INVALID");
  }
  const endpoint = credentials.environment === "sandbox"
    ? "https://app.sandbox.midtrans.com/snap/v1/transactions"
    : "https://app.midtrans.com/snap/v1/transactions";
  const body = {
    transaction_details: { order_id: order.orderId, gross_amount: order.priceSnapshot },
    item_details: [{
      id: "BERKAH-POS-COMPLETE",
      price: order.priceSnapshot,
      quantity: 1,
      name: "BERKAH POS COMPLETE - " + order.termDaysSnapshot + " hari"
    }],
    customer_details: {
      first_name: typeof order.storeName === "string" ? order.storeName.slice(0, 50) : "Pelanggan",
      email: order.email,
      ...(order.whatsapp ? { phone: order.whatsapp } : {})
    }
  };
  let response: Response;
  try {
    response = await fetcher(endpoint, {
      method: "POST",
      headers: { Accept: "application/json", Authorization: toBasicAuthorization(credentials.serverKey), "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
  } catch { throw new Error("MIDTRANS_SNAP_RESULT_UNKNOWN"); }
  if (!response.ok) throw new Error(response.status >= 500 ? "MIDTRANS_SNAP_RESULT_UNKNOWN" : "MIDTRANS_SNAP_CREATE_REJECTED");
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
async function signatureMatches(notification: MidtransNotification, secret: string): Promise<boolean> {
  if (!/^[0-9a-f]{128}$/i.test(String(notification.signature_key ?? "")) || !secret) return false;
  const source = String(notification.order_id) + String(notification.status_code) + String(notification.gross_amount) + secret;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-512", encoder.encode(source)));
  const expected = Array.from(digest, value => value.toString(16).padStart(2, "0")).join("");
  const actual = String(notification.signature_key).toLowerCase();
  let difference = expected.length ^ actual.length;
  for (let i = 0; i < Math.min(expected.length, actual.length); i++) difference |= expected.charCodeAt(i) ^ actual.charCodeAt(i);
  return difference === 0;
}
export async function verifyMidtransNotificationSignature(
  notification: MidtransNotification,
  signatureSecretKey: string,
  previousSignatureSecretKey?: string
): Promise<boolean> {
  if (typeof notification.order_id !== "string" ||
      typeof notification.status_code !== "string" ||
      typeof notification.gross_amount !== "string" ||
      !/^[0-9a-f]{128}$/i.test(String(notification.signature_key ?? ""))) return false;
  if (await signatureMatches(notification, signatureSecretKey)) return true;
  return previousSignatureSecretKey ? signatureMatches(notification, previousSignatureSecretKey) : false;
}
export async function fetchMidtransTransactionStatus(
  credentials: MidtransCredentials,
  orderId: string,
  fetcher: typeof fetch = fetch
): Promise<MidtransStatus> {
  if (!/^[A-Za-z0-9._~-]{1,50}$/.test(orderId)) throw new Error("MIDTRANS_ORDER_ID_INVALID");
  const base = credentials.environment === "sandbox" ? "https://api.sandbox.midtrans.com" : "https://api.midtrans.com";
  let response: Response;
  try {
    response = await fetcher(base + "/v2/" + encodeURIComponent(orderId) + "/status", {
      method: "GET",
      headers: { Accept: "application/json", Authorization: toBasicAuthorization(credentials.serverKey) },
      redirect: "error"
    });
  } catch { throw new Error("MIDTRANS_STATUS_UNVERIFIED"); }
  if (!response.ok) throw new Error("MIDTRANS_STATUS_UNVERIFIED");
  let value: unknown;
  try { value = await response.json(); } catch { throw new Error("MIDTRANS_STATUS_UNVERIFIED"); }
  if (!value || typeof value !== "object") throw new Error("MIDTRANS_STATUS_UNVERIFIED");
  return value as MidtransStatus;
}
export function classifyMidtransStatus(notification: MidtransNotification | MidtransStatus):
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
