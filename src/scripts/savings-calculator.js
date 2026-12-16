export const WHATSAPP_BASE_URL = "https://wa.me/6288298980621";

const rupiahFormatter = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0
});

export function formatRupiah(value) {
  return rupiahFormatter.format(Math.round(value));
}

export function calculateSavingsTotals({
  buyoutPrice,
  annualMaintenance,
  monthlySaas,
  saasSetup,
  months
}) {
  return {
    buyoutTotal: buyoutPrice + (annualMaintenance * months / 12),
    saasTotal: saasSetup + (monthlySaas * months)
  };
}

export function calculateBreakEvenLabel({
  buyoutPrice,
  saasSetup,
  monthlySaas,
  annualMaintenance,
  months
}) {
  const netMonthlySaving = monthlySaas - (annualMaintenance / 12);
  const initialGap = buyoutPrice - saasSetup;

  if (initialGap <= 0) return "Sejak awal periode";
  if (netMonthlySaving <= 0) return "Tidak tercapai dari input ini";

  const monthToBreakEven = Math.ceil(initialGap / netMonthlySaving);
  return monthToBreakEven <= months
    ? "Sekitar bulan ke-" + monthToBreakEven
    : "Lebih dari " + months + " bulan";
}

export function buildWhatsAppPrefillUrl(message) {
  return WHATSAPP_BASE_URL + "?text=" + encodeURIComponent(message);
}
