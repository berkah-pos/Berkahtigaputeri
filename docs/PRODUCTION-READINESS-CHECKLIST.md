# Production Readiness — Current Evidence Checklist

**Reviewed:** 23 December 2026  
**Website repository:** `berkah-pos/Berkahtigaputeri`  
**Current Website main:** `eb31866ca19d39f037470012dec2f002d00eb4d7`  
**Decision:** **NO-GO / PRODUCTION BLOCKED**

> Canonical readiness record: [`docs/PRODUCTION_READINESS.md`](./PRODUCTION_READINESS.md). This file is a concise gate checklist, not a competing source of truth. Detailed source controls, Production migration evidence, owner operations and evidence boundaries are maintained in the canonical record.

## 1. Evidence labels

| Label | Meaning |
|---|---|
| IMPLEMENTED+VERIFIED | Source and tests establish the implementation contract, or the precisely named operational run verified its stated postconditions. The layer is always stated. |
| IMPLEMENTED-UNVERIFIED | Implementation exists but the required environment/runtime outcome has not been evidenced. |
| OWNER-BLOCKED | Requires an owner-controlled account, credential, runtime operation, external receipt, device or explicit approval. |
| MISSING | Required source capability is absent. |
| FAILED | A required check actually failed at the relevant layer. |

Do not convert a successful source/CI check into Production readiness. Do not treat an old workflow or historical observation as current runtime evidence.

## 2. Verified evidence at this snapshot

| Area | Status | Evidence and exact scope |
|---|---|---|
| Website current main CI | IMPLEMENTED+VERIFIED | Website CI #471, run [51350471344](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51350471344), SUCCESS on `eb31866…`. Website CI #439, run [51202798297](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51202798297), is also SUCCESS. |
| Android current main / CI | IMPLEMENTED+VERIFIED (source/CI only) | Android current HEAD `43c5abe…`; CI #1177 run [51191293419](https://github.com/berkah-pos/btp/actions/runs/51191293419) passed on source SHA `490e017…`. Signed AAB job was SKIPPED on push. |
| Production D1 migration | OWNER-VERIFIED | Run #12 [51346723470](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51346723470), SUCCESS: migrations 0001–0005, guarded legacy-HWID finalizer, exactly 12 application tables, valid singleton `licence_config`, zero FK violations. Do not rerun the migration/finalizer. |
| D1 Time Travel | OWNER-VERIFIED | Read-only run #5 [51295413670](https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/51295413670), SUCCESS: pinned Production identity, backend `production`, current bookmark. It does not prove plan retention or restore. |
| Cloudflare Pages / Workers Build | IMPLEMENTED+VERIFIED (build checks only) | Pages check on PR #106 reported SUCCESS. Workers Build SUCCESS: Build ID `b892367b-a42f-46ae-9cca-369755ee7cb2`; Version ID `b984c9e4-d88b-4938-b981-bbf061b885b3`. Active promotion, traffic and source-to-active-version mapping remain UNVERIFIED. |
| 12-table local archive / TEST restore | IMPLEMENTED-UNVERIFIED | Source/tests exist. Current-schema Production archive and owner-approved TEST restore have not been evidenced. |
| Version endpoint | IMPLEMENTED-UNVERIFIED | Handler and source parity tests exist. Last recorded HTTP 503 is historical; current live HTTP status/body/header parity has not been freshly verified. |
| Admin/TOTP, alerts, Midtrans, V2 key, signed release, devices | OWNER-BLOCKED | See owner gates below and canonical `PRODUCTION_READINESS.md`. |

## 3. Owner-blocked gates

- [ ] **Worker active revision:** owner verifies the actual active Worker version, traffic promotion and source SHA mapping. Build ID/Version ID alone is insufficient. `WORKER_VERSION` remains reported as `unknown`; do not deploy merely to change the marker.
- [ ] **Worker settings:** owner checks required Production secrets/vars and bindings without exposing values. Source names do not prove remote configuration.
- [ ] **Admin Console:** first-owner enrollment, password+TOTP login, recovery-code custody, CSRF, session expiry, logout revocation and protected actions are verified in the intended Production environment.
- [ ] **Alerts/email:** owner supplies an existing provider delivery receipt and matching inbox confirmation, or separately approves a controlled test.
- [ ] **Midtrans:** owner confirms merchant approval and Production credential pairing; no real payment is part of this checklist.
- [ ] **D1 retention:** owner confirms actual plan and effective Time Travel retention window.
- [ ] **Local archive:** owner creates the current-schema 12-table age-encrypted archive and manifest on a trusted device, outside GitHub/Cloudflare storage, with plaintext cleanup.
- [ ] **TEST restore:** after separate approval for a Production-to-TEST data copy, the owner restores to the pinned TEST D1 and verifies manifest/checksum, all 12 counts, migrations and FK integrity; record RPO/RTO.
- [ ] **V2 signing:** owner generates/custodies V2 offline, approves public-key fingerprint parity and provisions private key through the protected Worker secret mechanism. V1 stays active.
- [ ] **Version endpoint:** fresh read-only GET of both `/api/version` and `/version.json` returns HTTP 200; raw body bytes, SHA-256, Content-Type, Cache-Control, X-Content-Type-Options and Referrer-Policy match.
- [ ] **Android release:** owner confirms Play Console package ID, approved full commit SHA, unused versionCode, `android-release` Environment and signing certificate. Signed job remains manual.
- [ ] **Staging/device acceptance:** isolated staging Worker/D1, Midtrans Sandbox and email sandbox are verified; the 34 scenarios run at the correct layer and five distinct physical Android 10–14 devices complete their applicable tests.

## 4. No-R2 and historical-evidence rules

- Current D1 recovery design is read-only Time Travel identity/bookmark checking plus an owner-operated local encrypted archive and TEST-only restore.
- Production backup run #4 is a retired R2-era workflow. It is not the current design's backup result and must not be used as an active failure.
- Production migration run #12 is migration/schema evidence; Time Travel run #5 is identity/bookmark evidence. Neither is a local archive or restore.
- A local archive does not automatically create an audit-log `BACKUP_*` record. Missing monitoring evidence remains `UNKNOWN`.
- A Worker Build SUCCESS is not evidence of an active promotion or healthy live endpoint.

## 5. Release decision

**NO-GO / PRODUCTION BLOCKED.** Keep the Production release and signed Android release blocked until every applicable owner gate has independent evidence. No deployment, migration rerun, secret/configuration mutation, payment, email, restore, key generation or signing is authorised by this documentation update.

For the full source/test inventory and dated operational record, use [`PRODUCTION_READINESS.md`](./PRODUCTION_READINESS.md).