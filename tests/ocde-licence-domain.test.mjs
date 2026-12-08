import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import {
  ACTIVATION_DEADLINE_POLICIES,
  EXPIRY_POLICIES,
  INSTALLATION_COUNTING_MODES,
  LICENCE_SCOPES,
  LicenceDomainError,
  MAX_TECHNICAL_TRUST_ROSTER_PER_STORE,
  assertInstallationCapacity,
  assertLicenceId,
  assertLicenceTermPolicy,
  assertStoreGrantPolicy,
  canReadThroughLicence,
  effectiveLicenceStatus,
  licenceStateMachine,
  resolveUniqueActiveLicenceForStore,
  transitionLicence
} from "../functions/api/ocde/licence-domain.mjs";

const migrationNames = [
  "0001_ocde_control_plane.sql",
  "0002_ocde_enrollment_security.sql",
  "0003_ocde_owner_enrollment.sql",
  "0004_ocde_atomic_authority_approval.sql",
  "0005_ocde_credential_lifecycle.sql",
  "0006_ocde_credential_idempotency_and_audit.sql",
  "0007_ocde_two_phase_device_key_rotation.sql",
  "0008_ocde_signed_revocation_statement.sql",
  "0009_ocde_device_control_plane_checkin.sql",
  "0010_ocde_atomic_authority_handover.sql",
  "0011_ocde_licence_domain.sql"
];

function sqlFile(name) {
  return readFileSync(new URL("../migrations/" + name, import.meta.url), "utf8");
}

function makeDatabase() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  for (const name of migrationNames) db.exec(sqlFile(name));

  db.prepare(`
    INSERT INTO ocde_admin_users
      (id, email, password_hash, password_salt, role, status, created_at_epoch_ms, updated_at_epoch_ms)
    VALUES ('admin-platform-0001', 'platform@example.test', 'hash', 'salt',
      'PLATFORM_ADMIN', 'ACTIVE', 100, 100)
  `).run();

  db.prepare(`
    INSERT INTO ocde_merchants
      (id, display_name, status, created_by_admin_id, created_at_epoch_ms, updated_at_epoch_ms)
    VALUES ('merchant-0000001', 'Merchant Test', 'ACTIVE',
      'admin-platform-0001', 100, 100)
  `).run();

  addStore(db, "store-00000001", "Store A");
  addStore(db, "store-00000002", "Store B");
  return db;
}

function addStore(db, storeId, displayName, merchantId = "merchant-0000001") {
  db.prepare(`
    INSERT INTO ocde_stores
      (id, merchant_id, display_name, status, authority_device_id, authority_epoch,
       created_at_epoch_ms, updated_at_epoch_ms)
    VALUES (?, ?, ?, 'ACTIVE', NULL, 0, 100, 100)
  `).run(storeId, merchantId, displayName);
}

function makeLicenceId(uuid = "12345678-1234-4234-8234-123456789ABC") {
  return "BTP-LIC-" + uuid;
}

function addLicence(db, overrides = {}) {
  const row = {
    id: makeLicenceId(),
    purchase_reference: "PURCHASE-REF-2026-0001",
    merchant_id: "merchant-0000001",
    expiry_policy: "FIXED_EXPIRY",
    expires_at_epoch_ms: 1_000_000,
    activation_deadline_policy: "FIXED_DEADLINE",
    activation_deadline_at_epoch_ms: 500_000,
    status: "PENDING",
    state_version: 1,
    issued_at_epoch_ms: 1_000,
    created_by_admin_id: "admin-platform-0001",
    created_at_epoch_ms: 1_000,
    updated_at_epoch_ms: 1_000,
    ...overrides
  };

  db.prepare(`
    INSERT INTO ocde_licences (
      id, purchase_reference, merchant_id, expiry_policy, expires_at_epoch_ms,
      activation_deadline_policy, activation_deadline_at_epoch_ms, status,
      state_version, issued_at_epoch_ms, created_by_admin_id,
      created_at_epoch_ms, updated_at_epoch_ms
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    row.id, row.purchase_reference, row.merchant_id, row.expiry_policy,
    row.expires_at_epoch_ms, row.activation_deadline_policy,
    row.activation_deadline_at_epoch_ms, row.status, row.state_version,
    row.issued_at_epoch_ms, row.created_by_admin_id,
    row.created_at_epoch_ms, row.updated_at_epoch_ms
  );
  return row;
}

function activateLicence(db, licence, now = 2_000) {
  const idempotencyKey = "activate-licence-key-0001";
  const fingerprint = "a".repeat(64);
  db.prepare(`
    INSERT INTO ocde_licence_audit_events (
      id, licence_id, actor_type, actor_admin_id, action, prior_status,
      resulting_status, expected_state_version, resulting_state_version,
      idempotency_key, request_fingerprint_sha256, created_at_epoch_ms
    ) VALUES (?, ?, 'ADMIN', 'admin-platform-0001', 'ACTIVATE', 'PENDING',
      'ACTIVE', 1, 2, ?, ?, ?)
  `).run("audit-activate-0001", licence.id, idempotencyKey, fingerprint, now);

  db.prepare(`
    UPDATE ocde_licences
    SET status = 'ACTIVE', state_version = 2, activated_at_epoch_ms = ?,
        updated_by_admin_id = 'admin-platform-0001', updated_at_epoch_ms = ?
    WHERE id = ?
  `).run(now, now, licence.id);

  return {
    ...licence,
    status: "ACTIVE",
    state_version: 2,
    activated_at_epoch_ms: now,
    updated_by_admin_id: "admin-platform-0001",
    updated_at_epoch_ms: now
  };
}

function addStoreGrant(db, licence, options = {}) {
  const grant = {
    licence_id: licence.id,
    merchant_id: licence.merchant_id,
    store_id: "store-00000001",
    max_installations_per_store: 2,
    installation_counting_mode: "ACTIVE_BINDINGS",
    allowed_scopes: ["READ_INVENTORY", "READ_TRANSACTIONS"],
    created_by_admin_id: "admin-platform-0001",
    created_at_epoch_ms: 1_100,
    ...options
  };

  const policy = assertStoreGrantPolicy(grant);
  db.prepare(`
    INSERT INTO ocde_licence_store_grants (
      licence_id, merchant_id, store_id, max_installations_per_store,
      installation_counting_mode, created_by_admin_id, created_at_epoch_ms
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    grant.licence_id, grant.merchant_id, grant.store_id,
    policy.max_installations_per_store, policy.installation_counting_mode,
    grant.created_by_admin_id, grant.created_at_epoch_ms
  );

  for (const scope of policy.allowed_scopes) {
    db.prepare(`
      INSERT INTO ocde_licence_store_scopes (
        licence_id, merchant_id, store_id, scope, created_by_admin_id, created_at_epoch_ms
      ) VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      grant.licence_id, grant.merchant_id, grant.store_id, scope,
      grant.created_by_admin_id, grant.created_at_epoch_ms
    );
  }
  return { ...grant, ...policy };
}

function addDevice(db, sequence, overrides = {}) {
  const hex = sequence.toString(16).padStart(2, "0");
  const id = "device-" + String(sequence).padStart(8, "0");
  const installationId = "install-" + String(sequence).padStart(8, "0");
  const fingerprint = hex.repeat(32);
  const row = {
    id,
    merchant_id: "merchant-0000001",
    store_id: "store-00000001",
    installation_id: installationId,
    public_key_fingerprint_sha256: fingerprint,
    status: "APPROVED",
    device_role: "POS_REPLICA",
    ...overrides
  };

  db.prepare(`
    INSERT INTO ocde_devices (
      id, merchant_id, store_id, display_label, device_role, status,
      public_key_spki_b64, public_key_fingerprint_sha256, installation_id,
      protocol_version, authority_epoch, claimed_at_epoch_ms, approved_at_epoch_ms,
      approved_by_admin_id, created_at_epoch_ms, updated_at_epoch_ms
    ) VALUES (?, ?, ?, ?, ?, ?, 'c3BraS1wbGFjZWhvbGRlcg', ?, ?, 1, 0, 100, 200,
      'admin-platform-0001', 100, 200)
  `).run(
    row.id, row.merchant_id, row.store_id, row.id, row.device_role,
    row.status, row.public_key_fingerprint_sha256, row.installation_id
  );
  return row;
}

function addBinding(db, licence, device, sequence, approvedAt = 3_000) {
  const binding = {
    id: "licence-binding-" + String(sequence).padStart(8, "0"),
    licence_id: licence.id,
    merchant_id: licence.merchant_id,
    store_id: device.store_id,
    device_id: device.id,
    installation_id: device.installation_id,
    public_key_fingerprint_sha256: device.public_key_fingerprint_sha256,
    status: "ACTIVE",
    approved_by_admin_id: "admin-platform-0001",
    approved_at_epoch_ms: approvedAt,
    created_at_epoch_ms: approvedAt
  };
  db.prepare(`
    INSERT INTO ocde_licence_installations (
      id, licence_id, merchant_id, store_id, device_id, installation_id,
      public_key_fingerprint_sha256, status, approved_by_admin_id,
      approved_at_epoch_ms, created_at_epoch_ms
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?)
  `).run(
    binding.id, binding.licence_id, binding.merchant_id, binding.store_id,
    binding.device_id, binding.installation_id,
    binding.public_key_fingerprint_sha256, binding.approved_by_admin_id,
    binding.approved_at_epoch_ms, binding.created_at_epoch_ms
  );
  return binding;
}

function revokeDevice(db, deviceId, now = 4_000) {
  db.prepare(`
    UPDATE ocde_devices
    SET status = 'REVOKED',
        revoked_by_admin_id = 'admin-platform-0001',
        revoked_at_epoch_ms = ?,
        revocation_reason_code = 'DEVICE_REPLACED',
        revocation_effective_at_epoch_ms = ?,
        updated_at_epoch_ms = ?
    WHERE id = ?
  `).run(now, now, now, deviceId);
}

function expectDomainError(fn, code) {
  assert.throws(fn, (error) =>
    error instanceof LicenceDomainError && error.code === code
  );
}

test("Licence ID is opaque, formally prefixed and UUIDv4-shaped", () => {
  const id = makeLicenceId();
  assert.equal(assertLicenceId(id), id);
  assert.throws(() => assertLicenceId("BTP-LIC-secret-token"));
  assert.throws(() => assertLicenceId("BTP-LIC-12345678-1234-1234-8234-123456789ABC"));
});

test("expiry and activation-deadline policies must be explicit, with no inferred duration", () => {
  assert.deepEqual(EXPIRY_POLICIES, ["FIXED_EXPIRY", "NO_EXPIRY"]);
  assert.deepEqual(ACTIVATION_DEADLINE_POLICIES, ["FIXED_DEADLINE", "NO_DEADLINE"]);
  assertLicenceTermPolicy({
    issued_at_epoch_ms: 1_000,
    expiry_policy: "FIXED_EXPIRY",
    expires_at_epoch_ms: 10_000,
    activation_deadline_policy: "FIXED_DEADLINE",
    activation_deadline_at_epoch_ms: 5_000
  });
  assertLicenceTermPolicy({
    issued_at_epoch_ms: 1_000,
    expiry_policy: "NO_EXPIRY",
    expires_at_epoch_ms: null,
    activation_deadline_policy: "NO_DEADLINE",
    activation_deadline_at_epoch_ms: null
  });
  expectDomainError(() => assertLicenceTermPolicy({
    issued_at_epoch_ms: 1_000,
    expires_at_epoch_ms: 10_000,
    activation_deadline_at_epoch_ms: null
  }), "LICENCE_EXPIRY_POLICY_REQUIRED");
  expectDomainError(() => assertLicenceTermPolicy({
    issued_at_epoch_ms: 1_000,
    expiry_policy: "FIXED_EXPIRY",
    expires_at_epoch_ms: 10_000,
    activation_deadline_policy: "FIXED_DEADLINE",
    activation_deadline_at_epoch_ms: 11_000
  }), "LICENCE_ACTIVATION_DEADLINE_AFTER_EXPIRY");
});

test("only the two exact read scopes are accepted; a grant may explicitly select a subset", () => {
  assert.deepEqual(LICENCE_SCOPES, ["READ_INVENTORY", "READ_TRANSACTIONS"]);
  const inventoryOnly = assertStoreGrantPolicy({
    allowed_scopes: ["READ_INVENTORY"],
    max_installations_per_store: 2,
    installation_counting_mode: "ACTIVE_BINDINGS"
  });
  assert.deepEqual(inventoryOnly.allowed_scopes, ["READ_INVENTORY"]);
  const both = assertStoreGrantPolicy({
    allowed_scopes: ["READ_TRANSACTIONS", "READ_INVENTORY"],
    max_installations_per_store: 2,
    installation_counting_mode: "LIFETIME_BINDINGS"
  });
  assert.deepEqual(both.allowed_scopes, ["READ_INVENTORY", "READ_TRANSACTIONS"]);
  expectDomainError(() => assertStoreGrantPolicy({
    allowed_scopes: ["READ_INVENTORY", "READ_CUSTOMERS"],
    max_installations_per_store: 2,
    installation_counting_mode: "ACTIVE_BINDINGS"
  }), "LICENCE_SCOPE_SET_INVALID");
  expectDomainError(() => assertStoreGrantPolicy({
    allowed_scopes: ["READ_INVENTORY", "READ_INVENTORY"],
    max_installations_per_store: 2,
    installation_counting_mode: "ACTIVE_BINDINGS"
  }), "LICENCE_SCOPE_SET_INVALID");
  expectDomainError(() => assertStoreGrantPolicy({
    allowed_scopes: [],
    max_installations_per_store: 2,
    installation_counting_mode: "ACTIVE_BINDINGS"
  }), "LICENCE_SCOPE_SET_INVALID");
});

test("installation allowance is explicit and never defaults to the technical roster ceiling", () => {
  const oneSlot = assertStoreGrantPolicy({
    allowed_scopes: ["READ_INVENTORY"],
    max_installations_per_store: 1,
    installation_counting_mode: "ACTIVE_BINDINGS"
  });
  assert.equal(oneSlot.max_installations_per_store, 1);
  assert.equal(MAX_TECHNICAL_TRUST_ROSTER_PER_STORE, 128);
  expectDomainError(() => assertStoreGrantPolicy({
    allowed_scopes: ["READ_INVENTORY"],
    max_installations_per_store: undefined,
    installation_counting_mode: "ACTIVE_BINDINGS"
  }), "LICENCE_INSTALLATION_LIMIT_INVALID");
  expectDomainError(() => assertStoreGrantPolicy({
    allowed_scopes: ["READ_INVENTORY"],
    max_installations_per_store: 129,
    installation_counting_mode: "ACTIVE_BINDINGS"
  }), "LICENCE_INSTALLATION_LIMIT_INVALID");
});

test("quota counting semantics are explicit and distinct for active versus lifetime bindings", () => {
  const roster = [{ status: "REVOKED" }, { status: "ACTIVE" }];
  const activeMode = assertInstallationCapacity({
    allowed_scopes: ["READ_INVENTORY"],
    max_installations_per_store: 2,
    installation_counting_mode: "ACTIVE_BINDINGS"
  }, roster);
  assert.equal(activeMode.used, 1);
  assert.equal(activeMode.remainingAfterAdmission, 0);

  const lifetimeMode = assertInstallationCapacity({
    allowed_scopes: ["READ_INVENTORY"],
    max_installations_per_store: 3,
    installation_counting_mode: "LIFETIME_BINDINGS"
  }, roster);
  assert.equal(lifetimeMode.used, 2);
  assert.equal(lifetimeMode.remainingAfterAdmission, 0);
  expectDomainError(() => assertInstallationCapacity({
    allowed_scopes: ["READ_INVENTORY"],
    max_installations_per_store: 2,
    installation_counting_mode: "LIFETIME_BINDINGS"
  }, roster), "LICENCE_INSTALLATION_LIMIT_REACHED");
});

test("effective status denies at the exact expiry/deadline boundary and applies no grace period", () => {
  const fixed = {
    status: "ACTIVE",
    issued_at_epoch_ms: 1_000,
    expiry_policy: "FIXED_EXPIRY",
    expires_at_epoch_ms: 10_000,
    activation_deadline_policy: "NO_DEADLINE",
    activation_deadline_at_epoch_ms: null
  };
  assert.equal(effectiveLicenceStatus(fixed, 9_999), "ACTIVE");
  assert.equal(effectiveLicenceStatus(fixed, 10_000), "EXPIRED");
  const pending = {
    ...fixed,
    status: "PENDING",
    expires_at_epoch_ms: 20_000,
    activation_deadline_policy: "FIXED_DEADLINE",
    activation_deadline_at_epoch_ms: 5_000
  };
  assert.equal(effectiveLicenceStatus(pending, 4_999), "PENDING");
  assert.equal(effectiveLicenceStatus(pending, 5_000), "EXPIRED");
  assert.equal(effectiveLicenceStatus({ ...fixed, expiry_policy: "NO_EXPIRY", expires_at_epoch_ms: null }, 50_000), "ACTIVE");
});

test("state machine does not assume renewal or reinstatement semantics", () => {
  assert.deepEqual(licenceStateMachine.PENDING, ["ACTIVE", "SUSPENDED", "REVOKED", "EXPIRED"]);
  assert.deepEqual(licenceStateMachine.ACTIVE, ["SUSPENDED", "REVOKED", "EXPIRED"]);
  assert.deepEqual(licenceStateMachine.SUSPENDED, ["REVOKED", "EXPIRED"]);
  assert.deepEqual(licenceStateMachine.REVOKED, []);
  assert.deepEqual(licenceStateMachine.EXPIRED, []);
});

function pendingDomainLicence() {
  return {
    id: makeLicenceId(),
    purchase_reference: "PURCHASE-REF-2026-0001",
    merchant_id: "merchant-0000001",
    expiry_policy: "FIXED_EXPIRY",
    expires_at_epoch_ms: 1_000_000,
    activation_deadline_policy: "FIXED_DEADLINE",
    activation_deadline_at_epoch_ms: 500_000,
    status: "PENDING",
    state_version: 1,
    issued_at_epoch_ms: 1_000
  };
}

function transitionInput(licence, action, overrides = {}) {
  return {
    licence,
    action,
    actorType: action === "EXPIRE" ? "SYSTEM" : "ADMIN",
    actorAdminRole: "PLATFORM_ADMIN",
    actorAdminId: "admin-platform-0001",
    expectedStateVersion: licence.state_version,
    nowEpochMs: 2_000,
    idempotencyKey: "idempotency-key-0000001",
    requestFingerprintSha256: "b".repeat(64),
    purchaseVerified: true,
    purchaseReference: licence.purchase_reference,
    ...overrides
  };
}

test("only Application Owner actor may activate after verified matching purchase proof", () => {
  const licence = pendingDomainLicence();
  const result = transitionLicence(transitionInput(licence, "ACTIVATE"));
  assert.equal(result.licence.status, "ACTIVE");
  assert.equal(result.licence.state_version, 2);
  expectDomainError(() => transitionLicence(transitionInput(licence, "ACTIVATE", {
    actorAdminRole: "OWNER"
  })), "LICENCE_ADMIN_ACTOR_REQUIRED");
  expectDomainError(() => transitionLicence(transitionInput(licence, "ACTIVATE", {
    purchaseVerified: false
  })), "LICENCE_PURCHASE_UNVERIFIED");
  expectDomainError(() => transitionLicence(transitionInput(licence, "ACTIVATE", {
    purchaseReference: "OTHER-REFERENCE"
  })), "LICENCE_PURCHASE_UNVERIFIED");
});

test("idempotency returns exact prior receipt and rejects a changed request fingerprint", () => {
  const licence = pendingDomainLicence();
  const existingAudit = {
    id: "audit-activation-0001",
    licence_id: licence.id,
    idempotency_key: "idempotency-key-0000001",
    request_fingerprint_sha256: "b".repeat(64),
    resulting_status: "ACTIVE",
    resulting_state_version: 2
  };
  const replay = transitionLicence(transitionInput(licence, "ACTIVATE", {
    existingAudit
  }));
  assert.equal(replay.replayed, true);
  assert.equal(replay.resultingStatus, "ACTIVE");
  expectDomainError(() => transitionLicence(transitionInput(licence, "ACTIVATE", {
    existingAudit,
    requestFingerprintSha256: "c".repeat(64)
  })), "LICENCE_IDEMPOTENCY_KEY_REUSED");
});

test("renewal, reinstatement and unknown lifecycle actions fail closed until policy is approved", () => {
  const licence = { ...pendingDomainLicence(), status: "SUSPENDED" };
  expectDomainError(() => transitionLicence(transitionInput(licence, "REINSTATE")), "LICENCE_ACTION_UNSUPPORTED");
  expectDomainError(() => transitionLicence(transitionInput(licence, "RENEW")), "LICENCE_ACTION_UNSUPPORTED");
});

test("D1 migration creates metadata-only licence tables and no POS data tables", () => {
  const db = makeDatabase();
  const newTables = db.prepare(`
    SELECT name FROM sqlite_master
    WHERE type = 'table' AND name LIKE 'ocde_licence%'
    ORDER BY name
  `).all().map((row) => row.name);
  assert.deepEqual(newTables, [
    "ocde_licence_audit_events",
    "ocde_licence_installations",
    "ocde_licence_store_grants",
    "ocde_licence_store_scopes",
    "ocde_licences"
  ]);
  const newTableSql = newTables.map((name) =>
    db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(name).sql
  ).join("\n").toLowerCase();
  assert.doesNotMatch(newTableSql, /\\b(?:products?|transactions?|inventory_snapshots?|stock_movements?|receipts?|customers?)\\b/i);
  db.close();
});

test("licence must begin PENDING and must be issued by active PLATFORM_ADMIN", () => {
  const db = makeDatabase();
  assert.throws(() => addLicence(db, { status: "ACTIVE" }), /OCDE_LICENCE_ISSUE_APPLICATION_OWNER_REQUIRED/);
  assert.throws(() => addLicence(db, {
    expiry_policy: "FIXED_EXPIRY",
    expires_at_epoch_ms: null
  }), /CHECK constraint failed/);
  const licence = addLicence(db);
  assert.equal(licence.status, "PENDING");
  db.close();
});

test("purchase reference is not unique and carries no authentication semantics", () => {
  const db = makeDatabase();
  const first = addLicence(db);
  const second = addLicence(db, {
    id: makeLicenceId("87654321-4321-4321-8321-ABCDEF123456")
  });
  assert.equal(first.purchase_reference, second.purchase_reference);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM ocde_licences WHERE purchase_reference = ?")
    .get(first.purchase_reference).count, 2);
  db.close();
});

test("store grant binds only explicitly named stores and cannot cross merchant boundaries", () => {
  const db = makeDatabase();
  const licence = addLicence(db);
  const grantA = addStoreGrant(db, licence, { store_id: "store-00000001" });
  const grantB = addStoreGrant(db, licence, {
    store_id: "store-00000002",
    allowed_scopes: ["READ_INVENTORY"]
  });
  assert.equal(grantA.store_id, "store-00000001");
  assert.equal(grantB.store_id, "store-00000002");
  assert.deepEqual(grantB.allowed_scopes, ["READ_INVENTORY"]);
  assert.throws(() => addStoreGrant(db, licence, {
    store_id: "store-outside-merchant",
    merchant_id: "merchant-other-0001"
  }), /FOREIGN KEY constraint failed/);
  db.close();
});

test("installation binding is denied until licence is ACTIVE and a read scope is explicit", () => {
  const db = makeDatabase();
  const licence = addLicence(db);
  addStoreGrant(db, licence, { allowed_scopes: ["READ_INVENTORY"] });
  const device = addDevice(db, 1);
  assert.throws(() => addBinding(db, licence, device, 1), /OCDE_LICENCE_NOT_ACTIVE/);
  const activeLicence = activateLicence(db, licence);
  const noScopeDevice = addDevice(db, 2, { store_id: "store-00000002" });
  // The database may hold a staged grant before scope rows are added, but it must
  // never create an installation binding while that grant has no permitted scope.
  db.prepare(`
    INSERT INTO ocde_licence_store_grants (
      licence_id, merchant_id, store_id, max_installations_per_store,
      installation_counting_mode, created_by_admin_id, created_at_epoch_ms
    ) VALUES (?, ?, 'store-00000002', 2, 'ACTIVE_BINDINGS', 'admin-platform-0001', 300)
  `).run(activeLicence.id, activeLicence.merchant_id);
  assert.throws(() => addBinding(db, activeLicence, noScopeDevice, 2), /OCDE_LICENCE_STORE_SCOPE_REQUIRED/);
  db.close();
});

test("installation binding checks approved device, exact store, installation ID and key fingerprint", () => {
  const db = makeDatabase();
  const licence = addLicence(db);
  addStoreGrant(db, licence);
  const activeLicence = activateLicence(db, licence);
  const device = addDevice(db, 3);
  const altered = { ...device, public_key_fingerprint_sha256: "f".repeat(64) };
  assert.throws(() => addBinding(db, activeLicence, altered, 3), /OCDE_LICENCE_INSTALLATION_DEVICE_MISMATCH/);
  const pendingDevice = addDevice(db, 4, { status: "PENDING_APPROVAL" });
  assert.throws(() => addBinding(db, activeLicence, pendingDevice, 4), /OCDE_LICENCE_INSTALLATION_DEVICE_MISMATCH/);
  const binding = addBinding(db, activeLicence, device, 5);
  assert.equal(binding.status, "ACTIVE");
  db.close();
});

test("ACTIVE_BINDINGS quota releases a revoked slot while preserving the binding record", () => {
  const db = makeDatabase();
  const licence = addLicence(db);
  addStoreGrant(db, licence, {
    max_installations_per_store: 1,
    installation_counting_mode: "ACTIVE_BINDINGS"
  });
  const activeLicence = activateLicence(db, licence);
  const firstDevice = addDevice(db, 5);
  addBinding(db, activeLicence, firstDevice, 5);
  const secondDevice = addDevice(db, 6);
  assert.throws(() => addBinding(db, activeLicence, secondDevice, 6), /OCDE_LICENCE_INSTALLATION_LIMIT_REACHED/);
  revokeDevice(db, firstDevice.id);
  assert.equal(db.prepare("SELECT status FROM ocde_licence_installations WHERE device_id = ?")
    .get(firstDevice.id).status, "REVOKED");
  addBinding(db, activeLicence, secondDevice, 7);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM ocde_licence_installations WHERE status = 'ACTIVE'")
    .get().count, 1);
  db.close();
});

test("LIFETIME_BINDINGS quota remains consumed after a device is revoked", () => {
  const db = makeDatabase();
  const licence = addLicence(db);
  addStoreGrant(db, licence, {
    max_installations_per_store: 1,
    installation_counting_mode: "LIFETIME_BINDINGS"
  });
  const activeLicence = activateLicence(db, licence);
  const firstDevice = addDevice(db, 7);
  addBinding(db, activeLicence, firstDevice, 7);
  revokeDevice(db, firstDevice.id);
  const secondDevice = addDevice(db, 8);
  assert.throws(() => addBinding(db, activeLicence, secondDevice, 8), /OCDE_LICENCE_INSTALLATION_LIMIT_REACHED/);
  db.close();
});

test("licence, store grants, scopes and installation identities cannot be rewritten", () => {
  const db = makeDatabase();
  const licence = addLicence(db);
  const grant = addStoreGrant(db, licence);
  const activeLicence = activateLicence(db, licence);
  const device = addDevice(db, 9);
  const binding = addBinding(db, activeLicence, device, 9);
  assert.throws(() => db.prepare("UPDATE ocde_licences SET merchant_id = 'merchant-other-0001' WHERE id = ?")
    .run(licence.id), /OCDE_LICENCE_(?:IDENTITY_IMMUTABLE|STATE_TRANSITION_INVALID)/);
  assert.throws(() => db.prepare("UPDATE ocde_licence_store_grants SET max_installations_per_store = 1 WHERE licence_id = ?")
    .run(licence.id), /OCDE_LICENCE_STORE_GRANT_IMMUTABLE/);
  assert.throws(() => db.prepare("DELETE FROM ocde_licence_store_scopes WHERE licence_id = ?")
    .run(licence.id), /OCDE_LICENCE_SCOPE_APPEND_ONLY/);
  assert.throws(() => db.prepare("UPDATE ocde_licence_installations SET installation_id = 'replacement' WHERE id = ?")
    .run(binding.id), /OCDE_LICENCE_INSTALLATION_BINDING_IMMUTABLE/);
  assert.equal(grant.store_id, binding.store_id);
  db.close();
});

test("audit rows are append-only and a licence state change requires a matching audit receipt", () => {
  const db = makeDatabase();
  const licence = addLicence(db);
  assert.throws(() => db.prepare(`
    UPDATE ocde_licences SET status = 'ACTIVE', state_version = 2 WHERE id = ?
  `).run(licence.id), /OCDE_LICENCE_STATE_TRANSITION_INVALID/);
  const activeLicence = activateLicence(db, licence);
  assert.equal(activeLicence.status, "ACTIVE");
  assert.throws(() => db.prepare("UPDATE ocde_licence_audit_events SET reason_code = 'ALTERED' WHERE licence_id = ?")
    .run(licence.id), /OCDE_LICENCE_AUDIT_APPEND_ONLY/);
  assert.throws(() => db.prepare("DELETE FROM ocde_licence_audit_events WHERE licence_id = ?")
    .run(licence.id), /OCDE_LICENCE_AUDIT_APPEND_ONLY/);
  db.close();
});

test("SQL audit rejects tenant OWNER as licence administrator", () => {
  const db = makeDatabase();
  db.prepare(`
    INSERT INTO ocde_admin_users
      (id, email, password_hash, password_salt, role, status, created_at_epoch_ms, updated_at_epoch_ms)
    VALUES ('tenant-owner-0001', 'tenant@example.test', 'hash', 'salt',
      'OWNER', 'ACTIVE', 100, 100)
  `).run();
  assert.throws(() => db.prepare(`
    INSERT INTO ocde_licences (
      id, purchase_reference, merchant_id, expiry_policy, expires_at_epoch_ms,
      activation_deadline_policy, activation_deadline_at_epoch_ms, status,
      state_version, issued_at_epoch_ms, created_by_admin_id, created_at_epoch_ms, updated_at_epoch_ms
    ) VALUES (?, 'REF', 'merchant-0000001', 'NO_EXPIRY', NULL,
      'NO_DEADLINE', NULL, 'PENDING', 1, 1000, 'tenant-owner-0001', 1000, 1000)
  `).run(makeLicenceId("AAAAAAAA-1111-4111-8111-111111111111")),
  /OCDE_LICENCE_ISSUE_APPLICATION_OWNER_REQUIRED/);
  db.close();
});

test("read authorization requires exact tenant role, one membership, scoped store grant and bound device", () => {
  const db = makeDatabase();
  const licenceRow = addLicence(db);
  addStoreGrant(db, licenceRow, { allowed_scopes: ["READ_INVENTORY"] });
  const licence = activateLicence(db, licenceRow);
  const device = addDevice(db, 10);
  const installationBinding = addBinding(db, licence, device, 10);
  const storeGrant = {
    licence_id: licence.id,
    merchant_id: licence.merchant_id,
    store_id: device.store_id,
    allowed_scopes: ["READ_INVENTORY"],
    max_installations_per_store: 2,
    installation_counting_mode: "ACTIVE_BINDINGS"
  };
  const base = {
    licence,
    storeGrant,
    installationBinding,
    device,
    accountRole: "OWNER",
    membershipRole: "MANAGER",
    membershipCount: 1,
    membershipMerchantId: "merchant-0000001",
    merchantId: "merchant-0000001",
    storeId: "store-00000001",
    scope: "READ_INVENTORY",
    nowEpochMs: 5_000
  };
  assert.equal(canReadThroughLicence(base), true);
  assert.equal(canReadThroughLicence({ ...base, scope: "READ_TRANSACTIONS" }), false);
  assert.equal(canReadThroughLicence({ ...base, scope: "OWNER_ADMIN" }), false);
  assert.equal(canReadThroughLicence({ ...base, membershipCount: 2 }), false);
  assert.equal(canReadThroughLicence({ ...base, membershipRole: "READ_ONLY_ADMIN" }), false);
  assert.equal(canReadThroughLicence({ ...base, accountRole: "PLATFORM_ADMIN" }), false);
  assert.equal(canReadThroughLicence({ ...base, storeId: "store-00000002" }), false);
  db.close();
});

test("more than one active licence covering a store is ambiguous and must fail closed", () => {
  const first = {
    id: makeLicenceId(),
    merchant_id: "merchant-0000001",
    status: "ACTIVE",
    issued_at_epoch_ms: 1_000,
    expiry_policy: "NO_EXPIRY",
    expires_at_epoch_ms: null,
    activation_deadline_policy: "NO_DEADLINE",
    activation_deadline_at_epoch_ms: null
  };
  const second = {
    ...first,
    id: makeLicenceId("87654321-4321-4321-8321-ABCDEF123456")
  };
  const storeGrants = [
    { licence_id: first.id, merchant_id: first.merchant_id, store_id: "store-00000001" },
    { licence_id: second.id, merchant_id: second.merchant_id, store_id: "store-00000001" }
  ];
  const resolved = resolveUniqueActiveLicenceForStore({
    licences: [first, second],
    storeGrants,
    merchantId: first.merchant_id,
    storeId: "store-00000001",
    nowEpochMs: 2_000
  });
  assert.equal(resolved.status, "AMBIGUOUS");
  assert.equal(resolved.licence, null);
});
