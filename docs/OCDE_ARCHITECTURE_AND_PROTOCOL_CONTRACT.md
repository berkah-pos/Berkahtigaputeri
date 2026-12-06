# BERKAH POS OCDE — Cross-Repository Phase 03 Contract

**Status:** Contract companion; **Phase gate remains FAIL**  
**Date:** 6 December 2026  
**Inspected website main:** 6ff19fdf8e4e6cf4ea9a1f7f0f955a49d620f31a  
**Inspected Android main:** 5c6135fa6bef403b70dd34624a3dd292711e1116  
**Primary architecture contract:** Android repository — docs/OCDE/PHASE_03_ARCHITECTURE_AND_PROTOCOL_DECISIONS.md

## 1. Purpose and authority

This document mirrors the website-side obligations for OCDE. The Android Phase 03 contract is authoritative for cross-repository message semantics and stock replication boundaries. The website SHALL implement only owner/admin control-plane behavior.

The website is not an inventory server, transaction server, device relay, or remote operations dashboard. No OCDE endpoint or D1 table may store operational merchant data.

## 2. D1 ownership boundary

Allowed D1 metadata:

- Admin user, role, session hash, CSRF token hash, expiry and revocation.
- Merchant/store identity and display metadata.
- Owner memberships and explicitly scoped administrative permissions.
- Device ID, installation ID, display label, device role, public SPKI, SHA-256 fingerprint, protocol major/minor/capability metadata, approval/revocation state, credential key ID and authority assignment/epoch.
- Invitation token hash, intended merchant/store/role, expiry and atomic consumption identity.
- Short-lived proof-of-possession challenge metadata and throttling metadata.
- Administrative audit event metadata.

Forbidden D1 data:

- Product stock balance, stock snapshot, stock movement, ledger, reservation or reconciliation state.
- Sales/transaction headers, transaction lines, customer data, receipts, payments/QRIS, purchase/supplier records, HPP/costing, inventory value, expenses, loss value, profit, predictive outputs, employee-private records.
- Encrypted or opaque blobs containing any of the forbidden operational data. Encryption does not change the storage boundary.

D1 remains administrative metadata only, even if Cloudflare provides a convenient storage or relay API.

## 3. Human and device role contract

Human roles:

- PLATFORM_ADMIN: platform bootstrap/support role. It is not a merchant membership role and not a terminal device role.
- OWNER: merchant-scoped human role allowed to approve, deny, revoke, designate first authority, hand over authority, and inspect store administrative audit.
- MANAGER: optional, merchant-scoped, least-privilege role. The default grant is read-only administrative status. It cannot approve/revoke devices, issue privileged credentials, or hand over authority unless a future explicit permission grant is designed, reviewed, and tested.

Device roles (not human roles):

- INVENTORY_AUTHORITY: one approved terminal, canonical stock writer for one store/epoch.
- POS_REPLICA: approved terminal, read-only stock projection, may submit typed stock commands.

Existing website schema contains MANAGER membership but current API requireOwner checks only OWNER (or PLATFORM_ADMIN). This companion does not change that behavior or imply manager write access.

## 4. Enrollment and credential contract

Intended lifecycle:

1. Owner creates a one-time invitation scoped to merchant/store/role/label/expiry.
2. Store only the invitation hash; never persist or log the raw token.
3. Device creates or loads an Android Keystore P-256 key; only public SPKI/fingerprint is shared.
4. Claim consumes the invitation exactly once and creates a pending device.
5. Owner explicitly approves or denies.
6. Device proves private-key possession with a short-lived nonce challenge.
7. Control plane delivers scoped authorization credential and same-store trust metadata.
8. Android verifies key binding, issuer, merchant/store/device scope, role, epoch and validity.

Existing source routes are under /api/ocde/:

| Route | Current state |
|---|---|
| GET /health | Implemented |
| POST /bootstrap | Implemented in source; bootstrap secret provisioning unverified |
| POST /login, GET /session, POST /logout | Implemented in source |
| GET/POST /merchants | Implemented in source |
| POST /stores | Implemented in source |
| GET /stores/:storeId | Implemented in source; returns device metadata |
| POST /stores/:storeId/invitations | Implemented in source |
| POST /device/claim | Implemented in source |
| POST /device/challenge | Implemented in source |
| POST /device/credential | Implemented in source; verifies P-256 proof and issues JWS |
| POST /devices/:deviceId/approve | Implemented in source |
| POST /devices/:deviceId/deny | Implemented in source |
| POST /devices/:deviceId/revoke | Implemented in source |
| POST /stores/:storeId/authority/handover | Implemented in source; concurrency atomicity needs hardening |
| GET /stores/:storeId/audit | Implemented in source |
| GET /device/enrollment/status | Not implemented |
| GET /device/trust-bundle | Not implemented as a standalone route; trust metadata is currently returned by credential issuance |
| POST /device/credential/refresh | Not implemented |

The previous API specification also uses a separate /api/admin/... route family. Do not ship two competing route families without an explicit compatibility adapter and test matrix. Android client implementation must target one canonical route set.

Additional source gaps: the claim handler accepts and validates installationId but the inspected D1 schema/insert does not persist it. The current JWS also lacks an explicit confirmation-key thumbprint/key-binding claim. Later implementation must persist installation identity and bind authorization to the registered Android Keystore public key, then test credential-copy and replay resistance.

## 5. JWS authorization is not an X.509 mTLS certificate

Current device credential is an ES256 JWS signed by an environment-provided issuer JWK. It contains device subject, merchant/store, device role, authority epoch, issue time and expiry. The website does not currently issue X.509 leaf certificates.

Required future security separation:

- X.509 certificate + private-key proof: TLS peer authentication.
- Pinned issuer and same-store trust bundle: bind public key to approved terminal identity.
- Signed JWS: application-level authorization scope and current role/epoch.
- Versioned signed message envelope + idempotency/sequence: authorize a specific stock operation.

The JWS MUST NOT be presented as a certificate or used in a TLS certificate slot. mTLS cannot be claimed until certificate issuance, certificate/key binding, Android TLS integration, pinning/rotation/revocation, and interop tests are delivered.

## 6. Authority assignment and handover

- One authority per store/epoch; Owner approval is mandatory.
- No automatic election on timeout, device shutdown, or Wi-Fi loss.
- Authority epoch is monotonically increasing and checked on every stock command.
- Handover target must be an already-approved POS_REPLICA within the same merchant/store.
- Handover must atomically compare expected old authority and expected epoch, demote old authority, promote target, update store pointer and increment epoch.
- New authority does not accept stock writes until the canonical ledger checkpoint has been verified.
- Revoking the current authority requires successful Owner-directed handover or explicit recovery procedure first.

**Current code risk:** the handler uses a multi-statement D1 batch and checks changed-row counts after it completes. A zero-row condition does not guarantee rollback of earlier successful statements. Concurrent handovers need a single atomic conditional operation/serialized transaction and regression tests before release.

## 7. Website API security contract

All owner write operations require:

- Valid session, active admin and merchant membership.
- Owner capability for privileged actions; never trust merchantId/storeId supplied by caller as authorization.
- Origin validation and CSRF token validation on cookie-authenticated writes.
- Schema/size validation and bounded request bodies.
- Rate limiting for login, bootstrap and enrollment challenge where appropriate.
- No-store response behavior for credentials and administrative responses.
- Idempotent/replay-safe invitation claim and device state transitions.
- Audit entries for approval, denial, revocation, authority assignment/handover, and failures/denials where practicable.
- Fail-closed behavior when D1, issuer key, session secret or required environment binding is missing.
- No secret in source, URL, log, screenshot, artifact or user-visible invitation history.

The current source already shows PBKDF2 password hashing, hashed opaque sessions, Secure/HttpOnly/SameSite cookies, Origin+CSRF verification, body-size checks, login throttling, P-256 device proof and no-store responses. These are source observations only; production D1/secrets and abuse-case integration tests remain unverified.

## 8. Local inventory protocol is not a website API

Website SHALL NOT expose an endpoint for:

- Stock snapshot or stock delta.
- Reservation, commit, cancel or stock movement.
- Product catalog synchronization.
- Transaction synchronization or QRIS/payment reconciliation.

Those messages travel directly over store LAN between Android terminals. NSD is discovery only; authenticated TLS/device trust and merchant/store/role/epoch validation occur before message acceptance.

Allowed operational peer data is limited to product/catalog identifiers and labels plus stock snapshot/movement state. The denylist includes transaction, customer, payment, receipt, cost/HPP, inventory value, expense, profit and employee-private data.

## 9. Android network permission is an owner decision

The current Android manifest has no INTERNET permission and current website claim/challenge/credential flow requires the APK to reach Pages Functions over HTTPS. The same Android app also needs a supported network-permission model to discover and connect to LAN peers.

The source policy forbids adding INTERNET permission without separate owner authorization. This phase makes no manifest or dependency change. Owner must explicitly choose an app-to-control-plane HTTPS enrollment path with scoped local-network-only operational transport, or authorize a new out-of-band enrollment workflow such as a two-sided QR process. The latter is not implemented today.

For targetSdk 36, do not add the Android 17/API 37 ACCESS_LOCAL_NETWORK permission preemptively. Revisit and test that runtime permission before any future targetSdk 37+ release.

## 10. Required implementation follow-ups (not executed in Phase 03)

- Add protocol major/minor and negotiated capability metadata without breaking existing credential/trust clients.
- Define and implement X.509 issuer/certificate lifecycle and bind each leaf public key to the Android Keystore SPKI.
- Harden invitation claim so one invite can produce exactly one pending device under concurrent requests.
- Harden handover using atomic compare-and-swap/transaction and concurrency tests.
- Define Manager capability allowlist or leave manager read-only.
- Add Android enrollment client and explicit permission/out-of-band enrollment path.
- Keep device credential/refresh/trust-bundle route names canonical.
- Retain D1 admin-only boundary and add automated schema/API assertions that reject operational tables/payloads.
- Make all Pages Functions/D1 changes pass existing website CI and API security tests.
- Do not change Cloudflare bindings/secrets or deploy production without separate infrastructure authorization.

## 11. Phase gate

**Phase 03 status: FAIL. Phase 04 permitted: NO.**

The architecture and message contracts are documented, but cross-module implementation contracts are not yet executable because the app enrollment connectivity path is unresolved, JWS is not an X.509 certificate, no mTLS/NSD transport exists, and authority handover/claim concurrency needs hardening. No tests or provisioning are claimed by this documentation-only change.
