import { base64Url, sha256 } from "./crypto.ts";

export function normalizeEmail(value: unknown): string {
  if (typeof value !== "string") throw new Error("INVALID_EMAIL");
  const email = value.replace(/^[ \\t\\r\\n]+|[ \\t\\r\\n]+$/g, "").normalize("NFC").toLowerCase();
  if (email.length > 254 || /[\\s\\u0000-\\u001f\\u007f]/u.test(email) || email.split("@").length !== 2) {
    throw new Error("INVALID_EMAIL");
  }
  const [local, domain] = email.split("@");
  if (!local || !domain || Array.from(local).length > 64 || !domain.includes(".") ||
      local.startsWith(".") || local.endsWith(".") || local.includes("..") ||
      !/^[\\p{L}\\p{N}!#$%&'*+\\/=?^_`{|}~.-]+$/u.test(local) ||
      /[\\/:?#@]/.test(domain)) {
    throw new Error("INVALID_EMAIL");
  }
  let asciiDomain: string;
  try { asciiDomain = new URL("https://" + domain).hostname.toLowerCase(); }
  catch { throw new Error("INVALID_EMAIL"); }
  if (!asciiDomain || asciiDomain.length > 253 ||
      asciiDomain.split(".").some(label => !label || label.length > 63 || label.startsWith("-") || label.endsWith("-"))) {
    throw new Error("INVALID_EMAIL");
  }
  return local + "@" + asciiDomain;
}

interface RateStatement {
  bind(...values: unknown[]): RateStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
}
interface RateDatabase { prepare(sql: string): RateStatement; }

export interface RateLimitResult {
  allowed: boolean;
  window_started_at: string;
  retry_after_seconds: number;
}

/** Store only a scope-specific hash in audit_log; never write raw email or HWID. */
export async function consumeRateLimit(
  db: RateDatabase,
  scope: string,
  email: string,
  hwid: string,
  limit = 3,
  windowMillis = 60 * 60 * 1000,
  nowEpochMillis = Date.now()
): Promise<RateLimitResult> {
  const now = new Date(nowEpochMillis).toISOString();
  const cutoff = new Date(nowEpochMillis - windowMillis).toISOString();
  const subjectHash = await sha256(scope + "\\u0000" + email + "\\u0000" + hwid);
  const id = base64Url(crypto.getRandomValues(new Uint8Array(18)));
  const inserted = await db.prepare(
    "INSERT INTO audit_log(id,actor_type,event_type,target_type,subject_hash,metadata_json,created_at) " +
    "SELECT ?,'SYSTEM','RATE_LIMIT','" + scope.replace(/[^A-Z0-9_]/g, "") + "',?,'{}',? " +
    "WHERE (SELECT COUNT(*) FROM audit_log WHERE event_type='RATE_LIMIT' AND target_type='" +
    scope.replace(/[^A-Z0-9_]/g, "") + "' AND subject_hash=? AND created_at>?) < ? RETURNING created_at"
  ).bind(id, subjectHash, now, subjectHash, cutoff, limit).first<{ created_at: string }>();
  const existing = await db.prepare(
    "SELECT MIN(created_at) AS window_started_at,COUNT(*) AS count FROM audit_log " +
    "WHERE event_type='RATE_LIMIT' AND target_type=? AND subject_hash=? AND created_at>?"
  ).bind(scope, subjectHash, cutoff).first<{ window_started_at: string | null; count: number }>();
  const count = Number(existing?.count ?? 0);
  const oldest = existing?.window_started_at ?? inserted?.created_at ?? now;
  const retry = Math.max(1, Math.ceil((Date.parse(oldest) + windowMillis - nowEpochMillis) / 1000));
  return {
    allowed: !!inserted,
    window_started_at: oldest,
    retry_after_seconds: inserted ? 0 : retry
  };
}
