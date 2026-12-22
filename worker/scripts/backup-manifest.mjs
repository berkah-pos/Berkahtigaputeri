import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import {
  APPLICATION_TABLES,
  PRODUCTION_D1,
  REQUIRED_MIGRATIONS,
  TEST_D1
} from "./production-d1-backup.mjs";

const EXPECTED_TABLES = [...APPLICATION_TABLES].sort();
const EXPECTED_MIGRATIONS = [...REQUIRED_MIGRATIONS];

function exactSortedSet(actual, expected) {
  return Array.isArray(actual) &&
    JSON.stringify([...actual].sort()) === JSON.stringify([...expected].sort());
}

export function validateBackupManifest(manifest, encryptedSha256) {
  if (!manifest || manifest.version !== 1) {
    throw new Error("Unsupported or missing encrypted backup manifest version.");
  }

  const productionSource =
    manifest.database_name === PRODUCTION_D1.name &&
    manifest.database_id === PRODUCTION_D1.id;
  const testSource =
    manifest.database_name === TEST_D1.name &&
    manifest.database_id === TEST_D1.id;
  if (!productionSource && !testSource) {
    throw new Error("Backup manifest source is not the approved Production or TEST licensing D1.");
  }

  if (!exactSortedSet(Object.keys(manifest.tables ?? {}), EXPECTED_TABLES)) {
    throw new Error("Backup manifest does not contain exactly the approved 12 application tables.");
  }
  for (const name of EXPECTED_TABLES) {
    if (!Number.isSafeInteger(manifest.tables[name]) || manifest.tables[name] < 0) {
      throw new Error("Backup manifest contains an invalid row count for " + name + ".");
    }
  }

  if (typeof manifest.encrypted_sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(manifest.encrypted_sha256) ||
      manifest.encrypted_sha256 !== encryptedSha256) {
    throw new Error("Encrypted backup SHA-256 does not match its manifest.");
  }

  const hasExtendedEvidence =
    Object.hasOwn(manifest, "schema_tables") ||
    Object.hasOwn(manifest, "migrations") ||
    Object.hasOwn(manifest, "foreign_key_violations");

  if (productionSource && !hasExtendedEvidence) {
    throw new Error("Production backup manifest is missing schema, migration, or foreign-key evidence.");
  }
  if (hasExtendedEvidence) {
    if (!exactSortedSet(manifest.schema_tables, EXPECTED_TABLES)) {
      throw new Error("Backup manifest schema is not exactly the approved 12 application tables.");
    }
    if (!Array.isArray(manifest.migrations) ||
        JSON.stringify(manifest.migrations) !== JSON.stringify(EXPECTED_MIGRATIONS)) {
      throw new Error("Backup manifest migration history is not exactly migrations 0001 through 0005.");
    }
    if (manifest.foreign_key_violations !== 0) {
      throw new Error("Backup manifest does not attest zero foreign-key violations.");
    }
  }

  return {
    source: productionSource ? "Production" : "TEST",
    tables: EXPECTED_TABLES.length
  };
}

async function main() {
  const [manifestPath, encryptedPath] = process.argv.slice(2);
  if (!manifestPath || !encryptedPath) {
    console.error("Usage: backup-manifest.mjs <manifest.json> <encrypted-backup.sql.age>");
    process.exitCode = 2;
    return;
  }

  try {
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const encrypted = await readFile(encryptedPath);
    const digest = createHash("sha256").update(encrypted).digest("hex");
    const result = validateBackupManifest(manifest, digest);
    console.log("Backup manifest and encrypted SHA-256 verified. Source: " + result.source + "; destination remains the pinned TEST D1.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Backup manifest validation failed.");
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
