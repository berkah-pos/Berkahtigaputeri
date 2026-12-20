export function addUtcDays(iso: string, days: number): string {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(iso) || !Number.isInteger(days)) throw new Error("INVALID_DATE");
  const date = new Date(iso + "T00:00:00.000Z");
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) throw new Error("INVALID_DATE");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * Renewal is measured from the later of the confirmed settlement date and
 * the latest valid licence expiry. Old expired entitlements are not silently
 * discarded as a base date; the caller excludes refunded/chargeback licences.
 */
export function calculateNewExpiry(
  settlementDateUtc: string,
  termDays: 30 | 365,
  latestTrialExp?: string | null,
  latestPaidExp?: string | null
) {
  addUtcDays(settlementDateUtc, 0);
  const latestExistingExp = [latestTrialExp, latestPaidExp]
    .filter((date): date is string => typeof date === "string" && /^\\d{4}-\\d{2}-\\d{2}$/.test(date))
    .sort()
    .at(-1) ?? settlementDateUtc;
  const base = latestExistingExp > settlementDateUtc ? latestExistingExp : settlementDateUtc;
  return { issued: settlementDateUtc, exp: addUtcDays(base, termDays) };
}

export function entitlementStatus(exp: string, today: string, graceDays = 3) {
  if (!Number.isInteger(graceDays) || graceDays < 0 || graceDays > 14) {
    throw new Error("INVALID_CONFIG");
  }
  addUtcDays(exp, 0);
  addUtcDays(today, 0);
  if (exp > today) return "ACTIVE";
  if (graceDays === 0 || today >= addUtcDays(exp, graceDays)) return "EXPIRED";
  return "EXPIRED_GRACE";
}
