# BERKAH POS licensing Worker

One Cloudflare Worker serves only `/api/*` and `/version.json`. Astro remains a static Cloudflare Pages site with its existing Git integration. The Production Worker has one D1 binding for licensing/commercial metadata only; POS products, stock, movements, sales, cashier activity, reports, analytics and backups remain local to Android. The separate TEST D1 is never bound to the public Worker.

## Local checks

Node >=22.23.4:

```sh
npm run test:worker
npm run build
npm run check:site
```

## Owner-controlled provisioning

### D1 databases

The owner has created these two separate Cloudflare D1 databases:

- Production: `berkah-pos-licensing-prod`, UUID `bb2eb170-a0e0-4efa-b29f-3b1ed61f029c`.
- TEST: `berkah-pos-licensing-test`, UUID `c482177c-fcbf-4082-abcc-f8e868a4347b`.

The Production UUID is configured in `worker/wrangler.toml` by merged PR #73. The existing `berkah-pos-qris` database is separate and is not used by this Worker, migration, backup, or restore process.

1. Review the two exact Production Worker route patterns in `worker/wrangler.toml`; do not create a Pages Function or a second Worker.
2. Apply the committed migration to Production from the `worker/` directory using the guarded Production helper. It pins the Production name/UUID, confirms the public Worker config has exactly one D1 binding, rejects the TEST and QRIS UUIDs/names, retains Wrangler's interactive confirmation, then verifies the eight tables, migration record and foreign keys:

   ```sh
   PRODUCTION_D1_DATABASE_NAME=berkah-pos-licensing-prod \\
   PRODUCTION_D1_DATABASE_ID=bb2eb170-a0e0-4efa-b29f-3b1ed61f029c \\
   TEST_D1_DATABASE_ID=c482177c-fcbf-4082-abcc-f8e868a4347b \\
   bash ./scripts/migrate-production-d1.sh
   ```

3. Apply and verify the same migration against TEST using the guarded helper. It rejects any database name or UUID other than the fixed TEST database and checks all eight tables plus foreign keys:

   ```sh
   TEST_D1_DATABASE_NAME=berkah-pos-licensing-test \
   TEST_D1_DATABASE_ID=c482177c-fcbf-4082-abcc-f8e868a4347b \
   PRODUCTION_D1_DATABASE_ID=bb2eb170-a0e0-4efa-b29f-3b1ed61f029c \
   bash ./scripts/migrate-test-d1.sh
   ```

4. Verify Production migration state and schema separately. Never run a Production command with the TEST UUID or a TEST command with the Production UUID.
5. Provision these independent Production Worker Secrets directly through Wrangler's interactive prompts: `LICENSE_PRIVATE_KEY_PKCS8_BASE64`, `EMAIL_VERIFICATION_PEPPER`, and `EMAIL_OUTBOX_ENCRYPTION_KEY`. The latter two must each be independent 32-byte random values, Base64 encoded. Never paste values into Git, chat, shell arguments, logs or artifacts.
6. The private Ed25519 PKCS#8 key must match Android's existing public SPKI and SHA-256 fingerprint `1faa9a01f45de48972aefe62a58a772cbc7e9517101858a09b43a7bcbacbf51f`. The Worker verifies the private/public pair before signing. Do not generate or rotate a replacement pair if the matching private key cannot be recovered.
7. Configure the five Production manifest variables only after a real Production Signed APK has been signed, verified and published: `PRODUCTION_VERSION_CODE`, `PRODUCTION_VERSION_NAME`, `PRODUCTION_APK_URL`, `PRODUCTION_APK_SHA256`, `PRODUCTION_RELEASE_NOTES`. No QA/debug APK is permitted in the public manifest.

The D1 databases and Production binding are now identified/configured in source. Remote migrations, Production Worker Secrets, Worker deployment and live route verification have not yet been evidenced. Do not treat GitHub merge or CI success as proof of Cloudflare provisioning.

## API scope

Child 3 implements pending order creation, trial request, read-only verification-link GET, explicit verification POST, read-only status check, non-enumerating resend acknowledgement, and both version paths. The other seven method/path pairs in the locked 15-route inventory are reserved for Children 4 and 6 and return 404. There is no public signing route.

## Backup and restore

The weekly backup runs Sunday 01:00 UTC (08:00 WIB) and supports manual dispatch. It exports data only from the eight allowlisted licensing application tables, in parent-before-child order: `customers`, `orders`, `licenses`, `hwid_claims`, `trial_verifications`, `email_outbox`, `reminders`, and `request_rate_limit_events`. It does not export schema DDL or the `d1_migrations` bookkeeping table; schema versions remain managed independently by Wrangler migrations.

The workflow encrypts the SQL with the owner-provided age recipient before upload, deletes plaintext, stores only the encrypted object in a private Cloudflare R2 bucket under `licensing/`, reads the object back, and requires byte-for-byte equality. It does not upload a GitHub Actions artifact. The R2 bucket must have an enabled 90-day bucket-lock rule for prefix `licensing/` (Age retention 7776000 seconds), with public access disabled. The protected GitHub Environment `licensing-d1-backup` requires secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`, plus variables `D1_DATABASE_NAME=berkah-pos-licensing-prod`, `D1_DATABASE_ID` matching `wrangler.toml`, `R2_BACKUP_BUCKET` and `AGE_BACKUP_RECIPIENT`. R2 access keys must be restricted to Object Read & Write for that bucket only; the age private identity stays offline.

The restore helper is TEST-only and has hard-coded allowlisted Production and TEST UUID checks. It applies pending Wrangler migrations to the TEST database first, verifies the eight-table schema, then requires the explicit environment confirmation `CONFIRM_TEST_D1_OVERWRITE=YES` before clearing existing TEST application rows in foreign-key-safe order and importing the data-only backup. It preserves TEST's independent `d1_migrations` history, checks foreign keys and row counts for all eight tables, runs the shared `.btplic` test vector, checks the read-only status API on a local Worker connected only to TEST D1, and records elapsed time. It does not create a public route or use the Production Worker binding.

To run a restore after a retained backup exists, supply the same TEST and Production IDs, set `CONFIRM_TEST_D1_OVERWRITE=YES`, and provide `AGE_IDENTITY_FILE` and `ENCRYPTED_BACKUP` paths before invoking `bash ./scripts/restore-test-d1.sh`. An owner-run encrypted backup/read-back and quarterly TEST restore are still required to prove 90-day retention, RPO <=7 days and RTO <=1 day. No real Production backup or TEST restore has yet been executed.

## Data and status rules

Trial starts only after explicit verification POST. Trial exp is seven UTC calendar days after issuance and exclusive. HWID claims are permanent and unique. The provider-neutral outbox dispatcher decrypts delivery payloads only in memory, uses stable idempotency keys, wipes ciphertext after SENT, retains ciphertext for FAILED/UNKNOWN reconciliation, and treats an ambiguous provider timeout as UNKNOWN. Monthly and annual prices are fixed at Rp99.900/30 days and Rp999.000/365 days. Renewal arithmetic is server-owned. The signed payload is exactly the existing seven-field Child 1 contract. No payment webhook, payment provider, owner admin interface, receipt token, or admin audit endpoint is added in Child 3.

## Request throttling and replay protection

Trial requests are limited to three accepted sends in any rolling 60-minute period for each normalized email + HWID pair. The request-limit key is SHA-256 hashed. Rate-limit events older than 24 hours are pruned. Every accepted request creates a new pending verification and supersedes any earlier pending token/code in the same D1 batch as its encrypted outbox event.

Resend is also limited to three requests in any rolling 60-minute period per email + HWID. It returns the same 202 acknowledgement for matching identities, unknown identities and throttled requests. A stable idempotency key for the active rolling window prevents duplicate resend messages.

Trial confirmation uses a unique per-attempt consumption ID. One D1 batch consumes the pending verification, claims the HWID, inserts one trial licence, and creates one welcome outbox event and linked reminder. The unique HWID claim and partial unique trial-per-customer index provide independent replay guards.
