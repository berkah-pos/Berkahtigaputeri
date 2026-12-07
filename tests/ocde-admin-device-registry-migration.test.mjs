import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  new URL("../migrations/0009_ocde_device_control_plane_checkin.sql", import.meta.url),
  "utf8"
);

test("migration adds a persisted signed control-plane check-in timestamp", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(
      "CREATE TABLE ocde_devices (" +
      "id TEXT PRIMARY KEY NOT NULL, " +
      "store_id TEXT NOT NULL, " +
      "installation_id TEXT NOT NULL, " +
      "claimed_at_epoch_ms INTEGER NOT NULL);" +
      "INSERT INTO ocde_devices (id, store_id, installation_id, claimed_at_epoch_ms) " +
      "VALUES ('device-00000001', 'store-0000001', 'installation-0001', 1000);"
    );
    db.exec(migration);
    const columns = db.prepare("PRAGMA table_info(ocde_devices)").all();
    assert.ok(columns.some((column) => column.name === "last_signed_status_checkin_at_epoch_ms"));
    const before = db.prepare("SELECT last_signed_status_checkin_at_epoch_ms FROM ocde_devices WHERE id = ?")
      .get("device-00000001");
    assert.equal(before.last_signed_status_checkin_at_epoch_ms, null);
    db.prepare(
      "UPDATE ocde_devices SET last_signed_status_checkin_at_epoch_ms = ? " +
      "WHERE id = ? AND installation_id = ?"
    ).run(2500, "device-00000001", "installation-0001");
    const after = db.prepare("SELECT last_signed_status_checkin_at_epoch_ms FROM ocde_devices WHERE id = ?")
      .get("device-00000001");
    assert.equal(after.last_signed_status_checkin_at_epoch_ms, 2500);
  } finally {
    db.close();
  }
});
