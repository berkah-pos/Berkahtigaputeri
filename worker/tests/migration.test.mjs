import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { validateRestoreSql } from "../scripts/d1-rest-test.mjs";
import { POLICY_APPLICATION_TABLES, POLICY_REQUIRED_MIGRATIONS } from "../scripts/production-d1-backup.mjs";
import { validateTestPolicyD1Snapshot } from "../scripts/validate-test-d1-policy-schema.mjs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

function finalizeLegacyHwidClaims(db) {
  const rows = db.prepare(
    "SELECT hwid,customer_id,claim_type,created_at FROM hwid_claims ORDER BY created_at,hwid"
  ).all();
  for (const row of rows) {
    const subjectHash = createHash("sha256").update(row.hwid, "utf8").digest("hex");
    const idHash = createHash("sha256").update(
      row.hwid + "|" + row.customer_id + "|" + row.claim_type + "|" + row.created_at,
      "utf8"
    ).digest("hex");
    const action = row.claim_type === "TRIAL_ISSUED" ? "TRIAL_ISSUED" : "HWID_RESET";
    db.prepare(
      "INSERT OR IGNORE INTO audit_log(id,actor_type,actor_id,action,target_type,target_id,subject_hwid_hash,created_at) " +
      "VALUES(?,'SYSTEM',?,?,'HWID',?,?,?)"
    ).run("LEGACY-HWID-CLAIM:" + idHash,row.customer_id,action,row.customer_id,subjectHash,row.created_at);
  }
  db.exec("DROP TABLE hwid_claims");
}

const expectedTables = [
  "admin_auth", "admin_sessions", "audit_log", "clock_recovery_tokens",
  "customers", "email_outbox", "licence_config", "licenses", "orders",
  "reminders_log", "verification_tokens", "webhook_events"
].sort();

test("ordered migrations 0001 through 0005 converge to exactly the frozen 12-table schema", () => {
  const db = new DatabaseSync(":memory:");
  try {
    for (const migration of [
      "0001_initial.sql",
      "0002_email_outbox_delivery_metadata.sql",
      "0003_midtrans_checkout.sql",
      "0004_child3_config_admin.sql",
      "0005_child04_payload_hash_refund_timestamp.sql"
    ]) db.exec(read("../migrations/" + migration));
    // Match the guarded remote migration scripts before asserting the final schema.
    finalizeLegacyHwidClaims(db);

    // Cloudflare D1 owns reserved _cf_* system tables (including _cf_KV).
    // They must not be counted as application tables or modified by this project.
    db.exec("CREATE TABLE _cf_KV (key TEXT PRIMARY KEY, value BLOB) WITHOUT ROWID;");
    const tables = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' " +
      "AND name NOT GLOB '_cf_*' AND name<>'d1_migrations' ORDER BY name"
    ).all().map(row => row.name).sort();
    assert.deepEqual(tables, expectedTables);

    const orderColumns = new Set(
      db.prepare("PRAGMA table_info(orders)").all().map(row => row.name)
    );
    assert.ok(orderColumns.has("order_payload_hash"));
    assert.ok(orderColumns.has("refund_at"));

    const ordersSql = db.prepare(
      "SELECT sql FROM sqlite_master WHERE type='table' AND name='orders'"
    ).get()?.sql ?? "";
    assert.match(ordersSql, /order_payload_hash\s+TEXT/i);
    assert.match(ordersSql, /length\s*\(\s*order_payload_hash\s*\)\s*=\s*64/i);
    assert.match(ordersSql, /order_payload_hash\s+NOT\s+GLOB\s+'\*\[\^0-9a-f\]\*'/i);
    assert.match(ordersSql, /refund_at\s+TEXT/i);

    const refundIndex = db.prepare(
      "SELECT sql FROM sqlite_master WHERE type='index' AND name='idx_orders_refund_at'"
    ).get()?.sql ?? "";
    assert.match(refundIndex, /WHERE\s+refund_at\s+IS\s+NOT\s+NULL/i);

    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);

    const fk = db.prepare("PRAGMA foreign_key_list(email_outbox)").all();
    assert.ok(fk.some(row => row.table === "verification_tokens" && row.from === "trial_verification_id"));

    const config = db.prepare("SELECT * FROM licence_config WHERE id=1").get();
    assert.equal(config.trial_days, 7);
    assert.equal(config.monthly_days, 30);
    assert.equal(config.annual_days, 365);
    assert.equal(config.grace_days, 3);
    assert.equal(config.price_monthly, 99900);
    assert.equal(config.price_annual, 999000);
    assert.equal(config.hwid_reset_cooldown_days, 30);
    assert.equal(config.verification_expiry_minutes, 30);
    assert.equal(config.trial_enabled, 1);
  } finally {
    db.close();
  }
});

test("migration helpers retain separate Production legacy and TEST policy-15 contracts", () => {
  const testScript = read("../scripts/migrate-test-d1.sh");
  const production = read("../scripts/migrate-production-d1.sh");
  for (const script of [testScript, production]) {
    for (const migration of [
      "0001_initial.sql", "0002_email_outbox_delivery_metadata.sql",
      "0003_midtrans_checkout.sql", "0004_child3_config_admin.sql",
      "0005_child04_payload_hash_refund_timestamp.sql"
    ]) assert.ok(script.includes(migration), "Missing migration source " + migration);
    assert.match(script, /CONFIRM_/);
    assert.doesNotMatch(script, /wrangler(?:@[^ ]+)? deploy/);
  }
  assert.match(production, /admin_auth/);
  assert.match(production, /verification_tokens/);
  assert.match(production, /licence_config/);
  assert.match(production, /clock_recovery_tokens/);
  assert.match(production, /foreign_key_check/);

  assert.ok(testScript.includes("staged-migrations/0006_immutable_policy_revisions.sql"));
  assert.match(testScript, /migration_dir_relative/);
  assert.ok(testScript.includes('migrations_dir = "$migration_dir_relative"'));
  assert.ok(testScript.includes("validate-test-d1-policy-schema.mjs"));
  assert.match(testScript, /APPLY_TEST_POLICY_MIGRATION/);
  assert.match(testScript, /EXPECTED_TEST_D1_ID/);
  assert.match(testScript, /EXPECTED_PRODUCTION_D1_ID/);
  assert.match(testScript, /EXPECTED_QRIS_D1_ID/);
  assert.match(testScript, /15-table/);
  assert.ok(!testScript.includes('migrations_dir = "$worker_dir/migrations"'));

  assert.match(production, /exactly 12 application tables/);
  assert.match(production, /Production D1 migration history verified: 0001 through 0005/);
  assert.doesNotMatch(production, /0006_immutable_policy_revisions/);
  assert.doesNotMatch(production, /APPLY_TEST_POLICY_MIGRATION/);

  const workflow = read("../../.github/workflows/licensing-d1-test-migration.yml");
  assert.match(workflow, /workflow_dispatch/);
  assert.match(workflow, /APPLY_TEST_POLICY_MIGRATION/);
  assert.match(workflow, /environment: licensing-d1-test-migration/);
  assert.ok(workflow.includes("if: github.ref == 'refs/heads/main'"));
  assert.match(workflow, /c482177c-fcbf-4082-abcc-f8e868a4347b/);
  assert.match(workflow, /bb2eb170-a0e0-4efa-b29f-3b1ed61f029c/);
  assert.doesNotMatch(workflow, /wrangler.*deploy/i);
  const productionConfig = read("../wrangler.toml");
  assert.match(productionConfig, /database_id = "bb2eb170-a0e0-4efa-b29f-3b1ed61f029c"/);
  assert.doesNotMatch(productionConfig, /c482177c-fcbf-4082-abcc-f8e868a4347b/);
});

test("TEST policy-15 migration validator accepts exact tables, migrations, policy objects and defaults", () => {
  const db = new DatabaseSync(":memory:");
  try {
    for (const migration of [
      "0001_initial.sql",
      "0002_email_outbox_delivery_metadata.sql",
      "0003_midtrans_checkout.sql",
      "0004_child3_config_admin.sql",
      "0005_child04_payload_hash_refund_timestamp.sql"
    ]) db.exec(read("../migrations/" + migration));
    finalizeLegacyHwidClaims(db);
    db.exec(read("../staged-migrations/0006_immutable_policy_revisions.sql"));

    const snapshot = {
      schema_tables: db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' " +
        "AND name NOT GLOB '_cf_*' ORDER BY name"
      ).all().map(row => row.name),
      migrations: [...POLICY_REQUIRED_MIGRATIONS],
      policy_schema_objects: db.prepare(
        "SELECT type,name,sql FROM sqlite_master " +
        "WHERE name GLOB 'policy_*' OR name GLOB 'idx_policy_*' ORDER BY type,name"
      ).all(),
      orders_columns: db.prepare("PRAGMA table_info(orders)").all().map(row => row.name),
      orders_sql: db.prepare(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='orders'"
      ).get()?.sql,
      refund_index_sql: db.prepare(
        "SELECT sql FROM sqlite_master WHERE type='index' AND name='idx_orders_refund_at'"
      ).get()?.sql,
      config_rows: db.prepare(
        "SELECT trial_days,monthly_days,annual_days,grace_days,reminder_paid_days,reminder_trial_days," +
        "price_monthly,price_annual,hwid_reset_cooldown_days,verification_expiry_minutes,trial_enabled " +
        "FROM licence_config WHERE id=1"
      ).all(),
      foreign_key_violations: db.prepare("PRAGMA foreign_key_check").all()
    };
    const result = validateTestPolicyD1Snapshot(snapshot);
    assert.deepEqual(result, {
      schema_generation: "policy-15-table",
      application_table_count: 15,
      migration_count: 6,
      policy_schema_object_count: 14,
      foreign_key_violations: 0
    });
  } finally {
    db.close();
  }
});

test("TEST policy migration fails closed on wrong generation, missing policy trigger, altered defaults or foreign-key violations", () => {
  const db = new DatabaseSync(":memory:");
  try {
    for (const migration of [
      "0001_initial.sql", "0002_email_outbox_delivery_metadata.sql",
      "0003_midtrans_checkout.sql", "0004_child3_config_admin.sql",
      "0005_child04_payload_hash_refund_timestamp.sql"
    ]) db.exec(read("../migrations/" + migration));
    finalizeLegacyHwidClaims(db);
    db.exec(read("../staged-migrations/0006_immutable_policy_revisions.sql"));

    const makeSnapshot = () => ({
      schema_tables: db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' " +
        "AND name NOT GLOB '_cf_*' ORDER BY name"
      ).all().map(row => row.name),
      migrations: [...POLICY_REQUIRED_MIGRATIONS],
      policy_schema_objects: db.prepare(
        "SELECT type,name,sql FROM sqlite_master " +
        "WHERE name GLOB 'policy_*' OR name GLOB 'idx_policy_*' ORDER BY type,name"
      ).all(),
      orders_columns: db.prepare("PRAGMA table_info(orders)").all().map(row => row.name),
      orders_sql: db.prepare(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='orders'"
      ).get()?.sql,
      refund_index_sql: db.prepare(
        "SELECT sql FROM sqlite_master WHERE type='index' AND name='idx_orders_refund_at'"
      ).get()?.sql,
      config_rows: db.prepare(
        "SELECT trial_days,monthly_days,annual_days,grace_days,reminder_paid_days,reminder_trial_days," +
        "price_monthly,price_annual,hwid_reset_cooldown_days,verification_expiry_minutes,trial_enabled " +
        "FROM licence_config WHERE id=1"
      ).all(),
      foreign_key_violations: db.prepare("PRAGMA foreign_key_check").all()
    });

    const wrongGeneration = makeSnapshot();
    wrongGeneration.migrations = wrongGeneration.migrations.slice(0, 5);
    assert.throws(() => validateTestPolicyD1Snapshot(wrongGeneration), /approved generation/);

    const missingTrigger = makeSnapshot();
    missingTrigger.policy_schema_objects = missingTrigger.policy_schema_objects.filter(
      item => item.name !== "policy_revisions_immutable_delete"
    );
    assert.throws(() => validateTestPolicyD1Snapshot(missingTrigger), /schema objects/);

    const wrongDefaults = makeSnapshot();
    wrongDefaults.config_rows[0].trial_days = 14;
    assert.throws(() => validateTestPolicyD1Snapshot(wrongDefaults), /trial_days/);

    const brokenForeignKey = makeSnapshot();
    brokenForeignKey.foreign_key_violations = [{ table: "orders" }];
    assert.throws(() => validateTestPolicyD1Snapshot(brokenForeignKey), /foreign-key check/);
  } finally {
    db.close();
  }
});

test("migration helpers fail closed when required environment variables are missing", () => {
  const cases = [
    ["../scripts/migrate-production-d1.sh", /Set PRODUCTION_D1_DATABASE_NAME/],
    ["../scripts/migrate-test-d1.sh", /Set TEST_D1_DATABASE_NAME/]
  ];
  for (const [relativePath, expectedMessage] of cases) {
    const scriptPath = fileURLToPath(new URL(relativePath, import.meta.url));
    const result = spawnSync("bash", [scriptPath], {
      encoding: "utf8",
      env: { PATH: process.env.PATH ?? "" }
    });
    assert.notEqual(result.status, 0, relativePath + " must reject missing configuration.");
    assert.match(result.stderr, expectedMessage);
    assert.doesNotMatch(result.stderr, /unbound variable/);
  }
});

test("migration helpers resolve worker paths and reach a mocked Wrangler boundary without network access", () => {
  const mockBin = mkdtempSync(join(tmpdir(), "berkah-pos-migration-mock-"));
  const mockNpx = join(mockBin, "npx");
  writeFileSync(mockNpx, "#!/bin/sh\nprintf '%s\\n' 'MOCK_WRANGLER_REACHED'\nexit 78\n", { mode: 0o755 });

  const cases = [
    {
      label: "Production",
      relativePath: "../scripts/migrate-production-d1.sh",
      variables: {
        PRODUCTION_D1_DATABASE_NAME: "berkah-pos-licensing-prod",
        PRODUCTION_D1_DATABASE_ID: "bb2eb170-a0e0-4efa-b29f-3b1ed61f029c",
        TEST_D1_DATABASE_ID: "c482177c-fcbf-4082-abcc-f8e868a4347b",
        CONFIRM_PRODUCTION_D1_MIGRATION: "APPLY_PRODUCTION_MIGRATION"
      }
    },
    {
      label: "TEST",
      relativePath: "../scripts/migrate-test-d1.sh",
      variables: {
        TEST_D1_DATABASE_NAME: "berkah-pos-licensing-test",
        TEST_D1_DATABASE_ID: "c482177c-fcbf-4082-abcc-f8e868a4347b",
        PRODUCTION_D1_DATABASE_ID: "bb2eb170-a0e0-4efa-b29f-3b1ed61f029c",
        CONFIRM_TEST_D1_MIGRATION: "APPLY_TEST_POLICY_MIGRATION"
      }
    }
  ];

  try {
    for (const item of cases) {
      const scriptPath = fileURLToPath(new URL(item.relativePath, import.meta.url));
      const result = spawnSync("bash", [scriptPath], {
        encoding: "utf8",
        env: {
          ...process.env,
          ...item.variables,
          PATH: mockBin + delimiter + (process.env.PATH ?? "")
        }
      });
      const output = result.stdout + result.stderr;
      assert.equal(result.status, 78, item.label + " helper failed before the mocked Wrangler boundary:\\n" + output);
      assert.match(result.stdout, /MOCK_WRANGLER_REACHED/);
      assert.doesNotMatch(output, /Wrangler config not found|migration directory not found|Missing TEST migration file/);
    }
  } finally {
    rmSync(mockBin, { recursive: true, force: true });
  }
});

test("daily Production check uses D1 Time Travel and the local archive stays encrypted and table-limited", () => {
  const workflow = read("../../.github/workflows/licensing-d1-backup.yml");
  const localBackup = read("../scripts/local-production-d1-backup.mjs");
  const rest = read("../scripts/production-d1-rest.mjs");
  assert.match(workflow, /cron: "0 19 \* \* \*"/);
  assert.match(workflow, /production-d1-time-travel-check\.mjs/);
  assert.match(workflow, /CLOUDFLARE_D1_READONLY_PRODUCTION_API_TOKEN/);
  assert.doesNotMatch(workflow, /R2_|AWS_|age|upload-artifact|wrangler.*export/i);
  assert.match(rest, /tables: \[\.\.\.generation\.application_tables\]/);
  assert.match(localBackup, /--confirm-production-export/);
  assert.match(localBackup, /"--encrypt"/);
  assert.match(localBackup, /"--passphrase"/);
  assert.match(localBackup, /validateBackupManifest/);
  assert.match(localBackup, /outside the Git repository/);
  assert.equal(expectedTables.length, 12);
});

test("monthly restore helper is TEST-only, Android-compatible, and avoids Worker deployment", () => {
  const restore = read("../scripts/restore-test-d1.sh");
  assert.ok(restore.includes("d1-rest-test.mjs"));
  assert.match(restore, /--restore-file/);
  assert.match(restore, /CLOUDFLARE_API_TOKEN/);
  assert.match(restore, /CLOUDFLARE_ACCOUNT_ID/);
  assert.match(restore, /CONFIRM_TEST_D1_OVERWRITE/);
  assert.match(restore, /c482177c-fcbf-4082-abcc-f8e868a4347b/);
  assert.match(restore, /bb2eb170-a0e0-4efa-b29f-3b1ed61f029c/);
  assert.match(restore, /3ec94ad0-ed54-413c-82a8-3bc274e68b81/);
  assert.match(restore, /clock_recovery_tokens/);
  assert.match(restore, /licence_config/);
  assert.match(restore, /verification_tokens/);
  assert.match(restore, /foreign_key_check/);
  assert.match(restore, /12-table Child 3 schema/);
  assert.match(restore, /All 12 restored TEST table counts match/);
  assert.doesNotMatch(restore, /^\\s*(?:npx\\s+)?wrangler\\b/m);
  assert.ok(!restore.includes("https://"));
  assert.ok(!restore.includes("api.berkahtigaputeri.co.id"));
});

test("TEST D1 REST restore SQL allows only one defer-FK PRAGMA and allowlisted INSERT/DELETE statements", () => {
  const valid = [
    "-- TEST-only data restore",
    'DELETE FROM "customers";',
    "PRAGMA defer_foreign_keys = TRUE;",
    'INSERT INTO "licence_config" ("id","value") VALUES (1,\'config;value\');'
  ].join("\n");
  const result = validateRestoreSql(valid);
  assert.equal(result.statementCount, 3);
  assert.deepEqual(result.tables, ["customers", "licence_config"]);
  assert.match(result.sql, /^PRAGMA defer_foreign_keys = ON;\nDELETE FROM "customers";/);
  assert.throws(() => validateRestoreSql("DROP TABLE customers;"), /other than INSERT or DELETE/);
  assert.throws(() => validateRestoreSql("INSERT INTO production_licenses VALUES (1);"), /outside the 12-table allowlist/);
  assert.throws(() => validateRestoreSql("UPDATE customers SET email='x';"), /other than INSERT or DELETE/);
  assert.throws(() => validateRestoreSql("PRAGMA foreign_keys = OFF; DELETE FROM customers;"), /other than INSERT or DELETE/);
  assert.throws(() => validateRestoreSql("PRAGMA defer_foreign_keys = OFF; DELETE FROM customers;"), /other than INSERT or DELETE/);
  assert.throws(() => validateRestoreSql("PRAGMA defer_foreign_keys = ON; PRAGMA defer_foreign_keys = TRUE; DELETE FROM customers;"), /duplicate defer_foreign_keys/);
});

test("TEST D1 REST helper pins the endpoint and restricts restore SQL to the 12 TEST tables", () => {
  const helper = read("../scripts/d1-rest-test.mjs");
  assert.match(helper, /EXPECTED_ACCOUNT_ID = "151c6548f787c6ccb240876d2a747140"/);
  assert.match(helper, /EXPECTED_TEST_D1_ID = "c482177c-fcbf-4082-abcc-f8e868a4347b"/);
  assert.ok(helper.includes("https://api.cloudflare.com/client/v4/accounts/"));
  assert.ok(helper.includes("/d1/database/") && helper.includes("/query"));
  assert.match(helper, /Restore SQL contains a statement other than INSERT or DELETE/);
  assert.ok(helper.includes("allowedTables.size +"));
  assert.ok(helper.includes("-table allowlist:"));
  assert.match(helper, /APPROVED_TABLE_GENERATIONS/);
  assert.match(helper, /EXPECTED_TEST_D1_ID/);
  assert.match(helper, /CLOUDFLARE_API_TOKEN/);
  assert.match(helper, /Cloudflare D1 TEST API request failed/);
  assert.doesNotMatch(helper, /EXPECTED_PRODUCTION_D1_ID|EXPECTED_QRIS_D1_ID/);
});


test("manual TEST backup workflow is generation-aware, confirmation-gated and TEST-only", async () => {
  const workflow = await read("../../.github/workflows/licensing-d1-test-backup.yml");
  const exporter = await read("../scripts/test-d1-backup-export.mjs");
  const plan = await read("../scripts/test-d1-backup-plan.mjs");
  assert.ok(workflow.includes("workflow_dispatch:"));
  assert.ok(workflow.includes("inputs.confirm_test_backup == 'EXPORT_TEST_BACKUP'"));
  assert.ok(workflow.includes("refs/heads/main"));
  assert.ok(workflow.includes("environment: licensing-d1-test-migration"));
  assert.ok(workflow.includes("c482177c-fcbf-4082-abcc-f8e868a4347b"));
  assert.ok(workflow.includes("test-d1-backup-export.mjs"));
  assert.ok(workflow.includes("CONFIRM_TEST_BACKUP"));
  assert.ok(workflow.includes("age 1.4.0"));
  assert.ok(workflow.includes("retention-days: 7"));
  assert.ok(workflow.includes("steps.export.outputs.encrypted_file"));
  assert.ok(workflow.includes("steps.export.outputs.manifest_file"));
  assert.ok(!/schedule:|push:|pull_request:/.test(workflow));
  assert.ok(exporter.includes("EXPORT_TEST_BACKUP"));
  assert.ok(exporter.includes("TEST_D1.id"));
  assert.ok(exporter.includes("PRODUCTION_D1.id"));
  assert.ok(exporter.includes("QRIS_D1_ID"));
  assert.ok(exporter.includes("buildTestD1BackupPlan"));
  assert.ok(exporter.includes("createTestD1BackupManifest"));
  assert.ok(exporter.includes("validateRestoreSql"));
  assert.ok(exporter.includes("--skip-confirmation"));
  assert.ok(exporter.includes("--no-schema"));
  assert.ok(plan.includes("resolveD1SchemaGeneration"));
  assert.ok(plan.includes("validatePolicySchemaObjects"));
  assert.ok(!exporter.includes("migrations apply"));
  assert.ok(!exporter.includes("wrangler deploy"));
  assert.ok(!exporter.includes("api.resend.com"));
  assert.ok(!exporter.includes("api.midtrans.com"));
});

test("TEST restore verifies manifest identity, encrypted SHA-256 and all 12 row counts", () => {
  const restore = read("../scripts/restore-test-d1.sh");
  assert.match(restore, /BACKUP_MANIFEST/);
  assert.match(restore, /BACKUP_MANIFEST/);
  assert.match(restore, /CLOUDFLARE_API_TOKEN/);
  assert.match(restore, /D1 REST verification completed/);
  assert.doesNotMatch(restore, /RESTORE_TEST_PORT|wrangler dev/);
  const manifestValidator = read("../scripts/backup-manifest.mjs");
  assert.match(restore, /backup-manifest\.mjs/);
  assert.match(manifestValidator, /manifest\.database_id === PRODUCTION_D1\.id/);
  assert.match(manifestValidator, /manifest\.database_id === TEST_D1\.id/);
  assert.match(manifestValidator, /manifest\.encrypted_sha256/);
  assert.match(restore, /0005_child04_payload_hash_refund_timestamp\.sql/);
  assert.match(restore, /order_payload_hash/);
  assert.match(restore, /refund_at/);
  assert.match(restore, /idx_orders_refund_at/);
  assert.match(restore, /Restored row count mismatch/);
  assert.match(restore, /All 12 restored TEST table counts match/);
  assert.ok(restore.includes("AS customers, (SELECT COUNT(*) FROM orders) AS orders"));
  assert.doesNotMatch(restore, /count_sql=.*UNION ALL/);
  assert.match(restore, /EXPECTED_PRODUCTION_D1_ID/);
  assert.match(restore, /EXPECTED_QRIS_D1_ID/);
  assert.doesNotMatch(restore, /wrangler(?:@[^ ]+)? deploy/);
});

test("restore SQL validator supports only explicit approved schema-generation allowlists", () => {
  const policySql = [
    "DELETE FROM policy_revision_events;",
    "INSERT INTO policy_revisions(id) VALUES ('revision-1');"
  ].join("\n");
  assert.throws(
    () => validateRestoreSql(policySql),
    /outside the 12-table allowlist/
  );
  const validated = validateRestoreSql(policySql, { allowedTables: POLICY_APPLICATION_TABLES });
  assert.deepEqual(validated.tables, ["policy_revision_events", "policy_revisions"]);
  assert.equal(validated.schema_table_count, 15);
  assert.throws(
    () => validateRestoreSql("DELETE FROM orders;", { allowedTables: [...POLICY_APPLICATION_TABLES, "unapproved_table"] }),
    /not an approved schema generation/
  );
  assert.throws(
    () => validateRestoreSql("DROP TABLE policy_revisions;", { allowedTables: POLICY_APPLICATION_TABLES }),
    /other than INSERT or DELETE/
  );
});



test("staged owner account recovery schema is additive after policy migration 0006 and permits only one open request", () => {
  const db = new DatabaseSync(":memory:");
  try {
    for (const migration of [
      "0001_initial.sql",
      "0002_email_outbox_delivery_metadata.sql",
      "0003_midtrans_checkout.sql",
      "0004_child3_config_admin.sql",
      "0005_child04_payload_hash_refund_timestamp.sql"
    ]) db.exec(read("../migrations/" + migration));
    finalizeLegacyHwidClaims(db);
    db.exec(read("../staged-migrations/0006_immutable_policy_revisions.sql"));
    db.exec(read("../staged-migrations/0007_admin_account_recovery.sql"));

    const tables = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' " +
      "AND name NOT GLOB '_cf_*' ORDER BY name"
    ).all().map(row => row.name);
    assert.equal(tables.length, 16);
    assert.ok(tables.includes("admin_recovery_tokens"));

    const columns = new Set(db.prepare("PRAGMA table_info(admin_recovery_tokens)").all().map(row => row.name));
    for (const column of [
      "token_hash", "email_hash", "request_ip_hash", "expires_at", "claimed_at",
      "claim_expires_at", "recovery_id_hash", "pending_totp_secret_encrypted",
      "pending_totp_secret_nonce", "failed_attempts", "completed_at", "revoked_at"
    ]) assert.ok(columns.has(column), "Missing recovery column " + column);

    db.prepare(
      "INSERT INTO admin_recovery_tokens(id,token_hash,email_hash,request_ip_hash,created_at,expires_at) " +
      "VALUES(?,?,?,?,?,?)"
    ).run("recovery-1","a".repeat(64),"b".repeat(64),"c".repeat(64),
      "2026-12-26T00:00:00.000Z","2026-12-26T00:15:00.000Z");
    assert.throws(() => db.prepare(
      "INSERT INTO admin_recovery_tokens(id,token_hash,email_hash,request_ip_hash,created_at,expires_at) " +
      "VALUES(?,?,?,?,?,?)"
    ).run("recovery-2","d".repeat(64),"e".repeat(64),"f".repeat(64),
      "2026-12-26T00:01:00.000Z","2026-12-26T00:16:00.000Z"), /UNIQUE constraint failed/i);

    db.prepare("UPDATE admin_recovery_tokens SET revoked_at=? WHERE id=?")
      .run("2026-12-26T00:02:00.000Z","recovery-1");
    db.prepare(
      "INSERT INTO admin_recovery_tokens(id,token_hash,email_hash,request_ip_hash,created_at,expires_at) " +
      "VALUES(?,?,?,?,?,?)"
    ).run("recovery-2","d".repeat(64),"e".repeat(64),"f".repeat(64),
      "2026-12-26T00:03:00.000Z","2026-12-26T00:18:00.000Z");

    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.match(read("../staged-migrations/0007_admin_account_recovery.sql"), /STAGED ONLY/);
  } finally {
    db.close();
  }
});
