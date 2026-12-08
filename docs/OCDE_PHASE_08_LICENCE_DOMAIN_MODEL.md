# Prompt 08 — Licence Domain Model and Lifecycle

**Project:** BERKAH POS Remote Read-Through Channel (RRTC)  
**Stage:** 08 / 43  
**Repository:** `berkah-pos/Berkahtigaputeri`  
**Feature branch:** `feat/ocde-phase-08-licence-domain-p07`  
**Base:** Prompt 07 branch head `4d02fc9db9492370338cb9c6803439e7f176b12d`  
**Status:** Domain model and metadata constraints defined. Live D1 migration and production activation are not performed.

## 1. Decision summary

Use an **approval-gated, store-bound licence**, not an automatically shareable bearer code and not a tier-based device package.

- One Licence ID identifies exactly one merchant and one store.
- A store may have many POS installations, but only one live licence in `PENDING`, `ACTIVE` or `SUSPENDED` state.
- One licence can bind to many independently approved POS installations.
- One installation identity can bind to only one licence. Its installation ID, device ID, key fingerprint and store association are immutable.
- A merchant with multiple stores uses a separate licence for each store. A single purchase reference may cover multiple store licences; it is reference metadata, not an authentication secret.
- No product tier is defined because no tier matrix has been approved.
- Every licence uses the fixed `REMOTE_READ_V1` scope profile: exactly `READ_INVENTORY` and `READ_TRANSACTIONS`.
- Every installation still requires Application Owner approval. An active licence does not automatically approve devices.
- The existing finite trust-roster ceiling is retained at 128 entries per store. It is a protocol capacity limit, not a sellable product tier or unlimited-device entitlement.

This is the least-privilege interpretation of Option B: all eligible, explicitly approved installations belonging to the one licensed store participate in an on-demand read request. It does not grant a licence access to another store owned by the same merchant.

## 2. Separate identity and trust objects

| Object | Purpose | Must never be treated as |
|---|---|---|
| `licence_id` | Immutable formal identifier for the purchase entitlement | Password, bearer token or login |
| `purchase_reference` | External order/invoice/purchase reference verified by the Application Owner | Payment credential or activation secret |
| Activation secret/challenge | Separate, high-entropy, one-time activation proof; hash only at rest | Licence ID or reusable password |
| Merchant/store binding | Defines the one business location covered by the licence | Client-selected authorization |
| `installation_id` | Opaque Android-generated installation identity | Store or user identity |
| Installation public-key fingerprint | Binds the approved installation to its Keystore key | Secret or reusable token |
| Device credential/JWS | Short-lived device authorization, signed by the issuer | Commercial licence |
| Website account/session | Authenticates Store Owner, Store Manager or Application Owner | Licence or installation identity |
| Licence entitlement version | Identifies the current commercial grant/renewal generation | Device credential version |
| Licence state version | Optimistic concurrency counter for lifecycle transitions | Entitlement version |

Formal Licence IDs use `BTP-LIC-` plus an uppercase UUIDv4. The identifier is random and immutable but intentionally not secret. Knowing or guessing it grants no access.

## 3. Store and installation cardinality

| Relationship | Rule |
|---|---|
| Merchant → stores | One merchant may have multiple stores (existing registry model) |
| Store → live licence | Exactly zero or one live licence |
| Licence → store | Exactly one store |
| Licence → installations | One-to-many |
| Installation → licence binding | Exactly one immutable binding for its installation identity |
| Store → approved installation roster | At most 128 roster entries under the current trust protocol |
| Purchase reference → licences | One purchase reference may identify more than one licence unit/store on a multi-store purchase |

A store licence is live while `PENDING`, `ACTIVE` or `SUSPENDED`. An `EXPIRED` or `REVOKED` record is retained as history and does not prevent a separately issued later licence. The partial unique index prevents concurrent pending/active/suspended entitlements for the same store.

The website read-through target set is formed only from installation bindings that match the licence's merchant/store, have status `ACTIVE`, and still match an `APPROVED`, non-suspended device and its registered key fingerprint. An existing approved OCDE device without a licence binding is not eligible until the Application Owner explicitly binds it. No automatic adoption of old devices occurs.

## 4. Finite installation allowance

The current website source declares `MAX_TRUSTED_DEVICES = 128`. Its signed trust-snapshot query selects device rows in `APPROVED` or `REVOKED` state and reads up to 129 rows; the snapshot builder rejects a roster larger than 128.

The licence model therefore sets `activation_limit = 128` and counts installation roster entries, including revoked bindings. This choice is deliberately conservative:

- No tier or paid per-device allowance is invented.
- All approved installations in the licensed store are eligible, but no store may exceed the existing 128-entry trust-roster capacity.
- A revoked installation remains in the roster for revocation evidence and continues to consume a roster entry.
- Revocation does **not** silently release a slot. A future capacity/retention redesign would need a separately reviewed way to preserve signed revocation evidence while reducing the trust snapshot roster.
- Database triggers recheck the limit during installation binding and device approval. Two approvals racing for the final slot cannot both succeed.
- If a store already exceeds the limit, the new licence binding fails closed; the system must not omit devices or issue an incomplete trust snapshot.

This does not claim that 128 is an approved commercial tier. It is the current finite protocol ceiling. Increasing it requires a separate capacity, signed-snapshot-size, performance and revocation review.

## 5. Product and scope model

There is deliberately no `product_tier` field. A licence created by this domain is a BERKAH POS Remote Read entitlement with a single fixed scope profile:

- `READ_INVENTORY`
- `READ_TRANSACTIONS`

No tier can add dashboard summaries, profit, purchases, suppliers, customer records, employee information, expenses, settings, backup, export, device administration, screen viewing or remote control. No tier can remove or rename the two approved read scopes in this version.

Application Owner retains licence issuance, activation approval, suspension, reinstatement, renewal and revocation authority. Store Owner and Store Manager retain their own account/session and exactly one tenant membership; they can request only the two read scopes for their licensed store(s). They cannot administer licence, installation, device, key, trust or Authority state.

## 6. Licence term and purchase reference

The domain supports two explicit term modes because purchase-term duration has not been supplied:

| Term mode | Required representation | Lifecycle |
|---|---|---|
| `PERPETUAL` | `expires_at_epoch_ms = NULL` | No scheduled expiry; still suspendable/revocable |
| `FIXED_TERM` | Explicit positive `expires_at_epoch_ms` | Access is denied at/after expiry; renewal requires a new verified purchase reference and owner action |

There is no implicit 30-day, 1-year or subscription term. The Application Owner must record the expiry that is actually supported by the purchase terms. A pending activation deadline is a separate optional timestamp; it is not guessed by the domain.

`purchase_reference` is a reference to an external purchase record. It is not globally unique because a single order can contain multiple store licences. Duplicate issuance is controlled by an idempotency key and a server-computed request fingerprint, not by assuming one order equals one licence. This stage does not add checkout, billing, payment collection or payment-provider integration.

## 7. State machine

The persisted states are exactly:

`PENDING`, `ACTIVE`, `SUSPENDED`, `REVOKED`, `EXPIRED`.

| Current state | Action | Next state | Required authority/condition |
|---|---|---|---|
| PENDING | ACTIVATE | ACTIVE | Application Owner; purchase verified; term and activation deadline valid |
| PENDING | SUSPEND | SUSPENDED | Application Owner; bounded reason |
| PENDING | REVOKE | REVOKED | Application Owner; bounded reason |
| PENDING | EXPIRE | EXPIRED | System; fixed expiry or activation deadline reached |
| ACTIVE | SUSPEND | SUSPENDED | Application Owner; bounded reason |
| ACTIVE | REVOKE | REVOKED | Application Owner; bounded reason |
| ACTIVE | EXPIRE | EXPIRED | System; fixed expiry reached |
| ACTIVE | RENEW | ACTIVE | Application Owner; verified renewal; expiry extended; entitlement version increments |
| SUSPENDED | REINSTATE | ACTIVE | Application Owner; entitlement not expired |
| SUSPENDED | REVOKE | REVOKED | Application Owner; bounded reason |
| SUSPENDED | EXPIRE | EXPIRED | System; fixed expiry reached |
| SUSPENDED | RENEW | SUSPENDED | Application Owner; verified renewal; suspension is not silently cleared |
| EXPIRED | RENEW | ACTIVE | Application Owner; verified renewal; expiry extended; no outstanding suspension |
| EXPIRED | RENEW | SUSPENDED | Application Owner; verified renewal; prior suspension remains in force |
| EXPIRED | REVOKE | REVOKED | Application Owner; bounded reason |
| REVOKED | Any action | — | Permanently terminal; re-purchase requires a new Licence ID |

All other transitions fail with a conflict. A suspended licence whose term expires remains access-denied; renewal does not implicitly reinstate it. A revoked licence cannot be renewed or reactivated.

Expiry is enforced at request authorization time by comparing server time to the recorded term. A scheduled job is not required for access denial. The `EXPIRE` event persists the derived state and audit evidence when processed. `REVOKED` takes precedence and remains terminal.

### Renewal semantics

A renewal preserves the formal Licence ID and purchase reference lineage but increments `entitlement_version`. Previous entitlement versions and audit events remain historical; the current expiry is never shortened by renewal. A renewal cannot alter merchant/store binding, allowed scopes or installation identity. No automatic recurring charge or billing action occurs.

### Immutable and mutable fields

Immutable: Licence ID, purchase reference, merchant ID, store ID, scope profile, activation limit, original issue time, activation deadline and creating Application Owner.

Mutable only through a valid, audited state transition: state, state version, term mode/expiry on a verified renewal, entitlement version, lifecycle timestamps, bounded reason codes and updating Application Owner.

## 8. Idempotency, uniqueness and concurrency

1. Every lifecycle command carries an opaque idempotency key and a server-computed SHA-256 request fingerprint.
2. `UNIQUE(licence_id, idempotency_key)` stores one immutable audit receipt. An exact retry returns the original result. The same key with a different request fingerprint returns HTTP 409.
3. State-changing SQL uses compare-and-swap: `WHERE id = ? AND status = ? AND state_version = ?`. Exactly one concurrent update may consume a given state version; the loser receives a conflict and performs no mutation.
4. Every accepted lifecycle transition increments `state_version` by exactly one.
5. A term renewal increments `entitlement_version` by exactly one as well as `state_version`.
6. A partial unique index allows only one live licence per store.
7. Unique device and installation bindings prevent one installation from being associated with multiple licences. Foreign keys and an insertion trigger verify the licence, merchant, store, device, installation and public-key fingerprint agree.
8. The licence installation insert trigger rechecks the finite 128-entry limit inside the write. A device-approval trigger independently blocks a 129th `APPROVED` or `REVOKED` trust-roster entry. Revocation preserves its row and does not free capacity.
9. Licence identity and installation-binding identity have database immutability triggers. Revocation is terminal. Audit rows reject UPDATE and DELETE.
10. Security audit stores only lifecycle metadata: actor, licence ID, action, prior/result state, versions, idempotency key, request fingerprint, bounded reason code and timestamp. It does not store activation secrets, private keys, JWS payloads or POS operational records.

## 9. Data dictionary

### `ocde_licences`

| Field | Meaning |
|---|---|
| `id` | Formal immutable Licence ID (primary key) |
| `purchase_reference` | External verified purchase/order reference; not a secret |
| `merchant_id`, `store_id` | Immutable one-store tenant binding |
| `scope_profile` | Fixed `REMOTE_READ_V1` profile |
| `term_mode`, `expires_at_epoch_ms` | Explicit perpetual or fixed-term semantics |
| `status` | Five-state licence lifecycle |
| `activation_limit` | Fixed 128-entry trust-roster ceiling |
| `entitlement_version` | Version incremented by renewal |
| `state_version` | Optimistic concurrency version |
| Issue/activation/suspension/revocation/expiry timestamps | Lifecycle chronology |
| Actor IDs and reason codes | Attributable administrative lifecycle metadata |

### `ocde_licence_installations`

| Field | Meaning |
|---|---|
| `id` | Immutable binding row identifier |
| `licence_id`, `merchant_id`, `store_id` | Licence/tenant binding |
| `device_id`, `installation_id` | Exact approved Android installation identity |
| `public_key_fingerprint_sha256` | Enrolled key binding |
| `status` | `ACTIVE` or permanently `REVOKED` |
| `approved_by_admin_id`, `approved_at_epoch_ms` | Application Owner approval evidence |
| `revoked_by_admin_id`, `revoked_at_epoch_ms` | Revocation evidence |

### `ocde_licence_audit_events`

| Field | Meaning |
|---|---|
| `id` | Immutable audit event ID |
| `licence_id` | Entitlement being changed |
| `actor_type`, `actor_admin_id` | Application Owner or system actor |
| `action`, `prior_status`, `resulting_status` | Lifecycle action and result |
| `expected_state_version`, `resulting_state_version` | Concurrency evidence |
| `entitlement_version` | Commercial entitlement generation |
| `idempotency_key`, `request_fingerprint_sha256` | Retry/conflict protection |
| `reason_code`, `created_at_epoch_ms` | Bounded audit context |

## 10. Read-through authorization boundary

A read is eligible only when all of these facts are true at authorization time:

- authenticated Store Owner or Store Manager session;
- exactly one authorized tenant membership resolved server-side;
- active licence for the requested merchant/store;
- requested scope is exactly one of the two fixed scopes;
- active licence-installation binding for the target;
- matching approved device, installation ID and enrolled public-key fingerprint;
- valid current device credential/trust state and authority epoch.

The Licence ID is only a lookup identifier. A separate one-time activation secret/challenge and installation-key proof are required by later issuance/activation prompts. Store Owner and Store Manager cannot approve their own installation or change licence/device state.

For a suspended, revoked or expired licence, all new read requests are denied. The later transport/revocation stages must also cancel outstanding fan-out and discard any response if the entitlement becomes invalid before delivery. That in-flight relay behavior is not claimed implemented by Prompt 08.

Option B remains the read topology:
- inventory fans out once to all eligible installations, but only the current Inventory Authority contributes displayed quantities; replicas are never summed;
- transaction history is collected from the installations required by verified source ownership, with global identity/provenance before deduplication;
- one logical browser intent creates one query ID and at most one target-bound subrequest per eligible installation;
- identical concurrent reads are coalesced only when authorization, tenant, scope, filters, target set and freshness policy match;
- website/relay only holds transient encrypted frames and the active browser view; no POS data is synchronized or persisted.

## 11. Schema and implementation impact

Added on the feature branch:
- `functions/api/ocde/licence-domain.mjs`: pure lifecycle rules, fixed scope policy, effective expiry, immutable-identity checks, idempotency outcome handling, installation-cap validation and read eligibility helper.
- `migrations/0011_ocde_licence_domain.sql`: metadata-only licence, installation-binding and append-only audit tables; uniqueness, foreign-key, immutability, transition, idempotency and finite-capacity constraints. It also rejects a device approval that would exceed the existing 128-entry trust roster.
- `tests/ocde-licence-domain.test.mjs`: state-machine, DDL, uniqueness, no-cross-store binding, idempotency, concurrency, audit immutability, capacity and denial cases.
- `package.json`: includes the new suite in `npm run check:site`.

The migration is source only. It has **not** been applied to Preview or Production D1. No API route, account provisioning, activation-secret handling, purchase checkout/payment collection, remote relay, Android source, Room schema, manifest permission, dependency, Cloudflare binding/secret, or deployment was added in Prompt 08.

## 12. Remaining policy and downstream work

No tier/device-quota decision is needed to define this domain: Option B plus the existing finite protocol ceiling resolves the allowance without inventing an unlimited entitlement.

The following are explicitly not guessed:
- The actual purchase evidence source and manual verification procedure are defined by Prompt 09; `purchase_reference` is a metadata reference only.
- Each issued licence must be marked `PERPETUAL` or `FIXED_TERM` from its actual purchase terms. No default duration or billing schedule is assumed.
- A later change to the 128-entry ceiling requires a separate technical capacity review.
- Prompt 09 defines owner issuance and purchase binding; Prompt 10 performs one-time redemption and installation binding; Prompt 11 provisions tenant accounts; later transport/data-plane prompts implement end-to-end encrypted public-internet reads, Option B fan-out and ephemeral browser presentation.

## 13. Prompt 08 acceptance decision

**PASS — licence domain model and lifecycle design.**

The model has explicit legal transitions, immutable identifiers and bindings, fixed two-scope entitlement, finite activation/roster capacity, uniqueness constraints, exact idempotency receipts, append-only audit, optimistic state-version concurrency, and invalid-transition handling. Automated tests are wired into the existing website validation command. The PASS verdict is limited to the Prompt 08 domain stage; it does not claim the D1 migration has been applied, licence issuance/activation UI/API exists, Android remote transport is complete, or RRTC is production-ready.

Next: **Prompt 09 — Licence Issuance and Purchase Binding.**
