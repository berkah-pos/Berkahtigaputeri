#!/usr/bin/env bash
set -euo pipefail
: "\${TEST_D1_DATABASE_NAME:?Set a separate TEST D1 database name}"
: "\${TEST_D1_DATABASE_ID:?Set TEST_D1_DATABASE_ID}"
: "\${PRODUCTION_D1_DATABASE_ID:?Set PRODUCTION_D1_DATABASE_ID}"
: "\${AGE_IDENTITY_FILE:?Set owner-vault age identity path}"
: "\${ENCRYPTED_BACKUP:?Set retained encrypted backup path}"
[[ "$TEST_D1_DATABASE_NAME" =~ [Tt][Ee][Ss][Tt] ]] || { echo "Refusing non-TEST database name." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" != "$PRODUCTION_D1_DATABASE_ID" ]] || { echo "Refusing Production database ID." >&2; exit 2; }
[[ "$TEST_D1_DATABASE_ID" != "00000000-0000-0000-0000-000000000000" ]] || { echo "Refusing placeholder database ID." >&2; exit 2; }
[[ -f "$AGE_IDENTITY_FILE" && -f "$ENCRYPTED_BACKUP" ]] || { echo "Restore input missing." >&2; exit 2; }
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
age --decrypt --identity "$AGE_IDENTITY_FILE" --output "$tmp" "$ENCRYPTED_BACKUP"
test -s "$tmp"
npx --yes wrangler@4.173.1 d1 execute "$TEST_D1_DATABASE_NAME" --remote --file "$tmp"
echo "SQL applied to TEST D1 only; run documented integrity/count and signature checks before marking restore successful."
