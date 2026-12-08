-- Prompt 09: one-time activation challenge metadata and bounded abuse controls.
-- No payment provider, purchase evidence store, checkout, POS data or customer data is added.
-- Apply only after separate Cloudflare/D1 authorization.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS ocde_activation_challenges (
  activation_reference TEXT PRIMARY KEY NOT NULL
    CHECK (
      length(activation_reference) = 30
      AND substr(activation_reference, 1, 8) = 'BTP-ACT-'
      AND substr(activation_reference, 9) NOT GLOB '*[^A-Za-z0-9_-]*'
    ),
  licence_id TEXT NOT NULL,
  merchant_id TEXT NOT NULL,
  secret_hash_sha256 TEXT NOT NULL
    CHECK (
      length(secret_hash_sha256) = 64
      AND secret_hash_sha256 NOT GLOB '*[^0-9a-f]*'
    ),
  status TEXT NOT NULL
    CHECK (status IN ('ISSUED', 'REDEEMED', 'REVOKED', 'EXPIRED', 'SUPERSEDED')),
  issued_by_admin_id TEXT NOT NULL REFERENCES ocde_admin_users(id) ON DELETE RESTRICT,
  issued_at_epoch_ms INTEGER NOT NULL CHECK (issued_at_epoch_ms > 0),
  expires_at_epoch_ms INTEGER NOT NULL CHECK (expires_at_epoch_ms > issued_at_epoch_ms),
  redemption_count INTEGER NOT NULL DEFAULT 0 CHECK (redemption_count IN (0, 1)),
  redeemed_at_epoch_ms INTEGER,
  revoked_by_admin_id TEXT REFERENCES ocde_admin_users(id) ON DELETE RESTRICT,
  revoked_at_epoch_ms INTEGER,
  superseded_at_epoch_ms INTEGER,
  supersedes_activation_reference TEXT
    REFERENCES ocde_activation_challenges(activation_reference) ON DELETE RESTRICT,
  created_at_epoch_ms INTEGER NOT NULL CHECK (created_at_epoch_ms > 0),
  updated_at_epoch_ms INTEGER NOT NULL CHECK (updated_at_epoch_ms >= created_at_epoch_ms),
  FOREIGN KEY (licence_id, merchant_id)
    REFERENCES ocde_licences(id, merchant_id) ON DELETE RESTRICT,
  CHECK (
    (status = 'REDEEMED' AND redemption_count = 1 AND redeemed_at_epoch_ms IS NOT NULL
      AND revoked_at_epoch_ms IS NULL AND superseded_at_epoch_ms IS NULL)
    OR
    (status <> 'REDEEMED' AND redemption_count = 0 AND redeemed_at_epoch_ms IS NULL)
  ),
  CHECK (
    (status = 'REVOKED' AND revoked_by_admin_id IS NOT NULL AND revoked_at_epoch_ms IS NOT NULL)
    OR
    (status <> 'REVOKED' AND revoked_by_admin_id IS NULL AND revoked_at_epoch_ms IS NULL)
  ),
  CHECK (
    (status = 'SUPERSEDED' AND superseded_at_epoch_ms IS NOT NULL)
    OR
    (status <> 'SUPERSEDED' AND superseded_at_epoch_ms IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS index_ocde_activation_one_issued_per_licence
  ON ocde_activation_challenges(licence_id)
  WHERE status = 'ISSUED';

CREATE INDEX IF NOT EXISTS index_ocde_activation_licence_timeline
  ON ocde_activation_challenges(licence_id, issued_at_epoch_ms);

CREATE INDEX IF NOT EXISTS index_ocde_activation_expiry
  ON ocde_activation_challenges(status, expires_at_epoch_ms);

CREATE TABLE IF NOT EXISTS ocde_activation_rate_limits (
  rate_key_hash TEXT PRIMARY KEY NOT NULL
    CHECK (
      length(rate_key_hash) = 64
      AND rate_key_hash NOT GLOB '*[^0-9a-f]*'
    ),
  window_start_epoch_ms INTEGER NOT NULL CHECK (window_start_epoch_ms > 0),
  attempt_count INTEGER NOT NULL CHECK (attempt_count > 0),
  updated_at_epoch_ms INTEGER NOT NULL CHECK (updated_at_epoch_ms >= window_start_epoch_ms)
);

CREATE INDEX IF NOT EXISTS index_ocde_activation_rate_limit_window
  ON ocde_activation_rate_limits(window_start_epoch_ms);

CREATE TRIGGER IF NOT EXISTS ocde_activation_challenge_requires_application_owner
BEFORE INSERT ON ocde_activation_challenges
FOR EACH ROW
WHEN NOT EXISTS (
  SELECT 1 FROM ocde_admin_users admin
  WHERE admin.id = NEW.issued_by_admin_id
    AND admin.role = 'PLATFORM_ADMIN'
    AND admin.status = 'ACTIVE'
)
BEGIN
  SELECT RAISE(ABORT, 'OCDE_ACTIVATION_ISSUER_APPLICATION_OWNER_REQUIRED');
END;

-- A challenge is immutable except for one terminal transition from ISSUED.
-- The secret itself is never persisted; only its SHA-256 digest is stored.
CREATE TRIGGER IF NOT EXISTS ocde_activation_challenge_state_guard
BEFORE UPDATE ON ocde_activation_challenges
FOR EACH ROW
WHEN
  NEW.activation_reference IS NOT OLD.activation_reference
  OR NEW.licence_id IS NOT OLD.licence_id
  OR NEW.merchant_id IS NOT OLD.merchant_id
  OR NEW.secret_hash_sha256 IS NOT OLD.secret_hash_sha256
  OR NEW.issued_by_admin_id IS NOT OLD.issued_by_admin_id
  OR NEW.issued_at_epoch_ms IS NOT OLD.issued_at_epoch_ms
  OR NEW.expires_at_epoch_ms IS NOT OLD.expires_at_epoch_ms
  OR NEW.supersedes_activation_reference IS NOT OLD.supersedes_activation_reference
  OR NEW.created_at_epoch_ms IS NOT OLD.created_at_epoch_ms
  OR OLD.status <> 'ISSUED'
  OR NEW.status NOT IN ('REDEEMED', 'REVOKED', 'EXPIRED', 'SUPERSEDED')
  OR (
    NEW.status = 'REDEEMED'
    AND (
      NEW.redemption_count <> 1
      OR NEW.redeemed_at_epoch_ms IS NULL
      OR NEW.redeemed_at_epoch_ms >= NEW.expires_at_epoch_ms
      OR NEW.revoked_by_admin_id IS NOT NULL
      OR NEW.revoked_at_epoch_ms IS NOT NULL
      OR NEW.superseded_at_epoch_ms IS NOT NULL
    )
  )
  OR (
    NEW.status = 'REVOKED'
    AND (
      NEW.redemption_count <> 0
      OR NEW.redeemed_at_epoch_ms IS NOT NULL
      OR NEW.revoked_by_admin_id IS NULL
      OR NEW.revoked_at_epoch_ms IS NULL
      OR NOT EXISTS (
        SELECT 1 FROM ocde_admin_users admin
        WHERE admin.id = NEW.revoked_by_admin_id
          AND admin.role = 'PLATFORM_ADMIN'
          AND admin.status = 'ACTIVE'
      )
    )
  )
  OR (
    NEW.status = 'EXPIRED'
    AND (
      NEW.redemption_count <> 0
      OR NEW.redeemed_at_epoch_ms IS NOT NULL
      OR NEW.updated_at_epoch_ms < NEW.expires_at_epoch_ms
    )
  )
  OR (
    NEW.status = 'SUPERSEDED'
    AND (
      NEW.redemption_count <> 0
      OR NEW.redeemed_at_epoch_ms IS NOT NULL
      OR NEW.superseded_at_epoch_ms IS NULL
    )
  )
BEGIN
  SELECT RAISE(ABORT, 'OCDE_ACTIVATION_CHALLENGE_TRANSITION_INVALID');
END;

CREATE TRIGGER IF NOT EXISTS ocde_activation_challenge_append_only_delete
BEFORE DELETE ON ocde_activation_challenges
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'OCDE_ACTIVATION_CHALLENGE_DELETE_FORBIDDEN');
END;
