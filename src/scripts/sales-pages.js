export const DEFAULT_PUBLIC_LICENSE_CONFIG = Object.freeze({
  trial_days: 7, monthly_days: 30, annual_days: 365,
  price_monthly: 99_900, price_annual: 999_000
});
const integerInRange = (value,min,max) => Number.isSafeInteger(value) && value >= min && value <= max;
export function resolvePublicLicenseConfig(payload) {
  const data = payload?.ok === true && payload.data && typeof payload.data === "object" ? payload.data : null;
  const valid = data && data.config_source === "D1" &&
    integerInRange(data.trial_days,1,30) && integerInRange(data.monthly_days,7,90) &&
    integerInRange(data.annual_days,300,400) && integerInRange(data.price_monthly,1,100_000_000) &&
    integerInRange(data.price_annual,1,100_000_000);
  return valid
    ? {config:{trial_days:data.trial_days,monthly_days:data.monthly_days,annual_days:data.annual_days,price_monthly:data.price_monthly,price_annual:data.price_annual},source:"SERVER",estimated:false}
    : {config:{...DEFAULT_PUBLIC_LICENSE_CONFIG},source:"FALLBACK",estimated:true};
}
export function formatRupiah(value) {
  if (!Number.isSafeInteger(value) || value < 0) return "—";
  return new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}).format(value);
}
export function calculateAnnualSavings(monthlyPrice,annualPrice) {
  if (!Number.isSafeInteger(monthlyPrice) || monthlyPrice < 0 || !Number.isSafeInteger(annualPrice) || annualPrice < 0) return 0;
  const value = monthlyPrice * 12 - annualPrice;
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}
export const normalizeEmailInput = value => typeof value === "string"
  ? value.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "").normalize("NFC").toLowerCase()
  : "";
export const normalizeHwidInput = value => typeof value === "string" ? value.trim().toLowerCase() : "";
export const isValidHwid = value => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
export function parsePurchasePrefill(search) {
  const params = new URLSearchParams(search);
  const term = params.get("term");
  return {email:normalizeEmailInput(params.get("email") ?? ""),hwid:normalizeHwidInput(params.get("hwid") ?? ""),term:["TRIAL","MONTHLY","ANNUAL"].includes(term)?term:"TRIAL",hasPrefill:["email","hwid","term"].some(key=>params.has(key))};
}
export function validateProductionVersionManifest(value) {
  if (!value || typeof value !== "object" || !Number.isSafeInteger(value.versionCode) || value.versionCode < 1 ||
      typeof value.versionName !== "string" || !value.versionName.trim() || /-qa|-debug/i.test(value.versionName) ||
      typeof value.apkUrl !== "string" || !/^[0-9a-f]{64}$/i.test(value.sha256 ?? "") ||
      typeof value.releaseNotes !== "string" || !value.releaseNotes.trim()) return false;
  try { const url=new URL(value.apkUrl); return url.protocol==="https:" && url.hostname==="berkahtigaputeri.co.id" &&
    (url.port==="" || url.port==="443") && !url.username && !url.password && url.pathname.toLowerCase().endsWith(".apk"); }
  catch { return false; }
}
export function validateVersionEndpointParity(primary, alias, primaryBody, aliasBody) {
  if (!primary?.ok || !alias?.ok || typeof primaryBody !== "string" ||
      typeof aliasBody !== "string" || primaryBody !== aliasBody) return false;
  for (const header of ["content-type", "cache-control"]) {
    const left = primary.headers?.get?.(header);
    const right = alias.headers?.get?.(header);
    if (typeof left !== "string" || !left || left !== right) return false;
  }
  try {
    const canonical = JSON.parse(primaryBody);
    const aliased = JSON.parse(aliasBody);
    return validateProductionVersionManifest(canonical) &&
      validateProductionVersionManifest(aliased) &&
      canonical.versionCode === aliased.versionCode &&
      canonical.sha256 === aliased.sha256;
  } catch {
    return false;
  }
}
export function clearCheckoutAttempt(storage) {
  if (!storage || typeof storage.removeItem !== "function") return false;
  for (const key of [
    "berkah-pos:last-order-id",
    "berkah-pos:show-order",
    "berkah-pos:checkout-idempotency",
    "berkah-pos:checkout-fingerprint"
  ]) storage.removeItem(key);
  if (typeof storage.length === "number" && typeof storage.key === "function") {
    const receiptKeys = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (typeof key === "string" && key.startsWith("berkah-pos:receipt:")) receiptKeys.push(key);
    }
    for (const key of receiptKeys) storage.removeItem(key);
  }
  return true;
}
export function isApprovedMidtransRedirect(value) {
  if (typeof value !== "string") return false;
  try { const url=new URL(value); return url.protocol==="https:" &&
    ["app.sandbox.midtrans.com","app.midtrans.com"].includes(url.hostname) &&
    (url.port==="" || url.port==="443") && !url.username && !url.password && url.pathname.startsWith("/snap/v2/vtweb/"); }
  catch { return false; }
}
export const isValidReceiptToken = value => typeof value==="string" && /^[A-Za-z0-9_-]{43}$/.test(value);
export function buildOrderStatusRequest(orderId,receiptToken) {
  if(typeof orderId!=="string" || !/^[A-Za-z0-9_-]{8,128}$/.test(orderId) || !isValidReceiptToken(receiptToken)) throw new TypeError("Order ID atau receipt token tidak valid.");
  return {method:"POST",headers:{"Content-Type":"application/json","X-Receipt-Token":receiptToken},body:JSON.stringify({order_id:orderId})};
}

export function canSubmitPurchase({storageAvailable,emailValid,email,hwid,consent}) {
  return storageAvailable === true && emailValid === true &&
    typeof email === "string" && email.length > 0 &&
    isValidHwid(hwid) && consent === true;
}
export async function getOrCreateCheckoutIdempotency(identity, storage, cryptoApi = globalThis.crypto) {
  if (typeof identity !== "string" || !identity || !storage ||
      typeof storage.getItem !== "function" || typeof storage.setItem !== "function" ||
      !cryptoApi?.subtle || typeof cryptoApi.getRandomValues !== "function") {
    throw new TypeError("Checkout storage or identity is unavailable.");
  }
  const bytes = new Uint8Array(await cryptoApi.subtle.digest(
    "SHA-256", new TextEncoder().encode(identity)
  ));
  const fingerprint = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  const oldFingerprint = storage.getItem("berkah-pos:checkout-fingerprint");
  const oldKey = storage.getItem("berkah-pos:checkout-idempotency");
  if (oldFingerprint === fingerprint && /^[A-Za-z0-9._~-]{16,128}$/.test(oldKey ?? "")) {
    return oldKey;
  }
  const random = cryptoApi.getRandomValues(new Uint8Array(16));
  const key = "BP-" + Array.from(random, byte => byte.toString(16).padStart(2, "0")).join("");
  storage.setItem("berkah-pos:checkout-fingerprint", fingerprint);
  storage.setItem("berkah-pos:checkout-idempotency", key);
  return key;
}
export function resolveOrderRestoreId(search, storage, hasPurchasePrefill = false) {
  const params = new URLSearchParams(typeof search === "string" ? search : "");
  const callbackId = params.get("order_id");
  const validId = value => typeof value === "string" && /^[A-Za-z0-9_-]{8,128}$/.test(value);
  if (validId(callbackId)) return callbackId;
  if (hasPurchasePrefill || !storage || typeof storage.getItem !== "function") return null;
  const lastId = storage.getItem("berkah-pos:last-order-id");
  return storage.getItem("berkah-pos:show-order") === "1" && validId(lastId) ? lastId : null;
}
