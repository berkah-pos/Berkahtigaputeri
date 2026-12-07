# BERKAH POS OCDE — PHASE 08 REPORT

**Phase:** 08 — Device Certificate Issuance And Revocation  
**Status:** FAIL  
**Phase 09 permitted:** NO  
**Report date:** 6 December 2026

## Repositories/branches/commits inspected

- Android repository: `berkah-pos/btp`
  - Base: `main` at `8b8f942c10077f6dcc704c5279fc1536d917d7da`
  - Branch: `feat/ocde-phase-08-device-credential-lifecycle`
  - Latest inspected commit: `130851b943a93554ae078aee98d369cab3a46365`
  - Draft PR #66: https://github.com/berkah-pos/btp/pull/66
- Website repository: `berkah-pos/Berkahtigaputeri`
  - Base: `main` at `0859e08ec58d12d80f6005ce6e5fa9ba95e8b412`
  - Branch: `feat/ocde-phase-08-device-credential-lifecycle`
  - Latest inspected commit before this report: `47ef8bf0383f0d6ab721ea69a17a8fcd031bc9ac`
  - Draft PR #41: https://github.com/berkah-pos/Berkahtigaputeri/pull/41

Both PRs remain open as drafts. No branch was merged to `main`.

## Files changed

### Android — `berkah-pos/btp`

- `app/src/main/java/id/berkahtigaputeri/basicpos/domain/multiterminal/DeviceTrustPolicy.kt` — trust receipt/freshness model, high-risk decision policy, Authority relay acceptance rules and pure nonce/sequence replay policy.
- `app/src/main/java/id/berkahtigaputeri/basicpos/data/multiterminal/DeviceSignedTokenVerifier.kt` — ES256 JWS verification, public-only P-256 issuer key enforcement, claim profile and signature validation.
- `app/src/main/java/id/berkahtigaputeri/basicpos/data/multiterminal/DeviceEnrollmentManager.kt` — signed credential/snapshot verification, monotonic trust cache, credential state handling and fail-closed authorization entry points.
- `app/src/test/java/id/berkahtigaputeri/basicpos/domain/multiterminal/DeviceTrustPolicyTest.kt` — adversarial policy tests.
- `app/src/androidTest/java/id/berkahtigaputeri/basicpos/data/multiterminal/DeviceSignedTokenVerifierTest.kt` — on-device JWS signature/verifier tests using ephemeral test keys only.

### Website — `berkah-pos/Berkahtigaputeri`

- `functions/api/ocde/credential-lifecycle.mjs` — ES256 signing primitives, credential claims, role capability profile, trust snapshot profile and authorization helper.
- `functions/api/ocde/[[path]].ts` — status snapshot issuance, 7-day credential issuance/rotation, conditional credential update and Owner suspend/resume/revoke routes.
- `migrations/0005_ocde_credential_lifecycle.sql` — additive trust version, credential serial/version and suspension metadata with invalidation triggers.
- `tests/ocde-credential-lifecycle.test.mjs` — server-side signing, lifecycle and adversarial tests.
- `src/pages/admin/perangkat.astro` — Owner suspension, reactivation and permanent revocation controls.
- `package.json` — adds lifecycle tests to the OCDE test command.
- `docs/OCDE_CONTROL_PLANE_SPEC.md` — updates credential and trust model.
- `docs/OCDE_CLOUDFLARE_PROVISIONING.md` — updates migration, key provisioning and operational limitations.

## Implementation completed

1. Retained the existing ES256 JWS application-credential design. This is not an X.509 certificate or TLS client certificate.
2. Defined device claims binding issuer, audience, serial, merchant/store/device/installation, public-key fingerprint, role capabilities, credential version, authority epoch, challenge ID/nonce hash and validity.
3. Added Owner-approved issuance and 7-day credential rotation. Candidate signing precedes an optimistic conditional DB update so an issuer-signing failure does not mutate the active credential serial/version.
4. Added Owner suspend, resume and permanent revoke. Resume clears the previous serial and requires new issuance. Inventory Authority handover is required before suspension or revocation.
5. Added signed same-store trust snapshots with a 5-minute lifetime, trust version, authority epoch, authorization status, role, key fingerprint and credential serial/version. No stock, sales or transaction fields are included.
6. Added Android verification against a pinned public-only issuer JWK. Initial receipt is bound to a fresh server challenge and nonce. Cached freshness is measured using `SystemClock.elapsedRealtime()`, not Android wall-clock time. Stale, expired, not-yet-valid or reboot-reset cache states deny high-risk authorization.
7. Added a policy entry point that permits a newer signed snapshot to be accepted from the previously trusted Inventory Authority only, with same-store scope, validity checks and a bounded monotonic time anchor.
8. Added pure nonce/sequence replay evaluation and adversarial policy/verifier test source.

## Tests executed (exact commands)

### Website CI — successful

Workflow runs on the implementation head `47ef8bf0383f0d6ab721ea69a17a8fcd031bc9ac`:

- Website CI run #47615658847 — SUCCESS.
- Pull request website validation #47615658854 — SUCCESS.

Executed workflow commands:

```bash
npm ci --no-audit --no-fund
npm audit --audit-level=high
npm run build
npm run check:site
```

`npm run check:site` includes the OCDE admin/RBAC, enrollment and credential-lifecycle Node tests, static site validation and text-contrast checks.

### Android CI — not yet verified

- Initial Android CI run #47615584668 failed at Kotlin compilation in `DeviceSignedTokenVerifier.kt`: `verifiedClaims()` had a block body but did not return its final `JSONObject`.
- The missing return was fixed and committed. Latest inspected Android head is `130851b943a93554ae078aee98d369cab3a46365`.
- Android CI run #47615926010 was IN_PROGRESS at report time.
- POS and Room Instrumentation run #47615925970 was IN_PROGRESS at report time.

The Android workflow's strict quality task set is:

```bash
./gradlew --no-daemon --write-verification-metadata sha256 \
  testDebugUnitTest compileDebugAndroidTestKotlin lintDebug \
  assembleDebug assembleQa :app:bundleRelease --console=plain

./gradlew --no-daemon --dependency-verification=strict \
  testDebugUnitTest compileDebugAndroidTestKotlin lintDebug \
  assembleDebug assembleQa :app:bundleRelease --console=plain
```

The instrumentation workflow runs:

```bash
./gradlew --no-daemon connectedDebugAndroidTest --stacktrace --console=plain
```

No Android unit-test, lint, build or emulator-test pass is claimed because the rerun had not completed when this report was written. The new Android adversarial tests are source deliverables only until those jobs pass.

No local Gradle or D1 integration test was run from this session.

## Actual results

- Website source CI and PR validation passed.
- Android first CI attempt exposed one compiler error. The source error was fixed, but the rerun was still in progress at report time.
- No verified D1 Preview or Production migration execution occurred.
- No physical-device enrollment/revocation test occurred.
- No LAN-to-LAN revocation distribution test occurred.
- No end-to-end command replay persistence test occurred.

## Security/privacy review

- Issuer private JWK is read only by the server-side Cloudflare Pages Function. It was not added to the APK, frontend bundle, repository, PR, or test fixtures.
- Android accepts only the pinned public-only P-256 issuer JWK and rejects private JWK material.
- Credential and trust snapshot signatures are ES256 JWS; self-signed peer credentials are not trusted.
- Trust snapshots are scoped to the merchant/store and contain authorization metadata only. Operational stock, product, sales, customer, payment and transaction data remains outside the control plane.
- High-risk authorization uses a five-minute signed trust lease and monotonic elapsed time. Android wall-clock changes cannot extend freshness. Reboot resets the monotonic anchor and requires a new online trust snapshot.
- A device known to be revoked or suspended in an accepted snapshot is rejected. An offline device may remain unaware of a newly issued revocation until it receives an update or its five-minute trust lease expires.
- No private signing key, production D1 identifier or production merchant record was introduced.

## Migration/compatibility notes

- Website migration `0005_ocde_credential_lifecycle.sql` is additive and must follow migrations `0001`–`0004`, after checking the target D1 migration ledger. It adds store trust version, credential serial/version and suspension metadata plus authorization invalidation triggers.
- The migration was committed but was not applied to Cloudflare D1 in this phase run.
- No Room schema migration or destructive Room fallback was introduced.
- Existing credential/cache compatibility is intentionally fail-closed: a legacy unsigned JSON trust bundle is not treated as issuer-signed revocation state. Terminals require a new signed snapshot and newly verified credential before high-risk authorization.

## Known limitations/blockers

1. **LAN distribution is not implemented end to end.** Android has an Authority-only signed-snapshot acceptance entry point, but no LAN broadcast/transport adapter publishes updates to store peers. This leaves the required rapid local revocation distribution incomplete.
2. **Replay state is not durable or enforced by a command handler.** Sequence/nonce replay logic is a pure policy returning next state; it is not atomically persisted in Room or wired to a stock-command application path.
3. **Android verification is pending.** Android CI and API 36 instrumentation were still running after the compiler fix. Tests cannot be described as passing until those runs finish.
4. **Cloudflare infrastructure remains unprovisioned/unverified here.** D1 binding, migration 0005 application, issuer private secret, matching public-only Android key variable and key ID were not set or tested.
5. **Physical enrollment lifecycle remains unverified.** No real Android device was enrolled, rotated, suspended, resumed or revoked against a configured Preview environment.

## Phase gate

`Status: FAIL`

The credential issuance and verification foundations are implemented, but the mandatory rapid intra-store revocation distribution and durable replay-state integration are incomplete, and Android CI had not completed. Do not merge these PRs as a completed phase, do not enable production enrollment, and do not start Phase 09.

`Phase 09 permitted: NO`
