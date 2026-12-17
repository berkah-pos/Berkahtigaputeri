# Licensing D1 backup and restore

## Scope and schedule

The database contains commercial/licensing metadata only. It must never contain POS products, inventory, stock movements, sales, cashier data, reports, analytics, financial calculations, PDFs or POS backup content.

The weekly schedule is Sunday 01:00 UTC (08:00 WIB), cron 0 1 * * 0, with owner-triggered workflow_dispatch. The workflow exports only the Production licensing D1, verifies that the SQL export is non-empty, encrypts it to the owner's age public recipient, deletes the plaintext SQL, uploads only the encrypted object into a private Cloudflare R2 bucket under licensing/, downloads the object and compares it byte-for-byte with the uploaded file, and removes temporary files. It does not upload a GitHub Actions artifact.

## 90-day private retention

The production backup target is a private Cloudflare R2 bucket, for example berkah-pos-licensing-backups. Do not enable public bucket access or a public custom domain. Configure an enabled R2 bucket-lock rule named licensing-backups-90d, prefix licensing/, retention type Age, maxAgeSeconds 7776000 (90 days). Bucket locks prevent object deletion or overwrite for the configured retention period, including deletion by lifecycle rules. Verify the rule in the R2 bucket Settings before enabling the scheduled workflow.

The repository AGENTS.md limits GitHub artifacts to seven days unless the owner approves an exception. This workflow therefore avoids GitHub artifacts entirely and uses R2 for private 90-day retention. The R2 access credentials must be an R2 API token with Object Read & Write, restricted to the backup bucket only. R2 must be activated/purchased in the Cloudflare account before R2 API tokens can be generated; only the authorized account owner should handle any billing or purchase decision.

## GitHub Environment

Create or update protected Environment licensing-d1-backup in the website repository.

Secrets:
- CLOUDFLARE_API_TOKEN — least privilege for remote D1 export only.
- CLOUDFLARE_ACCOUNT_ID — Cloudflare account ID used for the R2 S3 endpoint.
- R2_ACCESS_KEY_ID — R2 bucket-scoped Access Key ID.
- R2_SECRET_ACCESS_KEY — matching R2 Secret Access Key.

Variables:
- D1_DATABASE_NAME=berkah-pos-licensing-prod
- D1_DATABASE_ID — exact Production D1 UUID also present in worker/wrangler.toml.
- R2_BACKUP_BUCKET — exact private R2 bucket name.
- AGE_BACKUP_RECIPIENT — owner-controlled age public recipient (starts with age1).

The age private identity remains only in the owner's offline vault. Do not place it in GitHub, Git, chat, logs or artifacts. The R2 token is used only in the backup job and should not have bucket-administration or account-wide permissions. The workflow fails closed if D1 configuration, R2 access credentials, bucket name, or encryption recipient is missing.

## TEST-only restore

Use worker/scripts/restore-test-d1.sh. It requires a TEST-named database, explicit TEST and Production IDs, an owner-vault age identity path and an encrypted archive downloaded from the private R2 bucket. It rejects the Production ID and the placeholder ID. It decrypts to a temporary file, applies only to the TEST database and deletes the plaintext temporary file on exit.

After applying, verify foreign keys and row counts for customers, orders, licenses, hwid_claims, trial_verifications, email_outbox and reminders. Also verify a known btplic signature against the configured production public key and test the read-only status API against the TEST environment. Never restore this archive into Production as part of a quarterly restore test. Record the restore start/end time and confirm the RTO target <=1 day.

## Current operational state

Workflow source now supports private R2 upload and read-back verification, but owner provisioning is still required: Production D1 UUID, private R2 bucket, 90-day bucket-lock rule, D1 export token, bucket-scoped R2 access keys, age recipient and Environment values. No remote backup or TEST restore has been executed yet. RPO <= 7 days and RTO <= 1 day remain unverified until a scheduled backup and restore have actually completed.
