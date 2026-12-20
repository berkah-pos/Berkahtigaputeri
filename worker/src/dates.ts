export function addUtcDays(iso: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || !Number.isInteger(days)) throw new Error("INVALID_DATE");
  const date = new Date(iso + "T00:00:00.000Z");
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0,10) !== iso) throw new Error("INVALID_DATE");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0,10);
}
export function calculateNewExpiry(today: string, termDays: 30 | 365, trialExp?: string | null, paidExp?: string | null) {
  const activeTrial = trialExp && trialExp > today ? trialExp : null;
  const activePaid = paidExp && paidExp > today ? paidExp : null;
  const base = activePaid ?? activeTrial ?? today;
  return { issued: today, exp: addUtcDays(base, termDays) };
}
export function entitlementStatus(exp: string, today: string, graceDays = 3) {
  if (!Number.isInteger(graceDays) || graceDays < 0 || graceDays > 14) throw new Error("INVALID_CONFIG");
  if (exp > today) return "ACTIVE";
  if (graceDays > 0 && today < addUtcDays(exp, graceDays)) return "EXPIRED_GRACE";
  return "EXPIRED";
}
