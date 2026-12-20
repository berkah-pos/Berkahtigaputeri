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

schema_sql="SELECT name FROM sqlite_schema WHERE type='table' AND name IN ('customers','orders','licenses','verification_tokens','reminders_log','audit_log','licence_config','admin_auth','webhook_events','admin_sessions','email_outbox','clock_recovery_tokens') ORDER BY name;"
schema_json="$(npx --yes wrangler@4.173.1 d1 execute "$TEST_D1_DATABASE_NAME" --config "$config" --remote --json --command "$schema_sql")"
node - "$schema_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (sets.length === 0 || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not verify TEST D1 schema.");
}
const actual = sets.flatMap((set) => set.results).map((row) => row.name).sort();
const expected = ["admin_auth", "admin_sessions", "audit_log", "clock_recovery_tokens", "customers", "email_outbox", "licence_config", "licenses", "orders", "reminders_log", "verification_tokens", "webhook_events"].sort();
if (JSON.stringify(actual) !== JSON.stringify(expected)) {
  throw new Error(`TEST D1 schema mismatch. Expected ${expected.join(", ")}; found ${actual.join(", ")}.`);
}
console.log("TEST D1 schema verified: all twelve Child 3 licensing tables exist.");
NODE

outbox_columns_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$config" --remote --json --command "PRAGMA table_info(email_outbox);")"
node - "$outbox_columns_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (sets.length === 0 || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) throw new Error("Could not verify TEST email_outbox columns.");
const columns = new Set(sets.flatMap((set) => set.results).map((row) => row.name));
for (const name of ["trial_verification_id", "template_variables_json"]) if (!columns.has(name)) throw new Error("TEST email_outbox is missing " + name + ".");
console.log("TEST email_outbox metadata columns verified.");
NODE

outbox_foreign_keys_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$config" --remote --json --command "PRAGMA foreign_key_list(email_outbox);")"
node - "$outbox_foreign_keys_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (sets.length === 0 || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) throw new Error("Could not verify TEST email_outbox foreign keys.");
const rows = sets.flatMap((set) => set.results);
if (!rows.some((row) => row.table === "verification_tokens" && row.from === "trial_verification_id")) throw new Error("TEST email_outbox trial-verification foreign key is missing.");
console.log("TEST email_outbox trial-verification foreign key verified.");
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

migration_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$config" --remote --json --command "SELECT name FROM d1_migrations WHERE name IN ('0001_initial.sql','0002_email_outbox_delivery_metadata.sql','0003_midtrans_checkout.sql','0004_child3_p0_schema.sql') ORDER BY name;")"
node - "$migration_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (sets.length === 0 || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not verify TEST D1 migration history.");
}
const actual = new Set(sets.flatMap((set) => set.results).map((row) => row.name));
for (const name of ["0001_initial.sql", "0002_email_outbox_delivery_metadata.sql", "0003_midtrans_checkout.sql", "0004_child3_p0_schema.sql"]) {
  if (!actual.has(name)) throw new Error("TEST D1 migration history is missing " + name + ".");
}
console.log("TEST D1 migration history verified: Child 1, Child 3 and Child 4 migrations are recorded.");
NODE

echo "TEST-only D1 migration and schema verification completed."
echo "Production D1 and public Worker routes were not used by this script."
