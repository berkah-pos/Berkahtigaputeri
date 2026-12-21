# CHILD 07 — Acceptance and Release Report

**Decision: BLOCKED — NO GO LIVE**

Reviewed: 21 December 2026 (UTC)  
Contract: uploaded `CHILD-07-ACCEPTANCE-DAN-RILIS.md`, final P0 — 34 scenarios.  
Evidence package: `MANIFEST.json`, `test-vectors.json`, approved `harga-section-pelanggan.html`, internal planning PDF.

## 1. Executive decision

Child 07 documentation and the release-gate validator are implemented. The code-level test suites for Android, Worker, website, payments, admin and reminders have successful CI evidence. That is not equivalent to the required staging and physical-device acceptance.

**Current release decision remains BLOCKED**, not GO LIVE and not a claim of 34 PASS. No failed scenario is being hidden; scenarios without the required integration/device evidence are marked BLOCKED. No Production deployment, Production D1 operation, signing operation, real Midtrans request or real customer email was performed during this audit.

## 2. Verified source and CI snapshot

| Area | Verified source | Latest evidence | What it proves |
|---|---|---|---|
| Android | `berkah-pos/btp` main `186d6d85327beedf94aa74fd7c073e598ab2f00a`, tree `2f858e7a010b106dcc619a21cd2e974826ff5145` | [Android CI #1171](https://github.com/berkah-pos/btp/actions/runs/50610310525) SUCCESS | Unit tests, lint, strict dependency gates and unsigned release AAB checks; signed release job skipped. |
| Child 04 | PR #84, head `caedb8c360954aa92c51af8fc2d572d290585ab9` | [PR validation #50710680041](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/50710680041) SUCCESS | Worker/unit contract tests; no live payment/provider acceptance. |
| Child 04 TEST D1 | isolated TEST D1 | [TEST migration/runtime #50712611380](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/50712611380) SUCCESS | Migration 0005 and schema checks passed; local workerd only called GET health/config from TEST snapshot. |
| Child 05 | PR #85, head `4b08b8c5323c6f06907eaaf5bd58f7c87d3f120a` | [Website CI #50724608616](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/50724608616), [PR validation #50724608609](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/50724608609) SUCCESS | 12 pages/4 assets; site acceptance 20/20; Worker tests 70/70; Cloudflare Pages preview SUCCESS. PR is still unmerged. |
| Child 06 | PR #86, head `e47dcc7603d0ec87e4738d8b3df34a95f82d959d` | [Child 06 validation #50724614957](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/50724614957) SUCCESS | 10 pages/3 assets; site acceptance 3/3; Worker tests 109/109; private admin/local QR checks passed. Cloudflare Pages preview still in progress at last check. PR is still unmerged. |

| Child 07 | PR #87, head `888439b8d8ad2676905a345d1c1eb8ec58d9d05c` | [Child 07 validation #50724623716](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/50724623716) SUCCESS | 10 pages/3 assets; site acceptance 3/3; Worker tests 109/109; 34-scenario fail-closed validator passed. Cloudflare Pages preview still in progress at last check. PR is still draft/unmerged. |

## 3. Required 34-scenario acceptance matrix

**Status column is the acceptance result**, not just the code-test result. `Code evidence` separately records unit/CI coverage. A PASS in code evidence does not remove the requirement for physical-device or staging acceptance.

| # | Scenario | Applicability | Code evidence | Acceptance | Sanitized evidence | Outstanding blocker |
|---:|---|---|---|---|---|---|
| 1 | HWID v2 matches shared vectors on five real phones without Build.SERIAL | Android: D1–D5 | PASS | BLOCKED | Android main HwidProviderTest covers all three shared HWID v2 vectors.; Android CI #1171 passed on main commit 186d6d8. | No sanitized per-device records for five physical Android 10–14 phones. |
| 2 | Install Production Signed APK from /version.json and verify SHA-256 | Android D1–D5 + Production website | NOT_RUN | BLOCKED | Android CI #1171 uploaded an unsigned release AAB candidate; Signed release AAB job was skipped. | No Production Signed APK artifact, signer fingerprint verification, live manifest fetch, or five-device installation evidence. |
| 3 | /api/version and /version.json have byte-identical response and headers | Staging Worker + website | PASS | BLOCKED | Worker index.test.mjs includes byte-identical version alias test, including body and cache/content-type parity. | No deployed Staging Worker endpoint comparison or Production endpoint verification. |
| 4 | Trial remains inactive before confirmation; confirmed trial uses trial_days snapshot | Staging Worker/email + Android | PARTIAL | BLOCKED | Worker verification GET is read-only; trial confirmation and issuance logic are implemented and unit-tested. | No staged email delivery, link-prefetch test, confirmation request, or resulting Android activation evidence. |
| 5 | POST /api/license/check is read-only and does not expose email/HWID in URL | Staging Worker | PASS | BLOCKED | Worker index.test.mjs tests POST check as read-only and rejects the GET method. | No Staging Worker request/response capture or integrated Android network trace. |
| 6 | Trial-to-paid conversion uses term_days_snapshot before/on/after exp | Staging Worker + Android | PARTIAL | BLOCKED | Worker payment tests cover immutable price/duration snapshots; Android date and entitlement tests cover expiry boundaries. | No three staged conversion orders at the before/at/after expiry boundaries. |
| 7 | EXPIRED_GRACE and EXPIRED lock all write operations from exp while read-only data remains accessible | Android: D1–D5 | PASS | BLOCKED | LicenseManagerTest covers exclusive expiry/grace and denied writes; LicenseFeatureGateTest covers write restrictions. | No five-device UI/functional test for all read-only routes, backup and export. |
| 8 | Default-deny write gate permits only TRIAL_ACTIVE and ACTIVE | Android: D1–D5 | PASS | BLOCKED | LicenseFeatureGateTest covers only ACTIVE/TRIAL_ACTIVE as write-enabled and rejects other license states. | No five-device acceptance evidence for all named statuses and cashier/product/stock entry points. |
| 9 | License import accepts valid signed license and rejects tampering, wrong HWID, invalid format, unknown key version | Android: D1–D5 | PASS | BLOCKED | LicenseManagerTest, LicenseFileParserTest, HwidProviderTest and WorkerEd25519VectorTest cover parser, signature, HWID and shared vectors. | No five-device import/replace UX test using staging-issued licenses. |
| 10 | Valid expired license without current license is archived as EXPIRED | Android: D1–D5 | PASS | BLOCKED | LicenseManagerTest.validExpiredLicenseWithoutCurrentIsArchivedAndNeverBecomesCurrent. | No five-device archive visibility and persistence verification. |
| 11 | Expired import while a current license is active does not downgrade the current license | Android: D1–D5 | PASS | BLOCKED | LicenseManagerTest.validExpiredImportDoesNotReplaceCurrentActiveLicense. | No five-device current-license and archive inspection. |
| 12 | Valid active import replaces current license atomically; invalid import changes neither current nor archive | Android: D1–D5 | PASS | BLOCKED | LicenseManagerTest covers valid renewal replacement, archived prior license, and unchanged persistence after invalid signature. | No physical-device confirmation dialog, process-death, and persistence acceptance test. |
| 13 | MONTHLY and ANNUAL checkout use configured price and duration snapshots | Staging Worker/Midtrans | PASS | BLOCKED | Child 04 child-4-payments.test.mjs verifies server-derived price and term snapshots and rejects missing snapshots. | No sandbox checkout/session with resulting D1 order snapshot was executed in staging. |
| 14 | Duplicate, capture→settlement, retry and webhook-before-order races never issue duplicate orders/licenses | Staging Worker/Midtrans | PASS | BLOCKED | Child 04 webhook-queue tests cover duplicates, event retry, authoritative settlement, late order appearance and no double issuance. | No real Midtrans Sandbox delivery/retry/race run against a deployed Staging Worker. |
| 15 | Midtrans signature uses separate Signature Secret; previous key only during overlap; Server Key authenticates API calls | Staging Worker/Midtrans | PASS | BLOCKED | Child 04 child-4-midtrans.test.mjs checks Server/Signature/Client key separation, SHA-512 signature and previous-key overlap. | No staged secret provisioning or rotation-overlap exercise with Midtrans Sandbox. |
| 16 | Successful webhook validates status, fraud, amount, merchant, currency, payment type, transaction ID and GET Status | Staging Worker/Midtrans | PASS | BLOCKED | Child 04 Midtrans and webhook-queue tests cover signature, GET Status authority, amount/status/fraud checks and provider timestamps. | No end-to-end staged notification and GET Status capture from Midtrans Sandbox. |
| 17 | Pending/expire/cancel/deny/authorize and non-accepted fraud statuses never issue a license | Staging Worker/Midtrans | PASS | BLOCKED | Child 04 webhook-queue tests include pending, authorize, expire, cancel, deny and non-accepted fraud cases. | No staged payment lifecycle execution. |
| 18 | Refund/chargeback are terminal; partial refund/chargeback or reversal moves to manual review with alert | Staging Worker/Midtrans | PASS | BLOCKED | Child 04 webhook-queue tests cover terminal full refund/chargeback, partial refund, late settlement and owner alert queue. | No sandbox or staged accounting reconciliation for these payment transitions. |
| 19 | Trial/paid reminders follow live config, exactly-once; trial reminders stop on conversion; H+0 locks writes | Staging Worker/cron/email | PASS | BLOCKED | Child 06 reminders.test.mjs and resend tests cover configured schedules, UTC dedupe, trial conversion and H+0 copy. | No deployed staging cron run or real sandbox email receipt/headers. |
| 20 | Daily encrypted D1 backup including config/audit/admin/webhook data restores to staging | Staging D1/R2 | PARTIAL | BLOCKED | Backup and TEST restore helpers, 12-table allowlist, migration checks and encryption workflow are present; Child 04 TEST migration #50712611380 passed. | No executed daily Production backup and no restore drill of a complete encrypted backup into a clean staging D1. |
| 21 | Midtrans vs D1 vs bank reconciliation and accounting CSV match gross/fee/net/refund/payment metadata | Staging Worker/Midtrans + bank statement | PARTIAL | BLOCKED | Child 04 accounting CSV unit test covers order snapshots, fees, net, settlement and refund timestamps. | No sandbox transactions, bank/merchant statement sample, or three-way reconciliation sign-off. |
| 22 | /harga follows GET /api/config; /beli without HWID shows install instructions and cannot order | Website preview + Staging Worker + Android | PASS | BLOCKED | Child 05 latest CI #50722641631 and PR validation #50722641768 pass; tests cover D1 pricing config, fallback estimate, HWID blocking and checkout retry. | PR #85 is not merged; no combined staging Worker checkout or Production URL/manifest check. |
| 23 | Admin config changes trial/price/reminder/grace; prior order/license snapshots remain unchanged | Staging Worker/admin | PASS | BLOCKED | Child 06 config/admin tests cover validation ranges, sensitive TOTP, old/new audit snapshots and live-vs-snapshot classifications. | No owner-operated staging change followed by verification of old and new order/license records. |
| 24 | Invalid config is rejected; admin TOTP, lockout, CSRF, audit and owner alert are enforced | Staging Worker/admin | PASS | BLOCKED | Child 06 tests cover first-enrolment closure, password+TOTP, 5/15-minute lockout, CSRF logout, sensitive config TOTP, audit and alert. | No actual owner TOTP enrolment or complete staging admin-session acceptance run. |
| 25 | Anti-clock rollback, elapsedRealtime, five-day server skew, recovery and offline reboot limits behave as specified | Android: D1–D5 | PARTIAL | BLOCKED | EncryptedClockStore uses elapsedRealtime, boot count, encrypted high-water state and cumulative rollback debt; AndroidKeystoreEncryptedClockStoreTest source covers two-hour reboot rollback, repeated small rollback, high-water and 15-minute persistence cadence. | These Android instrumentation tests were not run by Android CI #1171; no five-device reboot/clear-data/offline test logs. Cross-reboot offline tamper resistance is not absolute and must remain disclosed. |
| 26 | Ed25519 v1/v2 rotation in staging, shared vectors pass, test keys excluded from Production, monitoring/isolation proven | Android + Staging Worker/D1 | PARTIAL | BLOCKED | Android and Worker shared Ed25519/vector tests exist; Child 06 monitoring/admin Worker CI passed 109 tests. | No staged active-key rotation, deployed staging monitoring check, production-artifact fixture scan or environment-isolation drill. |
| 27 | Prefetch/scanning verification link never issues trial; only explicit POST confirmation issues one | Staging Worker/email + Android | PASS | BLOCKED | Worker index.test.mjs tests GET /api/license/verify as read-only and non-consuming. | No staged email prefetch/click and explicit confirm sequence with exactly-one trial row. |
| 28 | Invalid, expired and already-used verification tokens map to TOKEN_INVALID 401, TOKEN_EXPIRED 410, TOKEN_ALREADY_USED 409 | Staging Worker | PARTIAL | BLOCKED | Worker contract and token-handling implementation define the required error mapping. | No dedicated complete staging evidence for all three token states and no production-like email token lifecycle test. |
| 29 | Verification resend and license resend are separate, non-enumerating and rate-limited | Staging Worker/email | PARTIAL | BLOCKED | Child 06 dedicated admin license-resend test checks encrypted outbox, deduplication, masked audit and mock owner alert; Worker resend templates are unit-tested. | No paired endpoint-level enumeration/rate-limit test and no staging email-provider delivery evidence for both resend paths. |
| 30 | Second admin enrolment is closed; logout revokes server session; monitoring rejects no-session access | Staging Worker/admin | PASS | BLOCKED | Child 06 admin tests cover first-enrolment closure, server-side logout, CSRF, revoked session and protected monitoring. | No actual staging admin session run with the owner account. |
| 31 | Clear data/restore and reboot clock rollback retain anchor/HWM; repeat small rollback latches; offline checks respect 15-minute write limit | Android: D1–D5 | PARTIAL | BLOCKED | AndroidKeystoreEncryptedClockStoreTest source includes fresh-install, two-hour reboot rollback, cumulative small rollback and 15-minute persistence tests. | Instrumentation suite is not recorded as executed; no device evidence after clear-data, restore and reboot sequence. |
| 32 | High-water mark ahead of server is recoverable only by owner one-time online token | Android + Staging Worker/admin | PASS | BLOCKED | Child 06 Worker test covers email/HWID-bound hashed single-use recovery token; Android clock-store instrumentation test covers owner-authorized recovery. | No integrated staging token issuance→redeem→Android sync proof. |
| 33 | HWID reset does not extend exp and cannot grant a second trial | Staging Worker/admin + Android | PASS | BLOCKED | Child 06 admin tests cover active-through preservation, reset cooldown, trial-used target rejection, audit and alert. | No staging owner-operated reset and post-reset license/trial verification. |
| 34 | Order idempotency, settlement-based renewal, outbox retry/no duplicate, exactly 25 routes | Staging Worker/Midtrans/email | PASS | BLOCKED | Child 04 Worker tests cover idempotency, settlement snapshots, outbox UNKNOWN/retry and dedupe; route inventory test asserts exactly 25 method/path routes. | No end-to-end staged paid order/renewal/retry and no final deployed Worker route inventory check. |

## 4. Five-device evidence register

| Device slot | Status | Android version | Model | RAM | Evidence |
|---|---|---|---|---|---|
| D1 | BLOCKED | NOT_RECORDED | NOT_RECORDED | NOT_RECORDED | No device run evidence supplied. |
| D2 | BLOCKED | NOT_RECORDED | NOT_RECORDED | NOT_RECORDED | No device run evidence supplied. |
| D3 | BLOCKED | NOT_RECORDED | NOT_RECORDED | NOT_RECORDED | No device run evidence supplied. |
| D4 | BLOCKED | NOT_RECORDED | NOT_RECORDED | NOT_RECORDED | No device run evidence supplied. |
| D5 | BLOCKED | NOT_RECORDED | NOT_RECORDED | NOT_RECORDED | No device run evidence supplied. |

No physical-device execution is claimed. Required coverage is Android 10–14, with at least one 3–4 GB RAM device. Device identifiers must be masked; do not include IMEI, serial numbers, customer information or unmasked HWID.

## 5. Production prerequisites

| Prerequisite | Status | Current evidence | Required closure |
|---|---|---|---|
| Production APK signing identity is secure and verifiable | BLOCKED | Android Gradle/QA workflow expects ANDROID_UPLOAD_* secrets and ANDROID_UPLOAD_CERT_SHA256 in android-release; values cannot be inspected here. Android CI #1171 skipped the signed release job. | Owner verifies keystore custody/backup, confirms certificate fingerprint, and produces Production Signed APK plus QA Preview using the same approved signing identity. |
| Owner TOTP enrolment and recovery codes stored offline | BLOCKED | Automated tests cover enrolment/login; no owner enrolment evidence or Production admin_auth state was provided. | Complete first-admin enrolment in the intended protected environment and retain recovery codes offline. |
| Production SPF, DKIM and DMARC verified | BLOCKED | Public DNS/website lookup route was not accessible during this audit; no authenticated production test-message headers were provided. | Verify SPF, the exact Resend DKIM selector, DMARC policy/alignment, and one delivered production test message Authentication-Results. |
| Midtrans Production merchant approval and credentials | BLOCKED | Code tests cover Sandbox/Production key separation; no provider approval or Production merchant activation evidence is available. | Owner obtains provider approval and provisions Production keys as protected secrets only after Child 04 staging acceptance. |
| Five real Android 10–14 devices including one 3–4 GB RAM device | BLOCKED | No sanitized D1–D5 device logs or test matrix was uploaded. Android CI is not a substitute for physical testing. | Execute applicable Android scenarios on five distinct physical phones and attach masked model/Android/RAM/test evidence. |
| Separate staging Worker, D1, Midtrans Sandbox and email sandbox | BLOCKED | TEST D1 migration 0005 passed in run #50712611380, but its Worker runtime was local Linux workerd using a TEST config snapshot and only GET /api/health and GET /api/config. No deployed staging Worker/payment/email environment was demonstrated. | Provision and verify a dedicated staging Worker, staging D1, Midtrans Sandbox, email sandbox and separate secrets; run the 34 backend scenarios there. |
| Android and Worker tracked Production V1 public-key source parity | PASS | Android PRODUCTION_PUBLIC_KEY_V1_SPKI_BASE64 and Worker LICENSE_PUBLIC_KEY_SPKI_BASE64 are byte-identical; SHA-256 fingerprint 1faa9a01f45de48972aefe62a58a772cbc7e9517101858a09b43a7bcbacbf51f is also pinned in Worker crypto.ts. Android V2 key entry remains empty. | Verify final signed APK is built from this source; complete v1→v2 rotation only in isolated staging. |
| Daily encrypted Production D1 backup and staging restore drill | BLOCKED | The main-only daily R2 backup workflow is defined, but it is not merged/executed from main; no Production backup or restore-to-staging evidence exists. | After controlled merge and approval, prove daily encrypted backup, object-lock retention and restore into a clean staging D1; confirm all 12 tables/row counts/foreign keys. |

## 6. Environment isolation

- TEST D1 migration 0005 is applied and verified. Its acceptance workflow ran the Worker locally against a temporary TEST config snapshot and called only `GET /api/health` and `GET /api/config`. It did not deploy a Staging Worker or call Midtrans/Resend.
- Production D1, QRIS D1, Production Worker routes and Production secrets were not accessed or modified.
- Child 04, Child 05 and Child 06 PRs are still open and unmerged. Child 05 targets `main`; Child 06 targets Child 04. Child 07 depends on the Child 06 branch.
- Unit tests use mocks/fixtures. They do not prove Staging Worker, D1 restore, Midtrans Sandbox settlement, email deliverability or bank reconciliation.

## 7. Anti-clock disclosure

The Android source contains an encrypted high-water record, same-boot `elapsedRealtime` comparison, boot-count tracking and cumulative reboot rollback debt. Instrumentation-test source covers a two-hour reboot rollback, repeated small rollback, high-water conflict and 15-minute persistence cadence. The merged Android manifest declares `android.permission.INTERNET` for the dedicated HTTPS licensing client: `GET /api/config` reads public configuration/server time; only the explicit one-time owner recovery call `POST /api/license/clock-recovery/redeem` sends the recovery token, email and device HWID. Those calls do not include POS transactions, products, stock, sales reports, analytics or backups.

The latest Android CI #1171 did **not** execute that instrumentation suite on five physical phones. Offline protection across reboots is not absolute: the device has no trusted external time source while offline, and a clear-data/reinstall or loss of the Android Keystore state requires a first trusted online check before writes. A high-water mark ahead of server time is not silently lowered; owner recovery requires an online one-time token. Do not advertise anti-clock protection as perfect.

## 8. Static code checks and licensing network boundary

| Check | Result | Evidence | Remaining limit |
|---|---|---|---|
| `Build.SERIAL` | No match found in Android `main` repository search. | Search run against current main commit `186d6d8`. | Keep the static check in future release CI. |
| Android Internet permission | Present, limited to the licensing HTTPS client. | `LicenseClockApi.kt` only calls `GET /api/config` and explicit owner `POST /api/license/clock-recovery/redeem`; approved host/HTTPS enforced, redirects rejected. | Production network traces still require staging and device runs. |
| POS data transmission | No POS payload in the licensing API requests. | Config GET sends no identifiers; recovery POST sends token/email/HWID only. | Physical network capture and staging logs remain required. |
| Ed25519 Production V1 key | Source parity PASS. | Android and Worker SPKI values match; shared SHA-256 fingerprint `1faa9a01f45de48972aefe62a58a772cbc7e9517101858a09b43a7bcbacbf51f`. | Android V2 public-key slot is empty; no staged rotation evidence. |
| Debug signing | Debug APK generation is disabled in Android Gradle configuration; only approved QA Preview/Production Signed workflows are intended. | `app/build.gradle.kts` release/signing guards. | Signed Production artifact and keystore custody still BLOCKED. |
| API route count | 25 method/path route inventory asserted. | Worker `index.test.mjs` route inventory test. | No deployed staging endpoint enumeration. |
| Version and private assets | `version.json`, manifest, test vectors and internal PDF are forbidden from static output. | Child 05 build validator. | Final Production Pages path remains unverified. |

## 9. Package and public-copy alignment

- Uploaded `MANIFEST.json` byte counts and SHA-256 values match the supplied Child 07 prompt, approved pricing HTML, internal PDF, README and test vectors.
- `harga-section-pelanggan.html` is the approved customer-only section. Child 05 /harga copy has been aligned to its text; durations remain configuration-driven.
- `INTERNAL-Ringkasan-Logika-Income-Pasif-Berkah-POS.pdf` is internal-only and is excluded from static output. It must never be served or linked from customer pages.
- `test-vectors.json` is TEST-only. Its private seeds/signatures are fixtures, not Production signing material, and the fixture is excluded from static output.
- `/version.json` must remain a Worker alias, never a static Pages file.

## 10. Final decision

**BLOCKED — NO GO LIVE.** Child 07's report/validator are complete, but the release criteria are not. Re-evaluate only after the seven remaining blocked Production prerequisites, five-phone execution, isolated staging deployment, all 34 applicable scenarios, and final source/key parity checks have recorded evidence. A successful CI build alone does not authorize merging or Production release.
