# Release Notes — BERKAH POS Continuation Prompts v1.2.0

**Date:** 25 December 2026  
**Type:** prompt/documentation release; not an app release.

## Added
- Carry forward Prompts 00–11 from v1.1.0 unchanged.
- Prompt 12: owner-controlled Admin Console operational acceptance.
- Prompt 13: immutable full-snapshot policy revision schema and TEST-first migration.
- Prompt 14: authenticated policy preview/apply/history APIs, expected-revision conflict and idempotency.
- Prompt 15: Admin UI preview, history and rollback-as-new-revision.
- Prompt 16: SNAPSHOT/LIVE semantics and the pending-trial `trial_days_snapshot` defect.
- Prompt 17: server-time scheduled policy activation and typed flags for already-shipped code.
- Prompt 18: TEST-only rollback/resilience acceptance.
- Prompt 19: integration and release gates.
- Prompt 20: previously owner-approved one-time Trial activation, only after prerequisites.
- Prompt 21: continuous Issue #134 checkpoint selection and append-only evidence recording.

## Operating objective
A supported business value changes through the owner-controlled policy plane without a Worker redeployment. New evaluators, routes, schemas, algorithms, security mechanisms and Android binary capabilities remain controlled releases. Policy history is immutable; rollback creates a new revision.

## Preserved boundaries
No Google Play requirement; Android Developer Verification remains separate. Signed APK on company HTTPS hosting; POS data remains local; D1 remains licensing/commercial metadata only. Preserve prior PASS and owner-confirmed gates. This prompt release does not authorize Production migrations/writes, Worker promotion/rollback, traffic, customer email, payment, trial/license issuance, signing or APK publication. Existing approvals remain operation-specific.
