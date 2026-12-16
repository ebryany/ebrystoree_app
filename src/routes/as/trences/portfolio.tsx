import { useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertOctagon,
  ArrowUpRight,
  Briefcase,
  CheckCircle2,
  Landmark,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";

import { usePortalSwitch } from "@/components/security/portal-switcher";
import { fmtIdrCompact, fmtPriceUsd, useTrences } from "@/components/trences/trences-context";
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

  const handleClosePosition = async (trade: TrencesTradeRow, pnlPct: number) => {
    setClosingId(trade.id);
    try {
      const exitPrice = trade.entry_price_usd * (1 + pnlPct / 100);
      const realizedPnlIdr = Math.round((trade.size_idr * pnlPct) / 100);
      const res = await tradeFn({
        data: {
          action: "close",
          id: trade.id,
          exitPriceUsd: Math.max(exitPrice, 1e-12),
          realizedPnlIdr,
          status: pnlPct > 0 ? "closed_tp" : pnlPct < 0 ? "closed_sl" : "closed_manual",
          mistakeTag: pnlPct >= 0 ? "disciplined_tp" : "disciplined_sl",
        },
      });
      if (res.ok) {
        toast.success(`Posisi $${trade.token_symbol} ditutup (${pnlPct >= 0 ? "+" : ""}${pnlPct}%).`);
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
        toast.success(`Panic Flatten-All (SN069): ${res.closedCount} posisi Paper ditutup.`);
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
          `Rp${Math.round(skimAmountIdr).toLocaleString("id-ID")} berhasil diamankan ke Kantong Finance OS!`,
        );
        await refresh();
      } else {
        toast.error(res.error);
      }
    } finally {
      setSkimBusy(false);
    }
  };

  const openTrades = data.trades.filter((t) => t.status === "open");
  const closedTrades = data.trades.filter((t) => t.status !== "open");

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <div className="trn-panel p-3">
          <div className="text-[10px] uppercase tracking-wider text-[var(--trn-ink-dim)]">
            Open Paper / Real
          </div>
          <div className="trn-mono mt-1 text-lg font-extrabold text-white">
            {data.stats.openPaperCount} / {data.stats.openRealCount}
          </div>
        </div>
        <div className="trn-panel p-3">
          <div className="text-[10px] uppercase tracking-wider text-[var(--trn-ink-dim)]">Win-Rate</div>
          <div className="trn-mono mt-1 text-lg font-extrabold text-emerald-400">
            {data.stats.winRatePct}%
          </div>
          <div className="text-[10px] text-[var(--trn-ink-dim)]">{data.stats.closedCount} closed</div>
        </div>
        <div className="trn-panel p-3">
          <div className="text-[10px] uppercase tracking-wider text-[var(--trn-ink-dim)]">Paper PnL</div>
          <div
            className={`trn-mono mt-1 text-lg font-extrabold ${
              data.stats.totalPaperPnlIdr >= 0 ? "text-emerald-400" : "text-red-400"
            }`}
          >
            {fmtIdrCompact(data.stats.totalPaperPnlIdr)}
          </div>
        </div>
        <div className="trn-panel p-3">
          <div className="text-[10px] uppercase tracking-wider text-[var(--trn-ink-dim)]">Real PnL</div>
          <div
            className={`trn-mono mt-1 text-lg font-extrabold ${
              data.stats.totalRealPnlIdr >= 0 ? "text-emerald-400" : "text-red-400"
            }`}
          >
            {fmtIdrCompact(data.stats.totalRealPnlIdr)}
          </div>
        </div>
        <div className="trn-panel p-3">
          <div className="text-[10px] uppercase tracking-wider text-[var(--trn-ink-dim)]">
            Loss-Cap Tersisa
          </div>
          <div className="trn-mono mt-1 text-lg font-extrabold text-amber-300">
            {fmtIdrCompact(data.degenRisk.lossCapRemainingIdr)}
          </div>
        </div>
        <div className="trn-panel p-3">
          <div className="text-[10px] uppercase tracking-wider text-[var(--trn-ink-dim)]">
            Rug Diblokir
          </div>
          <div className="trn-mono mt-1 text-lg font-extrabold text-[var(--trn-cyan)]">
            {data.stats.blockedAntiRugCount}
          </div>
        </div>
      </section>

      {/* Finance OS Profit-Skimming Bridge (SN097) + Panic Flatten-All (SN069) */}
      <section className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <form onSubmit={handleProfitSkim} className="trn-panel p-4 space-y-3 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Landmark className="h-4 w-4 text-amber-300" />
              <h2 className="text-sm font-bold text-white">
                Jembatan Profit-Skimming → Brankas Finance OS (SN097)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void switchPortal("finance", "/as/finance-os/dompet")}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--trn-cyan)] hover:underline"
            >
              Buka as-finance-system <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="text-xs text-[var(--trn-ink-muted)]">
            Amankan 50% profit trading koin micin langsung ke Kantong Tabungan / Dana Darurat di Brankas Finance OS
            agar keuntungan nyata tidak tergerus kembali ke pasar berisiko tinggi.
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <select
              aria-label="Pilih Kantong Finance OS"
              value={skimPocketId}
              onChange={(e) => setSkimPocketId(e.target.value)}
              className="h-9 rounded-md border border-[var(--trn-border-strong)] bg-black/60 px-2.5 text-xs text-white"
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
              className="trn-mono h-9 rounded-md border border-[var(--trn-border-strong)] bg-black/60 px-3 text-xs text-white"
            />

            <button
              type="submit"
              disabled={skimBusy || !skimPocketId}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-emerald-500 px-3 text-xs font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              {skimBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              Amankan ke Finance OS
            </button>
          </div>
        </form>

        <div className="trn-panel p-4 flex flex-col justify-between gap-3 lg:col-span-4">
          <div>
            <div className="flex items-center gap-2 text-red-400">
              <AlertOctagon className="h-4 w-4" />
              <h2 className="text-sm font-bold">Emergency Panic Flatten-All (SN069)</h2>
            </div>
            <p className="mt-1 text-xs text-[var(--trn-ink-muted)]">
              Tutup seluruh posisi Paper aktif dalam 1 klik saat terjadi koreksi mendadak SOL/BTC atau untuk mereset sesi lab.
            </p>
          </div>
          <button
            type="button"
            disabled={flattenBusy || data.stats.openPaperCount === 0}
            onClick={() => void handlePanicFlatten()}
            className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-md border border-red-500/40 bg-red-500/15 px-3 text-xs font-bold text-red-300 hover:bg-red-500/25 disabled:opacity-40"
          >
            {flattenBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <AlertOctagon className="h-3.5 w-3.5" />}
            Flatten Semua Posisi Paper ({data.stats.openPaperCount})
          </button>
        </div>
      </section>

      {/* Open Positions Table */}
      <section className="trn-panel p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Briefcase className="h-4 w-4 text-[var(--trn-cyan)]" />
            <h2 className="text-sm font-bold text-white">Posisi Terbuka ({openTrades.length})</h2>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
            <ShieldCheck className="h-3.5 w-3.5" /> Disiplin TP1 Moonbag &amp; Hard SL
          </span>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="Tabel posisi trading terbuka"
          className="trn-scroll-table rounded-lg border border-[var(--trn-border)]"
        >
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="bg-white/5 text-[10px] uppercase tracking-wider text-[var(--trn-ink-muted)]">
              <tr>
                <th className="px-3 py-2">Token</th>
                <th className="px-3 py-2">Mode</th>
                <th className="px-3 py-2 text-right">Entry USD</th>
                <th className="px-3 py-2 text-right">Ukuran</th>
                <th className="px-3 py-2 text-right">TP1 / SL</th>
                <th className="px-3 py-2 text-right">Anti-Rug</th>
                <th className="px-3 py-2 text-right">Simulasi Tutup Cepat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {openTrades.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-[var(--trn-ink-dim)]">
                    Tidak ada posisi terbuka saat ini. Buka posisi dari halaman Pulse atau jalankan Auto-Sniper Scan.
                  </td>
                </tr>
              ) : (
                openTrades.map((t) => (
                  <tr key={t.id} className="hover:bg-white/5">
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => openTokenInspector(t.chain as any, t.token_address)}
                        className="text-left hover:text-[var(--trn-cyan)]"
                      >
                        <div className="trn-mono font-bold text-white">${t.token_symbol}</div>
                        <div className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">
                          {t.chain.toUpperCase()} • {t.token_address.slice(0, 6)}…{t.token_address.slice(-4)}
                        </div>
                      </button>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`trn-mono rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                          t.mode === "paper" ? "trn-pill-cyan" : "trn-pill-amber"
                        }`}
                      >
                        {t.mode}
                      </span>
                    </td>
                    <td className="trn-mono px-3 py-2.5 text-right text-white">
                      {fmtPriceUsd(t.entry_price_usd)}
                    </td>
                    <td className="trn-mono px-3 py-2.5 text-right text-slate-200">
                      {fmtIdrCompact(t.size_idr)}
                    </td>
                    <td className="trn-mono px-3 py-2.5 text-right">
                      <span className="text-emerald-400">+{t.tp1_pct}%</span> /{" "}
                      <span className="text-red-400">-{t.sl_pct}%</span>
                    </td>
                    <td className="trn-mono px-3 py-2.5 text-right text-emerald-400">
                      {t.anti_rug_score}/100
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={closingId === t.id}
                          onClick={() => void handleClosePosition(t, t.tp1_pct)}
                          className="trn-mono rounded bg-emerald-500/20 px-2 py-1 text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/30"
                        >
                          TP +{t.tp1_pct}%
                        </button>
                        <button
                          type="button"
                          disabled={closingId === t.id}
                          onClick={() => void handleClosePosition(t, 0)}
                          className="trn-mono rounded bg-white/10 px-2 py-1 text-[10px] font-bold text-slate-200 hover:bg-white/15"
                        >
                          BE 0%
                        </button>
                        <button
                          type="button"
                          disabled={closingId === t.id}
                          onClick={() => void handleClosePosition(t, -t.sl_pct)}
                          className="trn-mono rounded bg-red-500/20 px-2 py-1 text-[10px] font-bold text-red-300 hover:bg-red-500/30"
                        >
                          SL -{t.sl_pct}%
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Closed History */}
      {closedTrades.length > 0 && (
        <section className="trn-panel p-4 space-y-2">
          <h2 className="text-sm font-bold text-white">Riwayat Posisi Ditutup ({closedTrades.length})</h2>
          <div
            tabIndex={0}
            role="region"
            aria-label="Riwayat posisi ditutup"
            className="trn-scroll-table rounded-lg border border-[var(--trn-border)]"
          >
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="bg-white/5 text-[10px] uppercase tracking-wider text-[var(--trn-ink-muted)]">
                <tr>
                  <th className="px-3 py-2">Token</th>
                  <th className="px-3 py-2">Mode</th>
                  <th className="px-3 py-2 text-right">Ukuran</th>
                  <th className="px-3 py-2 text-right">Realized PnL</th>
                  <th className="px-3 py-2">Tag Disiplin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {closedTrades.slice(0, 25).map((t) => (
                  <tr key={t.id}>
                    <td className="trn-mono px-3 py-2 font-bold text-white">${t.token_symbol}</td>
                    <td className="trn-mono px-3 py-2 uppercase text-[var(--trn-ink-muted)]">{t.mode}</td>
                    <td className="trn-mono px-3 py-2 text-right text-slate-300">{fmtIdrCompact(t.size_idr)}</td>
                    <td
                      className={`trn-mono px-3 py-2 text-right font-bold ${
                        t.realized_pnl_idr >= 0 ? "text-emerald-400" : "text-red-400"
                      }`}
                    >
                      {t.realized_pnl_idr >= 0 ? "+" : ""}
                      {fmtIdrCompact(t.realized_pnl_idr)}
                    </td>
                    <td className="px-3 py-2 text-[11px] text-[var(--trn-ink-dim)]">{t.mistake_tag ?? "—"}</td>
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
