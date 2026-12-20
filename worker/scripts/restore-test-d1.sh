#!/usr/bin/env bash
set -euo pipefail
umask 077

readonly EXPECTED_TEST_D1_NAME="berkah-pos-licensing-test"
readonly EXPECTED_TEST_D1_ID="c482177c-fcbf-4082-abcc-f8e868a4347b"
readonly EXPECTED_PRODUCTION_D1_ID="bb2eb170-a0e0-4efa-b29f-3b1ed61f029c"
readonly EXPECTED_QRIS_D1_ID="3ec94ad0-ed54-413c-82a8-3bc274e68b81"

: "${TEST_D1_DATABASE_NAME:?Set TEST_D1_DATABASE_NAME}"
: "${TEST_D1_DATABASE_ID:?Set TEST_D1_DATABASE_ID}"
: "${PRODUCTION_D1_DATABASE_ID:?Set PRODUCTION_D1_DATABASE_ID}"
: "${CONFIRM_TEST_D1_OVERWRITE:?Set CONFIRM_TEST_D1_OVERWRITE=YES to replace TEST licensing data}"
: "${AGE_IDENTITY_FILE:?Set owner-vault age identity path}"
: "${ENCRYPTED_BACKUP:?Set encrypted backup file path}"
: "${BACKUP_MANIFEST:?Set backup manifest JSON file path}"

[[ "$TEST_D1_DATABASE_NAME" == "$EXPECTED_TEST_D1_NAME" ]] || { echo "Refusing unexpected TEST D1 name." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" == "$EXPECTED_TEST_D1_ID" ]] || { echo "Refusing unexpected TEST D1 UUID." >&2; exit 2; }
[[ "$PRODUCTION_D1_DATABASE_ID" == "$EXPECTED_PRODUCTION_D1_ID" ]] || { echo "Refusing unexpected Production D1 UUID." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" != "$PRODUCTION_D1_DATABASE_ID" ]] || { echo "Refusing Production database ID." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" != "$EXPECTED_QRIS_D1_ID" ]] || { echo "Refusing QRIS database ID." >&2; exit 2; }
[[ "$CONFIRM_TEST_D1_OVERWRITE" == "YES" ]] || { echo "Refusing unconfirmed TEST restore." >&2; exit 2; }
[[ -f "$AGE_IDENTITY_FILE" && -f "$ENCRYPTED_BACKUP" && -f "$BACKUP_MANIFEST" ]] || { echo "Restore input missing." >&2; exit 2; }

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
worker_dir="$(cd "$script_dir/.." && pwd)"
restore_dir="$(mktemp -d "$worker_dir/.restore-test.XXXXXX")"
sql_file="$restore_dir/restore-data.sql"
reset_file="$restore_dir/clear-test-data.sql"
# Keep Wrangler config in worker/ so relative main/migrations paths resolve
# against the checked-in worker source, not the restore scratch directory.
restore_config="$worker_dir/.wrangler-restore-$(basename "$restore_dir").toml"
dev_pid=""
cleanup() {
  if [[ -n "$dev_pid" ]]; then
    kill "$dev_pid" 2>/dev/null || true
    wait "$dev_pid" 2>/dev/null || true
  fi
  rm -f "$restore_config"
  rm -rf "$restore_dir"
}
trap cleanup EXIT INT TERM

cat > "$restore_config" <<EOF
name = "berkah-pos-restore-test"
main = "src/index.ts"
compatibility_date = "2026-12-17"

[[d1_databases]]
binding = "DB"
database_name = "$EXPECTED_TEST_D1_NAME"
database_id = "$EXPECTED_TEST_D1_ID"
migrations_dir = "$worker_dir/migrations"
EOF

started_at="$(date +%s)"
node - "$BACKUP_MANIFEST" "$ENCRYPTED_BACKUP" <<'NODE'
const fs = require("node:fs");
const crypto = require("node:crypto");
const manifest = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const expected = [
  "admin_auth","admin_sessions","audit_log","clock_recovery_tokens",
  "customers","email_outbox","licence_config","licenses","orders",
  "reminders_log","verification_tokens","webhook_events"
].sort();
if (manifest.version !== 1 ||
    manifest.database_name !== "berkah-pos-licensing-test" ||
    manifest.database_id !== "c482177c-fcbf-4082-abcc-f8e868a4347b") {
  throw new Error("Backup manifest is not for the pinned TEST D1 database.");
}
const actualTables = Object.keys(manifest.tables ?? {}).sort();
if (JSON.stringify(actualTables) !== JSON.stringify(expected)) {
  throw new Error("Backup manifest does not contain exactly the 12 expected TEST tables.");
}
for (const name of expected) {
  const value = manifest.tables[name];
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error("Invalid backup row count for " + name);
  }
}
const digest = crypto.createHash("sha256")
  .update(fs.readFileSync(process.argv[3]))
  .digest("hex");
if (digest !== manifest.encrypted_sha256) {
  throw new Error("Encrypted backup SHA-256 does not match its manifest.");
}
console.log("TEST backup manifest and encrypted-file SHA-256 verified.");
NODE
age --decrypt --identity "$AGE_IDENTITY_FILE" --output "$sql_file" "$ENCRYPTED_BACKUP"
test -s "$sql_file"
if grep -Eiq '^[[:space:]]*(CREATE|DROP|ALTER)[[:space:]]' "$sql_file"; then
  echo "Refusing backup containing schema-changing SQL; expected application-data-only export." >&2
  exit 2
fi

cd "$worker_dir"
[[ "$(pwd)" == "$worker_dir" ]] || { echo "Unexpected TEST restore working directory." >&2; exit 2; }
[[ -d "$worker_dir/migrations" ]] || { echo "TEST migration directory not found: $worker_dir/migrations" >&2; exit 2; }
for migration in 0001_initial.sql 0002_email_outbox_delivery_metadata.sql 0003_midtrans_checkout.sql 0004_child3_config_admin.sql; do
  [[ -f "$worker_dir/migrations/$migration" ]] || { echo "Missing TEST migration file: $worker_dir/migrations/$migration" >&2; exit 2; }
done
echo "TEST restore Wrangler config: $restore_config"
echo "TEST restore migrations directory: $worker_dir/migrations"
grep -F "migrations_dir = \"$worker_dir/migrations\"" "$restore_config" >/dev/null
# Preserve schema and d1_migrations history under Wrangler's ordered migration system.
npx --yes wrangler@4.173.1 d1 migrations apply "$EXPECTED_TEST_D1_NAME" --config "$restore_config" --remote --force

legacy_table_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$restore_config" --remote --json --command "SELECT name FROM sqlite_schema WHERE type='table' AND name='hwid_claims';")"
if node - "$legacy_table_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (!sets.length || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not inspect legacy HWID claim table.");
}
process.exit(sets.flatMap((set) => set.results).some((row) => row.name === "hwid_claims") ? 0 : 1);
NODE
then
  legacy_claims_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$restore_config" --remote --json --command "SELECT hwid,customer_id,claim_type,created_at FROM hwid_claims ORDER BY created_at,hwid;")"
  legacy_claim_sql="$restore_dir/finalize-legacy-hwid-claims.sql"
  node "$script_dir/finalize-child3-legacy-hwid-claims.mjs" "$legacy_claims_json" > "$legacy_claim_sql"
  if [[ -s "$legacy_claim_sql" ]]; then
    npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$restore_config" --remote --yes --file "$legacy_claim_sql"
  fi
  npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$restore_config" --remote --command "DROP TABLE hwid_claims;"
fi

schema_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$restore_config" --remote --json --command "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT GLOB '_cf_*' AND name<>'d1_migrations' ORDER BY name;")"
node - "$schema_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (!sets.length || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not verify TEST D1 final schema before restore.");
}
const actual = sets.flatMap((set) => set.results).map((row) => row.name).sort();
const expected = [
  "admin_auth", "admin_sessions", "audit_log", "clock_recovery_tokens",
  "customers", "email_outbox", "licence_config", "licenses", "orders",
  "reminders_log", "verification_tokens", "webhook_events"
].sort();
if (JSON.stringify(actual) !== JSON.stringify(expected)) {
  throw new Error("TEST D1 final schema mismatch; expected exactly 12 application tables.");
}
console.log("TEST D1 final schema verified before restore.");
NODE

cat > "$reset_file" <<'SQL'
DELETE FROM email_outbox;
DELETE FROM reminders_log;
DELETE FROM webhook_events;
DELETE FROM verification_tokens;
DELETE FROM clock_recovery_tokens;
DELETE FROM admin_sessions;
DELETE FROM audit_log;
DELETE FROM licenses;
DELETE FROM orders;
DELETE FROM customers;
DELETE FROM admin_auth;
DELETE FROM licence_config;
SQL

# The encrypted dump is application data only. Restore exactly the final
# 12 allowlisted tables; D1 schema and d1_migrations remain untouched.
npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$restore_config" --remote --yes --file "$reset_file"
npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$restore_config" --remote --yes --file "$sql_file"
rm -f "$sql_file"

foreign_keys_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$restore_config" --remote --json --command "PRAGMA foreign_key_check;")"
node - "$foreign_keys_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (!sets.length || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not verify TEST D1 foreign keys.");
}
const violations = sets.flatMap((set) => set.results);
if (violations.length) throw new Error("TEST D1 has foreign-key violations: " + JSON.stringify(violations));
console.log("TEST D1 foreign-key check passed: zero violations.");
NODE

count_sql="SELECT (SELECT COUNT(*) FROM customers) AS customers, (SELECT COUNT(*) FROM orders) AS orders, (SELECT COUNT(*) FROM licenses) AS licenses, (SELECT COUNT(*) FROM verification_tokens) AS verification_tokens, (SELECT COUNT(*) FROM reminders_log) AS reminders_log, (SELECT COUNT(*) FROM audit_log) AS audit_log, (SELECT COUNT(*) FROM licence_config) AS licence_config, (SELECT COUNT(*) FROM admin_auth) AS admin_auth, (SELECT COUNT(*) FROM webhook_events) AS webhook_events, (SELECT COUNT(*) FROM admin_sessions) AS admin_sessions, (SELECT COUNT(*) FROM email_outbox) AS email_outbox, (SELECT COUNT(*) FROM clock_recovery_tokens) AS clock_recovery_tokens;"
counts_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$restore_config" --remote --json --command "$count_sql")"
node - "$counts_json" "$BACKUP_MANIFEST" <<'NODE'
const fs = require("node:fs");
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (!sets.length || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not retrieve TEST D1 table counts.");
}
const rows = sets.flatMap((set) => set.results);
if (rows.length !== 1) throw new Error("Expected one scalar row containing counts for exactly 12 application tables.");
const manifest = JSON.parse(fs.readFileSync(process.argv[3], "utf8"));
const actual = {};
for (const [name, expected] of Object.entries(manifest.tables)) {
  const count = Number(rows[0][name]);
  if (!Number.isSafeInteger(count) || count < 0) throw new Error("Invalid row count for " + name);
  actual[name] = count;
  console.log(name + ": " + count);
  if (actual[name] !== expected) {
    throw new Error("Restored row count mismatch for " + name + ": expected " + expected + ", found " + actual[name]);
  }
}
if (Object.keys(rows[0]).length !== 12) throw new Error("Unexpected restored TEST row-count columns.");
console.log("All 12 restored TEST table counts match the encrypted backup manifest.");
NODE

# Confirm the restored Worker can read server time/config and report health
# through the isolated TEST D1 binding; no Production route is invoked.
port="${RESTORE_TEST_PORT:-18791}"
npx --yes wrangler@4.173.1 dev --config "$restore_config" --remote --ip 127.0.0.1 --port "$port" > "$restore_dir/wrangler-dev.log" 2>&1 &
dev_pid=$!
health_response=""
config_response=""
for attempt in $(seq 1 30); do
  health_response="$(curl --fail --silent --show-error --max-time 3 "http://127.0.0.1:$port/api/health" 2>/dev/null || true)"
  config_response="$(curl --fail --silent --show-error --max-time 3 "http://127.0.0.1:$port/api/config" 2>/dev/null || true)"
  if [[ -n "$health_response" && -n "$config_response" ]]; then break; fi
  if ! kill -0 "$dev_pid" 2>/dev/null; then cat "$restore_dir/wrangler-dev.log" >&2; exit 1; fi
  sleep 1
done
node - "$health_response" "$config_response" <<'NODE'
const health = JSON.parse(process.argv[2] ?? "");
const config = JSON.parse(process.argv[3] ?? "");
if (health.ok !== true || health.data?.status !== "OK") throw new Error("TEST Worker health did not return OK.");
if (config.ok !== true || typeof config.data?.server_time_utc !== "string" ||
    Number.isNaN(Date.parse(config.data.server_time_utc))) throw new Error("TEST Worker config/server time response is invalid.");
console.log("TEST Worker health and /api/config server_time_utc checks passed.");
NODE

kill "$dev_pid" 2>/dev/null || true
wait "$dev_pid" 2>/dev/null || true
dev_pid=""
elapsed="$(( $(date +%s) - started_at ))"
echo "TEST-only 12-table restore and verification completed in ${elapsed}s."
echo "Production D1, QRIS D1, public Worker routes, deployment, and secrets were not used or changed."
