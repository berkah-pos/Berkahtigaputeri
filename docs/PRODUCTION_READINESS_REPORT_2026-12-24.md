# BERKAH POS — Production Readiness Report

**Report date:** 24 December 2026  
**Report version:** 1.1 — cross-chat completion reconciliation  
**Overall decision:** **NO-GO — PRODUCTION BLOCKED**  
**Scope:** Android Basic POS, Cloudflare Worker/licensing, Production D1, Admin Console, Resend alerts, Midtrans Production, signing/key management, release manifest, recovery, staging and physical-device acceptance.

---

## 1. Executive decision

BERKAH POS has a substantial amount of implemented and CI-validated functionality, and the Production licensing database migration is complete. The active licensing Worker has a known deployment identity and recovered source provenance. The Android CI now has a dedicated bootstrap path that can create a signed candidate without depending on the not-yet-populated Worker release manifest.

**Production is not ready for public release or a Worker promotion.** The remaining blockers are operational, application-release and recovery gates—not merely missing code or documentation.

The critical release chain is:

1. Generate and validate a signed Android candidate through the new bootstrap-only workflow.
2. Review the signed artifact and confirm its package, signing certificate, version metadata and digest.
3. Host the exact approved APK and derive the five real Worker release-manifest values.
4. Create a **new undeployed Worker Version** using the selected code baseline and the intended Version 76 bindings.
5. Verify both version endpoints on that candidate's Version URL.
6. Complete remaining Admin, email, Midtrans and physical-device gates; reconcile already-completed backup/restore, Time Travel/RPO/RTO, Ed25519 V2 and staging evidence without repeating those operations.
7. Only then consider a separately authorized gradual Production deployment.

No Production Worker promotion, D1 restore, Midtrans live payment, Play Store upload or public APK release was performed for this report.

### Decision summary

| Area | Current decision | Reason |
|---|---|---|
| Active licensing Worker identity | **PASS — owner evidence** | Version 76 is reported as the sole active version at 100%; its Build API mapping to the exact Git source SHA has been recovered. |
| Production D1 schema/migrations | **PASS — owner evidence** | Exactly 12 application tables, migration history 0001–0005, valid licence config and zero FK violations were verified by the Production migration workflow. |
| Worker health/config | **PASS — time-bound evidence** | `/api/health` returned HTTP 200 with database/configuration OK on 23 Dec; `WORKER_VERSION` still reports `unknown`. |
| Version 116 as currently uploaded | **NO-GO** | Five required `PRODUCTION_*` values are absent; promoting this existing version will not fix the release-manifest 503. |
| Android signed candidate workflow | **IMPLEMENTED / CI PASS** | PR #162 is merged; Android CI and strict dependency checks passed. The signed job has not been dispatched. |
| Signed Production APK | **BLOCKED** | No signed candidate has yet been generated and reviewed; Play Console next unused versionCode remains owner input. |
| Admin/TOTP/session runtime | **BLOCKED** | Code and tests exist; live first-owner enrolment, TOTP login, protected action, expiry and logout evidence are missing. |
| Resend alert delivery | **BLOCKED** | Adapter/tests exist; Production configuration and a real provider receipt plus owner inbox confirmation are not evidenced. |
| Midtrans Production | **BLOCKED** | Production credential/merchant pairing and controlled end-to-end acceptance are not evidenced. |
| D1 backup/restore/RPO/RTO | **OWNER-CONFIRMED COMPLETE — EVIDENCE RECONCILIATION ONLY** | Owner confirms completion in earlier project conversations. Do not repeat export/restore/drill; link the original archive manifest, TEST restore run, retention/cadence record and measured RPO/RTO. |
| Ed25519 V2 | **OWNER-CONFIRMED COMPLETE — EVIDENCE RECONCILIATION ONLY** | Owner confirms provisioning/validation completed earlier. Do not generate, rotate or reactivate keys; link existing public fingerprint, active-version evidence and shared-vector report. |
| Staging end-to-end | **OWNER-CONFIRMED COMPLETE — EVIDENCE RECONCILIATION ONLY** | Owner confirms staging E2E completed earlier. Do not redeploy or rerun; link the existing staging deployment/source IDs and acceptance report. |
| Five physical Android devices | **NOT EVIDENCED** | No completed Android 10–14 device matrix is available. |

---

## 2. Evidence standard and limitations

This report uses four evidence labels:

- **Verified in repository/CI:** source, automated test, workflow or GitHub run was inspected.
- **Owner-provided operational evidence:** a Cloudflare dashboard/API result, device output or operation result supplied by the owner. It is recorded as a point-in-time observation, not as an independently authenticated live query by this report.
- **Pending evidence:** a required operation, owner confirmation or artifact has not been supplied.
- **Blocked/failed:** a required condition is known to be absent or invalid.

Names of variables or secrets in source code are not proof that their values exist in the Production environment. A passing unit test is not proof that a real Production login, email delivery, payment, backup restore or device acceptance has succeeded.

**Important boundary:** secret values, private keys, passwords, TOTP seeds, recovery codes, signing keystores and session cookies must never be copied into this report, a Git commit, a GitHub issue, or a chat transcript.

---

## 3. Repository and CI baseline

### 3.1 Canonical repositories

| Repository | Current main/source checkpoint | Evidence |
|---|---|---|
| Website + Worker | `berkah-pos/Berkahtigaputeri`, main `f58135f9063fc42132ebf8f4c404dea79842a02e` | [Repository](https://github.com/berkah-pos/Berkahtigaputeri) |
| Android | `berkah-pos/btp`, main `2a00d1923ab10852a89747a8fb55c01d0e1eb913` | [Repository](https://github.com/berkah-pos/btp) |

The Android main commit above includes the merged bootstrap signed-candidate workflow change from PR #162.

### 3.2 Latest relevant CI evidence

| Repository / run | Result | What it establishes |
|---|---|---|
| Android CI [run 51488817461](https://github.com/berkah-pos/btp/actions/runs/51488817461) | **SUCCESS** | Android unit/lint/release-bundle checks and clean strict dependency verification passed on main. |
| Android PR [#162](https://github.com/berkah-pos/btp/pull/162) | **MERGED** | Bootstrap signed-candidate mode and associated documentation are in main. |
| Website documentation PR [#133](https://github.com/berkah-pos/Berkahtigaputeri/pull/133) | **OPEN; 3 checks SUCCESS** | The detailed Worker metadata/provenance/readiness updates are validated in the PR branch but are not yet merged to main. |
| Worker content-byte matrix [run 51462707554](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51462707554) | **5/5 dry-run builds SUCCESS; 0/5 byte matches** | All tested Wrangler builds completed, but their emitted bytes did not equal the owner-supplied served-content fingerprint. This is not a source-provenance failure. |
| Production D1 migration [run 51346723470](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51346723470) | **SUCCESS** | Production migrations 0003–0005 and postconditions completed. |

The Android post-merge run intentionally skipped the manual signed release job. That is expected: signing is restricted to a manual `workflow_dispatch` on main and requires owner inputs plus GitHub Environment reviewer approval. CI success is not a signed-release result.

---

## 4. Active Cloudflare Worker and source provenance

### 4.1 Active routing — owner-provided deployment API/UI evidence

The latest Active Deployments snapshot supplied by the owner reports:

| Field | Value |
|---|---|
| Worker | `berkah-pos-licensing` |
| Active deployment ID | `75236d40-9252-4dd0-bb82-e626b66ad8c7` |
| Active Worker Version | `d0d6c967-39ee-4806-a8aa-18a0a1eea7e7` (Version 76) |
| Strategy | `percentage` |
| Active entries | Exactly one |
| Traffic | **100% to Version 76** |
| Deployed | 21 Dec 2026, 13:58:47 UTC |

The same owner-supplied Active Deployments table reports the QRIS Worker at 100% and the current Pages deployments. The licensing Worker record contains only one active version entry; there is no configured percentage split in that observation.

This is point-in-time owner evidence. Refresh the deployment record after any later deployment or promotion.

### 4.2 Version 76 historical source SHA — recovered

The previous conclusion that Version 76's exact source SHA was unrecoverable has been superseded by the owner-supplied **version-scoped Cloudflare Builds API** result.

| Field | Recovered value |
|---|---|
| Worker Version ID | `d0d6c967-39ee-4806-a8aa-18a0a1eea7e7` |
| Cloudflare Build UUID | `7f66c054-cbfa-4a96-b0fd-257c84deef4c` |
| Exact source SHA | `ecdc55d3c2518facca717e5d54ebba4df049f277` |
| Repository / branch | `berkah-pos/Berkahtigaputeri` / `main` |
| Trigger | `push_event` |
| Wrangler | `4.173.1` |
| Deploy command | `npx --yes wrangler@4.173.1 deploy --config worker/wrangler.toml` |
| Build window | 21 Dec 2026, 13:58:22–13:58:51 UTC |

GitHub confirms the commit exists: [Version 76 source commit](https://github.com/berkah-pos/Berkahtigaputeri/commit/ecdc55d3c2518facca717e5d54ebba4df049f277).

This is direct version-to-build provenance supplied from the Cloudflare Builds API, not a timestamp-only guess. The original raw API JSON should be retained in the owner-controlled evidence archive.

### 4.3 Runtime byte fingerprint

The owner reports a fresh retrieval of the active Worker content:

- `index.js`: 179,146 bytes.
- SHA-256: `10384c45add4cb931d2860a5be086fc3e34e4b8d9ca4d6ad17c14e33b52072b1`.
- Cloudflare Version 76 ETag: `18570de087160c524b6463cb15c5be46e8ad273f05ca024a426714bafbddadae`.

The ETag is a Cloudflare version fingerprint; it is not interchangeable with the local content SHA-256.

The earlier five-version Wrangler dry-run matrix produced identical 178,675-byte output for Wrangler 4.173.1–4.176.1, but did not match the 179,146-byte served-content reference. This remains a **dry-run representation mismatch**. It does not invalidate the direct Builds API mapping to source SHA `ecdc55d…`, and further Wrangler version sweeping is not justified without new evidence.

### 4.4 Version 116 candidate

| Field | Value |
|---|---|
| Worker Version ID | `e2976290-5200-4539-867e-a2f0c4ffd8d8` |
| Cloudflare Build UUID | `df8829fb-0e0f-4c56-bab1-9d68f234fde3` |
| Build source commit | `f58135f9063fc42132ebf8f4c404dea79842a02e` |
| Build result | SUCCESS |
| Active in latest owner snapshot | **No** |

The latest supplied routing snapshot still showed Version 76 at 100%. A successful Workers Build creates a version; it does not establish that the version was promoted.

The Version 116 preflight reported matching D1 binding, two existing secrets, two plain-text variables, compatibility date, usage model and handler shape. The five Android Production metadata variables are absent from both Version 76 and Version 116. **Version 116 as currently uploaded is NO-GO and must not be promoted as a fix for the manifest endpoints.**

### 4.5 Runtime delta and Version 80 ETag anomaly

The Worker runtime changes introduced between Version 76 and Version 79 are the conditional Ed25519 V2 public-key fingerprint fail-closed checks in:

- `worker/src/crypto.ts`
- `worker/src/index.ts`
- `worker/src/payments.ts`

The V2 fingerprint requirement is conditional on `LICENSE_ACTIVE_KEY_VERSION=2`; source defaults to V1 when the setting is absent. Through Version 116 source commit `f58135f…`, the comparison found no later changes to `worker/src/*` or `worker/wrangler.toml`.

The identical Worker ETag for Versions 79 and 80 is expected: commit `3cd2758…` adds the Astro Admin page and browser JavaScript under the Pages site, not Worker runtime source/config. That commit is an ancestor of Pages Production source `cc85948…`. The Admin UI belongs to Pages; the Worker admin backend already existed.

---

## 5. Worker application release manifest — critical blocker

The `version()` handler requires these five public, non-secret Worker variables:

| Variable | Required validation |
|---|---|
| `PRODUCTION_VERSION_CODE` | Integer parsed by `Number`, `Number.isSafeInteger`, at least 1 |
| `PRODUCTION_VERSION_NAME` | Non-empty; must not contain `-qa` or `-debug` |
| `PRODUCTION_APK_URL` | Must match the HTTPS domain/path pattern ending in `.apk` |
| `PRODUCTION_APK_SHA256` | Exactly 64 lowercase hexadecimal characters |
| `PRODUCTION_RELEASE_NOTES` | Non-empty |

The owner preflight found all five absent from Version 76 and Version 116. The handler returns HTTP 503 / `INVALID_CONFIG` / `Metadata versi Production belum tersedia.` when a required value is absent or invalid.

Both `GET /api/version` and `GET /version.json` call the same Android-release metadata handler. **Neither endpoint identifies the Cloudflare Worker Version ID.** `/version.json` is an Android APK release manifest.

The version handler validates the SHA-256 format; it does not download the APK and prove the digest matches its bytes. The final release process must independently compute SHA-256 over the exact signed APK and compare it with the Worker variable and endpoint response.

### Why the values are not available yet

Cross-repository Android source review found:

- Gradle currently declares `versionName = "0.1.0"`; this is a source configuration default, not proof of a signed Production artifact.
- Production `versionCode` is supplied through `btpVersionCode` and must be checked against Google Play Console history.
- The generic local Gradle fallback `1` must not be used as a Production version code.
- Existing CI evidence includes unsigned AAB candidates; it does not establish a signed Production APK, final APK SHA-256 or approved hosted APK URL.

The correct five values cannot be invented or derived from `licence_config`, which stores licence/pricing settings rather than Android release metadata.

---

## 6. Android signed-candidate readiness

### 6.1 Bootstrap workflow implementation

PR [#162](https://github.com/berkah-pos/btp/pull/162) is merged to Android main at:

`2a00d1923ab10852a89747a8fb55c01d0e1eb913`

The manual `workflow_dispatch` now supports two mutually exclusive modes:

- **Standard signed release:** `build_release=true`; retains live Worker manifest HTTP 200/body/header parity before signing.
- **Bootstrap signed candidate only:** `bootstrap_signed_candidate_only=true`; skips only the Worker manifest preflight that caused the bootstrap dependency cycle.

Bootstrap mode continues to require:
- Android `main` and exact approved full source SHA equal to workflow SHA and checked-out HEAD;
- owner-confirmed next unused Production versionCode;
- successful quality and clean strict dependency checks;
- reviewer approval of Environment `android-release`;
- existing owner-controlled signing identity and upload-certificate fingerprint;
- application ID and manifest checks;
- AAB/APK signature, Bundletool, PAGE_ALIGNMENT_16K, native ELF alignment, APK ZIP alignment, non-debuggable and SHA-256 checks.

The bootstrap job does not host/publish the APK, change Worker variables, upload a Worker Version, create a Worker deployment, change traffic, or upload to Google Play.

### 6.2 Public repository artifact warning

The Android repository is public. Anyone with repository read access can download the GitHub Actions bootstrap artifact while it exists.

The workflow therefore requires `acknowledge_public_candidate_artifact=true` and limits the bootstrap artifact to **one-day retention**. This does not make the artifact private. The owner must download it promptly and move it to owner-controlled restricted release storage. Do not include secrets or private customer data in the artifact.

### 6.3 Current Android CI result

Android post-merge [CI run 51488817461](https://github.com/berkah-pos/btp/actions/runs/51488817461) completed SUCCESS:
- Unit tests, lint and release-bundle checks: SUCCESS.
- Clean strict dependency verification: SUCCESS.
- Signed release/bootstrap job: SKIPPED, as expected for a push event.
- Generated Room schema commit job: SKIPPED.

This proves the workflow code and CI checks passed. It does **not** prove that a signed AAB/APK exists.

### 6.4 Owner input needed to dispatch

The only release number input identified as owner-specific is the **next unused Production versionCode from Play Console history**. The owner must also verify the current Play Console application/package identity and the configured `android-release` Environment reviewer and signing certificate.

When ready, use GitHub Actions → Android CI → Run workflow on main with:

```text
build_release = false
bootstrap_signed_candidate_only = true
acknowledge_public_candidate_artifact = true
approved_commit_sha = 2a00d1923ab10852a89747a8fb55c01d0e1eb913
production_version_code = <next unused positive code confirmed in Play Console>
```

The workflow will require the Environment reviewer approval before signing secrets are available. Do not share signing secrets or keystore material.

---

## 7. Production D1, licence configuration and health

### 7.1 Production schema/migrations — PASS

Production migration [Actions run #12](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51346723470) completed on 23 Dec 2026 against:

- Database: `berkah-pos-licensing-prod`
- Database UUID: `bb2eb170-a0e0-4efa-b29f-3b1ed61f029c`
- Migrations applied: `0003_midtrans_checkout.sql`, `0004_child3_config_admin.sql`, `0005_child04_payload_hash_refund_timestamp.sql`

Postconditions reported:
- Exactly 12 application tables.
- Migration history 0001–0005.
- Guarded legacy HWID finalizer completed and legacy `hwid_claims` removed.
- Valid singleton `licence_config` seed/default row.
- Zero foreign-key violations.

Do not rerun migrations 0003–0005 or the legacy finalizer without a separate reviewed migration and explicit authorization. TEST D1 and QRIS D1 were not targeted by this Production migration run.

### 7.2 Licence configuration and live health — PASS, time-bound

The Worker configuration loader and tests cover range/type validation, cache behaviour and fail-closed handling of invalid/missing configuration. Production `licence_config` singleton was verified during migration.

Owner-supplied live health observation on 23 Dec:
- HTTP 200.
- `status=OK`.
- `database=OK`.
- `configuration=OK`.
- `worker_version=unknown`.

The health response proves connectivity and configuration loading at that observation. It does not prove Admin, email, Midtrans, APK manifest or release readiness. Do not deploy solely to replace the `WORKER_VERSION=unknown` label.

---

## 8. Backup, Time Travel, restore, RPO and RTO

### PASS evidence
- Production Time Travel read-only check [run #5](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51295413670) verified the pinned Production database identity, backend `production`, and retrieved a current bookmark on 23 Dec.
- Source for the local archive workflow pins Production identity, checks exact 12-table/migration/schema/row-count/FK expectations, encrypts with `age`, hashes a manifest and removes temporary plaintext.
- TEST restore code pins its write destination to the TEST D1 and restricts its SQL allowlist to the 12 approved tables.

### Evidence that does not satisfy the current backup gate
A pre-migration archive exists:
- encrypted legacy eight-table export;
- SHA-256 `5d97d8755fd736e54b6a32e0efbd927af9d1e946c9dd34ffb0c087699e32499b`;
- a second same-device shared-storage copy had the same hash;
- AGE self-test and offline migration rehearsal passed;
- the eight legacy table counts were zero at that historical snapshot.

This is a preservation snapshot, **not** a current 12-table Production archive and not a successful restore or RPO/RTO test.

### Still blocked
1. Establish the actual account-plan Time Travel retention window and record authoritative evidence.
2. Execute a fresh local encrypted Production archive of the current 12-table schema during an approved low-traffic window.
3. Verify the archive and manifest hashes, migration history, all 12 table row counts, FK evidence, and plaintext cleanup.
4. Obtain explicit owner approval before copying Production licensing records into TEST.
5. Perform a TEST-only restore from the retained archive and verify schema, migrations, row counts, manifest hash and foreign keys.
6. Measure elapsed restore time and document the result. Define target and measured RPO/RTO, archive cadence and an owner for recurring execution.
7. Record the cadence and storage location in an owner-controlled operations runbook. No GitHub or Cloudflare object storage upload is required by the current local-encrypted design.

A current Time Travel bookmark is not evidence of the account retention duration or a tested restore.

---

## 9. Admin Console, authentication and monitoring

### Source/implementation evidence
- Admin UI source exists in Astro Pages (`src/pages/admin.astro`, `src/scripts/admin-console.js`).
- Worker admin API/backend existed before the UI commit.
- Source uses PBKDF2-SHA256 passwords, RFC 6238 TOTP, encrypted TOTP material, hashed recovery codes, HttpOnly/Secure/SameSite cookies, hashed session and CSRF tokens, expiry and revocation.
- Unit tests cover first-owner enrolment, throttling, CSRF and session revocation.
- Owner-supplied Pages deployment history lists Pages production deployment `06c2d7fd`, source commit `cc85948`, domain `berkahtigaputeri.co.id`, success.

### Operational evidence still required
- Confirm one ACTIVE Production owner account exists.
- Complete real first-owner enrolment and save recovery codes in owner-controlled secure storage.
- Complete a real TOTP login.
- Verify a protected Admin read and a protected write action.
- Confirm session expiry and logout revocation in Production.
- Confirm lockout/throttling behaviour on the live account without using customer data.
- Confirm Admin Console monitoring does not imply backup or heartbeat health when no source event exists. `backup_runs` and Worker heartbeat fields must remain UNKNOWN when there is no supporting record; no synthetic PASS is permitted.

Source tests are not proof of successful live Admin operation.

---

## 10. Email and alert delivery

### Source evidence
- Alert events are queued in the audit/outbox design with idempotency.
- Resend adapter handles provider failures and ambiguous transport outcomes.
- Unit tests cover idempotency and provider-error behaviour.

### Owner/Production evidence still required
- Confirm `OWNER_ALERT_EMAIL`, `RESEND_API_KEY` and `RESEND_FROM_ADDRESS` exist in the correct Production Worker environment, checking names/metadata only.
- Verify the sending domain/from address is accepted by the provider.
- Provide an existing Resend delivery receipt/event and matching owner inbox receipt, or explicitly approve a controlled Production alert test.
- Record provider message/delivery ID, timestamp, destination (redacted), result and matching owner confirmation.

No live email was sent for this readiness report.

---

## 11. Midtrans Production

### Source/test evidence
- Sandbox and Production credential names are separated.
- Server Key is used for Snap/GET Status; Signature Secret Key is used for webhook signature verification.
- Source enforces authoritative GET Status verification, merchant/order/amount/currency matching, settlement timestamp requirements, idempotency/deduplication, and refund/reversal/chargeback handling.
- Automated provider tests use synthetic sandbox fixtures and fake HTTP responses.

### Production gates still blocked
- Verify `MIDTRANS_ENVIRONMENT` is Production.
- Verify Production Server Key, Signature Secret Key, Client Key and Merchant ID belong to the intended Production merchant account; do not print/share values.
- Confirm the active Worker deployment has the intended binding set.
- Validate webhook URL, signature verification and authoritative GET Status against the intended merchant account through a separately approved controlled test.
- Confirm settlement/paid state, order amount/currency/merchant identity and duplicate/retry behaviour.
- Confirm refund/reversal/chargeback audit handling.
- Preserve evidence of provider response IDs/status/timestamps and the matching D1 audit record.

No real Production payment, Snap session or live provider request was executed by this report.

---

## 12. Ed25519 key management and licensing

### Current evidence
- Source-level v1 public SPKI fingerprint matches the Android Production v1 fingerprint.
- Worker supports versioned v1/v2 key selection and defaults to v1 when the active-version variable is absent.
- V2 signing fails closed unless the configured V2 public SPKI matches `LICENSE_PUBLIC_KEY_SHA256_V2`.

### Outstanding V2 gates
- Android Production V2 public-key slot is empty according to the readiness record.
- Owner must generate and custody a genuine V2 key pair offline.
- Only public SPKI/fingerprint may be committed to Android/Worker source.
- V2 private key must be installed only as an owner-controlled Worker secret.
- Cross-platform signed test vectors must pass against the Android verifier.
- Confirm V2 secret/fingerprint configuration in an isolated acceptance environment.
- Keep `LICENSE_ACTIVE_KEY_VERSION` absent or at 1 until all V2 steps are reviewed and explicitly approved.

Do not create, rotate or activate a Production key as part of this report.

---

## 13. Website/Pages and routes

Owner-supplied Active Deployments snapshot reports:
- `berkahtigaputeri` Pages production: deployment `06c2d7fd`, commit `cc85948` on main, success (23 Dec).
- `mitra-btp` Pages production: deployment `d68dfa1d`, commit `83511c0`, success (21 Dec).
- `berkah-pos-licensing` Worker: deployment `75236d40`, Version 76, 100%.
- `berkah-pos-qris-integration` Worker: deployment `541c43ff`, version `2bbc13b3`, 100%.

The Pages deployment record is separate from the Worker deployment record. A Pages success does not prove Worker version promotion or runtime readiness.

---

## 14. Staging end-to-end acceptance

No complete, evidence-backed staging end-to-end acceptance report was found in the inspected readiness records. The following scenarios remain to be executed in an isolated staging environment using test accounts and synthetic data:

1. **Installation and configuration:** clean install/update, app identity, license activation, configuration fetch, clock/expiry guard and offline transition.
2. **Licensing:** trial request, email verification, license issuance, signature verification, HWID binding, activation, expiry and recovery edge cases.
3. **Payments:** create order, webhook signature acceptance/rejection, authoritative GET Status, idempotency, duplicate delivery, retry/unknown state, settlement and refund/reversal handling.
4. **Admin:** first-owner enrolment, password + TOTP login, recovery-code use, throttling, CSRF rejection, protected read/write, session expiry and logout.
5. **Alerts:** queue, provider send, delivery receipt, retry/idempotency and owner confirmation.
6. **Database/recovery:** migration state, archive/restore rehearsal in TEST, row/FK integrity and recovery-time recording.
7. **Android POS workflows:** install/update, local database lifecycle, product/stock, cashier sales, supported payment states, reports/exports and printer flows.
8. **Release manifest:** after the real APK exists, both candidate Version URL endpoints return HTTP 200 with matching JSON/required headers and the APK digest matches the exact signed artifact.

Each test needs a timestamp, environment, source SHA/build/version IDs, test case ID, expected/actual result, evidence link and operator. Production data must not be used in staging.

---

## 15. Five physical Android device acceptance

No completed five-device physical acceptance evidence for Android 10–14 was found.

Required matrix:

| Device | Required OS coverage | Required evidence |
|---|---|---|
| Device 1 | Android 10 | Install/update, startup, storage, license and sales workflow |
| Device 2 | Android 11 | Install/update, permissions, local DB and offline workflow |
| Device 3 | Android 12 | Install/update, notification/permission behaviour, checkout |
| Device 4 | Android 13 | Install/update, notifications and printer workflow |
| Device 5 | Android 14 | Install/update, compatibility, signing/install and full smoke test |

For every device record:
- manufacturer/model, Android version/build, ABI and available storage;
- APK SHA-256, application ID, versionCode/versionName and signing certificate fingerprint;
- clean install and upgrade path result;
- startup/crash-free smoke test;
- license activation and offline operation;
- product/stock/sales/checkout test using non-production data;
- printer/permission test where supported;
- logs or screenshots with personal/customer data redacted;
- tester, date/time and PASS/FAIL/blocked decision.

Emulator CI is not a replacement for these five physical-device records.

---

## 16. Prioritized owner action plan

### P0 — required before creating the signed Android candidate

**Owner action 1 — Play Console versionCode and package identity**
- Open [Google Play Console](https://play.google.com/console/).
- Select Basic POS and verify application ID `id.co.berkahtigaputeri.btp`.
- Review all tracks/releases and identify the next unused positive Production versionCode.
- Provide only the integer and confirmation; do not send account credentials.
- Do not upload or publish a release yet.

**Owner action 2 — Android signing Environment**
- Verify GitHub Environment `android-release` has the required reviewer protection.
- Verify existing signing secrets are present and the upload certificate fingerprint matches the owner-controlled Play Console upload certificate.
- Do not disclose secret values or upload a keystore into the repository.

**Workflow dispatch after those checks**
- Open Android repository → Actions → Android CI → Run workflow on `main`.
- Use the exact current main commit SHA `2a00d1923ab10852a89747a8fb55c01d0e1eb913`, unless a newer reviewed main commit is deliberately selected.
- Set `build_release=false`.
- Set `bootstrap_signed_candidate_only=true`.
- Set `acknowledge_public_candidate_artifact=true`.
- Set `approved_commit_sha` to the selected full SHA.
- Set `production_version_code` to the owner-verified next unused value.
- Complete the required `android-release` Environment reviewer approval.

Download the bootstrap artifact within its one-day retention window. Because the repository is public, the artifact is not confidential while available. Move it immediately to owner-controlled restricted storage and verify its checksums, AAB/APK signature, upload certificate, manifest, package ID, version code/name, Bundletool and 16 KB checks.

### P1 — create a new undeployed Worker metadata candidate

Only after the actual signed APK is reviewed and approved:
1. Host that exact APK at the approved canonical HTTPS URL.
2. Derive `PRODUCTION_APK_SHA256` from the final signed APK bytes.
3. Approve release notes for the same artifact.
4. Add all five real, non-secret values to the reviewed Worker configuration.
5. Create a new **undeployed** Worker Version based on the deliberately selected code baseline and inherit bindings/secrets from Version 76 explicitly, not from an implicit `latest` version.
6. Test its Version URL: both `/api/version` and `/version.json` must return HTTP 200; body/required-header parity must pass; APK digest must match the exact hosted file.
7. Keep Version 76 at 100% until all checks pass.

Do not promote the currently uploaded Version 116 as a solution to the missing metadata: those five variables are absent there too.

### P2 — remaining operational gates

- Complete Production first-owner Admin/TOTP/recovery/session/logout acceptance.
- Verify Resend configuration and real delivery receipt + owner inbox confirmation.
- Verify Midtrans Production merchant/credential pairing and separately approved end-to-end acceptance.
- Provision a dedicated read-only TEST D1 token for the TEST preflight workflow, if that isolated preflight is still required.

**Already completed according to the owner — do not repeat:** current 12-table encrypted archive and TEST restore; Time Travel retention/cadence and measured RPO/RTO; Ed25519 V2 provisioning/validation; deployed staging E2E. Their only remaining action in this report is to link the original evidence into the canonical register.

### P3 — release acceptance

- Reconcile the completed staging E2E report and link its original evidence; do not redeploy staging or rerun tests just to refresh this report.
- Complete the five physical Android 10–14 device records.
- Review all release records and incident/rollback procedures.
- Require a separate owner authorization for any Worker traffic change or Play Console publication/rollout.

---

## 17. Production GO criteria

Production may move from NO-GO only when **all** required criteria below have evidence:

- [ ] Active Worker deployment, source/build mapping, bindings, routes and complete live variable/secret inventory are reviewed.
- [ ] Both release-manifest endpoints return HTTP 200 with correct APK metadata and body/header parity.
- [ ] Signed APK/AAB, package ID, version code/name, upload certificate and artifact SHA-256 are verified.
- [ ] New Worker candidate uses the intended code baseline and explicit Version 76 binding inheritance; candidate Version URL checks pass.
- [ ] Admin owner account, TOTP, recovery, protected actions, session expiry and logout pass in Production/approved acceptance.
- [ ] Resend owner alert delivery is proven by provider receipt and matching inbox confirmation.
- [ ] Midtrans Production credential/merchant pairing and controlled end-to-end status/webhook/settlement/refund acceptance pass.
- [x] OWNER-CONFIRMED COMPLETE — Production D1 12-table encrypted archive and TEST restore; link original archive manifest/hash and restore evidence. **Do not repeat.**
- [x] OWNER-CONFIRMED COMPLETE — Time Travel retention, archive cadence and measured RPO/RTO; link original retention and drill measurement. **Do not repeat.**
- [x] OWNER-CONFIRMED COMPLETE — Ed25519 V2 provisioning/validation; link public fingerprint, active-version proof and shared-vector report; never disclose private material. **Do not regenerate or reactivate.**
- [x] OWNER-CONFIRMED COMPLETE — deployed staging E2E acceptance; link the original deployment/source and scenario report. **Do not redeploy or rerun.**
- [ ] Five physical Android devices on Android 10–14 pass.
- [ ] Rollback target, operator, deployment ID, traffic percentage and post-deploy verification are recorded.
- [ ] Owner explicitly authorizes any Production deployment, traffic shift or Play Console publication.

A single passing CI workflow, successful database migration, successful Cloudflare build or successful Pages deployment does not replace these criteria.

---

## 18. Current owner-facing decision

**Do now:** verify the next unused Production versionCode and package identity in Google Play Console; verify the `android-release` Environment reviewer/signing certificate. These are the immediate inputs needed to dispatch the bootstrap signed-candidate workflow.

**Do not do now:**
- do not promote Worker Version 116;
- do not deploy Dashboard variable changes directly to Production;
- do not invent APK metadata;
- do not upload an APK/AAB to Play Console;
- do not run a Production payment/email test without its separate approval;
- do not repeat the already-completed Production archive/TEST restore, Time Travel/RPO/RTO drill, Ed25519 V2 provisioning, or staging E2E merely to refresh this report;
- do not rotate/re-generate keys or alter active key state as part of evidence reconciliation;
- do not interpret a Worker build success as an active deployment.

**Production decision remains: NO-GO / BLOCKED.** Version 76 remains the last owner-confirmed active licensing Worker deployment at 100% in the latest supplied Active Deployments snapshot. No Worker promotion or Production traffic change was executed for this report.

---

## 19. Source documents and evidence links

### Website / Worker
- [Canonical Production Readiness](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/docs/PRODUCTION_READINESS.md)
- [Worker Version Release](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/docs/WORKER-VERSION-RELEASE.md)
- [Worker 76 exact source commit](https://github.com/berkah-pos/Berkahtigaputeri/commit/ecdc55d3c2518facca717e5d54ebba4df049f277)
- [Version 116 build source commit](https://github.com/berkah-pos/Berkahtigaputeri/commit/f58135f9063fc42132ebf8f4c404dea79842a02e)
- [Production D1 migration run #12](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51346723470)
- [Time Travel check run #5](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51295413670)
- [Worker 76 five-version dry-run matrix](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51462707554)
- [PR #133 — detailed owner evidence and release blocker documentation](https://github.com/berkah-pos/Berkahtigaputeri/pull/133)

### Android
- [Android main](https://github.com/berkah-pos/btp/tree/main)
- [Android PR #162 — bootstrap signed candidate mode](https://github.com/berkah-pos/btp/pull/162)
- [Android CI post-merge run](https://github.com/berkah-pos/btp/actions/runs/51488817461)
- [Android signed-release readiness](https://github.com/berkah-pos/btp/blob/main/docs/ANDROID_SIGNED_RELEASE_READINESS.md)
- [Android release process](https://github.com/berkah-pos/btp/blob/main/docs/RELEASE_PROCESS.md)
- [Play Store checklist](https://github.com/berkah-pos/btp/blob/main/docs/PLAY_STORE_CHECKLIST.md)

### Evidence preservation rule

Preserve original Cloudflare API JSON responses, screenshots, GitHub run URLs, artifact checksums, archive manifests, provider receipts and device test records in owner-controlled evidence storage. Redact credentials and personal/customer information. When new evidence arrives, update this report and the canonical readiness ledger; do not silently change a BLOCKED gate to PASS.

---

## 20. Correction: cross-chat completion reconciliation — 24 December 2026

### Why the previous report repeated completed work

The initial version of this report was assembled primarily from the 23 December audit snapshot, the then-current canonical readiness ledger and the Child 07 acceptance report. Those records explicitly said that the current-schema 12-table archive/TEST restore, Time Travel retention/RPO/RTO, V2 provisioning and deployed staging E2E had not yet been evidenced **as of their snapshot date**.

The owner has now explicitly confirmed that these four workstreams were already completed in earlier project conversations. The earlier report incorrectly carried the 23 December state forward as a current unfinished task without first reconciling the newer completion evidence from those other conversations.

This is a reporting/control-process error. It does not mean the owner must repeat the operations.

### Corrected status as of this report revision

| Workstream | Owner's current statement | Correct status in this report | Required handling |
|---|---|---|---|
| Current 12-table Production backup + TEST restore | Completed in earlier project conversations | **OWNER-CONFIRMED COMPLETE — EVIDENCE RECONCILIATION ONLY** | Do not run another Production export or TEST restore. Locate/relink the completed archive manifest/hash and restore run/report. |
| D1 Time Travel retention + archive cadence + measured RPO/RTO | Completed in earlier project conversations | **OWNER-CONFIRMED COMPLETE — EVIDENCE RECONCILIATION ONLY** | Do not reconfigure retention or repeat the drill. Relink the plan/retention evidence, cadence record and measured RPO/RTO result. |
| Ed25519 V2 provisioning/validation | Completed in earlier project conversations | **OWNER-CONFIRMED COMPLETE — EVIDENCE RECONCILIATION ONLY** | Do not generate/rotate another key or activate a key again. Reconcile the existing public fingerprint, active key-version evidence, owner-controlled secret-presence confirmation and shared-vector report. Never copy private key material into this report. |
| Deployed staging end-to-end acceptance | Completed in earlier project conversations | **OWNER-CONFIRMED COMPLETE — EVIDENCE RECONCILIATION ONLY** | Do not redeploy staging or rerun the suite. Relink the completed scenario report, staging deployment/source identifiers and test evidence. |

These states record the owner's explicit completion confirmation. They are **not downgraded to BLOCKED merely because the previous chat's artifact link or run identifier is not present in this session's search results**. For audit-grade, independently reviewable PASS, the evidence references must be linked into the canonical project ledger. That reconciliation is documentation work, not an instruction to repeat the operation.

### Evidence reconciliation register

For each of the four completed workstreams, preserve the original evidence and add its reference to the table below. Do not create a new archive, overwrite a recovery target, re-import Production rows, regenerate a key, or rerun staging solely to make a new report.

| Evidence item to reference | Original evidence should contain | Re-execution allowed? |
|---|---|---|
| Production archive/TEST restore | Original encrypted archive and manifest SHA-256; 12 table names/counts; source migration history; TEST restore workflow/run ID; post-restore counts/FK result; explicit authorization record. Do not copy the encrypted archive or passphrase to GitHub. | **NO — reference original result only.** |
| Time Travel/RPO/RTO | Cloudflare plan/retention observation and timestamp; archive cadence record; exact recovery point; restore start/end timestamps; measured RPO and RTO; owner-approved targets. | **NO — reference original result only.** |
| Ed25519 V2 | Public SPKI/fingerprint; active key-version state; Worker public configuration/secret-presence evidence without values; Android/Worker shared-vector test report and source/run SHAs; key custody confirmation without private material. | **NO — reference original result only.** |
| Staging E2E | Staging Worker/D1 deployment and source SHA; provider sandbox identifiers (redacted); test suite/scenario IDs; expected/actual results; webhook/GET Status and email evidence where applicable; DB assertions; final report/run ID. | **NO — reference original result only.** |

### New rule preventing recurring false blockers

From this report revision forward:

1. **A newer owner-confirmed completion supersedes an older snapshot.** Older reports remain immutable historical evidence; they must not be reused as current status without checking for later completion.
2. **Missing evidence in the currently opened chat is not evidence that work was not performed.** Use `OWNER-CONFIRMED COMPLETE — EVIDENCE RECONCILIATION ONLY` until the original artifact/run can be linked.
3. **Never repeat an operational action merely to create a fresh link.** This is especially important for Production exports, TEST restores, cryptographic key generation/activation, payment/email tests and staging deployments.
4. **Each gate must have one durable evidence record** with gate ID, status, completion timestamp, source SHA/deployment/run ID, result artifact/reference, evidence hash where applicable, owner and any freshness/expiry condition.
5. **Reports must be generated from the latest evidence register**, not by copying old checklists or marking every missing link as a new pending task.
6. **Only genuine time-bound conditions may trigger revalidation.** A new report date alone does not expire a passed backup, restore, key-vector or staging result. Revalidate only when the defined policy says so (for example, a new release candidate, changed key, changed schema, expired retention window or changed staging source).

### Corrected decision impact

The four workstreams above are no longer owner action items to execute again. They are owner-confirmed completed work awaiting evidence-reference reconciliation in the canonical GitHub record. The report must not instruct the owner to repeat them.

The overall Production GO/NO-GO decision remains governed by the other independently tracked gates (including signed Android artifact/release metadata, Admin live acceptance, actual alert delivery, Midtrans Production acceptance, current Worker configuration and any required physical-device release matrix). Their status must be evaluated separately; completion of the four workstreams above is not erased or invalidated by missing links in this chat.


---

## 20. Owner-approved direct-APK distribution and Prompts 03–05 reconciliation — 24 December 2026

This addendum supersedes only historical Google Play distribution assumptions and action instructions in Sections 1–19. The earlier observations remain immutable historical evidence; obsolete Play Store steps must not be executed.

### Current distribution decision

The owner-selected distribution model is **no Google Play publication**. Promotion, customer contact and order coordination use approved online social-commerce channels in Indonesia. The customer binary is a **Production Signed APK** delivered from company-controlled HTTPS hosting. Social-media attachments are not the canonical binary source.

The following are not current product/release requirements: Google Play listing, Play Console account/payment, Play Billing, Play Store listing assets/screenshots, Play Console OTP onboarding, or AAB submission. AAB may remain an internal build intermediate only. Android Developer Verification is a separate policy gate owned by Prompt 11; this addendum does not authorize identity submission, account registration/payment or a bypass.

### Android direct-APK version gate

Android PR [#165](https://github.com/berkah-pos/btp/pull/165) merged at commit `6a3df3545f5dd14e80d07b7e32faa045a08a1603`. It introduced `release/version-ledger.properties` and a fail-closed validator for CI, Production and QA versionCode inputs. The checked-in ledger intentionally remains:
- `distribution_history_confirmed=false`;
- `next_approved_version_code` blank;
- `ci_validation_version_code=1`, usable only for an unsigned CI quality candidate and never a customer release.

Production/QA version assignment remains blocked until the owner confirms the historical direct-APK distribution record and approves the next monotonic code through a reviewed ledger change. Do not infer history or assign a number from a CI run, legacy internal AAB or Play Console.

The main-commit Android CI [run 51550582722](https://github.com/berkah-pos/btp/actions/runs/51550582722) completed **SUCCESS** on commit `6a3df3545f5dd14e80d07b7e32faa045a08a1603`: unit tests/lint/release-bundle checks **SUCCESS** and clean strict dependency verification **SUCCESS**. The generated Room v3 schema-baseline write job and signed release/bootstrap candidate job were **SKIPPED**, not PASS. The separate Room checkout/migration instrumentation run [51550508281](https://github.com/berkah-pos/btp/actions/runs/51550508281) remained IN_PROGRESS on the PR source snapshot at this reconciliation; no instrumentation PASS is inferred.

Two Android follow-up PRs remain open and unmerged:
- [PR #166](https://github.com/berkah-pos/btp/pull/166) changes signed-candidate handoff to identify the signed universal APK as the direct-distribution candidate, keep AAB internal, and package the active release process instead of the archived Play checklist. Unit/lint/release-bundle check **SUCCESS**; CI Admission **SUCCESS**; strict dependency verification **IN_PROGRESS**; metadata refresh **SKIPPED**.
- [PR #167](https://github.com/berkah-pos/btp/pull/167) moves QA ledger validation before JDK/SDK setup and before signing setup. CI Admission and Actions security policy **SUCCESS**; Android quality check **IN_PROGRESS**; metadata refresh **SKIPPED**.

The legacy `docs/PLAY_STORE_CHECKLIST.md` is retained for audit history with an explicit ARCHIVED / SUPERSEDED notice. No historic content or artifact was deleted.

### Prompts 03 and 05 implementation record

Prompt 03's current-main Worker API/D1 source review resulted in **NO CHANGE REQUIRED** for the inspected route, migration 0001–0005, 12-table, fail-closed environment, webhook/idempotency, authoritative status, refund/reversal and dual version-manifest contracts. Historical Child 04 TEST runs [50815933678](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/50815933678) and [50815924233](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/50815924233) belong to branch `test/worker-runtime-smoke-20261221`; source SHA `c958a2599e0f411c89f61c365ca2ed6b391c23bc` is diverged from current Website main (57 ahead / 12 behind). They remain branch-specific historical evidence, not current-main acceptance.

Prompt 05's Admin monitoring fix merged through [Website PR #148](https://github.com/berkah-pos/Berkahtigaputeri/pull/148), commit `5c3015321a5cedbd96e4830b4fca5c9397a47017`. The handler now reads health status from `audit_log.new_value_json` (the actual immutable schema column), returns UNKNOWN for missing/malformed payload status and null when no health event exists. Synthetic D1 and static UI/security-header regression tests were added. Post-merge Website CI [51550467470](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51550467470), Cloudflare Pages and Workers Builds checks succeeded. These checks do not constitute live Admin/TOTP/session or Production observability acceptance.

### Scope and Production decision

This source/docs/CI work does not change the offline-first Android POS boundary or authorize POS data synchronization. It performs no Production D1 write, backup/restore, RPO/RTO drill, key operation, staging deployment, payment/email call, signing dispatch, APK generation/publication/hosting, device installation/test, Worker upload/promotion or traffic change.

The four owner-confirmed operational workstreams retain their exact status `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY`; Production D1 migration run [51346723470](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51346723470) remains PASS for its recorded scope.

Overall Production remains **NO-GO** pending direct-APK version-history approval, signed artifact and manifest/hosting acceptance, Android Developer Verification policy review, Admin runtime acceptance, Resend, Midtrans and the required physical-device matrix. No Play Store submission is required by the current business decision.


---

## 21. Numbering and post-merge status clarification — 24 December 2026

The historical report's Section 20 records the cross-chat completion correction. A second addendum carrying the same Section 20 heading was appended later to preserve the owner-approved direct-APK distribution decision without rewriting earlier report text. For unambiguous reference, treat that later direct-APK distribution addendum as **Section 20A**; its contents remain valid and its history is preserved. This clarification does not modify either existing Section 20 block.

### Final Prompt 03–05 PR status

- Website PR #149 merged to Website `main` at `82ffde013786068d008093c148445df1a3aea68c`; Website CI, Cloudflare Pages and Workers Builds checks all succeeded.
- Android PR #166 merged at `2691c7457dc4b6e194db772f8e2e73df69e8fe81`; its PR CI passed unit/lint/release-bundle and strict dependency verification. Its concurrent merge push run was cancelled by a subsequent main update; final combined Android main validation is recorded below.
- Android PR #167 merged at `c7a4201f7296134343edccfc70d7fc3ade21e76e`; its PR CI passed unit/lint/release-bundle and strict dependency verification.
- Android main CI [51553430586](https://github.com/berkah-pos/btp/actions/runs/51553430586) completed SUCCESS for unit tests, lint, release-bundle and clean strict dependency verification. Signed candidate and Room schema-baseline write jobs were SKIPPED, not PASS.
- Room checkout/Room v1–v8 instrumentation [51550508281](https://github.com/berkah-pos/btp/actions/runs/51550508281) completed SUCCESS for the tested PR source snapshot.
- No signed APK was generated, no signing workflow was dispatched, and no physical-device test was performed.

The direct-APK owner decision, internal version ledger state and outstanding Production acceptance requirements remain as recorded in the distribution addendum and the canonical readiness ledger. Overall Production remains **NO-GO**.
