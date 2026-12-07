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

## Outstanding functional blockers

The intended capability is **on-demand read-through from the installed Android application**, not an operational database on the website. The website must never receive or persist a copy of the Room database, inventory, transaction history, or other operational records.

The authorization action scopes `READ_INVENTORY` and `READ_TRANSACTIONS` are defined. The app-to-browser request/response transport is not implemented yet. It must expose exactly two fixed read operations, query Room locally, and return a temporary response to the authorized browser. It must not persist, sync, replicate, log, or cache operational payloads.

For remote viewing, an ephemeral relay with end-to-end encrypted response data is required. Same-LAN direct access is an alternative only when the Store Owner/Manager must be connected to the store network. The selected topology remains a product decision. When the installed app is offline or unreachable, the live website view is unavailable; this must not block local POS operation or fall back to stale data.

The Android manifest already contains Internet and network-state permissions for enrollment/credential traffic, while Room remains the local operational data authority. No website operational database or synchronization system is to be added.

The current API also has no dedicated tenant-user provisioning route: bootstrap creates only the initial platform administrator, and merchant creation adds a membership to the authenticated Application Owner account. The single-tenant guard is authorization hardening, not account provisioning. Separate Store Owner/Store Manager account issuance and recovery remain open.

See `docs/OCDE_READ_ONLY_APP_READ_THROUGH.md` for the proposed read protocol, purchase activation flow, transport alternatives, and acceptance criteria.
## Validation and operational boundaries

- Targeted RBAC and accessibility regression tests were updated; final pass/fail must be taken from GitHub Actions for the final branch head.
- Preview/Production D1 migration state is not changed or verified.
- No deployment, browser automation, GUI interaction, Android change, or Phase 10 work was performed.

## Phase gate

**FAIL / INCOMPLETE.** Phase 09 is not declared complete by this partial implementation. Phase 10 permitted: **NO**.
