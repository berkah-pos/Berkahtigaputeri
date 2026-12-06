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

The D1 migration in `migrations/0001_ocde_control_plane.sql` contains only:
- `ocde_admin_users`: owner/admin identity and authentication metadata.
- `ocde_admin_sessions`: hashed session identifiers, expiry and revocation.
- `ocde_merchants`: merchant name/status and creator.
- `ocde_stores`: store display metadata linked to a merchant.
- `ocde_owner_memberships`: identity-to-merchant role mapping.
- `ocde_devices`: device ID, store scope, label, role, public key, fingerprint, protocol version, approval and revocation metadata.
- `ocde_enrollment_invites`: one-time hashed invitation, scope, role and expiry.
- `ocde_admin_audit_events`: owner/admin lifecycle actions only.

Do not add operational tables in future migrations.

## 4. Owner/admin behavior

Owner signs into the website admin area. Owner can create/select a merchant/store, issue a short-lived invitation, review pending device claims, approve/deny, assign the first Inventory Authority and revoke devices. Authority handover requires explicit confirmation and increments a monotonic authority epoch. Manager accounts, if added later, receive only permissions explicitly assigned by Owner and cannot approve devices or change authority by default.

The page may show device label, role, ID suffix, public-key fingerprint suffix, enrollment state and administrative check-in time. It must not show inventory, sales, transaction totals or financial records.

## 5. Enrollment lifecycle

1. Authenticated owner creates an invitation scoped to merchant/store/role/expiry.
2. Server generates a high-entropy one-time token, stores only its hash and renders a QR/code for the owner.
3. APK generates an Android Keystore key pair and submits the public key with the invitation.
4. API atomically consumes invitation and creates a pending device record.
5. Owner approves the pending device.
6. Server signs a scoped device credential using an environment-held issuer private key.
7. APK verifies the signature using a pinned public key and stores the credential locally.
8. Device receives a trust bundle containing approved same-store device public identities.

Invitation tokens never contain private keys, passwords, session cookies, long-lived secrets or operational data. Pending devices cannot join the LAN.

## 6. API contract (proposed)

Owner/session APIs:
- `POST /api/admin/login`
- `POST /api/admin/logout`
- `GET /api/admin/session`
- `GET|POST /api/admin/merchants`
- `GET|POST /api/admin/merchants/:merchantId/stores`
- `GET /api/admin/stores/:storeId/devices`
- `POST /api/admin/stores/:storeId/invitations`
- `POST /api/admin/devices/:deviceId/approve`
- `POST /api/admin/devices/:deviceId/deny`
- `POST /api/admin/devices/:deviceId/revoke`
- `POST /api/admin/stores/:storeId/authority/handover`
- `GET /api/admin/stores/:storeId/audit`

Device enrollment APIs:
- `POST /api/device/enrollment/claim`
- `GET /api/device/enrollment/status`
- `GET /api/device/trust-bundle`
- `POST /api/device/credential/refresh`

No endpoint may return operational stock or transaction data. All write APIs need authentication, anti-CSRF/Origin validation for cookie sessions, schema validation, rate limits, idempotency where appropriate and merchant/store membership checks. Device endpoints require proof of possession of enrolled private key and a valid credential; deviceId alone is never authentication.

## 7. Credential and session security

Passwords or SSO identities must be handled with a reviewed production-grade strategy. Session cookies must be Secure, HttpOnly and SameSite; sessions are opaque, hashed at rest, short-lived, revocable and rotated at login. Do not use localStorage for session tokens. Enrollment token hashes only are stored. Issuer private key and the one-time bootstrap secret are Cloudflare secrets, never source files or GitHub artifacts. The current session design uses high-entropy random opaque tokens stored only as hashes and does not require a separate session-signing secret.

Credential canonicalization and signature format must be shared with Android by golden test vectors. The backend fails closed if DB binding, issuer key or required configuration is missing.

## 8. Cloudflare Pages setup boundary

Astro remains `output: static`; Pages Functions can coexist under `functions/`. D1 is accessed through an explicit `DB` binding. Owner provisioning is required:
1. Create D1 database.
2. Apply committed SQL migration.
3. Add D1 `DB` binding to the production and preview Pages environments.
4. Add issuer and session secrets to the appropriate environment.
5. Configure administrator bootstrap or verified identity provider.
6. Test preview before production.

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
