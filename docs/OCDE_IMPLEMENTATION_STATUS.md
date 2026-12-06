# OCDE Website Control Plane — Current Implementation Status

**Current phase:** 06 — Owner-Controlled Device Enrollment and Approval  
**State:** Website validation and Android quality CI pass; Android emulator instrumentation and production provisioning remain open.

## Source locations

- Website branch: `feat/ocde-phase-06-owner-controlled-enrollment`
- Website PR: [#40](https://github.com/berkah-pos/Berkahtigaputeri/pull/40)
- Android branch: `feat/ocde-phase-06-owner-controlled-enrollment`
- Android PR: [#64](https://github.com/berkah-pos/btp/pull/64)
- Full report: `docs/OCDE_PHASE_06_OWNER_CONTROLLED_ENROLLMENT_REPORT.md`

## Current verification

- Website commit `75bee0ac4ed04bf594c2b647dc009d0ebc8ebcdb`: Website CI #47607301558 and PR validation #47607301570 PASS.
- Website regression suite: 18/18 pass; npm audit reports 0 vulnerabilities.
- Android commit `273b22b9c9993d8271773bc7c5e90d3cd96a4b7c`: Android CI #47606526974 SUCCESS; CI Admission #47606527003 SUCCESS.
- Android JVM test artifact: 223 tests across 28 suites, 0 failures/errors/skips. Gradle unit, lint, debug/QA compilation and release bundle tasks succeeded.
- Android lint: 0 errors, 16 warnings, 1 hint.
- Release manifest capture and runtime dependency inventory: PASS. INTERNET is present for enrollment HTTPS; cleartext remains disabled. No common external HTTP client, Firebase, analytics or crash-reporting SDK was found in the captured release classpath.
- Debug APK alignment and unsigned AAB validation: PASS. PR workflow skipped uploading the unsigned AAB; no signed release is claimed.
- Android POS/Room instrumentation run #47606526992: still in progress; no pass is claimed.
- Local SQLite smoke test of migrations 0003/0004: PASS for pre-device challenge insert, first Authority assignment and competing Authority conflict. This is not a Cloudflare D1 integration test.

## Remaining verification and provisioning

- Android API 36 instrumentation result.
- Independent QR decode and physical Android scan.
- Dedicated Cloudflare D1 database, Pages `DB` binding and migrations 0001–0004.
- Cloudflare issuer private JWK and matching Android public-only JWK/key ID.
- One-time bootstrap and first Owner account.
- End-to-end Preview D1 claim → approval → credential verification → revocation test.

The control plane remains administrative metadata only. It is not an inventory or transaction backend or relay.

## Gate

**Phase 06 source changes are not fully merge-ready as an integrated release** until Android instrumentation passes, a physical QR/enrollment check succeeds, and Preview D1 provisioning/integration checks are completed. Do not start Phase 07 LAN inventory transport based only on source and unit-test completion.
