# Phase 07 Report — Cashier, Payment, QRIS Static, Transactions & Receipts

**Project:** BERKAH POS / BERKAH TIGA PUTERI  
**Website repository:** `berkah-pos/Berkahtigaputeri`  
**Android source repository:** `berkah-pos/btp`  
**Branch:** `feat/user-guide-prompt-07-cashier-payment-receipts`  
**Website base commit:** `f03b3dfe697f1720047fd630d1bd94fb274c77bb`  
**Android main commit inspected:** `8811c7bfc3e08192826746192d18b45e5fae0422`  
**Canonical route:** `/panduan/`  
**Status:** Content, repository evidence, and static acceptance markers prepared on a feature branch; PR and CI verification follow.

## 1. Scope delivered

- Added a task-oriented guide for selecting/searching products, local barcode scanning, cart quantity changes, removal, stock checks, and aggregation of repeated products.
- Documented the exact nominal-Rupiah discount and tax fields and the verified calculation `total = subtotal - discount + tax`.
- Documented cash payment using `Uang diterima`, minimum-payment validation, and calculated change.
- Added a prominent safety section for BRI QRIS MPM Statis: official image source, merchant-name check, supported image formats/size/dimensions, disabled-after-upload behavior, and device-local storage.
- Explained the customer amount-entry requirement and the cashier's independent verification in the official BRI merchant channel before manual confirmation.
- Explicitly stated that BERKAH POS does not call BRI, parse/verify the QR payload, receive payment callbacks, or automatically verify settlement.
- Documented the offline limitation: a local QR can display offline, but the transaction must not be completed before funds can be checked through the official merchant channel.
- Documented the cashier success dialog and the separate route to transaction history for complete receipt review and sharing.
- Documented Android system share-chooser behavior and the historical snapshot behavior for merchant/product receipt details.
- Added evidence-backed troubleshooting for missing products, unregistered/unreadable barcode, insufficient stock, inactive QRIS, QRIS amount mismatch, and unconfirmed funds.
- Extended the static website validator with required labels and safety statements for this phase.

## 2. Android evidence reviewed

All sources below were fetched from Android `main` at `8811c7bfc3e08192826746192d18b45e5fae0422`.

| Source | Evidence used | Blob SHA |
|---|---|---|
| [CashierScreen.kt](https://github.com/berkah-pos/btp/blob/main/app/src/main/java/id/berkahtigaputeri/basicpos/ui/cashier/CashierScreen.kt) | Cashier labels, cart controls, payment fields, QRIS prompt/checkbox, cashier success dialog | `476f440bc8bf3f3d8429e9cd9f5ea2fd03b4f104` |
| [CashierViewModel.kt](https://github.com/berkah-pos/btp/blob/main/app/src/main/java/id/berkahtigaputeri/basicpos/ui/cashier/CashierViewModel.kt) | Product search, repeated-item aggregation, barcode lookup, stock validation, checkout confirmation | `a92c72c7d898f2b603ea94fcb4312988c6d23bd9` |
| [CheckoutCalculator.kt](https://github.com/berkah-pos/btp/blob/main/app/src/main/java/id/berkahtigaputeri/basicpos/domain/model/CheckoutCalculator.kt) | Exact whole-Rupiah arithmetic, discount ceiling, paid amount, and change calculation | `adf01bbaef43d750b70f72882773824a78eaa76c` |
| [PosRepositoryImpl.kt](https://github.com/berkah-pos/btp/blob/main/app/src/main/java/id/berkahtigaputeri/basicpos/data/repository/PosRepositoryImpl.kt) | Atomic checkout, stock validation/deduction, QRIS exact-amount and manual-confirmation guard, receipt snapshots | `00fb737d43e16605fe0850e4a43acfa92f4b242d` |
| [SettingsScreen.kt](https://github.com/berkah-pos/btp/blob/main/app/src/main/java/id/berkahtigaputeri/basicpos/ui/settings/SettingsScreen.kt) | QRIS settings labels, upload and activate flow, warning copy | `c700f57b20448c0255b28e18d65fc9c6c1541c54` |
| [UserPreferencesRepository.kt](https://github.com/berkah-pos/btp/blob/main/app/src/main/java/id/berkahtigaputeri/basicpos/data/preferences/UserPreferencesRepository.kt) | Accepted image types, 8 MB cap, image-dimension validation, private local image storage | `2869c2c44d89144c2c9ed65f391c213ad5788ff4` |
| [BarcodeScannerDialog.kt](https://github.com/berkah-pos/btp/blob/main/app/src/main/java/id/berkahtigaputeri/basicpos/ui/barcode/BarcodeScannerDialog.kt) | Camera permission, rear-camera scanning, on-device ZXing processing, one result per session | `59c7e18e64c899dda094b6f6a075f21f2f2e8517` |
| [TransactionsScreen.kt](https://github.com/berkah-pos/btp/blob/main/app/src/main/java/id/berkahtigaputeri/basicpos/ui/transactions/TransactionsScreen.kt) | Transaction list, search, receipt fields, share chooser, receipt text generation | `02e08130822d88b8e3e1c6610a5439ef5cb474a5` |
| [TransactionsViewModel.kt](https://github.com/berkah-pos/btp/blob/main/app/src/main/java/id/berkahtigaputeri/basicpos/ui/transactions/TransactionsViewModel.kt) | Receipt lookup from transaction history | `bb1645b8be9c00d7c9adb65ff7d4108fd68ca791` |
| [PEMBAYARAN_QRIS_STATIS.md](https://github.com/berkah-pos/btp/blob/main/docs/PEMBAYARAN_QRIS_STATIS.md) | QRIS setup, manual settlement verification, offline/device-local constraints, and test boundaries | `380ec62d0b5b6f8ecc56e0280039499601640d59` |

## 3. Important behavioral facts preserved

### Checkout arithmetic

- Discount and tax controls accept nominal Rupiah amounts, not percentages.
- The total is `subtotal - discount + tax`; discount cannot exceed subtotal.
- Cash payment must cover the total; the application calculates change.
- QRIS checkout requires a positive total and a paid amount exactly equal to that total.
- Repository validation repeats the critical checks; the guide does not advise bypassing them.

### QRIS safety

- Upload accepts PNG, JPEG, or WebP; the file size is limited to 8 MB and both dimensions must be within 96–4,096 pixels.
- Newly uploaded QRIS configuration is disabled until the merchant checks and activates it.
- The QR image is stored locally and is not part of the POS backup.
- A customer screenshot is not proof of funds.
- The app records the cashier's manual confirmation timestamp, not a bank-verified settlement status.
- QRIS checkout and stock deduction are rejected/avoided when cashier confirmation is absent. The repository test specifically asserts that a failed unconfirmed QRIS checkout does not create a transaction or reduce stock.

### Transaction history and receipts

- The cashier success dialog offers **Selesai**; the full receipt sharing action is available from **Riwayat** → **Riwayat transaksi** → select a row → **Bagikan**.
- Android opens the system chooser and shares plain text; message or print formatting depends on the receiving app.
- Store profile and sold-item details are snapshots stored with the transaction and are not rewritten by later profile/catalog edits.

## 4. Test evidence inspected

| Test/source | Evidence |
|---|---|
| `PosRepositoryCheckoutTest.kt` | Unconfirmed QRIS checkout is rejected without stock or transaction changes; confirmed exact-value QRIS stores reference and manual confirmation timestamp. |
| `PosCashierHappyPathTest.kt` | Compose UI simulation keeps checkout disabled until manual QRIS confirmation, then verifies exact total, zero change, transaction metadata, and stock deduction. Its QR image fixture is deliberately non-scannable test artwork, not a live merchant QR. |

The test sources were inspected. This report does not claim that instrumentation tests were rerun during the website documentation task.

## 5. Website changes

- `src/pages/panduan.astro`: add detailed cashier, nominal checkout, static QRIS, receipt, transaction-history, and evidence-backed troubleshooting sections; connect topic cards and task pathway to the detailed instructions.
- `scripts/validate-site.mjs`: require Prompt 07 labels and safety-critical content in generated `panduan/index.html`.
- `docs/USER_GUIDE_PROMPT_07_REPORT.md`: record source evidence, scope, constraints, and acceptance result.

No Android source, database, manifest permission, dependency, GitHub Actions workflow, Cloudflare configuration, or deployment path is changed.

## 6. Acceptance checklist

- [x] Cashier steps and labels are sourced from current Android UI.
- [x] Repeated product additions are described as an aggregated cart line.
- [x] Stock validation and safe recovery are documented without bypass instructions.
- [x] Discount/tax are described as nominal Rupiah amounts; no tax engine or fiscal certification is claimed.
- [x] Cash and change calculation match the checkout implementation.
- [x] QRIS merchant setup path, official image source, format and limit are exact.
- [x] Manual verification via official BRI merchant channel is prominent.
- [x] Screenshot is not described as proof of settlement.
- [x] No bank callback, QR-payload verification, gateway, or automated-settlement claim is made.
- [x] Offline QR display is distinguished from online merchant-fund verification.
- [x] Unconfirmed QRIS checkout is not described as completed or as reducing stock.
- [x] Receipt/history and Android share chooser steps match the current UI.
- [x] Receipt historical snapshot behavior is evidence-backed.
- [x] No browser automation is used.
- [ ] Website PR CI and Cloudflare Pages preview: pending verification after PR creation.

## 7. Release and evidence boundary

This guide follows Android `main` source commit `8811c7bfc3e08192826746192d18b45e5fae0422`. It does not claim that all current-main behavior is present in every installed/publicly distributed Android build. Public release parity remains subject to the Prompt 01 release-evidence gate.

No browser-based visual inspection was performed. The static build and content validator are left to the repository's existing PR CI workflow; no browser automation or deployment command was used.
