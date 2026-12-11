import { safeExternalHref } from "./security";

/**
 * Format stok akun digital (`product_stock_codes.code` berformat JSON)
 * selaras 1:1 dengan `src/lib/account-stock.ts` di Website Ebrystore.
 */
export interface StockAccountDTO {
  login: string;
  password: string;
  note?: string;
}

export function decodeStockAccount(value: string | null | undefined): StockAccountDTO | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(trimmed) as Partial<StockAccountDTO>;
    if (typeof parsed.login !== "string" || typeof parsed.password !== "string") return null;
    return {
      login: parsed.login,
      password: parsed.password,
      note: typeof parsed.note === "string" && parsed.note.trim() ? parsed.note.trim() : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Ekstrak URL HTTPS aman bila kode stok adalah link akses langsung
 * (menolak javascript:, http:, atau kredensial embedded via `safeExternalHref`).
 */
export function extractStockCodeUrl(code: string | null | undefined): string | null {
  if (!code) return null;
  const trimmed = code.trim();
  if (!/^https:\/\//i.test(trimmed) || /\s/.test(trimmed)) return null;
  return safeExternalHref(trimmed);
}

/**
 * Format Token Listrik PLN 20-digit menjadi 5 kelompok 4 angka (`1234 5678 9012 3456 7890`)
 * selaras 1:1 dengan `formatPlnTokenDisplay` pada Website TerasPPOB.
 */
export function formatPlnTokenDisplay(raw: string | null | undefined): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  const firstSegment = trimmed.split("/")[0]?.trim() ?? trimmed;
  const digitsOnly = firstSegment.replace(/[\s-]+/g, "");
  if (/^\d{20}$/.test(digitsOnly)) {
    const grouped = digitsOnly.replace(/(.{4})/g, "$1 ").trim();
    const rest = trimmed.includes("/") ? ` / ${trimmed.slice(trimmed.indexOf("/") + 1).trim()}` : "";
    return `${grouped}${rest}`;
  }
  return trimmed;
}
