import type { MailMessage, MailResult, MailSender } from "./outbox.ts";
import { addUtcDays } from "./dates.ts";
import { base64UrlToBytes } from "./crypto.ts";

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
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character] ?? character);
}

function decodeLicence(file: unknown): LicencePayload {
  if (typeof file !== "string") throw new Error("OUTBOX_LICENSE_MISSING");
  const parts = file.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) throw new Error("OUTBOX_LICENSE_INVALID");
  let parsed: LicencePayload;
  try {
    const bytes = base64UrlToBytes(parts[0]);
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as LicencePayload;
  } catch {
    throw new Error("OUTBOX_LICENSE_INVALID");
  }
  if ((parsed.v !== 1 && parsed.v !== 2) ||
      !["TRIAL", "MONTHLY", "ANNUAL"].includes(parsed.plan) ||
      parsed.modules?.length !== 1 || parsed.modules[0] !== "COMPLETE" ||
      !/^[0-9a-f]{64}$/.test(parsed.hwid) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(parsed.issued) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(parsed.exp) ||
      addUtcDays(parsed.issued, 0) !== parsed.issued ||
      addUtcDays(parsed.exp, 0) !== parsed.exp || parsed.exp <= parsed.issued) {
    throw new Error("OUTBOX_LICENSE_INVALID");
  }
  return parsed;
}

function activeThrough(exp: string): string {
  const date = new Date(exp + "T00:00:00.000Z");
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== exp) {
    throw new Error("OUTBOX_LICENSE_INVALID");
  }
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

function purchaseUrl(email: string, hwid: string): string {
  const url = new URL("/beli", SITE_ORIGIN);
  url.searchParams.set("email", email);
  url.searchParams.set("hwid", hwid);
  return url.toString();
}

function licenceAttachment(license: string, label: string): { filename: string; content: string } {
  if (license.length > 64 * 1024 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(license)) {
    throw new Error("OUTBOX_LICENSE_INVALID");
  }
  return {
    filename: "BERKAH_POS_COMPLETE_" + label + ".btplic",
    content: btoa(license)
  };
}

function renderTrialVerification(payload: Record<string, unknown>): RenderedEmail {
  const verifyUrl = typeof payload.verifyUrl === "string" ? payload.verifyUrl : "";
  let parsed: URL;
  try { parsed = new URL(verifyUrl); } catch { throw new Error("OUTBOX_VERIFICATION_LINK_INVALID"); }
  if (parsed.origin !== SITE_ORIGIN || parsed.pathname !== "/api/license/verify" ||
      !/^[A-Za-z0-9_-]{43}$/.test(parsed.searchParams.get("token") ?? "") ||
      [...parsed.searchParams.keys()].some(key => key !== "token")) {
    throw new Error("OUTBOX_VERIFICATION_LINK_INVALID");
  }
  return {
    subject: "Konfirmasi email untuk Trial BERKAH POS",
    html: "<h1>Konfirmasi email BERKAH POS</h1>" +
      "<p>Tekan tombol berikut untuk mengonfirmasi alamat email Anda. Trial dimulai setelah konfirmasi berhasil.</p>" +
      '<p><a href="' + escapeHtml(parsed.toString()) + '">Konfirmasi email</a></p>' +
      "<p>Tautan berlaku sesuai masa berlaku yang diberikan saat permintaan dibuat. Jika Anda tidak meminta trial, abaikan email ini.</p>",
    text: "Konfirmasi email BERKAH POS: " + parsed.toString() +
      "\nTrial dimulai setelah konfirmasi berhasil. Jika Anda tidak meminta trial, abaikan email ini."
  };
}

function renderLicenceEmail(eventType: string, payload: Record<string, unknown>): RenderedEmail {
  const license = decodeLicence(payload.license);
  const through = activeThrough(license.exp);
  const trial = license.plan === "TRIAL";
  const configuredDays = trial ? payload.trialDays : payload.termDays;
  const days = typeof configuredDays === "number" &&
    Number.isSafeInteger(configuredDays) && configuredDays >= 1 && configuredDays <= 400
    ? configuredDays
    : trial ? 7 : license.plan === "ANNUAL" ? 365 : 30;
  const term = trial ? "Trial " + days + " hari" :
    (license.plan === "ANNUAL" ? "Tahunan (" : "Bulanan (") + days + " hari)";
  const amount = typeof payload.amountRupiah === "number" &&
    Number.isSafeInteger(payload.amountRupiah) && payload.amountRupiah >= 0
    ? payload.amountRupiah
    : null;
  const amountLine = amount === null ? "" : "\nJumlah: Rp" + amount.toLocaleString("id-ID");
  const orderId = typeof payload.orderId === "string" ? payload.orderId : "";
  const title = trial ? "Trial BERKAH POS COMPLETE" : "Lisensi BERKAH POS COMPLETE";
  const intro = trial
    ? "Trial " + days + " hari Anda telah diterbitkan setelah konfirmasi email."
    : "Pembayaran Anda telah dikonfirmasi dan lisensi BERKAH POS COMPLETE telah diterbitkan.";
  const link = purchaseUrl(license.email, license.hwid);
  const attachment = licenceAttachment(String(payload.license), trial ? "trial" : "lisensi");
  const licenceText = String(payload.license);
  const rows = [
    "<p>Produk: BERKAH POS COMPLETE</p>",
    "<p>Masa lisensi: " + escapeHtml(term) + "</p>",
    amount === null ? "" : "<p>Jumlah: Rp" + amount.toLocaleString("id-ID") + "</p>",
    orderId ? "<p>Referensi pesanan: " + escapeHtml(orderId) + "</p>" : "",
    "<p><strong>Aktif sampai: " + escapeHtml(through) + "</strong></p>",
    "<h2>Salin Lisensi</h2>",
    "<p>Pilih dan salin seluruh teks lisensi berikut untuk aktivasi manual. File .btplic juga terlampir untuk impor langsung.</p>",
    '<pre style="white-space:pre-wrap;overflow-wrap:anywhere;padding:12px;border:1px solid #d1d5db;border-radius:6px">' + escapeHtml(licenceText) + "</pre>",
    "<p>Impor file .btplic terlampir melalui menu Aktivasi Lisensi di aplikasi BERKAH POS.</p>",
    '<p><a href="' + escapeHtml(link) + '">Perpanjang / beli lisensi</a></p>',
    '<p><a href="' + SITE_ORIGIN + '/aktivasi">Panduan aktivasi dan bantuan</a></p>',
    "<p>Data penjualan, produk, dan stok tetap tersimpan lokal di perangkat Anda.</p>",
    trial ? "" : "<p>Pembayaran bersifat prabayar. Tidak ada penagihan atau perpanjangan otomatis.</p>",
    "<p>Ketentuan pengembalian dana tujuh hari berlaku hanya bila aplikasi tidak dapat berjalan di ponsel Anda, sesuai kebijakan yang dipublikasikan.</p>",
    "<p>Tanggal lisensi menggunakan batas hari UTC; di WIB pergantian tanggal UTC terjadi pukul 07.00.</p>"
  ].join("");
  return {
    subject: title,
    html: "<h1>" + escapeHtml(title) + "</h1><p>" + escapeHtml(intro) + "</p>" + rows,
    text: title + "\n" + intro + "\n" + term + amountLine +
      (orderId ? "\nReferensi pesanan: " + orderId : "") +
      "\nAktif sampai: " + through +
      "\nSalin Lisensi:\n" + licenceText +
      "\nImpor file .btplic terlampir melalui menu Aktivasi Lisensi." +
      "\nPerpanjang: " + link +
      "\nPanduan aktivasi: " + SITE_ORIGIN + "/aktivasi" +
      "\nPengembalian dana tujuh hari hanya untuk kondisi aplikasi tidak dapat berjalan, sesuai kebijakan." +
      "\nData POS tetap tersimpan lokal di perangkat. Tanggal menggunakan batas UTC (07.00 WIB).",
    attachments: [attachment]
  };
}

function formatIdr(value: unknown): string {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? "Rp" + value.toLocaleString("id-ID")
    : "Belum tersedia dari Midtrans";
}
function renderPaymentReceipt(payload: Record<string, unknown>): RenderedEmail {
  const orderId = typeof payload.orderId === "string" ? payload.orderId : "";
  const term = payload.term === "MONTHLY" ? "Bulanan" : payload.term === "ANNUAL" ? "Tahunan" : "";
  const days = typeof payload.termDays === "number" && Number.isSafeInteger(payload.termDays) ? payload.termDays : null;
  const paymentMethod = typeof payload.paymentMethod === "string" ? payload.paymentMethod : "Belum tersedia";
  const transactionId = typeof payload.transactionId === "string" ? payload.transactionId : "Belum tersedia";
  const settlementAt = typeof payload.settlementAt === "string" ? payload.settlementAt : null;
  const confirmedAt = typeof payload.paymentConfirmedAt === "string" ? payload.paymentConfirmedAt : null;
  const paymentStatus = typeof payload.paymentStatus === "string" ? payload.paymentStatus : "PAID";
  if (!orderId || !term || days === null || typeof payload.grossAmountRupiah !== "number") {
    throw new Error("OUTBOX_RECEIPT_INVALID");
  }
  const rows = [
    "<p>Nomor pesanan: <strong>" + escapeHtml(orderId) + "</strong></p>",
    "<p>Paket: " + term + " (" + days + " hari)</p>",
    "<p>Metode pembayaran: " + escapeHtml(paymentMethod) + "</p>",
    "<p>Transaction ID: " + escapeHtml(transactionId) + "</p>",
    "<p>Gross: <strong>" + formatIdr(payload.grossAmountRupiah) + "</strong></p>",
    "<p>Fee: " + formatIdr(payload.feeAmountRupiah) + "</p>",
    "<p>Net: " + formatIdr(payload.netAmountRupiah) + "</p>",
    "<p>Status Midtrans: " + escapeHtml(paymentStatus) + "</p>",
    "<p>Waktu settlement: " + escapeHtml(settlementAt ?? "Belum tersedia (status capture kartu)") + "</p>",
    "<p>Waktu konfirmasi pembayaran: " + escapeHtml(confirmedAt ?? "Belum tersedia") + "</p>",
    "<p>Pembayaran bersifat prabayar. Tidak ada penagihan atau perpanjangan otomatis.</p>"
  ].join("");
  return {
    subject: "Struk pembayaran BERKAH POS — " + orderId,
    html: "<h1>Struk pembayaran BERKAH POS</h1>" + rows,
    text: [
      "Struk pembayaran BERKAH POS",
      "Order ID: " + orderId,
      "Paket: " + term + " (" + days + " hari)",
      "Metode: " + paymentMethod,
      "Transaction ID: " + transactionId,
      "Gross: " + formatIdr(payload.grossAmountRupiah),
      "Fee: " + formatIdr(payload.feeAmountRupiah),
      "Net: " + formatIdr(payload.netAmountRupiah),
      "Status Midtrans: " + paymentStatus,
      "Waktu settlement: " + (settlementAt ?? "Belum tersedia (status capture kartu)"),
      "Waktu konfirmasi pembayaran: " + (confirmedAt ?? "Belum tersedia"),
      "Pembayaran prabayar; tanpa penagihan atau perpanjangan otomatis."
    ].join("\n")
  };
}
function renderLicenseReminder(payload: Record<string, unknown>): RenderedEmail {
  const trial = payload.reminderType === "TRIAL";
  const days = payload.daysRemaining;
  const through = typeof payload.aktifSampai === "string" ? payload.aktifSampai : "";
  const exp = typeof payload.exp === "string" ? payload.exp : "";
  if (!Number.isSafeInteger(days) || (days as number) < 0 || !through || !/^\d{4}-\d{2}-\d{2}$/.test(exp)) {
    throw new Error("OUTBOX_REMINDER_INVALID");
  }
  const title = trial ? "Pengingat masa Trial BERKAH POS" : "Pengingat masa lisensi BERKAH POS";
  const state = days === 0
    ? "Lisensi mencapai tanggal exp hari ini. Fitur tulis terkunci mulai tanggal exp."
    : "Sisa masa lisensi " + days + " hari.";
  const rows = "<p>" + escapeHtml(state) + "</p>" +
    "<p><strong>Aktif sampai: " + escapeHtml(through) + "</strong></p>" +
    "<p>Tanggal exp (UTC): " + escapeHtml(exp) + "</p>" +
    (trial ? '<p><a href="' + SITE_ORIGIN + '/beli">Lihat paket berbayar</a></p>' :
      '<p><a href="' + SITE_ORIGIN + '/beli">Perpanjang lisensi</a></p>') +
    '<p><a href="' + SITE_ORIGIN + '/aktivasi">Panduan aktivasi</a></p>';
  return {
    subject: title,
    html: "<h1>" + title + "</h1>" + rows,
    text: title + "\n" + state + "\nAktif sampai: " + through +
      "\nTanggal exp (UTC): " + exp + "\n" + SITE_ORIGIN + "/beli"
  };
}
export function renderOutboxEmail(message: MailMessage): RenderedEmail {
  switch (message.eventType) {
    case "PAYMENT_RECEIPT":
      return renderPaymentReceipt(message.payload);
    case "LICENSE_REMINDER":
      return renderLicenseReminder(message.payload);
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

      if (response.status >= 500) {
        return { status: "UNKNOWN", safeErrorCode: "RESEND_PROVIDER_UNKNOWN" };
      }
      if (response.status === 429) {
        return { status: "FAILED", safeErrorCode: "RESEND_RATE_LIMITED" };
      }
      if (!response.ok) {
        return { status: "FAILED", safeErrorCode: "RESEND_REQUEST_REJECTED" };
      }

      try {
        const result = await response.json() as { id?: unknown };
        if (typeof result.id !== "string" || !result.id) {
          return { status: "UNKNOWN", safeErrorCode: "RESEND_RESPONSE_UNKNOWN" };
        }
        return { status: "SENT", providerMessageId: result.id };
      } catch {
        return { status: "UNKNOWN", safeErrorCode: "RESEND_RESPONSE_UNKNOWN" };
      }
    }
  };
}
