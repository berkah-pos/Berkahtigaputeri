# BERKAH POS OCDE — Phase 09.3 Server Authorization Matrix

**Scope:** Website OCDE control-plane routes used by the Owner device registry  
**Implementation branch:** `feat/ocde-phase-09-admin-device-registry-ui`  
**Authoritative implementation:** `functions/api/ocde/[[path]].ts` and `functions/api/ocde/authorization.mjs`  
**No Android source or operational POS data is in scope.**

## 1. Human role model

The admin account role and merchant membership role are separate dimensions:

- `PLATFORM_ADMIN` is a platform-level account role. It bypasses merchant membership checks for control-plane administration.
- `OWNER` is a merchant-scoped membership role. It is the only merchant membership with device mutation authority.
- `MANAGER` is merchant-scoped. It may read device status and administrative audit, but cannot mutate devices or authority.
- `READ_ONLY_ADMIN` is merchant-scoped. It may read device status, but cannot read administrative audit or mutate devices.
- Unknown membership roles and action identifiers fail closed in `canAccessMerchantAction`. The admin-user table independently constrains account roles to `PLATFORM_ADMIN` or `OWNER`.

The admin-user schema currently permits `PLATFORM_ADMIN` and `OWNER` account roles. Manager and Read Only are membership roles, not account roles.

## 2. Route/action matrix

| Route | Method | Required server authorization | Platform Admin | Owner membership | Manager membership | Read Only membership |
|---|---|---|---:|---:|---:|---:|
| `/merchants` | GET | Active admin session; list query is server-filtered by account role or membership | All merchants | Own memberships | Own memberships | Own memberships |
| `/merchants/:merchantId/stores` | GET | `READ_STATUS` against merchant resolved from route ID | Allow | Allow | Allow | Allow |
| `/stores/:storeId` | GET | Resolve store first, then `READ_STATUS` against its database merchant ID | Allow | Allow | Allow | Allow |
| `/stores/:storeId/audit` | GET | Resolve store first, then `VIEW_AUDIT` against its database merchant ID | Allow | Allow | Allow | Deny |
| `/merchants` | POST | Active session + same-origin/CSRF mutation gate; Phase 05 new-merchant onboarding rule | Allow | Allow | Allow | Allow |
| `/stores` | POST | `OWNER_ADMIN` against the submitted merchant ID | Allow | Allow | Deny | Deny |
| `/stores/:storeId/invitations` | POST | Resolve store and merchant server-side; `OWNER_ADMIN` | Allow | Allow | Deny | Deny |
| `/invitations/:invitationId/revoke` | POST | Resolve invitation by stored token hash; `OWNER_ADMIN` against its merchant | Allow | Allow | Deny | Deny |
| `/devices/:deviceId/rename` | POST | Resolve device and merchant server-side; `OWNER_ADMIN` | Allow | Allow | Deny | Deny |
| `/devices/:deviceId/assign-replica` | POST | Resolve device and merchant server-side; `OWNER_ADMIN` | Allow | Allow | Deny | Deny |
| `/devices/:deviceId/approve` or `deny` | POST | Resolve device and merchant server-side; `OWNER_ADMIN` | Allow | Allow | Deny | Deny |
| `/devices/:deviceId/suspend`, `resume`, or `revoke` | POST | Resolve device and merchant server-side; `OWNER_ADMIN` | Allow | Allow | Deny | Deny |
| `/devices/:deviceId/key-rotation/:rotationId/approve` or `deny` | POST | Bind rotation to device, resolve device merchant server-side; `OWNER_ADMIN` | Allow | Allow | Deny | Deny |
| `/stores/:storeId/authority/handover` | POST | Resolve store and merchant server-side; `OWNER_ADMIN`; expected-epoch and target-device guards | Allow | Allow | Deny | Deny |

### New-merchant onboarding exception

`POST /merchants` intentionally allows any authenticated admin account to create a **new, separate merchant** and create that account's Owner membership for the new merchant. This behavior is explicitly established by the Phase 05 RBAC contract. It is not permission to access, create a store in, or mutate an existing merchant. Do not add a Platform Admin-only restriction to this route without revising the established onboarding contract.

### Mutation request gate

Human-admin mutations require an active session, exact same-origin validation, and a matching CSRF cookie/header whose hash matches the stored session hash. Missing, expired, revoked, disabled, wrong-origin, or CSRF-invalid sessions fail closed. Login has a separate exact same-origin check before password verification.

## 3. Resource isolation rules

1. A caller-supplied merchant/store/device/invitation/rotation identifier locates a candidate record only. The server resolves its merchant/store relationships from D1 before authorizing the action.
2. Store reads authorize against the merchant ID returned by the store row; they do not trust a client merchant ID.
3. Device actions authorize against the merchant ID returned by the device row. Key-rotation decisions also bind the rotation ID to that exact device ID.
4. Invitation revocation resolves the stored invitation hash first and authorizes against the invitation's stored merchant ID.
5. Handover resolves the store's merchant, verifies that the target belongs to that same merchant and store, and performs an expected-pointer/expected-epoch compare-and-swap. Migration 0010 enforces the same-store, approved, active-replica invariant in SQLite triggers.
6. Denied foreign-resource access uses a not-found response, avoiding disclosure of whether another merchant's protected record exists.

## 4. Device protocol routes are not human-admin routes

Enrollment, status challenge/proof, credential challenge/issuance, and key-rotation challenge/request/prepare/activate endpoints are terminal protocol operations. They do not grant an admin session or Owner mutation capability. Each operation relies on its existing device/installation binding, fresh challenge, nonce, and Android Keystore signature proof. Human Owner approval remains a separate server-authorized transition for key rotation.

## 5. Data-boundary expectations

The registry may return device-administration metadata needed by the current UI: display label, device identifier/suffix for targeting actions, role/status, enrollment and approval timestamps, signed control-plane check-in timestamp, credential expiry, Authority designation/epoch, and the minimal key-rotation presentation fields. It must not return private key material, full signed credential payloads, raw SPKI blobs, or merchant operational data. Audit reads return selected audit metadata only; they do not return `details_json`.

Credential identity is an ES256 JWS. It is not an X.509 certificate and does not prove revocation delivery to offline LAN peers. `last_signed_status_checkin_at_epoch_ms` is updated only after the fresh status challenge and device signature are verified; it is not a LAN-delivery acknowledgement.

## 6. Regression-test map

- `tests/ocde-admin-rbac.test.mjs`: actual Pages Function request paths, role and cross-merchant authorization, no-write denials, sensitive registry response exclusions, lifecycle request guards, and UI lifecycle-state behavior.
- `tests/ocde-admin-device-registry-migration.test.mjs`: migrations 0001–0008 applied to a real in-memory SQLite schema, migration 0009 additive upgrade, and migration 0010 Authority handover, credential invalidation, suspended-target rejection, and stale replay behavior.
- `tests/ocde-status-checkin.test.mjs`: signed challenge proof, invalid-proof non-update, and replay non-update for the control-plane check-in timestamp.

These tests establish local source/schema behavior only. They do not establish Cloudflare Preview or Production D1 migration state, deployment readiness, or real-device end-to-end completion.
