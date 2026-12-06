-- Phase 08.3: durable signed-revocation metadata for issuer-issued trust snapshots.
-- Control-plane identity metadata only; no operational POS, stock or transaction data.

ALTER TABLE ocde_devices ADD COLUMN revocation_reason_code TEXT;
ALTER TABLE ocde_devices ADD COLUMN revocation_version INTEGER;
ALTER TABLE ocde_devices ADD COLUMN revocation_effective_at_epoch_ms INTEGER;

-- Preserve already-revoked devices without inventing a historical reason. The explicit
-- LEGACY_* value states that the original reason was not captured by the earlier schema.
UPDATE ocde_devices
SET revocation_reason_code = 'LEGACY_REVOCATION_REASON_UNRECORDED',
    revocation_version = MAX(1, COALESCE((
      SELECT s.trust_version FROM ocde_stores s
      WHERE s.id = ocde_devices.store_id AND s.merchant_id = ocde_devices.merchant_id
    ), 1)),
    revocation_effective_at_epoch_ms = COALESCE(revoked_at_epoch_ms, updated_at_epoch_ms)
WHERE status = 'REVOKED';

CREATE INDEX index_ocde_devices_store_revocation_version
  ON ocde_devices(merchant_id, store_id, revocation_version);

-- Revocation is permanent. An Owner may replace/re-enrol the device, but cannot silently
-- reactivate the same revoked identity or mutate its signed reason/version/effective time.
CREATE TRIGGER ocde_device_revocation_is_immutable
BEFORE UPDATE OF status, revocation_reason_code, revocation_version,
  revocation_effective_at_epoch_ms ON ocde_devices
FOR EACH ROW
WHEN OLD.status = 'REVOKED' AND (
  NEW.status <> 'REVOKED'
  OR NEW.revocation_reason_code IS NOT OLD.revocation_reason_code
  OR NEW.revocation_version IS NOT OLD.revocation_version
  OR NEW.revocation_effective_at_epoch_ms IS NOT OLD.revocation_effective_at_epoch_ms
)
BEGIN
  SELECT RAISE(ABORT, 'OCDE_DEVICE_REVOCATION_IS_IMMUTABLE');
END;

-- New revocations must carry a bounded reason code, issuer version and effective time,
-- as well as the existing device serial and canonical SPKI SHA-256 binding.
CREATE TRIGGER ocde_device_revocation_requires_statement_metadata
BEFORE UPDATE OF status ON ocde_devices
FOR EACH ROW
WHEN NEW.status = 'REVOKED' AND OLD.status <> 'REVOKED' AND (
  NEW.revocation_reason_code IS NULL
  OR NEW.revocation_reason_code NOT IN (
    'OWNER_REVOKED_TERMINAL',
    'DEVICE_LOST',
    'DEVICE_REPLACED',
    'SECURITY_COMPROMISE',
    'POLICY_VIOLATION',
    'LEGACY_REVOCATION_REASON_UNRECORDED'
  )
  OR NEW.revocation_version IS NULL OR NEW.revocation_version < 1
  OR NEW.revocation_effective_at_epoch_ms IS NULL OR NEW.revocation_effective_at_epoch_ms < 1
  OR (NEW.credential_version > 0 AND (
    NEW.credential_serial IS NULL OR length(NEW.credential_serial) NOT BETWEEN 32 AND 64
  ))
  OR NEW.public_key_fingerprint_sha256 IS NULL
  OR length(NEW.public_key_fingerprint_sha256) <> 64
)
BEGIN
  SELECT RAISE(ABORT, 'OCDE_SIGNED_REVOCATION_METADATA_REQUIRED');
END;
