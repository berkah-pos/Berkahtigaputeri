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

## 4. Tenant operational-read API status

The authorization layer now defines only two tenant business-data actions: `READ_INVENTORY` and `READ_TRANSACTIONS`. However, the inspected website branch currently has **no stock-inventory or transaction-history read routes, no operational data tables, and no approved synchronization/source contract**. The OCDE health response states `operationalDataStored: false`.

Consequently:

- This change does not create remote stock/transaction storage, sync, a backend redesign, or an external trust dependency.
- This change does not pretend that the two business-data portals are functional. The restricted page communicates that the read-only portal is not yet available because there is no approved operational data source connected.
- No Store Owner or Store Manager is given a route that returns device metadata or administrative records as a substitute for business data.
- A future implementation may add separate read-only inventory and transaction routes only after an explicit, compatible operational-data source and its data lifecycle are approved. Such routes must call the tenant authorization guard with exactly `READ_INVENTORY` or `READ_TRANSACTIONS`, derive tenant scope from the authenticated membership, and return no write or device-control methods.

The current API also does not yet expose a safe tenant-user provisioning workflow. In the inspected route handler, the only `INSERT INTO ocde_admin_users` is the one-time bootstrap creation of the initial `PLATFORM_ADMIN`; the merchant-creation path inserts a membership for the currently authenticated Application Owner account, not a separate Store Owner or Store Manager login. The single-membership guard prevents an existing restricted account from being used across tenants, but it does not itself create or invite separate tenant credentials. Dedicated Store Owner/Store Manager account issuance and recovery therefore remain unimplemented and must use an explicitly approved credential-provisioning flow; do not share the Application Owner account or invent a tenant password-invitation process implicitly.

The absence of those source routes is an outstanding functional blocker, not permission to add remote data storage implicitly.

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
