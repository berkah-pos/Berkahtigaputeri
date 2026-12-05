# Phase 04 Report — Getting Started, Store Profile & Dashboard Guide

**Project:** BERKAH POS / BERKAH TIGA PUTERI  
**Website repository:** `berkah-pos/Berkahtigaputeri`  
**Android source repository:** `berkah-pos/btp`  
**Branch:** `feat/user-guide-prompt-04-getting-started`  
**Website base commit:** `8d9a2586a77f633fb77a2093f547b56420e500fc`  
**Android main commit inspected:** `8811c7bfc3e08192826746192d18b45e5fae0422`  
**Canonical route:** `/panduan/`  
**Status:** Content and static validation guards implemented on a feature branch; PR/CI verification pending at report creation.

## 1. Scope delivered

- Added first-use prerequisites and local/offline use explanation to the existing `/panduan/` hub.
- Documented the exact profile fields, required/optional status, save action, success state, and empty-name validation.
- Explained camera permission only in the barcode-scanning context and retained manual barcode entry as the supported alternative.
- Added a beginner workflow from profile verification to product setup and Kasir, explicitly warning not to create fake sales.
- Documented the three-product sample catalogue behavior: `[CONTOH]` products only; no sample sales or transactions are created.
- Added the Dashboard procedure with exact screen title, four KPI labels, section names, first-use empty states, and loading-state distinction.
- Distinguished dashboard `totalRupiah` (including tax) from analytical turnover `subtotalRupiah - discountRupiah` (after discount, before tax). Neither is described as profit.
- Added guide links from the topic cards and first-use task pathway to the detailed section and existing Product, Cashier, and Settings topics.
- Extended `scripts/validate-site.mjs` so the static validator requires key Prompt 04 labels, data definitions, and first-use states.

## 2. Android evidence reviewed

All Android files below were fetched from the Android `main` branch at commit `8811c7bfc3e08192826746192d18b45e5fae0422`.

| Source path | Evidence used | Blob SHA |
|---|---|---|
| `app/src/main/java/id/berkahtigaputeri/basicpos/navigation/PosNavigation.kt` | Bottom navigation labels and Dashboard/Settings routes | `1de5274eda5d54d11f76a8ff050059b228ec5f03` |
| `app/src/main/java/id/berkahtigaputeri/basicpos/ui/settings/SettingsScreen.kt` | Exact profile fields, required marker, save button, local-use statement | `c700f57b20448c0255b28e18d65fc9c6c1541c54` |
| `app/src/main/java/id/berkahtigaputeri/basicpos/ui/settings/SettingsViewModel.kt` | Save behavior and success/error messages | `66ee4ce22f0a588bdb25532b70817410abe5e988` |
| `app/src/main/java/id/berkahtigaputeri/basicpos/ui/dashboard/DashboardScreen.kt` | Dashboard KPI labels, sections, first-use CTAs, low-stock and recent-transaction empty states | `d7effbad5cc2a24779e25a770106637055d0ade5` |
| `app/src/main/java/id/berkahtigaputeri/basicpos/ui/dashboard/DashboardViewModel.kt` | Loading, empty, and analysis error states | `24ea3485c781cebef978edfb3a5dc3687263c32e` |
| `app/src/main/java/id/berkahtigaputeri/basicpos/ui/dashboard/SalesGrowthSection.kt` | Omzet label, data-source statement, Open/Close definitions and details | `deb38ebbbd5efdfb3873b3e3c3b8124019f8eb2e` |
| `app/src/main/java/id/berkahtigaputeri/basicpos/ui/dashboard/PredictiveIntelligenceSection.kt` | Forecast/stock/anomaly display and data-readiness requirements | `376fd7f7942acb0c005c32a83c32eccad2919fee` |
| `app/src/main/java/id/berkahtigaputeri/basicpos/domain/model/SalesGrowthModels.kt` | Exact period labels: Harian, Mingguan, Bulanan | Confirmed at Android main; see source commit above |
| `app/src/main/java/id/berkahtigaputeri/basicpos/data/local/dao/PosDao.kt` | Dashboard total uses `SUM(totalRupiah)`; transaction count query | `e903daa6c7a1e2c220ef2250daf6b91cb9d5f4e5` |
| `app/src/main/java/id/berkahtigaputeri/basicpos/data/repository/PosRepositoryImpl.kt` | Dashboard data aggregation and five-item previews; checkout profile snapshot behavior | `00fb737d43e16605fe0850e4a43acfa92f4b242d` |
| `app/src/main/java/id/berkahtigaputeri/basicpos/domain/model/PosModels.kt` | StoreProfile fields, SaleReceipt snapshot, and DashboardSummary fields | `7a0d50d4d13dbba22567ea795eaa39b09e8b1874` |
| `app/src/main/java/id/berkahtigaputeri/basicpos/ui/barcode/BarcodeScannerDialog.kt` | Contextual camera permission and manual Barcode entry text | `59c7e18e64c899dda094b6f6a075f21f2f2e8517` |
| `app/src/main/java/id/berkahtigaputeri/basicpos/ui/products/ProductsScreen.kt` | Sample-product UI and the no-fake-sales confirmation text | `d33b4887a056cf3dd4a380afad74e6e992f233c4` |

## 3. Android test evidence reviewed

| Test path | Coverage referenced |
|---|---|
| `app/src/androidTest/java/id/berkahtigaputeri/basicpos/ui/dashboard/PredictiveIntelligenceSectionTest.kt` | Predictive loading/error, insufficient history, no-recorded-transaction state, 28-day coverage limits, zero stock, and anomaly candidates |
| `app/src/androidTest/java/id/berkahtigaputeri/basicpos/PlayStoreScreenshotCaptureTest.kt` | Uses the exact Dashboard KPI label when waiting for the populated dashboard |
| `app/src/androidTest/java/id/berkahtigaputeri/basicpos/data/repository/PosRepositoryCheckoutTest.kt` | Checkout persists profile snapshot; later profile changes do not rewrite historical receipt profile |
| `app/src/androidTest/java/id/berkahtigaputeri/basicpos/ui/products/ProductsScreenHppTest.kt` | Product editor UI; sample-product text itself was verified in ProductsScreen source |

## 4. Website integration

| Website path | Change / evidence |
|---|---|
| `src/pages/panduan.astro` | Existing hub retained; detailed Prompt 04 content inserted; links to `#produk`, `#kasir`, and `#pengaturan` preserved |
| `scripts/validate-site.mjs` | Static output acceptance markers added for Prompt 04 |
| `src/layouts/BaseLayout.astro` | Existing `Panduan Pengguna` navigation and footer entry retained; no shell change |
| `docs/USER_GUIDE_INFORMATION_ARCHITECTURE.md` | Existing IA confirms the ten-topic taxonomy and canonical `/panduan/` route |

The page follows the existing Astro static-site build, trailing-slash canonical route, site-wide navigation, footer, and current CSS layout system. No new runtime dependency, route family, or hosting configuration was introduced.

## 5. Acceptance checklist

- [x] First-time user is directed to profile before product/cashier setup.
- [x] Exact profile field labels and required/optional status are documented.
- [x] Camera permission is explained only for barcode scanning; manual entry is documented.
- [x] Dashboard KPI labels and their meanings match Android source.
- [x] Dashboard total transaction value is distinguished from analytical omzet and profit.
- [x] Realistic first-use empty states are explained without treating them as load failures.
- [x] Sample-product behavior is documented without describing fake sales.
- [x] Product, Cashier, and Settings topic links are present.
- [x] No browser automation was used.
- [ ] Website PR checks and Cloudflare Pages preview status: pending review through GitHub checks.

## 6. Release and evidence boundary

The guide is written against Android `main` commit `8811c7bfc3e08192826746192d18b45e5fae0422`. It does not assert that every feature present on Android `main` is already present in every installed/publicly distributed APK. Public release provenance and version parity remain governed by the separate Prompt 01 evidence gate.

## 7. Files changed

- `src/pages/panduan.astro`
- `scripts/validate-site.mjs`
- `docs/USER_GUIDE_PROMPT_04_REPORT.md`

No Android source, database, app permissions, CI workflow, Cloudflare settings, or deployment configuration was changed.
