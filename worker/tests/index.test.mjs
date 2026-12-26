import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { route, WORKER_ROUTE_MANIFEST } from "../src/index.ts";

class TestStatement {
  constructor(db, sql) { this.db = db; this.sql = sql; this.values = []; }
  bind(...values) { this.values = values; return this; }
  async first() { return this.db.prepare(this.sql).get(...this.values) ?? null; }
  async all() { return { results: this.db.prepare(this.sql).all(...this.values) }; }
  async run() {
    const result = this.db.prepare(this.sql).run(...this.values);
    return { meta: { changes: Number(result.changes) } };
  }
}
class TestDatabase {
  constructor() {
    this.sqlite = new DatabaseSync(":memory:");
    this.sqlite.exec("PRAGMA foreign_keys=ON");
    for (const name of [
      "0001_initial.sql",
      "0002_email_outbox_delivery_metadata.sql",
      "0003_midtrans_checkout.sql",
      "0004_child3_config_admin.sql","0005_child04_payload_hash_refund_timestamp.sql"
    ]) {
      this.sqlite.exec(readFileSync(new URL("../migrations/" + name, import.meta.url), "utf8"));
    }
  }
  prepare(sql) { return new TestStatement(this.sqlite, sql); }
  async batch(statements) {
    this.sqlite.exec("BEGIN IMMEDIATE");
    try {
      const results = statements.map(statement => {
        const result = this.sqlite.prepare(statement.sql).run(...statement.values);
        return { meta: { changes: Number(result.changes) } };
      });
      this.sqlite.exec("COMMIT");
      return results;
    } catch (error) {
      this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }
  close() { this.sqlite.close(); }
}
const newDatabase = () => new TestDatabase();
const envFor = DB => ({
  DB,
  PRODUCTION_VERSION_CODE: "24",
  PRODUCTION_VERSION_NAME: "1.0.0",
  PRODUCTION_APK_URL: "https://berkahtigaputeri.co.id/download/berkah-pos.apk",
  PRODUCTION_APK_SHA256: "a".repeat(64),
  PRODUCTION_RELEASE_NOTES: "Baseline test release"
});
const request = (path, method = "GET", body, headers = {}) => new Request(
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
async function readJson(response) { return response.json(); }

test("Worker route inventory includes the authenticated versioned policy and scheduling APIs", () => {
  assert.equal(WORKER_ROUTE_MANIFEST.length, 36);
  assert.equal(new Set(WORKER_ROUTE_MANIFEST).size, 36);
  assert.equal(WORKER_ROUTE_MANIFEST.includes("GET /api/admin/config"), true);
  assert.equal(WORKER_ROUTE_MANIFEST.includes("PUT /api/admin/config"), true);
  for (const route of [
    "GET /api/admin/policies",
    "GET /api/admin/policies/history",
    "POST /api/admin/policies/validate",
    "POST /api/admin/policies/preview",
    "POST /api/admin/policies/apply",
    "POST /api/admin/policies/schedule",
    "POST /api/admin/policies/schedule/cancel",
    "GET /api/admin/policies/feature-flags",
    "POST /api/admin/recovery/request",
    "POST /api/admin/recovery/start",
    "POST /api/admin/recovery/confirm"
  ]) assert.equal(WORKER_ROUTE_MANIFEST.includes(route), true, route);
  assert.equal(WORKER_ROUTE_MANIFEST.some(route => route.includes("/version.json")), false);
});

test("GET /api/config returns validated licence config and authoritative UTC server time", async () => {
  const db = newDatabase();
  try {
    const response = await route(request("/api/config"), envFor(db));
    assert.equal(response.status, 200);
    const body = await readJson(response);
    assert.equal(body.ok, true);
    assert.equal(body.data.trial_days, 7);
    assert.equal(body.data.monthly_days, 30);
    assert.equal(body.data.annual_days, 365);
    assert.equal(body.data.grace_days, 3);
    assert.equal(body.data.price_monthly, 99900);
    assert.equal(body.data.price_annual, 999000);
    assert.equal(body.data.trial_enabled, true);
    assert.equal(Number.isNaN(Date.parse(body.data.server_time_utc)), false);
    assert.equal(body.data.config_source, "D1");
    assert.equal(response.headers.get("Cache-Control"), "no-store, max-age=0");
  } finally { db.close(); }
});

test("GET /api/health reports database and config status without sensitive fields", async () => {
  const db = newDatabase();
  try {
    const response = await route(request("/api/health"), envFor(db));
    assert.equal(response.status, 200);
    const body = await readJson(response);
    assert.equal(body.ok, true);
    assert.equal(body.data.status, "OK");
    assert.equal(body.data.database, "OK");
    assert.equal(body.data.configuration, "OK");
    assert.equal(Number.isNaN(Date.parse(body.data.server_time_utc)), false);
    assert.equal(JSON.stringify(body).includes("private_key"), false);
  } finally { db.close(); }
});

test("GET /version.json is a byte-identical alias of GET /api/version including SHA-256 and cache/security headers", async () => {
  const db = newDatabase();
  try {
    const env = envFor(db);
    const canonical = await route(request("/api/version"), env);
    const alias = await route(request("/version.json"), env);
    assert.equal(canonical.status, 200);
    assert.equal(alias.status, 200);

    const canonicalBody = Buffer.from(await canonical.arrayBuffer());
    const aliasBody = Buffer.from(await alias.arrayBuffer());
    assert.deepEqual(aliasBody, canonicalBody);
    const canonicalSha256 = createHash("sha256").update(canonicalBody).digest("hex");
    const aliasSha256 = createHash("sha256").update(aliasBody).digest("hex");
    assert.match(canonicalSha256, /^[0-9a-f]{64}$/);
    assert.equal(aliasSha256, canonicalSha256);

    for (const header of ["Content-Type", "Cache-Control", "X-Content-Type-Options", "Referrer-Policy"]) {
      assert.equal(alias.headers.get(header), canonical.headers.get(header), header + " differs between version endpoints");
    }
    assert.equal(canonical.headers.get("Content-Type"), "application/json; charset=utf-8");
    assert.equal(canonical.headers.get("Cache-Control"), "public, max-age=300");
    assert.equal(canonical.headers.get("X-Content-Type-Options"), "nosniff");
    assert.equal(canonical.headers.get("Referrer-Policy"), "no-referrer");
  } finally { db.close(); }
});

test("GET /api/license/verify renders a read-only confirmation page and does not consume a token", async () => {
  const db = newDatabase();
  try {
    const token = "A".repeat(43);
    const before = db.sqlite.prepare("SELECT COUNT(*) AS count FROM verification_tokens").get().count;
    const response = await route(request("/api/license/verify?token=" + token), envFor(db));
    assert.equal(response.status, 200);
    assert.match(response.headers.get("Content-Type"), /text\/html/);
    const html = await response.text();
    assert.match(html, /Konfirmasi email/);
    assert.match(html, /\/api\/license\/verify\/confirm/);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS count FROM verification_tokens").get().count, before);
  } finally { db.close(); }
});

test("POST /api/license/check is read-only and never creates trial records", async () => {
  const db = newDatabase();
  try {
    const before = {
      customers: db.sqlite.prepare("SELECT COUNT(*) AS count FROM customers").get().count,
      licenses: db.sqlite.prepare("SELECT COUNT(*) AS count FROM licenses").get().count,
      tokens: db.sqlite.prepare("SELECT COUNT(*) AS count FROM verification_tokens").get().count
    };
    const response = await route(
      request("/api/license/check", "POST", {
        email: "Buyer+Shop@Example.com",
        hwid: "a".repeat(64)
      }),
      envFor(db)
    );
    assert.equal(response.status, 200);
    const body = await readJson(response);
    assert.equal(body.ok, true);
    assert.equal(body.data.status, "NOT_FOUND");
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS count FROM customers").get().count, before.customers);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS count FROM licenses").get().count, before.licenses);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS count FROM verification_tokens").get().count, before.tokens);
  } finally { db.close(); }
});

test("GET /api/license/check is method-not-allowed and unknown API paths are not-found", async () => {
  const db = newDatabase();
  try {
    const wrongMethod = await route(request("/api/license/check"), envFor(db));
    const unknown = await route(request("/api/unknown"), envFor(db));
    assert.equal(wrongMethod.status, 405);
    assert.equal((await readJson(wrongMethod)).error.code, "INVALID_FORMAT");
    assert.equal(unknown.status, 404);
    assert.equal((await readJson(unknown)).error.code, "INVALID_FORMAT");
  } finally { db.close(); }
});

test("POST /api/order rejects client-supplied price and requires Idempotency-Key", async () => {
  const db = newDatabase();
  try {
    const env = envFor(db);
    const base = { email: "buyer@example.com", hwid: "b".repeat(64), term: "MONTHLY" };
    const priced = await route(request("/api/order", "POST", { ...base, amount: 1 }, { "Idempotency-Key": "key-1234567890123456" }), env);
    assert.equal(priced.status, 400);
    assert.equal((await readJson(priced)).error.code, "INVALID_FORMAT");

    const noKey = await route(request("/api/order", "POST", base), env);
    assert.equal(noKey.status, 400);
    assert.equal((await readJson(noKey)).error.code, "INVALID_FORMAT");
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get().count, 0);
  } finally { db.close(); }
});

test("POST /api/order/status accepts receipt only in X-Receipt-Token and rejects body/query tokens", async () => {
  const db = newDatabase();
  try {
    const env = envFor(db);
    const queryToken = await route(request("/api/order/status?receipt_token=" + "A".repeat(43), "POST", { order_id: "order-1" }), env);
    assert.equal(queryToken.status, 400);
    assert.equal((await readJson(queryToken)).error.code, "INVALID_FORMAT");

    const bodyToken = await route(request("/api/order/status", "POST", {
      order_id: "order-1",
      receipt_token: "A".repeat(43)
    }), env);
    assert.equal(bodyToken.status, 400);
    assert.equal((await readJson(bodyToken)).error.code, "INVALID_FORMAT");

    const missingHeader = await route(request("/api/order/status", "POST", { order_id: "order-1" }), env);
    assert.equal(missingHeader.status, 404);
    assert.equal((await readJson(missingHeader)).error.code, "ORDER_NOT_FOUND");

    const malformedHeader = await route(
      request("/api/order/status", "POST", { order_id: "order-1" }, { "X-Receipt-Token": "bad" }),
      env
    );
    assert.equal(malformedHeader.status, 404);
    assert.equal((await readJson(malformedHeader)).error.code, "ORDER_NOT_FOUND");
  } finally { db.close(); }
});

test("POST /api/license/trial-request is disabled by live config without creating a customer", async () => {
  const db = newDatabase();
  try {
    db.sqlite.prepare("UPDATE licence_config SET trial_enabled=0 WHERE id=1").run();
    const response = await route(request("/api/license/trial-request", "POST", {
      email: "buyer@example.com",
      hwid: "c".repeat(64)
    }), {
      ...envFor(db),
      EMAIL_VERIFICATION_PEPPER: Buffer.alloc(32, 1).toString("base64"),
      EMAIL_OUTBOX_ENCRYPTION_KEY: Buffer.alloc(32, 2).toString("base64")
    });
    assert.equal(response.status, 403);
    assert.equal((await readJson(response)).error.code, "TRIAL_DISABLED");
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS count FROM customers").get().count, 0);
  } finally { db.close(); }
});

test("admin monitoring and config routes require a server-side session", async () => {
  const db = newDatabase();
  try {
    const env = envFor(db);
    for (const path of ["/api/admin/monitoring", "/api/admin/config", "/api/admin/licenses"]) {
      const response = await route(request(path), env);
      assert.equal(response.status, 401, path);
      assert.equal((await readJson(response)).error.code, "UNAUTHORIZED");
    }
  } finally { db.close(); }
});
