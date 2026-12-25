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
    "actor_type", "actor_id", "reason", "event_payload_json", "created_at"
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
