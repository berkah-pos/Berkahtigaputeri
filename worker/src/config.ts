export interface LicenseConfig {
  trial_days: number;
  monthly_days: number;
  annual_days: number;
  grace_days: number;
  reminder_paid_days: number[];
  reminder_trial_days: number[];
  price_monthly: number;
  price_annual: number;
  hwid_reset_cooldown_days: number;
  verification_expiry_minutes: number;
  trial_enabled: boolean;
  updated_at: string | null;
  updated_by: string | null;
}

export interface ConfigStatement {
  bind(...values: unknown[]): ConfigStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{ meta?: { changes?: number } }>;
}

export interface ConfigDatabase {
  prepare(sql: string): ConfigStatement;
}

export interface ConfigEnvironment {
  DB: ConfigDatabase;
}

export const DEFAULT_LICENSE_CONFIG: Readonly<LicenseConfig> = Object.freeze({
  trial_days: 7,
  monthly_days: 30,
  annual_days: 365,
  grace_days: 3,
  reminder_paid_days: [7, 3, 1, 0],
  reminder_trial_days: [3, 1, 0],
  price_monthly: 99_900,
  price_annual: 999_000,
  hwid_reset_cooldown_days: 30,
  verification_expiry_minutes: 30,
  trial_enabled: true,
  updated_at: null,
  updated_by: null
});

export const LICENSE_CONFIG_RANGES = Object.freeze({
  trial_days: { min: 1, max: 30, type: "integer" },
  monthly_days: { min: 7, max: 90, type: "integer" },
  annual_days: { min: 300, max: 400, type: "integer" },
  grace_days: { min: 0, max: 14, type: "integer" },
  price_monthly: { min: 1, max: 100_000_000, type: "integer" },
  price_annual: { min: 1, max: 100_000_000, type: "integer" },
  hwid_reset_cooldown_days: { min: 1, max: 365, type: "integer" },
  verification_expiry_minutes: { min: 5, max: 1440, type: "integer" },
  trial_enabled: { type: "boolean" }
} as const);

const CONFIG_CACHE_TTL_MS = 60_000;
type ConfigRow = Record<string, unknown>;
interface CacheEntry {
  expiresAt: number;
  result: LoadedLicenseConfig;
}
export interface LoadedLicenseConfig {
  config: LicenseConfig;
  valid: boolean;
  source: "D1" | "DEFAULT_FALLBACK";
}
const cache = new WeakMap<object, CacheEntry>();

function integerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}

function parseReminderDays(value: unknown): number[] | null {
  if (typeof value !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed) || parsed.length > 32 ||
        !parsed.every(item => Number.isSafeInteger(item) && item >= 0 && item <= 400)) return null;
    const unique = [...new Set(parsed as number[])];
    if (unique.length !== parsed.length) return null;
    return unique.sort((a, b) => b - a);
  } catch {
    return null;
  }
}

function mapRow(row: ConfigRow): LicenseConfig | null {
  const reminderPaid = parseReminderDays(row.reminder_paid_days);
  const reminderTrial = parseReminderDays(row.reminder_trial_days);
  if (!integerInRange(row.trial_days, 1, 30) ||
      !integerInRange(row.monthly_days, 7, 90) ||
      !integerInRange(row.annual_days, 300, 400) ||
      !integerInRange(row.grace_days, 0, 14) ||
      !integerInRange(row.price_monthly, 1, 100_000_000) ||
      !integerInRange(row.price_annual, 1, 100_000_000) ||
      !integerInRange(row.hwid_reset_cooldown_days, 1, 365) ||
      !integerInRange(row.verification_expiry_minutes, 5, 1440) ||
      (row.trial_enabled !== 0 && row.trial_enabled !== 1) ||
      !reminderPaid || !reminderTrial) return null;
  return {
    trial_days: row.trial_days,
    monthly_days: row.monthly_days,
    annual_days: row.annual_days,
    grace_days: row.grace_days,
    reminder_paid_days: reminderPaid,
    reminder_trial_days: reminderTrial,
    price_monthly: row.price_monthly,
    price_annual: row.price_annual,
    hwid_reset_cooldown_days: row.hwid_reset_cooldown_days,
    verification_expiry_minutes: row.verification_expiry_minutes,
    trial_enabled: row.trial_enabled === 1,
    updated_at: typeof row.updated_at === "string" ? row.updated_at : null,
    updated_by: typeof row.updated_by === "string" ? row.updated_by : null
  };
}

export async function loadLicenseConfig(
  env: ConfigEnvironment,
  nowEpochMillis = Date.now(),
  forceRefresh = false
): Promise<LoadedLicenseConfig> {
  const key = env.DB as object;
  const cached = cache.get(key);
  if (!forceRefresh && cached && cached.expiresAt > nowEpochMillis) return cached.result;

  let result: LoadedLicenseConfig;
  try {
    const row = await env.DB.prepare("SELECT * FROM licence_config WHERE id=1").first<ConfigRow>();
    const config = row ? mapRow(row) : null;
    result = config
      ? { config, valid: true, source: "D1" }
      : { config: structuredClone(DEFAULT_LICENSE_CONFIG), valid: false, source: "DEFAULT_FALLBACK" };
  } catch {
    result = {
      config: structuredClone(DEFAULT_LICENSE_CONFIG),
      valid: false,
      source: "DEFAULT_FALLBACK"
    };
  }
  cache.set(key, { expiresAt: nowEpochMillis + CONFIG_CACHE_TTL_MS, result });
  return result;
}

export function invalidateLicenseConfigCache(db: ConfigDatabase): void {
  cache.delete(db as object);
}

export function validateLicenseConfigChanges(
  input: unknown
): { changes: Partial<LicenseConfig>; error: string | null } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { changes: {}, error: "INVALID_CONFIG" };
  }
  const record = input as Record<string, unknown>;
  const allowed = new Set(Object.keys(LICENSE_CONFIG_RANGES).concat([
    "reminder_paid_days", "reminder_trial_days"
  ]));
  if (Object.keys(record).length === 0 || Object.keys(record).some(key => !allowed.has(key))) {
    return { changes: {}, error: "INVALID_CONFIG" };
  }
  const changes: Partial<LicenseConfig> = {};
  for (const [key, value] of Object.entries(record)) {
    switch (key) {
      case "reminder_paid_days":
      case "reminder_trial_days": {
        if (!Array.isArray(value) || value.length > 32 ||
            !value.every(item => Number.isSafeInteger(item) && item >= 0 && item <= 400) ||
            new Set(value).size !== value.length) {
          return { changes: {}, error: "INVALID_CONFIG" };
        }
        changes[key] = [...value].sort((a, b) => b - a) as number[];
        break;
      }
      case "trial_enabled":
        if (typeof value !== "boolean") return { changes: {}, error: "INVALID_CONFIG" };
        changes.trial_enabled = value;
        break;
      case "trial_days":
        if (!integerInRange(value, 1, 30)) return { changes: {}, error: "INVALID_CONFIG" };
        changes.trial_days = value;
        break;
      case "monthly_days":
        if (!integerInRange(value, 7, 90)) return { changes: {}, error: "INVALID_CONFIG" };
        changes.monthly_days = value;
        break;
      case "annual_days":
        if (!integerInRange(value, 300, 400)) return { changes: {}, error: "INVALID_CONFIG" };
        changes.annual_days = value;
        break;
      case "grace_days":
        if (!integerInRange(value, 0, 14)) return { changes: {}, error: "INVALID_CONFIG" };
        changes.grace_days = value;
        break;
      case "price_monthly":
        if (!integerInRange(value, 1, 100_000_000)) return { changes: {}, error: "INVALID_CONFIG" };
        changes.price_monthly = value;
        break;
      case "price_annual":
        if (!integerInRange(value, 1, 100_000_000)) return { changes: {}, error: "INVALID_CONFIG" };
        changes.price_annual = value;
        break;
      case "hwid_reset_cooldown_days":
        if (!integerInRange(value, 1, 365)) return { changes: {}, error: "INVALID_CONFIG" };
        changes.hwid_reset_cooldown_days = value;
        break;
      case "verification_expiry_minutes":
        if (!integerInRange(value, 5, 1440)) return { changes: {}, error: "INVALID_CONFIG" };
        changes.verification_expiry_minutes = value;
        break;
      default:
        return { changes: {}, error: "INVALID_CONFIG" };
    }
  }
  return { changes, error: null };
}

export function publicLicenseConfig(config: LicenseConfig, serverTimeUtc = new Date().toISOString()) {
  return {
    trial_days: config.trial_days,
    monthly_days: config.monthly_days,
    annual_days: config.annual_days,
    grace_days: config.grace_days,
    price_monthly: config.price_monthly,
    price_annual: config.price_annual,
    trial_enabled: config.trial_enabled,
    server_time_utc: serverTimeUtc
  };
}

export function adminLicenseConfig(config: LicenseConfig) {
  return {
    active: config,
    defaults: DEFAULT_LICENSE_CONFIG,
    ranges: LICENSE_CONFIG_RANGES,
    classifications: {
      snapshot: [
        "price_monthly", "price_annual", "monthly_days", "annual_days",
        "trial_days_at_verification", "verification_expiry_minutes_at_issue",
        "trial_days_at_request_acceptance", "verification_expiry_minutes_at_request_acceptance"
      ],
      live: [
        "grace_days", "reminder_paid_days", "reminder_trial_days",
        "trial_enabled", "hwid_reset_cooldown_days", "verification_expiry_minutes"
      ],
      boundaries: {
        paid_order_acceptance: {
          mode: "SNAPSHOT",
          event: "POST /api/order acceptance",
          values: ["price_snapshot", "term_days_snapshot"],
          trace_only: ["grace_days_snapshot"],
          note: "Later price or term edits do not mutate an accepted order. The grace snapshot is retained for historical traceability; license status labeling continues to use LIVE grace_days."
        },
        trial_request_acceptance: {
          mode: "LIVE_GATE_THEN_SNAPSHOT",
          event: "POST /api/license/trial-request acceptance",
          live_gate: ["trial_enabled"],
          snapshot: ["trial_days_snapshot", "verification_expiry_minutes_snapshot"],
          note: "A later trial_enabled=false blocks new requests but does not revoke an already accepted pending request."
        },
        verification_resend: {
          mode: "PRESERVE_SNAPSHOT",
          event: "POST /api/license/verification/resend",
          values: ["trial_days_snapshot", "verification_expiry_minutes_snapshot"],
          note: "Resend rotates the token while retaining the original accepted offer."
        },
        trial_confirmation: {
          mode: "SNAPSHOT",
          event: "POST /api/license/verify/confirm",
          values: ["trial_days_snapshot", "verification_expiry_minutes_snapshot"],
          note: "License exp is calculated from the accepted trial_days_snapshot; grace_days remains a LIVE status-label policy."
        },
        license_status_evaluation: {
          mode: "LIVE",
          event: "POST /api/license/check",
          values: ["grace_days"],
          note: "Grace changes affect status labeling only. They never change exp or unlock writes after exp."
        },
        reminder_scheduling: {
          mode: "LIVE",
          event: "scheduled reminder evaluation",
          values: ["reminder_paid_days", "reminder_trial_days"]
        },
        hwid_reset_acceptance: {
          mode: "LIVE",
          event: "POST /api/admin/hwid-reset",
          values: ["hwid_reset_cooldown_days"]
        }
      }
    }
  };
}
