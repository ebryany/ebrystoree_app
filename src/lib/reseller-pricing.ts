/**
 * Perhitungan harga produk reseller otomatis.
 * Dipakai di UI seller (kalkulator profit) dan diuji terpisah; validasi akhir
 * tetap ditegakkan di database (seller_create_reseller_product dan trigger
 * products_guard_reseller).
 */
export type ResellerPriceCheck =
  | { valid: true; profit: number; marginPercent: number }
  | {
      valid: false;
      profit: number;
      marginPercent: number;
      reason: "empty" | "below_cost" | "below_minimum" | "too_high";
    };

export const RESELLER_MAX_PRICE = 1_000_000_000;

export function checkResellerPrice(
  price: number,
  resellerCost: number,
  minimumPrice: number | null = null,
): ResellerPriceCheck {
  const safePrice = Number.isFinite(price) ? Math.trunc(price) : 0;
  const profit = safePrice - resellerCost;
  const marginPercent = safePrice > 0 ? Math.round((profit / safePrice) * 1000) / 10 || 0 : 0;

  if (safePrice <= 0) return { valid: false, profit, marginPercent, reason: "empty" };
  if (safePrice > RESELLER_MAX_PRICE)
    return { valid: false, profit, marginPercent, reason: "too_high" };
  if (safePrice < resellerCost)
    return { valid: false, profit, marginPercent, reason: "below_cost" };
  if (minimumPrice !== null && safePrice < minimumPrice) {
    return { valid: false, profit, marginPercent, reason: "below_minimum" };
  }
  return { valid: true, profit, marginPercent };
}

/** Harga awal yang disarankan: modal + 20%, dibulatkan ke atas ke Rp500 dan tidak di bawah minimum. */
export function suggestResellerPrice(
  resellerCost: number,
  minimumPrice: number | null = null,
): number {
  const raw = Math.ceil((resellerCost * 1.2) / 500) * 500;
  return Math.max(raw, minimumPrice ?? 0, resellerCost);
}

/** Mengurai string angka bigint dari RPC (mis. "15000") menjadi number aman untuk UI. */
export function parseIdr(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : null;
}
