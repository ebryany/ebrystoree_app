export function nataPollMs(ageMs: number) {
  if (ageMs < 15_000) return 2_000;
  if (ageMs < 60_000) return 3_000;
  if (ageMs < 300_000) return 5_000;
  return 10_000;
}

export function candidateAmounts(rows: unknown): Set<number> | null {
  if (!Array.isArray(rows) || rows.length >= 100) return null;
  const amounts = new Set<number>();
  for (const row of rows) {
    if (!Number.isSafeInteger(row?.amount) || row.amount <= 0) return null;
    amounts.add(row.amount);
  }
  return amounts;
}
