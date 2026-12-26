-- STAGED ONLY: apply after staged migration 0006_immutable_policy_revisions.sql.
-- This migration adds one-time Owner Admin account recovery without changing
-- the existing 12-table production schema or applying any live D1 operation.

CREATE TABLE admin_recovery_tokens (
  id TEXT PRIMARY KEY
    CHECK (length(trim(id)) BETWEEN 1 AND 128),
  token_hash TEXT NOT NULL UNIQUE
    CHECK (
      length(token_hash) = 64 AND
      token_hash NOT GLOB '*[^0-9a-f]*'
    ),
  email_hash TEXT NOT NULL
    CHECK (
      length(email_hash) = 64 AND
      email_hash NOT GLOB '*[^0-9a-f]*'
    ),
  request_ip_hash TEXT NOT NULL
    CHECK (
      length(request_ip_hash) = 64 AND
      request_ip_hash NOT GLOB '*[^0-9a-f]*'
    ),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  claimed_at TEXT,
  claim_expires_at TEXT,
  recovery_id_hash TEXT UNIQUE
    CHECK (
      recovery_id_hash IS NULL OR (
        length(recovery_id_hash) = 64 AND
        recovery_id_hash NOT GLOB '*[^0-9a-f]*'
      )
    ),
  pending_totp_secret_encrypted TEXT,
  pending_totp_secret_nonce TEXT,
  failed_attempts INTEGER NOT NULL DEFAULT 0
    CHECK (failed_attempts BETWEEN 0 AND 5),
  completion_id TEXT UNIQUE,
  completed_at TEXT,
  revoked_at TEXT,
  CHECK (expires_at > created_at),
  CHECK (
    (claimed_at IS NULL AND claim_expires_at IS NULL AND recovery_id_hash IS NULL
      AND pending_totp_secret_encrypted IS NULL AND pending_totp_secret_nonce IS NULL)
    OR
    (claimed_at IS NOT NULL AND claim_expires_at IS NOT NULL AND recovery_id_hash IS NOT NULL
      AND pending_totp_secret_encrypted IS NOT NULL AND pending_totp_secret_nonce IS NOT NULL)
    OR
    (completed_at IS NOT NULL AND recovery_id_hash IS NOT NULL
      AND pending_totp_secret_encrypted IS NULL AND pending_totp_secret_nonce IS NULL)
  )
);

-- Only one live email link or claimed recovery challenge may exist at a time.
-- A new request revokes any previous pending row before inserting the next one.
CREATE UNIQUE INDEX idx_admin_recovery_single_open
  ON admin_recovery_tokens((1))
  WHERE completed_at IS NULL AND revoked_at IS NULL;

CREATE INDEX idx_admin_recovery_expiry
  ON admin_recovery_tokens(expires_at, completed_at, revoked_at);

CREATE INDEX idx_admin_recovery_claim_expiry
  ON admin_recovery_tokens(claim_expires_at, completed_at, revoked_at);
