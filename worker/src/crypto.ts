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
const EXPECTED_ANDROID_PUBLIC_KEY_SHA256_V1 = "1faa9a01f45de48972aefe62a58a772cbc7e9517101858a09b43a7bcbacbf51f";
// v2 is intentionally unavailable until its public key is embedded in the Android release.
const EXPECTED_ANDROID_PUBLIC_KEY_SHA256_V2 = "";

export type LicensePlan = "TRIAL" | "MONTHLY" | "ANNUAL";
export interface LicensePayload {
  v: 1 | 2;
  email: string;
  hwid: string;
  plan: LicensePlan;
  modules: ["COMPLETE"];
  exp: string;
  issued: string;
}

export interface LicenseSigningEnvironment {
  LICENSE_ACTIVE_KEY_VERSION?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V1?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V1?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V2?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V2?: string;
}

export function canonicalJsonString(value: string): string {
  let output = '"';
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code === 0x22) output += '\\"';
    else if (code === 0x5c) output += '\\\\';
    else if (code === 0x08) output += '\\b';
    else if (code === 0x09) output += '\\t';
    else if (code === 0x0a) output += '\\n';
    else if (code === 0x0c) output += '\\f';
    else if (code === 0x0d) output += '\\r';
    else if (code <= 0x1f) output += "\\u00" + code.toString(16).padStart(2, "0").toUpperCase();
    else output += value[index];
  }
  return output + '"';
}

function validUtcDate(value: string): boolean {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function canonicalLicenseJson(payload: LicensePayload): string {
  if ((payload.v !== 1 && payload.v !== 2) ||
      !/^[^\\s\\u0000-\\u001f\\u007f]{3,254}$/.test(payload.email) ||
      !/^[0-9a-f]{64}$/.test(payload.hwid) ||
      !["TRIAL", "MONTHLY", "ANNUAL"].includes(payload.plan) ||
      !Array.isArray(payload.modules) || payload.modules.length !== 1 || payload.modules[0] !== "COMPLETE" ||
      !validUtcDate(payload.exp) || !validUtcDate(payload.issued)) {
    throw new Error("INVALID_LICENSE_PAYLOAD");
  }
  return '{"v":' + payload.v +
    ',"email":' + canonicalJsonString(payload.email) +
    ',"hwid":' + canonicalJsonString(payload.hwid) +
    ',"plan":' + canonicalJsonString(payload.plan) +
    ',"modules":["COMPLETE"]' +
    ',"exp":' + canonicalJsonString(payload.exp) +
    ',"issued":' + canonicalJsonString(payload.issued) + '}';
}

function signingKeys(env: LicenseSigningEnvironment, version: 1 | 2) {
  if (version === 1) {
    return {
      privateKey: env.LICENSE_PRIVATE_KEY_PKCS8_BASE64_V1 ?? env.LICENSE_PRIVATE_KEY_PKCS8_BASE64,
      publicKey: env.LICENSE_PUBLIC_KEY_SPKI_BASE64_V1 ?? env.LICENSE_PUBLIC_KEY_SPKI_BASE64,
      expectedFingerprint: EXPECTED_ANDROID_PUBLIC_KEY_SHA256_V1
    };
  }
  if (!EXPECTED_ANDROID_PUBLIC_KEY_SHA256_V2) throw new Error("UNKNOWN_KEY_VERSION");
  return {
    privateKey: env.LICENSE_PRIVATE_KEY_PKCS8_BASE64_V2,
    publicKey: env.LICENSE_PUBLIC_KEY_SPKI_BASE64_V2,
    expectedFingerprint: EXPECTED_ANDROID_PUBLIC_KEY_SHA256_V2
  };
}

export async function signLicense(
  env: LicenseSigningEnvironment,
  input: Omit<LicensePayload, "v"> & { v?: 1 | 2 },
  expectedPublicKeySha256?: string
): Promise<{ canonical: string; file: string; payloadBase64Url: string; signatureBase64Url: string; keyVersion: 1 | 2 }> {
  const configuredVersion = env.LICENSE_ACTIVE_KEY_VERSION ?? "1";
  if (configuredVersion !== "1" && configuredVersion !== "2") throw new Error("UNKNOWN_KEY_VERSION");
  const version = (input.v ?? Number(configuredVersion)) as 1 | 2;
  if (version !== Number(configuredVersion)) throw new Error("UNKNOWN_KEY_VERSION");

  const payload: LicensePayload = {
    v: version,
    email: input.email,
    hwid: input.hwid,
    plan: input.plan,
    modules: ["COMPLETE"],
    exp: input.exp,
    issued: input.issued
  };
  const canonical = canonicalLicenseJson(payload);
  const bytes = encoder.encode(canonical);
  const keys = signingKeys(env, version);
  if (!keys.privateKey) throw new Error("SIGNING_KEY_UNAVAILABLE");
  if (!keys.publicKey) throw new Error("PUBLIC_KEY_UNAVAILABLE");

  const privateBytes = base64ToBytes(keys.privateKey);
  const privateKey = await crypto.subtle.importKey("pkcs8", privateBytes, { name: "Ed25519" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("Ed25519", privateKey, bytes));
  const publicSpki = base64ToBytes(keys.publicKey);
  const fingerprint = await sha256(publicSpki);
  if (fingerprint !== (expectedPublicKeySha256 ?? keys.expectedFingerprint)) {
    throw new Error("PUBLIC_KEY_FINGERPRINT_MISMATCH");
  }
  const publicKey = await crypto.subtle.importKey("spki", publicSpki, { name: "Ed25519" }, false, ["verify"]);
  if (!await crypto.subtle.verify("Ed25519", publicKey, signature, bytes)) {
    throw new Error("SIGNING_KEY_MISMATCH");
  }
  const payloadBase64Url = base64Url(bytes);
  const signatureBase64Url = base64Url(signature);
  return {
    canonical,
    payloadBase64Url,
    signatureBase64Url,
    file: payloadBase64Url + "." + signatureBase64Url,
    keyVersion: version
  };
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
