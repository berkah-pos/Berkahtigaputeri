export function normalizeEmail(value: unknown): string {
  if (typeof value !== "string") throw new Error("INVALID_EMAIL");
  const trimmed = value.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "");
  const email = trimmed.normalize("NFC").toLowerCase();
  if (!email || email.length > 254 || /[\s\u0000-\u001f\u007f]/u.test(email) || email.split("@").length !== 2) {
    throw new Error("INVALID_EMAIL");
  }
  const [local, domain] = email.split("@");
  if (!local || !domain || local.length > 64 || !domain.includes(".") ||
      /[\\/:?#@]/.test(domain) || /[^\x00-\x7f]/.test(local) ||
      !/^[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]+$/.test(local) ||
      local.startsWith(".") || local.endsWith(".") || local.includes("..")) {
    if (/[^\x00-\x7f]/.test(local)) throw new Error("EMAIL_EAI_UNSUPPORTED");
    throw new Error("INVALID_EMAIL");
  }
  let asciiDomain: string;
  try {
    asciiDomain = new URL("https://" + domain).hostname.toLowerCase();
  } catch {
    throw new Error("INVALID_EMAIL");
  }
  if (!asciiDomain || asciiDomain.length > 253 ||
      asciiDomain.split(".").some(label => !label || label.length > 63 || label.startsWith("-") || label.endsWith("-"))) {
    throw new Error("INVALID_EMAIL");
  }
  return local + "@" + asciiDomain;
}

export function validHwid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}
