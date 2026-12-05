# Prompt 10 Report — Guide Integration, Accessibility, SEO & Final QA

**Website repository:** berkah-pos/Berkahtigaputeri  
**Android source repository:** berkah-pos/btp  
**Website base:** main at 7e2d8f499ae60a124cd77e48f09a23ff6cc0cda8  
**Android source inspected:** main at 8811c7bfc3e08192826746192d18b45e5fae0422  
**Guide route:** /panduan/  
**Execution boundary:** no browser automation; branch and PR review only.

## 1. Integration outcome

Prompt 04, 07, 08 and 09 guide content was already merged through website PRs #31–#34. This phase completes integration rather than recreating those sections.

The page already covered:
- Getting started, business profile and dashboard.
- Cashier/cart, nominal discount and tax, cash and QRIS Static safeguards.
- Transaction history and receipt sharing.
- Sales Growth Candle, Insight Penjualan, Predictive Intelligence and interpretation limits.
- Finance, operating expenses and Profit Intelligence.
- Settings, theme, low-stock threshold, Demo Mode, synthetic-data disclosure, backup/restore and privacy.

The gap was that topics 02–04 appeared in the guide index but had no practical, source-backed instruction sections. This phase adds product/category management, barcode/stock/HPP, purchase entry, acquisition costs, and inventory-loss instructions.

All ten category cards and task pathways now point to actual sections. The existing desktop/mobile navigation and footer entries were preserved. The canonical route and sitemap entry already existed and remain unchanged.

## 2. Source-to-guide parity matrix

| Android source path / evidence | Verified UI or domain behavior | Guide destination | Test/document evidence |
|---|---|---|---|
| navigation/PosNavigation.kt | Five bottom destinations: Ringkasan, Produk, Kasir, Riwayat, Pengaturan. Purchases open from Produk; they are not a sixth bottom tab. | Getting started and topic pathways | docs/USER_GUIDE_INFORMATION_ARCHITECTURE.md |
| ui/products/ProductsScreen.kt | Produk screen offers Kategori, +/Tambah produk, search by name/SKU/barcode, Pembelian & persediaan, and product cards with Edit/Hapus. | Produk dan Kategori | ProductsScreen.kt UI |
| ui/products/ProductsScreen.kt | Product form has name, optional SKU/barcode, HPP, sale price, initial stock and category selection. HPP blank is unknown; explicit zero is known zero. Existing product stock is not freely editable. | Produk dan Kategori; Barcode, Stok, dan HPP | ProductsScreenHppTest.kt; ProductCostManagementTest.kt |
| ui/barcode/BarcodeScannerDialog.kt | Camera permission is requested only when scanner opens; CameraX frames and ZXing decode on-device; manual entry remains available. | Barcode, Stok, dan HPP | docs/BARCODE_SCANNING.md; supported EAN-13, EAN-8, UPC-A, UPC-E, Code 128, Code 39 and ITF |
| ui/purchases/PurchaseScreen.kt | Purchase UI records supplier, product, quantity, unit purchase cost, additional acquisition cost and note, then updates inventory; purchase history is displayed. | Pembelian Stok dan Kehilangan Persediaan | PurchaseScreen.kt |
| data/repository/PosRepositoryImpl.kt | Purchase refuses an existing product whose remaining stock value is unknown; a baseline is required. Additional acquisition cost is allocated by line subtotal, with quantity fallback when all line subtotals are zero. | Pembelian Stok dan Kehilangan Persediaan | PosRepositoryImpl.kt; InventoryCostingCalculator.kt |
| domain/model/InventoryCostingCalculator.kt | Current carrying value is released proportionally for issued stock; final issue releases the exact remaining value. Purchase allocations preserve the full allocated total. | Barcode, Stok, dan HPP; Pembelian Stok dan Kehilangan Persediaan | InventoryCostingCalculator.kt |
| ui/purchases/PurchaseScreen.kt | Inventory loss requires positive quantity not exceeding available stock and a nonblank reason, followed by a confirmation dialog. | Pembelian Stok dan Kehilangan Persediaan | PurchaseScreen.kt; InventoryLossDaoTest.kt |
| data/repository/PosRepositoryImpl.kt; ui/profit/ProfitIntelligenceScreen.kt | Unknown loss value remains unknown; known zero and null/unknown are distinct. Inventory loss is a separate deduction, not an operating expense. | Pembelian Stok dan Kehilangan Persediaan; Keuangan dan Profit Intelligence | InventoryLossDaoTest.kt; PROFIT_INTELLIGENCE_INVENTORY_LOSS_FINAL_RECONCILIATION_2026-12-05.md |
| ui/cashier/CashierScreen.kt; CashierViewModel.kt; PosRepositoryImpl.kt | Cash checkout and nominal values are validated; QRIS requires exact amount and manual cashier confirmation after checking merchant funds. | Kasir dan Pembayaran | Prompt 07 guide coverage; cashier/repository source |
| ui/transactions/TransactionsScreen.kt | Transaction lookup, receipt details, Android share chooser and return entry are available from Riwayat. | Transaksi dan Struk | Prompt 07 guide coverage; TransactionsScreen.kt |
| ui/dashboard/SalesGrowthSection.kt; PredictiveIntelligenceSection.kt | Sales Growth and predictive outputs are on-device, data-gated statistical analyses, not guaranteed results or fraud proof. | Ringkasan dan Analisis; Prediksi dan Pemantauan | Prompt 08 guide coverage; Android engine/test sources |
| ui/finance/FinanceScreen.kt; ui/profit/ProfitIntelligenceScreen.kt | Finance/Profit Intelligence separates HPP and inventory-loss completeness; unknown amounts are not treated as zero. | Keuangan dan Profit Intelligence | PROFIT_INTELLIGENCE_INVENTORY_LOSS_FINAL_RECONCILIATION_2026-12-05.md; named unit/instrumentation test suites |
| ui/settings/SettingsScreen.kt; backup/demo source and docs | Profile, appearance, low-stock threshold, QRIS, Demo Mode and local JSON backup/restore are under Settings. Backup JSON is not encrypted by the app; QRIS image/configuration is stored separately. | Pengaturan, Mode Demo, dan Backup | Prompt 08 guide coverage; DEMO_MODE.md and data-safety documentation |

### Evidence boundary

The UI/domain behavior above was checked against Android main at 8811c7bfc3e08192826746192d18b45e5fae0422. The website describes the source implementation and does not claim every feature is present in every Android build distributed to users. Release availability remains subject to separate verification of the official distribution build/listing.

The tests named in the matrix are source references, not a claim that Android instrumentation was rerun as part of this website task. The inventory-loss reconciliation report records the preceding Android verification and its instrumentation evidence qualification.

## 3. Accessibility, responsive and SEO work

- One page-level H1 is retained; heading levels are checked in generated HTML.
- All ten topic cards have descriptive links; the validator checks duplicate IDs and fragment targets.
- Keyboard focus receives a visible outline, with a distinct high-contrast treatment on dark surfaces.
- Anchor headings use an offset for the sticky header.
- Long inline identifiers/code text can wrap instead of widening a narrow viewport.
- Existing site-level mobile navigation and prefers-reduced-motion treatment are retained.
- Page metadata remains Indonesian with canonical https://berkahtigaputeri.co.id/panduan/; sitemap already lists this route.
- Product and support pages now link to the guide.
- No FAQ/rating/review schema was added. No public Play Store URL, version, price or service availability is invented.

There is no in-page guide search; the static guide index remains visible without JavaScript. Search was optional in Prompt 10.

## 4. Files changed

- src/pages/panduan.astro — adds product/category, barcode/stock/HPP and purchases/inventory-loss procedures; all ten category cards and task pathways point to real section anchors; improves page title/description.
- src/styles/global.css — visible keyboard focus, anchor offset and long-inline-code wrapping.
- scripts/validate-site.mjs — required guide topic/safety markers, internal fragment/duplicate-ID checks, one-H1/heading-order checks, SEO/contact/nav/footer verification, focus/reduced-motion source checks and cross-link checks.
- src/pages/berkah-pos.astro — guide entry from product page.
- src/pages/dukungan.astro — practical guide cross-link from support page.
- docs/USER_GUIDE_PROMPT_10_REPORT.md — source parity and acceptance record.

public/sitemap.xml was inspected and already contained https://berkahtigaputeri.co.id/panduan/; it was not rewritten.

## 5. Validation status

Required website checks are delegated to the existing pull-request workflow on the standard ubuntu-24.04 runner:
1. npm ci --no-audit --no-fund
2. npm audit --audit-level=high
3. npm run build
4. npm run check:site

The local container could not resolve github.com, so a local clone and local npm execution were unavailable. No local command is reported as passed. The actual GitHub Actions job and Cloudflare Pages PR check/preview must be read from the PR after creation and recorded in the final report.

## 6. Safety and product limitations preserved

- POS and analytics data remain local-first; no cloud AI/backend claims are added.
- QRIS remains static QR display plus manual merchant-side settlement verification; customer screenshots are not proof of funds.
- Backup JSON is not encrypted by the application. QRIS image/configuration is stored separately and needs separate setup on another device.
- Unknown HPP and unknown inventory-loss value remain unknown/incomplete, not Rp0.
- Inventory loss is separate from operating expenses; the same loss must not be recorded twice.
- Statistical/forecast outputs are estimates/candidates with disclosed data limits, not profit guarantees or fraud determinations.
- Demo records remain synthetic and isolated from merchant records.
- The guide follows Android source main and does not claim that merge-to-main equals Play Store release.

## 7. Review boundary

No browser automation, browser screenshot, manual visual inspection, merge, production push or production deployment was performed. The owner must review the Cloudflare Pages preview in a normal browser, including keyboard navigation, mobile widths and zoomed text, before approving the PR.
