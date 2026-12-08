import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  LICENCE_SCOPES,
  canReadWithLicence,
  createLicenceId,
  isLicenceId
} from "../functions/api/ocde/licence.mjs";

function hashLicenceId(value) {
  return createHash("sha256").update(value, "utf8").digest("base64url");
}

function createDatabase() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(readFileSync(new URL("../migrations/0001_ocde_control_plane.sql", import.meta.url), "utf8"));
  db.exec(readFileSync(new URL("../migrations/0011_ocde_licences.sql", import.meta.url), "utf8"));

  db.prepare(
    "INSERT INTO ocde_admin_users " +
    "(id, email, password_hash, password_salt, role, status, created_at_epoch_ms, updated_at_epoch_ms) " +
    "VALUES (?, ?, 'hash', 'salt', ?, 'ACTIVE', 1, 1)"
  ).run("platform-admin-01", "platform@example.test", "PLATFORM_ADMIN");
  db.prepare(
    "INSERT INTO ocde_admin_users " +
    "(id, email, password_hash, password_salt, role, status, created_at_epoch_ms, updated_at_epoch_ms) " +
    "VALUES (?, ?, 'hash', 'salt', 'OWNER', 'ACTIVE', 1, 1)"
  ).run("tenant-owner-01", "owner@example.test");
  db.prepare(
    "INSERT INTO ocde_merchants " +
    "(id, display_name, status, created_by_admin_id, created_at_epoch_ms, updated_at_epoch_ms) " +
    "VALUES (?, ?, 'ACTIVE', ?, 1, 1)"
  ).run("merchant-00000001", "Merchant A", "platform-admin-01");
  db.prepare(
    "INSERT INTO ocde_merchants " +
    "(id, display_name, status, created_by_admin_id, created_at_epoch_ms, updated_at_epoch_ms) " +
    "VALUES (?, ?, 'ACTIVE', ?, 1, 1)"
  ).run("merchant-00000002", "Merchant B", "platform-admin-01");
  db.prepare(
    "INSERT INTO ocde_stores " +
    "(id, merchant_id, display_name, status, authority_epoch, created_at_epoch_ms, updated_at_epoch_ms) " +
    "VALUES (?, ?, ?, 'ACTIVE', 0, 1, 1)"
  ).run("store-000000000001", "merchant-00000001", "Store A");
  db.prepare(
    "INSERT INTO ocde_stores " +
    "(id, merchant_id, display_name, status, authority_epoch, created_at_epoch_ms, updated_at_epoch_ms) " +
    "VALUES (?, ?, ?, 'ACTIVE', 0, 1, 1)"
  ).run("store-000000000002", "merchant-00000002", "Store B");
  return db;
}

test("Licence ID is the single formal licence identifier", () => {
  const id = createLicenceId();
  assert.match(id, /^BTP-LIC-[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/);
  assert.equal(isLicenceId(id), true);
  assert.equal(isLicenceId("BTP-LIC-NOT-A-VALID-ID"), false);
  assert.equal(new Set(Array.from({ length: 100 }, () => createLicenceId())).size, 100);
});

test("licence grants exactly inventory and transaction read permissions for its store", () => {
  const licence = { merchant_id: "merchant-00000001", store_id: "store-000000000001" };
  assert.deepEqual(LICENCE_SCOPES, ["READ_INVENTORY", "READ_TRANSACTIONS"]);
  assert.equal(canReadWithLicence({
    licence, merchantId: licence.merchant_id, storeId: licence.store_id, scope: "READ_INVENTORY"
  }), true);
  assert.equal(canReadWithLicence({
    licence, merchantId: licence.merchant_id, storeId: licence.store_id, scope: "READ_TRANSACTIONS"
  }), true);
  for (const scope of ["OWNER_ADMIN", "READ_STATUS", "VIEW_AUDIT", "WRITE_INVENTORY", "EXPORT"]) {
    assert.equal(canReadWithLicence({
      licence, merchantId: licence.merchant_id, storeId: licence.store_id, scope
    }), false);
  }
  assert.equal(canReadWithLicence({
    licence, merchantId: "merchant-00000002", storeId: licence.store_id, scope: "READ_INVENTORY"
  }), false);
  assert.equal(canReadWithLicence({
    licence, merchantId: licence.merchant_id, storeId: "store-000000000002", scope: "READ_INVENTORY"
  }), false);
});

test("licence record stores only a hash and store binding metadata", () => {
  const db = createDatabase();
  const id = createLicenceId();
  const idHash = hashLicenceId(id);
  db.prepare(
    "INSERT INTO ocde_licences " +
    "(licence_id_hash, merchant_id, store_id, issued_by_admin_id, issued_at_epoch_ms) " +
    "VALUES (?, ?, ?, ?, ?)"
  ).run(idHash, "merchant-00000001", "store-000000000001", "platform-admin-01", 100);
  const row = db.prepare("SELECT * FROM ocde_licences WHERE licence_id_hash = ?").get(idHash);
  assert.equal(row.licence_id_hash, idHash);
  assert.equal(row.merchant_id, "merchant-00000001");
  assert.equal(row.store_id, "store-000000000001");
  assert.equal(JSON.stringify(row).includes(id), false);
});

test("database rejects issuance by a tenant account", () => {
  const db = createDatabase();
  const idHash = hashLicenceId(createLicenceId());
  assert.throws(() => db.prepare(
    "INSERT INTO ocde_licences " +
    "(licence_id_hash, merchant_id, store_id, issued_by_admin_id, issued_at_epoch_ms) " +
    "VALUES (?, ?, ?, ?, ?)"
  ).run(idHash, "merchant-00000001", "store-000000000001", "tenant-owner-01", 100),
  /OCDE_LICENCE_APPLICATION_OWNER_OR_STORE_REQUIRED/);
});

test("database rejects a store outside the selected merchant", () => {
  const db = createDatabase();
  const idHash = hashLicenceId(createLicenceId());
  assert.throws(() => db.prepare(
    "INSERT INTO ocde_licences " +
    "(licence_id_hash, merchant_id, store_id, issued_by_admin_id, issued_at_epoch_ms) " +
    "VALUES (?, ?, ?, ?, ?)"
  ).run(idHash, "merchant-00000001", "store-000000000002", "platform-admin-01", 100));
});

test("licence migration adds no operational POS tables", () => {
  const db = createDatabase();
  const rows = db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'ocde_licence%' ORDER BY name"
  ).all();
  assert.deepEqual(rows.map((row) => row.name), ["ocde_licences"]);
});
