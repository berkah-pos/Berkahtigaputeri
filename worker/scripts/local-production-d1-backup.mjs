#!/usr/bin/env node
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  unlink,
  writeFile
} from "node:fs/promises";
import { createInterface } from "node:readline";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { PRODUCTION_D1 } from "./production-d1-backup.mjs";
import { validateBackupManifest } from "./backup-manifest.mjs";
import { validateRestoreSql } from "./d1-rest-test.mjs";
import {
  collectProductionD1Snapshot,
  getProductionD1ExportUrl,
  verifyProductionD1TimeTravel
} from "./production-d1-rest.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const REQUIRED_CONFIRMATION = "--confirm-production-export";

function usage() {
  console.log(
    "Usage: node worker/scripts/local-production-d1-backup.mjs " +
    REQUIRED_CONFIRMATION + " [--output-dir <private-directory>]"
  );
}

function parseArgs(args) {
  if (!args.includes(REQUIRED_CONFIRMATION)) {
    usage();
    throw new Error("Explicit Production export confirmation is required.");
  }
  let outputDir = join(homedir(), "berkah-pos-backups", "production");
  const index = args.indexOf("--output-dir");
  if (index >= 0) {
    const value = args[index + 1];
    if (!value || value.startsWith("--")) throw new Error("--output-dir requires a directory path.");
    outputDir = isAbsolute(value) ? value : resolve(process.cwd(), value);
  }
  return { outputDir: resolve(outputDir) };
}

function isInside(parent, candidate) {
  const rel = relative(parent, candidate);
  return rel === "" || (!rel.startsWith(".." + sep) && rel !== ".." && !isAbsolute(rel));
}

async function prepareOutputDirectory(path) {
  await mkdir(path, { recursive: true, mode: 0o700 });
  const info = await lstat(path);
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new Error("Backup output path must be a real directory, not a symbolic link.");
  }
  const actualPath = await realpath(path);
  if (isInside(REPO_ROOT, actualPath)) {
    throw new Error("Production backups must be stored outside the Git repository.");
  }
  await chmod(actualPath, 0o700);
  return actualPath;
}

function requireAge() {
  const result = spawnSync("age", ["--version"], { encoding: "utf8" });
  if (result.error || result.status !== 0) {
    throw new Error("The age command is required. Install age before starting a Production export.");
  }
}

async function downloadExport(url, destination) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30 * 60 * 1000) });
  if (!response.ok || !response.body) {
    throw new Error("The temporary Cloudflare export download failed (HTTP " + response.status + ").");
  }
  await pipeline(
    Readable.fromWeb(response.body),
    createWriteStream(destination, { flags: "wx", mode: 0o600 })
  );
  const file = await stat(destination);
  if (file.size === 0) throw new Error("Cloudflare returned an empty Production export.");
}

async function assertDataOnlySql(path, allowedTables) {
  const input = createReadStream(path, { encoding: "utf8" });
  const lines = createInterface({ input, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      if (/^\s*(?:CREATE|DROP|ALTER|TRUNCATE)\s+/i.test(line)) {
        throw new Error("Refusing an export containing schema-changing SQL.");
      }
    }
  } finally {
    lines.close();
    input.destroy();
  }

  const sql = await readFile(path, "utf8");
  const validated = validateRestoreSql(sql, { allowedTables });
  if (validated.tables.some(name => !allowedTables.includes(name))) {
    throw new Error("Refusing an export that references a table outside the detected schema-generation allowlist.");
  }
}

async function sha256File(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

function encryptSql(rawPath, encryptedPath, recipient) {
  const args = recipient
    ? ["--encrypt", "--recipient", recipient, "--output", encryptedPath, rawPath]
    : ["--passphrase", "--output", encryptedPath, rawPath];

  console.log(recipient
    ? "Encrypting backup to the configured age public recipient."
    : "Encrypting backup with an interactive age passphrase. The passphrase is not stored.");
  const result = spawnSync("age", args, { stdio: "inherit" });
  if (result.error || result.status !== 0) {
    throw new Error("age encryption failed; the plaintext export will be removed.");
  }
}

async function main() {
  const { outputDir: requestedOutputDir } = parseArgs(process.argv.slice(2));
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const recipient = (process.env.AGE_BACKUP_RECIPIENT ?? "").trim();

  if (!token) throw new Error("Set CLOUDFLARE_API_TOKEN in the local shell without putting it in command history.");
  if (accountId !== "151c6548f787c6ccb240876d2a747140") {
    throw new Error("Set CLOUDFLARE_ACCOUNT_ID to the verified Production account ID.");
  }
  if (recipient && !/^age1[0-9a-z]+$/.test(recipient)) {
    throw new Error("AGE_BACKUP_RECIPIENT must be a valid public age recipient beginning with age1.");
  }
  requireAge();

  const outputDir = await prepareOutputDirectory(requestedOutputDir);
  const temporaryDir = await mkdtemp(join(outputDir, ".production-backup-"));
  await chmod(temporaryDir, 0o700);

  const rawPath = join(temporaryDir, "production-data.sql");
  const encryptedPath = join(temporaryDir, "production-data.sql.age");
  const manifestPath = join(temporaryDir, "production-data.manifest.json");
  let publishedArchive = null;
  let publishedManifest = null;

  try {
    console.log("Target: " + PRODUCTION_D1.name + " (" + PRODUCTION_D1.id + ")");
    console.log("Destination: local filesystem only; no R2 or GitHub artifact upload.");
    console.log("Checking Production D1 identity and current Time Travel bookmark...");
    const timeTravel = await verifyProductionD1TimeTravel();
    if (timeTravel.version !== "production" || !timeTravel.bookmark_available) {
      throw new Error("Production D1 Time Travel verification did not pass.");
    }

    console.log("Running read-only schema, migration, row-count and foreign-key preflight...");
    const snapshot = await collectProductionD1Snapshot();
    if (snapshot.table_counts_verified !== true || snapshot.foreign_key_violations !== 0) {
      throw new Error("Production D1 preflight evidence is incomplete.");
    }

    console.log("Starting the data-only export for the verified " +
      snapshot.schema_tables.length + "-table " + snapshot.schema_generation + " generation.");
    console.log("Cloudflare notes that a running D1 export can temporarily block database requests.");
    const exported = await getProductionD1ExportUrl({
      schema_tables: snapshot.schema_tables,
      migrations: snapshot.migrations
    });
    if (exported.schema_generation !== snapshot.schema_generation ||
        JSON.stringify([...exported.tables].sort()) !== JSON.stringify([...snapshot.schema_tables].sort())) {
      throw new Error("D1 export table scope does not match the verified schema snapshot.");
    }
    await downloadExport(exported.signed_url, rawPath);
    await assertDataOnlySql(rawPath, snapshot.schema_tables);

    encryptSql(rawPath, encryptedPath, recipient);
    const encryptedInfo = await stat(encryptedPath);
    if (encryptedInfo.size === 0) throw new Error("The encrypted backup file is empty.");

    // Remove the plaintext export before writing the durable local archive.
    await unlink(rawPath);

    const digest = await sha256File(encryptedPath);
    const manifest = {
      version: snapshot.version,
      ...(snapshot.schema_generation === "policy-15-table"
        ? { schema_generation: snapshot.schema_generation }
        : {}),
      database_name: snapshot.database_name,
      database_id: snapshot.database_id,
      created_at_utc: snapshot.created_at_utc,
      schema_tables: snapshot.schema_tables,
      migrations: snapshot.migrations,
      foreign_key_violations: snapshot.foreign_key_violations,
      tables: snapshot.tables,
      ...(snapshot.policy_schema_objects
        ? { policy_schema_objects: snapshot.policy_schema_objects }
        : {}),
      encrypted_sha256: digest,
      encryption_mode: recipient ? "age-recipient" : "age-passphrase"
    };
    validateBackupManifest(manifest, digest);
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n", {
      encoding: "utf8",
      mode: 0o600,
      flag: "wx"
    });

    const stamp = new Date().toISOString().replace(/[-:]/g, "");
    const archiveName = "berkah-pos-licensing-prod-" + stamp + ".sql.age";
    const finalArchive = join(outputDir, archiveName);
    const finalManifest = join(outputDir, archiveName + ".manifest.json");
    await rename(encryptedPath, finalArchive);
    publishedArchive = finalArchive;
    await rename(manifestPath, finalManifest);
    publishedManifest = finalManifest;
    await chmod(finalArchive, 0o600);
    await chmod(finalManifest, 0o600);

    console.log("Production backup completed and manifest SHA-256 verified.");
    console.log("Archive: " + finalArchive);
    console.log("Manifest: " + finalManifest);
    console.log("Encrypted bytes: " + encryptedInfo.size);
    console.log("SHA-256: " + digest);
    console.log("Scope: " + snapshot.schema_tables.length + " application tables; generation " +
      snapshot.schema_generation + "; data only; schema and migration history were verified separately.");
    console.log("No plaintext SQL remains in the backup directory.");
  } catch (error) {
    if (publishedArchive) await unlink(publishedArchive).catch(() => {});
    if (publishedManifest) await unlink(publishedManifest).catch(() => {});
    throw error;
  } finally {
    await rm(temporaryDir, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : "Local Production backup failed.");
  process.exitCode = 1;
});
