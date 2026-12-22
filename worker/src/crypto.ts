import { normalizeEmail } from "./validation.ts";
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export type LicensePlan = "TRIAL" | "MONTHLY" | "ANNUAL";
export interface CanonicalLicensePayload {
  v: number;
  email: string;
  hwid: string;
  plan: LicensePlan;
  modules: ["COMPLETE"];
  exp: string;
  issued: string;
}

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
  if (!value || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("INVALID_FORMAT");
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  const bytes = base64ToBytes(padded);
  if (base64Url(bytes) !== value) throw new Error("INVALID_FORMAT");
  return bytes;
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
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({
    name: "AES-GCM", iv: nonce, additionalData: encoder.encode(aad), tagLength: 128
  }, key, encoder.encode(plaintext)));
  return { ciphertext: bytesToBase64(ciphertext), nonce: bytesToBase64(nonce) };
}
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

const EXPECTED_ANDROID_PUBLIC_KEY_SHA256_V1 = "1faa9a01f45de48972aefe62a58a772cbc7e9517101858a09b43a7bcbacbf51f";

function validDateOnly(value: string): boolean {
  const date = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}


export function escapeLicenseJsonString(value: string): string {
  let result = '"';
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    const character = value[index];
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) throw new Error("INVALID_FORMAT");
      result += character + value[++index];
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) throw new Error("INVALID_FORMAT");
    switch (character) {
      case '"': result += '\\"'; break;
      case "\\": result += "\\\\"; break;
      case "\b": result += "\\b"; break;
      case "\t": result += "\\t"; break;
      case "\n": result += "\\n"; break;
      case "\f": result += "\\f"; break;
      case "\r": result += "\\r"; break;
      default:
        if (code < 0x20) result += "\\u00" + code.toString(16).toUpperCase().padStart(2, "0");
        else result += character;
    }
  }
  return result + '"';
}

export function canonicalLicenseJson(payload: CanonicalLicensePayload): string {
  if (!Number.isInteger(payload.v) || payload.v < 1 ||
      !/^[0-9a-f]{64}$/.test(payload.hwid) ||
      !["TRIAL", "MONTHLY", "ANNUAL"].includes(payload.plan) ||
      !Array.isArray(payload.modules) || payload.modules.length !== 1 ||
      payload.modules[0] !== "COMPLETE" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(payload.exp) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(payload.issued) ||
      !validDateOnly(payload.exp) || !validDateOnly(payload.issued) ||
      payload.exp <= payload.issued || normalizeEmail(payload.email) !== payload.email) throw new Error("INVALID_FORMAT");
  return '{"v":' + payload.v +
    ',"email":' + escapeLicenseJsonString(payload.email) +
    ',"hwid":' + escapeLicenseJsonString(payload.hwid) +
    ',"plan":' + escapeLicenseJsonString(payload.plan) +
    ',"modules":["COMPLETE"]' +
    ',"exp":' + escapeLicenseJsonString(payload.exp) +
    ',"issued":' + escapeLicenseJsonString(payload.issued) + '}';
}

export interface LicenseSigningEnvironment {
  LICENSE_PRIVATE_KEY_PKCS8_BASE64?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64?: string;
  LICENSE_ACTIVE_KEY_VERSION?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V1?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V1?: string;
  LICENSE_PRIVATE_KEY_PKCS8_BASE64_V2?: string;
  LICENSE_PUBLIC_KEY_SPKI_BASE64_V2?: string;
  LICENSE_PUBLIC_KEY_SHA256_V2?: string;
}

function keyForVersion(env: LicenseSigningEnvironment, version: number) {
  if (version === 1) {
    return {
      privateKey: env.LICENSE_PRIVATE_KEY_PKCS8_BASE64_V1 ?? env.LICENSE_PRIVATE_KEY_PKCS8_BASE64,
      publicKey: env.LICENSE_PUBLIC_KEY_SPKI_BASE64_V1 ?? env.LICENSE_PUBLIC_KEY_SPKI_BASE64
    };
  }
  if (version === 2) {
    return {
      privateKey: env.LICENSE_PRIVATE_KEY_PKCS8_BASE64_V2,
      publicKey: env.LICENSE_PUBLIC_KEY_SPKI_BASE64_V2
    };
  }
  throw new Error("UNKNOWN_KEY_VERSION");
}

export function activeLicenseKeyVersion(env: LicenseSigningEnvironment): 1 | 2 {
  const configured = env.LICENSE_ACTIVE_KEY_VERSION ?? "1";
  if (configured !== "1" && configured !== "2") throw new Error("INVALID_CONFIG");
  const selected = keyForVersion(env, Number(configured));
  if (!selected.privateKey) throw new Error("SIGNING_KEY_UNAVAILABLE");
  if (!selected.publicKey) throw new Error("PUBLIC_KEY_UNAVAILABLE");
  if (configured === "2" && !/^[0-9a-f]{64}$/.test(env.LICENSE_PUBLIC_KEY_SHA256_V2 ?? "")) {
    throw new Error("PUBLIC_KEY_FINGERPRINT_UNAVAILABLE");
  }
  return Number(configured) as 1 | 2;
}

export async function signLicense(
  env: LicenseSigningEnvironment,
  payload: CanonicalLicensePayload,
  expectedPublicKeySha256?: string
) {
  const selected = keyForVersion(env, payload.v);
  if (!selected.privateKey) throw new Error("SIGNING_KEY_UNAVAILABLE");
  if (!selected.publicKey) throw new Error("PUBLIC_KEY_UNAVAILABLE");

  const canonical = canonicalLicenseJson(payload);
  const bytes = encoder.encode(canonical);
  const privateBytes = base64ToBytes(selected.privateKey);
  const privateKey = await crypto.subtle.importKey("pkcs8", privateBytes, { name: "Ed25519" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("Ed25519", privateKey, bytes));

  const publicSpki = base64ToBytes(selected.publicKey);
  const fingerprint = await sha256(publicSpki);
  const expected = payload.v === 1
    ? (expectedPublicKeySha256 ?? EXPECTED_ANDROID_PUBLIC_KEY_SHA256_V1)
    : (env.LICENSE_PUBLIC_KEY_SHA256_V2 ?? "");
  if (!/^[0-9a-f]{64}$/.test(expected)) throw new Error("PUBLIC_KEY_FINGERPRINT_UNAVAILABLE");
  if (payload.v === 2 && expectedPublicKeySha256 && expectedPublicKeySha256 !== expected) {
    throw new Error("PUBLIC_KEY_FINGERPRINT_MISMATCH");
  }
  if (fingerprint !== expected) throw new Error("PUBLIC_KEY_FINGERPRINT_MISMATCH");
  const publicKey = await crypto.subtle.importKey("spki", publicSpki, { name: "Ed25519" }, false, ["verify"]);
  if (!await crypto.subtle.verify("Ed25519", publicKey, signature, bytes)) {
    throw new Error("SIGNING_KEY_MISMATCH");
  }
  return {
    canonical,
    file: base64Url(bytes) + "." + base64Url(signature)
  };
}

export interface VerifiedLicense {
  payload: CanonicalLicensePayload;
  canonical: string;
  file: string;
}
export async function verifyLicenseToken(
  token: string,
  env: LicenseSigningEnvironment
): Promise<VerifiedLicense> {
  if (typeof token !== "string" || token.length > 8192) throw new Error("INVALID_FORMAT");
  const parts = token.split(".");
  if (parts.length !== 2) throw new Error("INVALID_FORMAT");
  const payloadBytes = base64UrlToBytes(parts[0]);
  const signature = base64UrlToBytes(parts[1]);
  if (signature.length !== 64) throw new Error("INVALID_FORMAT");
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoder.decode(payloadBytes));
  } catch {
    throw new Error("INVALID_FORMAT");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("INVALID_FORMAT");
  const row = parsed as Record<string, unknown>;
  const keys = Object.keys(row);
  const expectedKeys = ["v", "email", "hwid", "plan", "modules", "exp", "issued"];
  if (keys.length !== expectedKeys.length || keys.some((key, index) => key !== expectedKeys[index])) {
    throw new Error("INVALID_FORMAT");
  }
  if (!Number.isInteger(row.v) || (row.v as number) < 1) throw new Error("INVALID_FORMAT");
  if (row.v !== 1 && row.v !== 2) throw new Error("UNKNOWN_KEY_VERSION");
  if (typeof row.email !== "string" || typeof row.hwid !== "string" ||
      typeof row.plan !== "string" || !Array.isArray(row.modules) ||
      row.modules.length !== 1 || row.modules[0] !== "COMPLETE" ||
      typeof row.exp !== "string" || typeof row.issued !== "string") throw new Error("INVALID_FORMAT");
  const payload: CanonicalLicensePayload = {
    v: row.v as number,
    email: row.email,
    hwid: row.hwid,
    plan: row.plan as LicensePlan,
    modules: ["COMPLETE"],
    exp: row.exp,
    issued: row.issued
  };
  const canonical = canonicalLicenseJson(payload);
  const canonicalBytes = encoder.encode(canonical);
  if (canonicalBytes.length !== payloadBytes.length ||
      canonicalBytes.some((byte, index) => byte !== payloadBytes[index])) throw new Error("INVALID_FORMAT");
  const selected = keyForVersion(env, payload.v);
  if (!selected.publicKey) throw new Error("PUBLIC_KEY_UNAVAILABLE");
  const publicKey = await crypto.subtle.importKey(
    "spki", base64ToBytes(selected.publicKey), { name: "Ed25519" }, false, ["verify"]
  );
  if (!await crypto.subtle.verify("Ed25519", publicKey, signature, payloadBytes)) {
    throw new Error("INVALID_SIGNATURE");
  }
  return { payload, canonical, file: token };
}
