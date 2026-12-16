import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  ExternalLink,
  Flame,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Drawer, DrawerHeader } from "@astryxdesign/core/Drawer";
import { Layout, LayoutContent } from "@astryxdesign/core/Layout";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";

import { useOwnerFinance } from "@/components/finance-os/finance-os-context";
import {
  analyzeOwnerMemecoinWithAi,
  executeOwnerCryptoTradeAction,
  fetchOwnerMemecoinPulse,
  getOwnerJupiterSwapTicket,
  inspectOwnerMemecoinToken,
} from "@/lib/owner-finance.functions";
import type { MemecoinAiVerdict } from "@/lib/owner-finance-ai.server";
import type {
  PulseTokenRow,
  SupportedWeb3Chain,
  TokenInspectionReport,
} from "@/lib/owner-finance-web3.server";
import { safeExternalHref } from "@/lib/utils";

export const Route = createFileRoute("/as/finance-os/pulse")({
  component: OwnerFinancePulseTerminalPage,
});

function formatAge(min: number | null): string {
  if (min === null) return "—";
  if (min < 60) return `${min}m`;
  if (min < 1440) return `${Math.floor(min / 60)}h`;
  return `${Math.floor(min / 1440)}d`;
}

function OwnerFinancePulseTerminalPage() {
  const { data, fmtIdr, fmtUsd, refresh } = useOwnerFinance();
  const { degenRisk, settings, cryptoPaperTrades, pockets } = data;

  const [chain, setChain] = useState<SupportedWeb3Chain>("solana");
  const [paused, setPaused] = useState(false);
  const [hoverPaused, setHoverPaused] = useState(false);
  const [minLiqUsd, setMinLiqUsd] = useState("5000");
  const [caSearch, setCaSearch] = useState("");

  // Drawer Inspector state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [report, setReport] = useState<TokenInspectionReport | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiVerdict, setAiVerdict] = useState<MemecoinAiVerdict | null>(null);

  // Paper / Non-Custodial Swap ticket state
  const [execTab, setExecTab] = useState<"paper" | "swap">("paper");
  const [tradeSizeSol, setTradeSizeSol] = useState("0.1");
  const [tp1Pct, setTp1Pct] = useState("100");
  const [slPct, setSlPct] = useState("-25");
  const [slippageBps, setSlippageBps] = useState("250");
  const [submittingTrade, setSubmittingTrade] = useState(false);
  const [jupQuote, setJupQuote] = useState<{
    outAmount: string;
    priceImpactPct: number;
    routeLabels: string[];
    swapTransactionBase64: string | null;
  } | null>(null);

  // Close Paper Trade modal-inline state
  const [closingId, setClosingId] = useState<string | null>(null);
  const [closeExitUsd, setCloseExitUsd] = useState("");
  const [skimPocketId, setSkimPocketId] = useState(
    pockets.find((p) => !p.is_archived && !p.is_degen_bucket)?.id ?? "",
  );

  const pulseFn = useServerFn(fetchOwnerMemecoinPulse);
  const inspectFn = useServerFn(inspectOwnerMemecoinToken);
  const analyzeAiFn = useServerFn(analyzeOwnerMemecoinWithAi);
  const tradeFn = useServerFn(executeOwnerCryptoTradeAction);
  const jupQuoteFn = useServerFn(getOwnerJupiterSwapTicket);

  const {
    data: pulseRes,
    isLoading: pulseLoading,
    isFetching: pulseFetching,
    refetch: refetchPulse,
  } = useQuery({
    queryKey: ["owner-finance-pulse", chain],
    queryFn: () => pulseFn({ data: { chain } }),
    refetchInterval: paused || hoverPaused ? false : 25_000,
    staleTime: 14_000,
  });

  const board = pulseRes?.ok ? pulseRes.board : null;
  const minLiqNum = Number(minLiqUsd) || 0;
  const filterLiq = (rows: PulseTokenRow[]) => rows.filter((r) => r.liquidityUsd >= minLiqNum);

  async function openTokenInspector(targetChain: SupportedWeb3Chain, tokenAddress: string, forceFresh = false) {
    setDrawerOpen(true);
    setInspecting(true);
    setAiVerdict(null);
    setJupQuote(null);
    try {
      const res = await inspectFn({ data: { chain: targetChain, tokenAddress, forceFresh } });
      if (!res.ok) {
        toast.error(res.error);
        setReport(null);
        return;
      }
      setReport(res.report);
    } catch {
      toast.error("Gagal memindai data on-chain token.");
    } finally {
      setInspecting(false);
    }
  }

  async function handleInspectCaSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (caSearch.trim().length < 16) {
      toast.error("Tempel alamat kontrak (CA) Solana/EVM yang valid.");
      return;
    }
    await openTokenInspector(chain, caSearch.trim(), true);
  }

  async function handleRun9RouterAnalyst() {
    if (!report) return;
    setAiLoading(true);
    try {
      const res = await analyzeAiFn({
        data: {
          chain: report.token.chain,
          tokenAddress: report.token.tokenAddress,
          maxSinglePositionIdr: degenRisk.maxSinglePositionIdr,
          realSwapLocked: degenRisk.realSwapLocked,
        },
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setAiVerdict(res.analysis);
      setTp1Pct(String(Math.round(res.analysis.suggestedTp1Pct)));
      setSlPct(String(Math.round(res.analysis.suggestedSlPct)));
      toast.success(`9Router AI (${res.modelUsed}) selesai menganalisis ${report.token.symbol}.`);
    } finally {
      setAiLoading(false);
    }
  }

  async function handleOpenPaperTrade() {
    if (!report) return;
    const sol = Number(tradeSizeSol) || 0.1;
    const entryUsd = report.token.priceUsd > 0 ? report.token.priceUsd : 0.00001;
    const sizeIdr = Math.max(10_000, Math.round(sol * settings.sol_to_usd * settings.usd_to_idr));
    setSubmittingTrade(true);
    try {
      const res = await tradeFn({
        data: {
          action: "open",
          mode: "paper",
          chain: report.token.chain,
          tokenAddress: report.token.tokenAddress,
          symbol: report.token.symbol,
          entryPriceUsd: entryUsd,
          sizeSol: sol,
          sizeIdr,
          tp1Pct: Number(tp1Pct) || 100,
          tp2Pct: 250,
          slPct: Number(slPct) || -25,
          safetyScoreAtEntry: report.antiRug.safetyScore,
          aiScoreAtEntry: aiVerdict?.aiScore ?? null,
          note: `Paper Trade • ${report.token.dexId}`,
        },
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Posisi Paper Trading ${report.token.symbol} (${sol} SOL) dibuka!`);
      await refresh();
    } finally {
      setSubmittingTrade(false);
    }
  }

  async function handleJupiterQuoteAndSign() {
    if (!report || report.token.chain !== "solana") {
      toast.error("Swap non-custodial Jupiter tersedia untuk jaringan Solana.");
      return;
    }
    if (report.antiRug.hardBlocked) {
      toast.error("Diblokir oleh Anti-Rug Gate! Token berisiko honeypot/freeze/pajak ekstrem.");
      return;
    }
    if (degenRisk.realSwapLocked) {
      toast.error(degenRisk.lockReason ?? "Degen Risk-Cap terkunci. Gunakan Paper Mode.");
      return;
    }
    const sol = Number(tradeSizeSol) || 0.1;
    const sizeIdr = Math.round(sol * settings.sol_to_usd * settings.usd_to_idr);
    if (degenRisk.maxSinglePositionIdr > 0 && sizeIdr > degenRisk.maxSinglePositionIdr) {
      toast.warning(
        `Ukuran ${fmtIdr(sizeIdr)} melebihi batas maks per posisi (${fmtIdr(degenRisk.maxSinglePositionIdr)}). Perkecil ukuran SOL.`,
      );
      return;
    }

    setSubmittingTrade(true);
    try {
      // Detect non-custodial browser wallet (Phantom / Solflare) if available
      const solProvider = (window as unknown as {
        solana?: {
          isPhantom?: boolean;
          connect?: () => Promise<{ publicKey: { toString: () => string } }>;
          publicKey?: { toString: () => string };
        };
      }).solana;

      let userPubKey: string | undefined;
      if (solProvider?.connect) {
        try {
          const conn = await solProvider.connect();
          userPubKey = conn?.publicKey?.toString() ?? solProvider.publicKey?.toString();
        } catch {
          /* continue with read-only quote */
        }
      }

      const res = await jupQuoteFn({
        data: {
          side: "buy",
          tokenMint: report.token.tokenAddress,
          amountSol: sol,
          slippageBps: Number(slippageBps) || 250,
          userPublicKey: userPubKey,
        },
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setJupQuote({
        outAmount: res.outAmount,
        priceImpactPct: res.priceImpactPct,
        routeLabels: res.routeLabels,
        swapTransactionBase64: res.swapTransactionBase64,
      });
      toast.success(
        userPubKey
          ? "Quote Jupiter + Unsigned TX siap! Tinjau rute sebelum menandatangani di dompet Anda."
          : "Quote Jupiter berhasil diambil. Hubungkan Phantom/Solflare atau buka Jupiter untuk tanda tangan non-custodial.",
      );
    } finally {
      setSubmittingTrade(false);
    }
  }

  async function handleCloseTrade(tradeId: string, entryUsd: number, sizeIdr: number) {
    const exitUsd = Number(closeExitUsd);
    if (!Number.isFinite(exitUsd) || exitUsd <= 0) {
      toast.error("Masukkan harga jual USD yang valid.");
      return;
    }
    const pnlIdr = Math.round(((exitUsd - entryUsd) / entryUsd) * sizeIdr);
    const res = await tradeFn({
      data: {
        action: "close",
        id: tradeId,
        exitPriceUsd: exitUsd,
        realizedPnlIdr: pnlIdr,
        status: pnlIdr >= 0 ? "closed_tp" : "closed_sl",
      },
    });
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(`Trade ditutup • Realized PnL: ${fmtIdr(pnlIdr, { signed: true })}`);
    setClosingId(null);
    setCloseExitUsd("");
    await refresh();
  }

  async function handleSkimProfit(tradeId: string, profitIdr: number) {
    if (!skimPocketId) {
      toast.error("Buat kantong tabungan dulu di menu Dompet & Kantong.");
      return;
    }
    const skimAmt = Math.round(profitIdr * 0.5);
    const res = await tradeFn({
      data: { action: "skim_profit", id: tradeId, pocketId: skimPocketId, skimAmountIdr: skimAmt },
    });
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(`50% profit (${fmtIdr(skimAmt)}) berhasil diamankan ke kantong tabungan nyata!`);
    await refresh();
  }

  const renderPulseColumn = (title: string, subtitle: string, rows: PulseTokenRow[]) => (
    <div
      className="fos-solid-card flex flex-col overflow-hidden"
      onMouseEnter={() => setHoverPaused(true)}
      onMouseLeave={() => setHoverPaused(false)}
    >
      <div className="flex items-center justify-between border-b border-[var(--fos-border)] bg-[var(--fos-surface-muted)] px-3.5 py-2.5">
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wider">{title}</h2>
          <p className="text-[11px] text-[var(--fos-ink-muted)]">{subtitle}</p>
        </div>
        <Badge label={String(rows.length)} variant="neutral" />
      </div>

      <div className="max-h-[540px] divide-y divide-[var(--fos-border)] overflow-y-auto">
        {rows.length === 0 ? (
          <div className="p-6 text-center text-xs text-[var(--fos-ink-muted)]">
            {pulseLoading ? "Memindai pool on-chain..." : "Belum ada token yang memenuhi filter likuiditas di kolom ini."}
          </div>
        ) : (
          rows.map((t) => {
            const total5m = t.buys5m + t.sells5m;
            const buyRatio = total5m > 0 ? Math.round((t.buys5m / total5m) * 100) : 50;
            return (
              <button
                key={`${t.chain}-${t.tokenAddress}`}
                type="button"
                onClick={() => openTokenInspector(t.chain, t.tokenAddress)}
                className="flex w-full flex-col gap-2 px-3.5 py-3 text-left transition-colors hover:bg-[var(--fos-surface-muted)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    {t.imageUrl ? (
                      <img
                        src={t.imageUrl}
                        alt={t.symbol}
                        loading="lazy"
                        className="h-8 w-8 shrink-0 rounded-lg border border-[var(--fos-border)] object-cover"
                      />
                    ) : (
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fos-surface-muted)] text-[10px] font-bold">
                        {t.symbol.slice(0, 3)}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-bold">{t.symbol}</span>
                        <span className="fos-mono text-[10px] text-[var(--fos-ink-muted)]">{formatAge(t.ageMinutes)}</span>
                      </div>
                      <p className="truncate text-[11px] text-[var(--fos-ink-muted)]">
                        {t.name} • {t.dexId}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="fos-num text-xs font-bold">MC {fmtUsd(t.marketCapUsd)}</p>
                    <p
                      className={`fos-num text-[11px] font-semibold ${
                        t.priceChange5mPct >= 0 ? "text-[var(--fos-positive)]" : "text-[var(--fos-negative)]"
                      }`}
                    >
                      5m {t.priceChange5mPct >= 0 ? "+" : ""}
                      {t.priceChange5mPct.toFixed(1)}%
                    </p>
                  </div>
                </div>

                {t.bondingCurvePct !== null && t.bondingCurvePct < 100 && (
                  <div className="space-y-0.5">
                    <div className="flex justify-between text-[10px] text-[var(--fos-ink-muted)]">
                      <span>Bonding Curve</span>
                      <span className="fos-num font-semibold">{t.bondingCurvePct}%</span>
                    </div>
                    <ProgressBar
                      label={`Bonding curve ${t.symbol}`}
                      value={t.bondingCurvePct}
                      max={100}
                      variant={t.bondingCurvePct >= 75 ? "warning" : "accent"}
                      isLabelHidden
                    />
                  </div>
                )}

                <div className="flex items-center justify-between text-[11px] text-[var(--fos-ink-muted)]">
                  <span className="fos-num">Liq {fmtUsd(t.liquidityUsd)}</span>
                  <span className="fos-num">Vol1h {fmtUsd(t.volume1hUsd)}</span>
                  <span className="fos-num">
                    B/S 5m:{" "}
                    <strong className={buyRatio >= 55 ? "text-[var(--fos-positive)]" : "text-[var(--fos-negative)]"}>
                      {t.buys5m}/{t.sells5m}
                    </strong>
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Header + Degen Risk-Cap Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
            <Flame className="h-5 w-5" /> Pump.fun & Multi-Chain Pulse Terminal (Axiom / GMGN Style)
          </h1>
          <p className="text-xs text-[var(--fos-ink-muted)]">
            Live Discovery (DexScreener + GeckoTerminal) • Anti-Rug Defensif (RugCheck + GoPlus) • 9Router AI Analyst • Non-Custodial Jupiter Swap.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            label="Pilih jaringan blockchain"
            size="sm"
            value={chain}
            onChange={(v) => setChain(v as SupportedWeb3Chain)}
          >
            <SegmentedControlItem value="solana" label="Solana / Pump.fun" />
            <SegmentedControlItem value="base" label="Base" />
            <SegmentedControlItem value="bsc" label="BSC" />
          </SegmentedControl>

          <Button
            label={paused ? "Lanjutkan" : hoverPaused ? "Jeda (Hover)" : "Live"}
            variant="secondary"
            size="sm"
            icon={paused || hoverPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            onClick={() => setPaused((p) => !p)}
          />

          <Button
            label="Segarkan Pulse"
            variant="secondary"
            size="sm"
            isIconOnly
            icon={<RefreshCw className={`h-3.5 w-3.5 ${pulseFetching ? "animate-spin" : ""}`} />}
            isDisabled={pulseFetching}
            onClick={() => void refetchPulse()}
          />
        </div>
      </div>

      {/* Degen Risk-Cap Guardrail Banner */}
      {degenRisk.realSwapLocked ? (
        <Banner
          status="error"
          title="Degen Risk-Cap Wall Aktif — Swap Real Dikunci (Paper Trading Only)"
          description={degenRisk.lockReason ?? "Batas risiko bulanan tersentuh demi melindungi uang tabungan dan kas EBRYSTORE."}
        />
      ) : (
        <div className="fos-solid-card flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--fos-positive)]">
              <ShieldCheck className="h-4 w-4" /> Non-Custodial • 0 Private Key di Server
            </span>
            <span className="text-[var(--fos-ink-muted)]">
              Plafon Risiko ({(settings.degen_max_networth_bps / 100).toFixed(1)}% Net Worth):{" "}
              <strong className="fos-num text-[var(--fos-ink)]">{fmtIdr(degenRisk.maxDegenBudgetByNetWorthIdr)}</strong>
            </span>
            <span className="text-[var(--fos-ink-muted)]">
              Maks 1 Posisi: <strong className="fos-num text-[var(--fos-ink)]">{fmtIdr(degenRisk.maxSinglePositionIdr)}</strong>
            </span>
            <span className="text-[var(--fos-ink-muted)]">
              Sisa Batas Rugi Bln Ini:{" "}
              <strong className="fos-num text-[var(--fos-ink)]">{fmtIdr(degenRisk.lossCapRemainingIdr)}</strong>
            </span>
          </div>
          <Badge label={`SOL ≈ $${settings.sol_to_usd}`} variant="neutral" />
        </div>
      )}

      {/* Instant CA Paste + Trenches Filter Bar */}
      <div className="fos-solid-card flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between">
        <form onSubmit={handleInspectCaSubmit} className="flex flex-1 items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--fos-ink-muted)]" />
            <input
              type="text"
              value={caSearch}
              onChange={(e) => setCaSearch(e.target.value)}
              placeholder={`Tempel Contract Address (CA) ${chain.toUpperCase()} untuk audit RugCheck + GoPlus + 9Router AI...`}
              className="fos-mono w-full rounded-xl border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] py-2 pl-9 pr-3 text-xs"
            />
          </div>
          <Button label="Audit CA" variant="primary" size="sm" type="submit" />
        </form>

        <div className="flex items-center gap-2 text-xs">
          <label htmlFor="min-liq-filter" className="text-[var(--fos-ink-muted)]">
            Min Liq USD:
          </label>
          <select
            id="min-liq-filter"
            value={minLiqUsd}
            onChange={(e) => setMinLiqUsd(e.target.value)}
            className="fos-num rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
          >
            <option value="0">Semua ($0+)</option>
            <option value="5000">$5K+</option>
            <option value="15000">$15K+</option>
            <option value="50000">$50K+</option>
          </select>
        </div>
      </div>

      {/* 3-Column Pulse Board (Axiom / GMGN Trenches Style) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {renderPulseColumn("New Pairs", "Baru rilis & fase awal bonding curve", filterLiq(board?.newPairs ?? []))}
        {renderPulseColumn("Final Stretch", "Bonding curve 75%–99% mendekati migrasi", filterLiq(board?.finalStretch ?? []))}
        {renderPulseColumn("Migrated / DEX", "Lulus ke PumpSwap / Raydium / DEX permanen", filterLiq(board?.migrated ?? []))}
      </div>

      {/* Paper Trading & Trade Journal + Profit Skimming */}
      <section className="fos-solid-card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold">
              <Activity className="h-4 w-4" /> Jurnal Posisi Paper Trading & Profit Skimming ({cryptoPaperTrades.length})
            </h2>
            <p className="text-xs text-[var(--fos-ink-muted)]">
              Uji strategi & win-rate 9Router AI sebelum memakai modal nyata; amankan 50% profit terealisasi langsung ke kantong tabungan.
            </p>
          </div>
          {pockets.filter((p) => !p.is_archived && !p.is_degen_bucket).length > 0 && (
            <select
              value={skimPocketId}
              onChange={(e) => setSkimPocketId(e.target.value)}
              aria-label="Kantong tujuan profit skimming"
              className="rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1 text-xs"
            >
              {pockets
                .filter((p) => !p.is_archived && !p.is_degen_bucket)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    Skim Profit → {p.name}
                  </option>
                ))}
            </select>
          )}
        </div>

        {cryptoPaperTrades.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[var(--fos-border-strong)] p-5 text-center text-xs text-[var(--fos-ink-muted)]">
            Belum ada posisi tercatat. Klik salah satu token pada 3 kolom Pulse di atas untuk membuka Drawer audit & mulai Paper Trading.
          </p>
        ) : (
          <div className="fos-table-wrap" tabIndex={0} role="region" aria-label="Jurnal posisi trading koin micin">
            <table className="fos-table">
              <thead>
                <tr>
                  <th>Token</th>
                  <th>Mode & Status</th>
                  <th className="text-right">Entry USD</th>
                  <th className="text-right">Ukuran</th>
                  <th className="text-right">Skor Aman / AI</th>
                  <th className="text-right">Realized PnL</th>
                  <th className="text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {cryptoPaperTrades.map((tr) => (
                  <tr key={tr.id}>
                    <td>
                      <button
                        type="button"
                        onClick={() => openTokenInspector(tr.chain, tr.token_address)}
                        className="font-semibold hover:underline"
                      >
                        {tr.symbol}
                      </button>
                      <p className="fos-mono text-[10px] text-[var(--fos-ink-muted)]">
                        TP1 +{tr.tp1_pct}% / SL {tr.sl_pct}%
                      </p>
                    </td>
                    <td>
                      <Badge label={tr.mode === "paper" ? "Paper" : "Real"} variant="info" />{" "}
                      <Badge
                        label={tr.status}
                        variant={
                          tr.status === "open"
                            ? "warning"
                            : tr.realized_pnl_idr >= 0
                              ? "success"
                              : "error"
                        }
                      />
                    </td>
                    <td className="fos-num text-right">{fmtUsd(tr.entry_price_usd)}</td>
                    <td className="fos-num text-right">
                      {tr.size_sol} SOL ({fmtIdr(tr.size_idr, { compact: true })})
                    </td>
                    <td className="fos-num text-right">
                      {tr.safety_score_at_entry ?? "—"} / {tr.ai_score_at_entry ?? "—"}
                    </td>
                    <td
                      className={`fos-num text-right font-semibold ${
                        tr.realized_pnl_idr > 0
                          ? "text-[var(--fos-positive)]"
                          : tr.realized_pnl_idr < 0
                            ? "text-[var(--fos-negative)]"
                            : ""
                      }`}
                    >
                      {tr.status === "open" ? "Terbuka" : fmtIdr(tr.realized_pnl_idr, { signed: true })}
                    </td>
                    <td className="text-right">
                      {tr.status === "open" ? (
                        closingId === tr.id ? (
                          <div className="inline-flex items-center gap-1">
                            <input
                              type="number"
                              step="any"
                              value={closeExitUsd}
                              onChange={(e) => setCloseExitUsd(e.target.value)}
                              placeholder="Exit USD"
                              className="fos-num w-24 rounded border border-[var(--fos-border-strong)] px-1.5 py-1 text-xs"
                            />
                            <Button
                              label="Tutup"
                              size="sm"
                              variant="primary"
                              onClick={() => handleCloseTrade(tr.id, tr.entry_price_usd, tr.size_idr)}
                            />
                          </div>
                        ) : (
                          <Button
                            label="Tutup Posisi"
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setClosingId(tr.id);
                              setCloseExitUsd(String(tr.entry_price_usd));
                            }}
                          />
                        )
                      ) : tr.realized_pnl_idr > 0 && tr.skimmed_amount_idr === 0 ? (
                        <Button
                          label="Amankan 50% Profit"
                          size="sm"
                          variant="primary"
                          onClick={() => handleSkimProfit(tr.id, tr.realized_pnl_idr)}
                        />
                      ) : tr.skimmed_amount_idr > 0 ? (
                        <Badge label={`Skimmed ${fmtIdr(tr.skimmed_amount_idr, { compact: true })}`} variant="success" />
                      ) : (
                        <span className="text-xs text-[var(--fos-ink-muted)]">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Astryx Slide-Over Inspector Drawer (OHLCV Chart + Anti-Rug + 9Router AI + Paper/Jupiter Swap) */}
      <Drawer
        isOpen={drawerOpen}
        onOpenChange={setDrawerOpen}
        label="Inspektor Token On-Chain & Anti-Rug"
        width={560}
      >
        <Layout>
          <DrawerHeader
            title={report ? `${report.token.symbol} — ${report.token.name}` : "Memindai Token On-Chain..."}
            subtitle={report ? `${report.token.chain.toUpperCase()} • ${report.token.dexId}` : "RugCheck + GoPlus + DexScreener"}
            onOpenChange={setDrawerOpen}
          />
          <LayoutContent>
            {inspecting ? (
              <div className="flex flex-col items-center justify-center gap-2 py-16 text-xs text-[var(--fos-ink-muted)]">
                <Loader2 className="h-6 w-6 animate-spin" />
                <p>Menarik data DexScreener, RugCheck, GoPlus, dan OHLCV GeckoTerminal...</p>
              </div>
            ) : !report ? (
              <p className="py-10 text-center text-xs text-[var(--fos-ink-muted)]">
                Data on-chain tidak ditemukan. Pastikan alamat kontrak sesuai jaringan.
              </p>
            ) : (
              <div className="space-y-4 pb-8 text-xs">
                {/* Hard-Block Anti-Rug Alert */}
                {report.antiRug.hardBlocked && (
                  <Banner
                    status="error"
                    title="DIBLOKIR OLEH ANTI-RUG SHIELD (Risiko Tinggi)"
                    description={report.antiRug.blockReasons.join(" • ")}
                  />
                )}

                {/* Price + Safety Score Row */}
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="fos-solid-card p-3">
                    <p className="text-[11px] text-[var(--fos-ink-muted)]">Harga & MCap</p>
                    <p className="fos-num text-sm font-bold">{fmtUsd(report.token.priceUsd)}</p>
                    <p className="fos-num text-[11px] text-[var(--fos-ink-muted)]">MC {fmtUsd(report.token.marketCapUsd)}</p>
                  </div>
                  <div className="fos-solid-card p-3">
                    <p className="text-[11px] text-[var(--fos-ink-muted)]">Likuiditas & Vol 1h</p>
                    <p className="fos-num text-sm font-bold">{fmtUsd(report.token.liquidityUsd)}</p>
                    <p className="fos-num text-[11px] text-[var(--fos-ink-muted)]">Vol {fmtUsd(report.token.volume1hUsd)}</p>
                  </div>
                  <div className="fos-solid-card p-3">
                    <p className="text-[11px] text-[var(--fos-ink-muted)]">Skor Anti-Rug</p>
                    <p className="fos-num text-sm font-bold">{report.antiRug.safetyScore}/100</p>
                    <Badge
                      label={report.antiRug.riskTier}
                      variant={
                        report.antiRug.riskTier === "SAFE_ISH"
                          ? "success"
                          : report.antiRug.riskTier === "BLOCKED"
                            ? "error"
                            : "warning"
                      }
                    />
                  </div>
                </div>

                {/* OHLCV Live Chart */}
                {report.candles.length > 0 && (
                  <div className="fos-solid-card p-3">
                    <p className="mb-2 text-[11px] font-semibold text-[var(--fos-ink-muted)]">
                      Grafik Harga 5 Menit (GeckoTerminal OHLCV)
                    </p>
                    <div className="h-36 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={report.candles}>
                          <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                          <YAxis hide domain={["auto", "auto"]} />
                          <Tooltip formatter={(v: number) => fmtUsd(v)} />
                          <Area type="monotone" dataKey="close" stroke="#111418" fill="#111418" fillOpacity={0.12} strokeWidth={2} />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {/* Forensics Matrix (Axiom / GMGN Indicators) */}
                <div className="fos-solid-card space-y-2 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Forensik On-Chain (RugCheck + GoPlus)</span>
                    <a
                      href={safeExternalHref(report.token.dexUrl) ?? "#"}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-[var(--fos-info)] hover:underline"
                    >
                      DexScreener <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div>Mint Auth: <strong>{report.telemetry.mintAuthorityActive ? "AKTIF (Bahaya)" : "Revoked"}</strong></div>
                    <div>Freeze Auth: <strong>{report.telemetry.freezeAuthorityActive ? "AKTIF (Blokir)" : "Revoked"}</strong></div>
                    <div>Top-10 Holders: <strong className="fos-num">{report.telemetry.top10HolderPct}%</strong></div>
                    <div>Dev Holding: <strong className="fos-num">{report.telemetry.devHoldingPct}%</strong></div>
                    <div>Bundlers / Insiders: <strong className="fos-num">{report.telemetry.bundlerPct}% / {report.telemetry.insiderPct}%</strong></div>
                    <div>LP Locked/Burn: <strong className="fos-num">{report.telemetry.lpBurnedOrLockedPct}%</strong></div>
                    <div>Tax Buy/Sell: <strong className="fos-num">{report.telemetry.buyTaxPct}% / {report.telemetry.sellTaxPct}%</strong></div>
                    <div>Honeypot: <strong>{report.telemetry.isHoneypot ? "YA (BLOCKED)" : "Tidak terdeteksi"}</strong></div>
                  </div>
                  {report.antiRug.warnings.length > 0 && (
                    <ul className="space-y-1 border-t border-[var(--fos-border)] pt-2 text-[11px] text-[var(--fos-warning)]">
                      {report.antiRug.warnings.map((w) => (
                        <li key={w} className="flex items-start gap-1">
                          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {w}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* 9Router AI Memecoin Analyst */}
                <div className="fos-solid-card space-y-2.5 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <Bot className="h-4 w-4" /> 9Router AI Memecoin Analyst (Spotlighting)
                    </span>
                    <Button
                      label={aiVerdict ? "Analisa Ulang" : "Analisa AI"}
                      variant="primary"
                      size="sm"
                      isLoading={aiLoading}
                      onClick={handleRun9RouterAnalyst}
                    />
                  </div>

                  {aiVerdict && (
                    <div className="space-y-2 rounded-lg bg-[var(--fos-surface-muted)] p-3">
                      <div className="flex items-center justify-between">
                        <Badge
                          label={aiVerdict.verdict}
                          variant={
                            aiVerdict.verdict === "HINDARI_BLOCKED"
                              ? "error"
                              : aiVerdict.verdict === "LAYAK_RISET_ENTRY"
                                ? "success"
                                : "warning"
                          }
                        />
                        <span className="fos-num font-bold">Skor AI: {aiVerdict.aiScore}/100</span>
                      </div>
                      <p>{aiVerdict.narrativeSummary}</p>
                      <p className="text-[11px] text-[var(--fos-ink-muted)]">
                        <strong>Rencana:</strong> {aiVerdict.entryPlan} (TP1 +{aiVerdict.suggestedTp1Pct}% • SL {aiVerdict.suggestedSlPct}%)
                      </p>
                      <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                        <div>
                          <p className="font-semibold text-[var(--fos-positive)]">Green Flags</p>
                          {aiVerdict.greenFlags.map((g) => (
                            <p key={g} className="flex items-start gap-1 text-[11px]">
                              <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-[var(--fos-positive)]" /> {g}
                            </p>
                          ))}
                        </div>
                        <div>
                          <p className="font-semibold text-[var(--fos-negative)]">Red Flags</p>
                          {aiVerdict.redFlags.map((r) => (
                            <p key={r} className="flex items-start gap-1 text-[11px]">
                              <ShieldAlert className="mt-0.5 h-3 w-3 shrink-0 text-[var(--fos-negative)]" /> {r}
                            </p>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Dual Execution Panel: Paper Trading & Non-Custodial Jupiter Swap */}
                <div className="fos-solid-card space-y-3 p-3.5">
                  <SegmentedControl
                    label="Mode eksekusi trading"
                    size="sm"
                    layout="fill"
                    value={execTab}
                    onChange={(v) => setExecTab(v as "paper" | "swap")}
                  >
                    <SegmentedControlItem value="paper" label="Paper Trading (Simulasi)" />
                    <SegmentedControlItem value="swap" label="Jupiter Swap (Non-Custodial)" />
                  </SegmentedControl>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--fos-ink-muted)]">Ukuran (SOL)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={tradeSizeSol}
                        onChange={(e) => setTradeSizeSol(e.target.value)}
                        className="fos-num w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--fos-ink-muted)]">TP1 Moonbag (%)</label>
                      <input
                        type="number"
                        value={tp1Pct}
                        onChange={(e) => setTp1Pct(e.target.value)}
                        className="fos-num w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[var(--fos-ink-muted)]">
                        {execTab === "paper" ? "Stop-Loss (%)" : "Slippage (bps)"}
                      </label>
                      {execTab === "paper" ? (
                        <input
                          type="number"
                          value={slPct}
                          onChange={(e) => setSlPct(e.target.value)}
                          className="fos-num w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
                        />
                      ) : (
                        <input
                          type="number"
                          min={10}
                          max={1500}
                          value={slippageBps}
                          onChange={(e) => setSlippageBps(e.target.value)}
                          className="fos-num w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-1.5 text-xs"
                        />
                      )}
                    </div>
                  </div>

                  {execTab === "paper" ? (
                    <Button
                      label={`Buka Paper Trade (${tradeSizeSol} SOL)`}
                      variant="primary"
                      isLoading={submittingTrade}
                      onClick={handleOpenPaperTrade}
                    />
                  ) : (
                    <div className="space-y-2">
                      <Button
                        label="Ambil Quote Jupiter & Siapkan Sign Dompet"
                        variant="primary"
                        icon={<Wallet className="h-3.5 w-3.5" />}
                        isLoading={submittingTrade}
                        isDisabled={report.antiRug.hardBlocked || degenRisk.realSwapLocked}
                        onClick={handleJupiterQuoteAndSign}
                      />

                      {jupQuote && (
                        <div className="space-y-1 rounded-lg bg-[var(--fos-surface-muted)] p-2.5 text-[11px]">
                          <p>
                            Rute DEX: <strong>{jupQuote.routeLabels.join(" → ") || "Jupiter"}</strong>
                          </p>
                          <p>
                            Price Impact: <strong className="fos-num">{(jupQuote.priceImpactPct * 100).toFixed(2)}%</strong>
                          </p>
                          <a
                            href={`https://jup.ag/swap/SOL-${encodeURIComponent(report.token.tokenAddress)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-[var(--fos-info)] underline"
                          >
                            Lanjut Tanda Tangan di Jupiter App (Non-Custodial) <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </LayoutContent>
        </Layout>
      </Drawer>
    </div>
  );
}
