import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, RefreshCw, Search } from "lucide-react";

import { fmtCompactUsd, fmtPriceUsd, shortAddr, useTrences } from "@/components/trences/trences-context";
import type { DefiYieldPoolRow } from "@/lib/trences-apis.server";
import { getTrencesStakingAndPegFn, getTrencesYieldPoolsFn } from "@/lib/trences.functions";

export const Route = createFileRoute("/as/trences/yield")({
  component: TrencesYieldPage,
});

type YieldChain = "Solana" | "Base" | "BSC" | "Ethereum" | "All";

function TrencesYieldPage() {
  const { openTokenInspector } = useTrences();
  const fetchYieldFn = useServerFn(getTrencesYieldPoolsFn);
  const fetchStakePegFn = useServerFn(getTrencesStakingAndPegFn);

  const [chainFilter, setChainFilter] = useState<YieldChain>("Solana");
  const [stableOnly, setStableOnly] = useState(false);
  const [noIlOnly, setNoIlOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<"tvlUsd" | "apy">("tvlUsd");
  const [depositUsd, setDepositUsd] = useState(1000);
  const [selectedPool, setSelectedPool] = useState<DefiYieldPoolRow | null>(null);

  const { data: res, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["trences-yield", chainFilter],
    queryFn: () => fetchYieldFn({ data: { chainFilter } }),
    staleTime: 120_000,
  });

  const { data: pegRes } = useQuery({
    queryKey: ["trences-stake-peg"],
    queryFn: () => fetchStakePegFn(),
    staleTime: 60_000,
  });

  const pools = useMemo(() => {
    const raw = res && res.ok ? res.pools : [];
    const q = search.trim().toLowerCase();
    return raw
      .filter((p) => {
        if (stableOnly && !p.stablecoin) return false;
        if (noIlOnly && p.ilRisk.toLowerCase() !== "no") return false;
        if (!q) return true;
        return p.project.toLowerCase().includes(q) || p.symbol.toLowerCase().includes(q);
      })
      .sort((a, b) => b[sortBy] - a[sortBy]);
  }, [res, stableOnly, noIlOnly, search, sortBy]);

  const activePool = selectedPool ?? pools[0] ?? null;
  const annualYieldUsd = activePool ? (depositUsd * activePool.apy) / 100 : 0;
  const monthlyYieldUsd = annualYieldUsd / 12;
  const dailyYieldUsd = annualYieldUsd / 365;
  const overview = pegRes && pegRes.ok ? pegRes.overview : null;

  return (
    <div className="space-y-4">
      {/* Live Solana LST Peg, Stablecoin De-Peg Monitor & Validator Health Strip */}
      {overview && (
        <section className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="trn-panel p-3.5 space-y-2 lg:col-span-5">
            <div className="flex items-center justify-between text-xs">
              <span className="trn-display font-bold text-[var(--trn-ink)]">Solana LST &amp; JLP Peg Monitor</span>
              <span className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">Jupiter Price v3</span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {overview.lstTokens.map((l) => (
                <button
                  key={l.symbol}
                  type="button"
                  onClick={() => openTokenInspector("solana", l.mint)}
                  className="trn-card p-2 text-left"
                >
                  <div className="trn-mono text-[11px] font-bold text-[var(--trn-ink)]">{l.symbol}</div>
                  <div className="trn-mono text-xs font-bold text-[var(--trn-up)]">{fmtPriceUsd(l.priceUsd)}</div>
                  <div className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">{l.ratioToSol}x SOL</div>
                </button>
              ))}
            </div>
          </div>

          <div className="trn-panel p-3.5 space-y-2 lg:col-span-4">
            <div className="flex items-center justify-between text-xs">
              <span className="trn-display font-bold text-[var(--trn-ink)]">Stablecoin De-Peg Guard</span>
              <span className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">Batas 0.5%</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {overview.stablecoins.map((s) => (
                <div key={s.symbol} className="trn-card p-2 text-xs">
                  <div className="trn-mono font-bold text-[var(--trn-ink)]">{s.symbol}</div>
                  <div className="trn-mono text-[11px] text-[var(--trn-ink-muted)]">${s.priceUsd.toFixed(4)}</div>
                  <span className={`trn-tag trn-mono mt-1 ${s.depegAlert ? "trn-tag-down" : "trn-tag-up"}`}>
                    {s.depegAlert ? `DEPEG ${s.deviationPct}%` : "PEGGED"}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="trn-panel p-3.5 space-y-2 lg:col-span-3">
            <div className="trn-display text-xs font-bold text-[var(--trn-ink)]">Solana Validators Live</div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="trn-card p-2">
                <div className="text-[10px] text-[var(--trn-ink-dim)]">Aktif</div>
                <div className="trn-mono text-sm font-extrabold text-[var(--trn-up)]">
                  {overview.activeValidatorsCount.toLocaleString("en-US")}
                </div>
              </div>
              <div className="trn-card p-2">
                <div className="text-[10px] text-[var(--trn-ink-dim)]">Delinquent</div>
                <div className="trn-mono text-sm font-extrabold text-[var(--trn-warn)]">
                  {overview.delinquentValidatorsCount}
                </div>
              </div>
            </div>
            {overview.topValidators[0] && (
              <div className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">
                Top &lt;=5% fee: {shortAddr(overview.topValidators[0].votePubkey)} ({overview.topValidators[0].commission}%)
              </div>
            )}
          </div>
        </section>
      )}

      {/* Header + Filter Controls */}
      <section className="trn-panel p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="trn-display text-sm font-bold text-[var(--trn-ink)]">
              DeFi Staking &amp; Yield Pools
            </h1>
            <span className="trn-tag trn-tag-accent trn-mono">DEFILLAMA LIVE (TVL &gt;= $500K)</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(["Solana", "Base", "BSC", "Ethereum", "All"] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setChainFilter(c)}
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  chainFilter === c
                    ? "bg-[var(--trn-pill-bg)] text-[var(--trn-pill-fg)]"
                    : "trn-btn-subtle text-[var(--trn-ink-muted)]"
                }`}
              >
                {c}
              </button>
            ))}
            <button
              type="button"
              onClick={() => void refetch()}
              aria-label="Segarkan data Yield DeFiLlama"
              className="trn-btn-subtle grid h-8 w-8 place-items-center text-[var(--trn-ink-muted)]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin text-[var(--trn-accent)]" : ""}`} />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--trn-border)] pt-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--trn-ink-dim)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari protokol (jito, kamino, drift)..."
                aria-label="Cari protokol yield"
                className="trn-input h-8 w-56 pl-8 pr-2.5 text-xs"
              />
            </div>

            <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--trn-ink-muted)]">
              <input type="checkbox" checked={stableOnly} onChange={(e) => setStableOnly(e.target.checked)} />
              Stablecoin Only
            </label>

            <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--trn-ink-muted)]">
              <input type="checkbox" checked={noIlOnly} onChange={(e) => setNoIlOnly(e.target.checked)} />
              Zero Impermanent Loss
            </label>
          </div>

          <div className="flex items-center gap-1.5 text-[11px]">
            <span className="text-[var(--trn-ink-dim)]">Urutkan:</span>
            <button
              type="button"
              onClick={() => setSortBy("tvlUsd")}
              className={`rounded-full px-2.5 py-1 font-semibold ${sortBy === "tvlUsd" ? "bg-[var(--trn-pill-bg)] text-[var(--trn-pill-fg)]" : "trn-btn-subtle"}`}
            >
              TVL Tertinggi
            </button>
            <button
              type="button"
              onClick={() => setSortBy("apy")}
              className={`rounded-full px-2.5 py-1 font-semibold ${sortBy === "apy" ? "bg-[var(--trn-pill-bg)] text-[var(--trn-pill-fg)]" : "trn-btn-subtle"}`}
            >
              APY Tertinggi
            </button>
          </div>
        </div>
      </section>

      {/* Main Split: Yield Table + Return Estimator */}
      <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="trn-panel overflow-hidden xl:col-span-9">
          <div tabIndex={0} role="region" aria-label="Tabel pool yield DeFiLlama" className="trn-scroll-x">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="trn-surface-bar border-b border-[var(--trn-border)] text-[10px] uppercase tracking-wider text-[var(--trn-ink-dim)]">
                <tr>
                  <th className="px-3 py-2">Protokol / Pool</th>
                  <th className="px-3 py-2">Chain</th>
                  <th className="px-3 py-2 text-right">TVL</th>
                  <th className="px-3 py-2 text-right">Total APY</th>
                  <th className="px-3 py-2 text-right">Base APY</th>
                  <th className="px-3 py-2 text-right">Reward APY</th>
                  <th className="px-3 py-2 text-right">Risiko IL</th>
                </tr>
              </thead>
              <tbody className="trn-mono divide-y divide-[var(--trn-border)]">
                {isLoading ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-12 text-center text-[var(--trn-ink-muted)]">
                      <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-[var(--trn-accent)]" />
                      Mengambil pool TVL dan APY live dari DeFiLlama...
                    </td>
                  </tr>
                ) : pools.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-10 text-center text-[var(--trn-ink-dim)]">
                      Tidak ada pool yang cocok untuk kriteria filter ini.
                    </td>
                  </tr>
                ) : (
                  pools.map((p) => {
                    const selected = activePool?.poolId === p.poolId;
                    return (
                      <tr
                        key={p.poolId}
                        onClick={() => setSelectedPool(p)}
                        className={`cursor-pointer ${
                          selected ? "bg-[var(--trn-accent-soft)]" : "hover:bg-[var(--trn-row-hover)]"
                        }`}
                      >
                        <td className="px-3 py-2">
                          <div className="font-bold text-[var(--trn-ink)]">{p.symbol}</div>
                          <div className="font-sans text-[10px] text-[var(--trn-ink-dim)]">{p.project}</div>
                        </td>
                        <td className="px-3 py-2 text-[var(--trn-ink-muted)]">{p.chain}</td>
                        <td className="px-3 py-2 text-right text-[var(--trn-ink)]">{fmtCompactUsd(p.tvlUsd)}</td>
                        <td className="px-3 py-2 text-right font-bold text-[var(--trn-up)]">{p.apy.toFixed(2)}%</td>
                        <td className="px-3 py-2 text-right text-[var(--trn-ink-muted)]">{p.apyBase.toFixed(2)}%</td>
                        <td className="px-3 py-2 text-right text-[var(--trn-ink-dim)]">{p.apyReward.toFixed(2)}%</td>
                        <td className="px-3 py-2 text-right uppercase">
                          <span className={p.ilRisk.toLowerCase() === "no" ? "font-bold text-[var(--trn-up)]" : "text-[var(--trn-warn)]"}>
                            {p.ilRisk}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        <aside className="trn-panel p-4 space-y-3 xl:col-span-3 h-fit">
          <div>
            <h2 className="trn-display text-xs font-bold uppercase tracking-wider text-[var(--trn-ink)]">
              Yield Simulator
            </h2>
            <p className="mt-0.5 text-[11px] text-[var(--trn-ink-muted)]">
              Klik baris pool untuk mensimulasikan imbal hasil parkir profit trading.
            </p>
          </div>

          {activePool ? (
            <>
              <div className="trn-card p-3 text-xs">
                <div className="trn-mono font-bold text-[var(--trn-ink)]">{activePool.symbol}</div>
                <div className="text-[11px] text-[var(--trn-ink-dim)]">
                  {activePool.project} ({activePool.chain})
                </div>
                <div className="trn-mono mt-1.5 text-sm font-extrabold text-[var(--trn-up)]">
                  {activePool.apy.toFixed(2)}% APY
                </div>
              </div>

              <label className="block space-y-1 text-xs">
                <span className="text-[11px] text-[var(--trn-ink-muted)]">Nominal Parkir Modal (USD)</span>
                <input
                  type="number"
                  min={10}
                  step={100}
                  value={depositUsd}
                  onChange={(e) => setDepositUsd(Math.max(0, Number(e.target.value) || 0))}
                  className="trn-input trn-mono h-8 w-full px-2.5 text-xs"
                />
              </label>

              <div className="trn-card p-3 space-y-1.5 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-[var(--trn-ink-dim)]">Est. Harian</span>
                  <span className="trn-mono font-semibold text-[var(--trn-up)]">+${dailyYieldUsd.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--trn-ink-dim)]">Est. Bulanan</span>
                  <span className="trn-mono font-semibold text-[var(--trn-up)]">+${monthlyYieldUsd.toFixed(2)}</span>
                </div>
                <div className="flex justify-between border-t border-[var(--trn-border)] pt-1.5">
                  <span className="text-[var(--trn-ink-muted)]">Est. Tahunan</span>
                  <span className="trn-mono font-bold text-[var(--trn-up)]">+${annualYieldUsd.toFixed(2)}</span>
                </div>
              </div>
            </>
          ) : (
            <p className="text-xs text-[var(--trn-ink-dim)]">Pilih pool untuk melihat simulasi return.</p>
          )}
        </aside>
      </section>
    </div>
  );
}
