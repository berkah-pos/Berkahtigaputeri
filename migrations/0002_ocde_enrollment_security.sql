-- OCDE credential delivery, device proof-of-possession challenges and admin login throttling.
-- Administrative/control-plane metadata only; no operational merchant data.

ALTER TABLE ocde_devices ADD COLUMN credential_jws TEXT;

CREATE TABLE IF NOT EXISTS ocde_device_challenges (
  id TEXT PRIMARY KEY NOT NULL,
  device_id TEXT NOT NULL REFERENCES ocde_devices(id) ON DELETE CASCADE,
  nonce_hash TEXT NOT NULL,
  created_at_epoch_ms INTEGER NOT NULL,
  expires_at_epoch_ms INTEGER NOT NULL,
  consumed_at_epoch_ms INTEGER
);

CREATE INDEX IF NOT EXISTS index_ocde_device_challenges_device_expiry
  ON ocde_device_challenges(device_id, expires_at_epoch_ms);

CREATE TABLE IF NOT EXISTS ocde_login_attempts (
  key_hash TEXT PRIMARY KEY NOT NULL,
  window_start_epoch_ms INTEGER NOT NULL,
  attempt_count INTEGER NOT NULL CHECK (attempt_count >= 0)
);
