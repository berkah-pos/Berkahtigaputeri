-- Child 3 P0 schema convergence.
-- 0001/0002 are already present in remote D1; 0003 is the Child 4 additive
-- checkout migration. This migration preserves existing records while
-- converging the live schema to the twelve-table Child 3 contract.

PRAGMA foreign_keys = ON;

-- Canonical table names from the frozen Child 3 contract.
ALTER TABLE trial_verifications RENAME TO verification_tokens;
ALTER TABLE reminders RENAME TO reminders_log;

-- Config snapshots are immutable order/entitlement facts.
ALTER TABLE customers ADD COLUMN email_verified_at TEXT;
ALTER TABLE orders RENAME COLUMN request_idempotency_key_hash TO idempotency_key;
ALTER TABLE orders ADD COLUMN price_snapshot INTEGER;
ALTER TABLE orders ADD COLUMN term_days_snapshot INTEGER;
ALTER TABLE orders ADD COLUMN grace_days_snapshot INTEGER NOT NULL DEFAULT 3;
ALTER TABLE orders ADD COLUMN payment_state TEXT NOT NULL DEFAULT 'PENDING'
  CHECK(payment_state IN ('PENDING','PAID','EXPIRED','CANCELLED','DENIED','REFUNDED','CHARGEBACK','PARTIAL_REFUND','PARTIAL_CHARGEBACK','NEEDS_MANUAL_REVIEW'));
ALTER TABLE orders ADD COLUMN merchant_order_id TEXT;
ALTER TABLE orders ADD COLUMN receipt_token_hash TEXT;
ALTER TABLE orders ADD COLUMN receipt_token_expires_at TEXT;
ALTER TABLE orders ADD COLUMN config_snapshot_json TEXT NOT NULL DEFAULT '{}';
UPDATE orders
 SET price_snapshot=amount_rupiah,
     term_days_snapshot=CASE term WHEN 'ANNUAL' THEN 365 ELSE 30 END,
     payment_state=CASE payment_status
       WHEN 'PAID' THEN 'PAID'
       WHEN 'EXPIRED' THEN 'EXPIRED'
       WHEN 'FAILED' THEN 'DENIED'
       ELSE 'PENDING'
     END,
     merchant_order_id=id;
UPDATE orders
 SET receipt_token_hash=(
   SELECT token_hash FROM receipt_tokens r
   WHERE r.order_id=orders.id
   ORDER BY r.created_at DESC LIMIT 1
 ),
 receipt_token_expires_at=(
   SELECT expires_at FROM receipt_tokens r
   WHERE r.order_id=orders.id
   ORDER BY r.created_at DESC LIMIT 1
 );
CREATE UNIQUE INDEX idx_orders_merchant_order_id
 ON orders(merchant_order_id) WHERE merchant_order_id IS NOT NULL;
CREATE INDEX idx_orders_payment_state_created
 ON orders(payment_state,created_at);

-- Keep legacy columns for existing rows; new entitlements use license_plan.
ALTER TABLE licenses ADD COLUMN hwid TEXT;
ALTER TABLE licenses ADD COLUMN license_plan TEXT NOT NULL DEFAULT 'MONTHLY'
  CHECK(license_plan IN ('TRIAL','MONTHLY','ANNUAL'));
ALTER TABLE licenses ADD COLUMN trial_days_snapshot INTEGER;
ALTER TABLE licenses ADD COLUMN grace_days_snapshot INTEGER NOT NULL DEFAULT 3;
ALTER TABLE licenses ADD COLUMN config_snapshot_json TEXT NOT NULL DEFAULT '{}';
UPDATE licenses
 SET hwid=(SELECT c.hwid FROM customers c WHERE c.id=licenses.customer_id),
     license_plan=CASE
       WHEN entitlement_type='TRIAL' THEN 'TRIAL'
       ELSE COALESCE((SELECT o.term FROM orders o WHERE o.id=licenses.order_id),'MONTHLY')
     END,
     trial_days_snapshot=CASE WHEN entitlement_type='TRIAL' THEN 7 ELSE NULL END;
CREATE UNIQUE INDEX idx_licenses_one_trial_per_hwid
 ON licenses(hwid) WHERE license_plan='TRIAL' AND hwid IS NOT NULL;
CREATE INDEX idx_licenses_hwid_status_exp
 ON licenses(hwid,status,exp);

-- Preserve historical lifetime trial claims even if an earlier row did not
-- produce a usable signed licence. CLAIM_ONLY rows are never returned as
-- current licences and cannot be used as a renewal base.
INSERT INTO licenses(
 id,customer_id,order_id,payload,license_file,plan,modules,issued,exp,status,
 entitlement_type,created_at,hwid,license_plan,trial_days_snapshot,
 grace_days_snapshot,config_snapshot_json
)
SELECT
 'legacy-claim-'||h.hwid,
 h.customer_id,
 NULL,
 '',
 '',
 'COMPLETE',
 '["COMPLETE"]',
 substr(h.created_at,1,10),
 substr(h.created_at,1,10),
 'CLAIM_ONLY',
 'TRIAL',
 h.created_at,
 h.hwid,
 'TRIAL',
 7,
 3,
 '{"source":"legacy_hwid_claim","claim_only":true}'
FROM hwid_claims h
WHERE h.claim_type='TRIAL_ISSUED'
  AND NOT EXISTS(
    SELECT 1 FROM licenses l
    WHERE l.customer_id=h.customer_id AND l.license_plan='TRIAL'
  );

-- D1 audit and operational tables. No secrets or raw TOTP material are stored.
CREATE TABLE audit_log (
 id TEXT PRIMARY KEY,
 actor_type TEXT NOT NULL,
 actor_id_hash TEXT,
 event_type TEXT NOT NULL,
 target_type TEXT,
 target_id_hash TEXT,
 subject_hash TEXT,
 old_values_json TEXT,
 new_values_json TEXT,
 metadata_json TEXT NOT NULL DEFAULT '{}',
 ip_mask TEXT,
 user_agent_hash TEXT,
 created_at TEXT NOT NULL
);
CREATE INDEX idx_audit_log_event_time ON audit_log(event_type,created_at);
CREATE INDEX idx_audit_log_subject_time ON audit_log(subject_hash,created_at);
CREATE UNIQUE INDEX idx_audit_one_trial_claim_per_hwid
 ON audit_log(subject_hash) WHERE event_type='TRIAL_HWID_CLAIM';

-- Preserve only hashed request-rate keys; raw email and HWID are not copied.
INSERT INTO audit_log(
 id,actor_type,event_type,subject_hash,metadata_json,created_at
)
SELECT
 'legacy-rate-'||id,
 'SYSTEM',
 'RATE_LIMIT',
 rate_key,
 '{}',
 requested_at
FROM request_rate_limit_events;

CREATE TABLE licence_config (
 config_key TEXT PRIMARY KEY,
 value_json TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 updated_by TEXT NOT NULL
);
INSERT INTO licence_config(config_key,value_json,updated_at,updated_by) VALUES
 ('trial_days','7',strftime('%Y-%m-%dT%H:%M:%fZ','now'),'SYSTEM_SEED'),
 ('monthly_days','30',strftime('%Y-%m-%dT%H:%M:%fZ','now'),'SYSTEM_SEED'),
 ('annual_days','365',strftime('%Y-%m-%dT%H:%M:%fZ','now'),'SYSTEM_SEED'),
 ('grace_days','3',strftime('%Y-%m-%dT%H:%M:%fZ','now'),'SYSTEM_SEED'),
 ('reminder_paid_days','[7,3,1,0]',strftime('%Y-%m-%dT%H:%M:%fZ','now'),'SYSTEM_SEED'),
 ('reminder_trial_days','[3,1,0]',strftime('%Y-%m-%dT%H:%M:%fZ','now'),'SYSTEM_SEED'),
 ('price_monthly','99900',strftime('%Y-%m-%dT%H:%M:%fZ','now'),'SYSTEM_SEED'),
 ('price_annual','999000',strftime('%Y-%m-%dT%H:%M:%fZ','now'),'SYSTEM_SEED'),
 ('hwid_reset_cooldown_days','30',strftime('%Y-%m-%dT%H:%M:%fZ','now'),'SYSTEM_SEED'),
 ('verification_expiry_minutes','30',strftime('%Y-%m-%dT%H:%M:%fZ','now'),'SYSTEM_SEED'),
 ('trial_enabled','true',strftime('%Y-%m-%dT%H:%M:%fZ','now'),'SYSTEM_SEED');

CREATE TABLE admin_auth (
 id TEXT PRIMARY KEY CHECK(id='primary'),
 password_hash TEXT,
 totp_secret_encrypted TEXT,
 totp_secret_ciphertext TEXT,
 totp_secret_nonce TEXT,
 recovery_codes_hash TEXT,
 recovery_codes_hash_json TEXT,
 failed_login_count INTEGER NOT NULL DEFAULT 0,
 failed_login_window_started_at TEXT,
 locked_until TEXT,
 enrollment_id_hash TEXT,
 enrollment_expires_at TEXT,
 pending_totp_secret_ciphertext TEXT,
 pending_totp_secret_nonce TEXT,
 setup_consumed_at TEXT,
 last_totp_step INTEGER,
 created_at TEXT,
 updated_at TEXT
);
INSERT INTO admin_auth(id) VALUES('primary');

CREATE TABLE webhook_events (
 id TEXT PRIMARY KEY,
 event_key TEXT NOT NULL UNIQUE,
 order_id TEXT,
 transaction_id TEXT,
 transaction_status TEXT,
 status_code TEXT,
 gross_amount TEXT,
 payment_type TEXT,
 settlement_time TEXT,
 refund_chargeback_id TEXT,
 signature_key_verified INTEGER NOT NULL DEFAULT 0 CHECK(signature_key_verified IN (0,1)),
 normalized_event_json TEXT NOT NULL,
 processing_status TEXT NOT NULL CHECK(processing_status IN ('RECEIVED','WAITING_FOR_ORDER','RETRY','PROCESSED','TERMINAL','NEEDS_MANUAL_REVIEW')),
 attempts INTEGER NOT NULL DEFAULT 0,
 next_retry_at TEXT,
 safe_error_code TEXT,
 received_at TEXT NOT NULL,
 processed_at TEXT
);
CREATE INDEX idx_webhook_retry ON webhook_events(processing_status,next_retry_at,received_at);
CREATE INDEX idx_webhook_order ON webhook_events(order_id,received_at);

CREATE TABLE admin_sessions (
 id TEXT PRIMARY KEY,
 token_hash TEXT NOT NULL UNIQUE,
 csrf_hash TEXT NOT NULL,
 created_at TEXT NOT NULL,
 expires_at TEXT NOT NULL,
 revoked_at TEXT,
 last_seen_at TEXT,
 ip_mask TEXT,
 user_agent_hash TEXT
);
CREATE INDEX idx_admin_sessions_expiry ON admin_sessions(expires_at,revoked_at);

CREATE TABLE clock_recovery_tokens (
 id TEXT PRIMARY KEY,
 token_hash TEXT NOT NULL UNIQUE,
 email_hash TEXT NOT NULL,
 hwid_hash TEXT NOT NULL,
 expires_at TEXT NOT NULL,
 used_at TEXT,
 created_by TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE INDEX idx_clock_recovery_expiry ON clock_recovery_tokens(expires_at,used_at);

-- Canonical aliases retain compatibility with the already deployed outbox
-- dispatcher while the application migrates to the Child 3 names.
ALTER TABLE email_outbox ADD COLUMN dedupe_key TEXT;
ALTER TABLE email_outbox ADD COLUMN template TEXT;
ALTER TABLE email_outbox ADD COLUMN recipient_hash TEXT;
ALTER TABLE email_outbox ADD COLUMN payload_json_minimal TEXT NOT NULL DEFAULT '{}';
ALTER TABLE email_outbox ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE email_outbox ADD COLUMN next_retry_at TEXT;
ALTER TABLE email_outbox ADD COLUMN last_error_code TEXT;
CREATE UNIQUE INDEX idx_email_outbox_dedupe_key ON email_outbox(dedupe_key);
UPDATE email_outbox
 SET dedupe_key=idempotency_key,
     template=event_type,
     attempts=attempt_count,
     last_error_code=safe_error_code,
     payload_json_minimal=COALESCE(template_variables_json,'{}');

-- Old single-use receipt tokens are copied into orders above. Old rate-limit
-- keys were copied into audit_log. Trial HWID claims were folded into licenses.
DROP TABLE receipt_tokens;
DROP TABLE request_rate_limit_events;
DROP TABLE hwid_claims;
