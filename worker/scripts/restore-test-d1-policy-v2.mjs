#!/usr/bin/env node
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmod, lstat, mkdtemp, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import {
  TEST_D1,
  POLICY_APPLICATION_TABLES,
  POLICY_REQUIRED_MIGRATIONS,
  resolveD1SchemaGeneration,
  validatePolicySchemaObjects
} from "./production-d1-backup.mjs";
import { validateBackupManifest } from "./backup-manifest.mjs";
import { decodePolicyV2ArchiveSql } from "./test-d1-restore-archive.mjs";
import { buildTestD1RestorePlan } from "./test-d1-restore-plan.mjs";
import { validateTestD1RestorePlan } from "./test-d1-restore-batch.mjs";
import { POLICY_HISTORY_TABLES } from "./test-d1-restore-contract.mjs";

const CONFIRMATION = "RESTORE_TEST_V2_INITIAL_IMPORT";
const MAX_BODY_BYTES = 16 * 1024 * 1024;

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (!key.startsWith("--") || Object.hasOwn(options, key)) {
      throw new Error("Invalid or duplicate restore option.");
    }
    if (key === "--confirm-initial-import") {
      options[key] = true;
      continue;
    }
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) {
      throw new Error("Restore option requires a value: " + key);
    }
    options[key] = value;
    index += 1;
  }

  const required = ["--encrypted-backup", "--manifest", "--restore-url"];
  for (const key of required) {
    if (!options[key]) throw new Error("Missing required restore option: " + key);
  }
  const allowed = new Set([...required, "--identity", "--confirm-initial-import"]);
  if (Object.keys(options).some(key => !allowed.has(key))) {
    throw new Error("Unrecognized restore option.");
  }
  return options;
}

function readLocalRestoreToken(devVarsText) {
  const match = devVarsText.match(/^TEST_RESTORE_TOKEN=(.*)$/m);
  if (!match) throw new Error("TEST_RESTORE_TOKEN is missing from worker/.dev.vars.");
  let value = match[1].trim();
  if ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1);
  }
  if (value.length < 32 || /[\r\n]/.test(value)) {
    throw new Error("TEST_RESTORE_TOKEN in worker/.dev.vars is invalid.");
  }
  return value;
}

export function validateLoopbackRestoreUrl(raw) {
  let url;
  try { url = new URL(raw); } catch {
    throw new Error("Restore URL is invalid.");
  }
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
      url.protocol !== "http:" ||
      url.username || url.password ||
      url.pathname !== "/" ||
      url.search || url.hash) {
    throw new Error("Restore URL must be an HTTP loopback origin such as http://127.0.0.1:8788.");
  }
  return url;
}

function parseResponse(raw, label) {
  let parsed;
  try { parsed = JSON.parse(raw); } catch {
    throw new Error("TEST restore " + label + " response is not valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("TEST restore " + label + " response has an invalid format.");
  }
  return parsed;
}

async function requestJson(url, token, init, label) {
  let response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        ...(init?.headers ?? {}),
        Authorization: "Bearer " + token,
        Accept: "application/json"
      },
      redirect: "error"
    });
  } catch {
    throw new Error("Could not contact the localhost-only TEST restore Worker. Confirm the owner-started remote dev session is running.");
  }
  const raw = await response.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES + 4096) {
    throw new Error("TEST restore " + label + " response exceeded the approved size.");
  }
  const parsed = parseResponse(raw, label);
  if (!response.ok || parsed.ok !== true) {
    const code = parsed?.error?.code;
    if (code === "RESTORE_OUTCOME_UNCONFIRMED") {
      throw new Error("RESTORE_OUTCOME_UNCONFIRMED: stop. Reconcile receipt and row counts using read-only checks; do not retry.");
    }
    throw new Error("TEST restore " + label + " failed: " +
      (typeof code === "string" ? code : "UNEXPECTED_RESPONSE") + ".");
  }
  return parsed.data;
}

export function verifyTargetSnapshot(target) {
  if (!target || target.database_name !== TEST_D1.name || target.database_id !== TEST_D1.id) {
    throw new Error("Remote restore preflight did not identify the pinned TEST licensing D1.");
  }
  const generation = resolveD1SchemaGeneration(target.schema_tables, target.migrations);
  if (generation.id !== "policy-15-table") {
    throw new Error("TEST D1 must already have the exact policy-15 schema before restore.");
  }
  if (!Array.isArray(target.foreign_key_violations) || target.foreign_key_violations.length !== 0) {
    throw new Error("TEST D1 foreign-key preflight did not pass.");
  }
  if (target.legacy_claims_table_present !== false) {
    throw new Error("TEST D1 legacy HWID finalization is incomplete.");
  }
  validatePolicySchemaObjects(target.policy_schema_objects);
  if (!target.table_counts || typeof target.table_counts !== "object" ||
      Array.isArray(target.table_counts) ||
      POLICY_APPLICATION_TABLES.some(name => !Number.isSafeInteger(target.table_counts[name]) ||
        target.table_counts[name] < 0) ||
      Object.keys(target.table_counts).length !== POLICY_APPLICATION_TABLES.length) {
    throw new Error("TEST D1 table-count preflight is incomplete.");
  }
  const expectedPolicyCounts = Object.fromEntries(
    POLICY_HISTORY_TABLES.map(name => [name, target.table_counts[name]])
  );
  if (!target.policy_table_counts ||
      typeof target.policy_table_counts !== "object" ||
      Array.isArray(target.policy_table_counts) ||
      JSON.stringify(Object.keys(target.policy_table_counts).sort()) !==
        JSON.stringify([...POLICY_HISTORY_TABLES].sort()) ||
      POLICY_HISTORY_TABLES.some(name =>
        target.policy_table_counts[name] !== expectedPolicyCounts[name]) ||
      !Array.isArray(target.restore_receipts)) {
    throw new Error("TEST D1 policy-history counts or restore-receipt preflight is incomplete.");
  }
  return generation;
}

export function verifyImportedSnapshot(plan, snapshot) {
  verifyTargetSnapshot(snapshot);
  const expectedCounts = { ...plan.table_counts, audit_log: plan.table_counts.audit_log + 1 };
  for (const table of POLICY_APPLICATION_TABLES) {
    if (snapshot.table_counts[table] !== expectedCounts[table]) {
      throw new Error("RESTORE_POSTCHECK_UNCONFIRMED: read-only TEST row counts do not match the imported archive; do not retry.");
    }
  }

  const matching = snapshot.restore_receipts.filter(receipt =>
    receipt.id === plan.receipt_id &&
    receipt.action === "TEST_POLICY_ARCHIVE_INITIAL_IMPORT" &&
    receipt.target_type === "D1_DATABASE" &&
    receipt.target_id === TEST_D1.id &&
    receipt.actor_type === "SYSTEM"
  );
  if (matching.length !== 1) {
    throw new Error("RESTORE_POSTCHECK_UNCONFIRMED: exactly one matching append-only restore receipt was not found; do not retry.");
  }
  let payload;
  try { payload = JSON.parse(matching[0].new_value_json); } catch {
    throw new Error("RESTORE_POSTCHECK_UNCONFIRMED: restore receipt payload is invalid; do not retry.");
  }
  if (payload.receipt_role !== "TARGET_V2_IMPORT" ||
      payload.encrypted_sha256 !== plan.archive_sha256 ||
      payload.schema_generation !== "policy-15-table" ||
      payload.policy_revision_count !== plan.table_counts.policy_revisions ||
      payload.policy_event_count !== plan.table_counts.policy_revision_events) {
    throw new Error("RESTORE_POSTCHECK_UNCONFIRMED: restore receipt payload does not match the archive; do not retry.");
  }
  return Object.freeze({
    receipt_id: plan.receipt_id,
    application_table_count: POLICY_APPLICATION_TABLES.length,
    foreign_key_violations: 0
  });
}

function decryptArchive(encryptedPath, outputPath, identityPath) {
  const args = ["--decrypt"];
  if (identityPath) args.push("--identity", identityPath);
  args.push("--output", outputPath, encryptedPath);
  const result = spawnSync("age", args, {
    encoding: "utf8",
    stdio: "inherit",
    env: process.env,
    maxBuffer: 1024 * 1024
  });
  if (result.error || result.status !== 0) {
    throw new Error("Local age decryption failed; the temporary plaintext will be removed.");
  }
}

async function main() {
  process.umask(0o077);
  const options = parseArgs(process.argv.slice(2));
  const workerDir = resolve(".");
  const devVarsPath = join(workerDir, ".dev.vars");
  const devVarsInfo = await lstat(devVarsPath).catch(() => null);
  if (!devVarsInfo?.isFile() || devVarsInfo.isSymbolicLink() ||
      (devVarsInfo.mode & 0o077) !== 0) {
    throw new Error("worker/.dev.vars must be a regular, non-symlink file with owner-only permissions (0600).");
  }
  const token = readLocalRestoreToken(await readFile(devVarsPath, "utf8"));
  const origin = validateLoopbackRestoreUrl(options["--restore-url"]);
  const preflightUrl = new URL("/__test/restore/v2/preflight", origin);
  const restoreUrl = new URL("/__test/restore/v2", origin);

  const preflight = await requestJson(preflightUrl, token, { method: "GET" }, "preflight");
  const generation = verifyTargetSnapshot(preflight);

  const encryptedPath = resolve(options["--encrypted-backup"]);
  const manifestPath = resolve(options["--manifest"]);
  const encryptedBytes = await readFile(encryptedPath);
  const encryptedSha256 = createHash("sha256").update(encryptedBytes).digest("hex");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const manifestCheck = validateBackupManifest(manifest, encryptedSha256);
  if (manifestCheck.schema_generation !== "policy-15-table") {
    throw new Error("Only a verified version-2 policy-15 archive can use this restore runner.");
  }

  const temporaryDirectory = await mkdtemp(join(tmpdir(), "berkah-pos-policy-restore-"));
  const plaintextPath = join(temporaryDirectory, "restore.sql");
  try {
    await chmod(temporaryDirectory, 0o700);
    const identityPath = options["--identity"] ? resolve(options["--identity"]) : undefined;
    if (identityPath) {
      const identityInfo = await lstat(identityPath);
      if (!identityInfo.isFile() || identityInfo.isSymbolicLink() ||
          (identityInfo.mode & 0o077) !== 0) {
        throw new Error("Age identity must be a regular, non-symlink file with owner-only permissions.");
      }
    }
    decryptArchive(encryptedPath, plaintextPath, identityPath);
    const plainInfo = await stat(plaintextPath);
    if (!plainInfo.isFile() || plainInfo.size === 0) {
      throw new Error("Decrypted policy archive is empty.");
    }
    const archiveSql = await readFile(plaintextPath, "utf8");
    const archive = decodePolicyV2ArchiveSql(archiveSql, {
      encryptedSha256,
      restoreTimestampUtc: new Date().toISOString()
    });
    const plan = buildTestD1RestorePlan({
      manifest,
      encryptedSha256,
      target: preflight,
      archive
    });
    // This validates the exact confirmation string but has no database side effect.
    await validateTestD1RestorePlan(plan, CONFIRMATION);

    const summary = {
      status: options["--confirm-initial-import"] ? "OWNER_CONFIRMED_EXECUTION_REQUEST" : "PREVIEW_ONLY",
      target_database: TEST_D1.name,
      schema_generation: generation.id,
      archive_sha256: encryptedSha256,
      manifest_version: manifest.version,
      application_table_count: POLICY_APPLICATION_TABLES.length,
      restore_statement_count: plan.statement_count,
      bound_value_count: plan.total_bound_values,
      existing_restore_receipts: preflight.restore_receipts.length,
      write_requested: Boolean(options["--confirm-initial-import"])
    };
    process.stdout.write(JSON.stringify(summary) + "\n");

    if (!options["--confirm-initial-import"]) {
      process.stdout.write("Preview only: no restore request was sent.\n");
      return;
    }

    const result = await requestJson(restoreUrl, token, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        confirmation: CONFIRMATION,
        plan
      })
    }, "restore");

    if (result.status === "ALREADY_IMPORTED") {
      process.stdout.write(JSON.stringify({
        status: result.status,
        batch_called: false,
        statement_count: 0,
        post_restore_reconciliation: "NO_WRITE_RECEIPT_AND_COUNTS_VERIFIED_BY_INITIAL_PREFLIGHT"
      }) + "\n");
      return;
    }
    if (result.status !== "IMPORTED" || result.batch_called !== true) {
      throw new Error("RESTORE_OUTCOME_UNCONFIRMED: unexpected restore response; stop and reconcile read-only before any retry.");
    }

    let postflight;
    try {
      postflight = await requestJson(preflightUrl, token, { method: "GET" }, "postflight");
      const reconciliation = verifyImportedSnapshot(plan, postflight);
      process.stdout.write(JSON.stringify({
        status: "IMPORTED",
        batch_called: true,
        statement_count: result.statement_count,
        post_restore_reconciliation: "PASS",
        receipt_id: reconciliation.receipt_id,
        application_table_count: reconciliation.application_table_count,
        foreign_key_violations: reconciliation.foreign_key_violations
      }) + "\n");
    } catch (error) {
      throw new Error("RESTORE_POSTCHECK_UNCONFIRMED: " +
        (error instanceof Error ? error.message : "read-only reconciliation failed") +
        " No retry is permitted.");
    }
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : "TEST policy-15 restore failed.");
    process.exitCode = 1;
  });
}
