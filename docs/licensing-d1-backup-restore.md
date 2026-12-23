# Licensing D1 backup and restore

## Scope and schedule

The database contains commercial/licensing metadata only. It must never contain POS products, inventory, stock movements, sales, cashier data, reports, analytics, financial calculations, PDFs or POS backup content.

The Production workflow runs daily at 19:00 UTC (02:00 WIB) and also supports an owner-triggered workflow_dispatch from main. Before export, it performs read-only checks against the pinned Production D1: the exact 12 application tables, migration history 0001–0005, the Child 04 orders payload-hash/refund schema and partial index, row counts for all 12 tables, and zero foreign-key violations. It then exports data only from the exact 12-table allowlist, encrypts the SQL with the owner's age public recipient, removes the plaintext SQL before upload, and writes a non-secret manifest containing source identity, schema/migration/FK evidence, table counts and the encrypted archive SHA-256. The encrypted archive and its manifest are uploaded to the private R2 licensing/ prefix; both are downloaded again and compared byte-for-byte. Temporary plaintext, encrypted, manifest, read-back and preflight files are removed at job exit. No GitHub Actions artifact is uploaded.

## 90-day private retention

The production backup target is a private Cloudflare R2 bucket, for example berkah-pos-licensing-backups. Do not enable public bucket access or a public custom domain. Configure an enabled R2 bucket-lock rule named licensing-backups-90d, prefix licensing/, retention type Age, maxAgeSeconds 7776000 (90 days). Bucket locks prevent object deletion or overwrite for the configured retention period, including deletion by lifecycle rules. Verify the rule in the R2 bucket Settings before enabling the scheduled workflow.

The repository AGENTS.md limits GitHub artifacts to seven days unless the owner approves an exception. This workflow therefore avoids GitHub artifacts entirely and uses R2 for private 90-day retention. The R2 access credentials must be an R2 API token with Object Read & Write, restricted to the backup bucket only. R2 must be activated/purchased in the Cloudflare account before R2 API tokens can be generated; only the authorized account owner should handle any billing or purchase decision.

## GitHub Environment

Create or update the protected Environment licensing-d1-backup in berkah-pos/Berkahtigaputeri. The workflow must use these exact names and scopes.

**Secrets**
- CLOUDFLARE_API_TOKEN — least-privilege token for read-only D1 inspection/export and reading the R2 bucket-lock setting.
- R2_ACCESS_KEY_ID — R2 S3 Access Key ID scoped to the private backup bucket.
- R2_SECRET_ACCESS_KEY — matching R2 S3 Secret Access Key, also bucket-scoped.

**Variables**
- CLOUDFLARE_ACCOUNT_ID — 32-character Cloudflare account ID; non-secret.
- D1_DATABASE_NAME — must be berkah-pos-licensing-prod.
- D1_DATABASE_ID — must match the pinned Production D1 UUID in worker/wrangler.toml.
- R2_BACKUP_BUCKET — exact private R2 bucket name.
- AGE_BACKUP_RECIPIENT — owner-controlled public age recipient beginning with age1.

**Owner checklist**
- [ ] Create/verify protected Environment licensing-d1-backup in the website repository.
- [ ] Add the three items under Secrets and the five items under Variables above; do not put CLOUDFLARE_ACCOUNT_ID under Secrets.
- [ ] Scope the Cloudflare token to the required D1 read/export and R2 bucket-lock read operations only.
- [ ] Provision a private R2 bucket; disable public bucket access and public custom domains.
- [ ] Apply an enabled Object Lock rule for prefix licensing/, retention type Age, maxAgeSeconds = 7776000 (90 days).
- [ ] Restrict the R2 S3 key to read/write objects in that backup bucket only.
- [ ] Store the age private identity offline; enter only its public recipient as the Environment variable.
- [ ] Review the missing/invalid variable names reported by the preflight. The workflow must never print configuration values.

The age private identity remains only in the owner's offline vault. Do not place it in GitHub, Git, chat, logs or artifacts. The workflow fails closed when a required setting is missing, invalid, or inconsistent with the pinned Production D1 configuration.

## TEST-only restore

Use worker/scripts/restore-test-d1.sh. The destination is permanently pinned to berkah-pos-licensing-test and its TEST UUID; the D1 REST helper accepts writes only to the 12-table TEST allowlist. The encrypted archive and matching manifest may originate from the approved Production D1 or the isolated TEST D1. A Production-source manifest is accepted only when it includes the exact 12-table schema, migrations 0001–0005, zero foreign-key violations, row counts, and a SHA-256 that matches the encrypted archive. The script verifies the source manifest before decryption, inspects the TEST schema/migration history/FK state before restore, requires explicit CONFIRM_TEST_D1_OVERWRITE=YES, and verifies all 12 row counts and foreign keys after restore. This procedure never has a Production write target. A Production-to-TEST restore copies licensing customer data into TEST; obtain owner approval and follow the project's data-handling policy before doing it.

The helper then runs PRAGMA foreign_key_check and requires zero violations, reports row counts for customers, orders, licenses, hwid_claims, trial_verifications, email_outbox, reminders and request_rate_limit_events, runs the shared Worker-generated .btplic vector test, and starts a local-only Worker connected to TEST D1 to call the read-only status API. It stops that local Worker and records the elapsed restore/verification time. It never attaches a public route and never restores into Production. The test vector is an ephemeral test key fixture, not the production licence private key; production key match remains enforced by the signLicense fingerprint/self-verification checks when the production secret is configured. Record the restore start/end time and confirm the RTO target <=1 day.

## Current operational state

As of 23 December 2026, the latest observed Production backup run is #4 (run ID 51199610950; https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51199610950). It failed during owner-provisioned configuration validation before D1 export, age encryption, R2 upload or read-back. The job log listed eight missing Environment values: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, D1_DATABASE_NAME, D1_DATABASE_ID, R2_BACKUP_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and AGE_BACKUP_RECIPIENT. Later backup steps were skipped. The preflight reports names only and never logs values. No successful Production backup or Production-source restore is evidenced.

TEST backup run #6 completed successfully and verified the TEST database backup path. It is not Production backup evidence. The automated restore contract now accepts a verified Production-source manifest while keeping its write destination fixed to TEST. No backup or restore was executed while implementing this change. Production remains **BLOCKED** until the owner provisions the protected Environment, a properly authorised Production run completes schema/migration/FK checks and encrypted R2 read-back, and a separately approved TEST-only restore from that Production archive verifies the manifest row counts and integrity.

RPO <= 7 days and RTO <= 1 day remain unverified until an authorised Production backup and a TEST-only restore have actually completed and their evidence is reviewed.
