# CHILD 07 — Acceptance Report: 34 Scenarios

**Original full-row review:** 23 December 2026  
**Targeted current-main reconciliation:** 26 December 2026 (route inventory, source baselines and CI links; acceptance classifications preserved)  
**Decision:** **NO-GO / BLOCKED**  
**Requirement source:** `05-CHILD07-34-SCENARIO-ACCEPTANCE.md` and the original 34-scenario matrix recovered from historical Child 07 PR #87.  
**Android current main HEAD (26 Dec current-main reconciliation):** `a6601a22194a9cfde8e51c1ce2a602664e48a8c6`  
**Android CI #51875107201 source SHA (code-equivalent to current main):** `678c67fcb13763e3a88190f368ae1b1802bb1f97`  
**Worker/website current main HEAD (26 Dec current-main reconciliation):** `dc0c3cf375ecbd673b9464044a27d70fa3dd3a61`  
**Implementation source baseline before PR #106 docs-only evidence:** `0d72b9aa6c32113b50b804acb429085ab22d8ae0` (includes PR #104/#105 implementation).

**Current Android main (31 December 2026):** `44f2d1d38c81624ae37dfc0fc62974ba2366a5b5` (post-merge Android CI #1412 is in progress; exact PR #222 head passed Android CI #1392 and Room instrumentation #965).  
**Current Website/Worker main (31 December 2026):** `10e17201de9b7b3fb93ad76afadcc8e6c2219b7d`; Website CI #960 passed 52/52 site acceptance tests and 241/241 Worker tests.  
**Current Worker route manifest:** 36 unique method/path entries; `GET /version.json` remains an alias outside the manifest.  
**Current full-matrix decision:** 34/34 acceptance outcomes remain BLOCKED; source classifications remain 24 PASS / 9 PARTIAL / 0 FAIL / 1 NOT_RUN and were not recalculated.  
**Documentation update:** Website PR #263 and #264 merged at `712d85c77c893ea0ccbc7c74f8c06b5870ae2595` and `10e17201de9b7b3fb93ad76afadcc8e6c2219b7d`; BTP PR #222 merged at `44f2d1d38c81624ae37dfc0fc62974ba2366a5b5`.

## Executive result

- **34/34 acceptance scenarios are BLOCKED.** No end-to-end result is marked PASS: source tests, CI, local TEST D1 smoke checks and mocks are not substitutes for deployed staging, Production or physical-device acceptance.
- Code/test assessment retained from the prior full matrix review: **24 PASS, 9 PARTIAL, 0 FAIL, 1 NOT_RUN**. The 26 December targeted current-main reconciliation does **not** recalculate all 34 source classifications; these values are classifications, not coverage percentages.
- Worker PR #93 is merged. The current source contains raw response-byte, SHA-256, Content-Type, Cache-Control, X-Content-Type-Options and Referrer-Policy parity assertions for `/api/version` and `/version.json`.
- Website CI #439 (run `51202798297`) is **SUCCESS** on source SHA `e106e199…`; the earlier executive statement that it failed is incorrect. Website CI #471 (run `51350471344`) is also **SUCCESS** on current main `eb31866…`. Cloudflare Pages and Workers Build checks on PR #106 succeeded, but Worker Build success does not prove active promotion, traffic or source-SHA mapping.
- Android CI #1177 passed its unit/lint/release-bundle and strict dependency-verification jobs; the Signed release AAB job was skipped as designed on a push event. It is not signed-release evidence.
- Owner-confirmed deployed staging end-to-end acceptance is recorded as `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY` in Issue #134 comment 8029521563. Original row-level staging IDs/report references still need reconciliation; do not redeploy or repeat payment/email/provider flows. Full D1–D5 physical-device acceptance remains separate and incomplete. TEST backup #6 was an encrypted TEST export, not a restore drill. Production migration #12 and Time Travel #5 remain distinct historical evidence scopes; the owner-confirmed archive/authorized TEST restore and measured RPO/RTO workstreams must not be repeated.

**GO LIVE is prohibited while any applicable scenario or prerequisite remains FAIL/BLOCKED.**

## Evidence classification

| Evidence | Result | Proves | Does not prove |
|---|---|---|---|
| Android CI #1177 | PASS | Unit tests, lint, release-bundle checks and clean strict dependency verification on Android main. | Five physical phones, full instrumentation, signed AAB/APK, Play Console or Production. |
| Worker PR CI #431 (same head as merged PR #93) | PASS | 124 Worker tests, including exact endpoint-byte/SHA-256/security-header parity assertions. | A green post-merge main workflow. |
| Website CI #439 | PASS | Current main dependency audit, locked install, Astro build and site validation succeeded. | Deployed staging, Production endpoints, real provider delivery or physical-device acceptance. |
| Website CI #471 | SUCCESS | Current Website main build/site validation on `eb31866…`. | Active Worker promotion, runtime endpoint health or end-to-end acceptance. |
| Cloudflare Pages / Workers Build (PR #106) | SUCCESS — build checks only | Pages check reported deployment success; Workers Build ID `b892367b-a42f-46ae-9cca-369755ee7cb2`, Version ID `b984c9e4-d88b-4938-b981-bbf061b885b3`. | Active Worker promotion/traffic or source-SHA mapping. |
| Production D1 migration #12 | SUCCESS — owner-verified | Migrations 0001–0005, finalizer, 12 tables, config singleton and zero FK violations. | Archive/restore or release readiness. |
| D1 Time Travel check #5 | SUCCESS — owner-verified | Read-only pinned Production identity/backend `production` and current bookmark. | Retention duration, local archive, restore, RPO/RTO. |
| Child 04 TEST run #12 | PASS — limited | Read-only TEST D1 preflight and local Linux workerd using a sanitized TEST config; GET /api/health and GET /api/config only. | Deployed staging, write flows, payments, email or full Child 07 acceptance. |
| TEST D1 backup #6 | PASS — limited | TEST export/encryption path only. | Not a current Production archive, restore drill, Time Travel retention confirmation or RPO/RTO evidence. |
| Production backup #4 (retired R2 workflow) | RETIRED / HISTORICAL | Superseded R2-era workflow; not current no-R2 backup status. | No current-schema local archive or approved TEST restore is evidenced. |
| Historical Child 07 run #21 | PASS — historical validator | Old branch validated 34 matrix records, five device slots and fail-closed reporting. | Current main, actual scenario execution, five phones or Production. |

Evidence links:
- [Android CI #1177](https://github.com/berkah-pos/btp/actions/runs/51191293419)
- [Website CI #439](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51202798297)
- [Website CI #471](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51350471344)
- [Production D1 migration #12](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51346723470)
- [D1 Time Travel check #5](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51295413670)
- [Worker PR #93](https://github.com/berkah-pos/Berkahtigaputeri/pull/93)
- [Worker PR CI #431](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51120395745)
- [Child 04 TEST run #12](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/50815933678)
- [TEST D1 backup #6](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/50935668690)
- [Production backup #4](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51199610950)
- [Historical Child 07 CI #21](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/50725129273)

## 34-scenario acceptance matrix

The **PASS/FAIL/BLOCKED** column is the acceptance result. The code-only assessment is stated separately in Notes.

| ID | Requirement | Applicability | Repo/component | Steps | Data / test vector | Expected result | Evidence | PASS/FAIL/BLOCKED | Notes |
|---:|---|---|---|---|---|---|---|---|---|
| 1 | HWID v2 matches shared vectors on five real phones without Build.SERIAL | Android: D1–D5 | Android + Worker version manifest | Run the HWID v2 check on five distinct physical devices; compare canonical output with the shared vectors and record masked device metadata. | Android shared HWID v2 test vectors (TEST ONLY) plus masked D1–D5 device records. | All shared vectors match; five distinct physical Android 10–14 devices pass without Build.SERIAL; evidence is masked. | Android main HwidProviderTest covers all three shared HWID v2 vectors.; Android CI #1177 passed on main commit 186d6d8. | BLOCKED | Code evidence: PASS. No sanitized per-device records for five physical Android 10–14 phones. |
| 2 | Install Production Signed APK from /version.json and verify SHA-256 | Android D1–D5 + Production website | Android + Worker version manifest | Fetch the approved manifest, verify signed APK SHA-256 and signer, then install/update/launch it on each phone. | Owner-approved signed APK, live version manifest and SHA-256; currently not available. | Manifest/schema, APK SHA-256 and signer verify; install/update/launch succeeds on all five phones. | Android CI #1177 uploaded an unsigned release AAB candidate; Signed release AAB job was skipped. | BLOCKED | Code evidence: NOT_RUN. No Production Signed APK artifact, signer fingerprint verification, live manifest fetch, or five-device installation evidence. |
| 3 | /api/version and /version.json have byte-identical response and headers | Staging Worker + website | Worker / website | GET both endpoints; compare raw bytes, SHA-256, status, Content-Type, Cache-Control and security headers. | Synthetic Worker version config; raw byte buffers and SHA-256 digest. | HTTP status is 200; bodies are byte-identical and SHA-256/header values match. | Worker index.test.mjs includes byte-identical version alias test, including body and cache/content-type parity. | BLOCKED | Code evidence: PASS. No deployed Staging Worker endpoint comparison or Production endpoint verification. |
| 4 | Trial remains inactive before confirmation; confirmed trial uses trial_days snapshot | Staging Worker/email + Android | Android + Worker | Request trial, simulate link GET/prefetch, then explicitly POST confirmation; compare trial row and Android activation. | Synthetic trial identity/token, isolated staging D1 and email sandbox. | No trial exists before explicit POST; exactly one confirmed trial uses trial_days snapshot. | Worker verification GET is read-only; trial confirmation and issuance logic are implemented and unit-tested. | BLOCKED | Code evidence: PARTIAL. No staged email delivery, link-prefetch test, confirmation request, or resulting Android activation evidence. |
| 5 | POST /api/license/check is read-only and does not expose email/HWID in URL | Staging Worker | Worker / website | POST a synthetic license-check request; compare D1 state before/after and inspect URL/request logging. | Synthetic email/HWID request; D1 before/after snapshot. | Check is read-only; no email/HWID appears in URL/query; response follows API contract. | Worker index.test.mjs tests POST check as read-only and rejects the GET method. | BLOCKED | Code evidence: PASS. No Staging Worker request/response capture or integrated Android network trace. |
| 6 | Trial-to-paid conversion uses term_days_snapshot before/on/after exp | Staging Worker + Android | Android + Worker | Create before/on/after-expiry conversion fixtures; verify immutable duration and pricing snapshots at each boundary. | Synthetic order/trial fixtures and controlled UTC dates around exp. | Boundary outcomes use term_days_snapshot and never rewrite prior snapshots. | Worker payment tests cover immutable price/duration snapshots; Android date and entitlement tests cover expiry boundaries. | BLOCKED | Code evidence: PARTIAL. No three staged conversion orders at the before/at/after expiry boundaries. |
| 7 | EXPIRED_GRACE and EXPIRED lock all write operations from exp while read-only data remains accessible | Android: D1–D5 | Android + Worker | Exercise EXPIRED_GRACE and EXPIRED states on phones; attempt write paths and supported read-only screens. | Synthetic .btplic/license-state fixtures; Android D1–D5. | Grace/expired licenses block writes at exp while permitted read-only paths remain available. | LicenseManagerTest covers exclusive expiry/grace and denied writes; LicenseFeatureGateTest covers write restrictions. | BLOCKED | Code evidence: PASS. No five-device UI/functional test for all read-only routes, backup and export. |
| 8 | Default-deny write gate permits only TRIAL_ACTIVE and ACTIVE | Android: D1–D5 | Android + Worker | Attempt cashier, product and stock writes under every license state; confirm default-deny. | Synthetic license-state fixtures for all statuses. | Only TRIAL_ACTIVE and ACTIVE can write; all other statuses fail closed. | LicenseFeatureGateTest covers only ACTIVE/TRIAL_ACTIVE as write-enabled and rejects other license states. | BLOCKED | Code evidence: PASS. No five-device acceptance evidence for all named statuses and cashier/product/stock entry points. |
| 9 | License import accepts valid signed license and rejects tampering, wrong HWID, invalid format, unknown key version | Android: D1–D5 | Android + Worker | Import a valid staging license, then try tamper, wrong HWID, malformed payload and unknown key version fixtures. | Shared Ed25519/HWID vectors and staging-signed .btplic fixtures; never Production keys. | Valid staging signature/HWID accepted; tampering, wrong HWID, malformed/unknown key version rejected without mutation. | LicenseManagerTest, LicenseFileParserTest, HwidProviderTest and WorkerEd25519VectorTest cover parser, signature, HWID and shared vectors. | BLOCKED | Code evidence: PASS. No five-device import/replace UX test using staging-issued licenses. |
| 10 | Valid expired license without current license is archived as EXPIRED | Android: D1–D5 | Android + Worker | Import a signed expired license with no current license; inspect current/archive state. | Synthetic expired .btplic fixture signed by separate staging key. | Expired license is archived as EXPIRED and never becomes current. | LicenseManagerTest.validExpiredLicenseWithoutCurrentIsArchivedAndNeverBecomesCurrent. | BLOCKED | Code evidence: PASS. No five-device archive visibility and persistence verification. |
| 11 | Expired import while a current license is active does not downgrade the current license | Android: D1–D5 | Android + Worker | Import a valid expired license while an active license exists; inspect current state. | Synthetic current-active and expired license fixtures. | Current ACTIVE license is preserved; expired import cannot downgrade it. | LicenseManagerTest.validExpiredImportDoesNotReplaceCurrentActiveLicense. | BLOCKED | Code evidence: PASS. No five-device current-license and archive inspection. |
| 12 | Valid active import replaces current license atomically; invalid import changes neither current nor archive | Android: D1–D5 | Android + Worker | Import a valid active renewal, then an invalid import; compare current/archive persistence atomically. | Valid/invalid license payloads and Room persistence snapshots. | Valid import atomically replaces current; invalid import changes neither current nor archive. | LicenseManagerTest covers valid renewal replacement, archived prior license, and unchanged persistence after invalid signature. | BLOCKED | Code evidence: PASS. No physical-device confirmation dialog, process-death, and persistence acceptance test. |
| 13 | MONTHLY and ANNUAL checkout use configured price and duration snapshots | Staging Worker/Midtrans | Worker / website | Create synthetic MONTHLY and ANNUAL checkout orders in isolated Midtrans Sandbox; inspect server-derived snapshots. | Synthetic MONTHLY/ANNUAL orders; staging config and provider Sandbox responses. | Orders use server-derived configured price and immutable duration snapshots. | Child 04 child-4-payments.test.mjs verifies server-derived price and term snapshots and rejects missing snapshots. | BLOCKED | Code evidence: PASS. No sandbox checkout/session with resulting D1 order snapshot was executed in staging. |
| 14 | Duplicate, capture→settlement, retry and webhook-before-order races never issue duplicate orders/licenses | Staging Worker/Midtrans | Worker / website | Exercise duplicate, retry, capture-to-settlement and webhook-before-order cases with synthetic transaction IDs. | Synthetic transaction/event IDs and duplicate/retry webhook payloads. | Retries/races yield one order and at most one entitlement per transaction. | Child 04 webhook-queue tests cover duplicates, event retry, authoritative settlement, late order appearance and no double issuance. | BLOCKED | Code evidence: PASS. No real Midtrans Sandbox delivery/retry/race run against a deployed Staging Worker. |
| 15 | Midtrans signature uses separate Signature Secret; previous key only during overlap; Server Key authenticates API calls | Staging Worker/Midtrans | Worker / website | Exercise separate staging Server Key and Signature Secret, plus previous-secret overlap boundary. | Separate staging Server Key, Signature Secret and previous key; values must remain secret. | Server Key and Signature Secret are isolated; previous signature secret works only during approved overlap. | Child 04 child-4-midtrans.test.mjs checks Server/Signature/Client key separation, SHA-512 signature and previous-key overlap. | BLOCKED | Code evidence: PASS. No staged secret provisioning or rotation-overlap exercise with Midtrans Sandbox. |
| 16 | Successful webhook validates status, fraud, amount, merchant, currency, payment type, transaction ID and GET Status | Staging Worker/Midtrans | Worker / website | Submit an accepted Sandbox webhook and compare it with authoritative GET Status plus merchant/amount/currency/fraud fields. | Synthetic accepted Sandbox webhook and GET Status response. | Only accepted authoritative provider status with all identity/amount/fraud checks can issue license. | Child 04 Midtrans and webhook-queue tests cover signature, GET Status authority, amount/status/fraud checks and provider timestamps. | BLOCKED | Code evidence: PASS. No end-to-end staged notification and GET Status capture from Midtrans Sandbox. |
| 17 | Pending/expire/cancel/deny/authorize and non-accepted fraud statuses never issue a license | Staging Worker/Midtrans | Worker / website | Exercise pending, expire, cancel, deny, authorize and rejected fraud statuses; inspect entitlement state. | Synthetic payment lifecycle/fraud status fixtures. | Rejected/pending/cancelled/expired/denied/authorize states never issue license. | Child 04 webhook-queue tests include pending, authorize, expire, cancel, deny and non-accepted fraud cases. | BLOCKED | Code evidence: PASS. No staged payment lifecycle execution. |
| 18 | Refund/chargeback are terminal; partial refund/chargeback or reversal moves to manual review with alert | Staging Worker/Midtrans | Worker / website | Exercise full/partial refund, chargeback and reversal paths; inspect terminal state, manual-review queue and alert. | Synthetic refund/chargeback/partial reversal records and mock alert provider. | Full refund/chargeback terminal; partial/reversal requires manual review and alert. | Child 04 webhook-queue tests cover terminal full refund/chargeback, partial refund, late settlement and owner alert queue. | BLOCKED | Code evidence: PASS. No sandbox or staged accounting reconciliation for these payment transitions. |
| 19 | Trial/paid reminders follow live config, exactly-once; trial reminders stop on conversion; H+0 locks writes | Staging Worker/cron/email | Worker / website | Run controlled staging cron dates and retries for trial/paid licenses; convert a trial and verify reminders stop. | Synthetic trial/paid rows, UTC cron dates and outbox state. | Reminders exactly once per UTC date, follow config and stop after trial conversion; H+0 locks writes. | Child 06 reminders.test.mjs and resend tests cover configured schedules, UTC dedupe, trial conversion and H+0 copy. | BLOCKED | Code evidence: PASS. No deployed staging cron run or real sandbox email receipt/headers. |
| 20 | Daily encrypted D1 backup including config/audit/admin/webhook data restores to staging | Production D1 Time Travel + owner local archive + TEST D1 restore (no R2) | Worker / website | Verify read-only Time Travel identity/backend/bookmark (not export); owner performs local 12-table age archive; after separate approval restore to pinned TEST and verify manifest/checksum, migrations, all 12 counts, FK and RPO/RTO. | Bookmark; age-encrypted 12-table data-only archive + SHA-256 manifest; migrations 0001–0005; Child 04 schema; counts/FK. | Approved recovery design meets owner-approved cadence/retention/RPO/RTO; restored TEST state matches manifest, 12 counts and FK integrity. | No-R2 source scripts/tests exist; Time Travel #5 verifies identity/backend/bookmark; migration #12 verifies schema. No current local archive or restore is evidenced. | BLOCKED | Code evidence: PARTIAL. Original daily cadence versus manual local archive requires owner/SSOT decision; bookmark is not archive/restore. Do not silently change requirement. |
| 21 | Midtrans vs D1 vs bank reconciliation and accounting CSV match gross/fee/net/refund/payment metadata | Staging Worker/Midtrans + bank statement | Worker / website | Reconcile synthetic provider transactions, D1 order/payment data and a sanitized statement against accounting CSV. | Synthetic provider payment details, D1 order rows and sanitized statement sample. | Provider, D1 and CSV gross/fee/net/refund metadata reconcile or variance is explicitly accounted. | Child 04 accounting CSV unit test covers order snapshots, fees, net, settlement and refund timestamps. | BLOCKED | Code evidence: PARTIAL. No sandbox transactions, bank/merchant statement sample, or three-way reconciliation sign-off. |
| 22 | /harga follows GET /api/config; /beli without HWID shows install instructions and cannot order | Website preview + Staging Worker + Android | Website + Worker + Android | Build /harga and /beli against staging config; test with and without a synthetic HWID. | Website preview, GET /api/config snapshot and synthetic with/without HWID requests. | Pricing mirrors GET /api/config; missing HWID blocks order and shows install instructions. | Child 05 latest CI #50722641631 and PR validation #50722641768 pass; tests cover D1 pricing config, fallback estimate, HWID blocking and checkout retry. | BLOCKED | Code evidence: PASS. PR #85 is not merged; no combined staging Worker checkout or Production URL/manifest check. |
| 23 | Admin config changes trial/price/reminder/grace; prior order/license snapshots remain unchanged | Staging Worker/admin | Worker admin + website / Android | Change config using authenticated staging admin UI/API; compare new config, historic order/license snapshots and audit log. | Staging config payloads and historical order/license snapshots. | New config applies prospectively; old order/license snapshots unchanged; audit written. | Child 06 config/admin tests cover validation ranges, sensitive TOTP, old/new audit snapshots and live-vs-snapshot classifications. | BLOCKED | Code evidence: PASS. No owner-operated staging change followed by verification of old and new order/license records. |
| 24 | Invalid config is rejected; admin TOTP, lockout, CSRF, audit and owner alert are enforced | Staging Worker/admin | Worker admin + website / Android | Exercise invalid config, first admin enrolment, wrong TOTP, lockout, CSRF, sensitive re-auth and alert queue. | Synthetic admin/TOTP/CSRF state and mock alert provider. | Invalid config rejected; TOTP, lockout, CSRF, audit and owner alert enforced. | Child 06 tests cover first-enrolment closure, password+TOTP, 5/15-minute lockout, CSRF logout, sensitive config TOTP, audit and alert. | BLOCKED | Code evidence: PASS. No actual owner TOTP enrolment or complete staging admin-session acceptance run. |
| 25 | Anti-clock rollback, elapsedRealtime, five-day server skew, recovery and offline reboot limits behave as specified | Android: D1–D5 | Android + Worker | Run clock instrumentation and rollback/reboot/offline sequence on all five physical phones; retain masked logs. | Android clock instrumentation fixtures and real-device D1–D5 logs (not supplied). | Clock skew/rollback/reboot/recovery/offline limits verified on five real phones. | EncryptedClockStore uses elapsedRealtime, boot count, encrypted high-water state and cumulative rollback debt; AndroidKeystoreEncryptedClockStoreTest source covers two-hour reboot rollback, repeated small rollback, high-water and 15-minute persistence cadence.; Android manifest declares INTERNET for LicenseClockApi only: GET /api/config retrieves public config/server_time_utc; one-time POST /api/license/clock-recovery/redeem transmits recovery token, email and HWID. The client is HTTPS-only, exact-host restricted and rejects redirects; these requests carry no POS transaction/catalog/stock/report/analytics/backup data. | BLOCKED | Code evidence: PARTIAL. These Android instrumentation tests were not run by Android CI #1177; no five-device reboot/clear-data/offline test logs. Cross-reboot offline tamper resistance is not absolute and must remain disclosed. |
| 26 | Ed25519 v1/v2 rotation in staging, shared vectors pass, test keys excluded from Production, monitoring/isolation proven | Android + Staging Worker/D1 | Android + Worker admin | Compare V1 public-key fingerprints; provision separate owner-generated staging V2 keys and exercise rotation/rollback. | Tracked V1 SPKI plus separately generated owner-controlled staging V2 pair; shared vectors TEST ONLY. | V1/V2 staging rotation and rollback verified; production excludes test seeds; environment isolation proven. | Android and Worker shared Ed25519/vector tests exist; Child 06 monitoring/admin Worker CI passed 109 tests.; Source-level Production V1 key parity is verified: Android PRODUCTION_PUBLIC_KEY_V1_SPKI_BASE64 exactly matches Worker LICENSE_PUBLIC_KEY_SPKI_BASE64; both record SHA-256 fingerprint 1faa9a01f45de48972aefe62a58a772cbc7e9517101858a09b43a7bcbacbf51f, also pinned in Worker crypto.ts. Android V2 public-key entry is still empty, so V1→V2 staging rotation remains incomplete. | BLOCKED | Code evidence: PARTIAL. No staged active-key rotation, deployed staging monitoring check, production-artifact fixture scan or environment-isolation drill. |
| 27 | Prefetch/scanning verification link never issues trial; only explicit POST confirmation issues one | Staging Worker/email + Android | Worker / website | GET/prefetch a verification link, then explicitly POST confirmation; compare token and trial row counts. | Synthetic verification token and before/after token/trial row counts. | GET/prefetch is non-consuming; explicit POST confirmation creates exactly one trial. | Worker index.test.mjs tests GET /api/license/verify as read-only and non-consuming. | BLOCKED | Code evidence: PASS. No staged email prefetch/click and explicit confirm sequence with exactly-one trial row. |
| 28 | Invalid, expired and already-used verification tokens map to TOKEN_INVALID 401, TOKEN_EXPIRED 410, TOKEN_ALREADY_USED 409 | Staging Worker | Worker / website | Exercise invalid, expired and already-used verification token states; verify exact HTTP/error-code mapping. | Synthetic malformed/expired/used verification token values. | Exact TOKEN_INVALID 401, TOKEN_EXPIRED 410 and TOKEN_ALREADY_USED 409 mappings. | Worker contract and token-handling implementation define the required error mapping. | BLOCKED | Code evidence: PARTIAL. No dedicated complete staging evidence for all three token states and no production-like email token lifecycle test. |
| 29 | Verification resend and license resend are separate, non-enumerating and rate-limited | Staging Worker/email | Worker / website | Call verification resend and license resend separately for known/unknown synthetic accounts; exercise rate limits and retries. | Synthetic resend identities, rate-limit counters and encrypted outbox state. | Resend routes are separate, non-enumerating, rate-limited and idempotent. | Child 06 dedicated admin license-resend test checks encrypted outbox, deduplication, masked audit and mock owner alert; Worker resend templates are unit-tested. | BLOCKED | Code evidence: PARTIAL. No paired endpoint-level enumeration/rate-limit test and no staging email-provider delivery evidence for both resend paths. |
| 30 | Second admin enrolment is closed; logout revokes server session; monitoring rejects no-session access | Staging Worker/admin | Worker admin + website / Android | Complete first admin enrolment, attempt a second, logout and query monitoring without a session. | Synthetic admin record, TOTP, session/CSRF and monitoring requests. | Second enrolment denied; logout revokes session; monitoring requires valid session. | Child 06 admin tests cover first-enrolment closure, server-side logout, CSRF, revoked session and protected monitoring. | BLOCKED | Code evidence: PASS. No actual staging admin session run with the owner account. |
| 31 | Clear data/restore and reboot clock rollback retain anchor/HWM; repeat small rollback latches; offline checks respect 15-minute write limit | Android: D1–D5 | Android + Worker | On five phones, clear data/restore/reboot and repeat large/small clock rollback and 15-minute offline write tests. | Synthetic encrypted clock anchor/HWM, test restore state and offline time-series logs. | Anchor/HWM persists over supported restore/reboot paths; rollback latch and 15-minute offline limit hold. | AndroidKeystoreEncryptedClockStoreTest source includes fresh-install, two-hour reboot rollback, cumulative small rollback and 15-minute persistence tests. | BLOCKED | Code evidence: PARTIAL. Instrumentation suite is not recorded as executed; no device evidence after clear-data, restore and reboot sequence. |
| 32 | High-water mark ahead of server is recoverable only by owner one-time online token | Android + Staging Worker/admin | Android + Worker admin | Create a staging high-water mark ahead of server time; exercise owner-authorized single-use recovery token. | Synthetic recovery request, one-time token and high-water mark fixture. | Only owner-authorized, identity-bound, single-use online token recovers HWM ahead of server. | Child 06 Worker test covers email/HWID-bound hashed single-use recovery token; Android clock-store instrumentation test covers owner-authorized recovery. | BLOCKED | Code evidence: PASS. No integrated staging token issuance→redeem→Android sync proof. |
| 33 | HWID reset does not extend exp and cannot grant a second trial | Staging Worker/admin + Android | Worker admin + website / Android | Reset a synthetic license HWID with TOTP re-auth; compare original exp, trial state and audit evidence. | Synthetic license/customer/HWID state and TOTP re-auth event. | HWID reset does not extend exp or grant second trial; audit and alert exist. | Child 06 admin tests cover active-through preservation, reset cooldown, trial-used target rejection, audit and alert. | BLOCKED | Code evidence: PASS. No staging owner-operated reset and post-reset license/trial verification. |
| 34 | Order idempotency, settlement-based renewal, outbox retry/no duplicate, exactly 36 routes | Staging Worker/Midtrans/email | Worker / website | Exercise synthetic order idempotency, settlement renewal, outbox timeout/retry and Worker route inventory. | Synthetic order IDs, idempotency keys, settlement and outbox retry events. | Idempotent order and settlement renewal work; retries do not duplicate issuance/delivery; exactly 36 unique routes. GET /version.json remains an alias, not an extra route. | Child 04 Worker tests cover idempotency, settlement snapshots, outbox UNKNOWN/retry and dedupe; current index.test.mjs asserts 36 unique method/path routes and excludes the /version.json alias; Website CI #960 (run 52884293285) passed 52/52 site acceptance tests and 241/241 Worker tests. | BLOCKED | Code evidence: PASS. Source route inventory is PASS at 33. Deployed staging E2E remains OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY per Issue #134 comment 8029521563; do not rerun. Scenario remains BLOCKED only for unlinked row-specific acceptance evidence/dimensions. |

## Five physical devices

No physical-device test records were supplied. CI or an emulator does not satisfy this requirement.

| Slot | Required OS | Model | Android version | RAM | Status |
|---|---|---|---|---|---|
| D1 | Android 10–14 | NOT_PROVIDED | NOT_PROVIDED | NOT_PROVIDED | BLOCKED |
| D2 | Android 10–14 | NOT_PROVIDED | NOT_PROVIDED | NOT_PROVIDED | BLOCKED |
| D3 | Android 10–14 | NOT_PROVIDED | NOT_PROVIDED | NOT_PROVIDED | BLOCKED |
| D4 | Android 10–14 | NOT_PROVIDED | NOT_PROVIDED | NOT_PROVIDED | BLOCKED |
| D5 | Android 10–14 | NOT_PROVIDED | NOT_PROVIDED | NOT_PROVIDED | BLOCKED |

At least five distinct physical Android 10–14 phones are required, including at least one 3–4 GB RAM device. Populate model class, Android version, RAM, masked device reference and sanitized logs only after real execution. Do not record raw Android ID, HWID, email or customer data.

## Production prerequisites

| ID | Prerequisite | Status | Evidence | Required owner action |
|---|---|---|---|---|
| production-keystore | Production APK signing identity is secure and verifiable | BLOCKED | Android CI #1177 passed its quality jobs but skipped Signed release AAB on a push event; no approved signed Production APK or certificate evidence exists. Signing secrets were not inspected. | Owner verifies applicationId, keystore custody and certificate fingerprint through approved controls, then approves an exact release SHA. |
| owner-totp | Owner TOTP enrolment and recovery codes stored offline | BLOCKED | Source/tests cover TOTP, lockout, CSRF and sessions; no actual owner enrolment or live session evidence is provided. | Owner completes first-admin enrolment in the protected environment and verifies login/logout/recovery. |
| email-auth | Email provider, SPF, DKIM and DMARC verified | BLOCKED | Only mock/test provider evidence; no authenticated delivery receipt or Authentication-Results header supplied. | Owner verifies SPF, Resend DKIM selector, DMARC alignment and one approved test message. |
| midtrans-production | Midtrans merchant approval and Production credentials | BLOCKED | Synthetic tests cover key separation and webhook contracts; no Production merchant approval or credential validation evidence. | Owner confirms provider activation and provisions secrets only after staging acceptance. |
| five-devices | Five real Android 10–14 devices including a 3–4 GB RAM device | BLOCKED | No D1–D5 device logs, models, OS versions or RAM records supplied; CI/emulators are not physical-device evidence. | Run applicable Android scenarios on five distinct physical devices and retain masked logs/records. |
| staging | Separate deployed staging Worker, D1, Midtrans Sandbox and email sandbox | BLOCKED | TEST run #12 only read TEST D1 and ran local workerd health/config GETs. No deployed staging Worker/D1, Sandbox order or staging email delivery evidence. | Owner provisions isolated staging resources/secrets and approves end-to-end backend scenarios. |
| public-key-match | Android and Worker tracked Production V1 public-key source parity | PASS | Current Android V1 SPKI matches Worker wrangler.toml V1 value byte-for-byte; Worker retains expected SHA-256 fingerprint 1faa9a01f45de48972aefe62a58a772cbc7e9517101858a09b43a7bcbacbf51f. Android V2 key slot is empty; this is V1 source parity only. | Keep V1 immutable; provision and test V2 only through controlled staging; never use test fixture private seeds in Production. |
| daily-backup | Daily encrypted Production D1 backup and staging restore drill | BLOCKED | Time Travel #5 (51295413670) verifies Production identity/backend/bookmark only. Migration #12 is separate schema evidence. No current-schema local 12-table archive or approved TEST restore is evidenced. Run #4 is a retired R2-era workflow, not the current no-R2 backup result; effective retention and RPO/RTO remain unknown. | Owner confirms effective Time Travel retention and the archive cadence required by the SSOT; performs a current-schema 12-table local age-encrypted archive; then separately approves a TEST-only restore and retains manifest/checksum, migration, all 12 counts, FK and measured RPO/RTO evidence. |

## Current quality-gate status

Website CI #439 (run 51202798297) completed SUCCESS on source SHA `e106e199…`; Website CI #471 (run 51350471344) also completed SUCCESS on current main `eb31866…`. Keep CI evidence separate from active Worker promotion, deployed staging and Production acceptance.

Production backup run #4 (run 51199610950) is from the retired R2-era workflow and is not the current no-R2 backup status. Current no-R2 source provides read-only Time Travel plus owner-local encrypted archive and TEST-only restore. Run #5 succeeded for identity/backend/bookmark; no current-schema archive or approved TEST restore is evidenced.

## Evidence and operational boundaries

- No Production D1 or QRIS D1 access/write occurred in this acceptance task.
- No Worker deployment, Cloudflare variable/secret change, Midtrans request, transaction, refund, chargeback, email send, Production export or TEST restore was performed.
- No private key, signing keystore, password, token or secret value was read or exposed.
- No signed Android release workflow was dispatched; no Play Store publication or rollout was performed.
- Android/Worker V1 public-key parity is source-level only. Android V2 key slot remains empty; no V2 rotation is claimed.
- Admin `/admin/` UI and backend contracts exist in source, but real owner TOTP enrolment, live session and provider-delivery evidence remain blocked.
- Acceptance evidence arrays remain empty until an applicable staging/device/Production-owner test produces evidence at its required layer.

## GO / NO-GO rule

**Current decision: NO-GO / BLOCKED.**

Reassess only after:
1. Worker dependency audit and all post-merge CI checks are green.
2. Owner provisions isolated staging Worker/D1, Midtrans Sandbox and email sandbox.
3. Approved backup/restore drill completes with manifest, all 12 table counts and foreign-key checks.
4. All 34 applicable scenarios have evidence at the required layer.
5. Android-applicable scenarios pass on five distinct physical Android 10–14 devices.
6. Production signing, V2 key, TOTP, email/provider and Play Console gates have independent owner approval.

Do not change assertions, bypass CI, use TEST fixture private keys in Production, perform real transactions, or mark any scenario PASS without the required evidence.


---

## 8. Current-main and owner-confirmed evidence reconciliation — 24 December 2026

This addendum supersedes only stale snapshot statements in Sections 1–7. The original 34 requirement IDs, requirement wording, and overall acceptance semantics are retained. Earlier entries remain historical and are not rewritten.

### Discrepancy log

| Earlier snapshot statement | Current reconciliation |
|---|---|
| Worker/website main `eb31866…` and Android main `43c5abe…` | Current main SHAs are Website/Worker `36411c9` and Android `c7a4201`. |
| Website CI #471 and Android CI #1177 are the latest evidence | Current Website CI #597 and Android CI #1194 are SUCCESS on current main. |
| Deployed staging E2E is BLOCKED / not evidenced | Owner confirms deployed staging E2E is complete. Status is `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY`; original source/deployment/report IDs still need linking. Do not redeploy or rerun. |
| 12-table archive/TEST restore, Time Travel retention/RPO/RTO and Ed25519 V2 appear as missing or blocked | Owner confirms all three workstreams complete. Preserve `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY`; reconcile original evidence only. |
| Child 07 matrix had no independent stage columns | Matrix schema v3 now separates source implementation, unit/CI, isolated TEST, deployed staging, Production, signed direct APK, Android Developer Verification, and physical devices. |

### Revalidated source and CI snapshot

- Website/Worker main: `36411c9ea0002f8ae8bceed5fd2b7f2578b5e72a`.
- Website CI [#597 / run 51556319911](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51556319911): **SUCCESS**; static website job [159340312874](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51556319911/job/159340312874): **SUCCESS**, including locked npm install, npm audit, Astro build, site/acceptance validation and Worker tests.
- Android main: `c7a4201f7296134343edccfc70d7fc3ade21e76e`.
- Android CI [#1194 / run 51553430586](https://github.com/berkah-pos/btp/actions/runs/51553430586): **SUCCESS** for unit tests, lint, release-bundle quality and clean strict dependency verification. Signed direct-APK candidate and Room schema-baseline write jobs were **SKIPPED**, not PASS.
- Source-range review: Website changes since the previous matrix snapshot include the Admin monitoring read-path fix PR #148 (uses `new_value_json` / `created_at`, preserves UNKNOWN/null) and its synthetic D1 regression tests; current CI #597 passed. Android changes since the previous snapshot affect release Gradle configuration, ledger and CI/docs; no `app/src/main` or app test source changes occurred in that compared range. Existing per-scenario source/test classifications were retained after this review; they are not device or deployed-environment acceptance.
- The current 34-scenario acceptance result remains **NO-GO / BLOCKED**. The source/code classifications remain separate from the evidence dimensions and are not coverage percentages.

### Owner-confirmed gates — evidence reconciliation only

1. **Current 12-table encrypted Production archive + authorized TEST restore:** `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY`.
2. **D1 Time Travel retention, archive cadence and measured RPO/RTO:** `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY`.
3. **Ed25519 V2 provisioning and validation:** `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY`.
4. **Deployed staging end-to-end acceptance:** `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY`.

Owner correction is recorded in [Issue #134 comment 8029521563](https://github.com/berkah-pos/Berkahtigaputeri/issues/134#issuecomment-8029521563). The original evidence references still need to be mapped into the relevant matrix rows. No backup/export/restore, Time Travel configuration/drill, key operation, staging deployment, payment or email operation was repeated.

### Distribution and device gates remain separate

- Google Play submission, Play Console account/payment and Play listing are **not** product acceptance requirements.
- Customer delivery remains a signed direct APK with stable Application ID, company signing continuity, APK digest/manifest, canonical company HTTPS download, install/update behavior and truthful customer instructions.
- Android Developer Verification remains a separate policy gate owned by Prompt 11; this report does not mark it passed.
- Physical-device records D1–D5 remain **NOT_PROVIDED** absent newer owner evidence. CI/emulator results do not substitute for five distinct physical-device records.
- Production Worker promotion/traffic, owner Admin/TOTP live acceptance, Resend/Midtrans provider acceptance and APK signing/hosting remain separate gates. No Production release is authorized by this reconciliation.

### Operational impact

No staging or Production deployment, D1 write, backup/restore, RPO/RTO drill, key/secret operation, payment/email/provider call, signed APK build/publication/hosting, physical-device install, Worker promotion or traffic change was performed. The next action is to reconcile original owner-held evidence references, not repeat completed operations.

---

## Current-main delta — 26 December 2026

- Website/Worker current main is `dcb3ae15a25addd87da56d6a0cb72f5748a64d7d`; Website CI [51844407016](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51844407016) **SUCCESS**. Cloudflare Pages [160282566595](https://github.com/berkah-pos/Berkahtigaputeri/runs/160282566595) and Workers Build [160282435770](https://github.com/berkah-pos/Berkahtigaputeri/runs/160282435770) are **SUCCESS** for that merge SHA. Workers Build is not active-version/traffic proof.
- Android current main is `d2a84b4dbf2f7a03c7ba5f3004c500add8844318`; CI [51701682544](https://github.com/berkah-pos/btp/actions/runs/51701682544) **SUCCESS** for unit/lint/release-bundle and strict dependency verification. Signed direct-APK release job was SKIPPED. QA preview run #37 [51701815006](https://github.com/berkah-pos/btp/actions/runs/51701815006) is emulator clean-install/first-launch evidence only.
- The exact Worker route manifest is 33 unique method/path entries, not 25. The route test locks this count and excludes `/version.json` as an alias. Scenario 34 is corrected to 33; code assessment counts 24 PASS / 9 PARTIAL / 1 NOT_RUN are carried forward from the 24 December full matrix review and are not recomputed by this targeted delta.
- Acceptance remains **34/34 BLOCKED** at the complete scenario acceptance layer. This does not reset the owner-confirmed staging E2E workstream; its exact status remains `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY` pending only evidence-reference reconciliation. It is not permission to repeat staging operations.
- Policy lifecycle API/UI and regression tests are source/in-memory PASS. Migration 0006 remains staged, so remote TEST policy lifecycle is NOT_EXECUTED. Prompt 16 trial snapshot semantics are already implemented and merged in PR #189; no reimplementation or live trial is needed.
- Direct distribution remains signed APK through Indonesian social-commerce contact and company HTTPS; Google Play/Play Console is not required. Android Developer Verification remains a separate Prompt 11 policy gate. No full D1–D5 device acceptance, signed customer APK or hosted APK object is claimed.
- No Production/TEST mutation, backup/restore, RPO/RTO drill, key operation, live payment/email, signing/publication, staging rerun, Worker promotion/traffic or physical-device action was performed.

---

## Current-main evidence refresh — 26 December 2026, 05:29 WIB

This refresh replaces only the previous Website/Worker source snapshot and related CI/build references above. The acceptance outcome, original 34 requirements and previously owner-confirmed workstreams remain unchanged.

- Website/Worker `main`: [`b35b15e90f8e09234668434171e4f7b6d0b93cc2`](https://github.com/berkah-pos/Berkahtigaputeri/commit/b35b15e90f8e09234668434171e4f7b6d0b93cc2).
- Exact-main Website CI [run 51857604202](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51857604202): **SUCCESS**. Security-policy validation, locked npm install, `npm audit --audit-level=high` (**0 vulnerabilities**), Astro build and `check:site` all completed successfully.
- Exact-main Cloudflare Pages [check 160329634021](https://github.com/berkah-pos/Berkahtigaputeri/runs/160329634021): **SUCCESS**, build `6ab078d8-e602-4deb-bc58-3e9f75860c08`.
- Exact-main Workers Build [check 160324914741](https://github.com/berkah-pos/Berkahtigaputeri/runs/160324914741): **SUCCESS**, build `c15b224e-095e-421c-b6c7-ab2f933f65cb`. Active Worker promotion, active traffic and deployed source-SHA mapping remain **UNVERIFIED**; a Workers Build success is not deployment/traffic proof.
- Android `main` remains [`d2a84b4dbf2f7a03c7ba5f3004c500add8844318`](https://github.com/berkah-pos/btp/commit/d2a84b4dbf2f7a03c7ba5f3004c500add8844318). Its current-main evidence remains [CI run 51701682544](https://github.com/berkah-pos/btp/actions/runs/51701682544) **SUCCESS** for source/unit/lint/release-bundle and clean strict dependency verification; signed candidate is SKIPPED. QA emulator run [51701815006](https://github.com/berkah-pos/btp/actions/runs/51701815006) remains clean-install/first-launch evidence only.
- The Worker route inventory remains exactly **33 unique method/path entries**, and scenario 34 remains source/test **PASS** on the current main. The current matrix and report preserve 24 PASS / 9 PARTIAL / 1 NOT_RUN source classifications, 0 acceptance PASS, 0 acceptance FAIL and **34 acceptance BLOCKED**; no percentage-coverage inference is made.
- D1–D5 remain **BLOCKED / NOT_PROVIDED**. Owner-confirmed staging E2E, 12-table encrypted archive + authorized TEST restore, Time Travel retention/cadence/measured RPO/RTO and Ed25519 V2 remain `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY`; no operation was repeated.
- Remote TEST policy-15 lifecycle remains **NOT_EXECUTED**. No Production/TEST D1 operation, backup/restore, key/secret action, staging deployment, provider/email/payment call, APK signing/publication, Worker promotion/traffic change or device action was performed.



## Current-main source and evidence reconciliation — 26 December 2026, 09:13 WIB

This addendum supersedes stale source/CI pointers in the historical snapshot above. It is a targeted current-main reconciliation, not a fresh full 34-row implementation audit and not a new acceptance run.

### Canonical repositories and CI

- Website/Worker `main`: [`dc0c3cf375ecbd673b9464044a27d70fa3dd3a61`](https://github.com/berkah-pos/Berkahtigaputeri/commit/dc0c3cf375ecbd673b9464044a27d70fa3dd3a61). Website CI [run 51880236377](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51880236377) **SUCCESS**: 49/49 site tests and 235/235 Worker tests. Cloudflare Pages check [160400360977](https://dash.cloudflare.com/?to=/151c6548f787c6ccb240876d2a747140/pages/view/berkahtigaputeri/bec0fd52-d8d2-49b5-a1b6-2321b73b6ae9) **SUCCESS**. Workers Build [160397692675](https://dash.cloudflare.com/151c6548f787c6ccb240876d2a747140/workers/services/view/berkah-pos-licensing/production/builds/f7e484f0-c53d-4434-a6dd-fac6aeb07bbd) **SUCCESS**, build ID `f7e484f0-c53d-4434-a6dd-fac6aeb07bbd`; active Production promotion, traffic and source-SHA mapping remain **UNVERIFIED**.
- Android `main`: [`a6601a22194a9cfde8e51c1ce2a602664e48a8c6`](https://github.com/berkah-pos/btp/commit/a6601a22194a9cfde8e51c1ce2a602664e48a8c6). Android CI [run 51875107201](https://github.com/berkah-pos/btp/actions/runs/51875107201) **SUCCESS** on code-equivalent source `678c67fcb13763e3a88190f368ae1b1802bb1f97`; comparison shows the only later main delta is `docs/AGENT_PROMPT_RELEASES.md`. Unit/lint/release-bundle checks and strict dependency verification passed. The signed direct-APK release job [160386401867](https://github.com/berkah-pos/btp/actions/runs/51875107201/job/160386401867) was **SKIPPED**, not PASS.
- Historical Android QA Preview [run 51701815006](https://github.com/berkah-pos/btp/actions/runs/51701815006) ran on the earlier SHA `d2a84b4dbf2f7a03c7ba5f3004c500add8844318` and passed Android 10/API 29 emulator clean-install/first-launch only. It is not current-main physical-device evidence, not an APK customer release, and not D1–D5 acceptance.

### Targeted scenario deltas and preserved acceptance state

- **Scenario 2 — signed direct APK:** source classification remains **NOT_RUN**. No Production-signed customer APK, signer continuity or five-device install/launch evidence is supplied. Current Android CI signed candidate job was skipped; QA Preview is historical and emulator-only.
- **Scenario 20 — encrypted archive and TEST restore:** source classification remains **PARTIAL** and acceptance remains **BLOCKED**. The prior wording that no current-schema archive/restore execution was evidenced is superseded by the owner's explicit completion confirmation for the 12-table encrypted Production archive, authorized TEST restore, Time Travel retention/cadence and measured RPO/RTO. This is `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY`; original manifest/hash, restore report/run and RPO/RTO references must be linked. No operation is to be repeated. The original daily-vs-manual cadence wording remains an SSOT clarification, not permission to repeat.
- **Scenario 22 — pricing/config/HWID gate:** source classification remains **PASS**. Current source: [`harga.astro`](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/src/pages/harga.astro), [`sales-pages.js`](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/src/scripts/sales-pages.js), and [`sales-pages.test.mjs`](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/scripts/tests/sales-pages.test.mjs). CI #51880236377 covers the current source tests. This is not a live Production GET/order/manifest probe. Owner-confirmed deployed staging E2E remains evidence-reconciliation-only; original row references are not a reason to rerun.
- **Scenario 24 — Admin TOTP/CSRF/monitoring:** source classification remains **PASS**. Merged [PR #232](https://github.com/berkah-pos/Berkahtigaputeri/pull/232) adds the conservative monitoring helper [`admin-monitoring.js`](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/src/scripts/admin-monitoring.js) and [`admin-monitoring.test.mjs`](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/scripts/tests/admin-monitoring.test.mjs); current CI #51880236377 passed. This does not prove live owner TOTP enrollment, protected session, or Production alert delivery.
- **Scenario 26 — Ed25519 V1/V2:** source classification remains **PARTIAL** and acceptance **BLOCKED**. Owner-confirmed V2 provisioning/validation remains completed with status `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY`. The current public Android source slot's missing V2 public key is a source/runtime traceability gap, not evidence that the owner operation never occurred. Link the original non-secret public fingerprint, active-version and shared-vector records only; never regenerate or rotate keys.
- **Scenario 34 — route inventory/idempotency/settlement/outbox:** source classification remains **PASS**. Current `worker/src/index.ts` and `worker/tests/index.test.mjs` confirm exactly 33 unique routes; `/version.json` remains an alias. Website CI #51880236377 includes the route regression test in 235/235 passing Worker tests. Deployed staging E2E is owner-confirmed complete; link its original row references only, do not rerun.

### Devices, boundaries and decision

- D1–D5 remain **NOT_PROVIDED**: each has no model, Android version, RAM or sanitized physical-device evidence. Emulator/CI results cannot substitute for five physical Android 10–14 devices.
- QA Preview license/update clients are configured for the company Production HTTPS host; this does not mean the QA workflow ran Trial, payment, email or license issuance. POS transaction/catalog/stock data remains local Room/SQLite; QA uses synthetic test data. Do not treat QA Preview as a staging environment for the Worker.
- Distribution gate remains direct Production-signed APK via the company HTTPS source; Google Play/Play Console is not required by the selected route. Android Developer Verification remains a separate Prompt 11 policy gate.
- The original source code classifications remain **24 PASS / 9 PARTIAL / 0 FAIL / 1 NOT_RUN** and are **not recalculated** by this targeted delta. All **34/34 acceptance scenarios remain BLOCKED**; GO-LIVE remains **NO-GO**.

**No operations were repeated or performed for this addendum.** No Production/TEST D1 query/write/migration/archive/restore, Time Travel change/drill, key/secret operation, staging redeploy/run, Midtrans/email request, Admin login/enrollment/session, APK signing/publication/hosting, Worker promotion/traffic change or physical-device test occurred.


---

## Owner-approved KISS initial launch profile — 26 December 2026

**Gate:** `CHILD07_INITIAL_LAUNCH_SCOPE`  
**Owner decision:** [Issue #134 comment #8086296282](https://github.com/berkah-pos/Berkahtigaputeri/issues/134#issuecomment-8086296282).  
**Disposition:** `SCOPE_APPROVED / FIVE_DEVICE_MATRIX_DEFERRED / PRIMARY_DEVICE_NOT_RUN / INITIAL_LAUNCH_NOT_YET_PASS`.

This addendum changes the launch scope, not historical test results. It does not rewrite the 34-scenario report above or claim unperformed tests PASS.

### Device acceptance is now proportional to the first release

- Initial limited release requires one real physical Android phone controlled by the owner.
- The five-device Android 10–14 spread is **not** a prerequisite for the first limited launch.
- D2–D5 become `DEFERRED_POST_LAUNCH`; they are neither PASS nor initial-launch blockers.
- CI/emulator results are supplementary only. The historical QA Preview [run 51701815006](https://github.com/berkah-pos/btp/actions/runs/51701815006) covered Android 10/API 29 emulator clean-install/first-launch only; it is not physical-device acceptance.
- The primary owner-phone smoke is still **NOT_RUN / NOT_EVIDENCED** in the reviewed records. Do not claim it passed until the real device has been tested.
- Initial compatibility claims must be limited to the phone/Android version actually tested. Expand device coverage later, before claiming broad Android 10–14 support or when real usage reveals a material compatibility defect.

### Simple initial acceptance path

1. Confirm current source/CI evidence for Android and Website/Worker main; use existing test results and do not repeat the full 34-scenario suite merely to create a new report.
2. Verify the exact Production Signed APK, stable application ID, signing-certificate continuity, approved internal versionCode, SHA-256 and official company HTTPS download before customer distribution. Android signed-release job [160386401867](https://github.com/berkah-pos/btp/actions/runs/51875107201/job/160386401867) was **SKIPPED**, not PASS; no signed customer APK is claimed here.
3. Install the approved build on the one primary physical phone. Verify launch, app identity, HWID v2 availability, valid TEST licence import and the basic offline POS journey (test product/stock, one test sale, history/report, app restart and data remains local). Use existing unit tests for malformed/tampered/wrong-HWID licence rejection. Do not use customer data or create a real charge as a test.
4. Retain the existing server-side payment and licence safeguards: server-calculated price/term snapshots, authoritative provider settlement, signed/idempotent webhook and one issuance per paid order. The deployed staging E2E remains `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY`; link original evidence only and do not redeploy, re-run, send another email or create another transaction.
5. Keep the Admin Console to one Owner, existing password+TOTP/session/CSRF/lockout controls, simple config Save and basic audit. Advanced owner recovery activation, policy revision history/rollback, schedules, flags, roles and advanced dashboards are not initial-release requirements.
6. Keep POS data local. Preserve the existing backup/restore, Time Travel/RPO/RTO, Ed25519 V2 and staging completion confirmations as evidence-reconciliation-only; do not repeat those operations.
7. An authorized adult company representative separately confirms live owner-only actions, provider readiness, active Worker version/source mapping and release approval. Build/CI success is not proof of live Production acceptance.

### Current initial-launch readiness snapshot

| Initial requirement | Status in evidence reviewed | Interpretation |
|---|---|---|
| Android source/CI | `PASS` on code-equivalent SHA `678c67f...` (CI #51875107201); current main differs only by prompt-release docs | Source/quality evidence only; signed release job skipped |
| Website/Worker source/CI | `PASS` — post-merge run #51900943926, 51/51 site and 241/241 Worker tests | Source/build evidence only |
| Staging end-to-end | `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY` | Link original evidence; do not rerun |
| Primary physical phone smoke | `NOT_RUN` | One real device remains required; this is not a five-device gate |
| D2–D5 physical matrix | `DEFERRED_POST_LAUNCH` | No records required for initial limited launch; never count as PASS |
| Production Signed APK + HTTPS artifact | `NOT_EVIDENCED` | Required before customer distribution |
| Active Worker Version/source mapping and traffic | `NOT_VERIFIED` | Must be verified by the authorized release owner before live acceptance |
| Live Owner Admin/provider acceptance | `NOT_VERIFIED` | Owner-only/adult company representative action; no credentials in chat |
| Owner-confirmed backup/restore, RPO/RTO and Ed25519 V2 | `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY` | Evidence reconciliation only; no repeat |

**Decision:** the five-device requirement no longer blocks the initial single-device launch profile. The initial release is **not yet GO** because the primary-device smoke, signed customer APK/official hosting, active Worker runtime mapping and live owner/provider acceptance are not evidenced in this checkpoint. This is the honest remaining list; do not restore the five-phone blocker.

The comprehensive 34-scenario matrix remains available as the post-launch/full-compatibility record. Its prior 34/34 BLOCKED result is preserved as a historical full-matrix status and is not the decision rule for the initial limited profile.

## 18. Current-main reconciliation — 31 December 2026

This section supersedes only the dated current-main pointers and the prior current route count in earlier report summaries. Historical review snapshots and source classifications remain preserved.

| Component | Current main | Current exact evidence |
|---|---|---|
| BTP Android | `44f2d1d38c81624ae37dfc0fc62974ba2366a5b5` | PR #222 merged. Its exact head `8c4c1b12f240b55d73971ae649c77093b9a2dc3d` passed Android CI #1392, Room v1–v8 instrumentation #965, and stable required gate. Post-merge Android CI #1412 is IN_PROGRESS at this checkpoint; no post-merge PASS is claimed. |
| Website / Licensing Worker | `10e17201de9b7b3fb93ad76afadcc8e6c2219b7d` | Website CI #960 (run `52884293285`) SUCCESS on exact main: 52/52 site acceptance tests and 241/241 Worker tests. Documentation-only PR #263 and #264 are included after code snapshot `846161dc...`. |
| Worker route manifest | 36 unique method/path entries | `worker/src/index.ts` `cfbb4fa6909b1a6cfdfa113ca05b2abe48801752`; `worker/tests/index.test.mjs` `5560a853ec38ad225f697a4f627599929448b840` asserts 36 entries, uniqueness and exclusion of `GET /version.json` alias. Route test is included in 241/241 Worker tests in Website CI #960. |

The earlier 33-route record in Sections 14–15 and 26 December matrix/report references remains a historical snapshot at its recorded source SHA. Section 17 and this current-main reconciliation establish 36 as the current route count; the alias does not add a 37th manifest entry.

The 34-scenario matrix remains unchanged in acceptance disposition: **0 PASS / 0 FAIL / 34 BLOCKED**. Source classifications remain **24 PASS / 9 PARTIAL / 0 FAIL / 1 NOT_RUN**, carried forward from the prior full matrix review; this targeted refresh does not recalculate them. The source/CI result for scenario 34 remains PASS; its deployed staging evidence remains `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY` under Issue #134 comment `8029521563`. No staging operation, Production action, provider send, or acceptance test was repeated.

**No acceptance status changed and the overall Child‑07 decision remains NO-GO / BLOCKED.**

