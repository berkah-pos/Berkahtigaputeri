# BERKAH POS licensing Worker

One Cloudflare Worker serves only \`/api/*\` and \`/version.json\`. Astro remains a static Cloudflare Pages site with its existing Git integration. This Worker and its single D1 database are for licensing/commercial metadata only; POS products, stock, movements, sales, cashier activity, reports, analytics and backups remain local to Android.

## Local checks

Node >=22.23.4:

\`\`\`sh
npm run test:worker
npm run build
npm run check:site
\`\`\`

## Owner-controlled provisioning (not performed by this source change)

1. Create one Production D1 database named \`berkah-pos-licensing-prod\` in the owner's Cloudflare account.
2. Replace the zero UUID \`database_id\` in \`worker/wrangler.toml\` with the actual D1 ID.
3. Review the two exact Worker route patterns; do not create a Pages Function or a second Worker.
4. Apply migrations: \`npx --yes wrangler@4.173.1 d1 migrations apply berkah-pos-licensing-prod --remote\`.
5. Keep the three Production Worker Secrets separate from the Android APK signing keystore. Prepare a JSON secrets file on the owner's protected machine, outside this repository, containing LICENSE_PRIVATE_KEY_PKCS8_BASE64, EMAIL_VERIFICATION_PEPPER, and EMAIL_OUTBOX_ENCRYPTION_KEY. Upload the secrets with the Worker code in one deployment using `npx --yes wrangler@4.173.1 deploy --secrets-file /secure/path/worker-secrets.json`. Protect the file with owner-only permissions and remove the temporary copy after the deployment succeeds. The Ed25519 private key must match the Android public-key fingerprint below; the other two values must be separate cryptographically random 32-byte values, Base64 encoded. Never paste secret values into Git, chat, command arguments, CI logs or artifacts.
6. The private Ed25519 PKCS#8 key must match Android's existing public SPKI and SHA-256 fingerprint \`1faa9a01f45de48972aefe62a58a772cbc7e9517101858a09b43a7bcbacbf51f\`. The Worker verifies the private/public pair before signing. Do not generate or rotate a replacement pair if the matching private key cannot be recovered.
7. Configure the five Production manifest variables only after a real Production Signed APK has been signed, verified and published: \`PRODUCTION_VERSION_CODE\`, \`PRODUCTION_VERSION_NAME\`, \`PRODUCTION_APK_URL\`, \`PRODUCTION_APK_SHA256\`, \`PRODUCTION_RELEASE_NOTES\`. No QA/debug APK is permitted in the public manifest.

No Cloudflare account token, D1 ID, Worker secret, R2 bucket/token, age recipient, email provider credential, or real Production APK manifest is available to this change. D1 creation/migration, R2 bucket-lock configuration, backup credentials, route attachment, Worker secret provisioning and deployment remain BLOCKED.

## API scope

Child 3 implements pending order creation, trial request, read-only verification-link GET, explicit verification POST, read-only status check, non-enumerating resend acknowledgement, and both version paths. The other seven method/path pairs in the locked 15-route inventory are reserved for Children 4 and 6 and return 404. There is no public signing route.

## Backup and restore

The weekly backup runs Sunday 01:00 UTC (08:00 WIB) and supports manual dispatch. It exports Production D1, encrypts the SQL with the owner-provided age recipient before upload, deletes plaintext, stores only the encrypted object in a private Cloudflare R2 bucket under licensing/, reads the object back, and requires byte-for-byte equality. It does not upload a GitHub Actions artifact. The R2 bucket must have an enabled 90-day bucket-lock rule for prefix licensing/ (Age retention 7776000 seconds), with public access disabled. The protected GitHub Environment licensing-d1-backup requires secrets CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY, plus variables D1_DATABASE_NAME=berkah-pos-licensing-prod, D1_DATABASE_ID matching wrangler.toml, R2_BACKUP_BUCKET and AGE_BACKUP_RECIPIENT. R2 access keys must be restricted to Object Read & Write for that bucket only; the age private identity stays offline. The restore helper requires exactly berkah-pos-licensing-test and rejects the Production database ID. It uses a temporary TEST-only Wrangler config, checks foreign keys and row counts for all eight licensing tables, runs the shared .btplic test vector, checks the read-only API on a local Worker connected to TEST D1, and records elapsed time. It does not create a public route. An owner-run backup and quarterly TEST restore are still required to prove 90-day retention, RPO <=7 days and RTO <=1 day.

## Data and status rules

Trial starts only after explicit verification POST. Trial exp is seven UTC calendar days after issuance and exclusive. HWID claims are permanent and unique. The provider-neutral outbox dispatcher decrypts delivery payloads only in memory, uses stable idempotency keys, wipes ciphertext after SENT, retains ciphertext for FAILED/UNKNOWN reconciliation, and treats an ambiguous provider timeout as UNKNOWN. Monthly and annual prices are fixed at Rp99.900/30 days and Rp999.000/365 days. Renewal arithmetic is server-owned. The signed payload is exactly the existing seven-field Child 1 contract. No payment webhook, payment provider, owner admin interface, receipt token, or admin audit endpoint is added in Child 3.


## Request throttling and replay protection

Trial requests are limited to three accepted sends in any rolling 60-minute period for each normalized email + HWID pair. The request-limit key is SHA-256 hashed. Rate-limit events older than 24 hours are pruned. Every accepted request creates a new pending verification and supersedes any earlier pending token/code in the same D1 batch as its encrypted outbox event.

Resend is also limited to three requests in any rolling 60-minute period per email + HWID. It returns the same 202 acknowledgement for matching identities, unknown identities and throttled requests. A stable idempotency key for the active rolling window prevents duplicate resend messages.

Trial confirmation uses a unique per-attempt consumption ID. One D1 batch consumes the pending verification, claims the HWID, inserts one trial licence, and creates one welcome outbox event and linked reminder. The unique HWID claim and partial unique trial-per-customer index provide independent replay guards.
