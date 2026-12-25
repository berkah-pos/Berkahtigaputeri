# BERKAH POS — Dynamic Business Control Plane Architecture

**Version:** 1.0  
**Decision date:** 25 December 2026  
**Status:** Owner-directed architecture contract; implementation and Production acceptance remain staged  
**Runtime:** Cloudflare Worker `berkah-pos-licensing` + D1; private static owner console `/admin/`

## 1. Decision

BERKAH POS must not require a Worker or website redeployment for routine business-policy changes that the shipped software already knows how to evaluate.

Adopt an **owner-controlled, data-driven Dynamic Business Control Plane**:

1. Owner changes supported policy values through the private Admin Console.
2. The Worker validates and persists the change in D1.
3. Runtime handlers resolve the effective policy from D1 using bounded caching and fresh reads at critical transaction boundaries.
4. Each commercial operation records the policy snapshot/revision it used.
5. Every change is attributable, auditable, reviewable and recoverable.

**No deployment for an existing supported setting.** A code release remains necessary to add a new evaluator, API, database structure, algorithm, security mechanism or Android client capability.

D1 must never store arbitrary executable JavaScript, SQL, shell commands or unrestricted expressions. It stores typed values/rules that shipped code explicitly understands.

## 2. Existing implementation verified

The project already has the foundation; it must be completed rather than rebuilt.

| Component | Current source |
|---|---|
| Owner interface | `src/pages/admin.astro` |
| Browser logic | `src/scripts/admin-console.js` |
| Worker configuration | `worker/src/config.ts` |
| Worker Admin routes | `worker/src/admin.ts` |
| Operations guide | `docs/ADMIN_CONSOLE.md` |

Implemented contracts include:
- `GET /api/admin/config` and `PUT /api/admin/config`;
- singleton D1 row `licence_config`;
- typed `LicenseConfig`, allowlisted keys and server-side ranges;
- password/PBKDF2, TOTP, server-side session, CSRF and secure cookies;
- step-up TOTP for price/trial-sensitive changes;
- audit old/new values and owner-alert queue;
- Worker runtime config loading with a 60-second cache and forced refresh on selected critical paths;
- invalid/missing config marked invalid; defaults are not valid Production policy.

Current configurable keys are `trial_enabled`, `trial_days`, `monthly_days`, `annual_days`, `grace_days`, `reminder_paid_days`, `reminder_trial_days`, `price_monthly`, `price_annual`, `hwid_reset_cooldown_days`, and `verification_expiry_minutes`.

Changing one of these existing values through the owner console is a D1 policy operation, not a Worker source deployment.

## 3. Dynamic decisions versus software releases

| Change | Control | Redeploy? |
|---|---|---|
| Existing trial enablement/duration | D1 policy config | No |
| Existing monthly/annual price or term | D1 policy config | No |
| Existing grace/reminder/cooldown values | D1 policy config | No |
| Existing backend capability toggle | Typed feature flag enforced by owning service | No |
| Threshold/eligibility parameter understood by shipped evaluator | Typed D1 policy | No |
| New rule/evaluator not supported by shipped code | Code + tests | Yes |
| New route, schema, algorithm or authorization/security control | Code/schema release | Yes |
| Feature absent from installed offline Android APK | Signed Android release | Yes |
| Worker traffic, signer/key, release identity | Separate release/security gate | Explicit operation |

The control plane governs licensing, commercial and explicitly approved operational metadata only. It does not become a cloud POS database: products, stock, sales, transactions and reports remain in local Android Room storage.

## 4. Target policy model

### 4.1 Code-owned typed registry

Every dynamic decision must have a code-owned descriptor containing:
- stable key/domain and type;
- valid range/allowed values;
- scope (global by default);
- risk class and required authentication/approval;
- effective-time semantics;
- snapshot-at-transaction or live-evaluation semantics;
- cache/freshness requirement;
- enforcement point and test coverage.

The Admin UI should render supported settings from this registry. Unknown keys remain rejected server-side. Adding support for a new policy *kind* may require one engineering release; changing its value afterwards does not.

### 4.2 Immutable policy revisions

Add immutable full-snapshot revisions. Each revision stores:
- revision ID/number, schema version, policy domain and scope;
- complete validated snapshot and canonical checksum;
- prior revision ID;
- actor, reason, created/approved timestamps;
- optional effective/expiry timestamps;
- state: `DRAFT`, `VALIDATED`, `SCHEDULED`, `ACTIVE`, `SUPERSEDED` or `REJECTED`.

Keep `licence_config` as the compatibility active view for existing Worker handlers while revision history is introduced. Do not rewrite old revision rows.

### 4.3 Change lifecycle

`DRAFT → VALIDATE → PREVIEW DIFF → OWNER APPROVAL → APPLY/SCHEDULE → ACTIVE → SUPERSEDED`

- Preview displays old/new values, ranges, risk, effective time and snapshot/live impact; it performs no write.
- Apply uses an expected active revision to reject stale-console overwrites.
- Idempotency prevents duplicate submissions after retry.
- Revision, active view and audit record commit atomically.
- Scheduled changes activate from server-side effective time; no browser must remain open.
- Rollback copies a prior snapshot into a **new revision**. History is append-only.

### 4.4 Feature flags

Flags may gate only code paths already shipped. Each flag has a code-defined key, owner, default, scope, risk and server enforcement point.

Flags cannot add absent code, bypass signed licensing/entitlements, disable payment verification/security, or unlock an Android capability absent from the installed offline APK. Flags are not a substitute for authorization.

## 5. Policy evaluation semantics

Every key declares when its value takes effect.

- **Snapshot policy:** copy the resolved value/revision into the operation record at the agreed boundary. Later admin changes do not silently reprice or rewrite existing orders, licenses or pending accepted requests.
- **Live policy:** resolve at evaluation time only where the product contract explicitly permits existing records to be affected.
- **Kill switch:** blocks admission of new operations. It does not silently revoke already accepted pending operations; emergency revocation is a separate audited owner action.

Initial recommended semantics:
- price and plan term snapshot at order creation;
- trial eligibility checked at request acceptance;
- trial duration and verification expiry snapshot with the pending verification request; issuance consumes that snapshot;
- `trial_enabled=false` blocks new requests but does not silently revoke accepted pending verifications;
- issued licenses retain their issued terms; future changes do not mutate them.

This removes ambiguity between a value displayed when a user requests a trial and the value eventually issued.

### Prompt 16 implementation — operation-time policy boundaries

| Boundary | Classification | Enforcement |
|---|---|---|
| Paid order acceptance | SNAPSHOT | Price and plan term are resolved at `POST /api/order`; later settlement consumes the stored order snapshots. `grace_days_snapshot` is retained as historical trace data. |
| New trial request acceptance | LIVE gate, then SNAPSHOT | `trial_enabled` is checked live. On acceptance, `trial_days_snapshot` and `verification_expiry_minutes_snapshot` are persisted on the pending verification row. |
| Verification resend | PRESERVE SNAPSHOT | Resending an accepted request rotates its one-time token but carries forward the original trial-duration and verification-expiry snapshots. |
| Trial confirmation and issuance | SNAPSHOT | The signed license expiry is computed from `trial_days_snapshot`; the consumed verification row and issued license retain the same duration. |
| License status evaluation | LIVE | Current `grace_days` controls status labels only. It does not alter `exp`, extend access, or unlock writes after expiry. |
| Reminder scheduling | LIVE | `reminder_paid_days` and `reminder_trial_days` are evaluated during each scheduled reminder pass. |
| HWID reset acceptance | LIVE | `hwid_reset_cooldown_days` is evaluated when the owner submits the reset request. |

**Legacy pending verification rule:** a pending row with a NULL or invalid request-time policy snapshot is never issued using current configuration. Confirmation supersedes the row, cancels any still-queued verification payload, and appends a PII-minimized audit event. A fresh request is required when Trial is enabled. Resend preserves valid snapshots and cannot turn a legacy row without a known offer into a newly accepted offer.

## 6. Cache and consistency contract

Current config cache TTL is 60 seconds. Invalidation in one Worker isolate is not a global cross-isolate invalidation mechanism.

Target rules:
- normal display/read paths may use a documented bounded cache;
- trial acceptance, email verification/issuance, order creation, payment settlement and other critical state transitions use a fresh policy read or validated revision;
- every operation records its policy snapshot/revision;
- missing/corrupt/unsupported config or D1 outage fails closed; default fallback is never treated as authorized Production config;
- Admin UI exposes active revision, last update, effective time and stale-data warning.

## 7. Security, audit and data boundaries

- The owner console is the supported operator write path; no manual Production D1 edits for routine policy changes.
- Preserve password + TOTP, CSRF, HttpOnly/Secure/SameSite cookies, session expiry/revocation and server-side validation.
- Sensitive price, trial, entitlement and feature activation changes require step-up authentication. Higher-impact actions may require a second approver if company governance adds one.
- Audit actor, reason, old/new snapshot, revision, effective time, approval class and notification status.
- Owner alerts remain idempotent/retryable; provider failures are visible. Never expose credentials or secret material.
- TEST and Production use separate D1 bindings and operator evidence.
- No email, TOTP seed, recovery code, API token, private key, full HWID or password in policy payloads/audit/browser storage/chat.

## 8. Verified gaps to close

| Gap | Required closure |
|---|---|
| Production Admin enrollment/login/protected read-write/session/logout not owner-accepted | Complete owner-controlled `/admin/` operational acceptance |
| No immutable full policy revision history | Add revision table and active revision pointer |
| No preview/scheduling/rollback workflow | Add preview, effective time and rollback-as-new-revision |
| No optimistic concurrency guard | Add expected revision and conflict response |
| Fixed config allowlist | Add code-owned typed policy registry; keep unknown keys rejected |
| Isolate-local cache invalidation | Expose revision/freshness and force refresh on critical operations |
| Snapshot semantics not comprehensive | Store terms/revision with accepted orders and pending verification operations |
| Only limited dynamic kill switches | Add typed feature-flag registry for existing code paths only |

## 9. Delivery and acceptance plan

### Phase A — Owner-controlled operational acceptance
1. Verify required Production secrets through official Cloudflare secret management without displaying their values.
2. Complete first-owner enrollment only if no ACTIVE owner exists.
3. Owner logs in to `/admin/` using the owner's own password/authenticator.
4. Verify protected config read, monitoring and audit.
5. Perform a separately approved low-impact configuration write through the UI; verify audit/alert and no unintended customer-facing effect.
6. Verify session expiry and logout revocation.
7. No manual SQL and no credential sharing with agents.

### Phase B — Versioned policy core
1. D1 migration for immutable revisions and active revision.
2. Typed policy registry, canonical snapshot/checksum, expected-revision conflict and idempotent writes.
3. Preview, history and rollback-as-new-revision.
4. Optional effective-time scheduling with deterministic Worker-side evaluation.
5. Tests for concurrent edits, malformed values, cache staleness, rollback and fail-closed behavior.

### Phase C — Coverage
1. Complete licensing/commercial decision coverage.
2. Add feature flags for existing backend capabilities.
3. Add per-product/per-tenant scope only where explicitly required and supported.
4. Keep POS transactions/catalog/inventory local; no cloud sync.

### Phase D — Production acceptance
- Owner auth and protected read/write accepted.
- TEST and Production isolation proven.
- Expected revision is resolved by Worker.
- Orders/verification/licenses store the policy revision/snapshot used.
- No supported policy value requires redeployment.
- New code/schema/security/client capabilities continue through separate release gates.

### Acceptance matrix

| Scenario | Expected result |
|---|---|
| Change existing price | Future orders use new value; no redeploy |
| Change trial duration | New requests use new duration; accepted pending requests keep their snapshot |
| Disable trial | New requests blocked after fresh read; accepted pending requests retain defined terms |
| Invalid value | Rejected; active revision unchanged |
| Stale browser revision | Conflict; no overwrite |
| Preview only | No D1 mutation |
| Scheduled change | Activates by server time, not browser presence |
| Rollback | New revision restores prior snapshot; history retained |
| D1 unavailable/corrupt | Critical operation fails closed |
| Flag for code not shipped | Rejected/unknown |
| Feature absent from installed APK | Cannot be enabled remotely |
| POS transaction data | Remains local; no Worker/D1 transfer |

## 10. Owner approval and operational boundary

The owner has stated that they accept responsibility for the owner-controlled operational-acceptance steps required to prove the existing control plane. This authorizes preparation and guidance for those acceptance steps.

It does not authorize disclosure of secrets, arbitrary Production writes, manual SQL, Worker promotion/rollback, traffic changes, payments, refunds or customer-facing actions outside their separately recorded approval. Every such separately gated action retains its own scope and evidence requirements.

The previously approved one-time Trial request remains separate and has not been submitted by this architecture decision.

## 11. Non-goals

- No cloud storage/sync of Android POS transactions, products, stock or reports.
- No arbitrary code execution or unrestricted policy expressions in D1.
- No remote AI, Firebase or telemetry.
- No Play Store/Play Console dependency.
- No automatic Worker deployment when a supported policy value changes.
- No downgrade of prior PASS or `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY` states.

## 12. Decision summary

Adopt this Dynamic Business Control Plane as the long-term BERKAH POS operating contract. Complete owner acceptance of the existing D1-backed Admin Console, then evolve it into immutable, versioned, previewable and rollback-capable policies. Routine supported business decisions become data changes; software capability changes remain controlled releases.

## 13. Staged immutable revision schema — first implementation checkpoint

**Checkpoint:** DCP-POLICY-SCHEMA-01  
**Implementation state:** staged for review; not an executable Wrangler migration and not applied to any D1 database.

The first schema artifact is deliberately stored at
`worker/staged-migrations/0006_immutable_policy_revisions.sql`, outside the active
`worker/migrations` directory. The active migration chain therefore remains
0001–0005 until the backup/restore compatibility gate below is complete.

The staged schema introduces three narrowly scoped tables:

| Table | Responsibility | Mutation rule |
|---|---|---|
| `policy_revisions` | Full LICENSING/GLOBAL snapshot, schema version, revision number, predecessor, actor, reason, timestamps and checksum | Immutable; UPDATE and DELETE rejected |
| `policy_revision_events` | Append-only lifecycle evidence with per-revision contiguous sequence numbers | Immutable; UPDATE and DELETE rejected |
| `policy_active_revisions` | Pointer to the active revision | May advance only to a higher revision number; cannot be deleted |

The initial schema intentionally supports only the global licensing policy domain. Tenant-specific scopes and additional policy domains must be introduced through a separately reviewed typed-registry change, not by accepting arbitrary scope strings.

A rollback does not move the active pointer backwards. The service must create a new revision whose validated snapshot copies the chosen earlier snapshot, record a `ROLLBACK_CREATED` event, and advance the active pointer to that new revision. The old revisions and events remain intact.

The schema checks that snapshot payloads are JSON objects, that checksum values have the SHA-256 hexadecimal shape, and that revision/event references and ordering satisfy their relational constraints. The future Worker service must compute the canonical snapshot digest and verify that it matches the stored checksum; the SQL shape constraint alone does not prove the digest matches the JSON bytes.

### Mandatory backup/restore compatibility gate before activation

Current backup and restore tooling explicitly validates the frozen 12 application tables and migrations 0001–0005. The addition of three policy tables changes that contract to 15 application tables and six migrations. Activating migration 0006 before updating the compatibility tooling would make existing backup/readiness assertions fail and could leave restored TEST data inconsistent.

Before moving this SQL into `worker/migrations`, engineering must:

1. Extend backup manifest validation, read-only snapshot verification, export allowlists, TEST restore validation and CI workflows to understand both supported generations: legacy 12-table / migrations 0001–0005, and new 15-table / migrations 0001–0006.
2. Preserve historical 12-table archive validation. Do not rewrite or invalidate old manifests or owner-confirmed archive/restore evidence.
3. Define a controlled TEST-only reset/restore procedure for the three new tables. Their append-only triggers intentionally reject ordinary DELETE; a restore must not silently bypass that contract or leave stale active policy state.
4. Add local SQLite tests for old-archive compatibility, new schema/table counts, migration history, foreign keys, restoration behavior and policy history preservation/reset semantics.
5. Only after these checks pass, move the reviewed SQL into the active migration directory and apply it to isolated TEST D1 using the existing guarded TEST migration path. A Production D1 migration is a separate owner-approved operation and is not implied by this implementation checkpoint.

No existing backup, restore, RPO/RTO or Production readiness gate is rerun by this staged schema work.

### Current execution boundary

- No `wrangler d1 migrations apply` was run.
- No TEST or Production D1 query/write, migration, restore or backup was run.
- No Worker build, deploy, promotion, rollback or traffic change was run.
- No Admin login/config update, Trial, email, order, payment, key, secret, signing or APK publication was performed.
- Android source and local POS data boundaries are unchanged.

The next engineering checkpoint is backup/restore dual-generation compatibility. Only then can the staged schema become part of the active migration chain.


## 14. Prompt 13 schema hardening — idempotency and safe bootstrap contract

The staged migration remains outside `worker/migrations`. This change is still source/test-only and does not authorize applying migration 0006 to TEST or Production.

### 14.1 Immutable idempotency evidence

`policy_revision_events` now carries nullable `idempotency_key` and `request_sha256` fields as a paired value. A partial unique index `idx_policy_revision_events_idempotency_key` enforces one committed event per non-null key without preventing ordinary lifecycle events that do not represent an idempotent apply request.

- Both fields must be NULL or both present.
- The key is bounded to 1–200 non-whitespace characters.
- The request digest must be 64 lowercase hexadecimal SHA-256 characters.
- A repeated key is resolved by reading the existing event and comparing the request digest: same digest returns the recorded outcome; a different digest is a conflict and must not create a second revision.
- The idempotency key and digest are immutable because the containing event row is immutable.
- The schema stores no credentials, TOTP, session token or raw customer/installation identifier in the idempotency record.

The index is part of the approved 15-table / six-migration generation's schema-object allowlist; it does not add a sixteenth table. Backup manifest validation must reject a purported policy generation that omits this index or its paired-field constraints.

### 14.2 Compatibility and baseline bootstrap from `licence_config`

Migration 0006 must not rewrite or delete the singleton `licence_config` row. It remains the compatibility active view until the versioned policy service is fully accepted.

The SQL migration deliberately does not invent a baseline revision or a checksum in SQL. SQLite/D1 does not provide the application's canonical JSON serialization contract. The first policy-service initialization must, inside one D1 transaction:

1. Read and validate the existing singleton `licence_config` row using the same typed registry/range rules as the current Worker.
2. Build the complete schema-version-1 LICENSING/GLOBAL snapshot from all supported fields (including trial, term, grace, reminder, price, cooldown and verification-expiry values); do not use defaults when the row is absent or invalid.
3. Canonicalize the snapshot using a deterministic, documented key ordering and UTF-8 encoding, then compute SHA-256 in Worker code.
4. If no active revision exists, insert revision 1, its `DRAFT_CREATED`/bootstrap lifecycle evidence, and the active pointer atomically. If a revision already exists, do not create another baseline.
5. Keep `licence_config` synchronized as the compatibility view in the same apply transaction until all runtime readers have been migrated and acceptance proves equivalence.
6. If the row is missing, invalid, the checksum cannot be verified, or the transaction fails, preserve the previous `licence_config` and active pointer; critical operations fail closed and the owner receives a sanitized audit/alert outcome.

Backfill is therefore a deterministic first-use bootstrap, not a fabricated SQL default. It must be covered by Prompt 14's transaction/idempotency tests before any migration is activated.

### 14.3 Schema recovery and migration policy

There is intentionally no destructive down migration for immutable policy history. A policy-value rollback is a new higher-numbered revision whose snapshot copies an earlier validated snapshot; it is not a schema rollback and it does not move the active pointer backwards.

Before any separately authorized TEST migration, retain the already-approved backup evidence and verify the exact source generation, migration history, 15-table allowlist, policy schema-object allowlist, checksum, and foreign-key integrity. If an additive schema migration fails or is only partially present, do not delete revision/event tables or disable immutability triggers. Diagnose read-only, then apply a reviewed forward-repair migration with a higher migration number after testing it against disposable SQLite and separately approved TEST acceptance. A Production migration remains a separate explicit owner decision.

The legacy 12-table / migrations 0001–0005 generation and its historical manifests remain valid. The policy generation remains 15 tables / migrations 0001–0006; schema-object changes are validated independently of table count.

### 14.4 Acceptance status

- Staged SQL and local in-memory SQLite tests only; no Wrangler migration was run.
- The 12-table `licence_config` compatibility view and existing values are untouched.
- Migration 0006 remains in `worker/staged-migrations/`; active migrations remain 0001–0005.
- TEST/Production D1 migration, backfill, config write, Worker deploy/promotion and traffic change are NOT RUN.


## 15. Prompt 14 — authenticated policy APIs, preview, CAS apply and history

These routes are implemented behind the existing server-side Admin session. All POST routes require the session's CSRF token. The versioned policy API is fail-closed until migration 0006 exists; adding routes to source does not activate the staged schema or authorize D1 writes.

### 15.1 Route contract

| Method and route | Contract |
|---|---|
| `GET /api/admin/policies` | Read active revision identity and the compatibility configuration; reports `initialized=false` / revision 0 before a baseline exists. |
| `GET /api/admin/policies/history` | Read immutable revisions and their lifecycle events; supports bounded `limit` and `before_revision`. |
| `POST /api/admin/policies/validate` | Validate typed, allowlisted changes and return normalized values; no writes. |
| `POST /api/admin/policies/preview` | Return the current snapshot, proposed snapshot, field-level diff and expected revision; no writes or audit mutation. |
| `POST /api/admin/policies/apply` | Apply an owner-approved revision with expected-revision CAS, idempotency key, request digest, reason, TOTP step-up for sensitive fields and queued owner alert. |

All responses use the Admin JSON envelope and `Cache-Control: no-store`. Unknown fields are rejected. The API never accepts caller-supplied revision numbers for the new revision, snapshot hashes, actor identity or active pointer values.

### 15.2 Apply request and idempotency

The apply body requires `changes`, `expected_revision`, `idempotency_key` and `reason`; `totp` is required for price, trial-duration or trial-enable changes. Idempotency keys are bounded opaque strings; request SHA-256 is calculated server-side from canonical JSON containing expected revision, normalized changes and reason.

- Same key + same request digest returns the previously committed revision without another write.
- Same key + different request digest returns `409 IDEMPOTENCY_CONFLICT`.
- Stale expected revision returns `409 REVISION_CONFLICT` before any policy write.
- Apply is one D1 `batch()` transaction. The immutable revision, lifecycle event, compatibility `licence_config` update, forward-only active pointer and PII-minimized audit/owner-alert record are committed together.
- Revision insertion is guarded by both the expected active pointer and the exact compatibility-row values read for the preview/apply. This prevents a concurrent legacy config edit from creating an untracked revision.
- Once the policy schema exists, legacy `PUT /api/admin/config` is blocked with `409 POLICY_API_REQUIRED`; all changes must pass through versioned apply. The old endpoint remains available while migration 0006 is not active so the existing Admin console is not prematurely broken.

### 15.3 First-use baseline and recovery

A caller previews against revision 0 when no policy history exists. The first apply with `expected_revision=0` atomically snapshots the validated current `licence_config` as revision 1, records its activation event and active pointer, then applies the requested changes as revision 2 in the same batch. If the compatibility row changes between read and batch, all guarded inserts/updates become no-ops and the caller receives a conflict; no partial baseline is committed.

For an existing active history, expected revision `N` creates revision `N+1`. A missing active pointer with non-empty revision history is inconsistent and fails closed. The runtime verifies the stored canonical snapshot SHA-256 before using it.

### 15.4 Test and release boundary

- Regression tests use disposable in-memory SQLite and synthetic Admin credentials/TOTP only.
- Tests cover session/CSRF enforcement, migration-not-active refusal, validation, no-write preview, baseline bootstrap, atomic apply, compatibility update, audit/alert queue, idempotent replay, idempotency-key conflict, stale CAS, missing alert readiness, sensitive-field TOTP and history.
- Migration 0006 remains staged. No TEST or Production D1 migration/backfill, Admin config write, real alert email, Worker upload/promotion or traffic change is part of this checkpoint.
- Prompt 15 owns the Admin UI that consumes these routes; Prompt 19 owns integrated TEST-only release acceptance after separate authorization.


## 15.5 Prompt 14 follow-up — inspectable verified history snapshots

The history endpoint returns each immutable revision's validated snapshot object in addition to metadata and SHA-256. Before returning it, the Worker parses the canonical JSON, validates the complete typed policy shape and recomputes the digest. A malformed or digest-mismatched history row fails closed instead of being rendered as trusted policy.

The current-policy endpoint also returns the active snapshot and refuses reads when the compatibility `licence_config` row differs from the active immutable revision. Preview uses the same compatibility-drift guard. Apply rejects a no-op snapshot with `400 NO_POLICY_CHANGE`, avoiding meaningless revision increments.

These are read/validation safeguards only. No migration, D1 operation, Admin write or runtime rollout is performed by this follow-up.


## 16. Prompt 17 — scheduled activation and typed feature-flag registry

### 16.1 Scheduled policy API

- `POST /api/admin/policies/schedule` creates a new immutable revision with a UTC `effective_at`; the active pointer and compatibility configuration remain unchanged until the server scheduler activates it.
- `POST /api/admin/policies/schedule/cancel` appends a terminal `SUPERSEDED` event whose payload identifies `CANCELLED`; it never edits or deletes the scheduled revision.
- Reschedule requires the exact pending `reschedule_revision_id`. The old schedule receives an append-only `SUPERSEDED` event with `RESCHEDULED` payload, and a new immutable revision is created with the new UTC effective time.
- Exactly one pending schedule may exist per GLOBAL licensing scope. Immediate apply is blocked while a schedule is pending. After cancellation, revision numbers continue monotonically; active pointer CAS still uses the active revision identity.
- `effective_at` must be canonical UTC ISO-8601 ending in `Z`, at least one minute in the future and no more than 365 days ahead. Browser timezone and open-tab lifetime are not authoritative.
- Schedule creation, cancellation and reschedule require Admin session + CSRF, reason, expected revision, idempotency key, owner-alert readiness, and TOTP step-up for sensitive price/trial changes.
- Same idempotency key + same request digest replays the original schedule/cancel result; different digest conflicts.

### 16.2 Server scheduler and recovery

- Worker Cron retains the daily `0 1 * * *` job and adds a minute-level `* * * * *` policy tick. The daily job also performs a catch-up activation scan.
- The scheduler compares server UTC time with `effective_at`; a late tick activates due policy at the next successful run and records `late_by_ms`.
- Activation uses a single D1 batch: exact active-pointer and compatibility-row CAS, compatibility config update, forward-only active pointer, immutable `ACTIVATED` event and PII-minimized audit/owner-alert record.
- Duplicate scheduler invocations use deterministic per-revision activation idempotency keys and terminal-event checks. Concurrent runs can observe the same due row, but only one inserts the activation event and advances the active pointer.
- If the active pointer or compatibility row drifted, the schedule is rejected with an immutable `REJECTED` event and owner alert; no partial config/pointer update is committed.
- Successful activation invalidates the Worker config cache. The next request reloads the newly active policy. No browser or customer device participates in activation.

### 16.3 Typed feature flags

Repository inspection found **no shipped Worker-only feature code path** that is safe to expose as a remotely mutable feature flag at this checkpoint. The typed code-owned registry therefore intentionally contains zero keys. This is safer than inventing a switch without a concrete enforcement point.

- Each future key must declare boolean type/default, risk class, GLOBAL scope, effective rule and exact code enforcement point.
- Unknown flags always resolve disabled (`UNKNOWN_FAIL_CLOSED`).
- `trial_enabled` remains a commercial/licensing policy value, not a feature flag.
- Android POS behavior remains local-first and cannot be remotely toggled. The registry cannot add missing code, bypass authentication/payment/license/signature checks or unlock features absent from an installed APK.

### 16.4 Verification and release boundary

- In-memory SQLite tests cover UTC validation, boundary activation, late cron, duplicate/concurrent scheduler calls, cancellation, reschedule, rollback after activation, cache freshness, idempotency and fail-closed unknown flags.
- Cron config and Worker source changes are source-only. No Worker deploy, promotion, rollback or traffic change is performed.
- Migration 0006 remains staged; no D1 query/write/migration/backfill, TEST/Production scheduling or runtime activation is performed by this checkpoint.


## 17. Prompt 18 — rollback and resilience acceptance

### 17.1 Policy-value rollback contract

- A rollback is a new forward-only revision, never an edit/delete of a historical revision and never a Worker-version or database restore.
- The Admin UI carries the exact historical `rollback_from_revision_id` selected by the owner. The Worker verifies the historical snapshot and SHA-256, requires it to be older than the current expected revision, and verifies that the proposed complete policy snapshot equals the selected historical snapshot.
- The atomic apply transaction records a `ROLLBACK_CREATED` event and source revision reference, inserts a new higher revision, advances the active pointer, updates the compatibility configuration, and queues an audit/owner alert in one D1 batch.
- Idempotency digest includes the rollback source revision. A retry with the same key and identical request returns the original result; reuse with a different source/diff/reason conflicts.
- A rollback cannot bypass CSRF, session expiry, expected-revision CAS, TOTP step-up for sensitive fields, owner-alert readiness, or pending-schedule gates.
- It does not rewrite any accepted order, signed license, pending verification, trial-duration snapshot, payment record, or Android POS data.

### 17.2 Resilience coverage

The Prompt 18 in-memory SQLite suite adds:
- historical rollback creates a new `ROLLBACK_CREATED` revision and verifies the old revision/checksum remains available;
- order, license and pending-verification snapshots remain byte/value-identical during policy rollback;
- injected failure after earlier D1 batch statements proves the whole transaction rolls back without partial configuration, pointer, revision, event or audit writes;
- corrupted snapshot checksum and unsupported policy schema version fail closed;
- malformed configuration and unavailable policy schema do not fall back to trusted defaults;
- expired Admin sessions cannot read protected policy history;
- cache freshness is measured separately for two Worker-isolate cache identities; invalidating one identity does not invalidate the other, and the 60-second bound plus forced critical read are tested;
- owner-alert provider failure leaves the committed revision intact and marks delivery `UNKNOWN` rather than undoing policy state.

These are disposable in-memory SQLite/source-contract tests. They do not prove a real D1 TEST lifecycle, real Admin login, Resend delivery, Production cache behavior or active Worker traffic.

### 17.3 Owner rollback procedure

See [POLICY-ROLLBACK-AND-RESILIENCE-RUNBOOK.md](POLICY-ROLLBACK-AND-RESILIENCE-RUNBOOK.md) for prerequisites, server-generated impact preview, owner approval, expected-revision and idempotency handling, Admin UI execution, success checks and failure escalation.

### 17.4 Operational release boundary

- The migration 0006 SQL remains staged outside `worker/migrations/`; active migrations remain 0001–0005.
- No TEST or Production D1 query/write/migration/rollback/schedule, TEST reset/restore, Worker deployment/promotion/rollback/traffic change, real alert/email, payment, Trial/license, key/secret or APK/device operation is included in this checkpoint.
- TEST lifecycle and release acceptance remain Prompt 19 and require separately approved TEST D1 operations. Source CI does not satisfy that gate.
