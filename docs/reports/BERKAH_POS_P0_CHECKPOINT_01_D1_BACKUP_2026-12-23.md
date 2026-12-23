# Checkpoint 01 — Production D1 recovery / no-R2 review

**Date:** 23 December 2026  
**Repository:** `berkah-pos/Berkahtigaputeri`  
**Reviewed source:** `eb31866ca19d39f037470012dec2f002d00eb4d7`  
**Result:** SOURCE IMPLEMENTATION PRESENT; OPERATIONAL ARCHIVE/RESTORE OWNER-BLOCKED

## 1. Source reviewed

- `.github/workflows/licensing-d1-backup.yml`
- `worker/scripts/production-d1-time-travel-check.mjs`
- `worker/scripts/production-d1-rest.mjs`
- `worker/scripts/production-d1-backup.mjs`
- `worker/scripts/local-production-d1-backup.mjs`
- `worker/scripts/restore-test-d1.sh`
- `worker/scripts/backup-manifest.mjs`
- `worker/tests/production-d1-backup.test.mjs`
- `worker/tests/production-d1-rest.test.mjs`
- `worker/tests/production-readiness.test.mjs`
- `docs/licensing-d1-backup-restore.md`

## 2. Verified implementation contract

| Control | Result | Source/test finding |
|---|---|---|
| Scheduled/manual Production workflow | IMPLEMENTED+VERIFIED | The current workflow runs the pinned Time Travel check with the dedicated read-only token; it is not an export or restore workflow. |
| Production identity/backend/bookmark | OWNER-VERIFIED | Run #5, [51295413670](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51295413670), SUCCESS; exact Production identity, backend `production`, current bookmark. |
| Export target/scope | IMPLEMENTED+VERIFIED | REST helper pins account/database and requests data-only export for the exact 12-table allowlist. |
| Schema/migration/Child 04 preflight | IMPLEMENTED+VERIFIED | Source/tests check exactly 12 tables, migrations 0001–0005, `order_payload_hash`, `refund_at`, partial refund index, row counts, and FK violations. |
| Local encryption/manifest/cleanup | IMPLEMENTED+VERIFIED (source contract) | Owner-run script supports age passphrase encryption; `AGE_BACKUP_RECIPIENT` is optional. It writes archive/manifest with restrictive permissions, hashes encrypted bytes, and removes plaintext/temp data. |
| TEST-only restore | IMPLEMENTED+VERIFIED (source contract) | Restore helper pins the write target to TEST, requires explicit overwrite confirmation, validates source manifest/checksum and Child 04 schema, then checks all 12 counts and FKs. |
| Current Production archive | OWNER-BLOCKED | No current-schema local 12-table archive/manifest evidence. |
| TEST restore from current Production archive | OWNER-BLOCKED | No approved restore run or resulting TEST evidence. |
| Time Travel retention | OWNER-BLOCKED | Run #5 proves bookmark availability, not account-plan retention. |
| RPO/RTO | OWNER-BLOCKED | No restore drill or measured recovery duration is evidenced. |

## 3. Evidence corrections

- Production D1 migration run #12 ([51346723470](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51346723470)) is SUCCESS for migration/schema/finalizer/config/FK checks. It is not a backup or restore.
- Website CI #471 ([51350471344](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51350471344)) is SUCCESS. The Cloudflare Workers Build for PR #106 is SUCCESS, but its Build/Version IDs do not establish active promotion or archive/restore.
- Production backup run #4 ([51199610950](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51199610950)) is from the retired R2-era workflow. It is not the status of the current no-R2 design and must not be used as a current backup failure.
- No R2 bucket, Object Lock, R2 credential, upload, artifact or remote read-back was added or reintroduced.
- The local archive is an owner-operated action and does not automatically write a `BACKUP_*` row to D1 monitoring.

## 4. Remaining owner actions

1. Confirm the effective Time Travel retention window from the account plan.
2. Run a current-schema local encrypted Production archive on the owner's trusted device; retain the encrypted archive and manifest outside the repository.
3. Approve any Production-to-TEST copy separately, then execute the TEST-only restore and preserve checksum/schema/migration/count/FK evidence.
4. Measure restore time and compare measured RPO/RTO with the owner-approved recovery target.

No Production export, restore, SQL write, migration, secret access/change, deployment, payment, or email was performed in this checkpoint.

**Decision: Production backup/restore acceptance remains BLOCKED.**