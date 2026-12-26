const UNKNOWN = Object.freeze({
  value: "UNKNOWN",
  kind: "neutral",
  detail: "Belum ada bukti yang dapat diverifikasi."
});

function countRows(entries, statusKey, allowedStatuses) {
  if (!Array.isArray(entries) || entries.length === 0) return null;
  const counts = new Map();
  let total = 0;

  for (const entry of entries) {
    const status = typeof entry?.[statusKey] === "string"
      ? entry[statusKey].trim().toUpperCase()
      : "";
    const count = entry?.count;
    if (!allowedStatuses.has(status) || !Number.isSafeInteger(count) || count < 0) return null;
    if (count > 0) counts.set(status, (counts.get(status) || 0) + count);
    total += count;
  }

  return total > 0 ? { counts, total } : null;
}

function countOf(summary, status) {
  return summary.counts.get(status) || 0;
}

export function summarizeOutboxCounts(entries) {
  const summary = countRows(entries, "status", new Set(["PENDING", "SENDING", "SENT", "FAILED", "UNKNOWN"]));
  if (!summary) return UNKNOWN;

  const failed = countOf(summary, "FAILED");
  if (failed > 0) {
    return { value: "FAILED", kind: "danger", detail: failed + " item gagal dikirim." };
  }

  const unknown = countOf(summary, "UNKNOWN");
  if (unknown > 0) {
    return { value: "UNKNOWN", kind: "neutral", detail: unknown + " item memiliki hasil provider yang belum dapat dipastikan." };
  }

  const pending = countOf(summary, "PENDING") + countOf(summary, "SENDING");
  if (pending > 0) {
    return { value: "PENDING", kind: "warning", detail: pending + " item masih menunggu atau sedang dikirim." };
  }

  const sent = countOf(summary, "SENT");
  if (sent === summary.total) {
    return {
      value: "PROVIDER ACCEPTED",
      kind: "success",
      detail: sent + " pesan diterima provider; ini bukan bukti email masuk ke inbox."
    };
  }

  return UNKNOWN;
}

export function summarizeWebhookCounts(entries) {
  const summary = countRows(entries, "processing_status", new Set([
    "WAITING_FOR_ORDER", "PENDING", "PROCESSING", "PROCESSED", "RETRY",
    "NEEDS_MANUAL_REVIEW", "TERMINAL"
  ]));
  if (!summary) return UNKNOWN;

  const review = countOf(summary, "NEEDS_MANUAL_REVIEW");
  if (review > 0) {
    return { value: "REVIEW REQUIRED", kind: "danger", detail: review + " event memerlukan pemeriksaan manual." };
  }

  const pending = ["WAITING_FOR_ORDER", "PENDING", "PROCESSING", "RETRY"]
    .reduce((total, status) => total + countOf(summary, status), 0);
  if (pending > 0) {
    return { value: "IN PROGRESS", kind: "warning", detail: pending + " event belum selesai diproses." };
  }

  const processed = countOf(summary, "PROCESSED") + countOf(summary, "TERMINAL");
  if (processed === summary.total) {
    return {
      value: "PROCESSED",
      kind: "success",
      detail: processed + " event selesai diproses; ini bukan bukti pembayaran berhasil atau settled."
    };
  }

  return UNKNOWN;
}

export function summarizeCronEvent(entry) {
  const action = typeof entry?.action === "string" ? entry.action.trim().toUpperCase() : "";
  if (action === "CRON_DAILY_SUCCESS") {
    return { value: "SUCCESS RECORDED", kind: "success", detail: "Event sukses job harian tercatat pada audit log." };
  }
  if (action === "CRON_DAILY_FAILED") {
    return { value: "FAILED", kind: "danger", detail: "Event kegagalan job harian tercatat pada audit log." };
  }
  return UNKNOWN;
}

export function summarizeBackupEvent(entry) {
  const action = typeof entry?.action === "string" ? entry.action.trim().toUpperCase() : "";
  if (!/^BACKUP_[A-Z0-9_]+$/.test(action)) return UNKNOWN;
  if (/FAILED|ERROR/.test(action)) {
    return { value: "FAILED EVENT", kind: "danger", detail: "Audit log mencatat event backup gagal; periksa bukti operasi terkait." };
  }
  return {
    value: "RECORDED",
    kind: "neutral",
    detail: "Event audit tercatat, bukan bukti archive, restore, atau recovery berhasil."
  };
}

export function summarizeHealthRecord(record) {
  const status = typeof record?.status === "string" ? record.status.trim().toUpperCase() : "";
  if (!status || status === "UNKNOWN") return UNKNOWN;

  if (["FAILED", "ERROR", "DEGRADED", "UNHEALTHY"].includes(status)) {
    return {
      value: "RECORDED " + status,
      kind: "danger",
      detail: "Catatan audit health; bukan heartbeat realtime."
    };
  }

  return {
    value: "RECORDED " + status.slice(0, 32),
    kind: "neutral",
    detail: "Catatan audit historis; bukan heartbeat realtime atau status layanan saat ini."
  };
}
