#!/usr/bin/env bash
set -euo pipefail
umask 077

readonly EXPECTED_ACCOUNT_ID="151c6548f787c6ccb240876d2a747140"
readonly EXPECTED_TEST_D1_NAME="berkah-pos-licensing-test"
readonly EXPECTED_TEST_D1_ID="c482177c-fcbf-4082-abcc-f8e868a4347b"
readonly EXPECTED_PRODUCTION_D1_ID="bb2eb170-a0e0-4efa-b29f-3b1ed61f029c"
readonly EXPECTED_QRIS_D1_ID="3ec94ad0-ed54-413c-82a8-3bc274e68b81"

: "$CLOUDFLARE_API_TOKEN"
: "$CLOUDFLARE_ACCOUNT_ID"
: "$TEST_D1_DATABASE_NAME"
: "$TEST_D1_DATABASE_ID"
: "$PRODUCTION_D1_DATABASE_ID"
: "$CONFIRM_TEST_D1_OVERWRITE"
: "$AGE_IDENTITY_FILE"
: "$ENCRYPTED_BACKUP"
: "$BACKUP_MANIFEST"

[[ -n "$CLOUDFLARE_API_TOKEN" ]] || { echo "CLOUDFLARE_API_TOKEN is required." >&2; exit 2; }
[[ "$CLOUDFLARE_ACCOUNT_ID" == "$EXPECTED_ACCOUNT_ID" ]] || { echo "Refusing unexpected Cloudflare account." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_NAME" == "$EXPECTED_TEST_D1_NAME" ]] || { echo "Refusing unexpected TEST D1 name." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" == "$EXPECTED_TEST_D1_ID" ]] || { echo "Refusing unexpected TEST D1 UUID." >&2; exit 2; }
[[ "$PRODUCTION_D1_DATABASE_ID" == "$EXPECTED_PRODUCTION_D1_ID" ]] || { echo "Refusing unexpected Production D1 UUID." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" != "$PRODUCTION_D1_DATABASE_ID" ]] || { echo "Refusing Production database ID." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" != "$EXPECTED_QRIS_D1_ID" ]] || { echo "Refusing QRIS database ID." >&2; exit 2; }
[[ "$CONFIRM_TEST_D1_OVERWRITE" == "YES" ]] || { echo "Refusing unconfirmed TEST restore." >&2; exit 2; }
[[ -f "$AGE_IDENTITY_FILE" && -f "$ENCRYPTED_BACKUP" && -f "$BACKUP_MANIFEST" ]] || { echo "Restore input missing." >&2; exit 2; }

command -v node >/dev/null
node --version
script_dir="$(cd "$(dirname "$0")" && pwd)"
worker_dir="$(cd "$script_dir/.." && pwd)"
api_helper="$script_dir/d1-rest-test.mjs"
[[ -f "$api_helper" ]] || { echo "TEST D1 REST helper missing: $api_helper" >&2; exit 2; }

restore_dir="$(mktemp -d "$worker_dir/.restore-test.XXXXXX")"
sql_file="$restore_dir/restore-data.sql"
restore_batch_file="$restore_dir/restore-test-batch.sql"
cleanup() { rm -rf "$restore_dir"; }
trap cleanup EXIT INT TERM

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

echo "Decrypting TEST backup locally..."
age --decrypt --identity "$AGE_IDENTITY_FILE" --output "$sql_file" "$ENCRYPTED_BACKUP"
test -s "$sql_file"

# Read-only preflight against the pinned TEST D1 REST API. This avoids
# Wrangler/workerd, which is not supported on Android ARM64.
schema_sql="SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT GLOB '_cf_*' AND name<>'d1_migrations' ORDER BY name;"
schema_json="$(node "$api_helper" --sql "$schema_sql")"
node - "$schema_json" <<'NODE'
const payload = JSON.parse(process.argv[2] ?? "");
if (payload.success !== true || !Array.isArray(payload.result)) throw new Error("Could not query TEST D1 schema.");
const actual = payload.result.flatMap(item => item.results ?? []).map(row => row.name).sort();
const expected = [
  "admin_auth","admin_sessions","audit_log","clock_recovery_tokens",
  "customers","email_outbox","licence_config","licenses","orders",
  "reminders_log","verification_tokens","webhook_events"
].sort();
if (JSON.stringify(actual) !== JSON.stringify(expected)) {
  throw new Error("Refusing restore: TEST D1 does not have the exact 12-table Child 3 schema. Found: " + actual.join(", "));
}
console.log("TEST D1 schema verified: exactly 12 application tables.");
NODE

migration_sql="SELECT name FROM d1_migrations WHERE name IN ('0001_initial.sql','0002_email_outbox_delivery_metadata.sql','0003_midtrans_checkout.sql','0004_child3_config_admin.sql','0005_child04_payload_hash_refund_timestamp.sql') ORDER BY name;"
migration_json="$(node "$api_helper" --sql "$migration_sql")"
node - "$migration_json" <<'NODE'
const payload = JSON.parse(process.argv[2] ?? "");
if (payload.success !== true || !Array.isArray(payload.result)) throw new Error("Could not query TEST D1 migration history.");
const actual = new Set(payload.result.flatMap(item => item.results ?? []).map(row => row.name));
for (const name of ["0001_initial.sql","0002_email_outbox_delivery_metadata.sql","0003_midtrans_checkout.sql","0004_child3_config_admin.sql","0005_child04_payload_hash_refund_timestamp.sql"]) {
  if (!actual.has(name)) throw new Error("Refusing restore: TEST D1 migration is missing: " + name);
}
console.log("TEST D1 migration history verified: 0001 through 0005.");
NODE

# Migration history alone is not enough: verify the additive 0005 schema before
# the destructive data-only restore begins.
columns_json="$(node "$api_helper" --sql "PRAGMA table_info(orders);")"
orders_sql_json="$(node "$api_helper" --sql "SELECT sql FROM sqlite_schema WHERE type='table' AND name='orders';")"
refund_index_json="$(node "$api_helper" --sql "SELECT sql FROM sqlite_schema WHERE type='index' AND name='idx_orders_refund_at';")"
node - "$columns_json" "$orders_sql_json" "$refund_index_json" <<'NODE'
function rows(raw, label) {
  const payload = JSON.parse(raw ?? "");
  if (payload.success !== true || !Array.isArray(payload.result)) {
    throw new Error("Could not inspect TEST D1 " + label + ".");
  }
  return payload.result.flatMap(item => item.results ?? []);
}
const columns = new Set(rows(process.argv[2], "orders columns").map(row => row.name));
for (const name of ["order_payload_hash", "refund_at"]) {
  if (!columns.has(name)) throw new Error("TEST D1 is missing orders." + name + " from migration 0005.");
}
const tableRows = rows(process.argv[3], "orders table definition");
if (tableRows.length !== 1 || typeof tableRows[0].sql !== "string") {
  throw new Error("Could not read TEST D1 orders table definition.");
}
const tableSql = tableRows[0].sql;
if (!/order_payload_hash\s+TEXT/i.test(tableSql) ||
    !/length\s*\(\s*order_payload_hash\s*\)\s*=\s*64/i.test(tableSql) ||
    !/order_payload_hash\s+NOT\s+GLOB\s+'\*\[\^0-9a-f\]\*'/i.test(tableSql) ||
    !/refund_at\s+TEXT/i.test(tableSql)) {
  throw new Error("TEST D1 orders migration 0005 definitions/check constraint do not match.");
}
const indexes = rows(process.argv[4], "refund index");
if (indexes.length !== 1 || !/WHERE\s+refund_at\s+IS\s+NOT\s+NULL/i.test(indexes[0].sql ?? "")) {
  throw new Error("TEST D1 migration 0005 partial refund index is missing or incorrect.");
}
console.log("TEST D1 migration 0005 schema verified: both orders columns, SHA-256 CHECK, and partial refund index.");
NODE

legacy_sql="SELECT name FROM sqlite_schema WHERE type='table' AND name='hwid_claims';"
legacy_json="$(node "$api_helper" --sql "$legacy_sql")"
node - "$legacy_json" <<'NODE'
const payload = JSON.parse(process.argv[2] ?? "");
if (payload.success !== true || !Array.isArray(payload.result)) throw new Error("Could not inspect legacy HWID claims table.");
const rows = payload.result.flatMap(item => item.results ?? []);
if (rows.length) throw new Error("Refusing restore: legacy hwid_claims table still exists; resolve migration finalization before replacing TEST data.");
console.log("Legacy HWID claims finalization verified: no legacy table remains.");
NODE

fk_before="$(node "$api_helper" --sql "PRAGMA foreign_key_check;")"
node - "$fk_before" <<'NODE'
const payload = JSON.parse(process.argv[2] ?? "");
if (payload.success !== true || !Array.isArray(payload.result)) throw new Error("Could not inspect TEST D1 foreign keys.");
const violations = payload.result.flatMap(item => item.results ?? []);
if (violations.length) throw new Error("Refusing restore: TEST D1 has foreign-key violations: " + JSON.stringify(violations));
console.log("Pre-restore TEST D1 foreign-key check passed.");
NODE

cat > "$restore_batch_file" <<'SQL'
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
printf '\n' >> "$restore_batch_file"
cat "$sql_file" >> "$restore_batch_file"

echo "Validating and applying one TEST-only D1 REST batch..."
# Helper restricts every statement to INSERT/DELETE on the fixed 12-table
# allowlist. The D1 REST API target is hard-coded to the TEST database UUID.
node "$api_helper" --restore-file "$restore_batch_file"

rm -f "$sql_file" "$restore_batch_file"

foreign_keys_json="$(node "$api_helper" --sql "PRAGMA foreign_key_check;")"
node - "$foreign_keys_json" <<'NODE'
const payload = JSON.parse(process.argv[2] ?? "");
if (payload.success !== true || !Array.isArray(payload.result)) throw new Error("Could not verify TEST D1 foreign keys.");
const violations = payload.result.flatMap(item => item.results ?? []);
if (violations.length) throw new Error("TEST D1 has foreign-key violations: " + JSON.stringify(violations));
console.log("TEST D1 foreign-key check passed: zero violations.");
NODE

count_sql="SELECT (SELECT COUNT(*) FROM customers) AS customers, (SELECT COUNT(*) FROM orders) AS orders, (SELECT COUNT(*) FROM licenses) AS licenses, (SELECT COUNT(*) FROM verification_tokens) AS verification_tokens, (SELECT COUNT(*) FROM reminders_log) AS reminders_log, (SELECT COUNT(*) FROM audit_log) AS audit_log, (SELECT COUNT(*) FROM licence_config) AS licence_config, (SELECT COUNT(*) FROM admin_auth) AS admin_auth, (SELECT COUNT(*) FROM webhook_events) AS webhook_events, (SELECT COUNT(*) FROM admin_sessions) AS admin_sessions, (SELECT COUNT(*) FROM email_outbox) AS email_outbox, (SELECT COUNT(*) FROM clock_recovery_tokens) AS clock_recovery_tokens;"
counts_json="$(node "$api_helper" --sql "$count_sql")"
node - "$counts_json" "$BACKUP_MANIFEST" <<'NODE'
const fs = require("node:fs");
const payload = JSON.parse(process.argv[2] ?? "");
if (payload.success !== true || !Array.isArray(payload.result)) throw new Error("Could not retrieve TEST D1 table counts.");
const rows = payload.result.flatMap(item => item.results ?? []);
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

elapsed="$(( $(date +%s) - started_at ))"
echo "TEST-only 12-table restore and D1 REST verification completed in $elapsed seconds."
echo "Worker /api/health and /api/config runtime checks are deferred because workerd does not support Android ARM64."
echo "Production D1, QRIS D1, public Worker routes, deployments, and secrets were not used or changed."
