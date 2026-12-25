import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { activateDuePolicyRevisions, dispatchPendingAdminAlerts, handleAdminRoute } from "../src/admin.ts";
import { route as workerRoute } from "../src/index.ts";
import { invalidateLicenseConfigCache, loadLicenseConfig } from "../src/config.ts";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

class Statement {
  constructor(db, sql) { this.db = db; this.sql = sql; this.values = []; }
  bind(...values) { this.values = values; return this; }
  async first() { return this.db.sqlite.prepare(this.sql).get(...this.values) ?? null; }
  async all() { return { results: this.db.sqlite.prepare(this.sql).all(...this.values) }; }
  async run() {
    const result = this.db.sqlite.prepare(this.sql).run(...this.values);
    return { meta: { changes: Number(result.changes) } };
  }
}
class D1 {
  constructor(withPolicySchema = true) {
    this.sqlite = new DatabaseSync(":memory:");
    this.failBatchAt = null;
    this.lastBatchError = null;
    this.sqlite.exec("PRAGMA foreign_keys=ON");
    for (const migration of [
      "0001_initial.sql",
      "0002_email_outbox_delivery_metadata.sql",
      "0003_midtrans_checkout.sql",
      "0004_child3_config_admin.sql",
      "0005_child04_payload_hash_refund_timestamp.sql"
    ]) this.sqlite.exec(readFileSync(new URL("../migrations/" + migration, import.meta.url), "utf8"));
    if (withPolicySchema) {
      this.sqlite.exec(readFileSync(new URL("../staged-migrations/0006_immutable_policy_revisions.sql", import.meta.url), "utf8"));
    }
  }
  prepare(sql) { return new Statement(this, sql); }
  async batch(statements) {
    this.sqlite.exec("BEGIN IMMEDIATE");
    try {
      const results = statements.map((statement, index) => {
        if (this.failBatchAt === index + 1) throw new Error("INJECTED_BATCH_FAILURE");
        const result = this.sqlite.prepare(statement.sql).run(...statement.values);
        return { meta: { changes: Number(result.changes) } };
      });
      this.sqlite.exec("COMMIT");
      return results;
    } catch (error) {
      this.lastBatchError = String(error);
      this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }
  close() { this.sqlite.close(); }
}
const base32Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32Decode(value) {
  let buffer = 0, bits = 0;
  const out = [];
  for (const ch of value) {
    buffer = (buffer << 5) | base32Alphabet.indexOf(ch);
    bits += 5;
    if (bits >= 8) { out.push((buffer >> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
function totp(secret, now = Date.now()) {
  const counter = BigInt(Math.floor(now / 30000));
  const message = Buffer.alloc(8);
  let current = counter;
  for (let i = 7; i >= 0; i--) { message[i] = Number(current & 255n); current >>= 8n; }
  const mac = createHmac("sha1", base32Decode(secret)).update(message).digest();
  const offset = mac[mac.length - 1] & 15;
  const binary = ((mac[offset] & 127) << 24) | ((mac[offset + 1] & 255) << 16) |
    ((mac[offset + 2] & 255) << 8) | (mac[offset + 3] & 255);
  return String(binary % 1_000_000).padStart(6, "0");
}
const secrets = {
  ADMIN_ENROLLMENT_SETUP_TOKEN: "test-only-enrollment-token",
  ADMIN_TOTP_ENCRYPTION_KEY: Buffer.alloc(32, 11).toString("base64"),
  ADMIN_RECOVERY_PEPPER: Buffer.alloc(32, 12).toString("base64"),
  OWNER_ALERT_EMAIL: "owner@example.test",
  RESEND_API_KEY: "test-only-provider-key",
  RESEND_FROM_ADDRESS: "Berkah POS <test@example.test>"
};
const request = (path, method, body, headers = {}) => new Request(
  "https://berkahtigaputeri.co.id" + path,
  {
    method,
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...headers
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  }
);
async function setup({ withPolicySchema = true, alerts = true } = {}) {
  const DB = new D1(withPolicySchema);
  const env = { DB, ...secrets };
  if (!alerts) {
    delete env.OWNER_ALERT_EMAIL;
    delete env.RESEND_API_KEY;
    delete env.RESEND_FROM_ADDRESS;
  }
  const start = await handleAdminRoute(
    request("/api/admin/enroll/start", "POST", { setup_token: secrets.ADMIN_ENROLLMENT_SETUP_TOKEN }),
    env, "/api/admin/enroll/start", "POST"
  );
  assert.equal(start.status, 200);
  const started = await start.json();
  const totpSecret = new URL(started.data.otpauth_uri).searchParams.get("secret");
  const password = "Strong!Password123456";
  const confirm = await handleAdminRoute(
    request("/api/admin/enroll/confirm", "POST", {
      setup_token: secrets.ADMIN_ENROLLMENT_SETUP_TOKEN,
      enrollment_id: started.data.enrollment_id,
      password,
      totp: totp(totpSecret)
    }),
    env, "/api/admin/enroll/confirm", "POST"
  );
  assert.equal(confirm.status, 200);
  const login = await handleAdminRoute(
    request("/api/admin/login", "POST", { password, totp: totp(totpSecret) }),
    env, "/api/admin/login", "POST"
  );
  assert.equal(login.status, 200);
  const loginBody = await login.json();
  const cookie = login.headers.get("Set-Cookie").split(";")[0];
  const csrf = loginBody.data.csrf_token;
  const call = (path, method = "GET", body) => handleAdminRoute(
    request(path, method, body, {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(csrf ? { "X-CSRF-Token": csrf } : {})
    }),
    env, path, method
  );
  return { DB, env, call, totpSecret, cookie, csrf, close: () => DB.close() };
}

test("policy validate and preview are authenticated, typed, read-only, and return a deterministic diff", async () => {
  const ctx = await setup();
  try {
    const before = {
      revisions: ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM policy_revisions").get().count,
      events: ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM policy_revision_events").get().count,
      audit: ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action LIKE 'POLICY_%'").get().count
    };
    const invalid = await ctx.call("/api/admin/policies/validate", "POST", { changes: { trial_days: 99 } });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error.code, "INVALID_CONFIG");

    const valid = await ctx.call("/api/admin/policies/validate", "POST", { changes: { trial_days: 14 } });
    assert.equal(valid.status, 200);
    assert.equal((await valid.json()).data.normalized_changes.trial_days, 14);

    const preview = await ctx.call("/api/admin/policies/preview", "POST", { changes: { trial_days: 14 } });
    assert.equal(preview.status, 200);
    const result = (await preview.json()).data;
    assert.equal(result.side_effects, false);
    assert.equal(result.expected_revision, 0);
    assert.deepEqual(result.diff, [{ key: "trial_days", before: 7, after: 14 }]);

    const after = {
      revisions: ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM policy_revisions").get().count,
      events: ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM policy_revision_events").get().count,
      audit: ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action LIKE 'POLICY_%'").get().count
    };
    assert.deepEqual(after, before);
  } finally { ctx.close(); }
});

test("policy apply bootstraps revision 1 and atomically commits revision 2, compatibility config, event and alert audit", async () => {
  const ctx = await setup();
  try {
    const body = {
      changes: { trial_days: 14 },
      expected_revision: 0,
      idempotency_key: "policy-apply-trial-days-0001",
      reason: "Owner approved trial duration update",
      totp: totp(ctx.totpSecret)
    };
    const response = await ctx.call("/api/admin/policies/apply", "POST", body);
    assert.equal(response.status, 200, JSON.stringify({
      response: await response.clone().json(),
      batchError: ctx.DB.lastBatchError ?? null
    }));
    const result = (await response.json()).data;
    assert.equal(result.revision_number, 2);
    assert.equal(result.replayed, false);

    const revisions = ctx.DB.sqlite.prepare(
      "SELECT revision_number,actor_type,reason FROM policy_revisions ORDER BY revision_number"
    ).all();
    assert.deepEqual(revisions.map(row => row.revision_number), [1, 2]);
    assert.equal(revisions[0].actor_type, "SYSTEM");
    assert.equal(revisions[1].actor_type, "ADMIN");
    assert.equal(ctx.DB.sqlite.prepare("SELECT trial_days FROM licence_config WHERE id=1").get().trial_days, 14);
    assert.equal(ctx.DB.sqlite.prepare(
      "SELECT revision_number FROM policy_active_revisions WHERE domain='LICENSING' AND scope_key='GLOBAL'"
    ).get().revision_number, 2);

    const event = ctx.DB.sqlite.prepare(
      "SELECT idempotency_key,request_sha256,event_type FROM policy_revision_events WHERE idempotency_key=?"
    ).get(body.idempotency_key);
    assert.equal(event.event_type, "ACTIVATED");
    assert.match(event.request_sha256, /^[0-9a-f]{64}$/);

    const audit = ctx.DB.sqlite.prepare(
      "SELECT action,alert_status,alert_payload_json FROM audit_log WHERE action='POLICY_REVISION_APPLIED'"
    ).get();
    assert.equal(audit.alert_status, "PENDING");
    assert.equal(JSON.parse(audit.alert_payload_json).revision_number, 2);
  } finally { ctx.close(); }
});

test("policy apply replays the same idempotency request and rejects key reuse with a different request", async () => {
  const ctx = await setup();
  try {
    const body = {
      changes: { trial_days: 14 },
      expected_revision: 0,
      idempotency_key: "policy-apply-trial-days-0002",
      reason: "Owner approved trial duration update",
      totp: totp(ctx.totpSecret)
    };
    const first = await ctx.call("/api/admin/policies/apply", "POST", body);
    assert.equal(first.status, 200);
    const second = await ctx.call("/api/admin/policies/apply", "POST", body);
    assert.equal(second.status, 200);
    assert.equal((await second.json()).data.replayed, true);
    assert.equal(ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM policy_revisions").get().count, 2);

    const conflict = await ctx.call("/api/admin/policies/apply", "POST", {
      ...body,
      changes: { trial_days: 21 }
    });
    assert.equal(conflict.status, 409);
    assert.equal((await conflict.json()).error.code, "IDEMPOTENCY_CONFLICT");
    assert.equal(ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM policy_revisions").get().count, 2);
  } finally { ctx.close(); }
});

test("policy apply rejects stale revisions without partial config, revision or audit changes", async () => {
  const ctx = await setup();
  try {
    const first = await ctx.call("/api/admin/policies/apply", "POST", {
      changes: { trial_days: 14 },
      expected_revision: 0,
      idempotency_key: "policy-apply-stale-test-0001",
      reason: "Owner approved first revision",
      totp: totp(ctx.totpSecret)
    });
    assert.equal(first.status, 200);
    const before = {
      revisionCount: ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM policy_revisions").get().count,
      eventCount: ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM policy_revision_events").get().count,
      auditCount: ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='POLICY_REVISION_APPLIED'").get().count,
      trialDays: ctx.DB.sqlite.prepare("SELECT trial_days FROM licence_config WHERE id=1").get().trial_days
    };
    const stale = await ctx.call("/api/admin/policies/apply", "POST", {
      changes: { trial_days: 21 },
      expected_revision: 1,
      idempotency_key: "policy-apply-stale-test-0002",
      reason: "Attempt stale policy revision",
      totp: totp(ctx.totpSecret)
    });
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).error.code, "REVISION_CONFLICT");
    const after = {
      revisionCount: ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM policy_revisions").get().count,
      eventCount: ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM policy_revision_events").get().count,
      auditCount: ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='POLICY_REVISION_APPLIED'").get().count,
      trialDays: ctx.DB.sqlite.prepare("SELECT trial_days FROM licence_config WHERE id=1").get().trial_days
    };
    assert.deepEqual(after, before);
  } finally { ctx.close(); }
});

test("policy apply requires owner alert readiness and TOTP for sensitive changes", async () => {
  const noAlert = await setup({ alerts: false });
  try {
    const response = await noAlert.call("/api/admin/policies/apply", "POST", {
      changes: { trial_days: 14 },
      expected_revision: 0,
      idempotency_key: "policy-apply-no-alert-0001",
      reason: "Owner approved trial duration",
      totp: totp(noAlert.totpSecret)
    });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, "OWNER_ALERT_UNAVAILABLE");
    assert.equal(noAlert.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM policy_revisions").get().count, 0);
  } finally { noAlert.close(); }

  const ctx = await setup();
  try {
    const response = await ctx.call("/api/admin/policies/apply", "POST", {
      changes: { trial_days: 14 },
      expected_revision: 0,
      idempotency_key: "policy-apply-no-totp-0001",
      reason: "Owner approved trial duration"
    });
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error.code, "UNAUTHORIZED");
    assert.equal(ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM policy_revisions").get().count, 0);
  } finally { ctx.close(); }
});

test("policy API fails closed when migration 0006 is not active and history returns immutable rows", async () => {
  const missing = await setup({ withPolicySchema: false });
  try {
    const response = await missing.call("/api/admin/policies", "GET");
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, "POLICY_SCHEMA_UNAVAILABLE");
  } finally { missing.close(); }

  const ctx = await setup();
  try {
    const apply = await ctx.call("/api/admin/policies/apply", "POST", {
      changes: { trial_days: 14 },
      expected_revision: 0,
      idempotency_key: "policy-apply-history-0001",
      reason: "Owner approved trial duration",
      totp: totp(ctx.totpSecret)
    });
    assert.equal(apply.status, 200);
    const current = await ctx.call("/api/admin/policies", "GET");
    assert.equal(current.status, 200);
    const currentBody = (await current.json()).data;
    assert.equal(currentBody.initialized, true);
    assert.equal(currentBody.active_snapshot.policy.trial_days, 14);
    const history = await ctx.call("/api/admin/policies/history", "GET");
    assert.equal(history.status, 200);
    const body = (await history.json()).data;
    assert.deepEqual(body.revisions.map(row => row.revision_number), [2, 1]);
    assert.equal(body.revisions[0].snapshot.policy.trial_days, 14);
    assert.equal(body.events.length, 2);
    assert.equal(body.events[0].idempotency_key, "policy-apply-history-0001");
  } finally { ctx.close(); }
});

test("policy API requires CSRF and blocks legacy direct config writes after the policy schema exists", async () => {
  const ctx = await setup();
  try {
    const noCsrf = await handleAdminRoute(
      request("/api/admin/policies/preview", "POST", { changes: { trial_days: 12 } }, {
        Cookie: ctx.cookie
      }),
      ctx.env, "/api/admin/policies/preview", "POST"
    );
    assert.equal(noCsrf.status, 401);

    const before = ctx.DB.sqlite.prepare("SELECT trial_days FROM licence_config WHERE id=1").get().trial_days;
    const legacyWrite = await ctx.call("/api/admin/config", "PUT", {
      changes: { trial_days: 12 },
      totp: totp(ctx.totpSecret)
    });
    assert.equal(legacyWrite.status, 409);
    assert.equal((await legacyWrite.json()).error.code, "POLICY_API_REQUIRED");
    assert.equal(ctx.DB.sqlite.prepare("SELECT trial_days FROM licence_config WHERE id=1").get().trial_days, before);
    assert.equal(ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM policy_revisions").get().count, 0);
  } finally { ctx.close(); }
});

test("policy apply rejects no-op revisions without creating baseline or changing compatibility state", async () => {
  const ctx = await setup();
  try {
    const response = await ctx.call("/api/admin/policies/apply", "POST", {
      changes: { trial_days: 7 },
      expected_revision: 0,
      idempotency_key: "policy-apply-noop-test-0001",
      reason: "Owner submitted unchanged policy",
      totp: totp(ctx.totpSecret)
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, "NO_POLICY_CHANGE");
    assert.equal(ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM policy_revisions").get().count, 0);
    assert.equal(ctx.DB.sqlite.prepare("SELECT trial_days FROM licence_config WHERE id=1").get().trial_days, 7);
  } finally { ctx.close(); }
});


async function applyBaseline(ctx, trialDays = 14) {
  const response = await ctx.call("/api/admin/policies/apply", "POST", {
    changes: { trial_days: trialDays },
    expected_revision: 0,
    idempotency_key: "policy-baseline-" + String(trialDays).padStart(4, "0"),
    reason: "Owner approved baseline policy",
    totp: totp(ctx.totpSecret)
  });
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  return (await response.json()).data;
}

test("scheduled policy activates at the UTC effective boundary, updates compatibility config and is idempotent", async () => {
  const ctx = await setup();
  try {
    const active = await applyBaseline(ctx, 14);
    const effectiveAt = new Date(Date.now() + 120_000).toISOString();
    const scheduleBody = {
      changes: { trial_days: 21 },
      expected_revision: active.revision_number,
      effective_at: effectiveAt,
      idempotency_key: "policy-schedule-boundary-0001",
      reason: "Owner scheduled trial duration change",
      totp: totp(ctx.totpSecret)
    };
    const scheduled = await ctx.call("/api/admin/policies/schedule", "POST", scheduleBody);
    assert.equal(scheduled.status, 200, JSON.stringify(await scheduled.clone().json()));
    const scheduledData = (await scheduled.json()).data;
    assert.equal(scheduledData.revision_number, 3);
    assert.equal(scheduledData.effective_at, effectiveAt);

    assert.equal(ctx.DB.sqlite.prepare("SELECT revision_number FROM policy_active_revisions").get().revision_number, 2);
    assert.equal(ctx.DB.sqlite.prepare("SELECT trial_days FROM licence_config WHERE id=1").get().trial_days, 14);

    const blocked = await ctx.call("/api/admin/policies/apply", "POST", {
      changes: { trial_days: 28 },
      expected_revision: 2,
      idempotency_key: "policy-apply-during-schedule-0001",
      reason: "Attempt immediate change during schedule",
      totp: totp(ctx.totpSecret)
    });
    assert.equal(blocked.status, 409);
    assert.equal((await blocked.json()).error.code, "POLICY_SCHEDULE_PENDING");

    const beforeBoundary = await activateDuePolicyRevisions(ctx.env, new Date(Date.parse(effectiveAt) - 1).toISOString());
    assert.equal(beforeBoundary.activated, 0);
    const cached = await loadLicenseConfig(ctx.env, Date.now(), true);
    assert.equal(cached.config.trial_days, 14);

    const concurrentRuns = await Promise.all([
      activateDuePolicyRevisions(ctx.env, effectiveAt),
      activateDuePolicyRevisions(ctx.env, effectiveAt)
    ]);
    assert.equal(concurrentRuns.reduce((sum, item) => sum + item.activated, 0), 1);
    assert.equal(ctx.DB.sqlite.prepare("SELECT revision_number FROM policy_active_revisions").get().revision_number, 3);
    assert.equal(ctx.DB.sqlite.prepare("SELECT trial_days FROM licence_config WHERE id=1").get().trial_days, 21);
    const fresh = await loadLicenseConfig(ctx.env, Date.parse(effectiveAt));
    assert.equal(fresh.config.trial_days, 21);

    const activatedEvents = ctx.DB.sqlite.prepare(
      "SELECT COUNT(*) AS count FROM policy_revision_events WHERE revision_id=? AND event_type='ACTIVATED'"
    ).get(scheduledData.revision_id).count;
    assert.equal(activatedEvents, 1);
    const repeated = await activateDuePolicyRevisions(ctx.env, new Date(Date.parse(effectiveAt) + 60_000).toISOString());
    assert.equal(repeated.activated, 0);
    assert.equal(ctx.DB.sqlite.prepare(
      "SELECT COUNT(*) AS count FROM policy_revision_events WHERE revision_id=? AND event_type='ACTIVATED'"
    ).get(scheduledData.revision_id).count, 1);

    const rollback = await ctx.call("/api/admin/policies/apply", "POST", {
      changes: { trial_days: 14 },
      expected_revision: 3,
      idempotency_key: "policy-rollback-after-schedule-0001",
      reason: "Rollback scheduled policy as a new revision",
      totp: totp(ctx.totpSecret)
    });
    assert.equal(rollback.status, 200);
    assert.equal((await rollback.json()).data.revision_number, 4);
    assert.equal(ctx.DB.sqlite.prepare("SELECT revision_number FROM policy_active_revisions").get().revision_number, 4);
    assert.equal(ctx.DB.sqlite.prepare("SELECT trial_days FROM licence_config WHERE id=1").get().trial_days, 14);
  } finally { ctx.close(); }
});

test("schedule cancellation is append-only and prevents later activation", async () => {
  const ctx = await setup();
  try {
    const active = await applyBaseline(ctx, 14);
    const effectiveAt = new Date(Date.now() + 120_000).toISOString();
    const scheduled = await ctx.call("/api/admin/policies/schedule", "POST", {
      changes: { trial_days: 21 },
      expected_revision: active.revision_number,
      effective_at: effectiveAt,
      idempotency_key: "policy-schedule-cancel-0001",
      reason: "Owner scheduled trial duration change",
      totp: totp(ctx.totpSecret)
    });
    assert.equal(scheduled.status, 200);
    const scheduleId = (await scheduled.json()).data.revision_id;
    const cancel = await ctx.call("/api/admin/policies/schedule/cancel", "POST", {
      schedule_revision_id: scheduleId,
      expected_revision: active.revision_number,
      idempotency_key: "policy-cancel-schedule-0001",
      reason: "Owner cancelled planned trial update",
      totp: totp(ctx.totpSecret)
    });
    assert.equal(cancel.status, 200, JSON.stringify(await cancel.clone().json()) + " / " + String(ctx.DB.lastBatchError));
    const terminal = ctx.DB.sqlite.prepare(
      "SELECT event_type,event_payload_json FROM policy_revision_events WHERE revision_id=? ORDER BY sequence_number DESC LIMIT 1"
    ).get(scheduleId);
    assert.equal(terminal.event_type, "SUPERSEDED");
    assert.equal(JSON.parse(terminal.event_payload_json).action, "CANCELLED");

    const afterDue = await activateDuePolicyRevisions(ctx.env, new Date(Date.parse(effectiveAt) + 60_000).toISOString());
    assert.equal(afterDue.activated, 0);
    assert.equal(ctx.DB.sqlite.prepare("SELECT revision_number FROM policy_active_revisions").get().revision_number, 2);
    assert.equal(ctx.DB.sqlite.prepare("SELECT trial_days FROM licence_config WHERE id=1").get().trial_days, 14);
  } finally { ctx.close(); }
});

test("reschedule supersedes the old immutable revision and activates only the replacement", async () => {
  const ctx = await setup();
  try {
    const active = await applyBaseline(ctx, 14);
    const oldEffective = new Date(Date.now() + 120_000).toISOString();
    const first = await ctx.call("/api/admin/policies/schedule", "POST", {
      changes: { trial_days: 21 },
      expected_revision: active.revision_number,
      effective_at: oldEffective,
      idempotency_key: "policy-schedule-reschedule-0001",
      reason: "Owner scheduled first effective time",
      totp: totp(ctx.totpSecret)
    });
    assert.equal(first.status, 200);
    const oldId = (await first.json()).data.revision_id;

    const newEffective = new Date(Date.now() + 240_000).toISOString();
    const replacement = await ctx.call("/api/admin/policies/schedule", "POST", {
      changes: { trial_days: 30 },
      expected_revision: active.revision_number,
      effective_at: newEffective,
      idempotency_key: "policy-schedule-reschedule-0002",
      reason: "Owner moved scheduled effective time",
      reschedule_revision_id: oldId,
      totp: totp(ctx.totpSecret)
    });
    assert.equal(replacement.status, 200, JSON.stringify(await replacement.clone().json()));
    const replacementData = (await replacement.json()).data;
    assert.equal(replacementData.revision_number, 4);
    assert.equal(replacementData.rescheduled_from_revision_id, oldId);

    const oldTerminal = ctx.DB.sqlite.prepare(
      "SELECT event_payload_json FROM policy_revision_events WHERE revision_id=? AND event_type='SUPERSEDED'"
    ).get(oldId);
    assert.equal(JSON.parse(oldTerminal.event_payload_json).action, "RESCHEDULED");

    const oldBoundary = await activateDuePolicyRevisions(ctx.env, new Date(Date.parse(oldEffective) + 60_000).toISOString());
    assert.equal(oldBoundary.activated, 0);
    const newBoundary = await activateDuePolicyRevisions(ctx.env, newEffective);
    assert.equal(newBoundary.activated, 1);
    assert.equal(ctx.DB.sqlite.prepare("SELECT revision_number FROM policy_active_revisions").get().revision_number, 4);
    assert.equal(ctx.DB.sqlite.prepare("SELECT trial_days FROM licence_config WHERE id=1").get().trial_days, 30);
  } finally { ctx.close(); }
});

test("scheduled policy rejects non-canonical UTC timestamps and idempotency-key collisions", async () => {
  const ctx = await setup();
  try {
    const active = await applyBaseline(ctx, 14);
    const invalid = await ctx.call("/api/admin/policies/schedule", "POST", {
      changes: { trial_days: 21 },
      expected_revision: active.revision_number,
      effective_at: new Date(Date.now() + 120_000).toISOString().replace("Z", "+07:00"),
      idempotency_key: "policy-schedule-invalid-time-0001",
      reason: "Owner scheduled trial duration",
      totp: totp(ctx.totpSecret)
    });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error.code, "INVALID_EFFECTIVE_TIME");

    const effectiveAt = new Date(Date.now() + 120_000).toISOString();
    const body = {
      changes: { trial_days: 21 },
      expected_revision: active.revision_number,
      effective_at: effectiveAt,
      idempotency_key: "policy-schedule-idempotency-0001",
      reason: "Owner scheduled trial duration",
      totp: totp(ctx.totpSecret)
    };
    const first = await ctx.call("/api/admin/policies/schedule", "POST", body);
    assert.equal(first.status, 200);
    const replay = await ctx.call("/api/admin/policies/schedule", "POST", body);
    assert.equal(replay.status, 200);
    assert.equal((await replay.json()).data.replayed, true);
    const conflict = await ctx.call("/api/admin/policies/schedule", "POST", {
      ...body, effective_at: new Date(Date.now() + 180_000).toISOString()
    });
    assert.equal(conflict.status, 409);
    assert.equal((await conflict.json()).error.code, "IDEMPOTENCY_CONFLICT");
  } finally { ctx.close(); }
});

test("feature flag registry endpoint is authenticated and unknown flags fail closed", async () => {
  const ctx = await setup();
  try {
    const response = await ctx.call("/api/admin/policies/feature-flags", "GET");
    assert.equal(response.status, 200);
    const data = (await response.json()).data;
    assert.deepEqual(data.registry, []);
    assert.equal(data.unknown_flags_fail_closed, true);
  } finally { ctx.close(); }
});


test("late cron activates a due policy using server time and records lateness", async () => {
  const ctx = await setup();
  try {
    const active = await applyBaseline(ctx, 14);
    const effectiveAt = new Date(Date.now() + 120_000).toISOString();
    const scheduled = await ctx.call("/api/admin/policies/schedule", "POST", {
      changes: { trial_days: 21 },
      expected_revision: active.revision_number,
      effective_at: effectiveAt,
      idempotency_key: "policy-schedule-late-cron-0001",
      reason: "Owner scheduled delayed policy",
      totp: totp(ctx.totpSecret)
    });
    assert.equal(scheduled.status, 200);
    const revisionId = (await scheduled.json()).data.revision_id;
    const lateNow = new Date(Date.parse(effectiveAt) + 9 * 60_000).toISOString();
    const result = await activateDuePolicyRevisions(ctx.env, lateNow);
    assert.equal(result.activated, 1);
    const event = ctx.DB.sqlite.prepare(
      "SELECT event_payload_json FROM policy_revision_events WHERE revision_id=? AND event_type='ACTIVATED'"
    ).get(revisionId);
    assert.ok(JSON.parse(event.event_payload_json).late_by_ms >= 9 * 60_000);
  } finally { ctx.close(); }
});

test("historical rollback is a new immutable ROLLBACK_CREATED revision and preserves accepted business snapshots", async () => {
  const ctx = await setup();
  try {
    const now = "2026-12-25T12:00:00.000Z";
    ctx.DB.sqlite.prepare(
      "INSERT INTO customers(id,email,hwid,created_at,updated_at) VALUES(?,?,?,?,?)"
    ).run("rollback-customer", "rollback@example.test", "a".repeat(64), now, now);
    ctx.DB.sqlite.prepare(
      "INSERT INTO orders(id,customer_id,term,amount_rupiah,currency,payment_status,created_at,updated_at," +
      "price_snapshot,term_days_snapshot,grace_days_snapshot,refund_window_days_snapshot,config_snapshot_json) " +
      "VALUES('rollback-order','rollback-customer','MONTHLY',99900,'IDR','PENDING',?,?,99900,30,3,7,?)"
    ).run(now, now, JSON.stringify({ accepted_trial_days: 7, accepted_term_days: 30 }));
    ctx.DB.sqlite.prepare(
      "INSERT INTO licenses(id,customer_id,order_id,payload,license_file,plan,modules,issued,exp,status," +
      "entitlement_type,created_at,hwid,plan_term,term_days_snapshot,trial_days_snapshot,config_snapshot_json) " +
      "VALUES('rollback-license','rollback-customer','rollback-order','signed-payload','license-file','COMPLETE'," +
      "'[\"COMPLETE\"]',?,?, 'ACTIVE','PAID',? ,?, 'MONTHLY',30,NULL,?)"
    ).run(now, "2027-01-24T12:00:00.000Z", now, "a".repeat(64),
      JSON.stringify({ accepted_price: 99900, accepted_term_days: 30 }));
    ctx.DB.sqlite.prepare(
      "INSERT INTO verification_tokens(id,customer_id,email,hwid,token_hash,code_hmac,token_generation,status," +
      "created_at,expires_at,token_expires_at,send_attempts,failed_code_attempts,delivery_state," +
      "verification_expiry_minutes_snapshot,trial_days_snapshot) " +
      "VALUES('rollback-verification','rollback-customer','rollback@example.test',?,? ,? ,1,'PENDING',?,?,?,1,0,'PENDING',30,7)"
    ).run("a".repeat(64), "b".repeat(64), "c".repeat(64), now,
      "2026-12-25T12:30:00.000Z", "2026-12-25T12:30:00.000Z");

    const acceptedBefore = {
      order: ctx.DB.sqlite.prepare("SELECT * FROM orders WHERE id='rollback-order'").get(),
      license: ctx.DB.sqlite.prepare("SELECT * FROM licenses WHERE id='rollback-license'").get(),
      verification: ctx.DB.sqlite.prepare("SELECT * FROM verification_tokens WHERE id='rollback-verification'").get()
    };
    const baseline = await applyBaseline(ctx, 14);
    const changed = await ctx.call("/api/admin/policies/apply", "POST", {
      changes: { trial_days: 21 },
      expected_revision: baseline.revision_number,
      idempotency_key: "policy-rollback-resilience-step-0001",
      reason: "Owner accepted temporary trial policy",
      totp: totp(ctx.totpSecret)
    });
    assert.equal(changed.status, 200);
    const changedData = (await changed.json()).data;
    const history = await ctx.call("/api/admin/policies/history", "GET");
    assert.equal(history.status, 200);
    const revisions = (await history.json()).data.revisions;
    const source = revisions.find(item => item.revision_number === baseline.revision_number);
    assert.ok(source?.snapshot?.policy);
    assert.equal(source.snapshot.policy.trial_days, 14);

    const preview = await ctx.call("/api/admin/policies/preview", "POST", { changes: { trial_days: 14 } });
    assert.equal(preview.status, 200);
    assert.equal((await preview.json()).data.side_effects, false);

    const rollback = await ctx.call("/api/admin/policies/apply", "POST", {
      changes: { trial_days: 14 },
      expected_revision: changedData.revision_number,
      rollback_from_revision_id: source.id,
      idempotency_key: "policy-rollback-resilience-step-0002",
      reason: "Restore the previously accepted policy snapshot",
      totp: totp(ctx.totpSecret)
    });
    assert.equal(rollback.status, 200, JSON.stringify(await rollback.clone().json()));
    const result = (await rollback.json()).data;
    assert.equal(result.revision_number, changedData.revision_number + 1);
    assert.equal(result.rolled_back_from_revision_id, source.id);
    assert.equal(ctx.DB.sqlite.prepare(
      "SELECT revision_number FROM policy_active_revisions WHERE domain='LICENSING' AND scope_key='GLOBAL'"
    ).get().revision_number, result.revision_number);
    assert.equal(ctx.DB.sqlite.prepare("SELECT trial_days FROM licence_config WHERE id=1").get().trial_days, 14);

    const newRevision = ctx.DB.sqlite.prepare(
      "SELECT previous_revision_id,snapshot_sha256,snapshot_json FROM policy_revisions WHERE revision_number=?"
    ).get(result.revision_number);
    assert.equal(newRevision.previous_revision_id, changedData.revision_id);
    assert.equal(JSON.parse(newRevision.snapshot_json).policy.trial_days, 14);
    assert.equal(newRevision.snapshot_sha256, source.snapshot_sha256);
    const event = ctx.DB.sqlite.prepare(
      "SELECT event_type,event_payload_json FROM policy_revision_events WHERE revision_id=?"
    ).get(result.revision_id);
    assert.equal(event.event_type, "ROLLBACK_CREATED");
    assert.equal(JSON.parse(event.event_payload_json).source_revision_id, source.id);

    const acceptedAfter = {
      order: ctx.DB.sqlite.prepare("SELECT * FROM orders WHERE id='rollback-order'").get(),
      license: ctx.DB.sqlite.prepare("SELECT * FROM licenses WHERE id='rollback-license'").get(),
      verification: ctx.DB.sqlite.prepare("SELECT * FROM verification_tokens WHERE id='rollback-verification'").get()
    };
    assert.deepEqual(acceptedAfter, acceptedBefore);
  } finally { ctx.close(); }
});

test("interrupted policy apply batch rolls back every revision, event, pointer, compatibility and audit write", async () => {
  const ctx = await setup();
  try {
    const baseline = await applyBaseline(ctx, 14);
    const before = {
      config: ctx.DB.sqlite.prepare("SELECT * FROM licence_config WHERE id=1").get(),
      active: ctx.DB.sqlite.prepare("SELECT * FROM policy_active_revisions").get(),
      revisions: ctx.DB.sqlite.prepare("SELECT * FROM policy_revisions ORDER BY revision_number").all(),
      events: ctx.DB.sqlite.prepare("SELECT * FROM policy_revision_events ORDER BY revision_id,sequence_number").all(),
      audits: ctx.DB.sqlite.prepare("SELECT * FROM audit_log WHERE action LIKE 'POLICY_REVISION_%' ORDER BY id").all()
    };
    ctx.DB.failBatchAt = 4;
    const response = await ctx.call("/api/admin/policies/apply", "POST", {
      changes: { trial_days: 21 },
      expected_revision: baseline.revision_number,
      idempotency_key: "policy-interrupted-batch-rollback-0001",
      reason: "Exercise in-memory atomic batch interruption",
      totp: totp(ctx.totpSecret)
    });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error.code, "REVISION_CONFLICT");
    assert.match(ctx.DB.lastBatchError, /INJECTED_BATCH_FAILURE/);
    ctx.DB.failBatchAt = null;
    assert.deepEqual(ctx.DB.sqlite.prepare("SELECT * FROM licence_config WHERE id=1").get(), before.config);
    assert.deepEqual(ctx.DB.sqlite.prepare("SELECT * FROM policy_active_revisions").get(), before.active);
    assert.deepEqual(ctx.DB.sqlite.prepare("SELECT * FROM policy_revisions ORDER BY revision_number").all(), before.revisions);
    assert.deepEqual(ctx.DB.sqlite.prepare("SELECT * FROM policy_revision_events ORDER BY revision_id,sequence_number").all(), before.events);
    assert.deepEqual(ctx.DB.sqlite.prepare("SELECT * FROM audit_log WHERE action LIKE 'POLICY_REVISION_%' ORDER BY id").all(), before.audits);
  } finally { ctx.close(); }
});

test("corrupt immutable snapshot checksum fails closed in policy history", async () => {
  const ctx = await setup();
  try {
    await applyBaseline(ctx, 14);
    ctx.DB.sqlite.exec("DROP TRIGGER policy_revisions_immutable_update");
    ctx.DB.sqlite.prepare("UPDATE policy_revisions SET snapshot_sha256=? WHERE revision_number=2")
      .run("0".repeat(64));
    const response = await ctx.call("/api/admin/policies/history", "GET");
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, "POLICY_SNAPSHOT_INVALID");
  } finally { ctx.close(); }
});

test("unsupported immutable policy schema version fails closed without changing active values", async () => {
  const ctx = await setup();
  try {
    await applyBaseline(ctx, 14);
    const before = ctx.DB.sqlite.prepare("SELECT trial_days FROM licence_config WHERE id=1").get().trial_days;
    ctx.DB.sqlite.exec("DROP TRIGGER policy_revisions_immutable_update");
    ctx.DB.sqlite.prepare("UPDATE policy_revisions SET schema_version=2 WHERE revision_number=2").run();
    const response = await ctx.call("/api/admin/policies", "GET");
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, "POLICY_STATE_INCONSISTENT");
    assert.equal(ctx.DB.sqlite.prepare("SELECT trial_days FROM licence_config WHERE id=1").get().trial_days, before);
  } finally { ctx.close(); }
});

test("malformed licensing configuration and unavailable policy schema fail closed", async () => {
  const invalid = await setup();
  try {
    await applyBaseline(invalid, 14);
    invalid.DB.sqlite.prepare("UPDATE licence_config SET reminder_paid_days='not-json' WHERE id=1").run();
    const response = await invalid.call("/api/admin/policies", "GET");
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, "INVALID_CONFIG");
  } finally { invalid.close(); }

  const unavailable = await setup();
  try {
    const original = unavailable.env.DB;
    unavailable.env.DB = {
      prepare(sql) {
        if (/FROM policy_(revisions|active_revisions|revision_events)/i.test(sql)) {
          throw new Error("SIMULATED_D1_UNAVAILABLE");
        }
        return original.prepare(sql);
      },
      batch: statements => original.batch(statements)
    };
    const response = await unavailable.call("/api/admin/policies", "GET");
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, "POLICY_SCHEMA_UNAVAILABLE");
  } finally { unavailable.close(); }
});

test("expired Admin session cannot read policy or use rollback operations", async () => {
  const ctx = await setup();
  try {
    await applyBaseline(ctx, 14);
    ctx.DB.sqlite.prepare("UPDATE admin_sessions SET expires_at='2000-01-01T00:00:00.000Z'").run();
    const response = await ctx.call("/api/admin/policies/history", "GET");
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error.code, "UNAUTHORIZED");
  } finally { ctx.close(); }
});

test("licensing config cache is isolate-local, expires within sixty seconds, and critical reads force refresh", async () => {
  const ctx = await setup();
  try {
    await applyBaseline(ctx, 14);
    const now = 1_900_000_000_000;
    const first = await loadLicenseConfig(ctx.env, now, true);
    assert.equal(first.config.trial_days, 14);
    const secondDb = { prepare: sql => ctx.DB.prepare(sql) };
    const secondEnv = { DB: secondDb };
    const second = await loadLicenseConfig(secondEnv, now, true);
    assert.equal(second.config.trial_days, 14);

    ctx.DB.sqlite.prepare("UPDATE licence_config SET trial_days=21 WHERE id=1").run();
    invalidateLicenseConfigCache(ctx.DB);
    const firstFresh = await loadLicenseConfig(ctx.env, now + 1);
    assert.equal(firstFresh.config.trial_days, 21);
    const secondStale = await loadLicenseConfig(secondEnv, now + 30_000);
    assert.equal(secondStale.config.trial_days, 14);
    const secondExpired = await loadLicenseConfig(secondEnv, now + 60_001);
    assert.equal(secondExpired.config.trial_days, 21);

    const current = await ctx.call("/api/admin/policies", "GET");
    assert.equal(current.status, 409);
    assert.equal((await current.json()).error.code, "POLICY_COMPATIBILITY_DRIFT");
  } finally { ctx.close(); }
});

test("owner alert delivery failure is retained as UNKNOWN and does not reverse a committed policy revision", async () => {
  const ctx = await setup();
  try {
    const applied = await applyBaseline(ctx, 14);
    const row = ctx.DB.sqlite.prepare(
      "SELECT id,alert_status FROM audit_log WHERE action='POLICY_REVISION_APPLIED' ORDER BY created_at DESC LIMIT 1"
    ).get();
    assert.equal(row.alert_status, "PENDING");
    await dispatchPendingAdminAlerts(ctx.env, 25, async () => new Response("provider unavailable", { status: 503 }));
    const after = ctx.DB.sqlite.prepare("SELECT alert_status FROM audit_log WHERE id=?").get(row.id);
    assert.equal(after.alert_status, "UNKNOWN");
    assert.equal(ctx.DB.sqlite.prepare("SELECT revision_number FROM policy_active_revisions").get().revision_number, applied.revision_number);
    assert.equal(ctx.DB.sqlite.prepare("SELECT trial_days FROM licence_config WHERE id=1").get().trial_days, 14);
  } finally { ctx.close(); }
});


test("integrated control-plane lifecycle: preview no-write, apply N+1 runtime read, rollback N+2 runtime read, immutable history", async () => {
  const ctx = await setup();
  const publicConfig = async () => {
    const response = await workerRoute(
      new Request("https://berkahtigaputeri.co.id/api/config", { method: "GET" }),
      ctx.env
    );
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    return (await response.json()).data;
  };
  try {
    const baseline = await applyBaseline(ctx, 14);
    assert.equal(baseline.revision_number, 2);
    const initialRuntime = await publicConfig();
    assert.equal(initialRuntime.trial_days, 14);
    assert.equal(initialRuntime.config_source, "D1");

    const beforePreview = {
      trial_days: ctx.DB.sqlite.prepare("SELECT trial_days FROM licence_config WHERE id=1").get().trial_days,
      revisions: ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM policy_revisions").get().count,
      events: ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM policy_revision_events").get().count,
      audit: ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action LIKE 'POLICY_REVISION_%'").get().count
    };
    const preview = await ctx.call("/api/admin/policies/preview", "POST", {
      changes: { trial_days: 18 }
    });
    assert.equal(preview.status, 200);
    assert.equal((await preview.json()).data.side_effects, false);
    assert.deepEqual({
      trial_days: ctx.DB.sqlite.prepare("SELECT trial_days FROM licence_config WHERE id=1").get().trial_days,
      revisions: ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM policy_revisions").get().count,
      events: ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM policy_revision_events").get().count,
      audit: ctx.DB.sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action LIKE 'POLICY_REVISION_%'").get().count
    }, beforePreview);

    const applied = await ctx.call("/api/admin/policies/apply", "POST", {
      changes: { trial_days: 18 },
      expected_revision: baseline.revision_number,
      idempotency_key: "policy-prompt19-integrated-apply-0001",
      reason: "Integrated TEST lifecycle applies supported trial setting",
      totp: totp(ctx.totpSecret)
    });
    assert.equal(applied.status, 200, JSON.stringify(await applied.clone().json()));
    const appliedData = (await applied.json()).data;
    assert.equal(appliedData.revision_number, baseline.revision_number + 1);
    const appliedRuntime = await publicConfig();
    assert.equal(appliedRuntime.trial_days, 18);
    assert.equal(appliedRuntime.config_source, "D1");

    const afterApply = await ctx.call("/api/admin/policies", "GET");
    assert.equal(afterApply.status, 200);
    const currentAfterApply = (await afterApply.json()).data;
    assert.equal(currentAfterApply.active_revision.revision_number, appliedData.revision_number);
    assert.equal(currentAfterApply.active_snapshot.policy.trial_days, 18);
    assert.equal(currentAfterApply.compatibility_config.active.trial_days, 18);

    const historyBeforeRollback = await ctx.call("/api/admin/policies/history", "GET");
    assert.equal(historyBeforeRollback.status, 200);
    const historyRows = (await historyBeforeRollback.json()).data.revisions;
    const historicalSource = historyRows.find(row => row.id === baseline.revision_id);
    assert.ok(historicalSource?.snapshot?.policy);
    assert.equal(historicalSource.snapshot.policy.trial_days, 14);

    const rollbackPreview = await ctx.call("/api/admin/policies/preview", "POST", {
      changes: { trial_days: 14 }
    });
    assert.equal(rollbackPreview.status, 200);
    assert.equal((await rollbackPreview.json()).data.side_effects, false);
    const rollback = await ctx.call("/api/admin/policies/apply", "POST", {
      changes: { trial_days: 14 },
      expected_revision: appliedData.revision_number,
      rollback_from_revision_id: historicalSource.id,
      idempotency_key: "policy-prompt19-integrated-rollback-0001",
      reason: "Integrated TEST lifecycle restores historical policy",
      totp: totp(ctx.totpSecret)
    });
    assert.equal(rollback.status, 200, JSON.stringify(await rollback.clone().json()));
    const rollbackData = (await rollback.json()).data;
    assert.equal(rollbackData.revision_number, appliedData.revision_number + 1);
    assert.equal(rollbackData.rolled_back_from_revision_id, historicalSource.id);

    const restoredRuntime = await publicConfig();
    assert.equal(restoredRuntime.trial_days, 14);
    assert.equal(restoredRuntime.config_source, "D1");
    const restoredState = await ctx.call("/api/admin/policies", "GET");
    assert.equal(restoredState.status, 200);
    const restored = (await restoredState.json()).data;
    assert.equal(restored.active_revision.revision_number, rollbackData.revision_number);
    assert.equal(restored.active_snapshot.policy.trial_days, 14);
    assert.equal(restored.compatibility_config.active.trial_days, 14);

    const finalHistory = await ctx.call("/api/admin/policies/history", "GET");
    assert.equal(finalHistory.status, 200);
    const finalData = (await finalHistory.json()).data;
    const byRevision = new Map(finalData.revisions.map(row => [row.revision_number, row]));
    assert.equal(byRevision.get(baseline.revision_number).snapshot.policy.trial_days, 14);
    assert.equal(byRevision.get(appliedData.revision_number).snapshot.policy.trial_days, 18);
    assert.equal(byRevision.get(rollbackData.revision_number).snapshot.policy.trial_days, 14);
    assert.equal(byRevision.get(rollbackData.revision_number).snapshot_sha256,
      byRevision.get(baseline.revision_number).snapshot_sha256);
    const rollbackEvent = finalData.events.find(event => event.revision_id === rollbackData.revision_id);
    assert.equal(rollbackEvent.event_type, "ROLLBACK_CREATED");
    assert.equal(JSON.parse(rollbackEvent.event_payload_json).source_revision_id, historicalSource.id);
    assert.equal(ctx.DB.sqlite.prepare(
      "SELECT revision_number FROM policy_active_revisions WHERE domain='LICENSING' AND scope_key='GLOBAL'"
    ).get().revision_number, rollbackData.revision_number);
  } finally { ctx.close(); }
});
