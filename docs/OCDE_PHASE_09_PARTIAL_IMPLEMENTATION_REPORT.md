# BERKAH POS OCDE — Phase 09 Partial Implementation Report

**Scope:** Initial Application Owner device registry and lifecycle controls  
**Repository:** berkah-pos/Berkahtigaputeri  
**Branch:** `feat/ocde-phase-09-admin-device-registry-ui`  
**Status:** INCOMPLETE — not Phase 09 acceptance

## Role-boundary clarification

The platform-level **Application Owner** is the only human role allowed to administer the website tenant registry and OCDE device control plane (`PLATFORM_ADMIN`).

**Store Owner** and **Store Manager** are restricted tenant users. Their only permitted business-data capabilities are reading stock inventory and transaction history for one tenant. They receive no device registry, audit, tenant enumeration, store creation, invitation, device lifecycle, key rotation, Authority, trust, or remote-control capability.

## Implemented in this partial slice

- The Application Owner registry page is gated by `PLATFORM_ADMIN` at both the server and UI levels.
- Existing OCDE merchant enumeration, store metadata, registry, administrative audit, tenant/store creation, invitation, device lifecycle, key-rotation decision, and Authority administration are restricted to the Application Owner platform role.
- Tenant authorization exposes only `READ_INVENTORY` and `READ_TRANSACTIONS` for Store Owner and Store Manager memberships.
- Restricted tenant accounts must have exactly one merchant membership; multi-tenant memberships fail closed.
- The registry page presents a restricted account state and explicitly does not expose employee sessions, live screens, screenshots, keystrokes, or remote commands.
- The registry continues to disclose no operational POS data. Signed control-plane check-in remains distinct from LAN revocation delivery; credentials remain ES256 JWS rather than X.509.

## Outstanding functional blocker

The current website branch has no operational inventory or transaction data tables, read routes, or approved source/synchronization contract. Its OCDE health response explicitly reports `operationalDataStored: false`. The two tenant read permissions are defined, but the corresponding read-only business portal is not functional yet.

The current API also has no dedicated tenant-user provisioning route: bootstrap creates only the initial platform administrator, and merchant creation adds a membership to the authenticated Application Owner account. The single-tenant guard limits an existing restricted account to one membership, but does not issue separate Store Owner/Store Manager credentials. Dedicated account provisioning and recovery remain open and must not reuse or expose the Application Owner account.

No remote stock/transaction storage, sync mechanism, backend redesign, Android change, or third-party trust dependency was added. A compatible operational-data source must be explicitly approved before the two data views can be implemented. This blocker must not be masked by presenting device registry metadata as business data.

## Validation and operational boundaries

- Targeted RBAC and accessibility regression tests were updated; final pass/fail must be taken from GitHub Actions for the final branch head.
- Preview/Production D1 migration state is not changed or verified.
- No deployment, browser automation, GUI interaction, Android change, or Phase 10 work was performed.

## Phase gate

**FAIL / INCOMPLETE.** Phase 09 is not declared complete by this partial implementation. Phase 10 permitted: **NO**.
