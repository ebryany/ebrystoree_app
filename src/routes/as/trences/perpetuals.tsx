import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ExternalLink, Loader2, RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";

import { useTrencesEvmWallet } from "@/components/trences/evm-wallet-provider";
import { TrencesOhlcvChart } from "@/components/trences/ohlcv-chart";
import { fmtCompactUsd, fmtPct, fmtPriceUsd } from "@/components/trences/trences-context";
import {
  getTrencesHyperliquidProFn,
  getTrencesPerpOrderbookFn,
  getTrencesPerpetualsFn,
  runTrencesAiCopilotBriefFn,
} from "@/lib/trences.functions";
import { safeExternalHref } from "@/lib/utils";

export const Route = createFileRoute("/as/trences/perpetuals")({
  component: TrencesPerpetualsPage,
});

function TrencesPerpetualsPage() {
  const evmWallet = useTrencesEvmWallet();
  const getPerpsFn = useServerFn(getTrencesPerpetualsFn);
  const getBookFn = useServerFn(getTrencesPerpOrderbookFn);
  const getHlProFn = useServerFn(getTrencesHyperliquidProFn);
  const aiBriefFn = useServerFn(runTrencesAiCopilotBriefFn);

  const [selectedCoin, setSelectedCoin] = useState("SOL");
  const [search, setSearch] = useState("");
  const [side, setSide] = useState<"long" | "short">("long");
  const [collateralUsd, setCollateralUsd] = useState(250);
  const [leverage, setLeverage] = useState(5);
  const [tpPct, setTpPct] = useState(25);
  const [slPct, setSlPct] = useState(10);
  const [wsEnabled, setWsEnabled] = useState(true);
  const [wsConnected, setWsConnected] = useState(false);
  const [wsBook, setWsBook] = useState<{
    bids: Array<{ px: number; sz: number; n: number }>;
    asks: Array<{ px: number; sz: number; n: number }>;
  } | null>(null);
  const [watchHlAddr, setWatchHlAddr] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiSummary, setAiSummary] = useState<string | null>(null);

  const activeHlAddr =
    /^0x[a-fA-F0-9]{40}$/.test(watchHlAddr.trim()) ? watchHlAddr.trim() : evmWallet.evmAddress ?? undefined;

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
    refetchInterval: wsEnabled && wsConnected ? false : 12_000,
  });

  const { data: proRes, refetch: refetchPro } = useQuery({
    queryKey: ["trences-hl-pro", activeHlAddr ?? "none"],
    queryFn: () =>
      getHlProFn({
        data: activeHlAddr ? { evmAddress: activeHlAddr } : {},
      }),
    staleTime: 25_000,
  });

  // Live Hyperliquid Browser WebSocket for sub-second L2 Orderbook (W3-205)
  useEffect(() => {
    setWsBook(null);
    setWsConnected(false);
    if (!wsEnabled || typeof WebSocket === "undefined") return;

    let alive = true;
    const ws = new WebSocket("wss://api.hyperliquid.xyz/ws");
    ws.onopen = () => {
      if (!alive) return;
      setWsConnected(true);
      ws.send(JSON.stringify({ method: "subscribe", subscription: { type: "l2Book", coin: selectedCoin } }));
    };
    ws.onmessage = (ev) => {
      if (!alive) return;
      try {
        const msg = JSON.parse(String(ev.data));
        if (msg?.channel === "l2Book" && msg?.data?.coin === selectedCoin && Array.isArray(msg?.data?.levels)) {
          const [b, a] = msg.data.levels;
          setWsBook({
            bids: (Array.isArray(b) ? b : []).slice(0, 12).map((l: any) => ({
              px: Number(l.px) || 0,
              sz: Number(l.sz) || 0,
              n: Number(l.n) || 0,
            })),
            asks: (Array.isArray(a) ? a : []).slice(0, 12).map((l: any) => ({
              px: Number(l.px) || 0,
              sz: Number(l.sz) || 0,
              n: Number(l.n) || 0,
            })),
          });
        }
      } catch {
        // ignore malformed frames
      }
    };
    ws.onerror = () => {
      if (alive) setWsConnected(false);
    };
    ws.onclose = () => {
      if (alive) setWsConnected(false);
    };
    return () => {
      alive = false;
      try {
        ws.close();
      } catch {
        // ignore close errors
      }
    };
  }, [selectedCoin, wsEnabled]);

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
  const activeBids = wsBook?.bids ?? book?.bids ?? [];
  const activeAsks = wsBook?.asks ?? book?.asks ?? [];
  const extras = proRes && proRes.ok ? proRes.extras : null;
  const hlAccount = proRes && proRes.ok ? proRes.account : null;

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

  const handleRunFundingBrief = async () => {
    setAiBusy(true);
    try {
      const res = await aiBriefFn({ data: { mode: "perp_funding_brief" } });
      if (res.ok) setAiSummary(res.summary);
      else toast.error(res.error);
    } finally {
      setAiBusy(false);
    }
  };

  const hlUrl = safeExternalHref(`https://app.hyperliquid.xyz/trade/${encodeURIComponent(activeMarket?.coin ?? "SOL")}`);

  return (
    <div className="space-y-4">
      {/* Selected Market Header */}
      <section className="trn-panel px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <div>
              <span className="trn-display trn-mono text-sm font-extrabold text-[var(--trn-ink)]">
                {activeMarket ? `${activeMarket.coin}-PERP` : "PERP"}
              </span>
              <span className="trn-tag trn-tag-accent trn-mono ml-2">HYPERLIQUID ({markets.length})</span>
              <button
                type="button"
                onClick={() => setWsEnabled((w) => !w)}
                className={`trn-tag trn-mono ml-1.5 cursor-pointer ${wsEnabled && wsConnected ? "trn-tag-up" : ""}`}
              >
                {wsEnabled && wsConnected ? "WS LIVE" : wsEnabled ? "WS CONNECTING" : "REST MODE"}
              </button>
            </div>

            {activeMarket && (
              <div className="trn-mono flex flex-wrap items-center gap-4 text-xs">
                <div>
                  <div className="text-[10px] text-[var(--trn-ink-dim)]">Mark</div>
                  <div className="font-bold text-[var(--trn-ink)]">{fmtPriceUsd(activeMarket.markPx)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--trn-ink-dim)]">24h</div>
                  <div className={activeMarket.change24hPct >= 0 ? "font-bold text-[var(--trn-up)]" : "font-bold text-[var(--trn-down)]"}>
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
                  <div className="text-[10px] text-[var(--trn-ink-dim)]">24h Vol</div>
                  <div className="text-[var(--trn-ink)]">{fmtCompactUsd(activeMarket.volume24hUsd)}</div>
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
                className="trn-btn-primary inline-flex h-8 items-center gap-1.5 px-3 text-xs"
              >
                Buka Hyperliquid <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <button
              type="button"
              onClick={() => {
                void refetchPerps();
                void refetchBook();
                void refetchPro();
              }}
              aria-label="Segarkan data Hyperliquid"
              className="trn-btn-subtle grid h-8 w-8 place-items-center text-[var(--trn-ink-muted)]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${perpsFetching ? "animate-spin text-[var(--trn-accent)]" : ""}`} />
            </button>
          </div>
        </div>
      </section>

      {/* Main 3-Column Perpetuals Desk */}
      <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Market List */}
        <div className="trn-panel flex flex-col overflow-hidden xl:col-span-3 max-h-[620px]">
          <div className="border-b border-[var(--trn-border)] p-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--trn-ink-dim)]" />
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
                <thead className="trn-surface-bar sticky top-0 border-b border-[var(--trn-border)] text-[10px] uppercase text-[var(--trn-ink-dim)]">
                  <tr>
                    <th className="px-3 py-1.5">Pair</th>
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
                        <td className="px-3 py-2">
                          <div className="font-bold text-[var(--trn-ink)]">{m.coin}</div>
                          <div className="text-[10px] text-[var(--trn-ink-dim)]">
                            {m.maxLeverage}x | {fmtCompactUsd(m.volume24hUsd)}
                          </div>
                        </td>
                        <td className="px-2.5 py-2 text-right text-[var(--trn-ink)]">{fmtPriceUsd(m.markPx)}</td>
                        <td
                          className={`px-2.5 py-2 text-right font-bold ${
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

        {/* Center: TradingView 15m Chart + Live L2 Orderbook */}
        <div className="space-y-4 xl:col-span-6">
          <div className="trn-panel p-3.5">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="trn-display font-bold text-[var(--trn-ink)]">
                {activeMarket?.coin ?? selectedCoin}-PERP 15m Chart (TradingView)
              </span>
              <span className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">
                {book?.candles.length ?? 0} bars
              </span>
            </div>
            {bookLoading ? (
              <div className="flex h-52 items-center justify-center text-xs text-[var(--trn-ink-dim)]">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-[var(--trn-accent)]" />
                Memuat candlestick &amp; orderbook L2...
              </div>
            ) : (
              <TrencesOhlcvChart
                candles={book?.candles ?? []}
                height={220}
                emptyLabel="Data candlestick 15m Hyperliquid belum tersedia untuk kontrak ini."
              />
            )}
          </div>

          <div className="trn-panel p-3.5">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="trn-display font-bold text-[var(--trn-ink)]">Live L2 Orderbook Depth</span>
              <span className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">
                {wsEnabled && wsConnected ? "WebSocket Real-Time" : "REST Snapshot"}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <OrderbookSideTable title="Bids (Buy)" side="bid" levels={activeBids} />
              <OrderbookSideTable title="Asks (Sell)" side="ask" levels={activeAsks} />
            </div>
          </div>
        </div>

        {/* Right: Risk & Liquidation Desk */}
        <div className="trn-panel p-4 space-y-3 xl:col-span-3 h-fit">
          <div>
            <h2 className="trn-display text-xs font-bold uppercase tracking-wider text-[var(--trn-ink)]">
              Risk &amp; Liquidation Desk
            </h2>
            <p className="mt-0.5 text-[11px] text-[var(--trn-ink-muted)]">
              Kalkulator posisi non-custodial berbasis mark price &amp; funding live.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setSide("long")}
              className={`h-8 rounded-full text-xs font-bold ${
                side === "long" ? "bg-[var(--trn-up)] text-white" : "trn-btn-subtle text-[var(--trn-ink-muted)]"
              }`}
            >
              LONG
            </button>
            <button
              type="button"
              onClick={() => setSide("short")}
              className={`h-8 rounded-full text-xs font-bold ${
                side === "short" ? "bg-[var(--trn-down)] text-white" : "trn-btn-subtle text-[var(--trn-ink-muted)]"
              }`}
            >
              SHORT
            </button>
          </div>

          <div className="space-y-2.5 text-xs">
            <label className="block space-y-1">
              <span className="text-[11px] text-[var(--trn-ink-muted)]">Collateral Margin (USD)</span>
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
                className="w-full"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--trn-up)]">TP Move (%)</span>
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
                <span className="text-[11px] text-[var(--trn-down)]">SL Move (%)</span>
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
              <span className="text-[var(--trn-ink-dim)]">Funding / 1h</span>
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

      {/* Funding Rate Arbitrage Scanner + HLP Vault + Watch-Only Clearinghouse + AI Macro Brief */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="trn-panel p-4 space-y-3 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="trn-display text-xs font-bold uppercase tracking-wider text-[var(--trn-ink)]">
                Funding Rate Arbitrage Scanner &amp; HLP Vault Live
              </h2>
              <p className="text-[11px] text-[var(--trn-ink-muted)]">
                Kontrak dengan funding rate tahunan tertinggi &amp; terendah dari 235 pasar Hyperliquid.
              </p>
            </div>
            <button
              type="button"
              disabled={aiBusy}
              onClick={() => void handleRunFundingBrief()}
              className="trn-btn-subtle inline-flex h-8 items-center gap-1.5 px-3 text-xs font-semibold"
            >
              {aiBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              9Router AI Funding Brief
            </button>
          </div>

          {aiSummary && (
            <div className="trn-card p-3 text-xs whitespace-pre-wrap leading-relaxed text-[var(--trn-ink)]">
              {aiSummary}
            </div>
          )}

          {extras?.hlpVault && (
            <div className="trn-card flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
              <span className="font-bold text-[var(--trn-ink)]">{extras.hlpVault.name}</span>
              <div className="trn-mono flex flex-wrap gap-3 text-[11px]">
                {extras.hlpVault.aprPct !== null && (
                  <span className="font-bold text-[var(--trn-up)]">APR {extras.hlpVault.aprPct}%</span>
                )}
                {extras.hlpVault.tvlUsd && (
                  <span className="text-[var(--trn-ink-muted)]">TVL {fmtCompactUsd(extras.hlpVault.tvlUsd)}</span>
                )}
                <span className="text-[var(--trn-ink-dim)]">{extras.hlpVault.followersCount} depositors</span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
            <div className="rounded-xl border border-[var(--trn-border)] overflow-hidden">
              <div className="trn-surface-bar border-b border-[var(--trn-border)] px-3 py-1.5 text-[10px] font-bold uppercase text-[var(--trn-up)]">
                Top Positive Funding (Long Pays Short)
              </div>
              <div className="trn-mono divide-y divide-[var(--trn-border)]">
                {(extras?.topPositiveFunding ?? []).slice(0, 6).map((f) => (
                  <button
                    key={f.coin}
                    type="button"
                    onClick={() => setSelectedCoin(f.coin)}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-[11px] hover:bg-[var(--trn-row-hover)]"
                  >
                    <span className="font-bold text-[var(--trn-ink)]">{f.coin}</span>
                    <span className="text-[var(--trn-up)]">+{f.fundingAnnualizedPct.toFixed(1)}% APR</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-[var(--trn-border)] overflow-hidden">
              <div className="trn-surface-bar border-b border-[var(--trn-border)] px-3 py-1.5 text-[10px] font-bold uppercase text-[var(--trn-down)]">
                Top Negative Funding (Short Pays Long)
              </div>
              <div className="trn-mono divide-y divide-[var(--trn-border)]">
                {(extras?.topNegativeFunding ?? []).slice(0, 6).map((f) => (
                  <button
                    key={f.coin}
                    type="button"
                    onClick={() => setSelectedCoin(f.coin)}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-[11px] hover:bg-[var(--trn-row-hover)]"
                  >
                    <span className="font-bold text-[var(--trn-ink)]">{f.coin}</span>
                    <span className="text-[var(--trn-down)]">{f.fundingAnnualizedPct.toFixed(1)}% APR</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Watch-Only Hyperliquid Clearinghouse Account Reader */}
        <div className="trn-panel p-4 space-y-3 lg:col-span-5">
          <div>
            <h2 className="trn-display text-xs font-bold uppercase tracking-wider text-[var(--trn-ink)]">
              Hyperliquid Account Clearinghouse (Watch-Only)
            </h2>
            <p className="text-[11px] text-[var(--trn-ink-muted)]">
              Membaca ekuitas USDC &amp; posisi perp terbuka dari alamat 0x Hyperliquid secara real-time.
            </p>
          </div>
          <input
            type="text"
            value={watchHlAddr}
            onChange={(e) => setWatchHlAddr(e.target.value)}
            placeholder={evmWallet.evmAddress ? `Auto: ${evmWallet.evmAddress}` : "Tempel alamat 0x akun Hyperliquid..."}
            className="trn-input trn-mono h-8 w-full px-2.5 text-xs"
          />

          {!activeHlAddr ? (
            <p className="text-xs text-[var(--trn-ink-dim)]">
              Hubungkan MetaMask/Rabby di tab Bridge &amp; EVM atau masukkan alamat 0x untuk melihat clearinghouseState live.
            </p>
          ) : !hlAccount ? (
            <p className="text-xs text-[var(--trn-ink-dim)]">Akun Hyperliquid belum aktif atau tidak memiliki margin tercatat.</p>
          ) : (
            <div className="space-y-2.5">
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="trn-card p-2">
                  <div className="text-[10px] text-[var(--trn-ink-dim)]">Equity</div>
                  <div className="trn-mono font-bold text-[var(--trn-ink)]">{fmtCompactUsd(hlAccount.accountValueUsd)}</div>
                </div>
                <div className="trn-card p-2">
                  <div className="text-[10px] text-[var(--trn-ink-dim)]">Margin Used</div>
                  <div className="trn-mono font-bold text-[var(--trn-warn)]">{fmtCompactUsd(hlAccount.totalMarginUsedUsd)}</div>
                </div>
                <div className="trn-card p-2">
                  <div className="text-[10px] text-[var(--trn-ink-dim)]">Withdrawable</div>
                  <div className="trn-mono font-bold text-[var(--trn-up)]">{fmtCompactUsd(hlAccount.withdrawableUsd)}</div>
                </div>
              </div>

              {hlAccount.positions.length === 0 ? (
                <div className="trn-card p-3 text-xs text-[var(--trn-ink-dim)]">Tidak ada posisi perpetual terbuka pada alamat ini.</div>
              ) : (
                <div className="divide-y divide-[var(--trn-border)] rounded-xl border border-[var(--trn-border)] text-xs">
                  {hlAccount.positions.map((pos) => (
                    <div key={pos.coin} className="trn-mono flex items-center justify-between px-3 py-2">
                      <div>
                        <span className="font-bold text-[var(--trn-ink)]">{pos.coin}</span>{" "}
                        <span className={pos.size > 0 ? "text-[var(--trn-up)]" : "text-[var(--trn-down)]"}>
                          {pos.size > 0 ? "LONG" : "SHORT"} {Math.abs(pos.size)} ({pos.leverage}x)
                        </span>
                      </div>
                      <span className={pos.unrealizedPnlUsd >= 0 ? "font-bold text-[var(--trn-up)]" : "font-bold text-[var(--trn-down)]"}>
                        {pos.unrealizedPnlUsd >= 0 ? "+" : ""}${pos.unrealizedPnlUsd.toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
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
    <div className="overflow-hidden rounded-xl border border-[var(--trn-border)]">
      <div className="trn-surface-bar border-b border-[var(--trn-border)] px-3 py-1.5 text-[10px] font-bold uppercase text-[var(--trn-ink-dim)]">
        {title}
      </div>
      <div className="trn-mono divide-y divide-[var(--trn-border)] text-[11px]">
        {levels.length === 0 ? (
          <div className="px-3 py-6 text-center text-[var(--trn-ink-dim)]">Tidak ada level orderbook.</div>
        ) : (
          levels.slice(0, 10).map((lvl, idx) => {
            const pct = Math.min(100, Math.max(4, (lvl.sz / maxSz) * 100));
            return (
              <div key={`${side}-${idx}`} className="relative flex items-center justify-between px-3 py-1">
                <div
                  className="pointer-events-none absolute inset-y-0 right-0 opacity-15"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: side === "bid" ? "var(--trn-up)" : "var(--trn-down)",
                  }}
                />
                <span className={side === "bid" ? "font-semibold text-[var(--trn-up)]" : "font-semibold text-[var(--trn-down)]"}>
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
