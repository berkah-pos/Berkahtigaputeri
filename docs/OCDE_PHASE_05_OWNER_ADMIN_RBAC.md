# BERKAH POS OCDE — PHASE 05 REPORT

**Phase:** 05 — Owner Admin Authentication And RBAC  
**Status:** PASS WITH NON-BLOCKING WARNINGS — source implementation and PR CI passed; production infrastructure remains unprovisioned/unverified  
**Date:** 6 December 2026  
**Repository:** `berkah-pos/Berkahtigaputeri`  
**Base:** `main`  
**Working branch:** `feat/ocde-phase-05-owner-admin-rbac`  
**Website main baseline:** `002164f33d79d597de4639f9f5471c71df1d92b1`  
**Android main observed head:** `7350d234b76bdcff6acd168f03098c7db918ff68`  
**Implementation commit tested by PR run #99:** `1e3b9749ab20ff6a6782d3f78ef3f2900a54df33`  
**Phase report revision tested by PR run #100:** `3087efef19d1fec5f53aa5c42d7450b3861e72ea`

## 1. Scope and architecture boundary

This phase reuses the existing `/api/ocde/*` authentication provider and existing `ocde_admin_users`, `ocde_admin_sessions`, and `ocde_owner_memberships` tables. It does not add a second password store, public account registration, a new server, a new database, or operational merchant-data storage.

The website remains the administrative control plane. Room/SQLite transaction, inventory, costing, customer, QRIS, and financial data remain local to Android terminals. The change does not alter Android permissions or networking.

## 2. RBAC matrix

Human permissions are evaluated on the server from the authenticated account and the membership for the target merchant. Caller-supplied merchant/store IDs are used only to locate the resource; they are not accepted as proof of permission.

| Action | PLATFORM_ADMIN | OWNER membership | MANAGER membership | READ_ONLY_ADMIN membership |
|---|---:|---:|---:|---:|
| Read merchant list | All merchants | Own memberships | Own memberships | Own memberships |
| Read device status | All merchants | Allowed | Allowed | Allowed |
| Read store administrative audit | All merchants | Allowed | Allowed | Denied |
| Create store in an existing merchant | Allowed | Allowed | Denied | Denied |
| Issue device invitation | Allowed | Allowed | Denied | Denied |
| Approve / deny / revoke device | Allowed | Allowed | Denied | Denied |
| Designate first Inventory Authority | Allowed | Allowed | Denied | Denied |
| Transfer Inventory Authority | Allowed | Allowed | Denied | Denied |

Notes:
- `PLATFORM_ADMIN` is a platform-level account role and is not a merchant membership.
- `OWNER`, `MANAGER`, and `READ_ONLY_ADMIN` are merchant-scoped membership roles. Manager defaults to status/audit read access, not device administration.
- An authenticated account may create a new, separate merchant through the existing merchant-onboarding endpoint; the creator is assigned OWNER membership for that newly created merchant. This is not public unauthenticated self-enrollment and does not grant access to another existing merchant.
- The current admin-user table permits `PLATFORM_ADMIN` and `OWNER` account roles; Manager is a membership role. No Manager or Owner privilege is inferred from client-side UI state.

## 3. Server-side enforcement

Implemented in `functions/api/ocde/authorization.mjs` and used by the Pages Function handler:

- `requireMerchantAccess` resolves the authenticated session, looks up membership for the resource's merchant, and applies a closed permission allowlist.
- `requireOwner` delegates to the shared authorization function with `OWNER_ADMIN`; it remains the mandatory guard for store creation, invitations, device approval, denial, revocation, and authority handover.
- Device-status reads use `READ_STATUS`; administrative audit reads use `VIEW_AUDIT`.
- Unknown roles and unknown action names are denied.
- Cross-merchant administrative denials use not-found responses to avoid confirming the existence of foreign stores/devices.
- Login now also requires an exact same-origin request before password processing. Cookie-authenticated mutations continue to require the CSRF cookie/header pair and matching Origin.

## 4. Server-side regression tests

Added `tests/ocde-admin-rbac.test.mjs`, which exercises the actual Pages Function handler with an isolated D1 test double. It covers:

1. Owner cannot read another merchant's device status by changing the store ID.
2. Owner cannot approve a device belonging to a different merchant.
3. Owner cannot issue invitations or transfer authority in another merchant.
4. Manager can read device status only in its own merchant.
5. Manager cannot issue invitations or approve devices.  
6. Manager cannot create stores, issue invitations, approve/deny/revoke devices, or transfer authority.
7. Manager can read administrative audit only inside its own merchant.
8. Owner can issue an invitation within its own merchant.
9. Mutating requests without the matching CSRF token fail closed.
10. Cross-origin login attempts are rejected before password processing.
11. Platform administrator retains platform-wide merchant access.

The suite is wired into `npm run check:site` through `npm run test:ocde-auth`. CI results must be checked on the pull request before calling the phase green. The D1 double verifies request-path authorization and absence of writes on denied requests; it does not replace a provisioned-D1 concurrency or deployment integration test.

## 5. Session and CSRF review

Observed in the existing authentication implementation and retained:

- Password verification uses PBKDF2-HMAC-SHA256 with 310,000 iterations and a random 16-byte salt.
- Session identifiers are 32-byte random opaque tokens; only SHA-256 hashes are stored in D1.
- Session expiry is 12 hours and server-side session revocation is supported.
- Session cookie is `Secure; HttpOnly; SameSite=Strict; Path=/` with the `__Host-` prefix.
- CSRF token is a separate random 24-byte value in a Secure, SameSite=Strict cookie; mutations require the matching `X-OCDE-CSRF` header, a stored token-hash match, and exact Origin equality.
- Login now enforces exact same-origin validation before password work.
- Login failure throttling is keyed by a hash of client IP and normalized email, with a limit of eight failures in a ten-minute window.
- Sensitive API responses use `Cache-Control: no-store`.
- The unused `OCDE_SESSION_SECRET` environment declaration was removed: the existing session design uses random opaque tokens stored by hash and does not consume that setting.

No MFA or password-reset implementation was present in the inspected provider, so this phase does not claim either capability. A future MFA/password-recovery implementation requires its own reviewed enrollment, recovery, and abuse-resistance design.

## 6. Indonesian admin-facing error copy

| Condition | HTTP | User-facing copy |
|---|---:|---|
| Invalid email/password | 401 | Email atau kata sandi tidak cocok. |
| Login throttled | 429 | Login sementara dibatasi. Coba kembali beberapa menit lagi. |
| Cross-origin login | 403 | Permintaan login tidak sah. Muat ulang halaman dan coba lagi. |
| Missing session/CSRF | 401 | Autentikasi atau verifikasi CSRF diperlukan. |
| Foreign or unauthorized store for Owner action | 404 | Toko tidak ditemukan atau Anda tidak memiliki hak Owner. |
| Foreign or unauthorized device for Owner action | 404 | Perangkat tidak ditemukan atau Anda tidak memiliki hak Owner. |
| Stale authority epoch | 409 | Authority berubah. Muat ulang halaman. |
| Current authority revocation without handover | 409 | Lakukan authority handover sebelum mencabut perangkat Inventory Authority. |
| Unexpected request failure | 500 | Permintaan gagal diproses. |
| Missing control-plane database | 503 | OCDE control-plane database belum dikonfigurasi. |
| Missing issuer key during credential issuance | 503 | Issuer signing key belum dikonfigurasi. |

## 7. Compatibility and infrastructure

- No SQL migration was added or modified.
- No Room migration, Android source, Android manifest permission, Gradle dependency, signing key, website static-content claim, or production deployment was changed.
- Existing D1 migrations remain compatible at source level.
- The Cloudflare Pages D1 binding, bootstrap secret lifecycle, and issuer private key remain manual infrastructure requirements documented in `docs/OCDE_CLOUDFLARE_PROVISIONING.md`.
- No Cloudflare secret, binding, D1 database, account setting, or production deployment was touched.
- The website remains Astro static output with Pages Functions source; the existing Git-based Cloudflare Pages deployment model is unchanged.
- Browser automation was not used.

## 8. Remaining verification and limitations

- Pull-request validation passed on GitHub Actions run [#99](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/47600387502) for branch head `1e3b9749ab20ff6a6782d3f78ef3f2900a54df33`.
- A provisioned Preview D1 environment is still needed for real D1 integration testing. Current repository evidence does not establish that Preview/Production D1 bindings or secrets exist.
- Concurrent invitation consumption and authority handover remain separate protocol-hardening issues already identified in the Phase 03 contract; this phase does not claim to resolve them.
- Current admin source does not provide a full Owner/Manager account invitation and password-recovery UI. This phase defines and enforces existing membership roles; it does not invent another authentication provider.
- JWS device credentials are not X.509 certificates and do not establish mTLS.

## 9. Phase gate

The code-level gate passed:
- Cross-merchant admin IDOR tests returned fail-closed responses with no mutation.
- Owner-only endpoint guards are enforced in the server handler.
- Manager membership remains read-only for status/audit.

**Exact CI commands and results (GitHub Actions run #99):**

| Command / step | Result |
|---|---|
| `python3 .github/scripts/check-actions-security.py` | PASS |
| `node --version` | `v22.23.5` |
| `npm ci --no-audit --no-fund` | PASS |
| `npm audit --audit-level=high` | PASS — 0 vulnerabilities |
| `npm run build` | PASS — 11 Astro pages built |
| `npm run check:site` | PASS — 11/11 OCDE tests; 10 pages and 3 assets validated; all configured text pairs pass WCAG AA contrast |

**Phase 06 permitted: YES** for the next source phase. This is not production enrollment approval: production/Preview enrollment is **not enabled or verified** until D1, bootstrap, and issuer-key provisioning plus non-browser API integration checks are completed. No Phase 06 implementation is included in this report.
