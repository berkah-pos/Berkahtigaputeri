# BERKAH POS OCDE — PHASE 08.2 REPORT

**Scope:** Owner-approved credential issuance, renewal, crash recovery, and Android Keystore key rotation  
**Implementation status:** **SUBSTANTIALLY IMPLEMENTED**  
**CI status:** **PASS on the validated heads listed below**  
**Cloudflare runtime provisioning gate:** **NOT VERIFIED**  
**Part 08.3 permitted:** **NO — wait for the deployed health check and device-level rotation verification**

## Pull requests and branch scope

| Component | Pull request | Branch | State |
|---|---|---|---|
| Android | [#69](https://github.com/berkah-pos/btp/pull/69) | `feat/ocde-phase-08-2-owner-approved-issuance-rotation` | Open, not merged |
| Website / control plane | [#43](https://github.com/berkah-pos/Berkahtigaputeri/pull/43) | `feat/ocde-phase-08-2-owner-approved-issuance-rotation` | Open, not merged |

The Android PR remains stacked on Part 08.1 PR #68. The website PR remains stacked on Phase 08 PR #41. Neither Part 08.2 PR was merged. No Phase 08.3 changes were made.

## Gate 1 — Owner-approved two-phase Keystore key rotation

**Source implementation: present. CI: Android pass. Live-device end-to-end: not performed.**

Android implementation:
- A replacement P-256 key pair is created under a separate Android Keystore alias. The private key is not exported.
- The current key and replacement key both sign the canonical rotation request, binding device ID, installation ID, rotation ID, old fingerprint, new fingerprint, and challenge nonce.
- The rotation journal persists non-secret identity metadata, request nonce, proof signatures, activation nonce, candidate public credential, and activation proof. It contains no private key bytes.
- The app exposes “Rotasi kunci terminal” in Settings, with explicit confirmation and a visible rotation status.
- The old key is retained until the server has activated the replacement, the client verifies the issuer-signed candidate credential and trust snapshot, commits the new identity metadata, and then retires the old alias.
- The startup/status path can resume a rotation after process interruption. After a lost activation response, the same activation is retried with the durable proof; an already-activated server transition can be recovered using the replacement key.

Control-plane implementation:
- New additive migration: `0007_ocde_two_phase_device_key_rotation.sql`.
- New endpoints: `device/key-rotation/challenge`, `request`, `prepare`, and `activate`.
- Both registered and replacement public keys must prove possession before a request can enter Owner approval.
- Only an authenticated Owner can approve or deny a pending rotation. The decision rechecks the current approved device, installation, and old fingerprint.
- The candidate credential is staged in `PREPARED`; it is not active during staging.
- Activation atomically switches the current public key and credential serial/version/JWS in D1. The trigger checks merchant/store/installation, approved and non-suspended state, old fingerprint, old serial, and old credential version. A conflict aborts the transaction, leaving the old identity current.
- Rotation audit events record actor, reason, serial, and authority epoch.
- The one-open-rotation constraint applies only after dual proof succeeds; an unauthenticated challenge cannot reserve the device's sole active rotation slot.

**Remaining evidence needed:** test an actual Android terminal through request → Owner approve → prepare → activate, including app process termination before and after the server activation response. This requires the deployed D1/signer configuration to pass the health probe first.

## Gate 2 — Persistent issuance retry across Android process death

**Source implementation: present. Website CI: pass; Android CI: pass.**

- New `CredentialIssuanceJournal.kt` stores the exact device/install/challenge/nonce/timing/proof tuple in Preferences DataStore before the credential request is sent.
- The request reuses the same challenge ID, nonce, and signature after process restart or transport I/O failure; it does not silently mint a replacement challenge while a consumed challenge may already have committed server-side.
- Android commits the verified credential locally before clearing the journal.
- Server retries are idempotent for the same consumed challenge/proof, returning the same current JWS/serial/version even after the original short challenge TTL.
- The server permits this only when consumption occurred before challenge expiry and the exact credential is still the current, approved, unexpired credential for the same installation. It refuses replay after supersession, credential expiry, suspension, revocation, or scope/key change.
- Unconsumed expired challenges and unrecoverable receipts return explicit states so the client can distinguish safe re-challenge from a credential that must not be replayed.

## Gate 3 — Deployment and signer configuration verification

**Health probe implemented. Preview/production environment response: NOT VERIFIED.**

`GET /api/ocde/health` returns only readiness booleans and an HTTP success/failure status. It does not return JWK material or secret contents. It checks:
- D1 binding presence;
- migration 0006 columns, audit fields, unique-serial index, and credential-retry/fingerprint triggers;
- migration 0007 rotation columns, active-rotation index, and atomic activation trigger;
- importability of the P-256 issuer private signing key;
- presence of a public-only P-256 JWK and equality of its public coordinates with the private JWK;
- issuer key ID configuration.

The endpoint returns HTTP 503 while any required check is false. I could not obtain the deployed endpoint response from this execution environment, and no Cloudflare account/D1 administration action is exposed here. Consequently, I did not:
- change Cloudflare secrets or variables;
- apply migration 0006 or 0007 to Preview or Production D1;
- claim the live D1 binding or signer pair is ready.

Required Cloudflare-side configuration:
1. Apply migrations 0001–0007 in order to the relevant Preview and Production D1 databases.
2. Verify the Pages D1 binding name is `DB`.
3. Store `OCDE_ISSUER_PRIVATE_JWK_JSON` as a Cloudflare Pages secret.
4. Store matching public-only coordinates (`kty`, `crv`, `x`, `y`, no `d`) in the non-secret Pages variable `OCDE_ISSUER_PUBLIC_JWK_JSON`.
5. Ensure `OCDE_ISSUER_KEY_ID` matches Android's pinned `BTP_OCDE_ISSUER_KEY_ID`, and the Android build receives `BTP_OCDE_ISSUER_PUBLIC_JWK`.
6. Call the Preview and Production health endpoints and require HTTP 200 with every readiness boolean true. Never publish secret values.

A successful Cloudflare Pages preview deployment proves that the Pages deployment completed; it does **not** prove the intended D1 database or signing configuration is provisioned.

## CI evidence

### Android

- Commit tested: `dc546d9c015f1d5742ee65ac998abb02ccf70aec`
- GitHub Actions run: [Android CI #518](https://github.com/berkah-pos/btp/actions/runs/47635754285)
- Result: **success**
- Verified steps include strict Gradle quality gates (`testDebugUnitTest`, `compileDebugAndroidTestKotlin`, `lintDebug`, `assembleDebug`, `assembleQa`, `:app:bundleRelease`), 16 KB debug alignment, release manifest/dependency inventory, and unsigned release AAB/16 KB validation.

### Website / control plane

- Latest fully validated commit at time of report: `53eb358000dc90865738590db42ba8f9d2782f11`
- GitHub Actions run: [Website CI #91](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/47636321774)
- Result: **success**
- `npm run build`, security policy validation, dependency audit (0 reported vulnerabilities), `npm run check:site`, 28 OCDE tests, 10-page/asset/link validation, and WCAG AA text-contrast checks passed.

The D1 readiness probe was subsequently strengthened to verify required indexes/triggers as well as columns. Its latest commit requires a fresh CI/deployment confirmation before the report can be upgraded to an environment-verified pass.

## Security and scope boundaries

- No issuer private JWK, signing secret, or private Android Keystore key was committed.
- No new Firebase, analytics, telemetry, external ML, or operational stock/transaction backend was introduced.
- Control-plane storage remains limited to merchant/store/device identity, authorization, credential, trust, and audit metadata.
- No Android INTERNET permission or new network dependency was introduced by this Part 08.2 work.
- Part 08.3 LAN revocation distribution and Room-backed persistent replay protection are outside this change and remain untouched.

## Exit decision

- **Gate 1:** implementation + Android CI PASS; physical end-to-end verification pending.
- **Gate 2:** implementation + Android and website CI PASS.
- **Gate 3:** diagnostic implementation present; live D1/signer readiness NOT VERIFIED.

**Overall Part 08.2: NOT YET CLOSED.** Keep PR #69 and #43 open and unmerged. Do not start Part 08.3 until the deployed health endpoint is HTTP 200 in the target environments and the two-phase key rotation has been exercised on a device with a real Owner approval.


---

## Latest execution addendum — 6 December 2026

This addendum supersedes earlier CI commit references above where a newer head exists.

### Latest source heads and automation

| Component | Latest head | Validation |
|---|---|---|
| Android PR #69 | `4234878716ebbbaac36507ef19f637ffef25ab10` | Android CI run #520 is in progress; no pass is claimed for this latest head yet |
| Website PR #43 | `ae6e490709723599936b9261a1151ca19d5c6c73` | Website CI run #94 completed successfully |
| Website Preview | deployment for `ae6e490` | Cloudflare Pages preview deployment completed successfully |

- Website CI #94: [workflow run](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/47636621332). Static site build/validation and the 28 OCDE tests passed, along with dependency audit, repository Actions security policy, 10-page site checks, and WCAG AA contrast checks.
- Android CI #518: [workflow run](https://github.com/berkah-pos/btp/actions/runs/47635754285) passed on earlier source head `dc546d9c015f1d5742ee65ac998abb02ccf70aec`. Run #519 was cancelled when a newer push arrived. Run #520 is the validation run for current head `4234878`; its result must be checked before claiming latest-head Android CI pass.
- The current Android source additionally resumes a stored dual-key request before status polling. This closes the process-death interval where the exact proof had been stored locally but not yet acknowledged by the control plane. A proof already consumed by the server is submitted idempotently with its original rotation ID, nonce, and signatures.

### Migration smoke verification

A local synthetic SQLite harness executed migrations 0006 and 0007 against a D1-like schema and verified:
- migration SQL syntax;
- PREPARED → ACTIVATED atomic key/fingerprint/credential replacement;
- rollback when the current serial no longer matches the prepared serial;
- trust-version invalidation when the public-key fingerprint changes.

Result: **PASS for the synthetic SQLite harness only**. This is not a live Cloudflare D1 migration or Preview/Production database verification.

### Runtime health status

The deployed Preview health endpoint was attempted at `https://f953df7e.berkahtigaputeri.pages.dev/api/ocde/health`, but the endpoint response could not be retrieved through the available network/tool access. A successful Pages deployment therefore confirms the deployment artifact, not the live D1 binding, migration state, or issuer secrets.

No Cloudflare secret/variable was changed, no D1 migration was applied, and no production credential issuance was performed from this session. The health endpoint remains the required objective test:
- HTTP 200 in Preview with every readiness boolean true;
- HTTP 200 in Production with every readiness boolean true.

### Updated exit decision

- Gate 1: two-phase rotation source implemented; CI on latest Android head is pending; physical end-to-end rotation is not yet exercised.
- Gate 2: durable issuance and dual-key request journals implemented; latest website CI passed; latest Android CI is pending.
- Gate 3: readiness probe and provisioning contract implemented; actual Cloudflare Preview/Production D1 and signer readiness remain **NOT VERIFIED**.

**Part 08.2 remains open.** Keep PR #69 and #43 unmerged. Do not begin Part 08.3 until the latest Android CI passes, the Preview and Production health endpoints return HTTP 200 with all checks true, and one physical terminal completes a full Owner-approved rotation including process-interruption recovery.


---

## Follow-up execution addendum — 6 December 2026, 20:10 WIB

This addendum supersedes earlier source and CI status where newer evidence is listed below.

### Strict issuer credential signing integration

- The strict CloudflareEs256DeviceCredentialSigner contract from the Phase 08.1 website work is now included in this Phase 08.2 branch at functions/api/ocde/credential-profile.ts; the branch does not require the separate website PR #42 to be merged first.
- Both normal issuance/renewal and two-phase rotation preparation now use that signer. The signer validates P-256 JWK shape, allowed fields, 32-byte canonical base64url coordinates, configured key ID, and exact role-derived capabilities.
- The signer generates the credential serial. The D1 credential_serial, credential response serial, and signed JWS jti are now the same returned value; the previous independently generated serial path was removed.
- Issuance and trust-snapshot signing now fail closed when OCDE_ISSUER_KEY_ID is missing or invalid. The former fallback key ID is not used for issuance.
- The health probe instantiates the same strict signer configuration validator, in addition to checking the configured public-only key coordinates against the private key. It returns only booleans, never JWK material.
- Added the strict credential profile test suite to Website CI.

### Website CI evidence

- Latest validated source head: 2557fe767227ecff11d38ef9918a983a83975079.
- Website CI #100: [workflow run](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/47652936930) — **PASS**.
- The CI log confirms **32 tests passed, 0 failed** across Owner/RBAC, enrollment, credential lifecycle and strict credential profile suites.
- Astro build completed with 11 pages; npm audit reported 0 vulnerabilities; GitHub Actions security policy, production site validation, and WCAG text-contrast validation passed.

### Android recovery and instrumentation additions

- The manual Settings action now resumes a persisted ACTIVATION_PROVED rotation directly through the activation recovery path. It no longer resubmits the proof to the initial request endpoint after server activation may already have occurred.
- Added emulator instrumentation tests for credential issuance journal persistence and full dual-key rotation journal persistence, using ephemeral Android Keystore keys and no private-key export.
- Added a push trigger for the Part 08.2 branch to the existing hosted API 36 emulator instrumentation workflow. It uses the repository's GitHub-hosted emulator; no browser automation is involved.
- Android source head after these changes: dc102fba4cc573ef879fd6e1f8056c20385056fb.
- Android CI #522: [workflow run](https://github.com/berkah-pos/btp/actions/runs/47653340234).
- POS/Room and journal instrumentation #364: [workflow run](https://github.com/berkah-pos/btp/actions/runs/47653366398).
- Both Android workflows were still running when this addendum was written. No result is claimed until their latest job conclusions and the emulator test report are inspected.

### Cloudflare runtime gate

- The previously recorded Preview deployment was for the earlier source head ae6e490709723599936b9261a1151ca19d5c6c73. A deployment of the newer strict-signer head is not independently confirmed here.
- Preview GET /api/ocde/health and Production GET /api/ocde/health were both attempted. DNS resolution was unavailable from this execution environment, so neither HTTP status nor readiness booleans could be observed. This is an execution-environment reachability limitation, not evidence that either service returned an application error.
- No Cloudflare secret, variable, Pages binding, D1 migration, or Production deployment was changed from this execution.
- Migrations 0006–0007 remain documented and covered by the previously reported synthetic SQLite smoke check only. Live D1 migration state is still not verified.
- No physical Android terminal completed the Owner-approved rotation flow in this execution.

### Updated exit decision

| Gate | Current evidence | Status |
|---|---|---|
| Owner-approved two-phase key rotation | Android and website source implemented; Android latest CI and emulator run pending; no physical terminal exercise | **INCOMPLETE** |
| Durable issuance and rotation recovery | DataStore journals, retry rules, manual activation recovery, website 32-test suite; Android CI/emulator run pending | **SOURCE COMPLETE; ANDROID VALIDATION PENDING** |
| Preview/Production infrastructure | Readiness endpoint implemented; deployed HTTP 200 responses and D1/signer configuration not observed | **BLOCKED / NOT VERIFIED** |

**Overall Part 08.2 remains open.** Keep Android PR #69 and website PR #43 unmerged. Do not start Part 08.3 or Phase 09 in this execution. Closure still requires current-head Android CI and emulator instrumentation PASS, HTTP 200 with all readiness checks true in both Preview and Production, and one physical terminal completing Owner approval, two-phase key rotation, and interruption recovery.
