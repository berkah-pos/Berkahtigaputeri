#!/usr/bin/env bash
set -euo pipefail
umask 077

readonly EXPECTED_TEST_D1_NAME="berkah-pos-licensing-test"
readonly EXPECTED_TEST_D1_ID="c482177c-fcbf-4082-abcc-f8e868a4347b"
readonly EXPECTED_PRODUCTION_D1_ID="bb2eb170-a0e0-4efa-b29f-3b1ed61f029c"

: "${TEST_D1_DATABASE_NAME:?Set TEST_D1_DATABASE_NAME}"
: "${TEST_D1_DATABASE_ID:?Set TEST_D1_DATABASE_ID}"
: "${PRODUCTION_D1_DATABASE_ID:?Set PRODUCTION_D1_DATABASE_ID}"

[[ "$TEST_D1_DATABASE_NAME" == "$EXPECTED_TEST_D1_NAME" ]] || { echo "Refusing unexpected TEST D1 name." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" == "$EXPECTED_TEST_D1_ID" ]] || { echo "Refusing unexpected TEST D1 UUID." >&2; exit 2; }
[[ "$PRODUCTION_D1_DATABASE_ID" == "$EXPECTED_PRODUCTION_D1_ID" ]] || { echo "Refusing unexpected Production D1 UUID." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" != "$PRODUCTION_D1_DATABASE_ID" ]] || { echo "Refusing Production database ID." >&2; exit 2; }

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
worker_dir="$(cd "$script_dir/.." && pwd)"
config_dir="$(mktemp -d "$worker_dir/.migrate-test.XXXXXX")"
config="$config_dir/wrangler.toml"
cleanup() { rm -rf "$config_dir"; }
trap cleanup EXIT INT TERM

cat > "$config" <<EOF
name = "berkah-pos-migrate-test"
main = "../src/index.ts"
compatibility_date = "2026-12-17"

[[d1_databases]]
binding = "DB"
database_name = "$TEST_D1_DATABASE_NAME"
database_id = "$TEST_D1_DATABASE_ID"
migrations_dir = "../migrations"
EOF

cd "$worker_dir"
npx --yes wrangler@4.173.1 d1 migrations apply "$TEST_D1_DATABASE_NAME" --config "$config" --remote --force

schema_sql="SELECT name FROM sqlite_schema WHERE type='table' AND name IN ('customers','orders','licenses','hwid_claims','trial_verifications','email_outbox','reminders','request_rate_limit_events','receipt_tokens') ORDER BY name;"
schema_json="$(npx --yes wrangler@4.173.1 d1 execute "$TEST_D1_DATABASE_NAME" --config "$config" --remote --json --command "$schema_sql")"
node - "$schema_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (sets.length === 0 || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not verify TEST D1 schema.");
}
const actual = sets.flatMap((set) => set.results).map((row) => row.name).sort();
const expected = ["customers", "email_outbox", "hwid_claims", "licenses", "orders", "receipt_tokens", "reminders", "request_rate_limit_events", "trial_verifications"].sort();
if (JSON.stringify(actual) !== JSON.stringify(expected)) {
  throw new Error(`TEST D1 schema mismatch. Expected ${expected.join(", ")}; found ${actual.join(", ")}.`);
}
console.log("TEST D1 schema verified: all eight licensing tables exist.");
NODE

foreign_keys_json="$(npx --yes wrangler@4.173.1 d1 execute "$TEST_D1_DATABASE_NAME" --config "$config" --remote --json --command "PRAGMA foreign_key_check;")"
node - "$foreign_keys_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (sets.length === 0 || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not verify TEST D1 foreign-key results.");
}
const violations = sets.flatMap((set) => set.results);
if (violations.length !== 0) throw new Error(`TEST D1 has ${violations.length} foreign-key violation(s).`);
console.log("TEST D1 foreign-key check passed: zero violations.");
NODE


migration_json="$(npx --yes wrangler@4.173.1 d1 execute "$TEST_D1_DATABASE_NAME" --config "$config" --remote --json --command "SELECT name FROM d1_migrations WHERE name IN ('0001_initial.sql','0002_midtrans_checkout.sql') ORDER BY name;")"
node - "$migration_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (sets.length === 0 || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not verify TEST D1 migration history.");
}
const actual = sets.flatMap((set) => set.results).map((row) => row.name).sort();
const expected = ["0001_initial.sql", "0002_midtrans_checkout.sql"];
if (JSON.stringify(actual) !== JSON.stringify(expected)) {
  throw new Error("TEST D1 migration history does not contain both Child 3 and Child 4 migrations.");
}
console.log("TEST D1 migration history verified: Child 3 and Child 4 migrations are recorded.");
NODE

echo "TEST-only D1 migration and schema verification completed."
echo "Production D1 and public Worker routes were not used by this script."
