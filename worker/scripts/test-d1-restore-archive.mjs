import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import {
  LEGACY_APPLICATION_TABLES,
  POLICY_APPLICATION_TABLES,
  POLICY_REQUIRED_MIGRATIONS,
  resolveD1SchemaGeneration
} from "./production-d1-backup.mjs";
import { splitSqlStatements } from "./d1-rest-test.mjs";

const LEGACY_RESTORE_INSERT_ORDER = Object.freeze([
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

const MIGRATIONS = Object.freeze([
  "0001_initial.sql",
  "0002_email_outbox_delivery_metadata.sql",
  "0003_midtrans_checkout.sql",
  "0004_child3_config_admin.sql",
  "0005_child04_payload_hash_refund_timestamp.sql"
]);

const POLICY_HISTORY_ORDERED_SELECT = Object.freeze({
  policy_revisions:
    "SELECT id,domain,scope_key,revision_number,schema_version,snapshot_json,snapshot_sha256," +
    "previous_revision_id,actor_type,actor_id,reason,created_at,effective_at,expires_at " +
    "FROM policy_revisions ORDER BY revision_number ASC",
  policy_revision_events:
    "SELECT e.id,e.revision_id,e.sequence_number,e.event_type,e.actor_type,e.actor_id," +
    "e.reason,e.event_payload_json,e.idempotency_key,e.request_sha256,e.created_at " +
    "FROM policy_revision_events AS e " +
    "JOIN policy_revisions AS r ON r.id=e.revision_id " +
    "ORDER BY r.revision_number ASC,e.sequence_number ASC",
  policy_active_revisions:
    "SELECT domain,scope_key,revision_id,revision_number,activated_at,updated_at " +
    "FROM policy_active_revisions ORDER BY domain,scope_key"
});

function extractInsertTable(statement) {
  const match = statement.match(
    /^INSERT\s+INTO\s+(?:"((?:[^"]|"")*)"|\x60([^\x60]+)\x60|\[([^\]]+)\]|([A-Za-z_][A-Za-z0-9_]*))(?=\s|\()/i
  );
  if (!match) {
    throw new Error("V2 archive must contain only plain INSERT INTO statements and one optional defer-FK pragma.");
  }
  const suffix = statement.slice(match[0].length);
  if (!/^(?:\s*\([^;]*\))?\s+VALUES\s*\(/i.test(suffix) &&
      !/^\s+DEFAULT\s+VALUES$/i.test(suffix)) {
    throw new Error("V2 archive INSERT must use VALUES or DEFAULT VALUES; INSERT SELECT is not allowed.");
  }
  return (match[1] ?? match[2] ?? match[3] ?? match[4]).replaceAll('""', '"');
}

function allRows(db, sql) {
  return db.prepare(sql).all();
}

function collectCounts(db) {
  return Object.fromEntries(POLICY_APPLICATION_TABLES.map(table => [
    table,
    Number(db.prepare('SELECT COUNT(*) AS count FROM "' + table + '"').get().count)
  ]));
}

export function decodePolicyV2ArchiveSql(sql, options = {}) {
  if (typeof options.encryptedSha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(options.encryptedSha256)) {
    throw new Error("Encrypted archive SHA-256 is required before decoding a v2 archive.");
  }
  if (typeof sql !== "string" || !sql.trim()) {
    throw new Error("V2 archive SQL is empty.");
  }
  const statements = splitSqlStatements(sql);
  if (!statements.length) throw new Error("V2 archive contains no data statements.");

  let deferForeignKeys = false;
  const legacyStatementsByTable = new Map(LEGACY_RESTORE_INSERT_ORDER.map(table => [table, []]));
  const policyStatements = [];
  const allowed = new Set(POLICY_APPLICATION_TABLES);

  for (const statement of statements) {
    if (/^PRAGMA\s+defer_foreign_keys\s*=\s*(?:ON|TRUE|1)$/i.test(statement)) {
      if (deferForeignKeys) throw new Error("V2 archive contains duplicate defer-FK pragmas.");
      deferForeignKeys = true;
      continue;
    }
    const table = extractInsertTable(statement);
    if (!allowed.has(table)) {
      throw new Error("V2 archive contains an unapproved application table: " + table + ".");
    }
    if (/^INSERT\s+OR\s+/i.test(statement)) {
      throw new Error("V2 archive refuses conflict-suppressing INSERT statements.");
    }
    if (LEGACY_APPLICATION_TABLES.includes(table)) {
      legacyStatementsByTable.get(table).push(statement);
    } else {
      policyStatements.push(statement);
    }
  }

  const db = new DatabaseSync(":memory:");
  try {
    // This shadow database is local memory only. Foreign-key enforcement is
    // re-enabled for validation after archive rows have been decoded.
    db.exec("PRAGMA foreign_keys = OFF");
    const readMigration = name =>
      readFileSync(new URL("../migrations/" + name, import.meta.url), "utf8");
    for (const migration of MIGRATIONS) db.exec(readMigration(migration));
    db.exec("DROP TABLE hwid_claims");
    db.exec(readFileSync(
      new URL("../staged-migrations/0006_immutable_policy_revisions.sql", import.meta.url),
      "utf8"
    ));

    const generation = resolveD1SchemaGeneration(
      db.prepare(
        "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' " +
        "AND name NOT GLOB '_cf_*' AND name<>'d1_migrations' ORDER BY name"
      ).all().map(row => row.name),
      POLICY_REQUIRED_MIGRATIONS
    );
    if (generation.id !== "policy-15-table") {
      throw new Error("Local shadow schema did not construct the approved policy generation.");
    }

    const legacyStatements = LEGACY_RESTORE_INSERT_ORDER.flatMap(table =>
    legacyStatementsByTable.get(table)
  );

  const schemaObjects = db.prepare(
      "SELECT type,name,sql FROM sqlite_schema " +
      "WHERE name GLOB 'policy_*' OR name GLOB 'idx_policy_*' ORDER BY type,name"
    ).all();

    // Only the two row-order triggers are removed from this ephemeral in-memory
    // decoder. The target D1 retains every trigger. We re-check the decoded
    // history in deterministic order and rely on the intact target triggers
    // during the single atomic D1 batch.
    db.exec("DROP TRIGGER policy_revisions_validate_predecessor");
    db.exec("DROP TRIGGER policy_revision_events_next_sequence");
    db.exec("PRAGMA foreign_keys = OFF");
    db.exec("BEGIN");
    try {
      // Migrations may seed application rows (notably licence_config and
      // audit_log). A decoded archive must represent only rows present in the
      // encrypted archive, so clear those migration-created rows before replay.
      // Reverse the parent-first insert list to use child-first delete order.
      for (const table of [...LEGACY_RESTORE_INSERT_ORDER].reverse()) {
        db.exec('DELETE FROM "' + table + '"');
      }
      for (const statement of [...legacyStatements, ...policyStatements]) {
        db.exec(statement);
      }
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }

    db.exec("PRAGMA foreign_keys = ON");
    const foreignKeyViolations = db.prepare("PRAGMA foreign_key_check").all();
    if (foreignKeyViolations.length) {
      throw new Error("V2 archive shadow import contains foreign-key violations.");
    }

    const policyHistory = {
      revisions: allRows(db, POLICY_HISTORY_ORDERED_SELECT.policy_revisions),
      events: allRows(db, POLICY_HISTORY_ORDERED_SELECT.policy_revision_events),
      active_revisions: allRows(db, POLICY_HISTORY_ORDERED_SELECT.policy_active_revisions)
    };
    const tableCounts = collectCounts(db);
    const legacyRows = LEGACY_RESTORE_INSERT_ORDER.map(table => {
      const columns = db.prepare('PRAGMA table_info("' + table + '")').all().map(row => row.name);
      const rows = db.prepare('SELECT * FROM "' + table + '"').all()
        .map(row => columns.map(column => row[column]));
      return { table, columns, rows };
    });
    const checkedAt = options.restoreTimestampUtc ?? new Date().toISOString();
    if (typeof checkedAt !== "string" || !checkedAt.trim()) {
      throw new Error("A restore planning timestamp is required.");
    }

    return Object.freeze({
      encrypted_sha256: options.encryptedSha256,
      legacy_insert_order: [...LEGACY_RESTORE_INSERT_ORDER],
      legacy_insert_sql: legacyStatements.join(";\n"),
      legacy_rows: legacyRows,
      policy_history: policyHistory,
      table_counts: tableCounts,
      schema_tables: [...POLICY_APPLICATION_TABLES].sort(),
      migrations: [...POLICY_REQUIRED_MIGRATIONS],
      policy_schema_objects: schemaObjects,
      foreign_key_violations: [],
      restore_timestamp_utc: checkedAt,
      archive_statement_count: statements.length,
      policy_statement_count: policyStatements.length
    });
  } finally {
    db.close();
  }
}
