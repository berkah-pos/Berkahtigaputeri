# BERKAH POS — Cloudflare Licensing Worker

This Worker owns only commercial licensing and order metadata. It never receives or stores POS transaction, inventory, product, customer-sale or analytics data from the Android application.

## Implementation status

This repository contains the Child 01/03/04 Worker integration. Child 03's target contract is documented below. Do not consider production payment acceptance ready solely because the Worker compiles: the separate Child 04 requirements for Midtrans GET Status confirmation, webhook retry/reversal handling and the full email/notification acceptance suite must also pass.

No production D1 migration, Worker deployment, secret rotation or private-key generation is performed by ordinary CI.

## Canonical contracts

- API JSON success: `{"ok":true,"data":{...}}`.
- API JSON error: `{"ok":false,"error":{"code":"...","message":"..."}}`.
- `GET /api/config` returns public live config plus `data.server_time_utc` in ISO-8601 UTC.
- `GET /api/version` is canonical. `GET /version.json` is an exact response alias, not another API route.
- Date-only license values use UTC `YYYY-MM-DD`; `aktif_sampai = exp - 1 day`.
- `.btplic` is `payloadBase64Url.signatureBase64Url`, both unpadded base64url. The payload is exact seven-field canonical JSON ordered `v,email,hwid,plan,modules,exp,issued`. Plan is `TRIAL|MONTHLY|ANNUAL`; this release uses exactly `["COMPLETE"]`.
- Production signing supports Ed25519 v1/v2. Active version defaults to v1 until the owner stages and verifies a real v2 key pair. Test-vector keys are never production keys.
- Email normalization trims only ASCII SPACE/TAB/CR/LF, applies Unicode NFC, lowercases locale-independently and preserves plus tags.
- HWID v2 canonical input is `BPT-HWID-V2|android_id|MODEL|MANUFACTURER`, using the same normalization and SHA-256 rules as Android.

## API routes — 25

| # | Method | Route | Access |
|---:|---|---|---|
| 1 | GET | `/api/config` | Public |
| 2 | GET | `/api/health` | Public, limited status |
| 3 | POST | `/api/order` | Public + `Idempotency-Key` |
| 4 | POST | `/api/midtrans-webhook` | Midtrans signature |
| 5 | POST | `/api/license/trial-request` | Public |
| 6 | GET | `/api/license/verify?token=...` | Read-only HTML confirmation |
| 7 | POST | `/api/license/verify/confirm` | One-use token in JSON body |
| 8 | POST | `/api/license/verification/resend` | Public, non-enumerating |
| 9 | POST | `/api/license/check` | Public JSON; read-only |
| 10 | POST | `/api/license/resend` | Public, non-enumerating |
| 11 | POST | `/api/order/status` | Receipt token in `X-Receipt-Token` only |
| 12 | GET | `/api/version` | Public |
| 13 | POST | `/api/admin/enroll/start` | One-use setup secret |
| 14 | POST | `/api/admin/enroll/confirm` | Setup secret + password + TOTP |
| 15 | POST | `/api/admin/login` | Password + TOTP |
| 16 | POST | `/api/admin/logout` | Session + CSRF |
| 17 | GET | `/api/admin/licenses` | Admin session |
| 18 | POST | `/api/admin/resend` | Session + CSRF |
| 19 | POST | `/api/admin/hwid-reset` | Session + CSRF + TOTP reauth |
| 20 | POST | `/api/admin/clock-recovery` | Session + CSRF + TOTP reauth |
| 21 | POST | `/api/license/clock-recovery/redeem` | One-use recovery token |
| 22 | GET | `/api/admin/audit` | Admin session |
| 23 | GET | `/api/admin/monitoring` | Admin session |
| 24 | GET | `/api/admin/config` | Admin session |
| 25 | PUT | `/api/admin/config` | Session + CSRF; TOTP reauth for sensitive values |

`GET /version.json` rewrites to the same version handler. It is not route 26.

The verification GET does not consume a token or issue a license. The browser's explicit confirmation action sends `POST /api/license/verify/confirm` with `{"token":"..."}`. `POST /api/license/check` never creates a trial. `POST /api/order/status` accepts exactly `{"order_id":"..."}`; receipt tokens in query strings or JSON are rejected. Known routes with a wrong method return 405; unknown routes return 404.

## D1 schema — exactly 12 application tables

1. `customers`
2. `orders`
3. `licenses`
4. `verification_tokens`
5. `reminders_log`
6. `audit_log`
7. `licence_config`
8. `admin_auth`
9. `webhook_events`
10. `admin_sessions`
11. `email_outbox`
12. `clock_recovery_tokens`

Migrations are ordered and immutable once applied:

- `0001_initial.sql`: original commercial licensing tables.
- `0002_email_outbox_delivery_metadata.sql`: encrypted outbox metadata and delivery state.
- `0003_midtrans_checkout.sql`: order idempotency, Snap state, provider metadata and a transitional receipt-token table.
- `0004_child3_config_admin.sql`: config/admin/monitoring/recovery tables, receipt-token hash migration into `orders`, rate-table migration, and retention of `hwid_claims` until the guarded finalizer runs.
- `0005_child04_payload_hash_refund_timestamp.sql`: dedicated `orders.order_payload_hash` and provider-confirmed `orders.refund_at`; adds no application table.

The migration scripts apply through 0005, then run `worker/scripts/finalize-child3-legacy-hwid-claims.mjs`: legacy `hwid_claims` rows are SHA-256 hashed outside SQLite into `audit_log.subject_hwid_hash` with permanent `TRIAL_ISSUED` / `HWID_RESET` actions, then the legacy table is dropped. This step is idempotent and resumable; deterministic audit IDs plus `INSERT OR IGNORE` prevent duplicate history after interruption. Never bypass the guarded TEST/Production migration scripts with a direct Wrangler migration command on an existing licensing database.

The old `orders.amount_rupiah` column retains its historical CHECK-constrained compatibility placeholder and is not a commercial input. `orders.price_snapshot` is the authoritative price for newly created orders, Snap requests, webhook amount comparison, receipt display, license email and accounting CSV. `orders.term_days_snapshot` is authoritative for license duration/extension. `orders.order_payload_hash` stores SHA-256 of the canonical normalized `{email, hwid, term}` order request; same key with a changed payload is rejected. `orders.refund_at` is populated only from a provider-supplied refund timestamp.

## Live config and snapshots

The singleton `licence_config` row is seeded with:

| Key | Default | Range |
|---|---:|---:|
| `trial_days` | 7 | 1–30 |
| `monthly_days` | 30 | 7–90 |
| `annual_days` | 365 | 300–400 |
| `grace_days` | 3 | 0–14 |
| `reminder_paid_days` | [7,3,1,0] | unique integers 0–400 |
| `reminder_trial_days` | [3,1,0] | unique integers 0–400 |
| `price_monthly` | Rp99.900 | Rp1–100.000.000 |
| `price_annual` | Rp999.000 | Rp1–100.000.000 |
| `hwid_reset_cooldown_days` | 30 | 1–365 |
| `verification_expiry_minutes` | 30 | 5–1440 |
| `trial_enabled` | true | boolean |

The Worker validates the D1 row server-side and caches a valid result for 60 seconds. Daily reminder generation runs at `01:00 UTC` (`08:00 WIB`) using the live `reminder_paid_days` and `reminder_trial_days` arrays; `reminders_log` and unique outbox idempotency keys make reruns safe. A missing/corrupt row returns safe defaults with `valid=false`; public config can remain observable, but trial/order creation and admin mutation fail closed until configuration is repaired. Unknown or out-of-range updates are rejected without changing the previous values.

Snapshots:
- Order creation: price, term days, grace days, refund window and config snapshot.
- Trial confirmation: trial duration from the current config; verification token duration remains the snapshot recorded when that token was issued.
- Existing orders/licenses do not change when live config changes.
- Live config: grace label/reminders, whether new trials are enabled, HWID reset cooldown and expiry duration for newly issued verification tokens.

## Admin security

- Monthly accounting export: `GET /api/admin/licenses?format=csv&month=YYYY-MM`. It uses UTC month boundaries, includes gross snapshot, Midtrans fee/net, payment method, transaction/settlement/refund details, and masks customer email. It reuses the authenticated licenses route; it does not add a 26th API route.
- First enrollment is open only while no ACTIVE admin exists and the Worker setup secret is valid. The setup secret cannot re-enroll an existing admin.
- Password is stored as PBKDF2-SHA256 hash. TOTP is RFC 6238, six digits, 30-second step; the secret is encrypted with AES-GCM.
- Recovery codes are displayed once and stored as hashes.
- Five failed login attempts per 15-minute IP window cause a 15-minute lockout; failure and threshold events are audited.
- Admin sessions are stored server-side as token hashes, expire after eight hours, are revocable at logout, and use Secure/HttpOnly/SameSite cookies.
- All admin POST/PUT requests require the session and CSRF header. Config price/duration/trial-enable changes, HWID resets and clock-recovery issuance require TOTP reauthentication.
- Owner alerts are queued in `audit_log`; delivery uses Resend and idempotency keys. Missing alert configuration fails closed for sensitive operations that require an owner alert.
- Monitoring exposes counts and recent operational events only; no secrets, full email, HWID or license private material is returned.

## Clock recovery

`POST /api/admin/clock-recovery` validates the account email/HWID, requires a reason and TOTP reauthentication, issues a random 24-hour token, stores only token/email/HWID hashes and queues an owner alert. `POST /api/license/clock-recovery/redeem` validates token, normalized email and HWID, atomically marks the token used before returning `server_time_utc` and `server_date`. A second redemption is rejected.

## Midtrans boundary — Child 04 acceptance still required

Credential separation is mandatory:
- `MIDTRANS_SERVER_KEY`: Snap and Core API/GET Status API authentication only.
- `MIDTRANS_SIGNATURE_SECRET_KEY`: notification `signature_key` verification only.
- `MIDTRANS_SIGNATURE_SECRET_KEY_PREVIOUS`: only during an owner-confirmed overlap window.
- Never substitute the Server Key for the Signature Secret Key.

The implementation verifies the notification signature with the separate Signature Secret Key, confirms paid status through GET Status before issuance, uses provider-side UTC timestamps and immutable order snapshots, deduplicates webhook/outbox events, and handles refunds/chargebacks/manual review. Production payments remain NO-GO until the additive migration 0005 is accepted on isolated TEST D1, the TEST Worker runtime/acceptance workflow passes, and Child 07 completes its release matrix.

## TEST backup and restore checkpoint

The TEST database uses a separate short-lived encrypted checkpoint; it is not the Production Time Travel check or the owner's local Production archive:

- `.github/workflows/licensing-d1-test-backup.yml` is manually dispatched with `EXPORT_TEST_BACKUP` and pins `berkah-pos-licensing-test` / `c482177c-fcbf-4082-abcc-f8e868a4347b`.
- It uses the existing `licensing-d1-test-migration` GitHub environment and requires the owner-provided public `AGE_BACKUP_RECIPIENT` environment variable.
- It verifies the 12-table application schema, migration history 0001–0005, and foreign keys before export.
- It exports exactly the 12 TEST application tables, encrypts the SQL with age, removes plaintext, and uploads only the encrypted archive and a manifest containing database identity, table row counts and encrypted SHA-256.
- The temporary GitHub artifact expires after 7 days. It is solely for the TEST restore acceptance checkpoint; it is not the durable Production backup.
- The age private identity must remain with the owner and must never be uploaded to GitHub. Use that local identity to decrypt the downloaded artifact.
- `worker/scripts/restore-test-d1.sh` uses the pinned Cloudflare D1 REST API helper `worker/scripts/d1-rest-test.mjs`, not Wrangler/workerd, so the restore can run from Android/Termux. The helper is hard-coded to the TEST account and database UUID and allows only INSERT/DELETE statements for the 12 approved TEST tables.
- The restore requires `BACKUP_MANIFEST` and verifies TEST database identity, encrypted SHA-256, schema and migration history before replacing data; it then verifies all 12 row counts and foreign-key integrity. It never targets Production or QRIS.
- The Termux restore does not run local Worker runtime smoke tests because `workerd` does not support Android ARM64. TEST `/api/health` and `/api/config` runtime verification must be performed separately on a supported Linux runner without deploying a Worker.

The existing `.github/workflows/licensing-d1-backup.yml` is a separate Production backup workflow. Never use it for this TEST checkpoint.

## Backup, restore and monitoring

- Cloudflare D1 Time Travel is the automatic point-in-time recovery layer. It is always on and has no separate Time Travel history/restore fee. Retention is 7 days on Workers Free and 30 days on Workers Paid; confirm the actual account plan. The Production database must report backend version `production`, not `alpha`.
- `.github/workflows/licensing-d1-backup.yml` is now a daily/manual **read-only Time Travel check** on `main`. It verifies the pinned Production database identity and retrieves a current bookmark. It does not export, restore, migrate, deploy, or write to D1.
- The workflow's protected GitHub Environment `licensing-d1-backup` needs only `CLOUDFLARE_D1_READONLY_PRODUCTION_API_TOKEN` with Account D1 Read permission. No R2 credentials or GitHub artifacts are used.
- The independent archive is created manually on an owner-controlled device by `worker/scripts/local-production-d1-backup.mjs --confirm-production-export`. It uses the Cloudflare D1 REST API directly (no Wrangler/workerd), verifies the exact 12-table schema, migrations 0001–0005, Child 04 order hash/refund schema, table counts and foreign keys, requests data-only export for the 12-table allowlist, encrypts with age, hashes the archive, and stores the encrypted archive plus manifest outside the repository.
- The local export token requires Account D1 Write (shown as D1: Edit in the dashboard) and remains on the owner's device only. The default age mode prompts for an interactive passphrase; an optional public `AGE_BACKUP_RECIPIENT` can be used instead. Keep the passphrase or age private identity separate from the archive. Never upload Production archives, passphrases or private identities to Git, GitHub issues/PRs, workflow artifacts or chat.
- The D1 export endpoint can temporarily block other D1 requests while an export is running. Perform the manual export during a low-traffic window and allow the script to poll the export until completion.
- `worker/scripts/restore-test-d1.sh` remains the only approved restore helper for a retained Production-source archive. Its only remote write target is the pinned TEST D1; `worker/scripts/d1-rest-test.mjs` enforces the TEST account/database UUID and the 12-table INSERT/DELETE allowlist. It requires `CONFIRM_TEST_D1_OVERWRITE=YES` and verifies the source checksum, TEST schema, migration history, foreign keys and all 12 restored row counts.
- A Production-to-TEST restore copies licensing customer data into TEST and therefore requires explicit owner approval. Do not run it as part of ordinary CI. The helper supports either the locally prompted age passphrase or an owner-held age identity.
- No backup or restore helper deploys a Worker. Monitoring should alert on a missed Time Travel check, repeated webhook failure, elevated email failure and missing local archive evidence.
- Owner configuration and acceptance checklist: `docs/licensing-d1-backup-restore.md`. Production remains BLOCKED until a real encrypted local Production archive has been created, integrity verified, and a separately approved TEST-only restore from that archive has passed.

## Environment bindings (names only; never commit values)

The Production Time Travel check uses only the GitHub Environment secret CLOUDFLARE_D1_READONLY_PRODUCTION_API_TOKEN. The separate D1 Edit token for a manually requested local archive stays on the owner's device and is not stored in GitHub. No R2 or Worker deployment settings are required. See docs/licensing-d1-backup-restore.md.

### Worker secrets
- `EMAIL_VERIFICATION_PEPPER`
- `EMAIL_OUTBOX_ENCRYPTION_KEY`
- `LICENSE_PRIVATE_KEY_PKCS8_BASE64` (legacy v1 name) or `LICENSE_PRIVATE_KEY_PKCS8_BASE64_V1`
- `LICENSE_PRIVATE_KEY_PKCS8_BASE64_V2` (only after owner-managed v2 rotation)
- `ADMIN_ENROLLMENT_SETUP_TOKEN`
- `ADMIN_TOTP_ENCRYPTION_KEY`
- `ADMIN_RECOVERY_PEPPER`
- `MIDTRANS_SANDBOX_SERVER_KEY`
- `MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY`
- `MIDTRANS_PRODUCTION_SERVER_KEY`
- `MIDTRANS_PRODUCTION_SIGNATURE_SECRET_KEY`
- `MIDTRANS_SIGNATURE_SECRET_KEY_PREVIOUS` (optional overlap only)
- `RESEND_API_KEY`

### Worker vars (non-secret)
- `LICENSE_ACTIVE_KEY_VERSION` (defaults to v1)
- `LICENSE_PUBLIC_KEY_SPKI_BASE64` (legacy v1 name) or `LICENSE_PUBLIC_KEY_SPKI_BASE64_V1`
- `LICENSE_PUBLIC_KEY_SPKI_BASE64_V2` (only owner-authorized real Production key)
- `LICENSE_PUBLIC_KEY_SHA256_V2` (non-secret SHA-256 of the exact Production v2 SPKI bytes; mandatory for v2 signing)
- `MIDTRANS_ENVIRONMENT`
- `MIDTRANS_SANDBOX_CLIENT_KEY`
- `MIDTRANS_PRODUCTION_CLIENT_KEY`
- `MIDTRANS_MERCHANT_ID`
- `RESEND_FROM_ADDRESS`
- `OWNER_ALERT_EMAIL`
- `PRODUCTION_VERSION_CODE`
- `PRODUCTION_VERSION_NAME`
- `PRODUCTION_APK_URL`
- `PRODUCTION_APK_SHA256`
- `PRODUCTION_RELEASE_NOTES`
- `WORKER_VERSION`

D1 binding:
- `DB` → the environment-specific licensing D1 database.

Never put private keys, verification peppers, TOTP encryption keys, recovery peppers, Midtrans secrets, Resend API keys or setup tokens into `wrangler.toml`, source code, fixtures, logs, D1 plaintext or chat.

## Safe local checks

From repository root:

```bash
npm ci
npm run test:worker
npm run check:site
npm run build
```

The PR workflow runs the same website/Worker checks. Shared `test-vectors.json` is TEST-only. One failed vector means NO-GO.

The guarded D1 scripts require explicit environment confirmation and fixed database IDs. They are operational tools, not part of PR CI. Never pass Production confirmation for test or local validation.

## Production readiness and key gates

See [docs/PRODUCTION_READINESS.md](../docs/PRODUCTION_READINESS.md) for the source-vs-owner evidence matrix, the pinned TEST-only readiness preflight and the manual Production acceptance checklist. Production remains BLOCKED until all OWNER-BLOCKED evidence is approved.

## Production NO-GO conditions

- Child 04's complete Midtrans status/refund/retry suite has not passed.
- Production config row, admin TOTP enrollment, alert delivery, Time Travel backend/bookmark, local encrypted archive and TEST-only restore have not been verified.
- Owner-managed Production signing-key v2 has not been supplied, verified against Android's matching public key and staged.
- D1 migration, encrypted backup/restore and Worker routes have not been accepted in isolated TEST/staging.
- Any secret is missing, any D1 schema differs from exactly 12 tables, any shared vector fails, or an admin security/alert/backup check fails.
