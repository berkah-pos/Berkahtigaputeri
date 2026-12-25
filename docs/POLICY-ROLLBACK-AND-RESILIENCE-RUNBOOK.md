# Policy rollback and resilience runbook

**Scope:** BERKAH POS licensing-policy values only. This procedure is not a Worker-version rollback, D1 disaster recovery, backup restore, key operation, or Android POS rollback.

## Gate and preconditions

Do not execute this procedure until all of the following are independently true in the intended environment:

1. The owner has approved the exact policy rollback operation and its target historical revision.
2. The authenticated Admin Console is available and the owner has completed login with the approved session and CSRF protections.
3. The policy schema is active in that environment through a separately approved migration. A missing schema must remain **NOT ACTIVE**; do not manually apply SQL or bypass the gate.
4. The active revision and all candidate history snapshots are returned by the Worker after typed-shape and SHA-256 verification.
5. There is no pending scheduled revision. Cancel/reconcile a schedule through the owner-approved Admin UI before immediate apply.
6. The owner has reviewed the server-generated field diff, effective impact, reason, alert-provider readiness, and the expected active revision. Price/trial-sensitive changes require fresh TOTP.
7. The exact owner alert destination and expected notification are understood. No test email is sent as a preflight.

If any precondition fails, stop. Do not use D1 SQL, direct configuration PUT, Wrangler, or a Worker version rollback to bypass it.

## What rollback means

A policy rollback copies a previously validated immutable policy snapshot into a **new, higher-numbered policy revision**. It never updates or deletes an old revision, changes its checksum, moves the active pointer backwards, or rewrites accepted commercial records.

The apply request carries:
- current `expected_revision` (compare-and-swap);
- the exact historical `rollback_from_revision_id`;
- the normalized changes that reconstruct that historical snapshot;
- a reason and unique idempotency key; and
- TOTP for sensitive price/trial values.

The Worker verifies the selected source revision and checksum, verifies that the proposed complete snapshot exactly matches it, then commits the new immutable revision, `ROLLBACK_CREATED` event, compatibility configuration, forward-only active pointer, audit record and owner-alert queue in one D1 batch. A stale revision or partial transaction must not apply.

## Owner procedure in /admin/

1. Open the private owner route `/admin/` in a trusted HTTPS session and confirm the environment shown/used is the intended environment. Do not share credentials, TOTP, cookies, recovery material, or provisioning data.
2. Open **Kebijakan & revisi** and refresh the current policy and history.
3. Verify the active revision number and SHA-256. Select the exact historical revision whose full validated snapshot is intended.
4. Choose **Preview rollback**. Inspect every field in the server-generated diff against the active snapshot. Confirm that pricing/term/trial effects are expected and that accepted order, license, and pending trial snapshots remain historical and unchanged.
5. Enter a clear reason identifying the target revision and operational rationale. Provide fresh TOTP when the Worker requires step-up. The browser does not determine the new revision number.
6. Apply once. If the network response is uncertain, use only the same retained draft, identical request body and same idempotency key. Do not create a new rollback request or change the reason while the result is uncertain.
7. Refresh policy state and history. Confirm:
   - active revision advanced to a new, higher number;
   - the new event is `ROLLBACK_CREATED` and references the selected historical source revision;
   - new snapshot SHA-256 matches the verified source snapshot;
   - prior revisions/events are still present and unchanged;
   - compatibility values now match the new active snapshot;
   - the audit record and owner-alert status are visible.
8. Confirm a subsequent critical policy read refreshes rather than relying on browser state. A Worker isolate's in-memory cache is local and bounded (60 seconds); invalidating one isolate does not synchronously invalidate every isolate. The policy/current critical read performs a forced refresh and fails closed on compatibility drift.

## Failure handling and escalation

| Result | Meaning | Required response |
|---|---|---|
| `REVISION_CONFLICT` | Active policy changed or atomic CAS failed | Do not retry the old preview. Refresh current state and ask owner to review a new diff. |
| `IDEMPOTENCY_CONFLICT` | Key was reused for a different request | Stop. Reconcile the original request through history/audit; never mint a second key until its result is known. |
| `ROLLBACK_SOURCE_INVALID` / `ROLLBACK_SNAPSHOT_MISMATCH` | Selected historical revision is invalid, not older than active, or diff does not reproduce it | Stop. Do not hand-edit JSON or checksum. Preserve history and refer to engineering. |
| `POLICY_SCHEDULE_PENDING` | A scheduled revision exists | Stop immediate rollback. Owner must inspect/cancel/reschedule using the scheduled-policy UI first. |
| `POLICY_SNAPSHOT_INVALID` / `POLICY_STATE_INCONSISTENT` | Stored immutable history or schema integrity failed | Stop all applies. Do not disable triggers or edit D1 manually. Escalate for read-only evidence collection and a reviewed forward repair. |
| `OWNER_ALERT_UNAVAILABLE` | Owner notification prerequisites are not configured/available | No apply is accepted. Owner resolves provider readiness through its approved channel before retrying. |
| `UNKNOWN` alert status | Provider result is ambiguous | The policy commit may already be durable. Reconcile audit and provider delivery state before any retry or new operation. |
| `POLICY_SCHEMA_UNAVAILABLE` | Migration 0006/schema is not active or not readable | Keep policy UI NOT ACTIVE. Do not activate the migration as part of this runbook. |

A failed notification does not reverse a committed policy revision. Do not treat an email provider error as evidence that the D1 transaction rolled back.

## TEST and Production boundary

- Disposable in-memory SQLite tests are source/contract evidence only.
- TEST D1 migration, scheduling, apply, rollback, reset/restore, and live Admin operations require their own operation-specific owner authorization and the guarded TEST workflow.
- Production D1 policy migration, policy write, scheduling, rollback, Worker release/promotion, D1 restore, key, payment, and customer-facing email are separate operations and are not authorized by a green CI run or by this document.
- Worker source/build/Pages deployment evidence does not prove that a particular Worker version is active or that its traffic allocation changed.
- Worker version rollback and D1 disaster recovery are distinct processes; do not substitute either for a policy-value rollback.
- Android POS transactions, catalogue, inventory, and Room database remain local-first and are not affected by this licensing-policy mechanism.

## Evidence record

Record only sanitized evidence in Issue #134: environment class (TEST/Production), source and active revision identifiers, operation-specific approval reference, expected and resulting revision numbers, checksum, outcome/event type, audit/alert status, timestamps (UTC and WIB), CI/run/PR links, and whether any live state changed. Never record credentials, TOTP, tokens, customer email, HWID, or private signing material.
