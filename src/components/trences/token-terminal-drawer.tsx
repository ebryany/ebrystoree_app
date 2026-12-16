import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  Ban,
  Bot,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";

import {
  analyzeOwnerMemecoinWithAi,
  executeOwnerCryptoTradeAction,
  getOwnerJupiterSwapTicket,
  inspectOwnerMemecoinToken,
} from "@/lib/owner-finance.functions";
import { upsertTrencesWalletTracker } from "@/lib/trences.functions";
import type { MemecoinAiVerdict } from "@/lib/owner-finance-ai.server";
import type { SupportedWeb3Chain, TokenInspectionReport } from "@/lib/owner-finance-web3.server";
import {
  SNIPER_100_MODULES,
  evaluateTokenAgainst100SniperRules,
} from "@/lib/trences-sniper-100";
import { safeExternalHref } from "@/lib/utils";
import { fmtCompactUsd, fmtPriceUsd, useTrences } from "./trences-context";

const SOL_IDR_EST = 2_750_000;

export function TokenTerminalDrawer() {
  const {
    data,
    inspectTarget,
    closeTokenInspector,
    quickBuySol,
    setQuickBuySol,
    refresh,
  } = useTrences();

  const inspectFn = useServerFn(inspectOwnerMemecoinToken);
  const aiFn = useServerFn(analyzeOwnerMemecoinWithAi);
  const jupFn = useServerFn(getOwnerJupiterSwapTicket);
  const tradeFn = useServerFn(executeOwnerCryptoTradeAction);
  const trackerFn = useServerFn(upsertTrencesWalletTracker);

  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<TokenInspectionReport | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiVerdict, setAiVerdict] = useState<MemecoinAiVerdict | null>(null);
  const [aiModel, setAiModel] = useState<string>("");
  const [activeTab, setActiveTab] = useState<"chart" | "rules100" | "swap">("chart");
  const [userPubKey, setUserPubKey] = useState("");
  const [jupBusy, setJupBusy] = useState(false);
  const [jupQuote, setJupQuote] = useState<{
    outAmount: string;
    priceImpactPct: number;
    routeLabels: string[];
    hasUnsignedTx: boolean;
  } | null>(null);
  const [paperBusy, setPaperBusy] = useState(false);
  const [blacklistBusy, setBlacklistBusy] = useState(false);

  useEffect(() => {
    if (!inspectTarget) {
      setReport(null);
      setAiVerdict(null);
      setJupQuote(null);
      return;
    }
    let alive = true;
    setLoading(true);
    setAiVerdict(null);
    setJupQuote(null);
    setActiveTab("chart");

    void inspectFn({
      data: {
        chain: inspectTarget.chain,
        tokenAddress: inspectTarget.tokenAddress,
      },
    })
      .then((res) => {
        if (!alive) return;
        if (res.ok) {
          setReport(res.report);
        } else {
          toast.error(res.error);
          setReport(null);
        }
      })
      .catch(() => {
        if (alive) toast.error("Gagal memindai token on-chain.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [inspectTarget, inspectFn]);

  const eval100 = useMemo(() => {
    if (!report) return null;
    const knownRuggers = data.trackers
      .filter((w) => w.category === "known_rugger")
      .map((w) => w.wallet_address);
    const openTokens = data.trades
      .filter((t) => t.status === "open")
      .map((t) => t.token_address);
    return evaluateTokenAgainst100SniperRules({
      token: report.token,
      telemetry: report.telemetry,
      antiRug: report.antiRug,
      profile: {
        ...data.activeProfile,
        buy_amount_sol: quickBuySol,
      },
      knownRuggerAddresses: knownRuggers,
      openTokenAddresses: openTokens,
      realSwapLocked: data.degenRisk.realSwapLocked,
      riskLockReason: data.degenRisk.lockReason,
      aiConvictionScore: aiVerdict?.aiScore ?? null,
    });
  }, [report, data.trackers, data.trades, data.activeProfile, data.degenRisk, quickBuySol, aiVerdict]);

  if (!inspectTarget) return null;

  const handleRunAi = async () => {
    if (!report) return;
    setAiLoading(true);
    try {
      const res = await aiFn({
        data: { chain: report.token.chain, tokenAddress: report.token.tokenAddress },
      });
      if (res.ok) {
        setAiVerdict(res.analysis);
        setAiModel(res.modelUsed ?? "9Router");
      } else {
        toast.error(res.error);
      }
    } finally {
      setAiLoading(false);
    }
  };

  const handlePaperBuy = async () => {
    if (!report || !eval100) return;
    setPaperBusy(true);
    try {
      const sizeIdr = Math.max(25_000, Math.round(quickBuySol * SOL_IDR_EST));
      const res = await tradeFn({
        data: {
          action: "open",
          mode: "paper",
          chain: report.token.chain,
          tokenAddress: report.token.tokenAddress,
          symbol: report.token.symbol,
          entryPriceUsd: Math.max(report.token.priceUsd, 1e-12),
          sizeSol: quickBuySol,
          sizeIdr,
          tp1Pct: data.activeProfile.tp1_pct,
          tp2Pct: data.activeProfile.tp2_pct,
          slPct: -Math.abs(data.activeProfile.sl_pct),
          trailingSlPct: data.activeProfile.trailing_sl_pct,
          safetyScoreAtEntry: eval100.safetyScore,
          aiScoreAtEntry: aiVerdict?.aiScore ?? eval100.sniperScore,
          note: "Dibuka dari Trenches Token Drawer",
        },
      });
      if (res.ok) {
        toast.success(`Paper Buy ${quickBuySol} SOL untuk $${report.token.symbol} dibuka.`);
        await refresh();
      } else {
        toast.error(res.error);
      }
    } finally {
      setPaperBusy(false);
    }
  };

  const handleJupiterQuote = async () => {
    if (!report) return;
    setJupBusy(true);
    try {
      const res = await jupFn({
        data: {
          side: "buy",
          tokenMint: report.token.tokenAddress,
          amountSol: Math.min(25, quickBuySol),
          slippageBps: Math.min(1500, Math.max(10, data.activeProfile.max_slippage_bps)),
          ...(userPubKey.trim().length >= 32 ? { userPublicKey: userPubKey.trim() } : {}),
        },
      });
      if (res.ok) {
        setJupQuote({
          outAmount: res.outAmount,
          priceImpactPct: res.priceImpactPct,
          routeLabels: res.routeLabels,
          hasUnsignedTx: Boolean(res.swapTransactionBase64),
        });
        toast.success("Quote Jupiter non-custodial siap (0 private key).");
      } else {
        toast.error(res.error);
      }
    } finally {
      setJupBusy(false);
    }
  };

  const handleBlacklistRugger = async () => {
    if (!report) return;
    setBlacklistBusy(true);
    try {
      const res = await trackerFn({
        data: {
          chain: report.token.chain,
          wallet_address: report.token.tokenAddress,
          label: `RUG:${report.token.symbol}`.slice(0, 60),
          category: "known_rugger",
          win_rate_est_pct: 0,
          alert_enabled: true,
          copy_paper_auto: false,
          notes: "Ditambahkan via 1-klik Anti-Rug Blacklist (SN077).",
        },
      });
      if (res.ok) {
        toast.success(`$${report.token.symbol} dimasukkan ke Known-Rugger Denylist (SN031).`);
        await refresh();
      } else {
        toast.error(res.error);
      }
    } finally {
      setBlacklistBusy(false);
    }
  };

  const copyCa = () => {
    void navigator.clipboard?.writeText(inspectTarget.tokenAddress);
    toast.success("Contract Address disalin.");
  };

  const safeDexUrl = report?.token.dexUrl ? safeExternalHref(report.token.dexUrl) : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Inspeksi Token Trenches"
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeTokenInspector();
      }}
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-[var(--trn-border-strong)] bg-[var(--trn-panel)] text-[var(--trn-ink)] shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--trn-border)] px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="trn-mono text-base font-bold">
                {report ? `$${report.token.symbol}` : "Memindai Token..."}
              </span>
              {report && (
                <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--trn-ink-muted)]">
                  {report.token.dexId} • {report.token.chain}
                </span>
              )}
              {eval100 && (
                <span
                  className={`trn-mono rounded px-2 py-0.5 text-[11px] font-bold ${
                    eval100.decision === "BLOCKED_ANTI_RUG"
                      ? "trn-pill-red"
                      : eval100.sniperScore >= 75
                        ? "trn-pill-green"
                        : "trn-pill-amber"
                  }`}
                >
                  SNIPER {eval100.sniperScore}/100
                </span>
              )}
            </div>
            <div className="mt-1 flex items-center gap-2 text-xs text-[var(--trn-ink-dim)]">
              <span className="trn-mono truncate max-w-[260px]">{inspectTarget.tokenAddress}</span>
              <button
                type="button"
                onClick={copyCa}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] hover:bg-white/10 hover:text-white"
              >
                <Copy className="h-3 w-3" /> Salin CA
              </button>
              {safeDexUrl && (
                <a
                  href={safeDexUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[var(--trn-cyan)] hover:underline"
                >
                  DexScreener <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={closeTokenInspector}
            aria-label="Tutup panel inspeksi"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-[var(--trn-border)] text-[var(--trn-ink-muted)] hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Drawer Tabs */}
        <div className="flex items-center justify-between border-b border-[var(--trn-border)] px-4 py-2">
          <div className="flex items-center gap-1.5">
            {(
              [
                ["chart", "Chart & Anti-Rug"],
                ["rules100", `100-Rule Matrix (${eval100 ? `${eval100.rulesPassedCount}/${eval100.rulesEvaluatedCount}` : "100"})`],
                ["swap", "Eksekusi & 9Router AI"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setActiveTab(k)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeTab === k
                    ? "bg-white/12 text-white"
                    : "text-[var(--trn-ink-muted)] hover:bg-white/5 hover:text-white"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {report && (
            <button
              type="button"
              disabled={blacklistBusy}
              onClick={() => void handleBlacklistRugger()}
              title="Blokir permanen di Known-Rugger Denylist (SN077)"
              className="inline-flex items-center gap-1 rounded-md border border-red-500/35 bg-red-500/10 px-2.5 py-1 text-[11px] font-semibold text-red-400 hover:bg-red-500/20"
            >
              <Ban className="h-3 w-3" />
              {blacklistBusy ? "..." : "Blacklist Rug"}
            </button>
          )}
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-4">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-20 text-sm text-[var(--trn-ink-muted)]">
              <Loader2 className="h-6 w-6 animate-spin text-[var(--trn-cyan)]" />
              <span>Memindai DexScreener + RugCheck + GoPlus + GeckoTerminal OHLCV...</span>
            </div>
          ) : !report || !eval100 ? (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
              Data on-chain tidak ditemukan untuk kontrak ini.
            </div>
          ) : (
            <>
              {/* Deterministic Pre-Trade Anti-Rug Risk Banner (SN080) */}
              <div
                className={`rounded-lg border p-3 text-xs ${
                  eval100.decision === "BLOCKED_ANTI_RUG"
                    ? "border-red-500/40 bg-red-500/12 text-red-200"
                    : eval100.decision === "SNIPED_PAPER" || eval100.decision === "QUEUED_NON_CUSTODIAL"
                      ? "border-emerald-500/40 bg-emerald-500/12 text-emerald-200"
                      : "border-amber-500/40 bg-amber-500/12 text-amber-200"
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    {eval100.decision === "BLOCKED_ANTI_RUG" ? (
                      <ShieldAlert className="h-4 w-4 text-red-400" />
                    ) : eval100.decision === "SNIPED_PAPER" || eval100.decision === "QUEUED_NON_CUSTODIAL" ? (
                      <ShieldCheck className="h-4 w-4 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-amber-400" />
                    )}
                    Verdict 100-Rule Anti-Rug: {eval100.decision}
                  </span>
                  <span className="trn-mono">
                    Safety {eval100.safetyScore}/100 • Pass {eval100.rulesPassedCount}/{eval100.rulesEvaluatedCount}
                  </span>
                </div>
                <p className="mt-1 opacity-90">{eval100.summary}</p>
              </div>

              {activeTab === "chart" && (
                <>
                  {/* Key Price / MCap / Liq / Vol Strip */}
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="trn-card p-2.5">
                      <div className="text-[10px] uppercase tracking-wider text-[var(--trn-ink-dim)]">Price</div>
                      <div className="trn-mono mt-0.5 text-sm font-bold">{fmtPriceUsd(report.token.priceUsd)}</div>
                      <div
                        className={`trn-mono text-[11px] ${
                          report.token.priceChange5mPct >= 0 ? "text-emerald-400" : "text-red-400"
                        }`}
                      >
                        5m {report.token.priceChange5mPct >= 0 ? "+" : ""}
                        {report.token.priceChange5mPct.toFixed(1)}%
                      </div>
                    </div>
                    <div className="trn-card p-2.5">
                      <div className="text-[10px] uppercase tracking-wider text-[var(--trn-ink-dim)]">Market Cap</div>
                      <div className="trn-mono mt-0.5 text-sm font-bold">{fmtCompactUsd(report.token.marketCapUsd)}</div>
                      <div className="trn-mono text-[11px] text-[var(--trn-ink-dim)]">
                        FDV {fmtCompactUsd(report.token.fdvUsd)}
                      </div>
                    </div>
                    <div className="trn-card p-2.5">
                      <div className="text-[10px] uppercase tracking-wider text-[var(--trn-ink-dim)]">Liquidity</div>
                      <div className="trn-mono mt-0.5 text-sm font-bold">{fmtCompactUsd(report.token.liquidityUsd)}</div>
                      <div className="trn-mono text-[11px] text-emerald-400">
                        LP Lock {report.telemetry.lpBurnedOrLockedPct.toFixed(0)}%
                      </div>
                    </div>
                    <div className="trn-card p-2.5">
                      <div className="text-[10px] uppercase tracking-wider text-[var(--trn-ink-dim)]">Vol 1h / 5m</div>
                      <div className="trn-mono mt-0.5 text-sm font-bold">{fmtCompactUsd(report.token.volume1hUsd)}</div>
                      <div className="trn-mono text-[11px] text-[var(--trn-ink-muted)]">
                        5m {fmtCompactUsd(report.token.volume5mUsd)}
                      </div>
                    </div>
                  </div>

                  {/* SVG Mini OHLCV Candlestick / Sparkline Chart */}
                  <div className="trn-card p-3">
                    <div className="mb-2 flex items-center justify-between text-xs">
                      <span className="font-semibold text-[var(--trn-ink-muted)]">
                        OHLCV Price Action (GeckoTerminal)
                      </span>
                      <span className="trn-mono text-[11px] text-[var(--trn-ink-dim)]">
                        {report.candles.length} candles • B/S 5m:{" "}
                        <span className="text-emerald-400">{report.token.buys5m}B</span> /{" "}
                        <span className="text-red-400">{report.token.sells5m}S</span>
                      </span>
                    </div>
                    <MiniOhlcvSvg candles={report.candles} />
                  </div>

                  {/* Axiom-Style Forensics Grid */}
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">
                    {[
                      {
                        label: "Mint Auth",
                        val: report.telemetry.mintAuthorityActive ? "ACTIVE" : "REVOKED",
                        bad: report.telemetry.mintAuthorityActive,
                      },
                      {
                        label: "Freeze Auth",
                        val: report.telemetry.freezeAuthorityActive ? "ACTIVE" : "REVOKED",
                        bad: report.telemetry.freezeAuthorityActive,
                      },
                      {
                        label: "Top-10 Hold",
                        val: `${report.telemetry.top10HolderPct.toFixed(1)}%`,
                        bad: report.telemetry.top10HolderPct > 32,
                      },
                      {
                        label: "Dev Hold",
                        val: report.telemetry.devHoldingPct === 0 ? "DS (0%)" : `${report.telemetry.devHoldingPct.toFixed(1)}%`,
                        bad: report.telemetry.devHoldingPct > 6,
                      },
                      {
                        label: "Bundlers",
                        val: `${report.telemetry.bundlerPct.toFixed(1)}%`,
                        bad: report.telemetry.bundlerPct > 18,
                      },
                      {
                        label: "Insiders",
                        val: `${report.telemetry.insiderPct.toFixed(1)}%`,
                        bad: report.telemetry.insiderPct > 12,
                      },
                      {
                        label: "Buy / Sell Tax",
                        val: `${report.telemetry.buyTaxPct}% / ${report.telemetry.sellTaxPct}%`,
                        bad: report.telemetry.buyTaxPct > 5 || report.telemetry.sellTaxPct > 5,
                      },
                      {
                        label: "Honeypot",
                        val: report.telemetry.isHoneypot ? "YES (TRAP)" : "CLEAN",
                        bad: report.telemetry.isHoneypot,
                      },
                    ].map((cell) => (
                      <div key={cell.label} className="trn-card p-2">
                        <div className="text-[10px] text-[var(--trn-ink-dim)]">{cell.label}</div>
                        <div
                          className={`trn-mono mt-0.5 font-bold ${
                            cell.bad ? "text-red-400" : "text-emerald-400"
                          }`}
                        >
                          {cell.val}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* TP / SL Automated Exit Plan (SN061–SN065) */}
                  <div className="trn-card p-3">
                    <div className="text-xs font-semibold text-[var(--trn-ink-muted)]">
                      Rencana Keluar Otomatis (TP1 Moonbag / TP2 / TP3 / Hard SL / Trailing)
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5 text-xs">
                      <div className="rounded bg-white/5 p-2">
                        <div className="text-[10px] text-[var(--trn-ink-dim)]">TP1 (+{data.activeProfile.tp1_pct}%)</div>
                        <div className="trn-mono font-semibold text-emerald-400">
                          {fmtPriceUsd(eval100.tpSlPlan.tp1PriceUsd)}
                        </div>
                      </div>
                      <div className="rounded bg-white/5 p-2">
                        <div className="text-[10px] text-[var(--trn-ink-dim)]">TP2 (+{data.activeProfile.tp2_pct}%)</div>
                        <div className="trn-mono font-semibold text-emerald-400">
                          {fmtPriceUsd(eval100.tpSlPlan.tp2PriceUsd)}
                        </div>
                      </div>
                      <div className="rounded bg-white/5 p-2">
                        <div className="text-[10px] text-[var(--trn-ink-dim)]">TP3 (+{data.activeProfile.tp3_pct}%)</div>
                        <div className="trn-mono font-semibold text-emerald-400">
                          {fmtPriceUsd(eval100.tpSlPlan.tp3PriceUsd)}
                        </div>
                      </div>
                      <div className="rounded bg-white/5 p-2">
                        <div className="text-[10px] text-[var(--trn-ink-dim)]">Hard SL (-{data.activeProfile.sl_pct}%)</div>
                        <div className="trn-mono font-semibold text-red-400">
                          {fmtPriceUsd(eval100.tpSlPlan.slPriceUsd)}
                        </div>
                      </div>
                      <div className="rounded bg-white/5 p-2">
                        <div className="text-[10px] text-[var(--trn-ink-dim)]">Trailing SL</div>
                        <div className="trn-mono font-semibold text-amber-400">
                          -{eval100.tpSlPlan.trailingSlPct}% peak
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {activeTab === "rules100" && (
                <div className="space-y-3">
                  {SNIPER_100_MODULES.map((mod) => {
                    const items = eval100.ruleResults.filter((r) => r.moduleId === mod.id);
                    const fails = items.filter((r) => r.status === "fail").length;
                    const passes = items.filter((r) => r.status === "pass" || r.status === "armed").length;
                    return (
                      <div key={mod.id} className="trn-card p-3">
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <div>
                            <span className="trn-mono text-[10px] font-bold text-[var(--trn-cyan)]">
                              {mod.code} ({mod.range})
                            </span>
                            <h3 className="text-xs font-semibold text-white">{mod.title}</h3>
                          </div>
                          <span
                            className={`trn-mono rounded px-2 py-0.5 text-[11px] font-bold ${
                              fails > 0 ? "trn-pill-red" : "trn-pill-green"
                            }`}
                          >
                            {passes}/10 OK{fails > 0 ? ` • ${fails} FAIL` : ""}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          {items.map((r) => (
                            <div
                              key={r.id}
                              className="flex items-start justify-between gap-2 rounded border border-white/5 bg-black/25 px-2 py-1.5 text-[11px]"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 font-medium text-white">
                                  <span className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">{r.id}</span>
                                  <span className="truncate">{r.name}</span>
                                </div>
                                <div className="mt-0.5 text-[10px] text-[var(--trn-ink-muted)]">{r.detail}</div>
                              </div>
                              <span
                                className={`trn-mono shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                  r.status === "pass"
                                    ? "trn-pill-green"
                                    : r.status === "fail"
                                      ? "trn-pill-red"
                                      : r.status === "warn"
                                        ? "trn-pill-amber"
                                        : r.status === "armed"
                                          ? "trn-pill-cyan"
                                          : "bg-white/5 text-slate-400"
                                }`}
                              >
                                {r.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {activeTab === "swap" && (
                <div className="space-y-4">
                  {/* 9Router AI Memecoin Analyst (SN084–SN085) */}
                  <div className="trn-card p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <Bot className="h-4 w-4 text-[var(--trn-cyan)]" />
                        9Router AI Sniper Analyst (Non-Override Anti-Rug Lock)
                      </div>
                      <button
                        type="button"
                        disabled={aiLoading}
                        onClick={() => void handleRunAi()}
                        className="trn-quick-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold"
                      >
                        {aiLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bot className="h-3.5 w-3.5" />}
                        {aiLoading ? "Menganalisis..." : "Analisis 9Router AI"}
                      </button>
                    </div>
                    {aiVerdict ? (
                      <div className="rounded-lg border border-white/10 bg-black/30 p-3 text-xs space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="trn-mono font-bold text-[var(--trn-cyan)]">
                            {aiVerdict.verdict} • AI Score {aiVerdict.aiScore}/100
                          </span>
                          <span className="text-[10px] text-[var(--trn-ink-dim)]">Model: {aiModel}</span>
                        </div>
                        <p className="text-[var(--trn-ink-muted)]">{aiVerdict.narrativeSummary}</p>
                        {aiVerdict.redFlags.length > 0 && (
                          <ul className="list-disc pl-4 text-red-300 space-y-0.5">
                            {aiVerdict.redFlags.map((f, idx) => (
                              <li key={idx}>{f}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--trn-ink-dim)]">
                        Klik Analisis 9Router AI untuk mendapatkan tesis risiko, red flags, dan skor keyakinan (tidak
                        dapat mem-bypass Hard-Block Anti-Rug SN085).
                      </p>
                    )}
                  </div>

                  {/* Quick-Buy SOL & Execution Box */}
                  <div className="trn-card p-3 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold">Ukuran Posisi (SOL)</span>
                      <div className="flex items-center gap-1">
                        {[0.05, 0.1, 0.25, 0.5, 1].map((amt) => (
                          <button
                            key={amt}
                            type="button"
                            onClick={() => setQuickBuySol(amt)}
                            className={`trn-mono rounded px-2 py-1 text-xs font-semibold ${
                              quickBuySol === amt
                                ? "bg-[var(--trn-blue)] text-white"
                                : "bg-white/5 text-[var(--trn-ink-muted)] hover:bg-white/10"
                            }`}
                          >
                            {amt}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        disabled={paperBusy || report.antiRug.hardBlocked}
                        onClick={() => void handlePaperBuy()}
                        className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {paperBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                        {report.antiRug.hardBlocked
                          ? "Diblokir Anti-Rug (SN001-SN032)"
                          : `Paper Quick-Buy ${quickBuySol} SOL`}
                      </button>

                      <button
                        type="button"
                        disabled={
                          jupBusy ||
                          report.token.chain !== "solana" ||
                          report.antiRug.hardBlocked ||
                          data.degenRisk.realSwapLocked
                        }
                        onClick={() => void handleJupiterQuote()}
                        className="inline-flex items-center justify-center gap-2 rounded-lg border border-sky-500/40 bg-sky-500/15 px-4 py-2.5 text-xs font-bold text-sky-200 hover:bg-sky-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {jupBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wallet className="h-4 w-4" />}
                        {data.degenRisk.realSwapLocked
                          ? "Risk-Cap Terkunci (Paper Only)"
                          : "Jupiter Quote (Non-Custodial)"}
                      </button>
                    </div>

                    {report.token.chain === "solana" && (
                      <div className="space-y-1.5">
                        <label
                          htmlFor="trn-jup-pubkey"
                          className="block text-[11px] text-[var(--trn-ink-muted)]"
                        >
                          Public Key Wallet Phantom/Solflare Anda (opsional, untuk unsigned TX — 0 Private Key):
                        </label>
                        <input
                          id="trn-jup-pubkey"
                          type="text"
                          value={userPubKey}
                          onChange={(e) => setUserPubKey(e.target.value)}
                          placeholder="Tempel alamat publik Solana Anda..."
                          className="trn-mono w-full rounded-md border border-[var(--trn-border-strong)] bg-black/40 px-3 py-2 text-xs text-white placeholder:text-slate-500"
                        />
                      </div>
                    )}

                    {jupQuote && (
                      <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-3 text-xs space-y-1">
                        <div className="flex items-center gap-1.5 font-semibold text-sky-200">
                          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                          Rute Jupiter Siap: {jupQuote.routeLabels.join(" → ") || "Direct Pool"}
                        </div>
                        <div className="trn-mono text-[11px] text-slate-300">
                          Est. Output: {jupQuote.outAmount} atomic units • Impact: {jupQuote.priceImpactPct.toFixed(3)}%
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {jupQuote.hasUnsignedTx
                            ? "Unsigned TX base64 siap dikirim ke ekstensi wallet Anda (server tidak pernah menyentuh private key)."
                            : "Isi public key di atas jika ingin menyusun unsigned transaction base64 untuk Phantom/Solflare."}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function MiniOhlcvSvg({
  candles,
}: {
  candles: Array<{ ts: number; open: number; high: number; low: number; close: number }>;
}) {
  if (!candles || candles.length < 2) {
    return (
      <div className="flex h-36 items-center justify-center text-xs text-[var(--trn-ink-dim)]">
        Belum cukup data candlestick OHLCV dari GeckoTerminal untuk pasangan ini.
      </div>
    );
  }
  const slice = candles.slice(-40);
  const minPrice = Math.min(...slice.map((c) => c.low));
  const maxPrice = Math.max(...slice.map((c) => c.high));
  const span = Math.max(maxPrice - minPrice, maxPrice * 0.0001 || 1e-12);
  const w = 580;
  const h = 150;
  const stepX = w / slice.length;
  const yOf = (p: number) => h - 10 - ((p - minPrice) / span) * (h - 20);

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label="Grafik candlestick OHLCV token"
      className="h-36 w-full"
    >
      <line x1={0} y1={h * 0.25} x2={w} y2={h * 0.25} stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
      <line x1={0} y1={h * 0.5} x2={w} y2={h * 0.5} stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
      <line x1={0} y1={h * 0.75} x2={w} y2={h * 0.75} stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
      {slice.map((c, i) => {
        const up = c.close >= c.open;
        const color = up ? "#22c55e" : "#ef4444";
        const cx = i * stepX + stepX * 0.5;
        const yHigh = yOf(c.high);
        const yLow = yOf(c.low);
        const yOpen = yOf(c.open);
        const yClose = yOf(c.close);
        const bodyTop = Math.min(yOpen, yClose);
        const bodyH = Math.max(2, Math.abs(yClose - yOpen));
        const bodyW = Math.max(3, stepX * 0.58);
        return (
          <g key={`${c.ts}-${i}`}>
            <line x1={cx} y1={yHigh} x2={cx} y2={yLow} stroke={color} strokeWidth={1.2} />
            <rect
              x={cx - bodyW / 2}
              y={bodyTop}
              width={bodyW}
              height={bodyH}
              fill={color}
              rx={1}
            />
          </g>
        );
      })}
    </svg>
  );
}
