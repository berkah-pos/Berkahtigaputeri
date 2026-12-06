# BERKAH POS OCDE — PHASE 08.2 REPORT

**Part:** 08.2 — Owner-Approved Issuance, Renewal, and Rotation  
**Status:** **FAIL — partial source implementation; release/exit gate blocked**  
**Part 08.3 permitted:** **NO**

## Repositories, branches, and commits inspected

### Android
- Repository: `berkah-pos/btp`
- Part 08.1 prerequisite branch: `feat/ocde-phase-08-1-credential-profile-trust-contracts`
- Part 08.1 head inspected: `1b59f55e23ad13f119a9d83e3a67e9969debf1c3` (PR #68, open; CI runs for that earlier head were green)
- Part 08.2 branch: `feat/ocde-phase-08-2-owner-approved-issuance-rotation`
- Part 08.2 PR: #69 (draft; stacked on PR #68)

### Website / control plane
- Repository: `berkah-pos/Berkahtigaputeri`
- Phase 08 prerequisite branch: `feat/ocde-phase-08-device-credential-lifecycle`
- Phase 08 prerequisite head inspected: `7aa1101e1af7796db62344c608a8db53e9fd6acd` (PR #41, open)
- Part 08.2 branch: `feat/ocde-phase-08-2-owner-approved-issuance-rotation`
- Part 08.2 PR: #43 (draft; stacked on PR #41)

The Part 08.1 and Phase 08 prerequisite pull requests were not merged at inspection time. The Part 08.2 branches therefore target those prerequisite branches rather than `main`.

## Files changed

### Android
- `app/src/main/java/id/berkahtigaputeri/basicpos/data/multiterminal/DeviceEnrollmentManager.kt`
- `app/src/main/java/id/berkahtigaputeri/basicpos/domain/multiterminal/DeviceTrustPolicy.kt`
- `app/src/test/java/id/berkahtigaputeri/basicpos/domain/multiterminal/DeviceTrustPolicyTest.kt`

### Website / control plane
- `functions/api/ocde/[[path]].ts`
- `functions/api/ocde/credential-lifecycle.mjs`
- `migrations/0006_ocde_credential_idempotency_and_audit.sql`
- `tests/ocde-credential-lifecycle.test.mjs`
- `docs/OCDE_CLOUDFLARE_PROVISIONING.md`

## Owner approval enforcement

**Source inspection: present.** The control plane approves a pending device only through the Owner-authorized route, scoped to the device's stored merchant and store. The approval write is conditional and rechecks the store's Inventory Authority assignment/epoch. Credential issuance reads the stored device row and requires its effective state to be `APPROVED`; role and capabilities continue to be derived from the stored enrollment role, not request fields. A client-provided elevated role/capability is not used to construct claims.

This is source-level verification only; no deployed D1/Pages endpoint was exercised.

## Issuance, renewal, and rotation implementation

### Implemented in source
- Server-side ES256 JWS signing remains behind the Cloudflare Pages Function environment secret. No issuer private key is added to Android or the repository.
- Credential expiry is persisted alongside the signed claim expiry.
- Renewal opens only in the final 24 hours of the 7-day credential lifetime. Android no longer rotates the serial on every status refresh.
- The issuance update uses optimistic conditions for merchant, store, device, installation, role, public-key fingerprint, authority epoch, prior serial, and prior credential version.
- A unique partial index prevents current serial collisions.
- A retry of the exact consumed challenge/proof returns the same current credential serial/JWS while that challenge is still fresh and the credential remains active and unexpired. Android retries the same request once after transport I/O failure.
- The signed trust roster invalidates replaced serials. Existing clients can continue using a previously accepted signed snapshot only until its configured freshness bound (five minutes); there is no indefinite overlap.
- The fingerprint contract is now lowercase 64-character SHA-256 hex over DER SPKI. Legacy Base64URL fingerprints are converted only after the server recomputes the SPKI digest and verifies that the stored value matches the old encoding. The conversion increments the store trust version.

### Not implemented — blocking
**Android Keystore key-pair replacement is not implemented.** The changes above renew the credential serial on the existing key; that is not a key rotation.

There is no old-key/new-key proof protocol, durable pending-rotation record on Android, server-side staged replacement credential, or two-phase activation/recovery path for a process crash or lost activation response. Implementing only a new key alias without that protocol could strand a device after the server changes its enrolled key. That work was intentionally not approximated.

The current idempotent retry is also bounded by the existing challenge validity interval. The client does not yet persist an in-flight challenge across process death; after challenge expiry it must obtain a new challenge, which can cause a new serial to be issued. The unique current-serial constraint and conditional update prevent two active serials, but the full interrupted-process idempotency requirement remains unverified.

## Lifecycle state machine

Existing source provides the core state transitions:
- `PENDING_APPROVAL → APPROVED` through Owner approval.
- `APPROVED → SUSPENDED` and `SUSPENDED → APPROVED` through Owner actions.
- Resume clears the prior credential serial/JWS and requires fresh issuance.
- `APPROVED / SUSPENDED → REVOKED`; there is no path that reactivates a revoked row.
- Re-enrollment after revocation uses a new invitation/device identity rather than reactivating the old credential.
- Authority handover advances the authority epoch; credentials scoped to the previous epoch are invalidated by the signed roster/epoch checks.

Part 08.2 adds explicit audit columns for actor type/device, reason code, credential serial, and authority epoch. Owner approval, suspension, resume, revocation, authority handover, issuance, and retry events populate the relevant metadata. Existing local lifecycle-domain transition validation remains in place.

## Tests executed — exact commands and actual outcomes

**No Part 08.2 test command was executed in this session. Do not treat the code changes as test-passed.**

The intended commands are:
- Website: `npm run check:site` (includes `tests/ocde-credential-lifecycle.test.mjs` through `test:ocde-auth`).
- Android: `./gradlew --no-daemon testDebugUnitTest compileDebugAndroidTestKotlin lintDebug`.

Execution blockers:
- A local `git ls-remote` attempt failed because this execution environment could not resolve `github.com`; no local checkout/test runner was available.
- The new PRs are stacked on prerequisite branches. The repository workflows currently filter `pull_request.branches` to `main`, so GitHub Actions returned no workflow runs for the Part 08.2 PR heads. No pass/fail test result exists for these new changes.
- Earlier green CI on Android PR #68 and website PR #41 is evidence only for those earlier head commits, not for the Part 08.2 commits.

## Security/privacy review

- No issuer private key, HMAC secret, or signing secret was introduced into Android, frontend source, repository files, or tests.
- Tests use runtime-generated ephemeral signing keys; no private key fixture is committed.
- No new network permission, analytics/telemetry, Firebase, backend for stock/transactions, or cloud operational-data store was added.
- Public-key normalization is derived from the enrolled SPKI and fails closed if the stored legacy digest does not match.
- Suspension/revocation and authority-epoch changes invalidate the credential; offline behavior remains fail-closed according to the signed snapshot freshness policy.

## Migration / compatibility notes

- New additive migration: `0006_ocde_credential_idempotency_and_audit.sql`.
- Apply migrations `0001` through `0006` in order before deploying the updated Pages Function. Migration 0006 has **not** been applied to the live D1 database in this work.
- No destructive Room migration or operational Room schema change was introduced.
- Legacy device fingerprint normalization occurs from the retained SPKI and is guarded by an exact legacy-hash comparison. Trust version advances when normalization occurs.
- The server-side issuer secret, D1 binding, Android pinned public JWK, and matching issuer key ID/build variables remain unprovisioned or unverified from this session. No production issuance is claimed.

## Known limitations / blockers

1. Full Android Keystore public-key rotation and interrupted two-phase recovery are not implemented.
2. In-flight issuance challenge state is not persisted across Android process death; idempotent retry is limited to the fresh challenge window.
3. Cloudflare Pages D1 binding, migration 0006, issuer private JWK secret, and matching Android public JWK/key ID are not verified in the deployed environment.
4. Physical Android testing against the configured issuer and deployed D1 was not performed.
5. Part 08.2 CI/test runs were not triggered by the current branch-target filters. No new test result is available.

**Final gate: FAIL.** Part 08.2 is not complete and must not be represented as production-ready. Keep PR #69 and PR #43 draft. **Do not start Phase 08.3 or Phase 09.**
