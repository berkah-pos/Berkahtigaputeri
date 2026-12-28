# BERKAH POS — Versioned Agent Prompt Releases

**Canonical evidence register:** [Issue #134](https://github.com/berkah-pos/Berkahtigaputeri/issues/134)  
**Latest prompt release:** **v1.2.0** (published in the canonical repository; PR #177 merged)  
**Release family:** prompt/documentation releases only; not Android application releases.

## Release history

| Version | Date | Status | Distribution policy | Prompt files |
|---|---|---|---|---:|
| [v1.0.0](releases/v1.0.0/README.md) | 2026-12-24 | Historical / superseded | Play publication deferred; source, tests, CI and docs continue without Play Console payment | 10 (00–09) |
| [v1.1.0](releases/v1.1.0/README.md) | 2026-12-24 | Historical / carried forward | No Google Play publication planned; direct signed APK through approved Indonesian social-commerce channels | 12 (00–11) |
| [v1.2.0](releases/v1.2.0/README.md) | 2026-12-25 | **Published on main** ([PR #177](https://github.com/berkah-pos/Berkahtigaputeri/pull/177)) | Dynamic Business Control Plane, immutable/recoverable policy changes and continuous checkpoints | 22 (00–21) |

## Canonical prompt source files

- [v1.0.0 combined prompt source](releases/v1.0.0/COMBINED.md)
- [v1.1.0 combined prompt source](releases/v1.1.0/COMBINED.md)
- [v1.2.0 combined prompt source — published](releases/v1.2.0/COMBINED.md)

Each combined source preserves individual prompts under their original Prompt 00–09 / 00–11 headings. The original ZIP packages and separate combined companions are also archived in the ChatGPT Library under `/BERKAH POS/Prompt Releases/`; the GitHub combined files are the agent-readable source of record here.



## BTP-only Auto-Repair overlay — Prompt 22 v1.3.2

A scoped owner-approved Prompt 22 v1.3.2 governs fresh autonomous Android PR Auto-Repair in **berkah-pos/btp only**. It is a task-specific BTP overlay, not a replacement of this website repository's v1.2.0 general prompt release and not an authorization to send website/licensing Worker source or data to remote AI.

- Sole cross-repository progress record: [Issue #134](https://github.com/berkah-pos/Berkahtigaputeri/issues/134).
- BTP implementation specification: [docs/ANDROID_AUTONOMOUS_PR_AUTO_REPAIR.md](https://github.com/berkah-pos/btp/blob/main/docs/ANDROID_AUTONOMOUS_PR_AUTO_REPAIR.md).
- Owner/admin hardening procedure for both repositories: [main-branch protection runbook](https://github.com/berkah-pos/btp/blob/docs/harden-auto-repair-main-protection-gate-v1.3.2-20261228/docs/MAIN_BRANCH_PROTECTION_RUNBOOK.md).
- Owner decision and v1.3.1 alignment: [Issue #134 comment #8133658568](https://github.com/berkah-pos/Berkahtigaputeri/issues/134#issuecomment-8133658568).
- Do not implement, deploy or activate any corresponding repair service in this website repository. Its existing Worker remains the commercial licensing/transaction service under this repository's separate controls.

Prompt 22 v1.3.2 adds a hard prerequisite: active server-side main protection in both canonical repositories must be owner-verified before any write-capable Auto-Repair coordinator is enabled; the website repository remains outside the Auto-Repair write scope. See [Issue #134 security finding](https://github.com/berkah-pos/Berkahtigaputeri/issues/134#issuecomment-8134224579).

The general v1.2.0 prompt release remains the latest full release published in this repository until a complete versioned prompt release is separately added and verified. The BTP v1.3.2 prompt artifact must not be represented as already published here.

## Current distribution decision — carried forward from v1.1.0

- Google Play Store publication, Play Console account/payment, listing, Play Billing and Play submission are outside the approved company plan.
- The intended customer deliverable is a **signed APK** served from a company-controlled HTTPS download location.
- Indonesian social-commerce channels are promotion, customer contact and order-coordination routes, not the trusted canonical APK host.
- Preserve Application ID `id.co.berkahtigaputeri.btp`, Kotlin namespace `id.berkahtigaputeri.basicpos`, and APK signing identity continuity.
- `versionCode` must come from a reviewed, monotonic internal release ledger, never from Play Console history or CI run numbers.
- Android Developer Verification is a separate policy issue. Prompt 11 is research-only; it does not authorize account creation, payment, identity submission, package registration, or bypass.
- This policy does not authorize signing dispatch, APK publication/hosting, Worker Production changes, traffic changes, live payment/email, backup/restore, key operations, staging reruns, or physical-device execution.

## Non-negotiable cross-release rules

1. Read root `AGENTS.md`, both repository instructions where applicable, Issue #134 and the latest readiness report before each task.
2. Refresh main SHAs, PRs, branches, CI and deployment evidence. An open PR is durable evidence.
3. Preserve all PASS and `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY` states. Do not rerun completed Production backup/restore, RPO/RTO, key or staging operations to recreate evidence.
4. Work in focused feature branches and PRs. No direct main pushes, unauthorized merges, or Production mutations.
5. A skipped job is SKIPPED, not PASS. Source/CI tests are not proof of live operations or device acceptance.
6. Append material updates to Issue #134. Do not publish secrets, signing material, or customer data.

## Release artifacts and integrity

| Version | ZIP SHA-256 | Combined Markdown SHA-256 |
|---|---|---|
| v1.0.0 | `9b78c08f7b8a5f47b318fcc39d7f910c0c60c9c7cf24bcb0c653c4b8ae35b25b` | `ae6148b3ed4023f302357c359306cf598b58909fe98f3d125b3ae268d7249233` |
| v1.1.0 | `66756672ff8b6df9945044d107d66e4147c912a7af433525d13a7ce31a6dba88` | `e981b46027af0051d24d06899c23b8beea93aae83a49fb746b96eaffc9cd08f0` |
| v1.2.0 | `f7aad80fc31276a70e79fc4ef4ae1c6f533532696f4619bbf82af776743309c4` | `891f16649320bd2dcc6b23fc617feba947f87b484432f21184edcbb3b612b983` |

Per-file checksums and release manifests are stored inside each release directory. The ZIP hashes refer to the downloadable original packages; do not regenerate or replace historical releases without a new version.

## Owner-approved Child 07 initial-launch overlay

The v1.2.0 archive remains immutable. For the first single-owner deployment, use [Child 07 KISS Initial Launch Override](CHILD-07-KISS-INITIAL-LAUNCH.md) together with the v1.2.0 prompt sequence. It supersedes only the five-physical-device hard blocker for the initial limited release: one real owner-controlled phone is required; D2–D5 are `DEFERRED_POST_LAUNCH`. The original 34-scenario matrix remains the full post-launch compatibility record. This is a scope decision, not a false PASS or a release authorization.

## v1.2.0 additions
- Prompts 12–21 add Admin owner acceptance, immutable policy revisions, preview/apply, rollback, snapshot semantics, scheduled policies, TEST acceptance and continuous Issue #134 recording.
- Existing Prompts 00–11 are carried forward unchanged from v1.1.0.
- [v1.2.0 release README](releases/v1.2.0/README.md)
- [v1.2.0 release notes](releases/v1.2.0/RELEASE-NOTES.md)

## Related records

- [Issue #134 — Persistent Progress & Evidence Register](https://github.com/berkah-pos/Berkahtigaputeri/issues/134)
- [Prompt release v1.0.0 record](https://github.com/berkah-pos/Berkahtigaputeri/issues/134#issuecomment-8023924658)
- [Distribution decision revision v1.1.0](https://github.com/berkah-pos/Berkahtigaputeri/issues/134#issuecomment-8024106784)
- [Android reference note](https://github.com/berkah-pos/btp/blob/main/docs/AGENT_PROMPT_RELEASES.md)

This documentation archive is not an application release and does not authorize any operational release action.
