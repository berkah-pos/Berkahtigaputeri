import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
  POLICY_APPLICATION_TABLES,
  POLICY_REQUIRED_MIGRATIONS,
  TEST_D1,
  PRODUCTION_D1
} from "../scripts/production-d1-backup.mjs";
import { decodePolicyV2ArchiveSql } from "../scripts/test-d1-restore-archive.mjs";
import { buildTestD1RestorePlan, POLICY_HISTORY_TABLES } from "../scripts/test-d1-restore-plan.mjs";
import { executeTestD1RestoreBatch } from "../scripts/test-d1-restore-batch.mjs";
import { LEGACY_RESTORE_COLUMNS } from "../scripts/test-d1-restore-contract.mjs";
import { handleTestRestore, readLimitedRequestBody } from "../src/test-restore.ts";
import { verifyTargetSnapshot } from "../scripts/restore-test-d1-policy-v2.mjs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const archiveSha = "a".repeat(64);
const customerHwid = "1".repeat(64);
const oldHwid = "2".repeat(64);
const stamp = "2026-12-25T09:00:00.000Z";

test("TEST restore request reader cancels oversized streams before buffering the full payload", async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("1234"));
      controller.enqueue(new TextEncoder().encode("5678"));
    },
    cancel() {
      cancelled = true;
    }
  });
  const request = new Request("http://127.0.0.1:8788/__test/restore/v2", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: stream,
    duplex: "half"
  });
  await assert.rejects(readLimitedRequestBody(request, 5), /PAYLOAD_TOO_LARGE/);
  assert.equal(cancelled, true);
});

test("TEST restore request reader accepts valid UTF-8 only within the byte budget", async () => {
  const request = new Request("http://127.0.0.1:8788/__test/restore/v2", {
    method: "POST",
    body: new TextEncoder().encode("aman")
  });
  assert.equal(await readLimitedRequestBody(request, 4), "aman");
  const invalidUtf8 = new Request("http://127.0.0.1:8788/__test/restore/v2", {
    method: "POST",
    body: new Uint8Array([0xc3, 0x28])
  });
  await assert.rejects(readLimitedRequestBody(invalidUtf8, 4), /INVALID_BODY_ENCODING/);
});

function hash(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function revision(id, number, previousId, days) {
  const snapshotJson = JSON.stringify({ policy: { trial_days: days, trial_enabled: true } });
  return {
    id,
    domain: "LICENSING",
    scope_key: "GLOBAL",
    revision_number: number,
    schema_version: 1,
    snapshot_json: snapshotJson,
    snapshot_sha256: hash(snapshotJson),
    previous_revision_id: previousId,
    actor_type: "SYSTEM",
    actor_id: "policy-bootstrap",
    reason: "Test archive revision " + number,
    created_at: "2026-12-25T08:00:00.000Z",
    effective_at: null,
    expires_at: null
  };
}

const rev1 = revision("policy-rev-1", 1, null, 7);
const rev2 = revision("policy-rev-2", 2, "policy-rev-1", 14);

function event(id, revisionId, sequence, type) {
  return {
    id,
    revision_id: revisionId,
    sequence_number: sequence,
    event_type: type,
    actor_type: "SYSTEM",
    actor_id: "policy-bootstrap",
    reason: "Test event " + sequence,
    event_payload_json: JSON.stringify({ test_fixture: true }),
    idempotency_key: null,
    request_sha256: null,
    created_at: "2026-12-25T08:01:00.000Z"
  };
}

const events = [
  event("event-r1-1", "policy-rev-1", 1, "DRAFT_CREATED"),
  event("event-r1-2", "policy-rev-1", 2, "VALIDATED"),
  event("event-r2-1", "policy-rev-2", 1, "DRAFT_CREATED")
];

const active = [{
  domain: "LICENSING",
  scope_key: "GLOBAL",
  revision_id: "policy-rev-2",
  revision_number: 2,
  activated_at: "2026-12-25T08:02:00.000Z",
  updated_at: "2026-12-25T08:02:00.000Z"
}];

function sqlLiteral(value) {
  if (value === null) return "NULL";
  if (typeof value === "number") return String(value);
  return "'" + String(value).replaceAll("'", "''") + "'";
}

function insertSql(table, row) {
  const columns = Object.keys(row);
  return 'INSERT INTO "' + table + '" (' +
    columns.map(column => '"' + column + '"').join(", ") +
    ") VALUES (" + columns.map(column => sqlLiteral(row[column])).join(", ") + ");";
}

function makeArchiveSql({ includePolicy = true, idempotencyKey = null, requestSha256 = null } = {}) {
  const legacyRows = [
    "INSERT INTO orders(id,customer_id,term,amount_rupiah,currency,payment_status,created_at,updated_at) " +
      "VALUES('archive-order','archive-customer','MONTHLY',99900,'IDR','PENDING','2026-12-25T08:00:00Z','2026-12-25T08:00:00Z');",
    "INSERT INTO customers(id,store_name,email,whatsapp,hwid,trial_issued_at,created_at,updated_at) " +
      "VALUES('archive-customer','Archive Shop','archive@example.test','', '" + customerHwid + "',NULL,'2026-12-25T08:00:00Z','2026-12-25T08:00:00Z');",
    insertSql("audit_log", {
      id: "TEST-RESTORE-V2:" + "b".repeat(64),
      actor_type: "SYSTEM",
      actor_id: "TEST_RESTORE",
      action: "TEST_POLICY_ARCHIVE_INITIAL_IMPORT",
      target_type: "D1_DATABASE",
      target_id: TEST_D1.id,
      new_value_json: JSON.stringify({ encrypted_sha256: "b".repeat(64) }),
      created_at: "2026-12-25T08:03:00Z"
    })
  ];
  if (!includePolicy) return legacyRows.join("\n");
  const archiveEvents = events.map((row, index) => index === 0
    ? { ...row, idempotency_key: idempotencyKey, request_sha256: requestSha256 }
    : row);
  const shuffledPolicyRows = [
    insertSql("policy_revision_events", archiveEvents[1]),
    insertSql("policy_active_revisions", active[0]),
    insertSql("policy_revisions", rev2),
    insertSql("policy_revision_events", archiveEvents[2]),
    insertSql("policy_revisions", rev1),
    insertSql("policy_revision_events", archiveEvents[0])
  ];
  return [...legacyRows, ...shuffledPolicyRows].join("\n");
}

function openDatabase({ seedExistingLegacy = false } = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const name of [
    "0001_initial.sql",
    "0002_email_outbox_delivery_metadata.sql",
    "0003_midtrans_checkout.sql",
    "0004_child3_config_admin.sql",
    "0005_child04_payload_hash_refund_timestamp.sql"
  ]) {
    db.exec(read("../migrations/" + name));
  }
  db.exec("DROP TABLE hwid_claims");
  db.exec(read("../staged-migrations/0006_immutable_policy_revisions.sql"));
  db.exec("CREATE TABLE d1_migrations(name TEXT PRIMARY KEY)");
  for (const name of [
    "0001_initial.sql",
    "0002_email_outbox_delivery_metadata.sql",
    "0003_midtrans_checkout.sql",
    "0004_child3_config_admin.sql",
    "0005_child04_payload_hash_refund_timestamp.sql",
    "0006_immutable_policy_revisions.sql"
  ]) {
    db.prepare("INSERT INTO d1_migrations(name) VALUES(?)").run(name);
  }

  if (seedExistingLegacy) {
    db.prepare(
      "INSERT INTO customers(id,store_name,email,whatsapp,hwid,trial_issued_at,created_at,updated_at) " +
      "VALUES('old-customer','Old Shop','old@example.test','','" + oldHwid + "',NULL,?,?)"
    ).run(stamp, stamp);
    db.prepare(
      "INSERT INTO orders(id,customer_id,term,amount_rupiah,currency,payment_status,created_at,updated_at) " +
      "VALUES('old-order','old-customer','MONTHLY',99900,'IDR','PENDING',?,?)"
    ).run(stamp, stamp);
  }
  return db;
}

function schemaRows(db) {
  return db.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' " +
    "AND name NOT GLOB '_cf_*' AND name<>'d1_migrations' ORDER BY name"
  ).all().map(row => row.name);
}

function policySchemaObjects(db) {
  return db.prepare(
    "SELECT type,name,sql FROM sqlite_master " +
    "WHERE name GLOB 'policy_*' OR name GLOB 'idx_policy_*' ORDER BY type,name"
  ).all();
}

function tableCounts(db) {
  return Object.fromEntries(POLICY_APPLICATION_TABLES.map(table => [
    table,
    Number(db.prepare('SELECT COUNT(*) AS count FROM "' + table + '"').get().count)
  ]));
}

function archiveCounts() {
  const overrides = {
    customers: 1,
    orders: 1,
    audit_log: 1,
    policy_revisions: 2,
    policy_revision_events: 3,
    policy_active_revisions: 1
  };
  return Object.fromEntries(POLICY_APPLICATION_TABLES.map(table => [table, overrides[table] ?? 0]));
}

function makeManifest(db, counts = archiveCounts(), digest = archiveSha) {
  return {
    version: 2,
    schema_generation: "policy-15-table",
    database_name: TEST_D1.name,
    database_id: TEST_D1.id,
    created_at_utc: stamp,
    schema_tables: [...POLICY_APPLICATION_TABLES].sort(),
    migrations: [...POLICY_REQUIRED_MIGRATIONS],
    foreign_key_violations: 0,
    tables: counts,
    policy_schema_objects: policySchemaObjects(db),
    encrypted_sha256: digest
  };
}

function decode(db, sqlText = makeArchiveSql()) {
  return decodePolicyV2ArchiveSql(sqlText, {
    encryptedSha256: archiveSha,
    restoreTimestampUtc: stamp
  });
}

function makePlan(db, options = {}) {
  const archive = options.archive ?? decode(db, options.sqlText);
  const digest = options.digest ?? archiveSha;
  const manifest = options.manifest ?? makeManifest(db, archive.table_counts, digest);
  return buildTestD1RestorePlan({
    manifest,
    encryptedSha256: digest,
    target: options.target ?? targetSnapshot(db),
    archive
  });
}

function targetSnapshot(db) {
  const counts = tableCounts(db);
  return {
    database_name: TEST_D1.name,
    database_id: TEST_D1.id,
    schema_tables: schemaRows(db),
    migrations: [...POLICY_REQUIRED_MIGRATIONS],
    foreign_key_violations: db.prepare("PRAGMA foreign_key_check").all(),
    legacy_claims_table_present: false,
    policy_schema_objects: policySchemaObjects(db),
    policy_table_counts: Object.fromEntries(POLICY_HISTORY_TABLES.map(table => [table, counts[table]])),
    table_counts: counts,
    restore_receipts: db.prepare(
      "SELECT id,actor_type,action,target_type,target_id,new_value_json FROM audit_log " +
      "WHERE action='TEST_POLICY_ARCHIVE_INITIAL_IMPORT' AND target_type='D1_DATABASE' " +
      "AND target_id=? AND actor_type='SYSTEM' ORDER BY created_at,id"
    ).all(TEST_D1.id)
  };
}

function d1Adapter(db, { failBeforeCommit = false } = {}) {
  let calls = 0;
  return {
    get calls() { return calls; },
    prepare(statementSql) {
      return {
        sql: statementSql,
        params: [],
        bind(...params) {
          this.params = params;
          return this;
        }
      };
    },
    async batch(statements) {
      calls += 1;
      db.exec("BEGIN");
      try {
        for (const statement of statements) {
          db.prepare(statement.sql).run(...(statement.params ?? []));
        }
        if (failBeforeCommit) throw new Error("Synthetic batch failure before commit");
        db.exec("COMMIT");
        return statements.map(() => ({ success: true }));
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }
  };
}

function d1ReadOnlyAdapter(db) {
  let batchCalls = 0;
  return {
    get calls() { return batchCalls; },
    prepare(statementSql) {
      let params = [];
      return {
        bind(...values) { params = values; return this; },
        async all() { return { results: db.prepare(statementSql).all(...params) }; }
      };
    },
    async batch() {
      batchCalls += 1;
      throw new Error("Preflight must never execute a batch.");
    }
  };
}

test("local shadow decoder extracts and deterministically orders unsorted policy archive rows", () => {
  const db = openDatabase();
  try {
    const decoded = decode(db);
    assert.deepEqual(decoded.schema_tables, [...POLICY_APPLICATION_TABLES].sort());
    assert.deepEqual(decoded.migrations, [...POLICY_REQUIRED_MIGRATIONS]);
    assert.equal(decoded.policy_history.revisions[0].id, "policy-rev-1");
    assert.equal(decoded.policy_history.revisions[1].id, "policy-rev-2");
    assert.deepEqual(
      decoded.policy_history.events.map(row => row.revision_id + ":" + row.sequence_number),
      ["policy-rev-1:1", "policy-rev-1:2", "policy-rev-2:1"]
    );
    assert.equal(decoded.policy_history.active_revisions[0].revision_id, "policy-rev-2");
    assert.equal(decoded.table_counts.policy_revisions, 2);
    assert.equal(decoded.table_counts.policy_revision_events, 3);
    assert.equal(decoded.table_counts.policy_active_revisions, 1);
    assert.equal(decoded.table_counts.customers, 1);
    assert.equal(decoded.table_counts.orders, 1);
    assert.equal(decoded.foreign_key_violations.length, 0);
    assert.equal(decoded.policy_schema_objects.length, 14);
    assert.equal(decoded.legacy_rows.length, 12);
    assert.deepEqual(decoded.legacy_rows.map(entry => entry.table), [
      "customers", "orders", "licenses", "verification_tokens",
      "email_outbox", "reminders_log", "audit_log", "admin_auth",
      "webhook_events", "admin_sessions", "clock_recovery_tokens", "licence_config"
    ]);
    assert.equal(decoded.legacy_rows.find(entry => entry.table === "customers").rows.length, 1);
    assert.equal(decoded.legacy_rows.find(entry => entry.table === "orders").rows.length, 1);
    for (const entry of decoded.legacy_rows) {
      assert.deepEqual(entry.columns, LEGACY_RESTORE_COLUMNS[entry.table], "legacy table columns must match migrations: " + entry.table);
    }
    assert.match(decoded.legacy_insert_sql, /INSERT INTO orders/);
    assert.ok(decoded.legacy_insert_sql.indexOf("INSERT INTO customers") <
      decoded.legacy_insert_sql.indexOf("INSERT INTO orders"));
    assert.equal(decoded.encrypted_sha256, archiveSha);
    assert.deepEqual(decoded.legacy_insert_order, [
      "customers", "orders", "licenses", "verification_tokens",
      "email_outbox", "reminders_log", "audit_log", "admin_auth",
      "webhook_events", "admin_sessions", "clock_recovery_tokens", "licence_config"
    ]);
    assert.doesNotMatch(decoded.legacy_insert_sql, /INSERT INTO policy_/);
  } finally {
    db.close();
  }
});

test("shadow decoder refuses schema mutations, DELETEs, conflict suppression and unapproved tables", () => {
  const db = openDatabase();
  try {
    const options = { encryptedSha256: archiveSha, restoreTimestampUtc: stamp };
    assert.throws(() => decodePolicyV2ArchiveSql("DROP TABLE policy_revisions;", options), /plain INSERT INTO/);
    assert.throws(() => decodePolicyV2ArchiveSql("DELETE FROM customers;", options), /plain INSERT INTO/);
    assert.throws(() => decodePolicyV2ArchiveSql("INSERT OR IGNORE INTO customers(id) VALUES('c');", options), /plain INSERT INTO/);
    assert.throws(() => decodePolicyV2ArchiveSql("INSERT INTO unapproved_table(id) VALUES('x');", options), /unapproved application table/);
    assert.throws(() => decodePolicyV2ArchiveSql("INSERT INTO customers(id) SELECT id FROM audit_log;", options), /INSERT must use VALUES/);
    assert.throws(() => decodePolicyV2ArchiveSql("INSERT INTO customers(id) VALUES('x');", { restoreTimestampUtc: stamp }), /Encrypted archive SHA-256 is required/);
  } finally {
    db.close();
  }
});

test("restore planner builds one TEST-only batch with legacy deletes and ordered immutable policy inserts", () => {
  const db = openDatabase({ seedExistingLegacy: true });
  try {
    const decoded = decode(db);
    const restorePlan = makePlan(db, { archive: decoded });
    assert.equal(restorePlan.mode, "EMPTY_POLICY_HISTORY_INITIAL_IMPORT");
    assert.equal(restorePlan.target_database_id, TEST_D1.id);
    assert.equal(restorePlan.atomic_transport, "RESTORE_DB.batch");
    assert.equal(restorePlan.rollback_or_trigger_bypass, false);
    assert.equal(restorePlan.repeatable_on_same_target, "SAME_ARCHIVE_RECEIPT_RETURNS_NOOP");
    assert.deepEqual(restorePlan.delete_tables, [
      "reminders_log", "email_outbox", "licenses", "orders", "verification_tokens",
      "customers", "webhook_events", "clock_recovery_tokens", "admin_sessions",
      "audit_log", "admin_auth", "licence_config"
    ]);
    assert.equal(restorePlan.statements[0].kind, "legacy-delete");
    assert.ok(!restorePlan.statements.some(x => /^PRAGMA\b/i.test(x.sql)));
    assert.deepEqual(
      restorePlan.statements.filter(x => x.kind === "policy-insert").map(x => x.table),
      [
        "policy_revisions", "policy_revisions",
        "policy_revision_events", "policy_revision_events", "policy_revision_events",
        "policy_active_revisions"
      ]
    );
    assert.equal(restorePlan.statements.slice(0, 12).every(x => x.kind === "legacy-delete"), true);
    assert.equal(restorePlan.statements[12].kind, "restore-receipt");
    assert.ok(!restorePlan.statements.some(x => POLICY_HISTORY_TABLES.includes(x.table) && x.kind === "legacy-delete"));
    assert.ok(!restorePlan.statements.some(x => /DELETE FROM "policy_/.test(x.sql)));
    assert.equal(restorePlan.requires_explicit_owner_confirmation, true);
  } finally {
    db.close();
  }
});

test("one atomic D1 batch imports snapshot, retains triggers and records a retry receipt", async () => {
  const db = openDatabase({ seedExistingLegacy: true });
  try {
    const decoded = decode(db);
    const restorePlan = makePlan(db, { archive: decoded });
    const adapter = d1Adapter(db);
    const result = await executeTestD1RestoreBatch({
      db: adapter,
      bindingName: "RESTORE_DB",
      configuredDatabaseId: TEST_D1.id,
      confirmation: "RESTORE_TEST_V2_INITIAL_IMPORT",
      plan: restorePlan
    });
    assert.deepEqual(result, {
      status: "IMPORTED",
      batch_called: true,
      statement_count: restorePlan.statement_count
    });
    assert.equal(adapter.calls, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM customers WHERE id='old-customer'").get().n, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM orders WHERE id='old-order'").get().n, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM customers WHERE id='archive-customer'").get().n, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM orders WHERE id='archive-order'").get().n, 1);
    assert.equal(db.prepare("SELECT revision_id FROM policy_active_revisions").get().revision_id, "policy-rev-2");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM policy_revision_events").get().n, 3);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action='TEST_POLICY_ARCHIVE_INITIAL_IMPORT'").get().n, 2);
    assert.equal(
      db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='trigger' AND name LIKE 'policy_%'").get().n,
      8
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA foreign_keys").get().foreign_keys, 1);
  } finally {
    db.close();
  }
});

test("one-batch compare-and-swap guard rejects policy history added after preflight", async () => {
  const db = openDatabase({ seedExistingLegacy: true });
  try {
    const decoded = decode(db);
    const restorePlan = makePlan(db, { archive: decoded });

    // Simulate a concurrent policy writer after the read-only preflight and
    // before the restore transaction begins.
    const lateRevision = revision("concurrent-revision", 99, null, 30);
    db.prepare(
      "INSERT INTO policy_revisions(" +
      "id,domain,scope_key,revision_number,schema_version,snapshot_json,snapshot_sha256," +
      "previous_revision_id,actor_type,actor_id,reason,created_at,effective_at,expires_at" +
      ") VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)"
    ).run(
      lateRevision.id, lateRevision.domain, lateRevision.scope_key,
      lateRevision.revision_number, lateRevision.schema_version,
      lateRevision.snapshot_json, lateRevision.snapshot_sha256,
      lateRevision.previous_revision_id, lateRevision.actor_type,
      lateRevision.actor_id, lateRevision.reason, lateRevision.created_at,
      lateRevision.effective_at, lateRevision.expires_at
    );

    const adapter = d1Adapter(db);
    await assert.rejects(executeTestD1RestoreBatch({
      db: adapter,
      bindingName: "RESTORE_DB",
      configuredDatabaseId: TEST_D1.id,
      confirmation: "RESTORE_TEST_V2_INITIAL_IMPORT",
      plan: restorePlan
    }), /CHECK constraint failed/);

    assert.equal(adapter.calls, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM customers WHERE id='old-customer'").get().n, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM customers WHERE id='archive-customer'").get().n, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM policy_revisions WHERE id='concurrent-revision'").get().n, 1);
  } finally {
    db.close();
  }
});

test("same archive retry is a read-only no-op; a different archive refuses", async () => {
  const db = openDatabase();
  try {
    const decoded = decode(db);
    const firstPlan = makePlan(db, { archive: decoded });
    const adapter = d1Adapter(db);
    await executeTestD1RestoreBatch({
      db: adapter,
      bindingName: "RESTORE_DB",
      configuredDatabaseId: TEST_D1.id,
      confirmation: "RESTORE_TEST_V2_INITIAL_IMPORT",
      plan: firstPlan
    });
    const after = targetSnapshot(db);
    const secondPlan = buildTestD1RestorePlan({
      manifest: makeManifest(db, decoded.table_counts),
      encryptedSha256: archiveSha,
      target: after,
      archive: decoded
    });
    assert.equal(secondPlan.mode, "ALREADY_IMPORTED");
    assert.equal(secondPlan.statement_count, 0);
    const beforeCalls = adapter.calls;
    const retryResult = await executeTestD1RestoreBatch({
      db: adapter,
      bindingName: "RESTORE_DB",
      configuredDatabaseId: TEST_D1.id,
      plan: secondPlan
    });
    assert.equal(retryResult.status, "ALREADY_IMPORTED");
    assert.equal(retryResult.batch_called, false);
    assert.equal(adapter.calls, beforeCalls);

    const tamperedReceiptTarget = structuredClone(after);
    const matchingReceipt = tamperedReceiptTarget.restore_receipts.find(
      receipt => receipt.id === "TEST-RESTORE-V2:" + archiveSha
    );
    assert.ok(matchingReceipt, "exact-archive restore receipt must be present in the target snapshot");
    matchingReceipt.new_value_json = JSON.stringify({
      receipt_role: "TARGET_V2_IMPORT",
      encrypted_sha256: archiveSha,
      schema_generation: "policy-15-table",
      policy_revision_count: 999,
      policy_event_count: 3
    });
    assert.throws(() => buildTestD1RestorePlan({
      manifest: makeManifest(db, decoded.table_counts),
      encryptedSha256: archiveSha,
      target: tamperedReceiptTarget,
      archive: decoded
    }), /restore receipt for another or unverifiable archive/);

    assert.throws(() => buildTestD1RestorePlan({
      manifest: makeManifest(db, decoded.table_counts, "c".repeat(64)),
      encryptedSha256: "c".repeat(64),
      target: after,
      archive: { ...decoded, encrypted_sha256: "c".repeat(64) }
    }), /restore receipt for another or unverifiable archive/);
  } finally {
    db.close();
  }
});

test("restore planner refuses any unmatched or unverifiable prior receipt before initial import", () => {
  const db = openDatabase();
  try {
    const decoded = decode(db);
    const target = targetSnapshot(db);
    target.restore_receipts = [{
      id: "TEST-RESTORE-V2:" + "b".repeat(64),
      actor_type: "SYSTEM",
      action: "TEST_POLICY_ARCHIVE_INITIAL_IMPORT",
      target_type: "D1_DATABASE",
      target_id: TEST_D1.id,
      new_value_json: JSON.stringify({
        receipt_role: "TARGET_V2_IMPORT",
        encrypted_sha256: "b".repeat(64),
        schema_generation: "policy-15-table",
        policy_revision_count: 2,
        policy_event_count: 3
      })
    }];

    assert.throws(
      () => makePlan(db, { archive: decoded, target }),
      /restore receipt for another or unverifiable archive/
    );

    target.restore_receipts[0].id = "TEST-RESTORE-V2:" + archiveSha;
    target.restore_receipts[0].new_value_json = JSON.stringify({
      receipt_role: "WRONG_ROLE",
      encrypted_sha256: archiveSha
    });
    assert.throws(
      () => makePlan(db, { archive: decoded, target }),
      /restore receipt for another or unverifiable archive/
    );
  } finally {
    db.close();
  }
});

test("restore plan rejects a decoded archive whose digest differs from the encrypted manifest", () => {
  const db = openDatabase();
  try {
    const decoded = decode(db);
    const otherSha = "b".repeat(64);
    const manifest = makeManifest(db, decoded.table_counts, otherSha);
    assert.throws(() => buildTestD1RestorePlan({
      manifest,
      encryptedSha256: otherSha,
      target: targetSnapshot(db),
      archive: decoded
    }), /does not match the encrypted archive SHA-256/);
  } finally {
    db.close();
  }
});

test("nonempty immutable history without a matching receipt refuses before a batch", () => {
  const db = openDatabase();
  try {
    db.prepare(
      "INSERT INTO policy_revisions(" +
      "id,domain,scope_key,revision_number,schema_version,snapshot_json,snapshot_sha256," +
      "actor_type,actor_id,reason,created_at" +
      ") VALUES('existing','LICENSING','GLOBAL',1,1,'{}',?,'SYSTEM','owner','existing','2026-12-25')"
    ).run(hash("{}"));
    const decoded = decode(db);
    assert.throws(() => makePlan(db, { archive: decoded }), /must be empty/);
  } finally {
    db.close();
  }
});

test("restore planner requires exact safe row counts for all 15 TEST target tables", () => {
  const db = openDatabase();
  try {
    const decoded = decode(db);
    const complete = targetSnapshot(db);
    const missing = structuredClone(complete);
    delete missing.table_counts.orders;
    assert.throws(
      () => makePlan(db, { archive: decoded, target: missing }),
      /exactly all 15 application tables/
    );

    const invalid = structuredClone(complete);
    invalid.table_counts.orders = -1;
    assert.throws(
      () => makePlan(db, { archive: decoded, target: invalid }),
      /row count is invalid for orders/
    );

    const inconsistent = structuredClone(complete);
    inconsistent.policy_table_counts.policy_revision_events = 1;
    assert.throws(
      () => makePlan(db, { archive: decoded, target: inconsistent }),
      /policy-history counts do not match/
    );
  } finally {
    db.close();
  }
});

test("restore planner rejects non-TEST target, wrong generation, foreign-key failures and legacy gaps", () => {
  const db = openDatabase();
  try {
    const decoded = decode(db);
    const manifest = makeManifest(db, decoded.table_counts);
    const target = targetSnapshot(db);
    assert.throws(() => buildTestD1RestorePlan({
      manifest, encryptedSha256: archiveSha,
      target: { ...target, database_id: PRODUCTION_D1.id }, archive: decoded
    }), /pinned TEST/);
    assert.throws(() => buildTestD1RestorePlan({
      manifest, encryptedSha256: archiveSha,
      target: { ...target, migrations: target.migrations.slice(0, 5) }, archive: decoded
    }), /do not match an approved generation/);
    assert.throws(() => buildTestD1RestorePlan({
      manifest, encryptedSha256: archiveSha,
      target: { ...target, foreign_key_violations: [{ table: "orders" }] }, archive: decoded
    }), /foreign-key/);
    assert.throws(() => buildTestD1RestorePlan({
      manifest, encryptedSha256: archiveSha,
      target: { ...target, legacy_claims_table_present: true }, archive: decoded
    }), /legacy-finalization/);
  } finally {
    db.close();
  }
});

test("restore planner rejects corrupt snapshots, missing predecessors, event gaps and pointer mismatches", () => {
  const db = openDatabase();
  try {
    const decoded = decode(db);
    const badHash = structuredClone(decoded);
    badHash.policy_history.revisions[0].snapshot_sha256 = "f".repeat(64);
    assert.throws(() => makePlan(db, { archive: badHash }), /SHA-256/);

    const missingPredecessor = structuredClone(decoded);
    missingPredecessor.policy_history.revisions[1].previous_revision_id = "missing";
    assert.throws(() => makePlan(db, { archive: missingPredecessor }), /predecessor/);

    const gap = structuredClone(decoded);
    gap.policy_history.events[1].sequence_number = 3;
    assert.throws(() => makePlan(db, { archive: gap }), /contiguous/);

    const pointer = structuredClone(decoded);
    pointer.policy_history.active_revisions[0].revision_number = 1;
    assert.throws(() => makePlan(db, { archive: pointer }), /active pointer/);
  } finally {
    db.close();
  }
});

test("restore rejects conflict-suppressing SQL, missing receipts and policy table inserts in legacy payload", () => {
  const db = openDatabase();
  try {
    const decoded = decode(db);
    assert.throws(() => makePlan(db, {
      archive: { ...decoded, legacy_insert_sql: "INSERT OR IGNORE INTO customers(id) VALUES('x');" }
    }), /plain INSERT INTO/);
    assert.throws(() => buildTestD1RestorePlan({
      manifest: makeManifest(db, decoded.table_counts),
      encryptedSha256: archiveSha,
      target: { ...targetSnapshot(db), restore_receipts: undefined },
      archive: decoded
    }), /restore-receipt preflight/);
    assert.throws(() => makePlan(db, {
      archive: { ...decoded, legacy_insert_sql: "INSERT INTO policy_revisions(id) VALUES('x');" }
    }), /non-legacy table/);
  } finally {
    db.close();
  }
});

test("one-batch failure rolls back all legacy deletes, legacy inserts and policy history", async () => {
  const db = openDatabase({ seedExistingLegacy: true });
  try {
    const decoded = decode(db);
    const restorePlan = makePlan(db, { archive: decoded });
    const adapter = d1Adapter(db, { failBeforeCommit: true });
    await assert.rejects(executeTestD1RestoreBatch({
      db: adapter,
      bindingName: "RESTORE_DB",
      configuredDatabaseId: TEST_D1.id,
      confirmation: "RESTORE_TEST_V2_INITIAL_IMPORT",
      plan: restorePlan
    }), /Synthetic batch failure/);
    assert.equal(adapter.calls, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM customers WHERE id='old-customer'").get().n, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM orders WHERE id='old-order'").get().n, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM customers WHERE id='archive-customer'").get().n, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM policy_revisions").get().n, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_log").get().n, 0);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
  }
});

test("wrong binding and missing owner confirmation refuse before db.batch", async () => {
  const db = openDatabase();
  try {
    const decoded = decode(db);
    const restorePlan = makePlan(db, { archive: decoded });
    const adapter = d1Adapter(db);
    await assert.rejects(executeTestD1RestoreBatch({
      db: adapter,
      bindingName: "PRODUCTION_DB",
      configuredDatabaseId: PRODUCTION_D1.id,
      confirmation: "RESTORE_TEST_V2_INITIAL_IMPORT",
      plan: restorePlan
    }), /isolated TEST-only/);
    await assert.rejects(executeTestD1RestoreBatch({
      db: adapter,
      bindingName: "RESTORE_DB",
      configuredDatabaseId: TEST_D1.id,
      confirmation: "NO",
      plan: restorePlan
    }), /explicit owner confirmation/i);
    assert.equal(adapter.calls, 0);
  } finally {
    db.close();
  }
});

test("RESTORE_DB TEST Worker endpoint authenticates and executes one validated atomic batch", async () => {
  const db = openDatabase({ seedExistingLegacy: true });
  try {
    const decoded = decode(db);
    const restorePlan = makePlan(db, { archive: decoded });
    const adapter = d1Adapter(db);
    const token = "unit-test-restore-token-".padEnd(48, "x");
    const env = {
      RESTORE_DB: adapter,
      TEST_RESTORE_DATABASE_ID: TEST_D1.id,
      TEST_RESTORE_TOKEN: token
    };
    const request = new Request("http://127.0.0.1:8788/__test/restore/v2", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token
      },
      body: JSON.stringify({
        confirmation: "RESTORE_TEST_V2_INITIAL_IMPORT",
        plan: restorePlan
      })
    });
    const response = await handleTestRestore(request, env);
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).data, {
      status: "IMPORTED",
      batch_called: true,
      statement_count: restorePlan.statement_count
    });
    assert.equal(adapter.calls, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM customers WHERE id='old-customer'").get().n, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM customers WHERE id='archive-customer'").get().n, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM policy_revisions").get().n, 2);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
  }
});

test("RESTORE_DB TEST Worker endpoint fails closed on missing token or non-TEST binding", async () => {
  const db = openDatabase();
  try {
    const decoded = decode(db);
    const restorePlan = makePlan(db, { archive: decoded });
    const adapter = d1Adapter(db);
    const token = "unit-test-restore-token-".padEnd(48, "x");
    const payload = JSON.stringify({
      confirmation: "RESTORE_TEST_V2_INITIAL_IMPORT",
      plan: restorePlan
    });

    const unauthenticated = await handleTestRestore(
      new Request("http://127.0.0.1:8788/__test/restore/v2", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer wrong-token" },
        body: payload
      }),
      {
        RESTORE_DB: adapter,
        TEST_RESTORE_DATABASE_ID: TEST_D1.id,
        TEST_RESTORE_TOKEN: token
      }
    );
    assert.equal(unauthenticated.status, 404);

    const wrongDatabase = await handleTestRestore(
      new Request("http://127.0.0.1:8788/__test/restore/v2", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: payload
      }),
      {
        RESTORE_DB: adapter,
        TEST_RESTORE_DATABASE_ID: PRODUCTION_D1.id,
        TEST_RESTORE_TOKEN: token
      }
    );
    assert.equal(wrongDatabase.status, 503);
    assert.equal(adapter.calls, 0);
  } finally {
    db.close();
  }
});

test("RESTORE_DB TEST Worker endpoint rejects a tampered SQL statement before db.batch", async () => {
  const db = openDatabase();
  try {
    const decoded = decode(db);
    const restorePlan = makePlan(db, { archive: decoded });
    restorePlan.statements[0].sql = "DROP TABLE customers";
    const adapter = d1Adapter(db);
    const token = "unit-test-restore-token-".padEnd(48, "x");
    const response = await handleTestRestore(
      new Request("http://127.0.0.1:8788/__test/restore/v2", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({
          confirmation: "RESTORE_TEST_V2_INITIAL_IMPORT",
          plan: restorePlan
        })
      }),
      {
        RESTORE_DB: adapter,
        TEST_RESTORE_DATABASE_ID: TEST_D1.id,
        TEST_RESTORE_TOKEN: token
      }
    );
    assert.equal(response.status, 422);
    assert.equal(adapter.calls, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='customers'").get().n, 1);
  } finally {
    db.close();
  }
});

test("TEST restore Worker config binds only RESTORE_DB to TEST and keeps local credentials ignored", async () => {
  const testConfig = await read("../wrangler.test-restore.toml");
  const productionConfig = await read("../wrangler.toml");
  const ignore = await read("../../.gitignore");
  assert.match(testConfig, /name = "berkah-pos-licensing-test-restore"/);
  assert.match(testConfig, /main = "src\/test-restore\.ts"/);
  assert.match(testConfig, /workers_dev = false/);
  assert.match(testConfig, /binding = "RESTORE_DB"/);
  assert.match(testConfig, /database_name = "berkah-pos-licensing-test"/);
  assert.match(testConfig, /database_id = "c482177c-fcbf-4082-abcc-f8e868a4347b"/);
  assert.match(testConfig, /TEST_RESTORE_DATABASE_ID = "c482177c-fcbf-4082-abcc-f8e868a4347b"/);
  assert.match(testConfig, /\[secrets\]\s+required = \["TEST_RESTORE_TOKEN"\]/);
  assert.doesNotMatch(testConfig, /TEST_RESTORE_TOKEN\s*=\s*"[^"]+"/);
  assert.doesNotMatch(testConfig, /routes\s*=|workers\.dev/);
  assert.doesNotMatch(testConfig, /bb2eb170-a0e0-4efa-b29f-3b1ed61f029c|3ec94ad0-ed54-413c-82a8-3bc274e68b81/);
  assert.match(ignore, /worker\/\.dev\.vars\*/);
  assert.doesNotMatch(productionConfig, /RESTORE_DB|c482177c-fcbf-4082-abcc-f8e868a4347b/);
  assert.doesNotMatch(await read("../src/index.ts"), /__test\/restore\/v2/);
});

test("RESTORE_DB TEST Worker endpoint rejects changed policy snapshot payload before db.batch", async () => {
  const db = openDatabase();
  try {
    const decoded = decode(db);
    const restorePlan = makePlan(db, { archive: decoded });
    const policyRevision = restorePlan.statements.find(
      statement => statement.kind === "policy-insert" && statement.table === "policy_revisions"
    );
    assert.ok(policyRevision);
    policyRevision.params[5] = JSON.stringify({ policy: { trial_days: 99 } });
    const adapter = d1Adapter(db);
    const token = "unit-test-restore-token-".padEnd(48, "x");
    const response = await handleTestRestore(
      new Request("http://127.0.0.1:8788/__test/restore/v2", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({
          confirmation: "RESTORE_TEST_V2_INITIAL_IMPORT",
          plan: restorePlan
        })
      }),
      {
        RESTORE_DB: adapter,
        TEST_RESTORE_DATABASE_ID: TEST_D1.id,
        TEST_RESTORE_TOKEN: token
      }
    );
    assert.equal(response.status, 422);
    assert.equal(adapter.calls, 0);
  } finally {
    db.close();
  }
});

test("RESTORE_DB TEST Worker endpoint rejects altered legacy columns before db.batch", async () => {
  const db = openDatabase();
  try {
    const decoded = decode(db);
    const restorePlan = makePlan(db, { archive: decoded });
    const legacyInsert = restorePlan.statements.find(statement => statement.kind === "legacy-insert");
    assert.ok(legacyInsert);
    legacyInsert.columns.push("injected_column");
    const adapter = d1Adapter(db);
    const token = "unit-test-restore-token-".padEnd(48, "x");
    const response = await handleTestRestore(
      new Request("http://127.0.0.1:8788/__test/restore/v2", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({
          confirmation: "RESTORE_TEST_V2_INITIAL_IMPORT",
          plan: restorePlan
        })
      }),
      {
        RESTORE_DB: adapter,
        TEST_RESTORE_DATABASE_ID: TEST_D1.id,
        TEST_RESTORE_TOKEN: token
      }
    );
    assert.equal(response.status, 422);
    assert.equal(adapter.calls, 0);
  } finally {
    db.close();
  }
});

test("RESTORE_DB preflight reads exact TEST schema and counts without invoking batch", async () => {
  const db = openDatabase();
  try {
    const adapter = d1ReadOnlyAdapter(db);
    const token = "unit-test-restore-token-".padEnd(48, "x");
    const response = await handleTestRestore(
      new Request("http://127.0.0.1:8788/__test/restore/v2/preflight", {
        method: "GET",
        headers: { Authorization: "Bearer " + token }
      }),
      {
        RESTORE_DB: adapter,
        TEST_RESTORE_DATABASE_ID: TEST_D1.id,
        TEST_RESTORE_TOKEN: token
      }
    );
    assert.equal(response.status, 200);
    const data = (await response.json()).data;
    assert.equal(data.database_name, TEST_D1.name);
    assert.equal(data.database_id, TEST_D1.id);
    assert.deepEqual(data.schema_tables, [...POLICY_APPLICATION_TABLES].sort());
    assert.deepEqual(data.migrations, [...POLICY_REQUIRED_MIGRATIONS]);
    assert.deepEqual(data.foreign_key_violations, []);
    assert.equal(data.legacy_claims_table_present, false);
    assert.equal(data.policy_schema_objects.length, 14);
    assert.equal(data.table_counts.policy_revisions, 0);
    assert.deepEqual(data.policy_table_counts, {
      policy_revisions: 0,
      policy_revision_events: 0,
      policy_active_revisions: 0
    });
    assert.deepEqual(data.restore_receipts, []);
    assert.equal(adapter.calls, 0);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
  }
});

test("RESTORE_DB preflight returns no target details to unauthenticated or misconfigured requests", async () => {
  const db = openDatabase();
  try {
    const adapter = d1ReadOnlyAdapter(db);
    const token = "unit-test-restore-token-".padEnd(48, "x");
    const wrongToken = await handleTestRestore(
      new Request("http://127.0.0.1:8788/__test/restore/v2/preflight", {
        method: "GET",
        headers: { Authorization: "Bearer wrong-token" }
      }),
      {
        RESTORE_DB: adapter,
        TEST_RESTORE_DATABASE_ID: TEST_D1.id,
        TEST_RESTORE_TOKEN: token
      }
    );
    assert.equal(wrongToken.status, 404);

    const wrongDatabase = await handleTestRestore(
      new Request("http://127.0.0.1:8788/__test/restore/v2/preflight", {
        method: "GET",
        headers: { Authorization: "Bearer " + token }
      }),
      {
        RESTORE_DB: adapter,
        TEST_RESTORE_DATABASE_ID: PRODUCTION_D1.id,
        TEST_RESTORE_TOKEN: token
      }
    );
    assert.equal(wrongDatabase.status, 503);
    assert.equal(adapter.calls, 0);
  } finally {
    db.close();
  }
});



test("local restore runner rejects incomplete or inconsistent policy-history count preflight", async () => {
  const db = openDatabase();
  try {
    const adapter = d1ReadOnlyAdapter(db);
    const token = "unit-test-restore-token-".padEnd(48, "x");
    const response = await handleTestRestore(
      new Request("http://127.0.0.1:8788/__test/restore/v2/preflight", {
        method: "GET",
        headers: { Authorization: "Bearer " + token }
      }),
      {
        RESTORE_DB: adapter,
        TEST_RESTORE_DATABASE_ID: TEST_D1.id,
        TEST_RESTORE_TOKEN: token
      }
    );
    assert.equal(response.status, 200);
    const snapshot = (await response.json()).data;
    assert.doesNotThrow(() => verifyTargetSnapshot(snapshot));
    assert.throws(() => verifyTargetSnapshot({
      ...snapshot,
      policy_table_counts: {
        ...snapshot.policy_table_counts,
        policy_revisions: snapshot.policy_table_counts.policy_revisions + 1
      }
    }), /policy-history counts/);
    const incomplete = { ...snapshot.policy_table_counts };
    delete incomplete.policy_active_revisions;
    assert.throws(() => verifyTargetSnapshot({
      ...snapshot,
      policy_table_counts: incomplete
    }), /policy-history counts/);
    assert.equal(adapter.calls, 0);
  } finally {
    db.close();
  }
});

test("policy-15 archive decoder and restore plan preserve event idempotency key and request digest", () => {
  const db = openDatabase();
  try {
    const idempotencyKey = "policy-restore-preserve-idempotency-0001";
    const requestSha256 = "c".repeat(64);
    const decoded = decode(db, makeArchiveSql({ idempotencyKey, requestSha256 }));
    const archivedEvent = decoded.policy_history.events.find(row => row.id === "event-r1-1");
    assert.equal(archivedEvent.idempotency_key, idempotencyKey);
    assert.equal(archivedEvent.request_sha256, requestSha256);

    const plan = makePlan(db, { archive: decoded });
    const insert = plan.statements.find(statement =>
      statement.kind === "policy-insert" &&
      statement.table === "policy_revision_events" &&
      statement.params[0] === "event-r1-1"
    );
    assert.ok(insert);
    assert.equal(insert.params[8], idempotencyKey);
    assert.equal(insert.params[9], requestSha256);
  } finally {
    db.close();
  }
});

test("RESTORE_DB executor rejects mismatched event idempotency key/hash before batch", async () => {
  const db = openDatabase();
  try {
    const plan = makePlan(db);
    const statement = plan.statements.find(item =>
      item.kind === "policy-insert" && item.table === "policy_revision_events"
    );
    assert.ok(statement);
    statement.params[8] = "idempotency-without-request-digest";
    statement.params[9] = null;
    const adapter = d1Adapter(db);
    await assert.rejects(executeTestD1RestoreBatch({
      db: adapter,
      bindingName: "RESTORE_DB",
      configuredDatabaseId: TEST_D1.id,
      confirmation: "RESTORE_TEST_V2_INITIAL_IMPORT",
      plan
    }), /request SHA-256 must be 64 lowercase hexadecimal characters/);
    assert.equal(adapter.calls, 0);
  } finally {
    db.close();
  }
});

test("RESTORE_DB executor rejects a revision with no lifecycle events before batch", async () => {
  const db = openDatabase();
  try {
    const plan = structuredClone(makePlan(db));
    plan.statements = plan.statements.filter(statement =>
      !(statement.kind === "policy-insert" &&
        statement.table === "policy_revision_events" &&
        statement.params[1] === "policy-rev-2")
    );
    plan.statement_count = plan.statements.length;
    plan.total_bound_values = plan.statements.reduce((sum, statement) => sum + statement.params.length, 0);
    plan.table_counts.policy_revision_events -= 1;
    const receipt = plan.statements.find(statement => statement.kind === "restore-receipt");
    const payload = JSON.parse(receipt.params[5]);
    payload.policy_event_count -= 1;
    receipt.params[5] = JSON.stringify(payload);

    const adapter = d1Adapter(db);
    await assert.rejects(executeTestD1RestoreBatch({
      db: adapter,
      bindingName: "RESTORE_DB",
      configuredDatabaseId: TEST_D1.id,
      confirmation: "RESTORE_TEST_V2_INITIAL_IMPORT",
      plan
    }), /at least one lifecycle event/);
    assert.equal(adapter.calls, 0);
  } finally {
    db.close();
  }
});

test("RESTORE_DB executor rejects unsupported policy snapshot schema version before batch", async () => {
  const db = openDatabase();
  try {
    const plan = makePlan(db);
    const revisionInsert = plan.statements.find(statement =>
      statement.kind === "policy-insert" && statement.table === "policy_revisions"
    );
    assert.ok(revisionInsert);
    revisionInsert.params[4] = 2;
    const adapter = d1Adapter(db);
    await assert.rejects(executeTestD1RestoreBatch({
      db: adapter,
      bindingName: "RESTORE_DB",
      configuredDatabaseId: TEST_D1.id,
      confirmation: "RESTORE_TEST_V2_INITIAL_IMPORT",
      plan
    }), /LICENSING\/GLOBAL schema/);
    assert.equal(adapter.calls, 0);
  } finally {
    db.close();
  }
});

