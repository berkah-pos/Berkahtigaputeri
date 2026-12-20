import { createHash } from "node:crypto";

function sqlString(value) {
  return "'" + String(value).replace(/'/g, "''") + "'";
}
function hash(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}
function parseResults(value) {
  const parsed = JSON.parse(value ?? "");
  const sets = Array.isArray(parsed) ? parsed : [parsed];
  for (const set of sets) {
    if (set?.success === false || !Array.isArray(set?.results)) {
      throw new Error("Legacy HWID claim query did not return a successful D1 result.");
    }
  }
  return sets.flatMap(set => set.results);
}

const rows = parseResults(process.argv[2]);
const statements = [];
for (const row of rows) {
  if (typeof row.hwid !== "string" || !/^[0-9a-f]{64}$/.test(row.hwid) ||
      typeof row.customer_id !== "string" || typeof row.created_at !== "string" ||
      !["TRIAL_ISSUED","OWNER_RESET_BINDING"].includes(row.claim_type)) {
    throw new Error("Legacy HWID claim row is malformed; refusing to drop legacy claim table.");
  }
  const action = row.claim_type === "TRIAL_ISSUED" ? "TRIAL_ISSUED" : "HWID_RESET";
  const subjectHash = hash(row.hwid);
  const id = "LEGACY-HWID-CLAIM:" + hash(
    row.hwid + "|" + row.customer_id + "|" + row.claim_type + "|" + row.created_at
  );
  statements.push(
    "INSERT OR IGNORE INTO audit_log(" +
    "id,actor_type,actor_id,action,target_type,target_id,subject_hwid_hash,created_at" +
    ") VALUES(" +
    [
      sqlString(id), "'SYSTEM'", sqlString(row.customer_id), sqlString(action),
      "'HWID'", sqlString(row.customer_id), sqlString(subjectHash), sqlString(row.created_at)
    ].join(",") +
    ");"
  );
}
process.stdout.write(statements.join("\n") + (statements.length ? "\n" : ""));
