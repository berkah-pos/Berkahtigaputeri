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
7. Only an approved device may request a credential challenge. It proves private-key possession again. The server signs a 30-day ES256 JWS scoped to device, installation, merchant, store, role, authority epoch and key fingerprint.
8. APK verifies the JWS using a pinned public-only issuer JWK and validates key ID, issuer, expiry, identity, merchant/store/role, protocol version and public-key fingerprint before storing the credential locally.
9. The credential response contains a trust bundle of approved same-store public identities. The bundle contains metadata/public keys only, no stock or transaction values.


## 6. API contract (implemented paths)

Owner/session APIs:
- `POST /api/ocde/login` and `POST /api/ocde/logout`
- `GET /api/ocde/session`
- `GET|POST /api/ocde/merchants`
- `POST /api/ocde/stores`
- `GET /api/ocde/stores/:storeId` (administrative metadata and device list)
- `POST /api/ocde/stores/:storeId/invitations`
- `POST /api/ocde/invitations/:invitationHash/revoke`
- `POST /api/ocde/devices/:deviceId/approve|deny|revoke`
- `POST /api/ocde/stores/:storeId/authority/handover`
- `GET /api/ocde/stores/:storeId/audit`

Device APIs:
- `POST /api/ocde/device/enrollment/challenge`
- `POST /api/ocde/device/claim`
- `POST /api/ocde/device/enrollment/status-challenge`
- `POST /api/ocde/device/enrollment/status`
- `POST /api/ocde/device/challenge`
- `POST /api/ocde/device/credential`

Every device-side proof endpoint validates challenge purpose, expiry, nonce hash, ECDSA P-256 signature and device/installation scope. Active credential issuance is denied until Owner approval. No endpoint returns operational stock or transaction data. Owner mutations require authenticated session, same-origin/CSRF validation and merchant membership.


## 7. Credential and session security

Passwords or SSO identities must be handled with a reviewed production-grade strategy. Session cookies must be Secure, HttpOnly and SameSite; sessions are opaque, hashed at rest, short-lived, revocable and rotated at login. Do not use localStorage for session tokens. Enrollment token hashes only are stored. Issuer private key and the one-time bootstrap secret are Cloudflare secrets, never source files or GitHub artifacts. The current session design uses high-entropy random opaque tokens stored only as hashes and does not require a separate session-signing secret. Device credentials use ES256 JWS with a 30-day expiry and a public-only JWK pinned in the APK; missing or mismatched pinned key must fail closed.

Credential canonicalization and signature format must be shared with Android by golden test vectors. The backend fails closed if DB binding, issuer key or required configuration is missing.

## 8. Cloudflare Pages setup boundary

Astro remains `output: static`; Pages Functions can coexist under `functions/`. D1 is accessed through an explicit `DB` binding. Owner provisioning is required:
1. Create the dedicated D1 database.
2. Apply migrations `0001` through `0004` in order.
3. Add D1 `DB` binding to production and preview Pages environments.
4. Add `OCDE_ISSUER_PRIVATE_JWK_JSON`, `OCDE_ISSUER_KEY_ID` and temporary `OCDE_BOOTSTRAP_SECRET` to the appropriate Pages environment.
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
- Revocation blocks future device communication after trust state reaches the group.
- All owner APIs enforce membership and CSRF/Origin protection.
- Device endpoints verify proof of possession and credential scope.
- No committed secret or production database identifier.
- Astro build and static validation still pass.
- No browser automation is used.
