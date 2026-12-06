-- Phase 08.2: idempotent device credential renewal receipts and attributable lifecycle audits.
-- This migration stores control-plane metadata only; it adds no operational POS data.

ALTER TABLE ocde_devices ADD COLUMN credential_challenge_id TEXT;
ALTER TABLE ocde_devices ADD COLUMN credential_expires_at_epoch_seconds INTEGER;

-- A serial may belong to only one current device identity. Historical serials are represented
-- by append-only audit rows; the current-device table cannot hold a conflicting active serial.
CREATE UNIQUE INDEX IF NOT EXISTS index_ocde_devices_unique_credential_serial
  ON ocde_devices(credential_serial)
  WHERE credential_serial IS NOT NULL;

ALTER TABLE ocde_admin_audit_events ADD COLUMN actor_type TEXT NOT NULL DEFAULT 'ADMIN'
  CHECK (actor_type IN ('ADMIN', 'DEVICE', 'SYSTEM'));
ALTER TABLE ocde_admin_audit_events ADD COLUMN actor_device_id TEXT
  REFERENCES ocde_devices(id);
ALTER TABLE ocde_admin_audit_events ADD COLUMN reason_code TEXT;
ALTER TABLE ocde_admin_audit_events ADD COLUMN credential_serial TEXT;
ALTER TABLE ocde_admin_audit_events ADD COLUMN authority_epoch INTEGER;

-- An authority epoch change invalidates the old credential and its idempotency receipt.
-- Preserve the old serial/version as revocation evidence, but never replay its JWS.
CREATE TRIGGER IF NOT EXISTS ocde_store_epoch_clear_credential_retry
AFTER UPDATE OF authority_epoch ON ocde_stores
FOR EACH ROW
WHEN OLD.authority_epoch IS NOT NEW.authority_epoch
BEGIN
  UPDATE ocde_devices
  SET credential_jws = NULL,
      credential_expires_at_epoch_seconds = NULL,
      credential_challenge_id = NULL,
      updated_at_epoch_ms = NEW.updated_at_epoch_ms
  WHERE store_id = NEW.id AND merchant_id = NEW.merchant_id
    AND status = 'APPROVED';
END;

-- The Android verifier profile uses lowercase SHA-256 hex. Legacy enrollment rows used
-- unpadded Base64URL; the runtime migration validates and normalizes only matching SPKI hashes.
CREATE TRIGGER IF NOT EXISTS ocde_device_public_key_fingerprint_trust_version
AFTER UPDATE OF public_key_fingerprint_sha256 ON ocde_devices
FOR EACH ROW
WHEN OLD.public_key_fingerprint_sha256 IS NOT NEW.public_key_fingerprint_sha256
BEGIN
  UPDATE ocde_stores
  SET trust_version = trust_version + 1,
      updated_at_epoch_ms = NEW.updated_at_epoch_ms
  WHERE id = NEW.store_id AND merchant_id = NEW.merchant_id;
END;
