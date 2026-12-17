# Licensing D1 backup and restore

## Scope and schedule

The database contains commercial/licensing metadata only. It must never contain POS products, inventory, stock movements, sales, cashier data, reports, analytics, financial calculations, PDFs or POS backup content.

The weekly schedule is Sunday 01:00 UTC (08:00 WIB), cron 0 1 * * 0, with owner-triggered workflow_dispatch. The workflow exports only the Production licensing D1, encrypts the SQL with an owner-controlled age public recipient, deletes the plaintext temporary export, and uploads only the encrypted archive.

## Mandatory retention conflict

The Child 3 prompt requests 90-day retention. The repository's permanent AGENTS.md policy caps workflow artifacts at seven days unless the owner approves a documented exception. No owner-approved private off-platform 90-day destination is configured. Therefore this workflow explicitly uses seven-day artifact retention and does not satisfy the 90-day requirement. Do not change repository retention policy or claim RPO/90-day compliance without the owner's separate approval and a suitable private storage destination.

## GitHub Environment

Create protected Environment licensing-d1-backup and configure:

Secrets:
- CLOUDFLARE_API_TOKEN — least privilege for remote D1 export.
- CLOUDFLARE_ACCOUNT_ID.

Variables:
- D1_DATABASE_NAME=berkah-pos-licensing-prod
- D1_DATABASE_ID — exact D1 id in worker/wrangler.toml.
- AGE_BACKUP_RECIPIENT — owner-controlled age public recipient.

The age private identity remains only in the owner's offline vault. Do not place it in GitHub, Git, chat, logs or artifacts. The workflow fails closed if the D1 id is missing, is the placeholder, does not match Wrangler config, or the encryption recipient/credentials are missing.

## TEST-only restore

Use worker/scripts/restore-test-d1.sh. It requires a TEST-named database, explicit TEST and Production IDs, an owner-vault age identity path and an encrypted archive. It rejects the Production ID and the placeholder ID. It decrypts to a temporary file, applies only to the TEST database and deletes the plaintext temporary file on exit.

After applying, verify foreign keys and row counts for customers, orders, licenses, hwid_claims, trial_verifications, email_outbox and reminders. Also verify a known btplic signature against the configured production public key and test the read-only status API against the TEST environment. Never restore this archive into Production as part of a quarterly restore test.

## Current operational state

No Cloudflare account token, D1 ID, age recipient/identity, approved 90-day destination, or TEST D1 is available in source. No remote backup or restore has been executed. RPO <= 7 days and RTO <= 1 day are targets only, not verified results.
