# BERKAH POS OCDE — Phase 06 Implementation Report

**Date:** 6 December 2026  
**Phase:** 06 — Owner-Controlled Device Enrollment and Approval  
**Overall status:** **PASS WITH WARNINGS — website, Android CI and emulator instrumentation pass; physical QR and Cloudflare D1 Preview/production integration remain unverified.**

## 1. Repositories, branches and pull requests

| Repository | Branch | Pull request | Latest branch head |
|---|---|---|---|
| Website — `berkah-pos/Berkahtigaputeri` | `feat/ocde-phase-06-owner-controlled-enrollment` | [PR #40](https://github.com/berkah-pos/Berkahtigaputeri/pull/40) | `beeb2e5c4c65925fc6814f53234d9d8e0fd11903` |
| Android — `berkah-pos/btp` | `feat/ocde-phase-06-owner-controlled-enrollment` | [PR #64](https://github.com/berkah-pos/btp/pull/64) | `273b22b9c9993d8271773bc7c5e90d3cd96a4b7c` |

Both pull requests remain open. No merge, release, Cloudflare setting change or production deployment was performed. No browser automation was used.

## 2. Implemented workflow

1. Owner creates a merchant/store-scoped invitation with terminal label and intended role.
2. Control plane generates a 256-bit random token, persists only its SHA-256 hash and sets a 10-minute expiry.
3. Website shows a QR payload in the versioned form `berkahpos://enroll?v=1&token=<43-char-base64url>`, together with merchant, store, Store ID, terminal label, role and expiry. Owner can revoke an unclaimed invitation.
4. Android generates opaque device/installation IDs and a P-256 key in Android Keystore before requesting a two-minute claim challenge.
5. The pre-device challenge is persisted in `ocde_enrollment_claim_challenges`; it is deliberately not foreign-keyed to `ocde_devices`, because the device row does not exist yet. The APK signs a domain-separated claim message using the Keystore private key.
6. Claim verifies the nonce hash, expiry, invitation state, public key and signature. A transactional D1 batch consumes the invitation, inserts one `PENDING_APPROVAL` device and consumes the claim challenge. Merchant/store/role are derived from the stored invitation, not caller-supplied scope values.
7. Owner explicitly approves or denies the pending device. An Inventory Authority is assigned by a SQLite trigger in the same approval statement. A competing first-authority approval aborts. A POS Replica cannot be approved before an Inventory Authority exists and inherits the store's current authority epoch.
8. Only an approved device can request an active credential. It proves possession of its private key again. Server issues a 30-day ES256 JWS and an approved same-store public-key trust bundle. Android verifies issuer signature, pinned key ID, expiry, device/installation, merchant/store, role, protocol version and public-key fingerprint before storing the credential.
9. Status polling is also nonce- and signature-bound. Android removes local credential/trust-bundle material after the server reports REJECTED or REVOKED.

## 3. API and storage surface

**Owner/session routes:** existing `/api/ocde/login`, `logout`, `session`, merchant/store management, plus:
- `POST /api/ocde/stores/:storeId/invitations`
- `POST /api/ocde/invitations/:invitationHash/revoke`
- `POST /api/ocde/devices/:deviceId/approve`
- `POST /api/ocde/devices/:deviceId/deny`
- `POST /api/ocde/devices/:deviceId/revoke`
- Existing authority handover and administrative audit routes remain in place.

**Device routes:**
- `POST /api/ocde/device/enrollment/challenge`
- `POST /api/ocde/device/claim`
- `POST /api/ocde/device/enrollment/status-challenge`
- `POST /api/ocde/device/enrollment/status`
- `POST /api/ocde/device/challenge`
- `POST /api/ocde/device/credential`

**D1 migrations:** 0001–0004 are ordered and additive. Migration 0003 adds installation/claim binding and the distinct pre-device claim-challenge table. Migration 0004 adds atomic first-Authority approval. No Room database schema or POS operational table is added in Phase 06.

## 4. Changed source areas

**Website**
- `functions/api/ocde/[[path]].ts` — invitation, proof, claim, status, credential, approval and revocation handling.
- `migrations/0003_ocde_owner_enrollment.sql` — claim identity and pre-device challenge schema.
- `migrations/0004_ocde_atomic_authority_approval.sql` — trigger and active-installation constraint.
- `src/pages/admin/perangkat.astro` — QR invitation, Owner summary, pending approval/deny, revocation.
- `tests/ocde-enrollment.test.mjs`, `tests/ocde-admin-rbac.test.mjs`, `package.json`, `scripts/validate-site.mjs`, `.github/workflows/website.yml`.
- Privacy, API contract and Cloudflare provisioning documentation.

**Android**
- `EnrollmentProtocol.kt`, `DeviceEnrollmentManager.kt` — QR parsing, P-256 proof messages, HTTPS enrollment/status/credential client and JWS verifier.
- Existing `AndroidKeystoreDeviceKeyStore.kt` reused; private key never leaves Android Keystore.
- `BarcodeScannerDialog.kt` — QR-only mode while retaining existing barcode mode.
- `SettingsScreen.kt`, `SettingsViewModel.kt`, `PosNavigation.kt` — enrollment state and controls.
- `AndroidManifest.xml` — INTERNET permission limited in source to enrollment/status/credential HTTPS; cleartext remains disabled.
- `app/build.gradle.kts`, `.github/workflows/android-ci.yml` — public-only issuer JWK/key-ID build inputs.
- Android privacy, Data Safety, implementation and release-checklist documentation.

## 5. Verification results

### Website — PASS

Latest tested website commit: `75bee0ac4ed04bf594c2b647dc009d0ebc8ebcdb` (QR format-information coordinate correction included).

- Website CI run [#47607301558](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/47607301558): **PASS**.
- PR validation run [#47607301570](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/47607301570): **PASS**.
- Astro build and static output validation: PASS.
- GitHub Actions workflow security validation: PASS.
- `npm audit --audit-level=high`: 0 vulnerabilities.
- `npm run test:ocde-auth`: **18 tests, 18 passed, 0 failed**.
- Site validator and contrast checks: PASS.

The tested website commit includes the pre-device challenge-table correction, the QR format-information coordinate correction and current documentation. The two latest website workflows both validated that commit.

### Android — PASS (CI AND INSTRUMENTATION)

Latest Android commit: `273b22b9c9993d8271773bc7c5e90d3cd96a4b7c`.

- CI Admission Check run [#47606527003](https://github.com/berkah-pos/btp/actions/runs/47606527003): **PASS**.
- Android CI run [#47606526974](https://github.com/berkah-pos/btp/actions/runs/47606526974): **SUCCESS**.
- POS and Room Instrumentation run [#47606526992](https://github.com/berkah-pos/btp/actions/runs/47606526992): **SUCCESS** on the API 36 emulator.
- Debug JVM test report, artifact [`berkah-pos-debug-467`](https://github.com/berkah-pos/btp/actions/runs/47606526974/artifacts/15969706644): **223 tests in 28 suites, 0 failures, 0 errors, 0 skipped**. This includes `EnrollmentQrPayloadParserTest`.
- Instrumentation XML, artifact [`berkah-pos-room-migration-316`](https://github.com/berkah-pos/btp/actions/runs/47606526992/artifacts/15970265193): **112 tests, 0 failures, 0 errors, 0 skipped**. This includes POS cashier/checkout, QRIS static UI, Room database migration, repository and finance/predictive tests.
- Authentic phone screenshots were captured and validated by the same API 36 emulator workflow; artifact [`berkah-pos-phone-screenshots-316`](https://github.com/berkah-pos/btp/actions/runs/47606526992/artifacts/15970305024).
- Gradle quality tasks: `testDebugUnitTest`, `compileDebugAndroidTestKotlin`, `lintDebug`, `assembleDebug`, `assembleQa` and `:app:bundleRelease`: **BUILD SUCCESSFUL**.
- Lint: **0 errors**, 16 warnings and 1 hint. Warnings include target SDK/toolchain/dependency update recommendations and KTX suggestions; they do not fail the configured lint gate.
- Release-variant merged manifest capture: PASS. It contains `CAMERA`, `INTERNET`, the existing dynamic-receiver permission and `ACCESS_NETWORK_STATE`; `usesCleartextTraffic=false`.
- Release runtime dependency inventory: no OkHttp, Retrofit, Ktor, Firebase, Crashlytics, analytics, Play Services, Apache HttpClient or Volley coordinate was found.
- Debug APK 16 KB alignment and unsigned release AAB validation/16 KB alignment: PASS. The AAB upload step was skipped by the PR workflow condition; no signed/distributable AAB or Play upload is claimed.
- An earlier Android attempt caught a missing Compose `remember` import in `PosNavigation.kt`; that import is present in the successful Android CI commit.

### Local SQLite schema smoke check — PASS, limited scope

A local Python `sqlite3` in-memory smoke check with foreign-key enforcement enabled applied the Phase 06 DDL against a compatible control-plane base schema:
- Pre-device claim challenge insert without an `ocde_devices` row: PASS.
- First Inventory Authority trigger sets store pointer and epoch to 1: PASS.
- A second competing first-authority approval raises `OCDE_AUTHORITY_CONFLICT`; second device remains pending: PASS.

This is a local SQLite smoke check, **not** a deployed Cloudflare D1 integration test and not proof that migrations 0001–0004 have been applied to Preview or Production.

## 6. PASS / WARN / FAIL summary

| Area | Result | Evidence / limitation |
|---|---|---|
| Owner-scoped invitation and QR source | PASS | Website CI and tests pass |
| Invitation expiry/revocation/replay protection | PASS | Regression tests pass |
| Claim proof and merchant/store binding | PASS | Regression tests pass |
| Pending approval and credential gating | PASS | Regression tests pass |
| First Authority approval race | PASS (local SQLite smoke) | Actual D1 Preview race test still required |
| Pre-device challenge foreign-key ordering | PASS (local SQLite smoke) | Actual D1 Preview test still required |
| Website build/security/site validation | PASS | Runs #47607301558 and #47607301570 |
| Android compile/unit/lint/debug build | PASS | Run #47606526974; 223 JVM tests, 0 fail; lint 0 errors (16 warnings, 1 hint) |
| Android emulator/Room instrumentation | PASS | Run #47606526992; 112 tests, 0 failed |
| Physical-device QR scan and live claim | WARN | Not performed |
| QR encoder independent decode validation | WARN | Generated QR not yet checked using an independent decoder or physical camera |
| Cloudflare D1 binding/migrations/secrets/admin provisioning | WARN / BLOCKED | Not configured or verified |
| Cross-language ES256 credential issue-and-verify against D1 Preview | WARN / BLOCKED | Not performed |
| Production enrollment availability | FAIL / NOT ENABLED | Infrastructure and live integration gates remain |

## 7. Privacy and security boundary

- Android `INTERNET` is requested for HTTPS enrollment, status and credential operations only. This is an explicit Phase 06 scope change.
- No POS, sales, product, stock, purchase, customer, QRIS, expense, profit, receipt, backup or prediction data is sent to the website control plane.
- Private P-256 terminal keys are held by Android Keystore and are never exported.
- Website stores administrative identity, merchant/store/device metadata, public-key/fingerprint metadata, invitation/nonce hashes, credential and audit data only.
- Website is not a stock-sync relay. Inventory data transport remains local-network work and is not implemented in Phase 06.
- Public issuer JWK/key ID must match the Cloudflare private issuer key. The Android client intentionally fails closed when public verification configuration is absent or mismatched.
- Play Console Data Safety must be reviewed for the minimal enrollment metadata against the final release binary. The previous “no data transmitted” declaration must not be reused unchanged.

## 8. Production provisioning blockers

Before enabling enrollment on Preview/Production, the infrastructure owner must:
1. Create the dedicated D1 database and apply migrations 0001–0004 in order.
2. Bind Pages `DB` in Preview and Production.
3. Generate a P-256 issuer keypair; put the private JWK only in Cloudflare secret `OCDE_ISSUER_PRIVATE_JWK_JSON`.
4. Set `OCDE_ISSUER_KEY_ID` in Pages and matching public-only `BTP_OCDE_ISSUER_PUBLIC_JWK` plus `BTP_OCDE_ISSUER_KEY_ID` as Android build variables.
5. Bootstrap the first platform administrator and immediately remove the one-time bootstrap secret.
6. Run API-level tests against provisioned Preview D1, then scan QR with a real Android device and verify claim → Owner approval → signed credential → status/revocation.
7. Complete Play Console Data Safety re-review against the exact final release manifest and app behavior.

No secrets, D1 settings, administrator credentials or production environment configuration were changed during source implementation.

## 9. Phase 07 gate

**Phase 07 is not started by this change.** Do not treat Phase 06 source completion as authorization to enable LAN inventory exchange. Phase 07 may proceed only after:
- latest Android CI and Room instrumentation are green;
- QR is independently decoded and a physical Android enrollment flow succeeds;
- Preview D1 migrations and end-to-end ES256 issuance/verification are proven;
- revocation and authority epoch behavior are confirmed against Preview;
- INTERNET permission and privacy/Data Safety wording are checked against the exact release variant.

No stock/transaction sync, Android LAN transport, outbox/inbox, ledger or checkout saga was implemented in Phase 06.
