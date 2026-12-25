import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import {
  LEGACY_APPLICATION_TABLES,
  POLICY_APPLICATION_TABLES,
  PRODUCTION_D1,
  TEST_D1,
  resolveD1SchemaGeneration,
  validatePolicySchemaObjects
} from "./production-d1-backup.mjs";

const LEGACY_TABLES = [...LEGACY_APPLICATION_TABLES].sort();
const POLICY_TABLES = [...POLICY_APPLICATION_TABLES].sort();

function exactSortedSet(actual, expected) {
  return Array.isArray(actual) &&
    actual.length === expected.length &&
    JSON.stringify([...actual].sort()) === JSON.stringify([...expected].sort());
}

function validateCounts(tables, expected, label) {
  if (!tables || typeof tables !== "object" || Array.isArray(tables) ||
      !exactSortedSet(Object.keys(tables), expected)) {
    throw new Error(label + " does not contain exactly the approved " + expected.length + " application tables.");
  }
  for (const name of expected) {
    if (!Number.isSafeInteger(tables[name]) || tables[name] < 0) {
      throw new Error(label + " contains an invalid row count for " + name + ".");
    }
  }
}

export function validateBackupManifest(manifest, encryptedSha256) {
  if (!manifest || ![1, 2].includes(manifest.version)) {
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

  if (typeof manifest.encrypted_sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(manifest.encrypted_sha256) ||
      manifest.encrypted_sha256 !== encryptedSha256) {
    throw new Error("Encrypted backup SHA-256 does not match its manifest.");
  }

  if (manifest.version === 1) {
    if (manifest.schema_generation && manifest.schema_generation !== "legacy-12-table") {
      throw new Error("Version 1 backup manifests are reserved for the legacy 12-table schema generation.");
    }
    validateCounts(manifest.tables, LEGACY_TABLES, "Backup manifest");
    const hasExtendedEvidence =
      Object.hasOwn(manifest, "schema_tables") ||
      Object.hasOwn(manifest, "migrations") ||
      Object.hasOwn(manifest, "foreign_key_violations");

    if (productionSource && !hasExtendedEvidence) {
      throw new Error("Production backup manifest is missing schema, migration, or foreign-key evidence.");
    }
    if (hasExtendedEvidence) {
      const generation = resolveD1SchemaGeneration(manifest.schema_tables, manifest.migrations);
      if (generation.id !== "legacy-12-table") {
        throw new Error("Version 1 backup manifest must describe the legacy 12-table schema generation.");
      }
      if (manifest.foreign_key_violations !== 0) {
        throw new Error("Backup manifest does not attest zero foreign-key violations.");
      }
    }

    // Historical v1 TEST manifests deliberately remain valid without extended
    // schema metadata; do not invalidate owner-held legacy archive evidence.
    return {
      source: productionSource ? "Production" : "TEST",
      tables: LEGACY_TABLES.length
    };
  }

  if (manifest.version === 2) {
    if (manifest.schema_generation !== "policy-15-table") {
      throw new Error("Version 2 backup manifest must declare policy-15-table schema generation.");
    }
    validateCounts(manifest.tables, POLICY_TABLES, "Version 2 backup manifest");
    const generation = resolveD1SchemaGeneration(manifest.schema_tables, manifest.migrations);
    if (generation.id !== "policy-15-table") {
      throw new Error("Version 2 backup manifest schema and migration history do not match.");
    }
    if (manifest.foreign_key_violations !== 0) {
      throw new Error("Version 2 backup manifest does not attest zero foreign-key violations.");
    }
    validatePolicySchemaObjects(manifest.policy_schema_objects);

    return {
      source: productionSource ? "Production" : "TEST",
      tables: POLICY_TABLES.length,
      schema_generation: "policy-15-table"
    };
  }

  throw new Error("Unsupported encrypted backup manifest version.");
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
    console.log("Backup manifest and encrypted SHA-256 verified. Source: " + result.source +
      "; schema: " + (result.schema_generation ?? "legacy-12-table") +
      "; table count: " + result.tables + "; destination remains the pinned TEST D1.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Backup manifest validation failed.");
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
