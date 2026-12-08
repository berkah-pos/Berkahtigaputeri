import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import {
  issueLicence,
  redeemActivationChallenge,
  reissueActivationChallenge,
  revokeLicence,
  LicenceIssuanceError
} from "../functions/api/ocde/licence-issuance.mjs";

const MIGRATIONS = [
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
  "0011_ocde_licence_domain.sql",
  "0012_ocde_activation_challenges.sql"
];

class MemoryStatement {
  constructor(db, sql) {
    this.db = db;
    this.sql = sql;
    this.values = [];
  }
  bind(...values) {
    this.values = values;
    return this;
  }
  async first() {
    return this.db.prepare(this.sql).get(...this.values) ?? null;
  }
  async all() {
    return { results: this.db.prepare(this.sql).all(...this.values) };
  }
  async run() {
    const result = this.db.prepare(this.sql).run(...this.values);
    return { meta: { changes: Number(result.changes) } };
  }
}

class MemoryD1 {
  constructor(db) {
    this.raw = db;
  }
  prepare(sql) {
    return new MemoryStatement(this.raw, sql);
  }
  async batch(statements) {
    this.raw.exec("BEGIN IMMEDIATE");
    try {
      const results = [];
      for (const statement of statements) {
        const result = this.raw.prepare(statement.sql).run(...statement.values);
        results.push({ meta: { changes: Number(result.changes) } });
      }
      this.raw.exec("COMMIT");
      return results;
    } catch (error) {
      this.raw.exec("ROLLBACK");
      throw error;
    }
  }
}

function createDatabase() {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys = ON;");
  for (const migration of MIGRATIONS) {
    raw.exec(readFileSync(new URL("../migrations/" + migration, import.meta.url), "utf8"));
  }
  raw.prepare(
    "INSERT INTO ocde_admin_users " +
    "(id, email, password_hash, password_salt, role, status, created_at_epoch_ms, updated_at_epoch_ms) " +
    "VALUES (?, ?, 'hash', 'salt', 'PLATFORM_ADMIN', 'ACTIVE', 100, 100)"
  ).run("admin-platform-0001", "owner@example.test");
  raw.prepare(
    "INSERT INTO ocde_merchants " +
    "(id, display_name, status, created_by_admin_id, created_at_epoch_ms, updated_at_epoch_ms) " +
    "VALUES (?, ?, 'ACTIVE', ?, 100, 100)"
  ).run("merchant-0000001", "Merchant A", "admin-platform-0001");
  raw.prepare(
    "INSERT INTO ocde_merchants " +
    "(id, display_name, status, created_by_admin_id, created_at_epoch_ms, updated_at_epoch_ms) " +
    "VALUES (?, ?, 'ACTIVE', ?, 100, 100)"
  ).run("merchant-0000002", "Merchant B", "admin-platform-0001");
  addStore(raw, "store-00000001", "merchant-0000001", "Store A");
  addStore(raw, "store-00000002", "merchant-0000002", "Store B");
  return { raw, db: new MemoryD1(raw) };
}

function addStore(db, storeId, merchantId, displayName) {
  db.prepare(
    "INSERT INTO ocde_stores " +
    "(id, merchant_id, display_name, status, authority_epoch, created_at_epoch_ms, updated_at_epoch_ms) " +
    "VALUES (?, ?, ?, 'ACTIVE', 0, 100, 100)"
  ).run(storeId, merchantId, displayName);
}

function owner() {
  return { id: "admin-platform-0001", role: "PLATFORM_ADMIN" };
}

function input(overrides = {}) {
  return {
    merchantId: "merchant-0000001",
    purchaseReference: "OWNER-ENTERED-REFERENCE-001",
    expiryPolicy: "FIXED_EXPIRY",
    expiresAtEpochMs: 900_000,
    activationDeadlinePolicy: "FIXED_DEADLINE",
    activationDeadlineAtEpochMs: 800_000,
    activationSecretExpiresAtEpochMs: 700_000,
    storeGrants: [{
      storeId: "store-00000001",
      scopes: ["READ_INVENTORY", "READ_TRANSACTIONS"],
      maxInstallationsPerStore: 2,
      installationCountingMode: "ACTIVE_BINDINGS"
    }],
    ...overrides
  };
}

async function issue(db, overrides = {}, nowEpochMs = 1_000) {
  return issueLicence({ db, actor: owner(), input: input(overrides), nowEpochMs });
}

async function expectCode(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.code, code);
    return true;
  });
}

test("manual issuance binds reference to selected merchant/store and leaves licence pending", async () => {
  const { db, raw } = createDatabase();
  const result = await issue(db);
  const licence = raw.prepare("SELECT * FROM ocde_licences WHERE id = ?").get(result.licenceId);
  const grant = raw.prepare("SELECT * FROM ocde_licence_store_grants WHERE licence_id = ?").get(result.licenceId);
  const scopes = raw.prepare("SELECT scope FROM ocde_licence_store_scopes WHERE licence_id = ? ORDER BY scope").all(result.licenceId);
  const challenge = raw.prepare("SELECT * FROM ocde_activation_challenges WHERE activation_reference = ?").get(result.activationReference);

  assert.match(result.licenceId, /^BTP-LIC-[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/);
  assert.match(result.activationReference, /^BTP-ACT-[A-Za-z0-9_-]{22}$/);
  assert.match(result.activationSecret, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(licence.purchase_reference, "OWNER-ENTERED-REFERENCE-001");
  assert.equal(licence.merchant_id, "merchant-0000001");
  assert.equal(licence.status, "PENDING");
  assert.equal(grant.store_id, "store-00000001");
  assert.deepEqual(scopes.map((row) => row.scope), ["READ_INVENTORY", "READ_TRANSACTIONS"]);
  assert.equal(challenge.secret_hash_sha256.length, 64);
  assert.notEqual(challenge.secret_hash_sha256, result.activationSecret);
  assert.equal(challenge.redemption_count, 0);
  assert.equal(JSON.stringify(challenge).includes(result.activationSecret), false);
});

test("only an authenticated PLATFORM_ADMIN may issue a licence", async () => {
  const { db, raw } = createDatabase();
  await expectCode(issueLicence({
    db,
    actor: { id: "tenant-owner-0001", role: "OWNER" },
    input: input(),
    nowEpochMs: 1_000
  }), "LICENCE_APPLICATION_OWNER_REQUIRED");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM ocde_licences").get().count, 0);
});

test("a store from another merchant cannot be bound to the selected purchase reference", async () => {
  const { db, raw } = createDatabase();
  await expectCode(issue(db, {
    storeGrants: [{
      storeId: "store-00000002",
      scopes: ["READ_INVENTORY"],
      maxInstallationsPerStore: 1,
      installationCountingMode: "ACTIVE_BINDINGS"
    }]
  }), "LICENCE_STORE_MERCHANT_MISMATCH");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM ocde_licences").get().count, 0);
});

test("a guessed Licence ID does not reveal or create an entitlement", async () => {
  const { db, raw } = createDatabase();
  const guessed = "BTP-LIC-AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA";
  await expectCode(reissueActivationChallenge({
    db, actor: owner(), licenceId: guessed,
    activationSecretExpiresAtEpochMs: 600_000, nowEpochMs: 1_000
  }), "LICENCE_NOT_FOUND");
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM ocde_licences").get().count, 0);
});

test("unknown activation references are rate-limited without storing client IP", async () => {
  const { db, raw } = createDatabase();
  const attempt = () => redeemActivationChallenge({
    db,
    activationReference: "BTP-ACT-AAAAAAAAAAAAAAAAAAAAAA",
    activationSecret: "A".repeat(43),
    clientIp: "203.0.113.10",
    verifyInstallationProof: async () => true,
    nowEpochMs: 10_000
  });
  for (let index = 0; index < 8; index += 1) {
    await expectCode(attempt(), "ACTIVATION_CREDENTIAL_INVALID");
  }
  await expectCode(attempt(), "ACTIVATION_RATE_LIMITED");
  const row = raw.prepare("SELECT rate_key_hash FROM ocde_activation_rate_limits").get();
  assert.equal(row.rate_key_hash.length, 64);
  assert.equal(JSON.stringify(row).includes("203.0.113.10"), false);
});

test("activation secret cannot be redeemed after expiry", async () => {
  const { db, raw } = createDatabase();
  const issued = await issue(db, { activationSecretExpiresAtEpochMs: 1_500 }, 1_000);
  await expectCode(redeemActivationChallenge({
    db,
    activationReference: issued.activationReference,
    activationSecret: issued.activationSecret,
    clientIp: "203.0.113.11",
    verifyInstallationProof: async () => true,
    nowEpochMs: 1_500
  }), "ACTIVATION_CREDENTIAL_EXPIRED");
  assert.equal(
    raw.prepare("SELECT status FROM ocde_activation_challenges WHERE activation_reference = ?")
      .get(issued.activationReference).status,
    "EXPIRED"
  );
});

test("wrong activation secret is rejected and cannot consume the challenge", async () => {
  const { db, raw } = createDatabase();
  const issued = await issue(db);
  await expectCode(redeemActivationChallenge({
    db,
    activationReference: issued.activationReference,
    activationSecret: "A".repeat(43),
    clientIp: "203.0.113.12",
    verifyInstallationProof: async () => true,
    nowEpochMs: 1_100
  }), "ACTIVATION_CREDENTIAL_INVALID");
  assert.equal(
    raw.prepare("SELECT redemption_count FROM ocde_activation_challenges WHERE activation_reference = ?")
      .get(issued.activationReference).redemption_count,
    0
  );
});

test("successful redemption is one-time and a replay is rejected", async () => {
  const { db, raw } = createDatabase();
  const issued = await issue(db);
  const redeemed = await redeemActivationChallenge({
    db,
    activationReference: issued.activationReference,
    activationSecret: issued.activationSecret,
    clientIp: "203.0.113.13",
    verifyInstallationProof: async () => true,
    nowEpochMs: 1_100
  });
  assert.equal(redeemed.redemptionCount, 1);
  await expectCode(redeemActivationChallenge({
    db,
    activationReference: issued.activationReference,
    activationSecret: issued.activationSecret,
    clientIp: "203.0.113.13",
    verifyInstallationProof: async () => true,
    nowEpochMs: 1_200
  }), "ACTIVATION_CREDENTIAL_CONSUMED");
  const row = raw.prepare(
    "SELECT status, redemption_count FROM ocde_activation_challenges WHERE activation_reference = ?"
  ).get(issued.activationReference);
  assert.equal(row.status, "REDEEMED");
  assert.equal(row.redemption_count, 1);
});

test("reissue supersedes the previous secret and returns a distinct one-time secret", async () => {
  const { db, raw } = createDatabase();
  const first = await issue(db);
  const second = await reissueActivationChallenge({
    db,
    actor: owner(),
    licenceId: first.licenceId,
    activationSecretExpiresAtEpochMs: 600_000,
    nowEpochMs: 1_100
  });
  assert.notEqual(second.activationReference, first.activationReference);
  assert.notEqual(second.activationSecret, first.activationSecret);
  assert.equal(
    raw.prepare("SELECT status FROM ocde_activation_challenges WHERE activation_reference = ?")
      .get(first.activationReference).status,
    "SUPERSEDED"
  );
  await expectCode(redeemActivationChallenge({
    db,
    activationReference: first.activationReference,
    activationSecret: first.activationSecret,
    clientIp: "203.0.113.14",
    verifyInstallationProof: async () => true,
    nowEpochMs: 1_200
  }), "ACTIVATION_CREDENTIAL_CONSUMED");
});

test("revoking a pending licence also revokes its outstanding activation secret", async () => {
  const { db, raw } = createDatabase();
  const issued = await issue(db);
  const revoked = await revokeLicence({
    db,
    actor: owner(),
    licenceId: issued.licenceId,
    expectedStateVersion: 1,
    reasonCode: "OWNER_REQUESTED",
    nowEpochMs: 1_100
  });
  assert.equal(revoked.status, "REVOKED");
  assert.equal(
    raw.prepare("SELECT status FROM ocde_licences WHERE id = ?").get(issued.licenceId).status,
    "REVOKED"
  );
  assert.equal(
    raw.prepare("SELECT status FROM ocde_activation_challenges WHERE activation_reference = ?")
      .get(issued.activationReference).status,
    "REVOKED"
  );
  await expectCode(redeemActivationChallenge({
    db,
    activationReference: issued.activationReference,
    activationSecret: issued.activationSecret,
    clientIp: "203.0.113.15",
    verifyInstallationProof: async () => true,
    nowEpochMs: 1_200
  }), "ACTIVATION_CREDENTIAL_CONSUMED");
});

test("concurrent redemption can consume one activation secret only once", async () => {
  const { db, raw } = createDatabase();
  const issued = await issue(db);
  let arrivals = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const verifyInstallationProof = async () => {
    arrivals += 1;
    if (arrivals === 2) release();
    await gate;
    return true;
  };
  const request = () => redeemActivationChallenge({
    db,
    activationReference: issued.activationReference,
    activationSecret: issued.activationSecret,
    clientIp: "203.0.113.16",
    verifyInstallationProof,
    nowEpochMs: 1_100
  });
  const results = await Promise.allSettled([request(), request()]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.filter((result) => result.status === "rejected").length, 1);
  assert.equal(
    raw.prepare("SELECT redemption_count FROM ocde_activation_challenges WHERE activation_reference = ?")
      .get(issued.activationReference).redemption_count,
    1
  );
});

test("Licence ID alone is not accepted as an activation reference", async () => {
  const { db } = createDatabase();
  const issued = await issue(db);
  await expectCode(redeemActivationChallenge({
    db,
    activationReference: issued.licenceId,
    activationSecret: issued.activationSecret,
    clientIp: "203.0.113.17",
    verifyInstallationProof: async () => true,
    nowEpochMs: 1_100
  }), "ACTIVATION_CREDENTIAL_INVALID");
});
