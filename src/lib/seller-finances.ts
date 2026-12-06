export type RawStoreFinances = {
  available?: number | string | null;
  available_balance?: number | string | null;
  ledger_balance?: number | string | null;
  held?: number | string | null;
  held_receipt?: number | string | null;
  held_digital?: number | string | null;
  held_service?: number | string | null;
  reserved?: number | string | null;
  refund_reserved?: number | string | null;
  released_total?: number | string | null;
  payout_total?: number | string | null;
  refund_total?: number | string | null;
  released_trend?: Array<{ date?: unknown; total?: unknown }> | null;
};

export type NormalizedStoreFinances = {
  available: number;
  held: number;
  heldDigital: number;
  heldService: number;
  reserved: number;
  releasedTotal: number;
  releasedTrend: Array<{ date: string; total: number }> | null;
};

function finiteAmount(...candidates: Array<number | string | null | undefined>): number {
  for (const candidate of candidates) {
    if (candidate === null || candidate === undefined || candidate === "") continue;
    const value = Number(candidate);
    if (Number.isFinite(value)) return value;
  }
  return 0;
}

/**
 * Menormalkan payload RPC `public.get_store_finances(_store_id)` agar kompatibel
 * dengan skema terbaru (`available`, `held`, `reserved`) maupun skema lama
 * (`available_balance`, `held_receipt`, `refund_reserved`, `released_trend`)
 * tanpa pernah menghasilkan NaN atau crash saat field opsional tidak tersedia.
 */
export function normalizeStoreFinances(raw: unknown): NormalizedStoreFinances {
  const f = (raw && typeof raw === "object" ? raw : {}) as RawStoreFinances;

  const heldDigital = finiteAmount(f.held_digital);
  const heldService = finiteAmount(f.held_service);
  const held = finiteAmount(f.held_receipt, f.held, heldDigital + heldService);

  let releasedTrend: Array<{ date: string; total: number }> | null = null;
  if (Array.isArray(f.released_trend)) {
    releasedTrend = f.released_trend
      .filter((item): item is { date: string; total: number | string } => {
        return Boolean(item && typeof item.date === "string" && item.date.length >= 10);
      })
      .map((item) => ({
        date: item.date.slice(0, 10),
        total: finiteAmount(item.total),
      }));
  }

  return {
    available: finiteAmount(f.available_balance, f.available),
    held,
    heldDigital,
    heldService,
    reserved: finiteAmount(f.refund_reserved, f.reserved),
    releasedTotal: finiteAmount(f.released_total),
    releasedTrend,
  };
}

/**
 * Mengelompokkan baris kredit `seller_ledger` (source_type = 'sale') ke dalam
 * deret 30 hari UTC ketika `get_store_finances` tidak menyertakan `released_trend`.
 */
export function buildDailySalesTrend(
  entries: ReadonlyArray<{ amount?: number | string | null; created_at?: string | null }>,
  now: Date = new Date(),
  daysCount = 30,
): Array<{ date: string; total: number }> {
  const days: Array<{ date: string; total: number }> = [];
  for (let i = daysCount - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setUTCDate(d.getUTCDate() - i);
    days.push({ date: d.toISOString().slice(0, 10), total: 0 });
  }
  const byDate = new Map(days.map((d) => [d.date, d]));
  for (const entry of entries) {
    if (!entry.created_at) continue;
    const parsed = new Date(entry.created_at);
    if (Number.isNaN(parsed.getTime())) continue;
    const row = byDate.get(parsed.toISOString().slice(0, 10));
    if (row) row.total += finiteAmount(entry.amount);
  }
  return days;
}
