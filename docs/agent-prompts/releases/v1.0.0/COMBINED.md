# BERKAH POS — Continuation Prompt Pack v1.0.0

> Prompt/documentation release dated 24 December 2026. This is not an Android application release.


---

# BERKAH POS — Continuation Prompt Pack

**Release:** `v1.0.0`  
**Release date:** 24 December 2026  
**Purpose:** continue verified engineering, quality, and documentation work without requiring Google Play Console registration/payment or initiating a Production release.  
**Release type:** prompt/documentation release — **not** an Android application release.

## 1. What this pack permits

This pack limits active work to repository source, deterministic unit/contract tests, isolated TEST fixtures, CI validation, dependency/security review, dependency mapping, and documentation. These workstreams do not require a Google Play Console account or registration payment.

The Android application source already configures the candidate Application ID `id.co.berkahtigaputeri.btp`; the Kotlin namespace remains `id.berkahtigaputeri.basicpos`. The source configuration is not proof that Google Play has reserved or accepted the package ID. Keep the current candidate unchanged while Play publication is deferred.

## 2. Verified handoff baseline

- Persistent register: [Issue #134](https://github.com/berkah-pos/Berkahtigaputeri/issues/134).
- Website/Worker repository: [berkah-pos/Berkahtigaputeri](https://github.com/berkah-pos/Berkahtigaputeri), main checkpoint `31dcf4c430766189604cc970e9842746fbfbe4af`.
- Android repository: [berkah-pos/btp](https://github.com/berkah-pos/btp), main checkpoint `cf4493cacb1bf98d5ef1a806456954c5a8e14f02`.
- Website/Worker root `AGENTS.md` and Android root `AGENTS.md` both contain the cross-chat evidence protocol and refer to Issue #134.
- Website PR [#135](https://github.com/berkah-pos/Berkahtigaputeri/pull/135) and Android PR [#163](https://github.com/berkah-pos/btp/pull/163) were merged as instruction/documentation-only changes.
- Android CI [run 51488817461](https://github.com/berkah-pos/btp/actions/runs/51488817461) succeeded for the documented quality checks; its signed candidate job was skipped, not passed.
- Website readiness PR [#133](https://github.com/berkah-pos/Berkahtigaputeri/pull/133) remains open/unmerged and its report is valid branch evidence. Do not duplicate it or merge it without owner review of merge-side effects.

Refresh each SHA and live PR/run state before executing a prompt; the values above are a release snapshot, not eternal constants.

## 3. Preserve these completed gates — never rerun to create evidence

Issue #134 records these as `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY`:

1. Current 12-table Production encrypted archive and authorized TEST restore.
2. D1 Time Travel retention, archive cadence, and measured RPO/RTO.
3. Ed25519 V2 provisioning and validation.
4. Deployed staging end-to-end acceptance.

Only reconcile and link the original evidence. Do not repeat exports, restores, retention configuration, recovery drills, key generation/rotation/activation, staging deployments, or staging E2E tests because a current chat/report lacks an attachment.

Production D1 migration run [51346723470](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51346723470) is also a preserved PASS for its own scope: migrations 0001–0005, 12 application tables, valid config singleton, finalizer, and zero FK violations. Do not rerun it.

## 4. Items intentionally outside this release

These remain separate owner/release gates and are not prerequisites for source-level development:

- Checking package availability or historical version codes in Google Play Console.
- Generating a signed APK/AAB or dispatching any signing workflow.
- Configuring or changing production APK manifest variables, hosting an APK, uploading a Worker Version, promoting traffic, or deploying a Worker.
- Live Admin/TOTP/session acceptance, sending a live email, Midtrans Production payment, or real-provider calls.
- Any new Production export/restore, key operation, staging deployment/retest, or physical-device acceptance.

Do not guess `versionCode`, claim the package ID is reserved, or treat an unsigned AAB/green CI run as a release artifact. Any future account or publication administration must be handled by an appropriately authorized adult company representative; this pack contains no account-registration or payment steps.

## 5. Execution order

| Order | Prompt | Workstream | Google Play payment needed? |
|---:|---|---|---|
| 0 | `00-START-HERE-AGENT-BOOTSTRAP.md` | Mandatory startup and guardrails | No |
| 1 | `01-READINESS-EVIDENCE-RECONCILIATION.md` | Readiness/report/ledger consistency | No |
| 2 | `02-END-TO-END-DEPENDENCY-MAP.md` | Android ↔ Worker ↔ website/D1 traceability | No |
| 3 | `03-WORKER-API-D1-SOURCE-QUALITY.md` | Worker contracts and migration/test integrity | No |
| 4 | `04-ANDROID-LOCAL-FIRST-QUALITY.md` | Android local-first regression and Room tests | No |
| 5 | `05-ADMIN-CONSOLE-OBSERVABILITY.md` | Admin UI/API source and monitoring contract | No |
| 6 | `06-DEPENDENCY-CI-SUPPLY-CHAIN.md` | Dependency and CI hardening | No |
| 7 | `07-CHILD07-MATRIX-RECONCILIATION.md` | 34-scenario evidence classification | No |
| 8 | `08-APPLICATION-ID-NON-PLAY-PREFLIGHT.md` | Application ID and release identity source audit | No |
| 9 | `09-PRODUCT-DOCS-CONTINUOUS-READINESS.md` | Indonesian product docs and release-readiness upkeep | No |

Run each workstream in its own branch and PR. A prompt may return **NO CHANGE REQUIRED** if current source and evidence already satisfy it. Do not manufacture code changes to make every prompt produce a PR.

## 6. Universal output contract

Every agent must report:

1. What was already complete and the exact source of truth used.
2. What was inspected and changed, with repo + full SHA + file paths.
3. Tests and CI actually executed, including skipped jobs as `SKIPPED` (never `PASS`).
4. Direct PR/run/report/evidence links.
5. Production impact: explicitly state whether D1, secrets, keys, live payment/email, signing, APK publication, Worker deployment, or traffic changed.
6. The exact blocker, only when verified, and one next owner action.

Use append-only comments in Issue #134 for material milestones. No merge or Production change without explicit authorization.

## 7. Supersession notice

This pack supersedes the stale execution assumptions in `BERKAH-POS-P0-PROMPT-UPDATES-2026-12-23`, especially its statements that the four owner-confirmed completed workstreams above still require execution. The older audit remains historical; do not erase it. Resolve conflicts using Issue #134's latest comments and current PR/CI/evidence state.

---

# PROMPT 00 — Mandatory BERKAH POS startup and guardrails

You are working on BERKAH POS. Before planning or editing, read the complete root `AGENTS.md` and `README.md` in the active repository, Issue [#134](https://github.com/berkah-pos/Berkahtigaputeri/issues/134) including its latest comments, the current readiness ledger, the latest report linked by Issue #134, and both canonical repositories: `berkah-pos/Berkahtigaputeri` and `berkah-pos/btp`.

Refresh current `main` SHAs, open/recent PRs, relevant branches, workflow runs, builds, deployments, and prior evidence. Treat an unmerged PR as real evidence. Search Project/Library history only when your tools actually provide access; otherwise state that limitation and rely on the durable register. Never infer non-completion from missing chat context or from `main` alone.

Preserve `PASS` and `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY`. Do not repeat Production archive/restore, RPO/RTO, key operations, staging E2E, live payment/email, APK signing/publication, Worker upload/promotion, or traffic changes to create proof. No browser automation. Preserve Android offline-first/local-only architecture, no new Internet permission, no backend sync, no telemetry/remote AI, and the website's read-only tenant scope.

For an allowed source/test/docs task, create one feature branch and one focused PR; run relevant checks; never push to `main` or merge. A skipped job is not PASS. Append material evidence to Issue #134. If a task requires a Play Console lookup, signing identity, Production credential, live provider, physical device, or explicit owner operation, stop at that gate and continue other independent work.

Final response: existing completion; actual delta; exact CI/test result; PR/report/run links; Production impact; verified blockers; one next owner action.

---

# PROMPT 01 — Readiness ledger and cross-chat evidence reconciliation

Target: `berkah-pos/Berkahtigaputeri`; cross-check `berkah-pos/btp`.

Read Issue #134 and latest comments first. Compare its latest Product Readiness assessment with `docs/PRODUCTION_READINESS.md`, the v1.1 report on open PR #133, Android signed-release readiness, and existing readiness/Child 07 reports. Refresh source SHAs and PR/run states.

Resolve documentation drift only. In particular, the four Issue #134 workstreams must remain `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY`; reconcile original evidence references only and do not rerun them. Production D1 migration run `51346723470` remains PASS for its exact migration/schema assertions. PR #133 is an open, valid evidence source; inspect its branch before creating anything and do not duplicate its report or merge it. Correct stale main-ledger rows only through a focused documentation PR when the correction is demonstrably missing and owner policy allows it.

Keep source/CI, TEST, staging, Production, signed-artifact, and physical-device evidence separate. Historical HTTP 503 is not a current observation. Do not infer a live endpoint state without a fresh authorized read-only result. Never publish secrets or private evidence.

Deliver: a compact discrepancy table, smallest doc-only diff if needed, validation result, updated evidence links, and an append-only Issue #134 comment. If the existing PR/report already covers the delta, return `NO CHANGE REQUIRED` with citations rather than opening a duplicate PR. No Production operation, deploy, merge, payment, email, key or signing action.

---

# PROMPT 02 — End-to-end dependency map from current source

Target documentation: `berkah-pos/Berkahtigaputeri`; source references: `berkah-pos/btp`.

Refresh the existing end-to-end map from both current `main` trees. Do not reuse the 23 December SHAs or assume old route/table counts. Inspect Worker route manifest and handlers, Astro pages/callers, Android API clients/state models, D1 schema/migrations, and tests.

For each real edge record: method/path; caller and file:function; auth/header/idempotency; request validation; D1 tables read/written; state transition; response/error; side effect; source test. Trace website-to-Worker licensing/admin/payment flows and Android-to-Worker licensing/update flows separately from Android-only POS flows. Explicitly preserve that POS products, stock, sales, transactions, cashier activity, and reports remain local-only; no website/Worker path may sync or persist POS data.

Represent LicenseState, ActivationFlowState, DeviceCondition, and OrderPaymentState as distinct state machines. Add sequence diagrams and requirement → caller → API → table/state → test matrices. Mark source tracing separately from TEST/staging/Production/device acceptance; do not claim end-to-end validation from source mapping.

Before editing, inspect any existing dependency-map branch/PR and the last known map. Keep this documentation-only unless a separately verified source defect is necessary. Validate links, route/table references, and generated diagrams. No Production calls, payments, email, migrations, restore, key work, deployment, or physical-device work. Open one focused PR and append its exact SHA/evidence to Issue #134.

---

# PROMPT 03 — Worker API, D1 contract, and source-level regression quality

Target: `berkah-pos/Berkahtigaputeri`.

Audit current Worker handlers, route manifest, schemas/migrations `0001`–`0005`, migration/restore helpers, version-manifest handler, webhook/order lifecycle, alert outbox, admin auth, and tests. First compare current source with the latest map/report and existing PRs. Fix only a reproducible source or test defect; do not add an API or change business semantics just to increase coverage.

Verify migration-history assertions include every immutable migration through `0005_child04_payload_hash_refund_timestamp.sql`; check TEST/Production/QRIS database-ID guards and fail-closed behavior using mocks/fixtures. Revisit the Child 04 TEST result's source branch/SHA provenance: classify the diverged-branch run correctly and do not present it as current-main proof. Fix a test/helper omission only if it is still present in current source.

Add or improve deterministic contract tests for route method/auth/validation, idempotency, webhook signature rejection, authoritative status handling, duplicate/retry outcomes, refund/reversal audit, and version endpoint byte/header contract where a real gap exists. Use synthetic data and mocked provider responses only. No live Midtrans requests, email, real checkout, Production D1 writes, migrations, exports, restores, secrets, key operations, staging deploys, Worker upload/promotion, or traffic change. Maintain no-R2 recovery design.

Run the narrow test suite and relevant Worker CI; record actual outcomes. One feature branch/PR; append the source SHA, tests, exact delta, and explicit no-Production-impact statement to Issue #134.

---

# PROMPT 04 — Android local-first quality and regression hardening

Target: `berkah-pos/btp`.

Read the current Android architecture, `app/build.gradle.kts`, Room schemas/migrations, repositories, backup/restore implementation, cashier/checkout, QRIS reconciliation, analytics, and test suites. Refresh the main SHA and inspect active branches/PRs before editing.

Improve only verified code/test gaps. Prioritize Room migration validation using committed historical schemas and synthetic fixtures; local backup/restore validation; atomic checkout and stock invariants; payment-status handling (pending amounts must not count as confirmed sales); offline error paths; DataStore/Room coordination; and regression coverage for existing Sales Growth, Predictive Intelligence, and Profit Intelligence contracts. Do not invent features or alter business rules without a source requirement.

Preserve Kotlin + Compose + Material 3 + MVVM + Repository, Room/SQLite, DataStore, manual DI, offline-first local data, and the current permission model. Do not add cloud sync, backend, Firebase, analytics, telemetry, remote AI, new Internet permission, or a third APK variant. Do not generate a debug APK. Do not install QA over an installation with real business data: QA shares the same package/signing identity and local stores; any future device test uses a controlled dedicated device with synthetic data and explicit owner approval.

Run unit tests and permitted emulator/instrumentation CI only when needed; do not dispatch signed release, read signing secrets, guess versionCode, produce a release artifact, publish APK, or access Play Console. Open one focused PR and add evidence to Issue #134.

---

# PROMPT 05 — Admin Console and observability source review

Target: `berkah-pos/Berkahtigaputeri`.

Admin Console `/admin/` and its Worker backend already exist. Do not rebuild the page, create duplicate routes, or weaken backend controls. Review current UI/callers against real Worker route contracts and Child 06 requirements: first-owner enrolment, password + TOTP, logout/revocation, masked license listing, audit, config, monitoring, Resend queue visibility, HWID reset, and clock recovery.

Check source contracts for Secure/HttpOnly/SameSite cookies, CSRF, re-authentication, lockout/throttling, non-enumeration, PII masking, no-store/CSP, and absence of credentials/tokens in local/session storage. Review monitoring semantics: a missing backup-run or Worker-heartbeat event must remain UNKNOWN, never synthetic PASS; local archive activity is not automatically a D1 audit event.

Add tests or correct UI/source/docs only when a concrete mismatch is identified. Use static/unit/contract tests and non-browser tooling only; repository policy prohibits browser automation. Do not perform live Production enrolment/login/TOTP/session tests, send email, reset a real HWID, perform clock recovery, modify live config, or change secrets. Owner runtime acceptance remains separate.

Run focused UI/API contract tests and Website CI as applicable. Open a focused PR, record evidence and no-live-operation statement in Issue #134. If existing source/tests already meet the contract, report `NO CHANGE REQUIRED`.

---

# PROMPT 06 — Dependency, CI, and supply-chain hardening

Targets: both canonical repositories.

Inspect current lockfiles, package manifests, Gradle verification metadata, Dependabot/security alerts, workflow permissions, Action pins, artifact retention declarations, path filters, and current CI runs. Refresh existing dependency PRs/branches first to avoid duplicate upgrades.

For the Astro website, identify a safe dependency-update path that preserves the supported Astro major and does not downgrade Astro. Prefer minimal compatible updates; verify lockfile reproducibility (`npm ci` or the repo's declared package-manager command), audit output, type/static checks, Astro build, and site validation. Do not force a major migration or replace the package manager without a documented requirement.

For Android, preserve the reviewed Gradle dependency-verification baseline and toolchain. For both repos, check least-privilege workflow permissions, full-SHA-pinned third-party Actions, untrusted-PR boundaries, timeouts/concurrency, explicit artifact `retention-days`, and minimal artifact upload paths. Fix only a verified source-controlled issue. Do not alter repository/org settings, billing, Actions policy, secrets, environment reviewers, visibility, runner class, or delete artifacts.

Keep standard GitHub-hosted runners and all required tests operational. Do not weaken or skip quality gates to obtain a green result. Run the narrow checks plus repository CI. One workstream per PR; append exact dependency/security/CI evidence to Issue #134. No browser automation, deployment, signing, or Production operations.

---

# PROMPT 07 — Child 07 34-scenario matrix reconciliation

Targets: both canonical repositories and the existing 34-scenario Child 07 artifacts.

Preserve the 34 requirements and their acceptance semantics. Refresh current code/test evidence and source SHAs, but keep separate columns for source implementation, unit/CI, isolated TEST, deployed staging, Production, signed artifact, and physical devices. Do not copy old 24/9/1 code classifications or historical run results without rechecking.

Critical correction: Issue #134 supersedes the stale 23 December claim that staging E2E was unfinished. The owner confirms deployed staging E2E is complete; retain `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY` and map the original evidence to applicable rows. Do not redeploy or rerun staging. The same no-repeat rule applies to the owner-confirmed 12-table archive/TEST restore, Time Travel/RPO/RTO, and Ed25519 V2 workstreams. Missing links mean evidence reconciliation, not re-execution.

Do not mark a scenario PASS merely because code/CI passes. Physical-device records D1–D5 remain `NOT_PROVIDED` in the latest Issue #134 checkpoint unless newer owner evidence is found. Do not infer five-device coverage. Reconcile the original 34-row matrix, preserve failed/historical runs, and record why each acceptance status is supported.

Run only local validators and deterministic source tests. No staging/Production deployment, real payment/email, backup/restore, key operation, signing, publication, or device installation. Produce a corrected report with a discrepancy log and append-only Issue #134 evidence.

---

# PROMPT 08 — Application ID and non-Play release preflight

Target source: `berkah-pos/btp`; cross-check Worker manifest docs in `berkah-pos/Berkahtigaputeri`.

Verify the source contract from current `main`: candidate Application ID `id.co.berkahtigaputeri.btp`, Kotlin namespace `id.berkahtigaputeri.basicpos`, Gradle property `btpApplicationId`, `BTP_APPLICATION_ID` workflow input, manifest/package checks, and the guard that rejects any alternate app ID. Search release docs and workflows for conflicting values. Do not change the ID unless a demonstrable source inconsistency exists and the owner approves the correction.

Document the key distinction: the value configured in source is a candidate package ID, not proof of Play Console availability, account ownership, or first-publication status. Do not access Play Console, attempt package reservation, create/pay for a developer account, guess the next `versionCode`, dispatch QA/signed workflows, use signing secrets, produce signed artifacts, upload APK/AAB, or change Worker manifest variables. Any future console/account administration is outside this task and belongs to an appropriately authorized adult company representative.

Confirm development and non-release CI remain independent of Google Play publication. Do not weaken the release `versionCode` gate or change the permanent ID to avoid a future store check. Output a source-only identity audit, exact file references, and a clear list of what remains unknowable until authorized Play Console verification. No Production impact; PR only if an actual source/docs defect exists.

---

# PROMPT 09 — Product documentation and continuous development readiness

Targets: Android and website/Worker documentation.

Use the latest Issue #134 record, current app source, website source, and the open readiness PR/report. Reconcile the Indonesian product description, privacy policy, terms, Data Safety source review, feature descriptions, offline-first promise, and website marketing claims against actual shipped source. Distinguish implemented, source-tested, CI-tested, TEST-verified, owner-confirmed, and not yet evidenced. Do not advertise a cloud/POS-sync capability or a feature that source does not provide.

Create or update a concise development-only roadmap that groups work into: Android local POS quality, Worker/API contract quality, admin/monitoring source quality, dependency/CI security, and documentation/evidence reconciliation. Every proposed task must cite a real source gap or explicit requirement, include acceptance criteria, and identify whether it needs owner/Production/Play/device action. Do not add feature scope simply to fill a roadmap.

Keep official website content in Bahasa Indonesia. Do not create Play Store listing assets, claim package reservation, publish a release, or update pricing/legal claims without verified owner-approved facts. Preserve the four owner-confirmed completed gates and current readiness PR evidence. Submit one docs-only PR if a real drift exists; otherwise return `NO CHANGE REQUIRED`. Append any material record to Issue #134.

---

# Release notes — v1.0.0

## Added
- A no-Google-Play-payment continuation track for source, tests, CI, TEST fixtures, and documentation.
- Nine focused workstream prompts covering readiness reconciliation, dependency mapping, Worker quality, Android quality, Admin Console, CI/supply chain, Child 07 matrix, Application ID, and product documentation.
- A mandatory startup prompt aligned with the cross-agent protocol already present in both repositories.

## Corrected assumptions
- The four owner-confirmed completed workstreams are evidence-reconciliation-only, not execution tasks.
- Open PR #133 is valid evidence and must not be duplicated or merged without review.
- The Application ID in Gradle is a source-configured candidate, not a Play Console reservation.
- A skipped signed-candidate job is not release PASS.

## Explicitly excluded
- Google Play Console registration/payment or package availability checks.
- Signing, APK/AAB publication, Worker manifest configuration/promotion, Production operations, live payment/email, staging redeployment, key operations, and physical-device acceptance.