# BERKAH POS licensing API v1 — Child 3

Base origin: \`https://berkahtigaputeri.co.id\`. Production routes are not deployed until Cloudflare D1, Worker secrets and route bindings are provisioned.

| Method | Path | Child 3 behavior |
|---|---|---|
| POST | /api/order | Validate commercial order and server-derived fixed price; create PENDING order only |
| POST | /api/license/trial-request | Create PENDING_VERIFICATION only; no entitlement yet |
| GET | /api/license/verify | Read-only confirmation page; opening link does not start trial |
| POST | /api/license/verify | Explicit code/token confirmation; one trial claim and signed licence |
| GET | /api/license/check | Read-only status; never returns licence content |
| POST | /api/license/resend | Non-enumerating acknowledgement |
| GET | /api/version | Production-only manifest |
| GET | /version.json | Same Worker handler and byte-identical manifest |

The other seven route pairs from the locked 15-route inventory are reserved for Child 4 (Midtrans webhook and receipt-authorized order status) and Child 6 (owner admin). They return 404 until those children. There is no public \`/api/license/generate\` route.

Trial verification uses a 32-byte random link token and 8-digit code; only SHA-256(token) and HMAC-SHA-256(code) are stored. The code HMAC pepper and AES-256-GCM outbox key are separate 32-byte Worker Secrets. Outbox delivery-only content is encrypted with a unique 12-byte nonce and idempotency key as AAD. No email provider is configured in Child 3, so delivery remains pending and API responses never disclose tokens/codes.

The Worker stores only commercial/licensing metadata. It does not store POS operational data. Licence status uses exclusive \`exp\`; \`activeThrough = exp - 1 UTC day\`. The three-day post-expiry state is informational and never unlocks writes.


## Status, input, and abuse controls

- Trial request accepts exactly email and HWID and allows at most three accepted sends in any rolling 60-minute period for the normalized pair. Further requests return 429 RATE_LIMITED.
- Resend accepts exactly email and HWID, is limited to three requests per rolling 60-minute period, and returns the same 202 ACCEPTED acknowledgement for a match, no match, or a throttled request.
- Verification-link POST requires the exact website Origin, Sec-Fetch-Site: same-origin, and a token-bound CSRF nonce. URL-encoded form bodies are limited to 8 KiB and exactly two fields. Android code confirmation retains the Child 2 email, HWID, code JSON contract.
- Check returns PENDING_VERIFICATION and TRIAL_ALREADY_USED when applicable. For Android compatibility, the post-expiry grace state is represented as status EXPIRED, renewalState EXPIRED_GRACE, writesLocked true.
- Each confirmation atomically consumes the pending request and writes one HWID claim, trial licence, welcome outbox event, and linked reminder. A unique consumption ID, unique HWID claim, and partial unique trial-per-customer index guard replay.
