-- Prompt 08: formal licence metadata and installation binding.
-- This migration stores purchase references and authorization metadata only.
-- It MUST NOT store or ingest products, stock, transactions, receipt lines or other POS data.
-- Do not apply this migration to any live D1 database without separate authorization.

CREATE TABLE IF NOT EXISTS ocde_licences (
  id TEXT PRIMARY KEY NOT NULL
    CHECK (substr(id, 1, 8) = 'BTP-LIC-' AND length(id) = 44),
  purchase_reference TEXT NOT NULL
    CHECK (length(trim(purchase_reference)) BETWEEN 1 AND 200),
  merchant_id TEXT NOT NULL REFERENCES ocde_merchants(id) ON DELETE RESTRICT,
  store_id TEXT NOT NULL,
  scope_profile TEXT NOT NULL DEFAULT 'REMOTE_READ_V1'
    CHECK (scope_profile = 'REMOTE_READ_V1'),
  term_mode TEXT NOT NULL CHECK (term_mode IN ('PERPETUAL', 'FIXED_TERM')),
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'REVOKED', 'EXPIRED')),
  activation_limit INTEGER NOT NULL DEFAULT 128 CHECK (activation_limit = 128),
  entitlement_version INTEGER NOT NULL DEFAULT 1 CHECK (entitlement_version >= 1),
  state_version INTEGER NOT NULL DEFAULT 1 CHECK (state_version >= 1),
  issued_at_epoch_ms INTEGER NOT NULL CHECK (issued_at_epoch_ms > 0),
  activation_deadline_at_epoch_ms INTEGER,
  expires_at_epoch_ms INTEGER,
  activated_at_epoch_ms INTEGER,
  suspended_at_epoch_ms INTEGER,
  suspension_reason_code TEXT,
  revoked_at_epoch_ms INTEGER,
  revocation_reason_code TEXT,
  expired_at_epoch_ms INTEGER,
  created_by_admin_id TEXT NOT NULL REFERENCES ocde_admin_users(id),
  updated_by_admin_id TEXT REFERENCES ocde_admin_users(id),
  created_at_epoch_ms INTEGER NOT NULL CHECK (created_at_epoch_ms > 0),
  updated_at_epoch_ms INTEGER NOT NULL CHECK (updated_at_epoch_ms > 0),
  FOREIGN KEY (merchant_id, store_id) REFERENCES ocde_stores(merchant_id, id)
    ON DELETE RESTRICT,
  UNIQUE (id, merchant_id, store_id),
  CHECK (
    (term_mode = 'PERPETUAL' AND expires_at_epoch_ms IS NULL)
    OR
    (term_mode = 'FIXED_TERM' AND expires_at_epoch_ms IS NOT NULL AND expires_at_epoch_ms > 0)
  ),
  CHECK (
    activation_deadline_at_epoch_ms IS NULL OR activation_deadline_at_epoch_ms > issued_at_epoch_ms
  )
);

-- One commercial entitlement is active/pending/suspended for a store at a time.
-- An expired or permanently revoked licence remains as history and does not block a new purchase.
CREATE UNIQUE INDEX IF NOT EXISTS index_ocde_licences_one_live_per_store
  ON ocde_licences(merchant_id, store_id)
  WHERE status IN ('PENDING', 'ACTIVE', 'SUSPENDED');

CREATE INDEX IF NOT EXISTS index_ocde_licences_store_status
  ON ocde_licences(merchant_id, store_id, status);

CREATE INDEX IF NOT EXISTS index_ocde_licences_expiry
  ON ocde_licences(status, expires_at_epoch_ms);

CREATE TABLE IF NOT EXISTS ocde_licence_installations (
  id TEXT PRIMARY KEY NOT NULL,
  licence_id TEXT NOT NULL,
  merchant_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  device_id TEXT NOT NULL REFERENCES ocde_devices(id) ON DELETE RESTRICT,
  installation_id TEXT NOT NULL,
  public_key_fingerprint_sha256 TEXT NOT NULL
    CHECK (length(public_key_fingerprint_sha256) = 64),
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'REVOKED')),
  approved_by_admin_id TEXT NOT NULL REFERENCES ocde_admin_users(id),
  approved_at_epoch_ms INTEGER NOT NULL CHECK (approved_at_epoch_ms > 0),
  revoked_by_admin_id TEXT REFERENCES ocde_admin_users(id),
  revoked_at_epoch_ms INTEGER,
  created_at_epoch_ms INTEGER NOT NULL CHECK (created_at_epoch_ms > 0),
  FOREIGN KEY (licence_id, merchant_id, store_id)
    REFERENCES ocde_licences(id, merchant_id, store_id) ON DELETE RESTRICT,
  UNIQUE (device_id),
  UNIQUE (installation_id),
  CHECK (
    (status = 'ACTIVE' AND revoked_at_epoch_ms IS NULL)
    OR
    (status = 'REVOKED' AND revoked_at_epoch_ms IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS index_ocde_licence_installations_store_status
  ON ocde_licence_installations(merchant_id, store_id, status);

-- Every binding is explicit Application Owner approval. The installation and device
-- must already be approved and cryptographically bound to the same store and key.
CREATE TRIGGER IF NOT EXISTS ocde_licence_installation_requires_active_entitlement
BEFORE INSERT ON ocde_licence_installations
FOR EACH ROW
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM ocde_licences l
    WHERE l.id = NEW.licence_id
      AND l.merchant_id = NEW.merchant_id
      AND l.store_id = NEW.store_id
      AND l.status = 'ACTIVE'
      AND (l.term_mode = 'PERPETUAL' OR l.expires_at_epoch_ms > NEW.approved_at_epoch_ms)
  ) THEN RAISE(ABORT, 'OCDE_LICENCE_NOT_ACTIVE') END;

  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM ocde_devices d
    WHERE d.id = NEW.device_id
      AND d.merchant_id = NEW.merchant_id
      AND d.store_id = NEW.store_id
      AND d.installation_id = NEW.installation_id
      AND d.public_key_fingerprint_sha256 = NEW.public_key_fingerprint_sha256
      AND d.status = 'APPROVED'
      AND d.suspended_at_epoch_ms IS NULL
  ) THEN RAISE(ABORT, 'OCDE_LICENCE_INSTALLATION_DEVICE_MISMATCH') END;

  SELECT CASE WHEN (
    SELECT COUNT(*) FROM ocde_licence_installations li
    WHERE li.licence_id = NEW.licence_id
  ) >= (
    SELECT activation_limit FROM ocde_licences WHERE id = NEW.licence_id
  ) THEN RAISE(ABORT, 'OCDE_LICENCE_ACTIVATION_LIMIT_REACHED') END;

  SELECT CASE WHEN (
    SELECT COUNT(*) FROM ocde_devices d
    WHERE d.merchant_id = NEW.merchant_id AND d.store_id = NEW.store_id
      AND d.status IN ('APPROVED', 'REVOKED')
  ) > (
    SELECT activation_limit FROM ocde_licences WHERE id = NEW.licence_id
  ) THEN RAISE(ABORT, 'OCDE_TRUST_ROSTER_CAPACITY_EXCEEDED') END;
END;

-- Device revocation must also make its licence binding unusable, while retaining the
-- immutable binding row for signed revocation history and roster-cap accounting.
CREATE TRIGGER IF NOT EXISTS ocde_device_revocation_retires_licence_binding
AFTER UPDATE OF status ON ocde_devices
FOR EACH ROW
WHEN OLD.status <> 'REVOKED' AND NEW.status = 'REVOKED'
BEGIN
  UPDATE ocde_licence_installations
  SET status = 'REVOKED',
      revoked_by_admin_id = NEW.revoked_by_admin_id,
      revoked_at_epoch_ms = COALESCE(NEW.revoked_at_epoch_ms, NEW.updated_at_epoch_ms)
  WHERE device_id = NEW.id AND status = 'ACTIVE';
END;

CREATE TRIGGER IF NOT EXISTS ocde_licence_installation_identity_is_immutable
BEFORE UPDATE ON ocde_licence_installations
FOR EACH ROW
WHEN NEW.id IS NOT OLD.id
  OR NEW.licence_id IS NOT OLD.licence_id
  OR NEW.merchant_id IS NOT OLD.merchant_id
  OR NEW.store_id IS NOT OLD.store_id
  OR NEW.device_id IS NOT OLD.device_id
  OR NEW.installation_id IS NOT OLD.installation_id
  OR NEW.public_key_fingerprint_sha256 IS NOT OLD.public_key_fingerprint_sha256
  OR NEW.approved_by_admin_id IS NOT OLD.approved_by_admin_id
  OR NEW.approved_at_epoch_ms IS NOT OLD.approved_at_epoch_ms
  OR (OLD.status = 'REVOKED' AND NEW.status IS NOT OLD.status)
  OR (OLD.status = 'ACTIVE' AND NEW.status NOT IN ('ACTIVE', 'REVOKED'))
BEGIN
  SELECT RAISE(ABORT, 'OCDE_LICENCE_INSTALLATION_BINDING_IMMUTABLE');
END;

CREATE TABLE IF NOT EXISTS ocde_licence_audit_events (
  id TEXT PRIMARY KEY NOT NULL,
  licence_id TEXT NOT NULL REFERENCES ocde_licences(id) ON DELETE RESTRICT,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('ADMIN', 'SYSTEM')),
  actor_admin_id TEXT REFERENCES ocde_admin_users(id),
  action TEXT NOT NULL CHECK (action IN ('ISSUE', 'ACTIVATE', 'SUSPEND', 'REINSTATE', 'REVOKE', 'EXPIRE', 'RENEW')),
  purchase_reference TEXT,
  prior_status TEXT CHECK (prior_status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'REVOKED', 'EXPIRED')),
  resulting_status TEXT NOT NULL CHECK (resulting_status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'REVOKED', 'EXPIRED')),
  expected_state_version INTEGER NOT NULL CHECK (expected_state_version >= 1),
  resulting_state_version INTEGER NOT NULL CHECK (resulting_state_version >= 1),
  entitlement_version INTEGER NOT NULL CHECK (entitlement_version >= 1),
  idempotency_key TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 16 AND 128),
  request_fingerprint_sha256 TEXT NOT NULL
    CHECK (length(request_fingerprint_sha256) = 64),
  reason_code TEXT,
  created_at_epoch_ms INTEGER NOT NULL CHECK (created_at_epoch_ms > 0),
  UNIQUE (licence_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS index_ocde_licence_audit_timeline
  ON ocde_licence_audit_events(licence_id, created_at_epoch_ms);

CREATE INDEX IF NOT EXISTS index_ocde_licence_audit_purchase_reference
  ON ocde_licence_audit_events(purchase_reference)
  WHERE purchase_reference IS NOT NULL;

-- A retry with the same key/fingerprint reads this immutable receipt. A conflicting
-- payload using the same key must return HTTP 409; the unique index prevents double apply.
CREATE TRIGGER IF NOT EXISTS ocde_licence_audit_events_append_only_update
BEFORE UPDATE ON ocde_licence_audit_events
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'OCDE_LICENCE_AUDIT_APPEND_ONLY');
END;

CREATE TRIGGER IF NOT EXISTS ocde_licence_audit_events_append_only_delete
BEFORE DELETE ON ocde_licence_audit_events
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'OCDE_LICENCE_AUDIT_APPEND_ONLY');
END;

-- Licence identifiers, purchase references, tenant/store binding, scope profile,
-- initial issuance time and the finite roster cap never change.
CREATE TRIGGER IF NOT EXISTS ocde_licence_identity_is_immutable
BEFORE UPDATE ON ocde_licences
FOR EACH ROW
WHEN NEW.id IS NOT OLD.id
  OR NEW.purchase_reference IS NOT OLD.purchase_reference
  OR NEW.merchant_id IS NOT OLD.merchant_id
  OR NEW.store_id IS NOT OLD.store_id
  OR NEW.scope_profile IS NOT OLD.scope_profile
  OR NEW.activation_limit IS NOT OLD.activation_limit
  OR NEW.issued_at_epoch_ms IS NOT OLD.issued_at_epoch_ms
  OR NEW.activation_deadline_at_epoch_ms IS NOT OLD.activation_deadline_at_epoch_ms
  OR NEW.created_by_admin_id IS NOT OLD.created_by_admin_id
BEGIN
  SELECT RAISE(ABORT, 'OCDE_LICENCE_IDENTITY_IMMUTABLE');
END;

CREATE TRIGGER IF NOT EXISTS ocde_licence_state_transition_guard
BEFORE UPDATE ON ocde_licences
FOR EACH ROW
WHEN NEW.id IS OLD.id
  AND NEW.purchase_reference IS OLD.purchase_reference
  AND NEW.merchant_id IS OLD.merchant_id
  AND NEW.store_id IS OLD.store_id
  AND NEW.scope_profile IS OLD.scope_profile
  AND NEW.activation_limit IS OLD.activation_limit
  AND NEW.issued_at_epoch_ms IS OLD.issued_at_epoch_ms
  AND NEW.activation_deadline_at_epoch_ms IS OLD.activation_deadline_at_epoch_ms
  AND NEW.created_by_admin_id IS OLD.created_by_admin_id
  AND (
    OLD.status = 'REVOKED'
    OR (NEW.status IS NOT OLD.status AND NOT (
      (OLD.status = 'PENDING' AND NEW.status IN ('ACTIVE', 'SUSPENDED', 'REVOKED', 'EXPIRED'))
      OR (OLD.status = 'ACTIVE' AND NEW.status IN ('SUSPENDED', 'REVOKED', 'EXPIRED'))
      OR (OLD.status = 'SUSPENDED' AND NEW.status IN ('ACTIVE', 'REVOKED', 'EXPIRED'))
      OR (OLD.status = 'EXPIRED' AND NEW.status IN ('ACTIVE', 'REVOKED'))
    ))
    OR NEW.state_version <> OLD.state_version + 1
    OR (
      (NEW.term_mode IS NOT OLD.term_mode OR NEW.expires_at_epoch_ms IS NOT OLD.expires_at_epoch_ms)
      AND NEW.entitlement_version <> OLD.entitlement_version + 1
    )
    OR (
      NEW.term_mode IS OLD.term_mode AND NEW.expires_at_epoch_ms IS OLD.expires_at_epoch_ms
      AND NEW.entitlement_version <> OLD.entitlement_version
    )
  )
BEGIN
  SELECT RAISE(ABORT, 'OCDE_LICENCE_STATE_TRANSITION_INVALID');
END;

CREATE TRIGGER IF NOT EXISTS ocde_licence_revocation_is_permanent
BEFORE UPDATE OF status ON ocde_licences
FOR EACH ROW
WHEN OLD.status = 'REVOKED' AND NEW.status IS NOT OLD.status
BEGIN
  SELECT RAISE(ABORT, 'OCDE_LICENCE_REVOKED_TERMINAL');
END;

CREATE TRIGGER IF NOT EXISTS ocde_licence_roster_limit_matches_existing_trust_protocol
BEFORE INSERT ON ocde_licences
FOR EACH ROW
WHEN NEW.activation_limit <> 128
BEGIN
  SELECT RAISE(ABORT, 'OCDE_LICENCE_ROSTER_LIMIT_UNSUPPORTED');
END;


-- Keep device approval consistent with the trust-snapshot generator's existing 128-row
-- ceiling. Check the current roster in the same SQLite write that approves the next device;
-- racing approvals cannot both consume the final slot.
CREATE TRIGGER IF NOT EXISTS ocde_device_approval_enforces_trust_roster_limit
BEFORE UPDATE OF status ON ocde_devices
FOR EACH ROW
WHEN OLD.status <> 'APPROVED'
  AND NEW.status = 'APPROVED'
  AND (
    SELECT COUNT(*) FROM ocde_devices existing
    WHERE existing.merchant_id = NEW.merchant_id
      AND existing.store_id = NEW.store_id
      AND existing.status IN ('APPROVED', 'REVOKED')
  ) >= 128
BEGIN
  SELECT RAISE(ABORT, 'OCDE_TRUST_ROSTER_CAPACITY_EXCEEDED');
END;
