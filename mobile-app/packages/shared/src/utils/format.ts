/**
 * Utilitas format mata uang, harga diskon, angka ringkas, dan waktu chat.
 */

export function formatIDR(value: number | string | null | undefined): string {
  const num = typeof value === "string" ? Number(value) : (value ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(safe);
}

export function priceDetails(
  price: number | string,
  discountPrice?: number | string | null,
): {
  effectivePrice: number;
  originalPrice: number;
  hasDiscount: boolean;
  discountPercent: number;
} {
  const base = Math.max(0, Number(price) || 0);
  const disc = discountPrice != null ? Math.max(0, Number(discountPrice) || 0) : null;
  const hasDiscount = disc !== null && disc > 0 && disc < base;
  const effectivePrice = hasDiscount ? disc : base;
  const discountPercent =
    hasDiscount && base > 0 ? Math.max(1, Math.round(((base - effectivePrice) / base) * 100)) : 0;
  return {
    effectivePrice,
    originalPrice: base,
    hasDiscount,
    discountPercent,
  };
}

export function formatCompactCount(value: number): string {
  const n = Math.max(0, Math.floor(value || 0));
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")} jt`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")} rb`;
  return String(n);
}

export function shortChatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return `${String(d.getHours()).padStart(2, "0")}.${String(d.getMinutes()).padStart(2, "0")}`;
  }
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate()
  ) {
    return "Kemarin";
  }
  return d.toLocaleDateString("id-ID", { day: "2-digit", month: "short" });
}

export function chatDayLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOf(now) - startOf(d)) / 86_400_000);
  if (diffDays === 0) return "Hari ini";
  if (diffDays === 1) return "Kemarin";
  return d.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
}
