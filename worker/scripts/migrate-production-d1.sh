#!/usr/bin/env bash
set -euo pipefail
umask 077

readonly EXPECTED_PRODUCTION_D1_NAME="berkah-pos-licensing-prod"
readonly EXPECTED_PRODUCTION_D1_ID="bb2eb170-a0e0-4efa-b29f-3b1ed61f029c"
readonly EXPECTED_TEST_D1_ID="c482177c-fcbf-4082-abcc-f8e868a4347b"
readonly EXPECTED_QRIS_D1_NAME="berkah-pos-qris"
readonly EXPECTED_QRIS_D1_ID="3ec94ad0-ed54-413c-82a8-3bc274e68b81"

: "${PRODUCTION_D1_DATABASE_NAME:?Set PRODUCTION_D1_DATABASE_NAME}"
: "${PRODUCTION_D1_DATABASE_ID:?Set PRODUCTION_D1_DATABASE_ID}"
: "${TEST_D1_DATABASE_ID:?Set TEST_D1_DATABASE_ID}"

[[ "$PRODUCTION_D1_DATABASE_NAME" == "$EXPECTED_PRODUCTION_D1_NAME" ]] || { echo "Refusing unexpected Production D1 name." >&2; exit 2; }
[[ "$PRODUCTION_D1_DATABASE_ID" == "$EXPECTED_PRODUCTION_D1_ID" ]] || { echo "Refusing unexpected Production D1 UUID." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" == "$EXPECTED_TEST_D1_ID" ]] || { echo "Refusing unexpected TEST D1 UUID." >&2; exit 2; }
[[ "$PRODUCTION_D1_DATABASE_ID" != "$TEST_D1_DATABASE_ID" ]] || { echo "Refusing TEST database ID for Production migration." >&2; exit 2; }
[[ "$PRODUCTION_D1_DATABASE_ID" != "$EXPECTED_QRIS_D1_ID" ]] || { echo "Refusing QRIS database ID." >&2; exit 2; }

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
worker_dir="$(cd "$script_dir/.." && pwd)"
config="$worker_dir/wrangler.toml"
[[ -f "$config" ]] || { echo "Production Wrangler config not found." >&2; exit 2; }

# Refuse ambiguity: the public Worker config must contain exactly one D1
# binding, and it must be the pinned licensing Production database.
[[ "$(grep -c '^\[\[d1_databases\]\]$' "$config")" -eq 1 ]] || { echo "Expected exactly one Production D1 binding." >&2; exit 2; }
grep -Fq "database_name = \"$EXPECTED_PRODUCTION_D1_NAME\"" "$config" || { echo "Production database name mismatch in Wrangler config." >&2; exit 2; }
grep -Fq "database_id = \"$EXPECTED_PRODUCTION_D1_ID\"" "$config" || { echo "Production database UUID mismatch in Wrangler config." >&2; exit 2; }
! grep -Fq "$EXPECTED_TEST_D1_ID" "$config" || { echo "TEST UUID must not appear in the public Worker config." >&2; exit 2; }
! grep -Fq "$EXPECTED_QRIS_D1_ID" "$config" || { echo "QRIS UUID must not appear in the public Worker config." >&2; exit 2; }
! grep -Fq "$EXPECTED_QRIS_D1_NAME" "$config" || { echo "QRIS database must not appear in the public Worker config." >&2; exit 2; }

cd "$worker_dir"

# Interactive local use keeps Wrangler's native confirmation prompt. The
# non-interactive CI path requires the exact owner confirmation string before
# using --force; the workflow separately gates the same string at dispatch.
if [[ -n "${CONFIRM_PRODUCTION_D1_MIGRATION:-}" ]]; then
  [[ "$CONFIRM_PRODUCTION_D1_MIGRATION" == "APPLY_PRODUCTION_MIGRATION" ]] || {
    echo "Refusing invalid Production migration confirmation." >&2
    exit 2
  }
  npx --yes wrangler@4.173.1 d1 migrations apply "$EXPECTED_PRODUCTION_D1_NAME" --remote --config "$config" --force
else
  npx --yes wrangler@4.173.1 d1 migrations apply "$EXPECTED_PRODUCTION_D1_NAME" --remote --config "$config"
fi

schema_sql="SELECT name FROM sqlite_schema WHERE type='table' AND name IN ('customers','orders','licenses','verification_tokens','reminders_log','audit_log','licence_config','admin_auth','webhook_events','admin_sessions','email_outbox','clock_recovery_tokens') ORDER BY name;"
schema_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_PRODUCTION_D1_NAME" --config "$config" --remote --json --command "$schema_sql")"
node - "$schema_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (sets.length === 0 || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not verify Production D1 schema.");
}
const actual = sets.flatMap((set) => set.results).map((row) => row.name).sort();
const expected = ["admin_auth", "admin_sessions", "audit_log", "clock_recovery_tokens", "customers", "email_outbox", "licence_config", "licenses", "orders", "reminders_log", "verification_tokens", "webhook_events"].sort();
if (JSON.stringify(actual) !== JSON.stringify(expected)) {
  throw new Error(`Production D1 schema mismatch. Expected ${expected.join(", ")}; found ${actual.join(", ")}.`);
}
console.log("Production D1 schema verified: all twelve Child 3 licensing tables exist.");
NODE

outbox_columns_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_PRODUCTION_D1_NAME" --config "$config" --remote --json --command "PRAGMA table_info(email_outbox);")"
node - "$outbox_columns_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (sets.length === 0 || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) throw new Error("Could not verify PRODUCTION email_outbox columns.");
const columns = new Set(sets.flatMap((set) => set.results).map((row) => row.name));
for (const name of ["trial_verification_id", "template_variables_json"]) if (!columns.has(name)) throw new Error("PRODUCTION email_outbox is missing " + name + ".");
console.log("PRODUCTION email_outbox metadata columns verified.");
NODE

outbox_foreign_keys_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_PRODUCTION_D1_NAME" --config "$config" --remote --json --command "PRAGMA foreign_key_list(email_outbox);")"
node - "$outbox_foreign_keys_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (sets.length === 0 || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) throw new Error("Could not verify PRODUCTION email_outbox foreign keys.");
const rows = sets.flatMap((set) => set.results);
if (!rows.some((row) => row.table === "verification_tokens" && row.from === "trial_verification_id")) throw new Error("PRODUCTION email_outbox trial-verification foreign key is missing.");
console.log("PRODUCTION email_outbox trial-verification foreign key verified.");
NODE
foreign_keys_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_PRODUCTION_D1_NAME" --config "$config" --remote --json --command "PRAGMA foreign_key_check;")"
node - "$foreign_keys_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (sets.length === 0 || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not verify Production D1 foreign-key results.");
}
const violations = sets.flatMap((set) => set.results);
if (violations.length !== 0) throw new Error(`Production D1 has ${violations.length} foreign-key violation(s).`);
console.log("Production D1 foreign-key check passed: zero violations.");
NODE

migration_json="$(npx --yes wrangler@4.173.1 d1 execute "$EXPECTED_PRODUCTION_D1_NAME" --config "$config" --remote --json --command "SELECT name FROM d1_migrations WHERE name IN ('0001_initial.sql','0002_email_outbox_delivery_metadata.sql','0003_midtrans_checkout.sql','0004_child3_p0_schema.sql') ORDER BY name;")"
node - "$migration_json" <<'NODE'
const parsed = JSON.parse(process.argv[2] ?? "");
const sets = Array.isArray(parsed) ? parsed : [parsed];
if (sets.length === 0 || sets.some((set) => set?.success === false || !Array.isArray(set?.results))) {
  throw new Error("Could not verify Production D1 migration history.");
}
const rows = sets.flatMap((set) => set.results);
const expected = ["0001_initial.sql", "0002_email_outbox_delivery_metadata.sql", "0003_midtrans_checkout.sql", "0004_child3_p0_schema.sql"];
const actual = new Set(rows.map((row) => row.name));
for (const name of expected) {
  if (!actual.has(name)) throw new Error("Production D1 migration history is missing " + name + ".");
}
console.log("Production D1 migration history verified: Child 1, Child 3 and Child 4 migrations are recorded.");
NODE

echo "Production-only D1 migration and schema verification completed."
echo "No TEST or QRIS database binding was used; no Worker deployment was performed."
