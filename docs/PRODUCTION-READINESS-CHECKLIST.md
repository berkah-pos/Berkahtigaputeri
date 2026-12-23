# Production Readiness — Source Evidence and Owner Gates

**Reviewed:** 23 December 2026  
**Website repository:** `berkah-pos/Berkahtigaputeri`  
**Current main:** `e106e199f840dd41ed998d86559c125640f183ea`  
**Decision:** **BLOCKED — source preflight is not Production runtime evidence.**

## Scope

This register records the source/test implementation for Production readiness without querying or changing live Production. It complements `worker/scripts/production-readiness-preflight.mjs` and the pinned TEST-only workflow `.github/workflows/licensing-production-readiness-test.yml`.

## Source-verified controls

| Control | Source evidence | Boundary |
|---|---|---|
| D1 schema | Exactly 12 application tables are defined in the shared allowlist. | Production table count is not queried by source preflight. |
| Migrations | Immutable migration files 0001–0005 are required. | Applied Production migration history remains owner/runtime evidence. |
| Legacy HWID finalizer | Deterministic SHA-256 finalizer, idempotent audit insert, and guarded TEST/Production migration scripts are checked. | Do not run migrations as part of this audit. |
| TEST isolation | TEST D1, Production D1, and QRIS IDs are pinned separately; TEST readiness accepts only read-only SELECT/approved PRAGMA statements. | No write or Production query is performed by this register. |
| License configuration | Worker validation fails closed for missing/corrupt/out-of-range configuration. | Live Production row validity is unverified. |
| Admin security | Source and tests cover PBKDF2, TOTP, server-side expiring/revocable sessions, Secure/HttpOnly/SameSite cookies, CSRF, and re-authentication for sensitive actions. | Owner enrolment and live Production login are not inferred. |
| Alerts | Resend and owner-alert delivery paths use idempotency and sanitized failure handling. | No Production email was sent or inbox receipt inferred. |
| Midtrans | Sandbox/Production credentials are distinct; webhook signature and GET Status controls are covered by tests. | Production merchant credentials are not inspected and no payment request is sent. |
| Backup | Production workflow checks the pinned D1 backend and current Time Travel bookmark. Local archive source enforces the 12-table allowlist, data-only export, age encryption, SHA-256 manifest, and plaintext cleanup. | Latest Production run #4 belongs to the retired R2 workflow and failed before export; no new local Production archive is evidenced. TEST backup #6 is not Production evidence. |
| Ed25519 | Android/Worker V1 public-key source parity and V2 validation gate are source-tested. Active-key default remains V1. | No V2 private key is generated, provisioned, or activated. |

## Owner-blocked Production evidence

The following checks deliberately remain `OWNER-BLOCKED` in the source preflight until their independent evidence exists:

1. Cloudflare Production Worker secrets/variables and deployed-source identity.
2. Production D1 exact schema, migration history, finalizer completion, valid config, and zero foreign-key violations.
3. Actual owner admin enrollment, TOTP login, recovery storage, CSRF rejection, session expiry, and logout revocation.
4. Resend alert delivery receipt and sender-domain authentication.
5. Midtrans Production merchant approval and correctly paired Production credentials.
6. Production D1 backend version `production`, a current Time Travel bookmark and confirmed plan retention window, a successful local age-encrypted Production archive with matching manifest, and a separately approved TEST-only restore from that archive.
7. Ed25519 V2 activation: owner-generated key pair, verified Android/Worker public-key fingerprint parity, protected private-key provisioning, and signed test vectors. V1 stays active until that sequence is complete.

## Existing TEST evidence

- Child 04 TEST run #12 succeeded for read-only pinned TEST D1 preflight and local Worker health/config smoke checks. It did not deploy a Worker, run writes, payments, or email.
- TEST backup run #6 succeeded for TEST export/encryption validation. It did not perform a restore and is not Production evidence.
- Website CI #439 passed the current main build/site/dependency validation; Android CI #1177 passed its quality and strict dependency jobs. These CI results do not replace the owner/runtime evidence above.

## Release decision

**NO-GO / BLOCKED.** Keep Production operations disabled until the owner-provisioned checks and required evidence are complete. Never substitute a present secret name, synthetic test value, unit test, or source inspection for live credential/runtime proof.
