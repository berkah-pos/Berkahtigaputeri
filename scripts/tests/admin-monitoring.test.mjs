import test from "node:test";
import assert from "node:assert/strict";
import {
  summarizeBackupEvent,
  summarizeCronEvent,
  summarizeHealthRecord,
  summarizeOutboxCounts,
  summarizeWebhookCounts
} from "../../src/scripts/admin-monitoring.js";

test("email outbox does not treat queued or sending messages as delivered", () => {
  assert.equal(summarizeOutboxCounts([]).value, "UNKNOWN");
  assert.deepEqual(summarizeOutboxCounts([{ status: "PENDING", count: 2 }]), {
    value: "PENDING", kind: "warning", detail: "2 item masih menunggu atau sedang dikirim."
  });
  assert.equal(summarizeOutboxCounts([
    { status: "SENT", count: 3 }, { status: "SENDING", count: 1 }
  ]).value, "PENDING");
  assert.equal(summarizeOutboxCounts([{ status: "UNKNOWN", count: 1 }]).value, "UNKNOWN");
  assert.equal(summarizeOutboxCounts([{ status: "FAILED", count: 1 }]).kind, "danger");
});

test("only all-SENT outbox rows are described as provider-accepted, not inbox-delivered", () => {
  const summary = summarizeOutboxCounts([{ status: "SENT", count: 4 }]);
  assert.equal(summary.value, "PROVIDER ACCEPTED");
  assert.equal(summary.kind, "success");
  assert.match(summary.detail, /bukan bukti email masuk ke inbox/);
});

test("webhook states distinguish in-progress, review, and processed events", () => {
  assert.equal(summarizeWebhookCounts([]).value, "UNKNOWN");
  assert.equal(summarizeWebhookCounts([
    { processing_status: "PROCESSED", count: 2 }, { processing_status: "RETRY", count: 1 }
  ]).value, "IN PROGRESS");
  assert.equal(summarizeWebhookCounts([{ processing_status: "NEEDS_MANUAL_REVIEW", count: 1 }]).kind, "danger");
  const done = summarizeWebhookCounts([
    { processing_status: "PROCESSED", count: 2 }, { processing_status: "TERMINAL", count: 1 }
  ]);
  assert.equal(done.value, "PROCESSED");
  assert.match(done.detail, /bukan bukti pembayaran berhasil atau settled/);
});

test("unknown webhook status and malformed counts fail closed to UNKNOWN", () => {
  assert.equal(summarizeWebhookCounts([{ processing_status: "NEW_STATUS", count: 1 }]).value, "UNKNOWN");
  assert.equal(summarizeWebhookCounts([{ processing_status: "PROCESSED", count: -1 }]).value, "UNKNOWN");
});

test("cron monitoring only marks recognized daily outcomes", () => {
  assert.equal(summarizeCronEvent(null).value, "UNKNOWN");
  assert.equal(summarizeCronEvent({ action: "CRON_DAILY_SUCCESS" }).kind, "success");
  assert.equal(summarizeCronEvent({ action: "CRON_DAILY_FAILED" }).kind, "danger");
  assert.equal(summarizeCronEvent({ action: "CRON_NEW_JOB_SUCCESS" }).value, "UNKNOWN");
});

test("backup audit events never become success evidence merely because an event exists", () => {
  assert.equal(summarizeBackupEvent(null).value, "UNKNOWN");
  const recorded = summarizeBackupEvent({ action: "BACKUP_ARCHIVE_COMPLETED" });
  assert.equal(recorded.value, "RECORDED");
  assert.equal(recorded.kind, "neutral");
  assert.match(recorded.detail, /bukan bukti archive, restore, atau recovery berhasil/);
  assert.equal(summarizeBackupEvent({ action: "BACKUP_RESTORE_FAILED" }).kind, "danger");
});

test("health audit records are never presented as a current green health check", () => {
  assert.equal(summarizeHealthRecord(null).value, "UNKNOWN");
  assert.equal(summarizeHealthRecord({ status: "UNKNOWN" }).kind, "neutral");
  const ok = summarizeHealthRecord({ status: "OK" });
  assert.equal(ok.value, "RECORDED OK");
  assert.equal(ok.kind, "neutral");
  assert.match(ok.detail, /bukan heartbeat realtime/);
  assert.equal(summarizeHealthRecord({ status: "DEGRADED" }).kind, "danger");
  assert.equal(summarizeHealthRecord({ status: "UNRECOGNIZED" }).kind, "neutral");
});

test("malformed monitoring rows never become a success state", () => {
  assert.equal(summarizeOutboxCounts([{ status: "SENT", count: "4" }]).value, "UNKNOWN");
  assert.equal(summarizeOutboxCounts([{ status: "NOT_A_STATUS", count: 1 }]).value, "UNKNOWN");
});
