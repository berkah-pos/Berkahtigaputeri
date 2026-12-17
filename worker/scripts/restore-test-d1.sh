#!/usr/bin/env bash
set -euo pipefail
umask 077

: "${TEST_D1_DATABASE_NAME:?Set TEST_D1_DATABASE_NAME to berkah-pos-licensing-test}"
: "${TEST_D1_DATABASE_ID:?Set TEST_D1_DATABASE_ID}"
: "${PRODUCTION_D1_DATABASE_ID:?Set PRODUCTION_D1_DATABASE_ID}"
: "${AGE_IDENTITY_FILE:?Set owner-vault age identity path}"
: "${ENCRYPTED_BACKUP:?Set encrypted backup file path}"

uuid_re='^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
[[ "$TEST_D1_DATABASE_NAME" == "berkah-pos-licensing-test" ]] || { echo "Refusing unexpected TEST D1 name." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" =~ $uuid_re ]] || { echo "Invalid TEST D1 UUID." >&2; exit 2; }
[[ "$PRODUCTION_D1_DATABASE_ID" =~ $uuid_re ]] || { echo "Invalid Production D1 UUID." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" != "$PRODUCTION_D1_DATABASE_ID" ]] || { echo "Refusing Production database ID." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" != "00000000-0000-0000-0000-000000000000" ]] || { echo "Refusing placeholder database ID." >&2; exit 2; }
[[ -f "$AGE_IDENTITY_FILE" && -f "$ENCRYPTED_BACKUP" ]] || { echo "Restore input missing." >&2; exit 2; }

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
worker_dir="$(cd "$script_dir/.." && pwd)"
restore_dir="$(mktemp -d "$worker_dir/.restore-test.XXXXXX")"
sql_file="$restore_dir/restore.sql"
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
EOF

started_at="$(date +%s)"
age --decrypt --identity "$AGE_IDENTITY_FILE" --output "$sql_file" "$ENCRYPTED_BACKUP"
test -s "$sql_file"

cd "$worker_dir"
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

count_sql="SELECT 'customers' AS table_name, COUNT(*) AS row_count FROM customers UNION ALL SELECT 'orders', COUNT(*) FROM orders UNION ALL SELECT 'licenses', COUNT(*) FROM licenses UNION ALL SELECT 'hwid_claims', COUNT(*) FROM hwid_claims UNION ALL SELECT 'trial_verifications', COUNT(*) FROM trial_verifications UNION ALL SELECT 'email_outbox', COUNT(*) FROM email_outbox UNION ALL SELECT 'reminders', COUNT(*) FROM reminders UNION ALL SELECT 'request_rate_limit_events', COUNT(*) FROM request_rate_limit_events;"
counts_json="$(npx --yes wrangler@4.173.1 d1 execute "$TEST_D1_DATABASE_NAME" --config "$restore_config" --remote --json --command "$count_sql")"
node - "$counts_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (sets.length === 0 || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not retrieve TEST D1 table counts.");
}
const rows = sets.flatMap((set) => set.results);
const expected = ["customers", "orders", "licenses", "hwid_claims", "trial_verifications", "email_outbox", "reminders", "request_rate_limit_events"];
const counts = new Map(rows.map((row) => [row.table_name, Number(row.row_count)]));
for (const table of expected) {
  const count = counts.get(table);
  if (!Number.isFinite(count) || count < 0) throw new Error(`Missing or invalid row count for ${table}.`);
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
echo "No Production D1 binding or public Worker route was used by this helper."
