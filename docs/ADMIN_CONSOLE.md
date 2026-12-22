# Admin Console dan Monitoring UI

## Status implementasi

Halaman owner tersedia pada route statis \`/admin/\`. Halaman ini menggunakan endpoint admin Worker yang sudah ada; tidak ada route, binding, atau kontrol keamanan backend yang ditambahkan atau dilemahkan.

UI memakai same-origin request dengan \`credentials: "same-origin"\` dan \`cache: "no-store"\`. Cookie session tetap dikelola Worker sebagai \`Secure; HttpOnly; SameSite=Lax\` pada path \`/api/admin\`. CSRF token login hanya berada di memori halaman dan dikirim sebagai \`X-CSRF-Token\` pada operasi tulis. Password, cookie session, TOTP, recovery token, provisioning URI, maupun signed license tidak disimpan ke browser storage. UI tidak menampilkan isi token/secret sekali-pakai; provisioning URI, recovery codes, recovery token, dan signed license hanya mempunyai aksi salin ke clipboard. Gunakan clipboard pada browser HTTPS yang tepercaya dan jangan membagikan hasilnya.

Semua rendering data API menggunakan text nodes, bukan HTML mentah. Daftar lisensi hanya memakai \`email_masked\` dan \`hwid_masked\` dari Worker, kemudian melakukan masking tambahan di UI. Audit UI tidak merender actor/session ID, old/new JSON, payload alert, email, maupun HWID. API tetap menjadi otoritas untuk session, CSRF, lockout, validasi konfigurasi, dan TOTP re-auth.

## Alur owner

1. Owner menyiapkan secret Worker melalui mekanisme secret management resmi. Nilai secret tidak boleh dimasukkan ke repository, workflow PR, atau dokumen ini.
2. Owner membuka \`/admin/\`, memasukkan \`ADMIN_ENROLLMENT_SETUP_TOKEN\`, lalu memulai enrolment pertama.
3. Browser menyalin URI \`otpauth://\` secara langsung ke clipboard. URI ini memuat TOTP secret; jangan letakkan di chat, tiket, screenshot, log, atau clipboard manager bersama. Impor URI ke authenticator milik owner.
4. Owner mengonfirmasi password kuat (minimal 16 karakter sesuai validator backend) dan kode TOTP. Recovery codes hanya tersedia sekali. Salin ke password manager atau media offline yang berada di bawah kendali owner.
5. Setelah enrolment, owner login menggunakan password dan TOTP. Logout mencabut session server-side dan menghapus cookie.
6. Setelah refresh halaman, CSRF token memori tidak tersedia lagi. Login kembali untuk memperoleh CSRF token baru; session sebelumnya tetap dibatasi oleh expiry Worker (8 jam) dan cookie session tidak pernah diekspos ke JavaScript.

Endpoint enrolment tetap satu kali: Worker menolak enrolment bila admin telah ACTIVE atau sesi enrolment sebelumnya masih berlaku. Bila proses awal terputus sebelum konfirmasi, tunggu expiry enrolment (15 menit) atau jalankan prosedur pemulihan owner yang telah disetujui. Jangan mengubah status D1 secara manual.

## Worker secret / konfigurasi yang dibutuhkan

Sebelum enrolment dan operasi penuh, owner perlu memastikan secret berikut tersedia pada environment Worker yang tepat:

- \`ADMIN_ENROLLMENT_SETUP_TOKEN\` — token enrolment pertama yang kuat, disimpan dan disampaikan ke operator owner melalui jalur privat.
- \`ADMIN_TOTP_ENCRYPTION_KEY\` — base64 untuk key enkripsi 32-byte TOTP.
- \`ADMIN_RECOVERY_PEPPER\` — base64 untuk pepper 32-byte recovery code.
- \`OWNER_ALERT_EMAIL\`, \`RESEND_API_KEY\`, \`RESEND_FROM_ADDRESS\` — dibutuhkan untuk alert owner. Config write, reset HWID, dan clock recovery gagal tertutup ketika alert belum siap.
- \`EMAIL_OUTBOX_ENCRYPTION_KEY\` — dibutuhkan untuk resend lisensi.
- Signing key Worker yang saat ini telah diverifikasi oleh gate Production readiness — dibutuhkan untuk menerbitkan ulang signed license setelah reset HWID.

Jangan menyalin nilai secret ke browser console, issue, PR, log, atau environment website publik. Browser hanya menerima hasil API sesuai kontraknya.

## Kontrol tindakan

| Fitur | Endpoint Worker | Kontrol |
|---|---|---|
| Enrolment | \`POST /api/admin/enroll/start\`, \`POST /api/admin/enroll/confirm\` | One-time setup token, key availability, expiry, password strength, TOTP |
| Login | \`POST /api/admin/login\` | Password + TOTP, per-IP lockout, generic credential failure |
| Logout | \`POST /api/admin/logout\` | Session cookie + CSRF; session dicabut server-side |
| Lisensi / audit / monitoring / config read | \`GET /api/admin/licenses\`, \`/audit\`, \`/monitoring\`, \`/config\` | Session valid |
| Resend | \`POST /api/admin/resend\` | Session + CSRF, idempotent email outbox; tidak mengubah lisensi |
| Reset HWID | \`POST /api/admin/hwid-reset\` | Session + CSRF + TOTP ulang + alasan + cooldown + trial/HWID checks + alert owner |
| Clock recovery | \`POST /api/admin/clock-recovery\` | Session + CSRF + TOTP ulang + recovery pepper + alert owner; token 24 jam |
| Config write | \`PUT /api/admin/config\` | Session + CSRF + server-side range validation; TOTP ulang untuk harga/trial sensitif; alert owner wajib |

UI tidak menganggap tombol disabled atau validasi browser sebagai kontrol keamanan. Worker tetap harus menerima dan memvalidasi seluruh request secara mandiri.

## Monitoring dan batas bukti

Endpoint \`GET /api/admin/monitoring\` menyediakan:

- Status endpoint Worker dan waktu server.
- Jumlah email outbox berdasarkan status.
- Jumlah webhook berdasarkan processing status.
- Jejak cron harian berdasarkan event \`CRON_*\` di audit log.
- Event backup berdasarkan \`BACKUP_*\` di audit log.
- Health record terakhir bila ada \`WORKER_HEALTH\`.

Tidak adanya record tidak berarti layanan sehat; UI menampilkan \`UNKNOWN\`. Worker saat ini tidak mengirim health heartbeat \`WORKER_HEALTH\` secara terjadwal melalui endpoint tersebut, dan pipeline backup R2 tidak menulis event backup ke audit D1 pada setiap run. Karena itu bagian health/backup dapat tetap UNKNOWN sampai tersedia sumber bukti yang terhubung. UI tidak mengklaim keberhasilan backup hanya berdasarkan keberhasilan membaca API. Status cron/webhook/outbox menggambarkan record yang tersimpan, bukan jaminan provider eksternal selalu sehat.

## BLOCKED — tindakan owner sebelum penggunaan Production

- **BLOCKED:** Owner harus memasang dan menguji secret enrolment, enkripsi TOTP, dan recovery pepper pada Worker environment yang benar.
- **BLOCKED:** Owner harus menyelesaikan enrolment pertama, menyimpan recovery codes, lalu menguji login/logout.
- **BLOCKED:** Owner harus memverifikasi Resend dan alert email pada jalur yang terotorisasi. Jangan gunakan data pelanggan nyata pada pengujian.
- **BLOCKED:** Owner harus memverifikasi backup retention dan hasil backup/restore secara terpisah sesuai \`docs/PRODUCTION_READINESS.md\`. Monitor UI yang menampilkan UNKNOWN bukan pengganti bukti backup.
- **BLOCKED:** Production tetap BLOCKED sampai seluruh gate readiness Production terdahulu mendapat bukti owner yang valid. PR ini tidak mengaktifkan v2 signing key atau mengubah credential, D1, R2, payment, email, maupun deployment live.

## Tes

- \`node --experimental-strip-types --test worker/tests/admin-console-contract.test.mjs\`
- \`node --test scripts/tests/admin-console.test.mjs\`
- \`npm run test:worker\`
- \`npm run test:acceptance\`
- \`npm run build\`
- \`npm run check:site\`

Static/contract tests tidak menjalankan browser sungguhan. Uji operasional Production memerlukan provisioning dan persetujuan owner terpisah.
