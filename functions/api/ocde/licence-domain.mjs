/**
 * Prompt 08 licence domain.
 *
 * This module models commercial read entitlement independently from website login,
 * installation identity and device credentials. It never handles operational POS data.
 */

export const LICENCE_ID_PREFIX = "BTP-LIC-";
export const LICENCE_SCOPE_PROFILE = "REMOTE_READ_V1";
export const LICENCE_SCOPES = Object.freeze(["READ_INVENTORY", "READ_TRANSACTIONS"]);
export const LICENCE_STATUSES = Object.freeze([
  "PENDING", "ACTIVE", "SUSPENDED", "REVOKED", "EXPIRED"
]);
export const LICENCE_ACTIVATION_ROSTER_LIMIT = 128;

const LICENCE_ID_PATTERN = /^BTP-LIC-[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/;
const TERM_MODES = new Set(["PERPETUAL", "FIXED_TERM"]);
const ADMIN_ACTIONS = new Set(["ACTIVATE", "SUSPEND", "REINSTATE", "REVOKE", "RENEW"]);
const SUSPENSION_REASONS = new Set([
  "OWNER_REQUEST", "PURCHASE_DISPUTE", "SECURITY_REVIEW", "POLICY_VIOLATION"
]);
const REVOCATION_REASONS = new Set([
  "OWNER_REQUEST", "PURCHASE_INVALID", "SECURITY_COMPROMISE", "POLICY_VIOLATION"
]);

const LEGAL_TRANSITIONS = Object.freeze({
  PENDING: new Set(["ACTIVE", "SUSPENDED", "REVOKED", "EXPIRED"]),
  ACTIVE: new Set(["SUSPENDED", "REVOKED", "EXPIRED"]),
  SUSPENDED: new Set(["ACTIVE", "REVOKED", "EXPIRED"]),
  EXPIRED: new Set(["ACTIVE", "REVOKED"]),
  REVOKED: new Set()
});

export class LicenceDomainError extends Error {
  constructor(code, message, status = 409) {
    super(message);
    this.name = "LicenceDomainError";
    this.code = code;
    this.status = status;
  }
}

function fail(code, message, status) {
  throw new LicenceDomainError(code, message, status);
}

function isPositiveSafeInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function validateTerm(termMode, expiresAtEpochMs, nowEpochMs) {
  if (!TERM_MODES.has(termMode)) {
    fail("LICENCE_TERM_INVALID", "Licence term mode is not supported.", 422);
  }
  if (termMode === "PERPETUAL" && expiresAtEpochMs !== null) {
    fail("LICENCE_TERM_INVALID", "Perpetual licences must not have a fixed expiry.", 422);
  }
  if (termMode === "FIXED_TERM" &&
      (!isPositiveSafeInteger(expiresAtEpochMs) || expiresAtEpochMs <= nowEpochMs)) {
    fail("LICENCE_TERM_INVALID", "Fixed-term expiry must be a future timestamp.", 422);
  }
}

export function assertLicenceId(licenceId) {
  if (typeof licenceId !== "string" || !LICENCE_ID_PATTERN.test(licenceId)) {
    fail("LICENCE_ID_INVALID", "Licence ID must be a formal BTP-LIC UUIDv4 identifier.", 422);
  }
  return licenceId;
}

export function assertLicenceScopeProfile(scopeProfile) {
  if (scopeProfile !== LICENCE_SCOPE_PROFILE) {
    fail("LICENCE_SCOPE_PROFILE_UNSUPPORTED", "Only the fixed remote-read scope profile is supported.", 422);
  }
  return LICENCE_SCOPES;
}

export function allowedScopesForLicence(licence) {
  assertLicenceScopeProfile(licence?.scope_profile);
  return [...LICENCE_SCOPES];
}

/**
 * Returns the access-effective state without requiring a scheduled expiry job.
 * REVOKED is permanent and takes precedence over time-derived expiry.
 */
export function effectiveLicenceStatus(licence, nowEpochMs) {
  if (!licence || !LICENCE_STATUSES.includes(licence.status) ||
      !isPositiveSafeInteger(nowEpochMs)) {
    return "INVALID";
  }
  if (licence.status === "REVOKED") return "REVOKED";
  if (licence.term_mode === "FIXED_TERM" &&
      isPositiveSafeInteger(licence.expires_at_epoch_ms) &&
      nowEpochMs >= licence.expires_at_epoch_ms) return "EXPIRED";
  if (licence.status === "PENDING" &&
      isPositiveSafeInteger(licence.activation_deadline_at_epoch_ms) &&
      nowEpochMs >= licence.activation_deadline_at_epoch_ms) return "EXPIRED";
  return licence.status;
}

export function assertLicenceIdentityUnchanged(before, after) {
  const immutableFields = [
    "id", "purchase_reference", "merchant_id", "store_id",
    "scope_profile", "activation_limit", "issued_at_epoch_ms",
    "activation_deadline_at_epoch_ms", "created_by_admin_id"
  ];
  for (const field of immutableFields) {
    if (before?.[field] !== after?.[field]) {
      fail("LICENCE_IDENTITY_IMMUTABLE", `Licence identity field ${field} cannot be changed.`, 409);
    }
  }
  return true;
}

/**
 * Apply a domain transition to a metadata record.
 * Persistence must use a conditional UPDATE with state_version and an immutable audit row.
 * Exact retries are resolved from the audit row; a reused key with a different fingerprint
 * is a conflict. The caller supplies a server-computed request fingerprint, never raw secrets.
 */
export function transitionLicence({
  licence,
  action,
  actorType,
  actorAdminId = null,
  expectedStateVersion,
  nowEpochMs,
  idempotencyKey,
  requestFingerprintSha256,
  existingAudit = null,
  purchaseVerified = false,
  purchaseReference = null,
  newTermMode = null,
  newExpiresAtEpochMs = null,
  reasonCode = null
}) {
  assertLicenceId(licence?.id);
  assertLicenceScopeProfile(licence?.scope_profile);

  if (existingAudit) {
    if (existingAudit.licence_id !== licence.id ||
        existingAudit.idempotency_key !== idempotencyKey) {
      fail("LICENCE_IDEMPOTENCY_RECORD_MISMATCH", "Idempotency receipt does not match this licence operation.");
    }
    if (existingAudit.request_fingerprint_sha256 !== requestFingerprintSha256) {
      fail("LICENCE_IDEMPOTENCY_KEY_REUSED", "Idempotency key was already used for a different request.");
    }
    return Object.freeze({
      replayed: true,
      resultingStatus: existingAudit.resulting_status,
      resultingStateVersion: existingAudit.resulting_state_version,
      auditEventId: existingAudit.id
    });
  }

  if (typeof idempotencyKey !== "string" || idempotencyKey.length < 16 || idempotencyKey.length > 128 ||
      !/^[A-Za-z0-9_-]+$/.test(idempotencyKey)) {
    fail("LICENCE_IDEMPOTENCY_KEY_INVALID", "A bounded opaque idempotency key is required.", 422);
  }
  if (typeof requestFingerprintSha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(requestFingerprintSha256)) {
    fail("LICENCE_REQUEST_FINGERPRINT_INVALID", "A server-computed SHA-256 request fingerprint is required.", 422);
  }
  if (!isPositiveSafeInteger(nowEpochMs) ||
      !Number.isSafeInteger(licence.state_version) || licence.state_version < 1 ||
      !Number.isSafeInteger(expectedStateVersion) ||
      expectedStateVersion !== licence.state_version) {
    fail("LICENCE_STATE_VERSION_CONFLICT", "Licence state changed; reload before retrying.");
  }
  if (actorType !== "ADMIN" && actorType !== "SYSTEM") {
    fail("LICENCE_ACTOR_INVALID", "Only Application Owner or system lifecycle actors may change licence state.", 403);
  }
  if (actorType === "ADMIN" && (typeof actorAdminId !== "string" || actorAdminId.length < 8)) {
    fail("LICENCE_ADMIN_ACTOR_REQUIRED", "An attributable Application Owner identity is required.", 403);
  }
  if (actorType === "SYSTEM" && action !== "EXPIRE") {
    fail("LICENCE_SYSTEM_ACTION_FORBIDDEN", "System actors may only record time-based expiry.", 403);
  }
  if (actorType === "ADMIN" && !ADMIN_ACTIONS.has(action)) {
    fail("LICENCE_ACTION_FORBIDDEN", "This action is not available to an Application Owner.", 403);
  }

  const current = licence.status;
  if (!LICENCE_STATUSES.includes(current)) {
    fail("LICENCE_STATE_INVALID", "Stored licence state is invalid.", 409);
  }

  const next = { ...licence };
  let nextStatus = current;
  let entitlementVersion = licence.entitlement_version;
  const effective = effectiveLicenceStatus(licence, nowEpochMs);

  switch (action) {
    case "ACTIVATE": {
      if (current !== "PENDING") fail("LICENCE_TRANSITION_INVALID", "Only a pending licence can be activated.");
      if (!purchaseVerified) fail("LICENCE_PURCHASE_UNVERIFIED", "Purchase evidence must be verified before activation.", 403);
      if (purchaseReference !== licence.purchase_reference) {
        fail("LICENCE_PURCHASE_REFERENCE_MISMATCH", "Activation purchase reference does not match the issued licence.", 409);
      }
      if (effective === "EXPIRED") fail("LICENCE_EXPIRED", "The pending activation window or licence term has expired.", 410);
      if (actorType !== "ADMIN") fail("LICENCE_APPROVAL_REQUIRED", "Application Owner approval is required.", 403);
      nextStatus = "ACTIVE";
      next.activated_at_epoch_ms = nowEpochMs;
      break;
    }
    case "SUSPEND": {
      if (!["PENDING", "ACTIVE"].includes(current)) {
        fail("LICENCE_TRANSITION_INVALID", "Only a pending or active licence can be suspended.");
      }
      if (!SUSPENSION_REASONS.has(reasonCode)) fail("LICENCE_REASON_INVALID", "A bounded suspension reason code is required.", 422);
      nextStatus = "SUSPENDED";
      next.suspended_at_epoch_ms = nowEpochMs;
      next.suspension_reason_code = reasonCode;
      break;
    }
    case "REINSTATE": {
      if (current !== "SUSPENDED") fail("LICENCE_TRANSITION_INVALID", "Only a suspended licence can be reinstated.");
      if (effective === "EXPIRED") fail("LICENCE_EXPIRED", "Renew the expired licence before reinstatement.", 410);
      nextStatus = "ACTIVE";
      next.suspended_at_epoch_ms = null;
      next.suspension_reason_code = null;
      break;
    }
    case "REVOKE": {
      if (current === "REVOKED") fail("LICENCE_REVOKED_TERMINAL", "A revoked licence cannot be changed.");
      if (!REVOCATION_REASONS.has(reasonCode)) fail("LICENCE_REASON_INVALID", "A bounded revocation reason code is required.", 422);
      nextStatus = "REVOKED";
      next.revoked_at_epoch_ms = nowEpochMs;
      next.revocation_reason_code = reasonCode;
      break;
    }
    case "EXPIRE": {
      if (actorType !== "SYSTEM") fail("LICENCE_SYSTEM_ACTION_FORBIDDEN", "Expiry is a time-derived system transition.", 403);
      if (!["PENDING", "ACTIVE", "SUSPENDED"].includes(current) || effective !== "EXPIRED") {
        fail("LICENCE_TRANSITION_INVALID", "Licence is not due for expiry.");
      }
      nextStatus = "EXPIRED";
      next.expired_at_epoch_ms = nowEpochMs;
      break;
    }
    case "RENEW": {
      if (actorType !== "ADMIN") fail("LICENCE_APPROVAL_REQUIRED", "Application Owner approval is required.", 403);
      if (!["ACTIVE", "SUSPENDED", "EXPIRED"].includes(current) ||
          effective === "REVOKED" || current === "REVOKED") {
        fail("LICENCE_TRANSITION_INVALID", "This licence state cannot be renewed.");
      }
      if (!purchaseVerified) fail("LICENCE_PURCHASE_UNVERIFIED", "Renewal purchase evidence must be verified.", 403);
      if (typeof purchaseReference !== "string" ||
          purchaseReference.trim().length < 1 || purchaseReference.length > 200) {
        fail("LICENCE_PURCHASE_REFERENCE_REQUIRED", "Renewal requires a verified external purchase reference.", 422);
      }
      validateTerm(newTermMode, newExpiresAtEpochMs, nowEpochMs);
      if (licence.term_mode === "PERPETUAL") {
        fail("LICENCE_PERPETUAL_RENEWAL_INVALID", "A perpetual licence does not require term renewal.");
      }
      if (newTermMode === "FIXED_TERM" &&
          (!isPositiveSafeInteger(licence.expires_at_epoch_ms) ||
           newExpiresAtEpochMs <= licence.expires_at_epoch_ms)) {
        fail("LICENCE_RENEWAL_NOT_EXTENDED", "Renewal must extend the existing expiry.");
      }
      next.term_mode = newTermMode;
      next.expires_at_epoch_ms = newExpiresAtEpochMs;
      entitlementVersion += 1;
      if (current === "EXPIRED") {
        nextStatus = licence.suspended_at_epoch_ms === null ||
          licence.suspended_at_epoch_ms === undefined ? "ACTIVE" : "SUSPENDED";
      }
      break;
    }
    default:
      fail("LICENCE_ACTION_UNKNOWN", "Unknown licence lifecycle action.", 404);
  }

  if (nextStatus !== current && !LEGAL_TRANSITIONS[current].has(nextStatus)) {
    fail("LICENCE_TRANSITION_INVALID", `Transition ${current} → ${nextStatus} is not permitted.`);
  }

  next.status = nextStatus;
  next.entitlement_version = entitlementVersion;
  next.state_version = licence.state_version + 1;
  next.updated_at_epoch_ms = nowEpochMs;
  if (actorType === "ADMIN") next.updated_by_admin_id = actorAdminId;

  return Object.freeze({
    replayed: false,
    licence: Object.freeze(next),
    auditEvent: Object.freeze({
      licence_id: licence.id,
      actor_type: actorType,
      actor_admin_id: actorAdminId,
      action,
      prior_status: current,
      resulting_status: nextStatus,
      expected_state_version: licence.state_version,
      resulting_state_version: next.state_version,
      entitlement_version: entitlementVersion,
      purchase_reference: action === "RENEW" ? purchaseReference :
        (action === "ACTIVATE" ? licence.purchase_reference : null),
      idempotency_key: idempotencyKey,
      request_fingerprint_sha256: requestFingerprintSha256,
      reason_code: reasonCode,
      created_at_epoch_ms: nowEpochMs
    })
  });
}

export function assertInstallationRosterCapacity(currentRosterCount, licence) {
  if (!Number.isSafeInteger(currentRosterCount) || currentRosterCount < 0) {
    fail("LICENCE_ROSTER_COUNT_INVALID", "Installation roster count is invalid.", 422);
  }
  const limit = licence?.activation_limit ?? LICENCE_ACTIVATION_ROSTER_LIMIT;
  if (!Number.isSafeInteger(limit) || limit !== LICENCE_ACTIVATION_ROSTER_LIMIT) {
    fail("LICENCE_ROSTER_LIMIT_UNSUPPORTED", "Licence roster limit does not match the verified control-plane capacity.", 409);
  }
  if (currentRosterCount >= limit) {
    fail("LICENCE_ACTIVATION_LIMIT_REACHED", "Store installation trust roster has reached its supported capacity.", 409);
  }
  return true;
}

export function canReadThroughLicence({ licence, installationBinding, device, merchantId, storeId, scope, nowEpochMs }) {
  if (effectiveLicenceStatus(licence, nowEpochMs) !== "ACTIVE") return false;
  if (!LICENCE_SCOPES.includes(scope) || licence.scope_profile !== LICENCE_SCOPE_PROFILE) return false;
  if (!installationBinding || installationBinding.status !== "ACTIVE" ||
      installationBinding.licence_id !== licence.id ||
      installationBinding.merchant_id !== licence.merchant_id ||
      installationBinding.store_id !== licence.store_id) return false;
  if (!device || device.status !== "APPROVED" || device.suspended_at_epoch_ms != null ||
      device.id !== installationBinding.device_id ||
      device.installation_id !== installationBinding.installation_id ||
      device.merchant_id !== licence.merchant_id || device.store_id !== licence.store_id ||
      device.public_key_fingerprint_sha256 !== installationBinding.public_key_fingerprint_sha256) return false;
  return licence.merchant_id === merchantId && licence.store_id === storeId;
}

export const licenceStateMachine = Object.freeze(
  Object.fromEntries(Object.entries(LEGAL_TRANSITIONS).map(([state, targets]) =>
    [state, Object.freeze([...targets])]
  ))
);
