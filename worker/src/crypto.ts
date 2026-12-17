const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
export function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}
export function base64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
export function base64UrlToBytes(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("INVALID_TOKEN");
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  return base64ToBytes(padded);
}
export async function sha256(value: string | Uint8Array): Promise<string> {
  const bytes = typeof value === "string" ? encoder.encode(value) : value;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map(v => v.toString(16).padStart(2, "0")).join("");
}
export async function hmacHex(secretB64: string, value: string): Promise<string> {
  const secret = base64ToBytes(secretB64);
  if (secret.length !== 32) throw new Error("INVALID_VERIFICATION_PEPPER");
  const key = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
  return [...signature].map(v => v.toString(16).padStart(2, "0")).join("");
}
export async function encryptEnvelope(secretB64: string, plaintext: string, aad: string) {
  const raw = base64ToBytes(secretB64);
  if (raw.length !== 32) throw new Error("INVALID_ENCRYPTION_KEY");
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: encoder.encode(aad), tagLength: 128 }, key, encoder.encode(plaintext)));
  return { ciphertext: bytesToBase64(ciphertext), nonce: bytesToBase64(nonce) };
}
const EXPECTED_ANDROID_PUBLIC_KEY_SHA256 = "1faa9a01f45de48972aefe62a58a772cbc7e9517101858a09b43a7bcbacbf51f";
export async function signLicense(env: {LICENSE_PRIVATE_KEY_PKCS8_BASE64?: string; LICENSE_PUBLIC_KEY_SPKI_BASE64?: string}, payload: {
  v: 1; email: string; hwid: string; plan: "COMPLETE"; modules: ["COMPLETE"]; exp: string; issued: string;
}, expectedPublicKeySha256 = EXPECTED_ANDROID_PUBLIC_KEY_SHA256) {
  if (!env.LICENSE_PRIVATE_KEY_PKCS8_BASE64) throw new Error("SIGNING_KEY_UNAVAILABLE");
  const canonical = '{"v":1,"email":' + JSON.stringify(payload.email) +
    ',"hwid":' + JSON.stringify(payload.hwid) + ',"plan":"COMPLETE","modules":["COMPLETE"],"exp":' +
    JSON.stringify(payload.exp) + ',"issued":' + JSON.stringify(payload.issued) + '}';
  const bytes = encoder.encode(canonical);
  const keyBytes = base64ToBytes(env.LICENSE_PRIVATE_KEY_PKCS8_BASE64);
  const key = await crypto.subtle.importKey("pkcs8", keyBytes, { name: "Ed25519" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("Ed25519", key, bytes));
  if (!env.LICENSE_PUBLIC_KEY_SPKI_BASE64) throw new Error("PUBLIC_KEY_UNAVAILABLE");
  const publicSpki = base64ToBytes(env.LICENSE_PUBLIC_KEY_SPKI_BASE64);
  if (await sha256(publicSpki) !== expectedPublicKeySha256) throw new Error("PUBLIC_KEY_FINGERPRINT_MISMATCH");
  const publicKey = await crypto.subtle.importKey("spki", publicSpki, { name: "Ed25519" }, false, ["verify"]);
  const verified = await crypto.subtle.verify("Ed25519", publicKey, signature, bytes);
  if (!verified) throw new Error("SIGNING_KEY_MISMATCH");
  return { canonical, file: bytesToBase64(bytes) + "." + base64Url(signature) };
}
export function decodeUtf8(bytes: Uint8Array): string { return decoder.decode(bytes); }

export async function decryptEnvelope(secretB64: string, ciphertextB64: string, nonceB64: string, aad: string): Promise<string> {
  const raw = base64ToBytes(secretB64);
  if (raw.length !== 32) throw new Error("INVALID_ENCRYPTION_KEY");
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  const plaintext = await crypto.subtle.decrypt({
    name: "AES-GCM",
    iv: base64ToBytes(nonceB64),
    additionalData: encoder.encode(aad),
    tagLength: 128
  }, key, base64ToBytes(ciphertextB64));
  return decoder.decode(plaintext);
}
