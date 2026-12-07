# OCDE Website Control Plane Specification

**Scope:** Website repository `berkah-pos/Berkahtigaputeri`.  
**Status:** Owner-authorized implementation specification.  
**Architecture:** Astro static website + Cloudflare Pages Functions + D1 control-plane metadata.  
**Date:** 6 December 2026.

## 1. Purpose and strict boundary

The website admin account is the Owner-Controlled Device Enrollment control plane. It authenticates owners, registers merchant/store metadata, issues scoped one-time invitations, approves or revokes terminal identities, designates one Inventory Authority per store, and keeps an administrative audit trail.

It does **not** receive or store operational business data. There must be no central endpoints or D1 tables for sales, transactions, stock balances, products, categories, purchase receipts, supplier invoices, stock adjustments, returns, customers, QRIS payments, HPP, expenses, Profit Intelligence or predictive results.

Operational data remains in each terminal's independent Room database. Terminals exchange inventory messages only over the store's local Wi-Fi. The website is not a relay, remote dashboard or merchant server.

## 2. Merchant isolation model

Example:
- Merchant X / Bandung: X-A (authority), X-B and X-C (replicas).
- Merchant Y / Bekasi: Y-A (authority), Y-B (replica).

All IDs are opaque and random. Every device belongs to exactly one store and merchant. API authorization is derived from authenticated owner membership and must not trust a caller-provided merchantId/storeId as proof. Unique constraints prevent two approved authorities in one store. A device from X cannot claim, approve, inspect or pair with Y.

## 3. D1 data model

The ordered D1 migrations contain only control-plane metadata:
- `ocde_admin_users`: owner/admin identity and authentication metadata.
- `ocde_admin_sessions`: hashed session identifiers, expiry and revocation.
- `ocde_merchants`: merchant name/status and creator.
- `ocde_stores`: store display metadata linked to a merchant.
- `ocde_owner_memberships`: identity-to-merchant role mapping.
- `ocde_devices`: device/installation ID, store scope, label, role, public key/fingerprint, protocol version, credential, approval and revocation metadata.
- `ocde_enrollment_invites`: hash-only one-time invitation, scope, role, expiry and claim metadata.
- `ocde_device_challenges`: short-lived nonce hashes for already-created devices, limited to credential issuance and signed status checks.
- `ocde_enrollment_claim_challenges`: pre-device nonce challenge bound to the invitation hash, installation ID and public-key SPKI/fingerprint. It intentionally has no foreign key to `ocde_devices` because the device row is created only after a valid claim.
- `ocde_login_attempts`: authentication throttling metadata.
- `ocde_admin_audit_events`: owner/admin lifecycle actions only.

Migrations `0003` and `0004` add pre-device claim binding and atomically assign the first Inventory Authority through a SQLite trigger. Do not add operational tables in future migrations.

## 4. Owner/admin behavior

Owner signs into the website admin area. Owner can create/select a merchant/store, issue a short-lived invitation, review pending device claims, approve/deny, assign the first Inventory Authority and revoke devices. Authority handover requires explicit confirmation and increments a monotonic authority epoch. Manager accounts, if added later, receive only permissions explicitly assigned by Owner and cannot approve devices or change authority by default.

The page may show device label, role, ID suffix, public-key fingerprint suffix, enrollment state and administrative check-in time. It must not show inventory, sales, transaction totals or financial records.

## 5. Enrollment lifecycle (implemented contract)

1. Authenticated Owner creates an invitation through `POST /api/ocde/stores/:storeId/invitations`. The server generates 32 random bytes, stores only the SHA-256 hash, binds the invitation to the selected merchant/store/role and expires it after 10 minutes.
2. The website renders `berkahpos://enroll?v=1&token=<43-char-base64url-token>` as a QR plus a human-readable merchant/store/device/role/expiry summary. The invitation ID used for Owner revocation is its stored token hash; the raw token is not persisted.
3. The Android installation generates its opaque device ID, installation ID and P-256 key pair locally before calling `POST /api/ocde/device/enrollment/challenge`. The private key remains in Android Keystore.
4. The server stores a two-minute row in `ocde_enrollment_claim_challenges`, bound to invitation hash, installation ID, public-key SPKI/fingerprint and proposed device ID. This pre-device table intentionally has no FK to `ocde_devices`. The APK signs a domain-separated claim message with the nonce.
5. `POST /api/ocde/device/claim` verifies nonce hash and ECDSA proof, then atomically claims the invitation, inserts one pending device and consumes the challenge. Merchant/store/role are derived only from the invitation row, never from client scope fields.
6. Owner explicitly approves or denies the pending device through authenticated website administration. First Inventory Authority approval is protected by a SQLite trigger that atomically binds the store authority pointer and increments authority epoch; a racing approval aborts.
7. Only an approved, non-suspended device may request a credential challenge. It proves private-key possession again. The server signs a 7-day ES256 JWS with issuer/audience, unique serial, merchant/store/device/installation, role-specific capability claims, authority epoch, key fingerprint, credential version, challenge ID/nonce hash and validity bounds.
8. APK verifies the issuer signature using a pinned public-only JWK and checks the exact identity/scope/role/capabilities/epoch/key binding/serial/version/nonce and validity against the server-issued challenge time before storing the credential.
9. The control plane returns a five-minute issuer-signed trust snapshot containing the same-store authorization roster, per-device status/role/key fingerprint/credential serial/version, authority identity/epoch and monotonically increasing trust version. The outer snapshot carries `revocation_version = trust_version` and embeds `revocation_statements[]`; each suspended/revoked identity has a separately issuer-signed compact ES256 JWS with its own `kid`, stable statement ID, merchant/store/device/installation scope, credential serial, key fingerprint, SUSPENDED/REVOKED status, bounded Owner reason code, event revocation version, current authority epoch, original credential authority epoch and issue/effective timestamps. Android verifies both the outer snapshot and every nested statement, including identity and credential binding, before Room persistence. The snapshot carries no operational stock or transaction values. Android ages its cached snapshot using monotonic elapsed time; stale/expired/reboot-reset trust fails closed for high-risk actions.
10. Every successful credential re-issuance rotates serial and increments credential version. The issuer signs the candidate before an optimistic conditional database update, so signing/configuration failure does not invalidate the previously stored serial.
11. Owner can suspend an approved replica, resume it (which forces credential re-issuance), or revoke it permanently. Inventory Authority must be handed over before suspension or revocation. Each authorization-affecting store/device update increments the trust version; authority epoch changes update all approved devices and invalidate earlier credential serial scopes.
12. A same-store trust snapshot may be relayed only by the Inventory Authority identity trusted in the previous snapshot or an explicitly Owner-approved successor during signed authority handover. The relayed object remains byte-for-byte the original issuer-signed outer JWS and its nested revocation statements are not altered or re-signed by the relay. The prior monotonic server-time anchor is bounded to 24 hours per boot. The control plane does not act as a LAN relay or operational merchant-data server.


## Phase 08.2 — Owner-approved two-phase device key rotation

- The Android terminal generates a replacement P-256 key pair under a distinct Android Keystore alias; private key material is never exported.
- The rotation challenge and request bind the device, installation, old and replacement SPKI fingerprints, rotation ID and nonce. Both the registered key and replacement key must prove possession over the same canonical request.
- A successful dual-proof request enters `PENDING_OWNER_APPROVAL`. Only an authenticated Owner may approve or deny it. Denial leaves the old credential and key active.
- After approval, `prepare` signs a candidate credential bound to the replacement key and stores it in `PREPARED`; it is not yet active. The terminal must again prove possession of both keys for activation.
- Activation atomically updates the active public-key binding, credential serial/version/JWS and rotation state. Database predicates/triggers abort if the old key, serial/version, store, installation, device status or authority epoch changed.
- The terminal retains the old Keystore alias until it verifies the replacement credential and signed trust snapshot, durably commits the replacement identity, and recovers the activation result. Lost prepare/activate responses are retried with the exact same request/proof; the rotation journal stores public metadata and signatures only.
- Owner approval/denial, request, prepare and activation are audited with actor type, reason, credential serial and authority epoch. The Health endpoint is readiness evidence only; it does not replace live D1 or physical-terminal acceptance testing.

## 6. API contract (implemented paths)

Owner/session APIs:
- `POST /api/ocde/login` and `POST /api/ocde/logout`
- `GET /api/ocde/session`
- `GET|POST /api/ocde/merchants`
- `POST /api/ocde/stores`
- `GET /api/ocde/stores/:storeId` (administrative metadata and device list)
- `POST /api/ocde/stores/:storeId/invitations`
- `POST /api/ocde/invitations/:invitationHash/revoke`
- `POST /api/ocde/devices/:deviceId/approve|deny|suspend|resume|revoke`
- `POST /api/ocde/devices/:deviceId/key-rotation/:rotationId/approve|deny`
- `POST /api/ocde/stores/:storeId/authority/handover`
- `GET /api/ocde/stores/:storeId/audit`

Device APIs:
- `POST /api/ocde/device/enrollment/challenge`
- `POST /api/ocde/device/claim`
- `POST /api/ocde/device/enrollment/status-challenge`
- `POST /api/ocde/device/enrollment/status`
- `POST /api/ocde/device/challenge`
- `POST /api/ocde/device/credential`
- `POST /api/ocde/device/key-rotation/challenge`
- `POST /api/ocde/device/key-rotation/request`
- `POST /api/ocde/device/key-rotation/prepare`
- `POST /api/ocde/device/key-rotation/activate`

Every device-side proof endpoint validates challenge purpose, expiry, nonce hash, ECDSA P-256 signature and device/installation scope. Active credential issuance is denied until Owner approval. No endpoint returns operational stock or transaction data. Owner mutations require authenticated session, same-origin/CSRF validation and merchant membership.


## 7. Credential and session security

Passwords or SSO identities must be handled with a reviewed production-grade strategy. Session cookies must be Secure, HttpOnly and SameSite; sessions are opaque, hashed at rest, short-lived, revocable and rotated at login. Do not use localStorage for session tokens. Enrollment token hashes only are stored. Issuer private key and the one-time bootstrap secret are Cloudflare secrets, never source files or GitHub artifacts. The current session design uses high-entropy random opaque tokens stored only as hashes and does not require a separate session-signing secret. Device authorization credentials use ES256 JWS with a 7-day maximum lifetime and role-scoped capabilities. The issuer key is a private P-256 JWK stored only in the Cloudflare Pages secret boundary; the matching public-only JWK and key ID are pinned in the APK. The five-minute outer trust snapshot is ES256-signed and includes a same-store roster, monotonic trust/revocation high-watermark and authority epoch. Each suspended/revoked identity additionally carries a separately signed permanent ES256 revocation statement with its own `kid`; it binds the original credential serial, device-key fingerprint, reason, effective time, event version and original credential authority epoch. Android verifies and persists the full outer JWS and nested statements. Cache freshness uses monotonic elapsed time; the device wall clock is not trusted to extend a credential or snapshot. A reboot invalidates the saved monotonic receipt and requires a fresh online snapshot before high-risk operation.

Credential canonicalization and signature format must be shared with Android by golden test vectors. The backend fails closed if DB binding, issuer key or required configuration is missing.

## 8. Cloudflare Pages setup boundary

Astro remains `output: static`; Pages Functions can coexist under `functions/`. D1 is accessed through an explicit `DB` binding. Owner provisioning is required:
1. Create the dedicated D1 database.
2. Apply migrations `0001` through `0008` in order, checking the D1 migration ledger first.
3. Add D1 `DB` binding to production and preview Pages environments.
4. Add `OCDE_ISSUER_PRIVATE_JWK_JSON` as a Pages secret, `OCDE_ISSUER_PUBLIC_JWK_JSON` as a public-only Pages variable, `OCDE_ISSUER_KEY_ID` and temporary `OCDE_BOOTSTRAP_SECRET` to the appropriate Pages environment. The public JWK must contain only `kty`, `crv`, `x` and `y`; it must not contain `d`.
5. Pin matching public-only issuer JWK/key ID into Android build configuration; never expose the private JWK.
6. Configure the first administrator, remove the bootstrap secret, then test preview before production.

Repository automation must not change Cloudflare account settings or deploy production. The current Git-based Pages deployment model remains in force.

## 9. Privacy disclosure requirement

Before production use, website privacy policy and Android disclosure must explain that owner enrollment sends minimal administrative metadata (merchant/store IDs, device label, public key/fingerprint, credential and revocation metadata) to the control plane. Stock, transactions and finance data remain local. The statement "no information is ever transmitted" would be false after this feature and must not be used.

## 10. Acceptance criteria

- No operational business-data table, endpoint or background upload exists.
- Each approved device has exactly one merchant/store scope.
- One approved authority per store/epoch.
- Owner approval is mandatory; invitation is single-use and expires.
- Forged, expired, revoked, suspended, wrong-role, wrong-store, wrong-installation, wrong-key and wrong-authority-epoch credentials are rejected by verifier policy.
- Issuance is Owner-approval-gated; re-issuance rotates serial/version; signer failure does not mutate the active serial.
- A revoked device never becomes valid merely because it is offline; cached trust older than five minutes or invalid after reboot fails closed for high-risk commands.
- Inventory Authority relay acceptance requires same-store scope, a previously trusted Authority sender, a strictly newer and unexpired issuer-signed snapshot, and a bounded monotonic time anchor.
- Current phase does not claim the LAN relay transport or durable Room command replay persistence until those adapters are implemented and tested.
- All owner APIs enforce membership and CSRF/Origin protection.
- Device endpoints verify proof of possession and credential scope.
- No committed secret or production database identifier.
- Astro build and static validation still pass.
- No browser automation is used.
