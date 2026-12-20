import { sha256 } from "./crypto.ts";

export type HwidV2Result =
  | { available: true; hwid: string; canonical: string }
  | { available: false; component: "ANDROID_ID" | "MODEL" | "MANUFACTURER" };

function normalizeAndroidId(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || /^unknown$/i.test(trimmed) || !/^[0-9A-Fa-f]{16}$/.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

function normalizeDeviceComponent(value: string | null | undefined): string | null {
  if (typeof value !== "string" || value.includes("|")) return null;
  const nfc = value.normalize("NFC").trim();
  if (!nfc) return null;
  const collapsed = nfc.replace(/[\s\p{Z}]+/gu, " ").trim().toUpperCase();
  if (!collapsed || collapsed === "UNKNOWN" || collapsed.includes("|")) return null;
  return collapsed;
}

export async function createHwidV2(
  androidId: string | null | undefined,
  model: string | null | undefined,
  manufacturer: string | null | undefined
): Promise<HwidV2Result> {
  const normalizedAndroidId = normalizeAndroidId(androidId);
  if (!normalizedAndroidId) return { available: false, component: "ANDROID_ID" };
  const normalizedModel = normalizeDeviceComponent(model);
  if (!normalizedModel) return { available: false, component: "MODEL" };
  const normalizedManufacturer = normalizeDeviceComponent(manufacturer);
  if (!normalizedManufacturer) return { available: false, component: "MANUFACTURER" };
  const canonical = "BPT-HWID-V2|" + normalizedAndroidId + "|" +
    normalizedModel + "|" + normalizedManufacturer;
  return { available: true, canonical, hwid: await sha256(canonical) };
}
