# BERKAH POS — User Guide Information Architecture

**Phase:** Prompt 02 — Information Architecture & Navigation  
**Website:** berkah-pos/Berkahtigaputeri  
**Android source inspected:** berkah-pos/btp  
**Language:** Bahasa Indonesia  
**Status:** IA and route skeleton; guide-body instructions are deferred to Prompts 03–10.

## 1. Source identity and evidence boundary

- Website main inspected: a36a25d05ffa168b0d3d6b3ba14ed6d82658aef4.
- Android main inspected: 8811c7bfc3e08192826746192d18b45e5fae0422.
- Website remains Astro static output with trailingSlash enabled; canonical guide route: /panduan/.
- No existing /panduan/ route was present at discovery time.
- Android navigation labels and screen pathways below are checked against current source files. This is a source-navigation map, not a claim that every current-main feature is already present in a public user release.
- The separate comprehensive Prompt 01 parity report was not located among the available project files during this phase. Release/APK provenance therefore remains a Prompt 01 evidence-gate item; do not represent current-main-only features as released to every user.

## 2. Website navigation placement

### Desktop primary navigation

Use this compact order:

1. Beranda — /
2. BERKAH POS — /berkah-pos/
3. **Panduan Pengguna** — /panduan/
4. Simulasi Biaya — /#simulasi-biaya
5. Tentang Kami — /tentang-kami/
6. Dukungan — /dukungan/
7. Kontak — /kontak/
8. Existing WhatsApp Business CTA — retain the existing prefilled URL and new-tab behavior.

The current items and targets are retained. The company/about/support/contact links follow the product and guide entry, as requested. No mega-menu is introduced.

### Mobile navigation

- Reuse the current #menu-toggle and #primary-navigation structure and the existing max-width: 960px breakpoint.
- Keep the visible link label and accessible name **Panduan Pengguna**.
- Preserve aria-controls, aria-expanded, the open/close accessible label, Escape-to-close, and close-on-navigation behavior.
- Do not add a second menu script or a separate mobile-only route list.

### Footer

Add **Panduan Pengguna** to the existing **Jelajahi** footer group beside BERKAH POS and AI Insight. Keep all existing footer links, legal links, company contact details, and WhatsApp URL.

### Canonical and indexing

- Canonical route: https://berkahtigaputeri.co.id/panduan/.
- Keep Astro static output and trailing slash behavior.
- Add the route to public/sitemap.xml.
- Add the generated panduan/index.html and required hub markers to scripts/validate-site.mjs.

## 3. Android navigation facts — do not confuse with website IA

The Android app's five bottom-navigation items are:

| Bottom item | Screen title / task area |
|---|---|
| Ringkasan | Ringkasan usaha |
| Produk | Produk |
| Kasir | Kasir |
| Riwayat | Riwayat transaksi |
| Pengaturan | Pengaturan |

These are the only destinations in the bottom-navigation list in PosNavigation.kt.

The following areas are secondary screens or sections, not additional bottom-navigation tabs:

- Pembelian & persediaan opens from **Produk**.
- Laporan laba-rugi opens from the **Keuangan usaha** area on Ringkasan.
- Profit Intelligence opens from **Keuangan usaha** on Ringkasan.
- Analisis Pertumbuhan Penjualan and Prediksi & Pemantauan are sections of **Ringkasan**.
- Profile, theme, demo, QRIS setup, stock threshold, and backup/restore are sections within **Pengaturan**.

## 4. Guide taxonomy and verified app entry points

| # | Website guide category | Tasks covered | Verified Android entry point |
|---:|---|---|---|
| 1 | **Mulai Menggunakan BERKAH POS** | Understand the app, enter store profile, add first product, prepare for first sale. | Bottom **Pengaturan** → **Profil usaha**; bottom **Produk** → **+ / Tambah produk**; bottom **Kasir**. Ringkasan also exposes **Tambah produk pertama** for an empty catalogue and **Buka kasir** when products exist. |
| 2 | **Produk dan Kategori** | Add/edit/search products and manage categories. | Bottom **Produk** → **Kategori**, **+**, **Cari nama, SKU, atau barcode**, product **Edit**. |
| 3 | **Barcode dan Persediaan** | Enter or scan barcodes, record product HPP, understand current stock and low-stock indication. | **Produk** → **Tambah produk / Edit produk** → **Barcode (opsional)** → **Scan**; alternatively **Kasir** → **Scan barcode**. Stock status appears under Ringkasan → **Produk dengan stok rendah**. Stock threshold is under **Pengaturan** → **Pengaturan stok**. |
| 4 | **Pembelian Stok dan Kehilangan Persediaan** | Record replenishment, purchase unit cost/additional acquisition costs, damaged/expired/lost stock. | **Produk** → **Pembelian & persediaan** → **Catat pembelian stok** or **Kehilangan persediaan**. |
| 5 | **Kasir dan Pembayaran** | Select products, manage cart, enter nominal discount/tax, accept cash or configured static QRIS, confirm checkout. | Bottom **Kasir** → **Pilih produk** / **Scan barcode** → **Keranjang** → **Pembayaran**. QRIS is configured separately under **Pengaturan** → **Pembayaran QRIS Statis**. |
| 6 | **Transaksi dan Struk** | Search transactions, inspect transaction/receipt details, share a receipt, record a return. | Bottom **Riwayat** → **Riwayat transaksi** → select a transaction → **Struk transaksi** → **Bagikan** or **Retur barang**. |
| 7 | **Ringkasan dan Analisis Penjualan** | Understand operating summary, low-stock and recent transactions, period comparisons, Sales Growth Candle and sales insight. | Bottom **Ringkasan** → **Analisis Pertumbuhan Penjualan** → **Insight Penjualan**. The analysis label is the source UI name; “Sales Growth Candle” describes its visual comparison. |
| 8 | **Prediksi dan Pemantauan** | Read revenue forecast, product sales velocity/conditional stock coverage and unusual-sales candidates. | Bottom **Ringkasan** → section **Prediksi & Pemantauan** → **Prediksi omzet**, **Pemantauan stok**, **Pola penjualan tidak biasa**. |
| 9 | **Keuangan dan Profit Intelligence** | Understand P&L, HPP, operating expenses, product profitability and inventory-loss reporting. | Bottom **Ringkasan** → **Keuangan usaha** → **Buka Profit Intelligence** or **Kelola keuangan dan biaya**. Finance screen title: **Laporan laba-rugi**; expense section: **Biaya Operasional**. |
| 10 | **Pengaturan, Mode Demo, dan Backup** | Set profile/theme/low-stock threshold, configure QRIS, isolate demo data, export/restore a JSON backup. | Bottom **Pengaturan** → sections **Profil usaha**, **Tampilan aplikasi**, **Pengaturan stok**, **Pembayaran QRIS Statis**, **Mode demonstrasi AI Insight**, and **Backup dan pemulihan**. |

### Important product limits to preserve in later guide content

- Static QRIS setup does not mean an automatic bank/payment callback. The cashier must independently confirm funds in the official merchant channel; a customer screenshot is not proof of settlement.
- The JSON backup is not encrypted by the app. Restoring replaces the local POS data. Static QRIS image/configuration is stored separately and needs to be uploaded again on a new device.
- Forecasts, sales velocity/coverage and anomalies are data-dependent analysis sections, not guarantees or proof of a cause.
- Do not describe the ten guide categories as ten Android tabs.

## 5. Task pathways

| Merchant goal | Website guide pathway | Verified in-app path |
|---|---|---|
| First use | Panduan → **Mulai Menggunakan BERKAH POS** | **Pengaturan** → **Profil usaha** → **Produk** → **+ / Tambah produk** → **Kasir** |
| Replenish inventory | Panduan → **Barcode dan Persediaan** / **Pembelian Stok dan Kehilangan Persediaan** | **Produk** → **Pembelian & persediaan** → **Catat pembelian stok** |
| Complete a sale | Panduan → **Kasir dan Pembayaran** → **Transaksi dan Struk** | **Kasir** → complete checkout → **Riwayat** → **Riwayat transaksi** → **Struk transaksi** → **Bagikan** |
| Understand results | Panduan → **Ringkasan dan Analisis Penjualan** → **Prediksi dan Pemantauan** / **Keuangan dan Profit Intelligence** | **Ringkasan** → relevant analysis section; **Keuangan usaha** → **Buka Profit Intelligence** or **Kelola keuangan dan biaya** |
| Test without changing real records | Panduan → **Pengaturan, Mode Demo, dan Backup** → Mode Demo | **Pengaturan** → **Mode demonstrasi AI Insight** → **Mulai demonstrasi AI Insight**. The app indicates demo data uses a separate database. |
| Preserve/restore data | Panduan → **Pengaturan, Mode Demo, dan Backup** → Backup dan Pemulihan | **Pengaturan** → **Backup dan pemulihan** → **Ekspor backup JSON** / **Pulihkan dari file JSON** |

The website links to these guide topics. It does not deep-link into Android screens or invent Android URL routes.

## 6. /panduan/ hub information hierarchy

The route skeleton contains:

1. Page title **Panduan Pengguna** and a short statement that the guide is for BERKAH POS merchants/cashiers.
2. Prominent **Mulai dari Sini** first-use pathway.
3. Compact guide category grid with one-line summaries and stable in-page anchors.
4. Task-oriented pathway index for first use, replenishment, sale, understanding results, demo, and backup/restore.
5. **Butuh bantuan?** block with verified email admin@berkahtigaputeri.co.id and WhatsApp Business https://wa.me/6288298980621.
6. Return links to **BERKAH POS** product information and **Beranda**.

This phase creates taxonomy/navigation scaffolding only. Detailed prerequisites, step-by-step instructions, expected outcomes, common mistakes, and troubleshooting are reserved for the later content prompts.

## 7. Source files checked

### Website

- AGENTS.md, README.md, package.json, .nvmrc, astro.config.mjs.
- src/layouts/BaseLayout.astro, src/pages/index.astro, current src/pages/ listing, src/styles/global.css.
- public/sitemap.xml, scripts/validate-site.mjs.
- Existing PR and CI workflow state was inspected through GitHub API.

### Android

- navigation/PosNavigation.kt.
- ui/dashboard/DashboardScreen.kt, SalesGrowthSection.kt, PredictiveIntelligenceSection.kt.
- ui/products/ProductsScreen.kt, ui/cashier/CashierScreen.kt, ui/transactions/TransactionsScreen.kt.
- ui/purchases/PurchaseScreen.kt, ui/finance/FinanceScreen.kt, ui/profit/ProfitIntelligenceScreen.kt, ui/settings/SettingsScreen.kt.

## 8. Phase 02 validation plan

- Confirm /panduan/ is present in the generated static route.
- Confirm desktop/mobile navigation and footer contain the exact label and canonical destination.
- Confirm existing navigation targets, calculator anchor, and WhatsApp URL remain present.
- Confirm the hub exposes all ten category anchors and six pathways.
- Confirm the sitemap lists the canonical URL.
- Run locked dependency installation, Astro build, and npm run check:site on the PR workflow.
- Review source and generated HTML semantics. No browser automation or automated screenshots are permitted.
- Visual inspection remains an owner manual-browser task.

## 9. Remaining gates

- Prompt 01 full APK/build/release provenance is not re-established by this navigation phase. Maintain the release-availability caveat until that evidence is recorded.
- No public release/Google Play URL is added here.
- No Android source, app functionality, website hosting settings, CI workflow, dependencies, or Cloudflare configuration are changed.
- Prompt 03 may begin after the IA/navigation PR and static checks are reviewed. It must add the component/page shell without prematurely writing the detailed guide-body content from Prompts 04–09.
