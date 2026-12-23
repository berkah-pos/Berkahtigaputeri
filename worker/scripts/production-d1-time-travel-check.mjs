#!/usr/bin/env node
import { verifyProductionD1TimeTravel } from "./production-d1-rest.mjs";

async function main() {
  const result = await verifyProductionD1TimeTravel();
  console.log("Production D1 identity verified: " + result.database_name);
  console.log("Storage backend: production");
  console.log("D1 Time Travel: current bookmark retrieved successfully.");
  console.log("This check is read-only: no SQL, export, restore, migration, deployment or R2 request was made.");
  console.log("Retention depends on the Cloudflare Workers plan: 7 days on Free, 30 days on Paid.");
  console.log("The account plan and actual retained-history window are not inferred by this check.");
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : "Production D1 Time Travel check failed.");
  process.exitCode = 1;
});
