import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  formatBackupConfigDiagnostics,
  validateProductionBackupConfig
} from "./production-d1-backup.mjs";

const configPath = resolve(process.cwd(), "worker/wrangler.toml");
try {
  const config = await readFile(configPath, "utf8");
  const result = validateProductionBackupConfig(process.env, config);
  console.log(formatBackupConfigDiagnostics(result));
  if (result.missing.length || result.invalid.length) process.exitCode = 2;
} catch {
  console.error("Could not validate production backup configuration or worker/wrangler.toml.");
  process.exitCode = 2;
}
