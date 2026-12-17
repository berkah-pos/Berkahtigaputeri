PRAGMA foreign_keys = ON;

CREATE TABLE customers (
 id TEXT PRIMARY KEY,
 store_name TEXT NOT NULL DEFAULT '',
 email TEXT NOT NULL,
 whatsapp TEXT NOT NULL DEFAULT '',
 hwid TEXT NOT NULL CHECK(length(hwid)=64 AND hwid NOT GLOB '*[^0-9a-f]*'),
 trial_issued_at TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(email,hwid)
);
CREATE INDEX idx_customers_hwid ON customers(hwid);

CREATE TABLE orders (
 id TEXT PRIMARY KEY,
 customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
 term TEXT NOT NULL CHECK(term IN ('MONTHLY','ANNUAL')),
 amount_rupiah INTEGER NOT NULL CHECK(amount_rupiah IN (99900,999000)),
 currency TEXT NOT NULL CHECK(currency='IDR'),
 payment_status TEXT NOT NULL CHECK(payment_status IN ('PENDING','PAID','FAILED','EXPIRED')),
 provider_transaction_id TEXT UNIQUE,
 payment_method TEXT,
 fee_amount INTEGER,
 net_amount INTEGER,
 settlement_at TEXT,
 paid_at TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE INDEX idx_orders_customer ON orders(customer_id,created_at);

CREATE TABLE licenses (
 id TEXT PRIMARY KEY,
 customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
 order_id TEXT UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
 payload TEXT NOT NULL,
 license_file TEXT NOT NULL,
 plan TEXT NOT NULL CHECK(plan='COMPLETE'),
 modules TEXT NOT NULL CHECK(modules='["COMPLETE"]'),
 issued TEXT NOT NULL,
 exp TEXT NOT NULL,
 status TEXT NOT NULL,
 entitlement_type TEXT NOT NULL CHECK(entitlement_type IN ('TRIAL','PAID')),
 created_at TEXT NOT NULL
);
CREATE INDEX idx_licenses_customer_exp ON licenses(customer_id,exp);
CREATE INDEX idx_licenses_exp ON licenses(exp);

CREATE TABLE hwid_claims (
 hwid TEXT PRIMARY KEY CHECK(length(hwid)=64 AND hwid NOT GLOB '*[^0-9a-f]*'),
 customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
 claim_type TEXT NOT NULL CHECK(claim_type IN ('TRIAL_ISSUED','OWNER_RESET_BINDING')),
 created_at TEXT NOT NULL
);

CREATE TABLE trial_verifications (
 id TEXT PRIMARY KEY,
 customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
 email TEXT NOT NULL,
 hwid TEXT NOT NULL,
 token_hash TEXT NOT NULL UNIQUE,
 code_hmac TEXT NOT NULL,
 token_generation INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('PENDING','CONSUMED','SUPERSEDED','EXPIRED','LOCKED')),
 created_at TEXT NOT NULL,
 expires_at TEXT NOT NULL,
 token_expires_at TEXT NOT NULL,
 consumed_at TEXT,
 consumption_id TEXT UNIQUE,
 send_attempts INTEGER NOT NULL DEFAULT 1,
 failed_code_attempts INTEGER NOT NULL DEFAULT 0,
 delivery_state TEXT NOT NULL
);
CREATE INDEX idx_trial_email_hwid ON trial_verifications(email,hwid,status,created_at);
CREATE INDEX idx_trial_created ON trial_verifications(created_at);

CREATE TABLE email_outbox (
 id TEXT PRIMARY KEY,
 idempotency_key TEXT NOT NULL UNIQUE,
 event_type TEXT NOT NULL,
 customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
 license_id TEXT REFERENCES licenses(id) ON DELETE RESTRICT,
 order_id TEXT REFERENCES orders(id) ON DELETE RESTRICT,
 recipient_email TEXT NOT NULL,
 sensitive_payload_ciphertext TEXT,
 sensitive_payload_nonce TEXT,
 encryption_key_version INTEGER,
 status TEXT NOT NULL CHECK(status IN ('PENDING','SENDING','SENT','FAILED','UNKNOWN')),
 attempt_count INTEGER NOT NULL DEFAULT 0,
 lease_until TEXT,
 provider_message_id TEXT,
 safe_error_code TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 sent_at TEXT
);
CREATE INDEX idx_outbox_status_lease ON email_outbox(status,lease_until);

CREATE TABLE reminders (
 id TEXT PRIMARY KEY,
 license_id TEXT NOT NULL REFERENCES licenses(id) ON DELETE RESTRICT,
 reminder_type TEXT NOT NULL,
 scheduled_utc_date TEXT NOT NULL,
 outbox_idempotency_key TEXT NOT NULL REFERENCES email_outbox(idempotency_key) ON DELETE RESTRICT,
 status TEXT NOT NULL,
 delivered_at TEXT,
 created_at TEXT NOT NULL,
 UNIQUE(license_id,reminder_type,scheduled_utc_date)
);

CREATE UNIQUE INDEX idx_licenses_one_trial_per_customer
 ON licenses(customer_id) WHERE entitlement_type='TRIAL';

CREATE TABLE request_rate_limit_events (
 id TEXT PRIMARY KEY,
 rate_key TEXT NOT NULL CHECK(length(rate_key)=64 AND rate_key NOT GLOB '*[^0-9a-f]*'),
 requested_at TEXT NOT NULL
);
CREATE INDEX idx_request_rate_limit_events_key_time ON request_rate_limit_events(rate_key,requested_at);
CREATE INDEX idx_request_rate_limit_events_time ON request_rate_limit_events(requested_at);
