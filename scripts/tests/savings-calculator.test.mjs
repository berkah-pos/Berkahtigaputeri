import test from "node:test";
import assert from "node:assert/strict";
import {
  WHATSAPP_BASE_URL,
  buildWhatsAppPrefillUrl,
  calculateBreakEvenLabel,
  calculateSavingsTotals,
  formatRupiah
} from "../../src/scripts/savings-calculator.js";

test("calculator totals preserve the buyout and SaaS comparison formulas", () => {
  const totals = calculateSavingsTotals({
    buyoutPrice: 3_000_000,
    annualMaintenance: 300_000,
    monthlySaas: 150_000,
    saasSetup: 250_000,
    months: 36
  });

  assert.deepEqual(totals, {
    buyoutTotal: 3_900_000,
    saasTotal: 5_650_000
  });
  assert.equal(formatRupiah(totals.buyoutTotal), formatRupiah(3_900_000));
});

test("break-even output respects initial cost and net monthly savings", () => {
  assert.equal(calculateBreakEvenLabel({
    buyoutPrice: 3_000_000,
    saasSetup: 250_000,
    monthlySaas: 150_000,
    annualMaintenance: 300_000,
    months: 36
  }), "Sekitar bulan ke-22");

  assert.equal(calculateBreakEvenLabel({
    buyoutPrice: 200_000,
    saasSetup: 250_000,
    monthlySaas: 150_000,
    annualMaintenance: 300_000,
    months: 36
  }), "Sejak awal periode");

  assert.equal(calculateBreakEvenLabel({
    buyoutPrice: 3_000_000,
    saasSetup: 250_000,
    monthlySaas: 10_000,
    annualMaintenance: 300_000,
    months: 36
  }), "Tidak tercapai dari input ini");
});

test("WhatsApp prefill URL encodes the complete message and does not send it", () => {
  const message = "Halo BERKAH POS\nPaket & harga? #simulasi";
  const url = buildWhatsAppPrefillUrl(message);
  const parsed = new URL(url);

  assert.equal(parsed.origin + parsed.pathname, WHATSAPP_BASE_URL);
  assert.equal(parsed.searchParams.get("text"), message);
  assert.match(url, /%0A/);
  assert.match(url, /%26/);
  assert.match(url, /%3F/);
  assert.ok(!url.includes(" "));
});
