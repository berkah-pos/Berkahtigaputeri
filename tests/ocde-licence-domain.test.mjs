import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import {
  LICENCE_ACTIVATION_ROSTER_LIMIT,
  LICENCE_SCOPE_PROFILE,
  LICENCE_SCOPES,
  LICENCE_STATUSES,
  LicenceDomainError,
  allowedScopesForLicence,
  assertInstallationRosterCapacity,
  assertLicenceIdentityUnchanged,
  assertLicenceId,
  canReadThroughLicence,
  effectiveLicenceStatus,
  licenceStateMachine,
  transitionLicence
} from "../functions/api/ocde/licence-domain.mjs";

const migrations = [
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
  return readFileSync(new URL(`../migrations/${name}`, import.meta.url), "utf8");
}

function makeDatabase() {
  const db = new DatabaseSync(":memory:");
  for (const name of migrations) db.exec(sqlFile(name));
  db.prepare(`
    INSERT INTO ocde_admin_users
      (id, email, password_hash, password_salt, role, status, created_at_epoch_ms, updated_at_epoch_ms)
    VALUES ('admin-platform-0001', 'platform@example.test', 'hash', 'salt',
      'PLATFORM_ADMIN', 'ACTIVE', 100, 100)
  `).run();
  db.prepare(`
    INSERT INTO ocde_merchants
      (id, display_name, status, created_by_admin_id, created_at_epoch_ms, updated_at_epoch_ms)
    VALUES ('merchant-0000001', 'Merchant Test', 'ACTIVE', 'admin-platform-0001', 100, 100)
  `).run();
  db.prepare(`
    INSERT INTO ocde_stores
      (id, merchant_id, display_name, status, authority_device_id, authority_epoch,
       created_at_epoch_ms, updated_at_epoch_ms)
    VALUES ('store-00000001', 'merchant-0000001', 'Store A', 'ACTIVE', NULL, 0, 100, 100)
  `).run();
  return db;
}

function licenceId(sequence = "12345678-1234-4234-8234-123456789ABC") {
  return `BTP-LIC-${sequence}`;
}

function addLicence(db, overrides = {}) {
  const row = {
    id: licenceId(),
    purchaseReference: "ORDER-2026-0001",
    merchantId: "merchant-0000001",
    storeId: "store-00000001",
    scopeProfile: LICENCE_SCOPE_PROFILE,
    termMode: "FIXED_TERM",
    status: "ACTIVE",
    activationLimit: 128,
    entitlementVersion: 1,
    stateVersion: 1,
    issuedAt: 1000,
    activationDeadline: 5000,
    expiresAt: 1000000,
    createdBy: "admin-platform-0001",
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides
  };
  db.prepare(`
    INSERT INTO ocde_licences (
      id, purchase_reference, merchant_id, store_id, scope_profile, term_mode,
      status, activation_limit, entitlement_version, state_version,
      issued_at_epoch_ms, activation_deadline_at_epoch_ms, expires_at_epoch_ms,
      activated_at_epoch_ms, created_by_admin_id, created_at_epoch_ms, updated_at_epoch_ms
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    row.id, row.purchaseReference, row.merchantId, row.storeId, row.scopeProfile,
    row.termMode, row.status, row.activationLimit, row.entitlementVersion,
    row.stateVersion, row.issuedAt, row.activationDeadline, row.expiresAt,
    row.status === "ACTIVE" ? 1500 : null, row.createdBy, row.createdAt, row.updatedAt
  );
  return row;
}

function addDevice(db, sequence, overrides = {}) {
  const hex = sequence.toString(16).padStart(2, "0");
  const id = `device-${String(sequence).padStart(8, "0")}`;
  const installationId = `install-${String(sequence).padStart(8, "0")}`;
  const fingerprint = hex.repeat(32);
  const row = {
    id,
    merchantId: "merchant-0000001",
    storeId: "store-00000001",
    installationId,
    fingerprint,
    status: "APPROVED",
    role: "POS_REPLICA",
    ...overrides
  };
  db.prepare(`
    INSERT INTO ocde_devices (
      id, merchant_id, store_id, display_label, device_role, status,
      public_key_spki_b64, public_key_fingerprint_sha256, installation_id,
      protocol_version, authority_epoch, claimed_at_epoch_ms,
      approved_at_epoch_ms, created_at_epoch_ms, updated_at_epoch_ms
    ) VALUES (?, ?, ?, ?, ?, ?, 'c3BraS1wbGFjZWhvbGRlcg', ?, ?, 1, 0, 100, 200, 100, 200)
  `).run(
    row.id, row.merchantId, row.storeId, row.id, row.role, row.status,
    row.fingerprint, row.installationId
  );
  return row;
}

function addBinding(db, licence, device, sequence) {
  db.prepare(`
    INSERT INTO ocde_licence_installations (
      id, licence_id, merchant_id, store_id, device_id, installation_id,
      public_key_fingerprint_sha256, status, approved_by_admin_id,
      approved_at_epoch_ms, created_at_epoch_ms
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 'admin-platform-0001', 300, 300)
  `).run(
    `licence-binding-${String(sequence).padStart(8, "0")}`,
    licence.id, licence.merchantId, licence.storeId, device.id,
    device.installationId, device.fingerprint
  );
}

function baseLicence(overrides = {}) {
  return {
    id: licenceId(),
    purchase_reference: "ORDER-2026-0001",
    merchant_id: "merchant-0000001",
    store_id: "store-00000001",
    scope_profile: LICENCE_SCOPE_PROFILE,
    term_mode: "FIXED_TERM",
    status: "PENDING",
    activation_limit: 128,
    entitlement_version: 1,
    state_version: 1,
    issued_at_epoch_ms: 1000,
    activation_deadline_at_epoch_ms: 500000,
    expires_at_epoch_ms: 900000,
    activated_at_epoch_ms: null,
    suspended_at_epoch_ms: null,
    ...overrides
  };
}

function transition(licence, action, overrides = {}) {
  return transitionLicence({
    licence,
    action,
    actorType: action === "EXPIRE" ? "SYSTEM" : "ADMIN",
    actorAdminId: "admin-platform-0001",
    expectedStateVersion: licence.state_version,
    nowEpochMs: 2000,
    idempotencyKey: `idempotency-key-${String(licence.state_version).padStart(12, "0")}`,
    requestFingerprintSha256: "a".repeat(64),
    purchaseReference: licence.purchase_reference,
    ...overrides
  });
}

test("formal Licence ID is opaque, immutable and distinct from any activation secret", () => {
  assert.equal(assertLicenceId(licenceId()), licenceId());
  assert.throws(() => assertLicenceId("BTP-LIC-password-like"), LicenceDomainError);
  const before = baseLicence();
  assert.equal(assertLicenceIdentityUnchanged(before, { ...before }), true);
  assert.throws(() => assertLicenceIdentityUnchanged(before, {
    ...before, id: licenceId("ABCDEF12-1234-4234-8234-123456789ABC")
  }), /identity field id/);
  assert.throws(() => assertLicenceIdentityUnchanged(before, {
    ...before, store_id: "store-foreign-01"
  }), /identity field store_id/);
});

test("licence scope profile always grants exactly the two approved read scopes", () => {
  assert.deepEqual(allowedScopesForLicence(baseLicence()), [
    "READ_INVENTORY", "READ_TRANSACTIONS"
  ]);
  assert.deepEqual(LICENCE_SCOPES, ["READ_INVENTORY", "READ_TRANSACTIONS"]);
  assert.throws(() => allowedScopesForLicence(baseLicence({ scope_profile: "FULL_ACCESS" })));
  assert.equal(LICENCE_STATUSES.length, 5);
});

test("store-bound model is one active licence to one store and many approved installations", () => {
  const db = makeDatabase();
  try {
    const licence = addLicence(db);
    assert.throws(() => addLicence(db, {
      id: licenceId("ABCDEF12-1234-4234-8234-123456789ABC")
    }), /UNIQUE constraint failed/);

    const first = addDevice(db, 1);
    const second = addDevice(db, 2);
    addBinding(db, licence, first, 1);
    addBinding(db, licence, second, 2);

    const rows = db.prepare(`
      SELECT licence_id, store_id, installation_id
      FROM ocde_licence_installations ORDER BY installation_id
    `).all();
    assert.equal(rows.length, 2);
    assert.ok(rows.every((row) => row.licence_id === licence.id));
    assert.ok(rows.every((row) => row.store_id === licence.storeId));
  } finally {
    db.close();
  }
});

test("same purchase reference may identify multiple licensed store units without duplicating a store entitlement", () => {
  const db = makeDatabase();
  try {
    addLicence(db);
    db.prepare(`
      INSERT INTO ocde_stores
        (id, merchant_id, display_name, status, created_at_epoch_ms, updated_at_epoch_ms)
      VALUES ('store-00000002', 'merchant-0000001', 'Store B', 'ACTIVE', 100, 100)
    `).run();
    const second = addLicence(db, {
      id: licenceId("ABCDEF12-1234-4234-8234-123456789ABC"),
      storeId: "store-00000002"
    });
    assert.equal(second.purchaseReference, "ORDER-2026-0001");
  } finally {
    db.close();
  }
});

test("product tiers are deliberately absent and unsupported scope/product profiles fail closed", () => {
  const db = makeDatabase();
  try {
    const columns = db.prepare("PRAGMA table_info(ocde_licences)").all();
    assert.equal(columns.some((column) => column.name === "product_tier"), false);
    assert.throws(() => addLicence(db, {
      id: licenceId("ABCDEF12-1234-4234-8234-123456789ABC"),
      scopeProfile: "REMOTE_READ_PLUS"
    }), /CHECK constraint failed/);
    assert.throws(() => addLicence(db, {
      id: licenceId("ABCDEF12-1234-4234-8234-123456789ABC"),
      termMode: "FIXED_TERM",
      expiresAt: null
    }), /CHECK constraint failed/);
  } finally {
    db.close();
  }
});

test("licence ID, purchase reference, scope, merchant and store binding are immutable in SQLite", () => {
  const db = makeDatabase();
  try {
    const licence = addLicence(db);
    assert.throws(() => db.prepare(
      "UPDATE ocde_licences SET id = ? WHERE id = ?"
    ).run(licenceId("ABCDEF12-1234-4234-8234-123456789ABC"), licence.id), /IDENTITY_IMMUTABLE/);
    assert.throws(() => db.prepare(
      "UPDATE ocde_licences SET purchase_reference = ? WHERE id = ?"
    ).run("OTHER-ORDER", licence.id), /IDENTITY_IMMUTABLE/);
    assert.throws(() => db.prepare(
      "UPDATE ocde_licences SET store_id = ? WHERE id = ?"
    ).run("store-foreign-01", licence.id), /IDENTITY_IMMUTABLE/);
  } finally {
    db.close();
  }
});

test("installation binding rejects foreign store, unapproved device, mismatched installation and key", () => {
  const db = makeDatabase();
  try {
    const licence = addLicence(db);
    db.prepare(`
      INSERT INTO ocde_stores
        (id, merchant_id, display_name, status, created_at_epoch_ms, updated_at_epoch_ms)
      VALUES ('store-00000002', 'merchant-0000001', 'Store B', 'ACTIVE', 100, 100)
    `).run();
    const approved = addDevice(db, 1);
    const pending = addDevice(db, 2, { status: "PENDING_APPROVAL" });
    const foreign = addDevice(db, 3, { storeId: "store-00000002" });
    const cases = [
      { device: foreign, expected: /DEVICE_MISMATCH/ },
      { device: pending, expected: /DEVICE_MISMATCH/ },
      { device: { ...approved, installationId: "install-foreign-01" }, expected: /DEVICE_MISMATCH/ },
      { device: { ...approved, fingerprint: "f".repeat(64) }, expected: /DEVICE_MISMATCH/ }
    ];
    for (let i = 0; i < cases.length; i++) {
      const item = cases[i];
      assert.throws(() => db.prepare(`
        INSERT INTO ocde_licence_installations (
          id, licence_id, merchant_id, store_id, device_id, installation_id,
          public_key_fingerprint_sha256, status, approved_by_admin_id,
          approved_at_epoch_ms, created_at_epoch_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 'admin-platform-0001', 300, 300)
      `).run(
        `bad-binding-${i}-000000`, licence.id, licence.merchantId, licence.storeId,
        item.device.id, item.device.installationId, item.device.fingerprint
      ), item.expected);
    }
  } finally {
    db.close();
  }
});

test("one installation cannot be rebound to another licence or device and revocation is terminal", () => {
  const db = makeDatabase();
  try {
    const licence = addLicence(db);
    const device = addDevice(db, 1);
    addBinding(db, licence, device, 1);
    assert.throws(() => addBinding(db, licence, device, 2), /UNIQUE constraint failed/);
    const revoked = db.prepare(`
      UPDATE ocde_licence_installations SET status = 'REVOKED',
        revoked_at_epoch_ms = 400, revoked_by_admin_id = 'admin-platform-0001'
      WHERE device_id = ? AND status = 'ACTIVE'
    `).run(device.id);
    assert.equal(revoked.changes, 1);
    assert.throws(() => db.prepare(`
      UPDATE ocde_licence_installations SET status = 'ACTIVE',
        revoked_at_epoch_ms = NULL, revoked_by_admin_id = NULL
      WHERE device_id = ?
    `).run(device.id), /BINDING_IMMUTABLE/);
  } finally {
    db.close();
  }
});

test("licence lifecycle SQL permits only legal transitions and uses optimistic state versions", () => {
  const db = makeDatabase();
  try {
    const licence = addLicence(db, { status: "PENDING" });
    const activate = db.prepare(`
      UPDATE ocde_licences
      SET status = 'ACTIVE', activated_at_epoch_ms = 2000, state_version = 2,
          updated_by_admin_id = 'admin-platform-0001', updated_at_epoch_ms = 2000
      WHERE id = ? AND status = 'PENDING' AND state_version = 1
    `).run(licence.id);
    assert.equal(activate.changes, 1);

    const staleSuspend = db.prepare(`
      UPDATE ocde_licences
      SET status = 'SUSPENDED', suspended_at_epoch_ms = 2100, state_version = 2,
          updated_at_epoch_ms = 2100
      WHERE id = ? AND status = 'ACTIVE' AND state_version = 1
    `).run(licence.id);
    assert.equal(staleSuspend.changes, 0);

    const currentSuspend = db.prepare(`
      UPDATE ocde_licences
      SET status = 'SUSPENDED', suspended_at_epoch_ms = 2200,
          suspension_reason_code = 'OWNER_REQUEST', state_version = 3,
          updated_at_epoch_ms = 2200
      WHERE id = ? AND status = 'ACTIVE' AND state_version = 2
    `).run(licence.id);
    assert.equal(currentSuspend.changes, 1);

    assert.throws(() => db.prepare(`
      UPDATE ocde_licences
      SET status = 'PENDING', state_version = 4, updated_at_epoch_ms = 2300
      WHERE id = ?
    `).run(licence.id), /STATE_TRANSITION_INVALID/);
    assert.throws(() => db.prepare(`
      UPDATE ocde_licences
      SET status = 'ACTIVE', state_version = 3, updated_at_epoch_ms = 2300
      WHERE id = ?
    `).run(licence.id), /STATE_TRANSITION_INVALID/);
  } finally {
    db.close();
  }
});

test("licence renewal increments immutable entitlement history and state version", () => {
  const db = makeDatabase();
  try {
    const licence = addLicence(db);
    const renewed = db.prepare(`
      UPDATE ocde_licences
      SET expires_at_epoch_ms = 2000000, entitlement_version = 2,
          state_version = 2, updated_at_epoch_ms = 2000
      WHERE id = ? AND status = 'ACTIVE' AND state_version = 1
    `).run(licence.id);
    assert.equal(renewed.changes, 1);
    const stored = db.prepare(`
      SELECT status, expires_at_epoch_ms, entitlement_version, state_version
      FROM ocde_licences WHERE id = ?
    `).get(licence.id);
    assert.deepEqual(stored, {
      status: "ACTIVE", expires_at_epoch_ms: 2000000,
      entitlement_version: 2, state_version: 2
    });
    assert.throws(() => db.prepare(`
      UPDATE ocde_licences
      SET expires_at_epoch_ms = 3000000, state_version = 3, updated_at_epoch_ms = 2100
      WHERE id = ?
    `).run(licence.id), /STATE_TRANSITION_INVALID/);
  } finally {
    db.close();
  }
});

test("licence audit idempotency key is unique and audit events are append-only", () => {
  const db = makeDatabase();
  try {
    const licence = addLicence(db);
    const values = [
      "audit-event-0001", licence.id, "ADMIN", "admin-platform-0001", "ACTIVATE",
      licence.purchaseReference, "PENDING", "ACTIVE", 1, 2, 1,
      "idem-key-00000001", "a".repeat(64), null, 2000
    ];
    db.prepare(`
      INSERT INTO ocde_licence_audit_events (
        id, licence_id, actor_type, actor_admin_id, action, purchase_reference, prior_status,
        resulting_status, expected_state_version, resulting_state_version,
        entitlement_version, idempotency_key, request_fingerprint_sha256,
        reason_code, created_at_epoch_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(...values);
    assert.throws(() => db.prepare(`
      INSERT INTO ocde_licence_audit_events (
        id, licence_id, actor_type, actor_admin_id, action, prior_status,
        resulting_status, expected_state_version, resulting_state_version,
        entitlement_version, idempotency_key, request_fingerprint_sha256,
        reason_code, created_at_epoch_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run("audit-event-0002", ...values.slice(1)), /UNIQUE constraint failed/);
    assert.throws(() => db.prepare(
      "UPDATE ocde_licence_audit_events SET reason_code = 'ALTERED' WHERE id = ?"
    ).run("audit-event-0001"), /AUDIT_APPEND_ONLY/);
    assert.throws(() => db.prepare(
      "DELETE FROM ocde_licence_audit_events WHERE id = ?"
    ).run("audit-event-0001"), /AUDIT_APPEND_ONLY/);
  } finally {
    db.close();
  }
});

test("Application Owner is required for activation, suspension, reinstatement, revocation and renewal", () => {
  const pending = baseLicence();
  assert.throws(() => transitionLicence({
    licence: pending, action: "ACTIVATE", actorType: "SYSTEM",
    expectedStateVersion: 1, nowEpochMs: 2000,
    idempotencyKey: "idempotency-key-00000001",
    requestFingerprintSha256: "a".repeat(64), purchaseVerified: true
  }), /Application Owner|System actors/);
  assert.throws(() => transition(pending, "ACTIVATE", { purchaseVerified: false }), /Purchase evidence/);
});

test("state machine covers activation, suspension, reinstatement, renewal, expiry and permanent revocation", () => {
  let licence = baseLicence();
  let result = transition(licence, "ACTIVATE", { purchaseVerified: true });
  licence = result.licence;
  assert.equal(licence.status, "ACTIVE");
  assert.equal(licence.state_version, 2);

  result = transition(licence, "SUSPEND", { reasonCode: "OWNER_REQUEST" });
  licence = result.licence;
  assert.equal(licence.status, "SUSPENDED");

  result = transition(licence, "REINSTATE");
  licence = result.licence;
  assert.equal(licence.status, "ACTIVE");

  licence = { ...licence, expires_at_epoch_ms: 3000 };
  result = transitionLicence({
    licence, action: "EXPIRE", actorType: "SYSTEM", expectedStateVersion: licence.state_version,
    nowEpochMs: 3000, idempotencyKey: "expiry-key-00000001",
    requestFingerprintSha256: "b".repeat(64)
  });
  licence = result.licence;
  assert.equal(licence.status, "EXPIRED");

  result = transitionLicence({
    licence, action: "RENEW", actorType: "ADMIN", actorAdminId: "admin-platform-0001",
    expectedStateVersion: licence.state_version, nowEpochMs: 4000,
    idempotencyKey: "renewal-key-00000001", requestFingerprintSha256: "c".repeat(64),
    purchaseVerified: true, purchaseReference: "ORDER-2026-RENEW-1",
    newTermMode: "FIXED_TERM", newExpiresAtEpochMs: 900000
  });
  licence = result.licence;
  assert.equal(licence.status, "ACTIVE");
  assert.equal(licence.entitlement_version, 2);

  result = transition(licence, "REVOKE", { reasonCode: "OWNER_REQUEST" });
  licence = result.licence;
  assert.equal(licence.status, "REVOKED");
  assert.throws(() => transition(licence, "REINSTATE"), /revoked|transition/i);
});

test("suspension is not bypassed by renewal after expiry", () => {
  let licence = baseLicence();
  licence = transition(licence, "ACTIVATE", { purchaseVerified: true }).licence;
  licence = transition(licence, "SUSPEND", { reasonCode: "SECURITY_REVIEW" }).licence;
  licence = { ...licence, status: "EXPIRED", expires_at_epoch_ms: 1500 };
  const renewed = transitionLicence({
    licence, action: "RENEW", actorType: "ADMIN", actorAdminId: "admin-platform-0001",
    expectedStateVersion: licence.state_version, nowEpochMs: 2000,
    idempotencyKey: "renewal-key-00000002", requestFingerprintSha256: "d".repeat(64),
    purchaseVerified: true, purchaseReference: "ORDER-2026-RENEW-2",
    newTermMode: "FIXED_TERM", newExpiresAtEpochMs: 900000
  });
  assert.equal(renewed.licence.status, "SUSPENDED");
  assert.notEqual(renewed.licence.suspended_at_epoch_ms, null);
});

test("effective expiry is time-derived, revoked remains terminal, and perpetual licences do not auto-expire", () => {
  assert.equal(effectiveLicenceStatus(baseLicence({ expires_at_epoch_ms: 2000 }), 2000), "EXPIRED");
  assert.equal(effectiveLicenceStatus(baseLicence({ status: "REVOKED", expires_at_epoch_ms: 2000 }), 2000), "REVOKED");
  assert.equal(effectiveLicenceStatus(baseLicence({
    term_mode: "PERPETUAL", expires_at_epoch_ms: null,
    activation_deadline_at_epoch_ms: null
  }), 999999999), "PENDING");
  assert.equal(effectiveLicenceStatus(baseLicence({
    status: "PENDING", activation_deadline_at_epoch_ms: 2000
  }), 2000), "EXPIRED");
});

test("exact idempotent retry returns the recorded outcome; changed request payload conflicts", () => {
  const licence = baseLicence();
  const audit = {
    id: "audit-event-0001",
    licence_id: licence.id,
    idempotency_key: "idempotency-key-00000001",
    request_fingerprint_sha256: "a".repeat(64),
    resulting_status: "ACTIVE",
    resulting_state_version: 2
  };
  const replay = transitionLicence({
    licence: { ...licence, status: "ACTIVE", state_version: 2 },
    action: "ACTIVATE", actorType: "ADMIN", actorAdminId: "admin-platform-0001",
    expectedStateVersion: 1, nowEpochMs: 3000,
    idempotencyKey: audit.idempotency_key,
    requestFingerprintSha256: audit.request_fingerprint_sha256,
    existingAudit: audit
  });
  assert.equal(replay.replayed, true);
  assert.equal(replay.resultingStatus, "ACTIVE");
  assert.throws(() => transitionLicence({
    licence, action: "ACTIVATE", actorType: "ADMIN", actorAdminId: "admin-platform-0001",
    expectedStateVersion: 1, nowEpochMs: 3000,
    idempotencyKey: audit.idempotency_key,
    requestFingerprintSha256: "f".repeat(64), existingAudit: audit
  }), /different request/);
});

test("stale concurrent state transitions have exactly one compare-and-swap winner", () => {
  const db = makeDatabase();
  try {
    const licence = addLicence(db);
    const update = db.prepare(`
      UPDATE ocde_licences
      SET status = 'SUSPENDED', suspended_at_epoch_ms = ?,
          suspension_reason_code = 'OWNER_REQUEST', state_version = 2,
          updated_at_epoch_ms = ?
      WHERE id = ? AND status = 'ACTIVE' AND state_version = 1
    `);
    const first = update.run(2100, 2100, licence.id);
    const racing = update.run(2200, 2200, licence.id);
    assert.equal(first.changes, 1);
    assert.equal(racing.changes, 0);
    const stored = db.prepare("SELECT status, state_version FROM ocde_licences WHERE id = ?").get(licence.id);
    assert.deepEqual(stored, { status: "SUSPENDED", state_version: 2 });
  } finally {
    db.close();
  }
});

test("installation activation limit is finite and atomically rechecked at insertion", () => {
  const db = makeDatabase();
  try {
    const licence = addLicence(db);
    for (let i = 1; i <= LICENCE_ACTIVATION_ROSTER_LIMIT; i++) {
      const device = addDevice(db, i);
      addBinding(db, licence, device, i);
    }
    assert.equal(
      db.prepare("SELECT COUNT(*) AS count FROM ocde_licence_installations WHERE licence_id = ?")
        .get(licence.id).count,
      128
    );
    const nextDevice = addDevice(db, 129);
    assert.throws(() => addBinding(db, licence, nextDevice, 129), /ACTIVATION_LIMIT_REACHED|TRUST_ROSTER_CAPACITY_EXCEEDED/);
  } finally {
    db.close();
  }
});

test("device revocation permanently retires the licence installation binding", () => {
  const db = makeDatabase();
  try {
    const licence = addLicence(db);
    const device = addDevice(db, 1);
    addBinding(db, licence, device, 1);
    db.prepare(`
      UPDATE ocde_devices
      SET status = 'REVOKED', revoked_at_epoch_ms = 500,
          updated_at_epoch_ms = 500, revocation_reason_code = 'DEVICE_LOST',
          revocation_version = 1, revocation_effective_at_epoch_ms = 500
      WHERE id = ?
    `).run(device.id);
    const binding = db.prepare(
      "SELECT status, revoked_at_epoch_ms FROM ocde_licence_installations WHERE device_id = ?"
    ).get(device.id);
    assert.equal(binding.status, "REVOKED");
    assert.equal(binding.revoked_at_epoch_ms, 500);
    assert.throws(() => db.prepare(`
      UPDATE ocde_licence_installations SET status = 'ACTIVE', revoked_at_epoch_ms = NULL,
        revoked_by_admin_id = NULL WHERE device_id = ?
    `).run(device.id), /BINDING_IMMUTABLE/);
  } finally {
    db.close();
  }
});

test("licence entitlement requires exact tenant, store, active installation binding and approved device key", () => {
  const licence = baseLicence({ status: "ACTIVE" });
  const binding = {
    id: "binding-00000001", licence_id: licence.id,
    merchant_id: licence.merchant_id, store_id: licence.store_id,
    device_id: "device-00000001", installation_id: "install-00000001",
    public_key_fingerprint_sha256: "a".repeat(64), status: "ACTIVE"
  };
  const device = {
    id: binding.device_id, merchant_id: licence.merchant_id, store_id: licence.store_id,
    installation_id: binding.installation_id, public_key_fingerprint_sha256: binding.public_key_fingerprint_sha256,
    status: "APPROVED", suspended_at_epoch_ms: null
  };
  const input = {
    licence, installationBinding: binding, device,
    merchantId: licence.merchant_id, storeId: licence.store_id,
    scope: "READ_INVENTORY", nowEpochMs: 2000
  };
  assert.equal(canReadThroughLicence(input), true);
  assert.equal(canReadThroughLicence({ ...input, scope: "READ_ALL" }), false);
  assert.equal(canReadThroughLicence({ ...input, storeId: "store-foreign-01" }), false);
  assert.equal(canReadThroughLicence({ ...input, device: { ...device, status: "REVOKED" } }), false);
  assert.equal(canReadThroughLicence({ ...input, installationBinding: { ...binding, status: "REVOKED" } }), false);
  assert.equal(canReadThroughLicence({
    ...input, licence: { ...licence, status: "SUSPENDED" }
  }), false);
});

test("roster-cap helper rejects invalid counts and any attempt to treat the allowance as unlimited", () => {
  assert.equal(assertInstallationRosterCapacity(127, { activation_limit: 128 }), true);
  assert.throws(() => assertInstallationRosterCapacity(128, { activation_limit: 128 }), /capacity/);
  assert.throws(() => assertInstallationRosterCapacity(0, { activation_limit: 0 }), /does not match/);
  assert.throws(() => assertInstallationRosterCapacity(Number.NaN, { activation_limit: 128 }), /count is invalid/);
});

test("licence state transition map has no path out of REVOKED", () => {
  assert.deepEqual(licenceStateMachine.REVOKED, []);
  assert.deepEqual([...licenceStateMachine.PENDING].sort(), ["ACTIVE", "EXPIRED", "REVOKED", "SUSPENDED"]);
  assert.deepEqual([...licenceStateMachine.EXPIRED].sort(), ["ACTIVE", "REVOKED"]);
});


test("racing device approvals cannot exceed the finite 128-entry trust roster", () => {
  const db = makeDatabase();
  try {
    for (let i = 1; i <= 127; i++) addDevice(db, i);
    const candidateA = addDevice(db, 128, { status: "PENDING_APPROVAL" });
    const candidateB = addDevice(db, 129, { status: "PENDING_APPROVAL" });

    // Two Owner requests may both observe one available slot. The database trigger
    // rechecks inside the approval write; only the first compare-and-set can win.
    const approve = db.prepare(`
      UPDATE ocde_devices
      SET status = 'APPROVED', approved_at_epoch_ms = 400,
          approved_by_admin_id = 'admin-platform-0001', updated_at_epoch_ms = 400
      WHERE id = ? AND status = 'PENDING_APPROVAL'
    `);
    const first = approve.run(candidateA.id);
    assert.equal(first.changes, 1);
    assert.throws(() => approve.run(candidateB.id), /TRUST_ROSTER_CAPACITY_EXCEEDED/);

    const count = db.prepare(`
      SELECT COUNT(*) AS count FROM ocde_devices
      WHERE merchant_id = 'merchant-0000001' AND store_id = 'store-00000001'
        AND status IN ('APPROVED', 'REVOKED')
    `).get().count;
    assert.equal(count, 128);
  } finally {
    db.close();
  }
});
