import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const migration = readFileSync(
  new URL("../migrations/0008_ocde_signed_revocation_statement.sql", import.meta.url),
  "utf8"
);

function openDatabase({ trustVersion = 0, includeLegacyRevoked = false } = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE ocde_stores (
      id TEXT NOT NULL PRIMARY KEY,
      merchant_id TEXT NOT NULL,
      authority_device_id TEXT,
      authority_epoch INTEGER NOT NULL DEFAULT 0,
      trust_version INTEGER NOT NULL DEFAULT 0,
      updated_at_epoch_ms INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE ocde_devices (
      id TEXT NOT NULL PRIMARY KEY,
      merchant_id TEXT NOT NULL,
      store_id TEXT NOT NULL,
      installation_id TEXT NOT NULL DEFAULT 'installation-default-01',
      status TEXT NOT NULL,
      device_role TEXT NOT NULL,
      authority_epoch INTEGER NOT NULL DEFAULT 0,
      suspended_at_epoch_ms INTEGER,
      credential_serial TEXT,
      credential_version INTEGER NOT NULL DEFAULT 0,
      public_key_fingerprint_sha256 TEXT NOT NULL,
      revoked_at_epoch_ms INTEGER,
      updated_at_epoch_ms INTEGER NOT NULL DEFAULT 1
    );
  `);
  db.prepare(`
    INSERT INTO ocde_stores
      (id, merchant_id, authority_device_id, authority_epoch, trust_version, updated_at_epoch_ms)
    VALUES ('store-000001', 'merchant-0001', 'authority-00001', 7, ?, 1)
  `).run(trustVersion);

  if (includeLegacyRevoked) {
    db.prepare(`
      INSERT INTO ocde_devices (
        id, merchant_id, store_id, status, device_role, authority_epoch,
        credential_serial, credential_version, public_key_fingerprint_sha256,
        revoked_at_epoch_ms, updated_at_epoch_ms
      ) VALUES (
        'legacy-revoked-01', 'merchant-0001', 'store-000001', 'REVOKED',
        'POS_REPLICA', 7, ?, 1, ?, 500, 500
      )
    `).run("a".repeat(32), "a".repeat(64));
  }
  db.exec(migration);
  return db;
}

function addApprovedDevice(db, id, overrides = {}) {
  db.prepare(`
    INSERT INTO ocde_devices (
      id, merchant_id, store_id, status, device_role, authority_epoch,
      suspended_at_epoch_ms, credential_serial, credential_version,
      public_key_fingerprint_sha256, updated_at_epoch_ms
    ) VALUES (?, 'merchant-0001', 'store-000001', ?, ?, 7, ?, ?, ?, ?, 1000)
  `).run(
    id,
    overrides.status ?? "APPROVED",
    overrides.role ?? "POS_REPLICA",
    overrides.suspendedAt ?? null,
    overrides.serial ?? "b".repeat(32),
    overrides.credentialVersion ?? 1,
    overrides.fingerprint ?? "c".repeat(64)
  );
}

function revoke(db, id, reason = "DEVICE_LOST", effectiveAt = 2000) {
  db.prepare(`
    UPDATE ocde_devices
    SET status = 'REVOKED',
        revocation_reason_code = ?,
        revocation_effective_at_epoch_ms = ?,
        revocation_version = NULL,
        revoked_at_epoch_ms = ?,
        updated_at_epoch_ms = ?
    WHERE id = ?
  `).run(reason, effectiveAt, effectiveAt, effectiveAt, id);
}

test("migration backfills legacy revocations without inventing a reason or emitting an unversioned snapshot", () => {
  const db = openDatabase({ trustVersion: 0, includeLegacyRevoked: true });
  try {
    const store = db.prepare("SELECT trust_version FROM ocde_stores WHERE id = ?")
      .get("store-000001");
    const device = db.prepare(`
      SELECT revocation_reason_code, revocation_version, revocation_effective_at_epoch_ms
      FROM ocde_devices WHERE id = ?
    `).get("legacy-revoked-01");
    assert.equal(store.trust_version, 1);
    assert.equal(device.revocation_reason_code, "LEGACY_REVOCATION_REASON_UNRECORDED");
    assert.equal(device.revocation_version, 1);
    assert.equal(device.revocation_effective_at_epoch_ms, 500);
  } finally {
    db.close();
  }
});

test("revocations atomically advance store trust version and receive unique monotonic versions", () => {
  const db = openDatabase({ trustVersion: 8 });
  try {
    addApprovedDevice(db, "device-revoke-01");
    addApprovedDevice(db, "device-revoke-02");
    revoke(db, "device-revoke-01", "DEVICE_LOST", 2000);
    revoke(db, "device-revoke-02", "SECURITY_COMPROMISE", 3000);

    const store = db.prepare("SELECT trust_version FROM ocde_stores WHERE id = ?")
      .get("store-000001");
    const versions = db.prepare(`
      SELECT revocation_version FROM ocde_devices
      WHERE id IN (?, ?) ORDER BY revocation_version
    `).all("device-revoke-01", "device-revoke-02");

    assert.equal(store.trust_version, 10);
    assert.deepEqual(versions.map(row => row.revocation_version), [9, 10]);
  } finally {
    db.close();
  }
});

test("trust version advances when suspension, role, credential, and Authority assignment change", () => {
  const db = openDatabase({ trustVersion: 3 });
  try {
    addApprovedDevice(db, "device-state-01");
    db.prepare("UPDATE ocde_devices SET suspended_at_epoch_ms = 2000 WHERE id = ?")
      .run("device-state-01");
    db.prepare("UPDATE ocde_devices SET device_role = 'INVENTORY_AUTHORITY' WHERE id = ?")
      .run("device-state-01");
    db.prepare("UPDATE ocde_devices SET credential_version = credential_version + 1 WHERE id = ?")
      .run("device-state-01");

    let version = db.prepare("SELECT trust_version FROM ocde_stores WHERE id = ?")
      .get("store-000001").trust_version;
    assert.equal(version, 6);

    db.prepare(`
      UPDATE ocde_stores
      SET authority_device_id = 'device-state-01', authority_epoch = authority_epoch + 1
      WHERE id = ?
    `).run("store-000001");
    version = db.prepare("SELECT trust_version FROM ocde_stores WHERE id = ?")
      .get("store-000001").trust_version;
    assert.equal(version, 7);
  } finally {
    db.close();
  }
});

test("revocation rejects missing, unbounded, or unbound metadata", () => {
  const db = openDatabase({ trustVersion: 1 });
  try {
    addApprovedDevice(db, "device-invalid-reason");
    assert.throws(() => db.prepare(`
      UPDATE ocde_devices SET status = 'REVOKED',
        revocation_reason_code = 'FREE_TEXT',
        revocation_effective_at_epoch_ms = 2000
      WHERE id = ?
    `).run("device-invalid-reason"), /OCDE_SIGNED_REVOCATION_METADATA_REQUIRED/);

    addApprovedDevice(db, "device-invalid-serial", { serial: "short" });
    assert.throws(() => db.prepare(`
      UPDATE ocde_devices SET status = 'REVOKED',
        revocation_reason_code = 'DEVICE_LOST',
        revocation_effective_at_epoch_ms = 2000
      WHERE id = ?
    `).run("device-invalid-serial"), /OCDE_SIGNED_REVOCATION_METADATA_REQUIRED/);

    addApprovedDevice(db, "device-invalid-key", { fingerprint: "bad" });
    assert.throws(() => db.prepare(`
      UPDATE ocde_devices SET status = 'REVOKED',
        revocation_reason_code = 'DEVICE_LOST',
        revocation_effective_at_epoch_ms = 2000
      WHERE id = ?
    `).run("device-invalid-key"), /OCDE_SIGNED_REVOCATION_METADATA_REQUIRED/);
  } finally {
    db.close();
  }
});

test("a revoked identity cannot be reactivated or have its signed reason/version/effective time changed", () => {
  const db = openDatabase({ trustVersion: 4 });
  try {
    addApprovedDevice(db, "device-immutable-01");
    revoke(db, "device-immutable-01", "OWNER_REVOKED_TERMINAL", 2000);
    assert.throws(
      () => db.prepare("UPDATE ocde_devices SET status = 'APPROVED' WHERE id = ?")
        .run("device-immutable-01"),
      /OCDE_DEVICE_REVOCATION_IS_IMMUTABLE/
    );
    assert.throws(
      () => db.prepare("UPDATE ocde_devices SET revocation_reason_code = 'DEVICE_LOST' WHERE id = ?")
        .run("device-immutable-01"),
      /OCDE_DEVICE_REVOCATION_IS_IMMUTABLE/
    );
    assert.throws(
      () => db.prepare("UPDATE ocde_devices SET revocation_effective_at_epoch_ms = 3000 WHERE id = ?")
        .run("device-immutable-01"),
      /OCDE_DEVICE_REVOCATION_IS_IMMUTABLE/
    );

    assert.throws(
      () => db.prepare("UPDATE ocde_devices SET credential_serial = ? WHERE id = ?")
        .run("c".repeat(32), "device-immutable-01"),
      /OCDE_DEVICE_REVOCATION_IS_IMMUTABLE/
    );
    assert.throws(
      () => db.prepare("UPDATE ocde_devices SET credential_version = credential_version + 1 WHERE id = ?")
        .run("device-immutable-01"),
      /OCDE_DEVICE_REVOCATION_IS_IMMUTABLE/
    );
    assert.throws(
      () => db.prepare("UPDATE ocde_devices SET public_key_fingerprint_sha256 = ? WHERE id = ?")
        .run("d".repeat(64), "device-immutable-01"),
      /OCDE_DEVICE_REVOCATION_IS_IMMUTABLE/
    );
    assert.throws(
      () => db.prepare("UPDATE ocde_devices SET installation_id = 'replacement-installation' WHERE id = ?")
        .run("device-immutable-01"),
      /OCDE_DEVICE_REVOCATION_IS_IMMUTABLE/
    );
    assert.throws(
      () => db.prepare("UPDATE ocde_devices SET authority_epoch = authority_epoch + 1 WHERE id = ?")
        .run("device-immutable-01"),
      /OCDE_DEVICE_REVOCATION_IS_IMMUTABLE/
    );
    assert.throws(
      () => db.prepare("UPDATE ocde_devices SET device_role = 'INVENTORY_AUTHORITY' WHERE id = ?")
        .run("device-immutable-01"),
      /OCDE_DEVICE_REVOCATION_IS_IMMUTABLE/
    );
    assert.throws(
      () => db.prepare("UPDATE ocde_devices SET merchant_id = 'merchant-0002' WHERE id = ?")
        .run("device-immutable-01"),
      /OCDE_DEVICE_REVOCATION_IS_IMMUTABLE/
    );
    assert.throws(
      () => db.prepare("UPDATE ocde_devices SET store_id = 'store-000002' WHERE id = ?")
        .run("device-immutable-01"),
      /OCDE_DEVICE_REVOCATION_IS_IMMUTABLE/
    );
    assert.throws(
      () => db.prepare("UPDATE ocde_devices SET revoked_at_epoch_ms = 3000 WHERE id = ?")
        .run("device-immutable-01"),
      /OCDE_DEVICE_REVOCATION_IS_IMMUTABLE/
    );
  } finally {
    db.close();
  }
});
