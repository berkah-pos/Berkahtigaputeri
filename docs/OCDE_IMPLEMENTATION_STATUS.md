# OCDE Website Control Plane — Current Implementation Status

**Current phase:** 06 — Owner-Controlled Device Enrollment and Approval  
**State:** Source implementation submitted for review; website validation passed; Android validation and production provisioning remain open.

## Source locations

- Website branch: `feat/ocde-phase-06-owner-controlled-enrollment`
- Website PR: [#40](https://github.com/berkah-pos/Berkahtigaputeri/pull/40)
- Android branch: `feat/ocde-phase-06-owner-controlled-enrollment`
- Android PR: [#64](https://github.com/berkah-pos/btp/pull/64)
- Full Phase 06 report: `docs/OCDE_PHASE_06_OWNER_CONTROLLED_ENROLLMENT_REPORT.md`

## Current verification

- Website CI and PR validation: PASS on website source commit `beeb2e5c4c65925fc6814f53234d9d8e0fd11903`.
- Website regression suite: 18 tests passed, 0 failed.
- Website dependency audit: 0 reported vulnerabilities.
- Local SQLite smoke test of migrations 0003/0004: PASS for the pre-device challenge table, first Authority assignment, and a competing Authority approval conflict. This is not a Cloudflare D1 Preview integration test.
- Android CI: pending/in progress on Android PR #64. An earlier missing-import compile error was corrected; the succeeding run has not completed.
- Android POS/Room instrumentation: pending/in progress on Android PR #64.
- Physical QR scan, live Preview enrollment, cross-language credential verification against provisioned D1, and production issuance: not verified.

## Production provisioning

Not yet configured or verified:
- Dedicated Cloudflare D1 database and Pages `DB` binding.
- Migrations 0001–0004 applied in Preview/Production.
- Cloudflare issuer private JWK and matching Android public-only JWK/key ID.
- One-time administrator bootstrap and initial Owner account.
- End-to-end Preview enrollment/approval/credential/revocation test.

The control plane must remain administrative metadata only. It is not an operational inventory or transaction backend or relay.

## Gate

**Phase 06 is not merge-ready as an integrated release** until Android CI and instrumentation pass, a physical QR/enrollment check succeeds, and the Preview D1 provisioning/integration checks are completed. Do not begin Phase 07 LAN inventory transport on the strength of source-only completion.
