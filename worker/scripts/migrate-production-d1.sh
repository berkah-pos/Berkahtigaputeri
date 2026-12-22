#!/usr/bin/env bash
set -euo pipefail
umask 077

readonly EXPECTED_PRODUCTION_D1_NAME="berkah-pos-licensing-prod"
readonly EXPECTED_PRODUCTION_D1_ID="bb2eb170-a0e0-4efa-b29f-3b1ed61f029c"
readonly EXPECTED_TEST_D1_ID="c482177c-fcbf-4082-abcc-f8e868a4347b"
readonly EXPECTED_QRIS_D1_ID="3ec94ad0-ed54-413c-82a8-3bc274e68b81"

: "\${PRODUCTION_D1_DATABASE_NAME:?Set PRODUCTION_D1_DATABASE_NAME}"
: "\${PRODUCTION_D1_DATABASE_ID:?Set PRODUCTION_D1_DATABASE_ID}"
: "\${TEST_D1_DATABASE_ID:?Set TEST_D1_DATABASE_ID}"
: "\${CONFIRM_PRODUCTION_D1_MIGRATION:?Set CONFIRM_PRODUCTION_D1_MIGRATION=APPLY_PRODUCTION_MIGRATION}"

[[ "$PRODUCTION_D1_DATABASE_NAME" == "$EXPECTED_PRODUCTION_D1_NAME" ]] || { echo "Refusing unexpected Production D1 name." >&2; exit 2; }
[[ "$PRODUCTION_D1_DATABASE_ID" == "$EXPECTED_PRODUCTION_D1_ID" ]] || { echo "Refusing unexpected Production D1 UUID." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" == "$EXPECTED_TEST_D1_ID" ]] || { echo "Refusing unexpected TEST D1 UUID." >&2; exit 2; }
[[ "$PRODUCTION_D1_DATABASE_ID" != "$TEST_D1_DATABASE_ID" ]] || { echo "Refusing TEST database ID for Production migration." >&2; exit 2; }
[[ "$PRODUCTION_D1_DATABASE_ID" != "$EXPECTED_QRIS_D1_ID" ]] || { echo "Refusing QRIS database ID." >&2; exit 2; }
[[ "$CONFIRM_PRODUCTION_D1_MIGRATION" == "APPLY_PRODUCTION_MIGRATION" ]] || { echo "Refusing missing Production migration confirmation." >&2; exit 2; }

script_dir="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
worker_dir="$(cd "$script_dir/.." && pwd)"
config="$worker_dir/wrangler.toml"
finalizer_dir="$(mktemp -d "$worker_dir/.finalize-production.XXXXXX")"
cleanup() { rm -rf "$finalizer_dir"; }
trap cleanup EXIT INT TERM
[[ -f "$config" ]] || { echo "Production Wrangler config not found." >&2; exit 2; }

[[ "$(grep -c '^\[\[d1_databases\]\]$' "$config")" -eq 1 ]] || { echo "Expected exactly one Production D1 binding." >&2; exit 2; }
grep -Fq "database_name = \"$EXPECTED_PRODUCTION_D1_NAME\"" "$config" || { echo "Production database name mismatch." >&2; exit 2; }
grep -Fq "database_id = \"$EXPECTED_PRODUCTION_D1_ID\"" "$config" || { echo "Production database UUID mismatch." >&2; exit 2; }
! grep -Fq "$EXPECTED_TEST_D1_ID" "$config" || { echo "TEST UUID must not appear in Production config." >&2; exit 2; }
! grep -Fq "$EXPECTED_QRIS_D1_ID" "$config" || { echo "QRIS UUID must not appear in Production config." >&2; exit 2; }

cd "$worker_dir"
npx --yes wrangler@4.173.1 d1 migrations apply "$EXPECTED_PRODUCTION_D1_NAME" --remote --config "$config" --force

# 0004 retains the legacy HWID claims just long enough to hash them outside SQLite.
# This is resumable: deterministic audit IDs plus INSERT OR IGNORE prevent duplicates.
legacy_table_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_PRODUCTION_D1_NAME" --config "$config" --remote --json --command "SELECT name FROM sqlite_schema WHERE type='table' AND name='hwid_claims';")"
if node - "$legacy_table_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (!sets.length || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not inspect legacy HWID claim table.");
}
process.exit(sets.flatMap((set) => set.results).some((row) => row.name === "hwid_claims") ? 0 : 1);
NODE
then
  legacy_claims_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_PRODUCTION_D1_NAME" --config "$config" --remote --json --command "SELECT hwid,customer_id,claim_type,created_at FROM hwid_claims ORDER BY created_at,hwid;")"
  legacy_claim_sql="$finalizer_dir/finalize-legacy-hwid-claims.sql"
  node "$script_dir/finalize-child3-legacy-hwid-claims.mjs" "$legacy_claims_json" > "$legacy_claim_sql"
  if [[ -s "$legacy_claim_sql" ]]; then
    npx --yes wrangler@4.173.1 d1 execute $EXPECTED_PRODUCTION_D1_NAME --config "$config" --remote --yes --file "$legacy_claim_sql"
  fi
  npx --yes wrangler@4.173.1 d1 execute $EXPECTED_PRODUCTION_D1_NAME --config "$config" --remote --command "DROP TABLE hwid_claims;"
fi

schema_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_PRODUCTION_D1_NAME" --config "$config" --remote --json --command "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT GLOB '_cf_*' AND name<>'d1_migrations' ORDER BY name;")"
node - "$schema_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (!sets.length || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not verify Production D1 final schema.");
}
const actual = sets.flatMap((set) => set.results).map((row) => row.name).sort();
const expected = [
  "admin_auth", "admin_sessions", "audit_log", "clock_recovery_tokens",
  "customers", "email_outbox", "licence_config", "licenses", "orders",
  "reminders_log", "verification_tokens", "webhook_events"
].sort();
if (JSON.stringify(actual) !== JSON.stringify(expected)) {
  throw new Error("Production D1 final schema mismatch. Expected exactly 12 Child 3 tables; found: " + actual.join(", "));
}
console.log("Production D1 final schema verified: exactly 12 application tables.");
NODE

migration_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_PRODUCTION_D1_NAME" --config "$config" --remote --json --command "SELECT name FROM d1_migrations WHERE name IN ('0001_initial.sql','0002_email_outbox_delivery_metadata.sql','0003_midtrans_checkout.sql','0004_child3_config_admin.sql','0005_child04_payload_hash_refund_timestamp.sql') ORDER BY name;")"
node - "$migration_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (!sets.length || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not verify Production D1 migration history.");
}
const actual = new Set(sets.flatMap((set) => set.results).map((row) => row.name));
for (const name of ["0001_initial.sql","0002_email_outbox_delivery_metadata.sql","0003_midtrans_checkout.sql","0004_child3_config_admin.sql","0005_child04_payload_hash_refund_timestamp.sql"]) {
  if (!actual.has(name)) throw new Error("Production D1 migration history is missing " + name);
}
console.log("Production D1 migration history verified: 0001 through 0005.");
NODE

config_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_PRODUCTION_D1_NAME" --config "$config" --remote --json --command "SELECT trial_days,monthly_days,annual_days,grace_days,reminder_paid_days,reminder_trial_days,price_monthly,price_annual,hwid_reset_cooldown_days,verification_expiry_minutes,trial_enabled FROM licence_config WHERE id=1;")"
node - "$config_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
const rows = sets.flatMap((set) => set?.results ?? []);
if (rows.length !== 1) throw new Error("Production licence_config singleton is missing.");
const row = rows[0];
const expected = {
  trial_days:7,monthly_days:30,annual_days:365,grace_days:3,
  reminder_paid_days:"[7,3,1,0]",reminder_trial_days:"[3,1,0]",
  price_monthly:99900,price_annual:999000,
  hwid_reset_cooldown_days:30,verification_expiry_minutes:30,trial_enabled:1
};
for (const [key,value] of Object.entries(expected)) {
  if (row[key] !== value) throw new Error("Unexpected Production licence_config default: " + key);
}
console.log("Production licence_config seed values verified.");
NODE

foreign_keys_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_PRODUCTION_D1_NAME" --config "$config" --remote --json --command "PRAGMA foreign_key_check;")"
node - "$foreign_keys_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (!sets.length || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not verify Production D1 foreign keys.");
}
const violations = sets.flatMap((set) => set.results);
if (violations.length) throw new Error("Production D1 has foreign-key violations: " + JSON.stringify(violations));
console.log("Production D1 foreign-key check passed: zero violations.");
NODE

echo "Production D1 migration and exact 12-table verification completed."
echo "TEST D1 and QRIS D1 were not targeted. This script does not deploy the Worker or change secrets."
