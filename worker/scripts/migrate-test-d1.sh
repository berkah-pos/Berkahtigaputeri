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
: "${CONFIRM_TEST_D1_MIGRATION:?Set CONFIRM_TEST_D1_MIGRATION=APPLY_TEST_POLICY_MIGRATION}"

[[ "$TEST_D1_DATABASE_NAME" == "$EXPECTED_TEST_D1_NAME" ]] || { echo "Refusing unexpected TEST D1 name." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" == "$EXPECTED_TEST_D1_ID" ]] || { echo "Refusing unexpected TEST D1 UUID." >&2; exit 2; }
[[ "$PRODUCTION_D1_DATABASE_ID" == "$EXPECTED_PRODUCTION_D1_ID" ]] || { echo "Refusing unexpected Production D1 UUID." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" != "$PRODUCTION_D1_DATABASE_ID" ]] || { echo "Refusing Production database ID." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" != "$EXPECTED_QRIS_D1_ID" ]] || { echo "Refusing QRIS database ID." >&2; exit 2; }
[[ "$CONFIRM_TEST_D1_MIGRATION" == "APPLY_TEST_POLICY_MIGRATION" ]] || { echo "Refusing missing TEST migration confirmation." >&2; exit 2; }

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
worker_dir="$(cd "$script_dir/.." && pwd)"
config_dir="$(mktemp -d "$worker_dir/.migrate-test.XXXXXX")"
migration_dir="$config_dir/migrations"
mkdir -p "$migration_dir"
# Keep 0006 staged for Production Wrangler. The TEST-only temporary overlay is
# the only migration directory that includes the policy revision schema.
config="$worker_dir/.wrangler-test-$(basename "$config_dir").toml"
cleanup() { rm -f "$config"; rm -rf "$config_dir"; }
trap cleanup EXIT INT TERM

cd "$worker_dir"
[[ "$(pwd)" == "$worker_dir" ]] || { echo "Unexpected TEST migration working directory." >&2; exit 2; }
[[ -d "$worker_dir/migrations" ]] || { echo "TEST migration directory not found: $worker_dir/migrations" >&2; exit 2; }
[[ -f "$worker_dir/staged-migrations/0006_immutable_policy_revisions.sql" ]] || {
  echo "Staged TEST policy migration 0006 is missing." >&2
  exit 2
}
[[ ! -f "$worker_dir/migrations/0006_immutable_policy_revisions.sql" ]] || {
  echo "Refusing ambiguous migration source: 0006 must remain staged outside the Production migration directory." >&2
  exit 2
}
for migration in 0001_initial.sql 0002_email_outbox_delivery_metadata.sql 0003_midtrans_checkout.sql 0004_child3_config_admin.sql 0005_child04_payload_hash_refund_timestamp.sql; do
  [[ -f "$worker_dir/migrations/$migration" ]] || { echo "Missing TEST base migration file: $worker_dir/migrations/$migration" >&2; exit 2; }
  cp "$worker_dir/migrations/$migration" "$migration_dir/$migration"
done
cp "$worker_dir/staged-migrations/0006_immutable_policy_revisions.sql" "$migration_dir/0006_immutable_policy_revisions.sql"
migration_dir_relative="$(basename "$config_dir")/migrations"

cat > "$config" <<EOF
name = "berkah-pos-migrate-test"
main = "src/index.ts"
compatibility_date = "2026-12-17"
workers_dev = false

[[d1_databases]]
binding = "DB"
database_name = "$EXPECTED_TEST_D1_NAME"
database_id = "$EXPECTED_TEST_D1_ID"
migrations_dir = "$migration_dir_relative"
EOF

echo "TEST Wrangler config: $config"
echo "TEST Wrangler migrations directory: $migration_dir"
grep -F "database_name = \"$EXPECTED_TEST_D1_NAME\"" "$config" >/dev/null
grep -F "database_id = \"$EXPECTED_TEST_D1_ID\"" "$config" >/dev/null
grep -F "migrations_dir = \"$migration_dir_relative\"" "$config" >/dev/null
! grep -Fq "$EXPECTED_PRODUCTION_D1_ID" "$config"
! grep -Fq "$EXPECTED_QRIS_D1_ID" "$config"
[[ "$(find "$migration_dir" -maxdepth 1 -type f -name '*.sql' | wc -l | tr -d ' ')" == "6" ]]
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
migration_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$config" --remote --json --command "SELECT name FROM d1_migrations ORDER BY name;")"
policy_schema_objects_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$config" --remote --json --command "SELECT type,name,sql FROM sqlite_schema WHERE name GLOB 'policy_*' OR name GLOB 'idx_policy_*' ORDER BY type,name;")"
columns_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$config" --remote --json --command "PRAGMA table_info(orders);")"
orders_sql_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$config" --remote --json --command "SELECT sql FROM sqlite_schema WHERE type='table' AND name='orders';")"
refund_index_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$config" --remote --json --command "SELECT sql FROM sqlite_schema WHERE type='index' AND name='idx_orders_refund_at';")"
config_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$config" --remote --json --command "SELECT trial_days,monthly_days,annual_days,grace_days,reminder_paid_days,reminder_trial_days,price_monthly,price_annual,hwid_reset_cooldown_days,verification_expiry_minutes,trial_enabled FROM licence_config WHERE id=1;")"
foreign_keys_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_TEST_D1_NAME" --config "$config" --remote --json --command "PRAGMA foreign_key_check;")"

printf '%s' "$schema_json" > "$config_dir/schema.json"
printf '%s' "$migration_json" > "$config_dir/migrations.json"
printf '%s' "$policy_schema_objects_json" > "$config_dir/policy-schema-objects.json"
printf '%s' "$columns_json" > "$config_dir/orders-columns.json"
printf '%s' "$orders_sql_json" > "$config_dir/orders-definition.json"
printf '%s' "$refund_index_json" > "$config_dir/refund-index.json"
printf '%s' "$config_json" > "$config_dir/licence-config.json"
printf '%s' "$foreign_keys_json" > "$config_dir/foreign-keys.json"

node "$script_dir/validate-test-d1-policy-schema.mjs" "$config_dir"

echo "TEST-only D1 migration 0001–0006 and exact policy-15-table verification completed."
echo "Production D1, QRIS D1, Worker deployment, and secrets were not used or changed."
