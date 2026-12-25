# One-time seven-day Trial — owner-only acceptance checkpoint

**Status at preparation:** a prior owner approval for one seven-day Trial request is recorded in [Issue #134 comment #8056274281](https://github.com/berkah-pos/Berkahtigaputeri/issues/134#issuecomment-8056274281). The approval was for the already-entered account/device only. This document does not submit the request or consume that approval.

## 1. Current evidence and limits

- The last explicit execution-state note says the request had **not** been submitted as of the Prompt 18 merge reconciliation [Issue #134 comment #8066179881](https://github.com/berkah-pos/Berkahtigaputeri/issues/134#issuecomment-8066179881).
- No later owner screenshot, API status receipt, or authorized D1 evidence in the currently accessible Issue #134 record proves whether the device subsequently submitted the request. Do not infer that it is still unused.
- The last recorded owner screenshot showed Worker Version 76 at 100% traffic at its capture time. It is historical evidence only. Later GitHub/Cloudflare Workers Build results are build records, not proof of current active Worker Version, source mapping, or traffic percentage.
- Read-only `GET /api/config` and `GET /api/health` could not be retrieved by this agent environment. No live Production configuration is claimed.
- The Android licensing client source [`LicenseActivationApi.kt`](https://github.com/berkah-pos/btp/blob/main/app/src/main/java/id/berkahtigaputeri/basicpos/data/licensing/LicenseActivationApi.kt) pins the base URL to `https://berkahtigaputeri.co.id`. QA Preview licensing actions therefore reach the Production licensing API even when local POS demo data is synthetic.
- Current Worker source on Website main includes Prompt 16 snapshot logic: trial request records accepted `trial_days_snapshot` and `verification_expiry_minutes_snapshot`; confirmation validates and uses those stored values. This is source evidence, not proof that the corresponding code is active on the current Production Worker.

## 2. Mandatory preflight — owner controlled

Do not submit or resend until the owner has confirmed all of the following using the approved owner interfaces:

1. **Approval and single-use state:** confirm that the original Issue #134 approval still applies and the previously entered account/device is the intended one. Use the existing app's read-only status/check function or an authorized owner view to determine whether a pending verification already exists or a trial has already been consumed. Do not share email, HWID, token, or license data in chat or Issue #134.
2. **Active Worker identity:** in the Cloudflare dashboard, verify the actual active licensing Worker Version and its traffic percentage at execution time, then verify its source/build mapping includes the accepted trial-snapshot implementation. Do not infer this from a successful Workers Build or from the historical Version 76 screenshot.
3. **Live policy:** through the owner-authenticated Admin Console/read-only configuration view, verify `trial_enabled=true` and `trial_days=7` in the Production configuration. If not readable, malformed, disabled, or not seven days, stop. Do not edit the policy as part of this checkpoint.
4. **Health and provider readiness:** confirm the active Worker reports database and configuration health, and the owner inbox/provider is ready for one expected verification email. Do not send a test email.
5. **Device/API path:** understand that the previously approved QA device still calls the Production licensing API. This is a Production data operation even though local POS/demo data is synthetic.

If any item is unknown, stale, or fails, do not submit. Do not create another account/device, use another email, clear app data, switch HWID, press resend, or ask an agent to retry.

## 3. Single request — owner only

Only after the preflight is complete, the owner may use the already-approved device and previously entered account to tap **Mulai Trial 7 Hari** exactly once.

Expected result is `PENDING_VERIFICATION` / HTTP 202. The Worker validates the live trial enablement, HWID eligibility and rate limit, then writes a pending verification record with the accepted trial-day and verification-expiry snapshots and queues an encrypted verification email. The email may be sent asynchronously.

This request does **not** issue the Trial license and does **not** yet consume the one-time HWID trial entitlement. It is nevertheless a Production write and can send a real customer-facing verification email.

Stop immediately after the first response:
- `PENDING_VERIFICATION`: stop; do not tap again and do not resend.
- `TRIAL_DISABLED`, `TRIAL_ALREADY_USED`, `RATE_LIMITED`, `UNKNOWN_ERROR`, timeout, or any ambiguous response: stop. Reconcile status read-only before any further action. Never repeat the request just because the client did not show a definitive result.

Return only a screenshot or text with email and HWID fully masked and the visible status/result. Do not send the verification URL, token, code, signed license or recovery material.

## 4. Confirmation — separate owner decision

Opening the verification URL with GET is read-only; it must not consume the token or start the Trial. The page's explicit confirmation button submits the token and creates the signed Trial license.

Before the owner chooses to confirm:
1. Verify through an authorized owner read-only view that the pending verification record's `trial_days_snapshot` is exactly `7` and that the pending record matches the intended existing account/device.
2. If the snapshot is absent/invalid, the record is not pending, the token is expired/consumed, or status is ambiguous, stop. Do not resend or submit a new Trial request.
3. Only the owner may explicitly choose to confirm the original verification. Confirmation consumes the one-time Trial entitlement for that HWID and can queue a real signed-license email.
4. Afterward, owner verifies the resulting status and license delivery through approved interfaces, then records only sanitized state/timestamp evidence.

## 5. Issue #134 evidence format

Append each owner-evidenced transition separately:
- approval reference and statement that this is the one original account/device;
- time in UTC and WIB;
- active Worker Version, source mapping and traffic screenshot reference, with unrelated account identifiers masked;
- policy preflight result (`trial_enabled`, `trial_days`) without credentials;
- first request result/status and timestamp;
- confirmation decision/result, if separately approved by the owner;
- final status and sanitized email-delivery outcome.

Never record email address, HWID, verification token/code/URL, signed license payload, session cookie, password, TOTP, recovery codes, secret values or customer PII.

## 6. Actions explicitly outside this checkpoint

No new Trial request, resend, email confirmation, license issuance, payment, key/secret operation, Worker upload/deployment/promotion/rollback/traffic change, D1 query/write/migration, backup/restore, APK/signing/publication or device test is authorized by this document. This runbook does not override the separate Prompt 12 Admin acceptance, Prompt 19 TEST D1 gate, or Production release gates.
