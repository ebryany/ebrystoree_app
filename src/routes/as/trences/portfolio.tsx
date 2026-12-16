import { useMemo, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Download, ExternalLink, Loader2, RefreshCw, Wallet } from "lucide-react";
import { toast } from "sonner";

import { usePortalSwitch } from "@/components/security/portal-switcher";
import {
  fmtCompactUsd,
  fmtIdrCompact,
  fmtPct,
  fmtPriceUsd,
  maskValue,
  shortAddr,
  useTrences,
} from "@/components/trences/trences-context";
import { useTrencesWallet } from "@/components/trences/wallet-provider";
import { executeOwnerCryptoTradeAction } from "@/lib/owner-finance.functions";
import {
  broadcastTrencesSignedTxFn,
  buildTrencesRealSwapTxFn,
  flattenTrencesPaperPositions,
  runTrencesAiCopilotBriefFn,
  skimTrencesProfitToFinanceOs,
  type TrencesTradeRow,
} from "@/lib/trences.functions";
import { safeExternalHref } from "@/lib/utils";

export const Route = createFileRoute("/as/trences/portfolio")({
  component: TrencesPortfolioPage,
});

function TrencesPortfolioPage() {
  const { data, stealthMode, openTokenInspector, refresh } = useTrences();
  const wallet = useTrencesWallet();
  const { switchPortal } = usePortalSwitch();
  const tradeFn = useServerFn(executeOwnerCryptoTradeAction);
  const flattenFn = useServerFn(flattenTrencesPaperPositions);
  const skimFn = useServerFn(skimTrencesProfitToFinanceOs);
  const buildSwapFn = useServerFn(buildTrencesRealSwapTxFn);
  const broadcastFn = useServerFn(broadcastTrencesSignedTxFn);
  const aiCoachFn = useServerFn(runTrencesAiCopilotBriefFn);

  const [closingId, setClosingId] = useState<string | null>(null);
  const [flattenBusy, setFlattenBusy] = useState(false);
  const [skimPocketId, setSkimPocketId] = useState<string>(data.pockets[0]?.id ?? "");
  const [skimAmountIdr, setSkimAmountIdr] = useState<number>(250_000);
  const [skimBusy, setSkimBusy] = useState(false);
  const [hideDust, setHideDust] = useState(true);
  const [sellingMint, setSellingMint] = useState<string | null>(null);
  const [coachBusy, setCoachBusy] = useState(false);
  const [coachText, setCoachText] = useState<string | null>(null);

  const openTrades = useMemo(() => data.trades.filter((t) => t.status === "open"), [data.trades]);
  const closedTrades = useMemo(() => data.trades.filter((t) => t.status !== "open"), [data.trades]);

  const totalUnrealizedIdr = useMemo(() => {
    return openTrades.reduce((sum, t) => {
      const mark = data.livePricesUsd[t.token_address];
      if (!mark || mark <= 0 || t.entry_price_usd <= 0) return sum;
      const pct = ((mark - t.entry_price_usd) / t.entry_price_usd) * 100;
      return sum + Math.round((t.size_idr * pct) / 100);
    }, 0);
  }, [openTrades, data.livePricesUsd]);

  // Indonesia Crypto Tax Estimator (PMK 68/2022: PPh 0.2% + PPN 0.22% non-Bappebti DeFi)
  const taxEst = useMemo(() => {
    const realTrades = data.trades.filter((t) => t.mode === "real" || t.mode === "real_logged");
    const realVolIdr = realTrades.reduce((s, t) => s + Math.max(0, t.size_idr), 0);
    const pphDefi = Math.round(realVolIdr * 0.002);
    const ppnDefi = Math.round(realVolIdr * 0.0022);
    return {
      realCount: realTrades.length,
      realVolIdr,
      pphDefi,
      ppnDefi,
      totalDefiTax: pphDefi + ppnDefi,
    };
  }, [data.trades]);

  const visibleHoldings = useMemo(() => {
    const raw = wallet.holdings?.holdings ?? [];
    return hideDust ? raw.filter((h) => !h.isDust) : raw;
  }, [wallet.holdings, hideDust]);

  const handleExportCsv = () => {
    const header = ["opened_at", "mode", "chain", "symbol", "token_address", "status", "entry_price_usd", "exit_price_usd", "size_idr", "realized_pnl_idr", "tx_signature", "tag"];
    const lines = [
      header.join(","),
      ...data.trades.map((t) =>
        [
          t.opened_at,
          t.mode,
          t.chain,
          t.token_symbol,
          t.token_address,
          t.status,
          t.entry_price_usd,
          t.exit_price_usd ?? "",
          t.size_idr,
          t.realized_pnl_idr,
          t.tx_signature ?? "",
          t.mistake_tag ?? "",
        ]
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(","),
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `teras-web3-trades-tax-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("CSV buku besar trading & pajak diekspor.");
  };

  const handleRunCoach = async () => {
    setCoachBusy(true);
    try {
      const res = await aiCoachFn({ data: { mode: "portfolio_coach" } });
      if (res.ok) setCoachText(res.summary);
      else toast.error(res.error);
    } finally {
      setCoachBusy(false);
    }
  };

  const handleRealQuickSell = async (mint: string, symbol: string, sellPercent: number) => {
    if (!wallet.walletAddress) {
      wallet.setWalletModalOpen(true);
      return;
    }
    setSellingMint(mint);
    try {
      const built = await buildSwapFn({
        data: {
          walletAddress: wallet.walletAddress,
          side: "sell",
          tokenMint: mint,
          sellPercent,
          slippageBps: Math.min(1500, Math.max(10, data.activeProfile.max_slippage_bps)),
          priorityFeeSol: 0.0005,
          venue: "auto",
        },
      });
      if (!built.ok) {
        toast.error(built.error);
        return;
      }
      const signed = await wallet.signTransactionBase64(built.unsignedTxBase64);
      const sent = await broadcastFn({ data: { signedTxBase64: signed } });
      if (!sent.ok) {
        toast.error(sent.error);
        return;
      }
      toast.success(`Jual ${sellPercent}% $${symbol} terkirim ke Mainnet (${shortAddr(sent.signature, 6, 4)}).`);
      await wallet.refreshHoldings();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Penjualan dibatalkan di wallet.");
    } finally {
      setSellingMint(null);
    }
  };

  const handleClosePosition = async (trade: TrencesTradeRow, exitPriceUsd: number, pnlPct: number, tag: string) => {
    setClosingId(trade.id);
    try {
      const realizedPnlIdr = Math.round((trade.size_idr * pnlPct) / 100);
      const res = await tradeFn({
        data: {
          action: "close",
          id: trade.id,
          exitPriceUsd: Math.max(exitPriceUsd, 1e-12),
          realizedPnlIdr,
          status: pnlPct > 0 ? "closed_tp" : pnlPct < 0 ? "closed_sl" : "closed_manual",
          mistakeTag: tag,
        },
      });
      if (res.ok) {
        toast.success(`Posisi $${trade.token_symbol} ditutup (${fmtPct(pnlPct)}).`);
        await refresh();
      } else {
        toast.error(res.error);
      }
    } finally {
      setClosingId(null);
    }
  };

  const handlePanicFlatten = async () => {
    setFlattenBusy(true);
    try {
      const res = await flattenFn();
      if (res.ok) {
        toast.success(`Panic Flatten-All (SN069): ${res.closedCount} posisi Paper ditutup pada mark price live.`);
        await refresh();
      } else {
        toast.error(res.error);
      }
    } finally {
      setFlattenBusy(false);
    }
  };

  const handleProfitSkim = async (e: FormEvent) => {
    e.preventDefault();
    if (!skimPocketId) {
      toast.error("Pilih Kantong Finance OS tujuan terlebih dahulu.");
      return;
    }
    setSkimBusy(true);
    try {
      const res = await skimFn({
        data: {
          pocketId: skimPocketId,
          amountIdr: Math.round(skimAmountIdr),
          note: "Profit Skimming dari Teras Web3 (SN097)",
        },
      });
      if (res.ok) {
        toast.success(`Rp${Math.round(skimAmountIdr).toLocaleString("id-ID")} diamankan ke Kantong Finance OS.`);
        await refresh();
      } else {
        toast.error(res.error);
      }
    } finally {
      setSkimBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Real Connected On-Chain Solana Wallet Holdings */}
      <section className="trn-panel overflow-hidden">
        <div className="trn-surface-bar flex flex-wrap items-center justify-between gap-2 border-b border-[var(--trn-border)] px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Wallet className="h-4 w-4 text-[var(--trn-accent)]" />
            <h1 className="trn-display text-xs font-bold uppercase tracking-wider text-[var(--trn-ink)]">
              Real On-Chain Solana Wallet Holdings (SPL &amp; Token-2022)
            </h1>
            {wallet.holdings && <span className="trn-tag trn-mono">RPC: {wallet.holdings.rpcSource}</span>}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {wallet.walletAddress ? (
              <>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--trn-ink-muted)]">
                  <input type="checkbox" checked={hideDust} onChange={(e) => setHideDust(e.target.checked)} />
                  Sembunyikan Dust (&lt;$0.10)
                </label>
                <button
                  type="button"
                  onClick={() => void wallet.refreshHoldings()}
                  className="trn-btn-subtle inline-flex h-7 items-center gap-1 px-2.5 text-[11px] font-semibold"
                >
                  <RefreshCw className={`h-3 w-3 ${wallet.holdingsLoading ? "animate-spin" : ""}`} /> Sync RPC
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => wallet.setWalletModalOpen(true)}
                className="trn-btn-primary inline-flex h-8 items-center gap-1.5 px-3.5 text-xs"
              >
                <Wallet className="h-3.5 w-3.5" /> Connect Wallet Asli
              </button>
            )}
          </div>
        </div>

        {!wallet.walletAddress ? (
          <div className="px-4 py-6 text-xs text-[var(--trn-ink-muted)]">
            Hubungkan Phantom / Solflare / Backpack untuk menyinkronkan saldo SOL &amp; seluruh token SPL/Token-2022
            nyata langsung dari blockchain beserta tombol jual cepat 25% / 50% / 100%.
          </div>
        ) : wallet.holdingsLoading && !wallet.holdings ? (
          <div className="px-4 py-8 text-center text-xs text-[var(--trn-ink-muted)]">
            <Loader2 className="mx-auto mb-2 h-4 w-4 animate-spin text-[var(--trn-accent)]" />
            Membaca getBalance &amp; getTokenAccountsByOwner...
          </div>
        ) : wallet.holdings ? (
          <div className="space-y-3 p-4">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 text-xs">
              <div className="trn-card p-3">
                <div className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Native SOL</div>
                <div className="trn-mono mt-0.5 text-sm font-bold text-[var(--trn-ink)]">
                  {maskValue(`${wallet.holdings.solBalance.toFixed(4)} SOL`, stealthMode)}
                </div>
                <div className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">
                  {maskValue(fmtCompactUsd(wallet.holdings.solValueUsd), stealthMode)}
                </div>
              </div>
              <div className="trn-card p-3">
                <div className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Total Wallet</div>
                <div className="trn-mono mt-0.5 text-sm font-bold text-[var(--trn-up)]">
                  {maskValue(fmtCompactUsd(wallet.holdings.totalPortfolioUsd), stealthMode)}
                </div>
                <div className="trn-mono text-[10px] text-[var(--trn-ink-muted)]">
                  {maskValue(fmtIdrCompact(wallet.holdings.totalPortfolioIdr), stealthMode)}
                </div>
              </div>
              <div className="trn-card p-3">
                <div className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Rent Buffer Guard</div>
                <div className={`trn-mono mt-0.5 text-xs font-bold ${wallet.holdings.rentBufferOk ? "text-[var(--trn-up)]" : "text-[var(--trn-down)]"}`}>
                  {wallet.holdings.rentBufferOk ? "SAFE (>= 0.01 SOL)" : "LOW GAS (< 0.01 SOL)"}
                </div>
              </div>
              <div className="trn-card p-3">
                <div className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Empty ATA Rent</div>
                <div className="trn-mono mt-0.5 text-sm font-bold text-[var(--trn-ink)]">
                  {wallet.holdings.emptyAtaCount} akun
                </div>
                <div className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">
                  ~{wallet.holdings.reclaimableRentSol} SOL reclaimable
                </div>
              </div>
            </div>

            <div tabIndex={0} role="region" aria-label="Tabel kepemilikan SPL nyata" className="trn-scroll-x rounded-xl border border-[var(--trn-border)]">
              <table className="w-full min-w-[820px] text-left text-xs">
                <thead className="trn-surface-bar border-b border-[var(--trn-border)] text-[10px] uppercase text-[var(--trn-ink-dim)]">
                  <tr>
                    <th className="px-3 py-2">Token</th>
                    <th className="px-3 py-2">Program</th>
                    <th className="px-3 py-2 text-right">Saldo Token</th>
                    <th className="px-3 py-2 text-right">Harga Live</th>
                    <th className="px-3 py-2 text-right">Nilai USD / IDR</th>
                    <th className="px-3 py-2 text-right">Real Sell On-Chain</th>
                  </tr>
                </thead>
                <tbody className="trn-mono divide-y divide-[var(--trn-border)]">
                  {visibleHoldings.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-3 py-6 text-center font-sans text-[var(--trn-ink-dim)]">
                        Tidak ada token SPL aktif selain native SOL (atau seluruh saldo di bawah filter dust).
                      </td>
                    </tr>
                  ) : (
                    visibleHoldings.map((h) => (
                      <tr key={h.tokenAccount} className="hover:bg-[var(--trn-row-hover)]">
                        <td className="px-3 py-2">
                          <button type="button" onClick={() => openTokenInspector("solana", h.mint)} className="text-left hover:text-[var(--trn-accent)]">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-[var(--trn-ink)]">${h.symbol}</span>
                              {h.isFrozen && <span className="trn-tag trn-tag-down">FROZEN</span>}
                              {h.hasDelegate && <span className="trn-tag trn-tag-warn">DELEGATE</span>}
                            </div>
                            <div className="text-[10px] text-[var(--trn-ink-dim)]">{shortAddr(h.mint, 6, 4)}</div>
                          </button>
                        </td>
                        <td className="px-3 py-2 uppercase text-[10px] text-[var(--trn-ink-muted)]">{h.tokenProgram}</td>
                        <td className="px-3 py-2 text-right text-[var(--trn-ink)]">
                          {maskValue(h.uiAmount.toLocaleString("en-US", { maximumFractionDigits: 4 }), stealthMode)}
                        </td>
                        <td className="px-3 py-2 text-right text-[var(--trn-ink-muted)]">
                          {h.priceUsd > 0 ? fmtPriceUsd(h.priceUsd) : "N/A"}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <div className="font-bold text-[var(--trn-ink)]">{maskValue(fmtCompactUsd(h.valueUsd), stealthMode)}</div>
                          <div className="text-[10px] text-[var(--trn-ink-dim)]">{maskValue(fmtIdrCompact(h.valueIdr), stealthMode)}</div>
                        </td>
                        <td className="px-3 py-2 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button type="button" onClick={() => openTokenInspector("solana", h.mint)} className="trn-btn-subtle px-2 py-0.5 text-[10px]">
                              Audit
                            </button>
                            {[25, 50, 100].map((pct) => (
                              <button
                                key={pct}
                                type="button"
                                disabled={sellingMint === h.mint || h.isFrozen}
                                onClick={() => void handleRealQuickSell(h.mint, h.symbol, pct)}
                                className="trn-tag trn-tag-down cursor-pointer px-2 py-0.5 text-[10px] disabled:opacity-35"
                              >
                                {sellingMint === h.mint ? "..." : `${pct}%`}
                              </button>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </section>

      {/* KPI Strip */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <div className="trn-panel p-3.5">
          <div className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Open Paper / Real</div>
          <div className="trn-mono mt-1 text-base font-bold text-[var(--trn-ink)]">
            {data.stats.openPaperCount} / {data.stats.openRealCount}
          </div>
        </div>
        <div className="trn-panel p-3.5">
          <div className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Live Unrealized PnL</div>
          <div className={`trn-mono mt-1 text-base font-bold ${totalUnrealizedIdr >= 0 ? "text-[var(--trn-up)]" : "text-[var(--trn-down)]"}`}>
            {maskValue(fmtIdrCompact(totalUnrealizedIdr), stealthMode)}
          </div>
        </div>
        <div className="trn-panel p-3.5">
          <div className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Win-Rate</div>
          <div className="trn-mono mt-1 text-base font-bold text-[var(--trn-up)]">{data.stats.winRatePct}%</div>
        </div>
        <div className="trn-panel p-3.5">
          <div className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Paper Realized</div>
          <div className={`trn-mono mt-1 text-base font-bold ${data.stats.totalPaperPnlIdr >= 0 ? "text-[var(--trn-up)]" : "text-[var(--trn-down)]"}`}>
            {maskValue(fmtIdrCompact(data.stats.totalPaperPnlIdr), stealthMode)}
          </div>
        </div>
        <div className="trn-panel p-3.5">
          <div className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Loss-Cap Tersisa</div>
          <div className="trn-mono mt-1 text-base font-bold text-[var(--trn-warn)]">
            {maskValue(fmtIdrCompact(data.degenRisk.lossCapRemainingIdr), stealthMode)}
          </div>
        </div>
        <div className="trn-panel p-3.5">
          <div className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Est. Pajak PMK 68</div>
          <div className="trn-mono mt-1 text-base font-bold text-[var(--trn-ink)]">
            {maskValue(fmtIdrCompact(taxEst.totalDefiTax), stealthMode)}
          </div>
          <div className="text-[10px] text-[var(--trn-ink-dim)]">{taxEst.realCount} real TX</div>
        </div>
      </section>

      {/* Finance OS Profit-Skimming + AI Behavioral Coach + CSV Tax Export + Panic Flatten */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <form onSubmit={handleProfitSkim} className="trn-panel p-4 space-y-3 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="trn-display text-xs font-bold uppercase tracking-wider text-[var(--trn-ink)]">
              Profit-Skimming ke Finance OS (SN097)
            </h2>
            <button
              type="button"
              onClick={() => void switchPortal("finance", "/as/finance-os/dompet")}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--trn-accent)] hover:underline"
            >
              Finance OS <ExternalLink className="h-3 w-3" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <select
              aria-label="Pilih Kantong Finance OS"
              value={skimPocketId}
              onChange={(e) => setSkimPocketId(e.target.value)}
              className="trn-input h-9 px-2.5 text-xs"
            >
              {data.pockets.length === 0 ? (
                <option value="">Belum ada kantong Finance OS</option>
              ) : (
                data.pockets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({maskValue(fmtIdrCompact(p.current_idr), stealthMode)})
                  </option>
                ))
              )}
            </select>
            <input
              type="number"
              min={10_000}
              step={50_000}
              value={skimAmountIdr}
              onChange={(e) => setSkimAmountIdr(Number(e.target.value) || 0)}
              aria-label="Nominal profit (IDR)"
              className="trn-input trn-mono h-9 px-2.5 text-xs"
            />
            <button
              type="submit"
              disabled={skimBusy || !skimPocketId}
              className="trn-btn-buy inline-flex h-9 items-center justify-center gap-1.5 px-3 text-xs disabled:opacity-40"
            >
              {skimBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Amankan Profit
            </button>
          </div>
        </form>

        <div className="trn-panel p-4 space-y-2.5 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="trn-display text-xs font-bold uppercase tracking-wider text-[var(--trn-ink)]">
              9Router AI Trade Coach, Pajak &amp; Panic Flatten
            </h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={coachBusy}
                onClick={() => void handleRunCoach()}
                className="trn-btn-primary inline-flex h-8 items-center gap-1.5 px-3 text-xs"
              >
                {coachBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                Audit AI Coach
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="trn-btn-subtle inline-flex h-8 items-center gap-1 px-3 text-xs font-semibold"
              >
                <Download className="h-3.5 w-3.5" /> CSV Pajak
              </button>
              <button
                type="button"
                disabled={flattenBusy || data.stats.openPaperCount === 0}
                onClick={() => void handlePanicFlatten()}
                className="trn-tag trn-tag-down h-8 cursor-pointer px-3 text-xs disabled:opacity-40"
              >
                {flattenBusy ? "..." : `Flatten Paper (${data.stats.openPaperCount})`}
              </button>
            </div>
          </div>

          {coachText ? (
            <div className="trn-card p-3 text-xs whitespace-pre-wrap leading-relaxed text-[var(--trn-ink)]">
              {coachText}
            </div>
          ) : (
            <p className="text-xs text-[var(--trn-ink-muted)]">
              Estimasi PMK 68/2022 (DeFi): PPh Final 0.2% ({maskValue(fmtIdrCompact(taxEst.pphDefi), stealthMode)}) + PPN 0.22% ({maskValue(fmtIdrCompact(taxEst.ppnDefi), stealthMode)}) atas volume real {maskValue(fmtIdrCompact(taxEst.realVolIdr), stealthMode)}.
            </p>
          )}
        </div>
      </section>

      {/* Open & Closed Positions Tables */}
      <section className="trn-panel overflow-hidden">
        <div className="trn-surface-bar flex items-center justify-between border-b border-[var(--trn-border)] px-4 py-2.5">
          <h2 className="trn-display text-xs font-bold text-[var(--trn-ink)]">Posisi Tercatat Terbuka ({openTrades.length})</h2>
          <span className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">JUPITER PRICE v3 LIVE</span>
        </div>

        <div tabIndex={0} role="region" aria-label="Tabel posisi terbuka" className="trn-scroll-x">
          <table className="w-full min-w-[900px] text-left text-xs">
            <thead className="trn-surface-bar border-b border-[var(--trn-border)] text-[10px] uppercase text-[var(--trn-ink-dim)]">
              <tr>
                <th className="px-3 py-2">Token</th>
                <th className="px-3 py-2">Mode</th>
                <th className="px-3 py-2 text-right">Entry USD</th>
                <th className="px-3 py-2 text-right">Mark Live USD</th>
                <th className="px-3 py-2 text-right">Unrealized PnL</th>
                <th className="px-3 py-2 text-right">Size</th>
                <th className="px-3 py-2 text-right">TP1 / SL</th>
                <th className="px-3 py-2 text-right">Aksi Tutup</th>
              </tr>
            </thead>
            <tbody className="trn-mono divide-y divide-[var(--trn-border)]">
              {openTrades.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-3 py-8 text-center font-sans text-[var(--trn-ink-dim)]">
                    Tidak ada posisi tercatat terbuka saat ini.
                  </td>
                </tr>
              ) : (
                openTrades.map((t) => {
                  const markPx = data.livePricesUsd[t.token_address] ?? null;
                  const livePnlPct =
                    markPx && t.entry_price_usd > 0 ? ((markPx - t.entry_price_usd) / t.entry_price_usd) * 100 : null;
                  const livePnlIdr = livePnlPct !== null ? Math.round((t.size_idr * livePnlPct) / 100) : null;
                  const txHref = t.tx_signature
                    ? safeExternalHref(`https://solscan.io/tx/${encodeURIComponent(t.tx_signature)}`)
                    : null;

                  return (
                    <tr key={t.id} className="hover:bg-[var(--trn-row-hover)]">
                      <td className="px-3 py-2">
                        <button type="button" onClick={() => openTokenInspector(t.chain as any, t.token_address)} className="text-left hover:text-[var(--trn-accent)]">
                          <div className="font-bold text-[var(--trn-ink)]">${t.token_symbol}</div>
                          <div className="text-[10px] text-[var(--trn-ink-dim)]">{t.chain.toUpperCase()} | {shortAddr(t.token_address)}</div>
                        </button>
                        {txHref && (
                          <a href={txHref} target="_blank" rel="noopener noreferrer" className="ml-2 text-[10px] text-[var(--trn-accent)] hover:underline">
                            TX
                          </a>
                        )}
                      </td>
                      <td className="px-3 py-2 uppercase">
                        <span className={`trn-tag ${t.mode === "paper" ? "trn-tag-accent" : "trn-tag-up"}`}>{t.mode}</span>
                      </td>
                      <td className="px-3 py-2 text-right text-[var(--trn-ink-muted)]">{fmtPriceUsd(t.entry_price_usd)}</td>
                      <td className="px-3 py-2 text-right text-[var(--trn-ink)]">{markPx ? fmtPriceUsd(markPx) : "N/A"}</td>
                      <td className={`px-3 py-2 text-right font-bold ${livePnlPct === null ? "text-[var(--trn-ink-dim)]" : livePnlPct >= 0 ? "text-[var(--trn-up)]" : "text-[var(--trn-down)]"}`}>
                        {livePnlPct !== null && livePnlIdr !== null
                          ? maskValue(`${fmtPct(livePnlPct)} (${fmtIdrCompact(livePnlIdr)})`, stealthMode)
                          : "N/A"}
                      </td>
                      <td className="px-3 py-2 text-right text-[var(--trn-ink)]">{maskValue(fmtIdrCompact(t.size_idr), stealthMode)}</td>
                      <td className="px-3 py-2 text-right">
                        <span className="text-[var(--trn-up)]">+{t.tp1_pct}%</span> / <span className="text-[var(--trn-down)]">-{t.sl_pct}%</span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          {markPx && livePnlPct !== null && (
                            <button type="button" disabled={closingId === t.id} onClick={() => void handleClosePosition(t, markPx, livePnlPct, "live_mark_close")} className="trn-btn-primary px-2.5 py-0.5 text-[10px]">
                              Tutup Mark
                            </button>
                          )}
                          <button type="button" disabled={closingId === t.id} onClick={() => void handleClosePosition(t, t.entry_price_usd * (1 + t.tp1_pct / 100), t.tp1_pct, "disciplined_tp")} className="trn-btn-buy px-2 py-0.5 text-[10px]">
                            TP
                          </button>
                          <button type="button" disabled={closingId === t.id} onClick={() => void handleClosePosition(t, t.entry_price_usd * (1 - t.sl_pct / 100), -t.sl_pct, "disciplined_sl")} className="trn-tag trn-tag-down cursor-pointer px-2 py-0.5 text-[10px]">
                            SL
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {closedTrades.length > 0 && (
        <section className="trn-panel overflow-hidden">
          <div className="trn-surface-bar border-b border-[var(--trn-border)] px-4 py-2.5 text-xs font-bold text-[var(--trn-ink)]">
            Riwayat Posisi Ditutup ({closedTrades.length})
          </div>
          <div tabIndex={0} role="region" aria-label="Riwayat posisi ditutup" className="trn-scroll-x">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="trn-surface-bar border-b border-[var(--trn-border)] text-[10px] uppercase text-[var(--trn-ink-dim)]">
                <tr>
                  <th className="px-3 py-2">Token</th>
                  <th className="px-3 py-2">Mode</th>
                  <th className="px-3 py-2 text-right">Ukuran</th>
                  <th className="px-3 py-2 text-right">Realized PnL</th>
                  <th className="px-3 py-2">Tag</th>
                </tr>
              </thead>
              <tbody className="trn-mono divide-y divide-[var(--trn-border)]">
                {closedTrades.slice(0, 25).map((t) => (
                  <tr key={t.id} className="hover:bg-[var(--trn-row-hover)]">
                    <td className="px-3 py-2 font-bold text-[var(--trn-ink)]">${t.token_symbol}</td>
                    <td className="px-3 py-2 uppercase text-[var(--trn-ink-muted)]">{t.mode}</td>
                    <td className="px-3 py-2 text-right text-[var(--trn-ink-muted)]">{maskValue(fmtIdrCompact(t.size_idr), stealthMode)}</td>
                    <td className={`px-3 py-2 text-right font-bold ${t.realized_pnl_idr >= 0 ? "text-[var(--trn-up)]" : "text-[var(--trn-down)]"}`}>
                      {maskValue(`${t.realized_pnl_idr >= 0 ? "+" : ""}${fmtIdrCompact(t.realized_pnl_idr)}`, stealthMode)}
                    </td>
                    <td className="px-3 py-2 font-sans text-[11px] text-[var(--trn-ink-dim)]">{t.mistake_tag ?? "N/A"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
