/**
 * Prompt 08 licence domain.
 *
 * The module models commercial entitlement separately from website accounts,
 * Android installation identity and device credentials. It contains metadata
 * rules only; it never receives or persists POS operational records.
 *
 * Commercial choices are explicit per licence/store grant. There are no
 * product-tier, term-duration, scope-bundle, quota or renewal defaults.
 */

export const LICENCE_ID_PREFIX = "BTP-LIC-";
export const LICENCE_SCOPES = Object.freeze(["READ_INVENTORY", "READ_TRANSACTIONS"]);
export const LICENCE_STATUSES = Object.freeze([
  "PENDING", "ACTIVE", "SUSPENDED", "REVOKED", "EXPIRED"
]);

// This is a protocol/trust-snapshot envelope only. It is NOT a sellable licence quota.
export const MAX_TECHNICAL_TRUST_ROSTER_PER_STORE = 128;

export const EXPIRY_POLICIES = Object.freeze(["FIXED_EXPIRY", "NO_EXPIRY"]);
export const ACTIVATION_DEADLINE_POLICIES = Object.freeze(["FIXED_DEADLINE", "NO_DEADLINE"]);
export const INSTALLATION_COUNTING_MODES = Object.freeze([
  "ACTIVE_BINDINGS", "LIFETIME_BINDINGS"
]);

const LEGAL_TRANSITIONS = Object.freeze({
  PENDING: new Set(["ACTIVE", "SUSPENDED", "REVOKED", "EXPIRED"]),
  ACTIVE: new Set(["SUSPENDED", "REVOKED", "EXPIRED"]),
  SUSPENDED: new Set(["REVOKED", "EXPIRED"]),
  REVOKED: new Set(),
  EXPIRED: new Set()
});

const REASON_CODE_PATTERN = /^[A-Z][A-Z0-9_]{0,63}$/;
const LICENCE_ID_PATTERN =
  /^BTP-LIC-[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/;

export class LicenceDomainError extends Error {
  constructor(code, message, status = 409) {
    super(message);
    this.name = "LicenceDomainError";
    this.code = code;
    this.status = status;
  }
}

function fail(code, message, status = 409) {
  throw new LicenceDomainError(code, message, status);
}

function isPositiveSafeInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function isNullablePositiveSafeInteger(value) {
  return value === null || isPositiveSafeInteger(value);
}

export function assertLicenceId(licenceId) {
  if (typeof licenceId !== "string" || !LICENCE_ID_PATTERN.test(licenceId)) {
    fail("LICENCE_ID_INVALID", "Licence ID must be an opaque BTP-LIC UUIDv4 identifier.", 422);
  }
  return licenceId;
}

/**
 * Validates a licence term exactly as supplied by the Application Owner.
 * No duration, grace period, activation deadline or perpetual term is inferred.
 */
export function assertLicenceTermPolicy(licence) {
  const issuedAt = licence?.issued_at_epoch_ms;
  const expiryPolicy = licence?.expiry_policy;
  const expiresAt = licence?.expires_at_epoch_ms;
  const activationPolicy = licence?.activation_deadline_policy;
  const activationDeadline = licence?.activation_deadline_at_epoch_ms;

  if (!isPositiveSafeInteger(issuedAt)) {
    fail("LICENCE_ISSUE_TIME_INVALID", "A positive issue timestamp is required.", 422);
  }

  if (!EXPIRY_POLICIES.includes(expiryPolicy) || !isNullablePositiveSafeInteger(expiresAt)) {
    fail("LICENCE_EXPIRY_POLICY_REQUIRED", "An explicit expiry policy is required.", 422);
  }
  if (expiryPolicy === "FIXED_EXPIRY" &&
      (!isPositiveSafeInteger(expiresAt) || expiresAt <= issuedAt)) {
    fail("LICENCE_EXPIRY_INVALID", "A fixed expiry must be later than issue time.", 422);
  }
  if (expiryPolicy === "NO_EXPIRY" && expiresAt !== null) {
    fail("LICENCE_EXPIRY_INVALID", "NO_EXPIRY must not carry an expiry timestamp.", 422);
  }

  if (!ACTIVATION_DEADLINE_POLICIES.includes(activationPolicy) ||
      !isNullablePositiveSafeInteger(activationDeadline)) {
    fail("LICENCE_ACTIVATION_DEADLINE_POLICY_REQUIRED",
      "An explicit activation-deadline policy is required.", 422);
  }
  if (activationPolicy === "FIXED_DEADLINE" &&
      (!isPositiveSafeInteger(activationDeadline) || activationDeadline <= issuedAt)) {
    fail("LICENCE_ACTIVATION_DEADLINE_INVALID",
      "A fixed activation deadline must be later than issue time.", 422);
  }
  if (activationPolicy === "NO_DEADLINE" && activationDeadline !== null) {
    fail("LICENCE_ACTIVATION_DEADLINE_INVALID",
      "NO_DEADLINE must not carry a deadline timestamp.", 422);
  }
  if (expiryPolicy === "FIXED_EXPIRY" &&
      activationPolicy === "FIXED_DEADLINE" &&
      activationDeadline > expiresAt) {
    fail("LICENCE_ACTIVATION_DEADLINE_AFTER_EXPIRY",
      "Activation deadline cannot be later than the entitlement expiry.", 422);
  }

  return Object.freeze({
    expiry_policy: expiryPolicy,
    expires_at_epoch_ms: expiresAt,
    activation_deadline_policy: activationPolicy,
    activation_deadline_at_epoch_ms: activationDeadline
  });
}

/**
 * Validates an explicitly approved per-store entitlement.
 * The positive quota is selected by the Application Owner; 128 is only the
 * current protocol's maximum representable trust roster for a single store.
 */
export function assertStoreGrantPolicy(grant) {
  const scopes = grant?.allowed_scopes;
  if (!Array.isArray(scopes) || scopes.length < 1 || scopes.length > LICENCE_SCOPES.length ||
      new Set(scopes).size !== scopes.length ||
      scopes.some((scope) => !LICENCE_SCOPES.includes(scope))) {
    fail("LICENCE_SCOPE_SET_INVALID",
      "A store grant must explicitly contain one or both of the two permitted read scopes.", 422);
  }

  const limit = grant?.max_installations_per_store;
  if (!Number.isSafeInteger(limit) || limit < 1 ||
      limit > MAX_TECHNICAL_TRUST_ROSTER_PER_STORE) {
    fail("LICENCE_INSTALLATION_LIMIT_INVALID",
      "A finite per-store installation allowance from 1 to the technical roster ceiling is required.", 422);
  }

  const countingMode = grant?.installation_counting_mode;
  if (!INSTALLATION_COUNTING_MODES.includes(countingMode)) {
    fail("LICENCE_INSTALLATION_COUNTING_MODE_REQUIRED",
      "The installation quota counting mode must be explicitly selected.", 422);
  }

  const normalizedScopes = LICENCE_SCOPES.filter((scope) => scopes.includes(scope));
  return Object.freeze({
    allowed_scopes: Object.freeze(normalizedScopes),
    max_installations_per_store: limit,
    installation_counting_mode: countingMode
  });
}

/**
 * Expiry is enforced at authorization time. No grace period is applied.
 * A scheduled expiry job may persist EXPIRED later, but it is not needed to deny access.
 */
export function effectiveLicenceStatus(licence, nowEpochMs) {
  if (!licence || !LICENCE_STATUSES.includes(licence.status) ||
      !isPositiveSafeInteger(nowEpochMs)) {
    return "INVALID";
  }
  if (licence.status === "REVOKED" || licence.status === "EXPIRED") return licence.status;

  try {
    assertLicenceTermPolicy(licence);
  } catch {
    return "INVALID";
  }

  if (licence.status === "PENDING" &&
      licence.activation_deadline_policy === "FIXED_DEADLINE" &&
      nowEpochMs >= licence.activation_deadline_at_epoch_ms) {
    return "EXPIRED";
  }
  if (licence.expiry_policy === "FIXED_EXPIRY" &&
      nowEpochMs >= licence.expires_at_epoch_ms) {
    return "EXPIRED";
  }
  return licence.status;
}

export function assertLicenceIdentityUnchanged(before, after) {
  const immutableFields = [
    "id",
    "purchase_reference",
    "merchant_id",
    "expiry_policy",
    "expires_at_epoch_ms",
    "activation_deadline_policy",
    "activation_deadline_at_epoch_ms",
    "issued_at_epoch_ms",
    "created_by_admin_id"
  ];
  for (const field of immutableFields) {
    if (before?.[field] !== after?.[field]) {
      fail("LICENCE_IDENTITY_IMMUTABLE",
        "Licence identity/purchase/term field cannot be changed: " + field, 409);
    }
  }
  return true;
}

export function assertStoreGrantIdentityUnchanged(before, after) {
  const immutableFields = [
    "licence_id",
    "merchant_id",
    "store_id",
    "allowed_scopes",
    "max_installations_per_store",
    "installation_counting_mode",
    "created_by_admin_id",
    "created_at_epoch_ms"
  ];
  for (const field of immutableFields) {
    const left = Array.isArray(before?.[field]) ? JSON.stringify(before[field]) : before?.[field];
    const right = Array.isArray(after?.[field]) ? JSON.stringify(after[field]) : after?.[field];
    if (left !== right) {
      fail("LICENCE_STORE_GRANT_IMMUTABLE",
        "Store entitlement assignment cannot be changed in place: " + field, 409);
    }
  }
  return true;
}

/**
 * Count and enforce the quota selected for one licence/store grant.
 * ACTIVE_BINDINGS releases a slot after a binding is revoked.
 * LIFETIME_BINDINGS retains the consumed slot after revocation/replacement.
 */
export function assertInstallationCapacity(grant, installations) {
  const policy = assertStoreGrantPolicy(grant);
  if (!Array.isArray(installations) ||
      installations.some((item) => !item || !["ACTIVE", "REVOKED"].includes(item.status))) {
    fail("LICENCE_INSTALLATION_ROSTER_INVALID",
      "Installation roster contains an invalid binding state.", 422);
  }

  const used = installations.filter((item) =>
    policy.installation_counting_mode === "LIFETIME_BINDINGS" || item.status === "ACTIVE"
  ).length;

  if (used >= policy.max_installations_per_store) {
    fail("LICENCE_INSTALLATION_LIMIT_REACHED",
      "The explicitly assigned installation allowance has been reached.", 409);
  }

  return Object.freeze({
    used,
    limit: policy.max_installations_per_store,
    remainingAfterAdmission: policy.max_installations_per_store - used - 1
  });
}

/**
 * Resolve one effective licence for a store without merging entitlements.
 * More than one active grant is an ambiguity and fails closed.
 */
export function resolveUniqueActiveLicenceForStore({
  licences,
  storeGrants,
  merchantId,
  storeId,
  nowEpochMs
}) {
  if (!Array.isArray(licences) || !Array.isArray(storeGrants) ||
      typeof merchantId !== "string" || typeof storeId !== "string") {
    return Object.freeze({ status: "INVALID", licence: null });
  }

  const eligibleIds = new Set(storeGrants
    .filter((grant) => grant.merchant_id === merchantId && grant.store_id === storeId)
    .map((grant) => grant.licence_id));

  const matches = licences.filter((licence) =>
    eligibleIds.has(licence.id) &&
    licence.merchant_id === merchantId &&
    effectiveLicenceStatus(licence, nowEpochMs) === "ACTIVE"
  );

  if (matches.length === 0) return Object.freeze({ status: "NONE", licence: null });
  if (matches.length !== 1) return Object.freeze({ status: "AMBIGUOUS", licence: null });
  return Object.freeze({ status: "ACTIVE", licence: matches[0] });
}

export function transitionLicence({
  licence,
  action,
  actorType,
  actorAdminRole = null,
  actorAdminId = null,
  expectedStateVersion,
  nowEpochMs,
  idempotencyKey,
  requestFingerprintSha256,
  existingAudit = null,
  purchaseVerified = false,
  purchaseReference = null,
  reasonCode = null
}) {
  assertLicenceId(licence?.id);
  assertLicenceTermPolicy(licence);

  if (existingAudit) {
    if (existingAudit.licence_id !== licence.id ||
        existingAudit.idempotency_key !== idempotencyKey) {
      fail("LICENCE_IDEMPOTENCY_RECORD_MISMATCH",
        "Idempotency receipt does not match this licence operation.", 409);
    }
    if (existingAudit.request_fingerprint_sha256 !== requestFingerprintSha256) {
      fail("LICENCE_IDEMPOTENCY_KEY_REUSED",
        "Idempotency key was already used for a different request.", 409);
    }
    return Object.freeze({
      replayed: true,
      resultingStatus: existingAudit.resulting_status,
      resultingStateVersion: existingAudit.resulting_state_version,
      auditEventId: existingAudit.id
    });
  }

  if (typeof idempotencyKey !== "string" ||
      idempotencyKey.length < 16 || idempotencyKey.length > 128 ||
      !/^[A-Za-z0-9_-]+$/.test(idempotencyKey)) {
    fail("LICENCE_IDEMPOTENCY_KEY_INVALID",
      "A bounded opaque idempotency key is required.", 422);
  }
  if (typeof requestFingerprintSha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(requestFingerprintSha256)) {
    fail("LICENCE_REQUEST_FINGERPRINT_INVALID",
      "A server-computed SHA-256 request fingerprint is required.", 422);
  }
  if (!isPositiveSafeInteger(nowEpochMs) ||
      !Number.isSafeInteger(licence.state_version) || licence.state_version < 1 ||
      !Number.isSafeInteger(expectedStateVersion) ||
      expectedStateVersion !== licence.state_version) {
    fail("LICENCE_STATE_VERSION_CONFLICT",
      "Licence state changed; reload before retrying.", 409);
  }

  if (actorType !== "ADMIN" && actorType !== "SYSTEM") {
    fail("LICENCE_ACTOR_INVALID",
      "Only the Application Owner or the expiry system may change licence state.", 403);
  }
  if (actorType === "ADMIN" &&
      (actorAdminRole !== "PLATFORM_ADMIN" ||
       typeof actorAdminId !== "string" || actorAdminId.length < 8)) {
    fail("LICENCE_ADMIN_ACTOR_REQUIRED",
      "An authenticated Application Owner identity is required.", 403);
  }
  if (actorType === "SYSTEM" && action !== "EXPIRE") {
    fail("LICENCE_SYSTEM_ACTION_FORBIDDEN",
      "System actors may only persist a time-derived expiry.", 403);
  }

  const current = licence.status;
  if (!LICENCE_STATUSES.includes(current)) {
    fail("LICENCE_STATE_INVALID", "Stored licence state is invalid.", 409);
  }

  const effective = effectiveLicenceStatus(licence, nowEpochMs);
  if (effective === "INVALID") {
    fail("LICENCE_POLICY_INVALID",
      "Licence policy is incomplete or invalid; deny all read access.", 409);
  }

  let nextStatus;
  if (action === "ACTIVATE") {
    if (actorType !== "ADMIN" || current !== "PENDING") {
      fail("LICENCE_TRANSITION_INVALID",
        "Only the Application Owner may activate a pending licence.", 403);
    }
    if (effective === "EXPIRED") {
      fail("LICENCE_EXPIRED",
        "The activation deadline or entitlement expiry has passed.", 410);
    }
    if (purchaseVerified !== true ||
        typeof purchaseReference !== "string" ||
        purchaseReference !== licence.purchase_reference) {
      fail("LICENCE_PURCHASE_UNVERIFIED",
        "Verified matching purchase evidence is required before activation.", 403);
    }
    nextStatus = "ACTIVE";
  } else if (action === "SUSPEND") {
    if (actorType !== "ADMIN" || !["PENDING", "ACTIVE"].includes(current) ||
        effective !== current) {
      fail("LICENCE_TRANSITION_INVALID",
        "Only a non-expired pending or active licence may be suspended.", 409);
    }
    if (typeof reasonCode !== "string" || !REASON_CODE_PATTERN.test(reasonCode)) {
      fail("LICENCE_REASON_CODE_INVALID",
        "A bounded reason code is required.", 422);
    }
    nextStatus = "SUSPENDED";
  } else if (action === "REVOKE") {
    if (actorType !== "ADMIN" || !["PENDING", "ACTIVE", "SUSPENDED"].includes(current) ||
        effective !== current) {
      fail("LICENCE_TRANSITION_INVALID",
        "Only a non-expired pending, active or suspended licence may be revoked.", 409);
    }
    if (typeof reasonCode !== "string" || !REASON_CODE_PATTERN.test(reasonCode)) {
      fail("LICENCE_REASON_CODE_INVALID",
        "A bounded reason code is required.", 422);
    }
    nextStatus = "REVOKED";
  } else if (action === "EXPIRE") {
    if (actorType !== "SYSTEM" || effective !== "EXPIRED" ||
        !["PENDING", "ACTIVE", "SUSPENDED"].includes(current)) {
      fail("LICENCE_TRANSITION_INVALID",
        "The system may persist expiry only after the configured boundary.", 409);
    }
    nextStatus = "EXPIRED";
  } else {
    fail("LICENCE_ACTION_UNSUPPORTED",
      "This stage does not define reinstatement or renewal policy.", 422);
  }

  if (!LEGAL_TRANSITIONS[current].has(nextStatus)) {
    fail("LICENCE_TRANSITION_INVALID",
      "Transition " + current + " to " + nextStatus + " is not permitted.", 409);
  }

  const nextLicence = {
    ...licence,
    status: nextStatus,
    state_version: licence.state_version + 1,
    updated_at_epoch_ms: nowEpochMs,
    updated_by_admin_id: actorType === "ADMIN" ? actorAdminId : null
  };

  return Object.freeze({
    replayed: false,
    licence: Object.freeze(nextLicence),
    auditEvent: Object.freeze({
      licence_id: licence.id,
      actor_type: actorType,
      actor_admin_id: actorType === "ADMIN" ? actorAdminId : null,
      action,
      prior_status: current,
      resulting_status: nextStatus,
      expected_state_version: licence.state_version,
      resulting_state_version: nextLicence.state_version,
      idempotency_key: idempotencyKey,
      request_fingerprint_sha256: requestFingerprintSha256,
      reason_code: reasonCode,
      created_at_epoch_ms: nowEpochMs
    })
  });
}

/**
 * Exact tenant role and licence/device scope check. This intentionally does not
 * accept PLATFORM_ADMIN, device administrators, or any action outside the two read scopes.
 */
export function canReadThroughLicence({
  licence,
  storeGrant,
  installationBinding,
  device,
  accountRole,
  membershipRole,
  membershipCount,
  membershipMerchantId,
  merchantId,
  storeId,
  scope,
  nowEpochMs
}) {
  if (accountRole !== "OWNER" ||
      !["OWNER", "MANAGER"].includes(membershipRole) ||
      membershipCount !== 1 ||
      membershipMerchantId !== merchantId) return false;

  if (!LICENCE_SCOPES.includes(scope) ||
      effectiveLicenceStatus(licence, nowEpochMs) !== "ACTIVE") return false;

  let policy;
  try {
    policy = assertStoreGrantPolicy(storeGrant);
  } catch {
    return false;
  }

  if (storeGrant.licence_id !== licence.id ||
      storeGrant.merchant_id !== merchantId ||
      storeGrant.store_id !== storeId ||
      licence.merchant_id !== merchantId ||
      !policy.allowed_scopes.includes(scope)) return false;

  if (!installationBinding ||
      installationBinding.status !== "ACTIVE" ||
      installationBinding.licence_id !== licence.id ||
      installationBinding.merchant_id !== merchantId ||
      installationBinding.store_id !== storeId) return false;

  if (!device || device.status !== "APPROVED" ||
      device.suspended_at_epoch_ms != null ||
      device.id !== installationBinding.device_id ||
      device.installation_id !== installationBinding.installation_id ||
      device.merchant_id !== merchantId ||
      device.store_id !== storeId ||
      device.public_key_fingerprint_sha256 !==
        installationBinding.public_key_fingerprint_sha256) return false;

  return true;
}

export const licenceStateMachine = Object.freeze(
  Object.fromEntries(Object.entries(LEGAL_TRANSITIONS).map(([state, targets]) =>
    [state, Object.freeze([...targets])]
  ))
);
