# OCDE Website Control Plane — Current Implementation Status

**Current phase:** 08 — Device Certificate Issuance And Revocation  
**State:** FAIL — credential lifecycle foundations are on draft PRs; rapid LAN revocation transport and durable Room replay-state integration remain incomplete. Android CI rerun is pending.

## Source locations

- Website branch: `feat/ocde-phase-06-owner-controlled-enrollment`
- Website PR: [#40](https://github.com/berkah-pos/Berkahtigaputeri/pull/40)
- Android branch: `feat/ocde-phase-06-owner-controlled-enrollment`
- Android PR: [#64](https://github.com/berkah-pos/btp/pull/64)
- Full Phase 06 report: `docs/OCDE_PHASE_06_OWNER_CONTROLLED_ENROLLMENT_REPORT.md`

## Current verification

- Website commit `75bee0ac4ed04bf594c2b647dc009d0ebc8ebcdb`: Website CI #47607301558 and PR validation #47607301570 PASS. Later documentation/report commit #a0a9238b484afbf7c6ea7035944968067e8483f1 also passed Website CI and PR validation.
- Website regression suite: 18/18 pass; npm audit reports 0 vulnerabilities.
- Android commit `273b22b9c9993d8271773bc7c5e90d3cd96a4b7c`: Android CI #47606526974 SUCCESS; CI Admission #47606527003 SUCCESS.
- Android JVM unit tests: 223 tests, 0 failures/errors/skips.
- Android API 36 POS/Room instrumentation run #47606526992: 112 tests, 0 failures/errors/skips; screenshots and Room reports uploaded.
- Android lint: 0 errors, 16 warnings, 1 hint.
- Release manifest and runtime dependency inventory: PASS. INTERNET is present for enrollment HTTPS; cleartext remains disabled. No common external HTTP client, Firebase, analytics or crash-reporting SDK was found in the captured release classpath.
- Debug APK 16 KB alignment and unsigned AAB validation: PASS. PR workflow skipped uploading the unsigned AAB; no signed release is claimed.
- Local SQLite smoke test of migrations 0003/0004: PASS for pre-device challenge insert, first Authority assignment and competing Authority conflict. This is not a Cloudflare D1 integration test.

## Remaining verification and provisioning

- Independent QR decode and physical Android enrollment scan.
- Dedicated Cloudflare D1 database, Pages `DB` binding and migrations 0001–0004.
- Cloudflare issuer private JWK and matching Android public-only JWK/key ID.
- One-time bootstrap and first Owner account.
- End-to-end Preview D1 claim → approval → credential verification → revocation test.
- Play Console Data Safety re-review for minimal enrollment metadata against the exact release variant.

The control plane remains administrative metadata only. It is not an operational inventory or transaction backend or relay.

## Gate

**Source CI for Phase 06 passes, but production enrollment is not yet enabled or verified.** Keep both PRs open for review and require physical QR plus Preview D1 end-to-end verification before production use. Phase 07 LAN inventory transport has not started.


## Phase 08 current status — 6 December 2026

- Android branch `feat/ocde-phase-08-device-credential-lifecycle`, draft PR [#66](https://github.com/berkah-pos/btp/pull/66), inspected head `130851b943a93554ae078aee98d369cab3a46365`.
- Website branch `feat/ocde-phase-08-device-credential-lifecycle`, draft PR [#41](https://github.com/berkah-pos/Berkahtigaputeri/pull/41), implementation head before report update `47ef8bf0383f0d6ab721ea69a17a8fcd031bc9ac`; Phase 08 report is the subsequent documentation commit.
- Website CI #47615658847 and PR validation #47615658854 passed: dependency audit, Astro build and static output validation.
- Android CI #47615926010 and POS/Room instrumentation #47615925970 were in progress after a compiler fix. No Android pass is claimed in the Phase 08 report.
- Added 7-day ES256 credential serial/version rotation, Owner suspend/resume/revoke, 5-minute signed same-store trust snapshots, Android issuer verification and monotonic fail-closed cache policy.
- Migration `0005_ocde_credential_lifecycle.sql` is committed but not applied to D1 in this phase run. Issuer secrets and public JWK build variable remain unconfigured/unverified here.
- **Phase gate: FAIL.** The Authority relay acceptance policy exists, but there is no LAN transport/broadcast adapter. Nonce/sequence replay evaluation exists as a pure policy, but no atomic Room persistence or stock-command handler enforcement exists. Physical Preview/device testing also remains outstanding.

Full report: `docs/OCDE_PHASE_08_DEVICE_CERTIFICATE_ISSUANCE_AND_REVOCATION_REPORT.md`.

**Do not merge Phase 08 as complete or advance to Phase 09 until these blockers are resolved and all CI/Preview/physical-device checks pass.**

