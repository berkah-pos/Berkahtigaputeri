export const TEST_RESTORE_DATABASE_ID = "c482177c-fcbf-4082-abcc-f8e868a4347b";

export const LEGACY_RESTORE_DELETE_ORDER = Object.freeze([
  "reminders_log",
  "email_outbox",
  "licenses",
  "orders",
  "verification_tokens",
  "customers",
  "webhook_events",
  "clock_recovery_tokens",
  "admin_sessions",
  "audit_log",
  "admin_auth",
  "licence_config"
]);

export const LEGACY_RESTORE_INSERT_ORDER = Object.freeze([
  "customers",
  "orders",
  "licenses",
  "verification_tokens",
  "email_outbox",
  "reminders_log",
  "audit_log",
  "admin_auth",
  "webhook_events",
  "admin_sessions",
  "clock_recovery_tokens",
  "licence_config"
]);

export const LEGACY_RESTORE_TABLES = Object.freeze([
  "admin_auth",
  "admin_sessions",
  "audit_log",
  "clock_recovery_tokens",
  "customers",
  "email_outbox",
  "licence_config",
  "licenses",
  "orders",
  "reminders_log",
  "verification_tokens",
  "webhook_events"
]);

export const LEGACY_RESTORE_COLUMNS = Object.freeze({
  customers: Object.freeze([
    "id", "store_name", "email", "whatsapp", "hwid", "trial_issued_at", "created_at", "updated_at"
  ]),
  orders: Object.freeze([
    "id", "customer_id", "term", "amount_rupiah", "currency", "payment_status",
    "provider_transaction_id", "payment_method", "fee_amount", "net_amount",
    "settlement_at", "paid_at", "created_at", "updated_at",
    "provider_status", "provider_transaction_time", "fee_source", "refund_amount",
    "snap_token", "snap_redirect_url", "snap_state", "request_idempotency_key_hash",
    "price_snapshot", "term_days_snapshot", "grace_days_snapshot", "refund_window_days_snapshot",
    "idempotency_key", "payment_state", "receipt_token_hash", "receipt_token_expires_at",
    "config_snapshot_json", "settlement_date_utc", "order_payload_hash", "refund_at"
  ]),
  licenses: Object.freeze([
    "id", "customer_id", "order_id", "payload", "license_file", "plan", "modules",
    "issued", "exp", "status", "entitlement_type", "created_at",
    "hwid", "plan_term", "key_version", "config_snapshot_json",
    "term_days_snapshot", "trial_days_snapshot"
  ]),
  verification_tokens: Object.freeze([
    "id", "customer_id", "email", "hwid", "token_hash", "code_hmac", "token_generation",
    "status", "created_at", "expires_at", "token_expires_at", "consumed_at",
    "consumption_id", "send_attempts", "failed_code_attempts", "delivery_state",
    "verification_expiry_minutes_snapshot", "trial_days_snapshot"
  ]),
  email_outbox: Object.freeze([
    "id", "idempotency_key", "event_type", "customer_id", "license_id", "order_id",
    "recipient_email", "sensitive_payload_ciphertext", "sensitive_payload_nonce",
    "encryption_key_version", "status", "attempt_count", "lease_until",
    "provider_message_id", "safe_error_code", "created_at", "updated_at", "sent_at",
    "trial_verification_id", "template_variables_json"
  ]),
  reminders_log: Object.freeze([
    "id", "license_id", "reminder_type", "scheduled_utc_date", "outbox_idempotency_key",
    "status", "delivered_at", "created_at", "reminder_date_utc"
  ]),
  audit_log: Object.freeze([
    "id", "actor_type", "actor_id", "action", "target_type", "target_id",
    "old_value_json", "new_value_json", "ip_mask", "user_agent_hash", "rate_key_hash",
    "subject_hwid_hash", "alert_payload_json", "alert_status", "alert_attempts",
    "alert_next_retry_at", "alert_sent_at", "created_at"
  ]),
  admin_auth: Object.freeze([
    "id", "status", "password_hash", "totp_secret_encrypted", "totp_secret_nonce",
    "recovery_codes_hash", "failed_login_count", "failed_login_window_started_at",
    "locked_until", "locked_ip_hash", "pending_enrollment_id",
    "pending_totp_secret_encrypted", "pending_totp_secret_nonce",
    "pending_expires_at", "created_at", "updated_at"
  ]),
  webhook_events: Object.freeze([
    "id", "event_key", "order_id", "transaction_id", "transaction_status", "status_code",
    "gross_amount", "payment_type", "settlement_time", "refund_chargeback_id",
    "refund_amount", "signature_key_verified", "normalized_event_json",
    "processing_status", "attempts", "next_retry_at", "received_at", "processed_at"
  ]),
  admin_sessions: Object.freeze([
    "id", "token_hash", "csrf_hash", "created_at", "expires_at",
    "revoked_at", "last_seen_at", "ip_mask", "user_agent_hash"
  ]),
  clock_recovery_tokens: Object.freeze([
    "id", "token_hash", "email_hash", "hwid_hash", "expires_at", "used_at",
    "created_by", "created_at"
  ]),
  licence_config: Object.freeze([
    "id", "trial_days", "monthly_days", "annual_days", "grace_days",
    "reminder_paid_days", "reminder_trial_days", "price_monthly", "price_annual",
    "hwid_reset_cooldown_days", "verification_expiry_minutes", "trial_enabled",
    "updated_at", "updated_by"
  ])
});

export const POLICY_HISTORY_TABLES = Object.freeze([
  "policy_revisions",
  "policy_revision_events",
  "policy_active_revisions"
]);

export const POLICY_RESTORE_INSERT_ORDER = Object.freeze([
  "policy_revisions",
  "policy_revision_events",
  "policy_active_revisions"
]);

export const POLICY_HISTORY_COLUMNS = Object.freeze({
  policy_revisions: Object.freeze([
    "id", "domain", "scope_key", "revision_number", "schema_version",
    "snapshot_json", "snapshot_sha256", "previous_revision_id",
    "actor_type", "actor_id", "reason", "created_at", "effective_at", "expires_at"
  ]),
  policy_revision_events: Object.freeze([
    "id", "revision_id", "sequence_number", "event_type",
    "actor_type", "actor_id", "reason", "event_payload_json",
    "idempotency_key", "request_sha256", "created_at"
  ]),
  policy_active_revisions: Object.freeze([
    "domain", "scope_key", "revision_id", "revision_number", "activated_at", "updated_at"
  ])
});

export const TEST_RESTORE_BATCH_LIMITS = Object.freeze({
  maxStatements: 2000,
  maxBoundValues: 4000,
  maxBoundValuesPerStatement: 100,
  maxSqlBytesPerStatement: 100_000,
  maxTextOrBlobBytes: 2_000_000,
  maxRequestBodyBytes: 16 * 1024 * 1024
});

export const RESTORE_RECEIPT_SQL =
  "INSERT INTO audit_log(" +
  "id,actor_type,actor_id,action,target_type,target_id,new_value_json,created_at" +
  ") VALUES(?,CASE WHEN " +
  "(SELECT COUNT(*) FROM policy_revisions)=0 AND " +
  "(SELECT COUNT(*) FROM policy_revision_events)=0 AND " +
  "(SELECT COUNT(*) FROM policy_active_revisions)=0 AND " +
  "(SELECT COUNT(*) FROM sqlite_schema WHERE type='table' " +
  "AND name NOT LIKE 'sqlite_%' AND name NOT GLOB '_cf_*' AND name<>'d1_migrations')=15 AND " +
  "(SELECT COUNT(*) FROM d1_migrations)=6 AND " +
  "(SELECT COUNT(*) FROM d1_migrations WHERE name IN (" +
  "'0001_initial.sql','0002_email_outbox_delivery_metadata.sql'," +
  "'0003_midtrans_checkout.sql','0004_child3_config_admin.sql'," +
  "'0005_child04_payload_hash_refund_timestamp.sql'," +
  "'0006_immutable_policy_revisions.sql'))=6 AND " +
  "(SELECT COUNT(*) FROM sqlite_schema WHERE name GLOB 'policy_*' OR name GLOB 'idx_policy_*')=14 AND " +
  "NOT EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='hwid_claims') " +
  "THEN 'SYSTEM' ELSE 'INVALID' END,?,?,?,?,?,?)";

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function makeParameterizedInsertSql(table, columns) {
  if (!LEGACY_RESTORE_TABLES.includes(table) && !POLICY_HISTORY_TABLES.includes(table)) {
    throw new Error("Restore insert references an unapproved table.");
  }
  if (!Array.isArray(columns) || columns.length < 1 ||
      columns.length > TEST_RESTORE_BATCH_LIMITS.maxBoundValuesPerStatement ||
      columns.some(column => typeof column !== "string" || !IDENTIFIER.test(column)) ||
      new Set(columns).size !== columns.length) {
    throw new Error("Restore insert contains an invalid or duplicate column identifier.");
  }
  return 'INSERT INTO "' + table + '" (' +
    columns.map(column => '"' + column + '"').join(", ") +
    ") VALUES (" + columns.map(() => "?").join(", ") + ")";
}
