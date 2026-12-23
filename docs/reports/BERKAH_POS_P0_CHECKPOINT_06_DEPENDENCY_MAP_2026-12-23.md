# Checkpoint 06 — End-to-end dependency map refresh

**Tanggal:** 23 Desember 2026  
**Repository dokumentasi:** `berkah-pos/Berkahtigaputeri`  
**Worker/website current main:** `eb31866ca19d39f037470012dec2f002d00eb4d7`  
**Android current main HEAD:** `43c5abea5070e21ffeaed8cf79a75490d08ff0da`  
**Android implementation/CI SHA:** `490e017b91de4236fe3ea8466a1f60a98e8b8b56`  
**Result:** SOURCE MAP REFRESHED; END-TO-END / OWNER ACCEPTANCE REMAINS BLOCKED

## 1. Map refresh completed

- Updated Worker/website source links from old snapshot `0138d50…` to current main `eb31866…`, which includes PR #104 no-R2 recovery and PR #105 migration path guards.
- Distinguished Android current main HEAD `43c5abe…` from Android CI #1177 source SHA `490e017…`.
- Reconfirmed exactly 25 `WORKER_ROUTE_MANIFEST` method/path entries from current `worker/src/index.ts`. `GET /version.json` is an alias of `GET /api/version`, not a 26th route.
- Retained the 12 D1 application tables and migration 0001–0005 chain; Production migration #12 separately verified their live postconditions.
- Replaced the old R2-based D1 backup sequence with the actual no-R2 sequence: read-only Time Travel identity/bookmark check; owner-local 12-table data-only export; age encryption and SHA-256 manifest; plaintext cleanup; separately approved TEST-only restore.
- Updated the backup comparison table and G-04–G-08 evidence gaps.
- Updated current CI, Worker build, migration and Time Travel run references and active-promotion boundary.
- Preserved the separate state domains and all existing API-to-caller-to-D1/test route mapping.

## 2. Evidence boundaries

| Evidence | Verified scope | Not proven |
|---|---|---|
| Website CI #439 and #471 | Both SUCCESS; #471 on current main | Active Worker promotion or live runtime |
| Cloudflare Pages / Workers Build PR #106 | Build/deployment checks SUCCESS | Active Worker traffic or source revision mapping |
| Production D1 migration #12 | Migrations 0001–0005, finalizer, exactly 12 tables, config singleton, zero FK violations | Archive, restore, runtime readiness |
| D1 Time Travel check #5 | Pinned Production identity, backend `production`, current bookmark | Retention, local archive, TEST restore, RPO/RTO |
| Local archive/TEST restore helpers | Source/tests and safety guards exist | Real current-schema archive and approved restore execution |
| Android CI #1177 | CI quality jobs passed on source SHA `490e017…`; signed job skipped | Signed AAB/APK, Play Store, physical devices |

## 3. Remaining gaps

- Active Cloudflare Worker promotion, active traffic and deployed revision → source SHA mapping.
- Fresh read-only GET and exact parity for Production `/api/version` and `/version.json`; historical 503 remains historical.
- Effective Time Travel retention, owner-approved archive cadence, current 12-table local archive, TEST restore and measured RPO/RTO.
- Owner Admin TOTP/session/recovery, provider alert receipt, Midtrans Production readiness and V2 key provisioning.
- Deployed staging Worker/D1, Midtrans Sandbox and email-sandbox acceptance.
- Five distinct physical Android 10–14 device records.
- Child 07 scenario 20 daily-cadence interpretation must be resolved in the SSOT without changing the original requirement silently.

**Decision: source map complete; 34-scenario acceptance and Production remain NO-GO / BLOCKED.**