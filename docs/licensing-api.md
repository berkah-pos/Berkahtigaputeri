# BERKAH POS Worker API — current source contract

**Review date:** 26 December 2026  
**Canonical source repository:** `berkah-pos/Berkahtigaputeri`, branch `main`  
**Current `main` SHA:** `9cb98c11898e1945dbfbaa5cbfdbb81c9e18530a` (includes the post-merge documentation-only dependency-map update). Recovery runtime source entered `main` in merge commit `1e01f9bcc44686f00f0a017606828a6feb8d310c`.  
**Implementation source:** `worker/src/index.ts`, `worker/src/payments.ts`, `worker/src/midtrans-events.ts`, `worker/src/config.ts`, and `worker/src/admin.ts`.

This document describes the **merged source route contract**, not a claim that every endpoint is currently configured or available in Production. Live availability depends on the deployed Worker version, D1 binding/schema, route binding, and protected secrets/configuration. No live configuration or endpoint was read or changed for this documentation refresh.

**Owner Recovery V1 merge evidence:** PR [#241](https://github.com/berkah-pos/Berkahtigaputeri/pull/241) was merged at source/runtime commit `1e01f9bcc44686f00f0a017606828a6feb8d310c`. The current Website/Worker `main` tip is `9cb98c11898e1945dbfbaa5cbfdbb81c9e18530a`, which adds only the post-merge dependency-map documentation section. Website CI [run 51900943926](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51900943926), Cloudflare Pages check [160464169535](https://github.com/berkah-pos/Berkahtigaputeri/runs/160464169535), and Cloudflare Workers Builds check [160464039841](https://github.com/berkah-pos/Berkahtigaputeri/runs/160464039841) succeeded for that merge commit. The Workers Builds check references production build ID `ec19b164-65d4-4d09-a4fa-55fd76bc9668`; active Worker Version ID/source mapping and live traffic allocation are not independently verified here. Migrations 0006 and 0007 remain staged, so a green source/build check is not evidence that the Recovery V1 D1 schema or live recovery flow is active.

Canonical website origin for CORS and same-origin browser flows: `https://berkahtigaputeri.co.id`.

## 1. Current source route manifest

The authoritative source list is `WORKER_ROUTE_MANIFEST` in `worker/src/index.ts`. The Worker source currently declares the following 36 unique route entries. `GET /version.json` is an alias of `GET /api/version` and is not a manifest entry:

| Method | Path | Source-backed purpose |
|---|---|---|
| GET | `/api/config` | Public licence configuration, source indicator, and trusted server time. Default fallback values are estimates, not proof of active Production values. |
| GET | `/api/health` | Worker/D1/configuration health response; does not prove every provider or email flow is ready. |
| POST | `/api/order` | Paid order creation. Accepts email, HWID, and `MONTHLY`/`ANNUAL` term plus an idempotency header; rejects browser-supplied amount/price. Server loads config, calculates price/term snapshots, and creates the Midtrans Snap checkout flow. |
| POST | `/api/midtrans-webhook` | Receives payment-provider notification; verifies signature and normalized fields, persists a secret-free event durably, and acknowledges only after persistence. Processing is asynchronous/retryable. |
| POST | `/api/order/status` | Receipt-authorized order status. Requires `order_id` in JSON and `X-Receipt-Token` header; token is time-limited. May expose a licence token only when payment and active licence conditions are satisfied. |
| POST | `/api/license/trial-request` | Creates or refreshes a pending trial verification request; it does not issue or activate entitlement. |
| GET | `/api/license/verify` | Read-only verification landing page. Opening a link by itself does not activate a trial. |
| POST | `/api/license/verify/confirm` | Explicit token confirmation, one-time HWID trial claim, and signed trial licence issuance when checks pass. |
| POST | `/api/license/verification/resend` | Non-enumerating, rate-limited resend acknowledgement for an eligible pending verification. |
| POST | `/api/license/check` | Read-only licence/entitlement status for email and HWID; does not generate a licence. |
| POST | `/api/license/resend` | Non-enumerating acknowledgement for licence resend requests. |
| POST | `/api/license/clock-recovery/redeem` | One-time recovery-token redemption for trusted clock recovery. |
| GET | `/api/version` | Production update manifest only when the five required Production metadata fields validate. |
| GET | `/version.json` | Alias to the same manifest handler; Android and website require byte-identical response bodies. |
| POST | `/api/admin/enroll/start` | Owner-admin enrolment start; protected by admin flow and enrollment policy. |
| POST | `/api/admin/enroll/confirm` | Owner-admin enrolment confirmation. |
| POST | `/api/admin/login` | Admin authentication. |
| POST | `/api/admin/recovery/request` | Non-enumerating owner recovery request. Sends a short-lived one-time link only to the Worker-configured owner email; 3 requests/IP/hour, one send per owner-email hash/15 minutes. Merged in source; live handler requires migration 0007 and the corresponding active Worker runtime. |
| POST | `/api/admin/recovery/start` | Consumes the email link once and starts a 15-minute claim that creates an encrypted pending TOTP secret for the owner's new authenticator. |
| POST | `/api/admin/recovery/confirm` | Confirms new strong password + new TOTP, rotates authenticator/recovery codes, revokes existing Admin sessions, and writes audit/owner alert. Five failed TOTP attempts revoke the claim. |
| POST | `/api/admin/logout` | Admin session termination. |
| GET | `/api/admin/licenses` | Authorized admin licence listing. |
| POST | `/api/admin/resend` | Authorized admin resend action. |
| POST | `/api/admin/hwid-reset` | Authorized admin HWID reset action, subject to cooldown/audit policy. |
| POST | `/api/admin/clock-recovery` | Authorized admin clock-recovery operation. |
| GET | `/api/admin/audit` | Authorized admin audit view. |
| GET | `/api/admin/monitoring` | Authorized admin monitoring view. |
| GET | `/api/admin/config` | Authorized admin view of licence configuration. |
| PUT | `/api/admin/config` | Authorized admin configuration update with validation/audit controls. |
| GET | `/api/admin/policies` | Read-only current licensing-policy revision, active snapshot and compatibility configuration. Requires an Admin session. Fails closed when the staged policy schema is unavailable or the active snapshot/configuration is inconsistent. |
| GET | `/api/admin/policies/history` | Read-only, bounded immutable revision and lifecycle-event history. Requires an Admin session; revision snapshots and SHA-256 checksums are validated before being returned. |
| POST | `/api/admin/policies/validate` | Validates and normalizes typed/range-limited licensing policy changes. Requires Admin session and CSRF. Does not persist a revision or change configuration. |
| POST | `/api/admin/policies/preview` | Computes the proposed policy snapshot and deterministic diff against the current revision. Requires Admin session and CSRF; returns `side_effects=false`; does not write policy/configuration/audit rows. Fails closed on schema/config drift. |
| POST | `/api/admin/policies/apply` | Applies a new immutable policy revision using expected-revision compare-and-swap and an idempotency key. Requires Admin session/CSRF, reason and the required password/TOTP step-up for sensitive price/trial fields. Atomically writes the revision/event, compatibility `licence_config`, active pointer and audit. Rollback creates a new revision; history is not erased. |
| POST | `/api/admin/policies/schedule` | Creates or reschedules an immutable future policy revision. Requires Admin session/CSRF, expected revision, canonical UTC effective time, idempotency key and reason; sensitive fields require password/TOTP step-up. The active revision/config remain unchanged until the Worker UTC scheduled handler activates it. |
| POST | `/api/admin/policies/schedule/cancel` | Cancels a pending scheduled revision by appending a `SUPERSEDED` lifecycle event with cancellation payload and audit record. Requires Admin session/CSRF and expected active revision; does not change the currently active configuration. |
| GET | `/api/admin/policies/feature-flags` | Read-only, code-owned Worker feature-flag registry. Requires an Admin session. Registry is currently empty; unknown flags fail closed. This does not expose a remote switch for Android POS features. |

The source also recognizes `OPTIONS` for permitted same-origin CORS preflight; it is not an application business route. Unknown route/method combinations fail closed. The current `worker/tests/index.test.mjs` regression test asserts exactly 36 unique manifest entries and verifies all eight policy endpoints; it explicitly excludes the `/version.json` alias.

## 1.1 Versioned policy schema and source/remote boundary

The eight policy routes above are present in the Worker source and are covered by policy API/schema regression tests. They require the Admin session; state-changing POST routes also require CSRF. Sensitive price/trial changes require the existing password/TOTP step-up.

The active D1 migration chain remains `0001`–`0005` with 12 application tables. The immutable policy-history migration `worker/staged-migrations/0006_immutable_policy_revisions.sql` adds three policy tables as a 15-table target and remains staged. Recovery V1 adds a second staged migration `0007_admin_account_recovery.sql` (one additional table) which must follow 0006; neither is part of the active 12-table migration chain. Recovery routes are merged into Worker `main`, but source presence and the successful Workers Builds check do not prove remote migration state or active Worker version/traffic mapping. Remote TEST/Production application of migrations 0006→0007, live owner email delivery, and recovery acceptance are not verified. Policy lifecycle tests use in-memory SQLite; they do not prove that migration 0006 is installed in remote TEST or Production. Until the separately approved schema release is performed, policy handlers return a fail-closed schema-unavailable response rather than silently falling back to mutable legacy configuration.

The current code-owned feature-flag registry is intentionally empty; `trial_enabled` is a versioned licensing policy and must not be confused with a generic feature flag. Android POS behavior remains local and cannot be remotely toggled by this registry.

## 2. Paid order and payment sequence

1. Customer opens the official website `/harga/` and `/beli/`. The price page reads `GET /api/config`; fallback values must remain visibly labelled as estimates.
2. The purchase form collects the customer's email, HWID V2, selected term, and explicit acceptance of Terms/Privacy. It does not submit an amount.
3. Browser submits `POST /api/order` with exact fields `email`, `hwid`, `term` and an `Idempotency-Key`. The server rejects amount/price fields, validates the term, loads valid licence configuration, and snapshots the server-derived price and duration into the order.
4. The server creates a Midtrans Snap checkout transaction from the price snapshot. A redirect URL is only a route to the provider checkout; returning from the provider is not proof of payment.
5. Midtrans posts a notification to `POST /api/midtrans-webhook`. The Worker verifies signature, merchant identity, currency, amount, transaction identity, and allowed status fields. It persists a normalized webhook event before acknowledging receipt.
6. Durable event processing performs provider status verification and reconciles the event with the stored order snapshot. Duplicate events are idempotently handled. Inconsistent events can enter `NEEDS_MANUAL_REVIEW`; a redirect or screenshot is never authoritative evidence.
7. Only an authoritative, verified paid state can lead to paid licence issuance and an email outbox event. Email delivery is a separate state from payment settlement and licence existence.
8. Customer can check order status via `POST /api/order/status`, using order ID and receipt token. The website keeps this token in the browser session for a limited period; it must not be posted to social channels or shared with third parties.
9. The status payload includes payment state, checkout state, provider status, email delivery status, term/price snapshot, and (only when the server allows) a signed licence token. The website can offer copy/download of `.btplic` only when the paid order and active licence conditions are satisfied.

**Important:** order status/receipt access is not automatically a tax invoice or proof that an email reached the customer's inbox. Tax invoice/receipt issuance, accounting, and archive procedures require a separate owner/finance decision and review.

## 3. Trial and licensing sequence

- `POST /api/license/trial-request` accepts the email and HWID and creates a pending verification state. It does not activate trial entitlement.
- Trial verification uses a time-limited token/code flow. `GET /api/license/verify` displays the confirmation page but is read-only. `POST /api/license/verify/confirm` explicitly consumes the token, checks eligibility/one-time HWID claim, and issues a signed `TRIAL` licence with `COMPLETE` module entitlement.
- Trial duration follows validated service configuration. The current owner-approved customer terms describe a seven-day evaluation period. Do not describe it as a permanently free product or an unrestricted free tier.
- `POST /api/license/check` is read-only. `POST /api/license/resend` and `POST /api/license/verification/resend` return non-enumerating acknowledgement and apply rate controls.
- Android verifies imported licence signature, HWID, dates, payload and key version locally before storing entitlement. POS operational data remains on the Android device; this Worker stores commercial/licensing metadata, not catalogue, stock, sales transactions, cashier activity, POS reports, or backup files.
- `POST /api/license/clock-recovery/redeem` is a separate one-time recovery flow; it is not a general POS sync endpoint.

## 4. Email delivery and customer support

The Worker uses an encrypted outbox for transactional events such as trial verification, trial welcome, paid licence, licence resend, payment receipt, and reminders. Dispatch requires the configured email-provider settings. Source code and test success do not prove that a Production provider is configured or that a customer received a message. The website/status flow must distinguish queued/pending/failed/sent delivery from paid status.

Customer-facing refund requests are handled through the official support/Terms process. The source tracks refund/chargeback provider states and manual review; it does not expose a general public endpoint that guarantees immediate customer-initiated refund payment. Do not advertise automatic refunds or immediate revocation of an already imported offline licence.

## 5. Public release metadata

`GET /api/version` and `GET /version.json` return the same five-field manifest only if all required Production values validate:

- `versionCode`
- `versionName`
- `apkUrl`
- `sha256`
- `releaseNotes`

The APK URL must be HTTPS under `berkahtigaputeri.co.id`, the SHA-256 must be 64 lowercase hexadecimal characters, and QA/debug versions are rejected. Android additionally validates byte identity of both endpoints, checksum, Application ID, version, and signing-certificate continuity before opening Android's installer.

The internal Android release ledger currently does not confirm first customer distribution, an approved next versionCode, a customer APK checksum, or canonical customer APK URL. A source route existing is not proof that these five values are configured in Production or that a customer APK is downloadable.

## 6. Security and operating boundaries

- Browser-facing CORS origin is limited to the canonical website origin. Order payloads are exact-field validated and capped; the browser cannot select the amount.
- Order creation requires a 16–128 character idempotency key. Reuse with a different payload is rejected.
- Receipt tokens are sent in `X-Receipt-Token`, not as URL query values. Tokens are hashed before persistence and have a limited validity window.
- Midtrans signatures are verified; webhook events are normalized and durably persisted before acknowledgement. Provider status and order snapshot are reconciled before a paid entitlement is accepted.
- Email outbox payloads containing delivery-only secrets are encrypted. Provider delivery status remains independently observable.
- The Worker is not a cloud POS backend. Do not add sync/upload of POS catalogue, stock, sales, cashier activity, reports, analytics, or backups as part of social-commerce or licensing.
- Admin routes are protected owner operations; they must not be described as customer-facing public routes.
- Do not publish Worker secrets, private keys, signing material, payment credentials, receipt tokens, verification tokens, or customer data.
- Source/CI documentation work does not authorize Production D1 changes, Worker deploy/promotion, secret/key changes, live checkout, live email, staging, or traffic changes.

## 7. Historical Child 3 API snapshot

This file previously contained a Child 3-only route table and a statement that order status, webhook, and Admin routes were reserved/returned 404. That statement is **historical and superseded** by the current source route manifest in Section 1. It is retained here as a correction note so future agents do not treat the early Child 3 implementation boundary as the current Worker contract.

