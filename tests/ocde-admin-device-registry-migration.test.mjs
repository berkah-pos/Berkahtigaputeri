import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

const migrationNames = [
  "0001_ocde_control_plane.sql",
  "0002_ocde_enrollment_security.sql",
  "0003_ocde_owner_enrollment.sql",
  "0004_ocde_atomic_authority_approval.sql",
  "0005_ocde_credential_lifecycle.sql",
  "0006_ocde_credential_idempotency_and_audit.sql",
  "0007_ocde_two_phase_device_key_rotation.sql",
  "0008_ocde_signed_revocation_statement.sql"
];

function migration(name) {
  return readFileSync(new URL(`../migrations/${name}`, import.meta.url), "utf8");
}

function makePre0009Database() {
  const db = new DatabaseSync(":memory:");
  for (const name of migrationNames) db.exec(migration(name));

  db.prepare(`
    INSERT INTO ocde_admin_users
      (id, email, password_hash, password_salt, role, status, created_at_epoch_ms, updated_at_epoch_ms)
    VALUES ('admin-00000001', 'owner@example.test', 'hash', 'salt', 'OWNER', 'ACTIVE', 100, 100)
  `).run();
  db.prepare(`
    INSERT INTO ocde_merchants
      (id, display_name, status, created_by_admin_id, created_at_epoch_ms, updated_at_epoch_ms)
    VALUES ('merchant-0000001', 'Merchant Test', 'ACTIVE', 'admin-00000001', 100, 100)
  `).run();
  db.prepare(`
    INSERT INTO ocde_stores
      (id, merchant_id, display_name, status, authority_device_id, authority_epoch,
       created_at_epoch_ms, updated_at_epoch_ms)
    VALUES ('store-00000001', 'merchant-0000001', 'Toko Test', 'ACTIVE', NULL, 0, 100, 100)
  `).run();
  return db;
}

function addDevice(db, {
  id,
  role = "POS_REPLICA",
  status = "APPROVED",
  authorityEpoch = 0,
  suspendedAt = null,
  credentialSerial = null
}) {
  db.prepare(`
    INSERT INTO ocde_devices (
      id, merchant_id, store_id, display_label, device_role, status,
      public_key_spki_b64, public_key_fingerprint_sha256, installation_id,
      protocol_version, authority_epoch, claimed_at_epoch_ms, approved_at_epoch_ms,
      credential_serial, credential_version, credential_jws, credential_expires_at_epoch_seconds,
      credential_challenge_id, suspended_at_epoch_ms, created_at_epoch_ms, updated_at_epoch_ms
    ) VALUES (
      ?, 'merchant-0000001', 'store-00000001', ?, ?, ?,
      'public-spki-placeholder', ?, ?, 1, ?, 100, 200,
      ?, 1, 'signed-credential-placeholder', 9999999999, 'challenge-00000001',
      ?, 100, 200
    )
  `).run(
    id,
    id,
    role,
    status,
    id.padEnd(64, "a").slice(0, 64),
    `installation-${id}`,
    authorityEpoch,
    credentialSerial,
    suspendedAt
  );
}

test("migration 0009 upgrades a representative schema produced by migrations 0001–0008", () => {
  const db = makePre0009Database();
  try {
    addDevice(db, { id: "device-00000001", status: "PENDING_APPROVAL" });
    db.exec(migration("0009_ocde_device_control_plane_checkin.sql"));

    const columns = db.prepare("PRAGMA table_info(ocde_devices)").all();
    assert.ok(columns.some((column) => column.name === "last_signed_status_checkin_at_epoch_ms"));
    const index = db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND name = ?"
    ).get("index_ocde_devices_store_last_signed_checkin");
    assert.equal(index.name, "index_ocde_devices_store_last_signed_checkin");

    const row = db.prepare(`
      SELECT id, merchant_id, store_id, status, last_signed_status_checkin_at_epoch_ms
      FROM ocde_devices WHERE id = ?
    `).get("device-00000001");
    assert.equal(row.merchant_id, "merchant-0000001");
    assert.equal(row.store_id, "store-00000001");
    assert.equal(row.status, "PENDING_APPROVAL");
    assert.equal(row.last_signed_status_checkin_at_epoch_ms, null);

    const updated = db.prepare(`
      UPDATE ocde_devices
      SET last_signed_status_checkin_at_epoch_ms = ?
      WHERE id = ? AND installation_id = ?
    `).run(2500, "device-00000001", "installation-device-00000001");
    assert.equal(updated.changes, 1);
    assert.equal(
      db.prepare("SELECT last_signed_status_checkin_at_epoch_ms FROM ocde_devices WHERE id = ?")
        .get("device-00000001").last_signed_status_checkin_at_epoch_ms,
      2500
    );
  } finally {
    db.close();
  }
});

test("migration 0010 applies a complete Authority handover and invalidates both role-bound credentials", () => {
  const db = makePre0009Database();
  try {
    db.prepare(`
      UPDATE ocde_stores
      SET authority_device_id = 'device-authority-01', authority_epoch = 1
      WHERE id = 'store-00000001'
    `).run();
    addDevice(db, {
      id: "device-authority-01",
      role: "INVENTORY_AUTHORITY",
      authorityEpoch: 1,
      credentialSerial: "a".repeat(32)
    });
    addDevice(db, {
      id: "device-replica-0001",
      role: "POS_REPLICA",
      authorityEpoch: 1,
      credentialSerial: "b".repeat(32)
    });
    db.exec(migration("0009_ocde_device_control_plane_checkin.sql"));
    db.exec(migration("0010_ocde_atomic_authority_handover.sql"));

    const result = db.prepare(`
      UPDATE ocde_stores
      SET authority_device_id = ?, authority_epoch = ?, updated_at_epoch_ms = ?
      WHERE id = ? AND merchant_id = ?
        AND authority_epoch = ? AND authority_device_id = ?
        AND EXISTS (
          SELECT 1 FROM ocde_devices current_authority
          WHERE current_authority.id = ocde_stores.authority_device_id
            AND current_authority.merchant_id = ocde_stores.merchant_id
            AND current_authority.store_id = ocde_stores.id
            AND current_authority.status = 'APPROVED'
            AND current_authority.device_role = 'INVENTORY_AUTHORITY'
        )
        AND EXISTS (
          SELECT 1 FROM ocde_devices candidate
          WHERE candidate.id = ? AND candidate.merchant_id = ocde_stores.merchant_id
            AND candidate.store_id = ocde_stores.id
            AND candidate.status = 'APPROVED'
            AND candidate.device_role = 'POS_REPLICA'
            AND candidate.suspended_at_epoch_ms IS NULL
            AND candidate.authority_epoch = ocde_stores.authority_epoch
        )
    `).run(
      "device-replica-0001", 2, 300, "store-00000001", "merchant-0000001",
      1, "device-authority-01", "device-replica-0001"
    );
    assert.equal(result.changes, 1);

    const store = db.prepare(
      "SELECT authority_device_id, authority_epoch FROM ocde_stores WHERE id = ?"
    ).get("store-00000001");
    assert.equal(store.authority_device_id, "device-replica-0001");
    assert.equal(store.authority_epoch, 2);

    const devices = db.prepare(`
      SELECT id, device_role, authority_epoch, credential_jws,
             credential_expires_at_epoch_seconds, credential_challenge_id
      FROM ocde_devices ORDER BY id
    `).all();
    assert.deepEqual(devices.map((row) => [row.id, row.device_role, row.authority_epoch]), [
      ["device-authority-01", "POS_REPLICA", 2],
      ["device-replica-0001", "INVENTORY_AUTHORITY", 2]
    ]);
    for (const row of devices) {
      assert.equal(row.credential_jws, null);
      assert.equal(row.credential_expires_at_epoch_seconds, null);
      assert.equal(row.credential_challenge_id, null);
    }

    // A replay carrying the prior pointer/epoch is a no-op and cannot reverse the handover.
    const replay = db.prepare(`
      UPDATE ocde_stores
      SET authority_device_id = ?, authority_epoch = ?, updated_at_epoch_ms = ?
      WHERE id = ? AND merchant_id = ?
        AND authority_epoch = ? AND authority_device_id = ?
    `).run(
      "device-authority-01", 2, 400, "store-00000001", "merchant-0000001",
      1, "device-authority-01"
    );
    assert.equal(replay.changes, 0);
    assert.equal(
      db.prepare("SELECT authority_device_id FROM ocde_stores WHERE id = ?")
        .get("store-00000001").authority_device_id,
      "device-replica-0001"
    );
  } finally {
    db.close();
  }
});

test("migration 0010 rejects suspended or stale-epoch replica targets without changing authority state", () => {
  const db = makePre0009Database();
  try {
    db.prepare(`
      UPDATE ocde_stores
      SET authority_device_id = 'device-authority-02', authority_epoch = 1
      WHERE id = 'store-00000001'
    `).run();
    addDevice(db, {
      id: "device-authority-02",
      role: "INVENTORY_AUTHORITY",
      authorityEpoch: 1
    });
    addDevice(db, {
      id: "device-suspended-01",
      role: "POS_REPLICA",
      authorityEpoch: 1,
      suspendedAt: 250
    });
    addDevice(db, {
      id: "device-stale-epoch-01",
      role: "POS_REPLICA",
      authorityEpoch: 0
    });
    db.exec(migration("0009_ocde_device_control_plane_checkin.sql"));
    db.exec(migration("0010_ocde_atomic_authority_handover.sql"));

    assert.throws(() => db.prepare(`
      UPDATE ocde_stores
      SET authority_device_id = 'device-suspended-01',
          authority_epoch = 2, updated_at_epoch_ms = 300
      WHERE id = 'store-00000001' AND authority_epoch = 1
        AND authority_device_id = 'device-authority-02'
    `).run(), /OCDE_AUTHORITY_HANDOVER_INVALID/);

    assert.throws(() => db.prepare(`
      UPDATE ocde_stores
      SET authority_device_id = 'device-stale-epoch-01',
          authority_epoch = 2, updated_at_epoch_ms = 301
      WHERE id = 'store-00000001' AND authority_epoch = 1
        AND authority_device_id = 'device-authority-02'
    `).run(), /OCDE_AUTHORITY_HANDOVER_INVALID/);

    const store = db.prepare(
      "SELECT authority_device_id, authority_epoch FROM ocde_stores WHERE id = ?"
    ).get("store-00000001");
    assert.equal(store.authority_device_id, "device-authority-02");
    assert.equal(store.authority_epoch, 1);
    assert.equal(
      db.prepare("SELECT device_role FROM ocde_devices WHERE id = ?")
        .get("device-authority-02").device_role,
      "INVENTORY_AUTHORITY"
    );
    assert.equal(
      db.prepare("SELECT device_role FROM ocde_devices WHERE id = ?")
        .get("device-suspended-01").device_role,
      "POS_REPLICA"
    );
    assert.equal(
      db.prepare("SELECT device_role FROM ocde_devices WHERE id = ?")
        .get("device-stale-epoch-01").device_role,
      "POS_REPLICA"
    );
  } finally {
    db.close();
  }
});

test("pending Authority approval cannot commit using a stale role after concurrent replica assignment", () => {
  const db = makePre0009Database();
  try {
    db.exec(migration("0009_ocde_device_control_plane_checkin.sql"));
    db.exec(migration("0010_ocde_atomic_authority_handover.sql"));
    addDevice(db, {
      id: "device-approval-race",
      role: "INVENTORY_AUTHORITY",
      status: "PENDING_APPROVAL"
    });

    // Simulate the other Owner request winning first: the pending Authority candidate
    // is reclassified as a replica before the approval UPDATE reaches SQLite.
    db.prepare(\`
      UPDATE ocde_devices
      SET device_role = 'POS_REPLICA', updated_at_epoch_ms = 250
      WHERE id = ? AND status = 'PENDING_APPROVAL'
    \`).run("device-approval-race");

    const staleApproval = db.prepare(\`
      UPDATE ocde_devices
      SET status = 'APPROVED', approved_at_epoch_ms = ?, approved_by_admin_id = ?,
          authority_epoch = (SELECT authority_epoch FROM ocde_stores WHERE id = ? AND merchant_id = ?),
          updated_at_epoch_ms = ?
      WHERE id = ? AND merchant_id = ? AND store_id = ?
        AND status = 'PENDING_APPROVAL' AND device_role = ?
        AND EXISTS (
          SELECT 1 FROM ocde_stores s
          WHERE s.id = ? AND s.merchant_id = ?
            AND (
              (? = 'INVENTORY_AUTHORITY' AND s.authority_device_id IS NULL)
              OR (
                ? = 'POS_REPLICA' AND EXISTS (
                  SELECT 1 FROM ocde_devices active_authority
                  WHERE active_authority.id = s.authority_device_id
                    AND active_authority.merchant_id = s.merchant_id
                    AND active_authority.store_id = s.id
                    AND active_authority.status = 'APPROVED'
                    AND active_authority.device_role = 'INVENTORY_AUTHORITY'
                    AND active_authority.suspended_at_epoch_ms IS NULL
                )
              )
            )
        )
    \`).run(
      300, "admin-00000001", "store-00000001", "merchant-0000001", 300,
      "device-approval-race", "merchant-0000001", "store-00000001",
      "INVENTORY_AUTHORITY", "store-00000001", "merchant-0000001",
      "INVENTORY_AUTHORITY", "INVENTORY_AUTHORITY"
    );
    assert.equal(staleApproval.changes, 0);

    const raced = db.prepare(
      "SELECT status, device_role FROM ocde_devices WHERE id = ?"
    ).get("device-approval-race");
    assert.equal(raced.status, "PENDING_APPROVAL");
    assert.equal(raced.device_role, "POS_REPLICA");
    assert.equal(
      db.prepare("SELECT authority_device_id FROM ocde_stores WHERE id = ?")
        .get("store-00000001").authority_device_id,
      null
    );

    // A fresh pending Authority candidate still approves normally and the existing
    // migration 0004 trigger atomically binds it as the store's single Authority.
    addDevice(db, {
      id: "device-approval-valid",
      role: "INVENTORY_AUTHORITY",
      status: "PENDING_APPROVAL"
    });
    const validApproval = db.prepare(\`
      UPDATE ocde_devices
      SET status = 'APPROVED', approved_at_epoch_ms = ?, approved_by_admin_id = ?,
          authority_epoch = (SELECT authority_epoch FROM ocde_stores WHERE id = ? AND merchant_id = ?),
          updated_at_epoch_ms = ?
      WHERE id = ? AND merchant_id = ? AND store_id = ?
        AND status = 'PENDING_APPROVAL' AND device_role = ?
        AND EXISTS (
          SELECT 1 FROM ocde_stores s
          WHERE s.id = ? AND s.merchant_id = ?
            AND s.authority_device_id IS NULL
        )
    \`).run(
      400, "admin-00000001", "store-00000001", "merchant-0000001", 400,
      "device-approval-valid", "merchant-0000001", "store-00000001",
      "INVENTORY_AUTHORITY", "store-00000001", "merchant-0000001"
    );
    assert.equal(validApproval.changes, 1);
    assert.equal(
      db.prepare("SELECT authority_device_id FROM ocde_stores WHERE id = ?")
        .get("store-00000001").authority_device_id,
      "device-approval-valid"
    );
  } finally {
    db.close();
  }
});
