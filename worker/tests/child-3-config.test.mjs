import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_LICENSE_CONFIG,
  adminLicenseConfig,
  invalidateLicenseConfigCache,
  loadLicenseConfig,
  publicLicenseConfig,
  validateLicenseConfigChanges
} from "../src/config.ts";

class ConfigStatement {
  constructor(db) { this.db = db; this.values = []; }
  bind(...values) { this.values = values; return this; }
  async first() { this.db.calls++; return this.db.row; }
}
class ConfigDatabase {
  constructor(row) { this.row = row; this.calls = 0; }
  prepare(sql) {
    assert.match(sql, /SELECT \* FROM licence_config WHERE id=1/);
    return new ConfigStatement(this);
  }
}
const defaultRow = () => ({
  id:1,trial_days:7,monthly_days:30,annual_days:365,grace_days:3,
  reminder_paid_days:"[7,3,1,0]",reminder_trial_days:"[3,1,0]",
  price_monthly:99900,price_annual:999000,
  hwid_reset_cooldown_days:30,verification_expiry_minutes:30,
  trial_enabled:1,updated_at:"2026-12-20T00:00:00.000Z",updated_by:"SYSTEM"
});

test("validated licence config reads the D1 singleton with exactly the frozen defaults", async () => {
  const DB = new ConfigDatabase(defaultRow());
  const loaded = await loadLicenseConfig({DB}, 1_000, true);
  assert.equal(loaded.valid, true);
  assert.equal(loaded.source, "D1");
  assert.deepEqual(loaded.config.reminder_paid_days,[7,3,1,0]);
  assert.deepEqual(loaded.config.reminder_trial_days,[3,1,0]);
  assert.equal(loaded.config.price_monthly,99900);
  assert.equal(loaded.config.price_annual,999000);
  assert.equal(loaded.config.hwid_reset_cooldown_days,30);
  assert.equal(loaded.config.verification_expiry_minutes,30);
  assert.equal(loaded.config.trial_enabled,true);
});

test("licence config cache is 60 seconds and explicit refresh bypasses it", async () => {
  const DB = new ConfigDatabase(defaultRow());
  const env = {DB};
  await loadLicenseConfig(env,10_000,true);
  await loadLicenseConfig(env,69_999);
  assert.equal(DB.calls,1);
  await loadLicenseConfig(env,70_000);
  assert.equal(DB.calls,2);
  await loadLicenseConfig(env,70_001,true);
  assert.equal(DB.calls,3);
  invalidateLicenseConfigCache(DB);
});

test("corrupt or missing config fails closed to safe defaults and is marked invalid", async () => {
  const row = defaultRow();
  row.trial_days = 0;
  const DB = new ConfigDatabase(row);
  const loaded = await loadLicenseConfig({DB}, 20_000, true);
  assert.equal(loaded.valid,false);
  assert.equal(loaded.source,"DEFAULT_FALLBACK");
  assert.deepEqual(loaded.config,DEFAULT_LICENSE_CONFIG);
});

test("server-side config changes enforce every range and reject unknown immutable fields", () => {
  assert.deepEqual(
    validateLicenseConfigChanges({price_monthly:109900,trial_enabled:false,grace_days:0}),
    {changes:{price_monthly:109900,trial_enabled:false,grace_days:0},error:null}
  );
  for (const invalid of [
    {trial_days:0},{trial_days:31},{monthly_days:6},{monthly_days:91},
    {annual_days:299},{annual_days:401},{grace_days:15},{price_monthly:0},
    {price_annual:100000001},{hwid_reset_cooldown_days:0},
    {verification_expiry_minutes:4},{trial_enabled:1},
    {reminder_paid_days:[7,7]},{reminder_trial_days:[-1]},
    {active_key_version:2},{v:2},{}
  ]) {
    assert.equal(validateLicenseConfigChanges(invalid).error,"INVALID_CONFIG",JSON.stringify(invalid));
  }
});

test("public config contains date-safe server time and admin config distinguishes snapshot/live controls", () => {
  const loaded = DEFAULT_LICENSE_CONFIG;
  const publicData = publicLicenseConfig(loaded,"2026-12-20T10:00:00.000Z");
  assert.equal(publicData.server_time_utc,"2026-12-20T10:00:00.000Z");
  assert.equal(publicData.trial_days,7);
  const adminData = adminLicenseConfig(loaded);
  assert.ok(adminData.classifications.snapshot.includes("price_monthly"));
  assert.ok(adminData.classifications.snapshot.includes("trial_days_at_verification"));
  assert.ok(adminData.classifications.snapshot.includes("trial_days_at_request_acceptance"));
  assert.ok(adminData.classifications.snapshot.includes("verification_expiry_minutes_at_request_acceptance"));
  assert.ok(adminData.classifications.live.includes("grace_days"));
  assert.ok(adminData.classifications.live.includes("trial_enabled"));
  assert.equal(adminData.classifications.boundaries.trial_request_acceptance.mode,"LIVE_GATE_THEN_SNAPSHOT");
  assert.deepEqual(adminData.classifications.boundaries.trial_request_acceptance.live_gate,["trial_enabled"]);
  assert.deepEqual(adminData.classifications.boundaries.trial_request_acceptance.snapshot,["trial_days_snapshot","verification_expiry_minutes_snapshot"]);
  assert.equal(adminData.classifications.boundaries.verification_resend.mode,"PRESERVE_SNAPSHOT");
  assert.equal(adminData.classifications.boundaries.trial_confirmation.mode,"SNAPSHOT");
  assert.equal(adminData.classifications.boundaries.license_status_evaluation.mode,"LIVE");
});
