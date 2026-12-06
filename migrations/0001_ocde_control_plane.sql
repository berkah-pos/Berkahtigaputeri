-- OCDE control-plane metadata only.
-- This migration MUST NOT gain tables for transactions, products, stock, customers or financial data.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS ocde_admin_users (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('PLATFORM_ADMIN', 'OWNER')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'DISABLED')),
  created_at_epoch_ms INTEGER NOT NULL,
  updated_at_epoch_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ocde_admin_sessions (
  session_hash TEXT PRIMARY KEY NOT NULL,
  admin_user_id TEXT NOT NULL REFERENCES ocde_admin_users(id) ON DELETE CASCADE,
  csrf_token_hash TEXT NOT NULL,
  expires_at_epoch_ms INTEGER NOT NULL,
  created_at_epoch_ms INTEGER NOT NULL,
  revoked_at_epoch_ms INTEGER
);

CREATE INDEX IF NOT EXISTS index_ocde_admin_sessions_user_expiry
  ON ocde_admin_sessions(admin_user_id, expires_at_epoch_ms);

CREATE TABLE IF NOT EXISTS ocde_merchants (
  id TEXT PRIMARY KEY NOT NULL,
  display_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED', 'CLOSED')),
  created_by_admin_id TEXT NOT NULL REFERENCES ocde_admin_users(id),
  created_at_epoch_ms INTEGER NOT NULL,
  updated_at_epoch_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ocde_stores (
  id TEXT PRIMARY KEY NOT NULL,
  merchant_id TEXT NOT NULL REFERENCES ocde_merchants(id) ON DELETE RESTRICT,
  display_name TEXT NOT NULL,
  city_label TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED', 'CLOSED')),
  authority_device_id TEXT,
  authority_epoch INTEGER NOT NULL DEFAULT 0 CHECK (authority_epoch >= 0),
  created_at_epoch_ms INTEGER NOT NULL,
  updated_at_epoch_ms INTEGER NOT NULL,
  UNIQUE (merchant_id, id)
);

CREATE INDEX IF NOT EXISTS index_ocde_stores_merchant
  ON ocde_stores(merchant_id, status);

CREATE TABLE IF NOT EXISTS ocde_owner_memberships (
  admin_user_id TEXT NOT NULL REFERENCES ocde_admin_users(id) ON DELETE CASCADE,
  merchant_id TEXT NOT NULL REFERENCES ocde_merchants(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('OWNER', 'MANAGER', 'READ_ONLY_ADMIN')),
  created_at_epoch_ms INTEGER NOT NULL,
  PRIMARY KEY (admin_user_id, merchant_id)
);

CREATE TABLE IF NOT EXISTS ocde_devices (
  id TEXT PRIMARY KEY NOT NULL,
  merchant_id TEXT NOT NULL REFERENCES ocde_merchants(id) ON DELETE RESTRICT,
  store_id TEXT NOT NULL REFERENCES ocde_stores(id) ON DELETE RESTRICT,
  display_label TEXT NOT NULL,
  device_role TEXT NOT NULL CHECK (device_role IN ('INVENTORY_AUTHORITY', 'POS_REPLICA')),
  status TEXT NOT NULL CHECK (status IN ('PENDING_APPROVAL', 'APPROVED', 'DENIED', 'REVOKED', 'EXPIRED')),
  public_key_spki_b64 TEXT NOT NULL,
  public_key_fingerprint_sha256 TEXT NOT NULL,
  credential_key_id TEXT,
  protocol_version INTEGER NOT NULL DEFAULT 1,
  authority_epoch INTEGER NOT NULL DEFAULT 0 CHECK (authority_epoch >= 0),
  claimed_at_epoch_ms INTEGER NOT NULL,
  approved_at_epoch_ms INTEGER,
  approved_by_admin_id TEXT REFERENCES ocde_admin_users(id),
  revoked_at_epoch_ms INTEGER,
  revoked_by_admin_id TEXT REFERENCES ocde_admin_users(id),
  created_at_epoch_ms INTEGER NOT NULL,
  updated_at_epoch_ms INTEGER NOT NULL,
  FOREIGN KEY (merchant_id, store_id) REFERENCES ocde_stores(merchant_id, id),
  UNIQUE (store_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS index_ocde_devices_active_public_key
  ON ocde_devices(public_key_fingerprint_sha256)
  WHERE status IN ('PENDING_APPROVAL', 'APPROVED');

CREATE UNIQUE INDEX IF NOT EXISTS index_ocde_devices_single_active_authority
  ON ocde_devices(store_id)
  WHERE device_role = 'INVENTORY_AUTHORITY' AND status = 'APPROVED';

CREATE INDEX IF NOT EXISTS index_ocde_devices_store_status
  ON ocde_devices(store_id, status);

CREATE TABLE IF NOT EXISTS ocde_enrollment_invites (
  token_hash TEXT PRIMARY KEY NOT NULL,
  merchant_id TEXT NOT NULL REFERENCES ocde_merchants(id) ON DELETE CASCADE,
  store_id TEXT NOT NULL REFERENCES ocde_stores(id) ON DELETE CASCADE,
  intended_role TEXT NOT NULL CHECK (intended_role IN ('INVENTORY_AUTHORITY', 'POS_REPLICA')),
  display_label TEXT NOT NULL,
  created_by_admin_id TEXT NOT NULL REFERENCES ocde_admin_users(id),
  created_at_epoch_ms INTEGER NOT NULL,
  expires_at_epoch_ms INTEGER NOT NULL,
  claimed_at_epoch_ms INTEGER,
  consumed_at_epoch_ms INTEGER,
  status TEXT NOT NULL DEFAULT 'ISSUED' CHECK (status IN ('ISSUED', 'CLAIMED', 'CONSUMED', 'REVOKED', 'EXPIRED'))
);

CREATE INDEX IF NOT EXISTS index_ocde_invites_store_status_expiry
  ON ocde_enrollment_invites(store_id, status, expires_at_epoch_ms);

CREATE TABLE IF NOT EXISTS ocde_admin_audit_events (
  id TEXT PRIMARY KEY NOT NULL,
  actor_admin_id TEXT REFERENCES ocde_admin_users(id),
  merchant_id TEXT REFERENCES ocde_merchants(id),
  store_id TEXT REFERENCES ocde_stores(id),
  subject_device_id TEXT REFERENCES ocde_devices(id),
  action TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('SUCCESS', 'DENIED', 'FAILURE')),
  correlation_id TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at_epoch_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS index_ocde_audit_store_created
  ON ocde_admin_audit_events(store_id, created_at_epoch_ms);
