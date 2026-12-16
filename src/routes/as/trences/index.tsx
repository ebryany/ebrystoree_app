import { useMemo, useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  CheckCircle2,
  Copy,
  Crosshair,
  Flame,
  Loader2,
  Pause,
  Play,
  Rocket,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import { toast } from "sonner";

import {
  fmtAgeShort,
  fmtCompactUsd,
  useTrences,
} from "@/components/trences/trences-context";
import type { PulseTokenRow } from "@/lib/owner-finance-web3.server";
import { executeOwnerCryptoTradeAction } from "@/lib/owner-finance.functions";
import { runTrencesAutoSniperScan } from "@/lib/trences.functions";

export const Route = createFileRoute("/as/trences/")({
  component: TrencesPulsePage,
});

const SOL_IDR_EST = 2_750_000;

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
      const sizeIdr = Math.max(25_000, Math.round(quickBuySol * SOL_IDR_EST));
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
          note: "Axiom Pulse 1-Click Quick-Buy",
        },
      });
      if (res.ok) {
        toast.success(`⚡ Paper Quick-Buy ${quickBuySol} SOL → $${t.symbol} dibuka!`);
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

  const activeRulesCount =
    100 - (data.activeProfile.rules_config?.disabledRules?.length ?? 0);

  return (
    <div className="space-y-3">
      {/* Axiom Top Action Strip: Instant CA Sniper Bar + Quick Filters + Auto-Sniper Trigger */}
      <section className="trn-panel p-3">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <form onSubmit={handleCaInspect} className="flex flex-1 items-center gap-2 max-w-2xl">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--trn-ink-dim)]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={caQuery}
                onChange={(e) => setCaQuery(e.target.value)}
                placeholder="Tempel Contract Address (CA) Pump.fun / Solana / Base untuk audit 100-Rule Anti-Rug..."
                aria-label="Contract Address untuk inspeksi instan"
                className="trn-mono h-9 w-full rounded-lg border border-[var(--trn-border-strong)] bg-black/50 pl-8 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-[var(--trn-cyan)] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--trn-border-strong)] bg-white/8 px-3 text-xs font-semibold text-white hover:bg-white/15"
            >
              Audit CA
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Saring ticker..."
              aria-label="Saring ticker di Pulse"
              className="h-9 w-36 rounded-lg border border-[var(--trn-border)] bg-black/40 px-2.5 text-xs text-white placeholder:text-slate-500"
            />
            <select
              aria-label="Filter likuiditas minimum"
              value={minLiqFilter}
              onChange={(e) => setMinLiqFilter(Number(e.target.value))}
              className="trn-mono h-9 rounded-lg border border-[var(--trn-border)] bg-black/60 px-2.5 text-xs text-white"
            >
              <option value={0}>Liq: Semua</option>
              <option value={5000}>Liq ≥ $5K</option>
              <option value={15000}>Liq ≥ $15K</option>
              <option value={50000}>Liq ≥ $50K</option>
            </select>

            <button
              type="button"
              disabled={scanBusy}
              onClick={() => void handleRunAutoSniper()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 text-xs font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              {scanBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Crosshair className="h-3.5 w-3.5" />
              )}
              <span>
                {scanBusy
                  ? "Memindai 100 Rules..."
                  : `Auto-Sniper Scan (${activeRulesCount}/100)`}
              </span>
            </button>
          </div>
        </div>

        {/* Active Sniper Profile Telemetry Bar */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--trn-border)] pt-2 text-[11px] text-[var(--trn-ink-muted)]">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              Profil Aktif:{" "}
              <strong className="text-white">{data.activeProfile.name}</strong>
            </span>
            <span className="trn-mono text-emerald-400">
              Mode: {data.activeProfile.execution_mode === "paper_auto" ? "PAPER AUTO-SNIPER" : "GUIDED NON-CUSTODIAL"}
            </span>
            <span className="trn-mono">
              TP1 +{data.activeProfile.tp1_pct}% • SL -{data.activeProfile.sl_pct}% • Trail -{data.activeProfile.trailing_sl_pct}%
            </span>
            <span className="trn-mono text-amber-300">
              Min Score ≥ {data.activeProfile.min_sniper_score}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="trn-mono text-red-400">
              Rug Diblokir: {data.stats.blockedAntiRugCount}
            </span>
            <span className="trn-mono text-emerald-400">
              Sniped: {data.stats.snipedCount}
            </span>
            <Link
              to="/as/trences/sniper"
              className="font-semibold text-[var(--trn-cyan)] hover:underline"
            >
              Atur 100 Fitur Sniper →
            </Link>
          </div>
        </div>
      </section>

      {/* Live Auto-Sniper Scan Result Strip (if just executed) */}
      {lastScanResults.length > 0 && (
        <section className="trn-panel p-3">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-bold text-white">
              Hasil Siklus Auto-Sniper 100-Rule Terakhir
            </span>
            <button
              type="button"
              onClick={() => setLastScanResults([])}
              className="text-[11px] text-[var(--trn-ink-dim)] hover:text-white"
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
                className="trn-card p-2.5 text-left"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="trn-mono text-xs font-bold text-white">${r.symbol}</span>
                  <span
                    className={`trn-mono rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      r.decision === "SNIPED_PAPER" || r.decision === "QUEUED_NON_CUSTODIAL"
                        ? "trn-pill-green"
                        : r.decision === "BLOCKED_ANTI_RUG"
                          ? "trn-pill-red"
                          : "trn-pill-amber"
                    }`}
                  >
                    {r.decision === "SNIPED_PAPER"
                      ? "SNIPED"
                      : r.decision === "BLOCKED_ANTI_RUG"
                        ? "RUG BLOCK"
                        : r.decision}
                  </span>
                </div>
                <div className="trn-mono mt-1 text-[10px] text-[var(--trn-ink-muted)]">
                  Sniper {r.sniperScore} • Safety {r.safetyScore}
                </div>
                <p className="mt-1 line-clamp-2 text-[10px] text-[var(--trn-ink-dim)]">{r.summary}</p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Authentic Axiom.trade 3-Column Pulse Trenches */}
      <section aria-label="Axiom Pulse 3-Column Trenches" className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <PulseTrenchColumn
          id="new_pairs"
          title="New Pairs"
          subtitle="Pump.fun & peluncuran awal"
          icon={<Sparkles className="h-3.5 w-3.5 text-sky-400" />}
          tokens={newPairs}
          paused={pausedCol === "new_pairs"}
          onHoverChange={(h) => setPausedCol(h ? "new_pairs" : null)}
          quickBuySol={quickBuySol}
          quickBuyBusyAddr={quickBuyBusyAddr}
          onInspect={(t) => openTokenInspector(t.chain, t.tokenAddress)}
          onQuickBuy={(t) => void handleInstantPaperBuy(t)}
        />
        <PulseTrenchColumn
          id="final_stretch"
          title="Final Stretch"
          subtitle="Kurva Pump.fun 75%–99%"
          icon={<Flame className="h-3.5 w-3.5 text-amber-400" />}
          tokens={finalStretch}
          paused={pausedCol === "final_stretch"}
          onHoverChange={(h) => setPausedCol(h ? "final_stretch" : null)}
          quickBuySol={quickBuySol}
          quickBuyBusyAddr={quickBuyBusyAddr}
          onInspect={(t) => openTokenInspector(t.chain, t.tokenAddress)}
          onQuickBuy={(t) => void handleInstantPaperBuy(t)}
        />
        <PulseTrenchColumn
          id="migrated"
          title="Migrated"
          subtitle="Graduated PumpSwap / Raydium / DEX"
          icon={<Rocket className="h-3.5 w-3.5 text-emerald-400" />}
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

function PulseTrenchColumn({
  id,
  title,
  subtitle,
  icon,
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
  icon: React.ReactNode;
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
      className="trn-column"
      onMouseEnter={() => onHoverChange(true)}
      onMouseLeave={() => onHoverChange(false)}
    >
      {/* Column Sticky Header */}
      <div className="flex items-center justify-between border-b border-[var(--trn-border)] px-3 py-2.5">
        <div className="flex items-center gap-2">
          {icon}
          <div>
            <h2 className="text-xs font-bold text-white leading-none">{title}</h2>
            <p className="mt-0.5 text-[10px] text-[var(--trn-ink-dim)]">{subtitle}</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="trn-mono rounded bg-white/8 px-1.5 py-0.5 text-[10px] font-bold text-[var(--trn-ink-muted)]">
            {tokens.length}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
              paused ? "trn-pill-amber" : "trn-pill-green"
            }`}
          >
            {paused ? <Pause className="h-2.5 w-2.5" /> : <Play className="h-2.5 w-2.5" />}
            {paused ? "Paused" : "Live"}
          </span>
        </div>
      </div>

      {/* Token Cards */}
      <div className="flex-1 space-y-2 overflow-y-auto p-2.5 max-h-[calc(100vh-235px)]">
        {tokens.length === 0 ? (
          <div className="flex h-40 flex-col items-center justify-center text-center text-xs text-[var(--trn-ink-dim)]">
            <span>Belum ada pasangan di kolom {title} untuk filter ini.</span>
          </div>
        ) : (
          tokens.map((t) => {
            const total5m = Math.max(1, t.buys5m + t.sells5m);
            const buyPct = Math.round((t.buys5m / total5m) * 100);
            const up = t.priceChange5mPct >= 0;
            const busy = quickBuyBusyAddr === t.tokenAddress;

            return (
              <div key={`${id}-${t.tokenAddress}`} className="trn-card p-2.5">
                <div className="flex items-start justify-between gap-2">
                  {/* Left: Avatar + Ticker + Age + DEX */}
                  <button
                    type="button"
                    onClick={() => onInspect(t)}
                    className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                  >
                    {t.imageUrl ? (
                      <img
                        src={t.imageUrl}
                        alt={t.symbol}
                        width={38}
                        height={38}
                        loading="lazy"
                        className="h-9 w-9 shrink-0 rounded-lg border border-white/15 object-cover"
                      />
                    ) : (
                      <span className="trn-mono grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-white/15 bg-white/5 text-xs font-bold text-[var(--trn-cyan)]">
                        {t.symbol.slice(0, 2).toUpperCase()}
                      </span>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="trn-mono truncate text-xs font-extrabold text-white">
                          {t.symbol}
                        </span>
                        <span className="truncate text-[11px] text-[var(--trn-ink-dim)]">
                          {t.name}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="trn-mono font-semibold text-emerald-400">
                          {fmtAgeShort(t.ageMinutes)}
                        </span>
                        <span className="rounded bg-white/8 px-1 py-0.25 uppercase text-[var(--trn-ink-muted)]">
                          {t.dexId}
                        </span>
                        {t.bondingCurvePct !== null && (
                          <span className="trn-mono text-amber-300">
                            BC {t.bondingCurvePct}%
                          </span>
                        )}
                      </div>
                    </div>
                  </button>

                  {/* Right: Axiom Compact MC / V / L */}
                  <div className="shrink-0 text-right">
                    <div className="trn-mono text-xs font-bold text-white">
                      <span className="mr-1 text-[10px] font-normal text-[var(--trn-ink-dim)]">MC</span>
                      {fmtCompactUsd(t.marketCapUsd)}
                    </div>
                    <div className="trn-mono text-[10px] text-[var(--trn-ink-muted)]">
                      <span className="text-[var(--trn-ink-dim)]">V</span> {fmtCompactUsd(t.volume1hUsd)} •{" "}
                      <span className="text-[var(--trn-ink-dim)]">L</span> {fmtCompactUsd(t.liquidityUsd)}
                    </div>
                  </div>
                </div>

                {/* Micro Buy/Sell Pressure Bar + Quick Actions */}
                <div className="mt-2 flex items-center justify-between gap-2 pt-1.5 border-t border-white/5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`trn-mono text-[10px] font-bold ${
                        up ? "text-emerald-400" : "text-red-400"
                      }`}
                    >
                      {up ? "+" : ""}
                      {t.priceChange5mPct.toFixed(1)}%
                    </span>
                    <div
                      className="flex h-1.5 w-14 overflow-hidden rounded-full bg-red-500/40"
                      title={`Buy ${t.buys5m} vs Sell ${t.sells5m} (5m)`}
                    >
                      <div
                        className="h-full bg-emerald-400"
                        style={{ width: `${Math.min(100, Math.max(5, buyPct))}%` }}
                      />
                    </div>
                    <span className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">
                      {t.buys5m}B/{t.sells5m}S
                    </span>
                    <button
                      type="button"
                      aria-label={`Salin CA ${t.symbol}`}
                      onClick={() => {
                        void navigator.clipboard?.writeText(t.tokenAddress);
                        toast.success(`CA $${t.symbol} disalin.`);
                      }}
                      className="rounded p-0.5 text-[var(--trn-ink-dim)] hover:bg-white/10 hover:text-white"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onInspect(t)}
                      className="inline-flex items-center gap-1 rounded border border-white/10 bg-white/5 px-2 py-1 text-[10px] font-semibold text-slate-200 hover:bg-white/12"
                    >
                      {t.safety?.hardBlocked ? (
                        <ShieldAlert className="h-3 w-3 text-red-400" />
                      ) : (
                        <ShieldCheck className="h-3 w-3 text-emerald-400" />
                      )}
                      Audit
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onQuickBuy(t)}
                      className="trn-quick-btn trn-mono inline-flex items-center gap-1 rounded px-2 py-1 text-[10px] font-bold"
                    >
                      {busy ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Zap className="h-3 w-3" />
                      )}
                      {quickBuySol}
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
