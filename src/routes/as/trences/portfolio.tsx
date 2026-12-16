import { useMemo, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { usePortalSwitch } from "@/components/security/portal-switcher";
import {
  fmtIdrCompact,
  fmtPct,
  fmtPriceUsd,
  shortAddr,
  useTrences,
} from "@/components/trences/trences-context";
import { executeOwnerCryptoTradeAction } from "@/lib/owner-finance.functions";
import {
  flattenTrencesPaperPositions,
  skimTrencesProfitToFinanceOs,
  type TrencesTradeRow,
} from "@/lib/trences.functions";

export const Route = createFileRoute("/as/trences/portfolio")({
  component: TrencesPortfolioPage,
});

function TrencesPortfolioPage() {
  const { data, openTokenInspector, refresh } = useTrences();
  const { switchPortal } = usePortalSwitch();
  const tradeFn = useServerFn(executeOwnerCryptoTradeAction);
  const flattenFn = useServerFn(flattenTrencesPaperPositions);
  const skimFn = useServerFn(skimTrencesProfitToFinanceOs);

  const [closingId, setClosingId] = useState<string | null>(null);
  const [flattenBusy, setFlattenBusy] = useState(false);
  const [skimPocketId, setSkimPocketId] = useState<string>(data.pockets[0]?.id ?? "");
  const [skimAmountIdr, setSkimAmountIdr] = useState<number>(250_000);
  const [skimBusy, setSkimBusy] = useState(false);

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
          note: "Profit Skimming dari Trenches Terminal (SN097)",
        },
      });
      if (res.ok) {
        toast.success(
          `Rp${Math.round(skimAmountIdr).toLocaleString("id-ID")} berhasil diamankan ke Kantong Finance OS.`,
        );
        await refresh();
      } else {
        toast.error(res.error);
      }
    } finally {
      setSkimBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* KPI Strip with Live Mark-to-Market Unrealized PnL */}
      <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-6">
        <div className="trn-panel p-3">
          <div className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Open Paper / Real</div>
          <div className="trn-mono mt-1 text-base font-bold text-[var(--trn-ink)]">
            {data.stats.openPaperCount} / {data.stats.openRealCount}
          </div>
        </div>
        <div className="trn-panel p-3">
          <div className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Live Unrealized PnL</div>
          <div
            className={`trn-mono mt-1 text-base font-bold ${
              totalUnrealizedIdr >= 0 ? "text-[var(--trn-up)]" : "text-[var(--trn-down)]"
            }`}
          >
            {fmtIdrCompact(totalUnrealizedIdr)}
          </div>
          <div className="text-[10px] text-[var(--trn-ink-dim)]">Jupiter Price v3</div>
        </div>
        <div className="trn-panel p-3">
          <div className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Win-Rate</div>
          <div className="trn-mono mt-1 text-base font-bold text-[var(--trn-up)]">
            {data.stats.winRatePct}%
          </div>
          <div className="text-[10px] text-[var(--trn-ink-dim)]">{data.stats.closedCount} closed</div>
        </div>
        <div className="trn-panel p-3">
          <div className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Paper Realized PnL</div>
          <div
            className={`trn-mono mt-1 text-base font-bold ${
              data.stats.totalPaperPnlIdr >= 0 ? "text-[var(--trn-up)]" : "text-[var(--trn-down)]"
            }`}
          >
            {fmtIdrCompact(data.stats.totalPaperPnlIdr)}
          </div>
        </div>
        <div className="trn-panel p-3">
          <div className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Loss-Cap Tersisa</div>
          <div className="trn-mono mt-1 text-base font-bold text-[var(--trn-warn)]">
            {fmtIdrCompact(data.degenRisk.lossCapRemainingIdr)}
          </div>
        </div>
        <div className="trn-panel p-3">
          <div className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Rug Diblokir</div>
          <div className="trn-mono mt-1 text-base font-bold text-[var(--trn-accent)]">
            {data.stats.blockedAntiRugCount}
          </div>
        </div>
      </section>

      {/* Finance OS Profit-Skimming Bridge (SN097) + Panic Flatten-All (SN069) */}
      <section className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <form onSubmit={handleProfitSkim} className="trn-panel p-3.5 space-y-2.5 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-xs font-bold uppercase tracking-wider text-[var(--trn-ink)]">
              Profit-Skimming Bridge ke Brankas Finance OS (SN097)
            </h1>
            <button
              type="button"
              onClick={() => void switchPortal("finance", "/as/finance-os/dompet")}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--trn-accent)] hover:underline"
            >
              Buka as-finance-system <ExternalLink className="h-3 w-3" />
            </button>
          </div>
          <p className="text-xs text-[var(--trn-ink-muted)]">
            Pindahkan 50% profit trading langsung ke Kantong Tabungan atau Dana Darurat di Brankas Finance OS.
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <select
              aria-label="Pilih Kantong Finance OS"
              value={skimPocketId}
              onChange={(e) => setSkimPocketId(e.target.value)}
              className="trn-input h-8 px-2 text-xs"
            >
              {data.pockets.length === 0 ? (
                <option value="">Belum ada kantong Finance OS</option>
              ) : (
                data.pockets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({fmtIdrCompact(p.current_idr)})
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
              aria-label="Nominal profit yang diamankan (IDR)"
              className="trn-input trn-mono h-8 px-2.5 text-xs"
            />

            <button
              type="submit"
              disabled={skimBusy || !skimPocketId}
              className="trn-btn-buy inline-flex h-8 items-center justify-center gap-1.5 px-3 text-xs disabled:opacity-40"
            >
              {skimBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Amankan ke Finance OS
            </button>
          </div>
        </form>

        <div className="trn-panel p-3.5 flex flex-col justify-between gap-2.5 lg:col-span-4">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--trn-down)]">
              Emergency Panic Flatten-All (SN069)
            </h2>
            <p className="mt-1 text-xs text-[var(--trn-ink-muted)]">
              Tutup seluruh posisi Paper aktif secara serentak menggunakan harga mark Jupiter live saat ini.
            </p>
          </div>
          <button
            type="button"
            disabled={flattenBusy || data.stats.openPaperCount === 0}
            onClick={() => void handlePanicFlatten()}
            className="trn-tag trn-tag-down flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 text-xs font-bold disabled:opacity-40"
          >
            {flattenBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Flatten Semua Paper ({data.stats.openPaperCount})
          </button>
        </div>
      </section>

      {/* Open Positions Table with LIVE Jupiter Price v3 Mark-to-Market */}
      <section className="trn-panel overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--trn-border)] bg-[#0b0e14] px-3 py-2">
          <h2 className="text-xs font-bold text-[var(--trn-ink)]">
            Posisi Terbuka ({openTrades.length})
          </h2>
          <span className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">
            MARK-TO-MARKET: JUPITER PRICE v3 LIVE
          </span>
        </div>

        <div tabIndex={0} role="region" aria-label="Tabel posisi terbuka" className="trn-scroll-x">
          <table className="w-full min-w-[900px] text-left text-xs">
            <thead className="bg-[#0b0e14] border-b border-[var(--trn-border)] text-[10px] uppercase text-[var(--trn-ink-dim)]">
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
                    Tidak ada posisi terbuka saat ini. Buka posisi dari Pulse, Discover, atau Auto-Sniper Scan.
                  </td>
                </tr>
              ) : (
                openTrades.map((t) => {
                  const markPx = data.livePricesUsd[t.token_address] ?? null;
                  const livePnlPct =
                    markPx && t.entry_price_usd > 0
                      ? ((markPx - t.entry_price_usd) / t.entry_price_usd) * 100
                      : null;
                  const livePnlIdr =
                    livePnlPct !== null ? Math.round((t.size_idr * livePnlPct) / 100) : null;

                  return (
                    <tr key={t.id} className="hover:bg-[var(--trn-row-hover)]">
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => openTokenInspector(t.chain as any, t.token_address)}
                          className="text-left hover:text-[var(--trn-accent)]"
                        >
                          <div className="font-bold text-[var(--trn-ink)]">${t.token_symbol}</div>
                          <div className="text-[10px] text-[var(--trn-ink-dim)]">
                            {t.chain.toUpperCase()} | {shortAddr(t.token_address)}
                          </div>
                        </button>
                      </td>
                      <td className="px-3 py-2 uppercase">
                        <span className={`trn-tag ${t.mode === "paper" ? "trn-tag-accent" : "trn-tag-warn"}`}>
                          {t.mode}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right text-[var(--trn-ink-muted)]">
                        {fmtPriceUsd(t.entry_price_usd)}
                      </td>
                      <td className="px-3 py-2 text-right text-[var(--trn-ink)]">
                        {markPx ? fmtPriceUsd(markPx) : "N/A"}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-bold ${
                          livePnlPct === null
                            ? "text-[var(--trn-ink-dim)]"
                            : livePnlPct >= 0
                              ? "text-[var(--trn-up)]"
                              : "text-[var(--trn-down)]"
                        }`}
                      >
                        {livePnlPct !== null && livePnlIdr !== null
                          ? `${fmtPct(livePnlPct)} (${fmtIdrCompact(livePnlIdr)})`
                          : "N/A"}
                      </td>
                      <td className="px-3 py-2 text-right text-[var(--trn-ink)]">{fmtIdrCompact(t.size_idr)}</td>
                      <td className="px-3 py-2 text-right">
                        <span className="text-[var(--trn-up)]">+{t.tp1_pct}%</span> /{" "}
                        <span className="text-[var(--trn-down)]">-{t.sl_pct}%</span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          {markPx && livePnlPct !== null && (
                            <button
                              type="button"
                              disabled={closingId === t.id}
                              onClick={() =>
                                void handleClosePosition(t, markPx, livePnlPct, "live_mark_close")
                              }
                              className="trn-btn-primary px-2 py-0.5 text-[10px]"
                            >
                              Tutup Mark
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={closingId === t.id}
                            onClick={() =>
                              void handleClosePosition(
                                t,
                                t.entry_price_usd * (1 + t.tp1_pct / 100),
                                t.tp1_pct,
                                "disciplined_tp",
                              )
                            }
                            className="trn-btn-buy px-1.5 py-0.5 text-[10px]"
                          >
                            TP
                          </button>
                          <button
                            type="button"
                            disabled={closingId === t.id}
                            onClick={() =>
                              void handleClosePosition(
                                t,
                                t.entry_price_usd * (1 - t.sl_pct / 100),
                                -t.sl_pct,
                                "disciplined_sl",
                              )
                            }
                            className="trn-tag trn-tag-down cursor-pointer px-1.5 py-0.5 text-[10px]"
                          >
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

      {/* Closed History */}
      {closedTrades.length > 0 && (
        <section className="trn-panel overflow-hidden">
          <div className="border-b border-[var(--trn-border)] bg-[#0b0e14] px-3 py-2 text-xs font-bold text-[var(--trn-ink)]">
            Riwayat Posisi Ditutup ({closedTrades.length})
          </div>
          <div tabIndex={0} role="region" aria-label="Riwayat posisi ditutup" className="trn-scroll-x">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="bg-[#0b0e14] border-b border-[var(--trn-border)] text-[10px] uppercase text-[var(--trn-ink-dim)]">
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
                    <td className="px-3 py-2 text-right text-[var(--trn-ink-muted)]">{fmtIdrCompact(t.size_idr)}</td>
                    <td
                      className={`px-3 py-2 text-right font-bold ${
                        t.realized_pnl_idr >= 0 ? "text-[var(--trn-up)]" : "text-[var(--trn-down)]"
                      }`}
                    >
                      {t.realized_pnl_idr >= 0 ? "+" : ""}
                      {fmtIdrCompact(t.realized_pnl_idr)}
                    </td>
                    <td className="px-3 py-2 font-sans text-[11px] text-[var(--trn-ink-dim)]">
                      {t.mistake_tag ?? "N/A"}
                    </td>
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
