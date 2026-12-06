# Website OCDE Control Plane — Source Foundation Report

**Branch:** `feat/ocde-enrollment-admin`  
**Status:** API/UI source foundation added; production operation remains blocked pending D1 and secret provisioning plus API tests.

## Added

- Cloudflare Pages Functions catch-all route for owner bootstrap/login/logout/session, merchant/store metadata, one-time invitation issue/claim, device approval/denial/revocation, explicit authority handover, device proof-of-possession challenge, signed credential issuance and same-store trust bundle delivery.
- Astro static admin page at `/admin/perangkat/` with login and basic enrollment/device actions.
- D1 migration for credential storage, device proof challenges and login throttling.

## Important operational boundary

The API has no route or table to store business transactions, products, stock quantities, customer data, purchases, HPP, expenses or profit reports. Device-to-device operations remain LAN-only and are not relayed through this website.

## Security design

- One-time hashed invitation tokens, short expiry and owner approval.
- Owner-scoped merchant/store checks on all admin operations.
- PBKDF2 password hashing, opaque hashed sessions, Secure/HttpOnly session cookie, CSRF double-submit token, Origin validation and login attempt throttle.
- P-256 public-key proof-of-possession using challenge/nonce; issuer-signed ES256 device credential.
- Revocation preserves local terminal data; authority revocation requires handover first.
- Website returns approved trust identities only for the requesting device's own store.

## Not yet proven

- Cloudflare Pages Functions/D1 runtime behavior against a provisioned D1 binding.
- Production admin bootstrap, issuer private key, session secret and rotation.
- Cross-language signature interoperability with the Android JCA Keystore implementation.
- API security integration tests and full owner approval workflow on deployed preview.
- Android LAN socket transport, persistent Room outbox/inbox, stock ledger and checkout saga.
