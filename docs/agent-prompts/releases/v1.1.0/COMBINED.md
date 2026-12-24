# BERKAH POS Continuation Prompt Pack v1.1.0 — Combined Edition

This file combines all 12 prompts. The ZIP contains each prompt separately.


---

# PROMPT 00 — Mandatory startup, non-Play distribution policy, and guardrails

You are working on BERKAH POS. Before planning or editing, read the complete root `AGENTS.md` and `README.md` in the active repository, Issue [#134](https://github.com/berkah-pos/Berkahtigaputeri/issues/134) including its latest comments, the current readiness ledger, the latest report linked by Issue #134, and both canonical repositories: `berkah-pos/Berkahtigaputeri` and `berkah-pos/btp`.

## Owner-approved distribution direction

BERKAH POS will **not be published on Google Play**. The company plans to sell/distribute through its approved online social-commerce channels in Indonesia and deliver the Android application directly as a signed APK from a company-controlled HTTPS download location. Do not create a Google Play listing, Play Store assets, Play Billing integration, Play Console account, Play Console payment, or Play submission task. Do not describe Play Console as a prerequisite for product development or the selected sales channel.

This does **not** waive Android's APK signing, application identity, update-compatibility, consumer-safety, or developer-verification requirements. `Google Play Console` and `Android Developer Console` are different products. Google's Android Developer Verification policy is a separate current-policy issue for apps distributed outside Play; Prompt 11 must assess it from official sources. Do not create/pay for/register either console account, do not attempt to bypass an identity-verification requirement, and do not instruct customers to bypass Android safeguards. Escalate any decision requiring an account or legal identity verification to an authorized adult company representative.

## Technical rules for direct APK distribution

- Keep the source-configured Application ID `id.co.berkahtigaputeri.btp` unless a demonstrable source inconsistency and explicit owner approval justify a change. Kotlin namespace remains `id.berkahtigaputeri.basicpos`.
- Use a company-controlled, stable APK signing identity. Every distributed APK must be signed; future updates must retain compatible package identity and signing continuity. Never read, expose, regenerate, rotate, or replace signing material.
- `versionCode` is managed by a repository-controlled **internal release version ledger**, not Play Console history and never a CI run number. Assign a new positive monotonically increasing value only through the reviewed release process; do not guess one.
- Deliver the release-ready APK, not an AAB, to customers. AAB may remain an internal build/check artifact only if the existing workflow requires it; it is not the direct-install deliverable.
- Use social channels for promotion, customer contact, and order coordination. Treat the company-controlled HTTPS domain as the canonical source for APK download, release notes, checksums, identity/signature information, and update instructions. Do not treat a forwarded social-media attachment as the trusted canonical binary.
- Publish no APK or customer data in a public Actions artifact as a permanent distribution method. Review repository visibility and artifact exposure before any candidate handoff.
- Verify the actual approved commercial model from existing business records: do not silently change Basic POS from free promotional/offline app, or change SaaS/license pricing and entitlements, unless the owner has explicitly approved it.

Refresh current `main` SHAs, open/recent PRs, branches, workflows, runs, builds, deployments, and existing evidence. Treat an unmerged PR as real evidence. Search Project/Library history only when tools actually provide access; otherwise state the limitation. Preserve `PASS` and `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY`. Do not repeat Production archive/restore, RPO/RTO, key operations, staging E2E, live payment/email, or traffic changes to create proof. No browser automation.

For allowed source/test/docs work, use one feature branch and one focused PR; run relevant checks; never push to `main` or merge. A skipped job is not PASS. Append material evidence to Issue #134. Do not dispatch signing, publish/host an APK, change Worker Production metadata, deploy/promote, or change traffic without the separately required owner authorization and release gates.

Final response: existing completion; actual delta; exact CI/test result; PR/report/run links; Production impact; verified blockers; one next owner action.


---

# PROMPT 01 — Product readiness and cross-chat evidence reconciliation for direct distribution

Target: `berkah-pos/Berkahtigaputeri`; cross-check `berkah-pos/btp`.

Read Issue #134 and latest comments first. Compare the current Product Readiness assessment with `docs/PRODUCTION_READINESS.md`, the v1.1 report on open PR #133, Android release documents, direct-APK distribution requirements, and existing Child 07 reports. Refresh source SHAs and PR/run states.

Represent **product development readiness**, **direct APK distribution readiness**, **licensing/payment readiness**, and **Production Worker readiness** as separate decisions. Google Play publication is out of scope and must not be a release prerequisite. Do not create Play Console tasks, listings, payments, or submission checklists.

Reconcile only real documentation drift. The four Issue #134 workstreams must remain `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY`; link original evidence only and do not rerun. Production D1 migration run `51346723470` remains PASS for its exact migration/schema assertions. PR #133 is an open, valid evidence source; inspect its branch before creating anything and do not duplicate or merge it without owner authorization.

The direct-distribution readiness ledger must separately track: stable application ID; internally assigned monotonic `versionCode`; owner-controlled APK signing continuity; signed APK integrity and SHA-256; official HTTPS hosting; release metadata/changelog; install/update UX; customer support and consumer documentation; Android Developer Verification policy applicability in Indonesia and its 2027 expansion; and D1–D5 physical-device evidence. Do not claim any owner/live/device gate passed without evidence.

Do not assume direct sideloading will remain frictionless or use an unregistered-app workaround. Prompt 11 is the authoritative policy research task. Do not create/pay for any Google console account or initiate Production operations.

Deliver: discrepancy table, smallest docs-only correction if warranted, exact status and evidence links, CI result, and append-only Issue #134 comment. If PR #133 already covers a discrepancy, return `NO CHANGE REQUIRED` rather than duplicate it.


---

# PROMPT 02 — End-to-end application, licensing, and direct-sales dependency map

Target documentation: `berkah-pos/Berkahtigaputeri`; source references: `berkah-pos/btp`.

Refresh the existing end-to-end map from both current `main` trees. Do not reuse old SHAs or assume route/table counts. Inspect Worker route manifest and handlers, Astro pages/callers, Android API clients/state models, D1 schema/migrations, release metadata, APK hosting references, and tests.

Trace two separate business flows:
1. **Direct social-commerce sale/delivery:** owner-approved Indonesian online sales channel → approved order/contact process → payment confirmation mechanism already approved in business docs → customer entitlement/receipt if applicable → official HTTPS download page/manifest → signed APK → installation/update/support.
2. **App runtime:** Android licensing/version read-through to Worker and the separate Android-only POS workflow.

For each real API edge record method/path; caller and file:function; authentication/header/idempotency; validation; D1 tables read/written; state transition; response/error; side effect; and source test. Trace the exact release manifest/download URL semantics and whether the APK is hosted by a company-controlled service. Identify missing edges without inventing routes or channels.

Keep LicenseState, ActivationFlowState, DeviceCondition, OrderPaymentState, and DistributionReleaseState as distinct state machines. Add sequence diagrams and requirement → channel/caller → API → table/state → test matrices. Clearly distinguish business order/entitlement records from POS data.

Preserve that POS products, stock, sales, transactions, cashier activity, and reports remain local-only; no website/Worker route may upload, sync, or persist this POS data. Social-media commerce does not authorize a new POS cloud sync or analytics layer.

Google Play is not a channel or dependency in the approved design. Include Android Developer Verification as a separate policy dependency only; link to Prompt 11 and do not infer registration status.

Inspect existing dependency-map branches/PRs before editing. Keep this documentation-only unless a reproducible source defect is necessary. Validate route/table references and diagrams. No Production calls, payments, email, migrations, restore, key work, deployment, APK publication, or physical-device work. Open one focused PR and append exact SHA/evidence to Issue #134.


---

# PROMPT 03 — Worker API, D1 contract, and source-level regression quality

Target: `berkah-pos/Berkahtigaputeri`.

Audit current Worker handlers, route manifest, schemas/migrations `0001`–`0005`, migration/restore helpers, `/api/version` and `/version.json`, APK download metadata, webhook/order lifecycle, alert outbox, Admin auth, and tests. First compare current source with the latest dependency map/report and existing PRs. Fix only a reproducible source or test defect; do not add an API or change business semantics just to increase coverage.

Verify migration-history assertions include every immutable migration through `0005_child04_payload_hash_refund_timestamp.sql`; inspect TEST/Production/QRIS database-ID guards and fail-closed behavior using mocks/fixtures. Revisit the Child 04 TEST run's source branch/SHA provenance: classify the diverged-branch run correctly and do not present it as current-main proof. Fix a helper/test omission only if it is still present in current source. Do not rerun a restore or migration for evidence.

Check the direct-release manifest contract: versionCode/versionName, signed APK HTTPS URL, SHA-256, release notes, cache/security headers, raw response parity, and consistency with the actual app download/update caller. Verify it supports direct APK retrieval and does not imply Play Store distribution. Do not set any Production `PRODUCTION_*` values or upload a Worker Version.

Add or improve deterministic contract tests for route method/auth/validation, idempotency, webhook signature rejection, authoritative status handling, duplicate/retry outcomes, refund/reversal audit, Admin/alert behavior, and version/download endpoint byte/header contract where a real gap exists. Use synthetic data and mocked provider responses only.

No live Midtrans requests, email, real checkout, Production D1 writes, migrations, exports, restores, secret/key operations, staging deploys, Worker upload/promotion, traffic change, or APK publication. Maintain the no-R2 recovery design and owner-confirmed gate statuses.

Run narrow tests and relevant Worker CI; record actual outcomes. One feature branch/PR; append source SHA, tests, exact delta, and explicit no-Production-impact statement to Issue #134.


---

# PROMPT 04 — Android local-first quality and direct-APK release integrity

Target: `berkah-pos/btp`.

Read current Android architecture, `app/build.gradle.kts`, Room schemas/migrations, repositories, backup/restore implementation, cashier/checkout, QRIS reconciliation, analytics, release workflow, and test suites. Refresh `main` SHA and inspect active branches/PRs before editing.

Improve only verified code/test gaps. Prioritize Room migration validation using committed historical schemas and synthetic fixtures; local backup/restore validation; atomic checkout and stock invariants; pending-payment revenue exclusion; offline error paths; Room/DataStore coordination; and existing Sales Growth, Predictive Intelligence, and Profit Intelligence regression contracts.

Preserve Kotlin + Compose + Material 3 + MVVM + Repository, Room/SQLite, DataStore, manual DI, offline-first/local data, existing permission model, and only the approved Production/QA APK variants. Do not add cloud sync, backend, Firebase, analytics, telemetry, remote AI, new Internet permission, or third APK variant.

The selected distribution artifact is a **signed Production APK delivered directly**, not a Google Play listing or Play-dependent AAB delivery. Keep Application ID `id.co.berkahtigaputeri.btp` and Kotlin namespace `id.berkahtigaputeri.basicpos` unless a real source inconsistency and explicit approval justify change. Maintain the same company-controlled signing identity for compatible updates. `versionCode` must be assigned from the internal repository release ledger and increase monotonically; never query Play Console, use a CI run number, or guess a value.

Review whether the current workflow can safely produce a direct-distribution APK without Play Console inputs. Propose only the minimum workflow/docs change needed; keep existing signing secrets protected and fail closed. Do not run signed workflow, access signing secrets, generate/install a release APK, publish/host it, or dispatch QA. Do not install QA over a device containing real business data; QA shares package/signing identity and local stores. Device tests require synthetic data and explicit owner authorization.

Run unit tests and permitted non-browser emulator/instrumentation CI only when justified. Open one focused PR and add evidence to Issue #134.


---

# PROMPT 05 — Admin Console and observability source review

Target: `berkah-pos/Berkahtigaputeri`.

Admin Console `/admin/` and its Worker backend already exist. Do not rebuild the page, create duplicate routes, or weaken backend controls. Review current UI/callers against actual Worker route contracts and Child 06 requirements: first-owner enrolment, password + TOTP, logout/revocation, masked license listing, audit, config, monitoring, Resend queue visibility, HWID reset, and clock recovery.

Check source contracts for Secure/HttpOnly/SameSite cookies, CSRF, re-authentication, lockout/throttling, non-enumeration, PII masking, no-store/CSP, and absence of credentials/tokens in local/session storage. Review monitoring semantics: a missing backup-run or Worker-heartbeat event must remain UNKNOWN, never synthetic PASS; local archive activity is not automatically a D1 audit event.

The non-Play social-commerce direction does not authorize new POS data collection or change the Admin Console's existing tenant/read-only boundaries. Verify that order/licensing support views expose only their approved business/licensing scope and never POS products, inventory, transactions, or cashier activity.

Add tests or correct UI/source/docs only when a concrete mismatch is identified. Use static/unit/contract tests and non-browser tooling only; repository policy prohibits browser automation. Do not perform live Production enrolment/login/TOTP/session tests, send email, reset a real HWID, perform clock recovery, modify live config, or change secrets. Owner runtime acceptance remains separate.

Run focused UI/API contract tests and Website CI as applicable. Open a focused PR, record evidence and no-live-operation statement in Issue #134. If existing source/tests already meet the contract, report `NO CHANGE REQUIRED`.


---

# PROMPT 06 — Dependency, CI, and non-Play release supply-chain hardening

Targets: both canonical repositories.

Inspect current lockfiles, package manifests, Gradle verification metadata, Dependabot/security alerts, workflow permissions, Action pins, artifact retention declarations, path filters, release build inputs, and CI runs. Refresh existing dependency PRs/branches first to avoid duplicate upgrades.

For Astro, identify a safe dependency-update path that preserves the supported Astro major and does not downgrade Astro. Prefer minimal compatible updates; verify reproducible lockfile install, audit output, type/static checks, Astro build, and site validation. Do not force a major migration or replace the package manager without a documented requirement.

For Android, preserve the reviewed Gradle dependency-verification baseline and toolchain. Review the release pipeline for **direct signed APK distribution**: replace Play Console-based versionCode lookup with a source-controlled internal release ledger, if and only if a focused source/docs change is justified. Version assignment must be monotonic, reviewed, and independent of workflow run numbers. Do not generate a Play-only submission path. AAB may remain as an internal validation artifact only if current implementation requires it; it is not the customer delivery artifact.

For both repositories, check least-privilege workflow permissions, full-SHA-pinned Actions, untrusted-PR boundaries, timeouts/concurrency, explicit artifact retention, and minimal upload paths. Do not make public Actions artifacts the permanent customer download channel. A customer-facing APK must be hosted through the approved company-controlled HTTPS process with SHA-256 and signing continuity.

Do not alter repository/org settings, billing, Actions policy, secrets, environment reviewers, visibility, runner class, or delete artifacts. Keep standard GitHub-hosted runners and all required tests operational. Do not weaken/skip gates to obtain green status. Run narrow checks plus repository CI. One workstream per PR; append exact dependency/security/CI evidence to Issue #134. No browser automation, deployment, signing dispatch, APK publication, or Production operations.


---

# PROMPT 07 — Child 07 acceptance matrix and non-Play distribution reconciliation

Targets: both canonical repositories and existing 34-scenario Child 07 artifacts.

Preserve the 34 requirements and their acceptance semantics. Refresh current code/test evidence and source SHAs, but keep separate columns for source implementation, unit/CI, isolated TEST, deployed staging, Production, signed direct APK, Android developer-verification policy, and physical devices. Do not copy old code classifications or historical run results without rechecking.

Critical correction: Issue #134 supersedes the stale 23 December claim that staging E2E was unfinished. The owner confirms deployed staging E2E is complete; retain `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY` and map original evidence to applicable rows. Do not redeploy or rerun staging. The same no-repeat rule applies to owner-confirmed 12-table archive/TEST restore, Time Travel/RPO/RTO, and Ed25519 V2. Missing links mean evidence reconciliation, not re-execution.

Remove Google Play submission and Play Console account/payment as product acceptance requirements. Replace only those distribution-specific rows with appropriate **direct APK** acceptance: internal version ledger, stable package ID, signing continuity, APK digest/manifest, official HTTPS download, install/update behavior, Android OS/device coverage, and truthful customer installation guidance. Do not reduce technical acceptance merely because Play Store publication is removed.

Physical-device records D1–D5 remain `NOT_PROVIDED` in the latest Issue #134 checkpoint unless newer owner evidence exists. Do not infer five-device coverage. Android Developer Verification in Indonesia must be recorded as a separate policy gate using Prompt 11; never mark it passed based on a source build.

Run only local validators and deterministic source tests. No staging/Production deploy, real payment/email, backup/restore, key operation, signing dispatch, publication, or device installation. Produce a corrected report with discrepancy log and append-only Issue #134 evidence.


---

# PROMPT 08 — Permanent application identity and direct APK release preflight

Target source: `berkah-pos/btp`; cross-check Worker manifest and release docs in `berkah-pos/Berkahtigaputeri`.

The owner has selected **no Google Play publication**. Do not check Play Console availability, create/pay for a Play account, reserve a Play listing, or treat Play Console history as a prerequisite.

Verify current source values and all references: candidate/company Application ID `id.co.berkahtigaputeri.btp`, Kotlin namespace `id.berkahtigaputeri.basicpos`, Gradle property `btpApplicationId`, GitHub variable `BTP_APPLICATION_ID`, manifest/package checks, and the guard against alternate IDs. Search Worker metadata, documentation, release workflows, app update callers, and customer-facing material for conflicting IDs. Do not change the ID unless there is a demonstrable source inconsistency and explicit owner approval.

Document the correct distinction: the source value is the selected internal package identity; it is not a Play Store reservation. For direct distribution, preserve the same application ID and company signing identity across updates so Android recognizes the package as the same app. Android requires APKs to be digitally signed for installation/update; that requirement is independent of Google Play.

Replace Play Console-based `versionCode` language with an internal source-controlled release ledger, if the current workflow/docs require correction. The ledger must record previous released code, next approved code, versionName, source SHA, APK SHA-256, signer certificate fingerprint, release date, official download URL, and approval reference. Never assign a number from a CI run or guess one.

Assess Android Developer Verification separately using official current policy. Do not assume that no Play Store means no developer verification obligations. Do not create an Android Developer Console account, pay, register package names, use a personal account, or attempt to bypass verification. Escalate account/legal verification decisions to an authorized adult company representative; Prompt 11 owns detailed policy review.

Output a source-only identity/release audit, exact file references, required safe documentation/workflow changes, and unresolved policy/account gates. No signing secrets, signed build dispatch, APK generation/publication, Worker metadata mutation, or Production impact. PR only if a real defect exists.


---

# PROMPT 09 — Indonesian product documentation and direct-sales readiness

Targets: Android and website/Worker documentation.

Use latest Issue #134, current app/website source, open readiness PR/report, and owner-approved business docs. Reconcile Indonesian product description, Privacy Policy, Terms, Data Safety source review, feature descriptions, offline-first promise, pricing, licensing, and website marketing claims against actual shipped source. Distinguish implemented, source-tested, CI-tested, TEST-verified, owner-confirmed, and not yet evidenced. Do not advertise cloud/POS sync or a feature source does not provide.

The approved distribution direction is direct signed-APK distribution, with commercial promotion/sales through owner-approved online social-commerce channels in Indonesia. Do not create Google Play listing assets, Play Store submission instructions, Play Billing claims, or statements requiring a Google Play Console account. Do not change the commercial model without evidence: reconcile whether Basic POS remains a free offline promotional app and whether paid SaaS/licensing is the actual offer.

Prepare Indonesian customer-facing documentation for the verified product: what is sold, what the customer receives, official company download source, signed APK/checksum authenticity, version/update policy, supported Android versions, data ownership/offline behavior, backup responsibilities, privacy/contact/support/refund/complaint process, and installation safety. Do not tell customers to disable Play Protect, ignore OS security warnings, or bypass Android developer verification. Link Prompt 11 for any unresolved platform policy caveat.

Create/update a concise development-only roadmap covering Android local POS quality, Worker/API contract quality, Admin/monitoring source quality, dependency/CI security, direct-APK release/distribution, and documentation/evidence reconciliation. Every task must cite a real gap, acceptance criteria, and whether it needs owner/Production/device/policy action. Do not add feature scope merely to fill a roadmap.

Keep official website content in Bahasa Indonesia. Preserve four owner-confirmed completed gates and current PR #133 evidence. Submit one docs-only PR if real drift exists; otherwise return `NO CHANGE REQUIRED`. Append material records to Issue #134.


---

# PROMPT 10 — Indonesia social-commerce sales and direct APK delivery blueprint

Targets: `berkah-pos/Berkahtigaputeri` documentation; cross-check Android and Worker source.

Create a source-grounded business and technical blueprint for the owner's selected route: BERKAH POS is sold/promoted online through owner-approved Indonesian social-commerce channels and delivered directly as an Android APK. **Google Play publication and Google Play Console are not part of this business plan.** Do not create accounts, spend money, publish listings, send customer messages, accept payments, host binaries, or change Production in this task.

First reconcile the actual offer with approved business documents. Do not assume the Android Basic POS itself is paid, free, or a SaaS entitlement: the existing model may distinguish a free offline POS promotion from separately paid website SaaS/licensing. Record any uncertainty rather than rewriting prices, commissions, refunds, taxes, or license terms.

Map a minimal customer journey:
1. Social-commerce content/contact and product explanation.
2. Customer questions, eligibility and transparent offer/price/terms.
3. Order record and approved payment-confirmation process (documentation only; no live payment).
4. Receipt/invoice and any applicable license or entitlement issuance using existing approved Worker flows.
5. Link to company-controlled HTTPS download page and signed APK.
6. Verification material: versionName/versionCode, package ID, APK size, SHA-256, signing-certificate fingerprint or approved public identity information, release notes, release date, and supported Android version.
7. Customer installation guidance consistent with Android security prompts; no instructions to disable protections, evade verification, or install from untrusted mirrors.
8. Activation/onboarding, local data ownership, offline behavior, backup instructions, support, updates, cancellation/refund/complaint handling.

Treat social media as the discovery/order/contact channel, not the authoritative binary host. Canonical release files and metadata must be served from a company-controlled HTTPS domain with access controls appropriate to the commercial offer. Use signed APKs and stable signing continuity. The version ledger must be internal, monotonic, reviewed, and unrelated to Play Console or CI run numbers. Do not commit customer PII, order exports, private links, API credentials, or signing material.

Inspect current Worker `/api/version` and `/version.json` behavior and Android update-check callers before proposing changes. Do not create duplicate endpoints or assume the current manifest is a complete commerce/order system. No POS products, inventory, transactions, cashier activity, or reports may be uploaded or stored in the cloud.

Include operating roles, release approval, customer support owner, incident/takedown plan for a compromised APK, version rollback policy that does not downgrade app data, and minimal metrics that avoid telemetry in the Android app. Identify Indonesian consumer/privacy/tax/legal questions for qualified local review without asserting legal compliance.

Output: Indonesian-language journey map, release-delivery checklist, data-flow/privacy boundary, operational RACI, unresolved assumptions, acceptance criteria, and one documentation PR only if a real gap exists. No account registration, live commerce transaction, payment, email, APK publication, Production operation, or browser automation.


---

# PROMPT 11 — Android Developer Verification policy for direct distribution in Indonesia

Target: policy/readiness documentation in `berkah-pos/Berkahtigaputeri`; cross-check `berkah-pos/btp`. Research only; no account or identity actions.

The owner does not want Google Play publication or a Google Play Console account. Do not recommend Play Store as the default, create/pay for a Play Console account, or treat Play Console enrollment as a project task.

However, distinguish Google Play Console from **Android Developer Console**. Review the latest official Google/Android documentation at the time of execution:
- https://developer.android.com/developer-verification
- https://developer.android.com/developer-verification/guides
- https://developer.android.com/developer-verification/guides/faq
- https://support.google.com/android-developer-console/answer/16561738
- https://developer.android.com/distribute/marketing-tools/alternative-distribution
- https://developer.android.com/studio/publish/preparing
- https://developer.android.com/studio/publish/app-signing

As a known baseline to verify afresh, Google's published policy says developer-verification protections began on 30 September 2026 for installations from specified participating app stores in Brazil, Indonesia, Singapore, and Thailand on certified Android devices, with broader global expansion planned during 2027. Google's published FAQ distinguishes direct sideloading from participating app-store installs in the initial phase. Google says developers distributing only outside Play should use Android Developer Console for full distribution and package registration; a full-distribution account has a published $25 fee. A no-fee limited-distribution account is described for closed trusted groups (currently up to 50 devices), not general commercial mass distribution. Verify exact details and rollout updates from official pages; do not treat this snapshot as eternal.

Assess this business's actual proposed route: APK links promoted/sold through Indonesian social media and downloaded directly from a company-controlled HTTPS site (not through an app store). Explain separately:
- Whether the current enforcement phase applies to that exact direct-download channel in Indonesia on the report date.
- What users on certified devices may experience if the developer/package is unregistered.
- What changes are announced for 2027 and whether the company's no-console preference creates a future install-friction or availability risk.
- Whether a verified Android Developer Console full-distribution identity would be needed for frictionless/future-proof distribution, and the owner/legal prerequisites.
- How package identity and signing-certificate continuity relate to verification, installation, and updates.

Do not create or configure any account, pay any fee, submit identity/company documents, register a package, upload a verification APK, or access a private company credential. Do not use a limited-distribution account as a workaround for commercial mass distribution. Do not provide instructions for bypassing Android developer verification, using the advanced sideload flow to evade identity rules, using ADB for customer installs, disabling Play Protect, or ignoring platform security prompts.

Classify the result as one of: `NO_IMMEDIATE_DIRECT_SIDELOAD_ENFORCEMENT_FOUND`, `OWNER_POLICY_DECISION_REQUIRED`, `REGISTRATION_REQUIRED_FOR_TARGET_CHANNEL`, or `POLICY_UNCERTAIN`; define the evidence date and exact channel/device scope. If the owner refuses all Google developer-console accounts, state the resulting commercial distribution risk plainly and recommend pausing broad customer rollout until an authorized adult company representative makes a compliant decision. Development, source tests, and non-release CI may continue.

Append findings and official links to Issue #134. This prompt does not authorize release signing, app publication, a customer campaign, or any change to Production.