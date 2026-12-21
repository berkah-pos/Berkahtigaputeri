import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const matrixPath = path.join(root, "docs", "CHILD-07-ACCEPTANCE-MATRIX.json");
const reportPath = path.join(root, "docs", "CHILD-07-ACCEPTANCE-REPORT.md");
const matrix = JSON.parse(await readFile(matrixPath, "utf8"));
const report = await readFile(reportPath, "utf8");

if (matrix.schema !== "berkah-pos-child07-acceptance/v1") {
  throw new Error("Unsupported Child 07 acceptance matrix schema.");
}
if (matrix.release_decision !== "BLOCKED") {
  throw new Error("Release decision must remain BLOCKED while acceptance evidence is incomplete.");
}
if (!Array.isArray(matrix.scenarios) || matrix.scenarios.length !== 34) {
  throw new Error("Child 07 must contain exactly 34 scenarios.");
}
const ids = matrix.scenarios.map(row => row.id).sort((a,b)=>a-b);
if (ids.some((id,index)=>id !== index+1)) {
  throw new Error("Scenario IDs must be unique and contiguous from 1 through 34.");
}
const validStatuses = new Set(["PASS","FAIL","BLOCKED"]);
const validCodeStatuses = new Set(["PASS","PARTIAL","NOT_RUN"]);
for (const row of matrix.scenarios) {
  if (!validStatuses.has(row.status)) throw new Error("Invalid acceptance status for scenario " + row.id);
  if (!validCodeStatuses.has(row.code)) throw new Error("Invalid code evidence status for scenario " + row.id);
  if (row.status === "PASS" && (!Array.isArray(row.acceptance_evidence) || row.acceptance_evidence.length === 0)) {
    throw new Error("Scenario " + row.id + " cannot PASS without physical/staging acceptance evidence.");
  }
  if (!Array.isArray(row.evidence) || !row.blocker) {
    throw new Error("Scenario " + row.id + " must include evidence and an explicit blocker.");
  }
}
if (!Array.isArray(matrix.prerequisites) || matrix.prerequisites.length < 7) {
  throw new Error("Required Production prerequisite register is incomplete.");
}
const missingPrerequisites = matrix.prerequisites.filter(p => p.status !== "PASS");
if (missingPrerequisites.length && matrix.release_decision === "GO LIVE") {
  throw new Error("GO LIVE is prohibited while Production prerequisites remain incomplete.");
}
if (!Array.isArray(matrix.physical_devices) || matrix.physical_devices.length !== 5) {
  throw new Error("Five physical-device evidence slots D1-D5 are required.");
}
if (matrix.physical_devices.some(d => d.status !== "PASS")) {
  if (!report.includes("BLOCKED — NO GO LIVE")) throw new Error("Report must disclose the BLOCKED release decision.");
}
if (!report.includes("## Required 34-scenario acceptance matrix") ||
    !report.includes("## Production prerequisites") ||
    !report.includes("## Anti-clock disclosure")) {
  throw new Error("Required Child 07 report sections are missing.");
}
for (let id=1; id<=34; id++) {
  if (!report.includes("| " + id + " |")) throw new Error("Markdown report is missing scenario " + id);
}
console.log("PASS: exactly 34 scenario records validated.");
console.log("PASS: 5 physical-device evidence slots validated.");
console.log("PASS: Production prerequisite register present.");
console.log("PASS: GO LIVE is fail-closed; current decision remains BLOCKED.");
