-- Phase 06: owner-controlled enrollment challenge binding and atomic claim identity.
-- Administrative metadata only. No operational stock, transaction or finance data.

ALTER TABLE ocde_devices ADD COLUMN installation_id TEXT;

ALTER TABLE ocde_enrollment_invites ADD COLUMN claim_id TEXT;
ALTER TABLE ocde_enrollment_invites ADD COLUMN claimed_by_device_id TEXT;

ALTER TABLE ocde_device_challenges ADD COLUMN purpose TEXT NOT NULL DEFAULT 'CREDENTIAL'
  CHECK (purpose IN ('CREDENTIAL', 'ENROLLMENT_CLAIM', 'ENROLLMENT_STATUS'));
ALTER TABLE ocde_device_challenges ADD COLUMN invitation_token_hash TEXT;
ALTER TABLE ocde_device_challenges ADD COLUMN installation_id TEXT;
ALTER TABLE ocde_device_challenges ADD COLUMN public_key_fingerprint_sha256 TEXT;
ALTER TABLE ocde_device_challenges ADD COLUMN public_key_spki_b64 TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS index_ocde_invites_claim_id
  ON ocde_enrollment_invites(claim_id) WHERE claim_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS index_ocde_device_challenges_purpose_expiry
  ON ocde_device_challenges(purpose, expires_at_epoch_ms);
