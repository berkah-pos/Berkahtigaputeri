# OCDE Website Control Plane — Current Implementation Status

**Current phase:** 06 — Owner-Controlled Device Enrollment and Approval  
**State:** Website CI, Android CI and Android API 36 instrumentation pass. Physical-device QR and Cloudflare D1 Preview/production integration remain unverified.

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
