# BERKAH POS — 00 Baseline Audit (Current Repositories)

**Audit date:** 23 December 2026  
**Decision:** **NO-GO / BLOCKED for Production release and end-to-end acceptance**  
**Scope:** Android application and Website/Worker/D1 repositories. This is a source/CI baseline, not a live Production certification.

## 1. Repository identity and baseline

| Repository | Purpose | Default branch | Current main SHA | State |
|---|---|---|---|---|
| berkah-pos/btp | Android POS application and release workflow | main | 490e017b91de4236fe3ea8466a1f60a98e8b8b56 | Active |
| berkah-pos/Berkahtigaputeri | Website, Cloudflare Worker, D1 schema and workflows | main | e106e199f840dd41ed998d86559c125640f183ea | Active |
| berkah-pos/mitra-btp | Archived repository | main | Not a target | Archived; excluded |

The repository refs were checked directly on 23 December 2026. The old prompt-pack snapshot values (btp 1d003cc7d7cb46b70f765e6419469702f0fe738f; website ecdc55d3c2518facca717e5d54ebba4df049f277) are historical and must not be treated as current.

Website implementation snapshot 0138d50f21a379738efbb9de2ca7c2223f56cd35 is the current Worker/website code baseline used for the latest source-level map. The current website main e106e199f840dd41ed998d86559c125640f183ea is two commits ahead; comparison shows only README and dependency-map documentation changes, with no application source-code changes. Android main 490e017b91de4236fe3ea8466a1f60a98e8b8b56 is one commit ahead of the previous prompt-pack SHA; the delta includes Android CI/release workflow and release documentation.

## 2. Current automated evidence

| Area | Latest verified evidence | What it proves | What it does not prove |
|---|---|---|---|
| Android quality | [Android CI #1177](https://github.com/berkah-pos/btp/actions/runs/51191293419) — success | Unit/lint/release-bundle, strict dependency verification, unsigned AAB validation and evidence upload passed. | Signed AAB/APK, Play publication, five physical phones or Production operation. |
| Website and Worker | [Website CI #439](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51202798297) — success | Locked dependency install, npm audit, Astro build, site validation; 29 acceptance tests and 124 Worker tests passed. | Deployed staging, Production endpoints/data, provider delivery, restore or device acceptance. |
| Admin console | Included in Website CI acceptance/Worker test suites | /admin/, privacy/noindex, existing Worker API contracts, CSRF, secure cookie, logout revocation, TOTP re-auth, masking and monitoring contracts are covered by source tests. | Owner enrolment/TOTP in Production, live admin session or real alert delivery. |
| TEST readiness | [Child 04 TEST #12](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/50815933678) — success, limited scope | Read-only pinned TEST D1 preflight and local Worker health/config smoke checks. | Deployed staging or payment/email/write-path acceptance. |
| TEST backup | [TEST backup #6](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/50935668690) — success, limited scope | TEST export/encryption validation. | Restore drill, Production backup or RPO/RTO proof. |
| Production backup | [Production backup #4](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51199610950) — failure | Owner configuration preflight ran and reported missing Environment names. | No Production D1 export, encryption, R2 upload or read-back; subsequent steps were skipped. |

## 3. Structural source baseline

- Worker routing contract: exactly 25 method/path entries; GET /version.json is an alias of GET /api/version, not a 26th route.
- D1 application boundary: exactly 12 licensing application tables — admin_auth, admin_sessions, audit_log, clock_recovery_tokens, customers, email_outbox, licence_config, licenses, orders, reminders_log, verification_tokens, and webhook_events.
- Required Worker migration history is 0001_initial.sql through 0005_child04_payload_hash_refund_timestamp.sql.
- Production D1, TEST D1 and QRIS D1 are distinct pinned database identifiers. The available readiness and restore helpers are scoped to TEST for writes.
- Admin console source exists at src/pages/admin.astro and src/scripts/admin-console.js; matching website and Worker contract tests exist.
- Android signing remains a manual Environment-gated path; push CI produces an unsigned validation candidate, not a signed release.

## 4. Operational gaps that remain open

1. Production backup run #4 failed before export because eight GitHub Environment names were absent: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, D1_DATABASE_NAME, D1_DATABASE_ID, R2_BACKUP_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and AGE_BACKUP_RECIPIENT. No values are recorded here.
2. No Production-source backup archive/read-back and no separately approved TEST restore from that archive are evidenced.
3. No deployed staging Worker/D1 + Midtrans Sandbox + email sandbox end-to-end execution is evidenced.
4. No D1–D5 physical-device records for five distinct Android 10–14 phones are present.
5. Owner Production TOTP enrollment, authenticated alert delivery and Midtrans Production readiness are unverified.
6. Production endpoints, deployed Worker source identity and Production D1 runtime state have not been independently certified in this baseline.
7. Ed25519 V1 source fingerprint parity is testable; V2 remains owner-controlled and must not be activated without its real owner-provisioned key pair and fingerprint proof.

## 5. Prompt sequence disposition

| Phase | Target | Baseline result |
|---|---|---|
| 00 — audit baseline | Both active repositories | This document records current refs and evidence. |
| 01 — Production D1 backup | Website/Worker | Fail-closed code path exists; latest Production run fails owner configuration preflight. |
| 02 — Production readiness/key gates | Website/Worker | Source preflight exists; owner/runtime evidence remains blocked. |
| 03 — Admin console | Website/Worker | UI and source tests exist; source/CI verified, owner runtime remains blocked. |
| 04 — Android signed release/version gate | Android + website | CI quality passed; signed job not run because private signing key is the sole excluded item. |
| 05 — Child 07 acceptance | Both active repositories | 34 scenarios tracked; 24 code PASS, 9 PARTIAL, 1 NOT_RUN; all 34 acceptance outcomes BLOCKED. |
| 06 — end-to-end dependency map | Both active repositories | Source map exists; sequence refreshes stale current-main and CI references. |

## 6. Release decision

**NO-GO / BLOCKED.** Automated CI is green for current code, but that evidence is insufficient for Production or full end-to-end acceptance. Do not infer Production backup/restore, provider transactions, owner admin readiness, five-device acceptance, signed release, or GO LIVE from source tests and CI alone.

## Evidence links

- [Android current main](https://github.com/berkah-pos/btp/commit/490e017b91de4236fe3ea8466a1f60a98e8b8b56)
- [Website current main](https://github.com/berkah-pos/Berkahtigaputeri/commit/e106e199f840dd41ed998d86559c125640f183ea)
- [Production readiness preflight](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/worker/scripts/production-readiness-preflight.mjs)
- [Admin console page](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/src/pages/admin.astro)
- [Admin console tests](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/scripts/tests/admin-console.test.mjs)
- [End-to-end dependency map](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/docs/CHILD-07-END-TO-END-DEPENDENCY-MAP.md)
