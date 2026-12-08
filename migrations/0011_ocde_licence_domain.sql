-- Prompt 08: explicit, metadata-only licence domain.
-- No POS products, stock, inventory snapshots, transactions, receipts or customer data.
-- The migration is source only. Do not apply it to Preview/Production D1 without separate approval.
--
-- Commercial choices are supplied explicitly by the Application Owner:
-- - expiry policy and optional fixed expiry;
-- - activation-deadline policy and optional fixed deadline;
-- - one or more explicit store grants within one merchant;
-- - one or both permitted read scopes per store grant;
-- - a finite installation allowance per store grant and its counting mode.
--
-- The existing 128-device trust-snapshot ceiling is a technical upper bound only.
-- It is not a default, product tier, or automatically granted commercial allowance.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS ocde_licences (
  id TEXT PRIMARY KEY NOT NULL
    CHECK (substr(id, 1, 8) = 'BTP-LIC-' AND length(id) = 44),
  purchase_reference TEXT NOT NULL
    CHECK (length(trim(purchase_reference)) BETWEEN 1 AND 200),
  merchant_id TEXT NOT NULL REFERENCES ocde_merchants(id) ON DELETE RESTRICT,
  expiry_policy TEXT NOT NULL
    CHECK (expiry_policy IN ('FIXED_EXPIRY', 'NO_EXPIRY')),
  expires_at_epoch_ms INTEGER,
  activation_deadline_policy TEXT NOT NULL
    CHECK (activation_deadline_policy IN ('FIXED_DEADLINE', 'NO_DEADLINE')),
  activation_deadline_at_epoch_ms INTEGER,
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'REVOKED', 'EXPIRED')),
  state_version INTEGER NOT NULL DEFAULT 1 CHECK (state_version >= 1),
  issued_at_epoch_ms INTEGER NOT NULL CHECK (issued_at_epoch_ms > 0),
  activated_at_epoch_ms INTEGER,
  suspended_at_epoch_ms INTEGER,
  suspension_reason_code TEXT,
  revoked_at_epoch_ms INTEGER,
  revocation_reason_code TEXT,
  expired_at_epoch_ms INTEGER,
  created_by_admin_id TEXT NOT NULL REFERENCES ocde_admin_users(id) ON DELETE RESTRICT,
  updated_by_admin_id TEXT REFERENCES ocde_admin_users(id) ON DELETE RESTRICT,
  created_at_epoch_ms INTEGER NOT NULL CHECK (created_at_epoch_ms > 0),
  updated_at_epoch_ms INTEGER NOT NULL CHECK (updated_at_epoch_ms > 0),
  UNIQUE (id, merchant_id),
  CHECK (
    (expiry_policy = 'FIXED_EXPIRY'
      AND expires_at_epoch_ms IS NOT NULL
      AND expires_at_epoch_ms > issued_at_epoch_ms)
    OR
    (expiry_policy = 'NO_EXPIRY' AND expires_at_epoch_ms IS NULL)
  ),
  CHECK (
    (activation_deadline_policy = 'FIXED_DEADLINE'
      AND activation_deadline_at_epoch_ms IS NOT NULL
      AND activation_deadline_at_epoch_ms > issued_at_epoch_ms)
    OR
    (activation_deadline_policy = 'NO_DEADLINE'
      AND activation_deadline_at_epoch_ms IS NULL)
  ),
  CHECK (
    expiry_policy <> 'FIXED_EXPIRY'
    OR activation_deadline_policy <> 'FIXED_DEADLINE'
    OR activation_deadline_at_epoch_ms <= expires_at_epoch_ms
  )
);

CREATE INDEX IF NOT EXISTS index_ocde_licences_merchant_status
  ON ocde_licences(merchant_id, status);

CREATE INDEX IF NOT EXISTS index_ocde_licences_purchase_reference
  ON ocde_licences(purchase_reference);

CREATE INDEX IF NOT EXISTS index_ocde_licences_expiry
  ON ocde_licences(status, expiry_policy, expires_at_epoch_ms);

-- A licence belongs to one merchant. Store coverage is represented only by explicit
-- owner-created grants; there is no automatic merchant-wide or sibling-store access.
-- Multiple candidate licences are representable, but runtime resolution must fail closed
-- when more than one active licence covers the same requested store.
CREATE TABLE IF NOT EXISTS ocde_licence_store_grants (
  licence_id TEXT NOT NULL,
  merchant_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  max_installations_per_store INTEGER NOT NULL
    CHECK (max_installations_per_store BETWEEN 1 AND 128),
  installation_counting_mode TEXT NOT NULL
    CHECK (installation_counting_mode IN ('ACTIVE_BINDINGS', 'LIFETIME_BINDINGS')),
  created_by_admin_id TEXT NOT NULL REFERENCES ocde_admin_users(id) ON DELETE RESTRICT,
  created_at_epoch_ms INTEGER NOT NULL CHECK (created_at_epoch_ms > 0),
  PRIMARY KEY (licence_id, merchant_id, store_id),
  FOREIGN KEY (licence_id, merchant_id)
    REFERENCES ocde_licences(id, merchant_id) ON DELETE RESTRICT,
  FOREIGN KEY (merchant_id, store_id)
    REFERENCES ocde_stores(merchant_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS index_ocde_licence_store_grants_store
  ON ocde_licence_store_grants(merchant_id, store_id, licence_id);

CREATE TABLE IF NOT EXISTS ocde_licence_store_scopes (
  licence_id TEXT NOT NULL,
  merchant_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  scope TEXT NOT NULL
    CHECK (scope IN ('READ_INVENTORY', 'READ_TRANSACTIONS')),
  created_by_admin_id TEXT NOT NULL REFERENCES ocde_admin_users(id) ON DELETE RESTRICT,
  created_at_epoch_ms INTEGER NOT NULL CHECK (created_at_epoch_ms > 0),
  PRIMARY KEY (licence_id, merchant_id, store_id, scope),
  FOREIGN KEY (licence_id, merchant_id, store_id)
    REFERENCES ocde_licence_store_grants(licence_id, merchant_id, store_id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS index_ocde_licence_store_scopes_lookup
  ON ocde_licence_store_scopes(merchant_id, store_id, scope);

CREATE TABLE IF NOT EXISTS ocde_licence_installations (
  id TEXT PRIMARY KEY NOT NULL,
  licence_id TEXT NOT NULL,
  merchant_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  device_id TEXT NOT NULL REFERENCES ocde_devices(id) ON DELETE RESTRICT,
  installation_id TEXT NOT NULL,
  public_key_fingerprint_sha256 TEXT NOT NULL
    CHECK (
      length(public_key_fingerprint_sha256) = 64
      AND public_key_fingerprint_sha256 NOT GLOB '*[^0-9a-f]*'
    ),
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'REVOKED')),
  approved_by_admin_id TEXT NOT NULL REFERENCES ocde_admin_users(id) ON DELETE RESTRICT,
  approved_at_epoch_ms INTEGER NOT NULL CHECK (approved_at_epoch_ms > 0),
  revoked_by_admin_id TEXT REFERENCES ocde_admin_users(id) ON DELETE RESTRICT,
  revoked_at_epoch_ms INTEGER,
  created_at_epoch_ms INTEGER NOT NULL CHECK (created_at_epoch_ms > 0),
  FOREIGN KEY (licence_id, merchant_id, store_id)
    REFERENCES ocde_licence_store_grants(licence_id, merchant_id, store_id)
    ON DELETE RESTRICT,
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

CREATE TABLE IF NOT EXISTS ocde_licence_audit_events (
  id TEXT PRIMARY KEY NOT NULL,
  licence_id TEXT NOT NULL REFERENCES ocde_licences(id) ON DELETE RESTRICT,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('ADMIN', 'SYSTEM')),
  actor_admin_id TEXT REFERENCES ocde_admin_users(id) ON DELETE RESTRICT,
  action TEXT NOT NULL
    CHECK (action IN ('ISSUE', 'ACTIVATE', 'SUSPEND', 'REVOKE', 'EXPIRE')),
  prior_status TEXT
    CHECK (prior_status IS NULL OR prior_status IN (
      'PENDING', 'ACTIVE', 'SUSPENDED', 'REVOKED', 'EXPIRED'
    )),
  resulting_status TEXT NOT NULL
    CHECK (resulting_status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'REVOKED', 'EXPIRED')),
  expected_state_version INTEGER NOT NULL CHECK (expected_state_version >= 0),
  resulting_state_version INTEGER NOT NULL CHECK (resulting_state_version >= 1),
  idempotency_key TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 16 AND 128),
  request_fingerprint_sha256 TEXT NOT NULL
    CHECK (
      length(request_fingerprint_sha256) = 64
      AND request_fingerprint_sha256 NOT GLOB '*[^0-9a-f]*'
    ),
  reason_code TEXT,
  created_at_epoch_ms INTEGER NOT NULL CHECK (created_at_epoch_ms > 0),
  CHECK (resulting_state_version = expected_state_version + 1),
  UNIQUE (licence_id, idempotency_key),
  UNIQUE (licence_id, expected_state_version, resulting_state_version)
);

CREATE INDEX IF NOT EXISTS index_ocde_licence_audit_timeline
  ON ocde_licence_audit_events(licence_id, created_at_epoch_ms);

-- Only an active Application Owner account may create or administer a licence grant.
CREATE TRIGGER IF NOT EXISTS ocde_licence_issue_requires_application_owner
BEFORE INSERT ON ocde_licences
FOR EACH ROW
WHEN NEW.status <> 'PENDING'
  OR NEW.state_version <> 1
  OR NOT EXISTS (
    SELECT 1 FROM ocde_admin_users admin
    WHERE admin.id = NEW.created_by_admin_id
      AND admin.role = 'PLATFORM_ADMIN'
      AND admin.status = 'ACTIVE'
  )
BEGIN
  SELECT RAISE(ABORT, 'OCDE_LICENCE_ISSUE_APPLICATION_OWNER_REQUIRED');
END;

CREATE TRIGGER IF NOT EXISTS ocde_licence_store_grant_requires_application_owner
BEFORE INSERT ON ocde_licence_store_grants
FOR EACH ROW
WHEN NOT EXISTS (
  SELECT 1 FROM ocde_admin_users admin
  WHERE admin.id = NEW.created_by_admin_id
    AND admin.role = 'PLATFORM_ADMIN'
    AND admin.status = 'ACTIVE'
)
BEGIN
  SELECT RAISE(ABORT, 'OCDE_LICENCE_STORE_GRANT_APPLICATION_OWNER_REQUIRED');
END;

CREATE TRIGGER IF NOT EXISTS ocde_licence_store_scope_requires_application_owner
BEFORE INSERT ON ocde_licence_store_scopes
FOR EACH ROW
WHEN NOT EXISTS (
  SELECT 1 FROM ocde_admin_users admin
  WHERE admin.id = NEW.created_by_admin_id
    AND admin.role = 'PLATFORM_ADMIN'
    AND admin.status = 'ACTIVE'
)
BEGIN
  SELECT RAISE(ABORT, 'OCDE_LICENCE_SCOPE_APPLICATION_OWNER_REQUIRED');
END;

-- Licence, store assignment and scope rows are immutable after creation.
-- Re-issuance or changing a grant requires an explicit separate entitlement record.
CREATE TRIGGER IF NOT EXISTS ocde_licence_identity_is_immutable
BEFORE UPDATE ON ocde_licences
FOR EACH ROW
WHEN NEW.id IS NOT OLD.id
  OR NEW.purchase_reference IS NOT OLD.purchase_reference
  OR NEW.merchant_id IS NOT OLD.merchant_id
  OR NEW.expiry_policy IS NOT OLD.expiry_policy
  OR NEW.expires_at_epoch_ms IS NOT OLD.expires_at_epoch_ms
  OR NEW.activation_deadline_policy IS NOT OLD.activation_deadline_policy
  OR NEW.activation_deadline_at_epoch_ms IS NOT OLD.activation_deadline_at_epoch_ms
  OR NEW.issued_at_epoch_ms IS NOT OLD.issued_at_epoch_ms
  OR NEW.created_by_admin_id IS NOT OLD.created_by_admin_id
BEGIN
  SELECT RAISE(ABORT, 'OCDE_LICENCE_IDENTITY_IMMUTABLE');
END;

CREATE TRIGGER IF NOT EXISTS ocde_licence_store_grant_immutable_update
BEFORE UPDATE ON ocde_licence_store_grants
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'OCDE_LICENCE_STORE_GRANT_IMMUTABLE');
END;

CREATE TRIGGER IF NOT EXISTS ocde_licence_store_grant_immutable_delete
BEFORE DELETE ON ocde_licence_store_grants
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'OCDE_LICENCE_STORE_GRANT_IMMUTABLE');
END;

CREATE TRIGGER IF NOT EXISTS ocde_licence_store_scope_append_only_update
BEFORE UPDATE ON ocde_licence_store_scopes
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'OCDE_LICENCE_SCOPE_APPEND_ONLY');
END;

CREATE TRIGGER IF NOT EXISTS ocde_licence_store_scope_append_only_delete
BEFORE DELETE ON ocde_licence_store_scopes
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'OCDE_LICENCE_SCOPE_APPEND_ONLY');
END;

-- A binding exists only after both the licence and the device are already approved.
-- This trigger performs the quota check within the same SQLite write transaction, so
-- concurrent inserts cannot both consume a final available slot.
CREATE TRIGGER IF NOT EXISTS ocde_licence_installation_requires_active_entitlement
BEFORE INSERT ON ocde_licence_installations
FOR EACH ROW
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM ocde_licences licence
    WHERE licence.id = NEW.licence_id
      AND licence.merchant_id = NEW.merchant_id
      AND licence.status = 'ACTIVE'
      AND (
        licence.expiry_policy = 'NO_EXPIRY'
        OR licence.expires_at_epoch_ms > NEW.approved_at_epoch_ms
      )
  ) THEN RAISE(ABORT, 'OCDE_LICENCE_NOT_ACTIVE') END;

  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM ocde_licence_store_scopes scope
    WHERE scope.licence_id = NEW.licence_id
      AND scope.merchant_id = NEW.merchant_id
      AND scope.store_id = NEW.store_id
  ) THEN RAISE(ABORT, 'OCDE_LICENCE_STORE_SCOPE_REQUIRED') END;

  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM ocde_devices device
    WHERE device.id = NEW.device_id
      AND device.merchant_id = NEW.merchant_id
      AND device.store_id = NEW.store_id
      AND device.installation_id = NEW.installation_id
      AND device.public_key_fingerprint_sha256 = NEW.public_key_fingerprint_sha256
      AND device.status = 'APPROVED'
      AND device.suspended_at_epoch_ms IS NULL
  ) THEN RAISE(ABORT, 'OCDE_LICENCE_INSTALLATION_DEVICE_MISMATCH') END;

  SELECT CASE WHEN (
    SELECT COUNT(*)
    FROM ocde_licence_installations binding
    JOIN ocde_licence_store_grants grant_row
      ON grant_row.licence_id = binding.licence_id
      AND grant_row.merchant_id = binding.merchant_id
      AND grant_row.store_id = binding.store_id
    WHERE binding.licence_id = NEW.licence_id
      AND binding.merchant_id = NEW.merchant_id
      AND binding.store_id = NEW.store_id
      AND (
        grant_row.installation_counting_mode = 'LIFETIME_BINDINGS'
        OR binding.status = 'ACTIVE'
      )
  ) >= (
    SELECT max_installations_per_store
    FROM ocde_licence_store_grants
    WHERE licence_id = NEW.licence_id
      AND merchant_id = NEW.merchant_id
      AND store_id = NEW.store_id
  ) THEN RAISE(ABORT, 'OCDE_LICENCE_INSTALLATION_LIMIT_REACHED') END;

  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM ocde_admin_users admin
    WHERE admin.id = NEW.approved_by_admin_id
      AND admin.role = 'PLATFORM_ADMIN'
      AND admin.status = 'ACTIVE'
  ) THEN RAISE(ABORT, 'OCDE_LICENCE_INSTALLATION_APPLICATION_OWNER_REQUIRED') END;
END;

-- A revoked device can no longer be used through a licence. The immutable binding
-- remains as provenance and is counted according to the explicitly chosen quota mode.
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
  OR (NEW.status = 'REVOKED' AND NEW.revoked_at_epoch_ms IS NULL)
BEGIN
  SELECT RAISE(ABORT, 'OCDE_LICENCE_INSTALLATION_BINDING_IMMUTABLE');
END;

-- Audit rows contain bounded control-plane metadata only. They never contain POS data,
-- activation secrets, private keys, device payloads or full signed credentials.
CREATE TRIGGER IF NOT EXISTS ocde_licence_audit_actor_is_authorized
BEFORE INSERT ON ocde_licence_audit_events
FOR EACH ROW
WHEN (
  NEW.actor_type = 'ADMIN'
  AND (
    NEW.actor_admin_id IS NULL
    OR NEW.action = 'EXPIRE'
    OR NOT EXISTS (
      SELECT 1 FROM ocde_admin_users admin
      WHERE admin.id = NEW.actor_admin_id
        AND admin.role = 'PLATFORM_ADMIN'
        AND admin.status = 'ACTIVE'
    )
  )
) OR (
  NEW.actor_type = 'SYSTEM'
  AND (NEW.actor_admin_id IS NOT NULL OR NEW.action <> 'EXPIRE')
) OR (
  NEW.action = 'ISSUE'
  AND (
    NEW.actor_type <> 'ADMIN'
    OR NEW.prior_status IS NOT NULL
    OR NEW.resulting_status <> 'PENDING'
    OR NEW.expected_state_version <> 0
    OR NEW.resulting_state_version <> 1
  )
) OR (
  NEW.action = 'ACTIVATE'
  AND (NEW.actor_type <> 'ADMIN' OR NEW.prior_status IS NOT 'PENDING' OR NEW.resulting_status IS NOT 'ACTIVE')
) OR (
  NEW.action = 'SUSPEND'
  AND (NEW.actor_type <> 'ADMIN' OR NEW.prior_status IS NULL OR NEW.prior_status NOT IN ('PENDING', 'ACTIVE') OR NEW.resulting_status IS NOT 'SUSPENDED')
) OR (
  NEW.action = 'REVOKE'
  AND (NEW.actor_type <> 'ADMIN' OR NEW.prior_status IS NULL OR NEW.prior_status NOT IN ('PENDING', 'ACTIVE', 'SUSPENDED') OR NEW.resulting_status IS NOT 'REVOKED')
) OR (
  NEW.action = 'EXPIRE'
  AND (NEW.actor_type <> 'SYSTEM' OR NEW.prior_status IS NULL OR NEW.prior_status NOT IN ('PENDING', 'ACTIVE', 'SUSPENDED') OR NEW.resulting_status IS NOT 'EXPIRED')
)
BEGIN
  SELECT RAISE(ABORT, 'OCDE_LICENCE_AUDIT_ACTOR_OR_TRANSITION_INVALID');
END;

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

-- State changes must have one matching immutable audit receipt and advance exactly
-- one state version. No reinstatement or renewal is inferred at this stage.
CREATE TRIGGER IF NOT EXISTS ocde_licence_state_transition_guard
BEFORE UPDATE ON ocde_licences
FOR EACH ROW
WHEN NEW.status IS OLD.status
  OR NEW.state_version <> OLD.state_version + 1
  OR (
    OLD.status = 'REVOKED'
    OR OLD.status = 'EXPIRED'
    OR NOT (
      (OLD.status = 'PENDING' AND NEW.status IN ('ACTIVE', 'SUSPENDED', 'REVOKED', 'EXPIRED'))
      OR (OLD.status = 'ACTIVE' AND NEW.status IN ('SUSPENDED', 'REVOKED', 'EXPIRED'))
      OR (OLD.status = 'SUSPENDED' AND NEW.status IN ('REVOKED', 'EXPIRED'))
    )
  )
  OR NOT EXISTS (
    SELECT 1 FROM ocde_licence_audit_events event
    WHERE event.licence_id = OLD.id
      AND event.expected_state_version = OLD.state_version
      AND event.resulting_state_version = NEW.state_version
      AND event.prior_status = OLD.status
      AND event.resulting_status = NEW.status
      AND (
        (OLD.status = 'PENDING' AND NEW.status = 'ACTIVE' AND event.action = 'ACTIVATE' AND event.actor_type = 'ADMIN')
        OR (OLD.status IN ('PENDING', 'ACTIVE') AND NEW.status = 'SUSPENDED' AND event.action = 'SUSPEND' AND event.actor_type = 'ADMIN')
        OR (OLD.status IN ('PENDING', 'ACTIVE', 'SUSPENDED') AND NEW.status = 'REVOKED' AND event.action = 'REVOKE' AND event.actor_type = 'ADMIN')
        OR (OLD.status IN ('PENDING', 'ACTIVE', 'SUSPENDED') AND NEW.status = 'EXPIRED' AND event.action = 'EXPIRE' AND event.actor_type = 'SYSTEM')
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
