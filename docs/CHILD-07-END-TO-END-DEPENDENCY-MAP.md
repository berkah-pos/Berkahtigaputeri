# Peta Dependensi End-to-End BERKAH POS

**Refresh current-main:** 26 Desember 2026 — Prompt 01, 02 and 07 reconciliation.  
**Website/Worker current main:** `berkah-pos/Berkahtigaputeri@dcb3ae15a25addd87da56d6a0cb72f5748a64d7d`.  
**Android current main:** `berkah-pos/btp@d2a84b4dbf2f7a03c7ba5f3004c500add8844318`.  
**Route inventory:** 33 unique `WORKER_ROUTE_MANIFEST` entries; `GET /version.json` is an alias for `GET /api/version`, not a 34th route.  
**D1 active schema:** 12 application tables after migrations `0001`–`0005`; staged migration `0006` adds three policy-history tables (15-table target) but is not active and has not been applied to remote TEST/Production.  
**Decision:** source dependency map refreshed; direct APK/customer distribution and external Production acceptance remain separate evidence gates. This is not a release authorization.

> **Versioning note:** Sections 1–12 retain their historical snapshots. Section 13 is the 24 December current-main snapshot and is now historical; Section 14 is the current 26 December reconciliation. Older source SHAs and time-bound operational observations are not current-main evidence. Issue #134 and the current direct-APK version ledger remain authoritative for readiness decisions.

## 1. Ringkasan arsitektur dan status

| Area | Sumber kebenaran | Batas |
|---|---|---|
| Website / checkout | Astro src/pages dan src/scripts | Menampilkan harga, meminta trial/order, mengarahkan ke Snap, memeriksa status order. |
| Commercial/licensing API | Cloudflare Worker worker/src | Customer, order, license issuance, email verification, payment webhook, admin, reminder, outbox, clock recovery. |
| Database komersial | D1 binding DB | 12 tabel final commercial/licensing/admin/ops. |
| POS Android | Room BerkahPosDatabase + PosRepository | Produk, stok, transaksi, pembelian, biaya, retur, QRIS statement dan rekonsiliasi lokal. |
| License Android | Preferences DataStore + Android Keystore | Signed .btplic, archive, trusted clock terenkripsi; bukan Room dan bukan D1. |
| Pembayaran online | Midtrans Snap + webhook + GET Status | Browser redirect bukan bukti PAID; Worker memverifikasi signature dan status provider. |
| Operasional | Worker scheduled handler + GitHub Actions | Cron untuk retry/outbox/reminder; D1 recovery no-R2 terdiri dari read-only Time Travel bookmark checks serta local encrypted archive dan TEST-only restore yang dikelola owner; terpisah dari backup POS Android. |

Status CI and evidence pada current-main 26 Desember 2026:
- Website/Worker exact-main [Website CI run 51844407016](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51844407016) **SUCCESS**. Exact-commit [Cloudflare Pages check 160282566595](https://github.com/berkah-pos/Berkahtigaputeri/runs/160282566595) and [Workers Build check 160282435770](https://github.com/berkah-pos/Berkahtigaputeri/runs/160282435770) are also **SUCCESS**. Workers Build is not proof of active-version promotion or traffic.
- Android exact-main [CI run 51701682544](https://github.com/berkah-pos/btp/actions/runs/51701682544) **SUCCESS** for unit/lint/release-bundle quality and strict dependency verification. The signed direct-APK candidate job was **SKIPPED**, not PASS.
- Current Worker route manifest contains **33 unique method/path entries**. `worker/tests/index.test.mjs` asserts the count, uniqueness, the eight policy endpoints and exclusion of the `/version.json` alias. This test is included in Website CI.
- Production D1 migration run [51346723470](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51346723470) remains **PASS for its exact scope**: migrations 0001–0005, 12 application tables, configuration/finalizer and zero FK violations. No migration was repeated.
- Child 07 has 34 scenarios and remains **34/34 acceptance BLOCKED**. The 26 December correction changes the route count in scenario 34 only; prior code classifications are preserved. Owner-confirmed deployed staging E2E remains evidence-reconciliation-only and is not rerun.

## 2. Navigasi source yang dipin — current main 26 Desember 2026

| Komponen | Current main source / blob SHA |
|---|---|
| Website / Worker main | [dcb3ae15a25addd87da56d6a0cb72f5748a64d7d](https://github.com/berkah-pos/Berkahtigaputeri/commit/dcb3ae15a25addd87da56d6a0cb72f5748a64d7d) |
| Android main | [d2a84b4dbf2f7a03c7ba5f3004c500add8844318](https://github.com/berkah-pos/btp/commit/d2a84b4dbf2f7a03c7ba5f3004c500add8844318) |
| Worker router + 33-route manifest | [worker/src/index.ts](https://github.com/berkah-pos/Berkahtigaputeri/blob/dcb3ae15a25addd87da56d6a0cb72f5748a64d7d/worker/src/index.ts) — `407e5b936367d86a66e8f098869650068a17090a` |
| Worker order/payment | [worker/src/payments.ts](https://github.com/berkah-pos/Berkahtigaputeri/blob/dcb3ae15a25addd87da56d6a0cb72f5748a64d7d/worker/src/payments.ts) — `80c6fef73cf3e27e793cc71c8afb84b57a90063f` |
| Midtrans / webhook lifecycle | [midtrans.ts](https://github.com/berkah-pos/Berkahtigaputeri/blob/dcb3ae15a25addd87da56d6a0cb72f5748a64d7d/worker/src/midtrans.ts) — `ade9fa7dc9962a2c44a93b3e26e71fbdfcf4e121`; [midtrans-events.ts](https://github.com/berkah-pos/Berkahtigaputeri/blob/dcb3ae15a25addd87da56d6a0cb72f5748a64d7d/worker/src/midtrans-events.ts) — `af3e40134e09ec28bb81c1dce85bbb5563adaa65` |
| Trial issue / accepted snapshot | [trial-issuance.ts](https://github.com/berkah-pos/Berkahtigaputeri/blob/dcb3ae15a25addd87da56d6a0cb72f5748a64d7d/worker/src/trial-issuance.ts) — `08b0f4b7cdc87e372e33159d6ecc13352df674fb` |
| Admin policy/API | [admin.ts](https://github.com/berkah-pos/Berkahtigaputeri/blob/dcb3ae15a25addd87da56d6a0cb72f5748a64d7d/worker/src/admin.ts) — `6ddcdcd99eb5e08706a32e891fd86cd76b7458a0`; [admin-console.js](https://github.com/berkah-pos/Berkahtigaputeri/blob/dcb3ae15a25addd87da56d6a0cb72f5748a64d7d/src/scripts/admin-console.js) — `8f1e610653a42f6d93f783ec6ff6e96f2a77e8c0` |
| Feature flag registry | [feature-flags.ts](https://github.com/berkah-pos/Berkahtigaputeri/blob/dcb3ae15a25addd87da56d6a0cb72f5748a64d7d/worker/src/feature-flags.ts) — `66a4c337cbf7e5c3a6bff7ce0eba05ad9632f37d` |
| Immutable policy schema / tests | [staged migration 0006](https://github.com/berkah-pos/Berkahtigaputeri/blob/dcb3ae15a25addd87da56d6a0cb72f5748a64d7d/worker/staged-migrations/0006_immutable_policy_revisions.sql) — `69aa5f3e89e27ae019397049f76ca846bf8c5c7b`; [policy-api.test.mjs](https://github.com/berkah-pos/Berkahtigaputeri/blob/dcb3ae15a25addd87da56d6a0cb72f5748a64d7d/worker/tests/policy-api.test.mjs) — `58023ac55f93166efb28e0c7676ca21e37744a2d`; [policy-revision-schema.test.mjs](https://github.com/berkah-pos/Berkahtigaputeri/blob/dcb3ae15a25addd87da56d6a0cb72f5748a64d7d/worker/tests/policy-revision-schema.test.mjs) — `0dffe39e21e23e91583f9657605dbbcec3f7d54c` |
| Worker route regression test | [worker/tests/index.test.mjs](https://github.com/berkah-pos/Berkahtigaputeri/blob/dcb3ae15a25addd87da56d6a0cb72f5748a64d7d/worker/tests/index.test.mjs) — `6bd6b90b36ae9c330a283fbed1a4990472c273ba` |
| Website checkout / APK page | [beli.astro](https://github.com/berkah-pos/Berkahtigaputeri/blob/dcb3ae15a25addd87da56d6a0cb72f5748a64d7d/src/pages/beli.astro) — `547fb66f9ba0a2252b6822df0c10849c0f5caeba`; [harga.astro](https://github.com/berkah-pos/Berkahtigaputeri/blob/dcb3ae15a25addd87da56d6a0cb72f5748a64d7d/src/pages/harga.astro) — `3193de69f5593686aba0eca44f78da03652ff6ca`; [sales-pages.js](https://github.com/berkah-pos/Berkahtigaputeri/blob/dcb3ae15a25addd87da56d6a0cb72f5748a64d7d/src/scripts/sales-pages.js) — `2982300e45d513c73e0376a1724159cb7df55037` |
| Android activation/state | [LicenseActivationApi.kt](https://github.com/berkah-pos/btp/blob/d2a84b4dbf2f7a03c7ba5f3004c500add8844318/app/src/main/java/id/berkahtigaputeri/basicpos/data/licensing/LicenseActivationApi.kt) — `447f1bda7cd96177097a4b4de89a82ee674553e5`; [LicenseClockApi.kt](https://github.com/berkah-pos/btp/blob/d2a84b4dbf2f7a03c7ba5f3004c500add8844318/app/src/main/java/id/berkahtigaputeri/basicpos/data/licensing/LicenseClockApi.kt) — `bb92e362f482570a9ea90a9ad939046dddb6e8c3`; [LicenseModels.kt](https://github.com/berkah-pos/btp/blob/d2a84b4dbf2f7a03c7ba5f3004c500add8844318/app/src/main/java/id/berkahtigaputeri/basicpos/domain/licensing/LicenseModels.kt) — `b68176547b6d6782ad02e6ad1f7565fd278c8412` |
| Android orchestration / update / POS boundary | [ActivationViewModel.kt](https://github.com/berkah-pos/btp/blob/d2a84b4dbf2f7a03c7ba5f3004c500add8844318/app/src/main/java/id/berkahtigaputeri/basicpos/ui/licensing/ActivationViewModel.kt) — `f5fa1c95ce75a76c44542597cd150f5317e28acb`; [LicenseManager.kt](https://github.com/berkah-pos/btp/blob/d2a84b4dbf2f7a03c7ba5f3004c500add8844318/app/src/main/java/id/berkahtigaputeri/basicpos/data/licensing/LicenseManager.kt) — `4e88bfe88a7e058d6b7c3fc6b9f8edd70618c09d`; [AppUpdateManager.kt](https://github.com/berkah-pos/btp/blob/d2a84b4dbf2f7a03c7ba5f3004c500add8844318/app/src/main/java/id/berkahtigaputeri/basicpos/data/update/AppUpdateManager.kt) — `755074a15c0116e32fef26d715d017029c8f693c` |
| Android local repository/database/release ledger | [LicenseEnforcingPosRepository.kt](https://github.com/berkah-pos/btp/blob/d2a84b4dbf2f7a03c7ba5f3004c500add8844318/app/src/main/java/id/berkahtigaputeri/basicpos/data/repository/LicenseEnforcingPosRepository.kt) — `80f62c18fca51ea2b2b357d50071d126d318ced6`; [BerkahPosDatabase.kt](https://github.com/berkah-pos/btp/blob/d2a84b4dbf2f7a03c7ba5f3004c500add8844318/app/src/main/java/id/berkahtigaputeri/basicpos/data/local/BerkahPosDatabase.kt) — `9fad22931b5ee6974f82d26c67b6507825b95f03`; [release/version-ledger.properties](https://github.com/berkah-pos/btp/blob/d2a84b4dbf2f7a03c7ba5f3004c500add8844318/release/version-ledger.properties) — `936e3270ca24ed9481fcfb1df223238c0ef0a626` |

All source references above are pinned to the current main commits shown in rows 1–2. Historical source links in Sections 1 and 13 are not current-main references.

## 3. Kontrak lintas-route dan inventaris tepat 33 route

Sumber kebenaran daftar method/path adalah WORKER_ROUTE_MANIFEST di current Worker index.ts. Manifest memiliki **tepat 33 entry unik**. GET /version.json memakai handler GET /api/version dan merupakan alias, bukan route ke-34. [Manifest current main](https://github.com/berkah-pos/Berkahtigaputeri/blob/dcb3ae15a25addd87da56d6a0cb72f5748a64d7d/worker/src/index.ts#L644-L677) dan [regression test yang mengunci 33 route](https://github.com/berkah-pos/Berkahtigaputeri/blob/dcb3ae15a25addd87da56d6a0cb72f5748a64d7d/worker/tests/index.test.mjs#L70-L85).

Aturan umum source:
- JSON body harus Content-Type application/json, dibatasi 8 KiB; handler exactKeys menolak property ekstra.
- CORS hanya mengizinkan origin website resmi. OPTIONS mengiklankan GET/POST/PUT dan Content-Type, Idempotency-Key, X-Receipt-Token, X-CSRF-Token. CORS bukan autentikasi.
- Route admin memakai server-side session. POST/PUT pada session memerlukan CSRF; aksi sensitif tertentu juga membutuhkan password+TOTP re-auth.
- Path dikenal dengan method salah memberi 405; path tidak dikenal memberi 404.
- Public licensing/checkout tidak menggunakan admin cookie; boundary-nya adalah input validation, rate limit, one-time token, receipt token atau provider verification.

| # | Method/path | Caller → handler | Auth/header/idempotency dan validasi | D1 read/write & state | Response/side effect/error/test |
|---:|---|---|---|---|---|
| 1 | GET /api/config | Android LicenseClockApi.fetchConfig; website harga/beli → index.ts:196–202/config.ts | Publik, tanpa body. | R licence_config id=1/cache 60s; no write. | Durasi/grace/harga/trial_enabled/server_time/config_source. DEFAULT_FALLBACK bukan nilai D1 terverifikasi. Tests: index.test.mjs; child-3-config.test.mjs. |
| 2 | GET /api/health | Ops → index.ts:204–218 | Publik. | R D1 SELECT 1 + config; no write. | OK/DEGRADED; 503 jika D1 unreachable. Test: index.test.mjs. |
| 3 | POST /api/order | Website beli.astro → payments.createPaidOrder | Exact email/HWID/term; wajib Idempotency-Key 16–128; MONTHLY/ANNUAL; client price ditolak. | R config; W customers/orders dan immutable price/term/config snapshot. Order PENDING. | order_id, one-time receipt_token, Snap URL; conflicting idempotency payload ditolak. Tests: index.test.mjs; child-4-payments.test.mjs. |
| 4 | POST /api/midtrans-webhook | Midtrans → midtrans-events.acceptMidtransWebhook | Signature Secret Key; validasi order/transaction/status/amount/currency/merchant. | R orders; W normalized dedup event ke webhook_events; raw signature tidak disimpan. | Ack setelah event tersimpan; belum berarti PAID sebelum GET Status. Tests: child-4-webhook-queue.test.mjs. |
| 5 | POST /api/license/trial-request | Android ActivationViewModel / website trial → index.ts:341–359 | Exact email/HWID; normalized email; HWID 64-hex; trial_enabled; unused HWID; 3-rate limit. | R config/licenses/customers; W customer, verification_tokens PENDING, rate/audit, encrypted email_outbox. Belum ada license. | 202 PENDING_VERIFICATION; 400/403/429/503 sesuai gagal. Tests: index.test.mjs, crypto tests, child-4-resend.test.mjs. |
| 6 | GET /api/license/verify | Email link/browser → verifyGet | Token 43 URL-safe chars di query. | No D1 read/write; tampilkan confirmation page saja. | GET tidak consume token/issue trial. Test: index.test.mjs read-only verification. |
| 7 | POST /api/license/verify/confirm | Browser button → trial-issuance.persistTrialIssuance | Exact token; hash, pending, expiry, config, unused HWID; pepper dan outbox key required. | Batch consume verification_tokens; update customer trial_issued_at; insert license TRIAL, email_outbox, reminders_log, audit_log. | Signed .btplic + expiry/server time. Replay/expired/reused rejected. Tests: trial-issuance.ts, index.test.mjs, crypto.test.mjs. |
| 8 | POST /api/license/verification/resend | Android ActivationViewModel → index.ts:435–455 | Exact email/HWID; normalize; rate limit; non-enumerating. | R verification_tokens/config; W new verification attempt + encrypted email_outbox/rate/audit. | 202 ACCEPTED baik ada/tidak ada pending; tidak bocorkan akun. Test: child-4-resend.test.mjs. |
| 9 | POST /api/license/check | Android ActivationViewModel → index.ts:457–499 | Exact email/HWID; normalized; HWID valid. | Read-only config/customers/licenses/verification_tokens/trial-used evidence. | Service status; tidak create customer/token/license. Bukan import dan bukan gate tiap write. Tests: index.test.mjs read-only; Android API envelope test. |
| 10 | POST /api/license/resend | Android ActivationViewModel → index.ts:500–531 | Exact email/HWID; rate limit; non-enumerating. | R customers/licenses; W encrypted LICENSE_RESEND outbox dengan idempotency key. | 202 ACCEPTED; delivery async. Tests: child-4-resend.test.mjs, outbox.test.mjs. |
| 11 | POST /api/order/status | Website beli → payments.readOrderStatusByReceipt | Body exact order_id; receipt token 43 char hanya di X-Receipt-Token; token di body/query ditolak. | R orders/licenses/email_outbox; token hash/expiry. | Order/delivery status; license hanya untuk PAID bukan REFUNDED/CHARGEBACK. Test: index.test.mjs receipt header-only. |
| 12 | GET /api/version | Android AppUpdateManager; website harga → index.ts:180–195 | Publik; GET /version.json alias handler sama. | Environment metadata; no D1. | Five-field manifest/cache 300s; 503 jika metadata invalid/missing/QA/debug. Test: index.test.mjs alias byte parity. |
| 13 | POST /api/admin/enroll/start | Admin browser → admin.ts:404–432 | One-time setup token; bootstrap tanpa session. | W admin_auth PENDING + encrypted TOTP enrollment/expiry. | Enrollment ID/provisioning URI; invalid setup/config rejected. Tests: child-3-admin, admin-console-contract. |
| 14 | POST /api/admin/enroll/confirm | Owner browser → admin.ts:433–480 | Setup token, enrollment ID, strong password, TOTP. | R/W admin_auth PENDING→ACTIVE; audit. | Admin aktif dan recovery codes sekali tampil. Tests: child-3-admin, admin-console-contract. |
| 15 | POST /api/admin/login | admin-console.js → admin.ts:481–566 | Password+TOTP; per-IP lock. | R admin_auth; W rate/audit_log, hashed admin_sessions, login counters. | Secure HttpOnly SameSite cookie + CSRF token; 401/429. Tests: child-3-admin, admin-console-contract. |
| 16 | POST /api/admin/logout | Admin browser → admin.ts:938–946 | Session cookie + X-CSRF-Token. | W admin_sessions.revoked_at + audit_log. | Clear cookie/revoke session; unauthorized without CSRF/session. Tests: child-3-admin, admin-console-contract. |
| 17 | GET /api/admin/licenses | Admin UI → admin.ts:609–640 | Session; pagination/status; CSV format same route. | R licenses JOIN customers; CSV also orders. | Masked email/HWID. Tests: admin-console-contract, child-3-admin. |
| 18 | POST /api/admin/resend | Admin UI → admin.ts:735–764 | Session+CSRF; exact license_id. | R licenses/customer; W encrypted LICENSE_RESEND outbox + audit alert. | queued=true; async email; 404/503. Tests: admin-console-contract, outbox tests. |
| 19 | POST /api/admin/hwid-reset | Admin UI → admin.ts:766–844 | Session+CSRF+password/TOTP; license_id/new_hwid/reason/totp; reason length, HWID, cooldown/reuse checks. | R config/licenses/audit/customers; W batch license/customer identity + signed payload and audit. | Reissue signed license for new HWID; invalid/reuse/cooldown/alert errors. Tests: admin-console-contract, child-3-admin. |
| 20 | POST /api/admin/clock-recovery | Admin UI → admin.ts:847–887 | Session+CSRF+password/TOTP; email/HWID/reason; recovery pepper/owner alert required. | W hashed token/email/HWID, expiry 24h, audit. | Raw token shown once; never stored raw. Tests: admin-console-contract. |
| 21 | POST /api/license/clock-recovery/redeem | Android LicenseClockApi → admin.ts:889–918 | Public; exact token/email/HWID; hash match. | R/atomic W used_at clock_recovery_tokens + audit. | Server time/date; 401 invalid, 409 replay, 410 expired. Tests: LicenseManager/clock API, admin contract. |
| 22 | GET /api/admin/audit | Admin UI → admin.ts:649–660 | Session; read-only pagination/filter. | R audit_log. | Filtered audit events; 401 unauthorized. Test: admin-console-contract. |
| 23 | GET /api/admin/monitoring | Admin UI → admin.ts:662–677 | Session; read-only. | R grouped email_outbox/webhook_events/CRON/BACKUP/WORKER_HEALTH audit. | Aggregate only; does not prove external delivery or live backup. Tests: admin-console-contract, index.test. |
| 24 | GET /api/admin/config | Admin UI → admin.ts:948–952 | Session; read-only. | R licence_config. | Active/default/ranges/snapshot-live. Tests: child-3-config, admin-console-contract. |
| 25 | PUT /api/admin/config | Admin UI → admin.ts:679–733,953 | Session+CSRF; exact changes/totp; ranges; reauth TOTP for sensitive price/trial; alert dependency. | R/W licence_config + audit_log; invalidate config cache. | Updated config/audit ID; 400 validation, 401 TOTP, 503 alert dependency. Tests: child-3-config, admin-console-contract. |


| 26 | GET /api/admin/policies | Admin Console policy panel → admin-console.js loadPolicyLifecycle() → admin.ts policyCurrent() | Admin session; schema gate; validates active snapshot checksum and compatibility config. | Read policy_revisions / policy_active_revisions / licence_config; no writes. | Active revision/snapshot/config or fail-closed 503/409. Tests: policy-api.test.mjs, admin-console-contract.test.mjs. |
| 27 | GET /api/admin/policies/history | Admin Console loadPolicyLifecycle() → admin.ts policyHistory() | Admin session; bounded limit/before_revision. | Read policy_revisions + policy_revision_events; snapshot shape and SHA-256 are verified; no writes. | Immutable revision/event history; corrupt schema/checksum fails closed. Tests: policy-api.test.mjs, policy-revision-schema.test.mjs. |
| 28 | POST /api/admin/policies/validate | Admin Console policy draft → admin.ts policyValidate() | Admin session + CSRF; exact changes object; typed/range validation. | No policy D1 writes. | Returns normalized allowed changes or validation error; no revision created. Test: policy-api.test.mjs. |
| 29 | POST /api/admin/policies/preview | Admin Console preview → admin.ts policyPreview() | Admin session + CSRF; exact changes object; schema/config and compatibility drift fail closed. | Reads active policy/config only; no revision/config/audit write. | side_effects=false, expected revision, current/proposed snapshots and diff. Test: policy-api.test.mjs. |
| 30 | POST /api/admin/policies/apply | Admin Console Apply / rollback → admin.ts policyApply() | Admin session + CSRF; expected_revision, idempotency_key, reason; price/trial-sensitive changes require password + TOTP step-up; owner alert config/schema required. | Atomic batch writes immutable revision/event, compatibility licence_config, active pointer and audit_log; config cache invalidated. | CAS/idempotency safe; rollback creates a new ROLLBACK_CREATED revision and never erases history. Tests: policy-api.test.mjs. |
| 31 | POST /api/admin/policies/schedule | Admin Console Schedule / reschedule → admin.ts policySchedule() | Admin session + CSRF; expected revision, canonical UTC effective_at (1 minute–365 days ahead), idempotency key/reason; sensitive changes require TOTP. | Atomic insert immutable scheduled revision + SCHEDULED event + audit; active pointer/config unchanged until UTC cron. | Returns revision and effective time; cron activates at/after UTC boundary after CAS/drift checks. Tests: policy-api.test.mjs. |
| 32 | POST /api/admin/policies/schedule/cancel | Admin Console Cancel schedule → admin.ts policyCancelSchedule() | Admin session + CSRF; schedule revision ID, expected active revision, idempotency key/reason; owner alert config required. | Append SUPERSEDED event with CANCELLED payload + audit; active config/pointer unchanged. | Idempotent cancellation; stale/missing/terminal schedule rejected. Tests: policy-api.test.mjs. |
| 33 | GET /api/admin/policies/feature-flags | Admin Console policy panel → admin.ts policyFeatureFlags() | Admin session; read-only. | Reads code-owned registry; no D1 mutation. | Registry currently empty; unknown flags fail closed. Android POS is not remotely toggled. Tests: policy-api.test.mjs and feature-flag source tests. |

### 3.1 Status awal → akhir per route

Tabel berikut membuat transisi state eksplisit. Untuk route read-only, "tidak berubah" berarti handler tidak menulis state domain terkait. Untuk route yang membuat resource async, status queue bukan bukti email/provider sudah berhasil.

| # | Route | Status sebelum | Status sesudah / efek |
|---:|---|---|---|
| 1 | GET /api/config | Cache/config belum dibaca atau cache masih valid | D1 config tidak berubah; cache disegarkan saat perlu. Jika D1 config invalid/missing, response dapat menyatakan DEFAULT_FALLBACK. |
| 2 | GET /api/health | Kondisi health belum diperiksa | Tidak ada state D1 yang berubah; response mengklasifikasikan D1/config sebagai OK atau DEGRADED. |
| 3 | POST /api/order | Belum ada order untuk idempotency key baru | Membuat order PENDING dengan snapshot immutable. Snap creation/status adalah lifecycle provider terpisah; conflicting key/payload tidak mengubah order yang ada. |
| 4 | POST /api/midtrans-webhook | Event belum tersimpan | Membuat webhook_events PENDING jika order ditemukan atau WAITING_FOR_ORDER jika belum ada; duplicate event mempertahankan row/event state existing. Order belum menjadi PAID pada ingress. |
| 5 | POST /api/license/trial-request | Belum ada verification attempt aktif untuk request baru; license trial belum ada | Menyimpan verification_tokens PENDING dan encrypted email_outbox; belum membuat license. Response 202 bukan trial aktif. |
| 6 | GET /api/license/verify | Token tetap PENDING (atau sudah expired/consumed sebelum request) | Tidak ada perubahan token/D1; halaman konfirmasi ditampilkan hanya untuk token dengan format yang benar. |
| 7 | POST /api/license/verify/confirm | verification_tokens PENDING; belum ada trial license untuk HWID | Token dikonsumsi menjadi CONSUMED; customer trial marker diisi; license entitlement TRIAL dibuat ACTIVE; welcome outbox/reminder/audit ditambahkan dalam batch. Replay/expiry/reuse ditolak tanpa penerbitan kedua. |
| 8 | POST /api/license/verification/resend | Bisa ada atau tidak ada pending verification | Membuat verification attempt baru PENDING jika request dapat diterima; tidak menerbitkan license. Response non-enumerating tetap ACCEPTED ketika tidak ada pending atau rate limit tercapai. |
| 9 | POST /api/license/check | State customer/license/verification sudah ada atau tidak ada | Tidak ada perubahan D1; hanya mengembalikan status service yang dihitung dari row/config yang terbaca. |
| 10 | POST /api/license/resend | License eligible ACTIVE atau tidak ditemukan; outbox event mungkin belum ada | License tidak berubah; untuk license eligible dibuat event LICENSE_RESEND PENDING dengan idempotency key; delivery dilakukan async. |
| 11 | POST /api/order/status | Order berada pada state pembayaran saat ini; receipt token valid/invalid | Tidak ada perubahan order/payment/license state; hanya read response. Receipt/license detail diberikan sesuai state pembayaran dan policy terminal. |
| 12 | GET /api/version | Tidak ada state transaksi | Tidak ada perubahan D1/Android state; response manifest berasal dari Worker environment. |
| 13 | POST /api/admin/enroll/start | admin_auth belum active dan enrollment memenuhi bootstrap policy | admin_auth menjadi PENDING dengan TOTP enrollment terenkripsi dan expiry; belum ada admin session aktif. |
| 14 | POST /api/admin/enroll/confirm | admin_auth PENDING dan enrollment belum expired | admin_auth menjadi ACTIVE; audit enrollment ditulis; recovery codes dikembalikan sekali. |
| 15 | POST /api/admin/login | Belum ada session aktif untuk login attempt | Login valid membuat hashed admin_sessions aktif + cookie/CSRF; login gagal menaikkan counter/audit dan dapat mengunci IP tanpa membuat session. |
| 16 | POST /api/admin/logout | admin_sessions masih aktif | Session ditandai revoked_at; cookie dibersihkan; request berikutnya dengan session yang sama ditolak. |
| 17 | GET /api/admin/licenses | Data license/customer berada pada state saat ini | Tidak ada perubahan state; data dibaca, dipaginasi, email/HWID dimask. |
| 18 | POST /api/admin/resend | License eligible ada; belum ada outbox event harian yang sama | License tidak berubah; event LICENSE_RESEND PENDING dan alert audit di-queue. Pengiriman bukan side effect sinkron request ini. |
| 19 | POST /api/admin/hwid-reset | License/customer aktif terikat pada HWID lama; cooldown/reuse/TOTP checks belum gagal | License/customer diperbarui dengan HWID baru dan payload license ditandatangani ulang; audit/alert dicatat. Jika validation/TOTP/cooldown gagal, tidak ada reset. |
| 20 | POST /api/admin/clock-recovery | Belum ada token recovery yang cocok | Token baru disimpan dalam bentuk hash sebagai unused/unredeemed dengan expiry 24 jam; raw token hanya dikembalikan sekali; audit pending alert ditulis. |
| 21 | POST /api/license/clock-recovery/redeem | Token hash cocok, belum digunakan dan belum expired | used_at diisi atomik; audit redemption ditulis; hanya setelah response valid Android menerima server time ke encrypted trusted clock. |
| 22 | GET /api/admin/audit | Audit log berada pada state historis | Tidak ada perubahan; log dibaca dengan filter/pagination. |
| 23 | GET /api/admin/monitoring | Queue/cron/backup/audit berada pada state yang tersimpan | Tidak ada perubahan; agregat dibaca. Tampilan monitoring bukan bukti bahwa job external berhasil di luar row yang terekam. |
| 24 | GET /api/admin/config | licence_config pada state saat ini | Tidak ada perubahan; config dan metadata source dibaca. |
| 25 | PUT /api/admin/config | licence_config pada nilai sebelumnya; request admin tervalidasi | Field yang diizinkan berubah dalam batch; audit old/new ditulis; cache invalidated; alert masuk queue bila diperlukan. Request gagal validasi/TOTP tidak mengubah config. |

| 26 | GET /api/admin/policies | Admin session valid; policy schema available | No mutation; reads active pointer, validated snapshot and compatibility config; drift/corruption fails closed. |
| 27 | GET /api/admin/policies/history | Immutable revisions/events exist or history is empty | No mutation; returns bounded history only after typed snapshot/checksum validation. |
| 28 | POST /api/admin/policies/validate | Admin session/CSRF valid; untrusted change payload | No D1 state change; returns normalized values or validation error. |
| 29 | POST /api/admin/policies/preview | Current policy/config and expected revision known | No writes; returns side_effects=false and deterministic proposed diff. |
| 30 | POST /api/admin/policies/apply | Active revision N (or uninitialized baseline), expected_revision + idempotency key + reason | Atomic commit of immutable N+1, event, compatibility config, active pointer and audit. Historical rollback is also a new revision; old revisions remain intact. |
| 31 | POST /api/admin/policies/schedule | Active revision N; future canonical UTC effective time; no conflicting pending schedule | Creates immutable scheduled N+1 and audit; active N remains until Worker cron activates at/after due time with conflict/drift checks. |
| 32 | POST /api/admin/policies/schedule/cancel | Pending schedule references active N; expected revision matches | Appends SUPERSEDED/CANCELLED event and audit; current config/pointer remains N. |
| 33 | GET /api/admin/policies/feature-flags | Admin session valid; code-owned registry | No mutation; current registry is empty and unknown keys resolve disabled/fail-closed. |

## 4. D1 application tables — tepat 12 pada schema final

Migration 0004 renames legacy trial_verifications → verification_tokens and reminders → reminders_log. Migration 0005 adds order payload hash/refund timestamp columns, not another table. Legacy hwid_claims is removed by finalizer; receipt_tokens and request_rate_limit_events are not final tables.

| # | Tabel | Tujuan dan akses | Relasi dari SQL/source |
|---:|---|---|---|
| 1 | customers | Email/HWID customer, timestamps, trial_issued_at. Trial/order/license/resend/admin R/W. | Joined by orders/licenses; verification_tokens carries customer_id. |
| 2 | orders | Commercial order, price/term/config snapshot, idempotency/payload hash, receipt hash/expiry, payment/provider/refund state. Checkout/status/webhook/reminder/admin R/W. | customer_id; paid license order_id. |
| 3 | licenses | Signed payload/file, HWID, plan, dates, key version, entitlement status and snapshots. Trial/paid/check/resend/admin/reminder/reset R/W. | customer_id; order_id for paid; reminder license_id. |
| 4 | verification_tokens | Hashed email verification token, pending/consumed, expiry and snapshots. Trial/verify/resend R/W. | customer_id; outbox trial_verification_id. |
| 5 | reminders_log | Reminder dedupe/lifecycle by license/type/date and outbox key. Trial issuance/cron/outbox R/W. | license_id; outbox_idempotency_key logical link. |
| 6 | audit_log | System/admin/rate/alert/cron/backup/health audit. Many domains R/W. | target_type/target_id polymorphic; not a single FK. |
| 7 | licence_config | Singleton id=1: trial/durations/grace/price/reminder/cooldown/verification config. API/website/Android clock/admin R/W. | No customer FK; config snapshots copied to order/license. |
| 8 | admin_auth | Admin bootstrap, password hash, encrypted TOTP, enrollment, login lock and recovery hash. Admin R/W. | Session state separate in admin_sessions. |
| 9 | webhook_events | Normalized Midtrans event, digest, signature marker, attempts and processing state. Ingress/dispatcher R/W. | order_id lookup; do not infer FK unless migration says so. |
| 10 | admin_sessions | Hashed session/CSRF, expiry/last seen/revoked. Login/requireSession/logout R/W. | Created after admin_auth login. |
| 11 | email_outbox | Email event, idempotency/template/recipient, encrypted payload+nonce/key version, attempts/lease/provider/status. Trial/paid/resend/reminder R/W. | customer/license/order; trial verification ID. |
| 12 | clock_recovery_tokens | Hashed token/email/HWID, expiry/used, created_by. Admin issue/Android redeem R/W. | Hash triple match; created_by admin identity. |

**Relasi non-FK:** audit_log.target_id, webhook_events.order_id, reminders_log.outbox_idempotency_key digunakan untuk lookup/correlation. Jangan menyebutnya foreign key hanya karena berisi ID/key.

## 5. Six state domains must remain distinct

### 5.1 `LicenseState` — Android entitlement

Dari LicenseModels.kt nilainya: NOT_FOUND, TRIAL_ACTIVE, ACTIVE, EXPIRED_GRACE, EXPIRED, INVALID, CLOCK_TAMPERED. Alias kompatibilitas lama seperti HWID_MISMATCH, SIGNATURE_INVALID, HWID_UNAVAILABLE, CLOCK_ROLLBACK bukan enum state mandiri. LicenseManager menghitung status dari canonical payload, Ed25519 signature, key version, HWID, trusted clock dan grace. Status bersumber dari lisensi lokal dan clock lokal terenkripsi. [LicenseManager current main](https://github.com/berkah-pos/btp/blob/d2a84b4dbf2f7a03c7ba5f3004c500add8844318/app/src/main/java/id/berkahtigaputeri/basicpos/data/licensing/LicenseManager.kt)

### 5.2 `ActivationFlowState` — progress flow aktivasi

Hanya PENDING_VERIFICATION dan TRIAL_ALREADY_USED pada LicenseModels.kt. ActivationViewModel.activationFlowStateFor memetakan response service menjadi status progress UI. Bukan status entitlement/pembayaran. [ActivationViewModel current main](https://github.com/berkah-pos/btp/blob/d2a84b4dbf2f7a03c7ba5f3004c500add8844318/app/src/main/java/id/berkahtigaputeri/basicpos/ui/licensing/ActivationViewModel.kt)

### 5.3 `DeviceCondition` — kondisi device

Nilai yang dideklarasikan saat snapshot adalah HWID_UNAVAILABLE. Ketika provider HWID gagal, LicenseManager mengembalikan status INVALID dan deviceCondition HWID_UNAVAILABLE. Bukan LicenseState baru. [LicenseManager current main](https://github.com/berkah-pos/btp/blob/d2a84b4dbf2f7a03c7ba5f3004c500add8844318/app/src/main/java/id/berkahtigaputeri/basicpos/data/licensing/LicenseManager.kt)

### 5.4 `OrderPaymentState` — D1 commercial payment state

**Tidak ditemukan enum Kotlin OrderPaymentState di berkah-pos/btp/main; identifier search menghasilkan 0 hasil.** Canonical state adalah kolom orders.payment_state Worker D1: PENDING, PAID, EXPIRED, CANCELLED, DENIED, REFUNDED, CHARGEBACK, PARTIAL_REFUND, PARTIAL_CHARGEBACK, NEEDS_MANUAL_REVIEW. Migration 0004 mendefinisikan CHECK constraint. orders.payment_status adalah kolom kompatibilitas yang berbeda dan tidak boleh menggantikan payment_state. [Migration 0004 current main](https://github.com/berkah-pos/Berkahtigaputeri/blob/dcb3ae15a25addd87da56d6a0cb72f5748a64d7d/worker/migrations/0004_child3_config_admin.sql)

State pendukung terpisah: LicenseServiceStatus (response API activation) dan LicenseClockStatus (trusted clock health). Keduanya bukan payment/license state yang sama.


### 5.5 `PolicyRevisionState` — derived Admin policy lifecycle

`PolicyRevisionState` is not a persisted Kotlin/Worker enum. Admin UI derives the label from `policy_active_revisions` plus `policy_revision_events`: ACTIVE when the active pointer matches; SCHEDULED for a future SCHEDULED event with no terminal event; CANCELLED or RESCHEDULED from a SUPERSEDED event payload; REJECTED from a REJECTED event; otherwise SUPERSEDED. A rollback is a new immutable ROLLBACK_CREATED revision, not a destructive rewind. Source: current Worker admin.ts and admin-console.js; test: policy-api.test.mjs.

### 5.6 `DistributionReleaseState` — direct-APK evidence track only

This is documentation / release-ledger evidence, not a runtime enum. The Android version ledger is the source of truth for monotonic customer distribution versionCode. Current ledger has `distribution_history_confirmed=false` and a blank `next_approved_version_code`; CI validation versionCode 1 is not a customer release. Keep signed APK, signer continuity, checksum, company HTTPS hosting, manifest and device acceptance separate. Google Play / Play Console is not a product requirement under the chosen direct-APK model. Android Developer Verification remains a separate Prompt 11 policy gate.

## 6. Android call-sites dan boundary sinkronisasi

| Class/call-site | Entry point | Network/API | State dan persistence |
|---|---|---|---|
| LicenseActivationApi | ActivationViewModel.requestTrial/resendVerification/resendLicense/checkStatus | POST trial-request, verification/resend, license/resend, license/check; HTTPS allowlist, no redirects, bounded JSON. | Service status untuk UI; bukan local import, bukan Room. |
| LicenseClockApi | Dibangun di BerkahPosApplication; dipakai LicenseManager.refreshClock/redeemClockRecovery | GET config; POST clock-recovery/redeem. | Server time/grace config atau token/email/HWID; tidak mengirim data POS. |
| LicenseManager | Startup refresh; activate(content); requireAccess(feature); redeemClockRecovery | Online refresh hanya saat refreshClock(tryOnline=true) untuk config/recovery. requireAccess memakai local-only refresh. | Verifikasi .btplic, DataStore current/archive, encrypted trusted clock. |
| LicenseFeatureGate | LicenseManager.requireAccess | Tidak ada API. | View/export/backup/restore/activation/import/renew read-only; write memerlukan clock ready + ACTIVE/TRIAL_ACTIVE. |
| LicenseEnforcingPosRepository | Runtime repository di BerkahPosApplication | Tidak ada API. | requireAccess sebelum mutasi produk/profil/checkout/reconciliation/pembelian/stok loss/biaya/retur. |
| AppUpdateManager | ActivationViewModel update check/download | GET version.json + api/version, APK GET HTTPS. | Byte parity/schema/host/version/SHA/app/signature verification lalu installer. |
| SettingsViewModel + PosBackupService | exportBackup/restoreBackup | Tidak memanggil Worker. | Room dan preferences via SAF; tidak menyalin D1. |

Feature gate source mengizinkan read-only features termasuk CREATE_BACKUP/RESTORE_BACKUP. Write features default-deny kecuali clockWriteReady dan ACTIVE/TRIAL_ACTIVE. SettingsViewModel memanggil PosBackupService langsung; backup/restore bukan write transaction POS.

## 7. Sequence diagrams

### 7.1 Trial request → email verification → issuance → local import

~~~mermaid
sequenceDiagram
  autonumber
  participant A as Android ActivationViewModel
  participant W as Worker
  participant D as D1
  participant O as Email Outbox
  participant R as Resend
  participant U as Email User
  participant B as Browser verify page
  participant L as Android LicenseManager
  A->>W: POST /api/license/trial-request(email, hwid)
  W->>D: check config and trial-used HWID
  W->>D: create verification_tokens(PENDING)
  W->>O: queue encrypted TRIAL_VERIFICATION
  W-->>A: 202 PENDING_VERIFICATION
  O->>R: async email dispatch
  R-->>U: verification link
  U->>B: GET /api/license/verify?token=...
  B-->>U: read-only confirmation page
  U->>W: POST /api/license/verify/confirm(token)
  W->>D: consume token + insert TRIAL license + audit
  W->>O: queue welcome email and reminder
  W-->>B: signed .btplic + dates
  O->>R: send welcome + attachment
  U->>A: manually import .btplic
  A->>L: local canonical/signature/HWID/clock validation
  L-->>A: LicenseState.TRIAL_ACTIVE
~~~

PENDING_VERIFICATION bukan trial aktif. GET verification hanya halaman; POST confirm mengonsumsi token dan membuat lisensi.

### 7.2 Paid checkout / settlement

~~~mermaid
sequenceDiagram
  autonumber
  participant U as Buyer
  participant S as Website /beli
  participant W as Worker
  participant D as D1
  participant M as Midtrans Snap
  participant H as Midtrans webhook
  participant Q as webhook dispatcher
  participant R as Midtrans GET Status
  participant E as Resend/outbox
  U->>S: submit email + HWID + term
  S->>W: GET /api/config
  S->>W: POST /api/order + Idempotency-Key
  W->>D: save customer/order snapshot(PENDING)
  W->>M: create Snap session
  M-->>S: approved redirect URL
  S->>M: browser redirects to Snap
  M->>H: payment notification
  H->>W: POST /api/midtrans-webhook
  W->>W: verify signature and normalize
  W->>D: persist webhook_events, deduplicate
  Q->>D: claim event
  Q->>R: GET transaction status server-to-server
  R-->>Q: authoritative payment status and amount
  Q->>D: verify merchant, transaction, currency, gross snapshot
  Q->>D: atomic order PAID + one license + two email outbox events
  E->>E: dispatch license and receipt email
  S->>W: POST /api/order/status with X-Receipt-Token
  W->>D: read order/license/delivery
  W-->>S: payment status and restricted receipt details
  U->>A: import .btplic
~~~

Browser redirect bukan bukti pembayaran. Worker memverifikasi webhook dan GET Status sebelum menerbitkan lisensi.

### 7.3 Refund / chargeback

~~~mermaid
sequenceDiagram
  autonumber
  participant M as Midtrans
  participant W as Worker
  participant D as D1
  participant Q as webhook queue
  participant O as Owner alert dispatch
  M->>W: signed refund/chargeback/partial event
  W->>D: store deduplicated webhook event
  Q->>W: dispatch and GET Status
  W->>M: GET Status
  M-->>W: authoritative provider result
  W->>D: update orders.payment_state/refund fields
  alt Full refund
    D-->>W: REFUNDED terminal state
  else Chargeback
    D-->>W: CHARGEBACK terminal state
    W->>D: audit and pending owner alert
    O->>O: notify owner asynchronously
  else Partial/conflict
    D-->>W: NEEDS_MANUAL_REVIEW
    W->>D: audit reason and review alert
    O->>O: notify owner asynchronously
  end
~~~

Gap: handler refund/chargeback memperbarui order payment state dan audit, tetapi tidak terlihat memperbarui lisensi lokal Android yang sudah diimpor. Automatic offline license revocation belum dibuktikan.

### 7.4 Renewal / paid term berikutnya

~~~mermaid
sequenceDiagram
  autonumber
  participant U as User
  participant S as Website checkout
  participant W as Worker
  participant D as D1
  participant M as Midtrans
  participant A as Android
  U->>S: buka /beli dengan email/HWID prefill
  U->>S: pilih MONTHLY atau ANNUAL
  S->>W: POST /api/order + Idempotency-Key
  W->>D: snapshot config/price/term + order PENDING
  W->>M: create Snap session
  M-->>U: payment UI
  M->>W: webhook
  W->>M: GET Status
  W->>D: verify paid + load previous eligible expiry
  W->>D: compute signed license expiry from settlement date
  W->>D: batch order PAID + license + email outbox
  W-->>S: status PAID
  U->>A: import new .btplic
  A->>A: preserve existing entitlement if its exp is later
~~~

Renewal dipanggil website, bukan in-app payment Android. Expiry dihitung Worker dari settlement date dan expiry trial/paid yang eligible; order refund/chargeback/partial/manual review dikecualikan.

### 7.5 Verification versus .btplic import

~~~mermaid
sequenceDiagram
  autonumber
  participant E as Email
  participant B as Browser
  participant W as Worker
  participant D as D1
  participant A as Android
  participant L as LicenseManager/DataStore
  E-->>B: verification link
  B->>W: GET /api/license/verify
  W-->>B: confirmation page only
  B->>W: POST /api/license/verify/confirm
  W->>D: consume token/create license/queue welcome
  W-->>B: signed license response
  W-->>E: encrypted outbox sends .btplic
  E-->>A: user downloads attachment
  A->>L: local import confirmation
  L->>L: canonical payload + Ed25519 + HWID + clock
  L->>L: encrypted current/archive write
  L-->>A: local LicenseState
~~~

Import .btplic tidak memiliki Worker import endpoint. Server menerbitkan dan mengirim file; Android memverifikasi dan menyimpannya lokal. POST /api/license/check hanya lookup account status.

### 7.6 Clock recovery

~~~mermaid
sequenceDiagram
  autonumber
  participant O as Admin owner
  participant UI as Admin console
  participant W as Worker
  participant D as D1
  participant A as Android
  participant C as EncryptedClockStore
  O->>UI: login with password + TOTP
  UI->>W: POST /api/admin/clock-recovery (session + CSRF + TOTP)
  W->>D: store token/email/HWID hashes, 24h expiry + audit
  W-->>UI: raw token shown once
  O->>A: enter token/email/HWID
  A->>W: POST /api/license/clock-recovery/redeem
  W->>D: match hashes and atomically consume used_at
  W->>D: audit CLOCK_RECOVERY_REDEEMED
  W-->>A: authoritative server time/date
  A->>C: acceptOwnerRecovery(server_time_utc)
  C-->>A: synchronized trusted clock
  A->>A: refresh local license entitlement
~~~

### 7.7 Reminder / email outbox lifecycle

~~~mermaid
sequenceDiagram
  autonumber
  participant Cron as Worker scheduled event
  participant W as reminders.ts
  participant D as D1
  participant Q as outbox-dispatch.ts
  participant R as Resend
  Cron->>W: daily 01:00 UTC
  W->>D: read live reminder config
  W->>D: select eligible active licenses/customers/orders
  W->>D: insert deduplicated email_outbox + reminders_log
  Q->>D: select pending/failed and claim SENDING lease
  Q->>R: send encrypted/rendered email with idempotency key
  R-->>Q: accepted / failure / ambiguous result
  Q->>D: update email_outbox SENT/FAILED/UNKNOWN
  Q->>D: update reminders_log delivery status
~~~

Cron 01:00 UTC adalah 08:00 WIB. Trial converted to active paid dikecualikan; paid reminder hanya untuk order PAID. Dedupe menggunakan unique idempotency key.

### 7.8 Admin lifecycle

~~~mermaid
sequenceDiagram
  autonumber
  participant O as Owner
  participant UI as admin console
  participant W as Worker admin
  participant D as D1
  O->>UI: one-time setup token
  UI->>W: POST /api/admin/enroll/start
  W->>D: admin_auth PENDING + encrypted TOTP setup
  O->>UI: password + first TOTP
  UI->>W: POST /api/admin/enroll/confirm
  W->>D: admin_auth ACTIVE + audit
  O->>UI: password + TOTP
  UI->>W: POST /api/admin/login
  W->>D: create hashed admin_sessions
  W-->>UI: Secure HttpOnly cookie + CSRF token
  UI->>W: protected GET/POST/PUT
  W->>D: verify session/CSRF/TOTP as required
  W->>D: read/update business rows + audit
  UI->>W: POST /api/admin/logout + CSRF
  W->>D: revoke session
~~~

### 7.9 Android local backup / restore

~~~mermaid
sequenceDiagram
  autonumber
  participant U as Android user
  participant VM as SettingsViewModel
  participant B as PosBackupService
  participant R as Room/preferences
  participant F as SAF file
  U->>VM: export .btpbackup + password
  VM->>B: exportTo(uri,password)
  B->>R: snapshot in Room transaction + read preferences
  B->>B: serialize, bound size, encrypt
  B->>F: write encrypted bytes
  U->>VM: select backup + password
  VM->>B: restoreFrom(uri,password)
  B->>F: read bounded bytes
  B->>B: decrypt/unwrap + validate schema/size
  B->>R: preflight + transactional restore
  B-->>VM: RestoreSummary
~~~

### 7.10 D1 operational recovery — no R2

~~~mermaid
sequenceDiagram
  autonumber
  participant Owner as Owner trusted device
  participant GH as GitHub Actions
  participant CF as Cloudflare D1 REST
  participant D1 as Pinned Production D1
  participant Age as Local age archive + manifest
  participant T as Pinned TEST D1
  Owner->>GH: scheduled/manual Time Travel check
  GH->>CF: GET database identity/backend
  GH->>CF: GET current Time Travel bookmark
  CF-->>GH: pinned identity + production backend + bookmark
  Note over GH,D1: Read-only only. No SQL export, archive, restore or write.
  Owner->>CF: local read-only schema/migration/Child04/count/FK preflight
  CF->>D1: SELECT/PRAGMA exact 12-table validation
  Owner->>CF: explicit-confirmation data-only export
  CF->>D1: export exact 12 allowlisted tables (no_schema)
  D1-->>Owner: temporary signed download URL
  Owner->>Age: download to private temp, age-encrypt
  Age->>Age: SHA-256 manifest; remove plaintext/temp data
  Owner->>Age: retain encrypted archive + manifest locally
  Owner->>T: after separate approval, TEST-only restore
  T-->>Owner: verify manifest/schema/migrations/12 counts/FK
~~~

The scheduled/manual GitHub workflow checks only pinned Production identity, backend `production` and current bookmark. The local archive is owner-operated and is never uploaded to GitHub Actions artifacts or Cloudflare storage. The restore helper writes only to pinned TEST D1 after explicit approval. Bookmark availability is not an archive, restore, retention-window or RPO/RTO proof. Android `.btpbackup` remains a separate local POS backup.

### 7.11 App update

~~~mermaid
sequenceDiagram
  autonumber
  participant A as ActivationViewModel
  participant U as AppUpdateManager
  participant W as Worker version handler
  participant H as approved APK host
  participant OS as Android installer
  A->>U: checkForUpdate()
  U->>W: GET /version.json
  U->>W: GET /api/version
  W-->>U: identical five-field manifest
  U->>U: byte parity + schema + host + version validation
  U-->>A: Available / UpToDate / Unavailable
  A->>U: downloadAndVerify(manifest)
  U->>H: HTTPS GET APK, no redirects
  H-->>U: APK bytes
  U->>U: verify SHA-256, app id, version and signer
  U-->>A: verified APK file
  A->>OS: Android installer flow
~~~

Manifest bersumber dari Worker environment, bukan D1. Metadata yang hilang menghasilkan 503/unavailable, bukan fallback QA/debug.

## 8. Requirement → API → Kotlin → D1 → state → test

| Requirement | API/trigger | Kotlin/website caller | D1/local persistence | State boundary | Test evidence |
|---|---|---|---|---|---|
| Pricing/config/time | GET config | Website harga/beli; LicenseClockApi | D1 licence_config; Android grace cache DataStore | D1 vs DEFAULT_FALLBACK; clock independent | index.test, child-3-config, PublicLicenseConfigTest, LicenseManagerTest |
| Trial request | POST trial-request | ActivationViewModel; website beli | customers, verification_tokens, audit_log, email_outbox | API PENDING_VERIFICATION; UI ActivationFlowState; no trial entitlement yet | index.test, crypto tests, child-4-resend |
| Trial issue | GET verify + POST confirm | Browser; Android manual import | verification_tokens, customers, licenses, email_outbox, reminders_log, audit_log; DataStore after import | token PENDING→CONSUMED; Android TRIAL_ACTIVE only after import | trial-issuance/index/crypto tests; LicenseManagerTest |
| Resend | POST verification/resend and license/resend | ActivationViewModel | verification_tokens/licenses/email_outbox | 202 ACCEPTED is not delivery proof | child-4-resend, outbox, outbox-expiry |
| Activation lookup | POST license/check | ActivationViewModel via LicenseActivationApi | D1 customer/license/token, read-only | Service response not same as local LicenseState | index.test read-only; Android API envelope test |
| POS write gate | No Worker route | LicenseManager → FeatureGate → enforcing repository | DataStore/Keystore for license/clock; Room POS data | LicenseState + clockWriteReady, not payment state | LicenseManagerTest, LicenseFeatureGateTest, repository tests |
| Create paid order | POST /api/order | Website beli | customers, orders, config snapshot | orders.payment_state=PENDING | index.test, child-4-payments |
| Settle payment | Webhook + GET Status + order status | Midtrans/Worker; website status | webhook_events, orders, licenses, email_outbox, audit | PENDING→PAID; idempotent one license/order | child-4-midtrans, child-4-webhook-queue |
| Refund/chargeback | Webhook + GET Status | Midtrans/Worker | orders, webhook_events, audit_log | REFUNDED/CHARGEBACK/partial/manual review; separate from Android LicenseState | child-4-webhook-queue, child-4-payments, child-4-accounting |
| Order receipt | POST /api/order/status | Website beli; X-Receipt-Token | orders, licenses, email_outbox | Commercial payment state + delivery state | index.test receipt header-only; child-4-payments |
| Reminder | Cron 0 1 * * * | Worker scheduled | config, licenses, customers, orders, outbox, reminders_log | async enqueue/delivery, not local state refresh | reminders.test, child-4-resend, outbox.test |
| Admin | /api/admin/* | admin.astro/admin-console.js | admin_auth/sessions/audit + business tables | session+CSRF+TOTP; separate from license | child-3-admin, admin-console-contract, child-3-config |
| Clock recovery | admin issue + public redeem | Admin UI; LicenseClockApi/Manager | clock_recovery_tokens/audit; encrypted Android clock | one-time consume before local trusted-time update | LicenseManagerTest, clock API tests, admin contract |
| Local backup | No Worker API | SettingsViewModel/PosBackupService | Room/preferences + encrypted SAF file | Local data portability | PosBackupServiceRoundTrip, RestorePreflight, AllCollectionsRoundTrip |
| D1 backup | GitHub Actions | Owner workflow, no Android caller | 12 D1 tables + encrypted archive/manifest | TEST restore only | production-d1-backup.test, production-readiness.test |
| App update | GET version alias pair + APK GET | ActivationViewModel/AppUpdateManager | no D1; device internal update file | UpdateCheckResult/UpdateDownloadResult | VersionManifestValidatorTest, UpdateIntegrityTest, alias test |

## 9. Room lokal versus D1 komersial

### 9.1 Android Room

BerkahPosDatabase schema version **8** berisi 14 entity: StoreProfileEntity, CategoryEntity, ProductEntity, SalesTransactionEntity, TransactionItemEntity, InventoryPurchaseEntity, InventoryPurchaseItemEntity, OperatingExpenseEntity, InventoryAdjustmentEntity, SalesReturnEntity, SalesReturnItemEntity, QrisStatementBatchEntity, QrisStatementEntryEntity dan QrisReconciliationEntity.

Ini adalah katalog, persediaan, transaksi penjualan, pembelian, biaya, retur, statement QRIS dan rekonsiliasi. PosBackupService menserialisasi snapshot Room dalam transaction serta preference yang masuk payload, lalu menulis file terenkripsi melalui SAF.

### 9.2 Android LicenseDataStore

LicenseDataStore menggunakan Preferences DataStore dan Android Keystore untuk current license/archive dan clock state terenkripsi. Ini bukan salah satu dari 14 entity Room. LicenseManager.activate memverifikasi signed license lokal lalu menulis DataStore; requireAccess membaca ulang local license/clock.

### 9.3 D1 commercial data

D1 tidak menyimpan transaksi POS, transaction items, katalog, persediaan, HPP, pembelian, biaya atau laporan laba-rugi Room. D1 menyimpan identitas customer, order/price/payment state, lisensi, verifikasi, webhook, email, reminder, audit, config, admin dan recovery. Call-site Android licensing mengirim email/HWID/config/time/recovery fields yang diperlukan, bukan isi transaksi POS.

**Tidak ditemukan call-site yang mengunggah Room POS ke D1** pada source snapshot ini. Ini klaim source-scoped, bukan jaminan atas layanan eksternal yang dipilih sendiri pengguna melalui share/export.

### 9.4 Dua jenis backup

| Sifat | Android local backup | D1 Time Travel check | D1 local encrypted archive / restore |
|---|---|---|---|
| Data | Room POS + preference dalam payload | Point-in-time bookmark metadata only | Exactly 12 commercial/licensing D1 application tables; data-only export |
| Pemicu | User lewat Settings/SAF | Scheduled/manual GitHub Actions read-only check | Owner explicit manual operation on trusted local device; restore after separate approval |
| Format | `.btpbackup`, JSON BERKAH_POS_BACKUP; schema backup ≠ Room schema | Database identity/backend/current bookmark response | `.sql.age` plus SHA-256 manifest; no schema DDL or migrations in export |
| Enkripsi | AES-256-GCM; PBKDF2-HMAC-SHA256 dari passphrase user | Not an archive | age passphrase (default) or optional public recipient; plaintext cleanup |
| Restore target | Room pada perangkat | Not a restore operation | Pinned TEST D1 only |
| Caller | SettingsViewModel/PosBackupService | `.github/workflows/licensing-d1-backup.yml` | `local-production-d1-backup.mjs` and `restore-test-d1.sh` |
| Test evidence | Android instrumentation round-trip/preflight | `production-d1-rest.test.mjs` and Time Travel workflow run #5 | `production-d1-backup.test.mjs`, `production-d1-rest.test.mjs`; current Production archive/restore owner evidence still absent |

## 10. Gaps dan status yang belum dibuktikan

| ID | Gap / batas bukti | Status |
|---|---|---|
| G-01 | Android tidak memiliki enum Kotlin OrderPaymentState (identifier search 0 results). | SOURCE-VERIFIED ABSENCE; gunakan orders.payment_state Worker. |
| G-02 | Refund/chargeback memperbarui D1 order dan audit; tidak terlihat update ke license file yang sudah diimpor pada Android DataStore. | NOT DEMONSTRATED; automatic offline entitlement revocation belum dibuktikan. |
| G-03 | LicenseManager.requireAccess memakai local-only refresh; POST license/check adalah lookup eksplisit, bukan server gate tiap mutasi. | SOURCE-VERIFIED. Payment state D1 tidak otomatis menjadi Android LicenseState. |
| G-04 | `/api/version` and alias `/version.json` are sourced from Worker environment, not D1. | Source-verified; last HTTP 503 observation is historical, current live status and parity remain UNVERIFIED. |
| G-05 | Website CI #439 and #471 both SUCCESS; Android CI #1177 succeeds on source SHA `490e017…`; Cloudflare Pages and Workers Build on PR #106 succeeded. | CI/build evidence only; Worker active promotion/source mapping, live endpoints, transactions, inbox delivery, restore, signed release and devices remain unverified. |
| G-06 | Child 07 checkpoint PR #111 preserves 34 scenarios and recomputes 24 PASS/9 PARTIAL/1 NOT_RUN code-evidence statuses; all 34 acceptance statuses remain BLOCKED. Validator checks matrix/report structure only. | ACCEPTANCE BLOCKED until required staging/Production/device evidence exists. |
| G-07 | Production D1 migration run #12 verified migrations 0001–0005, finalizer, exactly 12 tables, singleton config and zero FK violations. | OWNER-VERIFIED migration/schema evidence only; not archive, restore or overall Production readiness. |
| G-08 | No-R2 design separates read-only D1 Time Travel identity/bookmark check, owner-local encrypted 12-table archive and TEST-only restore. Time Travel run #5 succeeded; current-schema local archive and approved TEST restore remain absent. | SOURCE-VERIFIED design + OWNER-VERIFIED bookmark; backup/restore acceptance remains OWNER-BLOCKED. |
| G-09 | Backup Android dan backup D1 adalah pipeline terpisah. | Source-verified; restore salah satunya tidak memulihkan yang lain. |
| G-10 | LicenseServiceStatus, LicenseClockStatus, ActivationFlowState, DeviceCondition, LicenseState dan orders.payment_state punya domain berbeda. | SOURCE-VERIFIED; jangan disatukan dalam satu lifecycle enum. |

### Bukti CI yang dipakai

- Website current main/source map `eb31866ca19d39f037470012dec2f002d00eb4d7`: [Website CI #471](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51350471344) SUCCESS. [Website CI #439](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51202798297) also SUCCESS on source SHA `e106e199…`.
- Cloudflare Pages check and Workers Build on PR #106 succeeded; Build ID `b892367b-a42f-46ae-9cca-369755ee7cb2`, Version ID `b984c9e4-d88b-4938-b981-bbf061b885b3`. Active Worker promotion, traffic and source SHA mapping remain UNVERIFIED.
- Production D1 migration #12 [run 51346723470](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51346723470) SUCCESS verifies migrations 0001–0005, finalizer, 12 tables, config and zero FK violations. D1 Time Travel check #5 [run 51295413670](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51295413670) SUCCESS checks pinned Production identity/backend/bookmark only.
- Android current main HEAD `43c5abea5070e21ffeaed8cf79a75490d08ff0da`; CI #1177 ran on source SHA `490e017b91de4236fe3ea8466a1f60a98e8b8b56` and passed quality/dependency jobs; signed job SKIPPED on push. [Android CI #1177](https://github.com/berkah-pos/btp/actions/runs/51191293419). Signed release, Play Store and physical-device testing are not proved.
- Core route tests: [worker/tests/index.test.mjs](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/worker/tests/index.test.mjs).
- Midtrans settlement/refund/chargeback/retry: [child-4-webhook-queue.test.mjs](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/worker/tests/child-4-webhook-queue.test.mjs), [child-4-payments.test.mjs](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/worker/tests/child-4-payments.test.mjs).
- D1 schema/backup/readiness: [production-d1-backup.test.mjs](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/worker/tests/production-d1-backup.test.mjs), [production-readiness.test.mjs](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/worker/tests/production-readiness.test.mjs).
- Android state/gate/update/local backup tests: LicenseManagerTest, LicenseFeatureGateTest, VersionManifestValidatorTest, UpdateIntegrityTest, PosBackupServiceRoundTripTest, PosBackupRestorePreflightTest dan PosBackupAllCollectionsRoundTripTest.

## 11. Status urutan Prompt 06 dan bukti terbaru

**Waktu pemeriksaan:** 23 Desember 2026. Bagian ini memisahkan source map, automated CI, Production operational evidence, dan owner acceptance.

### 11.1 Remediation dependency dan current source

- Website current `main` adalah `eb31866ca19d39f037470012dec2f002d00eb4d7`. Snapshot ini mencakup no-R2 recovery implementation PR #104 serta migration helper path guards PR #105; PR #106 menambahkan evidence dokumentasi.
- Current source inventory sudah memuat `WORKER_ROUTE_MANIFEST` tepat 25 entry dan D1 application allowlist tepat 12 table. `GET /version.json` merupakan alias `GET /api/version`, bukan entry route ke-26.
- Website CI #439 ([51202798297](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51202798297)) dan #471 ([51350471344](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51350471344)) keduanya SUCCESS. #439 adalah SUCCESS, bukan FAIL.
- Cloudflare Pages dan Workers Build checks pada PR #106 SUCCESS. Workers Build ID `b892367b-a42f-46ae-9cca-369755ee7cb2` dan Version ID `b984c9e4-d88b-4938-b981-bbf061b885b3` adalah build evidence; active promotion, active traffic dan source revision mapping masih UNVERIFIED.
- Android current `main` HEAD adalah `43c5abea5070e21ffeaed8cf79a75490d08ff0da`; Android CI #1177 run [51191293419](https://github.com/berkah-pos/btp/actions/runs/51191293419) sukses pada source SHA `490e017b91de4236fe3ea8466a1f60a98e8b8b56`. Signed release AAB job SKIPPED pada event push.

### 11.2 Acceptance 34 skenario — belum selesai

- Checkpoint acceptance terbaru terdapat pada PR #111. Matriks mempertahankan seluruh 34 requirement dan ID.
- Code evidence dihitung ulang dari source matrix: 24 PASS, 9 PARTIAL, 0 FAIL, 1 NOT_RUN. Ini classification coverage/evidence source, bukan percentage code coverage.
- Acceptance result tetap 0 PASS, 0 FAIL, 34 BLOCKED. Lima physical-device slots D1–D5 tetap BLOCKED.
- Validator `scripts/validate-child07-acceptance.mjs` memvalidasi jumlah/ID/field/status summary, device slots dan struktur report; ia tidak menjalankan staging, Production atau physical-device scenarios.
- Website CI #471 and the dedicated PR validation may validate document structure, not end-to-end outcomes.
- Scenario 20 keeps the original requirement. Its no-R2 sequence differentiates Time Travel bookmark, owner-local encrypted archive and TEST-only restore. The phrase “Daily encrypted D1 backup” versus a manual local archive cadence must be resolved by owner/SSOT; do not infer the requirement was changed.

### 11.3 D1 Production migration and recovery — separate proof

- Production D1 migration run #12 [51346723470](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51346723470) SUCCESS. It verifies migrations 0001–0005, guarded legacy-HWID finalizer, exactly 12 application tables, valid singleton `licence_config`, and zero FK violations. Do not rerun migration/finalizer.
- Time Travel check #5 [51295413670](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51295413670) SUCCESS. It verifies pinned Production identity, backend `production`, and current bookmark by read-only calls only.
- The scheduled/manual workflow does not export data. The owner-run local archive performs the explicit-confirmation 12-table data-only export, age encryption, SHA-256 manifest and plaintext cleanup on a trusted device; it is not a GitHub Actions artifact or Cloudflare object.
- Restore helper is pinned to TEST only and verifies manifest/checksum/schema/migrations/12 table counts/FK. No current-schema local Production archive or approved restore from that archive has been evidenced.
- Production backup run #4 [51199610950](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51199610950) is the retired R2-era workflow. Do not treat it as a current no-R2 workflow failure or revive R2 bucket/Object Lock/credentials/upload.
- Effective Time Travel retention, archive cadence, measured RPO and RTO remain OWNER-BLOCKED.

### 11.4 Release and runtime owner gates

- Version endpoint parity: the HTTP 503 observation on 23 December 2026 is historical. Current live HTTP status/body/header parity is UNVERIFIED until a fresh GET read-only check is performed against both URLs.
- Worker active revision/source mapping and `WORKER_VERSION` remain unverified/unknown; do not deploy only to change the marker.
- Owner Admin TOTP/session/recovery, Resend delivery, Midtrans Production, V2 key generation/provisioning, signing Environment/Play Console identity, staging Worker/D1/email/Midtrans Sandbox, and five Android 10–14 devices remain owner gates.

### 11.5 Decision

- **Source map:** COMPLETE for the 25 Worker route entries, 12 D1 application tables, website/Worker/Android call-sites, state boundaries, sequence flows and source/test references.
- **Migration evidence:** OWNER-VERIFIED for run #12 scope.
- **Time Travel bookmark:** OWNER-VERIFIED for run #5 scope.
- **Local archive/TEST restore:** IMPLEMENTED in source; operational acceptance BLOCKED.
- **Worker active promotion / live version endpoint:** UNVERIFIED.
- **34-scenario end-to-end acceptance:** 34/34 BLOCKED.
- **GO LIVE:** NO-GO until every applicable owner/staging/device gate has evidence.

No Production D1 query/export/restore/migration, provider payment/email, secret/config change, Worker deployment, key/signing action or physical-device test is authorized by this dependency map.

## 12. Kesimpulan dan langkah lanjutan

1. Gunakan WORKER_ROUTE_MANIFEST sebagai inventaris 25 method/path. Catat /version.json sebagai alias saja.
2. Gunakan migration 0001–0005 sebagai dasar schema final; jangan menghitung tabel legacy sebagai tabel tambahan.
3. Pertahankan empat domain state utama sesuai bagian 5. Tidak ada enum Kotlin `OrderPaymentState` yang perlu dipetakan; gunakan `orders.payment_state` pada sisi Worker.
4. Jangan klaim refund/chargeback otomatis mencabut signed license offline sebelum desain dan test lintas-device membuktikannya.
5. Jalankan acceptance eksternal pada staging/TEST yang diizinkan untuk provider/email/admin/clock; gunakan physical device matrix untuk import/update/backup. Tanpa environment atau bukti, tandai BLOCKED.
6. Dokumentasi ini tidak melakukan Production write, transaksi Midtrans, perubahan secret, deployment, atau D1 restore.

**Kesimpulan:** peta source 25 route Worker, 12 tabel D1, caller website/Android/admin/provider/cron, state boundaries, sequence flows, Room-vs-D1 data boundary dan requirement-to-test traceability sudah didefinisikan. Source/test evidence cukup untuk navigasi dan audit kode; end-to-end operational/Production acceptance tetap terpisah dan belum dinyatakan lulus.


## 13. Historical current-main refresh — Prompt 02 snapshot (24 December 2026)

### 13.1 Exact source baseline and current source references

This refresh was performed against the current `main` trees, not the 23 December snapshot above.

| Component | Current source / file | Current blob SHA or evidence |
|---|---|---|
| Website / Worker main | [Repository](https://github.com/berkah-pos/Berkahtigaputeri/tree/main) | `31dcf4c430766189604cc970e9842746fbfbe4af` |
| Android main | [Repository](https://github.com/berkah-pos/btp/tree/main) | `cf4493cacb1bf98d5ef1a806456954c5a8e14f02` |
| Worker router + manifest | [worker/src/index.ts](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/worker/src/index.ts) | `54801f9f6e28835c886862a8e820b8b253932b36` |
| Worker order/payment | [worker/src/payments.ts](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/worker/src/payments.ts) | `80c6fef73cf3e27e793cc71c8afb84b57a90063f` |
| Midtrans provider | [worker/src/midtrans.ts](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/worker/src/midtrans.ts) | `ade9fa7dc9962a2c44a93b3e26e71fbdfcf4e121` |
| Webhook event lifecycle | [worker/src/midtrans-events.ts](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/worker/src/midtrans-events.ts) | `af3e40134e09ec28bb81c1dce85bbb5563adaa65` |
| Trial issuance | [worker/src/trial-issuance.ts](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/worker/src/trial-issuance.ts) | `9616ae59bb0784217962ba752a2cf6b2df5b27f2` |
| Admin API | [worker/src/admin.ts](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/worker/src/admin.ts) | `de54e975db660721b9554515ed7c1366b5b6b879` |
| Mail outbox | [worker/src/outbox.ts](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/worker/src/outbox.ts) | `a5cd5f892845adfdc5d7b7b845db75107ffeed73` |
| Website checkout caller | [src/pages/beli.astro](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/src/pages/beli.astro) | `547fb66f9ba0a2252b6822df0c10849c0f5caeba` |
| Website prices + APK page | [src/pages/harga.astro](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/src/pages/harga.astro) | `3193de69f5593686aba0eca44f78da03652ff6ca` |
| Website checkout helpers | [src/scripts/sales-pages.js](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/src/scripts/sales-pages.js) | `2982300e45d513c73e0376a1724159cb7df55037` |
| Website Admin caller | [src/scripts/admin-console.js](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/src/scripts/admin-console.js) | `647f4dfa7d6428f744d9f77d9ab8c2e3a9051909` |
| Android activation API | [LicenseActivationApi.kt](https://github.com/berkah-pos/btp/blob/main/app/src/main/java/id/berkahtigaputeri/basicpos/data/licensing/LicenseActivationApi.kt) | `447f1bda7cd96177097a4b4de89a82ee674553e5` |
| Android clock/config API | [LicenseClockApi.kt](https://github.com/berkah-pos/btp/blob/main/app/src/main/java/id/berkahtigaputeri/basicpos/data/licensing/LicenseClockApi.kt) | `bb92e362f482570a9ea90a9ad939046dddb6e8c3` |
| Android state contracts | [LicenseModels.kt](https://github.com/berkah-pos/btp/blob/main/app/src/main/java/id/berkahtigaputeri/basicpos/domain/licensing/LicenseModels.kt) | `b68176547b6d6782ad02e6ad1f7565fd278c8412` |
| Android activation orchestration | [ActivationViewModel.kt](https://github.com/berkah-pos/btp/blob/main/app/src/main/java/id/berkahtigaputeri/basicpos/ui/licensing/ActivationViewModel.kt) | `f5fa1c95ce75a76c44542597cd150f5317e28acb` |
| Android release/update manager | [AppUpdateManager.kt](https://github.com/berkah-pos/btp/blob/main/app/src/main/java/id/berkahtigaputeri/basicpos/data/update/AppUpdateManager.kt) | `755074a15c0116e32fef26d715d017029c8f693c` |
| Android local POS boundary | [LicenseEnforcingPosRepository.kt](https://github.com/berkah-pos/btp/blob/main/app/src/main/java/id/berkahtigaputeri/basicpos/data/repository/LicenseEnforcingPosRepository.kt) | `80f62c18fca51ea2b2b357d50071d126d318ced6` |
| Android Room database | [BerkahPosDatabase.kt](https://github.com/berkah-pos/btp/blob/main/app/src/main/java/id/berkahtigaputeri/basicpos/data/local/BerkahPosDatabase.kt) | `9fad22931b5ee6974f82d26c67b6507825b95f03` |

The current route manifest was read directly from `worker/src/index.ts` and compared to the existing 25-row contract table in Section 3. All 25 method/path entries still match; no new route or undocumented route was added. The router also handles `GET /version.json` by calling the same `version()` function as `GET /api/version`; that alias is deliberately excluded from the manifest count.

### 13.2 Direct social-commerce sale and APK delivery — verified boundary

The approved commercial route is Indonesian social-commerce promotion/contact/order coordination, with the canonical app binary intended to be served from company-controlled HTTPS. The inspected repository does **not** identify a specific social platform as a first-party integration, nor does the Worker expose a social-platform order/webhook endpoint. The social-commerce portion is therefore a manual customer-acquisition/contact handoff, not an automated API edge. No platform or payment method has been inferred.

The existing website checkout is the only end-to-end paid licensing order flow found in current source:

1. A customer reaches the company website's `/beli/` page (which can also be linked from an approved social-commerce conversation).
2. The page loads public terms, prices and durations through `GET /api/config`. The displayed values are estimates when the response is not D1-backed; the Worker remains authoritative for price.
3. For a paid monthly/annual license, the browser sends `POST /api/order` with email, HWID, term and an `Idempotency-Key`. It does not send a price. Worker validation rejects client-supplied amount/price fields, snapshots price/duration/config from D1 and creates an order in `PENDING`.
4. Worker creates the Midtrans Snap transaction. Browser redirection to the provider is not proof of settlement.
5. Midtrans posts `POST /api/midtrans-webhook`. The Worker verifies the notification signature and durably records a normalized, deduplicated event. The async dispatcher/cron later calls Midtrans GET Status server-to-server and validates provider status, amount, currency, merchant and transaction identifiers before a paid transition.
6. After authoritative settlement, the Worker performs the payment/license transition and queues license and receipt email events in `email_outbox`. The website can read restricted order status using `POST /api/order/status` with the receipt token in `X-Receipt-Token`; the token is not accepted in the request body or query.
7. The license is supplied as a signed `.btplic` through the mail/outbox flow and may be exposed in the same checkout browser session when the order-status response is eligible. Android validates/imports that file locally. There is no Worker license-import endpoint.
8. The public app binary is a separate distribution dependency: `/harga/` fetches `/version.json` and `/api/version`, validates byte-for-byte response parity and the five-field Production manifest, then reveals the download button and QR only when valid. The APK URL itself comes from `apkUrl` in the Worker environment manifest.

The direct social-commerce channel does **not** appear in the above flow as a payment provider or order API. The current paid website flow is specifically Midtrans Snap. No additional manual-transfer, QRIS-provider, social checkout, payment-reconciliation or commission route is present in the 25-route Worker manifest; do not treat the Android POS's local QRIS records as license-sale settlement.

#### Direct sales and delivery sequence

```mermaid
sequenceDiagram
  autonumber
  actor Customer
  participant Social as Approved social-commerce channel (manual)
  participant Site as berkahtigaputeri.co.id /beli
  participant W as Licensing Worker
  participant D as Licensing D1
  participant M as Midtrans Snap / GET Status
  participant E as Email outbox
  participant Download as /harga + version manifest
  participant APK as Company HTTPS APK URL
  participant A as Android app

  Customer->>Social: Inquiry / product discovery / contact
  Social-->>Site: Manual handoff or website link (no social API)
  Customer->>Site: Open /beli and submit email + HWID + term
  Site->>W: GET /api/config
  Site->>W: POST /api/order + Idempotency-Key
  W->>D: Validate and persist customer/order PENDING + price snapshot
  W->>M: Create Snap transaction
  M-->>Site: Approved payment redirect
  M->>W: POST /api/midtrans-webhook
  W->>D: Verify signature; deduplicate/persist event
  W->>M: GET transaction status (server-to-server)
  M-->>W: Authoritative status and amount
  W->>D: PAID transition + license + receipt/outbox rows
  W->>E: Queue license and receipt
  E-->>Customer: Signed .btplic / receipt delivery
  Customer->>Download: Open /harga
  Download->>W: GET /version.json + GET /api/version
  W-->>Download: Identical five-field manifest or 503
  Download->>APK: Customer follows manifest apkUrl when valid
  APK-->>Customer: Signed APK bytes (availability not evidenced)
  Customer->>A: User-confirmed installation/import
  A->>A: Local entitlement/signature/device validation
```

#### Direct APK manifest contract and hosting evidence

| Edge / artifact | Source contract | Current evidence decision |
|---|---|---|
| Website page | `src/pages/harga.astro:loadManifest()` fetches both manifest URLs with `cache: no-store`; requires successful responses, byte-identical body, and a valid manifest before showing download link/QR. | Source exists. This is not proof that the page currently exposes a valid manifest. |
| QR helper | The pricing page passes only the encoded `apkUrl` to the external QR SVG service `api.qrserver.com`. | Optional QR-rendering dependency; not an order/payment API and not POS-data sync. |
| Worker manifest | `GET /api/version` and alias `GET /version.json` return `versionCode`, `versionName`, `apkUrl`, `sha256`, `releaseNotes`. No D1 table is read or written. | Source contract confirmed. |
| Required environment metadata | `PRODUCTION_VERSION_CODE`, `PRODUCTION_VERSION_NAME`, `PRODUCTION_APK_URL`, `PRODUCTION_APK_SHA256`, `PRODUCTION_RELEASE_NOTES`. | PR #133 / latest owner-supplied report records these five values absent on Versions 76 and 116 in that observed snapshot. No live endpoint call was performed for this map refresh. |
| URL policy | Worker requires HTTPS `berkahtigaputeri.co.id` with an `.apk` path. Android additionally rejects another host, non-HTTPS, unapproved port, user-info and redirects. | Policy/source checks exist; this does not prove the target object exists or is under company storage control. |
| Signed APK bytes | Android checks response length, SHA-256, package ID, versionCode, versionName, Production vs QA/debug metadata, and equality of downloaded signer certificate set with the installed Production app. | Client integrity contract exists; no signed candidate, final APK digest, live host artifact or physical install/update acceptance is claimed. |
| Hosting | Canonical target is company-controlled HTTPS under the approved company domain. | Actual APK object/service/bucket/path and current availability are **NOT EVIDENCED** in inspected source/evidence. Domain restrictions in code are not hosting proof. |

The `version()` handler fails closed with HTTP 503 when any of the five release metadata values is missing/invalid. This is the implemented source contract, not a newly performed live health check. The owner-supplied readiness record is the evidence for the current no-go snapshot; this task did not query Production, set variables, upload a Worker version, upload an APK or publish a download.

### 13.3 Current API edges: route inventory and caller boundaries

The full 25-row endpoint-level matrix remains in Section 3 and is still consistent with current `WORKER_ROUTE_MANIFEST`. This summary makes the current channel ownership explicit and avoids duplicating a second 25-row table.

| Method/path family | Current caller | Auth/header/idempotency boundary | State/data boundary and tests |
|---|---|---|---|
| `GET /api/config` | Website `beli.astro`, `harga.astro`; Android `HttpLicenseClockApi.fetchConfig()` and public purchase-config provider | Public GET; no body or admin session | Reads D1 `licence_config` through Worker config cache; no POS data. Worker `index.test.mjs`, `child-3-config.test.mjs`; Android `PublicLicenseConfigTest.kt`. |
| `POST /api/order` | Website `beli.astro` only; Android opens `/beli?email=...&hwid=...`, does not call this route directly | `Idempotency-Key` (16–128 permitted characters); normalized email, 64-hex HWID, MONTHLY/ANNUAL only; client price rejected | Reads config, writes `customers` and `orders` with price/config snapshot and hashed key/payload. Tests: `index.test.mjs`, `child-4-payments.test.mjs`. |
| `POST /api/midtrans-webhook` + async provider GET Status | Midtrans notification → Worker route + dispatcher/cron | Provider signature verification; unique/dedup event identity and server-side provider credentials; never trust browser redirect | Writes `webhook_events`; later updates `orders`, creates `licenses`, and queues `email_outbox` after authoritative status/amount checks. Tests: `child-4-webhook-queue.test.mjs`, `child-4-payments.test.mjs`. |
| `POST /api/order/status` | Website `beli.astro:readOrderStatus()` | Exact order ID body; receipt token only in `X-Receipt-Token`; no write | Read-only `orders`, `licenses`, `email_outbox` response; token hash/expiry validation. Test: `index.test.mjs`. |
| `POST /api/license/trial-request`, `GET /api/license/verify`, `POST /api/license/verify/confirm` | Website `beli.astro` / emailed verification page; Android activation request calls only trial-request | Email/HWID validation, one-time hashed token, expiry and non-enumerating responses; confirmation is explicit POST, not GET | `customers`, `verification_tokens`, `licenses`, `email_outbox`, `reminders_log`, `audit_log`; GET verify is read-only. Tests: `index.test.mjs`, `child-4-resend.test.mjs`, trial issuance code and Worker crypto tests. |
| `POST /api/license/verification/resend`, `/api/license/check`, `/api/license/resend` | Android `HttpLicenseActivationApi` / `ActivationViewModel` | Exact email/HWID payload; rate limiting/non-enumerating responses; no admin cookie | Check is read-only. Resends create or enqueue verification/license mail. Tests: Android `LicenseActivationApiEnvelopeTest.kt`; Worker `index.test.mjs`, `child-4-resend.test.mjs`, `outbox.test.mjs`. |
| `POST /api/license/clock-recovery/redeem` | Android `HttpLicenseClockApi.redeemClockRecovery()` / `LicenseManager` | Exact token + email + HWID; hashed one-time token, expiry/replay guard | Reads and atomically consumes `clock_recovery_tokens`, writes audit; returns server time for encrypted local clock update. Tests: Worker `admin-console-contract.test.mjs`; Android `LicenseManagerTest.kt` and clock/API contract tests. |
| `GET /api/version` and `GET /version.json` | Website `harga.astro`; Android `AppUpdateManager` | Public GET; no D1 auth | Environment-only five-field Android release manifest; no D1 writes. Tests: Worker `index.test.mjs`; Android `VersionManifestValidatorTest.kt`, `UpdateIntegrityTest.kt`. |
| `/api/admin/*` routes (enroll/login/logout/licenses/resend/HWID reset/clock recovery/audit/monitoring/config) | Website `admin.astro` + `admin-console.js` only | Server-side admin session; CSRF on state-changing requests; password/TOTP reauthentication for protected actions; enrollment is one-time | Reads/writes commercial/admin tables only; no POS DB access. Tests: `admin-console-contract.test.mjs`, `child-3-admin.test.mjs`, `child-3-config.test.mjs`. |

Other read-only/API semantics from the current router remain as recorded in Section 3: allowed CORS origin is not authentication; wrong method on a known path produces 405; unknown path produces 404; JSON body parsing is bounded and selected handlers enforce exact keys. No route accepts a POS products, inventory, sales, transaction, cashier activity or report payload.

### 13.4 Android app runtime and local-only POS workflow

Android runtime has three separate network-facing concerns and one local operational domain:

| Concern | Caller and remote path | Local effect / state |
|---|---|---|
| Public license config and trusted server time | `HttpLicenseClockApi`: GET `/api/config`; Android public config provider also reads the same route | Config may be cached for display. Worker returns server time and public license parameters; it is not a remote POS-data store. |
| License activation/status | `HttpLicenseActivationApi`: POST `/api/license/trial-request`, `/api/license/verification/resend`, `/api/license/resend`, `/api/license/check` | Sends only license-request identifiers (normalized email/HWID and flow payload). License content is received separately and imported locally. |
| Clock recovery | `HttpLicenseClockApi`: POST `/api/license/clock-recovery/redeem` | One-time owner-authorized recovery result advances the encrypted local trusted clock; no POS rows are sent. |
| App update | `AppUpdateManager`: GET `/version.json` and GET `/api/version`; then GET the validated manifest `apkUrl` | Download staged in app-private storage; digest, package, version and signer continuity checked before user-confirmed Android installer flow. |
| POS operations | Room/SQLite `BerkahPosDatabase` through `PosRepository` / `LicenseEnforcingPosRepository` | Products, categories, store profile, purchases, stock/loss, checkout, sales/returns, expenses, local QRIS statements/reconciliation, reports and backup remain on device. No Worker/API path uploads or persists these records. |

The Android app's `PurchaseViewModel` is a local stock-purchase workflow calling `PosRepository.recordPurchase()`; it is not a web license order or a call to `POST /api/order`. The repository wrapper checks local entitlement before selected writes and delegates the operation to local repositories. License access is evaluated from the imported signed license, Ed25519 verification, HWID and encrypted trusted clock; ordinary POS access does not require a Worker round trip. This preserves the offline-first/local-only product boundary.

#### App runtime and local-data boundary sequence

```mermaid
sequenceDiagram
  autonumber
  participant UI as Android Compose UI
  participant VM as ActivationViewModel
  participant API as Worker API
  participant LM as LicenseManager
  participant Store as DataStore + Android Keystore
  participant POS as PosRepository
  participant Room as Room / SQLite

  UI->>VM: Request trial / resend / check status
  VM->>API: POST license route (email + HWID)
  API-->>VM: Service envelope/status (no POS payload)
  UI->>LM: Refresh/import signed .btplic
  LM->>Store: Verify and persist local license + trusted clock
  UI->>POS: Checkout / stock / expense / report
  POS->>LM: requireAccess(feature) from local entitlement
  POS->>Room: Local read/write
  Note over POS,Room: POS operational data remains on device; no Worker sync
```

App update is independent of license activation: `AppUpdateManager` reads the manifest endpoints, refuses redirects/other hosts, requires `versionCode` greater than the installed version, verifies downloaded bytes and signer continuity, and launches Android's installer only after the user action. The source implementation is not physical-device acceptance.

### 13.5 Distinct state domains — no cross-enum collapse

| State domain | Canonical owner | States/meaning | What it does not mean |
|---|---|---|---|
| `LicenseState` | Android `LicenseModels.kt` / `LicenseManager` | `NOT_FOUND`, `TRIAL_ACTIVE`, `ACTIVE`, `EXPIRED_GRACE`, `EXPIRED`, `INVALID`, `CLOCK_TAMPERED`. | Not an order-payment state or a web checkout status. Compatibility aliases are not additional enum values. |
| `ActivationFlowState` | Android `LicenseModels.kt` / `ActivationViewModel` | `PENDING_VERIFICATION`, `TRIAL_ALREADY_USED`. Flow progress / UI response categories only. | Not entitlement validity, device state, or payment settlement. |
| `DeviceCondition` | Android `LicenseModels.kt` / `LicenseManager` | `HWID_UNAVAILABLE`. | Not an independent LicenseState or OrderPaymentState. |
| `OrderPaymentState` | Worker D1 `orders.payment_state` | `PENDING`, `PAID`, `EXPIRED`, `CANCELLED`, `DENIED`, `REFUNDED`, `CHARGEBACK`, `PARTIAL_REFUND`, `PARTIAL_CHARGEBACK`, `NEEDS_MANUAL_REVIEW`. | No Kotlin enum with this name was found in current Android `main`; do not map it into `LicenseState`. Legacy `orders.payment_status` is a separate compatibility column. |
| `DistributionReleaseState` | Documentation/evidence track only; source code does not define a runtime enum/class with this name | Track the independent direct-APK evidence gates from [Direct APK Distribution Readiness Ledger](https://github.com/berkah-pos/Berkahtigaputeri/blob/docs/direct-apk-readiness-ledger-20261224/docs/DIRECT_APK_DISTRIBUTION_READINESS.md) / [PR #137](https://github.com/berkah-pos/Berkahtigaputeri/pull/137): source-configured identity; internal version ledger; signing continuity; signed APK + digest; company HTTPS hosting; manifest; install/update; customer support; Prompt 11 policy; D1–D5 devices. | Not a production application enum, customer entitlement or Worker payment state. Overall direct distribution remains NO-GO in that open PR; it must not be marked published/ready from source code alone. |

The direct-APK evidence statuses are carried from PR #137 without merging it or changing its gates. Current ledger records: Application ID source-configured; internal monotonic version ledger not established; signing identity specified but release-unverified; signed APK/SHA not evidenced; canonical APK hosting not evidenced; manifest not ready in the last owner snapshot; installation/update code exists but device acceptance not provided; customer handoff docs partial; Android Developer Verification is Prompt 11; D1–D5 not provided.

### 13.6 D1 schema and persistence boundary — current migration chain

The current committed migration chain remains `0001` through `0005`; migration 0005 only adds `orders.order_payload_hash`, `orders.refund_at` and its partial index. Migration 0004 renames legacy `trial_verifications` to `verification_tokens`, renames `reminders` to `reminders_log`, adds the final admin/payment/clock tables, and removes transient tables in the finalization flow. The final 12 application tables remain:

1. `customers`
2. `orders`
3. `licenses`
4. `verification_tokens`
5. `reminders_log`
6. `audit_log`
7. `licence_config`
8. `admin_auth`
9. `webhook_events`
10. `admin_sessions`
11. `email_outbox`
12. `clock_recovery_tokens`

| SQL source | Purpose / count effect |
|---|---|
| [0001_initial.sql](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/worker/migrations/0001_initial.sql) | Establishes the initial customer/order/license/verification/outbox/reminder/rate-limit schema. Contains legacy tables that are later renamed/removed. |
| [0002_email_outbox_delivery_metadata.sql](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/worker/migrations/0002_email_outbox_delivery_metadata.sql) | Adds verification/outbox metadata; no new table. |
| [0003_midtrans_checkout.sql](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/worker/migrations/0003_midtrans_checkout.sql) | Adds Snap/order/receipt fields and a temporary receipt_tokens table, subsequently removed in the final schema. |
| [0004_child3_config_admin.sql](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/worker/migrations/0004_child3_config_admin.sql) | Adds Admin/config/webhook/clock structures, renames verification/reminder tables and removes transient legacy tables per the migration/finalizer sequence. |
| [0005_child04_payload_hash_refund_timestamp.sql](https://github.com/berkah-pos/Berkahtigaputeri/blob/main/worker/migrations/0005_child04_payload_hash_refund_timestamp.sql) | Adds order payload digest/refund timestamp; no new table. |

Production migration run [51346723470](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51346723470) remains the preserved **PASS** for its documented scope (0001–0005, 12 application tables, valid config singleton, guarded finalizer and zero FK violations). This prompt did not run or repeat any migration, export, restore, Time Travel or recovery operation.

### 13.7 Requirement → channel/caller → API → table/state → test matrix

| Requirement / capability | Channel or caller | API / local action | Table/state affected | Source test evidence |
|---|---|---|---|---|
| Public pricing and trial terms | Website `harga.astro`, `beli.astro`; Android public config provider | GET `/api/config` | Read `licence_config`; no POS table | Worker `child-3-config.test.mjs`, `index.test.mjs`; Android `PublicLicenseConfigTest.kt` |
| Trial request and verification | Website form / Android ActivationViewModel | POST `/api/license/trial-request`; GET `/api/license/verify`; POST `/api/license/verify/confirm` | `customers`, `verification_tokens`, `licenses`, `email_outbox`, `reminders_log`, `audit_log`; `ActivationFlowState` separate from resulting `LicenseState` | Worker `index.test.mjs`, `child-4-resend.test.mjs`, crypto/trial issuance tests; Android `LicenseActivationApiEnvelopeTest.kt`, `LicenseManagerTest.kt` |
| Paid license order | Website `beli.astro`; social-commerce only as manual link/contact handoff | POST `/api/order` with `Idempotency-Key` → Midtrans Snap redirect | `customers`, `orders.payment_state=PENDING`; commercial order, not POS sale | Worker `child-4-payments.test.mjs`, `index.test.mjs` |
| Confirm payment / create paid entitlement | Midtrans webhook + Worker async dispatcher | POST `/api/midtrans-webhook` then provider GET Status | `webhook_events`, `orders`, `licenses`, `email_outbox`; only verified status may set PAID | Worker `child-4-webhook-queue.test.mjs`, `child-4-payments.test.mjs` |
| Customer receipt/order status | Website checkout tab | POST `/api/order/status` with `X-Receipt-Token` | Read `orders`, `licenses`, `email_outbox`; no transition | Worker `index.test.mjs` |
| Signed APK discovery/download | Website `harga.astro`; Android `AppUpdateManager` | GET `/version.json` + GET `/api/version`; then HTTPS GET from manifest `apkUrl` | Worker environment metadata only; no D1 or POS state | Worker `index.test.mjs`; Android `VersionManifestValidatorTest.kt`, `UpdateIntegrityTest.kt` |
| Android license-state determination | Android ActivationViewModel + LicenseManager | Import signed `.btplic` locally; optional Worker check/config/recovery APIs | DataStore/Keystore + local `LicenseState`; no POS upload | Android `LicenseManagerTest.kt`, `LicenseFeatureGateTest.kt`, `LicenseActivationApiEnvelopeTest.kt` |
| App update | Android `AppUpdateManager` | Manifest compare → APK checksum/package/version/signer verification → user-confirmed installer | `DistributionReleaseState` documentation gates; installed app version only after user install | Android `VersionManifestValidatorTest.kt`, `UpdateIntegrityTest.kt` |
| Owner administration | Website Admin Console | `/api/admin/*` session/CSRF/TOTP contracts | `admin_auth`, `admin_sessions`, `audit_log`, `licence_config`, `licenses`, `email_outbox`, `webhook_events`, `clock_recovery_tokens` as applicable | Worker `admin-console-contract.test.mjs`, `child-3-admin.test.mjs`, `child-3-config.test.mjs` |
| POS sales, inventory, cashier and reports | Android Compose screens → PosRepository | Local repository/Room operations only; no Worker endpoint | Local Room schema and DataStore license gate; no D1 tables | Android Room/repository/domain tests and `LicenseFeatureGateTest.kt`; no remote POS API exists in current Worker route manifest |

### 13.8 Current CI and evidence boundaries

- Website current-main CI [51506964703](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51506964703) is recorded SUCCESS in Issue #134 and is consistent with this documentation-only map refresh.
- Android main CI [51488817461](https://github.com/berkah-pos/btp/actions/runs/51488817461) is recorded SUCCESS for the quality/strict-dependency scope; the signed candidate job was **SKIPPED**, not PASS, and this is not a signed APK or device acceptance.
- Website PR #133 (Production readiness report), #136 (prompt archive), and #137 (direct APK readiness ledger) remain distinct open evidence branches; Android PR #164 is the Android prompt-reference change. This map update does not modify or duplicate those PRs.
- Historical dependency-map PRs/branches were inspected before editing. The map source already existed on Website `main`; no active dependency-map branch was found. This change updates that canonical document rather than creating a parallel map.
- Open-PR evidence remains evidence even while unmerged. No PR was merged by this prompt.

### 13.9 Corrected readiness interpretation and explicit non-actions

The older 23 December status prose in Sections 10–12 must not be copied as the current gate decision. The current Issue #134 register and the 24 December readiness report take precedence:

| Gate | Current preserved status |
|---|---|
| Production 12-table archive + authorized TEST restore | `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY` — link original evidence only; no rerun. |
| D1 Time Travel retention/archive cadence/measured RPO/RTO | `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY` — no repeat configuration or drill. |
| Ed25519 V2 provisioning/validation | `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY` — no key generation/rotation/activation. |
| Deployed staging E2E acceptance | `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY` — no redeploy/retest. |
| Production D1 migration | **PASS**, run [51346723470](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51346723470), exact 0001–0005/12-table/config/finalizer/FK scope; no rerun. |
| Direct APK / customer release | **NO-GO for broad rollout**; no signed APK/digest/canonical hosted APK/physical-device acceptance established in the current evidence. |
| Worker Version 76 routing | Owner-supplied snapshot identifies Version 76 at 100%; retain provenance as an owner-supplied time-bound record, not a new live check. |
| Version 116 promotion | **NO-GO** in the latest owner-supplied report because the five release manifest values were absent in that snapshot. No Worker upload/promotion or manifest mutation was performed. |
| Admin/TOTP/Resend/Midtrans Production acceptance | Not evidenced in the inspected report; source/tests do not substitute for live acceptance. |
| Physical devices D1–D5 | `NOT_PROVIDED`; no physical-device test was performed or inferred. |
| Android Developer Verification | Separate **Prompt 11** research/policy dependency only; no registration/account/payment/identity submission or bypass was performed. |

**Data and operational guardrails preserved:** the website/Worker D1 remains commercial/licensing/admin/ops metadata only. Android POS products, stock, sales, transactions, cashier activity, QRIS records/reconciliation, expenses and reports remain local-only. There is no POS data upload/sync route in the current Worker manifest or in the Android network callers inspected for this map.

No Production request, D1 write/query/export/restore/migration, RPO/RTO operation, key operation, staging deployment/retest, live payment, email delivery, signing dispatch, APK publication/hosting, Worker upload/promotion, traffic change, physical-device action or merge was performed in this prompt.

**Conclusion:** current-main source mapping is refreshed and the two business/application flows are explicitly separated. Source/test contracts are traceable; the manual social-commerce handoff and the actual signed-APK host/artifact remain evidence gaps, not guessed implementation. The next readiness actions are the separately scoped prompts and owner-controlled release gates, not a repeat of any completed Production work.

---

## 14. Current-main reconciliation — Prompts 01, 02 and 07 — 26 December 2026

### 14.1 Exact canonical baseline

| Component | Verified current baseline |
|---|---|
| Website / Worker | `berkah-pos/Berkahtigaputeri` main `dcb3ae15a25addd87da56d6a0cb72f5748a64d7d` |
| Android | `berkah-pos/btp` main `d2a84b4dbf2f7a03c7ba5f3004c500add8844318` |
| Worker router | `worker/src/index.ts` blob `407e5b936367d86a66e8f098869650068a17090a`; manifest lines 644–677 |
| Route-count regression | `worker/tests/index.test.mjs` blob `6bd6b90b36ae9c330a283fbed1a4990472c273ba`; test lines 70–85 asserts 33 unique entries |
| Admin policy implementation / UI | `worker/src/admin.ts` blob `6ddcdcd99eb5e08706a32e891fd86cd76b7458a0`; `src/scripts/admin-console.js` blob `8f1e610653a42f6d93f783ec6ff6e96f2a77e8c0` |
| Policy lifecycle tests | `policy-api.test.mjs` blob `58023ac55f93166efb28e0c7676ca21e37744a2d`; schema test blob `0dffe39e21e23e91583f9657605dbbcec3f7d54c` |
| Trial snapshot fix | `worker/src/trial-issuance.ts` blob `08b0f4b7cdc87e372e33159d6ecc13352df674fb`; Prompt 16 PR #189 is merged |
| Android release ledger | `release/version-ledger.properties` blob `936e3270ca24ed9481fcfb1df223238c0ef0a626` |

The route inventory is **33** method/path entries. The eight new Admin policy endpoints are rows 26–33 in Section 3. `GET /version.json` is an alias of `GET /api/version`, not a manifest entry. The route inventory test explicitly asserts length 33, uniqueness and inclusion of all eight policy endpoints. This corrects the previous 25-route snapshot; it does not add or invent runtime routes.

### 14.2 Commerce, activation and local POS boundaries

- Indonesian social-commerce discovery and customer contact are a manual handoff. No first-party social-platform order, payment or webhook route is identified in current source.
- The website paid-license checkout uses `POST /api/order` with Idempotency-Key, Worker price/config snapshots and Midtrans Snap. Provider redirect is not settlement; the Worker webhook/async GET Status path is authoritative. Receipt/license email follows durable outbox state.
- Trial activation is separate from paid order: request-time snapshots are persisted in verification_tokens, a one-time email verification is confirmed, and signed .btplic content is imported locally by Android.
- The public APK manifest is environment-backed through `/api/version` and alias `/version.json`; the release ledger and company HTTPS object are separate distribution dependencies. No current signed Production APK or hosted object was verified in this checkpoint.
- Android POS products, stock, sales, transactions, cashier activity, purchases, expenses, QRIS statements/reconciliation and reports stay in Room on device. No Worker route accepts or persists those records.

### 14.3 Versioned policy-control-plane lifecycle

Current source/tests cover this sequence. Admin policy handlers use the existing Admin session; state-changing POST requests use CSRF; sensitive price/trial changes require password/TOTP step-up.

```mermaid
sequenceDiagram
  autonumber
  actor Owner as Authorized Admin
  participant UI as Admin Console
  participant W as Licensing Worker
  participant D as Licensing D1
  participant C as UTC cron
  Owner->>UI: Read active revision and history
  UI->>W: GET policies + GET history
  W->>D: Read active pointer, immutable snapshots/events and compatibility config
  D-->>W: Current revision N and verified snapshot
  Owner->>UI: Edit typed policy values
  UI->>W: POST validate
  W-->>UI: Normalized changes; no write
  UI->>W: POST preview
  W->>D: Read current revision/config
  W-->>UI: side_effects=false, expected N and deterministic diff
  Owner->>UI: Confirm reason and Apply
  UI->>W: POST apply + expected_revision + idempotency_key
  W->>D: Atomic N+1 revision/event/config/pointer/audit batch
  W-->>UI: New revision and snapshot checksum
  opt schedule
    Owner->>UI: Schedule future canonical UTC effective time
    UI->>W: POST schedule
    W->>D: Append scheduled revision/event/audit; active N stays
    C->>D: At or after due UTC boundary, CAS and activate once
    D-->>C: Atomic compatibility config + active pointer + ACTIVATED event
  end
  opt rollback
    Owner->>UI: Preview historical snapshot and Apply
    UI->>W: POST apply with rollback_from_revision_id
    W->>D: Append N+2 ROLLBACK_CREATED revision; keep earlier history
  end
  UI->>W: GET history
  W-->>UI: Immutable revisions/events and verified checksums
```

**Schema boundary:** migrations 0001–0005 are the active, previously validated 12-table commercial/licensing schema. `worker/staged-migrations/0006_immutable_policy_revisions.sql` adds `policy_revisions`, `policy_revision_events` and `policy_active_revisions` as a 15-table target. Migration 0006 remains staged only and is not in the active migration chain or applied to remote TEST/Production by this work. `policy-api.test.mjs` and `policy-revision-schema.test.mjs` use in-memory SQLite; their PASS does not equal remote TEST acceptance.

The feature-flag endpoint returns a code-owned registry that is intentionally empty. Unknown flags fail closed. `trial_enabled` is part of the versioned licensing policy, not a generic feature flag; Android POS behavior cannot be remotely toggled.

### 14.4 Prompt 16 trial snapshot semantics — already completed; preserve PASS

Prompt 16 is not an outstanding task. [PR #189](https://github.com/berkah-pos/Berkahtigaputeri/pull/189) merged with source head `f15fe6a7953eaec34d13a0f7ba8d7dd2e0ed8636` and merge commit `7690dd6e66422be7364c6395b77577594902e856`. It persists accepted trial_days_snapshot at request time, confirms using the accepted snapshot rather than re-reading current trial_days, preserves snapshots on resend, fails closed/audits legacy pending NULL or invalid snapshots, and fixes the trial license INSERT mapping. Regression tests cover policy changes, trial disablement after acceptance, resend, replay, concurrency, expiry, legacy NULL/invalid rows and LIVE grace semantics. Final PR-head Website CI `51770856745` and PR validation `51770856697` both passed. Current main includes the implementation; no repeat or migration is needed.

### 14.5 Current CI and operational evidence

| Gate | Exact evidence | Result and scope |
|---|---|---|
| Website / Worker current-main CI | [Run 51844407016](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51844407016) | **SUCCESS** — security-policy validation, locked install, dependency audit, Astro build and check:site (site acceptance + Worker tests). |
| Cloudflare Pages exact-main check | [Check 160282566595](https://github.com/berkah-pos/Berkahtigaputeri/runs/160282566595) | **SUCCESS** — build `b6651ccd-18bd-48bf-b452-846e44c5e128`. |
| Workers Build exact-main check | [Check 160282435770](https://github.com/berkah-pos/Berkahtigaputeri/runs/160282435770) | **SUCCESS** — build `85e5e6eb-98a3-463c-8891-5bd95e6c2ceb`; not proof of active version, promotion or traffic. |
| Android current-main CI | [Run 51701682544](https://github.com/berkah-pos/btp/actions/runs/51701682544) | **SUCCESS** — unit/lint/release-bundle and strict dependency verification; signed candidate job **SKIPPED**, not PASS. |
| Android QA Clean-Install Preview | [Run #37 / 51701815006](https://github.com/berkah-pos/btp/actions/runs/51701815006) | **SUCCESS** — Android 10/API 29 emulator clean install and first launch only; not a customer-signed APK or five-device acceptance. |
| Production D1 migration | [Run 51346723470](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51346723470) | **PASS — exact prior scope only:** migrations 0001–0005, 12 application tables, config/finalizer and zero FK violations. Do not repeat. |

### 14.6 Prompt 01 discrepancy and readiness matrix

| Gate | Preserved status | Proof class / validity | Next action |
|---|---|---|---|
| Website/Worker source and CI | **PASS — source/CI scope** | Agent-verified current main SHA `dcb3ae15a25addd87da56d6a0cb72f5748a64d7d`; CI 51844407016; Pages and Workers Build checks SUCCESS for the same commit. | No extra build required for this source snapshot; active Worker traffic is not inferred. |
| Android source and CI | **PASS — source/CI scope** | Agent-verified current main SHA `d2a84b4dbf2f7a03c7ba5f3004c500add8844318`; CI 51701682544. Signed job SKIPPED. | Preserve; do not dispatch signing for evidence. |
| Worker API route inventory | **PASS — 33 unique routes** | Agent-verified manifest and explicit `index.test.mjs` assertion within current Website CI. Previous 25 count is corrected. | Maintain this source-derived inventory on future route changes. |
| Prompt 13–18 policy source lifecycle | **PASS — source/in-memory CI only** | Worker policy API, Admin UI, immutable snapshot/CAS/scheduling/rollback and regression tests present. Migration 0006 is staged only. | Remote TEST lifecycle remains separate; no claim of TEST/Production acceptance. |
| Prompt 16 trial snapshots | **PASS — merged PR #189** | Request-time snapshot persistence, confirmation/resend semantics, legacy NULL fail-closed/audit and in-memory regression tests. | No repeat. |
| Production D1 migration | **PASS — exact scope** | Run 51346723470 verifies 0001–0005, 12 tables/config/finalizer/FK. | Preserve; no migration rerun. |
| Production encrypted archive + authorized TEST restore | `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY` | Owner-confirmed; original evidence links remain to be reconciled. | Link original evidence only; no new export/restore. |
| Time Travel retention/cadence/measured RPO/RTO | `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY` | Owner-confirmed; not expired merely by this report. | Link original evidence only; no drill/configuration repeat. |
| Ed25519 V2 provision/validation | `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY` | Owner-confirmed. | Link public fingerprint/shared-vector evidence only; no key operation. |
| Deployed staging E2E | `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY` | Owner-confirmed Issue #134 comment 8029521563; missing per-row links are a documentation gap, not proof of non-execution. | Reconcile original deployment/run/report references; do not redeploy or repeat provider flows. |
| Remote TEST policy-15 lifecycle | **NOT_EXECUTED** | No remote TEST apply N+1 → runtime read → rollback N+2 → history acceptance was executed. Staged migration 0006 is not applied by this work. | Requires separately approved TEST-only operation when prerequisites are satisfied. |
| Active Worker version / traffic | **NOT REVERIFIED on 26 December** | Version 76 at 100% remains a historical owner-supplied snapshot; Workers Build is not active deployment proof. | Use read-only evidence only if release freshness requires it; no promotion/traffic action. |
| Admin/TOTP/session live acceptance | **NOT EVIDENCED** | Source and automated tests exist; no owner credential or live Admin session was used. | Owner performs any separately required acceptance; never share credentials/TOTP. |
| Real email delivery / Midtrans Production | **NOT EVIDENCED** | Adapter/provider logic and tests are not real send/settlement evidence. | Owner-only acceptance if required; no provider operation performed. |
| Direct signed APK distribution | **BLOCKED — release artefact/hosting ledger unconfirmed** | Version ledger has `distribution_history_confirmed=false` and blank `next_approved_version_code`; signed APK, signer digest and company HTTPS APK object are not verified. | Owner supplies/approves the internal monotonic version code and historical release reference when release is intended. No Play Console. |
| Google Play / Play Console | **NOT REQUIRED** | Owner-selected distribution is direct signed APK through Indonesian social-commerce contact and company HTTPS. | Android Developer Verification remains a separate Prompt 11 policy gate. |
| Full D1–D5 device acceptance | **NOT PROVIDED** | Limited owner install/navigation/Demo Mode evidence and QA emulator evidence are not the full five-device matrix or all app feature acceptance. | Only genuinely untested product flows need future evidence; do not repeat installation already completed. |

### 14.7 Explicit non-actions and conclusion

No Production or remote TEST D1 query/write/migration/backup/restore/reset; no RPO/RTO drill; no secret/key operation; no live Admin credential/TOTP; no payment/email/provider operation; no APK signing/publication/hosting; no physical-device action; no Worker upload/promotion/rollback/traffic change; no browser automation; no PR merge.

Prompts 01/02/07 current-main reconciliation is **PASS for the verified source/evidence delta**: both main SHAs are refreshed, the 33-route discrepancy is corrected, the policy and licensing flows are mapped to actual source/tests, Child 07 scenario 34 now matches the route manifest, and historical completion states remain intact. This does not change the overall Production **NO-GO / BLOCKED** decision.

## 15. Child 07 current-main evidence reconciliation — 26 December 2026

This section supersedes the stale repository/CI snapshot in Section 14. It updates source pointers without reclassifying the full 34-row matrix and without repeating owner-confirmed operations.

### 15.1 Canonical source and CI baseline

- Website/Worker `main`: [`dc0c3cf375ecbd673b9464044a27d70fa3dd3a61`](https://github.com/berkah-pos/Berkahtigaputeri/commit/dc0c3cf375ecbd673b9464044a27d70fa3dd3a61). Website CI [51880236377](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51880236377) passed 49 site tests and 235 Worker tests. Cloudflare Pages check 160400360977 and Workers Build check 160397692675 succeeded; Workers Build ID `f7e484f0-c53d-4434-a6dd-fac6aeb07bbd`. Active Worker promotion, traffic allocation and source SHA mapping are not verified by these checks.
- Android `main`: [`a6601a22194a9cfde8e51c1ce2a602664e48a8c6`](https://github.com/berkah-pos/btp/commit/a6601a22194a9cfde8e51c1ce2a602664e48a8c6). Android CI [51875107201](https://github.com/berkah-pos/btp/actions/runs/51875107201) passed on source SHA `678c67fcb13763e3a88190f368ae1b1802bb1f97`; the only later main delta is the release-prompt documentation file. Signed direct-APK job 160386401867 was skipped. Historical QA Preview 51701815006 ran on d2a84b4 and proves Android 10/API 29 emulator clean install/first launch only.
- Route inventory remains 33 unique Worker method/path entries; `GET /version.json` is an alias, not a separate route.

### 15.2 Requirement-to-source/test traceability updates

| Scenario | Current source / test | Current-main evidence | Acceptance boundary |
|---:|---|---|---|
| 2 — signed APK | Android release workflow and release identity/signing gates | Android CI 51875107201 successful quality scope; signed APK job 160386401867 skipped | No signed Production APK/signer/manifest/D1–D5 evidence; source remains NOT_RUN |
| 20 — archive/restore | Worker no-R2 archive/restore helper and migration/Time Travel checks | Historical migration #12 and Time Travel #5 retain their exact scopes; owner confirms archive, authorized TEST restore, retention/cadence/RPO/RTO completed | Owner-complete evidence link reconciliation only; source PARTIAL and acceptance BLOCKED pending row references/SSOT cadence traceability |
| 22 — pricing / checkout gating | `src/pages/harga.astro`, `src/scripts/sales-pages.js`, `scripts/tests/sales-pages.test.mjs` | Current Website CI 51880236377, 49 site + 235 Worker tests | Source PASS; no current Production endpoint/order probe; preserve staging completion and reconcile row evidence only |
| 24 — Admin TOTP/monitoring | `src/scripts/admin-console.js`, `src/scripts/admin-monitoring.js`, `scripts/tests/admin-console.test.mjs`, `scripts/tests/admin-monitoring.test.mjs` | PR #232 merged; current Website CI 51880236377 | Source PASS; not live Admin owner/session/alert acceptance |
| 26 — Ed25519 V1/V2 | Android V1/V2 public key source slot, Worker `worker/src/crypto.ts`, shared-vector tests | V1 source parity remains verified; owner confirms V2 provisioning/validation | Source PARTIAL; owner-complete evidence reconciliation only, no key operation |
| 34 — route/idempotency/outbox | `worker/src/index.ts`, `worker/tests/index.test.mjs`, Child 04 Worker regression tests | Exactly 33 unique routes; CI 51880236377 includes the assertion in 235 passing Worker tests | Source PASS; staging E2E owner-confirmed, link original references only |

### 15.3 Distinct environment and data boundaries

- D1–D5 mean five physical Android devices, not D1 database. All five inventory records remain `NOT_PROVIDED` for model, Android release, RAM and sanitized acceptance log. CI and Android 10/API 29 emulator results do not replace those physical-device scenarios.
- Android QA Preview is clean-install-only, uses the separate `android-qa` signing identity and synthetic local POS data. Licensing, update and trusted-time API clients are configured for the company HTTPS production host; QA Preview is not a Worker staging environment, and the documented workflow only verifies clean install and first launch. No POS transaction/catalog/stock upload is part of the local-first source path.
- Website/Worker Cloudflare build success is not a Production Worker activation or traffic proof. Keep active revision-to-source mapping UNVERIFIED.
- Owner-confirmed staging E2E, current 12-table encrypted archive and authorized TEST restore, Time Travel retention/cadence/measured RPO/RTO, and Ed25519 V2 workstreams retain `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY`. The next task is linking originals, not repeating operations.

### 15.4 Acceptance status preservation

The matrix still records 34 scenarios, 0 acceptance PASS, 0 acceptance FAIL and 34 BLOCKED. The full source classification remains 24 PASS / 9 PARTIAL / 0 FAIL / 1 NOT_RUN, carried forward from its previous full review; this current-main pass updates only the evidence dimensions described above, not all 34 source assessments. Overall release decision remains NO-GO / BLOCKED.

No Production/TEST D1 operation, archive/restore, Time Travel drill, key/secret change, staging redeployment/run, payment/email/provider request, Admin login/enrollment, APK signing/publication, Worker promotion/traffic change or physical-device test occurred.


## 15. Additive route delta — Owner Account Recovery V1 (proposed)

Section 14 remains a historical source snapshot with **33 routes** at the SHA recorded there. The Recovery V1 feature branch \`feat/admin-account-recovery-v1-20261226\` adds three distinct Worker method/path entries, taking the proposed branch manifest to **36 unique routes** (the \`/version.json\` alias remains outside the manifest):

| Method/path | Caller → source | Security and state | Evidence boundary |
|---|---|---|---|
| POST \`/api/admin/recovery/request\` | Admin login screen → \`adminRecoveryRequest()\` | No email field; fixed \`OWNER_ALERT_EMAIL\`; generic HTTP 202 to prevent account enumeration; 3 requests/IP/hour; 256-bit one-time link, 15-minute expiry; only token/email/IP hashes stored. | Automated provider is mocked in tests. No real Resend message or live account state was accessed. |
| POST \`/api/admin/recovery/start\` | Recovery fragment → \`adminRecoveryStart()\` | Token hash lookup; single claim; 15-minute claim expiry; new pending TOTP secret encrypted at rest; recovery ID is returned once and stored only as a hash. | Source/contract test only. |
| POST \`/api/admin/recovery/confirm\` | Owner recovery form → \`adminRecoveryConfirm()\` | New strong password + TOTP from new authenticator; max five failed codes; updates password/TOTP and recovery-code hashes; revokes all Admin sessions; writes audit and queues owner alert. | Source/contract test only; new recovery codes are generated in-memory and not shown in this map. |

**Migration/release gate:** \`worker/staged-migrations/0007_admin_account_recovery.sql\` creates the single recovery-token table and must follow staged migration 0006. Both migrations remain outside the active migration chain; no TEST/Production D1 migration, real email dispatch, Admin account reset, Worker deployment/promotion, or traffic change is authorized or performed by this source implementation. The proposed feature branch/PR is not proof of live availability.

The Android repository remains unchanged: Admin recovery is a same-origin website/Worker feature and does not touch Android POS Room, inventory, transaction, payment or licensing-device data.



## 16. Owner Account Recovery V1 — post-merge current-main reconciliation — 26 December 2026, 12:21 WIB

**Current Website/Worker main:** [\`1e01f9bcc44686f00f0a017606828a6feb8d310c\`](https://github.com/berkah-pos/Berkahtigaputeri/commit/1e01f9bcc44686f00f0a017606828a6feb8d310c), merge commit for [PR #241](https://github.com/berkah-pos/Berkahtigaputeri/pull/241).  
**Current Android main:** [\`a6601a22194a9cfde8e51c1ce2a602664e48a8c6\`](https://github.com/berkah-pos/btp/commit/a6601a22194a9cfde8e51c1ce2a602664e48a8c6); unchanged by PR #241.

### Merged source and route inventory

- Owner Account Recovery V1 is now in Website/Worker \`main\`; the three route paths are \`POST /api/admin/recovery/request\`, \`POST /api/admin/recovery/start\`, and \`POST /api/admin/recovery/confirm\`.
- The current \`WORKER_ROUTE_MANIFEST\` contains **36 unique method/path entries**; \`GET /version.json\` remains an alias outside the manifest. The old 33-route Sections 14–15 above are preserved as dated/historical snapshots, not overwritten.
- Login UI directs recovery requests to the configured owner email only. Request response is non-enumerating; the source enforces 3 requests/IP/hour and one owner-email-hash delivery/15 minutes. Tokens expire after 15 minutes; new TOTP secret is encrypted; confirmation rotates password/TOTP and recovery-code hashes, revokes old sessions, audits and queues owner alert. These are source/contract behaviors, not live owner acceptance.

### Merge commit and automatic build evidence

- PR #241 merged at **12:08:36 WIB** on 26 December 2026. Merge commit is \`1e01f9bcc44686f00f0a017606828a6feb8d310c\`.
- Website CI [run 51900943926](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51900943926): **SUCCESS** on push to \`main\`; final logs show **51/51 static-site tests** and **241/241 Worker tests** passed, zero failures, production-output validation SUCCESS.
- Cloudflare Pages check [160464169535](https://github.com/berkah-pos/Berkahtigaputeri/runs/160464169535): **SUCCESS** on the merge commit; Pages deployment/build ID \`dc3aaf7d-683c-4a74-9dce-ecc0ae1e9703\`.
- Cloudflare Workers Builds check [160464039841](https://github.com/berkah-pos/Berkahtigaputeri/runs/160464039841): **SUCCESS** for service \`berkah-pos-licensing\` and production build target; Worker Build ID \`ec19b164-65d4-4d09-a4fa-55fd76bc9668\`.
- The check results establish successful CI and Cloudflare build/check events for this commit. The exact active Worker Version ID, deployed source-SHA mapping and live traffic allocation are **not independently verified** by the accessible evidence in this checkpoint.

### Database, environment and acceptance boundaries

- Active D1 migration chain remains \`0001\`–\`0005\` with 12 application tables. Migrations \`0006_immutable_policy_revisions.sql\` and \`0007_admin_account_recovery.sql\` remain staged; 0007 must follow 0006. No TEST or Production D1 migration/query/write occurred as part of merge verification.
- Successful Worker production-target build check is not a D1 migration receipt, owner-email delivery receipt, authenticated Admin acceptance, or active-traffic proof. Recovery V1 live availability and one-time acceptance remain unverified until the authorized schema/runtime/owner gates are separately evidenced.
- Android source, Room data, POS transactions, stock, checkout, payment, license device storage and Internet permissions were not changed.
- Both repositories were checked for open PRs: none were open at this checkpoint. The merged recovery feature branch remains present; no branch deletion was performed.
- No real Admin login/reset, password/TOTP/recovery material access, Resend email send, TEST/Production D1 operation, manual Worker upload/promotion/traffic change, backup/restore, RPO/RTO, key operation, payment/Trial, APK signing/publication or physical-device operation was performed by this verification. Existing PASS, Child 07 disposition and all \`OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY\` workstreams remain preserved.

This Section 16 supersedes only the pre-merge \`proposed / PR_OPEN_UNMERGED\` status of Section 15. Sections 14–15 and all earlier source/acceptance classifications remain historical evidence and are not rewritten.



---

## 17. Prompt 02 — current-main end-to-end source reconciliation — 31 December 2026

**Gate:** `PROMPT02_CURRENT_MAIN_END_TO_END_DEPENDENCY_MAP`  
**Disposition:** `SOURCE_MAP_REFRESHED / 36_WORKER_ROUTES / SOCIAL_HANDOFF_MANUAL / 12_TABLE_ACTIVE_SCHEMA / POLICY_AND_RECOVERY_SCHEMA_STAGED / CI_AND_OWNER_RUNTIME_DISTINCT`.  
**Recorded:** 31 December 2026, current-main reconciliation after BTP PR #222 and Website PRs #263/#264 merged.

This section is additive. Sections 1–16 remain historical snapshots and are not rewritten. The source map below was re-opened from both canonical repositories at the exact commits listed here.

### 17.1 Canonical source identities and source pins

| Component | Current `main` identity | Re-opened source / contract |
|---|---|---|
| Website + Licensing Worker | `10e17201de9b7b3fb93ad76afadcc8e6c2219b7d` (documentation-only PR #263/#264 after code snapshot `846161dc230ac110b32a02a9ebc523e87fccbbfb`) | `src/layouts/BaseLayout.astro` `fc336d8b9dee0502c131ec8ac87f05fdc4358783`; `src/pages/harga.astro` `db8334e465693603a2347ed0f7822830640d666e`; `src/pages/beli.astro` `547fb66f9ba0a2252b6822df0c10849c0f5caeba`; `src/pages/dukungan.astro` `0892332b348e2c5e7c73f5315ec4954adce2e5ae`; Worker router `worker/src/index.ts` `cfbb4fa6909b1a6cfdfa113ca05b2abe48801752`. |
| Worker commercial / configuration / security | Same Website `main` | `worker/src/config.ts` `4e6e3492ad264ce20ed7d1158c6efb5b44d4ecc8`; `worker/src/payments.ts` `2982999c0d7a83d7213dc45490c6c304178c6cac`; `worker/src/midtrans-events.ts` `af3e40134e09ec28bb81c1dce85bbb5563adaa65`; `worker/src/admin.ts` `bd90c43a72883e4de26d081f432852df2766cafb`. |
| Android app | `44f2d1d38c81624ae37dfc0fc62974ba2366a5b5` | `ProductsScreen.kt` `f077608b2d10d08ee38e286e53fd6026ce062510`; `FinanceViewModel.kt` `21b982b63738032f6fdb043b42c0c4e9d1409ab7`; `FinanceScreenExpenseManagementTest.kt` `0e96e9e4cb301fc4346913e51e2013c357e59f96`; `LicenseActivationApi.kt` `447f1bda7cd96177097a4b4de89a82ee674553e5` `447f1bda7cd96177097a4b4de89a82ee674553e5`; `LicenseClockApi.kt` `bb92e362f482570a9ea90a9ad939046dddb6e8c3`; `ActivationViewModel.kt` `f5fa1c95ce75a76c44542597cd150f5317e28acb`; `LicenseManager.kt` `4e88bfe88a7e058d6b7c3fc6b9f8edd70618c09d`; `AndroidAppUpdateManager.kt` `755074a15c0116e32fef26d715d017029c8f693c`. |
| Android network boundary | Same Android `main` | `app/src/main/AndroidManifest.xml` `3b08af426ce7b8b99bdc0ddcec099045ffea2d55`: one INTERNET permission, cleartext traffic disabled. |
| Existing product map | Website `main` | This document; existing route and diagram sections are retained. |

The BTP `main` SHA above includes the post-merge Auto-Repair test-file immutability guard (PR #233); this does not mean the synthetic canary is complete. The Android source pins above were also confirmed against that current main identity.

### 17.2 Social-commerce discovery is an external/manual handoff

The company website source currently exposes the WhatsApp contact handoff from `BaseLayout.astro` and official email/telephone in the footer/support page. The inspected source did not contain an official Instagram, TikTok or Facebook account link, a social-platform order API, a DM automation, an affiliate/referral ledger or a social-payment webhook.

Accordingly, the evidenced customer journey is:

1. Customer discovers the product externally or on the company website.
2. Customer can contact the company through the website's WhatsApp handoff or published support details.
3. The operator directs the customer to the canonical website information and form; social chat is not the trusted source of price, order ID, receipt token, payment state, license or APK.
4. The website's `/harga/` and `/beli/` pages remain the source-controlled customer interaction. No automated social-commerce integration is claimed.

The direct-channel blueprint in `docs/INDONESIA_SOCIAL_COMMERCE_DIRECT_APK_BLUEPRINT.md` is strategy/process documentation, not evidence that platform accounts, posts, inbox automation, partner commissions or customer transactions are active.

### 17.3 Website → Worker order and trial contracts

| Journey | Website caller / request | Worker route and validation | Durable state / external effect | Current source tests |
|---|---|---|---|---|
| Public offer | `/harga/` reads `GET /api/config`; fallback values are labelled estimates. | Public config uses validated D1 config and server UTC time. | No customer/order write. | `scripts/tests/sales-pages.test.mjs`; Worker config tests. |
| Prepaid order | `/beli/` posts only `email, hwid, term` plus `Idempotency-Key`; the browser never supplies a price. | `POST /api/order` rejects amount/price fields, requires exact keys, normalized email, 64-hex HWID, MONTHLY/ANNUAL and 16–128 character idempotency key. | `createPaidOrder` reads validated server config, snapshots selected price/days/grace/refund window and full config, hashes the request payload, enforces key/payload identity, creates/reuses customer/order and starts Midtrans Snap. | `worker/tests/child-4-payments.test.mjs`; `worker/tests/index.test.mjs`. |
| Checkout status | Website posts `{order_id}` and `X-Receipt-Token`; token is held in session storage, never query-string. | `POST /api/order/status` requires a 43-character token in that header, rejects query/body token placement and expires the receipt lookup after 24 hours. | Read-only status joins order, license and paid-license outbox. A license is copyable only when order payment state is PAID, provider state is not refunded/charged back and an active license file exists. Email delivery status remains separately reported. | `worker/tests/child-4-payments.test.mjs`; `scripts/tests/sales-pages.test.mjs`. |
| Trial request | `/beli/` or Android sends only `email,hwid`; trial is not a paid order. | `POST /api/license/trial-request` validates exact keys, email, 64-hex HWID, live config, trial-enabled state and one-time HWID claim; rate limit is three requests per eligible window. | Writes a pending verification attempt with request-time trial/grace/expiry snapshots and queues verification email. No entitlement yet. | `worker/tests/trial-snapshot.test.mjs`; trial-related Worker tests. |
| Email confirmation | Link opens `GET /api/license/verify?token=...`; a separate explicit confirmation submits `POST /api/license/verify/confirm`. | GET is a read-only confirmation page; POST validates and consumes the one-time token and rechecks eligibility/expiry/one-time HWID. | Signed license and local import artifact are issued only after the explicit successful confirmation; email outbox is durable and idempotent. | `worker/tests/trial-snapshot.test.mjs`; `worker/tests/outbox.test.mjs`; `worker/tests/outbox-expiry.test.mjs`. |
| Non-enumerating recovery | Website/Android resend UI sends email + HWID. | `POST /api/license/verification/resend`, `POST /api/license/resend`, and `POST /api/license/check` are separate contracts. | Responses do not disclose whether a customer record exists; valid deliveries enter the outbox. Status check is read-only. | Trial/outbox and Worker index/route tests. |

Order invariants: the immutable `price_snapshot`, `term_days_snapshot`, `grace_days_snapshot`, `refund_window_days_snapshot`, `config_snapshot_json` and `order_payload_hash` are the commercial basis. The legacy CHECK-constrained `amount_rupiah` field is a compatibility placeholder and is not authoritative for checkout or entitlement.

### 17.4 Midtrans settlement, reversal and email state

The payment path is distinct from the browser redirect:

1. `POST /api/midtrans-webhook` validates the Midtrans signature with the configured current/previous signing key, merchant identity, transaction/order fields, IDR gross amount, status code and capture/settlement fraud condition.
2. It normalizes a secret-free event and computes a deterministic event key. The event is stored in `webhook_events` before the Worker acknowledges the callback; duplicate notifications are idempotent.
3. The durable processor claims pending/retry events under a lease, fetches the authoritative provider transaction status, and compares transaction ID, order ID, status, currency, merchant and gross amount with the received event and immutable order snapshot.
4. Contradictions, unverified signatures/status, unknown order references beyond their retry window and conflicting terminal states are sent to `NEEDS_MANUAL_REVIEW` with an audit alert. They do not create a paid entitlement.
5. A validated settlement transitions the commercial order state and creates the paid license/outbox side effects in a durable idempotent operation. Refund/chargeback/partial-refund states are separate terminal/reversal semantics; they suppress license delivery/copy where appropriate and preserve provider-confirmed refund metadata.
6. Email outbox delivery is a separate status machine (`PENDING/SENDING/SENT/FAILED/UNKNOWN`); `PAID` is not proof of receipt by a mailbox.

Primary tests: `worker/tests/child-4-webhook-queue.test.mjs`, `worker/tests/child-4-payments.test.mjs`, `worker/tests/outbox.test.mjs`, `worker/tests/outbox-expiry.test.mjs`, `worker/tests/crypto.test.mjs`. The source/test path does not prove a live merchant transaction, email delivery or Production webhook event.

### 17.5 Android license-only network edges and local POS boundary

| Android caller | HTTPS request | Data purpose / boundary |
|---|---|---|
| `ActivationViewModel` via `HttpLicenseActivationApi` | POST `/api/license/trial-request`, `/api/license/verification/resend`, `/api/license/resend`, `/api/license/check` | Only normalized email and HWID; no POS catalog, inventory, transaction, payment, cash drawer, QRIS or analytics payload. Approved company host, no redirects, bounded response. |
| `LicenseManager` via `HttpLicenseClockApi` | GET `/api/config`; POST `/api/license/clock-recovery/redeem` | Trusted UTC/config and one-use token + email + HWID only. HTTPS, approved host, no redirects. |
| `AndroidAppUpdateManager` | GET `/version.json` and GET `/api/version`; later GET of validated manifest `apkUrl` | Release metadata only. Responses must be byte-identical; manifest requires exactly five fields. Download is HTTPS host-allowlisted, bounded, SHA-256 checked, Application ID/version/build checked and signer continuity checked before Android installer handoff. |
| Local Room repositories / ViewModels | No Worker/D1 route | POS catalog, products, stock, sales, expenses, QRIS reconciliation, cashier/shift, reports and analytics remain on local Room/SQLite and device storage. |

Android license activation reads and validates the signed `.btplic` locally: canonical payload/signature, HWID binding, plan/modules and expiry are checked by the verifier/LicenseManager before persistence. Current and archived license snapshots are kept in app-local persistence; clock rollback protection is maintained through the encrypted local clock store. The online `requireAccess` path is not a POS transaction upload; feature authorization after entitlement/time checks is local.

The Android HTTP clients use HTTPS only, approved company host, disabled redirects and bounded response bodies. Manifest source contains one INTERNET permission and explicitly disables cleartext traffic. This is a source contract, not proof of provider availability or a live customer activation.

Primary Android tests: `LicenseActivationApiEnvelopeTest` (instrumentation, standard JSON envelope and status mapping), `LicenseServiceStatusTest`, `LicenseManagerTest`, `Ed25519LicenseSignatureVerifierTest`, `WorkerEd25519VectorTest`, `AndroidKeystoreEncryptedClockStoreTest`, `VersionManifestValidatorTest`, and `UpdateIntegrityTest`.

Current-main UI regression evidence: PR #222 added per-field product validation-message bring-into-view behavior and an expense CRUD regression path using the Room-generated expense ID. Its exact head `8c4c1b12f240b55d73971ae649c77093b9a2dc3d` passed Android CI #1392 and Room v1–v8 instrumentation #965; the post-merge run on `44f2d1d38c81624ae37dfc0fc62974ba2366a5b5` is tracked separately and must not be called PASS until it completes.

### 17.6 Current Worker route inventory — exactly 36 manifest entries

The current `WORKER_ROUTE_MANIFEST` in `worker/src/index.ts` has 36 unique method/path pairs. `GET /version.json` is an alias of `GET /api/version`, not another manifest entry.

| Domain | Current entries |
|---|---|
| Public config / health / release | `GET /api/config`; `GET /api/health`; `GET /api/version` |
| Paid order / payment / receipt | `POST /api/order`; `POST /api/midtrans-webhook`; `POST /api/order/status` |
| Trial / license status / delivery | `POST /api/license/trial-request`; `GET /api/license/verify`; `POST /api/license/verify/confirm`; `POST /api/license/verification/resend`; `POST /api/license/check`; `POST /api/license/resend` |
| Admin owner setup / session / recovery | `POST /api/admin/enroll/start`; `POST /api/admin/enroll/confirm`; `POST /api/admin/login`; `POST /api/admin/recovery/request`; `POST /api/admin/recovery/start`; `POST /api/admin/recovery/confirm`; `POST /api/admin/logout` |
| Admin licenses / operations / monitoring | `GET /api/admin/licenses`; `POST /api/admin/resend`; `POST /api/admin/hwid-reset`; `POST /api/admin/clock-recovery`; `GET /api/admin/audit`; `GET /api/admin/monitoring`; `GET /api/admin/config`; `PUT /api/admin/config` |
| Clock recovery | `POST /api/license/clock-recovery/redeem` |
| Admin policy control plane | `GET /api/admin/policies`; `GET /api/admin/policies/history`; `POST /api/admin/policies/validate`; `POST /api/admin/policies/preview`; `POST /api/admin/policies/apply`; `POST /api/admin/policies/schedule`; `POST /api/admin/policies/schedule/cancel`; `GET /api/admin/policies/feature-flags` |

**Operational availability is narrower than route registration:** the 36 manifest entries prove method/path registration and the route tests, not that every code path has its required live schema. Policy APIs fail closed with `POLICY_SCHEMA_UNAVAILABLE` until staged migration 0006 is separately activated. Owner recovery handler code is present, but its `admin_recovery_tokens` table is only in staged migration 0007; do not present source presence as remote database activation or successful owner recovery.

### 17.7 D1 active versus staged schema and separated data domains

| Version | Location / effect | Operational interpretation |
|---|---|---|
| 0001–0005 | Active migration directory; commercial/licensing schema and Child 04 order payload/refund columns. | Exact previously recorded Production migration run `51346723470` remains **PASS for its scope only**: 12 application tables, config/finalizer and zero FK violations. Preserve; do not rerun. |
| Legacy HWID claims finalizer | Guarded, idempotent/resumable script after 0005; hashes retained in audit history before removing legacy `hwid_claims`. | Does not create a new application table. |
| 0006 | `worker/staged-migrations/0006_immutable_policy_revisions.sql`; adds `policy_revisions`, `policy_revision_events`, `policy_active_revisions`. | Staged only; 15-table policy schema is not active D1 state. Policy runtime fails closed until separately approved. |
| 0007 | `worker/staged-migrations/0007_admin_account_recovery.sql`; adds `admin_recovery_tokens`. | Staged only; account-recovery API code is not evidence that D1 token persistence is available. |

The active 12-table commercial schema is `customers`, `orders`, `licenses`, `verification_tokens`, `reminders_log`, `audit_log`, `licence_config`, `admin_auth`, `webhook_events`, `admin_sessions`, `email_outbox` and `clock_recovery_tokens`.

Six state domains remain distinct and must not be collapsed into a shared enum: Android `LicenseState`; UI `ActivationFlowState`; `DeviceCondition`; Worker `OrderPaymentState`; `PolicyRevisionState`; and direct-release `DistributionReleaseState`. In particular, pending email verification is not an active trial, paid order is not delivered email, source route is not enabled schema, and valid release metadata is not evidence of an available downloadable artifact.

### 17.8 Source → state → tests and non-actions

| Requirement | Main caller / source | State owner | Regression evidence |
|---|---|---|---|
| Price and order correctness | Website `beli.astro`; Worker `index.ts`, `payments.ts` | Worker D1 `orders`, `customers`, immutable snapshots and idempotency hash | `child-4-payments.test.mjs`; `index.test.mjs` |
| Provider settlement/reversal | Worker webhook route; `midtrans-events.ts`, `payments.ts` | D1 `webhook_events`, `orders`, `licenses`, `audit_log` | `child-4-webhook-queue.test.mjs`; payment/outbox tests |
| Trial and verification | Website purchase form; Worker trial handlers | `verification_tokens`, `licenses`, `email_outbox`, audit | `trial-snapshot.test.mjs`; outbox tests |
| Admin security | Admin console; `admin.ts` | `admin_auth`, `admin_sessions`, `audit_log` (recovery-token schema separately staged) | `child-3-admin.test.mjs`; `admin-console-contract.test.mjs`; website admin UI tests |
| Local license activation | Android `ActivationViewModel`, `LicenseManager` | Local encrypted license persistence and encrypted clock store | LicenseManager, verifier, HWID and activation envelope tests |
| Direct-update integrity | Android `AndroidAppUpdateManager`; Website manifest check | Public release manifest + verified app-local download | `VersionManifestValidatorTest`; `UpdateIntegrityTest`; website sales-page tests |
| Offline POS | Android Room repositories / use cases | Device-local Room/SQLite | Existing Android domain/repository/Room tests; no licensing Worker API accepts POS rows |

No social-platform account was created or contacted; no social post/DM was sent. No D1 migration, TEST/Production query/write, Admin enrollment/login/recovery, real email, Midtrans checkout/webhook, Worker deploy/promotion, policy activation, APK hosting, or customer licensing operation occurred during this documentation reconciliation.

### 17.9 Preserved acceptance history and current decision

Child 07's historical 34-scenario record is preserved unchanged: source classification **24 PASS / 9 PARTIAL / 0 FAIL / 1 NOT_RUN** and acceptance status **0 PASS / 0 FAIL / 34 BLOCKED** in the existing ledger. This source refresh does not convert blocked acceptance into PASS and does not change the overall Production NO-GO disposition. Historical owner-confirmed archive/restore, Time Travel/RPO/RTO, Ed25519 V2 and staging E2E remain `OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY`; no operation is repeated.

**Prompt 02 result:** `PASS — SOURCE MAP UPDATED` for the exact current main source identities and contracts recorded above. This does not imply Worker runtime, Admin session, settlement, email, customer activation, policy/recovery schema, downloadable release artifact or end-to-end customer acceptance is live/verified. Those remain separate evidence classes and gates.

### 17.10 Post-merge current-main reconciliation — 31 December 2026

- Website PR #263 (current-main dependency-map refresh) merged at `712d85c77c893ea0ccbc7c74f8c06b5870ae2595`; PR #264 (append-only readiness-ledger evidence reconciliation) merged at `10e17201de9b7b3fb93ad76afadcc8e6c2219b7d`. Website CI #960 passed on exact current Website main: 52/52 site acceptance tests and 241/241 Worker tests. Worker source blobs and the 36-route test remain unchanged from code snapshot `846161dc230ac110b32a02a9ebc523e87fccbbfb`; the two merged PRs are documentation-only.
- BTP PR #222 merged at `44f2d1d38c81624ae37dfc0fc62974ba2366a5b5`. Its exact PR head passed Android CI #1392, Room v1–v8 instrumentation #965, and stable required gate. Post-merge Android CI #1412 is still in progress at this reconciliation and is not claimed as PASS.
- No Worker/D1 migration, deployment, promotion, owner login/recovery, payment, email, staging request, or Production action was triggered by these documentation merges.
- The current route count remains 36; historical 33-route Sections 14–15 are preserved as dated snapshots.
