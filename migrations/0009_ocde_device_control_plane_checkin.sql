-- Phase 09: record authenticated control-plane status check-ins only.
-- This timestamp does not prove that a device received revocation through the store LAN.
ALTER TABLE ocde_devices
  ADD COLUMN last_signed_status_checkin_at_epoch_ms INTEGER;

CREATE INDEX IF NOT EXISTS index_ocde_devices_store_last_signed_checkin
  ON ocde_devices(store_id, last_signed_status_checkin_at_epoch_ms);
