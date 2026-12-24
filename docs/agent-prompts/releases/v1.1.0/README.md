# BERKAH POS Continuation Prompt Pack v1.1.0

- Release date: 24 December 2026
- Type: prompt/documentation release, not an Android application release
- Status: **current**
- Prompt count: 12 (Prompt 00–11)

## Owner-approved distribution decision

BERKAH POS will not be published on Google Play. Google Play Console account/payment, Play listings, Play Billing and Play submission are outside the selected business plan. Commercial promotion and customer contact will use company-approved online social-commerce channels in Indonesia. The actual customer APK must be signed and served from a company-controlled HTTPS download location; social media is not the canonical binary host.

This does not waive Android package/signing/update integrity or Android Developer Verification. Google Play Console is distinct from Android Developer Console. Prompt 11 is research-only and must refresh official Android policy sources; it does not authorize account creation, payment, identity submission, package registration, or a workaround.

## Prompt map

| Prompt | Workstream |
|---|---|
| 00 | Startup, non-Play distribution policy, guardrails |
| 01 | Product readiness and cross-chat evidence reconciliation |
| 02 | End-to-end application, licensing, direct-sales dependency map |
| 03 | Worker API, D1 contract and regression quality |
| 04 | Android local-first quality and direct-APK release integrity |
| 05 | Admin Console and observability |
| 06 | Dependency, CI and non-Play supply-chain hardening |
| 07 | Child 07 acceptance matrix reconciliation |
| 08 | Permanent Application ID and direct-APK preflight |
| 09 | Indonesian product documentation and direct-sales readiness |
| 10 | Indonesia social-commerce sales and direct APK delivery blueprint |
| 11 | Android Developer Verification policy for direct distribution in Indonesia |

## Technical invariants

- Application ID remains `id.co.berkahtigaputeri.btp`; Kotlin namespace remains `id.berkahtigaputeri.basicpos`.
- Preserve existing owner-controlled APK signer; do not access, expose, generate, rotate or replace signing material.
- Use a reviewed monotonic internal `versionCode` ledger; never derive it from Play Console history or CI run numbers.
- Deliver a signed APK, not an AAB, to customers.
- Keep POS products, stock, transactions, cashier activity and reports local-only.
- Do not change the approved free Basic POS / separately paid license or SaaS commercial model without owner evidence.

## Preserved no-repeat statuses

The four owner-confirmed Production archive/TEST restore, Time Travel/RPO/RTO, Ed25519 V2, and deployed staging E2E gates remain `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY`. No repeated execution is authorized.

## Source

- [Combined source: all twelve prompts](COMBINED.md)
- Original ZIP and separate prompt files are archived in ChatGPT Library at `/BERKAH POS/Prompt Releases/BERKAH-POS-CONTINUATION-PROMPTS-v1.1.0.zip`.

## Integrity

- ZIP SHA-256: `66756672ff8b6df9945044d107d66e4147c912a7af433525d13a7ce31a6dba88`
- ZIP-internal file hashes are preserved in `SHA256SUMS.txt`.
- Original combined companion SHA-256: `e981b46027af0051d24d06899c23b8beea93aae83a49fb746b96eaffc9cd08f0`
