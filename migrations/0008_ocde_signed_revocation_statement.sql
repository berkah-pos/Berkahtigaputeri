-- Phase 08.3: durable signed-revocation metadata for issuer-issued trust snapshots.
-- Control-plane identity metadata only; no operational POS, stock or transaction data.

ALTER TABLE ocde_devices ADD COLUMN revocation_reason_code TEXT;
ALTER TABLE ocde_devices ADD COLUMN revocation_version INTEGER;
ALTER TABLE ocde_devices ADD COLUMN revocation_effective_at_epoch_ms INTEGER;

-- Preserve already-revoked devices without inventing a historical reason. The explicit
-- LEGACY_* value states that the original reason was not captured by the earlier schema.
-- Every store with legacy revocations must have a non-zero trust version before the
-- signed snapshot is generated; otherwise a version-1 revocation would be rejected.
UPDATE ocde_stores
SET trust_version = MAX(trust_version, 1)
WHERE EXISTS (
  SELECT 1 FROM ocde_devices d
  WHERE d.merchant_id = ocde_stores.merchant_id
    AND d.store_id = ocde_stores.id
    AND d.status = 'REVOKED'
);

UPDATE ocde_devices
SET revocation_reason_code = 'LEGACY_REVOCATION_REASON_UNRECORDED',
    revocation_version = (
      SELECT s.trust_version FROM ocde_stores s
      WHERE s.id = ocde_devices.store_id AND s.merchant_id = ocde_devices.merchant_id
    ),
    revocation_effective_at_epoch_ms = COALESCE(revoked_at_epoch_ms, updated_at_epoch_ms)
WHERE status = 'REVOKED';

CREATE INDEX index_ocde_devices_store_revocation_version
  ON ocde_devices(merchant_id, store_id, revocation_version);

-- Revocation is permanent. An Owner may replace/re-enrol the device, but cannot silently
-- reactivate the same revoked identity or mutate its signed reason/version/effective time.
CREATE TRIGGER ocde_device_revocation_is_immutable
BEFORE UPDATE OF id, merchant_id, store_id, installation_id, status, device_role,
  authority_epoch, credential_serial, credential_version, public_key_fingerprint_sha256,
  revocation_reason_code, revocation_version, revocation_effective_at_epoch_ms,
  revoked_at_epoch_ms ON ocde_devices
FOR EACH ROW
WHEN OLD.status = 'REVOKED' AND (
  NEW.id IS NOT OLD.id
  OR NEW.merchant_id IS NOT OLD.merchant_id
  OR NEW.store_id IS NOT OLD.store_id
  OR NEW.installation_id IS NOT OLD.installation_id
  OR NEW.status <> 'REVOKED'
  OR NEW.device_role IS NOT OLD.device_role
  OR NEW.authority_epoch IS NOT OLD.authority_epoch
  OR NEW.credential_serial IS NOT OLD.credential_serial
  OR NEW.credential_version IS NOT OLD.credential_version
  OR NEW.public_key_fingerprint_sha256 IS NOT OLD.public_key_fingerprint_sha256
  OR NEW.revocation_reason_code IS NOT OLD.revocation_reason_code
  OR (OLD.revocation_version IS NOT NULL AND NEW.revocation_version IS NOT OLD.revocation_version)
  OR NEW.revocation_effective_at_epoch_ms IS NOT OLD.revocation_effective_at_epoch_ms
  OR NEW.revoked_at_epoch_ms IS NOT OLD.revoked_at_epoch_ms
)
BEGIN
  SELECT RAISE(ABORT, 'OCDE_DEVICE_REVOCATION_IS_IMMUTABLE');
END;

CREATE TRIGGER ocde_device_revocation_advances_store_trust
AFTER UPDATE OF status ON ocde_devices
FOR EACH ROW
WHEN OLD.status <> 'REVOKED' AND NEW.status = 'REVOKED'
BEGIN
  UPDATE ocde_stores
  SET trust_version = trust_version + 1,
      updated_at_epoch_ms = NEW.updated_at_epoch_ms
  WHERE id = NEW.store_id AND merchant_id = NEW.merchant_id;

  UPDATE ocde_devices
  SET revocation_version = (
    SELECT trust_version FROM ocde_stores
    WHERE id = NEW.store_id AND merchant_id = NEW.merchant_id
  )
  WHERE id = NEW.id AND merchant_id = NEW.merchant_id AND store_id = NEW.store_id;
END;

CREATE TRIGGER ocde_device_trust_state_advances_version
AFTER UPDATE OF status, device_role, authority_epoch, credential_serial,
  credential_version, suspended_at_epoch_ms ON ocde_devices
FOR EACH ROW
WHEN (
  OLD.status IS NOT NEW.status
  OR OLD.device_role IS NOT NEW.device_role
  OR OLD.authority_epoch IS NOT NEW.authority_epoch
  OR OLD.credential_serial IS NOT NEW.credential_serial
  OR OLD.credential_version IS NOT NEW.credential_version
  OR OLD.suspended_at_epoch_ms IS NOT NEW.suspended_at_epoch_ms
) AND NOT (OLD.status <> 'REVOKED' AND NEW.status = 'REVOKED')
BEGIN
  UPDATE ocde_stores
  SET trust_version = trust_version + 1,
      updated_at_epoch_ms = NEW.updated_at_epoch_ms
  WHERE id = NEW.store_id AND merchant_id = NEW.merchant_id;
END;

CREATE TRIGGER ocde_store_authority_change_advances_trust
AFTER UPDATE OF authority_device_id, authority_epoch ON ocde_stores
FOR EACH ROW
WHEN OLD.authority_device_id IS NOT NEW.authority_device_id
  OR OLD.authority_epoch IS NOT NEW.authority_epoch
BEGIN
  UPDATE ocde_stores
  SET trust_version = trust_version + 1,
      updated_at_epoch_ms = NEW.updated_at_epoch_ms
  WHERE id = NEW.id AND merchant_id = NEW.merchant_id;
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
