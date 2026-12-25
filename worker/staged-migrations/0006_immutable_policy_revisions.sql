-- STAGED ONLY: do not move into worker/migrations or apply to any D1 database
-- until backup-manifest, Production export, TEST restore, and migration gates
-- support both the existing 12-table schema and this 15-table schema.
--
-- The snapshot and lifecycle history are append-only. Runtime state is derived
-- from policy_revision_events; only policy_active_revisions is mutable, and its
-- pointer may advance only to a higher revision number. Rollback creates a new
-- revision containing a previous snapshot rather than moving the pointer back.

PRAGMA foreign_keys = ON;

CREATE TABLE policy_revisions (
  id TEXT PRIMARY KEY
    CHECK (length(trim(id)) BETWEEN 1 AND 128),
  domain TEXT NOT NULL
    CHECK (domain IN ('LICENSING')),
  scope_key TEXT NOT NULL DEFAULT 'GLOBAL'
    CHECK (scope_key = 'GLOBAL'),
  revision_number INTEGER NOT NULL
    CHECK (typeof(revision_number) = 'integer' AND revision_number > 0),
  schema_version INTEGER NOT NULL
    CHECK (typeof(schema_version) = 'integer' AND schema_version > 0),
  snapshot_json TEXT NOT NULL
    CHECK (json_valid(snapshot_json) AND json_type(snapshot_json) = 'object'),
  snapshot_sha256 TEXT NOT NULL
    CHECK (
      length(snapshot_sha256) = 64 AND
      snapshot_sha256 NOT GLOB '*[^0-9a-f]*'
    ),
  previous_revision_id TEXT,
  actor_type TEXT NOT NULL
    CHECK (actor_type IN ('ADMIN','SYSTEM')),
  actor_id TEXT NOT NULL
    CHECK (length(trim(actor_id)) BETWEEN 1 AND 128),
  reason TEXT NOT NULL
    CHECK (length(trim(reason)) BETWEEN 1 AND 500),
  created_at TEXT NOT NULL,
  effective_at TEXT,
  expires_at TEXT,
  UNIQUE (domain, scope_key, revision_number),
  UNIQUE (id, domain, scope_key),
  UNIQUE (id, domain, scope_key, revision_number),
  FOREIGN KEY (previous_revision_id, domain, scope_key)
    REFERENCES policy_revisions(id, domain, scope_key)
    ON DELETE RESTRICT,
  CHECK (previous_revision_id IS NULL OR previous_revision_id <> id),
  CHECK (
    expires_at IS NULL OR
    (effective_at IS NOT NULL AND expires_at > effective_at)
  )
);

CREATE INDEX idx_policy_revisions_scope_number
  ON policy_revisions(domain, scope_key, revision_number DESC);

CREATE TRIGGER policy_revisions_validate_predecessor
BEFORE INSERT ON policy_revisions
WHEN NEW.previous_revision_id IS NOT NULL
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1
      FROM policy_revisions AS prior
      WHERE prior.id = NEW.previous_revision_id
        AND prior.domain = NEW.domain
        AND prior.scope_key = NEW.scope_key
        AND prior.revision_number < NEW.revision_number
    )
    THEN RAISE(ABORT, 'policy predecessor must be an earlier revision in the same scope')
  END;
END;

CREATE TRIGGER policy_revisions_immutable_update
BEFORE UPDATE ON policy_revisions
BEGIN
  SELECT RAISE(ABORT, 'policy revisions are immutable');
END;

CREATE TRIGGER policy_revisions_immutable_delete
BEFORE DELETE ON policy_revisions
BEGIN
  SELECT RAISE(ABORT, 'policy revisions are immutable');
END;

CREATE TABLE policy_revision_events (
  id TEXT PRIMARY KEY
    CHECK (length(trim(id)) BETWEEN 1 AND 128),
  revision_id TEXT NOT NULL
    REFERENCES policy_revisions(id) ON DELETE RESTRICT,
  sequence_number INTEGER NOT NULL
    CHECK (typeof(sequence_number) = 'integer' AND sequence_number > 0),
  event_type TEXT NOT NULL
    CHECK (event_type IN (
      'DRAFT_CREATED',
      'VALIDATED',
      'PREVIEWED',
      'APPROVED',
      'SCHEDULED',
      'ACTIVATED',
      'SUPERSEDED',
      'REJECTED',
      'ROLLBACK_CREATED'
    )),
  actor_type TEXT NOT NULL
    CHECK (actor_type IN ('ADMIN','SYSTEM')),
  actor_id TEXT NOT NULL
    CHECK (length(trim(actor_id)) BETWEEN 1 AND 128),
  reason TEXT NOT NULL
    CHECK (length(trim(reason)) BETWEEN 1 AND 500),
  event_payload_json TEXT NOT NULL DEFAULT '{}'
    CHECK (json_valid(event_payload_json) AND json_type(event_payload_json) = 'object'),
  idempotency_key TEXT
    CHECK (idempotency_key IS NULL OR length(trim(idempotency_key)) BETWEEN 1 AND 200),
  request_sha256 TEXT
    CHECK (request_sha256 IS NULL OR (
      length(request_sha256) = 64 AND
      request_sha256 NOT GLOB '*[^0-9a-f]*'
    )),
  created_at TEXT NOT NULL,
  UNIQUE (revision_id, sequence_number),
  CHECK (
    (idempotency_key IS NULL AND request_sha256 IS NULL) OR
    (idempotency_key IS NOT NULL AND request_sha256 IS NOT NULL)
  )
);

CREATE INDEX idx_policy_revision_events_order
  ON policy_revision_events(revision_id, sequence_number DESC);

CREATE UNIQUE INDEX idx_policy_revision_events_idempotency_key
  ON policy_revision_events(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TRIGGER policy_revision_events_next_sequence
BEFORE INSERT ON policy_revision_events
BEGIN
  SELECT CASE
    WHEN NEW.sequence_number <> COALESCE((
      SELECT MAX(sequence_number) + 1
      FROM policy_revision_events
      WHERE revision_id = NEW.revision_id
    ), 1)
    THEN RAISE(ABORT, 'policy event sequence must be contiguous')
  END;
END;

CREATE TRIGGER policy_revision_events_immutable_update
BEFORE UPDATE ON policy_revision_events
BEGIN
  SELECT RAISE(ABORT, 'policy revision events are immutable');
END;

CREATE TRIGGER policy_revision_events_immutable_delete
BEFORE DELETE ON policy_revision_events
BEGIN
  SELECT RAISE(ABORT, 'policy revision events are immutable');
END;

CREATE TABLE policy_active_revisions (
  domain TEXT NOT NULL
    CHECK (domain IN ('LICENSING')),
  scope_key TEXT NOT NULL DEFAULT 'GLOBAL'
    CHECK (scope_key = 'GLOBAL'),
  revision_id TEXT NOT NULL,
  revision_number INTEGER NOT NULL
    CHECK (typeof(revision_number) = 'integer' AND revision_number > 0),
  activated_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (domain, scope_key),
  FOREIGN KEY (revision_id, domain, scope_key, revision_number)
    REFERENCES policy_revisions(id, domain, scope_key, revision_number)
    ON DELETE RESTRICT
);

CREATE TRIGGER policy_active_revisions_forward_only
BEFORE UPDATE ON policy_active_revisions
WHEN NEW.domain <> OLD.domain
  OR NEW.scope_key <> OLD.scope_key
  OR NEW.revision_number <= OLD.revision_number
BEGIN
  SELECT RAISE(ABORT, 'active policy pointer must advance; rollback creates a new revision');
END;

CREATE TRIGGER policy_active_revisions_no_delete
BEFORE DELETE ON policy_active_revisions
BEGIN
  SELECT RAISE(ABORT, 'active policy pointer cannot be deleted');
END;
