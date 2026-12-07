import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { onRequest } from "../functions/api/ocde/[[path]].ts";
import { canAccessMerchantAction, hasSingleTenantMembership } from "../functions/api/ocde/authorization.mjs";
import {
  DeviceRegistryUiState,
  deviceRolePresentation,
  deviceStatusPresentation,
  keyRotationStatusPresentation
} from "../src/lib/admin-device-registry-state.mjs";

const ORIGIN = "https://berkahtigaputeri.co.id";
const SESSION_COOKIE = "__Host-ocde_session=opaque-session-token";
const CSRF_TOKEN = "ocde-test-csrf-token";
const CSRF_HASH = createHash("sha256").update(CSRF_TOKEN).digest("base64url");

class FakeStatement {
  constructor(database, sql) {
    this.database = database;
    this.sql = sql;
    this.values = [];
  }

  bind(...values) {
    this.values = values;
    return this;
  }

  first() {
    return this.database.first(this.sql, this.values);
  }

  all() {
    return this.database.all(this.sql, this.values);
  }

  run() {
    return this.database.run(this.sql, this.values);
  }
}

class FakeD1 {
  constructor({ accountRole = "OWNER", memberships = {}, sessionState = "ACTIVE" } = {}) {
    this.accountRole = accountRole;
    this.memberships = new Map(Object.entries(memberships));
    this.sessionState = sessionState;
    this.writes = [];
    this.reads = [];
    this.batches = 0;
    this.rotations = new Map();
    this.rotationDecisionRace = false;
    this.invitations = new Map();
    this.stores = new Map([
      ["store-a", { id: "store-a", merchant_id: "merchant-a", display_name: "Toko A", merchant_display_name: "Merchant A", status: "ACTIVE", authority_device_id: null, authority_epoch: 0 }],
      ["store-b", { id: "store-b", merchant_id: "merchant-b", display_name: "Toko B", merchant_display_name: "Merchant B", status: "ACTIVE", authority_device_id: null, authority_epoch: 0 }]
    ]);
    this.devices = new Map([
      ["device-a", {
        id: "device-a", merchant_id: "merchant-a", store_id: "store-a", installation_id: "installation-a",
        display_label: "Terminal A", device_role: "POS_REPLICA", status: "PENDING_APPROVAL",
        public_key_spki_b64: "public-key-a", public_key_fingerprint_sha256: "a".repeat(64),
        protocol_version: 1, claimed_at_epoch_ms: 1000, approved_at_epoch_ms: null,
        revoked_at_epoch_ms: null, suspended_at_epoch_ms: null, authority_epoch: 0,
        credential_expires_at_epoch_seconds: null, last_signed_status_checkin_at_epoch_ms: null
      }],
      ["device-b", {
        id: "device-b", merchant_id: "merchant-b", store_id: "store-b", installation_id: "installation-b",
        display_label: "Terminal B", device_role: "POS_REPLICA", status: "PENDING_APPROVAL",
        public_key_spki_b64: "public-key-b", public_key_fingerprint_sha256: "b".repeat(64),
        protocol_version: 1, claimed_at_epoch_ms: 1000, approved_at_epoch_ms: null,
        revoked_at_epoch_ms: null, suspended_at_epoch_ms: null, authority_epoch: 0,
        credential_expires_at_epoch_seconds: null, last_signed_status_checkin_at_epoch_ms: null
      }]
    ]);
  }

  prepare(sql) {
    return new FakeStatement(this, sql);
  }

  async first(sql, values) {
    const query = sql.replace(/\s+/g, " ").trim();

    if (query.startsWith("SELECT merchant_id, store_id FROM ocde_enrollment_invites WHERE token_hash = ?")) {
      return this.invitations.get(values[0]) ?? null;
    }

    if (query.includes("FROM ocde_admin_sessions AS s")) {
      if (this.sessionState === "MISSING") return null;
      return {
        csrf_token_hash: CSRF_HASH,
        expires_at_epoch_ms: this.sessionState === "EXPIRED" ? Date.now() - 1 : Date.now() + 60 * 60 * 1000,
        revoked_at_epoch_ms: this.sessionState === "REVOKED" ? Date.now() : null,
        id: "admin-1",
        email: "admin@example.com",
        role: this.accountRole,
        status: this.sessionState === "DISABLED" ? "DISABLED" : "ACTIVE"
      };
    }

    if (query.includes("tenant_membership_count") &&
        query.includes("FROM ocde_owner_memberships")) {
      const [scopeAdminId, adminId, merchantId] = values;
      const role = this.memberships.get(adminId + ":" + merchantId);
      const tenantMembershipCount = [...this.memberships.keys()]
        .filter((key) => key.startsWith(scopeAdminId + ":")).length;
      return role ? { role, tenant_membership_count: tenantMembershipCount } : null;
    }

    if (query.startsWith("SELECT s.id, s.merchant_id, s.display_name, s.status,") &&
        query.includes("FROM ocde_stores s WHERE s.id = ?")) {
      const store = this.stores.get(values[0]);
      return store ? {
        id: store.id, merchant_id: store.merchant_id, display_name: store.display_name,
        status: store.status, authority_device_id: store.authority_device_id,
        authority_epoch: store.authority_epoch
      } : null;
    }

    if (query.includes("FROM ocde_stores s JOIN ocde_merchants m") && query.includes("WHERE s.id = ?")) {
      const store = this.stores.get(values[0]);
      return store ? {
        id: store.id, merchant_id: store.merchant_id,
        store_display_name: store.display_name,
        merchant_display_name: store.merchant_display_name,
        authority_device_id: store.authority_device_id
      } : null;
    }

    if (query.startsWith("SELECT id, merchant_id") && query.includes("FROM ocde_stores WHERE id = ?")) {
      return this.stores.get(values[0]) ?? null;
    }

    if (query.startsWith("SELECT merchant_id FROM ocde_stores WHERE id = ?")) {
      const store = this.stores.get(values[0]);
      return store ? { merchant_id: store.merchant_id } : null;
    }

    if (query.startsWith("SELECT * FROM ocde_devices WHERE id = ?")) {
      return this.devices.get(values[0]) ?? null;
    }

    if (query.startsWith("SELECT * FROM ocde_device_key_rotations WHERE id = ? AND device_id = ?")) {
      const rotation = this.rotations.get(values[0]);
      return rotation && rotation.device_id === values[1] ? rotation : null;
    }

    if (query.startsWith("SELECT id, status, device_role, suspended_at_epoch_ms, authority_epoch FROM ocde_devices WHERE id = ?")) {
      const device = this.devices.get(values[0]);
      return device && device.store_id === values[1] && device.merchant_id === values[2]
        ? { id: device.id, status: device.status, device_role: device.device_role,
            suspended_at_epoch_ms: device.suspended_at_epoch_ms, authority_epoch: device.authority_epoch }
        : null;
    }

    if (query.startsWith("SELECT credential_serial FROM ocde_devices WHERE id = ? AND merchant_id = ? AND store_id = ?")) {
      const device = this.devices.get(values[0]);
      return device && device.merchant_id === values[1] && device.store_id === values[2]
        ? { credential_serial: device.credential_serial ?? null }
        : null;
    }

    if (query.startsWith("SELECT authority_device_id, authority_epoch FROM ocde_stores WHERE id = ?")) {
      const store = this.stores.get(values[0]);
      return store ? {
        authority_device_id: store.authority_device_id,
        authority_epoch: store.authority_epoch
      } : null;
    }

    if (query.startsWith("SELECT id, status, device_role FROM ocde_devices WHERE id = ? AND store_id = ? AND merchant_id = ?")) {
      const device = this.devices.get(values[0]);
      return device && device.store_id === values[1] && device.merchant_id === values[2]
        ? { id: device.id, status: device.status, device_role: device.device_role }
        : null;
    }

    return null;
  }

  async all(sql, values) {
    const query = sql.replace(/\s+/g, " ").trim();
    this.reads.push({ sql: query, values });
    if (query.includes("FROM ocde_stores") && query.includes("WHERE merchant_id = ?")) {
      return { results: [...this.stores.values()].filter((store) => store.merchant_id === values[0]) };
    }
    if (query.includes("FROM ocde_devices d") && query.includes("WHERE d.store_id = ?")) {
      const store = [...this.stores.values()].find((item) => item.id === values[0]);
      return { results: [...this.devices.values()]
        .filter((device) => device.store_id === values[0])
        .map((device) => ({ ...device, authority_device_id: store?.authority_device_id ?? null })) };
    }
    if (query.includes("FROM ocde_devices WHERE store_id = ?")) {
      return { results: [...this.devices.values()].filter((device) => device.store_id === values[0]) };
    }
    if (query.includes("FROM ocde_admin_audit_events WHERE store_id = ?")) {
      return { results: [] };
    }
    return { results: [] };
  }

  async run(sql, values) {
    const normalized = sql.replace(/\s+/g, " ").trim();
    this.writes.push({ sql: normalized, values });
    if (normalized.startsWith("UPDATE ocde_enrollment_invites SET status = 'REVOKED'")) {
      const invite = this.invitations.get(values[0]);
      if (!invite || invite.status !== "ISSUED" || invite.expires_at_epoch_ms <= values[1]) {
        return { success: true, meta: { changes: 0 } };
      }
      invite.status = "REVOKED";
      return { success: true, meta: { changes: 1 } };
    }
    if (normalized.startsWith("UPDATE ocde_device_key_rotations SET rotation_status = ?")) {
      const [
        status, , , , rotationId, deviceId, merchantId, storeId,
        installationId, oldFingerprint, currentDeviceId, currentMerchantId,
        currentStoreId, currentInstallationId, currentFingerprint
      ] = values;
      const rotation = this.rotations.get(rotationId);
      const device = this.devices.get(deviceId);
      if (this.rotationDecisionRace && device) {
        device.suspended_at_epoch_ms = Date.now();
        this.rotationDecisionRace = false;
      }
      if (!rotation || rotation.device_id !== deviceId ||
          rotation.rotation_status !== "PENDING_OWNER_APPROVAL" ||
          rotation.merchant_id !== merchantId || rotation.store_id !== storeId ||
          rotation.installation_id !== installationId ||
          rotation.old_key_fingerprint_sha256 !== oldFingerprint ||
          currentDeviceId !== deviceId || currentMerchantId !== merchantId ||
          currentStoreId !== storeId || currentInstallationId !== installationId ||
          currentFingerprint !== oldFingerprint ||
          !device || device.merchant_id !== merchantId || device.store_id !== storeId ||
          device.status !== "APPROVED" || device.suspended_at_epoch_ms !== null ||
          device.installation_id !== installationId ||
          device.public_key_fingerprint_sha256 !== oldFingerprint) {
        return { success: true, meta: { changes: 0 } };
      }
      rotation.rotation_status = status;
      return { success: true, meta: { changes: 1 } };
    }
    if (normalized.startsWith("UPDATE ocde_stores SET authority_device_id = ?, authority_epoch = ?, updated_at_epoch_ms = ?")) {
      const [targetId, nextEpoch, , storeId, merchantId, expectedEpoch, priorAuthority] = values;
      const store = this.stores.get(storeId);
      if (!store || store.merchant_id !== merchantId || store.authority_epoch !== expectedEpoch ||
          store.authority_device_id !== priorAuthority) {
        return { success: true, meta: { changes: 0 } };
      }
      store.authority_device_id = targetId;
      store.authority_epoch = nextEpoch;
      return { success: true, meta: { changes: 1 } };
    }
    if (normalized.startsWith("UPDATE ocde_devices SET display_label = ?")) {
      const [label, , id] = values;
      const device = this.devices.get(id);
      if (device) device.display_label = label;
    }
    if (normalized.startsWith("UPDATE ocde_devices SET device_role = 'POS_REPLICA'")) {
      const [, , id] = values;
      const device = this.devices.get(id);
      if (device) {
        device.device_role = "POS_REPLICA";
        device.credential_jws = null;
      }
    }
    return { success: true, meta: { changes: 1 } };
  }

  async batch(statements) {
    this.batches += 1;
    const results = [];
    for (const statement of statements) results.push(await statement.run());
    return results;
  }
}

function makeEnv(options = {}) {
  const DB = new FakeD1(options);
  return { env: { DB }, DB };
}

function makeRequest(path, { method = "GET", body, origin = ORIGIN, csrf = true } = {}) {
  const headers = new Headers({
    Cookie: `${SESSION_COOKIE}; ocde_csrf=${CSRF_TOKEN}`
  });
  if (method !== "GET") {
    if (origin !== null) headers.set("Origin", origin);
    if (csrf) headers.set("X-OCDE-CSRF", CSRF_TOKEN);
  }
  if (body !== undefined) headers.set("Content-Type", "application/json");
  return new Request(`${ORIGIN}/api/ocde/${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}

async function invoke(env, path, options) {
  const response = await onRequest({ request: makeRequest(path, options), env });
  return { response, payload: await response.json() };
}

test("Owner cannot read another merchant's device status by changing store ID", async () => {
  const { env } = makeEnv({ memberships: { "admin-1:merchant-a": "OWNER" } });
  const { response, payload } = await invoke(env, "stores/store-b");
  assert.equal(response.status, 404);
  assert.equal(payload.ok, false);
});

test("Owner cannot approve a device belonging to another merchant", async () => {
  const { env, DB } = makeEnv({ memberships: { "admin-1:merchant-a": "OWNER" } });
  const { response } = await invoke(env, "devices/device-b/approve", {
    method: "POST",
    body: {}
  });
  assert.equal(response.status, 404);
  assert.equal(DB.writes.length, 0);
});

test("Owner cannot issue invitations or transfer authority in another merchant", async () => {
  const { env, DB } = makeEnv({ memberships: { "admin-1:merchant-a": "OWNER" } });
  const invite = await invoke(env, "stores/store-b/invitations", {
    method: "POST",
    body: { displayLabel: "Terminal X", role: "POS_REPLICA" }
  });
  const handover = await invoke(env, "stores/store-b/authority/handover", {
    method: "POST",
    body: { targetDeviceId: "device-b", expectedAuthorityEpoch: 1 }
  });
  assert.equal(invite.response.status, 404);
  assert.equal(handover.response.status, 404);
  assert.equal(DB.writes.length, 0);
});

test("Store Manager cannot read the device registry", async () => {
  const { env } = makeEnv({ memberships: { "admin-1:merchant-a": "MANAGER" } });
  const { response, payload } = await invoke(env, "stores/store-a");
  assert.equal(response.status, 404);
  assert.equal(payload.ok, false);
});

test("Manager cannot issue invitations or approve devices", async () => {
  const { env, DB } = makeEnv({ memberships: { "admin-1:merchant-a": "MANAGER" } });
  const invite = await invoke(env, "stores/store-a/invitations", {
    method: "POST",
    body: { displayLabel: "Terminal B", role: "POS_REPLICA" }
  });
  const approve = await invoke(env, "devices/device-a/approve", {
    method: "POST",
    body: {}
  });
  assert.equal(invite.response.status, 404);
  assert.equal(approve.response.status, 404);
  assert.equal(DB.writes.length, 0);
});

test("Manager cannot create stores or perform Owner-only device and authority actions", async () => {
  const { env, DB } = makeEnv({ memberships: { "admin-1:merchant-a": "MANAGER" } });
  DB.devices.get("device-a").status = "APPROVED";
  const store = await invoke(env, "stores", {
    method: "POST",
    body: { merchantId: "merchant-a", displayName: "Cabang Baru" }
  });
  const invite = await invoke(env, "stores/store-a/invitations", {
    method: "POST",
    body: { displayLabel: "Terminal B", role: "POS_REPLICA" }
  });
  const approve = await invoke(env, "devices/device-a/approve", { method: "POST", body: {} });
  const deny = await invoke(env, "devices/device-a/deny", { method: "POST", body: {} });
  const revoke = await invoke(env, "devices/device-a/revoke", { method: "POST", body: {} });
  const handover = await invoke(env, "stores/store-a/authority/handover", {
    method: "POST",
    body: { targetDeviceId: "device-a", expectedAuthorityEpoch: 1 }
  });
  for (const result of [store, invite, approve, deny, revoke, handover]) {
    assert.equal(result.response.status, 404);
  }
  assert.equal(DB.writes.length, 0);
});

test("Store Manager cannot read administrative audit", async () => {
  const { env } = makeEnv({ memberships: { "admin-1:merchant-a": "MANAGER" } });
  const local = await invoke(env, "stores/store-a/audit");
  const foreign = await invoke(env, "stores/store-b/audit");
  assert.equal(local.response.status, 404);
  assert.equal(local.payload.ok, false);
  assert.equal(foreign.response.status, 404);
});

test("Application Owner cannot approve a POS replica before the store Inventory Authority is approved", async () => {
  const { env, DB } = makeEnv({ accountRole: "PLATFORM_ADMIN" });
  const { response, payload } = await invoke(env, "devices/device-a/approve", {
    method: "POST",
    body: {}
  });
  assert.equal(response.status, 409);
  assert.match(payload.error, /Inventory Authority toko terlebih dahulu/);
  assert.equal(DB.devices.get("device-a").status, "PENDING_APPROVAL");
  assert.equal(DB.writes.length, 0);
});

test("Application Owner can issue an invitation inside its own merchant scope", async () => {
  const { env, DB } = makeEnv({ accountRole: "PLATFORM_ADMIN" });
  const { response, payload } = await invoke(env, "stores/store-a/invitations", {
    method: "POST",
    body: { displayLabel: "Terminal B", role: "POS_REPLICA" }
  });
  assert.equal(response.status, 201);
  assert.equal(payload.ok, true);
  assert.match(payload.qrPayload, /^berkahpos:\/\/enroll\?v=1&token=[A-Za-z0-9_-]{43}$/);
  assert.equal(payload.merchantLabel, "Merchant A");
  assert.equal(payload.storeLabel, "Toko A");
  assert.equal(payload.deviceLabel, "Terminal B");
  assert.equal(typeof payload.invitationId, "string");
  assert.equal(DB.writes.length, 2);
});

test("State-changing admin requests fail closed without a matching CSRF token", async () => {
  const { env, DB } = makeEnv({ memberships: { "admin-1:merchant-a": "OWNER" } });
  const { response } = await invoke(env, "stores/store-a/invitations", {
    method: "POST",
    csrf: false,
    body: { displayLabel: "Terminal B", role: "POS_REPLICA" }
  });
  assert.equal(response.status, 401);
  assert.equal(DB.writes.length, 0);
});

test("Cross-origin login attempts are rejected before password processing", async () => {
  const { env, DB } = makeEnv();
  const { response, payload } = await invoke(env, "login", {
    method: "POST",
    origin: "https://attacker.example",
    csrf: false,
    body: { email: "admin@example.com", password: "not-a-real-password" }
  });
  assert.equal(response.status, 403);
  assert.equal(payload.error, "Permintaan login tidak sah. Muat ulang halaman dan coba lagi.");
  assert.equal(DB.writes.length, 0);
});

test("Platform administrator retains platform-wide merchant access", async () => {
  const { env } = makeEnv({ accountRole: "PLATFORM_ADMIN" });
  const { response, payload } = await invoke(env, "stores/store-b");
  assert.equal(response.status, 200);
  assert.equal(payload.ok, true);
});


test("Application Owner can list tenants and stores for platform administration", async () => {
  const { env } = makeEnv({ accountRole: "PLATFORM_ADMIN" });
  const tenants = await invoke(env, "merchants");
  const stores = await invoke(env, "merchants/merchant-a/stores");
  assert.equal(tenants.response.status, 200);
  assert.ok(Array.isArray(tenants.payload.merchants));
  assert.equal(stores.response.status, 200);
  assert.equal(stores.payload.canManageDevices, true);
});

test("Store Manager cannot enumerate tenant or store metadata", async () => {
  const { env } = makeEnv({ memberships: { "admin-1:merchant-a": "MANAGER" } });
  const merchants = await invoke(env, "merchants");
  const stores = await invoke(env, "merchants/merchant-a/stores");
  assert.equal(merchants.response.status, 404);
  assert.equal(stores.response.status, 404);
});

test("Store registry exposes only required device metadata and safe credential expiry fields", async () => {
  const { env, DB } = makeEnv({ accountRole: "PLATFORM_ADMIN" });
  const device = DB.devices.get("device-a");
  device.status = "APPROVED";
  device.device_role = "INVENTORY_AUTHORITY";
  device.claimed_at_epoch_ms = 1700000000000;
  device.last_signed_status_checkin_at_epoch_ms = 1700000005000;
  device.credential_expires_at_epoch_seconds = 1800000000;
  DB.stores.get("store-a").authority_device_id = "device-a";
  const result = await invoke(env, "stores/store-a");
  assert.equal(result.response.status, 200);
  assert.equal(result.payload.store.authorityEpoch, 0);
  assert.equal(result.payload.devices[0].deviceIdSuffix, "device-a");
  assert.equal(result.payload.devices[0].isInventoryAuthority, true);
  assert.equal(result.payload.devices[0].claimedAtEpochMillis, 1700000000000);
  assert.equal(result.payload.devices[0].lastControlPlaneCheckinAtEpochMillis, 1700000005000);
  assert.equal(result.payload.devices[0].credentialExpiresAtEpochMillis, 1800000000000);
  assert.equal("public_key_spki_b64" in result.payload.devices[0], false);
  assert.equal("credential_jws" in result.payload.devices[0], false);
});

test("Manager cannot rename devices or assign replica capability", async () => {
  const { env, DB } = makeEnv({ memberships: { "admin-1:merchant-a": "MANAGER" } });
  DB.devices.get("device-a").status = "APPROVED";
  DB.devices.get("device-a").device_role = "INVENTORY_AUTHORITY";
  const before = DB.writes.length;
  const rename = await invoke(env, "devices/device-a/rename", {
    method: "POST", body: { displayLabel: "Terminal Baru" }
  });
  const assign = await invoke(env, "devices/device-a/assign-replica", {
    method: "POST", body: {}
  });
  assert.equal(rename.response.status, 404);
  assert.equal(assign.response.status, 404);
  assert.equal(DB.writes.length, before);
});

test("Application Owner can rename an enrolled device and audit the action", async () => {
  const { env, DB } = makeEnv({ accountRole: "PLATFORM_ADMIN" });
  DB.devices.get("device-a").status = "APPROVED";
  const result = await invoke(env, "devices/device-a/rename", {
    method: "POST", body: { displayLabel: "Kasir Depan" }
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.payload.displayLabel, "Kasir Depan");
  assert.equal(DB.devices.get("device-a").display_label, "Kasir Depan");
  assert.ok(DB.writes.some((write) => write.sql.includes("INSERT INTO ocde_admin_audit_events")));
});

test("Application Owner cannot demote the store's current Inventory Authority without handover", async () => {
  const { env, DB } = makeEnv({ accountRole: "PLATFORM_ADMIN" });
  const device = DB.devices.get("device-a");
  device.status = "APPROVED";
  device.device_role = "INVENTORY_AUTHORITY";
  DB.stores.get("store-a").authority_device_id = "device-a";
  const result = await invoke(env, "devices/device-a/assign-replica", {
    method: "POST", body: {}
  });
  assert.equal(result.response.status, 409);
  assert.match(result.payload.error, /handover/i);
});

test("Application Owner can assign replica capability and invalidate the current credential", async () => {
  const { env, DB } = makeEnv({ accountRole: "PLATFORM_ADMIN" });
  const device = DB.devices.get("device-a");
  device.status = "APPROVED";
  device.device_role = "INVENTORY_AUTHORITY";
  device.credential_serial = "c".repeat(32);
  DB.stores.get("store-a").authority_device_id = null;
  const result = await invoke(env, "devices/device-a/assign-replica", {
    method: "POST", body: {}
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.payload.role, "POS_REPLICA");
  assert.equal(DB.devices.get("device-a").device_role, "POS_REPLICA");
  assert.ok(DB.writes.some((write) => write.sql.includes("credential_jws = NULL")));
});


test("Application Owner cannot rename a device whose lifecycle state or role is unknown", async () => {
  const { env, DB } = makeEnv({ accountRole: "PLATFORM_ADMIN" });
  const device = DB.devices.get("device-a");
  const before = DB.writes.length;

  device.status = "FUTURE_DEVICE_STATE";
  const unknownStatus = await invoke(env, "devices/device-a/rename", {
    method: "POST", body: { displayLabel: "Tidak boleh diubah" }
  });
  assert.equal(unknownStatus.response.status, 409);
  assert.match(unknownStatus.payload.error, /tidak dikenali/i);
  assert.equal(DB.writes.length, before);

  device.status = "APPROVED";
  device.device_role = "FUTURE_DEVICE_ROLE";
  const unknownRole = await invoke(env, "devices/device-a/rename", {
    method: "POST", body: { displayLabel: "Tidak boleh diubah" }
  });
  assert.equal(unknownRole.response.status, 409);
  assert.match(unknownRole.payload.error, /tidak dikenali/i);
  assert.equal(DB.writes.length, before);
});

test("Device lifecycle and role presentation fail closed for unknown server values", () => {
  const unknownStatus = deviceStatusPresentation("FUTURE_DEVICE_STATE");
  assert.equal(unknownStatus.known, false);
  assert.equal(unknownStatus.canRename, false);
  assert.match(unknownStatus.label, /tidak dikenali/i);

  const unknownRole = deviceRolePresentation("FUTURE_DEVICE_ROLE");
  assert.equal(unknownRole.known, false);
  assert.match(unknownRole.label, /tidak dikenali/i);

  assert.equal(deviceStatusPresentation("PENDING_APPROVAL").canRename, true);
  assert.equal(deviceStatusPresentation("REVOKED").canRename, false);
});

test("Key rotation presentation covers every backend state and allows decisions only while pending", () => {
  const statuses = [
    "CHALLENGE_ISSUED", "PENDING_OWNER_APPROVAL", "OWNER_APPROVED", "PREPARED",
    "ACTIVATED", "DENIED", "EXPIRED", "CANCELLED"
  ];
  for (const status of statuses) {
    const presentation = keyRotationStatusPresentation(status);
    assert.equal(presentation.known, true, status);
    assert.ok(presentation.label.length > 0, status);
    assert.equal(presentation.canDecide, status === "PENDING_OWNER_APPROVAL", status);
  }
  const unknown = keyRotationStatusPresentation("FUTURE_ROTATION_STATE");
  assert.equal(unknown.known, false);
  assert.equal(unknown.canDecide, false);
});

test("Changing store context invalidates older requests and clears invitation state", () => {
  const state = new DeviceRegistryUiState();
  state.setInvitation("opaque-invitation-id", 5000);
  const firstContext = state.contextVersion;
  const nextContext = state.beginContextChange();

  assert.equal(nextContext, firstContext + 1);
  assert.equal(state.isCurrentContext(firstContext), false);
  assert.equal(state.isCurrentContext(nextContext), true);
  assert.equal(state.invitationId, null);
  assert.equal(state.invitationExpiry, 0);
});

test("Invitation expiry uses the server deadline and clears one-time invitation state", () => {
  const state = new DeviceRegistryUiState();
  state.setInvitation("opaque-invitation-id", 5000);
  assert.equal(state.isInvitationExpired(4999), false);
  assert.equal(state.expireInvitation(4999), false);
  assert.equal(state.invitationId, "opaque-invitation-id");
  assert.equal(state.expireInvitation(5000), true);
  assert.equal(state.invitationId, null);
  assert.equal(state.invitationExpiry, 0);
  assert.equal(state.isInvitationExpired(6000), false);
});


test("Prototype property names are not accepted as device lifecycle, role, or rotation states", () => {
  for (const value of ["__proto__", "constructor", "toString"]) {
    assert.equal(deviceStatusPresentation(value).known, false, value);
    assert.equal(deviceRolePresentation(value).known, false, value);
    assert.equal(keyRotationStatusPresentation(value).known, false, value);
  }
});

test("READ_ONLY_ADMIN cannot access the device registry or administrative audit", async () => {
  const { env, DB } = makeEnv({ memberships: { "admin-1:merchant-a": "READ_ONLY_ADMIN" } });
  const registry = await invoke(env, "stores/store-a");
  const audit = await invoke(env, "stores/store-a/audit");
  const invitation = await invoke(env, "stores/store-a/invitations", {
    method: "POST", body: { displayLabel: "Terminal Read Only", role: "POS_REPLICA" }
  });
  const rename = await invoke(env, "devices/device-a/rename", {
    method: "POST", body: { displayLabel: "Tidak boleh" }
  });
  assert.equal(registry.response.status, 404);
  assert.equal(audit.response.status, 404);
  assert.equal(invitation.response.status, 404);
  assert.equal(rename.response.status, 404);

  DB.devices.get("device-a").status = "APPROVED";
  DB.rotations.set("rotation-readonly", {
    id: "rotation-readonly",
    device_id: "device-a",
    installation_id: "installation-a",
    merchant_id: "merchant-a",
    store_id: "store-a",
    rotation_status: "PENDING_OWNER_APPROVAL",
    old_key_fingerprint_sha256: DB.devices.get("device-a").public_key_fingerprint_sha256
  });
  DB.invitations.set("f".repeat(43), {
    merchant_id: "merchant-a", store_id: "store-a",
    status: "ISSUED", expires_at_epoch_ms: Date.now() + 60_000
  });
  const mutations = [
    ["devices/device-a/assign-replica", {}],
    ["devices/device-a/approve", {}],
    ["devices/device-a/deny", {}],
    ["devices/device-a/suspend", {}],
    ["devices/device-a/resume", {}],
    ["devices/device-a/revoke", {}],
    ["devices/device-a/key-rotation/rotation-readonly/approve", {}],
    ["stores/store-a/authority/handover", { targetDeviceId: "replica-a", expectedAuthorityEpoch: 1 }],
    [`invitations/${"f".repeat(43)}/revoke`, {}]
  ];
  for (const [route, body] of mutations) {
    const result = await invoke(env, route, { method: "POST", body });
    assert.equal(result.response.status, 404, route);
  }
  assert.equal(DB.rotations.get("rotation-readonly").rotation_status, "PENDING_OWNER_APPROVAL");
  assert.equal(DB.invitations.get("f".repeat(43)).status, "ISSUED");
  assert.equal(DB.writes.length, 0);
});


test("Store Owner and Store Manager receive exactly inventory and transaction read capabilities", () => {
  for (const membershipRole of ["OWNER", "MANAGER"]) {
    assert.equal(canAccessMerchantAction("OWNER", membershipRole, "READ_INVENTORY"), true);
    assert.equal(canAccessMerchantAction("OWNER", membershipRole, "READ_TRANSACTIONS"), true);
    for (const forbidden of ["READ_STATUS", "VIEW_AUDIT", "OWNER_ADMIN", "CREATE_STORE", "REMOTE_CONTROL"]) {
      assert.equal(canAccessMerchantAction("OWNER", membershipRole, forbidden), false, membershipRole + ":" + forbidden);
    }
  }
  for (const membershipRole of ["READ_ONLY_ADMIN", "UNKNOWN", null]) {
    assert.equal(canAccessMerchantAction("OWNER", membershipRole, "READ_INVENTORY"), false);
    assert.equal(canAccessMerchantAction("OWNER", membershipRole, "READ_TRANSACTIONS"), false);
  }
  assert.equal(canAccessMerchantAction("PLATFORM_ADMIN", null, "READ_INVENTORY"), false);
  assert.equal(canAccessMerchantAction("PLATFORM_ADMIN", null, "READ_TRANSACTIONS"), false);
  assert.equal(canAccessMerchantAction("PLATFORM_ADMIN", null, "OWNER_ADMIN"), true);
});

test("Restricted website accounts require exactly one tenant membership", () => {
  assert.equal(hasSingleTenantMembership(1), true);
  assert.equal(hasSingleTenantMembership(0), false);
  assert.equal(hasSingleTenantMembership(2), false);
  assert.equal(hasSingleTenantMembership(-1), false);
  assert.equal(hasSingleTenantMembership(1.5), false);
  assert.equal(hasSingleTenantMembership(Number.NaN), false);
});

test("Store Owner, Store Manager, and legacy read-only roles cannot access admin registry or tenant-management routes", async () => {
  for (const membershipRole of ["OWNER", "MANAGER", "READ_ONLY_ADMIN"]) {
    const { env, DB } = makeEnv({
      accountRole: "OWNER",
      memberships: { "admin-1:merchant-a": membershipRole }
    });
    const attempts = [
      await invoke(env, "merchants"),
      await invoke(env, "merchants/merchant-a/stores"),
      await invoke(env, "stores/store-a"),
      await invoke(env, "stores/store-a/audit"),
      await invoke(env, "merchants", { method: "POST", body: { displayName: "Tenant lain" } }),
      await invoke(env, "stores", { method: "POST", body: { merchantId: "merchant-a", displayName: "Toko baru" } }),
      await invoke(env, "stores/store-a/invitations", {
        method: "POST", body: { displayLabel: "Terminal", role: "POS_REPLICA" }
      }),
      await invoke(env, "devices/device-a/rename", {
        method: "POST", body: { displayLabel: "Tidak boleh" }
      }),
      await invoke(env, "stores/store-a/authority/handover", {
        method: "POST", body: { targetDeviceId: "replica-a", expectedAuthorityEpoch: 1 }
      })
    ];
    for (const attempt of attempts) assert.equal(attempt.response.status, 404, membershipRole);
    assert.equal(DB.writes.length, 0, membershipRole);
  }
});

test("A tenant account with memberships in multiple merchants is denied rather than given a multi-tenant scope", async () => {
  const { env } = makeEnv({
    accountRole: "OWNER",
    memberships: {
      "admin-1:merchant-a": "OWNER",
      "admin-1:merchant-b": "MANAGER"
    }
  });
  const local = await invoke(env, "merchants/merchant-a/stores");
  const foreign = await invoke(env, "merchants/merchant-b/stores");
  assert.equal(local.response.status, 404);
  assert.equal(foreign.response.status, 404);
});


test("Store Owner and Store Manager are denied every OCDE device and authority mutation", async () => {
  for (const membershipRole of ["OWNER", "MANAGER"]) {
    const { env, DB } = makeEnv({
      accountRole: "OWNER",
      memberships: { "admin-1:merchant-a": membershipRole }
    });
    DB.devices.get("device-a").status = "APPROVED";
    DB.devices.get("device-a").device_role = "POS_REPLICA";
    DB.rotations.set("rotation-tenant", {
      id: "rotation-tenant",
      device_id: "device-a",
      installation_id: "installation-a",
      merchant_id: "merchant-a",
      store_id: "store-a",
      rotation_status: "PENDING_OWNER_APPROVAL",
      old_key_fingerprint_sha256: DB.devices.get("device-a").public_key_fingerprint_sha256
    });
    const invitationTokenHash = "t".repeat(43);
    DB.invitations.set(invitationTokenHash, {
      merchant_id: "merchant-a",
      store_id: "store-a",
      status: "ISSUED",
      expires_at_epoch_ms: Date.now() + 60_000
    });

    const before = DB.writes.length;
    const routes = [
      ["stores/store-a/invitations", { displayLabel: "Terminal", role: "POS_REPLICA" }],
      ["devices/device-a/rename", { displayLabel: "Tidak boleh" }],
      ["devices/device-a/assign-replica", {}],
      ["devices/device-a/approve", {}],
      ["devices/device-a/deny", {}],
      ["devices/device-a/suspend", {}],
      ["devices/device-a/resume", {}],
      ["devices/device-a/revoke", {}],
      ["devices/device-a/key-rotation/rotation-tenant/approve", {}],
      ["devices/device-a/key-rotation/rotation-tenant/deny", {}],
      ["stores/store-a/authority/handover", { targetDeviceId: "replica-a", expectedAuthorityEpoch: 1 }],
      ["invitations/" + invitationTokenHash + "/revoke", {}],
      ["stores/store-a/audit", null],
      ["stores/store-a", null]
    ];
    for (const [route, body] of routes) {
      const result = await invoke(env, route, body === null
        ? { method: "GET" }
        : { method: "POST", body });
      assert.equal(result.response.status, 404, membershipRole + " " + route);
      assert.equal(result.payload.ok, false, membershipRole + " " + route);
    }

    assert.equal(DB.writes.length, before, membershipRole + " must not produce writes");
    assert.equal(DB.devices.get("device-a").status, "APPROVED");
    assert.equal(DB.devices.get("device-a").display_label, "Terminal A");
    assert.equal(DB.rotations.get("rotation-tenant").rotation_status, "PENDING_OWNER_APPROVAL");
    assert.equal(DB.invitations.get(invitationTokenHash).status, "ISSUED");
  }
});

test("missing, expired, revoked, and disabled admin sessions cannot read protected registry data", async () => {
  for (const sessionState of ["MISSING", "EXPIRED", "REVOKED", "DISABLED"]) {
    const { env, DB } = makeEnv({ sessionState });
    const result = await invoke(env, "stores/store-a");
    const mutation = await invoke(env, "devices/device-a/approve", {
      method: "POST", body: {}
    });
    assert.equal(result.response.status, 401, sessionState);
    assert.equal(result.payload.ok, false, sessionState);
    assert.equal(mutation.response.status, 401, `${sessionState} mutation`);
    assert.equal(mutation.payload.ok, false, `${sessionState} mutation`);
    assert.equal(DB.writes.length, 0, sessionState);
  }
});

test("Application Owner key-rotation decision records a schema-valid ADMIN audit actor", async () => {
  const { env, DB } = makeEnv({ accountRole: "PLATFORM_ADMIN" });
  const device = DB.devices.get("device-a");
  device.status = "APPROVED";
  device.installation_id = "installation-a";
  DB.rotations.set("rotation-a", {
    id: "rotation-a",
    device_id: "device-a",
    installation_id: "installation-a",
    merchant_id: "merchant-a",
    store_id: "store-a",
    rotation_status: "PENDING_OWNER_APPROVAL",
    old_key_fingerprint_sha256: device.public_key_fingerprint_sha256
  });

  const result = await invoke(env, "devices/device-a/key-rotation/rotation-a/approve", {
    method: "POST", body: {}
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.payload.status, "OWNER_APPROVED");
  assert.equal(DB.rotations.get("rotation-a").rotation_status, "OWNER_APPROVED");
  const auditWrite = DB.writes.find((write) => write.sql.startsWith("INSERT INTO ocde_admin_audit_events"));
  assert.ok(auditWrite);
  assert.equal(auditWrite.values[10], "ADMIN");
  assert.ok(["ADMIN", "DEVICE", "SYSTEM"].includes(auditWrite.values[10]));
});

test("Owner cannot decide a key rotation belonging to another merchant", async () => {
  const { env, DB } = makeEnv({ memberships: { "admin-1:merchant-a": "OWNER" } });
  const device = DB.devices.get("device-b");
  device.status = "APPROVED";
  device.installation_id = "installation-b";
  DB.rotations.set("rotation-b", {
    id: "rotation-b",
    device_id: "device-b",
    installation_id: "installation-b",
    merchant_id: "merchant-b",
    store_id: "store-b",
    rotation_status: "PENDING_OWNER_APPROVAL",
    old_key_fingerprint_sha256: device.public_key_fingerprint_sha256
  });
  const before = DB.writes.length;
  const result = await invoke(env, "devices/device-b/key-rotation/rotation-b/approve", {
    method: "POST", body: {}
  });
  assert.equal(result.response.status, 404);
  assert.equal(DB.rotations.get("rotation-b").rotation_status, "PENDING_OWNER_APPROVAL");
  assert.equal(DB.writes.length, before);
});

test("Manager cannot approve or deny key rotations", async () => {
  const { env, DB } = makeEnv({ memberships: { "admin-1:merchant-a": "MANAGER" } });
  const device = DB.devices.get("device-a");
  device.status = "APPROVED";
  device.installation_id = "installation-a";
  DB.rotations.set("rotation-a", {
    id: "rotation-a",
    device_id: "device-a",
    installation_id: "installation-a",
    merchant_id: "merchant-a",
    store_id: "store-a",
    rotation_status: "PENDING_OWNER_APPROVAL",
    old_key_fingerprint_sha256: device.public_key_fingerprint_sha256
  });
  const before = DB.writes.length;
  for (const action of ["approve", "deny"]) {
    const result = await invoke(env, `devices/device-a/key-rotation/rotation-a/${action}`, {
      method: "POST", body: {}
    });
    assert.equal(result.response.status, 404, action);
  }
  assert.equal(DB.rotations.get("rotation-a").rotation_status, "PENDING_OWNER_APPROVAL");
  assert.equal(DB.writes.length, before);
});

test("Application Owner handover uses one store compare-and-swap statement, not a multi-write batch", async () => {
  const { env, DB } = makeEnv({ accountRole: "PLATFORM_ADMIN" });
  const authority = DB.devices.get("device-a");
  authority.status = "APPROVED";
  authority.device_role = "INVENTORY_AUTHORITY";
  authority.authority_epoch = 1;
  DB.stores.get("store-a").authority_device_id = "device-a";
  DB.stores.get("store-a").authority_epoch = 1;
  DB.devices.set("replica-a", {
    ...authority,
    id: "replica-a",
    display_label: "Terminal Replica",
    device_role: "POS_REPLICA",
    authority_epoch: 1,
    credential_serial: "r".repeat(32),
    suspended_at_epoch_ms: null
  });

  const result = await invoke(env, "stores/store-a/authority/handover", {
    method: "POST", body: { targetDeviceId: "replica-a", expectedAuthorityEpoch: 1 }
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.payload.authorityDeviceId, "replica-a");
  assert.equal(result.payload.authorityEpoch, 2);
  assert.equal(DB.batches, 0);
  const handoverWrites = DB.writes.filter((write) =>
    write.sql.startsWith("UPDATE ocde_stores SET authority_device_id = ?, authority_epoch = ?")
  );
  assert.equal(handoverWrites.length, 1);
  assert.match(handoverWrites[0].sql, /authority_epoch = \?/);
  assert.match(handoverWrites[0].sql, /candidate\.suspended_at_epoch_ms IS NULL/);
});

test("Application Owner cannot hand over Authority to a suspended replica or use a stale epoch", async () => {
  const { env, DB } = makeEnv({ accountRole: "PLATFORM_ADMIN" });
  const authority = DB.devices.get("device-a");
  authority.status = "APPROVED";
  authority.device_role = "INVENTORY_AUTHORITY";
  authority.authority_epoch = 1;
  DB.stores.get("store-a").authority_device_id = "device-a";
  DB.stores.get("store-a").authority_epoch = 1;
  DB.devices.set("replica-suspended", {
    ...authority,
    id: "replica-suspended",
    device_role: "POS_REPLICA",
    authority_epoch: 1,
    suspended_at_epoch_ms: 2000
  });
  const before = DB.writes.length;
  const suspended = await invoke(env, "stores/store-a/authority/handover", {
    method: "POST", body: { targetDeviceId: "replica-suspended", expectedAuthorityEpoch: 1 }
  });
  assert.equal(suspended.response.status, 409);
  assert.equal(DB.stores.get("store-a").authority_device_id, "device-a");
  assert.equal(DB.writes.length, before);

  DB.stores.get("store-a").authority_epoch = 2;
  const stale = await invoke(env, "stores/store-a/authority/handover", {
    method: "POST", body: { targetDeviceId: "replica-suspended", expectedAuthorityEpoch: 1 }
  });
  assert.equal(stale.response.status, 409);
  assert.equal(DB.stores.get("store-a").authority_device_id, "device-a");
  assert.equal(DB.writes.length, before);
});

test("Owner can revoke only an invitation belonging to the Owner's merchant", async () => {
  const token = "a".repeat(43);
  const { env, DB } = makeEnv({ memberships: { "admin-1:merchant-a": "OWNER" } });
  DB.invitations.set(token, {
    merchant_id: "merchant-b", store_id: "store-b",
    status: "ISSUED", expires_at_epoch_ms: Date.now() + 60_000
  });
  const result = await invoke(env, `invitations/${token}/revoke`, {
    method: "POST", body: {}
  });
  assert.equal(result.response.status, 404);
  assert.equal(DB.invitations.get(token).status, "ISSUED");
  assert.equal(DB.writes.length, 0);
});

test("Manager cannot revoke an invitation in its own merchant", async () => {
  const token = "b".repeat(43);
  const { env, DB } = makeEnv({ memberships: { "admin-1:merchant-a": "MANAGER" } });
  DB.invitations.set(token, {
    merchant_id: "merchant-a", store_id: "store-a",
    status: "ISSUED", expires_at_epoch_ms: Date.now() + 60_000
  });
  const result = await invoke(env, `invitations/${token}/revoke`, {
    method: "POST", body: {}
  });
  assert.equal(result.response.status, 404);
  assert.equal(DB.invitations.get(token).status, "ISSUED");
  assert.equal(DB.writes.length, 0);
});

test("Application Owner can revoke an issued invitation within its own merchant", async () => {
  const token = "c".repeat(43);
  const { env, DB } = makeEnv({ accountRole: "PLATFORM_ADMIN" });
  DB.invitations.set(token, {
    merchant_id: "merchant-a", store_id: "store-a",
    status: "ISSUED", expires_at_epoch_ms: Date.now() + 60_000
  });
  const result = await invoke(env, `invitations/${token}/revoke`, {
    method: "POST", body: {}
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.payload.status, "REVOKED");
  assert.equal(DB.invitations.get(token).status, "REVOKED");
});

test("Manager cannot suspend or resume an approved device by crafting lifecycle requests", async () => {
  const { env, DB } = makeEnv({ memberships: { "admin-1:merchant-a": "MANAGER" } });
  DB.devices.get("device-a").status = "APPROVED";
  const before = DB.writes.length;
  const suspend = await invoke(env, "devices/device-a/suspend", { method: "POST", body: {} });
  const resume = await invoke(env, "devices/device-a/resume", { method: "POST", body: {} });
  assert.equal(suspend.response.status, 404);
  assert.equal(resume.response.status, 404);
  assert.equal(DB.writes.length, before);
});

test("foreign-merchant and nonexistent protected resources return indistinguishable 404 bodies", async () => {
  const { env, DB } = makeEnv({ memberships: { "admin-1:merchant-a": "OWNER" } });

  const foreignStore = await invoke(env, "stores/store-b");
  const missingStore = await invoke(env, "stores/store-missing");
  assert.equal(foreignStore.response.status, 404);
  assert.deepEqual(foreignStore.payload, missingStore.payload);

  const foreignAudit = await invoke(env, "stores/store-b/audit");
  const missingAudit = await invoke(env, "stores/store-missing/audit");
  assert.equal(foreignAudit.response.status, 404);
  assert.deepEqual(foreignAudit.payload, missingAudit.payload);

  const foreignDevice = await invoke(env, "devices/device-b/approve", {
    method: "POST", body: {}
  });
  const missingDevice = await invoke(env, "devices/device-missing/approve", {
    method: "POST", body: {}
  });
  assert.equal(foreignDevice.response.status, 404);
  assert.deepEqual(foreignDevice.payload, missingDevice.payload);

  const foreignInviteToken = "d".repeat(43);
  const missingInviteToken = "e".repeat(43);
  DB.invitations.set(foreignInviteToken, {
    merchant_id: "merchant-b", store_id: "store-b",
    status: "ISSUED", expires_at_epoch_ms: Date.now() + 60_000
  });
  const foreignInvite = await invoke(env, `invitations/${foreignInviteToken}/revoke`, {
    method: "POST", body: {}
  });
  const missingInvite = await invoke(env, `invitations/${missingInviteToken}/revoke`, {
    method: "POST", body: {}
  });
  assert.equal(foreignInvite.response.status, 404);
  assert.deepEqual(foreignInvite.payload, missingInvite.payload);

  const foreignStoreInvite = await invoke(env, "stores/store-b/invitations", {
    method: "POST", body: { displayLabel: "Terminal X", role: "POS_REPLICA" }
  });
  const missingStoreInvite = await invoke(env, "stores/store-missing/invitations", {
    method: "POST", body: { displayLabel: "Terminal X", role: "POS_REPLICA" }
  });
  assert.equal(foreignStoreInvite.response.status, 404);
  assert.deepEqual(foreignStoreInvite.payload, missingStoreInvite.payload);

  const foreignHandover = await invoke(env, "stores/store-b/authority/handover", {
    method: "POST", body: { targetDeviceId: "device-b", expectedAuthorityEpoch: 1 }
  });
  const missingHandover = await invoke(env, "stores/store-missing/authority/handover", {
    method: "POST", body: { targetDeviceId: "device-b", expectedAuthorityEpoch: 1 }
  });
  assert.equal(foreignHandover.response.status, 404);
  assert.deepEqual(foreignHandover.payload, missingHandover.payload);

  DB.devices.get("device-b").status = "APPROVED";
  DB.rotations.set("rotation-b", {
    id: "rotation-b",
    device_id: "device-b",
    installation_id: "installation-b",
    merchant_id: "merchant-b",
    store_id: "store-b",
    rotation_status: "PENDING_OWNER_APPROVAL",
    old_key_fingerprint_sha256: DB.devices.get("device-b").public_key_fingerprint_sha256
  });
  const foreignRotation = await invoke(env, "devices/device-b/key-rotation/rotation-b/approve", {
    method: "POST", body: {}
  });
  const missingRotation = await invoke(env, "devices/device-missing/key-rotation/rotation-missing/approve", {
    method: "POST", body: {}
  });
  assert.equal(foreignRotation.response.status, 404);
  assert.deepEqual(foreignRotation.payload, missingRotation.payload);
  assert.equal(DB.writes.length, 0);
});

test("Owner membership cannot mutate any foreign device lifecycle action by substituting its device ID", async () => {
  const { env, DB } = makeEnv({ memberships: { "admin-1:merchant-a": "OWNER" } });
  const foreign = DB.devices.get("device-b");
  foreign.status = "APPROVED";
  foreign.device_role = "POS_REPLICA";
  foreign.suspended_at_epoch_ms = null;
  const before = DB.writes.length;
  const actions = [
    ["rename", { displayLabel: "Hijack" }],
    ["assign-replica", {}],
    ["approve", {}],
    ["deny", {}],
    ["suspend", {}],
    ["resume", {}],
    ["revoke", {}]
  ];
  for (const [action, body] of actions) {
    const result = await invoke(env, `devices/device-b/${action}`, { method: "POST", body });
    assert.equal(result.response.status, 404, action);
    assert.equal(result.payload.error, "Perangkat tidak ditemukan atau Anda tidak memiliki hak Owner.", action);
  }
  assert.equal(DB.writes.length, before);
  assert.equal(foreign.status, "APPROVED");
});

test("administrative audit read selects metadata only and never returns details_json", async () => {
  const { env, DB } = makeEnv({ accountRole: "PLATFORM_ADMIN" });
  const result = await invoke(env, "stores/store-a/audit");
  assert.equal(result.response.status, 200);
  const auditRead = DB.reads.find((read) => read.sql.includes("FROM ocde_admin_audit_events"));
  assert.ok(auditRead);
  assert.doesNotMatch(auditRead.sql, /details_json|private_key|credential_jws|public_key_spki_b64/i);
  assert.doesNotMatch(JSON.stringify(result.payload), /details_json|private_key|credential_jws|public_key_spki_b64/i);
});

test("Application Owner key-rotation decision fails if the device becomes suspended before the conditional write", async () => {
  const { env, DB } = makeEnv({ accountRole: "PLATFORM_ADMIN" });
  const device = DB.devices.get("device-a");
  device.status = "APPROVED";
  DB.rotations.set("rotation-a", {
    id: "rotation-a",
    device_id: "device-a",
    installation_id: device.installation_id,
    merchant_id: device.merchant_id,
    store_id: device.store_id,
    rotation_status: "PENDING_OWNER_APPROVAL",
    old_key_fingerprint_sha256: device.public_key_fingerprint_sha256
  });
  DB.rotationDecisionRace = true;

  const result = await invoke(env, "devices/device-a/key-rotation/rotation-a/approve", {
    method: "POST", body: {}
  });
  assert.equal(result.response.status, 409);
  assert.equal(DB.rotations.get("rotation-a").rotation_status, "PENDING_OWNER_APPROVAL");
  assert.ok(DB.devices.get("device-a").suspended_at_epoch_ms > 0);
});


test("Tenant action allowlist is exact and remains separate from PLATFORM_ADMIN", () => {
  const tenantReadActions = ["READ_INVENTORY", "READ_TRANSACTIONS"];
  const platformAdminActions = ["READ_STATUS", "VIEW_AUDIT", "OWNER_ADMIN"];
  const otherKnownOrUnsupportedActions = [
    "READ", "READ_ALL", "READ_DATA", "READ_OPERATIONAL_DATA",
    "READ_DEVICE_REGISTRY", "READ_EMPLOYEE_SESSION", "READ_EMPLOYEE_SCREEN",
    "CAPTURE_SCREENSHOT", "VIEW_AUDIT", "CREATE_MERCHANT", "CREATE_STORE",
    "CREATE_INVITATION", "REVOKE_INVITATION", "APPROVE_DEVICE", "DENY_DEVICE",
    "RENAME_DEVICE", "ASSIGN_REPLICA", "SUSPEND_DEVICE", "RESUME_DEVICE",
    "REVOKE_DEVICE", "APPROVE_KEY_ROTATION", "DENY_KEY_ROTATION",
    "AUTHORITY_HANDOVER", "TRUST_ADMINISTRATION", "MANAGE_CREDENTIALS",
    "MANAGE_USERS", "MANAGE_ROLES", "CHANGE_SETTINGS", "REMOTE_CONTROL",
    "WRITE_INVENTORY", "WRITE_TRANSACTIONS", "DELETE_TRANSACTIONS",
    "EXPORT_DATA", "UNKNOWN_ACTION", "__proto__", "constructor", "toString", ""
  ];

  for (const membershipRole of ["OWNER", "MANAGER"]) {
    for (const action of tenantReadActions) {
      assert.equal(canAccessMerchantAction("OWNER", membershipRole, action), true,
        membershipRole + " must be allowed " + action);
    }
    for (const action of [...platformAdminActions, ...otherKnownOrUnsupportedActions]) {
      assert.equal(canAccessMerchantAction("OWNER", membershipRole, action), false,
        membershipRole + " must be denied " + action);
    }
  }

  for (const invalidMembershipRole of [
    null, undefined, "", "READ_ONLY_ADMIN", "PLATFORM_ADMIN", "FUTURE_ROLE",
    "__proto__", "constructor", "toString"
  ]) {
    for (const action of tenantReadActions) {
      assert.equal(canAccessMerchantAction("OWNER", invalidMembershipRole, action), false,
        String(invalidMembershipRole) + " must be denied " + action);
    }
  }

  for (const invalidAccountRole of [
    "MANAGER", "READ_ONLY_ADMIN", "FUTURE_ROLE", "", null, undefined,
    "__proto__", "constructor", "toString"
  ]) {
    for (const membershipRole of ["OWNER", "MANAGER"]) {
      for (const action of tenantReadActions) {
        assert.equal(canAccessMerchantAction(invalidAccountRole, membershipRole, action), false,
          String(invalidAccountRole) + " must be denied " + action);
      }
    }
  }

  for (const action of platformAdminActions) {
    assert.equal(canAccessMerchantAction("PLATFORM_ADMIN", null, action), true,
      "PLATFORM_ADMIN retains " + action);
  }
  for (const action of [...tenantReadActions, ...otherKnownOrUnsupportedActions]) {
    assert.equal(canAccessMerchantAction("PLATFORM_ADMIN", null, action), false,
      "PLATFORM_ADMIN must not inherit " + action);
  }
});

test("Exactly one membership is the only accepted membership cardinality", () => {
  assert.equal(hasSingleTenantMembership(1), true);
  for (const invalidCount of [
    0, 2, 3, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1,
    "1", null, undefined, 1n, {}, []
  ]) {
    assert.equal(hasSingleTenantMembership(invalidCount), false,
      "membership count " + String(invalidCount) + " must fail closed");
  }
});

test("Zero/multiple memberships and unknown or legacy account roles fail closed across human admin routes", async () => {
  const invitationTokenHash = "z".repeat(43);
  const cases = [
    {
      label: "zero memberships",
      accountRole: "OWNER",
      memberships: {}
    },
    {
      label: "multiple memberships",
      accountRole: "OWNER",
      memberships: {
        "admin-1:merchant-a": "OWNER",
        "admin-1:merchant-b": "MANAGER"
      }
    },
    {
      label: "legacy account role",
      accountRole: "READ_ONLY_ADMIN",
      memberships: { "admin-1:merchant-a": "OWNER" }
    },
    {
      label: "unknown account role",
      accountRole: "FUTURE_ACCOUNT_ROLE",
      memberships: { "admin-1:merchant-a": "OWNER" }
    },
    {
      label: "legacy membership role",
      accountRole: "OWNER",
      memberships: { "admin-1:merchant-a": "READ_ONLY_ADMIN" }
    },
    {
      label: "unknown membership role",
      accountRole: "OWNER",
      memberships: { "admin-1:merchant-a": "FUTURE_MEMBERSHIP_ROLE" }
    }
  ];

  for (const scenario of cases) {
    const { env, DB } = makeEnv(scenario);
    DB.invitations.set(invitationTokenHash, {
      merchant_id: "merchant-a",
      store_id: "store-a",
      status: "ISSUED",
      expires_at_epoch_ms: Date.now() + 60_000
    });
    DB.devices.get("device-a").status = "APPROVED";
    const before = DB.writes.length;

    const attempts = [
      ["merchants", { method: "GET" }],
      ["merchants/merchant-a/stores", { method: "GET" }],
      ["stores/store-a", { method: "GET" }],
      ["stores/store-a/audit", { method: "GET" }],
      ["merchants", { method: "POST", body: { displayName: "Forged tenant" } }],
      ["stores", { method: "POST", body: { merchantId: "merchant-b", displayName: "Forged store" } }],
      ["stores/store-a/invitations", {
        method: "POST", body: { displayLabel: "Forged terminal", role: "POS_REPLICA" }
      }],
      ["devices/device-a/approve", { method: "POST", body: {} }],
      ["stores/store-a/authority/handover", {
        method: "POST", body: { targetDeviceId: "device-b", expectedAuthorityEpoch: 1 }
      }],
      ["invitations/" + invitationTokenHash + "/revoke", { method: "POST", body: {} }]
    ];

    for (const [route, options] of attempts) {
      const result = await invoke(env, route, options);
      assert.equal(result.response.status, 404, scenario.label + ": " + route);
      assert.equal(result.payload.ok, false, scenario.label + ": " + route);
    }
    assert.equal(DB.writes.length, before, scenario.label + " must not produce writes");
    assert.equal(DB.devices.get("device-a").status, "APPROVED",
      scenario.label + " must not mutate device state");
    assert.equal(DB.invitations.get(invitationTokenHash).status, "ISSUED",
      scenario.label + " must not revoke invitations");
  }
});
