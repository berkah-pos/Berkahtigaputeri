# Dynamic Control Plane — integrated test and release gates

**Status:** source-level integrated lifecycle is implemented and awaits exact-head CI. The real TEST D1 lifecycle remains a separately authorized operational gate; it is not satisfied by in-memory tests, a green CI run, a Pages deployment, or a Workers Build.

## 1. Scope and immutable dependencies

This gate integrates the owner-merged policy implementation:
- Prompt 13 immutable policy schema and compatibility contract.
- Prompt 14 authenticated validate/preview/apply/history API with expected-revision CAS and idempotency.
- Prompt 15 Admin policy preview/history/rollback UI.
- Prompt 16 deterministic snapshot semantics for accepted orders and pending trial verifications.
- Prompt 17 UTC scheduled activation, cancellation/reschedule, Cron and fail-closed typed feature flags.
- Prompt 18 historical rollback as a new forward-only revision plus resilience matrix and owner runbook.

Current Website/Worker `main` at this plan's preparation: `896b60d5b549ed88a0a6ab851fc1edf012014a9c`. Android `main`: `d2a84b4dbf2f7a03c7ba5f3004c500add8844318`.

Canonical runtime values in `licence_config` are commercial/licensing metadata only. POS transactions, catalogue, stock and Room data remain local-first on Android. Existing supported values (trial duration, term, prices, grace, reminders, reset cooldown, verification expiry) should be changed through the D1 policy control plane without a Worker source deployment; new capability/schema/evaluator/security support remains a controlled code release.

## 2. Integrated automated lifecycle

The integration test in `worker/tests/policy-api.test.mjs` calls the real Worker route function against disposable in-memory SQLite built from migrations 0001–0005 plus the staged 0006 policy schema. It uses synthetic test-only Admin/TOTP and customer fixtures; no external D1 or provider is called.

| Step | Expected result | Evidence asserted in the integrated test |
|---|---|---|
| Read baseline | Active revision N and public runtime config are consistent | `GET /api/admin/policies` and Worker `GET /api/config` show the baseline |
| Preview supported value change | Diff is server-generated; no writes | `side_effects=false`; config, revision, event and audit counts unchanged |
| Apply N+1 | One atomic immutable revision, event, audit, config compatibility and active pointer | revision increments exactly once; history/checksum consistent |
| Runtime resolve N+1 | Existing public config route reads the new supported value from D1 | `GET /api/config` returns the new `trial_days` with `config_source=D1` |
| Historical rollback N+2 | New higher revision with `ROLLBACK_CREATED`, referencing exact older snapshot/checksum | source revision immutable; new checksum matches selected historical snapshot |
| Runtime resolves restored value | Config route returns the restored value without any source-code change in the test | `GET /api/config` and current-policy endpoint agree with the new active snapshot |
| History remains immutable | N, N+1 and N+2 remain available and checksummed | history exposes all revisions/events; old snapshot values and checksum unchanged |

The same suite covers preview/read no-writes, idempotent replay/conflict, stale CAS, pending schedule exclusion, scheduled activation/cancel/reschedule, duplicate/concurrent/late Cron, fail-closed corrupt/missing schema/config, interrupted atomic batch, expired session, local cache invalidation/60-second expiry and owner-alert provider failure.

This is source/contract evidence. It does not constitute a real D1 TEST operation, real Admin owner login, provider delivery, cross-isolate Cloudflare observation, Production readiness, or Worker traffic promotion.

## 3. Repository CI acceptance

The canonical `npm run check:site` currently executes:
1. `node scripts/validate-site.mjs`;
2. `node scripts/check-text-contrast.mjs`;
3. `npm run test:acceptance`;
4. `npm run test:worker`.

The main Website CI and PR validation workflows both run GitHub Actions security-policy validation, supported Node/npm checks against `.nvmrc`, locked `npm ci`, `npm audit --audit-level=high`, Astro build and `npm run check:site`. Verify final-head and post-merge runs separately. A successful PR workflow is not a post-merge deployment; a Pages deployment is not a Worker deployment; a Workers Build is not proof of active Worker Version/traffic.

Do not claim a dedicated axe/Lighthouse accessibility run unless a workflow step and run explicitly show it. Current checked-in `check:site` has a contrast validator and acceptance tests; no standalone accessibility workflow was found in the inspected workflow inventory.

## 4. TEST D1 lifecycle — operational prerequisite not yet satisfied

### Current guarded workflow facts

- `.github/workflows/licensing-d1-test-migration.yml` is a manual `workflow_dispatch` workflow. It requires the typed input `APPLY_TEST_MIGRATION`, the `main` ref, the protected `licensing-d1-test-migration` environment, and owner-provisioned Cloudflare credentials.
- Target TEST database is `berkah-pos-licensing-test`, UUID `c482177c-fcbf-4082-abcc-f8e868a4347b`. The workflow/script check that this differs from Production UUID `bb2eb170-a0e0-4efa-b29f-3b1ed61f029c` and QRIS UUID `3ec94ad0-ed54-413c-82a8-3bc274e68b81`.
- The current `worker/scripts/migrate-test-d1.sh` applies and validates migrations **0001–0005 only** and asserts exactly the legacy 12-table schema, including the 0005 payload-hash/refund columns. It does not apply staged 0006 or validate the policy-15 schema.
- `worker/staged-migrations/0006_immutable_policy_revisions.sql` remains staged and unapplied. It adds three policy tables and 14 required policy schema objects; active Wrangler migrations remain 0001–0005.
- The generation-aware backup source can validate the legacy-12 and policy-15 manifests/schema objects. However, `worker/scripts/restore-test-d1.sh` expressly refuses policy-15 archives until a separate TEST-only immutable-policy reset contract is implemented and accepted.
- The normal `worker/wrangler.toml` has a single D1 binding named `DB` pointing to **Production**. It is not a TEST runtime binding and must never be used to run an integration lifecycle against Production by mistake.

### Required sequence before a real TEST PASS can be claimed

1. **Design and review TEST policy migration/reset contract.** Preserve exact TEST identity checks and Production/QRIS refusal. Define the expected 15 application tables, migrations 0001–0006, all 14 policy schema objects, FK/row-count/config-finalizer checks, migration receipt and deterministic fail-closed behavior.
2. **Prepare migration source as a dedicated reviewed PR.** Move 0006 into active `worker/migrations/` only with its versioned release PR. Update the TEST migration workflow/helper to apply and verify exactly 0001–0006 and the 15-table policy generation. Do not dispatch during this source change.
3. **Complete policy-generation TEST backup and reset/restore support.** Validate manifest generation, all tables/row counts, migration history, immutable schema objects, snapshots/checksums, lifecycle events, active pointer and foreign keys. The existing 12-table restore refusal must remain fail-closed until the new policy-15 TEST reset contract is reviewed and tested. Never relax Production/QRIS identity guards.
4. **Provide an isolated TEST runtime path.** The current Production Worker binding is not a TEST runtime. Use a separately reviewed TEST-only Worker configuration or test harness bound only to the pinned TEST UUID, with no Production route/binding/credentials. Do not point the Production Worker at TEST or alter Production traffic.
5. **Owner approval before any TEST D1 write/reset.** The owner must explicitly approve the exact TEST migration, backup precondition, reset/restore (if required), runtime harness/target, expected data impact and workflow dispatch. The workflow's typed confirmation and environment protection remain mandatory.
6. **Run exactly one authorized TEST lifecycle** in this order: verify TEST binding and baseline → no-write preview → apply N+1 → read public runtime config from the isolated TEST Worker → rollback historical policy as N+2 → read restored runtime value → re-read history/checksums/immutability/FKs/migration state → retain sanitized workflow/run/evidence IDs.
7. **Stop after TEST acceptance.** Do not migrate Production, write live config, send customer email, request Trial, process payment, publish APK, promote Worker version or change traffic. Those have separate approvals.

Until these prerequisites are implemented and the owner authorizes the guarded TEST workflow, status is **PARTIAL — source/in-memory integration evidence; TEST D1 lifecycle not executed**. This is not a failure of the source tests and must not downgrade completed gates.

## 5. Production rollout plan — not authorized by this document

A future Production policy-schema release must be a distinct owner-reviewed operation:
1. Confirm TEST lifecycle PASS on immutable source/main and all checks. Preserve the already owner-confirmed historical Production backup/RPO/RTO evidence; do not repeat it just for documentation. Any new backup required immediately before an actual schema-changing Production operation is a separate owner-approved action.
2. Confirm the 12→15 generation compatibility across backup manifests, read/export validators, restore planning, immutable object validation, row counts, FK checks and finalizer/config invariants.
3. Identify exact source commit, migration 0006 SHA, Worker source/build/version mapping, build artifact, Pages deployment, release manifest and target Worker service. Current Workers Build results alone do not establish which version is active.
4. Owner independently verifies the current active Worker Version and traffic at execution time. Historical Version 76 screenshot is point-in-time evidence only; later CI/Workers Builds do not prove promotion.
5. Present exact Production target/database identity, schema diff, compatibility impact, backup preconditions, planned migration, validation, rollback strategy, customer effect and downtime/error budget. Obtain operation-specific owner approval before any D1 write.
6. Migration, Worker upload/build, version promotion/traffic, runtime acceptance and rollback are separate gates with separate evidence. Never merge a PR as a substitute for release authorization.
7. After an approved rollout, verify source-to-version mapping, active version/traffic, Worker health/config reads, immutable history/compatibility agreement and audit/owner alert. Do not infer success from build status alone.

No Production migration, policy write, Worker deployment/promotion/rollback, traffic shift, backup/restore, email, payment, Trial/license, key or APK operation is included here.

## 6. Owner-only gates and current exclusions

- Prompt 12 Admin operational acceptance requires the owner to operate `/admin/` using private credentials; no secrets or TOTP material are shared with agents.
- Prompt 20 is restricted to the one previously approved 7-day Trial request and its own prerequisite/evidence sequence. This Prompt19 source work did not submit it.
- Android remains offline-first; no remote POS data, cloud sync, feature toggles to Android, Play Console, app signing or APK distribution changes.
- Prior PASS and `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY` states are preserved.


## 7. Prompt 19 follow-up — TEST-only policy migration source path

The TEST migration source now uses a temporary, TEST-only migration overlay. It does **not** move `0006_immutable_policy_revisions.sql` into the active `worker/migrations/` directory.

- The TEST helper copies migrations 0001–0005 from the existing active migration directory and copies only staged migration 0006 into a disposable `.migrate-test.*/migrations` folder.
- A temporary Wrangler config points to that overlay and pins `DB` to the TEST database UUID `c482177c-fcbf-4082-abcc-f8e868a4347b`. The temporary config has no route and `workers_dev=false`.
- The helper retains name/UUID checks against Production `bb2eb170-a0e0-4efa-b29f-3b1ed61f029c` and QRIS `3ec94ad0-ed54-413c-82a8-3bc274e68b81`, requires `APPLY_TEST_POLICY_MIGRATION`, and refuses if 0006 appears in the active migration directory.
- Post-migration validation requires exactly the policy-15 application table generation, migration history 0001–0006, all 14 immutable policy schema objects, migration-0005 order constraints/index, expected licensing config seed values and zero foreign-key violations.
- The manual GitHub workflow remains restricted to `workflow_dispatch`, `main`, the protected `licensing-d1-test-migration` environment, owner-provisioned Cloudflare credentials and the stronger typed input. The workflow has **not** been dispatched as part of this source change.
- Production migrator `worker/scripts/migrate-production-d1.sh` and Production `worker/wrangler.toml` remain unchanged on migrations 0001–0005 and the Production D1 binding.

### Remaining TEST acceptance prerequisites

This source step only makes the TEST migration workflow capable of applying and validating the policy schema when the owner explicitly triggers it in a later reviewed release. It does not execute the workflow or prove the live TEST D1 is migrated.

- The TEST restore runner `worker/scripts/restore-test-d1.sh` intentionally remains fail-closed for policy-15 archives. The already-existing in-memory v2 planner/batch tests are not a substitute for a separately reviewed remote TEST-only `RESTORE_DB.batch` binding/endpoint and a fully validated single-batch restore integration.
- No dedicated isolated TEST Worker runtime/harness has been deployed or accepted for end-to-end `/api/config` runtime reads against remote TEST D1.
- Before any remote TEST write, the owner must separately approve the exact workflow dispatch, environment/target, migration, backup precondition and any reset/restore action. The agent must not dispatch the workflow on the owner's behalf.
- Production deployment, migration, active Worker version or traffic are unaffected and require separate authorization exactly as in Section 5.


## 8. Isolated TEST Worker runtime configuration (source only)

- `worker/wrangler.test.toml` defines a dedicated service name `berkah-pos-licensing-test-runtime` with one D1 binding, `DB`, pinned to TEST UUID `c482177c-fcbf-4082-abcc-f8e868a4347b`.
- The file contains no Production/QRIS binding, route, worker secret or `workers.dev` hostname and sets `workers_dev = false`. The ordinary Production `worker/wrangler.toml` remains unchanged.
- Do not use `wrangler deploy` with the test config. After the separate owner-approved TEST migration is verified and before any runtime test, the owner may start a temporary remote-dev session from `worker/` using:
  ```sh
  npx wrangler@4.173.1 dev --remote --config wrangler.test.toml --ip 127.0.0.1 --port 8787
  ```
- The owner can then perform only the separately approved read-only `GET /api/config` / `GET /api/health` checks through the local forwarded dev address. Do not run policy apply/rollback from this session until the owner has separately approved the exact TEST lifecycle, test Admin credentials/session and TOTP handling.
- This configuration has not been executed, deployed or used to read/write D1. A passing static test only proves the checked-in config points to TEST and lacks a public deployment route; it does not prove remote connectivity, isolation at runtime, actual TEST config values, or Cloudflare traffic state.
- The remaining restore prerequisite is unchanged: no remote `RESTORE_DB.batch` endpoint/binding has been activated, and `restore-test-d1.sh` continues to refuse policy-15 archives before any write.


## 9. TEST-only atomic policy-15 restore Worker transport — source only

The source now contains a dedicated restore-only Worker entrypoint. It is separate from the Production Worker entrypoint and is not part of the Production route manifest.

- `worker/src/test-restore.ts` accepts only `POST /__test/restore/v2`, requires a bearer token from the local, ignored `worker/.dev.vars` file, checks the configured TEST database ID, limits the JSON request body to 16 MiB, and returns no SQL/row/provider diagnostics.
- `worker/wrangler.test-restore.toml` binds only `RESTORE_DB` to TEST UUID `c482177c-fcbf-4082-abcc-f8e868a4347b`; `workers_dev=false`; it has no public route and no Production/QRIS binding. The regular Production `worker/wrangler.toml` and `worker/src/index.ts` are unchanged.
- `worker/scripts/test-d1-restore-contract.mjs` centralizes the fixed table/order/schema/receipt contract and caps: 2,000 statements, 4,000 total bound values, 100 bound values per statement, 100 KB per SQL statement, 2 MB per text/blob parameter, and 16 MiB for the single restore request.
- The local in-memory archive decoder now emits typed legacy row/column snapshots. The planner converts them into parameterized INSERT statements. It does not send archive-provided SQL text to the Worker for execution.
- The Worker-side executor independently validates the TEST target, exact child-first legacy deletes, fixed append-only receipt SQL/payload, parameterized legacy INSERT allowlist, immutable policy insert order, bound-value sizes and statement budget before preparing any statement.
- The executor calls `RESTORE_DB.batch()` exactly once. There is no REST `/query` fallback, no chunking, and no automatic retry. D1 documents `batch()` as one SQLite transaction in which a failing statement rolls back the batch. D1 documents per-statement bound-parameter/SQL limits and that 2,000 statements can be executed in one batch. References: [D1 Database batch API](https://developers.cloudflare.com/d1/worker-api/d1-database/) and [D1 platform limits](https://developers.cloudflare.com/d1/platform/limits/).
- The dedicated local-development secret is `TEST_RESTORE_TOKEN`; its value must remain only in the owner-controlled ignored `worker/.dev.vars` file. `.gitignore` excludes `worker/.dev.vars*`. The dedicated `wrangler.test-restore.toml` declares only `TEST_RESTORE_TOKEN` under `[secrets].required`, so Wrangler can load the named local secret without admitting unrelated values. Cloudflare documents this required-secret loading behavior for Wrangler development; see [Wrangler secret configuration](https://developers.cloudflare.com/workers/wrangler/configuration/#secrets-configuration-property) and [local development secrets](https://developers.cloudflare.com/workers/local-development/environment-variables/).
- Important limitation: Cloudflare documents `wrangler dev --remote` as executing the Worker on Cloudflare in a temporary preview with remote bindings. We have **not** executed that session, so secret availability at the remote preview runtime and remote D1 binding behavior remain unverified source/runtime prerequisites; no token has been created or transmitted by this source PR.

### Owner-only execution sequence — not performed by this PR

Only after policy-15 TEST D1 migration PASS, a separately verified encrypted backup/manifest, and explicit operation-specific owner approval may the owner create a fresh private TEST token in the ignored local `.dev.vars` file and start the temporary remote development session from `worker/`:

```sh
npx wrangler@4.173.1 dev --remote --config wrangler.test-restore.toml --ip 127.0.0.1 --port 8788
```

The owner must use the local forwarded address only. Cloudflare documents that `wrangler dev --remote` uploads the Worker to a temporary Cloudflare preview environment and remote bindings connect to their remote resources; it is not a Production deployment but does execute against the configured remote TEST D1 binding. Reference: [Cloudflare remote development](https://developers.cloudflare.com/workers/local-development/).

The restore POST must carry `Authorization: Bearer <TEST_RESTORE_TOKEN>`, JSON content type, and the explicit `RESTORE_TEST_V2_INITIAL_IMPORT` confirmation alongside the fully validated plan. Do not place token or plan rows in command-line arguments, shell history, logs, issue comments or public artifacts. Do not run this session until the owner separately approves the exact TEST target and destructive initial-import action.

### Stop / uncertain-outcome rules

- A missing token, wrong TEST UUID, malformed payload, altered SQL, unsupported statement, wrong confirmation, oversized request or non-TEST target must fail before `RESTORE_DB.batch()`.
- A `RESTORE_OUTCOME_UNCONFIRMED` response or transport timeout is a stop condition. Do not retry. Use only read-only receipt and table-count reconciliation to determine whether the archive's receipt exists and whether counts match.
- An `ALREADY_IMPORTED` receipt is a read-only no-op; it must not invoke `batch()`.
- The request-size cap is intentionally fail-closed to preserve the single-transaction contract. Do not split a plan into multiple batches to accommodate an oversized archive; any larger payload needs a separately reviewed transport design.
- This source change does not execute `wrangler dev --remote`, create a token, read/write TEST D1, or prove remote Worker connectivity, CPU-plan suitability, the actual TEST schema, or restore acceptance.
- `worker/scripts/restore-test-d1.sh` continues to refuse policy-15 archives. The remote restore entrypoint and executor are source/in-memory acceptance only; a separate local encrypted-archive orchestration CLI, remote TEST preflight, owner-authorized one-time execution, and post-restore read-only reconciliation remain required before Prompt 19 can claim a live TEST lifecycle PASS.


### Read-only preflight and local encrypted-archive runner — source only

- The same private TEST-only Worker exposes `GET /__test/restore/v2/preflight` behind the same bearer token. It returns only schema/migration names, foreign-key results, policy schema object definitions, per-table row counts, legacy-finalizer status and matching TEST restore receipts. It performs no writes and returns no customer/license rows.
- `worker/scripts/restore-test-d1-policy-v2.mjs` is the local orchestrator. It requires a protected `worker/.dev.vars` file with owner-local `TEST_RESTORE_TOKEN`; it refuses group/world-readable permission bits, refuses any restore URL except an HTTP loopback origin, verifies encrypted backup SHA-256 against the manifest, decrypts to a temporary directory (mode 0700), decodes and validates the policy archive locally, obtains remote TEST preflight, builds the plan, and removes local plaintext in a `finally` cleanup.
- Preview mode is the default and sends no restore POST:
  ```sh
  cd worker
  node scripts/restore-test-d1-policy-v2.mjs \
    --encrypted-backup /owner-controlled/path/backup.sql.age \
    --manifest /owner-controlled/path/backup.manifest.json \
    --restore-url http://127.0.0.1:8788
  ```
- Actual execution requires separate operation-specific owner approval plus the explicit `--confirm-initial-import` flag. The CLI then sends one POST only. It never retries. After a successful import, it obtains one read-only preflight to verify the receipt and all 15 table row counts; if that post-check cannot be completed, it reports an unconfirmed post-check and stops. A remote timeout or `RESTORE_OUTCOME_UNCONFIRMED` is also a strict no-retry stop.
- The owner-controlled temporary session must be started from `worker/` only after the TEST policy-15 migration is separately accepted:
  ```sh
  npx wrangler@4.173.1 dev --remote --config wrangler.test-restore.toml --ip 127.0.0.1 --port 8788
  ```
- Create a fresh high-entropy TEST-only local token directly in ignored `.dev.vars` (never paste it into the repository, terminal transcript, issue, PR or chat); keep the file mode at `0600`. It is not a Cloudflare credential, Production secret or reusable Admin credential.
- Neither the remote-dev session nor the CLI has been run. Static and in-memory tests do not prove Cloudflare remote connectivity, live TEST schema state, plan quota suitability or successful restore. The remote write remains pending explicit owner authorization.


#### Additional source hardening — streamed request and local credential files

- The restore Worker reads the request body as a stream and cancels immediately when the byte budget is exceeded; it does not buffer an unbounded request before checking the 16 MiB cap. Invalid UTF-8 fails closed.
- The local runner rejects a symlinked or group/world-readable `worker/.dev.vars` file. An optional age identity must also be a regular non-symlink file with owner-only permissions.
- Remote preflight must provide exactly the three policy-history table counts, and each must equal the corresponding entry in the complete 15-table count map.
- Regression tests cover stream cancellation at the byte limit, malformed UTF-8, and missing/mismatched policy table counts. These remain source/in-memory tests; they do not contact or mutate remote TEST D1.


#### Policy-history restore integrity follow-up — source only

- The policy-15 restore column contract now includes both nullable event idempotency columns, `idempotency_key` and `request_sha256`. The archive decoder explicitly selects them and the parameterized restore insert preserves their exact values; older rows with both fields NULL remain supported.
- The Worker batch validator rejects a half-present idempotency pair and requires a lowercase 64-character SHA-256 whenever an idempotency key is present. The schema's paired-nullability constraint remains authoritative as a second guard inside the atomic transaction.
- The Worker validator now restricts immutable policy snapshots to schema version 1, matching the current Admin runtime's `readPolicyRevision` compatibility check. It also enforces migration-defined identifier lengths for revision/event IDs, actor IDs, reasons and idempotency keys.
- Every immutable revision must carry at least one lifecycle event. Revision numbering remains strictly increasing and unique, but the validator deliberately does **not** require every `previous_revision_id` to point to the immediately preceding global revision number: scheduled/rescheduled revisions can branch from the active revision while retaining immutable sequence numbers. The source still validates that a predecessor exists earlier in the same LICENSING/GLOBAL history.
- Regression coverage verifies non-null event idempotency values survive decode and plan generation, and that half-pairs, revisions without events and unsupported snapshot versions are rejected before `RESTORE_DB.batch()`.
- These are deterministic source/in-memory acceptance checks. No remote TEST D1 operation, workflow dispatch or restore execution is included.


### Restore receipt conflict guard — source/in-memory follow-up

- The TEST policy-15 restore planner now refuses an initial import whenever the preflight contains any restore receipt that cannot be verified as the exact receipt for the encrypted archive being planned.
- A receipt for another archive, malformed receipt payload, wrong receipt role, or unverifiable digest no longer falls through to a fresh destructive initial import when policy-history tables happen to be empty.
- The existing exact same-archive path remains a read-only `ALREADY_IMPORTED` result after exact receipt and all-table row-count checks. Duplicate matching receipts remain a hard refusal.
- Regression tests cover a different archive receipt and a malformed same-ID receipt. They use only the in-memory SQLite shadow DB and do not call remote D1 or `RESTORE_DB.batch()`.
- This change does not authorize or execute a remote TEST restore; `restore-test-d1.sh` stays fail-closed until the operation-specific owner approval and complete remote lifecycle acceptance.


### Complete TEST target row-count preflight — source/in-memory follow-up

- `buildTestD1RestorePlan` now requires the read-only target snapshot to contain exactly all 15 approved application-table row counts, each a non-negative safe integer, before it can plan an initial import or an `ALREADY_IMPORTED` result.
- The three separately reported policy-history counts must exactly equal the corresponding values in the complete 15-table count map. Missing tables, invalid/negative counts, or internally inconsistent policy counts fail before batch planning.
- This mirrors the local runner's target preflight validation inside the planner itself, so alternate callers cannot bypass it by constructing a partial target object.
- In-memory regression tests cover a missing legacy table count, a negative row count, and a mismatch between policy-history and total table-count maps.
- No remote TEST/Production D1 was queried or changed. The TEST migration workflow and remote restore remain unexecuted and owner-authorized separately.
