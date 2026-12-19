import { useMemo, useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Loader2, Search } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import {
  estimateSolSizeIdr,
  fmtAgeShort,
  fmtCompactUsd,
  fmtPct,
  useTrences,
} from "@/components/trences/trences-context";
import type { PulseTokenRow } from "@/lib/owner-finance-web3.server";
import { executeOwnerCryptoTradeAction } from "@/lib/owner-finance.functions";
import { runTrencesAutoSniperScan } from "@/lib/trences.functions";

export const Route = createFileRoute("/as/trences/")({
  component: TrencesPulsePage,
});

function TrencesPulsePage() {
  const { data, chain, quickBuySol, openTokenInspector, refresh } = useTrences();
  const runScanFn = useServerFn(runTrencesAutoSniperScan);
  const tradeFn = useServerFn(executeOwnerCryptoTradeAction);

  const [caQuery, setCaQuery] = useState("");
  const [filterText, setFilterText] = useState("");
  const [minLiqFilter, setMinLiqFilter] = useState<number>(0);
  const [pausedCol, setPausedCol] = useState<string | null>(null);
  const [scanBusy, setScanBusy] = useState(false);
  const [quickBuyBusyAddr, setQuickBuyBusyAddr] = useState<string | null>(null);
  const [lastScanResults, setLastScanResults] = useState<
    Array<{
      symbol: string;
      tokenAddress: string;
      decision: string;
      sniperScore: number;
      safetyScore: number;
      summary: string;
    }>
  >([]);

  const handleCaInspect = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = caQuery.trim();
    if (cleaned.length < 20) {
      toast.error("Tempel alamat kontrak (CA) valid terlebih dahulu.");
      return;
    }
    openTokenInspector(chain, cleaned);
  };

  const handleRunAutoSniper = async () => {
    setScanBusy(true);
    try {
      const res = await runScanFn({
        data: {
          chain,
          maxCandidates: 5,
          autoExecutePaper: data.activeProfile.execution_mode === "paper_auto",
        },
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setLastScanResults(
        res.results.map((r) => ({
          symbol: r.token.symbol,
          tokenAddress: r.token.tokenAddress,
          decision: r.evaluation.decision,
          sniperScore: r.evaluation.sniperScore,
          safetyScore: r.evaluation.safetyScore,
          summary: r.evaluation.summary,
        })),
      );
      toast.success(
        `Auto-Sniper 100-Rule selesai: ${res.scannedCount} dipindai, ${res.snipedCount} lulus, ${res.blockedCount} diblokir anti-rug.`,
      );
      await refresh();
    } finally {
      setScanBusy(false);
    }
  };

  const handleInstantPaperBuy = async (t: PulseTokenRow) => {
    setQuickBuyBusyAddr(t.tokenAddress);
    try {
      const sizeIdr = estimateSolSizeIdr(quickBuySol, data.ticker.solUsd);
      const res = await tradeFn({
        data: {
          action: "open",
          mode: "paper",
          chain: t.chain,
          tokenAddress: t.tokenAddress,
          symbol: t.symbol,
          entryPriceUsd: Math.max(t.priceUsd, 1e-12),
          sizeSol: quickBuySol,
          sizeIdr,
          tp1Pct: data.activeProfile.tp1_pct,
          tp2Pct: data.activeProfile.tp2_pct,
          slPct: -Math.abs(data.activeProfile.sl_pct),
          trailingSlPct: data.activeProfile.trailing_sl_pct,
          safetyScoreAtEntry: t.safety?.safetyScore ?? 70,
          note: "Pulse 1-Click Quick-Buy",
        },
      });
      if (res.ok) {
        toast.success(`Paper Quick-Buy ${quickBuySol} SOL untuk $${t.symbol} dibuka.`);
        await refresh();
      } else {
        toast.error(res.error);
      }
    } finally {
      setQuickBuyBusyAddr(null);
    }
  };

  const filterList = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return (list: PulseTokenRow[]) =>
      list.filter((t) => {
        if (t.liquidityUsd < minLiqFilter) return false;
        if (!q) return true;
        return (
          t.symbol.toLowerCase().includes(q) ||
          t.name.toLowerCase().includes(q) ||
          t.tokenAddress.toLowerCase().includes(q)
        );
      });
  }, [filterText, minLiqFilter]);

  const newPairs = useMemo(() => filterList(data.pulse.newPairs), [filterList, data.pulse.newPairs]);
  const finalStretch = useMemo(
    () => filterList(data.pulse.finalStretch),
    [filterList, data.pulse.finalStretch],
  );
  const migrated = useMemo(() => filterList(data.pulse.migrated), [filterList, data.pulse.migrated]);

  const activeRulesCount = 100 - (data.activeProfile.rules_config?.disabledRules?.length ?? 0);

  return (
    <div className="space-y-3">
      {/* Command Strip: Instant CA Audit + Pulse Filters + Auto-Sniper Scan */}
      <section className="trn-panel p-2.5">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <form onSubmit={handleCaInspect} className="flex flex-1 items-center gap-1.5 max-w-2xl">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--trn-ink-dim)]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={caQuery}
                onChange={(e) => setCaQuery(e.target.value)}
                placeholder="Tempel Contract Address (CA) untuk audit 100-Rule, Live Tape & Top Holders..."
                aria-label="Contract Address untuk inspeksi instan"
                className="trn-input trn-mono h-8 w-full pl-8 pr-2.5 text-xs"
              />
            </div>
            <button type="submit" className="trn-btn-subtle h-8 shrink-0 px-3 text-xs font-semibold">
              Audit CA
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="search"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Saring ticker..."
              aria-label="Saring ticker di Pulse"
              className="trn-input h-8 w-36 px-2.5 text-xs"
            />
            <select
              aria-label="Filter likuiditas minimum"
              value={minLiqFilter}
              onChange={(e) => setMinLiqFilter(Number(e.target.value))}
              className="trn-input trn-mono h-8 px-2 text-xs"
            >
              <option value={0}>Liq: Semua</option>
              <option value={5000}>Liq &gt;= $5K</option>
              <option value={15000}>Liq &gt;= $15K</option>
              <option value={50000}>Liq &gt;= $50K</option>
            </select>

            <button
              type="button"
              disabled={scanBusy}
              onClick={() => void handleRunAutoSniper()}
              className="trn-btn-primary inline-flex h-8 items-center gap-1.5 px-3 text-xs disabled:opacity-50"
            >
              {scanBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{scanBusy ? "Memindai..." : `Run Auto-Sniper (${activeRulesCount}/100)`}</span>
            </button>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--trn-border)] pt-2 text-[11px] text-[var(--trn-ink-muted)]">
          <div className="trn-mono flex flex-wrap items-center gap-3">
            <span>
              PROFIL: <strong className="text-[var(--trn-ink)]">{data.activeProfile.name}</strong>
            </span>
            <span className="text-[var(--trn-up)]">
              {data.activeProfile.execution_mode === "paper_auto" ? "PAPER AUTO" : "GUIDED NON-CUSTODIAL"}
            </span>
            <span>
              TP1 +{data.activeProfile.tp1_pct}% / SL -{data.activeProfile.sl_pct}% / TRAIL -
              {data.activeProfile.trailing_sl_pct}%
            </span>
            <span>MIN SCORE {data.activeProfile.min_sniper_score}</span>
          </div>

          <div className="trn-mono flex items-center gap-3">
            <span className="text-[var(--trn-down)]">BLOCKED: {data.stats.blockedAntiRugCount}</span>
            <span className="text-[var(--trn-up)]">SNIPED: {data.stats.snipedCount}</span>
            <Link to="/as/trences/sniper" className="text-[var(--trn-accent)] hover:underline">
              Konfigurasi 100 Rules
            </Link>
          </div>
        </div>
      </section>

      {/* Last Scan Summary Strip */}
      {lastScanResults.length > 0 && (
        <section className="trn-panel p-2.5">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-semibold text-[var(--trn-ink)]">Hasil Siklus Auto-Sniper Terakhir</span>
            <button
              type="button"
              onClick={() => setLastScanResults([])}
              className="text-[11px] text-[var(--trn-ink-dim)] hover:text-[var(--trn-ink)]"
            >
              Tutup
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-5">
            {lastScanResults.map((r) => (
              <button
                key={r.tokenAddress}
                type="button"
                onClick={() => openTokenInspector(chain, r.tokenAddress)}
                className="trn-card p-2 text-left"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="trn-mono text-xs font-bold text-[var(--trn-ink)]">${r.symbol}</span>
                  <span
                    className={`trn-tag trn-mono ${
                      r.decision === "SNIPED_PAPER" || r.decision === "QUEUED_NON_CUSTODIAL"
                        ? "trn-tag-up"
                        : r.decision === "BLOCKED_ANTI_RUG"
                          ? "trn-tag-down"
                          : "trn-tag-warn"
                    }`}
                  >
                    {r.decision === "SNIPED_PAPER"
                      ? "SNIPED"
                      : r.decision === "BLOCKED_ANTI_RUG"
                        ? "BLOCKED"
                        : r.decision}
                  </span>
                </div>
                <div className="trn-mono mt-1 text-[10px] text-[var(--trn-ink-muted)]">
                  Sniper {r.sniperScore} | Safety {r.safetyScore}
                </div>
                <p className="mt-1 line-clamp-2 text-[10px] text-[var(--trn-ink-dim)]">{r.summary}</p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Dense 3-Column Axiom Trenches */}
      <section aria-label="Pulse 3-Column Trenches" className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <PulseColumn
          id="new_pairs"
          title="New Pairs"
          subtitle="Pump.fun & peluncuran awal"
          tokens={newPairs}
          paused={pausedCol === "new_pairs"}
          onHoverChange={(h) => setPausedCol(h ? "new_pairs" : null)}
          quickBuySol={quickBuySol}
          quickBuyBusyAddr={quickBuyBusyAddr}
          onInspect={(t) => openTokenInspector(t.chain, t.tokenAddress)}
          onQuickBuy={(t) => void handleInstantPaperBuy(t)}
        />
        <PulseColumn
          id="final_stretch"
          title="Final Stretch"
          subtitle="Kurva bonding 75% - 99%"
          tokens={finalStretch}
          paused={pausedCol === "final_stretch"}
          onHoverChange={(h) => setPausedCol(h ? "final_stretch" : null)}
          quickBuySol={quickBuySol}
          quickBuyBusyAddr={quickBuyBusyAddr}
          onInspect={(t) => openTokenInspector(t.chain, t.tokenAddress)}
          onQuickBuy={(t) => void handleInstantPaperBuy(t)}
        />
        <PulseColumn
          id="migrated"
          title="Migrated"
          subtitle="Graduated PumpSwap / Raydium / DEX"
          tokens={migrated}
          paused={pausedCol === "migrated"}
          onHoverChange={(h) => setPausedCol(h ? "migrated" : null)}
          quickBuySol={quickBuySol}
          quickBuyBusyAddr={quickBuyBusyAddr}
          onInspect={(t) => openTokenInspector(t.chain, t.tokenAddress)}
          onQuickBuy={(t) => void handleInstantPaperBuy(t)}
        />
      </section>
    </div>
  );
}

function PulseColumn({
  id,
  title,
  subtitle,
  tokens,
  paused,
  onHoverChange,
  quickBuySol,
  quickBuyBusyAddr,
  onInspect,
  onQuickBuy,
}: {
  id: string;
  title: string;
  subtitle: string;
  tokens: PulseTokenRow[];
  paused: boolean;
  onHoverChange: (hovered: boolean) => void;
  quickBuySol: number;
  quickBuyBusyAddr: string | null;
  onInspect: (token: PulseTokenRow) => void;
  onQuickBuy: (token: PulseTokenRow) => void;
}) {
  return (
    <div
      className="trn-column overflow-hidden"
      onMouseEnter={() => onHoverChange(true)}
      onMouseLeave={() => onHoverChange(false)}
    >
      <div className="trn-surface-bar flex items-center justify-between border-b border-[var(--trn-border)] px-3 py-2">
        <div>
          <h2 className="trn-display text-xs font-bold text-[var(--trn-ink)]">{title}</h2>
          <p className="text-[10px] text-[var(--trn-ink-dim)]">{subtitle}</p>
        </div>
        <div className="trn-mono flex items-center gap-2 text-[10px]">
          <span className="text-[var(--trn-ink-muted)]">{tokens.length}</span>
          <span className={paused ? "text-[var(--trn-warn)]" : "text-[var(--trn-up)]"}>
            {paused ? "PAUSED" : "LIVE"}
          </span>
        </div>
      </div>

      <div className="trn-scroll flex-1 divide-y divide-[var(--trn-border)] overflow-y-auto max-h-[calc(100vh-230px)]">
        {tokens.length === 0 ? (
          <div className="flex h-40 items-center justify-center px-4 text-center text-xs text-[var(--trn-ink-dim)]">
            Belum ada pasangan di kolom {title} untuk filter aktif.
          </div>
        ) : (
          tokens.map((t) => {
            const total5m = Math.max(1, t.buys5m + t.sells5m);
            const buyPct = Math.round((t.buys5m / total5m) * 100);
            const up = t.priceChange5mPct >= 0;
            const busy = quickBuyBusyAddr === t.tokenAddress;

            return (
              <div key={`${id}-${t.tokenAddress}`} className="trn-row px-3 py-2.5">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onInspect(t)}
                    className="flex min-w-0 flex-1 items-start gap-2 text-left"
                  >
                    {t.imageUrl ? (
                      <img
                        src={t.imageUrl}
                        alt={t.symbol}
                        width={34}
                        height={34}
                        loading="lazy"
                        className="h-8 w-8 shrink-0 rounded border border-[var(--trn-border-strong)] object-cover"
                      />
                    ) : (
                      <span className="trn-mono grid h-8 w-8 shrink-0 place-items-center rounded border border-[var(--trn-border-strong)] bg-[var(--trn-elevated)] text-[10px] font-bold text-[var(--trn-ink-muted)]">
                        {t.symbol.slice(0, 2).toUpperCase()}
                      </span>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="trn-mono truncate text-xs font-bold text-[var(--trn-ink)]">
                          {t.symbol}
                        </span>
                        <span className="truncate text-[11px] text-[var(--trn-ink-dim)]">{t.name}</span>
                      </div>
                      <div className="trn-mono mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-[var(--trn-ink-dim)]">
                        <span className="text-[var(--trn-up)]">{fmtAgeShort(t.ageMinutes)}</span>
                        <span className="uppercase">{t.dexId}</span>
                        {t.bondingCurvePct !== null && (
                          <span className="text-[var(--trn-warn)]">BC {t.bondingCurvePct}%</span>
                        )}
                      </div>
                    </div>
                  </button>

                  <div className="trn-mono shrink-0 text-right">
                    <div className="text-xs font-bold text-[var(--trn-ink)]">
                      <span className="mr-1 text-[10px] font-normal text-[var(--trn-ink-dim)]">MC</span>
                      {fmtCompactUsd(t.marketCapUsd)}
                    </div>
                    <div className="text-[10px] text-[var(--trn-ink-muted)]">
                      V {fmtCompactUsd(t.volume1hUsd)} | L {fmtCompactUsd(t.liquidityUsd)}
                    </div>
                  </div>
                </div>

                <div className="mt-2 flex items-center justify-between gap-2">
                  <div className="trn-mono flex min-w-0 items-center gap-2 text-[10px]">
                    <span className={up ? "font-bold text-[var(--trn-up)]" : "font-bold text-[var(--trn-down)]"}>
                      {fmtPct(t.priceChange5mPct)}
                    </span>
                    <div
                      className="flex h-1 w-12 overflow-hidden rounded bg-[var(--trn-down)]/40"
                      title={`Buy ${t.buys5m} vs Sell ${t.sells5m} (5m)`}
                    >
                      <div
                        className="h-full bg-[var(--trn-up)]"
                        style={{ width: `${Math.min(100, Math.max(5, buyPct))}%` }}
                      />
                    </div>
                    <span className="text-[var(--trn-ink-dim)]">
                      {t.buys5m}B/{t.sells5m}S
                    </span>
                    <button
                      type="button"
                      aria-label={`Salin CA ${t.symbol}`}
                      onClick={() => {
                        void navigator.clipboard?.writeText(t.tokenAddress);
                        toast.success(`CA $${t.symbol} disalin.`);
                      }}
                      className="text-[var(--trn-ink-dim)] hover:text-[var(--trn-ink)]"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onInspect(t)}
                      className="trn-btn-subtle px-2 py-0.5 text-[10px] font-semibold"
                    >
                      Audit
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onQuickBuy(t)}
                      className="trn-btn-buy trn-mono px-2 py-0.5 text-[10px]"
                    >
                      {busy ? "..." : `${quickBuySol} SOL`}
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
