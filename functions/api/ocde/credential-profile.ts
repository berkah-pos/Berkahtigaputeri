export interface DeviceCredentialSigningInput {
  deviceId: string;
  merchantId: string;
  storeId: string;
  installationId: string;
  deviceRole: "INVENTORY_AUTHORITY" | "POS_REPLICA";
  publicKeyFingerprintSha256: string;
  authorityEpoch: number;
  credentialVersion: number;
  challengeId: string;
  challengeNonceSha256: string;
  issuedAtEpochSeconds: number;
}

/** The only authority allowed to create issuer-signed device credentials. */
export interface SignedDeviceCredential {
  jws: string;
  serial: string;
  credentialVersion: number;
}

export interface DeviceCredentialSigner {
  sign(input: DeviceCredentialSigningInput): Promise<SignedDeviceCredential>;
}

const ISSUER = "https://berkahtigaputeri.co.id";
const AUDIENCE = "berkah-pos-device-peer";
const TOKEN_LIFETIME_SECONDS = 7 * 24 * 60 * 60;
const OPAQUE_ID = /^[A-Za-z0-9_-]{8,128}$/;
const KEY_ID = /^[A-Za-z0-9._-]{1,64}$/;
const SHA256_HEX = /^[a-f0-9]{64}$/;
const SHA256_BASE64URL = /^[A-Za-z0-9_-]{43}$/;
const ALLOWED_PRIVATE_JWK_FIELDS = new Set([
  "kty", "crv", "x", "y", "d", "key_ops", "ext", "alg", "use", "kid"
]);

const ROLE_CAPABILITIES: Readonly<Record<DeviceCredentialSigningInput["deviceRole"], readonly string[]>> = {
  INVENTORY_AUTHORITY: [
    "READ_CATALOG",
    "READ_STOCK_PROJECTION",
    "WRITE_CANONICAL_STOCK",
    "ACCEPT_STOCK_COMMANDS"
  ],
  POS_REPLICA: [
    "READ_CATALOG",
    "READ_STOCK_PROJECTION",
    "SUBMIT_STOCK_COMMAND"
  ]
};

const encoder = new TextEncoder();

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const value of bytes) binary += String.fromCharCode(value);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function decode32ByteBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]{43}$/.test(value)) throw new Error("Issuer key material is malformed.");
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=";
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  if (encodeBase64Url(bytes) !== value || bytes.byteLength !== 32) {
    throw new Error("Issuer key material is malformed.");
  }
  return bytes;
}

function parsePrivateJwk(privateJwkJson: string): JsonWebKey {
  if (privateJwkJson.length < 1 || privateJwkJson.length > 4096) {
    throw new Error("Issuer signing key configuration is invalid.");
  }
  const parsed: unknown = JSON.parse(privateJwkJson);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Issuer signing key configuration is invalid.");
  }
  const jwk = parsed as JsonWebKey & Record<string, unknown>;
  if (Object.keys(jwk).some((field) => !ALLOWED_PRIVATE_JWK_FIELDS.has(field)) ||
      jwk.kty !== "EC" || jwk.crv !== "P-256" ||
      typeof jwk.d !== "string" || typeof jwk.x !== "string" || typeof jwk.y !== "string") {
    throw new Error("Issuer key must be a private P-256 EC JWK.");
  }
  decode32ByteBase64Url(jwk.d);
  decode32ByteBase64Url(jwk.x);
  decode32ByteBase64Url(jwk.y);
  if (jwk.key_ops !== undefined &&
      (!Array.isArray(jwk.key_ops) || jwk.key_ops.length !== 1 || jwk.key_ops[0] !== "sign")) {
    throw new Error("Issuer key operations are invalid.");
  }
  if (jwk.ext !== undefined && jwk.ext !== true) throw new Error("Issuer key extractability metadata is invalid.");
  if (jwk.use !== undefined && jwk.use !== "sig") throw new Error("Issuer key use is invalid.");
  if (jwk.alg !== undefined && jwk.alg !== "ES256") throw new Error("Issuer key algorithm is invalid.");
  return jwk;
}

function requireOpaqueId(value: string, field: string): void {
  if (typeof value !== "string" || !OPAQUE_ID.test(value)) {
    throw new Error("Device credential " + field + " is invalid.");
  }
}

function validateInput(input: DeviceCredentialSigningInput): void {
  requireOpaqueId(input.deviceId, "device ID");
  requireOpaqueId(input.merchantId, "merchant ID");
  requireOpaqueId(input.storeId, "store ID");
  requireOpaqueId(input.installationId, "installation ID");
  requireOpaqueId(input.challengeId, "challenge ID");
  if (input.deviceRole !== "INVENTORY_AUTHORITY" && input.deviceRole !== "POS_REPLICA") {
    throw new Error("Unsupported device role.");
  }
  if (!SHA256_HEX.test(input.publicKeyFingerprintSha256)) {
    throw new Error("Device public-key fingerprint must be a SHA-256 hex digest.");
  }
  decode32ByteBase64Url(input.challengeNonceSha256);
  if (!Number.isSafeInteger(input.authorityEpoch) || input.authorityEpoch < 0) {
    throw new Error("Authority epoch is invalid.");
  }
  if (!Number.isSafeInteger(input.credentialVersion) || input.credentialVersion < 1) {
    throw new Error("Credential version is invalid.");
  }
  if (!Number.isSafeInteger(input.issuedAtEpochSeconds) || input.issuedAtEpochSeconds < 1 ||
      !Number.isSafeInteger(input.issuedAtEpochSeconds + TOKEN_LIFETIME_SECONDS)) {
    throw new Error("Credential issue time is invalid.");
  }
}

export class CloudflareEs256DeviceCredentialSigner implements DeviceCredentialSigner {
  private readonly privateJwk: JsonWebKey;
  private readonly keyId: string;

  constructor(privateJwkJson: string, keyId: string) {
    if (typeof keyId !== "string" || !KEY_ID.test(keyId)) {
      throw new Error("Issuer key ID is invalid.");
    }
    this.privateJwk = parsePrivateJwk(privateJwkJson);
    if (this.privateJwk.kid !== undefined && this.privateJwk.kid !== keyId) {
      throw new Error("Issuer private JWK key ID does not match the configured key ID.");
    }
    this.keyId = keyId;
  }

  async sign(input: DeviceCredentialSigningInput): Promise<string> {
    validateInput(input);
    const privateKey = await crypto.subtle.importKey(
      "jwk",
      this.privateJwk,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"]
    );
    const serial = encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    const issuedAt = input.issuedAtEpochSeconds;
    const header = { alg: "ES256", typ: "JWT", kid: this.keyId };
    const claims = {
      iss: ISSUER,
      aud: AUDIENCE,
      sub: input.deviceId,
      jti: serial,
      merchant_id: input.merchantId,
      store_id: input.storeId,
      installation_id: input.installationId,
      device_role: input.deviceRole,
      capabilities: [...ROLE_CAPABILITIES[input.deviceRole]],
      authority_epoch: input.authorityEpoch,
      device_key_sha256: input.publicKeyFingerprintSha256,
      credential_version: input.credentialVersion,
      challenge_id: input.challengeId,
      challenge_nonce_sha256: input.challengeNonceSha256,
      protocol_version: 1,
      iat: issuedAt,
      nbf: issuedAt,
      exp: issuedAt + TOKEN_LIFETIME_SECONDS
    };
    const protectedHeader = encodeBase64Url(encoder.encode(JSON.stringify(header)));
    const payload = encodeBase64Url(encoder.encode(JSON.stringify(claims)));
    const signingInput = protectedHeader + "." + payload;
    const signature = new Uint8Array(await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      privateKey,
      encoder.encode(signingInput)
    ));
    if (signature.byteLength !== 64) throw new Error("ES256 signer returned an invalid signature length.");
    return {
      jws: signingInput + "." + encodeBase64Url(signature),
      serial,
      credentialVersion: input.credentialVersion
    };
  }
}
