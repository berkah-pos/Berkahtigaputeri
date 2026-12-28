import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const matrix = JSON.parse(
  fs.readFileSync(path.join(root, "docs/CHILD-07-ACCEPTANCE-MATRIX.json"), "utf8")
);
const report = fs.readFileSync(
  path.join(root, "docs/CHILD-07-ACCEPTANCE-REPORT.md"), "utf8"
);
let failed = false;
const fail = message => { console.error("FAIL: " + message); failed = true; };
const pass = message => console.log("PASS: " + message);

if (matrix.schema !== "berkah-pos-child07-acceptance/v3") fail("Unexpected matrix schema.");
else pass("Matrix schema is v3 with explicit evidence dimensions.");

if (!Array.isArray(matrix.scenarios) || matrix.scenarios.length !== 34) {
  fail("Expected exactly 34 scenario records.");
} else {
  const ids = matrix.scenarios.map(s => s.id);
  if (ids.some((id, index) => id !== index + 1)) fail("Scenario IDs must be contiguous 1–34.");
  else pass("34 contiguous scenario IDs validated.");
}

const requiredFields = [
  "requirement", "applicability", "repository_component", "steps",
  "data_or_test_vector", "expected_result", "evidence",
  "code_status", "acceptance_status", "notes", "evidence_dimensions"
];
for (const scenario of matrix.scenarios ?? []) {
  for (const field of requiredFields) {
    const value = scenario[field];
    if (value == null || value === "" || (Array.isArray(value) && value.length === 0)) {
      fail("Scenario " + scenario.id + " is missing " + field + ".");
    }
  }
  if (!["PASS", "PARTIAL", "FAIL", "NOT_RUN"].includes(scenario.code_status)) {
    fail("Scenario " + scenario.id + " has an invalid code_status.");
  }
  if (!["PASS", "FAIL", "BLOCKED"].includes(scenario.acceptance_status)) {
    fail("Scenario " + scenario.id + " has an invalid acceptance_status.");
  }
}

const dimensionFields = [
  "source_implementation", "unit_ci", "isolated_test", "deployed_staging",
  "staging_evidence_ref", "production", "signed_direct_apk",
  "android_developer_verification", "physical_devices"
];
const allowedDimensionValues = {
  source_implementation: ["PASS", "PARTIAL", "FAIL", "NOT_RUN"],
  unit_ci: ["PASS", "PARTIAL", "FAIL", "NOT_RUN"],
  isolated_test: ["PASS", "PARTIAL", "NOT_RUN", "NOT_EVIDENCED", "NOT_APPLICABLE"],
  deployed_staging: ["OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY", "NOT_APPLICABLE"],
  production: ["PASS", "BLOCKED", "OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY", "NOT_APPLICABLE"],
  signed_direct_apk: ["PASS", "BLOCKED", "NOT_APPLICABLE"],
  android_developer_verification: ["NOT_ASSESSED_PROMPT_11", "NOT_APPLICABLE"],
  physical_devices: ["NOT_PROVIDED", "NOT_APPLICABLE"]
};
for (const scenario of matrix.scenarios ?? []) {
  const dimensions = scenario.evidence_dimensions;
  if (!dimensions || dimensionFields.some(field => dimensions[field] == null || dimensions[field] === "")) {
    fail("Scenario " + scenario.id + " is missing an evidence dimension.");
    continue;
  }
  for (const [field, allowed] of Object.entries(allowedDimensionValues)) {
    if (!allowed.includes(dimensions[field])) fail("Scenario " + scenario.id + " has invalid " + field + " dimension.");
  }
  const needsStaging = /staging/i.test(scenario.applicability);
  if (needsStaging && (
    dimensions.deployed_staging !== "OWNER_CONFIRMED_COMPLETE_EVIDENCE_RECONCILIATION_ONLY" ||
    !String(dimensions.staging_evidence_ref).startsWith("https://github.com/")
  )) fail("Scenario " + scenario.id + " must preserve the owner-confirmed staging evidence reference.");
  if (!needsStaging && dimensions.deployed_staging !== "NOT_APPLICABLE") {
    fail("Scenario " + scenario.id + " must not inherit a staging status when staging is not applicable.");
  }
}

const codeCounts = (matrix.scenarios ?? []).reduce((counts, scenario) => {
  counts[scenario.code_status] = (counts[scenario.code_status] ?? 0) + 1;
  return counts;
}, {});
for (const key of ["PASS", "PARTIAL", "FAIL", "NOT_RUN"]) {
  if ((matrix.code_evidence_summary?.code_status_counts?.[key] ?? 0) !== (codeCounts[key] ?? 0)) {
    fail("Code status summary does not match records for " + key + ".");
  }
}
const acceptanceCounts = (matrix.scenarios ?? []).reduce((counts, scenario) => {
  counts[scenario.acceptance_status] = (counts[scenario.acceptance_status] ?? 0) + 1;
  return counts;
}, {});
for (const key of ["PASS", "FAIL", "BLOCKED"]) {
  if ((matrix.code_evidence_summary?.acceptance_status_counts?.[key] ?? 0) !== (acceptanceCounts[key] ?? 0)) {
    fail("Acceptance status summary does not match records for " + key + ".");
  }
}

const deviceIds = (matrix.physical_devices ?? []).map(device => device.id).sort();
if (JSON.stringify(deviceIds) !== JSON.stringify(["D1", "D2", "D3", "D4", "D5"])) {
  fail("Exactly five D1–D5 device slots are required.");
} else {
  if (matrix.physical_devices.some(device => device.status !== "BLOCKED")) {
    fail("A device slot cannot be promoted without physical-device evidence.");
  } else pass("Five physical-device slots validated and remain blocked.");
}

if (!Array.isArray(matrix.prerequisites) || matrix.prerequisites.length < 8) {
  fail("Production prerequisite register is incomplete.");
}
if (!Array.isArray(matrix.quality_gates) || matrix.quality_gates.length === 0) {
  fail("Quality-gate register is missing.");
}

if (matrix.release_decision === "GO LIVE") {
  if (matrix.scenarios.some(s => s.acceptance_status !== "PASS")) fail("GO LIVE requires all scenarios PASS.");
  if (matrix.prerequisites.some(p => p.status !== "PASS")) fail("GO LIVE requires all prerequisites PASS.");
  if (matrix.quality_gates.some(g => g.status !== "PASS")) fail("GO LIVE requires all quality gates PASS.");
} else {
  pass("Fail-closed decision is recorded: " + matrix.release_decision + ".");
}

if (!report.includes("NO-GO / BLOCKED") || !report.includes("34-scenario acceptance matrix")) {
  fail("Report must include the fail-closed decision and matrix section.");
}
const reportRows = report.match(/^\| (?:[1-9]|[12]\d|3[0-4]) \|/gm) ?? [];
if (reportRows.length !== 34) fail("Report must contain exactly 34 scenario table rows.");
else pass("Report contains 34 scenario table rows.");

if (!failed) console.log("PASS: Child 07 matrix and report validation completed.");
else process.exit(1);

// Temporary required-CI aggregate canary; validator behavior is unchanged.
