# BERKAH POS — Phase 09.3 Server Authorization Matrix

**Repository:** `berkah-pos/Berkahtigaputeri`  
**Branch:** `feat/ocde-phase-09-admin-device-registry-ui`  
**Scope:** Website account authorization, OCDE control-plane boundary, and tenant operational-read permissions.

## 1. Non-negotiable role boundary

The word **Owner** is ambiguous unless qualified. This implementation uses these distinct meanings:

- **Application Owner**: platform operator represented by the `PLATFORM_ADMIN` account role. This role administers website infrastructure and the OCDE device control plane.
- **Store Owner**: tenant user represented by account role `OWNER` and membership role `OWNER`.
- **Store Manager**: tenant user represented by account role `OWNER` and membership role `MANAGER`.

Store Owner and Store Manager are read-only tenant users. Their only allowed business-data actions are:

1. `READ_INVENTORY`: read stock inventory for their single authorized tenant.
2. `READ_TRANSACTIONS`: read transaction history for their single authorized tenant.

Neither role receives device registry, audit, tenant enumeration, store administration, invitation, device lifecycle, key rotation, Authority, trust configuration, settings, remote command, live session, live screen, screenshot, keystroke, or other surveillance capability.

A restricted account must have **exactly one** row in `ocde_owner_memberships`. Zero or more than one membership fails closed. The server does not let a client choose an alternate merchant scope.

Legacy `READ_ONLY_ADMIN`, unknown, and missing membership roles receive neither of the two approved tenant data-read actions.

## 2. Server authorization matrix

| Capability / route group | Application Owner (`PLATFORM_ADMIN`) | Store Owner | Store Manager | Legacy read-only / unknown |
|---|---:|---:|---:|---:|
| List merchants / enumerate tenants | Allow | Deny | Deny | Deny |
| List stores / select tenant store | Allow | Deny | Deny | Deny |
| Read OCDE device registry metadata | Allow | Deny | Deny | Deny |
| Read administrative audit | Allow | Deny | Deny | Deny |
| Create merchant or store | Allow | Deny | Deny | Deny |
| Create/revoke terminal invitation | Allow | Deny | Deny | Deny |
| Approve/deny enrollment | Allow | Deny | Deny | Deny |
| Rename device / assign POS Replica | Allow | Deny | Deny | Deny |
| Suspend/resume/revoke device | Allow | Deny | Deny | Deny |
| Approve/deny key rotation | Allow | Deny | Deny | Deny |
| Authority handover / trust administration | Allow | Deny | Deny | Deny |
| Read stock inventory (`READ_INVENTORY`) | Deny | Allow | Allow | Deny |
| Read transaction history (`READ_TRANSACTIONS`) | Deny | Allow | Allow | Deny |
| Modify inventory or transactions | Deny | Deny | Deny | Deny |
| Remote device/app control or employee monitoring | Deny | Deny | Deny | Deny |
| Cross-tenant data access | Deny | Deny | Deny | Deny |

## 3. Current route behavior

The current OCDE control-plane API is an administration/device-trust surface, not the operational POS data API.

| Route | Method | Required authorization after hardening |
|---|---|---|
| `/api/ocde/merchants` | GET | `PLATFORM_ADMIN` only |
| `/api/ocde/merchants` | POST | `PLATFORM_ADMIN` only |
| `/api/ocde/merchants/:merchantId/stores` | GET | `PLATFORM_ADMIN` only |
| `/api/ocde/stores` | POST | `PLATFORM_ADMIN` only |
| `/api/ocde/stores/:storeId` | GET | `PLATFORM_ADMIN` only |
| `/api/ocde/stores/:storeId/audit` | GET | `PLATFORM_ADMIN` only |
| All human invitation, device lifecycle, key-rotation decision, and Authority routes | Mutations | `PLATFORM_ADMIN` only |
| Terminal enrollment/challenge/status/credential protocol routes | Protocol methods | Existing device/install identity, nonce, and signed-proof checks; not a human-admin role |

All existing mutation paths remain subject to active session, exact same-origin, and CSRF checks where applicable. Resource IDs identify candidate records only; the server resolves stored merchant/store relationships. Foreign or unavailable protected resources are denied without disclosing their existence.

## 4. On-demand tenant read-through (no website operational database)

The website is not an inventory/transaction system and must not store operational POS data. Stock and transaction history remain authoritative in the installed Android application's local Room database.

The server-side action identifiers `READ_INVENTORY` and `READ_TRANSACTIONS` are authorization scopes for two future on-demand read requests. They do not mean that the website has its own inventory/transaction tables or that records should be copied to D1.

A request should cause the approved target installation to query its own local Room database and return a temporary response to the authorized browser view. There must be no scheduled/background sync, full database upload, server-side replica, backup upload, operational event ingestion, cached operational response, or historical warehouse. Request and response payloads must not be written to logs, audit details, traces, analytics, or persistent queues.

The current branch has the authorization primitives but does not yet implement the app-to-browser read-through transport. That is an **implementation gap in the live request/response channel**, not a missing website database or a requirement to add a source database.

For remote viewing, use an ephemeral relay with end-to-end encrypted response payloads. The Android installation initiates the connection outbound; the relay routes ciphertext only and does not persist or inspect operational payloads. For same-LAN-only viewing, a direct local transport is possible but limits access to the store network. The product requirement must choose which topology applies.

An unavailable/offline installation must yield an explicit unavailable result. There is no stale cached data fallback. Local POS sales/cashier operation must continue offline; loss of remote viewing connectivity must not stop the installed application.

The purchase/business name is a display and purchase-matching value, not a security credential. Installation legitimacy must bind a purchase activation record to the app-generated installation ID and proof of possession of its Android Keystore key. Application Owner approval issues a signed entitlement that can be verified locally; Store Owner/Manager cannot approve devices or change trust.

See `docs/OCDE_READ_ONLY_APP_READ_THROUGH.md` for the request lifecycle, cryptographic binding, no-persistence requirements, activation flow, and acceptance criteria.

## 5. Data and monitoring boundary

The website must not provide screenshots, live screen viewing, employee device/app-session access, keystroke tracking, remote commands, background app operation, device-setting changes, or LAN/device control to Store Owner or Store Manager. “Snipping” is interpreted only as reading the two approved business datasets when their authorized source becomes available.

The OCDE registry remains separate. It may return only device-administration metadata required by the Application Owner UI. It must not return private JWK material, full credential/JWS payloads, raw SPKI blobs, invitation secrets after use, or operational POS data.

A signed control-plane check-in is not evidence of revocation propagation to offline LAN peers. The device credential is ES256 JWS, not X.509.

## 6. Regression evidence map

- `functions/api/ocde/authorization.mjs`: allow-list of platform-admin actions and the two tenant read actions; exact single-tenant membership helper.
- `functions/api/ocde/[[path]].ts`: platform-only tenant/registry/control-plane route enforcement and tenant-membership cardinality check.
- `tests/ocde-admin-rbac.test.mjs`: action matrix, no-write denial for restricted accounts, and multi-tenant-account rejection.
- `src/pages/admin/perangkat.astro`: Application Owner-only registry page and explicit restricted-account state.
- `tests/admin-device-registry-accessibility.test.mjs`: accessible restricted-account state, focus target, and live announcement assertions.
- `tests/ocde-admin-device-registry-migration.test.mjs` and `tests/ocde-status-checkin.test.mjs`: existing migration/check-in evidence remains unchanged.

Local source tests cannot establish production D1 state, deployment readiness, actual browser/assistive-technology behavior, or the availability of an operational business-data source. No Preview/Production migration or deployment is authorized by this work.
