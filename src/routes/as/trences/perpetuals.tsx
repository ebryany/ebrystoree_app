import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ExternalLink, Loader2, RefreshCw, Search } from "lucide-react";

import { fmtCompactUsd, fmtPct, fmtPriceUsd } from "@/components/trences/trences-context";
import { getTrencesPerpOrderbookFn, getTrencesPerpetualsFn } from "@/lib/trences.functions";
import { safeExternalHref } from "@/lib/utils";

export const Route = createFileRoute("/as/trences/perpetuals")({
  component: TrencesPerpetualsPage,
});

function TrencesPerpetualsPage() {
  const getPerpsFn = useServerFn(getTrencesPerpetualsFn);
  const getBookFn = useServerFn(getTrencesPerpOrderbookFn);

  const [selectedCoin, setSelectedCoin] = useState("SOL");
  const [search, setSearch] = useState("");
  const [side, setSide] = useState<"long" | "short">("long");
  const [collateralUsd, setCollateralUsd] = useState(250);
  const [leverage, setLeverage] = useState(5);
  const [tpPct, setTpPct] = useState(25);
  const [slPct, setSlPct] = useState(10);

  const {
    data: perpsRes,
    isLoading: perpsLoading,
    isFetching: perpsFetching,
    refetch: refetchPerps,
  } = useQuery({
    queryKey: ["trences-hl-perps"],
    queryFn: () => getPerpsFn(),
    staleTime: 15_000,
    refetchInterval: 25_000,
  });

  const {
    data: bookRes,
    isLoading: bookLoading,
    refetch: refetchBook,
  } = useQuery({
    queryKey: ["trences-hl-book", selectedCoin],
    queryFn: () => getBookFn({ data: { coin: selectedCoin } }),
    staleTime: 8_000,
    refetchInterval: 12_000,
  });

  const markets = perpsRes && perpsRes.ok ? perpsRes.markets : [];

  const filteredMarkets = useMemo(() => {
    const q = search.trim().toUpperCase();
    if (!q) return markets.slice(0, 60);
    return markets.filter((m) => m.coin.toUpperCase().includes(q)).slice(0, 60);
  }, [markets, search]);

  const activeMarket = useMemo(
    () => markets.find((m) => m.coin === selectedCoin) ?? markets[0] ?? null,
    [markets, selectedCoin],
  );

  const book = bookRes && bookRes.ok ? bookRes.detail : null;
  const maxLev = activeMarket?.maxLeverage ?? 20;
  const effectiveLev = Math.min(maxLev, Math.max(1, leverage));
  const notionalUsd = collateralUsd * effectiveLev;
  const markPx = activeMarket?.markPx ?? 0;
  const qtyCoins = markPx > 0 ? notionalUsd / markPx : 0;
  const maintenanceMarginRate = 0.005;
  const liqPrice =
    markPx > 0
      ? side === "long"
        ? markPx * Math.max(0.01, 1 - 1 / effectiveLev + maintenanceMarginRate)
        : markPx * (1 + 1 / effectiveLev - maintenanceMarginRate)
      : 0;
  const hourlyFundingUsd = activeMarket ? (notionalUsd * activeMarket.fundingHourlyPct) / 100 : 0;
  const estTpUsd = (notionalUsd * tpPct) / 100;
  const estSlUsd = (notionalUsd * slPct) / 100;

  const hlUrl = safeExternalHref(`https://app.hyperliquid.xyz/trade/${encodeURIComponent(activeMarket?.coin ?? "SOL")}`);

  return (
    <div className="space-y-3">
      {/* Selected Market Header Strip */}
      <section className="trn-panel px-3 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <div>
              <span className="trn-mono text-sm font-extrabold text-[var(--trn-ink)]">
                {activeMarket ? `${activeMarket.coin}-PERP` : "PERP"}
              </span>
              <span className="trn-tag trn-mono ml-2">HYPERLIQUID LIVE ({markets.length})</span>
            </div>

            {activeMarket && (
              <div className="trn-mono flex flex-wrap items-center gap-4 text-xs">
                <div>
                  <div className="text-[10px] text-[var(--trn-ink-dim)]">Mark Price</div>
                  <div className="font-bold text-[var(--trn-ink)]">{fmtPriceUsd(activeMarket.markPx)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--trn-ink-dim)]">24h Change</div>
                  <div className={activeMarket.change24hPct >= 0 ? "text-[var(--trn-up)]" : "text-[var(--trn-down)]"}>
                    {fmtPct(activeMarket.change24hPct, 2)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--trn-ink-dim)]">Funding / 1h</div>
                  <div className={activeMarket.fundingHourlyPct >= 0 ? "text-[var(--trn-up)]" : "text-[var(--trn-down)]"}>
                    {activeMarket.fundingHourlyPct.toFixed(4)}% ({activeMarket.fundingAnnualizedPct.toFixed(1)}% APR)
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--trn-ink-dim)]">Open Interest</div>
                  <div className="text-[var(--trn-ink)]">{fmtCompactUsd(activeMarket.openInterestUsd)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--trn-ink-dim)]">24h Volume</div>
                  <div className="text-[var(--trn-ink)]">{fmtCompactUsd(activeMarket.volume24hUsd)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--trn-ink-dim)]">Max Lev</div>
                  <div className="text-[var(--trn-ink)]">{activeMarket.maxLeverage}x</div>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            {hlUrl && (
              <a
                href={hlUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="trn-btn-subtle inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold"
              >
                Eksekusi di Hyperliquid <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <button
              type="button"
              onClick={() => {
                void refetchPerps();
                void refetchBook();
              }}
              aria-label="Segarkan data Hyperliquid"
              className="trn-btn-subtle grid h-8 w-8 place-items-center text-[var(--trn-ink-muted)]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${perpsFetching ? "animate-spin text-[var(--trn-accent)]" : ""}`} />
            </button>
          </div>
        </div>
      </section>

      {/* 3-Column Pro Perpetuals Desk */}
      <section className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        {/* Left: Live Market List */}
        <div className="trn-panel flex flex-col xl:col-span-3 max-h-[620px]">
          <div className="border-b border-[var(--trn-border)] p-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--trn-ink-dim)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari kontrak (BTC, SOL, HYPE)..."
                aria-label="Cari kontrak perpetual Hyperliquid"
                className="trn-input h-8 w-full pl-8 pr-2.5 text-xs"
              />
            </div>
          </div>

          <div className="trn-scroll flex-1 overflow-y-auto">
            {perpsLoading ? (
              <div className="py-12 text-center text-xs text-[var(--trn-ink-dim)]">
                <Loader2 className="mx-auto mb-2 h-4 w-4 animate-spin text-[var(--trn-accent)]" />
                Memuat 235 pasar Hyperliquid...
              </div>
            ) : (
              <table className="w-full text-left text-[11px]">
                <thead className="sticky top-0 bg-[#0b0e14] border-b border-[var(--trn-border)] text-[10px] uppercase text-[var(--trn-ink-dim)]">
                  <tr>
                    <th className="px-2.5 py-1.5">Pair</th>
                    <th className="px-2.5 py-1.5 text-right">Mark</th>
                    <th className="px-2.5 py-1.5 text-right">24h %</th>
                  </tr>
                </thead>
                <tbody className="trn-mono divide-y divide-[var(--trn-border)]">
                  {filteredMarkets.map((m) => {
                    const selected = m.coin === activeMarket?.coin;
                    return (
                      <tr
                        key={m.coin}
                        onClick={() => setSelectedCoin(m.coin)}
                        className={`cursor-pointer ${
                          selected ? "bg-[var(--trn-accent-soft)]" : "hover:bg-[var(--trn-row-hover)]"
                        }`}
                      >
                        <td className="px-2.5 py-1.5">
                          <div className="font-bold text-[var(--trn-ink)]">{m.coin}</div>
                          <div className="text-[10px] text-[var(--trn-ink-dim)]">
                            {m.maxLeverage}x | {fmtCompactUsd(m.volume24hUsd)}
                          </div>
                        </td>
                        <td className="px-2.5 py-1.5 text-right text-[var(--trn-ink)]">{fmtPriceUsd(m.markPx)}</td>
                        <td
                          className={`px-2.5 py-1.5 text-right font-semibold ${
                            m.change24hPct >= 0 ? "text-[var(--trn-up)]" : "text-[var(--trn-down)]"
                          }`}
                        >
                          {fmtPct(m.change24hPct, 1)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Center: 15m Candles + Live L2 Orderbook */}
        <div className="space-y-3 xl:col-span-6">
          <div className="trn-panel p-3">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--trn-ink)]">
                {activeMarket?.coin ?? selectedCoin}-PERP 15m Candlestick (Hyperliquid Live)
              </span>
              <span className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">
                {book?.candles.length ?? 0} bars
              </span>
            </div>
            {bookLoading ? (
              <div className="flex h-48 items-center justify-center text-xs text-[var(--trn-ink-dim)]">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-[var(--trn-accent)]" />
                Memuat candlestick &amp; orderbook L2...
              </div>
            ) : (
              <PerpCandlesSvg candles={book?.candles ?? []} />
            )}
          </div>

          <div className="trn-panel p-3">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--trn-ink)]">Live L2 Orderbook Depth</span>
              <span className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">
                Bids / Asks Real-Time (api.hyperliquid.xyz)
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {/* Bids */}
              <OrderbookSideTable title="Bids (Buy Depth)" side="bid" levels={book?.bids ?? []} />
              {/* Asks */}
              <OrderbookSideTable title="Asks (Sell Depth)" side="ask" levels={book?.asks ?? []} />
            </div>
          </div>
        </div>

        {/* Right: Non-Custodial Position & Liquidation Simulator */}
        <div className="trn-panel p-3.5 space-y-3 xl:col-span-3">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--trn-ink)]">
              Risk &amp; Liquidation Desk
            </h2>
            <p className="mt-0.5 text-[11px] text-[var(--trn-ink-dim)]">
              Kalkulator posisi non-custodial berbasis mark price dan funding Hyperliquid live.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setSide("long")}
              className={`h-8 rounded text-xs font-bold ${
                side === "long"
                  ? "bg-[var(--trn-up)] text-[#06110c]"
                  : "trn-btn-subtle text-[var(--trn-ink-muted)]"
              }`}
            >
              LONG
            </button>
            <button
              type="button"
              onClick={() => setSide("short")}
              className={`h-8 rounded text-xs font-bold ${
                side === "short"
                  ? "bg-[var(--trn-down)] text-white"
                  : "trn-btn-subtle text-[var(--trn-ink-muted)]"
              }`}
            >
              SHORT
            </button>
          </div>

          <div className="space-y-2.5 text-xs">
            <label className="block space-y-1">
              <span className="text-[11px] text-[var(--trn-ink-muted)]">Margin Collateral (USD)</span>
              <input
                type="number"
                min={10}
                step={25}
                value={collateralUsd}
                onChange={(e) => setCollateralUsd(Math.max(1, Number(e.target.value) || 0))}
                className="trn-input trn-mono h-8 w-full px-2.5 text-xs"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-[var(--trn-ink-muted)]">Leverage</span>
                <span className="trn-mono font-bold text-[var(--trn-accent)]">
                  {effectiveLev}x / max {maxLev}x
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={maxLev}
                value={effectiveLev}
                onChange={(e) => setLeverage(Number(e.target.value))}
                className="w-full accent-[#4f8cff]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--trn-up)]">Target Move TP (%)</span>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={tpPct}
                  onChange={(e) => setTpPct(Math.max(0.5, Number(e.target.value) || 0))}
                  className="trn-input trn-mono h-8 w-full px-2 text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--trn-down)]">Stop Move SL (%)</span>
                <input
                  type="number"
                  min={0.5}
                  max={100}
                  value={slPct}
                  onChange={(e) => setSlPct(Math.max(0.5, Number(e.target.value) || 0))}
                  className="trn-input trn-mono h-8 w-full px-2 text-xs"
                />
              </label>
            </div>
          </div>

          <div className="trn-card p-3 space-y-1.5 text-[11px]">
            <div className="flex justify-between">
              <span className="text-[var(--trn-ink-dim)]">Position Notional</span>
              <span className="trn-mono font-bold text-[var(--trn-ink)]">{fmtCompactUsd(notionalUsd)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--trn-ink-dim)]">Size ({activeMarket?.coin ?? "COIN"})</span>
              <span className="trn-mono text-[var(--trn-ink)]">{qtyCoins.toFixed(4)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--trn-ink-dim)]">Est. Liq. Price</span>
              <span className="trn-mono font-bold text-[var(--trn-warn)]">{fmtPriceUsd(liqPrice)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--trn-ink-dim)]">Est. Funding / 1h</span>
              <span className="trn-mono text-[var(--trn-ink-muted)]">${hourlyFundingUsd.toFixed(3)}</span>
            </div>
            <div className="border-t border-[var(--trn-border)] pt-1.5 flex justify-between">
              <span className="text-[var(--trn-up)]">Est. Profit @ TP</span>
              <span className="trn-mono font-bold text-[var(--trn-up)]">+${estTpUsd.toFixed(2)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--trn-down)]">Est. Loss @ SL</span>
              <span className="trn-mono font-bold text-[var(--trn-down)]">-${estSlUsd.toFixed(2)}</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function OrderbookSideTable({
  title,
  side,
  levels,
}: {
  title: string;
  side: "bid" | "ask";
  levels: Array<{ px: number; sz: number; n: number }>;
}) {
  const maxSz = Math.max(...levels.map((l) => l.sz), 1);
  return (
    <div className="overflow-hidden rounded border border-[var(--trn-border)]">
      <div className="bg-[#0b0e14] border-b border-[var(--trn-border)] px-2.5 py-1.5 text-[10px] font-semibold uppercase text-[var(--trn-ink-dim)]">
        {title}
      </div>
      <div className="trn-mono divide-y divide-[var(--trn-border)] text-[11px]">
        {levels.length === 0 ? (
          <div className="px-2.5 py-6 text-center text-[var(--trn-ink-dim)]">Tidak ada level orderbook.</div>
        ) : (
          levels.slice(0, 10).map((lvl, idx) => {
            const pct = Math.min(100, Math.max(4, (lvl.sz / maxSz) * 100));
            return (
              <div key={`${side}-${idx}`} className="relative flex items-center justify-between px-2.5 py-1">
                <div
                  className="pointer-events-none absolute inset-y-0 right-0 opacity-15"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: side === "bid" ? "#00d395" : "#f6465d",
                  }}
                />
                <span className={side === "bid" ? "text-[var(--trn-up)]" : "text-[var(--trn-down)]"}>
                  {fmtPriceUsd(lvl.px)}
                </span>
                <span className="text-[var(--trn-ink)]">{lvl.sz.toFixed(3)}</span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

function PerpCandlesSvg({
  candles,
}: {
  candles: Array<{ ts: number; open: number; high: number; low: number; close: number }>;
}) {
  if (candles.length < 2) {
    return (
      <div className="flex h-48 items-center justify-center text-xs text-[var(--trn-ink-dim)]">
        Data candlestick belum tersedia untuk kontrak ini.
      </div>
    );
  }
  const minP = Math.min(...candles.map((c) => c.low));
  const maxP = Math.max(...candles.map((c) => c.high));
  const span = Math.max(maxP - minP, maxP * 0.0001 || 1e-6);
  const w = 680;
  const h = 190;
  const stepX = w / candles.length;
  const yOf = (p: number) => h - 12 - ((p - minP) / span) * (h - 24);

  return (
    <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Grafik candlestick 15 menit Hyperliquid" className="h-48 w-full">
      <line x1={0} y1={h * 0.25} x2={w} y2={h * 0.25} stroke="#1c2230" strokeDasharray="3 3" />
      <line x1={0} y1={h * 0.5} x2={w} y2={h * 0.5} stroke="#1c2230" strokeDasharray="3 3" />
      <line x1={0} y1={h * 0.75} x2={w} y2={h * 0.75} stroke="#1c2230" strokeDasharray="3 3" />
      {candles.map((c, i) => {
        const up = c.close >= c.open;
        const color = up ? "#00d395" : "#f6465d";
        const cx = i * stepX + stepX * 0.5;
        const bodyTop = Math.min(yOf(c.open), yOf(c.close));
        const bodyH = Math.max(2, Math.abs(yOf(c.close) - yOf(c.open)));
        const bodyW = Math.max(3, stepX * 0.58);
        return (
          <g key={`${c.ts}-${i}`}>
            <line x1={cx} y1={yOf(c.high)} x2={cx} y2={yOf(c.low)} stroke={color} strokeWidth={1.2} />
            <rect x={cx - bodyW / 2} y={bodyTop} width={bodyW} height={bodyH} fill={color} rx={1} />
          </g>
        );
      })}
    </svg>
  );
}
