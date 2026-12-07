# BERKAH POS OCDE — Phase 09 Partial Implementation Report

**Scope:** First half of Phase 09 — initial Owner-facing registry and lifecycle controls  
**Repository:** berkah-pos/Berkahtigaputeri  
**Base:** main at 5b7c9c9766d4a921801a357100d96317c49f66cf  
**Status:** INCOMPLETE BY REQUEST — this is not Phase 09 acceptance

## Implemented in this partial slice

- Merchant and store selection use authenticated server-filtered lists instead of requiring an administrator to type opaque IDs.
- Store registry response includes store authority designation/epoch and device metadata: label, ID suffix, role, status, enrollment date, signed control-plane check-in time, and ES256 credential expiry.
- Check-in time is persisted only after a fresh challenge and the installation's Android Keystore proof are verified. It is not evidence that revocation was delivered over the store LAN.
- Owner-only server routes support label rename and assignment to the POS Replica role. Assigning the current Inventory Authority to replica is rejected until a separate handover.
- Existing invitation, approve/deny, suspend/revoke, resume, authority handover and audit APIs are surfaced through merchant/store selectors and confirmation prompts.
- The UI labels the ES256 JWS as a device credential, not an X.509 certificate. No private keys or operational POS data are returned.
- The revocation notice distinguishes the control-plane decision from unconfirmed delivery to offline terminals.

## Not completed in this partial slice

- Remaining Phase 09 scope is open, including the complete accessibility verification, full lifecycle/expired-invitation presentation, broader component coverage and final manual verification.
- D1 migration 0009 is source only. Preview and Production D1 have not been changed or verified.
- No browser automation or production deployment was used.

## Test evidence

Tests are added to the repository's npm run test:ocde-auth and npm run check:site paths. Do not claim pass until GitHub Actions executes against this exact branch head.

## Phase gate

**FAIL / INCOMPLETE by request.** Phase 10 permitted: **NO**. Do not merge as a completed Phase 09 until the remaining Phase 09 scope, CI, and required infrastructure/manual gates are complete.
