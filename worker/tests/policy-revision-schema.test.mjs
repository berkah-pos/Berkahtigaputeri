import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const legacyMigrations = [
  "0001_initial.sql",
  "0002_email_outbox_delivery_metadata.sql",
  "0003_midtrans_checkout.sql",
  "0004_child3_config_admin.sql",
  "0005_child04_payload_hash_refund_timestamp.sql"
];

function databaseWithLegacySchema() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const name of legacyMigrations) {
    db.exec(read("../migrations/" + name));
  }
  const legacyClaims = db.prepare("SELECT COUNT(*) AS count FROM hwid_claims").get();
  assert.equal(legacyClaims.count, 0);
  db.exec("DROP TABLE hwid_claims");
  db.exec(read("../staged-migrations/0006_immutable_policy_revisions.sql"));
  return db;
}

function digest(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function insertRevision(db, {
  id,
  revisionNumber,
  previousRevisionId = null,
  snapshot = { policy: { trial_days: 7, trial_enabled: true } },
  domain = "LICENSING",
  scope = "GLOBAL",
  reason = "Initial owner policy snapshot"
}) {
  const snapshotJson = JSON.stringify(snapshot);
  db.prepare(
    "INSERT INTO policy_revisions(" +
    "id,domain,scope_key,revision_number,schema_version,snapshot_json,snapshot_sha256," +
    "previous_revision_id,actor_type,actor_id,reason,created_at" +
    ") VALUES(?,?,?,?,1,?,?,?,'ADMIN','owner-1',?,?)"
  ).run(
    id, domain, scope, revisionNumber, snapshotJson, digest(snapshotJson),
    previousRevisionId, reason, "2026-12-25T00:00:00.000Z"
  );
  return snapshotJson;
}

function insertEvent(
  db,
  revisionId,
  sequenceNumber,
  eventType = "DRAFT_CREATED",
  { idempotencyKey = null, requestSha256 = null } = {}
) {
  db.prepare(
    "INSERT INTO policy_revision_events(" +
    "id,revision_id,sequence_number,event_type,actor_type,actor_id,reason," +
    "idempotency_key,request_sha256,created_at" +
    ") VALUES(?,?,?,?,'ADMIN','owner-1','Recorded by migration test',?,?,?)"
  ).run(
    "event-" + revisionId + "-" + sequenceNumber,
    revisionId,
    sequenceNumber,
    eventType,
    idempotencyKey,
    requestSha256,
    "2026-12-25T00:01:00.000Z"
  );
}

test("staged policy revision migration extends the finalized 12-table schema to exactly 15 tables", () => {
  const db = databaseWithLegacySchema();
  try {
    const tables = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' " +
      "AND name NOT GLOB '_cf_*' AND name<>'d1_migrations' ORDER BY name"
    ).all().map(row => row.name);
    assert.deepEqual(tables, [
      "admin_auth", "admin_sessions", "audit_log", "clock_recovery_tokens",
      "customers", "email_outbox", "licence_config", "licenses", "orders",
      "policy_active_revisions", "policy_revision_events", "policy_revisions",
      "reminders_log", "verification_tokens", "webhook_events"
    ]);

    const foreignKeys = db.prepare("PRAGMA foreign_key_check").all();
    assert.deepEqual(foreignKeys, []);

    const revisionsSql = db.prepare(
      "SELECT sql FROM sqlite_master WHERE type='table' AND name='policy_revisions'"
    ).get().sql;
    assert.match(revisionsSql, /snapshot_json TEXT NOT NULL/i);
    assert.match(revisionsSql, /snapshot_sha256 TEXT NOT NULL/i);
    assert.match(revisionsSql, /previous_revision_id TEXT/i);

    const activeSql = db.prepare(
      "SELECT sql FROM sqlite_master WHERE type='table' AND name='policy_active_revisions'"
    ).get().sql;
    assert.match(activeSql, /PRIMARY KEY \(domain, scope_key\)/i);
  } finally {
    db.close();
  }
});

test("revision snapshots are JSON objects with hexadecimal SHA-256 digests computed by the caller", () => {
  const db = databaseWithLegacySchema();
  try {
    const snapshotJson = insertRevision(db, { id: "rev-1", revisionNumber: 1 });
    const stored = db.prepare(
      "SELECT snapshot_json,snapshot_sha256 FROM policy_revisions WHERE id='rev-1'"
    ).get();
    assert.equal(stored.snapshot_json, snapshotJson);
    assert.equal(stored.snapshot_sha256, digest(snapshotJson));

    assert.throws(() => db.prepare(
      "INSERT INTO policy_revisions(" +
      "id,domain,scope_key,revision_number,schema_version,snapshot_json,snapshot_sha256," +
      "actor_type,actor_id,reason,created_at" +
      ") VALUES('bad-json','LICENSING','GLOBAL',2,1,'[]',?,'ADMIN','owner-1','invalid snapshot','2026-12-25')"
    ).run("a".repeat(64)));

    const invalidSnapshot = JSON.stringify({ policy: { trial_days: 7 } });
    assert.throws(() => db.prepare(
      "INSERT INTO policy_revisions(" +
      "id,domain,scope_key,revision_number,schema_version,snapshot_json,snapshot_sha256," +
      "actor_type,actor_id,reason,created_at" +
      ") VALUES('bad-hash','LICENSING','GLOBAL',2,1,?,?,'ADMIN','owner-1','invalid checksum','2026-12-25')"
    ).run(invalidSnapshot, "z".repeat(64)));
  } finally {
    db.close();
  }
});

test("revision rows and lifecycle events are append-only", () => {
  const db = databaseWithLegacySchema();
  try {
    insertRevision(db, { id: "rev-1", revisionNumber: 1 });
    insertEvent(db, "rev-1", 1);
    assert.throws(() => db.prepare(
      "UPDATE policy_revisions SET reason='rewritten' WHERE id='rev-1'"
    ).run(), /immutable/);
    assert.throws(() => db.prepare(
      "DELETE FROM policy_revisions WHERE id='rev-1'"
    ).run(), /immutable/);
    assert.throws(() => db.prepare(
      "UPDATE policy_revision_events SET reason='rewritten' WHERE id='event-rev-1-1'"
    ).run(), /immutable/);
    assert.throws(() => db.prepare(
      "DELETE FROM policy_revision_events WHERE id='event-rev-1-1'"
    ).run(), /immutable/);
    assert.throws(() => insertEvent(db, "rev-1", 3), /contiguous/);
    insertEvent(db, "rev-1", 2, "VALIDATED");
    assert.equal(db.prepare(
      "SELECT COUNT(*) AS count FROM policy_revision_events WHERE revision_id='rev-1'"
    ).get().count, 2);
  } finally {
    db.close();
  }
});

test("revision predecessor must already exist earlier in the initial LICENSING/GLOBAL scope", () => {
  const db = databaseWithLegacySchema();
  try {
    insertRevision(db, { id: "rev-1", revisionNumber: 1 });
    insertRevision(db, {
      id: "rev-2",
      revisionNumber: 2,
      previousRevisionId: "rev-1",
      reason: "Second version"
    });
    assert.throws(() => insertRevision(db, {
      id: "rev-missing-predecessor",
      revisionNumber: 3,
      previousRevisionId: "future-revision"
    }), /predecessor must be an earlier revision/);
    assert.throws(() => insertRevision(db, {
      id: "rev-unsupported-scope",
      revisionNumber: 3,
      scope: "TENANT:123"
    }));
  } finally {
    db.close();
  }
});

test("active policy pointer follows strictly increasing revisions; rollback uses a new revision", () => {
  const db = databaseWithLegacySchema();
  try {
    insertRevision(db, { id: "rev-1", revisionNumber: 1 });
    insertRevision(db, {
      id: "rev-2",
      revisionNumber: 2,
      previousRevisionId: "rev-1",
      snapshot: { policy: { trial_days: 14, trial_enabled: true } },
      reason: "Owner approved change"
    });
    insertRevision(db, {
      id: "rev-3-rollback",
      revisionNumber: 3,
      previousRevisionId: "rev-2",
      snapshot: { policy: { trial_days: 7, trial_enabled: true } },
      reason: "Rollback to the prior policy snapshot"
    });
    db.prepare(
      "INSERT INTO policy_active_revisions(domain,scope_key,revision_id,revision_number,activated_at,updated_at) " +
      "VALUES('LICENSING','GLOBAL','rev-1',1,'2026-12-25T00:00:00Z','2026-12-25T00:00:00Z')"
    ).run();
    db.prepare(
      "UPDATE policy_active_revisions SET revision_id='rev-2',revision_number=2," +
      "activated_at='2026-12-25T00:02:00Z',updated_at='2026-12-25T00:02:00Z' " +
      "WHERE domain='LICENSING' AND scope_key='GLOBAL'"
    ).run();
    assert.throws(() => db.prepare(
      "UPDATE policy_active_revisions SET revision_id='rev-1',revision_number=1," +
      "updated_at='2026-12-25T00:03:00Z' WHERE domain='LICENSING' AND scope_key='GLOBAL'"
    ).run(), /advance/);
    db.prepare(
      "UPDATE policy_active_revisions SET revision_id='rev-3-rollback',revision_number=3," +
      "activated_at='2026-12-25T00:04:00Z',updated_at='2026-12-25T00:04:00Z' " +
      "WHERE domain='LICENSING' AND scope_key='GLOBAL'"
    ).run();
    assert.equal(db.prepare(
      "SELECT revision_id,revision_number FROM policy_active_revisions WHERE domain='LICENSING' AND scope_key='GLOBAL'"
    ).get().revision_id, "rev-3-rollback");
    assert.equal(db.prepare(
      "SELECT revision_number FROM policy_active_revisions WHERE domain='LICENSING' AND scope_key='GLOBAL'"
    ).get().revision_number, 3);
    assert.throws(() => db.prepare(
      "DELETE FROM policy_active_revisions WHERE domain='LICENSING' AND scope_key='GLOBAL'"
    ).run(), /cannot be deleted/);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
  }
});

test("policy events and active pointers cannot reference missing revisions", () => {
  const db = databaseWithLegacySchema();
  try {
    assert.throws(() => insertEvent(db, "missing-revision", 1));
    assert.throws(() => db.prepare(
      "INSERT INTO policy_active_revisions(domain,scope_key,revision_id,revision_number,activated_at,updated_at) " +
      "VALUES('LICENSING','GLOBAL','missing-revision',1,'2026-12-25','2026-12-25')"
    ).run());
  } finally {
    db.close();
  }
});

test("policy apply events persist unique idempotency keys bound to a request digest", () => {
  const db = databaseWithLegacySchema();
  try {
    insertRevision(db, { id: "rev-1", revisionNumber: 1 });
    const requestHash = "a".repeat(64);
    insertEvent(db, "rev-1", 1, "APPROVED", {
      idempotencyKey: "apply-licensing-global-0001",
      requestSha256: requestHash
    });

    const stored = db.prepare(
      "SELECT idempotency_key,request_sha256 FROM policy_revision_events WHERE revision_id='rev-1'"
    ).get();
    assert.equal(stored.idempotency_key, "apply-licensing-global-0001");
    assert.equal(stored.request_sha256, requestHash);

    assert.throws(() => insertEvent(db, "rev-1", 2, "APPROVED", {
      idempotencyKey: "apply-licensing-global-0001",
      requestSha256: requestHash
    }), /UNIQUE constraint failed/);

    assert.throws(() => db.prepare(
      "INSERT INTO policy_revision_events(" +
      "id,revision_id,sequence_number,event_type,actor_type,actor_id,reason," +
      "idempotency_key,request_sha256,created_at" +
      ") VALUES('bad-idempotency','rev-1',2,'APPROVED','ADMIN','owner-1','bad pair','key-only',NULL,'2026-12-25')"
    ).run(), /CHECK constraint failed/);

    assert.throws(() => db.prepare(
      "INSERT INTO policy_revision_events(" +
      "id,revision_id,sequence_number,event_type,actor_type,actor_id,reason," +
      "idempotency_key,request_sha256,created_at" +
      ") VALUES('bad-digest','rev-1',2,'APPROVED','ADMIN','owner-1','bad digest','bad-hash','zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz','2026-12-25')"
    ).run(), /CHECK constraint failed/);

    insertEvent(db, "rev-1", 2, "VALIDATED");
    insertEvent(db, "rev-1", 3, "PREVIEWED");
    assert.equal(db.prepare(
      "SELECT COUNT(*) AS count FROM policy_revision_events WHERE revision_id='rev-1'"
    ).get().count, 3);
  } finally {
    db.close();
  }
});
