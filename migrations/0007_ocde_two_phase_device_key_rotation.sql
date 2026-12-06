-- Phase 08.2: two-phase, Owner-approved Android Keystore key replacement.
-- Only device identity and authorization metadata is stored; POS operational data is excluded.

CREATE TABLE ocde_device_key_rotations (
  id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL REFERENCES ocde_merchants(id) ON DELETE CASCADE,
  store_id TEXT NOT NULL REFERENCES ocde_stores(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL REFERENCES ocde_devices(id) ON DELETE CASCADE,
  installation_id TEXT NOT NULL,
  old_key_fingerprint_sha256 TEXT NOT NULL
    CHECK (length(old_key_fingerprint_sha256) = 64),
  new_key_fingerprint_sha256 TEXT NOT NULL
    CHECK (length(new_key_fingerprint_sha256) = 64),
  new_public_key_spki_b64 TEXT NOT NULL,
  request_nonce_hash TEXT NOT NULL,
  request_expires_at_epoch_ms INTEGER NOT NULL,
  request_issued_at_epoch_ms INTEGER NOT NULL,
  rotation_status TEXT NOT NULL CHECK (rotation_status IN (
    'CHALLENGE_ISSUED', 'PENDING_OWNER_APPROVAL', 'OWNER_APPROVED', 'PREPARED',
    'ACTIVATED', 'DENIED', 'EXPIRED', 'CANCELLED'
  )),
  request_consumed_at_epoch_ms INTEGER,
  approved_by_admin_id TEXT REFERENCES ocde_admin_users(id),
  approved_at_epoch_ms INTEGER,
  candidate_credential_jws TEXT,
  candidate_credential_key_id TEXT,
  candidate_credential_serial TEXT,
  candidate_credential_version INTEGER,
  candidate_credential_expires_at_epoch_seconds INTEGER,
  activation_nonce_hash TEXT,
  activation_nonce TEXT,
  activation_issued_at_epoch_ms INTEGER,
  activated_at_epoch_ms INTEGER,
  old_credential_serial TEXT,
  old_credential_version INTEGER,
  created_at_epoch_ms INTEGER NOT NULL,
  updated_at_epoch_ms INTEGER NOT NULL
);

CREATE INDEX index_ocde_key_rotations_device_status
  ON ocde_device_key_rotations(device_id, rotation_status, created_at_epoch_ms DESC);

CREATE UNIQUE INDEX index_ocde_key_rotations_one_open_per_device
  ON ocde_device_key_rotations(device_id)
  WHERE rotation_status IN (
    'CHALLENGE_ISSUED', 'PENDING_OWNER_APPROVAL', 'OWNER_APPROVED', 'PREPARED'
  );

-- Activation is a single database state transition. The trigger atomically swaps the current
-- public key and credential only when the device still matches the old key and epoch. Failure
-- aborts the rotation row update, so the old identity remains active.
CREATE TRIGGER ocde_device_key_rotation_activate
AFTER UPDATE OF rotation_status ON ocde_device_key_rotations
FOR EACH ROW
WHEN OLD.rotation_status = 'PREPARED' AND NEW.rotation_status = 'ACTIVATED'
BEGIN
  UPDATE ocde_devices
  SET public_key_spki_b64 = NEW.new_public_key_spki_b64,
      public_key_fingerprint_sha256 = NEW.new_key_fingerprint_sha256,
      credential_serial = NEW.candidate_credential_serial,
      credential_version = NEW.candidate_credential_version,
      credential_jws = NEW.candidate_credential_jws,
      credential_key_id = NEW.candidate_credential_key_id,
      credential_challenge_id = NEW.id,
      credential_expires_at_epoch_seconds = NEW.candidate_credential_expires_at_epoch_seconds,
      updated_at_epoch_ms = NEW.updated_at_epoch_ms
  WHERE id = NEW.device_id
    AND merchant_id = NEW.merchant_id
    AND store_id = NEW.store_id
    AND installation_id = NEW.installation_id
    AND status = 'APPROVED'
    AND suspended_at_epoch_ms IS NULL
    AND public_key_fingerprint_sha256 = NEW.old_key_fingerprint_sha256
    AND credential_serial IS NEW.old_credential_serial
    AND credential_version = NEW.old_credential_version;

  SELECT CASE WHEN changes() <> 1
    THEN RAISE(ABORT, 'OCDE_KEY_ROTATION_DEVICE_CONFLICT')
  END;
END;
