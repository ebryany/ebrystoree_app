import { safeExternalHref } from "@ebrystore/shared";

const PUBLIC_WEB_ORIGIN = (process.env.PUBLIC_WEB_ORIGIN ?? "https://app.ebrystore.my.id")
  .trim()
  .replace(/\/+$/, "");

export function resolvePublicMediaUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.includes("..")) {
    return `${PUBLIC_WEB_ORIGIN}${trimmed}`;
  }
  return safeExternalHref(trimmed);
}
