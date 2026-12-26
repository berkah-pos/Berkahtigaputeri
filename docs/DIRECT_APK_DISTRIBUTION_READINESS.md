# BERKAH POS — Direct APK Distribution Readiness Ledger

**Snapshot date:** 24 December 2026  
**Document type:** Readiness/evidence ledger; not an Android application release.  
**Distribution decision:** No Google Play publication. Promote and coordinate orders through owner-approved Indonesian social-commerce channels; deliver the customer application as a signed APK from a company-controlled HTTPS location.  
**Overall direct-distribution decision:** **NO-GO for broad customer rollout until the independent artifact, hosting, policy and device gates below are evidenced.**

This ledger is a companion to the existing Production readiness report. It deliberately does not duplicate or replace Website PR [#133](https://github.com/berkah-pos/Berkahtigaputeri/pull/133), which already consolidates Production/Worker evidence and the four owner-confirmed completion corrections.

## 1. Source of truth and current snapshot

- Persistent register: [Issue #134](https://github.com/berkah-pos/Berkahtigaputeri/issues/134).
- Latest product-readiness decision: [Issue #134 comment #8021577513](https://github.com/berkah-pos/Berkahtigaputeri/issues/134#issuecomment-8021577513).
- Owner-approved non-Play/direct-APK decision: [Issue #134 comment #8024106784](https://github.com/berkah-pos/Berkahtigaputeri/issues/134#issuecomment-8024106784).
- Prompt 00 bootstrap reconciliation: [Issue #134 comment #8024437574](https://github.com/berkah-pos/Berkahtigaputeri/issues/134#issuecomment-8024437574).
- Website/Worker `main`: `31dcf4c430766189604cc970e9842746fbfbe4af`.
- Android `main`: `cf4493cacb1bf98d5ef1a806456954c5a8e14f02`.
- Consolidated Production readiness report: [PR #133 branch report v1.1](https://github.com/berkah-pos/Berkahtigaputeri/blob/docs/confirm-worker76-remains-active-post-build/docs/PRODUCTION_READINESS_REPORT_2026-12-24.md), report blob `29c5c3d6584e02034997ddd128950a5ef7ff741a`.
- Android package/namespace and release inputs: [app/build.gradle.kts](https://github.com/berkah-pos/btp/blob/main/app/build.gradle.kts).
- Android release workflow documentation: [RELEASE_PROCESS.md](https://github.com/berkah-pos/btp/blob/main/docs/RELEASE_PROCESS.md) and [ANDROID_SIGNED_RELEASE_READINESS.md](https://github.com/berkah-pos/btp/blob/main/docs/ANDROID_SIGNED_RELEASE_READINESS.md).
- Android customer terms: [TERMS_OF_SERVICE.md](https://github.com/berkah-pos/btp/blob/main/docs/TERMS_OF_SERVICE.md).
- Existing Child 07 records: [34-scenario acceptance report](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/docs/CHILD-07-ACCEPTANCE-REPORT.md) and [acceptance matrix](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/docs/CHILD-07-ACCEPTANCE-MATRIX.json).

The SHAs above are this audit snapshot, not eternal values. Recheck before a later release decision.

## 2. Four separate readiness decisions

| Readiness area | Decision at this snapshot | Evidence and boundary |
|---|---|---|
| **Product development** | **CORE IMPLEMENTED; PRE-RELEASE / NO-GO for customer release acceptance** | Issue #134's latest product assessment explicitly says the core is implemented while product release remains pre-release/no-go. Android main contains the local POS product and quality checks. Android CI [51488817461](https://github.com/berkah-pos/btp/actions/runs/51488817461) passed its unit/lint/release-bundle and strict dependency jobs; its signed candidate job was SKIPPED. A source/CI result is not a signed release or device acceptance. |
| **Direct APK distribution** | **NO-GO for broad customer rollout** | No verified signed customer APK, final APK SHA-256, canonical HTTPS APK URL, finalized internal release version ledger, or D1–D5 device acceptance is established in the inspected evidence. Android Developer Verification policy applicability remains a separate Prompt 11 gate. |
| **Licensing/payment** | **SOURCE IMPLEMENTATION EXISTS; PRODUCTION ACCEPTANCE NO-GO** | The PR #133 report records Admin/TOTP/session runtime acceptance, Resend delivery receipt plus owner inbox confirmation, and Midtrans Production merchant/E2E acceptance as not evidenced. Do not infer live payment/email readiness from mocks or source tests. |
| **Production Worker** | **EXISTING VERSION 76 ROUTING IS OWNER-EVIDENCED; NEW APK-METADATA RELEASE IS NO-GO** | PR #133 records Version 76 as the sole active licensing Worker version at 100% in the latest owner-supplied routing observation. Production D1 migration run [51346723470](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51346723470) remains PASS for migrations 0001–0005, 12 application tables, valid config singleton, finalizer and zero FK violations. Version 116 is not cleared for promotion: the five Android release-manifest values were reported absent. No fresh live Cloudflare request or Production mutation was performed for this ledger. |

These decisions must not be collapsed into one overall status. A working offline POS does not prove that a signed APK is available; a signed APK does not prove Production licensing/payment acceptance; a Worker build does not prove deployment or traffic promotion.

## 3. Direct APK distribution gates

The customer deliverable is a **signed APK**, not an AAB. An AAB may remain an internal build/check artifact only where the existing workflow requires it. Social channels are promotion, contact and order-coordination channels; the canonical APK, release metadata and checksums must come from company-controlled HTTPS hosting.

| Gate | Status | Evidence / remaining requirement |
|---|---|---|
| **Stable Application ID** | **SOURCE-CONFIGURED** | Android Gradle source configures `id.co.berkahtigaputeri.btp`; Kotlin namespace remains `id.berkahtigaputeri.basicpos`. This proves source configuration only. It is not a Play Store reservation and does not itself prove a signed install/update. Keep both values unchanged absent a demonstrated source inconsistency and explicit owner approval. |
| **Internal monotonic versionCode ledger** | **NOT ESTABLISHED** | Gradle consumes an explicit positive `btpVersionCode` for Production release tasks and fails closed when it is absent. No repository-controlled internal release-version ledger was found in the inspected Android source/docs. Current release docs still refer to Play Console history; that instruction conflicts with v1.1.0 and must be corrected in the focused Prompt 06/08 work. Do not guess a value or use a CI run number. |
| **Company signing identity continuity** | **SPECIFIED; NOT RELEASE-VERIFIED** | Existing workflow documentation specifies the owner-controlled signing identity and protected `android-release` Environment. Signing secrets/material were not accessed. The signed candidate job in Android CI [51488817461](https://github.com/berkah-pos/btp/actions/runs/51488817461) was SKIPPED; no new certificate/signature evidence is claimed. Preserve the existing signing identity; never read, expose, regenerate, rotate or replace signing material. |
| **Signed APK integrity and SHA-256** | **NOT EVIDENCED** | The latest inspected Android CI run did not execute the signed candidate job. Its unsigned AAB candidate is an internal build/check artifact, not the customer APK. No approved signed Production APK, final APK SHA-256 or release signer fingerprint was established in this audit. |
| **Official company-controlled HTTPS hosting** | **NOT EVIDENCED** | The company domain exists, but the inspected records do not establish an approved, customer-downloadable APK URL for a finalized signed artifact. Do not use forwarded social-media attachments or public Actions artifacts as the permanent canonical binary host. |
| **Release metadata and changelog** | **NOT READY** | The Worker Android-release manifest requires `versionCode`, `versionName`, `apkUrl`, `sha256` and `releaseNotes`. PR #133 records the corresponding five Production values as absent from Version 76 and Version 116 in its owner-supplied preflight. The historical HTTP 503 observation is not asserted as a fresh live result by this audit; current endpoint status remains unverified until an authorized read-only check supplies evidence. Do not populate placeholder values. |
| **Installation/update UX** | **SOURCE IMPLEMENTATION EXISTS; DEVICE ACCEPTANCE NOT PROVIDED** | Android source/docs describe an explicit update check, manifest/parity and checksum validation, private download staging, and user-confirmed Android installer flow. This does not prove installation, update compatibility or launch success on real customer devices. No physical install/update execution was done here. |
| **Customer support and consumer documentation** | **PARTIAL** | Android terms and README include company contact details and local-data responsibilities. They do not, in the inspected evidence, constitute a fully reconciled direct-APK customer handoff guide covering canonical-source authenticity, version/checksum verification, safe installation prompts, update policy, support escalation and complaint/refund handling for the selected social-commerce route. Prompt 09 owns that documentation reconciliation. |
| **Android Developer Verification policy** | **PENDING — PROMPT 11** | Do not assume direct sideloading is indefinitely frictionless or that the removal of Google Play removes Android platform verification obligations. Prompt 11 must verify current official Google sources for Indonesia and the 2027 expansion. No Google Play Console or Android Developer Console account, fee, identity submission, package registration or workaround is authorized by this ledger. |
| **Physical-device evidence D1–D5** | **NOT_PROVIDED** | The latest Issue #134 checkpoint and latest readiness report do not supply five physical-device records. The Child 07 matrix has device slots but no D1–D5 model/OS/RAM/test records. CI and emulator tests are not physical-device evidence. Do not infer coverage or repeat staging/Production work to fill these fields. |

### 3.1 Required internal release ledger fields

Before a customer APK can be approved, the repository-controlled release ledger must record at minimum:

- Previous released `versionCode` and the next owner-approved positive monotonically increasing `versionCode`.
- `versionName`, exact Android source SHA, release date and approval reference.
- APK SHA-256 calculated from the final signed APK bytes.
- Signing-certificate fingerprint or approved public signer identity evidence, without private signing material.
- Canonical company-controlled HTTPS download URL.
- Release notes/changelog for the exact same APK.

No next `versionCode` is assigned in this document.

### 3.2 Public Actions artifact boundary

The Android repository is public. A GitHub Actions artifact is therefore not confidential while available to repository readers. The bootstrap workflow's short retention does not make an artifact private. Any future signed-candidate handoff must follow the existing restricted-storage and owner-review requirements. Actions artifacts are not the permanent customer download location.

## 4. Child 07 evidence reconciliation

The current main-branch [Child 07 acceptance report](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/docs/CHILD-07-ACCEPTANCE-REPORT.md) and the [23 December acceptance-refresh branch report](https://github.com/berkah-pos/Berkahtigaputeri/blob/child-07/acceptance-refresh-20261223/docs/CHILD-07-ACCEPTANCE-REPORT.md) are historical 23 December snapshots. They record 34/34 acceptance scenarios BLOCKED and a code/test classification of 24 PASS, 9 PARTIAL and 1 NOT_RUN. The code/test classification is not an acceptance pass.

The reports also predate the latest Issue #134 owner confirmations and therefore contain stale statements that staging E2E, the current 12-table archive/TEST restore, Time Travel/RPO/RTO, or Ed25519 V2 still need execution. Those four statuses are superseded by Issue #134 and must remain exactly:

`OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY`

Do not copy the older Child 07 operational status text over those newer confirmations. Prompt 07 owns row-level reclassification of the 34 scenarios and must map original evidence without repeating completed operations. The D1–D5 records remain `NOT_PROVIDED` unless newer owner evidence is linked.

## 5. Documentation drift and ownership

| Existing source | Verified drift | Correct workstream |
|---|---|---|
| [PR #133 readiness report](https://github.com/berkah-pos/Berkahtigaputeri/pull/133) | Correctly consolidates the Production readiness and four owner-confirmed gates, but its Android release actions still request the next `versionCode` and package identity from Play Console history. | Do not duplicate or merge PR #133. This companion ledger separates the direct-APK track; Prompt 01 records the delta. |
| Android [README.md](https://github.com/berkah-pos/btp/blob/main/README.md) | Still describes Play Console package-availability verification and links a Play Store checklist. | Prompt 08/09. |
| Android [ANDROID_SIGNED_RELEASE_READINESS.md](https://github.com/berkah-pos/btp/blob/main/docs/ANDROID_SIGNED_RELEASE_READINESS.md) | Still contains Play Console package/version steps and an older Android main SHA in its status header. | Prompt 08. |
| Android [RELEASE_PROCESS.md](https://github.com/berkah-pos/btp/blob/main/docs/RELEASE_PROCESS.md) and `app/build.gradle.kts` | Still use Play Console history as the source of the next Production `versionCode`; no internal release-version ledger was found. | Prompt 06/08. |
| Child 07 report/matrix | Uses a 23 December evidence snapshot and contains statements superseded by the latest Issue #134 confirmations. | Prompt 07. |
| Official customer installation/support documents | Direct social-commerce-to-company-HTTPS APK guidance is not fully reconciled in the inspected customer docs. | Prompt 09/10. |

The open readiness PR [#133](https://github.com/berkah-pos/Berkahtigaputeri/pull/133) was inspected and remains valid evidence. Prompt archive PR [#136](https://github.com/berkah-pos/Berkahtigaputeri/pull/136) and Android prompt-reference PR [#164](https://github.com/berkah-pos/btp/pull/164) were also inspected; they are distinct documentation changes and were not modified by this ledger. This file does not duplicate their scopes.

## 6. Preserved statuses and prohibited operations

- Preserve the four `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY` gates exactly as recorded in Issue #134.
- Preserve Production D1 migration run [51346723470](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51346723470) as PASS for its exact assertions. Do not rerun it.
- Do not perform Production archive/restore, RPO/RTO, key generation/rotation/activation, staging reruns, live payment/email, signing dispatch, APK publication/hosting, Worker metadata mutation, Worker upload/promotion, traffic change or physical-device installation to create evidence.
- Do not create any Google Play listing, Play Store asset, Play Billing integration, Google Play Console account/payment or Play submission task.
- Do not create/pay for/register an Android Developer Console account or attempt to bypass Android security/verification.
- Preserve the Android offline-first boundary: POS products, stock, sales, transactions, cashier activity, reports and operational data remain local. No cloud POS sync, remote AI, telemetry or new Internet permission is authorized by this distribution decision.
- Do not silently alter the approved commercial model, prices, trial, licence entitlements or refund terms.

## 7. Next workstreams

1. Prompt 06/08: replace Play Console-based version instructions with the internal monotonic release ledger and reconcile the Android source/release documentation.
2. Prompt 07: refresh the 34-scenario matrix while preserving the four owner-confirmed completed gates and keeping D1–D5 separate.
3. Prompt 09/10: complete Indonesian direct-APK customer information and the social-commerce-to-company-HTTPS handoff.
4. Prompt 11: complete official Android Developer Verification policy research before any broad public customer campaign.

**Current owner decision required before public rollout:** the company must review the unresolved direct-APK artifact/hosting/device gates and Prompt 11 policy findings. No account or Production action is requested by this ledger.


---

## 9. Prompt 08 — Application ID and non-Play preflight correction — 24 December 2026

This addendum supersedes earlier snapshot statements in Section 3 that the internal release ledger was not present and that Play Console history was a source to inspect. The earlier text records the state at its original snapshot; this section records the current source state without changing any release or Production resource.

### Current identity source reconciliation

- Android `main`: `c7a4201f7296134343edccfc70d7fc3ade21e76e`.
- Website/Worker `main`: `36411c9ea0002f8ae8bceed5fd2b7f2578b5e72a`.
- Application ID in `app/build.gradle.kts` and `release/version-ledger.properties`: `id.co.berkahtigaputeri.btp`.
- Kotlin namespace in both source definitions: `id.berkahtigaputeri.basicpos`.
- Gradle property: `btpApplicationId`; Android CI/QA workflow maps GitHub variable `BTP_APPLICATION_ID` to that property.
- Gradle rejects a configured alternate Application ID. Release workflow validates the built AAB/APK manifest package against the approved `BTP_APPLICATION_ID`.
- The Android manifest has no hard-coded `package` attribute; Gradle owns the Application ID and namespace.
- `AppUpdateManager.kt` pins `EXPECTED_APPLICATION_ID` to the same value and checks Production build identity, downloaded APK package ID, version, SHA-256, non-debuggable state and signing-certificate continuity.
- Worker `version()` exposes only the five version metadata fields (versionCode, versionName, apkUrl, sha256, releaseNotes); it does not define a competing package ID. The Android updater validates the actual APK package before installation.

The selected Application ID is the permanent **internal Android package identity** for install/update compatibility. It is not a Play Store reservation and does not imply a Play listing.

### Corrections to the earlier snapshot

| Earlier text | Current state |
|---|---|
| “No repository-controlled internal release-version ledger was found.” | Superseded. Android now contains `release/version-ledger.properties` and `scripts/verify-release-version-ledger.py`; Gradle/CI consume this fail-closed ledger. |
| “Current release docs still refer to Play Console history.” | Superseded. Current `docs/RELEASE_PROCESS.md` and `docs/ANDROID_SIGNED_RELEASE_READINESS.md` specify direct signed APK and explicitly exclude Play Console/Play Store/Play Billing. The remaining `docs/STORE_LISTING.md` is an archived historical draft in Android PR [#168](https://github.com/berkah-pos/btp/pull/168). |
| “Availability must be confirmed in Play Console.” | Removed from the active identity decision. The internal Application ID is not reserved through Play Console. |
| Play Console history as a versionCode source | Not applicable. VersionCode must be owner-approved in the source-controlled ledger; never infer it from a CI run, old AAB, QA build or Play Console. |

### Current release ledger state — do not infer a version

The source ledger currently records:
- `distribution_model=direct_signed_apk`;
- `distribution_history_confirmed=false`;
- `first_release_confirmed=false`;
- last-distributed release fields empty; and
- `next_approved_version_code` empty.

This is intentionally fail-closed. No versionCode is assigned by this audit. A future release must record an owner-approved distribution-history decision and complete the monotonic release metadata required by the ledger.

The GitHub variable name is wired in workflow source, but its remote value was not independently inspected. Signing secrets, Environment reviewers and certificate material were not accessed.

### Non-Play and separate policy gates

- Google Play publication, Play Console account/payment, Play listing and Play Billing are not product acceptance requirements.
- Customer delivery remains a Production Signed APK from a company-controlled HTTPS location; social-commerce channels promote/coordinate but are not the canonical binary host.
- Android Developer Verification in Indonesia remains a separate Prompt 11 policy gate. This audit does not mark it passed and does not create an account, register package names, pay, submit personal identity or bypass verification.
- Signed APK bytes, signer continuity, SHA-256, official HTTPS hosting, live Worker metadata parity, install/update and physical-device acceptance remain separate gates. Android CI #1194 passing is not signed APK or device evidence.

### Evidence and impact

- Android CI [#1194 / run 51553430586](https://github.com/berkah-pos/btp/actions/runs/51553430586): SUCCESS for unit/lint/release-bundle and strict dependency verification; signed candidate job SKIPPED.
- Android source audit and archived legacy listing draft: [Prompt 08 PR #168](https://github.com/berkah-pos/btp/pull/168), currently open and unmerged.
- No Application ID/namespace change, remote variable update, Worker metadata mutation, signing dispatch, APK generation/install/publication/hosting, staging/Production operation, or traffic change was performed.

**Conclusion:** Application ID and namespace are consistent; no identity change is justified. Preserve both values. The remaining work is owner-controlled release-history/version approval, signed APK/hosting evidence and the separate Prompt 11 policy decision—not Play Console onboarding.


---

## 10. Prompt 01 — current-source and KISS initial-launch reconciliation — 26 December 2026

**Gate:** DIRECT_APK_INITIAL_RELEASE_READINESS  
**Disposition:** CURRENT_SOURCE_CI_RECONCILED / SIGNED_APK_NOT_EVIDENCED / ONE_PRIMARY_PHONE_NOT_RUN / D2_D5_DEFERRED_POST_LAUNCH / LIMITED_RELEASE_NO_GO.

This addendum supersedes only stale source/CI pointers and the old five-device initial-launch interpretation in earlier snapshots. Historical gate observations and the original full Child 07 scenario record remain preserved.

### 10.1 Current canonical source and CI snapshot

- Website/Worker main: 618f80f4852cb16fabfab71a605bd15f1aff0ba8. Website PR #248 removed the remaining BRImo-specific receiving-QR wording. Post-merge Website CI run 51923870167: SUCCESS. Cloudflare Pages check 160537376707: SUCCESS. Workers Builds check 160537377364: SUCCESS as a build check only; detailed output was not available in this reconciliation, so no Worker Version upload, deployment, promotion or traffic change is inferred.
- Android main: 35d34e3d7a37ba67d81e7d44ef09d80d81e0e40d. Android PR #177 removed BRI/BRImo-specific customer wording, duplicate BRI compatibility documentation and bank-branded fixtures while retaining provider-neutral static QRIS/manual reconciliation. Post-merge Android CI run 51925964237: SUCCESS for unit tests, lint, release-bundle checks and clean strict dependency verification. POS checkout and Room v1–v8 instrumentation run 51923266484: SUCCESS on PR head b5b24f8a4036621f8bc43739d38892fe204b33fc, the source snapshot merged by PR #177.
- The signed direct-APK release candidate job was SKIPPED in the recorded Android CI checks. A skipped signing job is not signed-APK evidence. No final Production APK, APK SHA-256 or signer-certificate fingerprint is established by these runs.

### 10.2 Initial launch device scope — owner-approved KISS rule

The owner-approved Child 07 KISS initial-launch override requires **one real owner-controlled physical Android phone** for the limited initial release. It supersedes the five-phone hard blocker only for this initial scope:

- D1 / primary phone: NOT_RUN until the actual phone install, activation and offline smoke evidence is captured.
- D2–D5: DEFERRED_POST_LAUNCH. They are not PASS, but they are not initial limited-release blockers.
- Emulator/CI is supplementary and cannot count as a physical phone or establish real-device HWID/hardware behavior.
- Compatibility claims must be limited to the exact phone and Android version actually tested.
- The historical 34-scenario Child 07 matrix remains intact: 34/34 acceptance outcomes remain BLOCKED in its full-matrix snapshot; source classifications 24 PASS / 9 PARTIAL / 0 FAIL / 1 NOT_RUN are not recalculated or represented as acceptance PASS. The KISS initial-release decision is a separate gate.

### 10.3 Current direct-APK gates

| Gate | Reconciled status | Evidence / next requirement |
|---|---|---|
| Application ID and namespace | SOURCE-CONFIGURED | id.co.berkahtigaputeri.btp and id.berkahtigaputeri.basicpos remain consistent in Android source and release ledger. Do not change them. |
| Distribution history / next versionCode | OWNER-BLOCKED / FAIL-CLOSED | release/version-ledger.properties still has distribution_history_confirmed=false, first_release_confirmed=false, no prior-distribution record and next_approved_version_code empty. An authorized adult company representative must confirm whether any direct APK was previously distributed and approve the next monotonic version through a reviewed ledger change. Do not infer a version from CI, QA or historical AAB records. |
| Company signing identity | NOT RELEASE-VERIFIED | Signing secrets and keystore were not accessed. Environment configuration/reviewer and public certificate fingerprint are not revalidated here. Keep the existing company signing identity; no key read, rotation, replacement or signing dispatch occurred. |
| Final Production Signed APK | NOT EVIDENCED | No signed customer APK, exact source/version metadata, signer-certificate fingerprint or final APK SHA-256 is linked. CI's signed candidate job was SKIPPED. |
| Company HTTPS artifact and version manifest | NOT EVIDENCED / LIVE STATE UNVERIFIED | No approved canonical APK URL, final hosted bytes, five-field manifest or live endpoint byte/header parity is established here. Do not upload a candidate, change Worker metadata or publish. |
| Primary physical phone | NOT_RUN | After a separately approved exact Production Signed APK exists, install and test on one owner-controlled phone: launch and identity; HWID v2 availability; valid TEST licence fixture; existing invalid/tampered/wrong-HWID rejection fixtures; local product/stock; one synthetic offline sale; history/report; restart; and verify POS operational data remains local. Capture masked model, Android/API, app ID, signer fingerprint and tested APK SHA-256. Do not use real customer or payment data. |
| D2–D5 | DEFERRED_POST_LAUNCH | No additional phone is required for the limited initial release. Do not claim broad Android 10–14 compatibility. |
| Worker version/manifest runtime | NOT_VERIFIED | The latest Workers Builds check is not active Worker traffic evidence. Existing owner-supplied Version 76 source mapping and earlier 100% routing observation remain historical/owner evidence; current active version, traffic and APK manifest values require an authorized read-only check when the exact candidate is ready. Version 229 remains upload-only/not promoted in the recorded evidence; do not promote it. |
| Live Owner Admin / payment / email acceptance | NOT_VERIFIED | Source/CI and owner-confirmed staging E2E do not prove live Owner TOTP/session/CSRF/config-save/audit, actual Resend delivery/inbox receipt, Midtrans Production merchant/credential acceptance or live settlement. Keep these owner-controlled. |
| Android Developer Verification | PENDING — PROMPT 11 | Separate official-policy checkpoint for Indonesia. Google Play/Play Console publication/account/payment is not required by the selected business model. No account registration, payment, identity submission or bypass is part of this engineering reconciliation. |
| Customer support and social-commerce handoff | PARTIAL | Social-commerce channels coordinate promotion/orders; company-controlled HTTPS is the canonical APK source. Customer authenticity, install/update, support escalation and complaints/refund handoff need final reconciliation before broad customer distribution. |

### 10.4 Preserved completed work and prohibitions

The following remain exactly OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY: current 12-table encrypted Production archive plus authorized TEST restore; Time Travel retention/archive cadence/measured RPO/RTO; Ed25519 V2 provisioning/validation; deployed staging end-to-end acceptance. Link original evidence only. Do not repeat any archive/restore, recovery drill, key operation, staging deployment, payment/email test or transaction to create a new report link.

Production D1 migration run 51346723470 remains PASS for its exact recorded scope; do not rerun. No Play Store task is required. Keep Android POS products, stock, transactions, cashier activity and reports local; do not add cloud POS synchronization.

This reconciliation performed no signing dispatch, keystore access, APK generation/publication/hosting, physical-device installation, live Admin login, email/payment/provider call, Production/TEST D1 mutation, Worker binding/version/deployment/traffic change or BRI activation/deletion.

**Decision:** direct customer distribution remains NO-GO. The next owner-controlled prerequisite is confirmation of direct-APK distribution history and approval of the next monotonic versionCode. Signed APK/hosting, one-phone smoke and live owner/provider/runtime acceptance remain separate subsequent gates.


---

## 11. Owner confirmation — no previous Production/direct APK — 26 December 2026

**Gate:** DIRECT_APK_DISTRIBUTION_HISTORY  
**Status:** \`OWNER_CONFIRMED_NO_PRIOR_DIRECT_DISTRIBUTION / FIRST_RELEASE_HISTORY_CONFIRMED / NEXT_VERSION_CODE_NOT_YET_APPROVED\`.

The owner explicitly confirmed that BERKAH POS has **never distributed a Production/direct APK**. The durable confirmation is [Issue #134 comment #8090507235](https://github.com/berkah-pos/Berkahtigaputeri/issues/134#issuecomment-8090507235).

The Android release-ledger change is proposed in [Android PR #178](https://github.com/berkah-pos/btp/pull/178):
- \`distribution_history_confirmed=true\`;
- \`first_release_confirmed=true\`;
- \`first_release_confirmation_reference\` points to the owner confirmation;
- all \`last_distributed_*\` fields remain empty;
- \`next_approved_version_code\` and \`next_version_approval_reference\` remain blank.

The first Production versionCode is expected to be \`1\` by the existing monotonic rule (no previous Production code + 1), but **it is not yet assigned or approved**. The owner confirmation of history is not a signing authorization or release approval. A separate reviewed owner approval must record the exact value \`1\` and its reference before Production signing can pass the release validator.

The CI-only \`ci_validation_version_code=1\` remains unsigned quality-validation input only; it is not a customer version, release approval, signed APK or distribution event.

No signing, APK generation, publication/hosting, physical-device operation, Worker/D1 mutation, payment/email or Production traffic change was performed by this confirmation.
