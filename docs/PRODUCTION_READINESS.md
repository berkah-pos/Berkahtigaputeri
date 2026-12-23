# BERKAH POS — Production readiness and key gates

**Status: PRODUCTION BLOCKED**

This checklist separates source-code evidence from live environment evidence. It does not authorise or perform a Production migration, Worker deployment, secret change, payment, email, or key rotation.

## 1. Evidence labels

| Label | Meaning |
|---|---|
| SOURCE-VERIFIED | Repository source or automated tests prove the implementation contract. This does not prove a live Cloudflare resource is configured. |
| TEST-VERIFIED | A read-only query or isolated TEST acceptance has verified the pinned TEST D1 state. |
| TEST-OBSERVED | Non-sensitive TEST operational counts were observed; no delivery or live behaviour is inferred. |
| OWNER-BLOCKED | Requires an owner-controlled Production resource, credential, login, external receipt, or explicit approval. |
| FAILED | An automated check found a missing or invalid required condition. Production remains blocked. |

Names of variables or secrets in source code, README files or GitHub workflows are not evidence that a value exists remotely. A passing source test is not evidence of a successful Production operation.

## 2. Current repository facts

- Application D1 schema is defined as exactly 12 tables. Migrations are immutable and ordered from 0001_initial.sql through 0005_child04_payload_hash_refund_timestamp.sql.
- 0004_child3_config_admin.sql retains the legacy hwid_claims table for the guarded finalizer. The finalizer hashes identifiers with SHA-256 into audit_log.subject_hwid_hash using deterministic IDs and INSERT OR IGNORE, then the migration script drops the legacy table.
- The Production migration helper previously referenced an undefined temporary-directory variable for finalizer SQL. It now creates a private temporary directory and removes it on exit. This is a source correction only; the Production helper has not been run as part of this change.
- The Worker config loader validates every range and returns valid=false with safe defaults when the D1 row is absent or corrupt. Trial/order/admin mutations are expected to fail closed.
- Admin source implements first-owner enrolment, PBKDF2-SHA256 password hashing, RFC 6238 TOTP (six digits, 30-second period), encrypted TOTP storage, hashed recovery codes, server-side session token hashes, CSRF token hashes, expiry, revocation and hardened cookies. Unit tests exercise enrolment, throttling, CSRF and session revocation.
- Alerts are queued in audit_log and sent through Resend with idempotency keys. Missing provider configuration prevents delivery; source/tests do not prove a real Production email reached the owner.
- Midtrans source has separate sandbox and Production Server Key, Signature Secret Key and Client Key bindings. Automated provider tests use synthetic sandbox credentials and fake HTTP responses. They do not prove that the Production account, merchant ID or credential pair is valid.
- D1 Time Travel is the automatic point-in-time recovery layer; it is always on, needs no activation, and has plan-dependent retention (7 days Workers Free, 30 days Workers Paid). The repository now has a read-only backend/bookmark check and a local D1 REST export that preflights the exact 12-table schema, migrations, Child 04 order schema, row counts and foreign keys, encrypts with age, hashes a manifest and removes plaintext. These are source controls, not evidence that a live Time Travel check or local Production archive has succeeded.
- Android Production Ed25519 v1 public SPKI has the recorded SHA-256 fingerprint 1faa9a01f45de48972aefe62a58a772cbc7e9517101858a09b43a7bcbacbf51f. The Worker wrangler.toml v1 public key matches this fingerprint.
- Android Production v2 public-key slot remains empty. Worker active key version defaults to v1. Worker v2 signing now additionally requires LICENSE_PUBLIC_KEY_SHA256_V2 and verifies the supplied fingerprint against the configured v2 SPKI before signing. This is a fail-closed guard, not a v2 key setup or activation.

## 3. Acceptance checklist

### Database, migrations and legacy finalizer

- [x] SOURCE-VERIFIED — Five ordered migration files 0001–0005 exist and the final 12-table allowlist is covered by automated migration tests.
- [x] SOURCE-VERIFIED — Guarded TEST and Production migration scripts invoke the legacy-HWID finalizer before dropping hwid_claims.
- [x] SOURCE-VERIFIED — The Production finalizer now uses a private temporary directory with cleanup; regression tests check that the previous undefined path is absent.
- [x] SOURCE-VERIFIED — Migration and restore helpers distinguish the pinned TEST, Production and QRIS D1 identifiers.
- [ ] OWNER-BLOCKED — Production D1 must be inspected with owner-authorised read-only queries and prove exactly 12 application tables, migration history 0001–0005, no remaining legacy hwid_claims, zero foreign-key violations and a valid singleton licence_config row.
- [ ] OWNER-BLOCKED — Production migration state remains unaccepted. The latest Production migration evidence found during this task was Actions run #50491701569, whose log showed 0002 applied; it does not prove migrations 0003–0005 or finalizer completion.

### Licence config

- [x] SOURCE-VERIFIED — Worker validates all configured ranges, reminder arrays, integer types and boolean trial_enabled; corrupt/missing values become invalid and mutation routes fail closed.
- [x] SOURCE-VERIFIED — Automated tests cover valid defaults, cache behaviour, invalid/corrupt fallback and rejection of unknown fields.
- [ ] OWNER-BLOCKED — Production D1 must return one valid config row and the Worker must report the config as sourced from Production D1. Do not accept a default fallback as a ready Production config.

### Owner admin, TOTP, CSRF and sessions

- [x] SOURCE-VERIFIED — First-admin enrolment requires the setup secret and a pending one-use enrolment; an ACTIVE admin closes first enrolment.
- [x] SOURCE-VERIFIED — Passwords use PBKDF2-SHA256, TOTP is RFC 6238, and TOTP material is encrypted.
- [x] SOURCE-VERIFIED — Recovery codes are stored as hashes; the clear codes are shown only once by the enrolment action.
- [x] SOURCE-VERIFIED — Session cookies are HttpOnly, Secure and SameSite=Lax; session tokens and CSRF tokens are stored as hashes; write routes require CSRF; sessions expire and can be revoked.
- [x] SOURCE-VERIFIED — Unit tests cover first-owner enrolment, login throttling, CSRF rejection and logout/session revocation.
- [ ] OWNER-BLOCKED — Production admin_auth must contain one ACTIVE owner record with usable password/TOTP material and recovery-code hashes. The owner must complete a real TOTP login and verify a protected admin read/write action. Do not send passwords, TOTP seeds, recovery codes or session cookies to an agent.
- [ ] OWNER-BLOCKED — Confirm a Production session expires and logout revokes it. Source tests do not establish the state of live Production sessions.

### Alerts and email

- [x] SOURCE-VERIFIED — Owner alerts are queued with idempotency and can be dispatched by the Resend adapter; missing required delivery configuration fails closed.
- [x] SOURCE-VERIFIED — Unit tests cover Resend idempotency and safe handling of provider errors/transport ambiguity.
- [ ] OWNER-BLOCKED — Confirm the Production Worker has the correct OWNER_ALERT_EMAIL, RESEND_API_KEY and RESEND_FROM_ADDRESS configured. Do not disclose values.
- [ ] OWNER-BLOCKED — Provide an existing provider delivery receipt and matching owner inbox confirmation, or separately approve a controlled Production alert test. This readiness task sends no email.

### Cloudflare Worker secrets and variables

- [ ] OWNER-BLOCKED — Verify the Production Worker environment contains every required setting below, without printing values or relying on source/README names as proof.
- [ ] OWNER-BLOCKED — Verify the live Worker deployment is the reviewed source revision and its bindings/routes match the intended Production resources.

**Worker secrets (names only):**
- EMAIL_VERIFICATION_PEPPER
- EMAIL_OUTBOX_ENCRYPTION_KEY
- LICENSE_PRIVATE_KEY_PKCS8_BASE64_V1 (or the documented legacy v1 name)
- LICENSE_PRIVATE_KEY_PKCS8_BASE64_V2 (owner-controlled only after offline key generation and explicit v2 approval; do not create it for this task)
- ADMIN_ENROLLMENT_SETUP_TOKEN
- ADMIN_TOTP_ENCRYPTION_KEY
- ADMIN_RECOVERY_PEPPER
- MIDTRANS_PRODUCTION_SERVER_KEY
- MIDTRANS_PRODUCTION_SIGNATURE_SECRET_KEY
- RESEND_API_KEY

**Worker variables (names only):**
- LICENSE_PUBLIC_KEY_SPKI_BASE64_V1 (or documented legacy v1 name)
- LICENSE_PUBLIC_KEY_SPKI_BASE64_V2 (only after the owner-approved v2 public key is committed to Android and Worker)
- LICENSE_PUBLIC_KEY_SHA256_V2 (non-secret SHA-256 fingerprint of the exact v2 SPKI bytes; required for Worker v2 signing)
- LICENSE_ACTIVE_KEY_VERSION — if absent, source defaults to v1; do not set it to 2 yet
- OWNER_ALERT_EMAIL
- RESEND_FROM_ADDRESS
- MIDTRANS_ENVIRONMENT
- MIDTRANS_PRODUCTION_CLIENT_KEY
- MIDTRANS_MERCHANT_ID
- PRODUCTION_VERSION_CODE
- PRODUCTION_VERSION_NAME
- PRODUCTION_APK_URL
- PRODUCTION_APK_SHA256
- PRODUCTION_RELEASE_NOTES
- WORKER_VERSION

Sandbox-only and optional overlap variables are not a substitute for the Production bindings.

### Midtrans Production

- [x] SOURCE-VERIFIED — Production and sandbox credentials are read from separate names; the Server Key authenticates Snap/GET Status, while the Signature Secret Key verifies webhook signatures.
- [x] SOURCE-VERIFIED — Automated tests cover signature validation, GET Status request construction, provider-side settlement checks, refund/reversal handling and retry states using synthetic sandbox fixtures.
- [ ] OWNER-BLOCKED — Confirm Production MIDTRANS_ENVIRONMENT, Server Key, Signature Secret Key, Client Key and merchant ID are paired with the intended Production merchant account. Check presence/metadata only; never print the values.
- [ ] OWNER-BLOCKED — Confirm the Worker is deployed with those Production bindings and the live route points to the reviewed Worker.
- [ ] OWNER-BLOCKED — No real payment, Snap session or live provider request is performed by this preflight. Payment acceptance still requires a separately approved end-to-end production acceptance.

### D1 Time Travel, encrypted local archive and restore

- [x] SOURCE-VERIFIED — Local Production archive source pins the Production account/database, requires explicit export confirmation, preflights the exact 12-table allowlist, migrations 0001–0005, Child 04 schema, row counts and foreign keys, encrypts data-only export with age, hashes the archive manifest, and removes temporary plaintext.
- [x] SOURCE-VERIFIED — Scheduled/manual Production workflow checks only the pinned D1 database identity, backend version `production`, and current Time Travel bookmark; it does not export, restore, migrate, deploy or write.
- [x] SOURCE-VERIFIED — TEST restore helper accepts an evidence-complete Production-source manifest but its only D1 write destination remains the pinned TEST D1 and its SQL allowlist remains restricted to the 12 approved tables. Passphrase-encrypted local archives can be decrypted interactively.
- [ ] OWNER-BLOCKED — Owner must verify the live Production D1 backend is `production`, a current Time Travel bookmark is available, and the account plan's retention window is understood.
- [ ] OWNER-BLOCKED — Owner must run a local age-encrypted Production export during a low-traffic window and verify the archive/manifest SHA-256, exact 12 table row counts, and plaintext cleanup. No archive is uploaded to GitHub or Cloudflare storage.
- [ ] OWNER-BLOCKED — Obtain explicit approval before copying Production licensing records into TEST. A TEST-only restore from a retained Production archive must then verify manifest SHA-256, schema/migration/FK evidence and all 12 row counts.
- [ ] OWNER-BLOCKED — Obtain explicit approval before copying Production licensing records into TEST. A TEST-only restore from the local Production archive must verify manifest SHA-256, schema/migration/FK evidence and all 12 row counts. Actual restore/RTO evidence remains unverified.

### TEST / Production / QRIS isolation

- [x] SOURCE-VERIFIED — TEST migrations and restore helpers pin the TEST database; Production migration/backup helpers pin the Production database; QRIS database ID is explicitly rejected by guarded scripts.
- [x] SOURCE-VERIFIED — The readiness TEST workflow is manual, requires an exact confirmation string, uses a separate licensing-d1-readiness-test environment and only queries the hard-coded TEST D1 ID with SELECT/PRAGMA statements.
- [ ] OWNER-BLOCKED — Owner must provision a dedicated read-only Cloudflare D1 token in licensing-d1-readiness-test. It must not be the Production token or a token with Production write permission.

### Ed25519 v1/v2 and Android compatibility

- [x] SOURCE-VERIFIED — Worker v1 public SPKI fingerprint matches Android Production v1 SHA-256.
- [x] SOURCE-VERIFIED — Worker has v1/v2 versioned key selection; the default active version remains v1.
- [x] SOURCE-VERIFIED — v2 signing now fails closed unless the Worker has LICENSE_PUBLIC_KEY_SHA256_V2 and the configured v2 SPKI hashes to that exact fingerprint.
- [ ] OWNER-BLOCKED — Android Production v2 public-key slot is currently empty. The owner must generate and custody a real v2 pair offline. Do not create or replace any Production key in this task.
- [ ] OWNER-BLOCKED — Before v2 is eligible, the owner must supply the public SPKI and SHA-256 fingerprint, approve committing only the public material to Android and Worker, provision the private key only as an owner-controlled Worker secret, and validate shared signed vectors with the Android verifier in an isolated acceptance environment.
- [ ] OWNER-BLOCKED — Keep LICENSE_ACTIVE_KEY_VERSION absent or equal to 1 until all v2 steps are reviewed and explicitly authorised.

## 4. Owner-operated GitHub Environment checklist

Create/verify protected GitHub Environment licensing-d1-readiness-test in berkah-pos/Berkahtigaputeri:

**Secret**
- CLOUDFLARE_D1_READONLY_TEST_API_TOKEN — dedicated read-only D1 token for the pinned TEST account/database. The workflow never invokes Wrangler migrations or writes; it rejects SQL that is not a single SELECT/PRAGMA statement.

**Variable**
- CLOUDFLARE_ACCOUNT_ID — must match the pinned TEST account. It is not a secret.

The owner may manually dispatch workflow Licensing Production readiness — pinned TEST preflight on main with confirmation CHECK_TEST_READINESS. It does not touch Production, QRIS, Cloudflare Worker routes, live Worker variables or secrets, payments or email.

## 5. Run locally

From the repository root, the static source checks can run without Cloudflare credentials:

    node --experimental-strip-types worker/scripts/production-readiness-preflight.mjs
    npm run test:worker

The TEST-only live inspection requires the dedicated read-only TEST token and matching account variable:

    node --experimental-strip-types worker/scripts/production-readiness-preflight.mjs --test-d1

The script only sends SELECT/PRAGMA queries to the pinned TEST D1 ID. It never sends SQL values or secret values to logs. It does not run migrations, finalizer, restore, Worker deployment, real payment or email.

## 6. Evidence boundary

A successful TEST preflight establishes only that the pinned TEST resource passed the checks at the time of the run. It does not establish that Production D1, Production admin, Production email delivery, Midtrans Production credentials, Worker secrets, live Worker routes, Time Travel retention, a local Production archive, or Production v2 key setup are ready.

**Final release decision stays PRODUCTION BLOCKED** until every OWNER-BLOCKED item has owner-reviewed evidence and any separately authorised Production acceptance is complete.
