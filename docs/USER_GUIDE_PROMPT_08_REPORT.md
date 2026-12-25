# Phase 08 Report — Dashboard, Sales Growth, Predictive Intelligence & Demo Mode

**Project:** BERKAH POS / BERKAH TIGA PUTERI  
**Website repository:** \`berkah-pos/Berkahtigaputeri\`  
**Android source repository:** \`berkah-pos/btp\`  
**Website branch:** \`feat/user-guide-prompt-08-sales-growth-ai-insight-demo\`  
**Website base commit:** \`0f78cb552583911d7dc6113b282b063674c92227\`  
**Android main inspected:** \`8811c7bfc3e08192826746192d18b45e5fae0422\`  
**Canonical guide route:** \`/panduan/\`  
**Status:** Implemented on the Prompt 08 feature branch; PR #33 website build, static validation and Cloudflare Pages preview succeeded on commit `5323fa76d710aed421b645cc5efa67e96a848f2f`. The report-only revision will also be revalidated by the PR workflow.

## 1. Scope delivered

- Expanded the Dashboard guide to distinguish the legacy daily transaction-total KPI (\`totalRupiah\`, including tax) from analytics turnover.
- Documented the Sales Growth period selectors, Open–Close comparison, local calendar boundaries, partial-period cutoff behavior, chart interpretation and deterministic Insight Penjualan.
- Added explicit “Cara membaca hasil” explanations for descriptive and predictive analysis.
- Documented the exact forecast readiness gate, seven-day horizon, candidate methods, chronological rolling-origin validation and meaning of MAE.
- Documented 28-day product sales velocity and the conditional stock-coverage eligibility rules, formula and limitations.
- Documented unusual-sales candidates as human-reviewed statistical candidates, with same-weekday baseline requirements and the strict modified Z-score threshold.
- Added a dedicated Mode Demo guide covering entry, persistent synthetic-data banner, exit, reset, isolated database/preferences, backup context and synthetic-data disclosure.
- Linked the guide to the existing AI Insight methodology page and the existing Finance / Profit Intelligence topic.
- Updated the static-site validator with Prompt 08 content and safety markers.

No duplicate AI Insight route was created. The existing \`/ai-insight/\` page remains the product methodology overview; \`/panduan/\` contains the task-oriented instructions.

## 2. Android source evidence inspected

The files below were fetched from Android \`main\` at \`8811c7bfc3e08192826746192d18b45e5fae0422\`.

| Source | Evidence used | Blob SHA |
|---|---|---|
| \`SalesGrowthModels.kt\` | Period labels and history lengths: Harian (7), Mingguan (8), Bulanan (12); Open/Close model fields | \`f8e4a08e2381b3915b1c2e9f716e8592d467fdf2\` |
| \`SalesPeriodCalculator.kt\` | Local calendar periods, ISO Monday week start, period shifts and partial-period comparison cutoffs | \`4e88bf5221c2dbe0ca15a6fb3624ac09d755e168\` |
| \`SalesGrowthCalculator.kt\` | Open–Close amounts, differences, percentage calculation and aggregation | \`7a9e203236a0657fb33733b548952826a4eeb77e\` |
| \`SalesInsightEngine.kt\` | Deterministic interpretations, recommendations, transaction count, average turnover and historical direction | \`c0f6942d01b68a3a61d4d65a8546e7c743f394a5\` |
| \`SalesGrowthSection.kt\` | Actual labels, period selectors, chart/details, insight and on-device source statement | \`deb38ebbbd5efdfb3873b3e3c3b8124019f8eb2e\` |
| \`PredictiveIntelligenceEngine.kt\` | Forecast thresholds/methods, MAE selection, product coverage and modified Z-score logic | \`2cd1b0100545f6d1f679b1273d1287c8ea3507b9\` |
| \`PredictiveIntelligenceSection.kt\` | Actual forecast, stock-monitoring and anomaly UI labels, empty states and disclaimers | \`376fd7f7942acb0c005c32a83c32eccad2919fee\` |
| \`SettingsScreen.kt\` | Current Mode Demo entry, reset and exit labels | \`c700f57b20448c0255b28e18d65fc9c6c1541c54\` |
| \`DemoModeController.kt\` | Separate demo-mode state and enter/exit/reset behavior | \`f1aa0261c9a104de09d2850464b1b35f3b75ad27\` |
| \`DemoDataSeeder.kt\` | Deterministic seed, product/category count, history generation and demo-only database writes | \`2bee609a98308be736721cfcade287abf31f1be4\` |
| \`PREDIKSI_PEMANTAUAN_PENJUALAN.md\` | Forecast, stock and anomaly methodology/limits | \`d1110bb118de1e69065d91f6759d6f2e546fadd0\` |
| \`DEMO_MODE.md\` | Dataset counts, database isolation, entry/exit/reset and backup scope | \`f82f5440f98c51e6336fc8fc409cbc5181859b4a\` |
| \`AI_INSIGHT_MARKETING_EVIDENCE.md\` | Approved claims and synthetic screenshot disclosure | \`c1675dca9319c9caa1bd9978cd29a863a0a34e5f\` |

Relevant Android unit-test sources were also inspected:

- \`SalesGrowthCalculatorTest.kt\` — blob \`b79914725356982c8adc4772bfee8b85dce0733d\`.
- \`SalesInsightEngineTest.kt\` — blob \`671ed98b1814aee479c335004c7fd85e6666421f\`.
- \`PredictiveIntelligenceEngineTest.kt\` — blob \`ee6eaecc14768832bc637f5b442f681a6a3c2c90\`.

Test source inspection confirms explicit cases for the comparison calculations, insufficient history, the seven-day forecast, candidate-method validation, three distinct sales dates for coverage, and anomaly boundaries. This website task did not rerun Android tests and does not claim a new Android test execution.

## 3. Verified product behavior preserved in the guide

### Sales Growth and Insight Penjualan

- Analytics turnover is exactly \`subtotalRupiah - discountRupiah\`: after discounts and before tax. It is not profit.
- The legacy daily dashboard total uses \`totalRupiah\`, including tax; the guide keeps the two metrics separate.
- The selectors are Harian, Mingguan and Bulanan. The displayed history contains up to 7 daily, 8 weekly or 12 monthly comparisons.
- Weekly periods use local ISO Monday–Sunday boundaries. Calendar aggregation follows the device's local time zone.
- Open represents the previous comparable period; Close represents the selected period. An incomplete current period uses a comparable elapsed cutoff where supported by the period calculator.
- The chart compares Open and Close; it does not represent stock-market prices or High/Low values.
- Insight Penjualan uses deterministic rules over stored transactions. It interprets turnover changes, transaction-count changes, average turnover per transaction and historical direction when enough recorded comparisons are available.

### Seven-day forecast

- Readiness requires at least 56 consecutive, complete local calendar days ending yesterday.
- The horizon is the next seven complete local calendar days. The incomplete current day and future observations are not used for training or validation.
- Candidate methods are seasonal-naive, a median of up to eight recent same-weekday observations, and a trailing seven-day average.
- Selection uses chronological rolling-origin backtesting: 28 initial training days followed by four weekly validation windows.
- MAE is historical average absolute error in Rupiah per day. It is not a percentage accuracy score, a confidence percentage or a guarantee.

### Product sales velocity and stock coverage

- Analysis uses 28 complete local calendar days ending before the current day.
- A coverage estimate requires an active product, positive current stock, sufficient 28-day history, valid sold quantity and sales on at least three distinct dates.
- The formulas are: average units/day = units sold in 28 days ÷ 28; coverage days = current stock × 28 ÷ units sold in 28 days.
- No recorded sales does not prove that customer demand is zero.
- The estimate is not a purchase order, reorder date, supplier lead-time calculation or guaranteed stockout date. The current data model lacks several required inputs, including stock movements, stock receipts and product creation dates.

### Unusual-sales candidates

- Turnover and transaction count are evaluated independently.
- Candidates from the latest 28 complete days are compared against up to 120 previous observations on the same local weekday.
- At least eight baseline observations are required. The candidate threshold is strictly absolute modified Z-score > 3.5; zero MAD does not yield a score.
- Outputs are statistical candidates for human review, not fraud, theft, dishonesty, misconduct or proof of cause.

## 4. Verified Demo Mode seed and isolation

The current deterministic synthetic seed contains:

- 24 products across six categories.
- 120 complete historical local calendar days, plus three transactions on the current partial day.
- More than 500 historical transactions.
- Varied stock examples and a controlled high-activity date for demonstrating statistical candidates.

The mode uses a separate Room database (\`berkah-pos-demo.db\`) and separate demo preferences (\`berkah_pos_demo_settings\`) from the merchant database (\`berkah-pos.db\`) and merchant preferences (\`berkah_pos_settings\`). Its repository, DataStore and backup service are isolated. The persistent banner is \`MODE DEMO • DATA SINTETIS\`.

Reset reseeds the demo database only. Exiting demo mode returns to the merchant database without copying, merging or deleting merchant records. A backup while demo mode is active contains demo data only. All demo records are synthetic; they are not actual customer transactions, merchant performance, testimonials or evidence of forecast accuracy.

## 5. Website files changed

- \`src/pages/panduan.astro\`: expanded analytics and Mode Demo guide, added stable guide anchors and links to AI Insight / Finance topics.
- \`scripts/validate-site.mjs\`: added required Prompt 08 content and safety markers.
- \`docs/USER_GUIDE_PROMPT_08_REPORT.md\`: this evidence and acceptance report.

No Android source, manifest, database, permission, dependency, website route structure, sitemap, GitHub Actions workflow, Cloudflare setting, hosting platform or deployment path was changed.

## 6. Acceptance checklist

- [x] Omzet formula and distinction from tax-inclusive transaction total are exact.
- [x] Daily, weekly and monthly labels, history lengths, Open–Close interpretation and local calendar boundaries are documented.
- [x] Sales Insight is described as deterministic and dependent on recorded history.
- [x] Forecast 56-day threshold and next-seven-complete-day horizon are documented.
- [x] Candidate methods, chronological validation and MAE meaning are documented without accuracy or guarantee claims.
- [x] Stock coverage eligibility, formula and limitations are documented.
- [x] Anomalies remain human-reviewed statistical candidates and are not described as fraud detection.
- [x] Demo seed counts, persistent banner, separate data stores, reset and backup behavior are disclosed.
- [x] Synthetic data is clearly distinguished from actual merchant transactions and results.
- [x] Links to AI Insight and Finance / Profit Intelligence are present.
- [x] No cloud AI, LLM, trained-ML or profit-forecast claim is introduced.
- [x] No browser automation is used.
- [x] Website PR build and static validation: GitHub Actions run #47520176126 succeeded. The workflow completed the Actions security guard, Node version check, locked dependency install, npm audit (0 vulnerabilities), Astro build and static site validation.
- [x] Cloudflare Pages preview: check succeeded for commit `5323fa7`. Preview URL: https://56841ca5.berkahtigaputeri.pages.dev
- [x] The first validation attempt exposed a stale exact-string marker for the 56-day readiness statement. The guide sentence was aligned with that existing marker without changing its meaning, and the subsequent build + validation passed.

## 7. Release and evidence boundary

This guide follows Android \`main\` source commit \`8811c7bfc3e08192826746192d18b45e5fae0422\`. Source being merged into Android \`main\` does not by itself prove that every currently distributed Android build contains these features. The guide preserves the current website release-availability caveat and does not add a Google Play listing URL or claim a public release.

No browser-based visual inspection was performed, in accordance with repository policy. Website build and static validation must be reported from the actual pull request workflow. Cloudflare Pages preview/deployment status must be read from its actual pull request check; no deployment success is assumed in this report.

## Correction — Demo Mode entitlement boundary — 26 December 2026

The original Prompt 08 report documents the synthetic dataset and isolated database behavior. The customer-facing guide must not imply that selecting Demo Mode grants unlicensed cashier/checkout access.

Current Android source was rechecked:
- `PosNavigation.kt` renders the Cashier screen only when the real entitlement is `ACTIVE` or `TRIAL_ACTIVE` and `clockWriteReady` is true.
- `LicenseFeatureGate` keeps view/report/backup features read-only but default-denies POS writes unless a real active/trial entitlement and trusted-clock readiness are present.
- Demo Mode selects a separate Room database/preferences set; it does not manufacture a licence or bypass the gate.

The public `/panduan/` page is corrected in [PR #227](https://github.com/berkah-pos/Berkahtigaputeri/pull/227): the text now describes the synthetic dashboard/catalog/history/analytics preview and explains that Kasir, checkout and POS write operations remain locked without a genuine qualifying licence and trusted clock. A static acceptance regression test verifies these statements and rejects the prior overbroad wording.

This correction does not change Android runtime behavior, licensing logic, Demo Mode isolation, backup/restore, or merchant data.
