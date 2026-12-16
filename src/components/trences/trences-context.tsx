import { createContext, useContext } from "react";

import type { PulseTokenRow, SupportedWeb3Chain } from "@/lib/owner-finance-web3.server";
import type { TrencesMarketTicker } from "@/lib/trences-apis.server";
import type {
  TrencesPocketMini,
  TrencesSniperExecutionRow,
  TrencesSniperProfileRow,
  TrencesTradeRow,
  TrencesWalletTrackerRow,
} from "@/lib/trences.functions";

export type TrencesLoadedData = {
  ok: true;
  migrationPending: boolean;
  vault: {
    mfaEnrolled: boolean;
    mfaVerifiedAal2: boolean;
    aalLevel: string;
  };
  chain: SupportedWeb3Chain;
  ticker: TrencesMarketTicker;
  livePricesUsd: Record<string, number>;
  pulse: {
    chain: SupportedWeb3Chain;
    newPairs: PulseTokenRow[];
    finalStretch: PulseTokenRow[];
    migrated: PulseTokenRow[];
    fetchedAt: string;
  };
  profiles: TrencesSniperProfileRow[];
  activeProfile: TrencesSniperProfileRow;
  executions: TrencesSniperExecutionRow[];
  trackers: TrencesWalletTrackerRow[];
  trades: TrencesTradeRow[];
  pockets: TrencesPocketMini[];
  degenRisk: {
    maxDegenBudgetByNetWorthIdr: number;
    maxSinglePositionIdr: number;
    realizedLossThisMonthIdr: number;
    lossCapRemainingIdr: number;
    realSwapLocked: boolean;
    lockReason: string | null;
  };
  stats: {
    openPaperCount: number;
    openRealCount: number;
    closedCount: number;
    winRatePct: number;
    totalPaperPnlIdr: number;
    totalRealPnlIdr: number;
    blockedAntiRugCount: number;
    snipedCount: number;
    knownRuggerCount: number;
  };
};

export type TerasWeb3ThemePreference = "light" | "dark" | "system";

export type TrencesContextValue = {
  data: TrencesLoadedData;
  chain: SupportedWeb3Chain;
  setChain: (chain: SupportedWeb3Chain) => void;
  quickBuySol: number;
  setQuickBuySol: (sol: number) => void;
  stealthMode: boolean;
  toggleStealthMode: () => void;
  themePreference: TerasWeb3ThemePreference;
  resolvedTheme: "light" | "dark";
  setThemePreference: (pref: TerasWeb3ThemePreference) => void;
  toggleTheme: () => void;
  inspectTarget: { chain: SupportedWeb3Chain; tokenAddress: string } | null;
  openTokenInspector: (chain: SupportedWeb3Chain, tokenAddress: string) => void;
  closeTokenInspector: () => void;
  refresh: () => Promise<void>;
  isRefreshing: boolean;
};

export const TrencesContext = createContext<TrencesContextValue | null>(null);

export function useTrences(): TrencesContextValue {
  const ctx = useContext(TrencesContext);
  if (!ctx) {
    throw new Error("useTrences must be used inside /as/trences layout.");
  }
  return ctx;
}

export function fmtCompactUsd(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "$0";
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
}

export function fmtPriceUsd(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "$0.00";
  if (n >= 1000) return `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  if (n >= 1) return `$${n.toFixed(4)}`;
  if (n >= 0.0001) return `$${n.toFixed(6)}`;
  return `$${n.toExponential(3)}`;
}

export function fmtPct(n: number, digits = 1): string {
  if (!Number.isFinite(n)) return "0.0%";
  return `${n >= 0 ? "+" : ""}${n.toFixed(digits)}%`;
}

export function fmtAgeShort(ageMinutes: number | null): string {
  if (ageMinutes === null || !Number.isFinite(ageMinutes)) return "new";
  if (ageMinutes < 1) return "<1m";
  if (ageMinutes < 60) return `${ageMinutes}m`;
  if (ageMinutes < 1440) return `${Math.floor(ageMinutes / 60)}h`;
  return `${Math.floor(ageMinutes / 1440)}d`;
}

export function fmtIdrCompact(amount: number): string {
  const abs = Math.abs(Math.round(amount));
  const sign = amount < 0 ? "-" : "";
  if (abs >= 1_000_000_000) return `${sign}Rp${(abs / 1_000_000_000).toFixed(2)}M`;
  if (abs >= 1_000_000) return `${sign}Rp${(abs / 1_000_000).toFixed(2)}jt`;
  return `${sign}Rp${abs.toLocaleString("id-ID")}`;
}

export function estimateSolSizeIdr(solAmount: number, liveSolUsd: number, usdToIdr = 16_300): number {
  const effectiveSolUsd = Number.isFinite(liveSolUsd) && liveSolUsd > 0 ? liveSolUsd : 60;
  return Math.max(25_000, Math.round(solAmount * effectiveSolUsd * usdToIdr));
}

export function shortAddr(addr: string, head = 5, tail = 4): string {
  if (!addr || addr.length <= head + tail + 2) return addr;
  return `${addr.slice(0, head)}...${addr.slice(-tail)}`;
}

export function maskValue(value: string, stealthMode: boolean): string {
  return stealthMode ? "••••••" : value;
}
