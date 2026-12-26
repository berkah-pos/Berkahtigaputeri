import {
  summarizeBackupEvent,
  summarizeCronEvent,
  summarizeHealthRecord,
  summarizeOutboxCounts,
  summarizeWebhookCounts
} from "./admin-monitoring.js";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const state = {
  csrf: "",
  setupToken: "",
  enrollmentId: "",
  otpauthUri: "",
  recoveryCodes: null,
  recoveryId: "",
  recoveryOtpauthUri: "",
  recoveryProvisioningCopied: false,
  licenseToken: "",
  recoveryToken: "",
  licenseOffset: 0,
  auditOffset: 0,
  licenseLimit: 25,
  auditLimit: 50,
  licenses: [],
  config: null,
  configInvalid: false,
  policy: null,
  policyHistory: [],
  policyRevisions: [],
  policyFeatureFlags: [],
  policyDraft: null,
  policyPendingApply: null,
  policyRescheduleRevisionId: null,
  policyPendingSchedule: null,
  policyCancelDraft: null
};

class AdminApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function showMessage(target, message, kind = "success") {
  const element = typeof target === "string" ? $(target) : target;
  if (!element) return;
  element.textContent = message || "";
  if (message) element.dataset.kind = kind;
  else delete element.dataset.kind;
  element.hidden = !message;
}

function setStatus(element, status, kind = "neutral") {
  if (!element) return;
  element.textContent = status || "UNKNOWN";
  element.className = "admin-status admin-status--" + kind;
}

function makeElement(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined && text !== null) element.textContent = String(text);
  if (className) element.className = className;
  return element;
}

function formatTime(value) {
  if (!value || typeof value !== "string") return "Waktu tidak tersedia";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Waktu tidak valid";
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium", timeStyle: "medium", timeZone: "UTC"
  }).format(date) + " UTC";
}

function maskEmail(value) {
  if (typeof value !== "string" || !value.includes("@")) return "•••";
  const [local, domain] = value.split("@", 2);
  return (local.slice(0, 1) || "•") + "***@" + (domain.slice(0, 1) || "•") + "***";
}

function maskHwid(value) {
  if (typeof value !== "string" || !value) return "•••";
  const suffix = value.replace(/[^\da-f]/gi, "").slice(-4);
  return suffix ? "••• …" + suffix : "•••";
}

function shortIdentifier(value) {
  if (typeof value !== "string" || !value) return "—";
  return value.length > 10 ? value.slice(0, 7) + "…" : value;
}

async function apiRequest(path, options = {}) {
  const method = options.method || "GET";
  const headers = new Headers({ Accept: "application/json" });
  const request = { method, headers, credentials: "same-origin", cache: "no-store" };
  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
    request.body = JSON.stringify(options.body);
  }
  if (options.csrf) {
    if (!state.csrf) throw new AdminApiError("Token CSRF tidak tersedia. Silakan login ulang.", 401, "CSRF_MISSING");
    headers.set("X-CSRF-Token", state.csrf);
  }
  let response;
  try {
    response = await fetch(path, request);
  } catch {
    throw new AdminApiError("Layanan tidak dapat dijangkau. Periksa koneksi dan coba kembali.", 0, "NETWORK_ERROR");
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new AdminApiError("Respons layanan tidak dapat dibaca.", response.status, "INVALID_RESPONSE");
  }
  if (!response.ok || payload?.ok !== true) {
    const code = payload?.error?.code || "REQUEST_FAILED";
    const message = payload?.error?.message || "Permintaan tidak dapat diproses.";
    throw new AdminApiError(message, response.status, code);
  }
  return payload.data;
}

function isUnauthorized(error) {
  return error instanceof AdminApiError && error.status === 401;
}

function showAuthScreen(message = "") {
  state.csrf = "";
  state.policyDraft = null;
  state.policyPendingApply = null;
  if ($("#policy-totp")) $("#policy-totp").value = "";
  $("#owner-screen").hidden = true;
  $("#auth-screen").hidden = false;
  $("#logout-button").hidden = true;
  showMessage("#global-message", message, message ? "error" : "success");
}

function expireSession() {
  showAuthScreen("Sesi berakhir atau tidak valid. Login kembali untuk melanjutkan.");
}

function handleProtectedError(error, target = "#global-message") {
  if (isUnauthorized(error)) {
    expireSession();
    return;
  }
  showMessage(target, error.message || "Layanan admin gagal diproses.", "error");
}

async function copyOnce(value, statusTarget, successMessage) {
  if (typeof value !== "string" || !value) {
    showMessage(statusTarget, "Data sekali-pakai sudah tidak tersedia. Ulangi proses melalui prosedur owner.", "error");
    return false;
  }
  try {
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
      throw new Error("CLIPBOARD_UNAVAILABLE");
    }
    await navigator.clipboard.writeText(value);
    showMessage(statusTarget, successMessage);
    return true;
  } catch {
    showMessage(statusTarget, "Browser menolak akses clipboard. Izinkan clipboard pada halaman HTTPS lalu ulangi proses; token tidak akan ditampilkan di layar.", "error");
    return false;
  }
}

function renderEventList(container, entries, emptyMessage, labelForEntry) {
  container.replaceChildren();
  if (!Array.isArray(entries) || entries.length === 0) {
    container.append(makeElement("p", emptyMessage, "admin-empty"));
    return;
  }
  for (const entry of entries) {
    const row = makeElement("div", undefined, "admin-event");
    const copy = makeElement("div");
    const title = labelForEntry(entry);
    copy.append(makeElement("strong", title));
    copy.append(makeElement("small", formatTime(entry.created_at)));
    row.append(copy);
    container.append(row);
  }
}

function renderCountList(container, entries, statusKey) {
  container.replaceChildren();
  if (!Array.isArray(entries) || entries.length === 0) {
    container.append(makeElement("p", "Tidak ada catatan pada saat pemeriksaan.", "admin-empty"));
    return { total: 0, failed: 0 };
  }
  let total = 0;
  let failed = 0;
  for (const item of entries) {
    const status = typeof item?.[statusKey] === "string" ? item[statusKey] : "UNKNOWN";
    const count = Number.isSafeInteger(item?.count) && item.count >= 0 ? item.count : 0;
    total += count;
    if (/FAILED|ERROR|REJECTED|DEAD|UNKNOWN/i.test(status)) failed += count;
    const row = makeElement("div", undefined, "admin-event");
    const copy = makeElement("div");
    copy.append(makeElement("strong", status));
    copy.append(makeElement("small", count + " item"));
    row.append(copy);
    container.append(row);
  }
  return { total, failed };
}

async function loadMonitoring() {
  const metrics = $("#monitoring-metrics");
  const metricRows = [];
  try {
    const data = await apiRequest("/api/admin/monitoring");
    const worker = data?.worker || {};
    metricRows.push({
      label: "Worker API",
      value: worker.status === "OK" ? "REACHABLE" : "UNKNOWN",
      detail: worker.server_time_utc ? formatTime(worker.server_time_utc) : "Waktu server tidak tersedia",
      kind: worker.status === "OK" ? "success" : "neutral"
    });
    $("#monitoring-time").textContent = worker.server_time_utc ? formatTime(worker.server_time_utc) : "Waktu server UNKNOWN";

    renderCountList($("#email-events"), data?.email_outbox, "status");
    const email = summarizeOutboxCounts(data?.email_outbox);
    setStatus($("#email-status"), email.value, email.kind);
    metricRows.push({ label: "Email outbox", value: email.value, detail: email.detail, kind: email.kind });

    const webhookStatus = summarizeWebhookCounts(data?.webhook_events);
    metricRows.push({ label: "Webhook", value: webhookStatus.value, detail: webhookStatus.detail, kind: webhookStatus.kind });

    const cron = Array.isArray(data?.cron_runs) ? data.cron_runs : [];
    renderEventList($("#cron-events"), cron, "Belum ada run cron yang tercatat.", entry => {
      if (entry.action === "CRON_DAILY_FAILED") return "FAILED · " + entry.action;
      if (entry.action === "CRON_DAILY_SUCCESS") return "SUCCESS · " + entry.action;
      return String(entry.action || "CRON EVENT");
    });
    const latestCron = cron[0];
    const cronSummary = summarizeCronEvent(latestCron);
    setStatus($("#cron-status"), cronSummary.value, cronSummary.kind);

    const backups = Array.isArray(data?.backup_runs) ? data.backup_runs : [];
    renderEventList($("#backup-events"), backups, "Belum ada event backup di audit log.", entry => {
      const action = String(entry.action || "BACKUP EVENT");
      return (/FAILED|ERROR/i.test(action) ? "FAILED · " : "RECORDED · ") + action;
    });
    const latestBackup = backups[0];
    const backupSummary = summarizeBackupEvent(latestBackup);
    setStatus($("#backup-status"), backupSummary.value, backupSummary.kind);
    metricRows.push({
      label: "Backup",
      value: backupSummary.value,
      detail: [backupSummary.detail, latestBackup?.created_at ? formatTime(latestBackup.created_at) : null].filter(Boolean).join(" · "),
      kind: backupSummary.kind
    });

    const health = data?.latest_health_record;
    const healthSummary = summarizeHealthRecord(health);
    $("#health-detail").replaceChildren();
    if (health && typeof health === "object") {
      $("#health-detail").append(makeElement("strong", healthSummary.value));
      $("#health-detail").append(makeElement("small", formatTime(health.created_at)));
      $("#health-detail").append(makeElement("small", healthSummary.detail));
      setStatus($("#health-status"), healthSummary.value, healthSummary.kind);
    } else {
      $("#health-detail").append(makeElement("p", "Tidak ada health record khusus pada audit log.", "admin-empty"));
      setStatus($("#health-status"), "UNKNOWN", "neutral");
    }

    metrics.replaceChildren();
    for (const metric of metricRows) {
      const card = makeElement("div", undefined, "admin-metric");
      card.append(makeElement("span", metric.label));
      card.append(makeElement("strong", metric.value));
      card.append(makeElement("small", metric.detail));
      metrics.append(card);
    }

  } catch (error) {
    metrics.replaceChildren(makeElement("p", "Monitoring gagal dimuat. Status layanan ditandai UNKNOWN.", "admin-empty"));
    for (const selector of ["#email-events", "#cron-events", "#backup-events", "#health-detail"]) {
      $(selector).replaceChildren(makeElement("p", "Data tidak tersedia karena pemeriksaan gagal.", "admin-empty"));
    }
    for (const selector of ["#email-status", "#cron-status", "#backup-status", "#health-status"]) setStatus($(selector), "UNKNOWN", "neutral");
    handleProtectedError(error);
  }
}

function setSelectOptions(select, licenses) {
  const selected = select.value;
  select.replaceChildren(new Option("Pilih lisensi", ""));
  for (const license of licenses) {
    const label = shortIdentifier(license.id) + " · " + maskEmail(license.email_masked) + " · " + String(license.plan || "—");
    select.add(new Option(label, String(license.id)));
  }
  if (selected && licenses.some(item => String(item.id) === selected)) select.value = selected;
}

function renderLicenses(rows, meta = {}) {
  const body = $("#license-rows");
  body.replaceChildren();
  state.licenses = Array.isArray(rows) ? rows : [];
  if (!state.licenses.length) {
    body.append(makeElement("tr", undefined));
    const cell = makeElement("td", "Tidak ada lisensi pada filter ini.", "admin-empty");
    cell.colSpan = 8;
    body.firstChild.append(cell);
  } else {
    for (const license of state.licenses) {
      const row = makeElement("tr");
      row.append(makeElement("td", shortIdentifier(license.id)));
      row.append(makeElement("td", maskEmail(license.email_masked)));
      row.append(makeElement("td", maskHwid(license.hwid_masked)));
      row.append(makeElement("td", license.plan || "—"));
      row.append(makeElement("td", license.active_through || "—"));
      row.append(makeElement("td", license.status || "UNKNOWN"));
      row.append(makeElement("td", license.key_version === undefined ? "—" : "v" + license.key_version));
      const actionCell = makeElement("td");
      const resend = makeElement("button", "Resend");
      resend.type = "button";
      resend.className = "admin-button admin-button--secondary";
      resend.dataset.action = "resend";
      resend.dataset.licenseId = String(license.id || "");
      actionCell.append(resend);
      row.append(actionCell);
      body.append(row);
    }
  }
  const limit = Number(meta.limit) || state.licenseLimit;
  const offset = Number(meta.offset) || 0;
  $("#license-count").textContent = (state.licenses.length ? state.licenses.length + " ditampilkan" : "0 lisensi") + " · offset " + offset;
  $("#license-page-label").textContent = "Halaman " + (Math.floor(offset / limit) + 1);
  $("#license-prev-button").disabled = offset <= 0;
  $("#license-next-button").disabled = state.licenses.length < limit;
  setSelectOptions($("#resend-license-select"), state.licenses);
  setSelectOptions($("#reset-license-select"), state.licenses);
}

async function loadLicenses() {
  const status = $("#license-status-filter").value;
  const params = new URLSearchParams({ limit: String(state.licenseLimit), offset: String(state.licenseOffset) });
  if (status) params.set("status", status);
  try {
    const data = await apiRequest("/api/admin/licenses?" + params.toString());
    renderLicenses(data?.licenses, data);
  } catch (error) {
    $("#license-rows").replaceChildren(makeElement("tr"));
    const cell = makeElement("td", "Daftar lisensi gagal dimuat.", "admin-empty");
    cell.colSpan = 8;
    $("#license-rows").firstChild.append(cell);
    handleProtectedError(error);
  }
}

function maskAuditTarget(value) {
  if (typeof value !== "string" || !value) return "—";
  return shortIdentifier(value);
}

function renderAudit(entries, meta = {}) {
  const body = $("#audit-rows");
  body.replaceChildren();
  const rows = Array.isArray(entries) ? entries : [];
  if (!rows.length) {
    const row = makeElement("tr");
    const cell = makeElement("td", "Belum ada audit entry.", "admin-empty");
    cell.colSpan = 5;
    row.append(cell);
    body.append(row);
  } else {
    for (const entry of rows) {
      const row = makeElement("tr");
      row.append(makeElement("td", formatTime(entry.created_at)));
      row.append(makeElement("td", entry.actor_type === "ADMIN" || entry.actor_type === "OWNER" ? "Owner" : String(entry.actor_type || "SYSTEM")));
      row.append(makeElement("td", String(entry.action || "UNKNOWN")));
      row.append(makeElement("td", (entry.target_type || "—") + " · " + maskAuditTarget(entry.target_id)));
      row.append(makeElement("td", String(entry.alert_status || "UNKNOWN")));
      body.append(row);
    }
  }
  const limit = Number(meta.limit) || state.auditLimit;
  const offset = Number(meta.offset) || 0;
  $("#audit-count").textContent = rows.length + " entry";
  $("#audit-page-label").textContent = "Halaman " + (Math.floor(offset / limit) + 1);
  $("#audit-prev-button").disabled = offset <= 0;
  $("#audit-next-button").disabled = rows.length < limit;
}

async function loadAudit() {
  const params = new URLSearchParams({ limit: String(state.auditLimit), offset: String(state.auditOffset) });
  try {
    const data = await apiRequest("/api/admin/audit?" + params.toString());
    renderAudit(data?.entries, data);
  } catch (error) {
    $("#audit-rows").replaceChildren(makeElement("tr"));
    const cell = makeElement("td", "Audit gagal dimuat.", "admin-empty");
    cell.colSpan = 5;
    $("#audit-rows").firstChild.append(cell);
    handleProtectedError(error);
  }
}

const configLabels = {
  trial_days: "Durasi trial (hari)",
  monthly_days: "Durasi bulanan (hari)",
  annual_days: "Durasi tahunan (hari)",
  grace_days: "Grace period (hari)",
  reminder_paid_days: "Pengingat lisensi berbayar (hari sebelum expiry)",
  reminder_trial_days: "Pengingat trial (hari sebelum expiry)",
  price_monthly: "Harga bulanan (IDR)",
  price_annual: "Harga tahunan (IDR)",
  hwid_reset_cooldown_days: "Cooldown reset HWID (hari)",
  verification_expiry_minutes: "Masa berlaku verifikasi email (menit)",
  trial_enabled: "Aktifkan trial"
};

function configValueText(value) {
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "boolean") return value ? "Aktif" : "Nonaktif";
  return String(value ?? "");
}

function configField(key, value, defaultValue, range) {
  const wrapper = makeElement("div", undefined, "admin-config-field");
  const label = makeElement("label", configLabels[key] || key);
  label.htmlFor = "config-" + key;
  const input = document.createElement("input");
  input.id = "config-" + key;
  input.name = key;
  input.dataset.key = key;
  if (typeof value === "boolean") {
    input.type = "checkbox";
    input.checked = value;
    input.value = "true";
  } else if (Array.isArray(value)) {
    input.type = "text";
    input.value = value.join(", ");
    input.autocomplete = "off";
    input.dataset.kind = "integer-list";
  } else {
    input.type = "number";
    input.step = "1";
    input.value = String(value);
    input.dataset.kind = "integer";
    if (Number.isFinite(range?.min)) input.min = String(range.min);
    if (Number.isFinite(range?.max)) input.max = String(range.max);
  }
  const rangeText = range?.min !== undefined
    ? "Range: " + range.min + "–" + range.max + " · Default: " + configValueText(defaultValue)
    : (Array.isArray(value) ? "Integer 0–400, tanpa duplikasi · Default: " : "Default: ") + configValueText(defaultValue);
  wrapper.append(label, input, makeElement("small", rangeText));
  return wrapper;
}

function renderConfig(data) {
  state.config = data;
  state.configInvalid = false;
  const fields = $("#config-fields");
  fields.replaceChildren();
  const active = data?.active || {};
  const defaults = data?.defaults || {};
  const ranges = data?.ranges || {};
  const keys = Object.keys(configLabels);
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(active, key)) continue;
    fields.append(configField(key, active[key], defaults[key], ranges[key]));
  }
  $("#config-state").textContent = "SOURCE: D1";
  setStatus($("#config-state"), "VALID", "success");
  $("#config-updated-at").textContent = active.updated_at ? "Updated " + formatTime(active.updated_at) : "Waktu update tidak tersedia";
  $("#config-form button[type=submit]").disabled = false;
  syncConfigSaveTotpVisibility();
  
}

function invalidateConfig(message) {
  state.config = null;
  state.configInvalid = true;
  $("#config-fields").replaceChildren(makeElement("p", "Konfigurasi belum dapat divalidasi. Nilai default tidak digunakan sebagai pengganti konfigurasi D1.", "admin-empty"));
  setStatus($("#config-state"), "BLOCKED", "danger");
  $("#config-updated-at").textContent = "Pemeriksaan konfigurasi gagal.";
  $("#config-form button[type=submit]").disabled = true;
  
  showMessage("#config-message", message || "Konfigurasi tidak valid atau tidak tersedia.", "error");
}

async function loadConfig() {
  try {
    const data = await apiRequest("/api/admin/config");
    renderConfig(data);
    showMessage("#config-message", "");
  } catch (error) {
    invalidateConfig(error.message || "Konfigurasi gagal dimuat.");
    handleProtectedError(error);
  }
}

function policyValuesEqual(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function policyStatusForRevision(revision, currentId, events) {
  if (revision.id === currentId) return { label: "ACTIVE", kind: "success" };
  const terminal = Array.isArray(events)
    ? events.find(event => event.revision_id === revision.id && event.event_type === "SUPERSEDED")
    : null;
  if (terminal) {
    let action = "";
    try { action = JSON.parse(terminal.event_payload_json || "{}").action || ""; } catch {}
    if (action === "CANCELLED") return { label: "CANCELLED", kind: "neutral" };
    if (action === "RESCHEDULED") return { label: "RESCHEDULED", kind: "neutral" };
  }
  if (Array.isArray(events) && events.some(event => event.revision_id === revision.id && event.event_type === "REJECTED")) {
    return { label: "REJECTED", kind: "danger" };
  }
  if (revision.effective_at && new Date(revision.effective_at).getTime() > Date.now() &&
      Array.isArray(events) && events.some(event => event.revision_id === revision.id && event.event_type === "SCHEDULED")) {
    return { label: "SCHEDULED", kind: "warning" };
  }
  return { label: "SUPERSEDED", kind: "neutral" };
}

function renderPolicyCurrent(data) {
  state.policy = data;
  const active = data?.active_revision;
  $("#policy-active-revision").textContent = active ? "#" + active.revision_number : "REVISION 0";
  $("#policy-active-time").textContent = active?.activated_at ? formatTime(active.activated_at) : "Baseline belum diinisialisasi";
  $("#policy-active-checksum").textContent = active?.snapshot_sha256 ? shortIdentifier(active.snapshot_sha256) : "—";
  setStatus($("#policy-schema-state"), data?.initialized ? "READY" : "BASELINE NEEDED", data?.initialized ? "success" : "warning");
  $("#policy-schema-detail").textContent = data?.initialized
    ? "Immutable revision aktif"
    : "Baseline dibuat secara atomik saat apply pertama";
  if (state.policyPendingApply && active && active.revision_number > state.policyPendingApply.expectedRevision) {
    const committed = state.policyHistory.some(event => event.idempotency_key === state.policyPendingApply.idempotency_key);
    if (committed) {
      state.policyPendingApply = null;
      state.policyDraft = null;
      $("#policy-reason").disabled = false;
      $("#policy-reason").value = "";
      $("#policy-preview-details").replaceChildren();
      $("#policy-draft-state").textContent = "NONE";
      $("#policy-apply-button").disabled = true;
      $("#policy-apply-button").textContent = "Terapkan revision baru";
      showMessage("#policy-apply-message", "Apply sebelumnya telah tercatat. Status revision berhasil direkonsiliasi.", "success");
    } else {
      state.policyPendingApply = null;
      state.policyDraft = null;
      $("#policy-reason").disabled = false;
      $("#policy-reason").value = "";
      $("#policy-preview-details").replaceChildren();
      $("#policy-draft-state").textContent = "NONE";
      $("#policy-apply-button").disabled = true;
      $("#policy-apply-button").textContent = "Terapkan revision baru";
      showMessage("#policy-apply-message", "Revision berubah sejak percobaan sebelumnya. Draft lama dibatalkan; buat preview baru.", "error");
    }
  }
}

function renderPolicyPreview(preview, changes, rollbackFromRevision = null, rollbackFromRevisionId = null) {
  state.policyDraft = {
    changes,
    expectedRevision: Number(preview.expected_revision),
    rollbackFromRevision,
    rollbackFromRevisionId
  };
  $("#policy-preview-details").replaceChildren();
  const rows = Array.isArray(preview.diff) ? preview.diff : [];
  for (const item of rows) {
    const row = makeElement("div", undefined, "admin-event");
    const copy = makeElement("div");
    copy.append(makeElement("strong", configLabels[item.key] || item.key));
    copy.append(makeElement("small", configValueText(item.before) + "  →  " + configValueText(item.after)));
    row.append(copy);
    $("#policy-preview-details").append(row);
  }
  if (!rows.length) {
    $("#policy-preview-details").append(makeElement("p", "Tidak ada perubahan.", "admin-empty"));
  }
  const sensitive = ["price_monthly", "price_annual", "trial_days", "trial_enabled"]
    .some(key => Object.hasOwn(changes, key));
  setStatus($("#policy-risk-status"), sensitive ? "STEP-UP REQUIRED" : "STANDARD", sensitive ? "warning" : "success");
  $("#policy-risk-note").textContent = sensitive
    ? "Perubahan harga/trial memerlukan TOTP ulang pada saat apply."
    : "Perubahan ini tidak memerlukan TOTP step-up tambahan.";
  $("#policy-totp-field").hidden = !sensitive;
  $("#policy-totp").required = sensitive;
  $("#policy-totp").value = "";
  $("#policy-preview-empty").textContent = rollbackFromRevision
    ? "Preview rollback ke revision #" + rollbackFromRevision + ". Apply akan membuat revision baru; riwayat lama tetap utuh."
    : "Preview dibuat oleh Worker dan tidak menulis konfigurasi atau audit.";
  $("#policy-draft-state").textContent = "PREVIEW READY";
  $("#policy-effective-time").textContent = "Efektif langsung setelah commit";
  $("#policy-apply-button").disabled = !rows.length || $("#policy-reason").value.trim().length < 8;
  $("#policy-apply-button").textContent = "Terapkan revision baru";
  $("#policy-reason").disabled = false;
  showMessage("#policy-apply-message", "");
}

function renderPolicyHistory(history) {
  state.policyHistory = Array.isArray(history?.events) ? history.events : [];
  const rows = Array.isArray(history?.revisions) ? history.revisions : [];
  state.policyRevisions = rows;
  const body = $("#policy-history-rows");
  body.replaceChildren();
  if (!rows.length) {
    const row = makeElement("tr");
    const cell = makeElement("td", "Belum ada revision. Apply pertama akan membuat baseline dari konfigurasi tervalidasi.", "admin-empty");
    cell.colSpan = 8;
    row.append(cell);
    body.append(row);
  } else {
    const currentId = state.policy?.active_revision?.id || null;
    for (const revision of rows) {
      const status = policyStatusForRevision(revision, currentId, state.policyHistory);
      const row = makeElement("tr");
      row.append(makeElement("td", "#" + revision.revision_number));
      const statusCell = makeElement("td");
      const badge = makeElement("span", status.label, "admin-status admin-status--" + status.kind);
      statusCell.append(badge);
      row.append(statusCell);
      row.append(makeElement("td", String(revision.actor_type || "UNKNOWN") + " · " + shortIdentifier(revision.actor_id)));
      row.append(makeElement("td", formatTime(revision.created_at)));
      row.append(makeElement("td", revision.effective_at ? formatTime(revision.effective_at) : "Immediate after apply"));
      row.append(makeElement("td", revision.reason || "—"));
      row.append(makeElement("td", shortIdentifier(revision.snapshot_sha256)));
      const action = makeElement("td");
      if (status.label === "SCHEDULED") {
        const cancel = makeElement("button", "Cancel", "admin-button admin-button--quiet");
        cancel.type = "button";
        cancel.dataset.action = "policy-cancel-schedule";
        cancel.dataset.revisionId = revision.id;
        action.append(cancel);
        const reschedule = makeElement("button", "Reschedule", "admin-button admin-button--secondary");
        reschedule.type = "button";
        reschedule.dataset.action = "policy-reschedule";
        reschedule.dataset.revisionId = revision.id;
        action.append(reschedule);
      } else if (revision.id !== currentId && revision.snapshot?.policy) {
        const button = makeElement("button", "Preview rollback", "admin-button admin-button--secondary");
        button.type = "button";
        button.dataset.action = "policy-rollback";
        button.dataset.revisionId = revision.id;
        action.append(button);
      } else {
        action.append(makeElement("span", "—", "admin-muted"));
      }
      row.append(action);
      body.append(row);
    }
  }
  $("#policy-history-count").textContent = rows.length + " revision";
  const events = state.policyHistory;
  const eventList = $("#policy-event-rows");
  eventList.replaceChildren();
  if (!events.length) {
    eventList.append(makeElement("p", "Belum ada lifecycle event.", "admin-empty"));
  } else {
    for (const event of events) {
      const row = makeElement("div", undefined, "admin-event");
      const copy = makeElement("div");
      let eventAction = "";
      try { eventAction = JSON.parse(event.event_payload_json || "{}").action || ""; } catch {}
      copy.append(makeElement("strong", String(event.event_type || "UNKNOWN") + (eventAction ? " · " + eventAction : "") + " · revision " + shortIdentifier(event.revision_id)));
      copy.append(makeElement("small", formatTime(event.created_at) + " · " + String(event.actor_type || "SYSTEM") + " · " + String(event.reason || "—")));
      row.append(copy);
      eventList.append(row);
    }
  }
  $("#policy-event-count").textContent = events.length + " event";
}

function renderPolicyFeatureFlags(data) {
  const registry = Array.isArray(data?.registry) ? data.registry : [];
  state.policyFeatureFlags = registry;
  const target = $("#policy-feature-flags");
  target.replaceChildren();
  if (!registry.length) {
    target.append(makeElement("p", "Belum ada code-owned Worker feature flag yang memenuhi syarat. trial_enabled tetap merupakan policy lisensi; perilaku POS Android tidak dapat diubah secara remote.", "admin-empty"));
  } else {
    for (const flag of registry) {
      const row = makeElement("div", undefined, "admin-event");
      const copy = makeElement("div");
      copy.append(makeElement("strong", flag.key));
      copy.append(makeElement("small", "Default " + String(flag.default_value) + " · " + flag.risk_class + " · " + flag.scope + " · " + flag.effective_rule + " · " + flag.enforcement_point));
      row.append(copy);
      target.append(row);
    }
  }
  $("#policy-feature-flag-count").textContent = registry.length + " registered";
}
async function loadPolicyLifecycle() {
  try {
    const [current, history] = await Promise.all([
      apiRequest("/api/admin/policies"),
      apiRequest("/api/admin/policies/history?limit=100")
    ]);
    renderPolicyHistory(history);
    renderPolicyCurrent(current);
    if (!state.policyDraft) {
      $("#policy-draft-state").textContent = "NONE";
      $("#policy-preview-details").replaceChildren();
      $("#policy-preview-empty").textContent = "Buat draft dari tab Draft konfigurasi atau pilih revision lama untuk preview rollback.";
      $("#policy-apply-button").disabled = true;
      setStatus($("#policy-risk-status"), "NO PREVIEW", "neutral");
    }
  } catch (error) {
    state.policy = null;
    state.policyHistory = [];
    state.policyRevisions = [];
    $("#policy-active-revision").textContent = "UNKNOWN";
    $("#policy-active-checksum").textContent = "—";
    setStatus($("#policy-schema-state"), error.code === "POLICY_SCHEMA_UNAVAILABLE" ? "NOT ACTIVE" : "UNKNOWN", "warning");
    $("#policy-schema-detail").textContent = error.message || "Policy API belum tersedia.";
    $("#policy-history-rows").replaceChildren(makeElement("tr"));
    const cell = makeElement("td", "Policy history tidak tersedia. Skema/versioned API belum aktif atau sesi perlu login ulang.", "admin-empty");
    cell.colSpan = 7;
    $("#policy-history-rows").firstChild.append(cell);
    $("#policy-apply-button").disabled = true;
    if (isUnauthorized(error)) expireSession();
    else showMessage("#policy-apply-message", error.message || "Policy lifecycle gagal dimuat.", "error");
  }
}

function switchAdminView(view) {
  $(".admin-tabs button").forEach(item => item.classList.toggle("is-active", item.dataset.view === view));
  $(".admin-view").forEach(item => item.hidden = item.id !== "view-" + view);
}

async function createPolicyPreview(changes, rollbackFromRevision = null, rollbackFromRevisionId = null) {
  if (state.policyPendingApply) {
    throw new AdminApiError("Ada apply dengan hasil belum terkonfirmasi. Rekonsiliasi atau retry dengan idempotency key yang sama terlebih dahulu.", 409, "POLICY_APPLY_PENDING");
  }
  const validated = await apiRequest("/api/admin/policies/validate", {
    method: "POST", csrf: true, body: { changes }
  });
  if (!validated?.valid) throw new AdminApiError("Worker menolak perubahan policy.", 400, "INVALID_CONFIG");
  const preview = await apiRequest("/api/admin/policies/preview", {
    method: "POST", csrf: true, body: { changes: validated.normalized_changes }
  });
  renderPolicyPreview(preview, validated.normalized_changes, rollbackFromRevision, rollbackFromRevisionId);
  if (!rollbackFromRevision) $("#policy-reason").value = "";
  $("#policy-apply-button").disabled = $("#policy-reason").value.trim().length < 8;
  switchAdminView("policies");
}

function newPolicyIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) return "policy-ui-" + globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  return "policy-ui-" + Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

function readConfigChanges() {
  if (!state.config?.active) throw new Error("Konfigurasi belum valid.");
  const active = state.config.active;
  const changes = {};
  for (const input of $$("#config-fields input")) {
    const key = input.dataset.key;
    let value;
    if (input.type === "checkbox") value = input.checked;
    else if (input.dataset.kind === "integer-list") {
      const raw = input.value.trim();
      value = raw ? raw.split(",").map(item => Number(item.trim())) : [];
      if (!value.every(Number.isSafeInteger) || value.some(item => item < 0 || item > 400) || new Set(value).size !== value.length) {
        throw new Error("Daftar pengingat harus berupa integer unik antara 0 dan 400.");
      }
      value.sort((a, b) => b - a);
    } else {
      value = Number(input.value);
      const range = state.config.ranges?.[key];
      if (!Number.isSafeInteger(value) || (range?.min !== undefined && value < range.min) || (range?.max !== undefined && value > range.max)) {
        throw new Error("Nilai " + (configLabels[key] || key) + " di luar range yang diizinkan.");
      }
    }
    const old = active[key];
    const same = Array.isArray(value) && Array.isArray(old)
      ? value.length === old.length && value.every((item, index) => item === old[index])
      : value === old;
    if (!same) changes[key] = value;
  }
  return changes;
}

function configChangesNeedTotp(changes) {
  return ["price_monthly", "price_annual", "trial_days", "trial_enabled"]
    .some(key => Object.hasOwn(changes, key));
}

function syncConfigSaveTotpVisibility() {
  const field = $("#config-totp-field");
  const input = $("#config-totp");
  if (!field || !input) return;
  let required = false;
  try {
    required = configChangesNeedTotp(readConfigChanges());
  } catch {
    required = false;
  }
  field.hidden = !required;
  input.required = required;
  if (!required) input.value = "";
}

async function loadAll() {
  await Promise.all([loadMonitoring(), loadLicenses(), loadAudit(), loadConfig(), loadPolicyLifecycle()]);
}

function showOwnerScreen() {
  $("#auth-screen").hidden = true;
  $("#owner-screen").hidden = false;
  $("#logout-button").hidden = false;
  showMessage("#global-message", "Autentikasi berhasil. Data console dimuat dari Worker.", "success");
  loadAll();
}

function formData(form) {
  return Object.fromEntries(new FormData(form).entries());
}


$("#show-recovery-request-button").addEventListener("click", () => {
  $("#login-form").hidden = true;
  $("#show-recovery-request-button").hidden = true;
  $("#admin-recovery-request-form").hidden = false;
  $("#admin-recovery-request-form").querySelector("button[type=submit]").focus();
  showMessage("#global-message", "Tautan hanya dikirim ke email owner yang sudah terdaftar.", "success");
});

$("#cancel-recovery-request-button").addEventListener("click", () => {
  $("#admin-recovery-request-form").reset();
  $("#admin-recovery-request-form").hidden = true;
  $("#login-form").hidden = false;
  $("#show-recovery-request-button").hidden = false;
  showMessage("#global-message", "");
});

$("#admin-recovery-request-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector("button[type=submit]");
  submit.disabled = true;
  try {
    await apiRequest("/api/admin/recovery/request", { method: "POST", body: {} });
    form.reset();
    form.hidden = true;
    $("#login-form").hidden = false;
    $("#show-recovery-request-button").hidden = false;
    showMessage(
      "#global-message",
      "Jika akun owner siap dipulihkan, tautan akan dikirim ke email owner terdaftar. Periksa inbox dan folder spam."
    );
  } catch (error) {
    showMessage("#global-message", error.message || "Permintaan pemulihan belum dapat diproses.", "error");
  } finally {
    submit.disabled = false;
  }
});

$("#copy-account-recovery-otpauth-button").addEventListener("click", async () => {
  const copied = await copyOnce(
    state.recoveryOtpauthUri,
    "#account-recovery-otpauth-status",
    "URI authenticator baru tersalin. Jangan bagikan URI ini."
  );
  if (copied) {
    state.recoveryOtpauthUri = "";
    state.recoveryProvisioningCopied = true;
  }
});

$("#account-recovery-confirm-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = formData(form);
  if (!state.recoveryId || !state.recoveryProvisioningCopied) {
    showMessage("#global-message", "Salin URI dan daftarkan authenticator baru sebelum konfirmasi.", "error");
    return;
  }
  const submit = form.querySelector("button[type=submit]");
  submit.disabled = true;
  try {
    const result = await apiRequest("/api/admin/recovery/confirm", {
      method: "POST",
      body: { recovery_id: state.recoveryId, password: data.password, totp: data.totp }
    });
    if (!Array.isArray(result?.recovery_codes) || result.recovery_codes.length !== 10) {
      throw new Error("Recovery codes baru tidak tersedia dalam respons.");
    }
    state.recoveryCodes = result.recovery_codes.join("\\n");
    state.recoveryId = "";
    state.recoveryOtpauthUri = "";
    state.recoveryProvisioningCopied = false;
    form.reset();
    $("#account-recovery-panel").hidden = true;
    $("#account-recovery-codes-panel").hidden = false;
    showMessage("#global-message", "Pemulihan berhasil. Password dan authenticator diperbarui; semua session lama dicabut.", "success");
  } catch (error) {
    form.elements.password.value = "";
    form.elements.totp.value = "";
    showMessage("#global-message", error.message || "Konfirmasi pemulihan gagal.", "error");
  } finally {
    submit.disabled = false;
  }
});

$("#copy-account-recovery-codes-button").addEventListener("click", async () => {
  const copied = await copyOnce(
    state.recoveryCodes,
    "#account-recovery-codes-status",
    "Recovery codes baru tersalin. Simpan secara offline dan jangan bagikan."
  );
  if (copied) {
    state.recoveryCodes = null;
    $("#copy-account-recovery-codes-button").disabled = true;
  }
});

$("#finish-account-recovery-button").addEventListener("click", () => {
  state.recoveryCodes = null;
  state.recoveryId = "";
  state.recoveryOtpauthUri = "";
  state.recoveryProvisioningCopied = false;
  $("#account-recovery-codes-panel").hidden = true;
  $("#login-form").hidden = false;
  $("#show-recovery-request-button").hidden = false;
  $("#login-form").closest("article").hidden = false;
  $("#enroll-start-form").closest("article").hidden = false;
  $("#login-form").reset();
  showMessage("#global-message", "Pemulihan selesai. Login menggunakan password dan authenticator baru.");
});

async function startAccountRecoveryFromFragment() {
  const match = /^#recover=([A-Za-z0-9_-]{43})$/.exec(window.location.hash);
  if (!match) return;
  const token = match[1];
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
  $("#auth-screen").hidden = false;
  $("#owner-screen").hidden = true;
  $("#account-recovery-panel").hidden = true;
  $("#account-recovery-codes-panel").hidden = true;
  $("#login-form").closest("article").hidden = true;
  $("#enroll-start-form").closest("article").hidden = true;
  showMessage("#global-message", "Memeriksa tautan pemulihan owner...", "success");
  try {
    const result = await apiRequest("/api/admin/recovery/start", { method: "POST", body: { token } });
    if (typeof result?.recovery_id !== "string" || typeof result?.otpauth_uri !== "string") {
      throw new Error("Respons pemulihan akun tidak lengkap.");
    }
    state.recoveryId = result.recovery_id;
    state.recoveryOtpauthUri = result.otpauth_uri;
    state.recoveryProvisioningCopied = false;
    $("#account-recovery-panel").hidden = false;
    showMessage(
      "#global-message",
      "Tautan valid. Salin URI ke authenticator baru, lalu buat password owner baru dan masukkan kode TOTP-nya.",
      "success"
    );
  } catch (error) {
    $("#login-form").closest("article").hidden = false;
    $("#enroll-start-form").closest("article").hidden = false;
    showMessage("#global-message", error.message || "Tautan pemulihan tidak valid atau sudah kedaluwarsa.", "error");
  }
}

$("#login-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = formData(form);
  try {
    const result = await apiRequest("/api/admin/login", { method: "POST", body: { password: data.password, totp: data.totp } });
    if (typeof result?.csrf_token !== "string" || !result.csrf_token) throw new Error("Login tidak mengembalikan token CSRF.");
    state.csrf = result.csrf_token;
    form.reset();
    showOwnerScreen();
  } catch (error) {
    form.elements.password.value = "";
    form.elements.totp.value = "";
    showMessage("#global-message", error.message || "Login gagal. Periksa kredensial dan status layanan.", "error");
  }
});

$("#enroll-start-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = formData(form);
  try {
    const result = await apiRequest("/api/admin/enroll/start", { method: "POST", body: { setup_token: data.setup_token } });
    if (!result?.enrollment_id || !result?.otpauth_uri) throw new Error("Respons enrolment tidak lengkap.");
    state.setupToken = String(data.setup_token);
    state.enrollmentId = String(result.enrollment_id);
    state.otpauthUri = String(result.otpauth_uri);
    form.reset();
    form.hidden = true;
    $("#enroll-confirm-panel").hidden = false;
    showMessage("#global-message", "Provisioning siap. Salin URI ke authenticator owner, lalu masukkan kode TOTP.", "success");
  } catch (error) {
    form.elements.setup_token.value = "";
    showMessage("#global-message", error.message || "Enrolment belum dapat dimulai.", "error");
  }
});

$("#copy-otpauth-button").addEventListener("click", async () => {
  const copied = await copyOnce(state.otpauthUri, "#otpauth-copy-status", "URI provisioning tersalin. Jangan bagikan; URI berisi secret TOTP.");
  if (copied) state.otpauthUri = "";
});

$("#enroll-confirm-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = formData(form);
  try {
    const result = await apiRequest("/api/admin/enroll/confirm", {
      method: "POST",
      body: { setup_token: state.setupToken, enrollment_id: state.enrollmentId, password: data.password, totp: data.totp }
    });
    if (!Array.isArray(result?.recovery_codes) || result.recovery_codes.length !== 10) throw new Error("Recovery codes tidak tersedia dalam respons enrolment.");
    state.recoveryCodes = result.recovery_codes.join("\n");
    state.setupToken = "";
    state.enrollmentId = "";
    state.otpauthUri = "";
    form.reset();
    form.hidden = true;
    $("#recovery-codes-panel").hidden = false;
    showMessage("#global-message", "Enrolment berhasil. Simpan recovery codes sekali sebelum kembali ke login.", "success");
  } catch (error) {
    form.elements.password.value = "";
    form.elements.totp.value = "";
    showMessage("#global-message", error.message || "Konfirmasi enrolment gagal.", "error");
  }
});

$("#copy-recovery-codes-button").addEventListener("click", async () => {
  const copied = await copyOnce(state.recoveryCodes, "#recovery-copy-status", "Recovery codes tersalin. Simpan secara offline dan jangan bagikan.");
  if (copied) {
    state.recoveryCodes = null;
    $("#copy-recovery-codes-button").disabled = true;
  }
});

$("#finish-enrollment-button").addEventListener("click", () => {
  state.recoveryCodes = null;
  $("#recovery-codes-panel").hidden = true;
  $("#enroll-confirm-panel").hidden = true;
  $("#enroll-start-form").hidden = false;
  $("#copy-recovery-codes-button").disabled = false;
  showMessage("#global-message", "Enrolment selesai. Login menggunakan password dan authenticator owner.", "success");
});

$("#logout-button").addEventListener("click", async () => {
  try {
    await apiRequest("/api/admin/logout", { method: "POST", body: {}, csrf: true });
    showAuthScreen("Logout berhasil. Session server-side telah dicabut.");
  } catch (error) {
    if (isUnauthorized(error)) expireSession();
    else handleProtectedError(error);
  }
});

$("#refresh-button").addEventListener("click", loadAll);
$("#license-refresh-button").addEventListener("click", loadLicenses);
$("#license-status-filter").addEventListener("change", () => {
  state.licenseOffset = 0;
  loadLicenses();
});
$("#license-prev-button").addEventListener("click", () => {
  state.licenseOffset = Math.max(0, state.licenseOffset - state.licenseLimit);
  loadLicenses();
});
$("#license-next-button").addEventListener("click", () => {
  state.licenseOffset += state.licenseLimit;
  loadLicenses();
});
$("#audit-prev-button").addEventListener("click", () => {
  state.auditOffset = Math.max(0, state.auditOffset - state.auditLimit);
  loadAudit();
});
$("#audit-next-button").addEventListener("click", () => {
  state.auditOffset += state.auditLimit;
  loadAudit();
});

$$(".admin-tabs button").forEach(button => button.addEventListener("click", () => {
  const view = button.dataset.view;
  $$(".admin-tabs button").forEach(item => item.classList.toggle("is-active", item === button));
  $$(".admin-view").forEach(item => item.hidden = item.id !== "view-" + view);
}));

$("#license-rows").addEventListener("click", async event => {
  const button = event.target.closest("button[data-action=resend]");
  if (!button) return;
  const licenseId = button.dataset.licenseId;
  if (!licenseId || !window.confirm("Jadwalkan resend untuk lisensi yang emailnya tersamarkan?")) return;
  button.disabled = true;
  try {
    await apiRequest("/api/admin/resend", { method: "POST", body: { license_id: licenseId }, csrf: true });
    showMessage("#license-action-message", "Resend masuk antrean email outbox.");
    await Promise.all([loadAudit(), loadMonitoring()]);
  } catch (error) {
    showMessage("#license-action-message", error.message || "Resend gagal dijadwalkan.", "error");
    if (isUnauthorized(error)) expireSession();
  } finally {
    button.disabled = false;
  }
});

$("#resend-form").addEventListener("submit", async event => {
  event.preventDefault();
  const data = formData(event.currentTarget);
  if (!data.license_id) return;
  try {
    await apiRequest("/api/admin/resend", { method: "POST", body: { license_id: data.license_id }, csrf: true });
    event.currentTarget.reset();
    showMessage("#license-action-message", "Resend masuk antrean email outbox.");
    await Promise.all([loadAudit(), loadMonitoring()]);
  } catch (error) {
    showMessage("#license-action-message", error.message || "Resend gagal dijadwalkan.", "error");
    if (isUnauthorized(error)) expireSession();
  }
});

$("#hwid-reset-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = formData(form);
  if (!window.confirm("Reset HWID akan menerbitkan ulang signed license dan menulis audit. Lanjutkan?")) return;
  try {
    const result = await apiRequest("/api/admin/hwid-reset", {
      method: "POST",
      csrf: true,
      body: { license_id: data.license_id, new_hwid: data.new_hwid, reason: data.reason, totp: data.totp }
    });
    if (typeof result?.license_token !== "string" || !result.license_token) throw new Error("Signed license tidak tersedia dalam respons.");
    state.licenseToken = result.license_token;
    $("#license-token-copy").hidden = false;
    form.reset();
    showMessage("#license-action-message", "HWID berhasil diperbarui. Signed license hanya dapat disalin sekali; data HWID tidak ditampilkan.");
    await Promise.all([loadLicenses(), loadAudit(), loadMonitoring()]);
  } catch (error) {
    form.elements.totp.value = "";
    showMessage("#license-action-message", error.message || "Reset HWID gagal.", "error");
    if (isUnauthorized(error)) expireSession();
  }
});

$("#copy-license-token-button").addEventListener("click", async () => {
  const copied = await copyOnce(state.licenseToken, "#license-action-message", "Signed license tersalin. Kirim hanya melalui kanal aman yang telah diverifikasi.");
  if (copied) {
    state.licenseToken = "";
    $("#license-token-copy").hidden = true;
  }
});

$("#clock-recovery-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = formData(form);
  if (!window.confirm("Terbitkan token clock recovery 24 jam untuk email dan HWID yang dimasukkan?")) return;
  try {
    const result = await apiRequest("/api/admin/clock-recovery", {
      method: "POST",
      csrf: true,
      body: { email: data.email, hwid: data.hwid, reason: data.reason, totp: data.totp }
    });
    if (typeof result?.recovery_token !== "string" || !result.recovery_token) throw new Error("Recovery token tidak tersedia dalam respons.");
    state.recoveryToken = result.recovery_token;
    $("#recovery-token-copy").hidden = false;
    form.reset();
    showMessage("#license-action-message", "Recovery token diterbitkan dan berlaku sampai " + formatTime(result.expires_at) + ". Token tidak ditampilkan.");
    await Promise.all([loadAudit(), loadMonitoring()]);
  } catch (error) {
    form.elements.totp.value = "";
    showMessage("#license-action-message", error.message || "Clock recovery gagal.", "error");
    if (isUnauthorized(error)) expireSession();
  }
});

$("#copy-recovery-token-button").addEventListener("click", async () => {
  const copied = await copyOnce(state.recoveryToken, "#license-action-message", "Recovery token tersalin. Sampaikan hanya kepada pemilik email melalui kanal terverifikasi.");
  if (copied) {
    state.recoveryToken = "";
    $("#recovery-token-copy").hidden = true;
  }
});

$("#config-fields").addEventListener("input", syncConfigSaveTotpVisibility);
$("#config-fields").addEventListener("change", syncConfigSaveTotpVisibility);

$("#config-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (state.configInvalid || !state.config) return;
  const form = event.currentTarget;
  const saveButton = form.querySelector('button[type="submit"]');
  let changes;
  try {
    changes = readConfigChanges();
  } catch (error) {
    showMessage("#config-message", error.message || "Nilai konfigurasi tidak valid.", "error");
    return;
  }
  if (!Object.keys(changes).length) {
    showMessage("#config-message", "Tidak ada perubahan untuk disimpan.");
    return;
  }

  const sensitive = configChangesNeedTotp(changes);
  const totp = $("#config-totp").value.trim();
  if (sensitive && !/^\d{6}$/.test(totp)) {
    $("#config-totp-field").hidden = false;
    $("#config-totp").required = true;
    showMessage("#config-message", "Masukkan kode TOTP enam digit untuk menyimpan perubahan harga/trial.", "error");
    $("#config-totp").focus();
    return;
  }

  saveButton.disabled = true;
  saveButton.textContent = "Menyimpan...";
  try {
    const result = await apiRequest("/api/admin/config", {
      method: "PUT",
      csrf: true,
      body: { changes, totp }
    });
    $("#config-totp").value = "";
    renderConfig(result.config);
    showMessage(
      "#config-message",
      "Konfigurasi berhasil disimpan. Nilai baru digunakan untuk pesanan/permintaan berikutnya; data yang sudah memiliki snapshot tidak berubah." +
        (result.alert_status ? " Status notifikasi owner: " + String(result.alert_status) + "." : ""),
      "success"
    );
    await Promise.all([loadAudit(), loadMonitoring()]);
  } catch (error) {
    $("#config-totp").value = "";
    if (error.code === "POLICY_API_REQUIRED") {
      try {
        await createPolicyPreview(changes);
        $("#policy-reason").value = "Perubahan konfigurasi melalui Owner Admin Console";
        if (sensitive) {
          $("#policy-totp-field").hidden = false;
          $("#policy-totp").required = true;
          $("#policy-totp").value = totp;
        }
        $("#policy-apply-button").disabled = false;
        showMessage("#config-message", "Revision policy aktif. Preview telah dibuat; periksa ringkasan dan tekan Apply untuk menyimpan.", "success");
      } catch (policyError) {
        showMessage("#config-message", policyError.message || "Preview policy gagal dibuat.", "error");
        if (isUnauthorized(policyError)) expireSession();
      }
    } else if (error.code === "NETWORK_ERROR") {
      showMessage("#config-message", "Koneksi terputus dan hasil Simpan belum dapat dipastikan. Muat ulang konfigurasi sebelum mencoba lagi; tidak ada pengiriman ulang otomatis.", "error");
    } else {
      showMessage("#config-message", error.message || "Konfigurasi gagal disimpan.", "error");
      if (isUnauthorized(error)) expireSession();
    }
  } finally {
    saveButton.disabled = state.configInvalid || !state.config;
    saveButton.textContent = "Simpan perubahan";
    syncConfigSaveTotpVisibility();
  }
});


$("#policy-refresh-button").addEventListener("click", async () => {
  await Promise.all([loadPolicyLifecycle(), loadConfig()]);
});

$("#policy-reason").addEventListener("input", () => {
  const pending = state.policyPendingApply;
  const changedPendingReason = pending && $("#policy-reason").value.trim() !== pending.reason;
  $("#policy-apply-button").disabled = !state.policyDraft ||
    $("#policy-reason").value.trim().length < 8 ||
    Boolean(changedPendingReason);
});

$("#policy-apply-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (!state.policyDraft) return;
  const reason = $("#policy-reason").value.trim();
  if (reason.length < 8 || reason.length > 500) {
    showMessage("#policy-apply-message", "Alasan wajib 8–500 karakter.", "error");
    return;
  }
  if (!state.policyPendingApply) {
    state.policyPendingApply = {
      idempotencyKey: newPolicyIdempotencyKey(),
      expectedRevision: state.policyDraft.expectedRevision,
      changes: state.policyDraft.changes,
      reason,
      rollbackFromRevisionId: state.policyDraft.rollbackFromRevisionId ?? null
    };
  } else if (
    state.policyPendingApply.expectedRevision !== state.policyDraft.expectedRevision ||
    !policyValuesEqual(state.policyPendingApply.changes, state.policyDraft.changes) ||
    state.policyPendingApply.reason !== reason ||
    state.policyPendingApply.rollbackFromRevisionId !== (state.policyDraft.rollbackFromRevisionId ?? null)
  ) {
    showMessage("#policy-apply-message", "Hasil percobaan sebelumnya belum diketahui. Gunakan draft dan alasan yang sama untuk retry dengan idempotency key yang sama.", "error");
    return;
  }

  const sensitive = ["price_monthly", "price_annual", "trial_days", "trial_enabled"]
    .some(key => Object.hasOwn(state.policyPendingApply.changes, key));
  const totp = $("#policy-totp").value.trim();
  if (sensitive && !/^\d{6}$/.test(totp)) {
    showMessage("#policy-apply-message", "Masukkan TOTP enam digit untuk perubahan sensitif.", "error");
    return;
  }
  const pending = state.policyPendingApply;
  const body = {
    changes: pending.changes,
    expected_revision: pending.expectedRevision,
    idempotency_key: pending.idempotencyKey,
    reason: pending.reason,
    ...(pending.rollbackFromRevisionId ? { rollback_from_revision_id: pending.rollbackFromRevisionId } : {}),
    ...(sensitive ? { totp } : {})
  };
  $("#policy-totp").value = "";
  $("#policy-apply-button").disabled = true;
  try {
    const result = await apiRequest("/api/admin/policies/apply", {
      method: "POST", csrf: true, body
    });
    state.policyPendingApply = null;
    state.policyDraft = null;
    $("#policy-reason").value = "";
    $("#policy-reason").disabled = false;
    $("#policy-totp-field").hidden = true;
    $("#policy-totp").required = false;
    $("#policy-draft-state").textContent = "NONE";
    $("#policy-preview-details").replaceChildren();
    $("#policy-preview-empty").textContent = "Revision #" + result.revision_number + " berhasil dicatat.";
    showMessage("#policy-apply-message",
      "Revision #" + result.revision_number + " berhasil dicatat. Alert owner: " + String(result.alert_status || "UNKNOWN") + (result.replayed ? " · hasil retry terkonfirmasi." : ""),
      "success");
    await Promise.all([loadPolicyLifecycle(), loadConfig(), loadAudit(), loadMonitoring()]);
  } catch (error) {
    if (isUnauthorized(error)) {
      state.policyPendingApply = null;
      expireSession();
    } else if (error.code === "REVISION_CONFLICT" || error.code === "IDEMPOTENCY_CONFLICT") {
      state.policyPendingApply = null;
      state.policyDraft = null;
      $("#policy-reason").disabled = false;
      $("#policy-apply-button").disabled = true;
      showMessage("#policy-apply-message", "Revision berubah atau idempotency conflict. Tidak ada retry otomatis; muat ulang status dan buat preview baru.", "error");
      await loadPolicyLifecycle();
    } else if (error.code === "NETWORK_ERROR" || error.code === "OWNER_ALERT_UNAVAILABLE") {
      $("#policy-reason").disabled = true;
      $("#policy-apply-button").disabled = false;
      $("#policy-apply-button").textContent = "Coba lagi dengan idempotency key yang sama";
      showMessage("#policy-apply-message",
        error.code === "NETWORK_ERROR"
          ? "Hasil request belum dapat dipastikan. Jangan buat request baru; masukkan ulang TOTP bila diminta lalu gunakan Coba lagi dengan key yang sama."
          : "Apply tidak disimpan karena alert owner belum siap. Setelah owner memperbaiki provider, retry akan memakai idempotency key yang sama.",
        "error");
    } else {
      state.policyPendingApply = null;
      $("#policy-reason").disabled = false;
      $("#policy-apply-button").disabled = false;
      showMessage("#policy-apply-message", error.message || "Apply policy gagal.", "error");
    }
  }
});

$("#policy-history-rows").addEventListener("click", async event => {
  const button = event.target.closest("button[data-action=policy-rollback]");
  if (!button) return;
  const historyRows = state.policyRevisions || [];
  const selected = historyRows.find(item => item.id === button.dataset.revisionId);
  const target = selected?.snapshot?.policy;
  const current = state.policy?.active_snapshot?.policy || state.config?.active;
  if (!target || !current) {
    showMessage("#policy-apply-message", "Snapshot historis atau konfigurasi aktif tidak tersedia; rollback preview dibatalkan.", "error");
    return;
  }
  const changes = {};
  for (const key of Object.keys(configLabels)) {
    if (!policyValuesEqual(target[key], current[key])) changes[key] = target[key];
  }
  if (!Object.keys(changes).length) {
    showMessage("#policy-apply-message", "Revision terpilih sudah sama dengan policy aktif. Tidak ada rollback yang diperlukan.", "error");
    return;
  }
  try {
    await createPolicyPreview(changes, selected.revision_number, selected.id);
    $("#policy-reason").value = "Rollback as new revision from #" + selected.revision_number;
    $("#policy-apply-button").disabled = false;
    showMessage("#policy-apply-message", "Rollback hanya dipreview. Apply akan membuat revision baru dan mempertahankan seluruh history lama.", "success");
  } catch (error) {
    showMessage("#policy-apply-message", error.message || "Rollback preview gagal.", "error");
    if (isUnauthorized(error)) expireSession();
    if (error.code === "REVISION_CONFLICT") await loadPolicyLifecycle();
  }
});

void startAccountRecoveryFromFragment();

window.addEventListener("pagehide", () => {
  state.csrf = "";
  state.setupToken = "";
  state.otpauthUri = "";
  state.recoveryCodes = null;
  state.recoveryId = "";
  state.recoveryOtpauthUri = "";
  state.recoveryProvisioningCopied = false;
  if ($("#account-recovery-confirm-form")) $("#account-recovery-confirm-form").reset();
  state.licenseToken = "";
  state.recoveryToken = "";
  state.policyPendingApply = null;
  state.policyDraft = null;
  if ($("#policy-totp")) $("#policy-totp").value = "";
  if ($("#config-totp")) $("#config-totp").value = "";
});
