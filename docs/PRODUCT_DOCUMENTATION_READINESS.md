# Product Documentation and Continuous Readiness — Prompt 09

**Review date:** 26 December 2026 (Asia/Jakarta)  
**Gate:** PROMPT-09-PRODUCT-DOCS-CONTINUOUS-READINESS  
**Review type:** source/CI/documentation reconciliation; no Production or physical-device operation.
**Update note:** The historical product analysis remains preserved. This 26 December targeted current-main refresh updates repository/CI snapshots and the Worker route contract; it does not imply a full re-audit of all product, operational or Production gates.

## 1. Source snapshot

| Surface | Repository / branch | Source SHA |
|---|---|---|
| Website + licensing Worker | berkah-pos/Berkahtigaputeri / main | 39f3fc585950067f561a30603635d811f77b8796 |
| Android | berkah-pos/btp / main | d2a84b4dbf2f7a03c7ba5f3004c500add8844318 |

Relevant source reviewed: website /harga, /beli, /dukungan, /kebijakan-privasi, and /syarat-ketentuan; Worker worker/src/config.ts and worker/src/index.ts; Android app/build.gradle.kts, AndroidManifest.xml, LicenseActivationApi.kt, LicenseClockApi.kt, LicenseFeatureGate.kt, LicenseModels.kt, release/version-ledger.properties, and direct-APK docs/RELEASE_PROCESS.md.

## 2. What is implemented versus what is sold

### Product and licensing facts supported by current source

- Owner-selected customer distribution model is a **Production Signed APK** served from company-controlled HTTPS hosting. Social-commerce channels in Indonesia are for promotion, contact, and order coordination—not canonical APK hosting or file attachments. The internal release ledger still does not confirm a first customer release, final APK SHA-256, or canonical APK URL; do not claim a customer binary has already been published or can currently be downloaded.
- Google Play, Play Store listing, Play Billing, Google Play Console onboarding, and AAB submission are not part of the owner-selected distribution path. Android Developer Verification is separate and remains under Prompt 11.
- The current licence contract/source specifies one product: **BERKAH POS COMPLETE**, plan COMPLETE, module COMPLETE. The Android source allows read-only features when no valid entitlement is present, but gates write operations behind an active/trial entitlement and a trusted online clock check. The code does not evidence a separate, permanently free, write-enabled “Basic POS” tier.
- Trial is free and is issued once per eligible HWID only after email verification and explicit confirmation. Paid terms are prepaid, customer-initiated, and do not automatically renew.
- Worker source defaults are 7 trial days, 30 monthly days, 365 annual days, 3 grace days, Rp99.900 monthly, and Rp999.000 annual. The active configuration can be changed in D1; the public price page reads /api/config and warns that fallback defaults are estimates. This source review did **not** read or mutate live Production D1, so those defaults must not be presented as independently verified active Production prices.
- When a licence expires, the source keeps read/view/export/backup/restore available while write operations remain locked from the first expired date; the 3-day grace value is informational and does not enable POS writes.

### Owner-confirmed commercial model — paid product, no permanent free tier

The owner explicitly confirmed on 24 December 2026: **BERKAH POS is not free**. There is no permanently free Basic POS product/tier and no free write-enabled POS tier. Customer-facing documentation must not describe BERKAH POS as a free app or free promotional POS product.

The existing seven-day free trial is a time-limited evaluation entitlement only, subject to email verification and explicit confirmation. It is not a free product, a permanent free tier, or an indefinite right to continue writing POS transactions without a paid licence.

The current source contract is **BERKAH POS COMPLETE / COMPLETE**. Paid licences are prepaid and customer-initiated, with no automatic renewal. Final price and duration are established by server configuration and saved as an order snapshot; this report does not assert live Production D1 price values. POS data and daily analytics remain local while licence, order/payment metadata, and release metadata are separate online services. No POS cloud-sync SaaS product is evidenced.

This owner decision resolves the former free-Basic-versus-COMPLETE ambiguity. Do not change licence gates, trial issuance, prices, Worker/D1 values, or Production configuration based on this wording correction alone.

## 3. Offline boundary, permissions, and supported Android

- Android source configures minSdk = 24 (Android 7.0) and targetSdk = 36. Minimum SDK is a build configuration, not proof that every Android 7+ model/ROM has been physically tested or certified.
- The manifest declares INTERNET, REQUEST_INSTALL_PACKAGES, CAMERA, and Bluetooth permissions (BLUETOOTH / BLUETOOTH_ADMIN through API 30, plus BLUETOOTH_CONNECT). Camera and Bluetooth are optional hardware features in the manifest.
- Internet is used for download, licence trial request and email verification, licence resend/status, initial trusted time/configuration and one-time recovery, and user-initiated update checking/downloading. The current Android client sends email and HWID V2 (SHA-256 hash) to licence endpoints; one-time clock recovery additionally sends the recovery token.
- After entitlement and trusted-time initialization, normal POS writes, Room/SQLite data, reports, and deterministic sales analytics operate locally. Source does not show upload/sync of product catalogue, stock, transactions, cashier activity, reports, analytics, or POS backups to the licensing Worker.
- The user-initiated updater compares /version.json and /api/version, validates manifest parity, APK SHA-256, Application ID, version, and signer-certificate continuity, then invokes Android's installer for user confirmation.
- New backup files are .btpbackup, AES-256-GCM encrypted, with PBKDF2-HMAC-SHA256 600,000 iterations and a user-selected 12–128 character password. The password is not recoverable by the company. Legacy plaintext JSON backup schemas v2–v10 remain restorable and are not encrypted by the app. Users must store backup and password separately.
- QRIS V1 is provider-neutral and manual-first: no bank API, payment callback, active CSV/XLS/XLSX import, or automatic payment confirmation. Bluetooth output is currently an ESC/POS test page over paired Bluetooth Classic RFCOMM/SPP; automatic sales receipt printing and model certification are not evidenced.
- Sales Insight / Level 2 is deterministic local statistics, not an external LLM or cloud ML service. Statistical anomaly candidates are not fraud findings.

## 4. Customer-facing documentation changed in this Prompt 09 branch

- src/pages/dukungan.astro: removes the obsolete Google Play download statement; links to the official price/download page; explains manifest-gated download availability, checksum, manual update checks, safe handling of Android warnings, minimum API, licensing, and the refund/complaint route. Corrects the blanket “no internet required” statement.
- src/pages/syarat-ketentuan.astro: versions the terms to 1.8 (24 December 2026); states the current COMPLETE contract, direct signed-APK distribution, checksum/update checks, no Play distribution, minimum Android API, local/offline boundary, seven-day conditional refund process, and contact/complaint details.
- src/pages/kebijakan-privasi.astro: versions the policy to 2.0 (24 December 2026); corrects its network disclosure to include trial request, verification resend, licence resend/status, one-time clock recovery, and manual update metadata/download; adds device/OS/HWID/evidence data which may be submitted for a refund review.
- Refund description follows the owner-provided Child 05/Child 07 policy: a request within 7 days of purchase is considered only when the app does not run on the customer's phone; the customer provides phone model, Android version, HWID V2 and brief relevant photo/video evidence; owner review is required; no automatic or change-of-mind refund is promised. This does not remove mandatory consumer rights.
- The download button on /harga remains hidden unless the two version manifests validate and refer to the same Production Signed APK. This branch does not publish or host an APK.

## 5. Evidence classification

| Dimension | Current finding | Evidence / limit |
|---|---|---|
| Source implemented | Local POS, offline Room/SQLite, analytics, licensing API client and feature gate, manual update validator, encrypted new backup | Current Android main source SHA above; source inspection only |
| Website/source validation | Price page uses public config; license Worker defaults and routes are source-backed | Current Website/Worker main SHA above; no live D1 read |
| CI-tested | Website CI [run 51848985853](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51848985853) **SUCCESS** on exact current Website main SHA `39f3fc585950067f561a30603635d811f77b8796` | Current Website/Worker main CI passed; active Worker version/traffic is not inferred from build status. |
| Android CI-tested | Android CI [run 51701682544](https://github.com/berkah-pos/btp/actions/runs/51701682544) **SUCCESS** on exact current Android main SHA `d2a84b4dbf2f7a03c7ba5f3004c500add8844318` | Unit/lint, release-bundle quality and strict dependency verification passed. Signed candidate job was SKIPPED, not PASS. |
| TEST / staging / Production | Preserve the existing ledger and Issue #134 evidence; do not infer new acceptance from this source review | Four owner-confirmed workstreams keep exact status OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY; deployed staging E2E is not rerun. Production D1 migration run 51346723470 remains PASS for its recorded migration/schema scope |
| Signed APK / distribution | Not established by this review | release/version-ledger.properties: distribution history unconfirmed; first release unconfirmed; next_approved_version_code blank. No customer APK SHA-256 or canonical HTTPS APK URL verified |
| Physical device | Not established here | D1–D5 remain NOT_PROVIDED absent newer owner-held evidence |
| Android policy | Separate review | Prompt 11; do not create/pay/register a developer account or bypass platform controls |
| External payment/email/Admin acceptance | Must remain separate from source and CI | Source tests/builds are not proof of live Midtrans, email inbox, Admin/TOTP/session, or Production acceptance |
| Dependency alerts | Not fully visible through connected read surface | Dependabot alert details unavailable in Prompt 06 audit; do not claim zero alerts |

## 6. Evidence-backed development roadmap

| Workstream | Actual gap | Acceptance criteria | Required action |
|---|---|---|---|
| Commercial product definition | Owner decision confirmed: BERKAH POS is paid; no permanent free tier | Customer copy identifies COMPLETE as paid/prepaid/no-auto-renewal; seven-day trial is explicitly time-limited evaluation only; no permanent free Basic/write-enabled tier is advertised | Owner decision resolved; preserve current entitlement/trial/source behavior; no Production action |
| Direct APK release | No owner-confirmed release history/next version, signed customer APK, final SHA-256, or canonical HTTPS customer URL in the current release ledger | Approved monotonic version ledger; signed non-debuggable APK with stable package/signer, checksum and release notes; official HTTPS URL and byte-identical valid version manifests; customer update path documented | Owner approval for version/release/signing/hosting; Production metadata approval; device and Prompt 11 gates remain separate |
| Device acceptance | D1–D5 are not provided in the current evidence register | Device/version matrix records the exact approved scenarios, outcomes, APK SHA and signer; retain any existing owner-confirmed evidence without rerunning it | Owner/device action; do not repeat completed tests merely for links |
| Worker, payment and email | Runtime acceptance cannot be inferred from source or mocks | Current authorized evidence for Worker runtime, Midtrans settlement/webhook, email delivery/inbox, order/refund/reversal and idempotency; use existing evidence if already completed | Owner/provider/Production action only where ledger says required; never repeat owner-confirmed tests |
| Admin and monitoring | Source/CI checks do not establish live operator TOTP/session/alert receipt | Authorized owner verifies role/session controls and actual alert receipt; connect existing evidence before any re-execution | Owner/Production action; preserve previous PASS/completion status |
| Dependency and CI security | Dependabot alert details were not readable in prior review | Review current alerts in GitHub's authorized security view; keep lockfile, full-SHA action pins, read-only permissions, audit and strict Gradle verification | Repository owner review; no dependency downgrade or workflow relaxation |
| Documentation | Customer pages needed direct-APK/network/refund reconciliation | Website policy, terms, support and download guide remain Bahasa Indonesia and match current source; update only when source or owner-approved commercial policy changes | Documentation maintenance; no device/Production action |

## 7. Release decision and non-actions

Product source and documentation are **implemented/source-reviewed**, but this is not a customer release acceptance. Overall Product/Production readiness remains **NO-GO** until independent direct-APK release, runtime/provider, platform-policy, and required device gates are satisfied. The paid-only commercial model is already owner-confirmed and is not an open decision.

This Prompt 09 review and documentation change did **not**:
- read or write Production D1, Worker secrets, keys, or traffic;
- repeat Production backup/restore, RPO/RTO, key, staging, payment, email, or provider operations;
- dispatch signing, build or publish a signed APK, set a release version, upload/host a customer binary, or install/test on a physical device;
- merge a PR or change a Production deployment.

**Next authorized-company action:** a company-authorized adult representative coordinates Android Developer Console Organization/full-distribution onboarding, identity verification, the one-time fee, and package registration under Google's official process. This documentation update does not create an account, pay, submit documents, or register a package.

## 8. Prompt 10 — social-commerce sales and direct APK delivery blueprint

The source-grounded Indonesian operating blueprint is documented in [docs/INDONESIA_SOCIAL_COMMERCE_DIRECT_APK_BLUEPRINT.md](INDONESIA_SOCIAL_COMMERCE_DIRECT_APK_BLUEPRINT.md). It maps the supported customer journey from social discovery/contact to official `/harga` and `/beli`, server-priced prepaid order, Midtrans webhook/status verification, signed licence, and conditional company-HTTPS APK download. It distinguishes source-supported flows from owner decisions still required for active social handles/operators, invoice/tax procedure, partner commissions, support/release RACI, and first customer APK release.

The Worker API source contract in [docs/licensing-api.md](licensing-api.md) is reconciled to the current 33-route manifest, including the eight versioned Admin policy lifecycle endpoints. This describes the merged Worker source contract and explicitly separates declared source routes from Production runtime/bindings/secrets readiness.

The blueprint does not prove an active social-commerce account, live Midtrans Production readiness, customer invoice issuance, signed APK availability, or physical-device acceptance. It introduces no cloud POS, telemetry, remote AI, Google Play dependency, account registration, live transaction, or Production operation.

## 9. Prompt 11 — Android Developer Verification for Indonesian direct APK distribution

**Owner policy decision: OWNER_APPROVED_FULL_DISTRIBUTION** (accepted 24 December 2026).  
**Android Developer Console Organization account:** `NOT_STARTED`.  
**Organization identity verification:** `NOT_STARTED`.  
**Package/public signing certificate registration:** `NOT_STARTED`.  
**Current-channel finding: NO_IMMEDIATE_DIRECT_SIDELOAD_ENFORCEMENT_FOUND** for the specific flow of social-commerce links leading to direct APK download from the company HTTPS website, as of 24 December 2026.

The full source-cited assessment is in [docs/ANDROID_DEVELOPER_VERIFICATION_POLICY_2026-12-24.md](ANDROID_DEVELOPER_VERIFICATION_POLICY_2026-12-24.md). It distinguishes Google Play Console from Android Developer Console; it does not add Play Store or Play Console as a project requirement.

Official Google guidance says the 30 September 2026 initial enforcement applies to named participating app stores in Indonesia and selected countries. The FAQ explicitly says direct website sideloads are not yet covered by that initial phase. The primary Developer Verification guide, updated 30 November 2026, says the planned 2027 global extension covers all apps on certified Android devices without regard to download source. The FAQ currently states Android 8/API 26 or later for the certified-device verification scope. BERKAH POS source minSdk is API 24; minimum supported app API and platform verification scope are different dimensions.

Google's documented non-Play route for organizations distributing to a broad audience is Android Developer Console full distribution: identity verification, package registration, and a one-time USD 25 fee. Organization verification requires business identity/website/D-U-N-S and supporting official documents. The free limited plan is for closed trusted groups up to 50 devices, not commercial public sales.

The source audit confirms Application ID `id.co.berkahtigaputeri.btp`, namespace `id.berkahtigaputeri.basicpos`, update validation for package ID/checksum/version/non-debuggable status and signer-certificate continuity. However, release ledger still does not confirm first customer distribution, an approved next versionCode, final customer APK SHA-256, canonical APK URL, or developer/package registration status.

The owner explicitly accepts Android Developer Console full distribution for PT BERKAH TIGA PUTERI while retaining the no-Google-Play/Play-Console direction. The accepted path is an Organization/full-distribution account. This is approval of the route only: no account has been created, the one-time USD 25 fee has not been paid, no organization identity has been submitted/verified, and no package/public signing certificate has been registered. Those steps remain for a company-authorized adult representative using Google's official process. No account, payment, identity or package-registration status is inferred from the owner decision.

No application/Worker/D1 source, commercial terms, release ledger, secrets/keys, account, identity, package registration, signing, APK publication, or Production setting was changed by this research task.

## 10. Prompt 11 merge reconciliation and post-merge evidence

Website PR [#161](https://github.com/berkah-pos/Berkahtigaputeri/pull/161) was merged on 24 December 2026 at 12:53:26 UTC. Website/Worker main is now `3a4df60afaa3c0196ce72289c9cc5478385023b6`; Android main remains `a2db57fbd80d4fc6ddf74f2e1a2d8a0c526694c8`.

Post-merge Website CI #628 / [run 51589108394](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51589108394) succeeded on the exact Website merge SHA. Cloudflare Pages and Workers Builds checks on the merge commit also reported SUCCESS. The PR head checks #627 and #528 passed before merge. This documents the automated build/check status; it does not assert an independently verified active Worker version or traffic percentage.

At the time of the PR #161 merge snapshot, the policy decision was still unresolved. That historical state was superseded by the owner's explicit 24 December 2026 acceptance recorded in Section 11 below. The current approved route is Android Developer Console Organization/full distribution; the no-Google-Play/Play-Console direction remains unchanged. Direct website sideload has no new enforcement in the initial Indonesia phase as of 24 December 2026, but Google's planned 2027 global expansion covers apps on certified devices regardless of download source.

No Android source, app identity, signer, version ledger, Worker/D1 configuration, secret, customer APK, account, identity document, or Production payment/provider flow was modified by Prompt 11. The policy gate remains separate from the direct-APK release and physical-device gates.

## 11. Owner acceptance — Android Developer Console full distribution

On 24 December 2026, the owner explicitly decided that PT BERKAH TIGA PUTERI accepts Android Developer Console **full distribution** for broad commercial distribution of the direct-signed APK. This resolves the policy-route decision in Section 9. It does not change the no-Google-Play decision: no Play Store listing, Play Console account, Play Billing, or AAB submission is required by this project.

The selected account type is **Organization / Full distribution**, not Personal and not Limited distribution. Google currently documents a one-time USD 25 registration fee for full distribution. Organization onboarding requires D-U-N-S, organization details in the linked Google payments profile, company website, verified contact information, and verification of official organization and authorized-representative documents. These records must be handled by a company-authorized adult representative; no identity information or payment was submitted through this work.

Current state:
- Owner acceptance of route: **APPROVED**.
- Android Developer Console account: **NOT_STARTED**.
- Organization identity verification: **NOT_STARTED**.
- Package/public signing certificate registration: **NOT_STARTED**.
- First customer release/version ledger and customer APK: remain separately unconfirmed.

Official requirements: [Get started](https://support.google.com/android-developer-console/answer/16604405?hl=en), [Organization account information](https://support.google.com/android-developer-console/answer/16640818), and [Identity verification](https://support.google.com/android-developer-console/answer/16641416). A successful account setup or package registration must be recorded from actual authorized completion evidence, not inferred from this approval.

## 12. Current snapshot after PR #162 reconciliation and owner decision

Website/Worker main is now `99e4a4253c31f81bccd3a23b53fa3bab58ae9692` after owner merge of PR #162. Website CI #630 / [run 51590448027](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51590448027) succeeded on that exact merge SHA. Cloudflare Pages and Workers Builds checks also reported SUCCESS; active Worker version and traffic percentage were not independently verified.

Android main remains `a2db57fbd80d4fc6ddf74f2e1a2d8a0c526694c8`; Android CI #1199 / [run 51577702691](https://github.com/berkah-pos/btp/actions/runs/51577702691) remains SUCCESS on its exact main SHA.

The owner has accepted Android Developer Console full distribution for PT BERKAH TIGA PUTERI. Current policy status is `OWNER_APPROVED_FULL_DISTRIBUTION`; account onboarding, organization identity verification, and package registration remain `NOT_STARTED`. Those processes must be handled through Google's official route by a company-authorized adult representative. This decision does not authorize Google Play publication or any action on Play Console.

The detailed policy assessment and formal account-state separation remain in [Section 9](#9-prompt-11--android-developer-verification-for-indonesian-direct-apk-distribution), [Section 11](#11-owner-acceptance--android-developer-console-full-distribution), and the dedicated [policy report](ANDROID_DEVELOPER_VERIFICATION_POLICY_2026-12-24.md). The first direct customer APK, approved next versionCode, final APK SHA-256, canonical HTTPS URL, device acceptance, and live-provider readiness remain separate release/acceptance gates.

## 13. Prompt 11 — owner merge of full-distribution approval record

Website/Worker PR [#163](https://github.com/berkah-pos/Berkahtigaputeri/pull/163) was merged by the owner on 24 December 2026 at 13:52:21 UTC. Merge commit and current Website/Worker `main`: `7094e86711740819baa0a5ce3c89491fe9a616d8`.

Post-merge Website CI #632 / [run 51598719441](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51598719441) **SUCCESS** on the exact merge SHA; static build/validation job [159481849268](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51598719441/job/159481849268) **SUCCESS**. Cloudflare Pages check [SUCCESS](https://dash.cloudflare.com/?to=/151c6548f787c6ccb240876d2a747140/pages/view/berkahtigaputeri/d00841fd-2bcb-40ed-b2da-91b99fb23180) and Workers Builds check [SUCCESS](https://dash.cloudflare.com/151c6548f787c6ccb240876d2a747140/workers/services/view/berkah-pos-licensing/production/builds/65a27906-bc8d-4f2f-b4ec-318e3e0ac40b) on the same commit. These confirm automated build/check results; active Worker version and live traffic percentage are not independently claimed.

Android `main` remains `a2db57fbd80d4fc6ddf74f2e1a2d8a0c526694c8`; Android CI #1199 / [run 51577702691](https://github.com/berkah-pos/btp/actions/runs/51577702691) remains **SUCCESS** on that SHA. No Android repository source change was included in PR #163.

Owner approval state remains `OWNER_APPROVED_FULL_DISTRIBUTION`. Actual onboarding states remain distinct and uncompleted:
- Android Developer Console Organization account: `NOT_STARTED`.
- Organization identity verification: `NOT_STARTED`.
- D-U-N-S / Google payments profile / company document submission: not confirmed or submitted.
- Application ID `id.co.berkahtigaputeri.btp` and public signing-certificate package registration: `NOT_STARTED`.
- First customer distribution, approved next versionCode, signed customer APK, final SHA-256 and canonical HTTPS URL: unconfirmed in the Android release ledger.

PR #163 merged the owner decision into the policy/readiness records. It did not create or configure an account, pay the registration fee, submit identity/company documents, register a package/key, generate/sign/upload an APK, or change Android/Worker/D1/Production configuration. The next action is a separate owner-authorized onboarding process carried out by a company-authorized adult representative; each stage must be evidenced independently before its status can change from `NOT_STARTED`.

## 14. Prompt 12 — QA Preview clean-install workflow fix and current artifact status

**Owner-approved task:** generate a fresh QA Preview from current Android `main` so the owner can inspect current app behavior on a phone.

### Implementation and merge

- Android PR [#170](https://github.com/berkah-pos/btp/pull/170) implemented the clean-install-only QA channel, separate QA signer and QA-only version config.
- QA workflow run #29 / [run 51649171768](https://github.com/berkah-pos/btp/actions/runs/51649171768) built and QA-signed the APK, verified its package/certificate/SHA-256, booted the API 29 emulator and successfully installed the APK. It then failed because the emulator test step referenced an unexported `QA_VERSION_CODE`; the first-launch assertion did not run and APK upload was skipped.
- The exact two-line environment mapping fix was merged in Android PR [#171](https://github.com/berkah-pos/btp/pull/171). Android `main` is now `9c7898308e6d681e7cda17442cb4a709adf5aa2c`.
- Android CI #1207 / [run 51676555354](https://github.com/berkah-pos/btp/actions/runs/51676555354) **SUCCESS** on that merge SHA. The normal signed direct-APK release candidate job was SKIPPED; the CI AAB candidate is not an installable QA APK.
- Website readiness PR [#165](https://github.com/berkah-pos/Berkahtigaputeri/pull/165), containing Sections 66–68, was merged. Website `main` is `ba99ab419d98ec0dcaa1b225b458610b928fe231`; Website CI #638 / [run 51676652145](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51676652145) **SUCCESS**.

### QA workflow status

The corrected QA workflow is manual and uses protected GitHub Environment `android-qa`; it requires an explicit `clean_install_only=true` input. There is no workflow run #30 or later after the fix merge, and no new QA APK artifact is available yet. The previous run #29 provides evidence that the QA signing values were usable at that time, because key loading, signing, and public fingerprint verification succeeded.

The GitHub connection available for this review does not expose an Actions `workflow_dispatch` write operation, and no authenticated GitHub CLI is installed in the working environment. Repository instructions prohibit browser automation. Therefore the dispatch was not attempted; it must be initiated by the owner through the workflow's Run workflow control.

**Manual action:** open [BERKAH POS QA Clean-Install Preview](https://github.com/berkah-pos/btp/actions/workflows/qa-apk.yml), select branch `main`, set `clean_install_only=true`, and start the workflow. Download `berkah-pos-qa-clean-install-<run_number>` only when the run is fully successful. Verify `SHA256SUMS` and `BUILD-METADATA.txt` before installing. The APK must be installed only when no Production package is present; switching from QA back to Production requires uninstall/reinstall and deletes local QA test data.

### Readiness boundary

No current QA APK has passed emulator first-launch validation or been provided for physical-device preview. Source CI PASS does not substitute for that QA workflow. The Product/Production decision remains separate from this QA demonstration; no Production versionCode, signer, Worker/D1, payment, account, or customer distribution state was changed.


### 14.1. 25 December 2026 — corrected workflow YAML and HTTP 422 diagnosis

**Superseding current dispatch status:** The latest Android `main` QA workflow had become structurally malformed after the prior AVD fix PR #172. The shell `until adb devices ...` block was truncated mid-command; subsequent YAML steps were inserted before that shell block completed, with a stray `; do` fragment after upload steps. This explains why GitHub REST returned the workflow path as its display name and why Termux `gh workflow run ...` returned HTTP 422 `Workflow does not have 'workflow_dispatch' trigger`. It was not a token, account or repository-permission failure: owner account `Andisatriawan` has repository admin access and token scopes include `repo` and `workflow`.

**Corrective PR:** Android [PR #173](https://github.com/berkah-pos/btp/pull/173), branch `fix/qa-workflow-yaml-structure-20261225`, head `b279729f4c760637043274bc77c37cfec2482b07`, is OPEN/mergeable/unmerged. It restores the workflow from the last known-valid structure, preserves `workflow_dispatch` and the `clean_install_only` input, externalizes emulator creation/boot and failure-diagnostic scripts, and adds six workflow-structure regression tests. YAML entrypoint is now 304 lines / 14,634 bytes.

**PR checks:** Android CI #1210 / [run 51687862355](https://github.com/berkah-pos/btp/actions/runs/51687862355) SUCCESS, including 23 Python tests, unit/lint/release-bundle checks and strict dependency verification; CI Admission #447 / [run 51687862359](https://github.com/berkah-pos/btp/actions/runs/51687862359) SUCCESS. Dependency metadata refresh, Room baseline commit and signed direct-APK candidate were SKIPPED under normal workflow conditions.

**Current status:** Android `main` remains `9ac3fc1ec4bf504f45eff7f9556b3eb71835c4a9`; no new QA workflow run or current QA APK exists. The Termux dispatch must be retried only after owner merges PR #173. Then verify GitHub workflow metadata displays `BERKAH POS QA Clean-Install Preview`, the exact CLI command returns a fresh `workflow_dispatch` run, and the run completes AVD boot, clean install, first launch and upload before claiming an APK is available.

No Production release ledger, signing/key, Worker/D1, payment, staging, backup/restore, RPO/RTO, physical device, publication or traffic state changed. The broader product/Production analysis in this report remains the earlier 24 December review and was not re-audited as part of this QA workflow repair.


### 14.2. 25 December 2026 — owner QA workflow dispatch accepted (run #37 in progress)

The owner merged Android [PR #173](https://github.com/berkah-pos/btp/pull/173), which repairs the malformed QA workflow YAML and restores its manual `workflow_dispatch` trigger. Website documentation PR [#168](https://github.com/berkah-pos/Berkahtigaputeri/pull/168) is also merged.

The owner then ran `gh workflow run qa-apk.yml --repo berkah-pos/btp --ref main -f clean_install_only=true` in Termux. GitHub accepted it and created [run ID 51701815006 / run #37](https://github.com/berkah-pos/btp/actions/runs/51701815006), event `workflow_dispatch`, branch `main`, source SHA `d2a84b4dbf2f7a03c7ba5f3004c500add8844318`. GitHub workflow metadata now resolves its display name as `BERKAH POS QA Clean-Install Preview`.

At the first live checkpoint, setup, current-main checkout, clean-install-only acknowledgement, QA-only version validation, JDK/SDK/Gradle setup, strict dependency check and separate QA signing identity setup were **SUCCESS**. The `Build QA Preview with strict dependency verification` step was still **IN_PROGRESS**. APK identity verification, Android 10 emulator, clean install, first launch and artifact upload had not yet run. No current QA APK artifact was available at the checkpoint.

Post-merge Android CI #1211 / [run 51701682544](https://github.com/berkah-pos/btp/actions/runs/51701682544) and Website CI #645 / [run 51701733931](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51701733931) are **SUCCESS** on their respective main SHAs.

**Current gate:** workflow dispatch recovery PASS; QA build/emulator/install/first launch/artifact acceptance remains IN_PROGRESS until run #37 terminates successfully and uploads `berkah-pos-qa-clean-install-37`. Do not use a stale QA APK as a substitute.

No Production release, signing, ledger, Worker/D1, payments, staging, backup/restore, RPO/RTO, customer APK publication, deployment or traffic was changed. The QA APK must be validated via BUILD-METADATA and SHA256SUMS before owner installation.


### 14.3. 25 December 2026 — QA run #37 successful and verified artifact available

Owner successfully dispatched QA Clean-Install Preview on main. [Run #37 / ID 51701815006](https://github.com/berkah-pos/btp/actions/runs/51701815006) completed **SUCCESS** on source SHA d2a84b4dbf2f7a03c7ba5f3004c500add8844318. All required steps passed: QA build/signature/identity validation, Android 10/API29 emulator creation and boot, clean install, first launch, and upload. Failure-only diagnostic steps were SKIPPED because the run succeeded.

Artifact berkah-pos-qa-clean-install-37 (ID 17815566402, 30,252,533 bytes) contains:
- BERKAH-POS-QA.apk — 31,323,235 bytes; SHA-256 c75746d2ec41f0bf0982cd308568c0277097305664df09516e0aa45d65596a24.
- BUILD-METADATA.txt — Application ID id.co.berkahtigaputeri.btp, QA-only versionCode 1, versionName 0.1.0-qa-preview, source SHA above, min SDK 24, clean-install-only, Production ledger not used.
- INSTALL-TEST-RESULT.txt — Android 10/API29, clean install PASS, first launch PASS, no fatal runtime exception.
- INSTALL-GUIDE.txt and SHA256SUMS.

GitHub artifact digest is SHA-256 749ff7011e5e1d749c3541c0082f54a8531e7897733b08307df31de677152671. The downloaded archive passed ZIP integrity checks, its computed digest matched GitHub, and the APK SHA256SUMS verification returned OK. Workflow logs confirm apksigner verify --verbose --print-certs passed and the QA signer certificate SHA-256 matched the expected protected android-qa fingerprint.

QA and Production have the same Application ID but different signing certificates; the QA APK is clean-install-only and cannot update or coexist with Production. Do not uninstall Production or clear business data to make QA fit; install only on a device without the Production package and use test data.

**Current status:** current-source QA APK and emulator clean-install/first launch are PASS; owner physical-device preview remains pending. No Production signing/release, release-ledger change, Worker/D1, payment, staging, backup/restore, RPO/RTO or traffic operation occurred.


### 14.4. 25 December 2026 — owner physical-device installation and initial navigation confirmed

The owner reports the installation process ran very well and supplied five screenshots from the installed QA app (Ringkasan, Produk, Kasir, Riwayat and Pengaturan). This confirms a successful physical-device installation/open and initial screen rendering/navigation: `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY`.

Observed boundaries:
- Dashboard shows local-device source and empty initial counters (0 confirmed transactions, 0 products, 0 low-stock, 0 pending QRIS).
- Product catalog and transaction history are empty, as expected on a clean QA install; the screenshots do not show creation of sample/product/sales data.
- Cashier is visibly locked with “BERKAH POS belum diaktivasi” and a link to license activation. Therefore cashier checkout and sales are **not yet functionally verified**.
- Settings shows Light Premium theme and AI Insight demo mode explaining that its demo database is separate from the main business database; the screenshots show the launch button but do not demonstrate that AI mode was started or tested.

**Physical-device preview gate:** install/open PASS; initial navigation/rendering PASS. Product CRUD, sales/checkout, activation, reporting, QRIS reconciliation and AI Insight operation remain not verified by these screenshots. Automated emulator install/first launch PASS from run #37 remains independent evidence.

No real Production data was modified or imported, and no Production signing, payment, Worker/D1, backup/restore, RPO/RTO, publication, deployment or traffic operation occurred.

### 14.5. 25 December 2026 — Demo Mode test sequence and licensing boundary

Android `main` uses an isolated demo runtime: Room `berkah-pos-demo.db`, demo preferences `berkah_pos_demo_settings`, separate repository and backup service. Merchant data remains in `berkah-pos.db` / `berkah_pos_settings`; only the app-wide appearance setting is shared. `DemoModeController.enterDemoMode()` seeds the demo database before switching the mode preference; a persistent `MODE DEMO • DATA SINTETIS` banner and `Keluar demo` action identify the active runtime. Reset transactionally clears/reseeds the demo database only.

The deterministic seed has 24 products, six categories, more than 500 synthetic transactions, 120 complete historical days plus three current partial-day transactions, varied stock states and an anomaly example. Current instrumentation test source defines expectations: seed isolation from a separate merchant database, idempotence, Sales Growth Level 1 data, forecast AVAILABLE for seven days, at least 15 eligible stock-coverage products, anomaly candidates and deterministic reset. These source assertions are not a claim of physical-device execution.

**License boundary:** current Android source applies the real `LicenseEnforcingPosRepository` to both production and demo runtimes, and the Cashier navigation route still requires `ACTIVE`/`TRIAL_ACTIVE` plus trusted clock readiness regardless of demo mode. Therefore, on a NOT_ACTIVATED device, the owner can exercise demo catalog/history/dashboard and read-only AI Insight, but Cashier checkout and licensed write operations remain locked. Do not bypass the license gate or inject a test entitlement on the real device. The Settings phrase `Coba seluruh alur POS` overstates what the current unactivated demo session can do; full checkout demo acceptance requires a separate owner-approved decision/valid entitlement.

**Next physical-device test:** Pengaturan → `Mulai demonstrasi AI Insight`; verify the demo banner, seeded product/history data, Sales Growth, seven-day forecast, stock coverage and anomaly candidates. Then use `Keluar demo` and confirm the merchant view remains unchanged. QRIS real payment must not be attempted in Demo Mode. Reset demo only after recording results; it resets demo data, not merchant data.

No license has been issued/activated and no Production data, signing, Worker/D1, payment, backup/restore, RPO/RTO, publication, deployment or traffic was changed as part of this source review.

### 14.6. 25 December 2026 — owner physical-device Demo Mode dashboard evidence

The owner supplied a physical-device screenshot (`Screenshot_20261225-101759.png`, status-bar time 10:17) showing the persistent `MODE DEMO • DATA SINTETIS` banner and `Keluar demo` control. The dashboard reports that data is read from the device-local database.

Visible synthetic dashboard values:
- Total confirmed transaction value: **Rp259.000**.
- Confirmed transactions today: **3**.
- Total products: **24**.
- Low-stock products: **8**.

This is physical-device evidence that Demo Mode entry succeeded and the seeded synthetic catalog/history is being rendered. These values are synthetic and must not be described as actual merchant revenue or real business performance. It is consistent with the earlier fresh-install screenshot showing zero products and transactions before demo seeding.

The lower QRIS cards are partly cropped, so their values are not recorded. This screenshot does not show Sales Growth Candle / Level 1 insight or the Level 2 seven-day forecast, stock coverage or anomaly candidates; those remain **NOT YET VERIFIED** on the physical device. Cashier remains subject to the real entitlement and trusted-clock gate; no bypass or test license was used.

No merchant Production data or licensing/Worker/D1/payment/backup/restore/release/deployment state was changed.

**Next physical-device step:** scroll the Dashboard to its Sales Growth and Insight section and capture it; then open Predictive Intelligence and capture forecast, stock coverage and anomaly results while the synthetic demo banner remains visible.

### 14.7. 25 December 2026 — PR #171 conflict reconciliation

PR #171 originally appended an earlier physical Demo Mode dashboard paragraph to Section 14.6. While the PR remained open, owner-authored updates were recorded directly on canonical `main`, including the same screenshot evidence with more complete source linkage. GitHub then identified merge conflicts in the two documentation files.

Resolution: retain the canonical Website `main` versions of `docs/PRODUCTION_READINESS.md` Section 77 and Product Documentation Section 14.6 verbatim; discard the branch's duplicate versions. PR #171's branch was reset to current `main` with an expected-head check and GitHub auto-closed PR #171 as unmerged when it temporarily matched the base. Replacement PR #172 is based on current `main` and proposes only this reconciliation note and readiness Section 78.

This is documentation-only. It does not merge into `main`, and no Android app, license, Production data, Worker/D1, secrets/keys, payment, backup/restore, RPO/RTO, deployment or traffic changed.

### 14.8. 25 December 2026 — replacement PR #172 merged and post-merge CI passed

Replacement [Website PR #172](https://github.com/berkah-pos/Berkahtigaputeri/pull/172) merged at `2026-12-25T03:46:20Z` to Website `main`, merge SHA `bbf510288d29595c70cc1dc7d5906bbc23114504`. Post-merge Website CI #657 / [run 51719394725](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51719394725) completed **SUCCESS** on that exact SHA.

Original PR #171 remains closed/unmerged; replacement PR #172 is merged. Canonical Section 77 / Section 14.6 remain intact, with Section 78 / Section 14.7 recording the conflict reconciliation. Both repositories had no open PRs at verification time. Android `main` and QA run #37 are unchanged.

Physical-device Demo Mode dashboard remains PASS with synthetic KPIs as previously recorded. Sales Growth Level 1 and Predictive Level 2 device screenshots remain pending; Cashier remains license-gated. No Android runtime, license, Production, Worker/D1, payment, backup/restore, RPO/RTO, release, deployment or traffic operation occurred.

## 15. Current-main source and API contract refresh — 26 December 2026

| Surface | Canonical current-main SHA | Exact CI / boundary |
|---|---|---|
| Website + licensing Worker | `39f3fc585950067f561a30603635d811f77b8796` | Website CI [51848985853](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51848985853) **SUCCESS**. Cloudflare Pages and Workers Build checks on the same commit completed SUCCESS; this does not establish active Worker version or traffic. |
| Android | `d2a84b4dbf2f7a03c7ba5f3004c500add8844318` | Android CI [51701682544](https://github.com/berkah-pos/btp/actions/runs/51701682544) **SUCCESS** for unit/lint/release-bundle quality and strict dependency verification. Signed Production release candidate job was SKIPPED, not PASS. |

The current Worker manifest contains **33 unique method/path entries**, not 25. `worker/tests/index.test.mjs` asserts count 33, uniqueness, all eight policy endpoints and exclusion of `GET /version.json` as a separate manifest entry. README, the current API contract and Child 07 map use the same count.

The eight additional endpoints provide read-only current policy/history, validate, preview, apply, schedule, cancellation and a feature-flag registry. Policy lifecycle tests are in-memory. Migration 0006 remains staged; the active D1 chain remains 12 tables through migration 0005. No remote TEST/Production policy-15 lifecycle is claimed.

**Prompt 11 policy:** official Android Developer Verification requirements were rechecked on 26 December 2026. The existing report remains materially aligned: owner-approved Organization/full-distribution route; Google Play/Play Console remains out of scope; Console account, identity verification and package registration remain NOT_STARTED. No account/payment/identity/package operation occurred.

**Android Demo Mode disclosure:** [Android PR #174](https://github.com/berkah-pos/btp/pull/174) separately addresses a Settings description that overstated unlicensed Cashier access. It remains OPEN / UNMERGED at this checkpoint; its changes are not in Android `main` and must not be described as merged or released.

**Limits:** source/CI evidence is not live Worker deployment/traffic, remote TEST schema, live Admin/TOTP/email/payment, signed customer APK, company HTTPS APK publication, or D1–D5 physical-device acceptance. Direct signed APK via Indonesian social-commerce handoff and company HTTPS remains the selected distribution model; Google Play/Play Console is not required. Overall Production remains NO-GO / BLOCKED.