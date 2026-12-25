# BERKAH POS Continuation Prompts v1.2.0 — combined source

## Inherited checkpoints 00–11

Prompts 00–11 are preserved unchanged from [v1.1.0/COMBINED.md](../v1.1.0/COMBINED.md). They remain part of the v1.2.0 execution sequence. The portable v1.2.0 ZIP contains all 22 prompts as separate files.

## New checkpoints 12–21

# # PROMPT 12 — Owner Admin Console operational acceptance

This checkpoint validates the already-implemented Production Admin Console; it is not permission for an agent to handle credentials. Read Issue #134 and the owner-blocked Admin gates. Verify which steps have already been completed from current evidence. Do not repeat completed owner operations.

Prepare a safe owner-run sequence through `https://berkahtigaputeri.co.id/admin/`: verify required Worker secret presence by secret names only (never display values), determine whether an ACTIVE owner already exists through the authorized console state, complete one-time enrollment only if genuinely absent, securely save recovery codes owner-side, perform owner password+TOTP login, protected config read, a separately approved low-impact reversible config write, audit/alert confirmation, then session expiry and logout revocation checks. Never ask the owner to paste credentials, TOTP, recovery codes, setup tokens or cookies in chat. Never run SQL or manipulate Production D1 directly.

Before any Production write, state the exact target, before/after effect, customer impact and rollback. Owner confirmation authorizes the owner-controlled acceptance workstream, but not unrelated payments, customer emails, license issuance, Worker promotion, traffic or D1 operations. If provider secrets/alerts are not ready, stop fail-closed and report the precise gate. Record each owner-evidenced step separately in Issue #134; do not infer completion from source tests.

---

# # PROMPT 13 — Immutable policy revision data model and migration

Design the additive D1 schema for full policy snapshots and immutable revisions. Inspect current Production schema/migration ledger and existing `licence_config` before proposing migration 0006 or the next actually available number. Do not assume migration number; refresh first. Existing singleton config remains the compatibility active view while revisions are introduced.

Specify revision ID/monotonic revision number, schema version, domain/scope, complete canonical snapshot, checksum, previous revision, actor, reason, created/approved/effective/expiry times, state, active pointer and idempotency record. Use constraints/indexes to prevent duplicate revision numbers, duplicate idempotency keys and mutation of active revision history. Define how a failed write leaves the old active revision intact. No destructive rewrite of existing audit/config records.

Implement migration only on disposable/in-memory tests and TEST D1 when separately approved. Never run Production migration, manual SQL, Time Travel, archive/restore or backups. Include compatibility/backfill plan for existing `licence_config`, corruption/fallback semantics, migration rollback/forward-recovery strategy and tests. Open one focused PR, label Production migration NOT RUN, and append evidence to Issue #134.

---

# # PROMPT 14 — Policy API validate, preview, apply and concurrency control

Implement/test authenticated Worker APIs for typed policy validation, read-only preview/diff, apply and revision history. Reuse current owner session, CSRF, step-up TOTP risk classes, owner alert and audit contracts. Keep existing `/api/admin/config` compatibility route safe during transition.

Every apply must require expected active revision, idempotency key and reason. A stale expected revision returns a conflict with no partial write. Commit new immutable snapshot, active compatibility view and audit atomically; never edit/delete prior revisions. Preview must be side-effect-free. Invalid schema/range, unsupported policy key, duplicate idempotency key, D1 error or missing mandatory provider config must fail safely. Server remains authoritative; browser validation is UX only.

Test races/two simultaneous updates, retries, lost response, TOTP failure, CSRF failure, malformed/unknown keys, transaction rollback and alert state. Use local/in-memory and TEST only. No Production D1 writes, customer email/payment/license change, deployment/promotion or traffic change. Append exact API contract, tests and PR to Issue #134.

---

# # PROMPT 15 — Admin Console policy preview, history and rollback UI

Extend `/admin/` to operate the policy lifecycle: current active revision, draft edits, server-generated preview diff, validation errors, risk/approval requirement, effective time, revision history and rollback-as-new-revision. Do not build a second console or duplicate backend policy logic in JavaScript.

Preview is read-only. Apply sends expected revision, idempotency key, reason and required step-up auth. Rollback selects an immutable historical snapshot and proposes a new revision; it never deletes or rewrites history. Show actor/time/reason/checksum/state and clearly distinguish scheduled, active, superseded and rejected. Handle stale-tab conflict, expired session, missing alert provider and network retry without accidentally applying twice. Keep `no-store`, text-node rendering, CSP and secret handling.

Add frontend and Worker contract/acceptance tests. Do not log or persist TOTP/session/secret material. No live Production config update or Admin login by an agent. Open one PR and append UI evidence to Issue #134.

---

# # PROMPT 16 — Deterministic policy snapshots for trial, orders and licenses

Audit every business-operation boundary and declare each policy value SNAPSHOT or LIVE. Prices/plan terms snapshot at order creation; issued license terms remain immutable. Trial eligibility is checked on request acceptance; accepted pending trial duration and verification expiry must be stored on the pending verification row and consumed at issuance. Later edits must not silently change a customer's accepted offer. `trial_enabled=false` blocks new requests; it does not silently cancel accepted pending verifications. Emergency cancellation is a separate audited action.

Investigate the concrete current-source issue: `createVerificationAttempt` receives a `trialDays` snapshot but current insert persists verification-expiry snapshot only; `verifyConfirm` re-reads current `trial_days`. The existing schema already has `verification_tokens.trial_days_snapshot`. Verify current source/migration/test branches and implement a compatibility-safe fix so request-time `trial_days_snapshot` is persisted and issuance uses that snapshot. Determine how legacy PENDING rows with NULL snapshot are handled (explicit legacy rule and audit or safe expiry/owner decision); never silently reinterpret them. Also verify accepted grace/expiry semantics.

Test policy changes between request and confirm, duplicate/replayed token, concurrent claims, expired pending row, legacy NULL row, issuance audit/license snapshot and idempotent outbox. Local/TEST only. No Production request/email/license issuance, no trial activation and no migration to Production. Append source evidence/tests/PR to Issue #134.

---

# # PROMPT 17 — Scheduled policy activation and typed feature flags

After versioned revisions and apply APIs pass, implement optional server-side effective-time scheduling and a typed feature-flag registry for code paths already shipped. Scheduling must activate by server time, not by an open browser, and must be deterministic across Worker isolates. Define cancellation/reschedule semantics, conflict checks, clock/timezone rules (store UTC), audit, retry/recovery and notification.

Feature flags require code-owned keys, type/default, risk class, scope, effective rule and explicit enforcement point. Unknown flags fail closed. A flag cannot create code that is absent, bypass auth/payment/license/signature checks, unlock Android features absent from installed APK, or alter local POS behavior remotely. Keep global scope until real tenant/role requirements exist; do not invent multitenancy.

Test scheduled activation at boundaries, late cron, duplicate scheduler runs, cancellation, rollback, cache freshness, multi-isolate reads and invalid flags. No Production scheduling, D1 writes, Worker deployment, promotion or traffic change. Record exact evidence in Issue #134.

---

# # PROMPT 18 — Policy rollback, recovery and failure-mode acceptance

Create a TEST-only acceptance matrix proving dynamic policy recovery is safe. Cover previous revision restoration as a new revision, immutable history, checksum verification, expected-revision conflict, duplicate idempotency, interrupted batch, D1 unavailable/corrupt, bad schema version, stale cache, cross-isolate freshness, owner alert delivery failure, session expiry and rollback when a scheduled change is active.

Rollback must never erase evidence, revert unrelated business fields, silently alter existing order/license/trial snapshots, or bypass TOTP/CSRF. Separate rollback of a policy value from Worker version rollback and from D1 disaster recovery; these are different operations and approvals. Do not perform Production backup/restore, Time Travel, RPO/RTO drill or Worker rollback under this prompt.

Deliver a concise rollback runbook with preconditions, impact preview, expected-revision check, owner approval, execution path via Admin UI, success verification, failed rollback response and escalation. Tests must exercise the actual implementation, not documentation-only assertions. Append exact evidence to Issue #134.

---

# # PROMPT 19 — Dynamic control-plane integration and release gates

Integrate the versioned policy schema/API/UI/snapshot/scheduling work only after each prerequisite PR is merged or explicitly referenced at an immutable commit. Re-run the current supported test suite for the combined tree: migration tests, Worker unit/contract tests, frontend tests, build, static validation, accessibility/security checks and D1 TEST acceptance. Validate one complete TEST lifecycle: preview without write → apply revision N+1 → runtime resolves N+1 → historical rollback creates N+2 → runtime resolves restored values → history remains immutable.

Verify an already-supported policy value changes without Worker source deployment. Verify new capability/schema changes remain controlled releases. Check TEST/Production bindings and branch workflows. Do not run Production migration, config write, email, trial/license issuance, payment, signing, APK publication, Worker promotion or traffic change. No release or deployment is authorized by a green CI alone.

Prepare the Production rollout plan with exact migration, compatibility, backup preconditions, runtime source/build mapping, release version, promotion/rollback gate and owner approval required for each operation. Open one integration PR only after tests. Record all check IDs and skipped jobs honestly in Issue #134.

---

# # PROMPT 20 — One-time owner-approved trial request and activation checkpoint

This prompt refers only to the previously recorded owner approval for one seven-day Trial request in Issue #134. Confirm that approval is still applicable and has not already been consumed; inspect later comments, existing pending rows/status evidence and active Worker version before asking for any action. Never repeat the request or press resend when a result is ambiguous.

Prerequisites: supported policy snapshot fix from Prompt 16 is implemented/tested; live Production `trial_enabled=true` and `trial_days=7` are verified through the authorized Admin Console/read-only view; Worker Version/source mapping and email provider readiness are independently evidenced; owner understands the request creates pending verification and may send one email. QA Preview uses the Production licensing API despite synthetic local POS data. State that impact clearly before action.

The owner—not the agent—submits the single request from the device. Capture exact result without email/HWID. Do not confirm email until the stored request snapshot is confirmed as seven days and the owner explicitly chooses to confirm. Confirming consumes the one-time HWID trial and issues a signed license/email. Never request credentials or token in chat. Stop on anything other than expected `PENDING_VERIFICATION`; investigate read-only first. Record each state transition in Issue #134 with owner evidence and no secret/PII.

---

# # PROMPT 21 — Continuous checkpoint coordinator and Issue #134 recorder

Use this prompt whenever continuing BERKAH POS work or selecting the next prompt from this release. Read Issue #134 newest comments and readiness ledger first, then refresh current main SHAs, open PRs, recent CI/build/deployment state and the latest prompt manifest. Do not use the release snapshot's old SHA as current truth.

Select the earliest checkpoint whose prerequisites are met and whose status is not already PASS/owner-confirmed complete. If it is blocked by owner action, produce safe owner-only instructions and move to an independent source/test/docs checkpoint; do not pause unrelated work. Execute one focused checkpoint per branch/PR unless work is strictly documentation-only and tightly related. Never repeat a completed gate for evidence. Do not merge or perform Production mutations without exact operation-specific authorization.

At the end of each checkpoint, append an Issue #134 comment immediately: release/prompt ID, checkpoint title, date/time WIB, status, repo/SHA, files, PR, CI/test/build/deployment IDs and results, evidence links, Production impact, preserved gates, verified blockers and exactly one next owner action. Then update the readiness ledger by append-only docs PR where repository protocol requires it. A comment is not proof of a source change; a source PR is not proof of runtime deployment; a build is not proof of promotion; a promotion is not proof of runtime health. Preserve those distinctions.

If one channel/tool is unavailable, record that limitation and continue with available repositories/source/tests. Never say work has been recorded unless the Issue #134 comment was actually created and its URL/ID is known. Never invent evidence.
