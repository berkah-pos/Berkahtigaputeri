-- Phase 06: owner-controlled enrollment challenge binding and atomic claim identity.
-- Administrative metadata only. No operational stock, transaction or finance data.

ALTER TABLE ocde_devices ADD COLUMN installation_id TEXT;

ALTER TABLE ocde_enrollment_invites ADD COLUMN claim_id TEXT;
ALTER TABLE ocde_enrollment_invites ADD COLUMN claimed_by_device_id TEXT;

ALTER TABLE ocde_device_challenges ADD COLUMN purpose TEXT NOT NULL DEFAULT 'CREDENTIAL'
  CHECK (purpose IN ('CREDENTIAL', 'ENROLLMENT_STATUS'));
ALTER TABLE ocde_device_challenges ADD COLUMN installation_id TEXT;

-- A claim challenge exists before the device row is created, so it must not carry
-- a foreign key to ocde_devices. Its invitation FK is safe because the invite exists.
CREATE TABLE IF NOT EXISTS ocde_enrollment_claim_challenges (
  id TEXT PRIMARY KEY NOT NULL,
  device_id TEXT NOT NULL,
  nonce_hash TEXT NOT NULL,
  created_at_epoch_ms INTEGER NOT NULL,
  expires_at_epoch_ms INTEGER NOT NULL,
  consumed_at_epoch_ms INTEGER,
  invitation_token_hash TEXT NOT NULL REFERENCES ocde_enrollment_invites(token_hash) ON DELETE CASCADE,
  installation_id TEXT NOT NULL,
  public_key_fingerprint_sha256 TEXT NOT NULL,
  public_key_spki_b64 TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS index_ocde_enrollment_claim_challenges_device_expiry
  ON ocde_enrollment_claim_challenges(device_id, expires_at_epoch_ms);

CREATE UNIQUE INDEX IF NOT EXISTS index_ocde_invites_claim_id
  ON ocde_enrollment_invites(claim_id) WHERE claim_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS index_ocde_device_challenges_purpose_expiry
  ON ocde_device_challenges(purpose, expires_at_epoch_ms);
