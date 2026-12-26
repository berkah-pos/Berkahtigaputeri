# BERKAH POS Continuation Prompt Pack v1.2.0

**Release date:** 25 December 2026  
**Release type:** prompt/documentation release only — not an Android application release.  
**Status:** Published on Website/Worker main through [PR #177](https://github.com/berkah-pos/Berkahtigaputeri/pull/177), merged 25 December 2026.  
**Canonical evidence register:** [Issue #134](https://github.com/berkah-pos/Berkahtigaputeri/issues/134)

## Purpose

v1.2.0 carries forward all established v1.1.0 workstreams and adds dedicated checkpoints for owner Admin acceptance, immutable policy revisions, preview/apply, optimistic concurrency, policy history/rollback, deterministic policy snapshots, scheduled changes/feature flags, TEST integration and the owner-approved one-time Trial.

The goal is that changing a business value already supported by shipped code is a D1 policy operation, not a Worker redeployment. Adding a new evaluator, API/schema, algorithm, security behavior or Android binary capability remains a controlled software release.

## Source baseline at release preparation

- Website/Worker `main`: `c0458952bb9ea1d3009d37dec10c7103071e9225` (PR #176 merged; Website CI #665 SUCCESS).
- Android `main`: `d2a84b4dbf2f7a03c7ba5f3004c500add8844318` (QA Preview run #37 and Android CI #1211 SUCCESS at last verified baseline).
- Both repositories had no open PRs at preparation time. Refresh SHAs, PRs and runs before executing.
- Owner screenshot reconfirms licensing Worker Version 76 active at 100% traffic. Do not promote newer uploaded versions without separate release gates and approval.
- Prompts 00–11 are carried forward unchanged from [v1.1.0 COMBINED.md](../v1.1.0/COMBINED.md); Prompts 12–21 are new.
- v1.1.0 remains preserved unchanged.

## Prompt map

| Prompt | Checkpoint |
|---:|---|
| 00–11 | Startup, readiness, dependency map, Worker/D1, Android local-first, Admin/observability, CI/supply chain, Child 07, package identity/direct APK, product docs, Indonesian social commerce, Android Developer Verification |
| 12 | Owner Admin Console operational acceptance |
| 13 | Immutable policy revision schema/migration (TEST first) |
| 14 | Policy APIs: validate, preview, apply, expected revision and idempotency |
| 15 | Admin UI: preview, history and rollback-as-new-revision |
| 16 | Trial/order/license snapshot semantics; pending trial snapshot defect |
| 17 | Scheduled policies and typed feature flags |
| 18 | Rollback/resilience acceptance |
| 19 | Integration and release gates |
| 20 | One-time owner-approved Trial request/activation, only after prerequisites |
| 21 | Continuous checkpoint coordinator and Issue #134 recorder |

## Execution order

Prompt 00 is mandatory. Reconcile 01–02; run relevant source/docs/quality tracks 03–11 without repeating completed evidence. Complete owner-controlled Admin acceptance (12) when owner is ready. Implement the policy core in order 13 → 14 → 15 → 16 → 17 → 18 → 19. Prompt 20 is deferred until snapshot semantics and live seven-day settings are verified and the existing one-time owner approval remains unused. Prompt 21 applies after every checkpoint.

## Permanent invariants

- No Google Play publication or Play Console requirement. Android Developer Verification remains a separate official-policy research checkpoint.
- Signed APK on company HTTPS hosting; social channels are promotion/contact/order coordination only.
- POS products, stock, transactions, cashier activity and reports remain local; no Worker/D1 POS data plane.
- D1 stores licensing/commercial metadata and typed policies only. Never store arbitrary executable code.
- Existing supported policy values must change without redeployment.
- Preview is read-only; apply is revisioned/audited/idempotent with expected revision; rollback creates a new revision; history is immutable.
- Define SNAPSHOT vs LIVE policies explicitly. A later change cannot silently alter an accepted order, pending trial or issued license.
- Preserve PASS and `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY`. Do not repeat Production archive/restore, RPO/RTO, keys, staging, live payment/email, signing/publication or device work.
- No agent handles secrets/TOTP/recovery material. No merges or Production changes without operation-specific approval.

## Universal checkpoint record

Every executed checkpoint must append to Issue #134: prompt/release ID, WIB timestamp, status, repo/SHA, files/diff, PR, tests/CI/build/deployment IDs, evidence links, Production impact, preserved gates, verified blocker and one next owner action. SKIPPED is not PASS.

## Integrity

- Full ZIP SHA-256: `f7aad80fc31276a70e79fc4ef4ae1c6f533532696f4619bbf82af776743309c4`
- Full COMBINED.md SHA-256: `891f16649320bd2dcc6b23fc617feba947f87b484432f21184edcbb3b612b983`
- Per-file hashes are included in `SHA256SUMS.txt`.
