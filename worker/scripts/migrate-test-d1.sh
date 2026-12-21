#!/usr/bin/env bash
set -euo pipefail
umask 077

readonly EXPECTED_TEST_D1_NAME="berkah-pos-licensing-test"
readonly EXPECTED_TEST_D1_ID="c482177c-fcbf-4082-abcc-f8e868a4347b"
readonly EXPECTED_PRODUCTION_D1_ID="bb2eb170-a0e0-4efa-b29f-3b1ed61f029c"
readonly EXPECTED_QRIS_D1_ID="3ec94ad0-ed54-413c-82a8-3bc274e68b81"

: "\${TEST_D1_DATABASE_NAME:?Set TEST_D1_DATABASE_NAME}"
: "\${TEST_D1_DATABASE_ID:?Set TEST_D1_DATABASE_ID}"
: "\${PRODUCTION_D1_DATABASE_ID:?Set PRODUCTION_D1_DATABASE_ID}"
: "\${CONFIRM_TEST_D1_MIGRATION:?Set CONFIRM_TEST_D1_MIGRATION=APPLY_TEST_MIGRATION}"

[[ "$TEST_D1_DATABASE_NAME" == "$EXPECTED_TEST_D1_NAME" ]] || { echo "Refusing unexpected TEST D1 name." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" == "$EXPECTED_TEST_D1_ID" ]] || { echo "Refusing unexpected TEST D1 UUID." >&2; exit 2; }
[[ "$PRODUCTION_D1_DATABASE_ID" == "$EXPECTED_PRODUCTION_D1_ID" ]] || { echo "Refusing unexpected Production D1 UUID." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" != "$PRODUCTION_D1_DATABASE_ID" ]] || { echo "Refusing Production database ID." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" != "$EXPECTED_QRIS_D1_ID" ]] || { echo "Refusing QRIS database ID." >&2; exit 2; }
[[ "$CONFIRM_TEST_D1_MIGRATION" == "APPLY_TEST_MIGRATION" ]] || { echo "Refusing missing TEST migration confirmation." >&2; exit 2; }

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
worker_dir="$(cd "$script_dir/.." && pwd)"
config_dir="$(mktemp -d "$worker_dir/.migrate-test.XXXXXX")"
# Wrangler resolves migrations_dir relative to the config file, so keep this
# temporary config in worker/ beside the real migrations/ directory.
config="$worker_dir/.wrangler-test-$(basename "$config_dir").toml"
cleanup() { rm -f "$config"; rm -rf "$config_dir"; }
trap cleanup EXIT INT TERM

cat > "$config" <<EOF
name = "berkah-pos-migrate-test"
main = "src/index.ts"
compatibility_date = "2026-12-17"

[[d1_databases]]
binding = "DB"
database_name = "$EXPECTED_TEST_D1_NAME"
database_id = "$EXPECTED_TEST_D1_ID"
migrations_dir = "$worker_dir/migrations"
EOF

cd "$worker_dir"
[[ "$(pwd)" == "$worker_dir" ]] || { echo "Unexpected TEST migration working directory." >&2; exit 2; }
[[ -d "$worker_dir/migrations" ]] || { echo "TEST migration directory not found: $worker_dir/migrations" >&2; exit 2; }
for migration in 0001_initial.sql 0002_email_outbox_delivery_metadata.sql 0003_midtrans_checkout.sql 0004_child3_config_admin.sql 0005_child04_payload_hash_refund_timestamp.sql; do
  [[ -f "$worker_dir/migrations/$migration" ]] || { echo "Missing TEST migration file: $worker_dir/migrations/$migration" >&2; exit 2; }
done
echo "TEST Wrangler config: $config"
echo "TEST Wrangler migrations directory: $worker_dir/migrations"
grep -F "migrations_dir = \"$worker_dir/migrations\"" "$config" >/dev/null
npx --yes wrangler@4.173.1 d1 migrations apply "$EXPECTED_TEST_D1_NAME" --config "$config" --remote --force

# 0004 retains the legacy HWID claims just long enough to hash them outside SQLite.
# This is resumable: deterministic audit IDs plus INSERT OR IGNORE prevent duplicates.
legacy_table_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$config" --remote --json --command "SELECT name FROM sqlite_schema WHERE type='table' AND name='hwid_claims';")"
if node - "$legacy_table_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (!sets.length || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not inspect legacy HWID claim table.");
}
process.exit(sets.flatMap((set) => set.results).some((row) => row.name === "hwid_claims") ? 0 : 1);
NODE
then
  legacy_claims_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$config" --remote --json --command "SELECT hwid,customer_id,claim_type,created_at FROM hwid_claims ORDER BY created_at,hwid;")"
  legacy_claim_sql="$config_dir/finalize-legacy-hwid-claims.sql"
  node "$script_dir/finalize-child3-legacy-hwid-claims.mjs" "$legacy_claims_json" > "$legacy_claim_sql"
  if [[ -s "$legacy_claim_sql" ]]; then
    npx --yes wrangler@4.173.1 d1 execute $EXPECTED_TEST_D1_NAME --config "$config" --remote --yes --file "$legacy_claim_sql"
  fi
  npx --yes wrangler@4.173.1 d1 execute $EXPECTED_TEST_D1_NAME --config "$config" --remote --command "DROP TABLE hwid_claims;"
fi

schema_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$config" --remote --json --command "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT GLOB '_cf_*' AND name<>'d1_migrations' ORDER BY name;")"
node - "$schema_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (!sets.length || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not verify TEST D1 final schema.");
}
const actual = sets.flatMap((set) => set.results).map((row) => row.name).sort();
const expected = [
  "admin_auth", "admin_sessions", "audit_log", "clock_recovery_tokens",
  "customers", "email_outbox", "licence_config", "licenses", "orders",
  "reminders_log", "verification_tokens", "webhook_events"
].sort();
if (JSON.stringify(actual) !== JSON.stringify(expected)) {
  throw new Error("TEST D1 final schema mismatch. Expected exactly 12 Child 3 tables; found: " + actual.join(", "));
}
console.log("TEST D1 final schema verified: exactly 12 application tables.");
NODE

migration_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$config" --remote --json --command "SELECT name FROM d1_migrations WHERE name IN ('0001_initial.sql','0002_email_outbox_delivery_metadata.sql','0003_midtrans_checkout.sql','0004_child3_config_admin.sql','0005_child04_payload_hash_refund_timestamp.sql') ORDER BY name;")"
node - "$migration_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (!sets.length || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not verify TEST D1 migration history.");
}
const actual = new Set(sets.flatMap((set) => set.results).map((row) => row.name));
for (const name of ["0001_initial.sql","0002_email_outbox_delivery_metadata.sql","0003_midtrans_checkout.sql","0004_child3_config_admin.sql","0005_child04_payload_hash_refund_timestamp.sql"]) {
  if (!actual.has(name)) throw new Error("TEST D1 migration history is missing " + name);
}
console.log("TEST D1 migration history verified: 0001 through 0005.");
NODE

columns_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$config" --remote --json --command "PRAGMA table_info(orders);")"
orders_sql_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$config" --remote --json --command "SELECT sql FROM sqlite_schema WHERE type='table' AND name='orders';")"
refund_index_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$config" --remote --json --command "SELECT sql FROM sqlite_schema WHERE type='index' AND name='idx_orders_refund_at';")"
node - "$columns_json" "$orders_sql_json" "$refund_index_json" <<'NODE'
const parseRows = (raw, label) => {
  const parsed = JSON.parse(raw ?? "");
  const sets = Array.isArray(parsed) ? parsed : [parsed];
  if (!sets.length || sets.some(set => set?.success === false || !Array.isArray(set?.results))) {
    throw new Error("Could not inspect TEST D1 " + label + ".");
  }
  return sets.flatMap(set => set.results);
};
const columns = new Set(parseRows(process.argv[2], "orders columns").map(row => row.name));
for (const name of ["order_payload_hash", "refund_at"]) {
  if (!columns.has(name)) throw new Error("TEST D1 is missing orders." + name + " from migration 0005.");
}
const tableRows = parseRows(process.argv[3], "orders table definition");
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
const indexes = parseRows(process.argv[4], "refund index");
if (indexes.length !== 1 || !/WHERE\s+refund_at\s+IS\s+NOT\s+NULL/i.test(indexes[0].sql ?? "")) {
  throw new Error("TEST D1 migration 0005 partial refund index is missing or incorrect.");
}
console.log("TEST D1 migration 0005 schema verified: both orders columns, SHA-256 CHECK, and partial refund index.");
NODE

config_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$config" --remote --json --command "SELECT trial_days,monthly_days,annual_days,grace_days,reminder_paid_days,reminder_trial_days,price_monthly,price_annual,hwid_reset_cooldown_days,verification_expiry_minutes,trial_enabled FROM licence_config WHERE id=1;")"
node - "$config_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
const rows = sets.flatMap((set) => set?.results ?? []);
if (rows.length !== 1) throw new Error("TEST licence_config singleton is missing.");
const row = rows[0];
const expected = {
  trial_days:7,monthly_days:30,annual_days:365,grace_days:3,
  reminder_paid_days:"[7,3,1,0]",reminder_trial_days:"[3,1,0]",
  price_monthly:99900,price_annual:999000,
  hwid_reset_cooldown_days:30,verification_expiry_minutes:30,trial_enabled:1
};
for (const [key,value] of Object.entries(expected)) {
  if (row[key] !== value) throw new Error("Unexpected TEST licence_config default: " + key);
}
console.log("TEST licence_config seed values verified.");
NODE

foreign_keys_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$config" --remote --json --command "PRAGMA foreign_key_check;")"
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

echo "TEST-only D1 migration and exact 12-table verification completed."
echo "Production D1, QRIS D1, Worker deployment, and secrets were not used or changed."
