import test from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { handleAdminRoute } from "../src/admin.ts";

const migrations = [
  "0001_initial.sql",
  "0002_email_outbox_delivery_metadata.sql",
  "0003_midtrans_checkout.sql",
  "0004_child3_config_admin.sql",
  "0005_child04_payload_hash_refund_timestamp.sql"
];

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
  constructor() {
    this.sqlite = new DatabaseSync(":memory:");
    this.sqlite.exec("PRAGMA foreign_keys=ON");
    for (const migration of migrations) {
      this.sqlite.exec(readFileSync(new URL("../migrations/" + migration, import.meta.url), "utf8"));
    }
  }
  prepare(sql) { return new Statement(this, sql); }
  async batch(statements) {
    this.sqlite.exec("BEGIN IMMEDIATE");
    try {
      const output = statements.map(statement => {
        const result = this.sqlite.prepare(statement.sql).run(...statement.values);
        return { meta: { changes: Number(result.changes) } };
      });
      this.sqlite.exec("COMMIT");
      return output;
    } catch (error) {
      this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }
  close() { this.sqlite.close(); }
}

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32Decode(value) {
  let buffer = 0, bits = 0;
  const output = [];
  for (const character of value) {
    buffer = (buffer << 5) | alphabet.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      output.push((buffer >> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}
function totp(secret, now = Date.now()) {
  const counter = BigInt(Math.floor(now / 30_000));
  const message = Buffer.alloc(8);
  let value = counter;
  for (let index = 7; index >= 0; index--) {
    message[index] = Number(value & 255n);
    value >>= 8n;
  }
  const mac = createHmac("sha1", base32Decode(secret)).update(message).digest();
  const offset = mac[mac.length - 1] & 15;
  const binary = ((mac[offset] & 127) << 24) | ((mac[offset + 1] & 255) << 16) |
    ((mac[offset + 2] & 255) << 8) | (mac[offset + 3] & 255);
  return String(binary % 1_000_000).padStart(6, "0");
}
const secrets = {
  ADMIN_ENROLLMENT_SETUP_TOKEN: "one-time-owner-setup-token",
  ADMIN_TOTP_ENCRYPTION_KEY: Buffer.alloc(32, 31).toString("base64"),
  ADMIN_RECOVERY_PEPPER: Buffer.alloc(32, 32).toString("base64"),
  OWNER_ALERT_EMAIL: "owner@example.test",
  RESEND_API_KEY: "test-only-resend-key",
  RESEND_FROM_ADDRESS: "BERKAH POS <noreply@example.test>",
  EMAIL_OUTBOX_ENCRYPTION_KEY: Buffer.alloc(32, 33).toString("base64")
};
const request = (path, method = "GET", body, extra = {}) => new Request(
  "https://berkahtigaputeri.co.id" + path,
  {
    method,
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...extra
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  }
);

async function createOwner(DB) {
  const env = { DB, ...secrets };
  const start = await handleAdminRoute(
    request("/api/admin/enroll/start", "POST", { setup_token: secrets.ADMIN_ENROLLMENT_SETUP_TOKEN }),
    env, "/api/admin/enroll/start", "POST"
  );
  assert.equal(start.status, 200);
  const started = await start.json();
  const secret = new URL(started.data.otpauth_uri).searchParams.get("secret");
  const confirm = await handleAdminRoute(
    request("/api/admin/enroll/confirm", "POST", {
      setup_token: secrets.ADMIN_ENROLLMENT_SETUP_TOKEN,
      enrollment_id: started.data.enrollment_id,
      password: "Owner!SecurePassword123456",
      totp: totp(secret)
    }),
    env, "/api/admin/enroll/confirm", "POST"
  );
  assert.equal(confirm.status, 200);
  return { env, secret, password: "Owner!SecurePassword123456" };
}

function applyStagedRecoverySchema(DB) {
  DB.sqlite.exec(readFileSync(new URL("../staged-migrations/0006_immutable_policy_revisions.sql", import.meta.url), "utf8"));
  DB.sqlite.exec(readFileSync(new URL("../staged-migrations/0007_admin_account_recovery.sql", import.meta.url), "utf8"));
}

async function loginOwner(env, secret, password) {
  const response = await handleAdminRoute(
    request("/api/admin/login", "POST", { password, totp: totp(secret) }),
    env, "/api/admin/login", "POST"
  );
  assert.equal(response.status, 200);
  return {
    cookie: response.headers.get("Set-Cookie").split(";")[0],
    response,
    data: (await response.clone().json()).data
  };
}

test("protected admin reads and writes deny requests without a valid session", async () => {
  const DB = new D1();
  try {
    const env = { DB, ...secrets };
    for (const [path, method, body] of [
      ["/api/admin/licenses", "GET"],
      ["/api/admin/audit", "GET"],
      ["/api/admin/monitoring", "GET"],
      ["/api/admin/config", "GET"],
      ["/api/admin/policies", "GET"],
      ["/api/admin/policies/history", "GET"],
      ["/api/admin/policies/validate", "POST", { changes: { trial_days: 14 } }],
      ["/api/admin/policies/preview", "POST", { changes: { trial_days: 14 } }],
      ["/api/admin/policies/apply", "POST", {
        changes: { trial_days: 14 }, expected_revision: 0,
        idempotency_key: "policy-auth-test-key-0001", reason: "Test unauthenticated policy write"
      }],
      ["/api/admin/logout", "POST", {}],
      ["/api/admin/resend", "POST", { license_id: "not-a-real-id" }],
      ["/api/admin/hwid-reset", "POST", { license_id: "x", new_hwid: "a".repeat(64), reason: "test reason", totp: "000000" }],
      ["/api/admin/clock-recovery", "POST", { email: "owner@example.test", hwid: "a".repeat(64), reason: "test reason", totp: "000000" }]
    ]) {
      const response = await handleAdminRoute(request(path, method, body), env, path, method);
      assert.equal(response.status, 401, method + " " + path);
      assert.equal((await response.json()).error.code, "UNAUTHORIZED");
    }
  } finally {
    DB.close();
  }
});

test("login issues an HttpOnly Secure SameSite cookie and a separate CSRF token", async () => {
  const DB = new D1();
  try {
    const { env, secret, password } = await createOwner(DB);
    const login = await loginOwner(env, secret, password);
    const cookieHeader = login.response.headers.get("Set-Cookie");
    assert.match(cookieHeader, /Path=\/api\/admin/);
    assert.match(cookieHeader, /HttpOnly/i);
    assert.match(cookieHeader, /Secure/i);
    assert.match(cookieHeader, /SameSite=Lax/i);
    assert.deepEqual(Object.keys(login.data).sort(), ["csrf_token", "expires_at"]);
    assert.match(login.data.csrf_token, /^[A-Za-z0-9_-]{43}$/);

    const rejectedLogout = await handleAdminRoute(
      request("/api/admin/logout", "POST", {}, { Cookie: login.cookie }),
      env, "/api/admin/logout", "POST"
    );
    assert.equal(rejectedLogout.status, 401);

    const logout = await handleAdminRoute(
      request("/api/admin/logout", "POST", {}, { Cookie: login.cookie, "X-CSRF-Token": login.data.csrf_token }),
      env, "/api/admin/logout", "POST"
    );
    assert.equal(logout.status, 200);
    assert.match(logout.headers.get("Set-Cookie"), /Max-Age=0/);
    const afterLogout = await handleAdminRoute(
      request("/api/admin/monitoring", "GET", undefined, { Cookie: login.cookie }),
      env, "/api/admin/monitoring", "GET"
    );
    assert.equal(afterLogout.status, 401);
  } finally {
    DB.close();
  }
});

test("owner saves monthly and annual pricing with one protected D1 update and audit", async () => {
  const DB = new D1();
  try {
    const { env, secret, password } = await createOwner(DB);
    const login = await loginOwner(env, secret, password);
    const session = { Cookie: login.cookie, "X-CSRF-Token": login.data.csrf_token };
    const response = await handleAdminRoute(
      request("/api/admin/config", "PUT", {
        changes: { price_monthly: 125_000, price_annual: 1_250_000 },
        totp: totp(secret)
      }, session),
      env, "/api/admin/config", "PUT"
    );

    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.ok, true);
    assert.equal(payload.data.config.active.price_monthly, 125_000);
    assert.equal(payload.data.config.active.price_annual, 1_250_000);
    assert.equal(payload.data.alert_status, "PENDING");

    const stored = DB.sqlite.prepare(
      "SELECT price_monthly,price_annual FROM licence_config WHERE id=1"
    ).get();
    assert.equal(stored.price_monthly, 125_000);
    assert.equal(stored.price_annual, 1_250_000);

    const audit = DB.sqlite.prepare(
      "SELECT action,old_value_json,new_value_json,alert_status FROM audit_log WHERE action='CONFIG_CHANGED' ORDER BY created_at DESC LIMIT 1"
    ).get();
    assert.equal(audit.action, "CONFIG_CHANGED");
    assert.equal(audit.alert_status, "PENDING");
    assert.deepEqual(JSON.parse(audit.old_value_json), {
      price_monthly: 99_900,
      price_annual: 999_000
    });
    assert.deepEqual(JSON.parse(audit.new_value_json), {
      price_monthly: 125_000,
      price_annual: 1_250_000
    });
  } finally {
    DB.close();
  }
});

test("sensitive HWID reset, clock recovery, and configuration reject invalid TOTP", async () => {
  const DB = new D1();
  try {
    const { env, secret, password } = await createOwner(DB);
    const login = await loginOwner(env, secret, password);
    const session = { Cookie: login.cookie, "X-CSRF-Token": login.data.csrf_token };
    const hwid = "a".repeat(64);

    const reset = await handleAdminRoute(
      request("/api/admin/hwid-reset", "POST", {
        license_id: "license-not-found", new_hwid: "b".repeat(64), reason: "Owner approved device change", totp: "000000"
      }, session),
      env, "/api/admin/hwid-reset", "POST"
    );
    assert.equal(reset.status, 401);
    assert.equal((await reset.json()).error.code, "UNAUTHORIZED");

    const recovery = await handleAdminRoute(
      request("/api/admin/clock-recovery", "POST", {
        email: "owner@example.test", hwid, reason: "Owner approved clock recovery", totp: "000000"
      }, session),
      env, "/api/admin/clock-recovery", "POST"
    );
    assert.equal(recovery.status, 401);

    const config = await handleAdminRoute(
      request("/api/admin/config", "PUT", { changes: { trial_enabled: false }, totp: "000000" }, session),
      env, "/api/admin/config", "PUT"
    );
    assert.equal(config.status, 401);
  } finally {
    DB.close();
  }
});

test("license list returns masked email and HWID, never raw customer identifiers", async () => {
  const DB = new D1();
  try {
    const { env, secret, password } = await createOwner(DB);
    const login = await loginOwner(env, secret, password);
    const email = "owner.private@example.test";
    const hwid = "0123456789abcdef".repeat(4);
    DB.sqlite.prepare(
      "INSERT INTO customers(id,email,hwid,created_at,updated_at) VALUES(?,?,?,?,?)"
    ).run("customer-test-1", email, hwid, new Date().toISOString(), new Date().toISOString());
    DB.sqlite.prepare(
      "INSERT INTO licenses(id,customer_id,payload,license_file,plan,modules,issued,exp,status,entitlement_type,created_at,hwid,plan_term,key_version) " +
      "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)"
    ).run(
      "license-test-1", "customer-test-1", "{}", "signed-placeholder", "COMPLETE", '["COMPLETE"]',
      "2026-12-22", "2027-01-21", "ACTIVE", "PAID", new Date().toISOString(), hwid, "MONTHLY", 1
    );

    const response = await handleAdminRoute(
      request("/api/admin/licenses", "GET", undefined, { Cookie: login.cookie }),
      env, "/api/admin/licenses", "GET"
    );
    assert.equal(response.status, 200);
    const data = (await response.json()).data.licenses[0];
    assert.equal(data.email_masked, "o***@example.test");
    assert.match(data.hwid_masked, /^012345…cdef$/);
    assert.equal(JSON.stringify(data).includes(email), false);
    assert.equal(JSON.stringify(data).includes(hwid), false);
  } finally {
    DB.close();
  }
});

test("invalid D1 config fails closed and monitoring backend errors are sanitised", async () => {
  const DB = new D1();
  try {
    const { env, secret, password } = await createOwner(DB);
    const login = await loginOwner(env, secret, password);
    const session = { Cookie: login.cookie };

    DB.sqlite.exec("PRAGMA ignore_check_constraints=ON");
    DB.sqlite.prepare("UPDATE licence_config SET trial_days=0 WHERE id=1").run();
    const config = await handleAdminRoute(
      request("/api/admin/config", "GET", undefined, session),
      env, "/api/admin/config", "GET"
    );
    assert.equal(config.status, 400);
    assert.equal((await config.json()).error.code, "INVALID_CONFIG");

    DB.sqlite.exec("DROP TABLE webhook_events");
    const monitor = await handleAdminRoute(
      request("/api/admin/monitoring", "GET", undefined, session),
      env, "/api/admin/monitoring", "GET"
    );
    assert.equal(monitor.status, 500);
    const error = await monitor.json();
    assert.equal(error.error.code, "INTERNAL_ERROR");
    assert.doesNotMatch(error.error.message, /webhook_events|SELECT|sqlite/i);
  } finally {
    DB.close();
  }
});


test("monitoring returns 200 with empty backup evidence and UNKNOWN when no Worker heartbeat exists", async () => {
  const DB = new D1();
  try {
    const { env, secret, password } = await createOwner(DB);
    const login = await loginOwner(env, secret, password);
    const response = await handleAdminRoute(
      request("/api/admin/monitoring", "GET", undefined, { Cookie: login.cookie }),
      env, "/api/admin/monitoring", "GET"
    );
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.ok, true);
    const monitoring = payload.data;
    // "worker.status=OK" means this monitoring API request succeeded; it is not a Worker heartbeat record.
    assert.equal(monitoring.worker.status, "OK");
    assert.deepEqual(monitoring.backup_runs, []);
    assert.equal(monitoring.latest_health_record, null);
    assert.equal(
      DB.sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action LIKE 'BACKUP_%'").get().count,
      0
    );
    assert.equal(
      DB.sqlite.prepare("SELECT COUNT(*) AS count FROM audit_log WHERE action='WORKER_HEALTH'").get().count,
      0
    );
  } finally {
    DB.close();
  }
});

test("monitoring reads Worker health status from the audit payload, not a nonexistent audit_log.status column", async () => {
  const DB = new D1();
  try {
    const { env, secret, password } = await createOwner(DB);
    const login = await loginOwner(env, secret, password);
    const createdAt = "2026-12-24T08:00:00.000Z";
    DB.sqlite.prepare(
      "INSERT INTO audit_log(id,actor_type,action,new_value_json,created_at) VALUES(?,?,?,?,?)"
    ).run("worker-health-test", "SYSTEM", "WORKER_HEALTH", JSON.stringify({ status: "OK" }), createdAt);

    const response = await handleAdminRoute(
      request("/api/admin/monitoring", "GET", undefined, { Cookie: login.cookie }),
      env, "/api/admin/monitoring", "GET"
    );
    assert.equal(response.status, 200);
    const monitoring = (await response.json()).data;
    assert.deepEqual(monitoring.latest_health_record, { status: "OK", created_at: createdAt });
  } finally {
    DB.close();
  }
});


test("owner email recovery is one-time, rotates password and TOTP, revokes all sessions, and reissues codes", async () => {
  const DB = new D1();
  try {
    applyStagedRecoverySchema(DB);
    const { env, secret: oldSecret, password: oldPassword } = await createOwner(DB);
    const oldLogin = await loginOwner(env, oldSecret, oldPassword);
    let emailMessage = null;
    const fakeFetch = async (url, init) => {
      assert.equal(url, "https://api.resend.com/emails");
      emailMessage = JSON.parse(init.body);
      return new Response(JSON.stringify({ id: "email-test-1" }), { status: 200 });
    };

    const requested = await handleAdminRoute(
      request("/api/admin/recovery/request", "POST", {}, { "CF-Connecting-IP": "203.0.113.41" }),
      env, "/api/admin/recovery/request", "POST", fakeFetch
    );
    assert.equal(requested.status, 202);
    assert.equal((await requested.json()).data.accepted, true);
    assert.equal(emailMessage.to[0], "owner@example.test");
    assert.match(emailMessage.text, /berkahtigaputeri\.co\.id\/admin\/#recover=/);
    const token = emailMessage.text.match(/#recover=([A-Za-z0-9_-]{43})/)?.[1];
    assert.ok(token, "email contains a 32-byte URL-safe one-time token");

    const stored = DB.sqlite.prepare(
      "SELECT id,token_hash,email_hash,expires_at FROM admin_recovery_tokens"
    ).get();
    assert.equal(stored.token_hash, createHash("sha256").update(token).digest("hex"));
    assert.notEqual(stored.token_hash, token);
    assert.equal(stored.email_hash, createHash("sha256").update("owner@example.test").digest("hex"));

    const started = await handleAdminRoute(
      request("/api/admin/recovery/start", "POST", { token }),
      env, "/api/admin/recovery/start", "POST"
    );
    assert.equal(started.status, 200);
    const startData = (await started.json()).data;
    assert.match(startData.recovery_id, /^[A-Za-z0-9_-]{43}$/);
    const newSecret = new URL(startData.otpauth_uri).searchParams.get("secret");
    assert.ok(newSecret);
    assert.notEqual(newSecret, oldSecret);

    const newPassword = "Owner!RecoveredPassword987654";
    const confirmed = await handleAdminRoute(
      request("/api/admin/recovery/confirm", "POST", {
        recovery_id: startData.recovery_id,
        password: newPassword,
        totp: totp(newSecret)
      }, { "CF-Connecting-IP": "203.0.113.41" }),
      env, "/api/admin/recovery/confirm", "POST"
    );
    assert.equal(confirmed.status, 200);
    const confirmation = (await confirmed.json()).data;
    assert.equal(confirmation.recovered, true);
    assert.equal(confirmation.recovery_codes.length, 10);
    assert.match(confirmed.headers.get("Set-Cookie"), /Max-Age=0/);

    const auth = DB.sqlite.prepare(
      "SELECT status,password_hash,totp_secret_encrypted,recovery_codes_hash FROM admin_auth WHERE id=1"
    ).get();
    assert.equal(auth.status, "ACTIVE");
    assert.notEqual(auth.password_hash, null);
    assert.notEqual(auth.totp_secret_encrypted, newSecret, "TOTP secret is stored encrypted, not in plaintext");
    assert.equal(JSON.parse(auth.recovery_codes_hash).length, 10);
    const session = DB.sqlite.prepare(
      "SELECT revoked_at FROM admin_sessions WHERE token_hash=?"
    ).get(createHash("sha256").update(oldLogin.cookie.split("=")[1]).digest("hex"));
    assert.ok(session?.revoked_at, "pre-recovery session is revoked");

    const oldSessionRead = await handleAdminRoute(
      request("/api/admin/monitoring", "GET", undefined, { Cookie: oldLogin.cookie }),
      env, "/api/admin/monitoring", "GET"
    );
    assert.equal(oldSessionRead.status, 401);

    const relogin = await loginOwner(env, newSecret, newPassword);
    assert.equal(relogin.response.status, 200);
    const audit = DB.sqlite.prepare(
      "SELECT COUNT(*) AS count," +
      "SUM(CASE WHEN alert_status='PENDING' THEN 1 ELSE 0 END) AS pending_alerts " +
      "FROM audit_log WHERE action='ADMIN_CREDENTIALS_RECOVERED'"
    ).get();
    assert.equal(audit.count, 2, "the transactional audit and the alert-queue audit are both recorded");
    assert.equal(audit.pending_alerts, 1, "the owner notification is queued for delivery");

    const reusedLink = await handleAdminRoute(
      request("/api/admin/recovery/start", "POST", { token }),
      env, "/api/admin/recovery/start", "POST"
    );
    assert.equal(reusedLink.status, 409);
  } finally {
    DB.close();
  }
});

test("owner recovery request response does not reveal whether an active owner account exists", async () => {
  const DB = new D1();
  try {
    const env = { DB, ...secrets };
    let sends = 0;
    const fakeFetch = async () => {
      sends++;
      return new Response("{}", { status: 200 });
    };
    const response = await handleAdminRoute(
      request("/api/admin/recovery/request", "POST", {}, { "CF-Connecting-IP": "203.0.113.42" }),
      env, "/api/admin/recovery/request", "POST", fakeFetch
    );
    assert.equal(response.status, 202);
    assert.deepEqual((await response.json()).data, {
      accepted: true,
      message: "Jika akun owner tersedia dan pemulihan dapat diproses, tautan akan dikirim ke email owner terdaftar."
    });
    assert.equal(sends, 0);
  } finally {
    DB.close();
  }
});

test("owner recovery throttles requests to three per IP per hour and limits owner email to one send per 15 minutes", async () => {
  const DB = new D1();
  try {
    applyStagedRecoverySchema(DB);
    const { env } = await createOwner(DB);
    let sends = 0;
    const fakeFetch = async () => {
      sends++;
      return new Response("{}", { status: 200 });
    };
    for (let i = 0; i < 4; i++) {
      const response = await handleAdminRoute(
        request("/api/admin/recovery/request", "POST", {}, { "CF-Connecting-IP": "203.0.113.43" }),
        env, "/api/admin/recovery/request", "POST", fakeFetch
      );
      assert.equal(response.status, 202);
    }
    assert.equal(sends, 1, "owner email cooldown permits at most one send in the 15-minute window");
    const requestCount = DB.sqlite.prepare(
      "SELECT COUNT(*) AS count FROM audit_log WHERE action='ADMIN_RECOVERY_REQUEST' AND rate_key_hash=?"
    ).get(createHash("sha256").update("ADMIN_RECOVERY_REQUEST|203.0.113.43").digest("hex"));
    assert.equal(requestCount.count, 3, "the fourth request is rejected by the IP-hour limiter");
  } finally {
    DB.close();
  }
});

test("owner email cooldown applies across IPs without revoking the currently valid recovery link", async () => {
  const DB = new D1();
  try {
    applyStagedRecoverySchema(DB);
    const { env } = await createOwner(DB);
    const sent = [];
    const fakeFetch = async (_url, init) => {
      sent.push(JSON.parse(init.body));
      return new Response("{}", { status: 200 });
    };
    const first = await handleAdminRoute(
      request("/api/admin/recovery/request", "POST", {}, { "CF-Connecting-IP": "203.0.113.44" }),
      env, "/api/admin/recovery/request", "POST", fakeFetch
    );
    assert.equal(first.status, 202);
    const token = sent[0].text.match(/#recover=([A-Za-z0-9_-]{43})/)?.[1];
    assert.ok(token);

    const second = await handleAdminRoute(
      request("/api/admin/recovery/request", "POST", {}, { "CF-Connecting-IP": "203.0.113.45" }),
      env, "/api/admin/recovery/request", "POST", fakeFetch
    );
    assert.equal(second.status, 202);
    assert.equal(sent.length, 1, "a different source IP cannot trigger another email inside the owner cooldown");
    const tokenRow = DB.sqlite.prepare(
      "SELECT revoked_at FROM admin_recovery_tokens WHERE token_hash=?"
    ).get(createHash("sha256").update(token).digest("hex"));
    assert.equal(tokenRow.revoked_at, null, "the already emailed link remains usable");

    const started = await handleAdminRoute(
      request("/api/admin/recovery/start", "POST", { token }),
      env, "/api/admin/recovery/start", "POST"
    );
    assert.equal(started.status, 200, "the original emailed link can still be claimed");
    const hash = createHash("sha256").update("owner@example.test").digest("hex");
    const emailAudit = DB.sqlite.prepare(
      "SELECT COUNT(*) AS count FROM audit_log WHERE action='ADMIN_RECOVERY_EMAIL_SENT' " +
      "AND target_type='OWNER_EMAIL_HASH' AND target_id=?"
    ).get(hash);
    assert.equal(emailAudit.count, 1);
  } finally {
    DB.close();
  }
});
