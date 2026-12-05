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

export type SellerMarkupMode = "percent" | "fixed";
export type SellerRoundStep = 1 | 100 | 500 | 1000;

/**
 * Hitung harga jual otomatis seller dari modal reseller + aturan markup pilihan seller.
 * Selalu mematuhi batas bawah: minimal >= modal reseller dan >= harga jual minimum admin.
 */
export function computeSellerAutoPrice(
  resellerCost: number,
  minimumPrice: number | null,
  options: {
    mode: SellerMarkupMode;
    value: number;
    roundTo?: SellerRoundStep;
  },
): { price: number; profit: number; marginPercent: number; flooredByMinimum: boolean } {
  const safeCost = Number.isFinite(resellerCost) ? Math.max(0, Math.trunc(resellerCost)) : 0;
  const safeMin =
    minimumPrice !== null && Number.isFinite(minimumPrice)
      ? Math.max(0, Math.trunc(minimumPrice))
      : null;
  const step = options.roundTo ?? 500;
  const safeValue = Number.isFinite(options.value) ? Math.max(0, options.value) : 0;

  let raw = safeCost;
  if (options.mode === "percent") {
    const pct = Math.min(500, safeValue);
    raw = Math.ceil(safeCost * (1 + pct / 100));
  } else {
    raw = safeCost + Math.trunc(Math.min(RESELLER_MAX_PRICE, safeValue));
  }

  const rounded = step > 1 ? Math.ceil(raw / step) * step : raw;
  const floor = Math.max(safeCost, safeMin ?? 0);
  const clamped = Math.min(RESELLER_MAX_PRICE, Math.max(rounded, floor));
  const profit = clamped - safeCost;
  const marginPercent = clamped > 0 ? Math.round((profit / clamped) * 1000) / 10 || 0 : 0;

  return {
    price: clamped,
    profit,
    marginPercent,
    flooredByMinimum: safeMin !== null && rounded < safeMin,
  };
}

/** Mengurai string angka bigint dari RPC (mis. "15000") menjadi number aman untuk UI. */
export function parseIdr(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : null;
}

function ceilDivInt(numerator: number, denominator: number): number {
  return Math.floor((numerator + denominator - 1) / denominator);
}

/**
 * Menghitung batas modal supplier (+bufferBps, bulat Rp100), modal reseller
 * (+markupBps di atas batas modal, bulat Rp500), dan harga jual minimum opsional
 * (+minMarginBps di atas modal reseller, bulat Rp500). Menggunakan aritmetika
 * integer agar identik dengan perhitungan numeric di SQL.
 */
export function computeAutoResellerPricing(
  supplierCostIdr: number,
  options: {
    bufferBps?: number;
    markupBps?: number;
    minMarginBps?: number | null;
  } = {},
): {
  maxSupplierCostIdr: number;
  resellerCostIdr: number;
  minSellingPriceIdr: number | null;
} {
  const safeCost = Number.isFinite(supplierCostIdr) ? Math.max(0, Math.trunc(supplierCostIdr)) : 0;
  if (safeCost <= 0) {
    return { maxSupplierCostIdr: 0, resellerCostIdr: 0, minSellingPriceIdr: null };
  }
  const bufferBps = Math.max(0, Math.min(10000, Math.trunc(options.bufferBps ?? 500)));
  const markupBps = Math.max(0, Math.min(50000, Math.trunc(options.markupBps ?? 1500)));
  const minMarginBps =
    options.minMarginBps === null || options.minMarginBps === undefined
      ? null
      : Math.max(0, Math.min(50000, Math.trunc(options.minMarginBps)));

  const rawMax = ceilDivInt(safeCost * (10000 + bufferBps), 1_000_000) * 100;
  const maxSupplierCostIdr = Math.min(RESELLER_MAX_PRICE, Math.max(safeCost, rawMax));
  const rawReseller = ceilDivInt(maxSupplierCostIdr * (10000 + markupBps), 5_000_000) * 500;
  const resellerCostIdr = Math.min(RESELLER_MAX_PRICE, Math.max(maxSupplierCostIdr, rawReseller));
  const minSellingPriceIdr =
    minMarginBps !== null
      ? Math.min(
          RESELLER_MAX_PRICE,
          Math.max(
            resellerCostIdr,
            ceilDivInt(resellerCostIdr * (10000 + minMarginBps), 5_000_000) * 500,
          ),
        )
      : null;

  return { maxSupplierCostIdr, resellerCostIdr, minSellingPriceIdr };
}

/** Menghapus penyebutan nama supplier dari nama produk agar aman untuk white-label reseller. */
export function sanitizeResellerName(
  raw: string,
  planLabel?: string | null,
  fallbackSku = "0",
): string {
  const clean = raw
    .replace(/lhie\s*(store)?/gi, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-:/|]+|[\s\-:/|]+$/g, "");
  const plan = (planLabel ?? "")
    .replace(/lhie\s*(store)?/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  const base = clean.length >= 3 ? clean : `Produk Digital #${fallbackSku.slice(0, 20)}`;
  const full =
    plan.length > 0 && !base.toLowerCase().includes(plan.toLowerCase())
      ? `${base} - ${plan}`
      : base;
  return full.trim().slice(0, 120);
}
