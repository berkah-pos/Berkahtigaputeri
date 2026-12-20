-- Child 3 P0: converge the existing Child 1/4 schema to the frozen 12-table model.
-- This migration is additive to applied 0001/0002 and the committed, unapplied 0003.
-- It preserves customer/order/licence/verification/outbox/reminder data while replacing
-- transient receipt and rate-limit tables with columns/log records in the final tables.

ALTER TABLE trial_verifications RENAME TO verification_tokens;
ALTER TABLE reminders RENAME TO reminders_log;

-- Keep the legacy payment_status column for existing Child 4 code during the transition.
-- payment_state is the canonical full commercial state contract.
ALTER TABLE orders ADD COLUMN price_snapshot INTEGER;
ALTER TABLE orders ADD COLUMN term_days_snapshot INTEGER;
ALTER TABLE orders ADD COLUMN grace_days_snapshot INTEGER;
ALTER TABLE orders ADD COLUMN refund_window_days_snapshot INTEGER;
ALTER TABLE orders ADD COLUMN idempotency_key TEXT;
ALTER TABLE orders ADD COLUMN payment_state TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (payment_state IN (
    'PENDING','PAID','EXPIRED','CANCELLED','DENIED','REFUNDED',
    'CHARGEBACK','PARTIAL_REFUND','PARTIAL_CHARGEBACK','NEEDS_MANUAL_REVIEW'
  ));
ALTER TABLE orders ADD COLUMN receipt_token_hash TEXT;
ALTER TABLE orders ADD COLUMN receipt_token_expires_at TEXT;
ALTER TABLE orders ADD COLUMN config_snapshot_json TEXT;
ALTER TABLE orders ADD COLUMN settlement_date_utc TEXT;

UPDATE orders
SET price_snapshot = amount_rupiah,
    term_days_snapshot = CASE term WHEN 'MONTHLY' THEN 30 WHEN 'ANNUAL' THEN 365 ELSE NULL END,
    grace_days_snapshot = 3,
    refund_window_days_snapshot = 7,
    idempotency_key = request_idempotency_key_hash,
    payment_state = CASE payment_status
      WHEN 'PAID' THEN 'PAID'
      WHEN 'EXPIRED' THEN 'EXPIRED'
      WHEN 'FAILED' THEN 'DENIED'
      ELSE 'PENDING'
    END,
    settlement_date_utc = CASE
      WHEN settlement_at IS NOT NULL THEN substr(settlement_at,1,10)
      WHEN paid_at IS NOT NULL THEN substr(paid_at,1,10)
      ELSE NULL
    END;

UPDATE orders
SET receipt_token_hash = (
      SELECT token_hash FROM receipt_tokens
      WHERE receipt_tokens.order_id = orders.id
      ORDER BY created_at DESC LIMIT 1
    ),
    receipt_token_expires_at = (
      SELECT expires_at FROM receipt_tokens
      WHERE receipt_tokens.order_id = orders.id
      ORDER BY created_at DESC LIMIT 1
    )
WHERE EXISTS (SELECT 1 FROM receipt_tokens WHERE receipt_tokens.order_id = orders.id);

CREATE UNIQUE INDEX idx_orders_idempotency_key
  ON orders(idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE UNIQUE INDEX idx_orders_receipt_token_hash
  ON orders(receipt_token_hash) WHERE receipt_token_hash IS NOT NULL;
CREATE INDEX idx_orders_payment_state_created
  ON orders(payment_state,created_at);

ALTER TABLE licenses ADD COLUMN hwid TEXT;
ALTER TABLE licenses ADD COLUMN plan_term TEXT;
ALTER TABLE licenses ADD COLUMN key_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE licenses ADD COLUMN config_snapshot_json TEXT;
ALTER TABLE licenses ADD COLUMN term_days_snapshot INTEGER;
ALTER TABLE licenses ADD COLUMN trial_days_snapshot INTEGER;

UPDATE licenses
SET hwid = (SELECT hwid FROM customers WHERE customers.id = licenses.customer_id),
    plan_term = CASE
      WHEN entitlement_type = 'TRIAL' THEN 'TRIAL'
      WHEN order_id IS NOT NULL THEN (
        SELECT term FROM orders WHERE orders.id = licenses.order_id
      )
      ELSE 'TRIAL'
    END,
    term_days_snapshot = CASE
      WHEN entitlement_type = 'TRIAL' THEN 7
      WHEN order_id IS NOT NULL THEN (
        SELECT term_days_snapshot FROM orders WHERE orders.id = licenses.order_id
      )
      ELSE NULL
    END,
    trial_days_snapshot = CASE WHEN entitlement_type = 'TRIAL' THEN 7 ELSE NULL END;

CREATE UNIQUE INDEX idx_licenses_one_trial_per_hwid
  ON licenses(hwid) WHERE plan_term = 'TRIAL';
CREATE INDEX idx_licenses_hwid ON licenses(hwid);
CREATE INDEX idx_licenses_plan_term_exp ON licenses(plan_term,exp);

-- Preserve historical trial claims without retaining a separate claim table.
-- customers.trial_issued_at is the permanent original-HWID marker; licenses.hwid
-- is the current binding and the partial index above prevents duplicate trial rows.
UPDATE customers
SET trial_issued_at = COALESCE(
  trial_issued_at,
  (SELECT MIN(created_at) FROM hwid_claims
   WHERE hwid_claims.customer_id = customers.id
     AND hwid_claims.claim_type = 'TRIAL_ISSUED')
)
WHERE EXISTS (
  SELECT 1 FROM hwid_claims
  WHERE hwid_claims.customer_id = customers.id
    AND hwid_claims.claim_type = 'TRIAL_ISSUED'
);
CREATE UNIQUE INDEX idx_customers_permanent_trial_hwid
  ON customers(hwid) WHERE trial_issued_at IS NOT NULL;

ALTER TABLE verification_tokens ADD COLUMN verification_expiry_minutes_snapshot INTEGER NOT NULL DEFAULT 30;
ALTER TABLE verification_tokens ADD COLUMN trial_days_snapshot INTEGER;

ALTER TABLE reminders_log ADD COLUMN reminder_date_utc TEXT;
UPDATE reminders_log SET reminder_date_utc = scheduled_utc_date;
CREATE UNIQUE INDEX idx_reminders_log_exactly_once
  ON reminders_log(license_id,reminder_type,reminder_date_utc);

CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  actor_type TEXT NOT NULL CHECK(actor_type IN ('SYSTEM','ADMIN','OWNER','CUSTOMER')),
  actor_id TEXT,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  old_value_json TEXT,
  new_value_json TEXT,
  ip_mask TEXT,
  user_agent_hash TEXT,
  rate_key_hash TEXT CHECK(rate_key_hash IS NULL OR
    (length(rate_key_hash)=64 AND rate_key_hash NOT GLOB '*[^0-9a-f]*')),
  subject_hwid_hash TEXT CHECK(subject_hwid_hash IS NULL OR
    (length(subject_hwid_hash)=64 AND subject_hwid_hash NOT GLOB '*[^0-9a-f]*')),
  alert_payload_json TEXT,
  alert_status TEXT NOT NULL DEFAULT 'NOT_REQUIRED'
    CHECK(alert_status IN ('NOT_REQUIRED','PENDING','SENDING','SENT','FAILED','UNKNOWN')),
  alert_attempts INTEGER NOT NULL DEFAULT 0,
  alert_next_retry_at TEXT,
  alert_sent_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_audit_log_action_created ON audit_log(action,created_at);
CREATE INDEX idx_audit_log_rate_key_created ON audit_log(rate_key_hash,created_at);
CREATE INDEX idx_audit_log_hwid_action ON audit_log(subject_hwid_hash,action);

-- Move the former rolling-window rate limiter into the common audit log.
INSERT INTO audit_log(
  id,actor_type,action,rate_key_hash,created_at
)
SELECT
  'RATE:' || id,'SYSTEM','RATE_LIMIT_ATTEMPT',rate_key,requested_at
FROM request_rate_limit_events;

-- Record prior owner-reset bindings as masked audit entries.
INSERT INTO audit_log(
  id,actor_type,action,target_type,created_at
)
SELECT
  'HWID-RESET:' || lower(hex(randomblob(16))),
  'SYSTEM','LEGACY_OWNER_RESET_BINDING','HWID',created_at
FROM hwid_claims
WHERE claim_type='OWNER_RESET_BINDING';

CREATE TABLE licence_config (
  id INTEGER PRIMARY KEY CHECK(id=1),
  trial_days INTEGER NOT NULL CHECK(trial_days BETWEEN 1 AND 30),
  monthly_days INTEGER NOT NULL CHECK(monthly_days BETWEEN 7 AND 90),
  annual_days INTEGER NOT NULL CHECK(annual_days BETWEEN 300 AND 400),
  grace_days INTEGER NOT NULL CHECK(grace_days BETWEEN 0 AND 14),
  reminder_paid_days TEXT NOT NULL,
  reminder_trial_days TEXT NOT NULL,
  price_monthly INTEGER NOT NULL CHECK(price_monthly BETWEEN 1 AND 100000000),
  price_annual INTEGER NOT NULL CHECK(price_annual BETWEEN 1 AND 100000000),
  hwid_reset_cooldown_days INTEGER NOT NULL CHECK(hwid_reset_cooldown_days BETWEEN 1 AND 365),
  verification_expiry_minutes INTEGER NOT NULL CHECK(verification_expiry_minutes BETWEEN 5 AND 1440),
  trial_enabled INTEGER NOT NULL CHECK(trial_enabled IN (0,1)),
  updated_at TEXT NOT NULL,
  updated_by TEXT
);
INSERT INTO licence_config(
  id,trial_days,monthly_days,annual_days,grace_days,
  reminder_paid_days,reminder_trial_days,price_monthly,price_annual,
  hwid_reset_cooldown_days,verification_expiry_minutes,trial_enabled,updated_at,updated_by
) VALUES (
  1,7,30,365,3,'[7,3,1,0]','[3,1,0]',99900,999000,
  30,30,1,strftime('%Y-%m-%dT%H:%M:%fZ','now'),'SYSTEM'
);

CREATE TABLE admin_auth (
  id INTEGER PRIMARY KEY CHECK(id=1),
  status TEXT NOT NULL CHECK(status IN ('PENDING','ACTIVE')),
  password_hash TEXT,
  totp_secret_encrypted TEXT,
  totp_secret_nonce TEXT,
  recovery_codes_hash TEXT,
  failed_login_count INTEGER NOT NULL DEFAULT 0,
  failed_login_window_started_at TEXT,
  locked_until TEXT,
  locked_ip_hash TEXT CHECK(locked_ip_hash IS NULL OR
    (length(locked_ip_hash)=64 AND locked_ip_hash NOT GLOB '*[^0-9a-f]*')),
  pending_enrollment_id TEXT,
  pending_totp_secret_encrypted TEXT,
  pending_totp_secret_nonce TEXT,
  pending_expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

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
  refund_amount INTEGER,
  signature_key_verified INTEGER NOT NULL CHECK(signature_key_verified IN (0,1)),
  normalized_event_json TEXT NOT NULL,
  processing_status TEXT NOT NULL CHECK(processing_status IN (
    'WAITING_FOR_ORDER','PENDING','PROCESSING','PROCESSED','RETRY','NEEDS_MANUAL_REVIEW','TERMINAL'
  )),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_retry_at TEXT,
  received_at TEXT NOT NULL,
  processed_at TEXT
);
CREATE INDEX idx_webhook_events_retry
  ON webhook_events(processing_status,next_retry_at,received_at);
CREATE INDEX idx_webhook_events_order ON webhook_events(order_id,received_at);

CREATE TABLE admin_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE CHECK(length(token_hash)=64 AND token_hash NOT GLOB '*[^0-9a-f]*'),
  csrf_hash TEXT NOT NULL CHECK(length(csrf_hash)=64 AND csrf_hash NOT GLOB '*[^0-9a-f]*'),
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
  token_hash TEXT NOT NULL UNIQUE CHECK(length(token_hash)=64 AND token_hash NOT GLOB '*[^0-9a-f]*'),
  email_hash TEXT NOT NULL CHECK(length(email_hash)=64 AND email_hash NOT GLOB '*[^0-9a-f]*'),
  hwid_hash TEXT NOT NULL CHECK(length(hwid_hash)=64 AND hwid_hash NOT GLOB '*[^0-9a-f]*'),
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_clock_recovery_expiry ON clock_recovery_tokens(expires_at,used_at);

-- hwid_claims is deliberately retained for the guarded post-migration finalizer.
-- The finalizer SHA-256 hashes each legacy HWID in application code, writes
-- permanent TRIAL_ISSUED/HWID_RESET audit markers, then drops this table.
DROP TABLE receipt_tokens;
DROP TABLE request_rate_limit_events;

PRAGMA foreign_keys = ON;
