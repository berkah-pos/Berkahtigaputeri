import { createHash } from "node:crypto";
import {
  LEGACY_APPLICATION_TABLES,
  POLICY_APPLICATION_TABLES,
  POLICY_REQUIRED_MIGRATIONS,
  TEST_D1,
  resolveD1SchemaGeneration,
  validatePolicySchemaObjects
} from "./production-d1-backup.mjs";
import { validateBackupManifest } from "./backup-manifest.mjs";
import { splitSqlStatements } from "./d1-rest-test.mjs";

import {
  LEGACY_RESTORE_DELETE_ORDER,
  LEGACY_RESTORE_INSERT_ORDER,
  LEGACY_RESTORE_COLUMNS,
  POLICY_HISTORY_TABLES,
  POLICY_RESTORE_INSERT_ORDER,
  POLICY_HISTORY_COLUMNS,
  TEST_RESTORE_BATCH_LIMITS,
  RESTORE_RECEIPT_SQL,
  makeParameterizedInsertSql
} from "./test-d1-restore-contract.mjs";
export {
  LEGACY_RESTORE_DELETE_ORDER,
  LEGACY_RESTORE_INSERT_ORDER,
  POLICY_HISTORY_TABLES,
  POLICY_RESTORE_INSERT_ORDER,
  POLICY_HISTORY_COLUMNS,
  TEST_RESTORE_BATCH_LIMITS
};

const POLICY_EVENT_TYPES = new Set([
  "DRAFT_CREATED", "VALIDATED", "PREVIEWED", "APPROVED", "SCHEDULED",
  "ACTIVATED", "SUPERSEDED", "REJECTED", "ROLLBACK_CREATED"
]);

const encoder = new TextEncoder();

function exactSortedSet(actual, expected) {
  return Array.isArray(actual) &&
    actual.length === expected.length &&
    JSON.stringify([...actual].sort()) === JSON.stringify([...expected].sort());
}

function byteLength(value) {
  return encoder.encode(value).length;
}

function assertRows(rows, label) {
  if (!Array.isArray(rows)) throw new Error(label + " must be an array.");
  for (const [index, row] of rows.entries()) {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      throw new Error(label + " contains an invalid row at index " + index + ".");
    }
  }
}

function validateExactColumns(row, table) {
  const expected = POLICY_HISTORY_COLUMNS[table];
  const actual = Object.keys(row);
  if (!exactSortedSet(actual, expected)) {
    throw new Error(table + " archive row does not contain the exact approved columns.");
  }
}

function validateScalar(value, label) {
  if (value === null) return;
  if (typeof value === "string") {
    if (byteLength(value) > TEST_RESTORE_BATCH_LIMITS.maxTextOrBlobBytes) {
      throw new Error("Policy restore value exceeds the D1 row-value limit: " + label + ".");
    }
    return;
  }
  if (typeof value === "number" && Number.isSafeInteger(value)) return;
  throw new Error("Policy restore field has an unsupported SQL value: " + label + ".");
}

function validateRevisionRows(rows) {
  assertRows(rows, "policy_revisions");
  const byId = new Map();
  const numbers = new Set();
  const ordered = [...rows].sort((a, b) => a.revision_number - b.revision_number);

  for (const row of ordered) {
    validateExactColumns(row, "policy_revisions");
    for (const column of POLICY_HISTORY_COLUMNS.policy_revisions) {
      validateScalar(row[column], "policy_revisions." + column);
    }
    if (typeof row.id !== "string" || !row.id.trim() ||
        row.domain !== "LICENSING" || row.scope_key !== "GLOBAL" ||
        !Number.isSafeInteger(row.revision_number) || row.revision_number < 1 ||
        !Number.isSafeInteger(row.schema_version) || row.schema_version < 1 ||
        typeof row.snapshot_json !== "string" ||
        typeof row.snapshot_sha256 !== "string" ||
        !/^[0-9a-f]{64}$/.test(row.snapshot_sha256) ||
        !["ADMIN", "SYSTEM"].includes(row.actor_type) ||
        typeof row.actor_id !== "string" || !row.actor_id.trim() ||
        typeof row.reason !== "string" || !row.reason.trim() ||
        typeof row.created_at !== "string" || !row.created_at.trim()) {
      throw new Error("Policy revision row has invalid typed fields.");
    }
    let snapshot;
    try {
      snapshot = JSON.parse(row.snapshot_json);
    } catch {
      throw new Error("Policy revision snapshot is not valid JSON.");
    }
    if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
      throw new Error("Policy revision snapshot must be a JSON object.");
    }
    const digest = createHash("sha256").update(row.snapshot_json, "utf8").digest("hex");
    if (digest !== row.snapshot_sha256) {
      throw new Error("Policy revision snapshot SHA-256 does not match its JSON payload.");
    }
    if (row.effective_at !== null && typeof row.effective_at !== "string") {
      throw new Error("Policy revision effective_at must be text or NULL.");
    }
    if (row.expires_at !== null && typeof row.expires_at !== "string") {
      throw new Error("Policy revision expires_at must be text or NULL.");
    }
    if (row.expires_at !== null &&
        (row.effective_at === null || row.expires_at <= row.effective_at)) {
      throw new Error("Policy revision expiry must be after its effective timestamp.");
    }
    if (byId.has(row.id) || numbers.has(row.revision_number)) {
      throw new Error("Policy revision archive contains a duplicate ID or revision number.");
    }
    if (row.previous_revision_id !== null) {
      const prior = byId.get(row.previous_revision_id);
      if (!prior || prior.revision_number >= row.revision_number ||
          prior.domain !== row.domain || prior.scope_key !== row.scope_key) {
        throw new Error("Policy revision predecessor is absent or not an earlier revision.");
      }
    }
    byId.set(row.id, row);
    numbers.add(row.revision_number);
  }
  return { rows: ordered, byId };
}

function validateEventRows(rows, revisions) {
  assertRows(rows, "policy_revision_events");
  const ordered = [...rows].sort((a, b) => {
    const left = revisions.byId.get(a.revision_id);
    const right = revisions.byId.get(b.revision_id);
    return (left?.revision_number ?? Number.MAX_SAFE_INTEGER) -
      (right?.revision_number ?? Number.MAX_SAFE_INTEGER) ||
      a.sequence_number - b.sequence_number;
  });
  const ids = new Set();
  const sequences = new Map();

  for (const row of ordered) {
    validateExactColumns(row, "policy_revision_events");
    for (const column of POLICY_HISTORY_COLUMNS.policy_revision_events) {
      validateScalar(row[column], "policy_revision_events." + column);
    }
    const revision = revisions.byId.get(row.revision_id);
    if (typeof row.id !== "string" || !row.id.trim() || !revision ||
        !Number.isSafeInteger(row.sequence_number) || row.sequence_number < 1 ||
        !POLICY_EVENT_TYPES.has(row.event_type) ||
        !["ADMIN", "SYSTEM"].includes(row.actor_type) ||
        typeof row.actor_id !== "string" || !row.actor_id.trim() ||
        typeof row.reason !== "string" || !row.reason.trim() ||
        typeof row.event_payload_json !== "string" ||
        typeof row.created_at !== "string" || !row.created_at.trim() ||
        ids.has(row.id)) {
      throw new Error("Policy revision event row has invalid typed fields or reference.");
    }
    let payload;
    try {
      payload = JSON.parse(row.event_payload_json);
    } catch {
      throw new Error("Policy revision event payload is not valid JSON.");
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error("Policy revision event payload must be a JSON object.");
    }
    ids.add(row.id);
    const expected = (sequences.get(row.revision_id) ?? 0) + 1;
    if (row.sequence_number !== expected) {
      throw new Error("Policy revision event sequence must be contiguous from 1 for each revision.");
    }
    sequences.set(row.revision_id, expected);
  }
  return ordered;
}

function validateActiveRows(rows, revisions) {
  assertRows(rows, "policy_active_revisions");
  if (rows.length > 1) {
    throw new Error("LICENSING/GLOBAL policy archive may contain at most one active pointer.");
  }
  for (const row of rows) {
    validateExactColumns(row, "policy_active_revisions");
    for (const column of POLICY_HISTORY_COLUMNS.policy_active_revisions) {
      validateScalar(row[column], "policy_active_revisions." + column);
    }
    const revision = revisions.byId.get(row.revision_id);
    if (row.domain !== "LICENSING" || row.scope_key !== "GLOBAL" ||
        !revision || revision.revision_number !== row.revision_number ||
        revision.domain !== row.domain || revision.scope_key !== row.scope_key ||
        typeof row.activated_at !== "string" || !row.activated_at.trim() ||
        typeof row.updated_at !== "string" || !row.updated_at.trim()) {
      throw new Error("Policy active pointer does not match an archived policy revision.");
    }
  }
  return [...rows];
}

function makePolicyInsert(table, row) {
  const columns = POLICY_HISTORY_COLUMNS[table];
  const sql = makeParameterizedInsertSql(table, columns);
  const params = columns.map(name => row[name]);
  return { kind: "policy-insert", table, sql, params };
}

function makeLegacyInsertStatements(archive, expectedSqlStatements) {
  const entries = archive.legacy_rows;
  if (!Array.isArray(entries) || entries.length !== LEGACY_RESTORE_INSERT_ORDER.length) {
    throw new Error("V2 archive legacy row snapshot must contain every approved legacy table.");
  }
  const statements = [];
  for (let index = 0; index < LEGACY_RESTORE_INSERT_ORDER.length; index += 1) {
    const table = LEGACY_RESTORE_INSERT_ORDER[index];
    const entry = entries[index];
    if (!entry || entry.table !== table || !Array.isArray(entry.columns) ||
        !Array.isArray(entry.rows) ||
        !exactSortedSet(entry.columns, LEGACY_RESTORE_COLUMNS[table]) ||
        JSON.stringify(entry.columns) !== JSON.stringify(LEGACY_RESTORE_COLUMNS[table])) {
      throw new Error("V2 archive legacy row snapshot is out of order or does not match the exact migration columns.");
    }
    const sql = makeParameterizedInsertSql(table, LEGACY_RESTORE_COLUMNS[table]);
    for (const row of entry.rows) {
      if (!Array.isArray(row) || row.length !== entry.columns.length) {
        throw new Error("V2 archive legacy row does not match its column list.");
      }
      for (const value of row) validateScalar(value, "legacy-insert." + table);
      statements.push({
        kind: "legacy-insert",
        table,
        columns: [...entry.columns],
        sql,
        params: [...row]
      });
    }
  }
  if (statements.length !== expectedSqlStatements.length) {
    throw new Error("V2 archive legacy row count does not match its validated SQL insert count.");
  }
  return statements;
}

function extractLegacyInsertTable(statement) {
  const match = statement.match(
    /^INSERT\s+INTO\s+(?:"((?:[^"]|"")*)"|\x60([^\x60]+)\x60|\[([^\]]+)\]|([A-Za-z_][A-Za-z0-9_]*))(?=\s|\()/i
  );
  if (!match) {
    throw new Error("V2 archive legacy section may contain only plain INSERT INTO statements.");
  }
  const suffix = statement.slice(match[0].length);
  if (!/^(?:\s*\([^;]*\))?\s+VALUES\s*\(/i.test(suffix) &&
      !/^\s+DEFAULT\s+VALUES$/i.test(suffix)) {
    throw new Error("V2 archive INSERT must use VALUES or DEFAULT VALUES; INSERT SELECT is not allowed.");
  }
  return (match[1] ?? match[2] ?? match[3] ?? match[4]).replaceAll('""', '"');
}

function validateLegacyInsertSql(sql) {
  if (typeof sql !== "string" || !sql.trim()) return [];
  const statements = splitSqlStatements(sql);
  const allowed = new Set(LEGACY_APPLICATION_TABLES);
  for (const statement of statements) {
    if (byteLength(statement) > TEST_RESTORE_BATCH_LIMITS.maxSqlBytesPerStatement) {
      throw new Error("Legacy archive INSERT exceeds the D1 SQL statement size limit.");
    }
    const table = extractLegacyInsertTable(statement);
    if (!allowed.has(table)) {
      throw new Error("V2 archive legacy section references a non-legacy table: " + table + ".");
    }
    if (/^INSERT\s+OR\s+/i.test(statement)) {
      throw new Error("V2 restore refuses conflict-suppressing legacy INSERT statements.");
    }
  }
  return statements;
}

function countMapMatches(actual, expected, label) {
  if (!actual || typeof actual !== "object" || Array.isArray(actual) ||
      !exactSortedSet(Object.keys(actual), Object.keys(expected))) {
    throw new Error(label + " must contain counts for exactly the 15 approved tables.");
  }
  for (const name of Object.keys(expected)) {
    if (!Number.isSafeInteger(Number(actual[name])) ||
        Number(actual[name]) !== Number(expected[name]) ||
        Number(actual[name]) < 0) {
      throw new Error(label + " row count does not match the archive manifest for " + name + ".");
    }
  }
}

export function buildTestD1RestorePlan({
  manifest,
  encryptedSha256,
  target,
  archive
}) {
  const manifestCheck = validateBackupManifest(manifest, encryptedSha256);
  if (manifestCheck.source !== "Production" && manifestCheck.source !== "TEST") {
    throw new Error("V2 restore archive source is not approved.");
  }
  if (manifestCheck.schema_generation !== "policy-15-table" ||
      manifest.version !== 2 || manifest.schema_generation !== "policy-15-table") {
    throw new Error("Policy-history restore requires a version-2 policy archive.");
  }
  if (!target || target.database_name !== TEST_D1.name || target.database_id !== TEST_D1.id) {
    throw new Error("Policy-history restore target is not the pinned TEST licensing D1.");
  }

  const generation = resolveD1SchemaGeneration(target.schema_tables, target.migrations);
  if (generation.id !== "policy-15-table" ||
      !exactSortedSet(target.schema_tables, POLICY_APPLICATION_TABLES)) {
    throw new Error("TEST restore target is not the exact policy 15-table / 0001-0006 generation.");
  }
  if (!Array.isArray(target.foreign_key_violations) || target.foreign_key_violations.length !== 0 ||
      target.legacy_claims_table_present !== false) {
    throw new Error("TEST restore target failed foreign-key or legacy-finalization preflight.");
  }
  validatePolicySchemaObjects(target.policy_schema_objects);

  const targetCounts = target.policy_table_counts;
  if (!targetCounts || typeof targetCounts !== "object" || Array.isArray(targetCounts) ||
      !exactSortedSet(Object.keys(targetCounts), POLICY_HISTORY_TABLES)) {
    throw new Error("TEST restore target policy-history counts are incomplete.");
  }
  const targetTableCounts = target.table_counts;
  if (!targetTableCounts || typeof targetTableCounts !== "object" ||
      Array.isArray(targetTableCounts) ||
      !exactSortedSet(Object.keys(targetTableCounts), POLICY_APPLICATION_TABLES)) {
    throw new Error("TEST restore target row counts must cover exactly all 15 application tables.");
  }
  for (const table of POLICY_APPLICATION_TABLES) {
    if (!Number.isSafeInteger(targetTableCounts[table]) || targetTableCounts[table] < 0) {
      throw new Error("TEST restore target row count is invalid for " + table + ".");
    }
  }
  for (const table of POLICY_HISTORY_TABLES) {
    if (!Number.isSafeInteger(targetCounts[table]) || targetCounts[table] < 0 ||
        targetCounts[table] !== targetTableCounts[table]) {
      throw new Error("TEST restore target policy-history counts do not match the complete 15-table row-count map.");
    }
  }
  const receipts = target.restore_receipts;
  if (!Array.isArray(receipts)) {
    throw new Error("TEST restore-receipt preflight is required before planning a v2 import.");
  }
  if (!archive || typeof archive !== "object" ||
      archive.encrypted_sha256 !== encryptedSha256) {
    throw new Error("Decoded policy archive is missing or does not match the encrypted archive SHA-256.");
  }
  countMapMatches(archive.table_counts, manifest.tables, "Decoded archive");
  const revisions = validateRevisionRows(archive.policy_history?.revisions ?? []);
  const events = validateEventRows(archive.policy_history?.events ?? [], revisions);
  const active = validateActiveRows(archive.policy_history?.active_revisions ?? [], revisions);
  for (const [table, length] of [
    ["policy_revisions", revisions.rows.length],
    ["policy_revision_events", events.length],
    ["policy_active_revisions", active.length]
  ]) {
    if (Number(manifest.tables[table]) !== length) {
      throw new Error("Decoded policy archive row count does not match manifest for " + table + ".");
    }
  }

  const receiptId = "TEST-RESTORE-V2:" + encryptedSha256;
  if ((archive.legacy_insert_sql ?? "").includes(receiptId)) {
    throw new Error("V2 archive already contains its own future restore receipt ID.");
  }

  if (receipts.length > 0) {
    const matching = receipts.filter(row =>
      row?.id === receiptId &&
      row?.action === "TEST_POLICY_ARCHIVE_INITIAL_IMPORT" &&
      row?.target_type === "D1_DATABASE" &&
      row?.target_id === TEST_D1.id &&
      row?.actor_type === "SYSTEM" &&
      typeof row?.new_value_json === "string" &&
      (() => {
        try {
          const payload = JSON.parse(row.new_value_json);
          return payload.encrypted_sha256 === encryptedSha256 &&
            payload.receipt_role === "TARGET_V2_IMPORT" &&
            payload.schema_generation === "policy-15-table" &&
            payload.policy_revision_count === Number(manifest.tables.policy_revisions) &&
            payload.policy_event_count === Number(manifest.tables.policy_revision_events);
        } catch {
          return false;
        }
      })()
    );
    if (matching.length > 1) {
      throw new Error("TEST target has duplicate receipts for this archive; refuse automatic retry.");
    }
    if (matching.length === 0) {
      throw new Error("TEST target contains a restore receipt for another or unverifiable archive; refuse initial import.");
    }
    if (matching.length === 1) {
    const expectedFinalCounts = {
      ...manifest.tables,
      audit_log: Number(manifest.tables.audit_log) + 1
    };
    countMapMatches(target.table_counts, expectedFinalCounts, "Already-imported TEST target");
    for (const table of POLICY_HISTORY_TABLES) {
      if (Number(targetCounts[table]) !== Number(manifest.tables[table])) {
        throw new Error("Matching restore receipt exists but immutable policy row counts differ; refuse automatic retry.");
      }
    }
    return Object.freeze({
      mode: "ALREADY_IMPORTED",
      target_database_name: TEST_D1.name,
      target_database_id: TEST_D1.id,
      schema_generation: "policy-15-table",
      archive_sha256: encryptedSha256,
      statement_count: 0,
      total_bound_values: 0,
      statements: [],
      atomic_transport: "RESTORE_DB.batch",
      requires_explicit_owner_confirmation: false,
      repeatable_on_same_target: true,
      rollback_or_trigger_bypass: false
    });
    }
  }

  for (const table of POLICY_HISTORY_TABLES) {
    if (Number(targetCounts[table]) !== 0) {
      throw new Error("Refusing v2 restore: " + table +
        " must be empty. Immutable policy history is never deleted, replaced or ignored.");
    }
  }

  const legacyInserts = validateLegacyInsertSql(archive.legacy_insert_sql ?? "");
  const legacyInsertStatements = makeLegacyInsertStatements(archive, legacyInserts);
  const receiptPayload = JSON.stringify({
    receipt_role: "TARGET_V2_IMPORT",
    encrypted_sha256: encryptedSha256,
    schema_generation: "policy-15-table",
    policy_revision_count: revisions.rows.length,
    policy_event_count: events.length
  });
  const restoreTimestamp = archive.restore_timestamp_utc;
  if (typeof restoreTimestamp !== "string" || !restoreTimestamp.trim()) {
    throw new Error("A restore execution timestamp is required for the append-only audit receipt.");
  }
  const receiptSql = RESTORE_RECEIPT_SQL;

  const restoreReceipt = {
    kind: "restore-receipt",
    table: "audit_log",
    sql: receiptSql,
    params: [
      receiptId,
      "TEST_RESTORE",
      "TEST_POLICY_ARCHIVE_INITIAL_IMPORT",
      "D1_DATABASE",
      TEST_D1.id,
      receiptPayload,
      restoreTimestamp
    ]
  };

  const statements = [
    ...LEGACY_RESTORE_DELETE_ORDER.map(table => ({
      kind: "legacy-delete",
      table,
      sql: 'DELETE FROM "' + table + '"',
      params: []
    })),
    // This conditional receipt is the in-transaction compare-and-swap guard.
    // If policy history or the approved schema changed after read-only preflight,
    // the CHECK constraint rejects actor_type=INVALID and D1 rolls back the batch.
    restoreReceipt,
    ...legacyInsertStatements,
    ...revisions.rows.map(row => makePolicyInsert("policy_revisions", row)),
    ...events.map(row => makePolicyInsert("policy_revision_events", row)),
    ...active.map(row => makePolicyInsert("policy_active_revisions", row))
  ];

  let totalBoundValues = 0;
  for (const statement of statements) {
    const sqlBytes = byteLength(statement.sql);
    if (sqlBytes > TEST_RESTORE_BATCH_LIMITS.maxSqlBytesPerStatement) {
      throw new Error("Restore batch contains a SQL statement above the D1 statement-size limit.");
    }
    if (!Array.isArray(statement.params) ||
        statement.params.length > TEST_RESTORE_BATCH_LIMITS.maxBoundValuesPerStatement) {
      throw new Error("Restore batch statement exceeds the D1 bound-parameter limit.");
    }
    totalBoundValues += statement.params.length;
    for (const value of statement.params) validateScalar(value, statement.kind + "." + statement.table);
  }
  if (statements.length > TEST_RESTORE_BATCH_LIMITS.maxStatements) {
    throw new Error("Restore plan exceeds the approved single-batch statement budget.");
  }
  if (totalBoundValues > TEST_RESTORE_BATCH_LIMITS.maxBoundValues) {
    throw new Error("Restore plan exceeds the approved single-batch binding budget.");
  }

  return Object.freeze({
    mode: "EMPTY_POLICY_HISTORY_INITIAL_IMPORT",
    archive_sha256: encryptedSha256,
    receipt_id: receiptId,
    target_database_name: TEST_D1.name,
    target_database_id: TEST_D1.id,
    schema_generation: "policy-15-table",
    table_counts: { ...manifest.tables },
    delete_tables: [...LEGACY_RESTORE_DELETE_ORDER],
    immutable_tables: [...POLICY_HISTORY_TABLES],
    policy_insert_order: [...POLICY_RESTORE_INSERT_ORDER],
    statement_count: statements.length,
    total_bound_values: totalBoundValues,
    max_batch_statements: TEST_RESTORE_BATCH_LIMITS.maxStatements,
    max_batch_bound_values: TEST_RESTORE_BATCH_LIMITS.maxBoundValues,
    statements,
    atomic_transport: "RESTORE_DB.batch",
    requires_explicit_owner_confirmation: true,
    repeatable_on_same_target: "SAME_ARCHIVE_RECEIPT_RETURNS_NOOP",
    uncertain_outcome: "READ_ONLY_RECEIPT_AND_COUNT_RECONCILIATION_BEFORE_ANY_RETRY",
    rollback_or_trigger_bypass: false
  });
}

