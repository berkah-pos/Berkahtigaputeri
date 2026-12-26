# Admin Console dan Monitoring UI

## Status implementasi

Halaman owner tersedia pada route statis `/admin/`. Profil UI rilis awal mengikuti keputusan KISS pada Issue #134: tiga bagian yang terlihat setelah login adalah **Harga & konfigurasi**, **Lisensi & tindakan**, dan **Audit**. Monitoring lanjutan, self-service account recovery, serta policy revision/schedule/rollback tetap berada di luar UI rilis awal. Implementasi backend yang sudah ada tetap dipertahankan; tidak ada binding atau kontrol keamanan yang dilemahkan.

Admin membuka tab Harga & konfigurasi setelah login. Satu tombol **Simpan perubahan** memakai `PUT /api/admin/config` selama schema aktif masih pada baseline 12 tabel (migration 0001–0005). Worker tetap memvalidasi input, mewajibkan CSRF dan sesi owner, mencatat audit dalam D1 batch, mengantrekan alert, dan meminta TOTP ulang untuk perubahan harga/trial sensitif. Bila Worker menjawab `POLICY_API_REQUIRED`, UI menolak perubahan dan tidak beralih otomatis ke policy preview. Migration 0006/0007 tetap staged dan tidak diaktifkan oleh halaman ini.

UI memakai same-origin request dengan `credentials: "same-origin"` dan `cache: "no-store"`. Cookie session tetap dikelola Worker sebagai `Secure; HttpOnly; SameSite=Lax` pada path `/api/admin`. CSRF token login hanya berada di memori halaman dan dikirim sebagai `X-CSRF-Token` pada operasi tulis. Password, cookie session, TOTP, token, provisioning URI, maupun signed license tidak disimpan ke browser storage. Pada profil awal, aksi salin satu kali hanya tersedia untuk provisioning awal, recovery codes enrolment, signed license hasil reset, dan clock-recovery token. Self-service recovery V1 tidak ditampilkan atau dipanggil oleh UI awal. Gunakan clipboard pada browser HTTPS yang tepercaya dan jangan membagikan hasilnya.

Semua rendering data API menggunakan text nodes, bukan HTML mentah. Daftar lisensi hanya memakai \`email_masked\` dan \`hwid_masked\` dari Worker, kemudian melakukan masking tambahan di UI. Audit UI tidak merender actor/session ID, old/new JSON, payload alert, email, maupun HWID. API tetap menjadi otoritas untuk session, CSRF, lockout, validasi konfigurasi, dan TOTP re-auth.

## Alur owner

1. Owner menyiapkan secret Worker melalui mekanisme secret management resmi. Nilai secret tidak boleh dimasukkan ke repository, workflow PR, atau dokumen ini.
2. Owner membuka \`/admin/\`, memasukkan \`ADMIN_ENROLLMENT_SETUP_TOKEN\`, lalu memulai enrolment pertama.
3. Browser menyalin URI \`otpauth://\` secara langsung ke clipboard. URI ini memuat TOTP secret; jangan letakkan di chat, tiket, screenshot, log, atau clipboard manager bersama. Impor URI ke authenticator milik owner.
4. Owner mengonfirmasi password kuat (minimal 16 karakter sesuai validator backend) dan kode TOTP. Recovery codes hanya tersedia sekali. Salin ke password manager atau media offline yang berada di bawah kendali owner.
5. Setelah enrolment, owner login menggunakan password dan TOTP. Logout mencabut session server-side dan menghapus cookie.
6. Setelah refresh halaman, CSRF token memori tidak tersedia lagi. Login kembali untuk memperoleh CSRF token baru; session sebelumnya tetap dibatasi oleh expiry Worker (8 jam) dan cookie session tidak pernah diekspos ke JavaScript.

Endpoint enrolment tetap satu kali: Worker menolak enrolment bila admin telah ACTIVE atau sesi enrolment sebelumnya masih berlaku. Bila proses awal terputus sebelum konfirmasi, tunggu expiry enrolment (15 menit) atau jalankan prosedur pemulihan owner yang telah disetujui. Jangan mengubah status D1 secara manual.

## Pemulihan akun Owner — Recovery V1 (DEFERRED_POST_LAUNCH)

Implementasi Worker, kontrak API, dan tes Recovery V1 tetap berada di source, tetapi UI Admin rilis awal tidak menampilkan tautan pemulihan, tidak menyediakan formulir recovery, dan tidak menukar token `#recover=` dengan Worker. Bila tautan lama dibuka, browser segera menghapus fragment dari address bar dan menampilkan pemberitahuan bahwa self-service recovery belum diaktifkan. Tidak ada recovery request/start/confirm yang dikirim oleh UI awal.

Recovery V1 tetap ditunda sampai owner secara terpisah menyetujui urutan schema, TEST acceptance, konfigurasi provider, Worker release, dan live acceptance. Migration 0006/0007 tetap staged; tidak ada migration atau account recovery operation yang dijalankan oleh perubahan UI ini.

### Kontrak backend untuk rilis mendatang

Alur pemulihan:

1. Owner meminta tautan dari layar login. Worker membatasi hingga 3 permintaan per IP per 60 menit dan satu pengiriman per hash email owner setiap 15 menit; cooldown email tetap generik dan tidak membatalkan tautan yang masih aktif. Respons selalu HTTP 202.
2. Worker membuat token acak 256-bit, menyimpan hanya SHA-256 token, email hash dan IP hash di D1, lalu mengirim tautan melalui Resend ke \`OWNER_ALERT_EMAIL\`. Token disimpan di URL fragment \`/admin/#recover=…\` agar tidak ikut dikirim sebagai HTTP path/query atau Referer.
3. Tautan berlaku 15 menit dan hanya dapat digunakan satu kali. Request pemulihan baru membatalkan tautan/challenge sebelumnya yang belum selesai.
4. Setelah tautan diklaim, Worker membuat authenticator secret baru dan menyimpannya dalam bentuk terenkripsi dengan \`ADMIN_TOTP_ENCRYPTION_KEY\`. Owner menyalin URI provisioning langsung ke authenticator baru, lalu membuat password kuat minimal 16 karakter dan memasukkan TOTP enam digit dari authenticator baru.
5. Maksimal lima TOTP salah diperbolehkan pada challenge; setelah itu challenge dicabut. Sesi klaim berlaku 15 menit.
6. Konfirmasi berhasil mengganti password dan TOTP, mengganti sepuluh recovery codes lama dengan sepuluh kode baru, mencabut semua Admin session lama, mencatat audit \`ADMIN_CREDENTIALS_RECOVERED\`, dan mengantrekan alert owner. Recovery codes baru hanya ditampilkan sekali; simpan di password manager atau media offline yang dikendalikan owner.

Worker tidak mengungkapkan apakah akun owner aktif atau apakah email terkirim lewat respons permintaan. Token email dan recovery ID hanya disimpan sebagai hash; pending TOTP secret dienkripsi. Password, token, TOTP, provisioning URI, dan recovery codes tidak disimpan pada browser storage. Tidak ada alamat email alternatif, reset melalui data pelanggan, atau bypass manual D1. Kehilangan akses ke email owner terdaftar memerlukan proses pemulihan perusahaan di luar aplikasi; jangan mengganti recipient lewat request publik.

**Database gate:** \`worker/staged-migrations/0007_admin_account_recovery.sql\` menambah tabel recovery. Migration ini STAGED ONLY dan harus diterapkan setelah migration 0006 pada jalur TEST yang terotorisasi, diuji/di-backup sesuai readiness gate, lalu mendapat persetujuan rilis terpisah. Migration 0007 tidak ditambahkan ke \`worker/migrations/\`, tidak dijalankan pada TEST/Production oleh implementasi source ini, dan fitur belum tersedia live sampai schema berurutan dan Worker release disetujui.

## Worker secret / konfigurasi yang dibutuhkan

Sebelum enrolment dan operasi owner, owner perlu memastikan secret berikut tersedia pada environment Worker yang tepat. Secret Recovery V1 dan mekanisme email khusus recovery hanya diperlukan ketika recovery diaktifkan melalui rilis terpisah:

- \`ADMIN_ENROLLMENT_SETUP_TOKEN\` — token enrolment pertama yang kuat, disimpan dan disampaikan ke operator owner melalui jalur privat.
- \`ADMIN_TOTP_ENCRYPTION_KEY\` — base64 untuk key enkripsi 32-byte TOTP.
- \`ADMIN_RECOVERY_PEPPER\` — base64 untuk pepper 32-byte recovery code.
- \`OWNER_ALERT_EMAIL\`, \`RESEND_API_KEY\`, \`RESEND_FROM_ADDRESS\` — dibutuhkan untuk alert owner. Config write, reset HWID, dan clock recovery gagal tertutup ketika alert belum siap.
- \`EMAIL_OUTBOX_ENCRYPTION_KEY\` — dibutuhkan untuk resend lisensi.
- Signing key Worker yang saat ini telah diverifikasi oleh gate Production readiness — dibutuhkan untuk menerbitkan ulang signed license setelah reset HWID.

Jangan menyalin nilai secret ke browser console, issue, PR, log, atau environment website publik. Browser hanya menerima hasil API sesuai kontraknya.

## Kontrol tindakan

Tabel berikut mencatat kontrak endpoint Worker yang dipertahankan. Baris Recovery V1 dan policy lifecycle adalah backend/source-only untuk rilis awal; halaman Admin awal tidak menampilkan kontrol tersebut dan tidak mengirim request terkait.

| Fitur | Endpoint Worker | Kontrol |
|---|---|---|
| Enrolment | \`POST /api/admin/enroll/start\`, \`POST /api/admin/enroll/confirm\` | One-time setup token, key availability, expiry, password strength, TOTP |
| Login | \`POST /api/admin/login\` | Password + TOTP, per-IP lockout, generic credential failure |
| Logout | \`POST /api/admin/logout\` | Session cookie + CSRF; session dicabut server-side |
| Recovery request | `POST /api/admin/recovery/request` | Public, generic response HTTP 202, fixed owner email, 3 requests/IP/hour, one send per owner-email hash/15 minutes, 15-minute one-time token |
| Recovery setup | `POST /api/admin/recovery/start` | One-time email token hash, 15-minute claimed challenge, encrypted pending TOTP secret |
| Recovery confirm | `POST /api/admin/recovery/confirm` | New strong password + new TOTP, 5-attempt limit, rotate password/TOTP/codes, revoke all sessions, audit + owner alert |
| Lisensi / audit / monitoring / config read | \`GET /api/admin/licenses\`, \`/audit\`, \`/monitoring\`, \`/config\` | Session valid |
| Resend | \`POST /api/admin/resend\` | Session + CSRF, idempotent email outbox; tidak mengubah lisensi |
| Reset HWID | \`POST /api/admin/hwid-reset\` | Session + CSRF + TOTP ulang + alasan + cooldown + trial/HWID checks + alert owner |
| Clock recovery | \`POST /api/admin/clock-recovery\` | Session + CSRF + TOTP ulang + recovery pepper + alert owner; token 24 jam |
| Draft policy | `POST /api/admin/policies/validate`, `POST /api/admin/policies/preview` | Session + CSRF; typed validation; preview server-generated dan read-only |
| Apply policy | `POST /api/admin/policies/apply` | Session + CSRF + expected-revision CAS + idempotency key + reason; TOTP ulang untuk harga/trial sensitif; alert owner wajib |
| Policy history | `GET /api/admin/policies`, `GET /api/admin/policies/history` | Session; immutable snapshot checksum verified; current/preview fail closed on compatibility drift |
| Legacy config write | `PUT /api/admin/config` | Tersedia hanya sebelum migration 0006 aktif; setelah policy schema aktif Worker menolak dengan `POLICY_API_REQUIRED` agar revision history tidak dapat dilewati |

UI tidak menganggap tombol disabled atau validasi browser sebagai kontrol keamanan. Worker tetap harus menerima dan memvalidasi seluruh request secara mandiri.

## Monitoring dan batas bukti (ADVANCED UI DEFERRED)

Tab monitoring tidak ditampilkan dan endpoint monitoring tidak dipanggil pada initial owner load rilis awal. Endpoint read-only `GET /api/admin/monitoring` beserta klasifikasi evidencenya tetap dipertahankan untuk rilis lanjutan. Endpoint tersebut membaca agregat berikut dari D1:

- Status response Worker dan waktu server.
- Jumlah email outbox berdasarkan status.
- Jumlah webhook berdasarkan processing status.
- Sepuluh jejak cron terakhir dari event `CRON_*` pada `audit_log`.
- Sepuluh event backup terakhir dari `BACKUP_*` pada `audit_log`.
- Record `WORKER_HEALTH` terakhir, bila ada.

Batas interpretasi penting untuk desain recovery no-R2:

1. Workflow D1 Time Travel terjadwal/manual hanya memverifikasi database Production yang dipatok, backend `production`, dan current bookmark. Workflow tersebut tidak menulis event `BACKUP_*` ke D1.
2. Local encrypted archive adalah operasi manual owner pada perangkat tepercaya. Script archive menulis file archive dan manifest lokal; ia tidak menulis event audit `BACKUP_*` ke D1.
3. Karena tidak ada event audit yang menghubungkan kedua operasi tersebut ke monitoring D1, daftar `backup_runs` yang kosong harus tetap ditampilkan sebagai `UNKNOWN`/tidak ada bukti, bukan PASS atau bukti backup gagal.
4. Worker source saat ini tidak menghasilkan periodic `WORKER_HEALTH` heartbeat. Bila `latest_health_record` kosong, UI harus tetap menampilkan `UNKNOWN`; jangan membuat record sintetis atau mengklaim health-monitoring sudah tersedia.
5. Record cron, webhook dan outbox menunjukkan data yang tersimpan pada tabel terkait, bukan jaminan bahwa provider eksternal selalu sehat atau bahwa email sudah masuk ke inbox owner.

Monitoring endpoint bersifat read-only dan tidak menambahkan route atau mengubah kontrol keamanan. Status backup dan health yang belum mempunyai sumber bukti tetap UNKNOWN.

## BLOCKED — tindakan owner sebelum penggunaan Production

- **BLOCKED:** Owner harus memasang dan menguji secret enrolment, enkripsi TOTP, dan recovery pepper pada Worker environment yang benar.
- **BLOCKED:** Owner harus menyelesaikan enrolment pertama, menyimpan recovery codes, lalu menguji login/logout.
- **BLOCKED:** Owner harus memverifikasi Resend dan alert email pada jalur yang terotorisasi. Jangan gunakan data pelanggan nyata pada pengujian.
- **BLOCKED:** Owner harus memverifikasi retensi D1 Time Travel, archive lokal terenkripsi, serta restore TEST secara terpisah sesuai `docs/PRODUCTION_READINESS.md`. Endpoint monitoring read-only bukan pengganti bukti tersebut.
- **DEFERRED_POST_LAUNCH:** Self-service Recovery V1 UI/activation dan migration 0007. Backend source tetap tersedia; fitur ini tidak diperlukan untuk initial Admin UI acceptance dan tidak boleh diaktifkan melalui operasi tidak terotorisasi.

## Tes

- \`node --experimental-strip-types --test worker/tests/admin-console-contract.test.mjs\`
- \`node --test scripts/tests/admin-console.test.mjs\`
- \`npm run test:worker\`
- \`npm run test:acceptance\`
- \`npm run build\`
- \`npm run check:site\`

Static/contract tests tidak menjalankan browser sungguhan. Uji operasional Production memerlukan provisioning dan persetujuan owner terpisah.



## Policy lifecycle — Prompt 15 (DEFERRED_POST_LAUNCH)

Policy lifecycle API, schema, dan UI source tetap dipertahankan untuk rilis lanjutan. Pada initial KISS Admin UI, tab Kebijakan & revisi tidak ditampilkan, route navigasi dibatasi pada tiga tab awal, serta initial data load tidak memanggil policy lifecycle endpoints. Migration 0006/0007 tidak dijalankan.

Tab **Draft konfigurasi** hanya mengumpulkan nilai draft. Tombol **Validasi & pratinjau** memanggil Worker `POST /api/admin/policies/validate` dan `POST /api/admin/policies/preview`; tidak ada perubahan D1, audit apply, atau owner alert pada tahap preview.

Tab **Kebijakan & revisi** menampilkan:
- Revision aktif, waktu aktivasi, checksum SHA-256 dan status ketersediaan schema.
- Diff sebelum/sesudah yang dikembalikan server, status risiko, dan persyaratan TOTP step-up.
- Revision history dengan actor type/identifier tersingkat, waktu dibuat, waktu efektif, alasan, checksum, dan state `ACTIVE`, `SCHEDULED`, `SUPERSEDED`, atau `REJECTED`.
- Lifecycle event tanpa menampilkan idempotency key, request digest, session cookie, TOTP, payload audit atau secret.

**Apply** memerlukan alasan 8–500 karakter, expected revision dan idempotency key yang dibuat di memori halaman. TOTP dibaca langsung dari field, dikirim sekali, lalu segera dikosongkan; TOTP tidak dimasukkan ke state, storage browser, log atau query string. Bila respons jaringan tidak pasti, tombol retry memakai idempotency key dan body perubahan yang sama. UI tidak mengirim ulang otomatis. Setelah stale revision atau idempotency conflict, draft dibatalkan dan status terbaru dimuat ulang.

**Rollback** adalah preview atas snapshot historis. UI menghitung field yang berbeda terhadap snapshot aktif, lalu meminta Worker memvalidasi dan menghasilkan diff. Apply rollback membuat revision baru; revision historis tidak dihapus, dipindah mundur, atau ditulis ulang.

Waktu efektif saat ini ditampilkan sebagai **langsung setelah apply berhasil**. Penjadwalan dan aktivasi pada waktu mendatang adalah bagian Prompt 17 dan tidak disimulasikan oleh UI Prompt 15.

### Simpan konfigurasi dengan satu tindakan

Tab **Harga & konfigurasi lisensi** memiliki satu tombol **Simpan perubahan**. Selama migration 0006 belum aktif, tombol ini menggunakan `PUT /api/admin/config` yang sudah tersedia di Worker. Endpoint tersebut tetap mensyaratkan sesi Owner aktif dan CSRF, memvalidasi range di Worker, menulis `licence_config` dan audit `CONFIG_CHANGED` dalam satu D1 batch, serta mengantrekan notifikasi owner. Perubahan `price_monthly`, `price_annual`, `trial_days`, dan `trial_enabled` meminta TOTP enam digit; field TOTP hanya dikirim bersama permintaan dan langsung dikosongkan. Perubahan lain tidak meminta TOTP ulang.

Jika migration 0006 diaktifkan pada rilis terpisah, endpoint lama akan mengembalikan `POLICY_API_REQUIRED` tanpa menulis data. UI rilis awal sengaja tidak membuka validate/preview dan tidak melakukan fallback; perubahan gagal tertutup sampai owner menyetujui dan merilis jalur policy lifecycle yang sesuai. Dengan demikian, endpoint satu-langkah tidak pernah melewati revision control setelah schema revision diaktifkan.

Harga dan durasi merupakan snapshot untuk order yang telah diterima. Perubahan hanya memengaruhi pesanan atau permintaan baru sesuai aturan snapshot Worker; tidak mengubah order, lisensi, atau trial yang sudah diterima. Website `/harga/` dan Android Licensing membaca `GET /api/config`; Android menyimpan cache konfigurasi terakhir untuk tampilan offline. Data kasir, produk, stok dan transaksi tetap lokal di Room. Session expiry mengembalikan layar login; provider alert yang belum siap menolak apply; stale tab menampilkan conflict dan memuat ulang history. Seluruh request tetap same-origin, `credentials: same-origin`, `cache: no-store`, CSRF untuk seluruh operasi tulis (POST/PUT), dan rendering memakai text nodes.

Pengujian UI/contract bersifat static dan in-memory. Agent tidak login ke Admin, tidak melakukan live config write, tidak mengirim email, dan tidak menjalankan migration atau rollback di TEST/Production.
