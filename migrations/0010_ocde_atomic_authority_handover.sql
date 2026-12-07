-- Phase 09.3: make Authority handover one failure-atomic store-pointer transition.
-- The route changes only the store pointer/epoch. These triggers validate both device
-- identities and perform the two role changes inside the same SQLite statement.
-- No operational POS, inventory, transaction, or customer data is stored here.

CREATE TRIGGER ocde_store_authority_handover_guard
BEFORE UPDATE OF authority_device_id, authority_epoch ON ocde_stores
FOR EACH ROW
WHEN OLD.authority_device_id IS NOT NULL
  AND NEW.authority_device_id IS NOT OLD.authority_device_id
BEGIN
  SELECT CASE WHEN
    NEW.authority_epoch <> OLD.authority_epoch + 1
    OR NOT EXISTS (
      SELECT 1 FROM ocde_devices current_authority
      WHERE current_authority.id = OLD.authority_device_id
        AND current_authority.merchant_id = OLD.merchant_id
        AND current_authority.store_id = OLD.id
        AND current_authority.status = 'APPROVED'
        AND current_authority.device_role = 'INVENTORY_AUTHORITY'
    )
    OR NOT EXISTS (
      SELECT 1 FROM ocde_devices candidate
      WHERE candidate.id = NEW.authority_device_id
        AND candidate.merchant_id = NEW.merchant_id
        AND candidate.store_id = NEW.id
        AND candidate.status = 'APPROVED'
        AND candidate.device_role = 'POS_REPLICA'
        AND candidate.suspended_at_epoch_ms IS NULL
        AND candidate.authority_epoch = OLD.authority_epoch
    )
  THEN RAISE(ABORT, 'OCDE_AUTHORITY_HANDOVER_INVALID') END;
END;

CREATE TRIGGER ocde_store_authority_handover_apply
AFTER UPDATE OF authority_device_id, authority_epoch ON ocde_stores
FOR EACH ROW
WHEN OLD.authority_device_id IS NOT NULL
  AND NEW.authority_device_id IS NOT OLD.authority_device_id
BEGIN
  -- Demote first to satisfy the unique active-Authority index before promotion.
  UPDATE ocde_devices
  SET device_role = 'POS_REPLICA',
      updated_at_epoch_ms = NEW.updated_at_epoch_ms
  WHERE id = OLD.authority_device_id
    AND merchant_id = NEW.merchant_id
    AND store_id = NEW.id
    AND status = 'APPROVED'
    AND device_role = 'INVENTORY_AUTHORITY';

  SELECT CASE WHEN changes() <> 1
    THEN RAISE(ABORT, 'OCDE_AUTHORITY_HANDOVER_CONFLICT')
  END;

  UPDATE ocde_devices
  SET device_role = 'INVENTORY_AUTHORITY',
      updated_at_epoch_ms = NEW.updated_at_epoch_ms
  WHERE id = NEW.authority_device_id
    AND merchant_id = NEW.merchant_id
    AND store_id = NEW.id
    AND status = 'APPROVED'
    AND device_role = 'POS_REPLICA'
    AND suspended_at_epoch_ms IS NULL;

  SELECT CASE WHEN changes() <> 1
    THEN RAISE(ABORT, 'OCDE_AUTHORITY_HANDOVER_CONFLICT')
  END;
END;
