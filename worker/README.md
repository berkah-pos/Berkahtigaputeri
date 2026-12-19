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

Child 3 implements trial request, read-only verification-link GET, explicit verification POST, read-only licence status, non-enumerating licence resend, and both version paths. Child 4 extends POST /api/order with Midtrans Snap, adds POST /api/midtrans-webhook and GET /api/order/status, and adds the Resend transactional email adapter to the existing encrypted outbox. Child 6 owns the remaining five owner-admin method/path pairs. There is no public signing route.

## Child 4 — prepaid checkout and transactional email

### Checkout contract

- `POST /api/order` accepts only `storeName`, `email`, `whatsapp`, `hwid`, and `term`; amount is derived server-side from `MONTHLY=99900` or `ANNUAL=999000` IDR.
- Every intentional checkout request must include an `Idempotency-Key` header (16–128 URL-safe characters). The Worker stores only its SHA-256 hash and binds it to the exact order/customer identity. Reuse with different order data returns 409.
- A ready response contains the order ID, pending status, server amount/currency, Snap token/redirect URL, publishable Client Key, environment, and a 24-hour high-entropy receipt token. The raw receipt token is never stored in D1.
- `GET /api/order/status` accepts only `Authorization: Bearer <receiptToken>`. It returns payment/email state and the signed `.btplic` only after a confirmed payment and valid receipt token. The token is not accepted in the URL.
- Ambiguous Snap creation is recorded as `CREATE_UNKNOWN` and returns a pending status; do not repeat checkout with a new key until the order is reconciled. A known provider rejection is recorded as `CREATE_FAILED`.

### Midtrans credential separation

Set `MIDTRANS_ENVIRONMENT=sandbox` or `production`. Keep each environment independent:

- Secrets: `MIDTRANS_SANDBOX_SERVER_KEY`, `MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY`, `MIDTRANS_PRODUCTION_SERVER_KEY`, `MIDTRANS_PRODUCTION_SIGNATURE_SECRET_KEY`.
- Publishable Worker variables: `MIDTRANS_SANDBOX_CLIENT_KEY`, `MIDTRANS_PRODUCTION_CLIENT_KEY`.
- Optional owner-verified `MIDTRANS_MERCHANT_ID` variable.

The Server Key authorizes Snap API calls. The Signature Secret Key is used only to verify the webhook signature. They are separate credentials and must never be interchanged. Configure sandbox first; do not switch the Worker to production until the real merchant credentials and merchant configuration have been verified. Do not store either secret in D1, Git, website JavaScript, URLs, or logs.

### Webhook and paid licence rules

- Only `POST /api/midtrans-webhook` may change an order to PAID. Browser redirects/callbacks never prove payment.
- The Worker verifies SHA-512 over the provider's exact signed fields with the separate Signature Secret Key, checks order, merchant where configured, IDR currency, exact server-stored gross amount and provider transaction-ID uniqueness.
- `settlement` is paid. `capture` is paid only with `fraud_status=accept`; challenge remains pending and deny is failed. Pending, expire, cancel, deny, failure and unknown states do not issue a licence. Refund/partial-refund notifications invalidate the corresponding current licence state; they never create or extend a licence.
- A successful paid event uses the existing `calculateNewExpiry` function and existing Ed25519 signer, with the exact seven-field payload. A D1 batch updates the order, creates at most one paid licence and creates one `PAID_LICENSE:<order_id>` encrypted outbox event. Duplicate provider notifications do not extend expiry or queue a second event.
- Actual `fee_amount` / `net_amount` are stored only when present in provider data; otherwise they remain NULL. `fee_source` is recorded only when the webhook supplies an actual fee. No percentage is estimated.

### Resend transactional email

Resend is the only email provider selected for this implementation. Configure:

- Worker Secret: `RESEND_API_KEY`.
- Worker variable: `RESEND_FROM_ADDRESS`, using an address on the verified sending domain `berkahtigaputeri.co.id`.

The existing Child 3 encrypted outbox remains the sole queue. Trial verification, trial welcome, paid licence, and licence resend events use one adapter and the original outbox idempotency key. Signed `.btplic` files are attached as base64 content. The API token is never sent to browsers. A network timeout or provider 5xx is recorded UNKNOWN, not FAILED. Provider acceptance records SENT and clears delivery-only ciphertext. Production email remains BLOCKED until the owner verifies the Resend sending domain and provisions the API key/from address.

### Child 4 migration

`worker/migrations/0002_midtrans_checkout.sql` adds checkout state/idempotency/fee metadata and hash-only, 24-hour receipt tokens. Apply it with the guarded Production and TEST migration helpers after reviewing and merging Child 4. Verify the `receipt_tokens` table and both migration records on both databases. The receipt-token table is deliberately excluded from the weekly data backup because its access tokens expire within 24 hours; the order and licence records remain in the existing allowlisted backup. Do not run Wrangler from Android Termux: its `workerd` dependency does not support Android ARM64. Use the approved hosted migration workflow after owner authorization.

Child 4 source/tests do not prove a real Midtrans Sandbox transaction, live email delivery, or Production payment acceptance. Those require owner-controlled sandbox/merchant and Resend account configuration.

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
