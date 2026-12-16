import { createContext, useContext } from "react";
import type {
  OwnerAccountRow,
  OwnerAiMessageRow,
  OwnerAuditRow,
  OwnerBillRow,
  OwnerBudgetRow,
  OwnerCryptoTradeRow,
  OwnerCryptoWatchRow,
  OwnerDebtRow,
  OwnerDepositRow,
  OwnerFinanceSettingsRow,
  OwnerInvestmentRow,
  OwnerPocketRow,
  OwnerTxRow,
} from "@/lib/owner-finance.functions";
import type { EbrystoreComputedSummary, EbrystoreTruthRaw } from "@/lib/owner-finance-math";

export type FinancePerspective = "combined" | "personal" | "business";

export type OwnerFinanceLoadedData = {
  ok: true;
  migrationPending: boolean;
  vault: {
    mfaEnrolled: boolean;
    mfaVerifiedAal2: boolean;
    aalLevel: string;
  };
  periodMonth: string;
  settings: OwnerFinanceSettingsRow;
  accounts: OwnerAccountRow[];
  pockets: OwnerPocketRow[];
  transactions: OwnerTxRow[];
  savingDeposits: OwnerDepositRow[];
  budgets: OwnerBudgetRow[];
  recurringBills: OwnerBillRow[];
  investments: OwnerInvestmentRow[];
  debtsReceivables: OwnerDebtRow[];
  cryptoWatchlist: OwnerCryptoWatchRow[];
  cryptoPaperTrades: OwnerCryptoTradeRow[];
  aiMessages: OwnerAiMessageRow[];
  auditTrail: OwnerAuditRow[];
  businessTruth: EbrystoreTruthRaw;
  businessSummary: EbrystoreComputedSummary;
  health: {
    netWorthIdr: number;
    emergencyTargetIdr: number;
    emergencyCoveragePct: number;
    personalRunwayMonths: number;
    savingsRatePct: number;
    debtToIncomePct: number;
    highRiskExposurePct: number;
    safeToSpendTodayIdr: number;
    healthScore: number;
  };
  degenRisk: {
    maxDegenBudgetByNetWorthIdr: number;
    maxSinglePositionIdr: number;
    realizedLossThisMonthIdr: number;
    lossCapRemainingIdr: number;
    realSwapLocked: boolean;
    lockReason: string | null;
  };
  debtSimulation: {
    avalanche: { months: number; totalInterestIdr: number; order: string[] };
    snowball: { months: number; totalInterestIdr: number; order: string[] };
    interestSavedByAvalancheIdr: number;
  };
  taxZakat: {
    ptkpIdr: number;
    pkpIdr: number;
    pph21AnnualIdr: number;
    pph21MonthlyEstIdr: number;
    umkmExemptThresholdIdr: number;
    umkmTaxableTurnoverIdr: number;
    pphUmkmAnnualIdr: number;
    nishabIdr: number;
    netZakatableIdr: number;
    reachesNishab: boolean;
    zakatMaalAnnualIdr: number;
  };
  kpis: {
    liquidPersonalCashIdr: number;
    emergencyFundCurrentIdr: number;
    degenBucketBalanceIdr: number;
    traditionalInvestmentValueIdr: number;
    cryptoHighRiskValueIdr: number;
    totalDebtIdr: number;
    totalReceivableIdr: number;
    monthlyIncomeIdr: number;
    monthlyExpenseIdr: number;
    awaitingClearingCount: number;
    awaitingClearingTotalIdr: number;
    topExpenseCategories: Array<{ category: string; amountIdr: number }>;
  };
};

export type OwnerFinanceContextValue = {
  data: OwnerFinanceLoadedData;
  privacyMasked: boolean;
  setPrivacyMasked: (next: boolean) => void;
  perspective: FinancePerspective;
  setPerspective: (next: FinancePerspective) => void;
  darkMode: boolean;
  setDarkMode: (next: boolean) => void;
  periodMonth: string;
  setPeriodMonth: (next: string) => void;
  openQuickAdd: (defaultTab?: "ai" | "manual") => void;
  refresh: () => Promise<void>;
  fmtIdr: (amount: number, opts?: { compact?: boolean; signed?: boolean }) => string;
  fmtUsd: (amount: number) => string;
};

export const OwnerFinanceContext = createContext<OwnerFinanceContextValue | null>(null);

export function useOwnerFinance(): OwnerFinanceContextValue {
  const ctx = useContext(OwnerFinanceContext);
  if (!ctx) {
    throw new Error("useOwnerFinance must be used inside /as/finance-os layout");
  }
  return ctx;
}

export function formatIdrValue(
  amount: number,
  privacyMasked: boolean,
  opts?: { compact?: boolean; signed?: boolean },
): string {
  if (privacyMasked) return "Rp •••••••";
  const rounded = Math.round(Number(amount) || 0);
  const abs = Math.abs(rounded);
  const sign = rounded < 0 ? "-" : opts?.signed && rounded > 0 ? "+" : "";
  if (opts?.compact) {
    if (abs >= 1_000_000_000) return `${sign}Rp${(abs / 1_000_000_000).toFixed(2)} M`;
    if (abs >= 1_000_000) return `${sign}Rp${(abs / 1_000_000).toFixed(1)} jt`;
    if (abs >= 1_000) return `${sign}Rp${Math.round(abs / 1_000)} rb`;
  }
  return `${sign}Rp${abs.toLocaleString("id-ID")}`;
}

export function formatUsdValue(amount: number, privacyMasked: boolean): string {
  if (privacyMasked) return "$••••";
  const n = Number(amount) || 0;
  if (n > 0 && n < 0.001) return `$${n.toFixed(7)}`;
  if (n > 0 && n < 1) return `$${n.toFixed(4)}`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

/** Sanitize CSV cell against spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`). */
export function safeCsvCell(value: unknown): string {
  const raw = String(value ?? "");
  const needsPrefix = /^[=+\-@\t\r]/.test(raw);
  const safe = needsPrefix ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function downloadSafeCsv(filename: string, headers: string[], rows: Array<Array<unknown>>) {
  const lines = [
    headers.map(safeCsvCell).join(","),
    ...rows.map((r) => r.map(safeCsvCell).join(",")),
  ];
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
