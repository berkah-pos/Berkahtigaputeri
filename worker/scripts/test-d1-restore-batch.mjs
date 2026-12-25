const EXPECTED_TEST_D1_ID = "c482177c-fcbf-4082-abcc-f8e868a4347b";

export async function executeTestD1RestoreBatch({
  db,
  bindingName,
  configuredDatabaseId,
  confirmation,
  plan
}) {
  if (bindingName !== "RESTORE_DB" ||
      configuredDatabaseId !== EXPECTED_TEST_D1_ID ||
      !db || typeof db.prepare !== "function" || typeof db.batch !== "function" ||
      plan?.target_database_id !== EXPECTED_TEST_D1_ID ||
      plan?.atomic_transport !== "RESTORE_DB.batch") {
    throw new Error("Refusing restore: only the separately configured isolated TEST-only RESTORE_DB binding may execute this plan.");
  }

  if (plan.mode === "ALREADY_IMPORTED") {
    if (!Array.isArray(plan.statements) || plan.statements.length !== 0) {
      throw new Error("Already-imported restore result must not include write statements.");
    }
    return Object.freeze({
      status: "ALREADY_IMPORTED",
      batch_called: false,
      statement_count: 0
    });
  }

  if (plan.mode !== "EMPTY_POLICY_HISTORY_INITIAL_IMPORT" ||
      !Array.isArray(plan.statements) ||
      plan.statements.length === 0 ||
      plan.statements.length !== plan.statement_count) {
    throw new Error("Restore plan is incomplete or not executable.");
  }

  if (plan.requires_explicit_owner_confirmation !== true ||
      confirmation !== "RESTORE_TEST_V2_INITIAL_IMPORT") {
    throw new Error("Explicit owner confirmation is required for the one-time TEST v2 initial import.");
  }

  const prepared = plan.statements.map(statement => {
    if (!statement || typeof statement.sql !== "string" ||
        !Array.isArray(statement.params)) {
      throw new Error("Restore batch contains an invalid prepared statement descriptor.");
    }
    const sql = db.prepare(statement.sql);
    return statement.params.length > 0
      ? sql.bind(...statement.params)
      : sql;
  });

  // D1Database.batch() is required here because D1 documents it as one
  // SQLite transaction. There is deliberately no REST /query or multi-chunk
  // fallback: one failing statement must roll back every prior statement.
  const results = await db.batch(prepared);
  if (!Array.isArray(results) || results.length !== prepared.length ||
      results.some(result => result?.success === false)) {
    throw new Error("TEST D1 restore batch did not return a complete successful result.");
  }
  return Object.freeze({
    status: "IMPORTED",
    batch_called: true,
    statement_count: prepared.length
  });
}
