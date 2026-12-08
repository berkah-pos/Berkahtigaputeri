import {
  assertLicenceId,
  assertLicenceTermPolicy,
  assertStoreGrantPolicy,
  effectiveLicenceStatus,
  transitionLicence
} from "./licence-domain.mjs";

const ACTIVATION_REFERENCE_PATTERN = /^BTP-ACT-[A-Za-z0-9_-]{22}$/;
const ACTIVATION_SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const ACTIVATION_RATE_LIMIT = 8;
const ACTIVATION_RATE_WINDOW_MS = 10 * 60_000;
const encoder = new TextEncoder();

export class LicenceIssuanceError extends Error {
  constructor(code, message, status = 409) {
    super(message);
    this.name = "LicenceIssuanceError";
    this.code = code;
    this.status = status;
  }
}

function reject(code, message, status = 409) {
  throw new LicenceIssuanceError(code, message, status);
}

function requireApplicationOwner(actor) {
  if (!actor || actor.role !== "PLATFORM_ADMIN" ||
      typeof actor.id !== "string" || actor.id.length < 8) {
    reject("LICENCE_APPLICATION_OWNER_REQUIRED",
      "Hanya Application Owner yang dapat menerbitkan atau mengelola lisensi.", 403);
  }
}

function base64Url(bytes) {
  let raw = "";
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return btoa(raw).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function randomToken(byteCount) {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  return base64Url(bytes);
}

async function sha256Hex(value) {
  const bytes = typeof value === "string" ? encoder.encode(value) : value;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(left, right) {
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return difference === 0;
}

function positiveEpoch(value, field) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    reject("LICENCE_TIME_INVALID", "Nilai waktu lisensi tidak valid: " + field + ".", 422);
  }
  return value;
}

function createLicenceId() {
  const value = "BTP-LIC-" + crypto.randomUUID().toUpperCase();
  assertLicenceId(value);
  return value;
}

function createActivationCredential() {
  return {
    activationReference: "BTP-ACT-" + randomToken(16),
    activationSecret: randomToken(32)
  };
}

function validateActivationExpiry(licence, activationExpiresAtEpochMs, nowEpochMs) {
  positiveEpoch(activationExpiresAtEpochMs, "activationSecretExpiresAtEpochMs");
  if (activationExpiresAtEpochMs <= nowEpochMs) {
    reject("ACTIVATION_SECRET_EXPIRY_INVALID",
      "Masa berlaku rahasia aktivasi harus setelah waktu penerbitan.", 422);
  }
  if (licence.activation_deadline_policy === "FIXED_DEADLINE" &&
      activationExpiresAtEpochMs > licence.activation_deadline_at_epoch_ms) {
    reject("ACTIVATION_SECRET_AFTER_DEADLINE",
      "Masa berlaku rahasia aktivasi tidak boleh melewati batas aktivasi lisensi.", 422);
  }
  if (licence.expiry_policy === "FIXED_EXPIRY" &&
      activationExpiresAtEpochMs > licence.expires_at_epoch_ms) {
    reject("ACTIVATION_SECRET_AFTER_LICENCE_EXPIRY",
      "Masa berlaku rahasia aktivasi tidak boleh melewati masa berlaku lisensi.", 422);
  }
}

function validatePurchaseReference(value) {
  if (typeof value !== "string") {
    reject("LICENCE_PURCHASE_REFERENCE_REQUIRED",
      "Referensi pembelian harus diisi oleh Application Owner.", 422);
  }
  const reference = value.trim();
  if (reference.length < 1 || reference.length > 200 ||
      /[\u0000-\u001f\u007f]/.test(reference)) {
    reject("LICENCE_PURCHASE_REFERENCE_INVALID", "Referensi pembelian tidak valid.", 422);
  }
  return reference;
}

function validateGrantInputs(grants) {
  if (!Array.isArray(grants) || grants.length === 0) {
    reject("LICENCE_STORE_GRANTS_REQUIRED",
      "Lisensi harus memiliki minimal satu grant toko yang eksplisit.", 422);
  }
  const seen = new Set();
  return grants.map((grant) => {
    if (!grant || typeof grant.storeId !== "string" || grant.storeId.trim().length < 8) {
      reject("LICENCE_STORE_ID_INVALID", "Identitas toko tidak valid.", 422);
    }
    const storeId = grant.storeId.trim();
    if (seen.has(storeId)) {
      reject("LICENCE_STORE_GRANT_DUPLICATE", "Grant toko duplikat tidak diizinkan.", 422);
    }
    seen.add(storeId);
    const policy = assertStoreGrantPolicy({
      allowed_scopes: grant.scopes,
      max_installations_per_store: grant.maxInstallationsPerStore,
      installation_counting_mode: grant.installationCountingMode
    });
    return {
      storeId,
      scopes: [...policy.allowed_scopes],
      maxInstallationsPerStore: policy.max_installations_per_store,
      installationCountingMode: policy.installation_counting_mode
    };
  });
}

function fingerprintInput(input) {
  return JSON.stringify({
    merchantId: input.merchantId,
    purchaseReference: input.purchaseReference,
    expiryPolicy: input.expiryPolicy,
    expiresAtEpochMs: input.expiresAtEpochMs,
    activationDeadlinePolicy: input.activationDeadlinePolicy,
    activationDeadlineAtEpochMs: input.activationDeadlineAtEpochMs,
    activationSecretExpiresAtEpochMs: input.activationSecretExpiresAtEpochMs,
    storeGrants: input.storeGrants
  });
}

/**
 * Owner-authorized manual issuance. purchase_reference is metadata only:
 * customer-supplied text is never interpreted as proof of payment.
 */
export async function issueLicence({ db, actor, input, nowEpochMs = Date.now() }) {
  requireApplicationOwner(actor);
  positiveEpoch(nowEpochMs, "nowEpochMs");
  input = input ?? {};

  const merchantId = typeof input.merchantId === "string" ? input.merchantId.trim() : "";
  if (merchantId.length < 8 || merchantId.length > 128) {
    reject("LICENCE_MERCHANT_ID_INVALID", "Identitas merchant tidak valid.", 422);
  }
  const purchaseReference = validatePurchaseReference(input.purchaseReference);
  const grants = validateGrantInputs(input.storeGrants);

  const merchant = await db.prepare(
    "SELECT id FROM ocde_merchants WHERE id = ? AND status = 'ACTIVE' LIMIT 1"
  ).bind(merchantId).first();
  if (!merchant) reject("LICENCE_MERCHANT_NOT_FOUND", "Merchant aktif tidak ditemukan.", 404);

  for (const grant of grants) {
    const store = await db.prepare(
      "SELECT id FROM ocde_stores WHERE id = ? AND merchant_id = ? AND status = 'ACTIVE' LIMIT 1"
    ).bind(grant.storeId, merchantId).first();
    if (!store) {
      reject("LICENCE_STORE_MERCHANT_MISMATCH",
        "Toko tidak ditemukan pada merchant yang dipilih.", 404);
    }
  }

  const licenceId = createLicenceId();
  const licence = {
    id: licenceId,
    purchase_reference: purchaseReference,
    merchant_id: merchantId,
    expiry_policy: input.expiryPolicy,
    expires_at_epoch_ms: input.expiresAtEpochMs ?? null,
    activation_deadline_policy: input.activationDeadlinePolicy,
    activation_deadline_at_epoch_ms: input.activationDeadlineAtEpochMs ?? null,
    status: "PENDING",
    state_version: 1,
    issued_at_epoch_ms: nowEpochMs,
    created_by_admin_id: actor.id,
    created_at_epoch_ms: nowEpochMs,
    updated_at_epoch_ms: nowEpochMs
  };
  assertLicenceTermPolicy(licence);
  validateActivationExpiry(licence, input.activationSecretExpiresAtEpochMs, nowEpochMs);

  const credential = createActivationCredential();
  const secretHash = await sha256Hex(credential.activationSecret);
  const fingerprintPayload = {
    ...input,
    merchantId,
    purchaseReference,
    storeGrants: grants
  };
  const requestFingerprintSha256 = await sha256Hex(fingerprintInput(fingerprintPayload));
  const auditId = crypto.randomUUID();
  const auditIdempotencyKey = randomToken(24);

  const statements = [
    db.prepare(
      "INSERT INTO ocde_licences " +
      "(id, purchase_reference, merchant_id, expiry_policy, expires_at_epoch_ms, " +
      "activation_deadline_policy, activation_deadline_at_epoch_ms, status, state_version, " +
      "issued_at_epoch_ms, created_by_admin_id, created_at_epoch_ms, updated_at_epoch_ms) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', 1, ?, ?, ?, ?)"
    ).bind(
      licence.id, licence.purchase_reference, licence.merchant_id,
      licence.expiry_policy, licence.expires_at_epoch_ms,
      licence.activation_deadline_policy, licence.activation_deadline_at_epoch_ms,
      licence.issued_at_epoch_ms, actor.id, nowEpochMs, nowEpochMs
    )
  ];

  for (const grant of grants) {
    statements.push(db.prepare(
      "INSERT INTO ocde_licence_store_grants " +
      "(licence_id, merchant_id, store_id, max_installations_per_store, " +
      "installation_counting_mode, created_by_admin_id, created_at_epoch_ms) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).bind(
      licenceId, merchantId, grant.storeId, grant.maxInstallationsPerStore,
      grant.installationCountingMode, actor.id, nowEpochMs
    ));
    for (const scope of grant.scopes) {
      statements.push(db.prepare(
        "INSERT INTO ocde_licence_store_scopes " +
        "(licence_id, merchant_id, store_id, scope, created_by_admin_id, created_at_epoch_ms) " +
        "VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(licenceId, merchantId, grant.storeId, scope, actor.id, nowEpochMs));
    }
  }

  statements.push(db.prepare(
    "INSERT INTO ocde_activation_challenges " +
    "(activation_reference, licence_id, merchant_id, secret_hash_sha256, status, " +
    "issued_by_admin_id, issued_at_epoch_ms, expires_at_epoch_ms, redemption_count, " +
    "supersedes_activation_reference, created_at_epoch_ms, updated_at_epoch_ms) " +
    "VALUES (?, ?, ?, ?, 'ISSUED', ?, ?, ?, 0, NULL, ?, ?)"
  ).bind(
    credential.activationReference, licenceId, merchantId, secretHash, actor.id,
    nowEpochMs, input.activationSecretExpiresAtEpochMs, nowEpochMs, nowEpochMs
  ));

  statements.push(db.prepare(
    "INSERT INTO ocde_licence_audit_events " +
    "(id, licence_id, actor_type, actor_admin_id, action, prior_status, " +
    "resulting_status, expected_state_version, resulting_state_version, " +
    "idempotency_key, request_fingerprint_sha256, reason_code, created_at_epoch_ms) " +
    "VALUES (?, ?, 'ADMIN', ?, 'ISSUE', NULL, 'PENDING', 0, 1, ?, ?, 'OWNER_MANUAL_ISSUANCE', ?)"
  ).bind(
    auditId, licenceId, actor.id, auditIdempotencyKey, requestFingerprintSha256, nowEpochMs
  ));

  const results = await db.batch(statements);
  if (results.length !== statements.length ||
      results.some((result) => Number(result?.meta?.changes ?? 0) !== 1)) {
    reject("LICENCE_ISSUANCE_CONFLICT",
      "Penerbitan lisensi berkonflik. Muat ulang dan periksa status.", 409);
  }

  return Object.freeze({
    licenceId,
    merchantId,
    storeGrants: grants.map((grant) => ({
      storeId: grant.storeId,
      scopes: [...grant.scopes],
      maxInstallationsPerStore: grant.maxInstallationsPerStore,
      installationCountingMode: grant.installationCountingMode
    })),
    status: "PENDING",
    activationReference: credential.activationReference,
    activationSecret: credential.activationSecret,
    activationSecretExpiresAtEpochMs: input.activationSecretExpiresAtEpochMs
  });
}

export async function reissueActivationChallenge({
  db, actor, licenceId, activationSecretExpiresAtEpochMs, nowEpochMs = Date.now()
}) {
  requireApplicationOwner(actor);
  assertLicenceId(licenceId);
  positiveEpoch(nowEpochMs, "nowEpochMs");

  const licence = await db.prepare(
    "SELECT * FROM ocde_licences WHERE id = ? LIMIT 1"
  ).bind(licenceId).first();
  if (!licence) reject("LICENCE_NOT_FOUND", "Lisensi tidak ditemukan.", 404);
  if (licence.status !== "PENDING" || effectiveLicenceStatus(licence, nowEpochMs) !== "PENDING") {
    reject("LICENCE_NOT_REISSUABLE",
      "Rahasia aktivasi hanya dapat diterbitkan ulang untuk lisensi pending yang belum kedaluwarsa.", 409);
  }
  validateActivationExpiry(licence, activationSecretExpiresAtEpochMs, nowEpochMs);

  const previous = await db.prepare(
    "SELECT activation_reference, status, redemption_count, expires_at_epoch_ms " +
    "FROM ocde_activation_challenges WHERE licence_id = ? " +
    "ORDER BY issued_at_epoch_ms DESC LIMIT 1"
  ).bind(licenceId).first();

  if (previous?.status === "REDEEMED" || Number(previous?.redemption_count ?? 0) > 0) {
    reject("ACTIVATION_ALREADY_REDEEMED",
      "Rahasia aktivasi yang sudah digunakan tidak dapat diterbitkan ulang.", 409);
  }
  if (previous && previous.status !== "ISSUED" &&
      !["EXPIRED", "REVOKED", "SUPERSEDED"].includes(previous.status)) {
    reject("ACTIVATION_STATE_INVALID", "Status rahasia aktivasi tidak valid.", 409);
  }

  const credential = createActivationCredential();
  const secretHash = await sha256Hex(credential.activationSecret);
  const statements = [];

  if (previous?.status === "ISSUED") {
    const nextStatus = Number(previous.expires_at_epoch_ms) <= nowEpochMs ? "EXPIRED" : "SUPERSEDED";
    statements.push(db.prepare(
      "UPDATE ocde_activation_challenges " +
      "SET status = ?, superseded_at_epoch_ms = ?, updated_at_epoch_ms = ? " +
      "WHERE activation_reference = ? AND status = 'ISSUED' AND redemption_count = 0"
    ).bind(
      nextStatus,
      nextStatus === "SUPERSEDED" ? nowEpochMs : null,
      nowEpochMs,
      previous.activation_reference
    ));
  }

  statements.push(db.prepare(
    "INSERT INTO ocde_activation_challenges " +
    "(activation_reference, licence_id, merchant_id, secret_hash_sha256, status, " +
    "issued_by_admin_id, issued_at_epoch_ms, expires_at_epoch_ms, redemption_count, " +
    "supersedes_activation_reference, created_at_epoch_ms, updated_at_epoch_ms) " +
    "VALUES (?, ?, ?, ?, 'ISSUED', ?, ?, ?, 0, ?, ?, ?)"
  ).bind(
    credential.activationReference, licenceId, licence.merchant_id, secretHash,
    actor.id, nowEpochMs, activationSecretExpiresAtEpochMs,
    previous?.activation_reference ?? null, nowEpochMs, nowEpochMs
  ));

  const results = await db.batch(statements);
  if (results.length !== statements.length ||
      results.some((result) => Number(result?.meta?.changes ?? 0) !== 1)) {
    reject("ACTIVATION_REISSUE_CONFLICT",
      "Penerbitan ulang berkonflik. Periksa status lisensi sebelum mencoba lagi.", 409);
  }

  return Object.freeze({
    licenceId,
    activationReference: credential.activationReference,
    activationSecret: credential.activationSecret,
    activationSecretExpiresAtEpochMs
  });
}

export async function revokeLicence({
  db, actor, licenceId, expectedStateVersion, reasonCode, nowEpochMs = Date.now()
}) {
  requireApplicationOwner(actor);
  assertLicenceId(licenceId);
  positiveEpoch(nowEpochMs, "nowEpochMs");
  if (typeof reasonCode !== "string" || !/^[A-Z][A-Z0-9_]{0,63}$/.test(reasonCode)) {
    reject("LICENCE_REASON_CODE_INVALID", "Kode alasan pencabutan tidak valid.", 422);
  }

  const licence = await db.prepare(
    "SELECT * FROM ocde_licences WHERE id = ? LIMIT 1"
  ).bind(licenceId).first();
  if (!licence) reject("LICENCE_NOT_FOUND", "Lisensi tidak ditemukan.", 404);

  const idempotencyKey = randomToken(24);
  const requestFingerprintSha256 = await sha256Hex(JSON.stringify({
    licenceId, action: "REVOKE", expectedStateVersion, reasonCode
  }));
  const transition = transitionLicence({
    licence,
    action: "REVOKE",
    actorType: "ADMIN",
    actorAdminRole: actor.role,
    actorAdminId: actor.id,
    expectedStateVersion,
    nowEpochMs,
    idempotencyKey,
    requestFingerprintSha256,
    reasonCode
  });
  const event = transition.auditEvent;
  const eventId = crypto.randomUUID();

  const results = await db.batch([
    db.prepare(
      "INSERT INTO ocde_licence_audit_events " +
      "(id, licence_id, actor_type, actor_admin_id, action, prior_status, " +
      "resulting_status, expected_state_version, resulting_state_version, " +
      "idempotency_key, request_fingerprint_sha256, reason_code, created_at_epoch_ms) " +
      "SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? " +
      "WHERE EXISTS (SELECT 1 FROM ocde_licences WHERE id = ? AND status = ? AND state_version = ?)"
    ).bind(
      eventId, event.licence_id, event.actor_type, event.actor_admin_id,
      event.action, event.prior_status, event.resulting_status,
      event.expected_state_version, event.resulting_state_version,
      event.idempotency_key, event.request_fingerprint_sha256,
      event.reason_code, event.created_at_epoch_ms,
      licenceId, licence.status, licence.state_version
    ),
    db.prepare(
      "UPDATE ocde_licences SET status = 'REVOKED', state_version = ?, " +
      "revoked_at_epoch_ms = ?, revocation_reason_code = ?, updated_by_admin_id = ?, updated_at_epoch_ms = ? " +
      "WHERE id = ? AND status = ? AND state_version = ?"
    ).bind(
      transition.licence.state_version, nowEpochMs, reasonCode, actor.id,
      nowEpochMs, licenceId, licence.status, licence.state_version
    ),
    db.prepare(
      "UPDATE ocde_activation_challenges SET status = 'REVOKED', revoked_by_admin_id = ?, " +
      "revoked_at_epoch_ms = ?, updated_at_epoch_ms = ? " +
      "WHERE licence_id = ? AND status = 'ISSUED' AND redemption_count = 0"
    ).bind(actor.id, nowEpochMs, nowEpochMs, licenceId)
  ]);

  if (Number(results[0]?.meta?.changes ?? 0) !== 1 ||
      Number(results[1]?.meta?.changes ?? 0) !== 1) {
    reject("LICENCE_STATE_VERSION_CONFLICT",
      "Status lisensi berubah. Muat ulang sebelum mencabut lisensi.", 409);
  }

  return Object.freeze({
    licenceId,
    status: "REVOKED",
    stateVersion: transition.licence.state_version,
    revokedAtEpochMs: nowEpochMs
  });
}

/**
 * Consumes a secret only after the caller verifies installation proof-of-possession.
 * Prompt 10 supplies that verifier; this helper is not a public activation endpoint.
 */
export async function redeemActivationChallenge({
  db,
  activationReference,
  activationSecret,
  clientIp,
  verifyInstallationProof,
  nowEpochMs = Date.now()
}) {
  positiveEpoch(nowEpochMs, "nowEpochMs");
  const normalizedIp = typeof clientIp === "string" && clientIp.length > 0
    ? clientIp.slice(0, 128)
    : "unknown";
  const rateKeyHash = await sha256Hex("BERKAH-POS-ACTIVATION-V1|" + normalizedIp);
  const rateWindowStart = nowEpochMs - ACTIVATION_RATE_WINDOW_MS;
  const rate = await db.prepare(
    "INSERT INTO ocde_activation_rate_limits " +
    "(rate_key_hash, window_start_epoch_ms, attempt_count, updated_at_epoch_ms) " +
    "VALUES (?, ?, 1, ?) " +
    "ON CONFLICT(rate_key_hash) DO UPDATE SET " +
    "window_start_epoch_ms = CASE " +
    "WHEN ocde_activation_rate_limits.window_start_epoch_ms <= ? THEN excluded.window_start_epoch_ms " +
    "ELSE ocde_activation_rate_limits.window_start_epoch_ms END, " +
    "attempt_count = CASE " +
    "WHEN ocde_activation_rate_limits.window_start_epoch_ms <= ? THEN 1 " +
    "ELSE ocde_activation_rate_limits.attempt_count + 1 END, " +
    "updated_at_epoch_ms = excluded.updated_at_epoch_ms " +
    "RETURNING attempt_count"
  ).bind(rateKeyHash, nowEpochMs, nowEpochMs, rateWindowStart, rateWindowStart).first();

  if (!rate || Number(rate.attempt_count) > ACTIVATION_RATE_LIMIT) {
    reject("ACTIVATION_RATE_LIMITED",
      "Permintaan aktivasi dibatasi. Coba kembali setelah jendela pembatasan berakhir.", 429);
  }

  if (typeof activationReference !== "string" ||
      !ACTIVATION_REFERENCE_PATTERN.test(activationReference) ||
      typeof activationSecret !== "string" ||
      !ACTIVATION_SECRET_PATTERN.test(activationSecret)) {
    reject("ACTIVATION_CREDENTIAL_INVALID",
      "Referensi atau rahasia aktivasi tidak valid.", 404);
  }

  const challenge = await db.prepare(
    "SELECT challenge.activation_reference, challenge.licence_id, challenge.merchant_id, " +
    "challenge.secret_hash_sha256, challenge.status, challenge.expires_at_epoch_ms, " +
    "challenge.redemption_count, licence.status AS licence_status, licence.expiry_policy, " +
    "licence.expires_at_epoch_ms AS licence_expires_at_epoch_ms, " +
    "licence.activation_deadline_policy, " +
    "licence.activation_deadline_at_epoch_ms " +
    "FROM ocde_activation_challenges challenge " +
    "JOIN ocde_licences licence ON licence.id = challenge.licence_id " +
    "AND licence.merchant_id = challenge.merchant_id " +
    "WHERE challenge.activation_reference = ? LIMIT 1"
  ).bind(activationReference).first();
  if (!challenge) {
    reject("ACTIVATION_CREDENTIAL_INVALID",
      "Referensi atau rahasia aktivasi tidak valid.", 404);
  }
  if (challenge.status !== "ISSUED" || Number(challenge.redemption_count) !== 0) {
    reject("ACTIVATION_CREDENTIAL_CONSUMED",
      "Rahasia aktivasi sudah digunakan atau tidak lagi berlaku.", 409);
  }

  const licenceAtRedemption = {
    status: challenge.licence_status,
    expiry_policy: challenge.expiry_policy,
    expires_at_epoch_ms: challenge.licence_expires_at_epoch_ms,
    activation_deadline_policy: challenge.activation_deadline_policy,
    activation_deadline_at_epoch_ms: challenge.activation_deadline_at_epoch_ms
  };
  const effectiveStatus = effectiveLicenceStatus(licenceAtRedemption, nowEpochMs);
  if (effectiveStatus !== "PENDING") {
    if (effectiveStatus === "EXPIRED") {
      await db.prepare(
        "UPDATE ocde_activation_challenges SET status = 'EXPIRED', updated_at_epoch_ms = ? " +
        "WHERE activation_reference = ? AND status = 'ISSUED' AND redemption_count = 0"
      ).bind(nowEpochMs, activationReference).run();
    }
    reject("LICENCE_NOT_ACTIVATABLE",
      "Lisensi tidak lagi berada dalam status pending atau batas aktivasi telah lewat.", 409);
  }
  if (Number(challenge.expires_at_epoch_ms) <= nowEpochMs) {
    await db.prepare(
      "UPDATE ocde_activation_challenges SET status = 'EXPIRED', updated_at_epoch_ms = ? " +
      "WHERE activation_reference = ? AND status = 'ISSUED' " +
      "AND redemption_count = 0 AND expires_at_epoch_ms <= ?"
    ).bind(nowEpochMs, activationReference, nowEpochMs).run();
    reject("ACTIVATION_CREDENTIAL_EXPIRED", "Rahasia aktivasi telah kedaluwarsa.", 410);
  }

  const suppliedHash = await sha256Hex(activationSecret);
  if (!constantTimeEqual(suppliedHash, challenge.secret_hash_sha256)) {
    reject("ACTIVATION_CREDENTIAL_INVALID",
      "Referensi atau rahasia aktivasi tidak valid.", 403);
  }
  if (typeof verifyInstallationProof !== "function" ||
      !(await verifyInstallationProof(challenge))) {
    reject("ACTIVATION_PROOF_REQUIRED",
      "Bukti kepemilikan kunci instalasi tidak valid.", 403);
  }

  const consumed = await db.prepare(
    "UPDATE ocde_activation_challenges SET status = 'REDEEMED', redemption_count = 1, " +
    "redeemed_at_epoch_ms = ?, updated_at_epoch_ms = ? " +
    "WHERE activation_reference = ? AND status = 'ISSUED' " +
    "AND redemption_count = 0 AND expires_at_epoch_ms > ?"
  ).bind(nowEpochMs, nowEpochMs, activationReference, nowEpochMs).run();

  if (Number(consumed?.meta?.changes ?? 0) !== 1) {
    reject("ACTIVATION_CREDENTIAL_REPLAYED",
      "Rahasia aktivasi telah digunakan oleh permintaan lain.", 409);
  }

  return Object.freeze({
    activationReference,
    licenceId: challenge.licence_id,
    merchantId: challenge.merchant_id,
    redeemedAtEpochMs: nowEpochMs,
    redemptionCount: 1
  });
}
