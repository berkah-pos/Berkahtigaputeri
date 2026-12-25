# Licensing D1 backup and restore — no R2

## Scope and protection model

The database contains commercial/licensing metadata only. The approved application-data export scope is exactly these 12 tables:

`admin_auth`, `admin_sessions`, `audit_log`, `clock_recovery_tokens`, `customers`, `email_outbox`, `licence_config`, `licenses`, `orders`, `reminders_log`, `verification_tokens`, and `webhook_events`.

It must never contain POS products, inventory, stock movements, sales, cashier data, reports, analytics, financial calculations, PDFs or POS backup content.

This design intentionally does not activate Cloudflare R2, create a bucket, configure Object Lock, create R2 credentials, or upload Production database data to GitHub. There are two separate protections:

1. **Cloudflare D1 Time Travel** is the automatic point-in-time recovery layer. The current scheduled/manual GitHub workflow checks only the pinned Production database identity, backend version `production`, and current bookmark. It does not export, restore, migrate, or write to D1. The account plan and effective retention window are owner-verification items; a successful bookmark check does not prove how far back the account can restore or establish an RPO/RTO commitment.
2. **Local encrypted archive** is the owner-controlled export for an independently retained copy. Run it manually on a trusted device. The archive and manifest remain outside the Git repository, encrypted with age, and are not uploaded to GitHub Actions artifacts or Cloudflare storage.

The account plan and effective Time Travel retention window must be verified in the Cloudflare account. The repository cannot infer the account's plan.

## Pinned Production identity

- Cloudflare account ID: `151c6548f787c6ccb240876d2a747140`
- Database name: `berkah-pos-licensing-prod`
- Database ID: `bb2eb170-a0e0-4efa-b29f-3b1ed61f029c`
- Wrangler binding: `DB` in `worker/wrangler.toml`
- Required backend version: `production`

The scripts reject an unexpected account or database. Do not change the pinned IDs to make a check pass.

## GitHub Environment — read-only Time Travel check

The scheduled/manual workflow `.github/workflows/licensing-d1-backup.yml` uses the protected Environment `licensing-d1-backup` and needs only this Environment secret:

- `CLOUDFLARE_D1_READONLY_PRODUCTION_API_TOKEN` — account-scoped Cloudflare token with **D1 Read** permission for the account above. No D1 Edit, R2, Worker deployment, DNS or other permission is needed by this check.

No GitHub Environment variables are required; the account and database IDs are pinned in source. The workflow runs daily at 19:00 UTC (02:00 WIB) and can be started manually from `main`. It checks the database name/UUID/backend and retrieves the current Time Travel bookmark. Its log does not print the token or bookmark value.

No R2 bucket, R2 credential, Object Lock policy, R2 upload, or R2 read-back is part of the current design. The scheduled check uses only the dedicated D1 Read-only Environment secret above. The manual local export uses a separate owner-held D1 Edit token on the trusted device; never reuse that export token in GitHub Actions or chat. The owner remains responsible for confirming that any retired R2-only credential has been revoked; this repository cannot infer remote credential inventory.

## Local encrypted Production archive

### Requirements

- Node.js at least the version in `.nvmrc` (currently 22.23.5).
- The `age` command available on the local device.
- A dedicated Cloudflare API token with **Account > D1 > Write** (shown as **D1: Edit** in the dashboard) on only the pinned Cloudflare account. This permission is required by Cloudflare's D1 export endpoint. Keep this token on the trusted local device; do not put it in GitHub, the repository, a command-line argument, or chat.
- Enough free local storage for the temporary SQL export and final encrypted archive.

No Wrangler, `workerd`, AWS CLI, R2 account activation, R2 API key, or GitHub artifact storage is used. The helper calls the Cloudflare D1 REST API directly, which also avoids Wrangler's unsupported `workerd` runtime on Android ARM64.

### Run from the repository root

Install Node.js and age using trusted package sources for the operating system, then verify both commands:

```sh
node --version
age --version
```

Set the token interactively so it is not typed into shell history:

```sh
read -rsp "Cloudflare D1 export token: " CLOUDFLARE_API_TOKEN
printf '\\n'
export CLOUDFLARE_API_TOKEN
export CLOUDFLARE_ACCOUNT_ID=151c6548f787c6ccb240876d2a747140
```

First run the read-only Time Travel check:

```sh
node worker/scripts/production-d1-time-travel-check.mjs
```

Then deliberately confirm a Production data export:

```sh
node worker/scripts/local-production-d1-backup.mjs --confirm-production-export
```

By default, age prompts for a passphrase and stores the encrypted archive under:

```text
$HOME/berkah-pos-backups/production/
```

Use a unique passphrase and keep it in the owner's private password vault. It is not saved in the archive, shell history, environment, repository, or logs. The owner must retain the passphrase separately; without it, the archive cannot be decrypted. An optional public `AGE_BACKUP_RECIPIENT` may be supplied instead, but the matching private identity must remain offline and separate.

The script performs these checks and steps:

1. Confirms the exact Production account/database and verifies backend `production` plus a current Time Travel bookmark.
2. Runs read-only checks for the exact 12 application tables, migrations 0001–0005, Child 04 order hash/refund columns and partial index, all 12 row counts, and zero foreign-key violations.
3. Requests a D1 REST export restricted to the approved 12 tables with `no_schema: true`; it does not export DDL or `d1_migrations`.
4. Polls the export endpoint until it completes, then downloads the temporary signed URL directly to a private temporary directory.
5. Encrypts the data-only SQL with age, deletes the plaintext SQL, computes SHA-256, validates the production manifest, and writes the archive/manifest with restrictive local file permissions.
6. Removes temporary export, manifest, and any incomplete files on exit/failure.

**Operational caution:** Cloudflare documents that a running D1 export can temporarily block other database requests. Run the manual export during a low-traffic maintenance window and do not start multiple exports at once. The export endpoint must be polled until completion. The signed download URL is temporary and must not be shared.

The script does not upload any archive or manifest. Copy the encrypted `.sql.age` file and its `.manifest.json` beside it to an owner-controlled encrypted device backup or other private storage already available to the owner. Keep at least one separate copy of the decryption passphrase/identity. Do not commit these files, attach them to issues/PRs, or upload them as GitHub Actions artifacts.

After a successful local run, the console prints the archive path, manifest path, encrypted byte count, SHA-256, table scope, and confirmation that plaintext SQL was removed. A successful Time Travel bookmark check alone is not proof that a local archive has been created.

## TEST-only restore from a local archive

Use `worker/scripts/restore-test-d1.sh` only after explicitly approving a Production-to-TEST copy of the licensing customer data. Its write destination remains permanently pinned to:

- TEST name: `berkah-pos-licensing-test`
- TEST ID: `c482177c-fcbf-4082-abcc-f8e868a4347b`

The helper rejects Production and QRIS as a write destination, verifies the source manifest and SHA-256, checks TEST schema/migrations/foreign keys before restore, requires `CONFIRM_TEST_D1_OVERWRITE=YES`, and compares all 12 restored table counts plus foreign-key integrity. The helper does not deploy a Worker or attach a public route.

For an age passphrase-encrypted archive, leave `AGE_IDENTITY_FILE` unset and the `age --decrypt` command prompts for the passphrase. For a recipient-encrypted archive, set `AGE_IDENTITY_FILE` to the local path of the owner's private age identity. Never send the passphrase or private identity to an agent or store it in GitHub.

The helper's write endpoint is TEST-only. Never run a restore against Production. The local TEST restore does not run Worker runtime smoke tests because `workerd` does not support Android ARM64; those checks require a separate supported Linux runner.

## Current operational state — 23 December 2026

- **D1 Time Travel:** workflow run #5 (run ID [51295413670](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51295413670)) completed SUCCESS. It verified the pinned Production database identity, backend `production`, and the availability of a current bookmark using read-only requests. It did not export data or test restoration.
- **Production D1 migration:** migration run #12 (run ID [51346723470](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51346723470)) completed SUCCESS for migrations 0001–0005, the guarded legacy-HWID finalizer, exactly 12 application tables, the valid singleton `licence_config`, and zero FK violations. This is schema/migration evidence, not a backup or restore.
- **Website CI / Worker build:** Website CI #471 ([51350471344](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51350471344)) passed. The Cloudflare Workers Build on Website PR #106 also passed (Build ID `b892367b-a42f-46ae-9cca-369755ee7cb2`; Version ID `b984c9e4-d88b-4938-b981-bbf061b885b3`). Neither result proves active Worker promotion, source-to-active-version mapping, archive creation, or restore.
- **Retired R2 workflow:** Production backup run #4 ([51199610950](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51199610950)) belongs to the superseded R2 design. Do not classify it as a failure of the current no-R2 Time Travel/local-archive workflow, and do not rerun or recreate it.
- **Current-schema local archive:** no owner evidence of an encrypted Production export containing the current 12-table schema and a matching manifest has been supplied.
- **TEST restore:** no owner-approved restore from a current-schema Production archive into pinned TEST D1 has been evidenced. TEST-only script availability and an unrelated TEST export are not restore acceptance.
- **Retention and recovery objectives:** the Cloudflare plan's effective Time Travel retention window and owner-approved RPO/RTO remain unverified.

The no-R2 implementation is present in source and tests. The operational archive and restore gates remain owner-controlled and BLOCKED until evidence exists. The local archive must remain outside GitHub, Actions artifacts and Cloudflare storage.

## Acceptance and release boundary

- [ ] Owner confirms that the protected Environment uses a dedicated D1 Read-only token and no retired R2 credential is relied on by the current workflow.
- [x] Time Travel check run #5 (51295413670) verified the pinned Production identity, backend `production`, and current bookmark using read-only requests.
- [ ] Owner confirms the active Cloudflare plan and effective Time Travel retention window; do not infer retention from bookmark availability.
- [ ] Owner performs a current-schema local encrypted Production export in a low-traffic window, with explicit confirmation.
- [ ] Archive and manifest exist outside the repository; manifest SHA-256 and all 12 row counts match; migrations 0001–0005 and zero FK violations are verified; plaintext SQL is absent.
- [ ] After explicit owner approval, TEST-only restore from the current Production archive passes manifest/checksum, schema, migration, row-count and FK verification.
- [ ] Owner records measured restore duration and confirms the RPO/RTO target against retention; a Time Travel bookmark alone is not a restore drill.

Time Travel is the automatic point-in-time protection layer, not a separately retained export. The encrypted local archive is the independent copy. Keep Production release readiness **BLOCKED** until actual owner-reviewed evidence for both protections and a separately approved TEST-only restore is available.

## Schema generation compatibility

The backup tooling now distinguishes two exact, code-allowlisted schema generations:

| Generation | Application tables | Migration history | Manifest version |
|---|---:|---|---:|
| Legacy | 12 | 0001–0005 | 1 |
| Policy revisions | 15 | 0001–0006 | 2 |

Generation detection is based on the exact application-table set **and** the exact ordered migration chain. Unknown tables, missing migrations, extra migrations, or a mixed schema/history pair fail closed. The 15-table generation additionally validates the SQL definitions for the immutable policy revision, lifecycle-event and active-pointer tables, indexes and integrity triggers.

Existing version-1 manifests and historical 12-table archives remain valid without rewriting their metadata. New version-2 manifests carry the policy generation identifier and complete 15-table row counts plus policy schema-object evidence. Data-only exports use only the matching generation's fixed allowlist; this does not grant an arbitrary table-name parameter.

### Restore support boundary

- Version-1 / legacy 12-table archives remain compatible with the existing pinned TEST restore path.
- Version-2 / policy 15-table manifests can be integrity-checked and schema-verified, but **the current TEST restore script intentionally rejects them before decryption and before any D1 mutation**.
- This is deliberate. The policy revision and event tables have triggers that forbid ordinary UPDATE/DELETE. The current restore batch clears tables before inserting the archive and must not be allowed to produce a partial restore or bypass immutable-history guarantees.
- Do not remove the immutability triggers, manually delete policy history, or attempt a v2 restore using the legacy 12-table helper.
- Before v2 restore is enabled, separately design and test a controlled TEST-only reset/restore transaction that handles immutable revisions, event history and the active pointer consistently. The alternative of restoring into a clean TEST database generation must also preserve the pinned environment safeguards and be reviewed before use.

### Migration activation boundary

Migration 0006 remains under `worker/staged-migrations`, outside the active Wrangler `migrations` directory. Active migrations remain 0001–0005. The guarded migration scripts and Production-readiness live-TEST snapshot remain pinned to the legacy generation. The manual TEST backup workflow is now source-capable for both exact generations, but remains owner-dispatched and has not been run by this change. The TEST restore remains legacy-only. Do not apply migration 0006 to TEST or Production as part of this code change.

The code change is limited to validation logic and test fixtures. It does not query or change D1, run a backup/restore, perform a migration, or change Worker traffic.

### Manual TEST backup workflow — generation-aware source

The manually dispatched TEST backup workflow now uses
`worker/scripts/test-d1-backup-export.mjs` and the shared
`worker/scripts/test-d1-backup-plan.mjs` contract. It detects the exact current
TEST D1 table list and migration history, then exports only the allowlist for
that generation:

- Legacy 12-table / 0001–0005 produces a version-1 manifest.
- Policy 15-table / 0001–0006 produces a version-2 manifest with policy schema
  object evidence.

The workflow still requires the explicit `EXPORT_TEST_BACKUP` input, runs only
from `main` under the dedicated TEST environment, verifies the pinned TEST
identity and account, uses the configured age public recipient, deletes
plaintext SQL before upload, and retains the encrypted temporary artifact for
seven days. The exporter refuses mixed/unapproved generations, validates
order-hash/refund constraints and foreign keys, verifies the selected export
statements against the exact generation allowlist, and validates the final
manifest digest before returning artifact paths.

**No workflow dispatch is part of this code change.** The manual workflow remains
an owner-triggered operation; no TEST or Production D1 query/export/backup,
restore, migration, or Worker operation was performed to validate this source.

The existing v2 restore refusal remains in force. Supporting the creation of a
15-table encrypted TEST archive does not make it restorable. The controlled
immutable-history reset/restore design and its isolated tests remain a separate
acceptance gate.

## Controlled version-2 TEST restore design — source-only, not yet enabled

The source design for a policy 15-table / migrations 0001–0006 archive is intentionally
separate from the current `restore-test-d1.sh` path. The current shell restore
continues to reject manifest v2 before decryption and before any D1 request.

### Eligibility and one-time import semantics

A future v2 restore may be planned only when all of the following are true:

1. The encrypted archive SHA-256 matches its version-2 manifest and the decoded
   archive is tied to that same digest.
2. The target is exactly `berkah-pos-licensing-test` with the pinned TEST D1 UUID,
   and its schema/migration pair is exactly the policy 15-table / 0001–0006
   generation. Production and QRIS targets are refused.
3. Foreign-key checks are clean, legacy HWID finalization is complete, and the
   policy schema objects/triggers match the approved immutable schema.
4. `policy_revisions`, `policy_revision_events`, and
   `policy_active_revisions` are all empty for an initial import. Existing
   policy history is never cleared or replaced.
5. A read-only restore-receipt lookup establishes whether this exact encrypted
   archive has already been imported. A matching receipt plus matching table
   counts returns a no-op; a different/unverifiable receipt or nonempty history
   without the matching receipt refuses and requires a separately approved clean
   TEST target.

### Deterministic import order and invariants

The in-memory shadow decoder loads the archive into a local SQLite database with
the staged policy schema, validates foreign keys, and extracts the three policy
history tables in deterministic order. It also normalizes legacy inserts into
foreign-key parent-first order. The target plan deletes only the 12 legacy
application tables in child-first order; it never deletes, updates, replaces,
or ignores policy revision/event rows.

Policy rows are inserted in one deterministic order:

1. Revisions by ascending `revision_number`, so every predecessor already exists.
2. Events by revision then contiguous `sequence_number`, starting from 1.
3. The active revision pointer last, after its referenced revision exists.
4. One append-only `audit_log` receipt keyed by
   `TEST-RESTORE-V2:<encrypted_sha256>`.

Rollback remains a new higher-numbered policy revision; the restore plan never
rewinds the active pointer or drops an immutability trigger.

### Atomic transport requirement

The intended executor is exactly one `RESTORE_DB.batch(preparedStatements)`
call, using Cloudflare's D1 `D1Database.batch()` transaction contract. The
source contains no REST `/query` fallback, no chunking and no trigger bypass.
The restore batch must preserve foreign-key enforcement; data is ordered so
parent rows precede children rather than depending on a deferred-FK pragma.

The REST `/query` multi-statement batch path is not accepted as the atomicity
transport for this design because the public REST documentation does not state
the same all-or-nothing guarantee and the Cloudflare developer-platform
clarification request remains unresolved.

### Explicit implementation and operational boundaries

- This is currently a pure planner, local shadow archive decoder, and
  TEST-binding executor contract with in-memory SQLite tests.
- No dedicated TEST-only Worker entry point or `RESTORE_DB` binding is created,
  configured, deployed or invoked by this checkpoint.
- No TEST or Production D1 schema/table/row/receipt was queried or changed.
- No archive was decrypted/exported/restored; no backup or restore workflow was
  dispatched; no migration was applied.
- The existing v2 restore refusal in `restore-test-d1.sh` remains in force.
  This source design does not authorize enabling it.
- Batch size and row-value guards are conservative application limits, not a
  claim about Cloudflare's published hard maximums.
- Any uncertain result from a future authorized batch must be reconciled by
  read-only receipt and row-count inspection before considering a retry.

### Remaining acceptance gates

Before v2 restore can be enabled, the project still needs:

1. Successful in-memory tests proving that the one-batch executor preserves
   existing legacy rows on synthetic failure and preserves all policy
   immutability/sequence/forward-only triggers on success.
2. CI success for the restore planner/decoder/executor and regression tests.
3. A separately reviewed, TEST-only Worker endpoint and dedicated
   `RESTORE_DB` binding pinned to the TEST D1 UUID, with owner confirmation.
4. A separately owner-approved operational TEST restore acceptance.
5. A later guarded change to the current shell restore boundary. Do not implement
   or run that change until the preceding gates are accepted.

No migration 0006 activation, Production operation, Worker promotion, traffic
change, payment/email/Trial action or Android/APK action is part of this design.
