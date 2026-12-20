import type { MailMessage, MailResult, MailSender } from "./outbox.ts";
import { base64UrlToBytes, decodeUtf8 } from "./crypto.ts";
import { addUtcDays } from "./dates.ts";

interface ResendEnvironment {
  RESEND_API_KEY?: string;
  RESEND_FROM_ADDRESS?: string;
}
interface LicencePayload {
  v: 1 | 2;
  email: string;
  hwid: string;
  plan: "TRIAL" | "MONTHLY" | "ANNUAL";
  modules: ["COMPLETE"];
  exp: string;
  issued: string;
}
interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
  attachments?: Array<{ filename: string; content: string }>;
}

const SITE_ORIGIN = "https://berkahtigaputeri.co.id";

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character] ?? character);
}
function decodeLicence(file: unknown): LicencePayload {
  if (typeof file !== "string" || file.length > 64 * 1024) throw new Error("OUTBOX_LICENSE_MISSING");
  const parts = file.split(".");
  if (parts.length !== 2 ||
      !/^[A-Za-z0-9_-]+$/.test(parts[0]) ||
      !/^[A-Za-z0-9_-]{86}$/.test(parts[1])) {
    throw new Error("OUTBOX_LICENSE_INVALID");
  }
  const payloadBytes = base64UrlToBytes(parts[0]);
  const signatureBytes = base64UrlToBytes(parts[1]);
  if (signatureBytes.length !== 64) throw new Error("OUTBOX_LICENSE_INVALID");
  const parsed = JSON.parse(decodeUtf8(payloadBytes)) as LicencePayload;
  if ((parsed.v !== 1 && parsed.v !== 2) ||
      typeof parsed.email !== "string" || typeof parsed.hwid !== "string" ||
      !/^[0-9a-f]{64}$/.test(parsed.hwid) ||
      !["TRIAL", "MONTHLY", "ANNUAL"].includes(parsed.plan) ||
      !Array.isArray(parsed.modules) || parsed.modules.length !== 1 || parsed.modules[0] !== "COMPLETE" ||
      !/^\\d{4}-\\d{2}-\\d{2}$/.test(parsed.issued) ||
      !/^\\d{4}-\\d{2}-\\d{2}$/.test(parsed.exp)) {
    throw new Error("OUTBOX_LICENSE_INVALID");
  }
  const canonical = '{"v":' + parsed.v +
    ',"email":' + JSON.stringify(parsed.email) +
    ',"hwid":' + JSON.stringify(parsed.hwid) +
    ',"plan":' + JSON.stringify(parsed.plan) +
    ',"modules":["COMPLETE"]' +
    ',"exp":' + JSON.stringify(parsed.exp) +
    ',"issued":' + JSON.stringify(parsed.issued) + '}';
  if (new TextEncoder().encode(canonical).length !== payloadBytes.length ||
      !payloadBytes.every((value, index) => value === new TextEncoder().encode(canonical)[index])) {
    throw new Error("OUTBOX_LICENSE_INVALID");
  }
  return parsed;
}
function activeThrough(exp: string): string {
  return addUtcDays(exp, -1);
}
function purchaseUrl(email: string, hwid: string): string {
  const url = new URL("/beli", SITE_ORIGIN);
  url.searchParams.set("email", email);
  url.searchParams.set("hwid", hwid);
  return url.toString();
}
function licenceAttachment(license: string, label: string): { filename: string; content: string } {
  if (license.length > 64 * 1024 || !/^[A-Za-z0-9_.-]+$/.test(license)) {
    throw new Error("OUTBOX_LICENSE_INVALID");
  }
  return { filename: "BERKAH_POS_COMPLETE_" + label + ".btplic", content: btoa(license) };
}
function renderTrialVerification(payload: Record<string, unknown>): RenderedEmail {
  const verifyUrl = typeof payload.verifyUrl === "string" ? payload.verifyUrl : "";
  let parsed: URL;
  try { parsed = new URL(verifyUrl); } catch { throw new Error("OUTBOX_VERIFICATION_LINK_INVALID"); }
  const minutes = typeof payload.verificationExpiryMinutes === "number" &&
    Number.isSafeInteger(payload.verificationExpiryMinutes) &&
    payload.verificationExpiryMinutes >= 5 && payload.verificationExpiryMinutes <= 1440
    ? payload.verificationExpiryMinutes
    : null;
  if (parsed.origin !== SITE_ORIGIN || parsed.pathname !== "/api/license/verify" ||
      !/^[A-Za-z0-9_-]{43}$/.test(parsed.searchParams.get("token") ?? "") ||
      !/^[0-9a-f]{64}$/.test(parsed.searchParams.get("csrf") ?? "") ||
      minutes === null) {
    throw new Error("OUTBOX_VERIFICATION_LINK_INVALID");
  }
  return {
    subject: "Konfirmasi email untuk Trial BERKAH POS",
    html: "<h1>Konfirmasi email BERKAH POS</h1>" +
      "<p>Tekan tombol berikut untuk mengonfirmasi alamat email Anda. Trial baru dimulai setelah konfirmasi berhasil.</p>" +
      '<p><a href="' + escapeHtml(parsed.toString()) + '">Konfirmasi email</a></p>' +
      "<p>Tautan berlaku " + minutes + " menit. Jika Anda tidak meminta trial, abaikan email ini.</p>",
    text: "Konfirmasi email BERKAH POS: " + parsed.toString() +
      "\\nTrial dimulai setelah konfirmasi berhasil. Tautan berlaku " + minutes + " menit."
  };
}
function renderLicenceEmail(eventType: string, payload: Record<string, unknown>): RenderedEmail {
  const license = decodeLicence(payload.license);
  const through = activeThrough(license.exp);
  const trial = license.plan === "TRIAL";
  const trialDays = typeof payload.trialDays === "number" &&
    Number.isSafeInteger(payload.trialDays) && payload.trialDays >= 1 && payload.trialDays <= 30
    ? payload.trialDays
    : null;
  const term = trial
    ? "Trial " + (trialDays ?? Math.max(1, Math.round((Date.parse(license.exp + "T00:00:00Z") - Date.parse(license.issued + "T00:00:00Z")) / 86_400_000))) + " hari"
    : license.plan === "ANNUAL" ? "Tahunan" : "Bulanan";
  const amount = typeof payload.amountRupiah === "number" &&
    Number.isSafeInteger(payload.amountRupiah) && payload.amountRupiah >= 0
    ? payload.amountRupiah : null;
  const orderId = typeof payload.orderId === "string" ? payload.orderId : "";
  const title = trial ? "Lisensi Trial BERKAH POS COMPLETE" : "Lisensi BERKAH POS COMPLETE";
  const intro = trial
    ? "Email Anda telah dikonfirmasi dan lisensi trial telah diterbitkan."
    : "Pembayaran prepaid Anda telah dikonfirmasi dan lisensi telah diterbitkan. Tidak ada debit atau perpanjangan otomatis.";
  const link = purchaseUrl(license.email, license.hwid);
  const attachment = licenceAttachment(String(payload.license), trial ? "trial" : "lisensi");
  const amountText = amount === null ? "" : "Jumlah: Rp" + amount.toLocaleString("id-ID");
  const refText = orderId ? "Referensi pesanan: " + orderId : "";
  const html = [
    "<p>Produk: BERKAH POS COMPLETE</p>",
    "<p>Masa lisensi: " + escapeHtml(term) + "</p>",
    amount === null ? "" : "<p>Jumlah: Rp" + amount.toLocaleString("id-ID") + "</p>",
    refText ? "<p>" + escapeHtml(refText) + "</p>" : "",
    "<p><strong>Aktif sampai: " + escapeHtml(through) + "</strong></p>",
    "<p>Impor file .btplic terlampir melalui menu Aktivasi Lisensi di aplikasi BERKAH POS.</p>",
    '<p><a href="' + escapeHtml(link) + '">Perpanjang / beli lisensi</a></p>',
    '<p><a href="' + SITE_ORIGIN + '/aktivasi">Panduan aktivasi dan bantuan</a></p>',
    "<p>Data penjualan, produk, dan stok tetap tersimpan lokal di perangkat Anda.</p>",
    trial ? "" : "<p>Produk ini prepaid; tidak ada debit otomatis atau perpanjangan otomatis.</p>",
    "<p>Tanggal lisensi memakai kalender UTC; di WIB pergantian tanggal UTC terjadi pukul 07.00.</p>"
  ].join("");
  const text = [
    title,
    intro,
    term,
    amountText,
    refText,
    "Aktif sampai: " + through,
    "Impor file .btplic terlampir melalui menu Aktivasi Lisensi.",
    "Perpanjang: " + link,
    "Panduan aktivasi: " + SITE_ORIGIN + "/aktivasi",
    trial ? "" : "Prepaid; tidak ada debit atau perpanjangan otomatis.",
    "Tanggal lisensi menggunakan batas UTC (07.00 WIB)."
  ].filter(Boolean).join("\\n");
  return { subject: title, html: "<h1>" + escapeHtml(title) + "</h1><p>" + escapeHtml(intro) + "</p>" + html, text, attachments: [attachment] };
}
function renderReminderEmail(message: MailMessage): RenderedEmail {
  const payload = message.payload;
  const days = Number(payload.days_until_exp ?? message.templateVariables.daysUntilExp ?? 0);
  const activeUntil = String(payload.aktif_sampai ?? message.templateVariables.activeUntil ?? "");
  const isTrial = message.eventType === "TRIAL_REMINDER";
  const title = isTrial ? "Pengingat lisensi Trial BERKAH POS" : "Pengingat lisensi BERKAH POS";
  const lead = days === 0 ? "Masa lisensi berakhir hari ini." : "Masa lisensi berakhir dalam " + days + " hari.";
  const body = lead + " Aktif sampai: " + activeUntil + ".";
  const link = SITE_ORIGIN + "/aktivasi";
  return {
    subject: title,
    html: "<h1>" + escapeHtml(title) + "</h1><p>" + escapeHtml(body) + "</p>" +
      "<p>Perpanjang secara prepaid melalui aplikasi atau situs BERKAH POS. Tidak ada debit otomatis.</p>" +
      '<p><a href="' + link + '">Panduan aktivasi dan perpanjangan</a></p>',
    text: title + "\\n" + body +
      "\\nPerpanjangan prepaid: " + link +
      "\\nTidak ada debit otomatis."
  };
}
function renderAdminAlert(payload: Record<string, unknown>): RenderedEmail {
  const eventType = String(payload.event_type ?? "ADMIN_EVENT");
  const actor = String(payload.actor ?? "SYSTEM");
  const time = String(payload.occurred_at ?? "");
  const ip = String(payload.ip_mask ?? "unknown");
  const oldValues = JSON.stringify(payload.old_values ?? null, null, 2);
  const newValues = JSON.stringify(payload.new_values ?? null, null, 2);
  const html = "<h1>BERKAH POS — Admin Alert</h1>" +
    "<p>Event: " + escapeHtml(eventType) + "</p>" +
    "<p>Waktu UTC: " + escapeHtml(time) + "</p>" +
    "<p>Aktor: " + escapeHtml(actor) + "</p>" +
    "<p>IP mask: " + escapeHtml(ip) + "</p>" +
    "<h2>Nilai lama</h2><pre>" + escapeHtml(oldValues) + "</pre>" +
    "<h2>Nilai baru</h2><pre>" + escapeHtml(newValues) + "</pre>";
  return {
    subject: "BERKAH POS Admin Alert: " + eventType,
    html,
    text: "BERKAH POS Admin Alert\\nEvent: " + eventType + "\\nWaktu UTC: " + time +
      "\\nAktor: " + actor + "\\nIP mask: " + ip +
      "\\nNilai lama: " + oldValues + "\\nNilai baru: " + newValues
  };
}
export function renderOutboxEmail(message: MailMessage): RenderedEmail {
  switch (message.eventType) {
    case "ADMIN_ALERT":
      return renderAdminAlert(message.payload);
    case "TRIAL_REMINDER":
    case "PAID_REMINDER":
      return renderReminderEmail(message);
    case "TRIAL_VERIFICATION":
      return renderTrialVerification(message.payload);
    case "TRIAL_WELCOME":
    case "PAID_LICENSE":
    case "LICENSE_RESEND": {
      const licence = decodeLicence(message.payload.license);
      if (licence.email !== message.to) throw new Error("OUTBOX_RECIPIENT_MISMATCH");
      return renderLicenceEmail(message.eventType, message.payload);
    }
    default:
      throw new Error("OUTBOX_EVENT_UNSUPPORTED");
  }
}
export function createResendMailSender(
  env: ResendEnvironment,
  fetcher: typeof fetch = fetch
): MailSender {
  return {
    async send(message, idempotencyKey): Promise<MailResult> {
      if (!env.RESEND_API_KEY || !env.RESEND_FROM_ADDRESS) {
        return { status: "FAILED", safeErrorCode: "RESEND_NOT_CONFIGURED" };
      }
      let rendered: RenderedEmail;
      try {
        rendered = renderOutboxEmail(message);
      } catch (error) {
        return {
          status: "FAILED",
          safeErrorCode: error instanceof Error ? error.message.slice(0, 80) : "OUTBOX_RENDER_FAILED"
        };
      }
      let response: Response;
      try {
        response = await fetcher("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: "Bearer " + env.RESEND_API_KEY,
            "Content-Type": "application/json",
            "Idempotency-Key": idempotencyKey
          },
          body: JSON.stringify({
            from: env.RESEND_FROM_ADDRESS,
            to: [message.to],
            subject: rendered.subject,
            html: rendered.html,
            text: rendered.text,
            attachments: rendered.attachments
          })
        });
      } catch {
        return { status: "UNKNOWN", safeErrorCode: "RESEND_TRANSPORT_UNKNOWN" };
      }
      if (response.status >= 500) return { status: "UNKNOWN", safeErrorCode: "RESEND_PROVIDER_UNKNOWN" };
      if (response.status === 429) return { status: "FAILED", safeErrorCode: "RESEND_RATE_LIMITED" };
      if (!response.ok) return { status: "FAILED", safeErrorCode: "RESEND_REQUEST_REJECTED" };
      try {
        const result = await response.json() as { id?: unknown };
        if (typeof result.id !== "string" || !result.id) return { status: "UNKNOWN", safeErrorCode: "RESEND_RESPONSE_UNKNOWN" };
        return { status: "SENT", providerMessageId: result.id };
      } catch {
        return { status: "UNKNOWN", safeErrorCode: "RESEND_RESPONSE_UNKNOWN" };
      }
    }
  };
}
