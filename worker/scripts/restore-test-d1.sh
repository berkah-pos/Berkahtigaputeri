#!/usr/bin/env bash
set -euo pipefail
umask 077

readonly EXPECTED_TEST_D1_NAME="berkah-pos-licensing-test"
readonly EXPECTED_TEST_D1_ID="c482177c-fcbf-4082-abcc-f8e868a4347b"
readonly EXPECTED_PRODUCTION_D1_ID="bb2eb170-a0e0-4efa-b29f-3b1ed61f029c"

: "${TEST_D1_DATABASE_NAME:?Set TEST_D1_DATABASE_NAME}"
: "${TEST_D1_DATABASE_ID:?Set TEST_D1_DATABASE_ID}"
: "${PRODUCTION_D1_DATABASE_ID:?Set PRODUCTION_D1_DATABASE_ID}"
: "${CONFIRM_TEST_D1_OVERWRITE:?Set CONFIRM_TEST_D1_OVERWRITE=YES to replace TEST licensing data}"
: "${AGE_IDENTITY_FILE:?Set owner-vault age identity path}"
: "${ENCRYPTED_BACKUP:?Set encrypted backup file path}"

[[ "$TEST_D1_DATABASE_NAME" == "$EXPECTED_TEST_D1_NAME" ]] || { echo "Refusing unexpected TEST D1 name." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" == "$EXPECTED_TEST_D1_ID" ]] || { echo "Refusing unexpected TEST D1 UUID." >&2; exit 2; }
[[ "$PRODUCTION_D1_DATABASE_ID" == "$EXPECTED_PRODUCTION_D1_ID" ]] || { echo "Refusing unexpected Production D1 UUID." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" != "$PRODUCTION_D1_DATABASE_ID" ]] || { echo "Refusing Production database ID." >&2; exit 2; }
[[ "$CONFIRM_TEST_D1_OVERWRITE" == "YES" ]] || { echo "Set CONFIRM_TEST_D1_OVERWRITE=YES to confirm replacing TEST licensing data." >&2; exit 2; }
[[ -f "$AGE_IDENTITY_FILE" && -f "$ENCRYPTED_BACKUP" ]] || { echo "Restore input missing." >&2; exit 2; }

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
worker_dir="$(cd "$script_dir/.." && pwd)"
restore_dir="$(mktemp -d "$worker_dir/.restore-test.XXXXXX")"
sql_file="$restore_dir/restore-data.sql"
reset_file="$restore_dir/clear-test-data.sql"
restore_config="$restore_dir/wrangler.toml"
dev_pid=""
cleanup() {
  if [[ -n "$dev_pid" ]]; then
    kill "$dev_pid" 2>/dev/null || true
    wait "$dev_pid" 2>/dev/null || true
  fi
  rm -rf "$restore_dir"
}
trap cleanup EXIT INT TERM

cat > "$restore_config" <<EOF
name = "berkah-pos-restore-test"
main = "../src/index.ts"
compatibility_date = "2026-12-17"

[[d1_databases]]
binding = "DB"
database_name = "$TEST_D1_DATABASE_NAME"
database_id = "$TEST_D1_DATABASE_ID"
migrations_dir = "../migrations"
EOF

started_at="$(date +%s)"
age --decrypt --identity "$AGE_IDENTITY_FILE" --output "$sql_file" "$ENCRYPTED_BACKUP"
test -s "$sql_file"
if grep -Eiq '^[[:space:]]*(CREATE|DROP|ALTER)[[:space:]]' "$sql_file"; then
  echo "Refusing backup containing schema-changing SQL; expected an application-data-only export." >&2
  exit 2
fi

cd "$worker_dir"

# Keep TEST schema and d1_migrations under Wrangler migration control.
# This config contains exactly one binding: the fixed TEST database UUID.
npx --yes wrangler@4.173.1 d1 migrations apply "$TEST_D1_DATABASE_NAME" --config "$restore_config" --remote --force

migration_json="$(npx --yes wrangler@4.173.1 d1 execute "$TEST_D1_DATABASE_NAME" --config "$restore_config" --remote --json --command "SELECT name FROM d1_migrations WHERE name IN ('0001_initial.sql','0002_email_outbox_delivery_metadata.sql','0003_midtrans_checkout.sql','0004_child3_p0_schema.sql') ORDER BY name;")"
node - "$migration_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (sets.length === 0 || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not verify TEST D1 migration history before restore.");
}
const actual = new Set(sets.flatMap((set) => set.results).map((row) => row.name));
for (const name of ["0001_initial.sql", "0002_email_outbox_delivery_metadata.sql", "0003_midtrans_checkout.sql", "0004_child3_p0_schema.sql"]) {
  if (!actual.has(name)) throw new Error("TEST D1 is missing migration " + name + ".");
}
console.log("TEST D1 migration history verified before restore.");
NODE

schema_sql="SELECT name FROM sqlite_schema WHERE type='table' AND name IN ('customers','orders','licenses','verification_tokens','reminders_log','audit_log','licence_config','admin_auth','webhook_events','admin_sessions','email_outbox','clock_recovery_tokens') ORDER BY name;"
schema_json="$(npx --yes wrangler@4.173.1 d1 execute "$TEST_D1_DATABASE_NAME" --config "$restore_config" --remote --json --command "$schema_sql")"
node - "$schema_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (sets.length === 0 || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not verify TEST D1 schema after applying migrations.");
}
const actual = sets.flatMap((set) => set.results).map((row) => row.name).sort();
const expected = ["admin_auth", "admin_sessions", "audit_log", "clock_recovery_tokens", "customers", "email_outbox", "licence_config", "licenses", "orders", "reminders_log", "verification_tokens", "webhook_events"].sort();
if (JSON.stringify(actual) !== JSON.stringify(expected)) {
  throw new Error(`TEST D1 schema mismatch. Expected ${expected.join(", ")}; found ${actual.join(", ")}.`);
}
console.log("TEST D1 schema verified: all eight licensing tables exist.");
NODE

outbox_columns_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$restore_config" --remote --json --command "PRAGMA table_info(email_outbox);")"
node - "$outbox_columns_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (sets.length === 0 || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) throw new Error("Could not verify TEST email_outbox columns.");
const columns = new Set(sets.flatMap((set) => set.results).map((row) => row.name));
for (const name of ["trial_verification_id", "template_variables_json"]) if (!columns.has(name)) throw new Error("TEST email_outbox is missing " + name + ".");
console.log("TEST email_outbox metadata columns verified.");
NODE

outbox_foreign_keys_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$restore_config" --remote --json --command "PRAGMA foreign_key_list(email_outbox);")"
node - "$outbox_foreign_keys_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (sets.length === 0 || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) throw new Error("Could not verify TEST email_outbox foreign keys.");
const rows = sets.flatMap((set) => set.results);
if (!rows.some((row) => row.table === "verification_tokens" && row.from === "trial_verification_id")) throw new Error("TEST email_outbox trial-verification foreign key is missing.");
console.log("TEST email_outbox trial-verification foreign key verified.");
NODE
# Clear application rows child-first so foreign keys remain valid.
# d1_migrations is deliberately preserved.
cat > "$reset_file" <<'SQL'
DELETE FROM reminders_log;
DELETE FROM email_outbox;
DELETE FROM verification_tokens;
DELETE FROM licenses;
DELETE FROM webhook_events;
DELETE FROM clock_recovery_tokens;
DELETE FROM admin_sessions;
DELETE FROM admin_auth;
DELETE FROM orders;
DELETE FROM audit_log;
DELETE FROM licence_config;
DELETE FROM customers;
SQL
npx --yes wrangler@4.173.1 d1 execute "$TEST_D1_DATABASE_NAME" --config "$restore_config" --remote --yes --file "$reset_file"

# The encrypted backup contains only the eight application tables, not schema
# DDL or the TEST database's independent d1_migrations bookkeeping records.
npx --yes wrangler@4.173.1 d1 execute "$TEST_D1_DATABASE_NAME" --config "$restore_config" --remote --yes --file "$sql_file"
rm -f "$sql_file"

foreign_keys_json="$(npx --yes wrangler@4.173.1 d1 execute "$TEST_D1_DATABASE_NAME" --config "$restore_config" --remote --json --command "PRAGMA foreign_key_check;")"
node - "$foreign_keys_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (sets.length === 0 || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not verify TEST D1 foreign-key results.");
}
const violations = sets.flatMap((set) => set.results);
if (violations.length !== 0) {
  console.error(JSON.stringify(violations));
  throw new Error(`TEST D1 has ${violations.length} foreign-key violation(s).`);
}
console.log("TEST D1 foreign-key check passed: zero violations.");
NODE

count_sql="SELECT 'customers' AS table_name, COUNT(*) AS row_count FROM customers UNION ALL SELECT 'orders', COUNT(*) FROM orders UNION ALL SELECT 'licenses', COUNT(*) FROM licenses UNION ALL SELECT 'verification_tokens', COUNT(*) FROM verification_tokens UNION ALL SELECT 'reminders_log', COUNT(*) FROM reminders_log UNION ALL SELECT 'audit_log', COUNT(*) FROM audit_log UNION ALL SELECT 'licence_config', COUNT(*) FROM licence_config UNION ALL SELECT 'admin_auth', COUNT(*) FROM admin_auth UNION ALL SELECT 'webhook_events', COUNT(*) FROM webhook_events UNION ALL SELECT 'admin_sessions', COUNT(*) FROM admin_sessions UNION ALL SELECT 'email_outbox', COUNT(*) FROM email_outbox UNION ALL SELECT 'clock_recovery_tokens', COUNT(*) FROM clock_recovery_tokens;"
counts_json="$(npx --yes wrangler@4.173.1 d1 execute "$TEST_D1_DATABASE_NAME" --config "$restore_config" --remote --json --command "$count_sql")"
node - "$counts_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (sets.length === 0 || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not retrieve TEST D1 table counts.");
}
const rows = sets.flatMap((set) => set.results);
const expected = ["customers", "orders", "licenses", "verification_tokens", "reminders_log", "audit_log", "licence_config", "admin_auth", "webhook_events", "admin_sessions", "email_outbox", "clock_recovery_tokens"];
const actual = new Set(rows.map((row) => row.table_name));
if (rows.length !== expected.length || actual.size !== expected.length || expected.some((table) => !actual.has(table))) {
  throw new Error("TEST D1 returned an unexpected licensing table-count set.");
}
for (const table of expected) {
  const count = Number(rows.find((row) => row.table_name === table)?.row_count);
  if (!Number.isSafeInteger(count) || count < 0) throw new Error(`Missing or invalid row count for ${table}.`);

  console.log(`${table}: ${count}`);
}
NODE

node --test "$worker_dir/tests/worker-ed25519-vector.test.mjs"

port="${RESTORE_TEST_PORT:-18791}"
npx --yes wrangler@4.173.1 dev --config "$restore_config" --remote --ip 127.0.0.1 --port "$port" > "$restore_dir/wrangler-dev.log" 2>&1 &
dev_pid=$!
hwid="bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
status_response=""
for attempt in $(seq 1 30); do
  if status_response="$(curl --fail --silent --show-error --max-time 3 --get --data-urlencode "email=restore-test-status@example.com" --data-urlencode "hwid=$hwid" "http://127.0.0.1:$port/api/license/check" 2>/dev/null)"; then
    break
  fi
  if ! kill -0 "$dev_pid" 2>/dev/null; then
    cat "$restore_dir/wrangler-dev.log" >&2
    exit 1
  fi
  sleep 1
done
test -n "$status_response" || { cat "$restore_dir/wrangler-dev.log" >&2; echo "TEST-only read-only status API did not respond." >&2; exit 1; }
node - "$status_response" <<'NODE'
const body = JSON.parse(process.argv[2] ?? "");
if (!body || typeof body.status !== "string") throw new Error("TEST-only status API response is invalid.");
console.log(`TEST-only read-only status API responded: ${body.status}`);
NODE

kill "$dev_pid" 2>/dev/null || true
wait "$dev_pid" 2>/dev/null || true
dev_pid=""
elapsed="$(( $(date +%s) - started_at ))"
echo "TEST-only restore and verification completed in ${elapsed}s."
echo "Production D1 and public Worker routes were not used by this helper."
