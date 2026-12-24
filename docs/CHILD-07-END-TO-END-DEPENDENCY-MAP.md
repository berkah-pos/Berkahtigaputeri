# Peta Dependensi End-to-End BERKAH POS

**Refresh current-main:** 24 Desember 2026 — Prompt 02.  
**Website/Worker current main:** `berkah-pos/Berkahtigaputeri@31dcf4c430766189604cc970e9842746fbfbe4af`.  
**Android current main:** `berkah-pos/btp@cf4493cacb1bf98d5ef1a806456954c5a8e14f02`.  
**Route inventory:** 25 `WORKER_ROUTE_MANIFEST` entries; `GET /version.json` is an alias for `GET /api/version`, not a 26th route.  
**D1 final schema:** 12 application tables after migrations `0001`–`0005` and the already-validated legacy finalizer.  
**Decision:** source dependency map refreshed; direct APK/customer distribution and external Production acceptance remain separate evidence gates. This is not a release authorization.

> **Versioning note:** Sections 1–12 retain the 23 December map and its source snapshot as historical context. Their stale source SHAs and time-bound operational conclusions are superseded for current decisions by Section 13. Do not rewrite old history or use those old SHAs as current-main evidence. The latest Issue #134 statuses and the current direct-APK ledger remain authoritative for readiness decisions.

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

Status CI pada snapshot:
- Website CI #439 (run `51202798297`) and #471 (run `51350471344`) both completed SUCCESS; #471 is on current main `eb31866…`. [CI #439](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51202798297) · [CI #471](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51350471344)
- Cloudflare Pages and Workers Build checks on PR #106 completed SUCCESS, but active Worker promotion/traffic and revision-to-source mapping remain UNVERIFIED. Worker Build ID `b892367b-a42f-46ae-9cca-369755ee7cb2`; Version ID `b984c9e4-d88b-4938-b981-bbf061b885b3`.
- Production D1 migration #12 and Time Travel check #5 completed SUCCESS for their separate scopes: migration/schema/finalizer/config/FK and read-only Production identity/backend/bookmark respectively. [Migration #12](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51346723470) · [Time Travel #5](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51295413670)
- Android current main HEAD is `43c5abe…`; CI #1177 succeeded on source SHA `490e017…`, but the signed AAB job was SKIPPED on push. This is not signed release or physical-device evidence. [Android CI #1177](https://github.com/berkah-pos/btp/actions/runs/51191293419)
- Child 07 checkpoint PR #111 preserves all 34 scenarios: code evidence 24 PASS/9 PARTIAL/1 NOT_RUN; acceptance 34/34 BLOCKED. [PR #111](https://github.com/berkah-pos/Berkahtigaputeri/pull/111)

## 2. Navigasi source yang dipin

| Komponen | File/rentang |
|---|---|
| Worker router, route manifest, alias | [index.ts L107–218, L219–340, L341–573, L575–610, L615–665](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/worker/src/index.ts#L107-L665) |
| Order/payment/receipt/refund | [payments.ts L111–337, L403–760](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/worker/src/payments.ts#L111-L760) |
| Midtrans provider | [midtrans.ts](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/worker/src/midtrans.ts) |
| Webhook queue | [midtrans-events.ts L136–299](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/worker/src/midtrans-events.ts#L136-L299) |
| Trial batch | [trial-issuance.ts L17–87](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/worker/src/trial-issuance.ts#L17-L87) |
| Admin | [admin.ts L216–566, L582–973](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/worker/src/admin.ts#L216-L973) |
| Config/reminders/outbox | [config.ts](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/worker/src/config.ts) · [reminders.ts L36–149](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/worker/src/reminders.ts#L36-L149) · [outbox.ts](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/worker/src/outbox.ts) · [outbox-dispatch.ts](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/worker/src/outbox-dispatch.ts) |
| D1 migration chain | [0001](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/worker/migrations/0001_initial.sql) · [0002](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/worker/migrations/0002_email_outbox_delivery_metadata.sql) · [0003](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/worker/migrations/0003_midtrans_checkout.sql) · [0004](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/worker/migrations/0004_child3_config_admin.sql) · [0005](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/worker/migrations/0005_child04_payload_hash_refund_timestamp.sql) |
| Website callers | [beli.astro](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/src/pages/beli.astro) · [harga.astro](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/src/pages/harga.astro) · [sales-pages.js](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/src/scripts/sales-pages.js) · [admin-console.js](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/src/scripts/admin-console.js) |
| Android state/API/manager/gate | [LicenseModels.kt](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/domain/licensing/LicenseModels.kt) · [LicenseActivationApi.kt](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/data/licensing/LicenseActivationApi.kt) · [LicenseClockApi.kt](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/data/licensing/LicenseClockApi.kt) · [LicenseManager.kt](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/data/licensing/LicenseManager.kt) · [LicenseFeatureGate.kt](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/domain/licensing/LicenseFeatureGate.kt) |
| Android repo/update/backup | [LicenseEnforcingPosRepository.kt](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/data/repository/LicenseEnforcingPosRepository.kt) · [AppUpdateManager.kt](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/data/update/AppUpdateManager.kt) · [BerkahPosDatabase.kt](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/data/local/BerkahPosDatabase.kt) · [PosBackupService.kt](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/data/backup/PosBackupService.kt) · [SettingsViewModel.kt](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/ui/settings/SettingsViewModel.kt) |

## 3. Kontrak lintas-route dan inventaris tepat 25 route

Sumber kebenaran daftar method/path adalah WORKER_ROUTE_MANIFEST di index.ts. Manifest memiliki **tepat 25 entry**. GET /version.json memakai handler GET /api/version dan merupakan alias, bukan route ke-26. [Router + manifest L532–610](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/worker/src/index.ts#L532-L610)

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

## 5. Empat state domain harus tetap terpisah

### 5.1 `LicenseState` — Android entitlement

Dari LicenseModels.kt nilainya: NOT_FOUND, TRIAL_ACTIVE, ACTIVE, EXPIRED_GRACE, EXPIRED, INVALID, CLOCK_TAMPERED. Alias kompatibilitas lama seperti HWID_MISMATCH, SIGNATURE_INVALID, HWID_UNAVAILABLE, CLOCK_ROLLBACK bukan enum state mandiri. LicenseManager menghitung status dari canonical payload, Ed25519 signature, key version, HWID, trusted clock dan grace. Status bersumber dari lisensi lokal dan clock lokal terenkripsi. [LicenseManager L283–396](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/data/licensing/LicenseManager.kt#L283-L396)

### 5.2 `ActivationFlowState` — progress flow aktivasi

Hanya PENDING_VERIFICATION dan TRIAL_ALREADY_USED pada LicenseModels.kt. ActivationViewModel.activationFlowStateFor memetakan response service menjadi status progress UI. Bukan status entitlement/pembayaran. [ActivationViewModel L416–424](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/ui/licensing/ActivationViewModel.kt#L416-L424)

### 5.3 `DeviceCondition` — kondisi device

Nilai yang dideklarasikan saat snapshot adalah HWID_UNAVAILABLE. Ketika provider HWID gagal, LicenseManager mengembalikan status INVALID dan deviceCondition HWID_UNAVAILABLE. Bukan LicenseState baru. [LicenseManager L316–327](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/data/licensing/LicenseManager.kt#L316-L327)

### 5.4 `OrderPaymentState` — D1 commercial payment state

**Tidak ditemukan enum Kotlin OrderPaymentState di berkah-pos/btp/main; identifier search menghasilkan 0 hasil.** Canonical state adalah kolom orders.payment_state Worker D1: PENDING, PAID, EXPIRED, CANCELLED, DENIED, REFUNDED, CHARGEBACK, PARTIAL_REFUND, PARTIAL_CHARGEBACK, NEEDS_MANUAL_REVIEW. Migration 0004 mendefinisikan CHECK constraint. orders.payment_status adalah kolom kompatibilitas yang berbeda dan tidak boleh menggantikan payment_state. [Migration 0004 L9–22](https://github.com/berkah-pos/Berkahtigaputeri/blob/eb31866ca19d39f037470012dec2f002d00eb4d7/worker/migrations/0004_child3_config_admin.sql#L9-L22)

State pendukung terpisah: LicenseServiceStatus (response API activation) dan LicenseClockStatus (trusted clock health). Keduanya bukan payment/license state yang sama.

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


## 13. Current-main refresh — Prompt 02 (24 December 2026)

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
