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
2. Migration history is additive and ordered: `0001_initial.sql`, Child 3 `0002_email_outbox_delivery_metadata.sql`, then Child 4 `0003_midtrans_checkout.sql`. Production 0002 was applied and verified on 19 December 2026; TEST still requires verification of 0002. Child 4 0003 is committed but **has not been applied to either remote database**. Do not rename, replay or rewrite an applied migration. Because Wrangler does not run on Android ARM64 Termux, use the guarded GitHub Actions workflows on branch `main`:
   - [Production D1 migration workflow](https://github.com/berkah-pos/Berkahtigaputeri/actions/workflows/licensing-d1-production-migration.yml): select **Run workflow**, select branch `main`, enter `APPLY_PRODUCTION_MIGRATION` in `confirm_production_migration`, then start it. It applies only pending migrations and verifies migration history, all nine schema tables, outbox metadata columns/FK, receipt-token constraints, and zero foreign-key violations.
   - [TEST D1 migration workflow](https://github.com/berkah-pos/Berkahtigaputeri/actions/workflows/licensing-d1-test-migration.yml): select **Run workflow**, select branch `main`, enter `APPLY_TEST_MIGRATION` in `confirm_test_migration`, then start it. It targets only the separate TEST UUID and performs the same migration/schema/FK checks.
   Run both workflows separately and only after reviewing the Child 4 migration. Neither workflow deploys the Worker, changes secrets, or accesses the QRIS D1.

3. After both migrations pass, run the [Production Worker dry-run workflow](https://github.com/berkah-pos/Berkahtigaputeri/actions/workflows/licensing-worker-dry-run.yml) from `main`. It validates the two route patterns, one Production D1 binding, both committed migrations and hourly expiry-cleanup cron, then compiles the Worker without deployment.

4. Never run a Production command with the TEST UUID or a TEST command with the Production UUID. Do not execute Wrangler directly inside Android Termux.
5. Provision these independent Production Worker Secrets directly through Wrangler's interactive prompts: `LICENSE_PRIVATE_KEY_PKCS8_BASE64`, `EMAIL_VERIFICATION_PEPPER`, and `EMAIL_OUTBOX_ENCRYPTION_KEY`. The latter two must each be independent 32-byte random values, Base64 encoded. Never paste values into Git, chat, shell arguments, logs or artifacts.
6. The private Ed25519 PKCS#8 key must match Android's existing public SPKI and SHA-256 fingerprint `1faa9a01f45de48972aefe62a58a772cbc7e9517101858a09b43a7bcbacbf51f`. The Worker verifies the private/public pair before signing. Do not generate or rotate a replacement pair if the matching private key cannot be recovered.
7. Configure the five Production manifest variables only after a real Production Signed APK has been signed, verified and published: `PRODUCTION_VERSION_CODE`, `PRODUCTION_VERSION_NAME`, `PRODUCTION_APK_URL`, `PRODUCTION_APK_SHA256`, `PRODUCTION_RELEASE_NOTES`. No QA/debug APK is permitted in the public manifest.

The initial D1 migration `0001_initial.sql` was applied remotely and verified by Production run [#50277013451](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/50277013451) and TEST run [#50267227333](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/50267227333) on 18 December 2026. Both verified all eight licensing tables and zero foreign-key violations. The later additive migration `0002_email_outbox_delivery_metadata.sql` is committed but has not yet been remotely applied; run the guarded Production and TEST Actions workflows above. Neither earlier migration run deployed the Worker.

## API scope

Child 3 implements trial request, read-only verification-link GET, explicit verification POST, read-only licence status, non-enumerating licence resend, and both version paths. Child 4 extends `POST /api/order` with prepaid Midtrans Snap checkout and adds `POST /api/midtrans-webhook` and `GET /api/order/status`. Child 6 owns the remaining owner-admin method/path pairs. There is no public signing route.

## Child 4 — prepaid checkout and transactional email

### Checkout and receipt contract

- The frozen Child 4 contract accepts only `{email, hwid, term}` on `POST /api/order`. The browser does not supply store name, WhatsApp or amount.
- Checkout is currently **FAIL-CLOSED**. Current Child 3 `main` has no `licence_config` registry or price/duration snapshot reader. Until Child 3 supplies it, the route validates the request and returns `INVALID_CONFIG` without writing an order, calling Midtrans or creating a receipt token.
- Do not enable the lower-level Snap helper or replace the guard with fixed `MONTHLY`/`ANNUAL` prices. When Child 3 config exists, the order must snapshot `price_snapshot`, `term_days_snapshot`, and the required grace/refund/expiry values at creation; settlement must use those saved values.
- The pending receipt design is documented for the eventual enabled flow: high-entropy receipt token, hash only in D1, short expiry, and `GET /api/order/status` requiring the agreed receipt authorization. No status response may return a signed licence before email verification and valid receipt authorization.
- Ambiguous Snap creation must remain pending as `CREATE_UNKNOWN`; the Worker must not silently create a second Snap session on retry.

### Midtrans security

Sandbox and Production credentials are isolated. The Server Key authorizes Snap API calls, the Signature Secret Key verifies webhook signatures, and the Client Key is publishable. These credentials are separate and never interchangeable. Only the signed `POST /api/midtrans-webhook` may mark an order paid; browser redirects never prove payment. The Worker validates the signature, order ID, configured merchant (when present), IDR currency, exact server-stored gross amount and provider transaction-ID uniqueness. Duplicate paid notifications do not extend licence expiry or enqueue duplicate paid-email events.

### Resend transactional email

Resend is the selected email provider. The adapter dispatches the existing encrypted Child 3 outbox for trial verification, trial welcome, paid licence and licence resend events. Signed `.btplic` files are attached as base64 content. Transport timeouts and provider 5xx responses remain `UNKNOWN`, not `FAILED`. Resend API credentials and sender-domain configuration are owner-controlled and are not committed to Git.

### Child 4 migration and operational boundary

Child 4 uses `0003_midtrans_checkout.sql`, after Child 3's `0002_email_outbox_delivery_metadata.sql`. It adds checkout/idempotency/provider metadata and the short-lived `receipt_tokens` table. The receipt-token table is deliberately excluded from the weekly backup: only token hashes are stored and tokens expire after 24 hours. The TEST restore applies all migrations, clears receipt tokens, restores the eight allowlisted application tables, and verifies that the nine-table schema is intact with receipt tokens empty.

Source and automated tests do not prove a real Midtrans Sandbox payment, live Resend delivery, or Production payment acceptance. Current Child 3 `main` does not yet provide the `licence_config` prerequisite required by frozen Child 4; checkout is therefore deliberately fail-closed. Configure sandbox credentials and verify provider callbacks/email delivery in an isolated acceptance environment only after the config/snapshot prerequisite and acceptance checks are complete. No Worker deployment, D1 migration, secret provisioning, real payment, or live email delivery is claimed by Child 4 source changes.

## Backup and restore

The weekly backup runs Sunday 01:00 UTC (08:00 WIB) and supports manual dispatch. It exports data only from the eight allowlisted licensing application tables, in parent-before-child order: `customers`, `orders`, `licenses`, `hwid_claims`, `trial_verifications`, `email_outbox`, `reminders`, and `request_rate_limit_events`. It does not export schema DDL or the `d1_migrations` bookkeeping table; schema versions remain managed independently by Wrangler migrations.

The workflow encrypts the SQL with the owner-provided age recipient before upload, deletes plaintext, stores only the encrypted object in a private Cloudflare R2 bucket under `licensing/`, reads the object back, and requires byte-for-byte equality. It does not upload a GitHub Actions artifact. The R2 bucket must have an enabled 90-day bucket-lock rule for prefix `licensing/` (Age retention 7776000 seconds), with public access disabled. The protected GitHub Environment `licensing-d1-backup` requires secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`, plus variables `D1_DATABASE_NAME=berkah-pos-licensing-prod`, `D1_DATABASE_ID` matching `wrangler.toml`, `R2_BACKUP_BUCKET` and `AGE_BACKUP_RECIPIENT`. R2 access keys must be restricted to Object Read & Write for that bucket only; the age private identity stays offline.

The restore helper is TEST-only and has hard-coded allowlisted Production and TEST UUID checks. It applies all pending Wrangler migrations to the TEST database first, verifies the nine-table schema, then requires the explicit environment confirmation `CONFIRM_TEST_D1_OVERWRITE=YES` before clearing TEST application rows (including ephemeral receipt tokens) in foreign-key-safe order and importing the eight-table data-only backup. It preserves TEST's independent `d1_migrations` history, checks foreign keys and row counts for all nine schema tables (receipt tokens must be empty after restore), runs the shared `.btplic` test vector, checks the read-only status API on a local Worker connected only to TEST D1, and records elapsed time. It does not create a public route or use the Production Worker binding.

To run a restore after a retained backup exists, supply the same TEST and Production IDs, set `CONFIRM_TEST_D1_OVERWRITE=YES`, and provide `AGE_IDENTITY_FILE` and `ENCRYPTED_BACKUP` paths before invoking `bash ./scripts/restore-test-d1.sh`. An owner-run encrypted backup/read-back and quarterly TEST restore are still required to prove 90-day retention, RPO <=7 days and RTO <=1 day. No real Production backup or TEST restore has yet been executed.

## Data and status rules

Trial starts only after explicit verification POST. Trial exp is seven UTC calendar days after issuance and exclusive. HWID claims are permanent and unique. The provider-neutral outbox dispatcher decrypts delivery payloads only in memory, uses stable idempotency keys, wipes ciphertext after SENT, retains ciphertext for FAILED/UNKNOWN reconciliation, and treats an ambiguous provider timeout as UNKNOWN. Monthly and annual prices are fixed at Rp99.900/30 days and Rp999.000/365 days. Renewal arithmetic is server-owned. The signed payload remains the existing seven-field Child 1 contract. Child 4 adds Midtrans checkout/webhook, short-lived receipt tokens and Resend delivery; owner-admin and audit endpoints remain reserved for Child 6.

## Request throttling and replay protection

Trial requests are limited to three accepted sends in any rolling 60-minute period for each normalized email + HWID pair. The request-limit key is SHA-256 hashed. Rate-limit events older than 24 hours are pruned. Every accepted request creates a new pending verification and supersedes any earlier pending token/code in the same D1 batch as its encrypted outbox event.

Resend is also limited to three requests in any rolling 60-minute period per email + HWID. It returns the same 202 acknowledgement for matching identities, unknown identities and throttled requests. A stable idempotency key for the active rolling window prevents duplicate resend messages.

Trial confirmation uses a unique per-attempt consumption ID. One D1 batch consumes the pending verification, claims the HWID, inserts one trial licence, and creates one welcome outbox event and linked reminder. The unique HWID claim and partial unique trial-per-customer index provide independent replay guards.


## Child 3 current verification record — 19 December 2026

- Production D1 migration run [#50277013451](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/50277013451) completed successfully. Wrangler applied `0001_initial.sql` to `berkah-pos-licensing-prod`; the verification helper confirmed all eight licensing tables, the recorded migration and zero foreign-key violations.
- TEST D1 migration run [#50267227333](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/50267227333) completed successfully against the separate `berkah-pos-licensing-test` database, with the same eight-table and foreign-key checks. The QRIS D1 was not used.
- Production Worker dry-run [#50412458795](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/50412458795) completed successfully on 19 December. It compiled the Worker bundle and validated the exact two route patterns and single Production D1 binding. This was explicitly a dry-run; it did not deploy the Worker or configure secrets.
- Website CI [#50411984100](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/50411984100) passed: Astro generated 10 pages, acceptance tests passed 3/3, and Worker tests passed 24/24. Additional fixed-order and verification-lockout regression tests are now on main and their CI result is tracked by the latest run.
- Child 3 order validation now accepts only `storeName`, `email`, `whatsapp`, `hwid`, and `term`; caller-supplied amounts are rejected before order creation.

### Cloudflare Workers Ed25519 runtime compatibility

Cloudflare's [Workers Web Crypto documentation](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/) lists Ed25519 support for key import, signing and verification. The Worker uses the standard `crypto.subtle.importKey("pkcs8", ... {name:"Ed25519"})`, `crypto.subtle.sign("Ed25519", ...)`, and `crypto.subtle.verify("Ed25519", ...)` operations. The implementation does not depend on Node-only crypto APIs.

### Remaining Production acceptance

- Worker production deployment and live verification of `/api/*` and `/version.json`: NOT VERIFIED. A successful dry-run is not a deployment.
- Production Worker Secrets `LICENSE_PRIVATE_KEY_PKCS8_BASE64`, `EMAIL_VERIFICATION_PEPPER`, and `EMAIL_OUTBOX_ENCRYPTION_KEY`: provisioning is NOT VERIFIED by the accessible run evidence. Do not rotate or replace the existing Ed25519 identity.
- Public Production version variables: remain unconfigured until an actual Production Signed APK is published with verified HTTPS URL and SHA-256.
- First scheduled encrypted Production D1 backup and private R2 read-back: NOT RUN / NOT VERIFIED. Required owner R2 bucket, 90-day lock rule and protected environment credentials are not evidenced.
- Quarterly TEST-only restore from a retained encrypted Production backup: NOT RUN; it depends on the first successful backup.
- Midtrans Sandbox account configuration, separate Server/Signature/Client keys, Resend API key and verified sender address, and owner-controlled sandbox/email acceptance: NOT VERIFIED. Source code alone does not establish live payment or email delivery.

Child 3 source implementation and migrations remain present. Child 4 implementation is source-only until its operational requirements are accepted. Production acceptance remains BLOCKED on the requirements above; do not deploy or apply Child 4's D1 migration until the separate Sandbox/payment and email checks are complete.


## Child 3 outbox metadata and lifecycle update — 19 December 2026

Migration `0002_email_outbox_delivery_metadata.sql` adds:
- `email_outbox.trial_verification_id`, a foreign key to the originating pending verification.
- `email_outbox.template_variables_json`, separate non-secret template data for the provider adapter.
- An index on the verification reference.

Trial-verification, trial-welcome, and resend events persist their appropriate template metadata. Trial verification and welcome events retain their pending-verification reference; paid licence resend has no trial-verification reference. The provider-neutral sender interface receives template variables separately from the decrypted delivery-only payload.

When a new verification generation supersedes an older pending generation, its still-queued/failed verification outbox row is marked non-retryable and its encrypted token/code envelope is wiped. An hourly Worker cron removes the encrypted envelope from an UNKNOWN verification event after its 24-hour pending request expires; unrelated paid/resend delivery events remain untouched. The scheduled handler uses `ctx.waitUntil`. This remains the same single licensing Worker and adds no HTTP route.

The dry-run validator now requires the exact hourly cron, both committed migrations, the two approved routes and the single Production D1 binding. The dry-run is compile-only; it does not deploy the Worker.

### Current source CI
- Website CI [#50487396045](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/50487396045) passed on 19 December 2026.
- Website acceptance: 3 passed, 0 failed.
- Worker tests: 30 passed, 0 failed.
- Astro production build: 10 pages generated successfully.


## Child 3 Production migration 0002 applied — 19 December 2026

Production D1 migration workflow [run #9](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/50491701569) completed successfully on 19 December 2026. Its job log confirms:
- `0002_email_outbox_delivery_metadata.sql` was applied remotely to the pinned Production D1.
- All eight licensing tables exist.
- `trial_verification_id` and `template_variables_json` columns were verified on `email_outbox`.
- The `email_outbox.trial_verification_id` foreign key to `trial_verifications` was verified.
- The remote foreign-key check reported zero violations.
- Both `0001_initial.sql` and `0002_email_outbox_delivery_metadata.sql` are recorded in Production migration history.

The isolated TEST database still requires the same additive migration. Add `CLOUDFLARE_API_TOKEN` as an Environment Secret in `licensing-d1-test-migration`, then run the guarded TEST migration workflow on `main` with confirmation `APPLY_TEST_MIGRATION`. The Production environment secret does not automatically flow into the TEST environment.

The Production Worker is not deployed by the D1 migration workflow. Run the Worker dry-run after TEST migration passes; deployment, live route checks, backup/read-back and TEST restore remain separate Production acceptance tasks.
