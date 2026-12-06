-- Atomic first-Authority owner approval.
-- The approval row update and store authority assignment are one SQLite statement.
-- RAISE(ABORT) rolls back the approval statement if the store has already gained an authority.

CREATE TRIGGER IF NOT EXISTS ocde_device_approve_authority_atomically
AFTER UPDATE OF status ON ocde_devices
FOR EACH ROW
WHEN OLD.status = 'PENDING_APPROVAL'
  AND NEW.status = 'APPROVED'
  AND NEW.device_role = 'INVENTORY_AUTHORITY'
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM ocde_stores
    WHERE id = NEW.store_id
      AND merchant_id = NEW.merchant_id
      AND authority_device_id IS NULL
  ) THEN RAISE(ABORT, 'OCDE_AUTHORITY_CONFLICT') END;

  UPDATE ocde_stores
  SET authority_device_id = NEW.id,
      authority_epoch = CASE WHEN authority_epoch < 1 THEN 1 ELSE authority_epoch + 1 END,
      updated_at_epoch_ms = NEW.updated_at_epoch_ms
  WHERE id = NEW.store_id
    AND merchant_id = NEW.merchant_id
    AND authority_device_id IS NULL;

  UPDATE ocde_devices
  SET authority_epoch = (
    SELECT authority_epoch FROM ocde_stores
    WHERE id = NEW.store_id AND merchant_id = NEW.merchant_id
  )
  WHERE id = NEW.id AND merchant_id = NEW.merchant_id AND store_id = NEW.store_id;
END;

CREATE UNIQUE INDEX IF NOT EXISTS index_ocde_devices_active_installation
  ON ocde_devices(installation_id)
  WHERE installation_id IS NOT NULL
    AND status IN ('PENDING_APPROVAL', 'APPROVED');
