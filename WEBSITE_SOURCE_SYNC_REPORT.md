# WEBSITE_SOURCE_SYNC_REPORT

**Prompt:** 12 — Synchronize Website Product, Guide, Privacy and Validators with Android Main  
**Gate:** PASS for the source-synchronized website changes; final report-commit CI is tracked in PR #59.  
**Date:** 13 December 2026

## 1. Repository and revisions

- Website repository: `berkah-pos/Berkahtigaputeri`
- Website base branch: `main`
- Website base SHA: `5d53654807f0b3404ecf1e39ddc1f20b7af3f682`
- Feature branch: `docs/prompt-12-website-source-sync`
- Source-synchronized website commit tested by workflow run #245: `818b62c31130f0952fe7d8e50e1b264958f6646e`
- Android source of truth: `berkah-pos/btp` `main`
- Android main SHA: `7fc7f71fbb3df061abb040901ce8064ecf2680ee`
- Android main Git tree: `9b933b8db3c96d5acca00f844d639949761f61dd`

Android verification used:
- Android CI #939 succeeded on the exact Android main commit: https://github.com/berkah-pos/btp/actions/runs/49047890481
- POS / Room Instrumentation #741 succeeded on test commit `ed584b4e7bc53639418bccc9f8e59f15d72bf04e`; that commit has the same Git tree as Android main: https://github.com/berkah-pos/btp/actions/runs/49047181875

## 2. Files inspected

Website:
- `AGENTS.md`, `README.md`, `package.json`, `package-lock.json`, `.nvmrc`
- `.github/workflows/pull-request-check.yml`, `.github/workflows/website.yml`
- `scripts/validate-site.mjs`
- `src/pages/berkah-pos.astro`
- `src/pages/panduan.astro`
- `src/pages/kebijakan-privasi.astro`
- `src/pages/syarat-ketentuan.astro`
- `src/pages/ai-insight.astro`

Android source read-only:
- `AGENTS.md`, `README.md`
- ADR-QRIS-001 and QRIS payment documentation
- Backup service, backup validation and privacy/data-safety documentation
- QRIS reconciliation rules, entity/DAO/repository implementation and UI
- Return entities/repository/UI, Profit Intelligence calculator, dashboard and PDF summary generation

## 3. Files changed

- `README.md`
- `scripts/validate-site.mjs`
- `src/pages/ai-insight.astro`
- `src/pages/berkah-pos.astro`
- `src/pages/kebijakan-privasi.astro`
- `src/pages/panduan.astro`
- `src/pages/syarat-ketentuan.astro`

No Android files, website workflow definitions, Cloudflare settings, secrets, domains, or deployment configuration were changed. No new dependency was added.

## 4. Source-aligned content findings and changes

### QRIS V1

The website now describes QRIS as provider-neutral and manual-first:
- Cashier confirmation requires checking funds through the merchant's official channel.
- A transaction saved without verified payment remains `PENDING_VERIFICATION`; its paid amount and change are zero, and pending is not described as received funds.
- Statement reconciliation V1 uses manual entry and explicit cashier confirmation.
- Candidate matching is described as a suggestion, not proof of payment.
- The website does not market active CSV/XLS/XLSX statement imports, provider-specific file formats, bank/PJP APIs, gateways, callbacks, or automatic verification.
- Previously stored statement metadata may still preserve historical source labels such as CSV; that metadata is not current file-import support. Original CSV bytes are not stored.

### Returns, restocking and refunds

- Returns are recorded against paid sales and are limited to quantities not already returned.
- Restocking is conditional on the product and eligible historical cost data.
- Sales and tax reversals are recorded for returns; HPP reversal follows eligible returned quantities actually restocked.
- The recorded cash refund amount is a record only. BERKAH POS does not send money or execute a refund transfer.
- The P&L accounts for return reversals recorded in the selected return period.
- Sales Growth Candle and sales velocity do not subtract returns; the website now states this limitation.

### Backup and privacy

- Export is plaintext JSON `BERKAH_POS_BACKUP`, schema v8, maximum 25 MiB.
- Restore supports schema versions 2–8; legacy transactions without `paymentStatus` restore as `PAID`.
- No backup password, encryption or app-side password recovery is claimed.
- The backup disclosures enumerate POS/financial/return data, statement batches and normalized entries, reconciliations, and the low-stock threshold.
- Raw CSV content, QRIS merchant configuration/image, and theme preferences are disclosed as excluded.
- Users are told to protect the file and avoid careless sharing.

### Product and predictive claims

- Product overview and guide distinguish paid from pending QRIS transactions and describe pending count/amount, including outstanding transactions from prior days, in the dashboard/PDF.
- Forecast requirements remain 56 complete, sequential local calendar days for a seven-day horizon.
- Sales velocity uses paid-sale units over 28 complete local calendar days and does not net returned units.
- Stock coverage is conditional and is not represented as a certain stockout date or purchase recommendation.
- Anomaly indicators remain statistical candidates for human review, not fraud findings.
- Profit Intelligence retains unknown HPP/loss data as unknown rather than silently treating it as zero.

## 5. Validator and README synchronization

- The README source pin now uses Android main commit `7fc7f71fbb3df061abb040901ce8064ecf2680ee` and tree `9b933b8db3c96d5acca00f844d639949761f61dd`.
- README CI references use Android CI #939 and POS / Room Instrumentation #741, with the latter correctly described as a same-tree test commit rather than an identical commit SHA.
- Required validator markers now assert the visible provider-neutral QRIS, manual statement entry, backup security, excluded preferences/configuration, returns/refunds, and analytics limitations.
- Forbidden markers reject stale BRI-specific setup/reference claims, active CSV-import claims, and the obsolete claim that return/refund recording is unsupported.
- Existing link, sitemap, metadata, guide structure, topic-card, focus-visible, reduced-motion and text-contrast checks were retained.

## 6. Website PR and competing PR review

- Website PR #59: https://github.com/berkah-pos/Berkahtigaputeri/pull/59
- PR base SHA: `5d53654807f0b3404ecf1e39ddc1f20b7af3f682`
- Source-synchronized code head tested by run #245: `818b62c31130f0952fe7d8e50e1b264958f6646e`
- PR remains open and unmerged.

Reviewed open website PRs #54, #55, #57, #16 and #17. Their heads are based on older website main revisions and differ from the current base. Useful return/privacy material was assessed against Android main. Older statements describing active CSV parsing or BRI-specific import behavior were not reused. No competing PR was merged or closed.

## 7. Commands and validation actually executed

The local container did not run an independent Node/Astro checkout build. The repository's PR workflow ran the required commands against the PR source in GitHub Actions:

- `python3 .github/scripts/check-actions-security.py` — PASS; three workflows passed pinned-action, allowlist, permission and checkout-policy checks.
- `node --version` — `v22.23.5`, matching `.nvmrc`.
- `npm --version` — `10.9.9`.
- `npm ci --no-audit --no-fund` — PASS; 197 packages installed from the lockfile.
- `npm audit --audit-level=high` — PASS at the configured high-severity threshold. It reported four moderate transitive `css-what` advisories through `css-select`/`svgo` in the Astro dependency tree. The suggested `npm audit fix --force` would downgrade Astro to 5.15.9, so it was not run; no dependency or lockfile change was made.
- `npm run build` — PASS; Astro generated all 10 static pages in `dist`.
- `npm run check:site` — PASS; `scripts/validate-site.mjs` and `scripts/check-text-contrast.mjs` both completed. The validator reported 10 pages, 3 required assets, metadata, README Android source pin, website feature claims, sitemap and internal links checked.
- Cloudflare Pages status check — SUCCESS for the PR head. This is a status result only; no browser-based visual preview inspection was performed.

Workflow evidence for the synchronized content commit:
- Pull request website validation run #245: https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/49049904650
- Build/validation job: https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/49049904650/job/150876201665
- Cloudflare Pages check: https://github.com/berkah-pos/Berkahtigaputeri/runs/150876301840

The initial PR validation run #244 failed because several newly added validator markers did not match the final visible copy. The markers were corrected to assert the actual page wording, and the subsequent run #245 passed. No validator checks were removed to hide the mismatch.

## 8. Preview, human checks and blockers

- Cloudflare Pages Git integration may create a preview deployment from the PR. This side effect was disclosed before PR creation.
- Cloudflare Pages status check passed; no browser automation or visual browser inspection was used.
- No production deployment, merge, repository/account setting change, secret change, domain change or D1 migration was performed.
- Four moderate transitive dependency advisories remain visible in `npm audit`; the configured high-severity check passed. A future dependency review should assess an upgrade path that preserves the current Astro major version rather than applying the reported breaking downgrade.
- Human visual review of the Cloudflare preview was not performed under the no-browser-automation constraint.

## 9. Acceptance gate

**PASS** for Prompt 12 content synchronization:
- Website content reflects verified Android main behavior.
- QRIS V1 is provider-neutral, manual-first, and does not advertise unsupported provider-specific import or automated integrations.
- Backup security, supported restore versions, included categories and exclusions are accurately disclosed.
- Return/restock/refund and analytics limitations are described.
- Static validator, text contrast, Astro build, Node version, lockfile install and required website PR checks passed.
- No deployment settings or production release actions were changed.

PR #59 remains open and unmerged pending owner review/authorization.


## 10. Report-inclusive validation

The report file was added in commit `c82035791eb00eb6da64c259c5addfd722548fc5`. That report-inclusive PR head then passed:

- Pull request website validation run #246 on the report-inclusive commit: https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/49050183172
- Build/validation job: https://github.com/berkah-pos/Berkahtigaputeri/actions/runs/49050183172/job/150877133813
- Cloudflare Pages status check: SUCCESS — https://github.com/berkah-pos/Berkahtigaputeri/runs/150877300778

The run #246 job completed successfully with every workflow step successful. It reran the Actions security policy check, Node/npm verification, `npm ci`, high-severity `npm audit` threshold, Astro build, and static/contrast validation. The four moderate transitive `css-what` advisories described above were still reported; no breaking dependency downgrade was applied.
