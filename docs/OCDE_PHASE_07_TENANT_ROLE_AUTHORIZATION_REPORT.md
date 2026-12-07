# Prompt 07 — Tenant Role and Exact-Scope Authorization

**Project:** BERKAH POS Remote Read-Through Channel (RRTC)  
**Stage:** 07 / 43  
**Repository changed:** `berkah-pos/Berkahtigaputeri`  
**Base:** `main` at `59098fcfcc4236483d795ebd0e9c05c330f63f2a`  
**Feature branch:** `feat/ocde-phase-07-tenant-authorization`  
**Status:** PASS for the Prompt 07 role and exact-scope authorization gate; downstream read transport and account issuance remain assigned to later prompts.

## 1. Findings from current source

The current authorization helper is `functions/api/ocde/authorization.mjs`.

- Tenant account role must be exactly `OWNER`.
- The membership role must be exactly `OWNER` (Store Owner) or `MANAGER` (Store Manager).
- The tenant action allowlist contains only `READ_INVENTORY` and `READ_TRANSACTIONS`.
- `PLATFORM_ADMIN` uses a separate allowlist: `READ_STATUS`, `VIEW_AUDIT`, and `OWNER_ADMIN`. It does not inherit either tenant-data action.
- Any other account role, membership role, or action fails closed.
- Restricted accounts must have exactly one membership. The server counts membership rows for the authenticated account, and denies zero or multiple memberships.

The API session is loaded from the server-side session and user records. It rejects missing, disabled, expired, or revoked sessions. State-changing human-admin requests additionally require same-origin and matching CSRF verification.

Store-specific route handlers load the store and its merchant relationship from D1 before authorization. The store/device/invitation ID in a URL is a resource selector, not authority to pick another tenant. Tenant users cannot create or mutate tenant, store, invitation, device, key-rotation, or Authority records.

## 2. Authorization matrix

| Principal | Inventory read | Transaction read | Status / registry | Admin audit | Tenant/device/Authority mutation |
|---|---:|---:|---:|---:|---:|
| Store Owner: account `OWNER`, membership `OWNER` | Allow | Allow | Deny | Deny | Deny |
| Store Manager: account `OWNER`, membership `MANAGER` | Allow | Allow | Deny | Deny | Deny |
| Application Owner: account `PLATFORM_ADMIN` | Deny | Deny | Platform allowlist | Platform allowlist | Platform allowlist |
| Legacy, unknown, or missing role | Deny | Deny | Deny | Deny | Deny |
| Restricted account with zero or multiple memberships | Deny | Deny | Deny | Deny | Deny |

The two tenant roles have identical and deliberately narrow business-data capabilities. The membership role distinguishes Store Owner from Store Manager; neither receives any additional management power.

## 3. Current route-to-scope map

| Current route | Method | Server authorization |
|---|---|---|
| `/api/ocde/merchants` | GET / POST | `PLATFORM_ADMIN` only |
| `/api/ocde/merchants/:merchantId/stores` | GET | `READ_STATUS` platform action |
| `/api/ocde/stores` | POST | `OWNER_ADMIN` platform action |
| `/api/ocde/stores/:storeId` | GET | `READ_STATUS` platform action |
| `/api/ocde/stores/:storeId/audit` | GET | `VIEW_AUDIT` platform action |
| `/api/ocde/stores/:storeId/invitations` | POST | `OWNER_ADMIN` platform action |
| `/api/ocde/invitations/:token/revoke` | POST | `OWNER_ADMIN` platform action |
| Device lifecycle and key-rotation decision routes | POST | `OWNER_ADMIN` platform action |
| `/api/ocde/stores/:storeId/authority/handover` | POST | `OWNER_ADMIN` platform action |
| Device enrollment, challenge, status, credential, and rotation-proof routes | Protocol methods | Device/install identity, bounded challenge, and cryptographic proof; not tenant-user authorization |
| `/api/ocde/health` | GET | Public readiness response; no operational POS data |

**Reserved tenant scopes, not live endpoints:**

- `READ_INVENTORY`: no website route currently invokes this action.
- `READ_TRANSACTIONS`: no website route currently invokes this action.
- No RRTC Worker relay subscription, browser read endpoint, or response-delivery route exists on the inspected main head.

This absence is intentional at this stage. The Android Room database remains the operational source of truth. This work does not create an operational website database, upload, replication, synchronization, cache, or data export. Do not treat the control-plane device registry as a substitute for inventory or transaction history.

## 4. Account model limitation

The model can represent Store Owner and Store Manager as separate `ocde_admin_users` accounts, each with its own account ID and exactly one membership. Their account role is `OWNER`; their membership roles are respectively `OWNER` and `MANAGER`.

However, the current website has no dedicated Store Owner/Store Manager account issuance or credential-recovery workflow. The only user-creation path found is the one-time bootstrap for `PLATFORM_ADMIN`. This report does not invent or add an invitation/password workflow. Account provisioning remains a separate prerequisite before real tenant users can sign in.

## 5. Regression work on this branch

Changed file: `tests/ocde-admin-rbac.test.mjs`.

Additional regression cases cover:

1. Exact tenant action allowlist: both tenant roles allow only the two named read actions; all three platform actions, representative mutation/admin/surveillance/export actions, generic read aliases, and unknown action strings are denied.
2. Role separation: unknown and legacy account roles and membership roles fail closed; `PLATFORM_ADMIN` receives its platform allowlist but never the two tenant-data actions.
3. Membership cardinality: exactly one is accepted; zero, multiple, fractional, negative, unsafe, non-finite, string, null, and non-number values are rejected.
4. Route denials for zero memberships, multiple memberships, legacy roles, and unknown roles across tenant enumeration, status/registry, audit, store creation, invitation, device approval, Authority handover, and invitation revocation.
5. Denial tests assert HTTP 404 for protected tenant/admin resources and verify that the attempts do not write to the fake database, mutate device status, or revoke an invitation.

Existing tests retained include foreign-tenant resource substitution, cross-tenant denial, tenant registry and audit denial, lifecycle mutation denial, multi-membership rejection, and missing/expired/revoked/disabled session denial.

## 6. Protocol, schema, permission, and application impact

- No endpoint, request type, response type, relay subscription, or browser delivery path was added.
- No D1 migration, schema, binding, secret, or Cloudflare setting was changed.
- No Android source, Room schema, manifest permission, or cashier behavior was changed.
- Existing Android `INTERNET` and `ACCESS_NETWORK_STATE` declarations were re-inspected; no permission was added.
- No dependency or workflow change was made.

## 7. Denial semantics and outstanding risks

- Missing, disabled, expired, or revoked human session: `401`.
- Cross-origin or invalid CSRF request: `403` / `401` according to the existing login or session guard.
- Unknown role, missing membership, zero/multiple memberships, insufficient scope, or foreign protected resource: fail closed, normally indistinguishable `404` for protected resource routes.
- Invalid state transition or race: existing domain-specific `409` responses.
- Invalid device proof: existing `403` response.

Outstanding items:

- The positive two-scope tests exercise the server-side authorization policy helper, not live inventory/transaction routes. End-to-end delivery is intentionally deferred because those routes and the approved app read-through transport are later-stage work; this does not block Prompt 07's authorization-matrix gate.
- Tenant account provisioning and credential recovery remain unimplemented and are explicitly assigned to Prompt 11. They are not silently included in this stage.
- The current generic audit helper serializes supplied metadata. Before any RRTC event is sent through it, apply the runtime audit-field allowlist already identified by Prompt 06; do not place operational fields or payload ciphertext in audit metadata.
- Cloudflare D1, environment bindings, runtime logging configuration, and actual deployment behavior were not inspected or changed here.
- Human browser, keyboard, screen-reader, and mobile accessibility verification remains outside this server authorization test.

## 8. Validation status

The current `main` baseline had a successful Website CI run (`47803082641`) on `59098fcfcc4236483d795ebd0e9c05c330f63f2a`; its log reported 86 tests passed and zero failed.

The first feature-branch validation caught a test-vector mistake: `VIEW_AUDIT` was incorrectly listed as forbidden to `PLATFORM_ADMIN`, despite being part of that role's explicit platform allowlist. The test vector was corrected without changing production authorization code.

For the corrected authorization-test source on commit `94ebb9d7535716ac9d7eb95a62588726da960bd7`, both GitHub Actions workflows passed:

- Pull request website validation, run `47941861910`: success.
- Website CI, run `47941862609`: success.

Both workflow logs report 89 tests passed and zero failed. GitHub also reports successful workflow-security validation, locked dependency installation, dependency audit, Astro build, static-output validation, and `npm run check:site` (including the role tests, site validator, and contrast checks). No local npm command was run from this environment; the cited results are actual hosted-runner evidence.

## 9. Acceptance decision

**Prompt 07 acceptance gate: PASS.**

The positive matrix verifies both permitted actions for both restricted membership roles. The negative matrix verifies the three current platform actions and unsupported/generic actions are denied to restricted users; `PLATFORM_ADMIN` is separately verified against its own allowlist and is denied both tenant-data actions. Route-level tests cover the current human-admin endpoints, invalid/legacy roles, zero/multiple membership cardinality, forged tenant selectors, cross-tenant resources, and no-write/no-mutation denial behavior. Server enforcement is independent of UI state.

The absence of operational read routes, relay subscriptions, and response delivery is confirmed and intentional at Prompt 07: this stage establishes the identity/authorization boundary, not the later RRTC data plane. Store Owner/Manager account issuance and recovery are assigned to Prompt 11. These downstream items do not invalidate this gate and do not authorize a website operational data store or scope expansion.

**Next:** Prompt 08 — Licence Domain Model and Lifecycle. Continue from this feature branch (or its reviewed successor) so the Prompt 07 changes remain in the dependency chain. PR #48 is still a draft and was not merged; no main-branch integration or deployment was performed.
