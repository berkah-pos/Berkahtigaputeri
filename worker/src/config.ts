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
}
interface ConfigRow { config_key: string; value_json: string; }
interface ConfigStatement {
  bind(...values: unknown[]): ConfigStatement;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
export interface ConfigDatabase { prepare(sql: string): ConfigStatement; batch?(statements: ConfigStatement[]): Promise<unknown[]>; }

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
  trial_enabled: true
});

export const LICENSE_CONFIG_RANGES = Object.freeze({
  trial_days: { min: 1, max: 30, classification: "snapshot" },
  monthly_days: { min: 7, max: 90, classification: "snapshot" },
  annual_days: { min: 300, max: 400, classification: "snapshot" },
  grace_days: { min: 0, max: 14, classification: "live" },
  reminder_paid_days: { min: 0, max: 30, classification: "live" },
  reminder_trial_days: { min: 0, max: 30, classification: "live" },
  price_monthly: { min: 1, max: 2_000_000_000, classification: "snapshot" },
  price_annual: { min: 1, max: 2_000_000_000, classification: "snapshot" },
  hwid_reset_cooldown_days: { min: 1, max: 365, classification: "live" },
  verification_expiry_minutes: { min: 5, max: 1440, classification: "snapshot_at_issue" },
  trial_enabled: { classification: "live" }
});

const CONFIG_KEYS = Object.keys(DEFAULT_LICENSE_CONFIG) as Array<keyof LicenseConfig>;
const cache = new WeakMap<object, { expiresAt: number; config: LicenseConfig }>();

function cloneDefaults(): LicenseConfig {
  return {
    ...DEFAULT_LICENSE_CONFIG,
    reminder_paid_days: [...DEFAULT_LICENSE_CONFIG.reminder_paid_days],
    reminder_trial_days: [...DEFAULT_LICENSE_CONFIG.reminder_trial_days]
  };
}

function parseStoredValue(value: string): unknown {
  try { return JSON.parse(value); } catch { throw new Error("INVALID_CONFIG"); }
}

function validateDayList(value: unknown): number[] {
  if (!Array.isArray(value) || value.length > 8) throw new Error("INVALID_CONFIG");
  const result = value.map(item => {
    if (typeof item !== "number" || !Number.isSafeInteger(item) || item < 0 || item > 30) {
      throw new Error("INVALID_CONFIG");
    }
    return item;
  });
  if (new Set(result).size !== result.length) throw new Error("INVALID_CONFIG");
  return [...result].sort((a, b) => b - a);
}

export function validateLicenseConfig(input: unknown): LicenseConfig {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("INVALID_CONFIG");
  const value = input as Record<string, unknown>;
  const keys = Object.keys(value);
  if (keys.length !== CONFIG_KEYS.length || keys.some(key => !CONFIG_KEYS.includes(key as keyof LicenseConfig))) {
    throw new Error("INVALID_CONFIG");
  }
  const integer = (name: keyof LicenseConfig, min: number, max: number): number => {
    const raw = value[name];
    if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw < min || raw > max) {
      throw new Error("INVALID_CONFIG");
    }
    return raw;
  };
  if (typeof value.trial_enabled !== "boolean") throw new Error("INVALID_CONFIG");
  return {
    trial_days: integer("trial_days", 1, 30),
    monthly_days: integer("monthly_days", 7, 90),
    annual_days: integer("annual_days", 300, 400),
    grace_days: integer("grace_days", 0, 14),
    reminder_paid_days: validateDayList(value.reminder_paid_days),
    reminder_trial_days: validateDayList(value.reminder_trial_days),
    price_monthly: integer("price_monthly", 1, 2_000_000_000),
    price_annual: integer("price_annual", 1, 2_000_000_000),
    hwid_reset_cooldown_days: integer("hwid_reset_cooldown_days", 1, 365),
    verification_expiry_minutes: integer("verification_expiry_minutes", 5, 1440),
    trial_enabled: value.trial_enabled
  };
}

export async function getLicenseConfig(
  db: ConfigDatabase,
  nowEpochMillis = Date.now()
): Promise<LicenseConfig> {
  const cached = cache.get(db as object);
  if (cached && cached.expiresAt > nowEpochMillis) return {
    ...cached.config,
    reminder_paid_days: [...cached.config.reminder_paid_days],
    reminder_trial_days: [...cached.config.reminder_trial_days]
  };

  try {
    const rows = await db.prepare("SELECT config_key,value_json FROM licence_config").all<ConfigRow>();
    const values: Record<string, unknown> = {};
    for (const row of rows.results) {
      if (!CONFIG_KEYS.includes(row.config_key as keyof LicenseConfig)) continue;
      values[row.config_key] = parseStoredValue(row.value_json);
    }
    if (CONFIG_KEYS.some(key => !Object.hasOwn(values, key))) throw new Error("INVALID_CONFIG");
    const validated = validateLicenseConfig(values);
    cache.set(db as object, { expiresAt: nowEpochMillis + 60_000, config: validated });
    return {
      ...validated,
      reminder_paid_days: [...validated.reminder_paid_days],
      reminder_trial_days: [...validated.reminder_trial_days]
    };
  } catch {
    // Safe display/operation fallback for damaged or incomplete stored config.
    // Admin writes remain strict and never overwrite a valid row with invalid input.
    const fallback = cloneDefaults();
    cache.set(db as object, { expiresAt: nowEpochMillis + 10_000, config: fallback });
    return fallback;
  }
}

export async function writeLicenseConfig(
  db: ConfigDatabase,
  next: unknown,
  updatedBy: string,
  now = new Date().toISOString()
): Promise<LicenseConfig> {
  const validated = validateLicenseConfig(next);
  const statements = CONFIG_KEYS.map(key =>
    db.prepare(
      "INSERT INTO licence_config(config_key,value_json,updated_at,updated_by) VALUES(?,?,?,?) " +
      "ON CONFLICT(config_key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at,updated_by=excluded.updated_by"
    ).bind(key, JSON.stringify(validated[key]), now, updatedBy)
  );
  if (db.batch) await db.batch(statements);
  else for (const statement of statements) await statement.run();
  cache.delete(db as object);
  return validated;
}

export function publicLicenseConfig(config: LicenseConfig, serverTimeUtc = new Date().toISOString()) {
  return {
    trial_days: config.trial_days,
    monthly_days: config.monthly_days,
    annual_days: config.annual_days,
    grace_days: config.grace_days,
    price_monthly: config.price_monthly,
    price_annual: config.price_annual,
    server_time_utc: serverTimeUtc
  };
}
