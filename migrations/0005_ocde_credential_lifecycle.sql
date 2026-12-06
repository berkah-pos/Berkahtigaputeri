-- Phase 08: short-lived device authorization, credential rotation and signed trust state.
-- Control-plane identity metadata only; no operational stock or transaction data.

ALTER TABLE ocde_stores ADD COLUMN trust_version INTEGER NOT NULL DEFAULT 0
  CHECK (trust_version >= 0);

ALTER TABLE ocde_devices ADD COLUMN credential_serial TEXT;
ALTER TABLE ocde_devices ADD COLUMN credential_version INTEGER NOT NULL DEFAULT 0
  CHECK (credential_version >= 0);
ALTER TABLE ocde_devices ADD COLUMN suspended_at_epoch_ms INTEGER;
ALTER TABLE ocde_devices ADD COLUMN suspended_by_admin_id TEXT
  REFERENCES ocde_admin_users(id);

-- Every change that can affect authorization invalidates earlier signed trust snapshots.
CREATE TRIGGER IF NOT EXISTS ocde_device_trust_version_after_update
AFTER UPDATE OF status, device_role, authority_epoch, credential_serial,
  credential_version, suspended_at_epoch_ms ON ocde_devices
FOR EACH ROW
WHEN OLD.status IS NOT NEW.status
  OR OLD.device_role IS NOT NEW.device_role
  OR OLD.authority_epoch IS NOT NEW.authority_epoch
  OR OLD.credential_serial IS NOT NEW.credential_serial
  OR OLD.credential_version IS NOT NEW.credential_version
  OR OLD.suspended_at_epoch_ms IS NOT NEW.suspended_at_epoch_ms
BEGIN
  UPDATE ocde_stores
  SET trust_version = trust_version + 1,
      updated_at_epoch_ms = NEW.updated_at_epoch_ms
  WHERE id = NEW.store_id AND merchant_id = NEW.merchant_id;
END;

CREATE TRIGGER IF NOT EXISTS ocde_store_trust_version_after_authority_update
AFTER UPDATE OF authority_device_id, authority_epoch ON ocde_stores
FOR EACH ROW
WHEN OLD.authority_device_id IS NOT NEW.authority_device_id
  OR OLD.authority_epoch IS NOT NEW.authority_epoch
BEGIN
  UPDATE ocde_stores
  SET trust_version = trust_version + 1
  WHERE id = NEW.id AND merchant_id = NEW.merchant_id;
END;

CREATE INDEX IF NOT EXISTS index_ocde_devices_store_credential
  ON ocde_devices(store_id, credential_serial, credential_version);

-- Authority epochs are store-wide revocation scopes. Every approved identity must move to
-- the new epoch on handover so no replica retains a stale authorization generation.
CREATE TRIGGER IF NOT EXISTS ocde_store_epoch_updates_approved_devices
AFTER UPDATE OF authority_epoch ON ocde_stores
FOR EACH ROW
WHEN OLD.authority_epoch IS NOT NEW.authority_epoch
BEGIN
  UPDATE ocde_devices
  SET authority_epoch = NEW.authority_epoch,
      credential_jws = NULL,
      updated_at_epoch_ms = NEW.updated_at_epoch_ms
  WHERE store_id = NEW.id AND merchant_id = NEW.merchant_id
    AND status = 'APPROVED'
    AND authority_epoch IS NOT NEW.authority_epoch;
END;
