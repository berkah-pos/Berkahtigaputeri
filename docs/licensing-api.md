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
