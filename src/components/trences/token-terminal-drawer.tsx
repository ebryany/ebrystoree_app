import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Copy, ExternalLink, Loader2, ShieldAlert, Wallet, X } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import {
  analyzeOwnerMemecoinWithAi,
  executeOwnerCryptoTradeAction,
} from "@/lib/owner-finance.functions";
import {
  broadcastTrencesSignedTxFn,
  buildTrencesRealSwapTxFn,
  getTrencesTokenDeepTerminalFn,
  getTrencesTxConfirmationFn,
  runTrencesSyntheticHoneypotFn,
  upsertTrencesWalletTracker,
} from "@/lib/trences.functions";
import type { MemecoinAiVerdict } from "@/lib/owner-finance-ai.server";
import type { SupportedWeb3Chain, TokenInspectionReport } from "@/lib/owner-finance-web3.server";
import type { TokenDeepForensics } from "@/lib/trences-apis.server";
import type { BuiltRealSwapResult } from "@/lib/trences-web3-exec.server";
import {
  SNIPER_100_MODULES,
  evaluateTokenAgainst100SniperRules,
} from "@/lib/trences-sniper-100";
import { safeExternalHref } from "@/lib/utils";
import { TrencesOhlcvChart } from "./ohlcv-chart";
import {
  estimateSolSizeIdr,
  fmtCompactUsd,
  fmtPct,
  fmtPriceUsd,
  maskValue,
  shortAddr,
  useTrences,
} from "./trences-context";
import { useTrencesWallet } from "./wallet-provider";

type DrawerTabId = "chart" | "holders" | "rules100" | "trade";

function explorerBaseUrl(chain: SupportedWeb3Chain): string {
  if (chain === "base") return "https://basescan.org";
  if (chain === "bsc") return "https://bscscan.com";
  if (chain === "ethereum") return "https://etherscan.io";
  return "https://solscan.io";
}

function explorerTxUrl(chain: SupportedWeb3Chain, txHash: string): string | null {
  const base = explorerBaseUrl(chain);
  return safeExternalHref(`${base}/tx/${encodeURIComponent(txHash)}`);
}

function explorerAccountUrl(chain: SupportedWeb3Chain, address: string): string | null {
  const base = explorerBaseUrl(chain);
  const seg = chain === "solana" ? "account" : "address";
  return safeExternalHref(`${base}/${seg}/${encodeURIComponent(address)}`);
}

export function TokenTerminalDrawer() {
  const {
    data,
    inspectTarget,
    closeTokenInspector,
    quickBuySol,
    setQuickBuySol,
    stealthMode,
    refresh,
  } = useTrences();
  const wallet = useTrencesWallet();

  const deepFn = useServerFn(getTrencesTokenDeepTerminalFn);
  const aiFn = useServerFn(analyzeOwnerMemecoinWithAi);
  const tradeFn = useServerFn(executeOwnerCryptoTradeAction);
  const trackerFn = useServerFn(upsertTrencesWalletTracker);
  const buildSwapFn = useServerFn(buildTrencesRealSwapTxFn);
  const broadcastFn = useServerFn(broadcastTrencesSignedTxFn);
  const confirmFn = useServerFn(getTrencesTxConfirmationFn);
  const honeypotFn = useServerFn(runTrencesSyntheticHoneypotFn);

  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<TokenInspectionReport | null>(null);
  const [forensics, setForensics] = useState<TokenDeepForensics | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiVerdict, setAiVerdict] = useState<MemecoinAiVerdict | null>(null);
  const [aiModel, setAiModel] = useState<string>("");
  const [activeTab, setActiveTab] = useState<DrawerTabId>("chart");
  const [execMode, setExecMode] = useState<"real" | "paper">("real");
  const [swapVenue, setSwapVenue] = useState<"auto" | "pump" | "jupiter">("auto");
  const [priorityFeeSol, setPriorityFeeSol] = useState<number>(0.0005);
  const [builtSwap, setBuiltSwap] = useState<Extract<BuiltRealSwapResult, { ok: true }> | null>(null);
  const [buildBusy, setBuildBusy] = useState(false);
  const [signBusy, setSignBusy] = useState(false);
  const [txTracker, setTxTracker] = useState<{
    signature: string;
    status: string;
    solscanUrl: string;
    error: string | null;
  } | null>(null);
  const [paperBusy, setPaperBusy] = useState(false);
  const [blacklistBusy, setBlacklistBusy] = useState(false);
  const [honeypotBusy, setHoneypotBusy] = useState(false);
  const [honeypotResult, setHoneypotResult] = useState<{
    sellable: boolean;
    roundTripLossPct: number | null;
    buyRoute: string[];
    sellRoute: string[];
    verdict: string;
    isSpoofed: boolean;
    canonicalMint: string | null;
  } | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!inspectTarget) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") closeTokenInspector();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inspectTarget, closeTokenInspector]);

  useEffect(() => {
    if (!inspectTarget) {
      setReport(null);
      setForensics(null);
      setAiVerdict(null);
      setBuiltSwap(null);
      setTxTracker(null);
      setHoneypotResult(null);
      return;
    }
    let alive = true;
    setLoading(true);
    setAiVerdict(null);
    setBuiltSwap(null);
    setTxTracker(null);
    setHoneypotResult(null);
    setActiveTab("chart");

    void deepFn({
      data: {
        chain: inspectTarget.chain,
        tokenAddress: inspectTarget.tokenAddress,
      },
    })
      .then((res) => {
        if (!alive) return;
        if (res.ok) {
          setReport(res.report);
          setForensics(res.forensics);
        } else {
          toast.error(res.error);
          setReport(null);
          setForensics(null);
        }
      })
      .catch(() => {
        if (alive) toast.error("Gagal memindai data on-chain token.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [inspectTarget, deepFn]);

  // Poll on-chain confirmation after mainnet broadcast
  useEffect(() => {
    if (!txTracker) return;
    if (txTracker.status === "confirmed" || txTracker.status === "finalized" || txTracker.status === "failed") {
      return;
    }
    let alive = true;
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      if (attempts > 20) {
        window.clearInterval(timer);
        return;
      }
      void confirmFn({ data: { signature: txTracker.signature } }).then((res) => {
        if (!alive || !res.ok) return;
        const st = res.info.status;
        setTxTracker((prev) =>
          prev
            ? {
                ...prev,
                status: st,
                error: res.info.decodedError,
              }
            : null,
        );
        if (st === "confirmed" || st === "finalized") {
          window.clearInterval(timer);
          toast.success("Transaksi Solana Mainnet terkonfirmasi");
          void wallet.refreshHoldings();
          void refresh();
        } else if (st === "failed") {
          window.clearInterval(timer);
          toast.error(res.info.decodedError ?? "Transaksi gagal on-chain.");
        }
      });
    }, 2_200);

    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [txTracker?.signature, txTracker?.status, confirmFn, wallet.refreshHoldings, refresh]);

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
      solPriceUsd: data.ticker.solUsd > 0 ? data.ticker.solUsd : 60,
    });
  }, [
    report,
    data.trackers,
    data.trades,
    data.activeProfile,
    data.degenRisk,
    data.ticker.solUsd,
    quickBuySol,
    aiVerdict,
  ]);

  if (!inspectTarget) return null;

  const heldSpl = wallet.holdings?.holdings.find((h) => h.mint === inspectTarget.tokenAddress) ?? null;

  const tabs: Array<{ id: DrawerTabId; label: string }> = [
    { id: "chart", label: `Chart & Tape (${forensics?.liveTrades.length ?? 0})` },
    { id: "holders", label: `Holders (${forensics?.topHolders.length ?? 0})` },
    {
      id: "rules100",
      label: `100-Rule (${eval100 ? `${eval100.rulesPassedCount}/${eval100.rulesEvaluatedCount}` : "100"})`,
    },
    { id: "trade", label: "Real Trade & AI" },
  ];

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx = idx;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = tabs.length - 1;
    else return;
    e.preventDefault();
    setActiveTab(tabs[nextIdx].id);
    tabRefs.current[nextIdx]?.focus();
  };

  const handleRunSyntheticHoneypot = async () => {
    if (!report || report.token.chain !== "solana") return;
    setHoneypotBusy(true);
    try {
      const res = await honeypotFn({
        data: {
          tokenMint: report.token.tokenAddress,
          symbol: report.token.symbol,
        },
      });
      if (res.ok) {
        setHoneypotResult({
          ...res.honeypot,
          isSpoofed: res.spoof.isSpoofed,
          canonicalMint: res.spoof.canonicalMint,
        });
      } else {
        toast.error(res.error);
      }
    } finally {
      setHoneypotBusy(false);
    }
  };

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

  const handleBuildRealSwap = async (side: "buy" | "sell", sellPercent?: number) => {
    if (!report) return;
    if (!wallet.walletAddress) {
      wallet.setWalletModalOpen(true);
      toast.info("Hubungkan dompet Phantom / Solflare / Backpack terlebih dahulu.");
      return;
    }
    if (side === "buy" && wallet.sessionSpentSol + quickBuySol > wallet.sessionCapSol) {
      toast.error(
        `Melebihi batas sesi (${wallet.sessionCapSol} SOL). Atur Session Cap di panel Wallet jika ingin melanjutkan.`,
      );
      return;
    }
    setBuildBusy(true);
    setBuiltSwap(null);
    setTxTracker(null);
    try {
      const res = await buildSwapFn({
        data: {
          walletAddress: wallet.walletAddress,
          side,
          tokenMint: report.token.tokenAddress,
          ...(side === "buy" ? { amountSol: quickBuySol } : { sellPercent: sellPercent ?? 100 }),
          slippageBps: Math.min(1500, Math.max(10, data.activeProfile.max_slippage_bps)),
          priorityFeeSol: Math.min(0.01, Math.max(0, priorityFeeSol)),
          venue: swapVenue,
        },
      });
      if (res.ok) {
        setBuiltSwap(res);
        if (res.simulation.ok) {
          toast.success(`Simulasi ${side.toUpperCase()} LULUS (${res.venueUsed}). Siap ditandatangani di wallet.`);
        } else {
          toast.warning(res.simulation.decodedError ?? "Simulasi mengembalikan peringatan. Periksa sebelum Sign.");
        }
      } else {
        toast.error(res.error);
      }
    } finally {
      setBuildBusy(false);
    }
  };

  const handleSignAndBroadcast = async () => {
    if (!builtSwap || !report) return;
    if (Date.now() > Date.parse(builtSwap.quoteExpiresAt)) {
      toast.error("Quote kedaluwarsa (>45 detik). Klik Simulasi Ulang agar harga & blockhash segar.");
      setBuiltSwap(null);
      return;
    }
    setSignBusy(true);
    try {
      const signedBase64 = await wallet.signTransactionBase64(builtSwap.unsignedTxBase64);
      const sizeIdr = estimateSolSizeIdr(quickBuySol, data.ticker.solUsd);
      const broadcastRes = await broadcastFn({
        data: {
          signedTxBase64: signedBase64,
          recordTrade:
            builtSwap.side === "buy"
              ? {
                  side: "buy",
                  tokenMint: report.token.tokenAddress,
                  symbol: report.token.symbol,
                  entryPriceUsd: Math.max(report.token.priceUsd, 1e-12),
                  sizeSol: quickBuySol,
                  sizeIdr,
                  safetyScore: eval100?.safetyScore ?? 75,
                }
              : undefined,
        },
      });
      if (!broadcastRes.ok) {
        toast.error(broadcastRes.error);
        return;
      }
      if (builtSwap.side === "buy") {
        wallet.recordSessionSpend(quickBuySol);
      }
      setBuiltSwap(null);
      setTxTracker({
        signature: broadcastRes.signature,
        status: "processed",
        solscanUrl: broadcastRes.solscanUrl,
        error: null,
      });
      toast.success(`TX terkirim ke Solana Mainnet (${broadcastRes.rpcSource}). Menunggu konfirmasi...`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Penandatanganan dibatalkan di ekstensi wallet.");
    } finally {
      setSignBusy(false);
    }
  };

  const handlePaperBuy = async () => {
    if (!report || !eval100) return;
    setPaperBusy(true);
    try {
      const sizeIdr = estimateSolSizeIdr(quickBuySol, data.ticker.solUsd);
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
          note: "Dibuka dari Trenches Token Terminal",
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

  const handleBlacklistAddress = async (addr: string, labelPrefix: string) => {
    if (!report) return;
    setBlacklistBusy(true);
    try {
      const res = await trackerFn({
        data: {
          chain: report.token.chain,
          wallet_address: addr,
          label: `${labelPrefix}:${report.token.symbol}`.slice(0, 60),
          category: "known_rugger",
          win_rate_est_pct: 0,
          alert_enabled: true,
          copy_paper_auto: false,
          notes: "Ditambahkan via Anti-Rug Blacklist (SN077).",
        },
      });
      if (res.ok) {
        toast.success(`${labelPrefix} $${report.token.symbol} masuk ke Known-Rugger Denylist (SN031).`);
        await refresh();
      } else {
        toast.error(res.error);
      }
    } finally {
      setBlacklistBusy(false);
    }
  };

  const safeDexUrl = report?.token.dexUrl ? safeExternalHref(report.token.dexUrl) : null;
  const safeCreatorUrl =
    report && forensics?.creatorAddress
      ? explorerAccountUrl(report.token.chain, forensics.creatorAddress)
      : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Terminal Forensik Token Trenches"
      className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeTokenInspector();
      }}
    >
      <div className="flex h-full w-full max-w-3xl flex-col border-l border-[var(--trn-border-strong)] bg-[var(--trn-panel)] text-[var(--trn-ink)]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--trn-border)] px-4 py-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="trn-mono text-sm font-semibold text-[var(--trn-ink)]">
                {report ? `$${report.token.symbol}` : "Memindai token"}
              </span>
              {report && (
                <span className="trn-tag trn-mono uppercase">
                  {report.token.dexId} / {report.token.chain}
                </span>
              )}
              {forensics && (
                <span className={`trn-tag trn-mono ${forensics.dexPaid ? "trn-tag-up" : ""}`}>
                  {forensics.dexPaid ? "DEX PAID" : "UNPAID DEX"}
                  {forensics.dexBoostCount > 0 ? ` (${forensics.dexBoostCount}x)` : ""}
                </span>
              )}
              {eval100 && (
                <span
                  className={`trn-tag trn-mono ${
                    eval100.decision === "BLOCKED_ANTI_RUG"
                      ? "trn-tag-down"
                      : eval100.sniperScore >= 75
                        ? "trn-tag-up"
                        : "trn-tag-warn"
                  }`}
                >
                  SNIPER {eval100.sniperScore}/100
                </span>
              )}
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--trn-ink-dim)]">
              <span className="trn-mono">{shortAddr(inspectTarget.tokenAddress, 10, 8)}</span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(inspectTarget.tokenAddress);
                  toast.success("Contract Address disalin.");
                }}
                className="inline-flex items-center gap-1 text-[var(--trn-ink-muted)] hover:text-[var(--trn-ink)]"
              >
                <Copy className="h-3 w-3" /> Salin CA
              </button>
              {safeDexUrl && (
                <a
                  href={safeDexUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[var(--trn-accent)] hover:underline"
                >
                  DexScreener <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={closeTokenInspector}
            aria-label="Tutup terminal token"
            className="trn-btn-subtle grid h-8 w-8 shrink-0 place-items-center text-[var(--trn-ink-muted)] hover:text-[var(--trn-ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Accessible Single-Row WAI-ARIA Tablist */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--trn-border)] px-4">
          <div
            role="tablist"
            aria-label="Panel detail token"
            className="trn-scroll-x flex min-w-0 items-center gap-1"
          >
            {tabs.map((tab, idx) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[idx] = el;
                  }}
                  id={`trn-tab-${tab.id}`}
                  role="tab"
                  type="button"
                  aria-selected={selected}
                  aria-controls={`trn-tabpanel-${tab.id}`}
                  tabIndex={selected ? 0 : -1}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  onClick={() => setActiveTab(tab.id)}
                  className="trn-tab-btn px-3 py-2.5 text-xs font-semibold"
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {report && (
            <button
              type="button"
              disabled={blacklistBusy}
              onClick={() => void handleBlacklistAddress(report.token.tokenAddress, "RUG")}
              className="trn-tag trn-tag-down shrink-0 cursor-pointer hover:opacity-85 disabled:opacity-40"
            >
              {blacklistBusy ? "..." : "Blacklist CA"}
            </button>
          )}
        </div>

        {/* Body */}
        <div className="trn-scroll min-h-0 flex-1 overflow-y-auto p-4 space-y-3">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-2 py-20 text-xs text-[var(--trn-ink-muted)]">
              <Loader2 className="h-5 w-5 animate-spin text-[var(--trn-accent)]" />
              <span>Memuat DexScreener Orders, RugCheck Holders, GeckoTerminal OHLCV &amp; Live Tape...</span>
            </div>
          ) : !report || !eval100 ? (
            <div className="rounded border border-[var(--trn-down)]/35 bg-[var(--trn-down-soft)] p-4 text-xs text-[var(--trn-ink)]">
              Data pasangan on-chain tidak ditemukan untuk kontrak ini.
            </div>
          ) : (
            <>
              <div
                className={`rounded border px-3 py-2 text-xs ${
                  eval100.decision === "BLOCKED_ANTI_RUG"
                    ? "border-[var(--trn-down)]/40 bg-[var(--trn-down-soft)]"
                    : eval100.decision === "SNIPED_PAPER" || eval100.decision === "QUEUED_NON_CUSTODIAL"
                      ? "border-[var(--trn-up)]/35 bg-[var(--trn-up-soft)]"
                      : "border-[var(--trn-warn)]/35 bg-[var(--trn-warn-soft)]"
                }`}
              >
                <div className="trn-mono flex flex-wrap items-center justify-between gap-2 font-bold">
                  <span>VERDICT 100-RULE: {eval100.decision}</span>
                  <span>
                    SAFETY {eval100.safetyScore}/100 | PASS {eval100.rulesPassedCount}/{eval100.rulesEvaluatedCount}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-[var(--trn-ink-muted)]">{eval100.summary}</p>
              </div>

              {/* TAB 1: INTERACTIVE TRADINGVIEW OHLCV CHART & LIVE SWAP TAPE */}
              {activeTab === "chart" && (
                <div id="trn-tabpanel-chart" role="tabpanel" aria-labelledby="trn-tab-chart" className="space-y-3">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="trn-card p-2.5">
                      <div className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Price USD</div>
                      <div className="trn-mono mt-0.5 text-sm font-bold">{fmtPriceUsd(report.token.priceUsd)}</div>
                      <div
                        className={`trn-mono text-[11px] ${
                          report.token.priceChange5mPct >= 0 ? "text-[var(--trn-up)]" : "text-[var(--trn-down)]"
                        }`}
                      >
                        5m {fmtPct(report.token.priceChange5mPct)}
                      </div>
                    </div>
                    <div className="trn-card p-2.5">
                      <div className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Market Cap</div>
                      <div className="trn-mono mt-0.5 text-sm font-bold">{fmtCompactUsd(report.token.marketCapUsd)}</div>
                      <div className="trn-mono text-[11px] text-[var(--trn-ink-dim)]">
                        FDV {fmtCompactUsd(report.token.fdvUsd)}
                      </div>
                    </div>
                    <div className="trn-card p-2.5">
                      <div className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Liquidity</div>
                      <div className="trn-mono mt-0.5 text-sm font-bold">{fmtCompactUsd(report.token.liquidityUsd)}</div>
                      <div className="trn-mono text-[11px] text-[var(--trn-up)]">
                        LP Lock {report.telemetry.lpBurnedOrLockedPct.toFixed(0)}%
                      </div>
                    </div>
                    <div className="trn-card p-2.5">
                      <div className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Vol 1h / 5m</div>
                      <div className="trn-mono mt-0.5 text-sm font-bold">{fmtCompactUsd(report.token.volume1hUsd)}</div>
                      <div className="trn-mono text-[11px] text-[var(--trn-ink-muted)]">
                        5m {fmtCompactUsd(report.token.volume5mUsd)}
                      </div>
                    </div>
                  </div>

                  {/* TradingView Lightweight-Charts Canvas */}
                  <div className="trn-card p-3">
                    <div className="mb-2 flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-[var(--trn-ink-muted)]">
                        OHLCV Interactive Chart (TradingView Lightweight Charts / GeckoTerminal)
                      </span>
                      <span className="trn-mono text-[var(--trn-ink-dim)]">
                        {report.candles.length} bars | 5m{" "}
                        <span className="text-[var(--trn-up)]">{report.token.buys5m}B</span> /{" "}
                        <span className="text-[var(--trn-down)]">{report.token.sells5m}S</span>
                      </span>
                    </div>
                    <TrencesOhlcvChart candles={report.candles} height={210} />
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 text-xs">
                    {[
                      { label: "Mint Auth", val: report.telemetry.mintAuthorityActive ? "ACTIVE" : "REVOKED", bad: report.telemetry.mintAuthorityActive },
                      { label: "Freeze Auth", val: report.telemetry.freezeAuthorityActive ? "ACTIVE" : "REVOKED", bad: report.telemetry.freezeAuthorityActive },
                      { label: "Top-10 Hold", val: `${report.telemetry.top10HolderPct.toFixed(1)}%`, bad: report.telemetry.top10HolderPct > 32 },
                      { label: "Dev Hold", val: report.telemetry.devHoldingPct === 0 ? "DS (0%)" : `${report.telemetry.devHoldingPct.toFixed(1)}%`, bad: report.telemetry.devHoldingPct > 6 },
                      { label: "Bundlers", val: `${report.telemetry.bundlerPct.toFixed(1)}%`, bad: report.telemetry.bundlerPct > 18 },
                      { label: "Insiders", val: `${report.telemetry.insiderPct.toFixed(1)}%`, bad: report.telemetry.insiderPct > 12 },
                      { label: "Buy / Sell Tax", val: `${report.telemetry.buyTaxPct}% / ${report.telemetry.sellTaxPct}%`, bad: report.telemetry.buyTaxPct > 5 || report.telemetry.sellTaxPct > 5 },
                      { label: "Honeypot", val: report.telemetry.isHoneypot ? "TRAP" : "CLEAN", bad: report.telemetry.isHoneypot },
                    ].map((cell) => (
                      <div key={cell.label} className="trn-card px-2.5 py-2">
                        <div className="text-[10px] text-[var(--trn-ink-dim)]">{cell.label}</div>
                        <div className={`trn-mono mt-0.5 text-xs font-bold ${cell.bad ? "text-[var(--trn-down)]" : "text-[var(--trn-up)]"}`}>
                          {cell.val}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Synthetic Sell Honeypot & Spoofed Ticker Check (W3-147 / W3-163) */}
                  {report.token.chain === "solana" && (
                    <div className="trn-card p-3 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <ShieldAlert className="h-3.5 w-3.5 text-[var(--trn-accent)]" />
                          <span className="font-semibold text-[var(--trn-ink)]">
                            Synthetic Sell Honeypot &amp; Spoofed Ticker Check (Jupiter Round-Trip 0.1 SOL)
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={honeypotBusy}
                          onClick={() => void handleRunSyntheticHoneypot()}
                          className="trn-btn-subtle inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold"
                        >
                          {honeypotBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                          {honeypotBusy ? "Menguji..." : "Uji Jual Sintetis"}
                        </button>
                      </div>
                      {honeypotResult && (
                        <div className="space-y-1 border-t border-[var(--trn-border)] pt-2">
                          <div className="trn-mono flex flex-wrap items-center gap-2 text-[11px]">
                            <span className={`trn-tag ${honeypotResult.sellable ? "trn-tag-up" : "trn-tag-down"}`}>
                              {honeypotResult.sellable ? "SELLABLE" : "TRAP / NO ROUTE"}
                            </span>
                            {honeypotResult.roundTripLossPct !== null && (
                              <span className="text-[var(--trn-ink-muted)]">
                                Round-trip spread/tax: <strong className="text-[var(--trn-ink)]">{honeypotResult.roundTripLossPct}%</strong>
                              </span>
                            )}
                            {honeypotResult.isSpoofed && (
                              <span className="trn-tag trn-tag-down">SPOOFED TICKER (BUKAN MINT RESMI)</span>
                            )}
                          </div>
                          <p className="text-[11px] text-[var(--trn-ink-muted)]">{honeypotResult.verdict}</p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Live Swap Tape */}
                  <div className="trn-panel overflow-hidden">
                    <div className="flex items-center justify-between border-b border-[var(--trn-border)] px-3 py-2 text-[11px]">
                      <span className="font-semibold text-[var(--trn-ink)]">Live Swap Tape (GeckoTerminal)</span>
                      <span className="trn-mono text-[var(--trn-ink-dim)]">
                        {forensics?.liveTrades.length ?? 0} transaksi terakhir
                      </span>
                    </div>
                    <div className="trn-scroll-x max-h-56 overflow-y-auto">
                      <table className="w-full text-left text-[11px]">
                        <thead className="trn-surface-bar text-[10px] uppercase text-[var(--trn-ink-dim)]">
                          <tr>
                            <th className="px-3 py-1.5">Side</th>
                            <th className="px-3 py-1.5 text-right">USD Value</th>
                            <th className="px-3 py-1.5 text-right">Price</th>
                            <th className="px-3 py-1.5">Maker</th>
                            <th className="px-3 py-1.5 text-right">Tx</th>
                          </tr>
                        </thead>
                        <tbody className="trn-mono divide-y divide-[var(--trn-border)]">
                          {!forensics || forensics.liveTrades.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="px-3 py-6 text-center text-[var(--trn-ink-dim)]">
                                Belum ada trade swap terbaru yang dilaporkan untuk pool ini.
                              </td>
                            </tr>
                          ) : (
                            forensics.liveTrades.map((tr, i) => {
                              const txHref = tr.txHash ? explorerTxUrl(report.token.chain, tr.txHash) : null;
                              return (
                                <tr key={`${tr.txHash}-${i}`} className="hover:bg-[var(--trn-row-hover)]">
                                  <td className={`px-3 py-1.5 font-bold uppercase ${tr.kind === "buy" ? "text-[var(--trn-up)]" : "text-[var(--trn-down)]"}`}>
                                    {tr.kind}
                                  </td>
                                  <td className="px-3 py-1.5 text-right text-[var(--trn-ink)]">{fmtCompactUsd(tr.volumeUsd)}</td>
                                  <td className="px-3 py-1.5 text-right text-[var(--trn-ink-muted)]">{fmtPriceUsd(tr.priceUsd)}</td>
                                  <td className="px-3 py-1.5 text-[var(--trn-ink-dim)]">{shortAddr(tr.makerAddress, 5, 4)}</td>
                                  <td className="px-3 py-1.5 text-right">
                                    {txHref ? (
                                      <a href={txHref} target="_blank" rel="noopener noreferrer" className="text-[var(--trn-accent)] hover:underline">
                                        {shortAddr(tr.txHash, 4, 4)}
                                      </a>
                                    ) : (
                                      "N/A"
                                    )}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: TOP HOLDERS & RUGCHECK RISKS */}
              {activeTab === "holders" && (
                <div id="trn-tabpanel-holders" role="tabpanel" aria-labelledby="trn-tab-holders" className="space-y-3">
                  {forensics?.creatorAddress && (
                    <div className="trn-card flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                      <div>
                        <span className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Token Creator</span>
                        <div className="trn-mono text-[var(--trn-ink)]">{forensics.creatorAddress}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        {safeCreatorUrl && (
                          <a href={safeCreatorUrl} target="_blank" rel="noopener noreferrer" className="trn-btn-subtle px-2 py-1 text-[11px]">
                            Explorer
                          </a>
                        )}
                        <button
                          type="button"
                          disabled={blacklistBusy}
                          onClick={() => void handleBlacklistAddress(forensics.creatorAddress!, "DEV-RUG")}
                          className="trn-tag trn-tag-down cursor-pointer"
                        >
                          Blacklist Creator
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="trn-panel overflow-hidden">
                    <div className="border-b border-[var(--trn-border)] px-3 py-2 text-[11px] font-semibold">
                      Temuan Risiko On-Chain (RugCheck v1)
                    </div>
                    {!forensics || forensics.rugCheckRisks.length === 0 ? (
                      <div className="px-3 py-4 text-xs text-[var(--trn-ink-dim)]">
                        {report.token.chain === "solana"
                          ? "Tidak ada temuan risiko tambahan dari RugCheck untuk token ini."
                          : "RugCheck khusus Solana; jaringan EVM menggunakan GoPlus Security di tab 100-Rule."}
                      </div>
                    ) : (
                      <div className="divide-y divide-[var(--trn-border)]">
                        {forensics.rugCheckRisks.map((rk, i) => (
                          <div key={`${rk.name}-${i}`} className="flex items-start justify-between gap-3 px-3 py-2 text-xs">
                            <div>
                              <div className="font-semibold text-[var(--trn-ink)]">{rk.name}</div>
                              {rk.description && (
                                <div className="mt-0.5 text-[11px] text-[var(--trn-ink-muted)]">{rk.description}</div>
                              )}
                            </div>
                            <span className={`trn-tag trn-mono shrink-0 uppercase ${rk.level === "danger" || rk.level === "error" ? "trn-tag-down" : rk.level === "warn" ? "trn-tag-warn" : ""}`}>
                              {rk.level}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="trn-panel overflow-hidden">
                    <div className="flex items-center justify-between border-b border-[var(--trn-border)] px-3 py-2 text-[11px]">
                      <span className="font-semibold">Top-15 Holders Distribution (RugCheck)</span>
                      <span className="trn-mono text-[var(--trn-ink-dim)]">
                        Top-10: {report.telemetry.top10HolderPct.toFixed(2)}%
                      </span>
                    </div>
                    <div className="trn-scroll-x">
                      <table className="w-full text-left text-[11px]">
                        <thead className="trn-surface-bar text-[10px] uppercase text-[var(--trn-ink-dim)]">
                          <tr>
                            <th className="px-3 py-1.5">#</th>
                            <th className="px-3 py-1.5">Holder Address</th>
                            <th className="px-3 py-1.5 text-right">Share %</th>
                            <th className="px-3 py-1.5">Distribusi</th>
                            <th className="px-3 py-1.5 text-right">Flag</th>
                          </tr>
                        </thead>
                        <tbody className="trn-mono divide-y divide-[var(--trn-border)]">
                          {!forensics || forensics.topHolders.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="px-3 py-6 text-center text-[var(--trn-ink-dim)]">
                                Data distribusi top holders tidak tersedia untuk chain/token ini.
                              </td>
                            </tr>
                          ) : (
                            forensics.topHolders.map((h, idx) => {
                              const acctHref = explorerAccountUrl(report.token.chain, h.address);
                              return (
                                <tr key={`${h.address}-${idx}`} className="hover:bg-[var(--trn-row-hover)]">
                                  <td className="px-3 py-1.5 text-[var(--trn-ink-dim)]">{idx + 1}</td>
                                  <td className="px-3 py-1.5">
                                    {acctHref ? (
                                      <a href={acctHref} target="_blank" rel="noopener noreferrer" className="text-[var(--trn-accent)] hover:underline">
                                        {shortAddr(h.address, 6, 6)}
                                      </a>
                                    ) : (
                                      shortAddr(h.address, 6, 6)
                                    )}
                                  </td>
                                  <td className="px-3 py-1.5 text-right font-bold text-[var(--trn-ink)]">{h.pct.toFixed(2)}%</td>
                                  <td className="px-3 py-1.5 w-32">
                                    <div className="h-1.5 w-full rounded bg-[var(--trn-elevated)] overflow-hidden">
                                      <div
                                        className={`h-full ${h.isInsider || h.pct > 15 ? "bg-[var(--trn-down)]" : "bg-[var(--trn-accent)]"}`}
                                        style={{ width: `${Math.min(100, Math.max(2, h.pct))}%` }}
                                      />
                                    </div>
                                  </td>
                                  <td className="px-3 py-1.5 text-right">
                                    {h.isInsider ? <span className="trn-tag trn-tag-down">INSIDER</span> : <span className="text-[var(--trn-ink-dim)]">STD</span>}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: 100-RULE MATRIX */}
              {activeTab === "rules100" && (
                <div id="trn-tabpanel-rules100" role="tabpanel" aria-labelledby="trn-tab-rules100" className="space-y-2.5">
                  {SNIPER_100_MODULES.map((mod) => {
                    const items = eval100.ruleResults.filter((r) => r.moduleId === mod.id);
                    const fails = items.filter((r) => r.status === "fail").length;
                    const passes = items.filter((r) => r.status === "pass" || r.status === "armed").length;
                    return (
                      <div key={mod.id} className="trn-panel overflow-hidden">
                        <div className="trn-surface-bar flex items-center justify-between border-b border-[var(--trn-border)] px-3 py-2 text-xs">
                          <span className="font-semibold">
                            <span className="trn-mono mr-2 text-[var(--trn-accent)]">
                              {mod.code} ({mod.range})
                            </span>
                            {mod.title}
                          </span>
                          <span className={`trn-mono text-[11px] font-bold ${fails > 0 ? "text-[var(--trn-down)]" : "text-[var(--trn-up)]"}`}>
                            {passes}/10 OK{fails > 0 ? ` | ${fails} FAIL` : ""}
                          </span>
                        </div>
                        <div className="divide-y divide-[var(--trn-border)]">
                          {items.map((r) => (
                            <div key={r.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-[11px]">
                              <div className="min-w-0">
                                <span className="trn-mono mr-2 text-[10px] text-[var(--trn-ink-dim)]">{r.id}</span>
                                <span className="font-medium text-[var(--trn-ink)]">{r.name}</span>
                                <span className="ml-2 text-[10px] text-[var(--trn-ink-muted)]">{r.detail}</span>
                              </div>
                              <span
                                className={`trn-mono shrink-0 text-[10px] font-bold uppercase ${
                                  r.status === "pass"
                                    ? "text-[var(--trn-up)]"
                                    : r.status === "fail"
                                      ? "text-[var(--trn-down)]"
                                      : r.status === "warn"
                                        ? "text-[var(--trn-warn)]"
                                        : "text-[var(--trn-ink-dim)]"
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

              {/* TAB 4: REAL MAINNET NON-CUSTODIAL TRADE + PAPER LAB + 9ROUTER AI */}
              {activeTab === "trade" && (
                <div id="trn-tabpanel-trade" role="tabpanel" aria-labelledby="trn-tab-trade" className="space-y-3">
                  {/* Execution Mode Switcher */}
                  <div className="trn-panel p-3 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setExecMode("real")}
                          className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                            execMode === "real"
                              ? "bg-[var(--trn-up-soft)] text-[var(--trn-up)] border border-[var(--trn-up)]/40"
                              : "trn-btn-subtle text-[var(--trn-ink-muted)]"
                          }`}
                        >
                          Real Mainnet (Non-Custodial)
                        </button>
                        <button
                          type="button"
                          onClick={() => setExecMode("paper")}
                          className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                            execMode === "paper"
                              ? "bg-[var(--trn-pill-bg)] text-[var(--trn-pill-fg)]"
                              : "trn-btn-subtle text-[var(--trn-ink-muted)]"
                          }`}
                        >
                          Paper Lab
                        </button>
                      </div>

                      <span className="trn-mono text-[11px] text-[var(--trn-ink-dim)]">
                        1 SOL = {data.ticker.solUsd > 0 ? fmtPriceUsd(data.ticker.solUsd) : "N/A"}
                      </span>
                    </div>

                    {/* Connected Wallet Real Balance Strip */}
                    {execMode === "real" && (
                      <div className="trn-card flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                        {wallet.walletAddress ? (
                          <>
                            <div className="trn-mono space-y-0.5">
                              <div className="text-[11px] text-[var(--trn-ink)]">
                                {wallet.connectedWalletName}:{" "}
                                <strong>{maskValue(shortAddr(wallet.walletAddress, 6, 4), stealthMode)}</strong>
                              </div>
                              <div className="text-[10px] text-[var(--trn-ink-muted)]">
                                SOL:{" "}
                                <strong className="text-[var(--trn-ink)]">
                                  {wallet.holdings ? maskValue(`${wallet.holdings.solBalance.toFixed(4)} SOL`, stealthMode) : "..."}
                                </strong>{" "}
                                | Token ini:{" "}
                                <strong className="text-[var(--trn-up)]">
                                  {heldSpl ? maskValue(`${heldSpl.uiAmount.toLocaleString("en-US", { maximumFractionDigits: 4 })} ${report.token.symbol}`, stealthMode) : `0 ${report.token.symbol}`}
                                </strong>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => wallet.setWalletModalOpen(true)}
                              className="trn-btn-subtle px-2.5 py-1 text-[11px] font-semibold"
                            >
                              Atur Wallet
                            </button>
                          </>
                        ) : (
                          <div className="flex w-full items-center justify-between gap-2">
                            <span className="text-[11px] text-[var(--trn-ink-muted)]">
                              Hubungkan Phantom / Solflare / Backpack untuk eksekusi transaksi on-chain asli.
                            </span>
                            <button
                              type="button"
                              onClick={() => wallet.setWalletModalOpen(true)}
                              className="trn-btn-primary inline-flex items-center gap-1.5 px-3 py-1 text-xs"
                            >
                              <Wallet className="h-3.5 w-3.5" /> Connect Wallet
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Size Presets + Venue + Priority Fee */}
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-xs">
                      <div className="space-y-1 sm:col-span-1">
                        <span className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Ukuran Buy (SOL)</span>
                        <div className="flex flex-wrap gap-1">
                          {[0.05, 0.1, 0.25, 0.5, 1].map((amt) => (
                            <button
                              key={amt}
                              type="button"
                              onClick={() => setQuickBuySol(amt)}
                              className={`trn-mono rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                                quickBuySol === amt ? "bg-[var(--trn-pill-bg)] text-[var(--trn-pill-fg)]" : "trn-btn-subtle"
                              }`}
                            >
                              {amt}
                            </button>
                          ))}
                        </div>
                      </div>

                      {execMode === "real" && (
                        <>
                          <label className="space-y-1">
                            <span className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Rute Eksekusi</span>
                            <select
                              value={swapVenue}
                              onChange={(e) => setSwapVenue(e.target.value as "auto" | "pump" | "jupiter")}
                              className="trn-input h-8 w-full px-2 text-xs"
                            >
                              <option value="auto">Auto (Pump.fun Curve + Jupiter)</option>
                              <option value="pump">Pump.fun / PumpSwap Local TX</option>
                              <option value="jupiter">Jupiter Aggregator DEX</option>
                            </select>
                          </label>
                          <label className="space-y-1">
                            <span className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Priority Fee (SOL, maks 0.01)</span>
                            <input
                              type="number"
                              min={0}
                              max={0.01}
                              step={0.0002}
                              value={priorityFeeSol}
                              onChange={(e) => setPriorityFeeSol(Math.min(0.01, Math.max(0, Number(e.target.value) || 0)))}
                              className="trn-input trn-mono h-8 w-full px-2 text-xs"
                            />
                          </label>
                        </>
                      )}
                    </div>

                    {execMode === "real" ? (
                      <div className="space-y-2.5">
                        {report.token.chain !== "solana" ? (
                          <div className="rounded-lg border border-[var(--trn-warn)]/35 bg-[var(--trn-warn-soft)] p-2.5 text-xs">
                            Eksekusi non-custodial swap Solana aktif di drawer ini. Untuk jaringan EVM (Base / BSC / Ethereum), gunakan tab Bridge &amp; EVM (EIP-6963, gas live, allowance revoker, dan deBridge DLN).
                          </div>
                        ) : (
                          <>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <button
                                type="button"
                                disabled={buildBusy || report.antiRug.hardBlocked || data.degenRisk.realSwapLocked}
                                onClick={() => void handleBuildRealSwap("buy")}
                                className="trn-btn-buy flex h-9 items-center justify-center gap-2 text-xs disabled:opacity-40"
                              >
                                {buildBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                {report.antiRug.hardBlocked
                                  ? "Diblokir Anti-Rug (SN001-SN032)"
                                  : data.degenRisk.realSwapLocked
                                    ? "Dikunci Finance OS Risk-Cap"
                                    : `Simulasi Real Buy ${quickBuySol} SOL`}
                              </button>

                              <div className="grid grid-cols-4 gap-1">
                                {[25, 50, 75, 100].map((pct) => (
                                  <button
                                    key={pct}
                                    type="button"
                                    disabled={buildBusy || !heldSpl}
                                    onClick={() => void handleBuildRealSwap("sell", pct)}
                                    className="trn-tag trn-tag-down h-9 cursor-pointer justify-center text-[11px] font-bold disabled:opacity-35"
                                  >
                                    Jual {pct}%
                                  </button>
                                ))}
                              </div>
                            </div>

                            {/* Pre-Sign Simulation Preview & 1-Click Sign+Broadcast Box */}
                            {builtSwap && (
                              <div className="rounded border border-[var(--trn-accent)]/40 bg-[var(--trn-accent-soft)] p-3 space-y-2 text-xs">
                                <div className="trn-mono flex flex-wrap items-center justify-between gap-2 font-bold">
                                  <span>
                                    PRE-SIGN SIMULATION ({builtSwap.side.toUpperCase()} via {builtSwap.venueUsed.toUpperCase()})
                                  </span>
                                  <span className={builtSwap.simulation.ok ? "text-[var(--trn-up)]" : "text-[var(--trn-warn)]"}>
                                    {builtSwap.simulation.ok ? "SIMULATION PASS" : "SIMULATION WARN"}
                                  </span>
                                </div>
                                <div className="trn-mono grid grid-cols-2 gap-1.5 text-[11px] text-[var(--trn-ink-muted)] sm:grid-cols-4">
                                  <div>Rute: <strong className="text-[var(--trn-ink)]">{builtSwap.routeLabels.join(" > ")}</strong></div>
                                  <div>CU: <strong className="text-[var(--trn-ink)]">{builtSwap.simulation.unitsConsumed?.toLocaleString("en-US") ?? "N/A"}</strong></div>
                                  <div>Impact: <strong className="text-[var(--trn-ink)]">{builtSwap.priceImpactPct !== null ? `${builtSwap.priceImpactPct.toFixed(2)}%` : "Curve"}</strong></div>
                                  <div>Program: <strong className="text-[var(--trn-ink)]">{builtSwap.mintInfo?.tokenProgram ?? "spl"}</strong></div>
                                </div>
                                {builtSwap.simulation.decodedError && (
                                  <p className="text-[11px] text-[var(--trn-warn)]">{builtSwap.simulation.decodedError}</p>
                                )}
                                <div className="flex flex-wrap gap-2 pt-1">
                                  <button
                                    type="button"
                                    disabled={signBusy}
                                    onClick={() => void handleSignAndBroadcast()}
                                    className="trn-btn-primary inline-flex h-8 flex-1 items-center justify-center gap-1.5 px-3 text-xs"
                                  >
                                    {signBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                    {signBusy ? "Menunggu Tanda Tangan Wallet..." : "Sign di Wallet & Kirim ke Mainnet"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setBuiltSwap(null)}
                                    className="trn-btn-subtle h-8 px-3 text-xs"
                                  >
                                    Batal
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Live Mainnet TX Confirmation Tracker */}
                            {txTracker && (
                              <div className="trn-card p-3 text-xs space-y-1.5">
                                <div className="trn-mono flex items-center justify-between font-bold">
                                  <span>MAINNET TX STATUS: {txTracker.status.toUpperCase()}</span>
                                  <a
                                    href={safeExternalHref(txTracker.solscanUrl) ?? "#"}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-[var(--trn-accent)] hover:underline"
                                  >
                                    Solscan <ExternalLink className="h-3 w-3" />
                                  </a>
                                </div>
                                <div className="trn-mono text-[10px] text-[var(--trn-ink-dim)] break-all">
                                  Sig: {txTracker.signature}
                                </div>
                                {txTracker.error && (
                                  <div className="text-[11px] text-[var(--trn-down)]">{txTracker.error}</div>
                                )}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={paperBusy || report.antiRug.hardBlocked}
                        onClick={() => void handlePaperBuy()}
                        className="trn-btn-buy flex h-9 w-full items-center justify-center gap-2 text-xs disabled:opacity-40"
                      >
                        {paperBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        {report.antiRug.hardBlocked
                          ? "Diblokir Anti-Rug (SN001-SN032)"
                          : `Paper Buy ${quickBuySol} SOL (Tanpa Uang Asli)`}
                      </button>
                    )}
                  </div>

                  {/* TP / SL Targets */}
                  <div className="trn-panel p-3 space-y-2">
                    <div className="text-xs font-semibold text-[var(--trn-ink)]">
                      Target Keluar Otomatis (TP1 / TP2 / TP3 / Hard SL / Trailing)
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5 text-xs">
                      <div className="trn-card p-2">
                        <div className="text-[10px] text-[var(--trn-ink-dim)]">TP1 (+{data.activeProfile.tp1_pct}%)</div>
                        <div className="trn-mono font-bold text-[var(--trn-up)]">{fmtPriceUsd(eval100.tpSlPlan.tp1PriceUsd)}</div>
                      </div>
                      <div className="trn-card p-2">
                        <div className="text-[10px] text-[var(--trn-ink-dim)]">TP2 (+{data.activeProfile.tp2_pct}%)</div>
                        <div className="trn-mono font-bold text-[var(--trn-up)]">{fmtPriceUsd(eval100.tpSlPlan.tp2PriceUsd)}</div>
                      </div>
                      <div className="trn-card p-2">
                        <div className="text-[10px] text-[var(--trn-ink-dim)]">TP3 (+{data.activeProfile.tp3_pct}%)</div>
                        <div className="trn-mono font-bold text-[var(--trn-up)]">{fmtPriceUsd(eval100.tpSlPlan.tp3PriceUsd)}</div>
                      </div>
                      <div className="trn-card p-2">
                        <div className="text-[10px] text-[var(--trn-ink-dim)]">Hard SL (-{data.activeProfile.sl_pct}%)</div>
                        <div className="trn-mono font-bold text-[var(--trn-down)]">{fmtPriceUsd(eval100.tpSlPlan.slPriceUsd)}</div>
                      </div>
                      <div className="trn-card p-2">
                        <div className="text-[10px] text-[var(--trn-ink-dim)]">Trailing SL</div>
                        <div className="trn-mono font-bold text-[var(--trn-warn)]">-{eval100.tpSlPlan.trailingSlPct}%</div>
                      </div>
                    </div>
                  </div>

                  {/* 9Router AI Analyst */}
                  <div className="trn-panel p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[var(--trn-ink)]">
                        9Router AI Analyst (Tidak Dapat Override Anti-Rug Lock)
                      </span>
                      <button
                        type="button"
                        disabled={aiLoading}
                        onClick={() => void handleRunAi()}
                        className="trn-btn-subtle inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold"
                      >
                        {aiLoading && <Loader2 className="h-3 w-3 animate-spin" />}
                        {aiLoading ? "Menganalisis..." : "Jalankan 9Router AI"}
                      </button>
                    </div>
                    {aiVerdict ? (
                      <div className="trn-card p-3 text-xs space-y-2">
                        <div className="trn-mono flex items-center justify-between font-bold">
                          <span className="text-[var(--trn-accent)]">
                            {aiVerdict.verdict} | AI SCORE {aiVerdict.aiScore}/100
                          </span>
                          <span className="text-[10px] font-normal text-[var(--trn-ink-dim)]">Model: {aiModel}</span>
                        </div>
                        <p className="text-[var(--trn-ink-muted)]">{aiVerdict.narrativeSummary}</p>
                        {aiVerdict.redFlags.length > 0 && (
                          <ul className="list-disc pl-4 text-[var(--trn-down)] space-y-0.5 text-[11px]">
                            {aiVerdict.redFlags.map((f, idx) => (
                              <li key={idx}>{f}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ) : (
                      <p className="text-[11px] text-[var(--trn-ink-dim)]">
                        Jalankan 9Router AI untuk meninjau narasi token, red flags, dan skor keyakinan sebelum eksekusi.
                      </p>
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
