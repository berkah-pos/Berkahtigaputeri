#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import {
  LEGACY_APPLICATION_TABLES,
  POLICY_APPLICATION_TABLES
} from "./production-d1-backup.mjs";

const EXPECTED_ACCOUNT_ID = "151c6548f787c6ccb240876d2a747140";
const EXPECTED_TEST_D1_ID = "c482177c-fcbf-4082-abcc-f8e868a4347b";
const APPROVED_TABLE_GENERATIONS = Object.freeze([
  LEGACY_APPLICATION_TABLES,
  POLICY_APPLICATION_TABLES
]);

function resolveAllowedTables(allowedTables = LEGACY_APPLICATION_TABLES) {
  if (!Array.isArray(allowedTables)) {
    throw new Error("Restore SQL table allowlist must be one approved schema generation.");
  }
  const actual = [...allowedTables].sort();
  const approved = APPROVED_TABLE_GENERATIONS.find(candidate =>
    JSON.stringify([...candidate].sort()) === JSON.stringify(actual)
  );
  if (!approved) {
    throw new Error("Restore SQL table allowlist is not an approved schema generation.");
  }
  return new Set(approved);
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

export function splitSqlStatements(sql) {
  const statements = [];
  let current = "";
  let quote = null;
  let lineComment = false;
  let blockComment = false;

  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (lineComment) {
      if (ch === "\n") {
        lineComment = false;
        current += "\n";
      }
      continue;
    }
    if (blockComment) {
      if (ch === "*" && next === "/") {
        blockComment = false;
        i += 1;
        current += " ";
      }
      continue;
    }
    if (quote) {
      current += ch;
      if (quote === "]" && ch === "]") {
        quote = null;
      } else if (ch === quote) {
        if (next === quote && quote !== "]") {
          current += next;
          i += 1;
        } else {
          quote = null;
        }
      }
      continue;
    }
    if (ch === "-" && next === "-") {
      lineComment = true;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      blockComment = true;
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === "[") {
      quote = "]";
      current += ch;
      continue;
    }
    if (ch === ";") {
      const statement = current.trim();
      if (statement) statements.push(statement);
      current = "";
      continue;
    }
    current += ch;
  }

  if (quote || blockComment) throw new Error("Backup SQL has an unterminated quoted value or comment.");
  const last = current.trim();
  if (last) statements.push(last);
  return statements;
}

function restoreStatementTable(statement, allowedTables) {
  const identifier = '("(?:[^"]|"")*"|`[^`]+`|\\[[^\\]]+\\]|[A-Za-z_][A-Za-z0-9_]*)';
  const insert = statement.match(new RegExp(
    "^INSERT(?:\\s+OR\\s+(?:ABORT|FAIL|IGNORE|REPLACE|ROLLBACK))?\\s+INTO\\s+" + identifier,
    "i",
  ));
  const deletion = statement.match(new RegExp("^DELETE\\s+FROM\\s+" + identifier, "i"));
  const match = insert ?? deletion;
  if (!match) throw new Error("Restore SQL contains a statement other than INSERT or DELETE or the exact PRAGMA defer_foreign_keys = ON directive.");
  const token = match[1];
  const table = token.startsWith('"')
    ? token.slice(1, -1).replaceAll('""', '"')
    : token.startsWith("`") || token.startsWith("[")
      ? token.slice(1, -1)
      : token;
  if (!allowedTables.has(table)) {
    throw new Error("Restore SQL references a table outside the " + allowedTables.size +
      "-table allowlist: " + table);
  }
  return table;
}

export function validateRestoreSql(sql, options = {}) {
  const allowedTables = resolveAllowedTables(options.allowedTables ?? LEGACY_APPLICATION_TABLES);
  const statements = splitSqlStatements(sql);
  if (!statements.length) throw new Error("Restore SQL contains no statements.");

  let deferForeignKeys = false;
  const dataStatements = [];
  const tables = [];

  for (const statement of statements) {
    if (/^PRAGMA\s+defer_foreign_keys\s*=\s*(?:ON|TRUE|1)$/i.test(statement)) {
      if (deferForeignKeys) {
        throw new Error("Restore SQL contains a duplicate defer_foreign_keys directive.");
      }
      deferForeignKeys = true;
      continue;
    }
    tables.push(restoreStatementTable(statement, allowedTables));
    dataStatements.push(statement);
  }

  if (!dataStatements.length) {
    throw new Error("Restore SQL contains no allowlisted data statements.");
  }

  // D1 executes the SQL string as one implicit transaction. Keep the one
  // permitted deferral directive first, even when the export placed it after
  // the script's DELETE statements.
  const orderedStatements = [
    ...(deferForeignKeys ? ["PRAGMA defer_foreign_keys = ON"] : []),
    ...dataStatements,
  ];

  return {
    statementCount: statements.length,
    tables: [...new Set(tables)].sort(),
    sql: orderedStatements.join(";\n") + ";",
    schema_table_count: allowedTables.size
  };
}

async function main() {
  const [mode, value] = process.argv.slice(2);
  if (!["--sql", "--restore-file"].includes(mode) || !value) {
    fail("Usage: d1-rest-test.mjs --sql '<SQL>' | --restore-file <allowlisted-restore.sql>");
  }

  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID ?? "";
  const token = process.env.CLOUDFLARE_API_TOKEN ?? "";
  if (accountId !== EXPECTED_ACCOUNT_ID) fail("Refusing unexpected Cloudflare account ID.");
  if (!token) fail("CLOUDFLARE_API_TOKEN is required.");
  if (process.env.TEST_D1_DATABASE_ID && process.env.TEST_D1_DATABASE_ID !== EXPECTED_TEST_D1_ID) {
    fail("Refusing unexpected TEST D1 database ID.");
  }

  const isRestore = mode === "--restore-file";
  const sql = isRestore ? await readFile(value, "utf8") : value;
  if (!sql.trim()) fail("SQL input is empty.");

  const requestSql = isRestore ? validateRestoreSql(sql).sql : sql;

  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${EXPECTED_ACCOUNT_ID}/d1/database/${EXPECTED_TEST_D1_ID}/query`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ sql: requestSql }),
  });
  const text = await response.text();
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    fail("Cloudflare D1 REST API returned a non-JSON response (HTTP " + response.status + ").");
  }
  if (!response.ok || payload?.success !== true ||
      !Array.isArray(payload?.result) ||
      payload.result.some((item) => item?.success === false)) {
    const errors = (payload?.errors ?? []).map((item) => `${item.code ?? "?"}: ${item.message ?? "D1 API error"}`);
    const nested = (payload?.result ?? []).flatMap((item) =>
      (item?.errors ?? []).map((error) => `${error.code ?? "?"}: ${error.message ?? "D1 query error"}`),
    );
    fail("Cloudflare D1 TEST API request failed (HTTP " + response.status + "): " +
      [...errors, ...nested].join("; "));
  }

  if (isRestore) {
    const changed = payload.result.reduce((sum, item) => sum + Number(item?.meta?.changes ?? 0), 0);
    console.log("TEST-only D1 REST restore batch completed. Reported changed rows: " + changed);
  } else {
    process.stdout.write(JSON.stringify(payload));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => fail(error instanceof Error ? error.message : String(error)));
}
