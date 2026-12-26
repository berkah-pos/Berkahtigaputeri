# CHILD 07 — KISS INITIAL LAUNCH OVERRIDE (Owner-approved 26 December 2026)

**Applies to:** BERKAH POS initial single-owner release.  
**Canonical owner approval:** [Issue #134 comment #8086296282](https://github.com/berkah-pos/Berkahtigaputeri/issues/134#issuecomment-8086296282).  
**Supersedes:** only the five-physical-device hard blocker in older Child 07 / Prompt 05 instructions **for the initial limited release**. It does not erase the original 34-scenario matrix or claim untested devices PASS.

## 1. Simple device rule

- Initial launch requires **one real physical Android phone** controlled by the owner.
- Do not require five phones or one phone for every Android version 10–14 before the first limited launch.
- Capture the primary phone's model, Android version/API, app ID, signer fingerprint and tested APK SHA-256. Never record raw Android ID, credentials, TOTP, signing material or customer data.
- D2–D5 are **DEFERRED_POST_LAUNCH**. They are not PASS and their absence is not an initial-launch blocker.
- An emulator/CI may support repeatable UI/API-level regression. It never counts as a physical phone and cannot prove real-device HWID or hardware behavior.
- Limit initial compatibility claims to the tested phone/Android version. Expand to more devices only after initial use, before claiming broad Android 10–14 coverage, or when a real compatibility defect is found.

## 2. Initial launch checks — only the essentials

1. **Current source and automated checks.** Confirm current Android and Website/Worker main SHAs and relevant CI results. Preserve existing regression suites; do not add a new broad matrix merely to obtain another PASS.
2. **Customer APK integrity.** Before customer distribution, an authorized release owner verifies the exact Production Signed APK, stable application ID, signing-certificate continuity, approved monotonic versionCode, SHA-256 and official company HTTPS download/version manifest. A skipped signing job is not PASS. Google Play/Play Console is not required by the approved distribution model.
3. **One-phone smoke test.** On the owner's primary physical phone: install/launch the approved build; confirm app identity and HWID v2 is available; import a valid TEST licence fixture; verify invalid/tampered/wrong-HWID rejection using existing test fixtures; create a test product, perform one local test sale, view history/report, restart the app and confirm data remains available offline. Check that POS products, stock, sales and reports are not sent to Worker/D1. Do not use real customer/payment data.
4. **Licensing and payment correctness.** Retain existing automated tests for exact HWID/Ed25519 contract, server-derived price/term snapshots, authoritative provider settlement, webhook signature and idempotency, and one licence issuance per settled order. The owner-confirmed deployed staging E2E is \`OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY\`: link its original evidence; do not redeploy, repeat provider calls, send another email or recreate a transaction just for this prompt.
5. **Basic one-owner Admin.** Keep one Owner account, the existing password + TOTP baseline, existing session/CSRF/lockout controls, one simple price/config save and its audit. Keep the simple legacy config path while the active 12-table schema applies. Do not require multi-admin, policy revision preview/history/rollback, schedules, feature flags, or self-service recovery activation for the initial release. Keep sensitive-field step-up where already required.
6. **Operational release decision.** An authorized adult company representative confirms the live owner-only actions and live provider/runtime readiness through the company's approved process. Agents must not request passwords, TOTP, recovery codes, signing secrets or customer payment details in chat. A successful CI/build is not proof of live Worker version/traffic, owner acceptance or email delivery.

## 3. Preserve completed work; defer nonessential scope

- Keep the active D1 schema at migrations 0001–0005 / 12 tables for the simple initial path. Migrations 0006 and 0007 remain staged; do not apply them merely to activate advanced Admin features.
- Keep the four owner-confirmed completed workstreams exactly \`OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY\`: 12-table encrypted Production archive + authorized TEST restore; Time Travel/archive cadence/measured RPO/RTO; Ed25519 V2 provisioning/validation; deployed staging E2E. Reconcile original evidence only; never repeat these operations.
- Defer D2–D5, broad OS/RAM/device matrix, rare-device edge cases, exhaustive clock-tamper permutations, emergency key-rotation drills, multi-admin/SSO, advanced policy history/scheduling/rollback UI, and elaborate dashboards until after initial use or a concrete risk/defect justifies them.
- Do not weaken core payment verification, idempotency, licence signature/HWID validation, offline-first privacy, server authorization, CSRF, basic audit, input validation or session protection.

## 4. Status vocabulary and decision

Use these statuses for the **initial launch profile**:

- \`PASS\` — the specific initial-scope check has actual evidence.
- \`NOT_RUN\` — the check has not been performed; never convert it to PASS by assumption.
- \`BLOCKED_INITIAL_LAUNCH\` — a missing/failed essential initial-scope requirement.
- \`DEFERRED_POST_LAUNCH\` — explicitly outside initial scope; not a PASS and not a launch blocker.
- \`OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY\` — completed owner work; link existing evidence only.

The historical 34-scenario matrix remains the **full compatibility/operational acceptance record**. Do not rewrite its previous counts or claim all 34 passed. The initial limited-release decision is separate: it may become \`GO — LIMITED INITIAL RELEASE\` only when every essential item in Section 2 is evidenced and there is no initial-scope FAIL/BLOCKED item. A broad Android 10–14 compatibility claim still requires the later D1–D5 matrix.

## 5. Current evidence checkpoint (do not reset)

- Android \`main\`: \`a6601a22194a9cfde8e51c1ce2a602664e48a8c6\`. Android CI \`51875107201\` passed on code-equivalent SHA \`678c67fcb13763e3a88190f368ae1b1802bb1f97\`; signed direct-APK release job was SKIPPED, not PASS.
- Historical QA Preview \`51701815006\`: Android 10/API 29 emulator clean-install/first-launch only; supplementary evidence, not physical-device acceptance.
- Website/Worker \`main\`: \`9cb98c11898e1945dbfbaa5cbfdbb81c9e18530a\`; Recovery V1 source merge #241 is in the runtime ancestor. Post-merge CI #51900943926 passed 51/51 static-site and 241/241 Worker tests. Pages/Workers Builds checks passed, but active Worker Version/source mapping and traffic remain unverified.
- The physical primary-phone smoke, signed customer APK/official host, active Worker runtime mapping and live Owner/provider acceptance are not asserted PASS by this overlay.
- The owner-confirmed staging/backup/RPO-RTO/Ed25519 V2 workstreams remain reconciliation-only and must not be re-executed.

**Agent instruction:** use this KISS override instead of the old five-phone hard stop when evaluating initial launch. Record one simple evidence-based status, preserve all earlier history, and do not add new procedures/features unless an actual initial-launch safety defect requires them.
