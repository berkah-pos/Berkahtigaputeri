# RRTC Prompt 08 — Licence Domain Model and Lifecycle

**Scope:** metadata-only domain design and database constraints for the remote read-through channel (RRTC).  
**Repository:** `berkah-pos/Berkahtigaputeri`  
**Branch:** `feat/ocde-phase-08-licence-domain-p07`  
**Prerequisite:** Prompt 07 tenant-role and exact-scope authorization branch.  
**Status:** **PASS — Prompt 08 domain implementation and CI gate completed.** See [the execution evidence report](./OCDE_PHASE_08_EXECUTION_REPORT.md). The report identifies the exact source commit and successful workflow runs; later commits add documentation only.

## 1. Non-negotiable product boundary

The Android BERKAH POS application remains the offline-first operational system of record. RRTC is a separate, read-only authorization and transport path. This Prompt 08 domain stores licence, store-grant, device-binding and audit metadata only.

It MUST NOT receive, upload, synchronize, cache or persist POS operational data, including:

- products, categories, product prices or cost data;
- stock quantities, stock movements or inventory snapshots;
- transaction headers, transaction lines, receipts or sales history;
- customers, suppliers, employees, payments or other operational records.

No API route, website UI, remote relay, Android transport, payment collection, checkout or Cloudflare deployment is implemented by this prompt. The SQL migration is source-controlled only and MUST NOT be applied to Preview or Production D1 without separate explicit authorization.

## 2. Authorized human capabilities

The only tenant data-read scopes are:

- `READ_INVENTORY`
- `READ_TRANSACTIONS`

Store Owner and Store Manager cannot receive any other operational or administrative capability through this licence model. The domain rejects unknown scopes, including dashboard/admin access, profit, purchases, suppliers, customer records, employee information, expenses, settings, backups, export, device administration, screen viewing or remote control.

A per-store grant records the exact one or both read scopes that the Application Owner explicitly assigned. This is an entitlement configuration field, not an expansion of the allowed scope vocabulary. A missing scope row means that scope is denied. A grant with no scope rows cannot admit an installation binding and cannot authorize a read.

Only an authenticated active `PLATFORM_ADMIN` (the existing website role representing the Application Owner) may issue a licence, create a store grant, grant a scope, activate/suspend/revoke a licence, expire it through the system lifecycle, or approve an installation binding. Store Owner and Store Manager are never licence or device administrators.

The read eligibility helper additionally requires an `OWNER` account, an `OWNER` or `MANAGER` membership, exactly one tenant membership, a matching merchant, one explicit store grant, the requested granted scope, an active licence, an active installation binding, and the exact approved device/installation/key-fingerprint match. Every mismatch fails closed.

## 3. Identity separation

| Object | Meaning | It is not |
|---|---|---|
| Formal `licence_id` | Immutable opaque identifier with `BTP-LIC-` prefix and UUIDv4-shaped suffix | Password, bearer token, login credential or activation proof |
| `purchase_reference` | External order/invoice/purchase reference metadata | Proof of payment by itself, a payment credential or an activation secret |
| Activation secret/challenge | Separate high-entropy, short-lived, one-time proof handled by later activation work | Licence ID or reusable password |
| Merchant and store grant | Explicit tenant/store coverage and read-scope entitlement | A global right to every store owned by the merchant |
| `installation_id` | Android-generated installation identity | Person, account or store identity |
| Installation public-key fingerprint | Immutable link to the approved Android Keystore public key | A private key or secret |
| Device credential/JWS | Short-lived cryptographic device authorization | Commercial entitlement or user session |
| Website account/session | Human authentication | Licence ID or device identity |
| Licence `state_version` | Compare-and-swap lifecycle concurrency version | Device credential version or commercial term |

Knowing a Licence ID, purchase reference, merchant ID, store ID, installation ID or public-key fingerprint MUST NOT grant read access. The later activation prompt must use a separate high-entropy one-time activation challenge and proof-of-possession from the installation's key. No private key is sent to or stored by the website.

## 4. Merchant, store and purchase cardinality

The schema uses the existing merchant as the legal tenant boundary and models store coverage through explicit rows in `ocde_licence_store_grants`.

- One licence is associated with one merchant.
- A licence may have one or more explicitly named store grants under that merchant.
- A merchant's other stores do not inherit access; an unlisted store is not covered.
- A store may have historical licences. If runtime resolution finds more than one currently active licence covering the same store, it returns `AMBIGUOUS` and denies the read instead of merging entitlements.
- `purchase_reference` is intentionally not unique. A purchase/order reference may relate to more than one licence record; the database does not assume one purchase equals one store or one licence unit.
- The source and procedure for verifying purchase evidence are not decided by this prompt. Prompt 09 must define the owner-controlled purchase-binding evidence and process.

This representation deliberately avoids a global merchant-wide permission. Each store, scope and installation must be named and validated independently.

## 5. Commercial policies are explicit inputs, not defaults

The earlier draft incorrectly reused the technical 128-device trust-roster ceiling as a licence activation allowance and hard-coded commercial behavior. That draft is superseded by this model.

### Term and activation deadline

Every licence record must explicitly declare:

- `expiry_policy`: `FIXED_EXPIRY` or `NO_EXPIRY`;
- `expires_at_epoch_ms`: required for `FIXED_EXPIRY`, null for `NO_EXPIRY`;
- `activation_deadline_policy`: `FIXED_DEADLINE` or `NO_DEADLINE`;
- `activation_deadline_at_epoch_ms`: required for `FIXED_DEADLINE`, null for `NO_DEADLINE`.

No 30-day, annual, subscription, perpetual or activation-window duration is inferred by the domain. The Application Owner must supply the actual policy and timestamp justified by the purchase terms. An invalid or incomplete policy is rejected and read authorization fails closed.

No grace period is implemented or promised by Prompt 08. Until an owner-approved grace policy exists, authorization denies access at the exact configured expiry/deadline boundary. This is a fail-closed implementation boundary, not a representation that a commercial grace period has been agreed.

### Installation allowance and counting semantics

Each store grant requires an explicit finite `max_installations_per_store` and an explicit `installation_counting_mode`:

- `ACTIVE_BINDINGS`: only currently active bindings consume the commercial allowance; a revoked binding remains in the audit/provenance history but does not consume this licence allowance.
- `LIFETIME_BINDINGS`: active and revoked bindings both consume the allowance; replacing a revoked installation requires unused allowance or a new owner-approved entitlement.

There is no default allowance and no sellable product tier inferred by this schema. A missing allowance or counting mode is invalid.

The existing OCDE trust-snapshot implementation has a separate technical maximum of 128 roster entries per store. In this model, 128 is only the upper bound the current protocol can represent. It is NOT a default allowance, NOT a commercial entitlement, and NOT an automatically granted 128-device licence. A store grant must explicitly select a value from 1 through 128. The count mode is independently explicit. The underlying trust roster may also contain revoked device identities; therefore a freed commercial slot does not promise that the technical trust roster has room for another device.

Increasing the protocol ceiling requires a separate review of signed snapshot size, device-query limits, performance, and revocation evidence. It is not changed by this prompt.

## 6. Licence lifecycle

Persisted states are:

`PENDING`, `ACTIVE`, `SUSPENDED`, `REVOKED`, `EXPIRED`.

Supported transitions in this stage:

| Current state | Action | Next state | Required authority/condition |
|---|---|---|---|
| New | ISSUE | PENDING | Active Application Owner; explicit merchant and term policy |
| PENDING | ACTIVATE | ACTIVE | Application Owner; verified matching purchase evidence; unexpired activation/term policy |
| PENDING | SUSPEND | SUSPENDED | Application Owner; bounded reason code |
| PENDING | REVOKE | REVOKED | Application Owner; bounded reason code |
| PENDING | EXPIRE | EXPIRED | System; configured activation deadline or expiry reached |
| ACTIVE | SUSPEND | SUSPENDED | Application Owner; bounded reason code |
| ACTIVE | REVOKE | REVOKED | Application Owner; bounded reason code |
| ACTIVE | EXPIRE | EXPIRED | System; configured expiry reached |
| SUSPENDED | REVOKE | REVOKED | Application Owner; bounded reason code |
| SUSPENDED | EXPIRE | EXPIRED | System; configured expiry reached |
| REVOKED | Any action | — | Terminal |
| EXPIRED | Any action | — | Terminal in this stage; no renewal/reinstatement semantics are presumed |

An expired or revoked licence cannot authorize new reads. Effective expiry is checked at request authorization time; a scheduled job is not required for access denial. A system expiry transition may persist `EXPIRED` and its audit evidence later.

Renewal, reinstatement, grace, changes to term, and reactivation are deliberately not implemented. Prompt 08 does not choose whether a future renewal reuses an existing Licence ID or issues a new one. That is a separate owner-policy decision and must be resolved before a future prompt implements it.

## 7. Installation binding

An installation binding is separate from the existing device trust record. A binding may be inserted only when:

1. the licence is active and not expired;
2. a store grant explicitly covers the licence, merchant and store;
3. the store grant contains at least one permitted read scope;
4. the device already exists and is approved, not suspended;
5. device merchant/store, Android installation ID and public-key fingerprint exactly match the submitted binding;
6. an active Application Owner is recorded as approver;
7. the selected per-store installation allowance is not exhausted under its explicitly selected counting mode.

The binding's licence, merchant, store, device, installation ID, key fingerprint, approver and approval timestamp are immutable. Revoking a device retires its active licence binding but does not delete the binding or its provenance. The binding retains its own active/revoked state. No old approved device is automatically adopted by a new licence.

The migration does not replace or rewrite the existing LAN replication protocol, Inventory Authority assignment, device enrollment, key rotation or device revocation machinery.

## 8. Idempotency, audit and concurrency

- Every state-changing lifecycle action has an opaque idempotency key and a server-computed SHA-256 request fingerprint.
- `UNIQUE(licence_id, idempotency_key)` prevents the same operation key from being applied twice. An exact retry returns the original receipt; reuse with a different fingerprint is a conflict.
- `state_version` must advance by exactly one for a state transition.
- A state update requires a matching prior/result state pair, expected/result version pair, action and actor in the immutable audit table.
- The audit table rejects UPDATE and DELETE.
- A repeated active licence for the same store is treated as ambiguous by the domain resolver and fails closed; no two licence grants are combined.
- Store grant, scope and installation identity changes are not performed in place. A revised entitlement requires a separate owner-approved record and explicit migration path.
- The database stores only bounded control-plane metadata. It does not store activation secrets, private keys, device payloads, signed POS data or any POS operational records.

The API caller must execute the event insert and state update atomically in one D1 transaction and must compute the fingerprint server-side. Prompt 08 supplies the domain rules and SQL guards; it does not add the lifecycle API route.

## 9. Data dictionary

### `ocde_licences`

Stores the immutable formal Licence ID, purchase reference, merchant association, explicit expiry and activation-deadline policies, lifecycle status/version, timestamps and Application Owner attribution.

### `ocde_licence_store_grants`

Stores one explicit licence-to-store grant, the finite owner-supplied installation allowance, counting semantics, creator and timestamp. It does not imply access to sibling stores.

### `ocde_licence_store_scopes`

Stores the exact read scopes assigned to one explicit store grant. The only valid values are `READ_INVENTORY` and `READ_TRANSACTIONS`.

### `ocde_licence_installations`

Stores the immutable approval binding between one licence/store grant and one already-approved Android device/installation/public-key fingerprint.

### `ocde_licence_audit_events`

Stores the actor, action, prior/result state, concurrency versions, idempotency key, request fingerprint, bounded reason code and timestamp. It does not store secret material or POS data.

## 10. Option B and downstream read behavior

Prompt 08 defines authorization metadata only. The following owner-approved data-plane requirements remain binding on later prompts, but are NOT claimed implemented here:

- Option B: query all authorized installations on demand and combine only permitted results; no operational database is synchronized or persisted by the website/relay.
- Inventory: query all eligible approved installations once per logical request; only the canonical Inventory Authority supplies displayed quantities. Replica responses are consistency/freshness evidence, never summed.
- Transaction history: query only sources with proven ownership and globally safe immutable event identity/provenance. No unsafe cross-installation deduplication.
- Coalesce identical active logical requests or reject conflicts; do not issue duplicated subqueries for the same target/request.
- Use encrypted remote internet transport and keep relay/website operational payloads transient and encrypted. No plaintext or POS operational payload persistence.
- Re-check licence, membership, device trust and revocation before delivering a response. A later transport stage must cancel/discard a response if authorization becomes invalid before delivery.
- Offline POS checkout, local Room database and existing LAN replication remain independent and operational.

## 11. Files and validation scope

Prompt 08 source changes on the feature branch:

- `functions/api/ocde/licence-domain.mjs` — pure policy validation, effective term evaluation, store-grant validation, explicit quota counting, licence state transition rules, idempotency handling, exact tenant/store/scope/device read eligibility and ambiguous-active-licence fail-closed resolution.
- `migrations/0011_ocde_licence_domain.sql` — metadata-only licence, store-grant, scope, installation-binding and audit tables plus foreign keys, constraints, owner-only inserts, immutability, revocation, idempotency and transition guards.
- `tests/ocde-licence-domain.test.mjs` — Node built-in tests for domain policy, SQL migrations, role/scope/store boundaries, quota modes, purchase verification, lifecycle, idempotency, binding, revocation, immutability, audit and data separation.
- `package.json` — adds the licence-domain test file to the existing `test:ocde-auth` / `check:site` validation chain.

No Android source, Room schema, Android permission, backend POS-data endpoint, website operational-data storage, payment integration, Cloudflare configuration/secret, D1 deployment, migration application or production deployment is part of Prompt 08.

## 12. Prompt 08 acceptance gate

A PASS requires all of the following to be verified against the actual branch head:

1. Domain code rejects unknown scopes and requires explicit term, activation deadline, store coverage, installation allowance and quota-counting policy.
2. The 128 trust-snapshot limit is not used as a default or commercial allowance.
3. Store Owner/Manager access is confined to the two exact read scopes and one tenant membership; Application Owner is the only licence/device administrator.
4. Cross-merchant/store mismatches, unscoped grants, expired/suspended/revoked entitlements, unapproved devices, key mismatches and ambiguous active licences fail closed.
5. SQL migration applies in an in-memory test database after migrations 0001–0010; append-only audit, immutable identity/binding, transactional state version and quota semantics are tested.
6. No POS operational table, payload, database upload, persistence or synchronization is introduced.
7. The new test suite is part of the existing website validation command; all existing website tests, security checks, build, validator and text-contrast checks pass on the PR head.
8. The actual GitHub Actions results for the exact branch/PR head are retrieved and inspected.

**Not a PASS:** source edits alone, a passing subset of local tests, a historical Prompt 07 run, or a green check on a different commit.

This prompt does not authorize merge, D1 migration application, Cloudflare configuration change, infrastructure provisioning, production deployment, or the start of Prompt 09.