import {
  TEST_RESTORE_DATABASE_ID,
  LEGACY_RESTORE_DELETE_ORDER,
  LEGACY_RESTORE_INSERT_ORDER,
  LEGACY_RESTORE_TABLES,
  LEGACY_RESTORE_COLUMNS,
  POLICY_HISTORY_TABLES,
  POLICY_RESTORE_INSERT_ORDER,
  POLICY_HISTORY_COLUMNS,
  TEST_RESTORE_BATCH_LIMITS,
  RESTORE_RECEIPT_SQL,
  makeParameterizedInsertSql
} from "./test-d1-restore-contract.mjs";

const encoder = new TextEncoder();

function exactArray(actual, expected) {
  return Array.isArray(actual) &&
    actual.length === expected.length &&
    JSON.stringify(actual) === JSON.stringify(expected);
}

function byteLength(value) {
  return encoder.encode(value).length;
}

function validateScalar(value, label) {
  if (value === null) return;
  if (typeof value === "string") {
    if (byteLength(value) > TEST_RESTORE_BATCH_LIMITS.maxTextOrBlobBytes) {
      throw new Error("Restore value exceeds the approved D1 row-value size: " + label + ".");
    }
    return;
  }
  if (typeof value === "number" && Number.isSafeInteger(value)) return;
  throw new Error("Restore parameter has an unsupported SQL value: " + label + ".");
}

function validateStatement(statement, label) {
  if (!statement || typeof statement !== "object" || Array.isArray(statement) ||
      typeof statement.sql !== "string" || !Array.isArray(statement.params)) {
    throw new Error("Restore batch contains an invalid prepared statement descriptor: " + label + ".");
  }
  if (byteLength(statement.sql) > TEST_RESTORE_BATCH_LIMITS.maxSqlBytesPerStatement) {
    throw new Error("Restore batch contains a statement above the D1 SQL size limit.");
  }
  if (statement.params.length > TEST_RESTORE_BATCH_LIMITS.maxBoundValuesPerStatement) {
    throw new Error("Restore batch statement exceeds the D1 bound-parameter limit.");
  }
  for (const value of statement.params) validateScalar(value, label);
}

function validateReceipt(statement, plan) {
  if (statement.kind !== "restore-receipt" ||
      statement.table !== "audit_log" ||
      statement.sql !== RESTORE_RECEIPT_SQL ||
      statement.params.length !== 7) {
    throw new Error("Restore receipt statement does not match the fixed TEST receipt contract.");
  }
  const [id, actorId, action, targetType, targetId, payloadJson, createdAt] = statement.params;
  if (id !== plan.receipt_id ||
      actorId !== "TEST_RESTORE" ||
      action !== "TEST_POLICY_ARCHIVE_INITIAL_IMPORT" ||
      targetType !== "D1_DATABASE" ||
      targetId !== TEST_RESTORE_DATABASE_ID ||
      typeof payloadJson !== "string" ||
      typeof createdAt !== "string" ||
      !Number.isFinite(Date.parse(createdAt))) {
    throw new Error("Restore receipt fields do not match the pinned TEST target.");
  }
  let payload;
  try {
    payload = JSON.parse(payloadJson);
  } catch {
    throw new Error("Restore receipt payload is not valid JSON.");
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
      payload.receipt_role !== "TARGET_V2_IMPORT" ||
      payload.encrypted_sha256 !== plan.archive_sha256 ||
      payload.schema_generation !== "policy-15-table" ||
      !Number.isSafeInteger(payload.policy_revision_count) ||
      payload.policy_revision_count < 0 ||
      !Number.isSafeInteger(payload.policy_event_count) ||
      payload.policy_event_count < 0) {
    throw new Error("Restore receipt payload does not match the policy archive.");
  }
  return payload;
}

const POLICY_EVENT_TYPES = new Set([
  "DRAFT_CREATED", "VALIDATED", "PREVIEWED", "APPROVED", "SCHEDULED",
  "ACTIVATED", "SUPERSEDED", "REJECTED", "ROLLBACK_CREATED"
]);

function statementRow(statement, columns) {
  return Object.fromEntries(columns.map((column, index) => [column, statement.params[index]]));
}

async function sha256Hex(value) {
  if (!globalThis.crypto?.subtle) {
    throw new Error("Web Crypto SHA-256 is unavailable; refusing TEST policy restore.");
  }
  const digest = await globalThis.crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function requireText(value, label, maxLength = 128) {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) {
    throw new Error("Policy restore field is missing or outside its schema length: " + label + ".");
  }
}

function requireOptionalText(value, label, maxLength = 128) {
  if (value !== null) requireText(value, label, maxLength);
}

function parseJsonObject(value, label) {
  if (typeof value !== "string") throw new Error("Policy restore JSON field is not text: " + label + ".");
  let parsed;
  try { parsed = JSON.parse(value); } catch {
    throw new Error("Policy restore JSON field is invalid: " + label + ".");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Policy restore JSON field must be an object: " + label + ".");
  }
  return parsed;
}

async function validatePolicyRows(statements) {
  const rowsByTable = Object.fromEntries(POLICY_HISTORY_TABLES.map(table => [table, []]));
  for (const statement of statements) {
    if (statement.kind !== "policy-insert") continue;
    const columns = POLICY_HISTORY_COLUMNS[statement.table];
    rowsByTable[statement.table].push(statementRow(statement, columns));
  }

  const revisions = rowsByTable.policy_revisions;
  const byId = new Map();
  const revisionNumbers = new Set();
  let previousNumber = 0;
  for (const row of revisions) {
    requireText(row.id, "policy_revisions.id", 128);
    if (row.domain !== "LICENSING" || row.scope_key !== "GLOBAL" ||
        !Number.isSafeInteger(row.revision_number) || row.revision_number <= previousNumber ||
        row.schema_version !== 1 ||
        typeof row.snapshot_sha256 !== "string" || !/^[0-9a-f]{64}$/.test(row.snapshot_sha256) ||
        !["ADMIN", "SYSTEM"].includes(row.actor_type)) {
      throw new Error("Policy revision does not match the immutable LICENSING/GLOBAL schema.");
    }
    requireText(row.actor_id, "policy_revisions.actor_id", 128);
    requireText(row.reason, "policy_revisions.reason", 500);
    requireText(row.created_at, "policy_revisions.created_at");
    requireOptionalText(row.previous_revision_id, "policy_revisions.previous_revision_id", 128);
    requireOptionalText(row.effective_at, "policy_revisions.effective_at");
    requireOptionalText(row.expires_at, "policy_revisions.expires_at");
    parseJsonObject(row.snapshot_json, "policy_revisions.snapshot_json");
    if (await sha256Hex(row.snapshot_json) !== row.snapshot_sha256) {
      throw new Error("Policy revision snapshot SHA-256 does not match the serialized snapshot.");
    }
    if (row.effective_at !== null && typeof row.effective_at !== "string") {
      throw new Error("Policy revision effective_at must be text or NULL.");
    }
    if (row.expires_at !== null &&
        (typeof row.expires_at !== "string" ||
         row.effective_at === null ||
         row.expires_at <= row.effective_at)) {
      throw new Error("Policy revision expiry must be after effective_at.");
    }
    if (byId.has(row.id) || revisionNumbers.has(row.revision_number)) {
      throw new Error("Policy revision archive contains duplicate ID or revision number.");
    }
    if (row.previous_revision_id !== null) {
      const prior = byId.get(row.previous_revision_id);
      if (!prior || prior.revision_number >= row.revision_number) {
        throw new Error("Policy revision predecessor must be included earlier in the restore batch.");
      }
    }
    byId.set(row.id, row);
    revisionNumbers.add(row.revision_number);
    previousNumber = row.revision_number;
  }

  const eventIds = new Set();
  const sequences = new Map();
  for (const row of rowsByTable.policy_revision_events) {
    requireText(row.id, "policy_revision_events.id", 128);
    const revision = byId.get(row.revision_id);
    if (!revision ||
        !Number.isSafeInteger(row.sequence_number) || row.sequence_number < 1 ||
        !POLICY_EVENT_TYPES.has(row.event_type) ||
        !["ADMIN", "SYSTEM"].includes(row.actor_type) ||
        eventIds.has(row.id)) {
      throw new Error("Policy event does not match a known revision or approved event contract.");
    }
    requireText(row.actor_id, "policy_revision_events.actor_id", 128);
    requireText(row.reason, "policy_revision_events.reason", 500);
    requireText(row.created_at, "policy_revision_events.created_at");
    parseJsonObject(row.event_payload_json, "policy_revision_events.event_payload_json");
    if (row.idempotency_key === null) {
      if (row.request_sha256 !== null) {
        throw new Error("Policy event idempotency key and request SHA-256 must be present together.");
      }
    } else {
      requireText(row.idempotency_key, "policy_revision_events.idempotency_key", 200);
      if (typeof row.request_sha256 !== "string" || !/^[0-9a-f]{64}$/.test(row.request_sha256)) {
        throw new Error("Policy event request SHA-256 must be 64 lowercase hexadecimal characters.");
      }
    }
    const expectedSequence = (sequences.get(row.revision_id) ?? 0) + 1;
    if (row.sequence_number !== expectedSequence) {
      throw new Error("Policy revision event sequence must be contiguous from 1.");
    }
    sequences.set(row.revision_id, expectedSequence);
    eventIds.add(row.id);
  }

  // Every immutable revision is created atomically with its first lifecycle
  // event. A complete archive must not silently omit all events for a revision.
  for (const revision of revisions) {
    if ((sequences.get(revision.id) ?? 0) < 1) {
      throw new Error("Every immutable policy revision must contain at least one lifecycle event.");
    }
  }

  const active = rowsByTable.policy_active_revisions;
  if (active.length > 1) {
    throw new Error("LICENSING/GLOBAL restore may contain at most one active policy pointer.");
  }
  for (const row of active) {
    const revision = byId.get(row.revision_id);
    if (row.domain !== "LICENSING" || row.scope_key !== "GLOBAL" ||
        !revision || revision.revision_number !== row.revision_number ||
        revision.domain !== row.domain || revision.scope_key !== row.scope_key) {
      throw new Error("Policy active pointer does not match a restored immutable revision.");
    }
    requireText(row.revision_id, "policy_active_revisions.revision_id", 128);
    requireText(row.activated_at, "policy_active_revisions.activated_at");
    requireText(row.updated_at, "policy_active_revisions.updated_at");
  }
  return rowsByTable;
}

async function validateInitialImportPlan(plan) {
  if (plan.mode !== "EMPTY_POLICY_HISTORY_INITIAL_IMPORT" ||
      plan.schema_generation !== "policy-15-table" ||
      plan.target_database_id !== TEST_RESTORE_DATABASE_ID ||
      plan.atomic_transport !== "RESTORE_DB.batch" ||
      plan.rollback_or_trigger_bypass !== false ||
      plan.requires_explicit_owner_confirmation !== true ||
      plan.repeatable_on_same_target !== "SAME_ARCHIVE_RECEIPT_RETURNS_NOOP" ||
      plan.uncertain_outcome !== "READ_ONLY_RECEIPT_AND_COUNT_RECONCILIATION_BEFORE_ANY_RETRY" ||
      !exactArray(plan.delete_tables, LEGACY_RESTORE_DELETE_ORDER) ||
      !exactArray(plan.immutable_tables, POLICY_HISTORY_TABLES) ||
      !exactArray(plan.policy_insert_order, POLICY_RESTORE_INSERT_ORDER) ||
      plan.max_batch_statements !== TEST_RESTORE_BATCH_LIMITS.maxStatements ||
      plan.max_batch_bound_values !== TEST_RESTORE_BATCH_LIMITS.maxBoundValues ||
      typeof plan.archive_sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(plan.archive_sha256) ||
      plan.receipt_id !== "TEST-RESTORE-V2:" + plan.archive_sha256) {
    throw new Error("Restore plan metadata does not match the immutable policy-15 TEST contract.");
  }

  if (!Array.isArray(plan.statements) ||
      plan.statements.length !== plan.statement_count ||
      plan.statements.length < LEGACY_RESTORE_DELETE_ORDER.length + 1 ||
      plan.statements.length > TEST_RESTORE_BATCH_LIMITS.maxStatements) {
    throw new Error("Restore plan statement count is incomplete or outside the approved batch budget.");
  }

  let totalBoundValues = 0;
  const checked = [];
  for (const [index, statement] of plan.statements.entries()) {
    validateStatement(statement, "statement-" + index);
    totalBoundValues += statement.params.length;
    checked.push(statement);
  }
  if (totalBoundValues !== plan.total_bound_values ||
      totalBoundValues > TEST_RESTORE_BATCH_LIMITS.maxBoundValues) {
    throw new Error("Restore plan bound-value count does not match the approved batch budget.");
  }

  for (let index = 0; index < LEGACY_RESTORE_DELETE_ORDER.length; index += 1) {
    const table = LEGACY_RESTORE_DELETE_ORDER[index];
    const statement = checked[index];
    if (statement.kind !== "legacy-delete" ||
        statement.table !== table ||
        statement.sql !== 'DELETE FROM "' + table + '"' ||
        statement.params.length !== 0) {
      throw new Error("Restore legacy delete sequence is not the exact approved child-first order.");
    }
  }

  const receiptIndex = LEGACY_RESTORE_DELETE_ORDER.length;
  const receiptPayload = validateReceipt(checked[receiptIndex], plan);

  let stage = 0;
  let lastLegacyTableIndex = -1;
  let lastPolicyTableIndex = -1;
  for (let index = receiptIndex + 1; index < checked.length; index += 1) {
    const statement = checked[index];
    if (statement.kind === "legacy-insert") {
      if (stage > 0 || !LEGACY_RESTORE_TABLES.includes(statement.table)) {
        throw new Error("Restore legacy insert appears outside the approved insert section.");
      }
      const tableIndex = LEGACY_RESTORE_INSERT_ORDER.indexOf(statement.table);
      if (tableIndex < lastLegacyTableIndex) {
        throw new Error("Restore legacy inserts are not in parent-first table order.");
      }
      lastLegacyTableIndex = tableIndex;
      const expectedColumns = LEGACY_RESTORE_COLUMNS[statement.table];
      if (!expectedColumns || !exactArray(statement.columns, expectedColumns)) {
        throw new Error("Restore legacy insert column list is not the exact approved migration schema.");
      }
      const expectedSql = makeParameterizedInsertSql(statement.table, expectedColumns);
      if (statement.sql !== expectedSql || statement.params.length !== expectedColumns.length) {
        throw new Error("Restore legacy insert must use only a fixed table/column list and bound values.");
      }
      continue;
    }

    if (statement.kind === "policy-insert") {
      stage = 1;
      if (!POLICY_HISTORY_TABLES.includes(statement.table)) {
        throw new Error("Restore policy insert references an unapproved immutable table.");
      }
      const tableIndex = POLICY_RESTORE_INSERT_ORDER.indexOf(statement.table);
      if (tableIndex < lastPolicyTableIndex) {
        throw new Error("Restore policy inserts are not in the approved parent-first table order.");
      }
      lastPolicyTableIndex = tableIndex;
      const columns = POLICY_HISTORY_COLUMNS[statement.table];
      const expectedSql = makeParameterizedInsertSql(statement.table, columns);
      if (statement.sql !== expectedSql || statement.params.length !== columns.length) {
        throw new Error("Restore policy insert does not match its fixed immutable schema.");
      }
      continue;
    }

    throw new Error("Restore batch contains an unapproved statement kind.");
  }

  const allowedCountTables = [...LEGACY_RESTORE_TABLES, ...POLICY_HISTORY_TABLES].sort();
  if (!plan.table_counts || typeof plan.table_counts !== "object" ||
      Array.isArray(plan.table_counts) ||
      !exactArray(Object.keys(plan.table_counts).sort(), allowedCountTables)) {
    throw new Error("Restore row counts must contain exactly the approved 15 application tables.");
  }
  for (const table of allowedCountTables) {
    if (!Number.isSafeInteger(plan.table_counts[table]) || plan.table_counts[table] < 0) {
      throw new Error("Restore row count is invalid for " + table + ".");
    }
  }

  const expectedCounts = Object.fromEntries(allowedCountTables.map(table => [table, 0]));
  for (const statement of checked) {
    if (statement.kind === "legacy-insert" || statement.kind === "policy-insert") {
      expectedCounts[statement.table] += 1;
    }
  }
  for (const table of allowedCountTables) {
    if (expectedCounts[table] !== plan.table_counts[table]) {
      throw new Error("Restore statement row count does not match the validated manifest for " + table + ".");
    }
  }

  const policyRows = await validatePolicyRows(checked);
  if (receiptPayload.policy_revision_count !== policyRows.policy_revisions.length ||
      receiptPayload.policy_event_count !== policyRows.policy_revision_events.length) {
    throw new Error("Restore receipt policy row counts do not match the actual policy insert set.");
  }
  if (plan.table_counts.policy_revisions !== policyRows.policy_revisions.length ||
      plan.table_counts.policy_revision_events !== policyRows.policy_revision_events.length ||
      plan.table_counts.policy_active_revisions !== policyRows.policy_active_revisions.length) {
    throw new Error("Policy table row counts do not match the exact restore statements.");
  }
}

export async function validateTestD1RestorePlan(plan, confirmation) {
  if (!plan || typeof plan !== "object" || Array.isArray(plan) ||
      plan.target_database_id !== TEST_RESTORE_DATABASE_ID ||
      plan.atomic_transport !== "RESTORE_DB.batch" ||
      typeof plan.archive_sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(plan.archive_sha256)) {
    throw new Error("Restore plan is not pinned to the approved TEST database and archive digest.");
  }

  if (plan.mode === "ALREADY_IMPORTED") {
    if (plan.schema_generation !== "policy-15-table" ||
        plan.statement_count !== 0 ||
        !Array.isArray(plan.statements) || plan.statements.length !== 0 ||
        plan.total_bound_values !== 0 ||
        plan.requires_explicit_owner_confirmation !== false ||
        plan.rollback_or_trigger_bypass !== false ||
        plan.repeatable_on_same_target !== true) {
      throw new Error("Already-imported restore result must be a valid no-write receipt match.");
    }
    return Object.freeze({ mode: "ALREADY_IMPORTED", statement_count: 0, total_bound_values: 0 });
  }

  if (confirmation !== "RESTORE_TEST_V2_INITIAL_IMPORT") {
    throw new Error("Explicit owner confirmation is required for the one-time TEST v2 initial import.");
  }

  await validateInitialImportPlan(plan);

  let serialized;
  try {
    serialized = JSON.stringify(plan);
  } catch {
    throw new Error("Restore plan cannot be serialized.");
  }
  if (byteLength(serialized) > TEST_RESTORE_BATCH_LIMITS.maxRequestBodyBytes) {
    throw new Error("Restore plan exceeds the single-request TEST restore payload limit; atomic batch was not attempted.");
  }

  return Object.freeze({
    mode: "EMPTY_POLICY_HISTORY_INITIAL_IMPORT",
    statement_count: plan.statement_count,
    total_bound_values: plan.total_bound_values
  });
}

export async function executeTestD1RestoreBatch({
  db,
  bindingName,
  configuredDatabaseId,
  confirmation,
  plan
}) {
  if (bindingName !== "RESTORE_DB" ||
      configuredDatabaseId !== TEST_RESTORE_DATABASE_ID ||
      !db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new Error("Refusing restore: only the separately configured isolated TEST-only RESTORE_DB binding may execute this plan.");
  }

  const validation = await validateTestD1RestorePlan(plan, confirmation);
  if (validation.mode === "ALREADY_IMPORTED") {
    return Object.freeze({
      status: "ALREADY_IMPORTED",
      batch_called: false,
      statement_count: 0
    });
  }

  const prepared = plan.statements.map(statement => {
    const sql = db.prepare(statement.sql);
    return statement.params.length > 0 ? sql.bind(...statement.params) : sql;
  });

  // D1Database.batch() executes statements sequentially in one SQLite
  // transaction; no REST /query or multi-chunk fallback is permitted.
  const results = await db.batch(prepared);
  if (!Array.isArray(results) ||
      results.length !== prepared.length ||
      results.some(result => result?.success === false)) {
    throw new Error("TEST D1 restore batch did not return a complete successful result.");
  }

  return Object.freeze({
    status: "IMPORTED",
    batch_called: true,
    statement_count: prepared.length
  });
}
