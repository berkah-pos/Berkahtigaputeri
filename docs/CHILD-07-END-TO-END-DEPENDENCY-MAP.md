# Peta Dependensi End-to-End BERKAH POS

**Snapshot source:** 23 Desember 2026  
**Website code snapshot:** berkah-pos/Berkahtigaputeri @ 0138d50f21a379738efbb9de2ca7c2223f56cd35  
**Website current main:** e106e199f840dd41ed998d86559c125640f183ea (2 docs-only commits beyond implementation snapshot 0138d50f21a379738efbb9de2ca7c2223f56cd35; no application source files changed)  
**Android main:** berkah-pos/btp @ 490e017b91de4236fe3ea8466a1f60a98e8b8b56  
**Status:** source map complete; relevant external acceptance and Production backup evidence remain BLOCKED/UNVERIFIED.

> Dokumen ini memetakan source dan test pada commit di atas. Ini bukan query live Production D1, bukti transaksi Midtrans sungguhan, bukti inbox email, bukti restore Production, signed release/Play Store, atau uji lima perangkat fisik. Alur yang membutuhkan bukti operasional ditandai BELUM DIVERIFIKASI.

## 1. Ringkasan arsitektur dan status

| Area | Sumber kebenaran | Batas |
|---|---|---|
| Website / checkout | Astro src/pages dan src/scripts | Menampilkan harga, meminta trial/order, mengarahkan ke Snap, memeriksa status order. |
| Commercial/licensing API | Cloudflare Worker worker/src | Customer, order, license issuance, email verification, payment webhook, admin, reminder, outbox, clock recovery. |
| Database komersial | D1 binding DB | 12 tabel final commercial/licensing/admin/ops. |
| POS Android | Room BerkahPosDatabase + PosRepository | Produk, stok, transaksi, pembelian, biaya, retur, QRIS statement dan rekonsiliasi lokal. |
| License Android | Preferences DataStore + Android Keystore | Signed .btplic, archive, trusted clock terenkripsi; bukan Room dan bukan D1. |
| Pembayaran online | Midtrans Snap + webhook + GET Status | Browser redirect bukan bukti PAID; Worker memverifikasi signature dan status provider. |
| Operasional | Worker scheduled handler + GitHub Actions | Cron untuk retry/outbox/reminder; D1 backup/restore adalah workflow terpisah dari backup POS lokal. |

Status CI pada snapshot:
- PR #95 dependency remediation telah merged. Website CI #435 and #437 are historical green runs; latest current-main CI is #439 and also passes locked install, npm audit, Astro build and site validation. [Website CI #439](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51202798297)
- Android main CI #1177 sukses; ini bukan bukti signed release atau uji fisik. [Android CI #1177](https://github.com/berkah-pos/btp/actions/runs/51191293419)
- PR #100 is the refreshed Child 07 acceptance PR based on current main; 34/34 E2E acceptance outcomes remain BLOCKED. PR #94 is stale/superseded. [PR #100](https://github.com/berkah-pos/Berkahtigaputeri/pull/100) · [Report](https://github.com/berkah-pos/Berkahtigaputeri/blob/qa/05-child07-refresh-current-main-20261223/docs/CHILD-07-ACCEPTANCE-REPORT.md)

## 2. Navigasi source yang dipin

| Komponen | File/rentang |
|---|---|
| Worker router, route manifest, alias | [index.ts L107–218, L219–340, L341–573, L575–610, L615–665](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/worker/src/index.ts#L107-L665) |
| Order/payment/receipt/refund | [payments.ts L111–337, L403–760](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/worker/src/payments.ts#L111-L760) |
| Midtrans provider | [midtrans.ts](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/worker/src/midtrans.ts) |
| Webhook queue | [midtrans-events.ts L136–299](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/worker/src/midtrans-events.ts#L136-L299) |
| Trial batch | [trial-issuance.ts L17–87](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/worker/src/trial-issuance.ts#L17-L87) |
| Admin | [admin.ts L216–566, L582–973](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/worker/src/admin.ts#L216-L973) |
| Config/reminders/outbox | [config.ts](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/worker/src/config.ts) · [reminders.ts L36–149](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/worker/src/reminders.ts#L36-L149) · [outbox.ts](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/worker/src/outbox.ts) · [outbox-dispatch.ts](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/worker/src/outbox-dispatch.ts) |
| D1 migration chain | [0001](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/worker/migrations/0001_initial.sql) · [0002](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/worker/migrations/0002_email_outbox_delivery_metadata.sql) · [0003](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/worker/migrations/0003_midtrans_checkout.sql) · [0004](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/worker/migrations/0004_child3_config_admin.sql) · [0005](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/worker/migrations/0005_child04_payload_hash_refund_timestamp.sql) |
| Website callers | [beli.astro](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/src/pages/beli.astro) · [harga.astro](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/src/pages/harga.astro) · [sales-pages.js](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/src/scripts/sales-pages.js) · [admin-console.js](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/src/scripts/admin-console.js) |
| Android state/API/manager/gate | [LicenseModels.kt](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/domain/licensing/LicenseModels.kt) · [LicenseActivationApi.kt](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/data/licensing/LicenseActivationApi.kt) · [LicenseClockApi.kt](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/data/licensing/LicenseClockApi.kt) · [LicenseManager.kt](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/data/licensing/LicenseManager.kt) · [LicenseFeatureGate.kt](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/domain/licensing/LicenseFeatureGate.kt) |
| Android repo/update/backup | [LicenseEnforcingPosRepository.kt](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/data/repository/LicenseEnforcingPosRepository.kt) · [AppUpdateManager.kt](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/data/update/AppUpdateManager.kt) · [BerkahPosDatabase.kt](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/data/local/BerkahPosDatabase.kt) · [PosBackupService.kt](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/data/backup/PosBackupService.kt) · [SettingsViewModel.kt](https://github.com/berkah-pos/btp/blob/490e017b91de4236fe3ea8466a1f60a98e8b8b56/app/src/main/java/id/berkahtigaputeri/basicpos/ui/settings/SettingsViewModel.kt) |

## 3. Kontrak lintas-route dan inventaris tepat 25 route

Sumber kebenaran daftar method/path adalah WORKER_ROUTE_MANIFEST di index.ts. Manifest memiliki **tepat 25 entry**. GET /version.json memakai handler GET /api/version dan merupakan alias, bukan route ke-26. [Router + manifest L532–610](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/worker/src/index.ts#L532-L610)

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

**Tidak ditemukan enum Kotlin OrderPaymentState di berkah-pos/btp/main; identifier search menghasilkan 0 hasil.** Canonical state adalah kolom orders.payment_state Worker D1: PENDING, PAID, EXPIRED, CANCELLED, DENIED, REFUNDED, CHARGEBACK, PARTIAL_REFUND, PARTIAL_CHARGEBACK, NEEDS_MANUAL_REVIEW. Migration 0004 mendefinisikan CHECK constraint. orders.payment_status adalah kolom kompatibilitas yang berbeda dan tidak boleh menggantikan payment_state. [Migration 0004 L9–22](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/worker/migrations/0004_child3_config_admin.sql#L9-L22)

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

### 7.10 D1 operational backup / restore

~~~mermaid
sequenceDiagram
  autonumber
  participant Owner as Maintainer
  participant GH as GitHub Actions
  participant D1 as D1 source
  participant K as encrypted archive
  participant T as TEST D1
  Owner->>GH: approved backup workflow dispatch
  GH->>D1: read-only preflight schema/migrations/FK/counts
  GH->>D1: export 12 application tables
  GH->>K: encrypt archive + manifest/digest
  GH->>K: verify archive evidence
  Owner->>GH: separate TEST restore workflow
  GH->>T: restore only to TEST target
  GH->>T: verify restored schema/counts/FK
~~~

D1 restore helper dibatasi ke TEST. Diagram ini bukan bukti restore Production; backup lokal Android dan backup D1 bukan saling menggantikan.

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

| Sifat | Android local backup | D1 operational backup |
|---|---|---|
| Data | Room POS + preference dalam payload | 12 tabel komersial D1 |
| Pemicu | User lewat Settings/SAF | GitHub Actions owner/maintainer workflow |
| Format | .btpbackup, JSON BERKAH_POS_BACKUP; schema backup ≠ Room schema | SQL/archive + manifest terenkripsi |
| Enkripsi | AES-256-GCM; PBKDF2-HMAC-SHA256 dari passphrase user | Archive encryption pada workflow terpisah |
| Restore target | Room pada perangkat | Helper restore hanya TEST D1 |
| Caller | SettingsViewModel/PosBackupService | D1 backup/TEST restore workflows |
| Test evidence | Android instrumentation round-trip/preflight | production-d1-backup.test dan production-readiness.test |

## 10. Gaps dan status yang belum dibuktikan

| ID | Gap / batas bukti | Status |
|---|---|---|
| G-01 | Android tidak memiliki enum Kotlin OrderPaymentState (identifier search 0 results). | SOURCE-VERIFIED ABSENCE; gunakan orders.payment_state Worker. |
| G-02 | Refund/chargeback memperbarui D1 order dan audit; tidak terlihat update ke license file yang sudah diimpor pada Android DataStore. | NOT DEMONSTRATED; automatic offline entitlement revocation belum dibuktikan. |
| G-03 | LicenseManager.requireAccess memakai local-only refresh; POST license/check adalah lookup eksplisit, bukan server gate tiap mutasi. | SOURCE-VERIFIED. Payment state D1 tidak otomatis menjadi Android LicenseState. |
| G-04 | /api/version berasal dari Worker environment, bukan D1. | Source-verified; live Production manifest availability belum diverifikasi di dokumen ini. |
| G-05 | Website current main CI #439 passed: locked install, npm audit, Astro build, site validation, 29/29 site acceptance tests and 124/124 Worker tests; Android main CI #1177 passed. | TEST-VERIFIED on source; not proof of sandbox/Production transaction, inbox delivery, D1 backup read-back/restore, signed release, or physical-device acceptance. |
| G-06 | Refreshed PR #100 is based on current main; its matrix preserves 24 PASS/9 PARTIAL/1 NOT_RUN for code evidence and 34/34 acceptance BLOCKED. The validator checks matrix/report structure only and does not execute staging, Production or physical-device scenarios. | ACCEPTANCE BLOCKED until appropriate external evidence exists. |
| G-07 | 12-table schema dibuktikan oleh migrations/source/preflight tests, bukan live Production D1 query saat dokumen dibuat. | SOURCE/TEST EVIDENCE ONLY. |
| G-08 | D1 restore helper is TEST-only. Production encrypted-backup workflow #4 failed owner-configuration preflight because required Environment values were absent; R2 lock, Production D1 schema/migration/count/FK checks, export, encryption, upload and read-back were all skipped. | NO Production backup proof from run #4; Production restore not verified. |
| G-09 | Backup Android dan backup D1 adalah pipeline terpisah. | Source-verified; restore salah satunya tidak memulihkan yang lain. |
| G-10 | LicenseServiceStatus, LicenseClockStatus, ActivationFlowState, DeviceCondition, LicenseState dan orders.payment_state punya domain berbeda. | SOURCE-VERIFIED; jangan disatukan dalam satu lifecycle enum. |

### Bukti CI yang dipakai

- Website implementation source snapshot `0138d50f21a379738efbb9de2ca7c2223f56cd35`, current main HEAD `e106e199f840dd41ed998d86559c125640f183ea`: [Website CI #439](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51202798297) — locked install, npm audit, Astro build, site validation; acceptance 29/29 and Worker tests 124/124.
- Android main SHA `490e017b91de4236fe3ea8466a1f60a98e8b8b56`: [Android CI #1177](https://github.com/berkah-pos/btp/actions/runs/51191293419) — CI success. Signed Production/Play Store dan uji fisik bukan bagian bukti ini.
- Core route tests: [worker/tests/index.test.mjs](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/worker/tests/index.test.mjs).
- Midtrans settlement/refund/chargeback/retry: [child-4-webhook-queue.test.mjs](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/worker/tests/child-4-webhook-queue.test.mjs), [child-4-payments.test.mjs](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/worker/tests/child-4-payments.test.mjs).
- D1 schema/backup/readiness: [production-d1-backup.test.mjs](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/worker/tests/production-d1-backup.test.mjs), [production-readiness.test.mjs](https://github.com/berkah-pos/Berkahtigaputeri/blob/0138d50f21a379738efbb9de2ca7c2223f56cd35/worker/tests/production-readiness.test.mjs).
- Android state/gate/update/local backup tests: LicenseManagerTest, LicenseFeatureGateTest, VersionManifestValidatorTest, UpdateIntegrityTest, PosBackupServiceRoundTripTest, PosBackupRestorePreflightTest dan PosBackupAllCollectionsRoundTripTest.

## 11. Status urutan Prompt 06 dan bukti terbaru

**Waktu pemeriksaan:** 23 Desember 2026, sekitar 06:48 WIB. Bagian ini sengaja membedakan source/code verification dari prasyarat acceptance serta operasi Production.

### 11.1 Remediation dependency — selesai pada source saat ini

- Website remediation PR #95 telah merged pada 22 Desember 2026. Current website main adalah `e106e199f840dd41ed998d86559c125640f183ea`; implementation source snapshot remains `0138d50f21a379738efbb9de2ca7c2223f56cd35` because later main commits are documentation-only.
- GitHub compare antara code snapshot 0138d50f21a379738efbb9de2ca7c2223f56cd35 dan current main e106e199f840dd41ed998d86559c125640f183ea menunjukkan dua commit tambahan yang hanya mengubah README.md dan dokumen peta ini; tidak ada file source Worker/website berubah. Karena itu, pin code snapshot pada header tetap representatif untuk source.
- Website CI #439 pada current main sukses: locked dependencies, npm audit, Astro build, site validation, 29/29 acceptance tests and 124/124 Worker tests. [Website CI #439](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51202798297)
- Android main tetap `490e017b91de4236fe3ea8466a1f60a98e8b8b56`; Android CI #1177 sukses. [Android CI #1177](https://github.com/berkah-pos/btp/actions/runs/51191293419)

### 11.2 Acceptance 34 skenario — belum selesai

- PR #100 is the refreshed acceptance PR on current main; head `6edd147f8f65e66c64c3246323007a875407b295`, base `e106e199f840dd41ed998d86559c125640f183ea`. PR #94 is the old branch based on an earlier pre-remediation SHA and should not be used as current evidence.
- Matriks PR #100 membedakan source/test coverage dari outcome acceptance: code evidence 24 PASS, 9 PARTIAL, 1 NOT_RUN; acceptance 0 PASS, 0 FAIL, 34 BLOCKED.
- Child 07 acceptance matrix validator run #25 sukses pada commit PR #100, tetapi workflow itu hanya memvalidasi struktur matrix/report; bukan menjalankan 34 skenario. [Validator run #25](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51206679425)
- PR #94 lama telah ditutup sebagai superseded. CI #433/validation #404 pada branch tersebut hanya historical dan tidak mewakili current main setelah dependency remediation PR #95.
- Tidak ada bukti staging Worker/D1, Midtrans Sandbox + email sandbox, Production owner TOTP, atau uji pada lima perangkat fisik yang mengubah status 34 skenario menjadi PASS. PR #100 telah menyegarkan dokumentasi/matriks; pelaksanaan acceptance baru hanya dapat dinilai setelah prasyarat tersebut tersedia.

### 11.3 Backup D1 Production — belum terverifikasi

- Licensing D1 encrypted backup workflow #4 gagal pada langkah Validate owner-provisioned configuration. Rerun job attempt berikutnya pada 23 Desember 2026 00:48 UTC mengulang kegagalan yang sama: delapan nama GitHub Environment wajib masih kosong. Nilai secret tidak dicatat.
- Karena gagal pada preflight awal, langkah instalasi age/AWS CLI, verifikasi 90-day R2 object-lock, Production D1 schema/migration/row-count/foreign-key check, export, encryption, upload, serta remote read-back semuanya SKIPPED.
- Artinya run #4 tidak menghasilkan bukti backup Production, tidak membuktikan object-lock, tidak memverifikasi schema live, dan tidak melakukan read-back. [Licensing D1 encrypted backup #4](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51199610950)
- D1 restore helper tetap dipin ke TEST. Tidak ada restore Production yang dilakukan.

### 11.4 Keputusan urutan eksekusi

Prompt 06 sudah dikerjakan sebagai **source dependency map** dan dipin ke source yang aktual. Namun, kondisi "acceptance relevan selesai" dari README urutan eksekusi belum terpenuhi. Karena prompt mengizinkan bagian yang belum selesai diberi label, hasilnya adalah:

- **Source map:** COMPLETE.
- **Dependency remediation:** MERGED dan current main CI green.
- **34-scenario end-to-end acceptance:** BLOCKED / NOT VERIFIED.
- **Production D1 encrypted backup + restore evidence:** BLOCKED / NOT VERIFIED.
- **GO LIVE:** NO-GO sampai acceptance dan seluruh bukti operasional yang wajib tersedia.

Tidak ada query atau perubahan data Production, transaksi provider, perubahan secret, deploy, atau restore yang dijalankan selama pembaruan status ini. Satu rerun job backup Production berhenti di konfigurasi preflight sebelum mengakses D1 atau R2.

## 12. Kesimpulan dan langkah lanjutan

1. Gunakan WORKER_ROUTE_MANIFEST sebagai inventaris 25 method/path. Catat /version.json sebagai alias saja.
2. Gunakan migration 0001–0005 sebagai dasar schema final; jangan menghitung tabel legacy sebagai tabel tambahan.
3. Pertahankan empat domain state sesuai `5. Tidak ada enum Kotlin OrderPaymentState yang perlu dipetakan.
4. Jangan klaim refund/chargeback otomatis mencabut signed license offline sebelum desain dan test lintas-device membuktikannya.
5. Jalankan acceptance eksternal pada staging/TEST yang diizinkan untuk provider/email/admin/clock; gunakan physical device matrix untuk import/update/backup. Tanpa environment atau bukti, tandai BLOCKED.
6. Dokumentasi ini tidak melakukan Production write, transaksi Midtrans, perubahan secret, deployment, atau D1 restore.

**Kesimpulan:** peta source 25 route Worker, 12 tabel D1, caller website/Android/admin/provider/cron, state boundaries, sequence flows, Room-vs-D1 data boundary dan requirement-to-test traceability sudah didefinisikan. Source/test evidence cukup untuk navigasi dan audit kode; end-to-end operational/Production acceptance tetap terpisah dan belum dinyatakan lulus.
