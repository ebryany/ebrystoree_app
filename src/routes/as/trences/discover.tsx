import { useMemo, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Download, Loader2, RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";

import {
  estimateSolSizeIdr,
  fmtAgeShort,
  fmtCompactUsd,
  fmtPct,
  fmtPriceUsd,
  shortAddr,
  useTrences,
} from "@/components/trences/trences-context";
import type { DiscoverPoolRow } from "@/lib/trences-apis.server";
import { executeOwnerCryptoTradeAction } from "@/lib/owner-finance.functions";
import { getTrencesDiscoverFeedFn } from "@/lib/trences.functions";

export const Route = createFileRoute("/as/trences/discover")({
  component: TrencesDiscoverPage,
});

type DiscoverMode = "trending" | "new_pools" | "boosted" | "search";
type SortCol = "volume1hUsd" | "volume24hUsd" | "marketCapUsd" | "liquidityUsd" | "change1hPct" | "ageMinutes";

function TrencesDiscoverPage() {
  const { data, chain, quickBuySol, openTokenInspector, refresh } = useTrences();
  const fetchDiscoverFn = useServerFn(getTrencesDiscoverFeedFn);
  const tradeFn = useServerFn(executeOwnerCryptoTradeAction);

  const [mode, setMode] = useState<DiscoverMode>("trending");
  const [searchInput, setSearchInput] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [sortCol, setSortCol] = useState<SortCol>("volume1hUsd");
  const [sortDesc, setSortDesc] = useState(true);
  const [buyBusyAddr, setBuyBusyAddr] = useState<string | null>(null);

  const {
    data: feedRes,
    isLoading,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["trences-discover", chain, mode, mode === "search" ? submittedQuery : ""],
    queryFn: () =>
      fetchDiscoverFn({
        data: {
          chain,
          mode,
          ...(mode === "search" && submittedQuery ? { query: submittedQuery } : {}),
        },
      }),
    enabled: mode !== "search" || submittedQuery.length >= 2,
    staleTime: 18_000,
    refetchInterval: mode === "search" ? false : 30_000,
  });

  const rows: DiscoverPoolRow[] = useMemo(() => {
    const raw = feedRes && feedRes.ok ? feedRes.rows : [];
    const sorted = [...raw].sort((a, b) => {
      const av = a[sortCol] ?? (sortDesc ? -Infinity : Infinity);
      const bv = b[sortCol] ?? (sortDesc ? -Infinity : Infinity);
      return sortDesc ? Number(bv) - Number(av) : Number(av) - Number(bv);
    });
    return sorted;
  }, [feedRes, sortCol, sortDesc]);

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = searchInput.trim();
    if (cleaned.length < 2) {
      toast.error("Masukkan minimal 2 karakter ticker, nama token, atau CA.");
      return;
    }
    setSubmittedQuery(cleaned);
    setMode("search");
  };

  const toggleSort = (col: SortCol) => {
    if (sortCol === col) setSortDesc((d) => !d);
    else {
      setSortCol(col);
      setSortDesc(true);
    }
  };

  const handlePaperBuy = async (row: DiscoverPoolRow) => {
    setBuyBusyAddr(row.tokenAddress);
    try {
      const sizeIdr = estimateSolSizeIdr(quickBuySol, data.ticker.solUsd);
      const res = await tradeFn({
        data: {
          action: "open",
          mode: "paper",
          chain: row.chain,
          tokenAddress: row.tokenAddress,
          symbol: row.symbol,
          entryPriceUsd: Math.max(row.priceUsd, 1e-12),
          sizeSol: quickBuySol,
          sizeIdr,
          tp1Pct: data.activeProfile.tp1_pct,
          tp2Pct: data.activeProfile.tp2_pct,
          slPct: -Math.abs(data.activeProfile.sl_pct),
          trailingSlPct: data.activeProfile.trailing_sl_pct,
          safetyScoreAtEntry: 70,
          note: `Discover ${mode} Quick-Buy`,
        },
      });
      if (res.ok) {
        toast.success(`Paper Buy ${quickBuySol} SOL untuk $${row.symbol} dibuka.`);
        await refresh();
      } else {
        toast.error(res.error);
      }
    } finally {
      setBuyBusyAddr(null);
    }
  };

  const handleExportCsv = () => {
    if (rows.length === 0) {
      toast.info("Belum ada data pool untuk diekspor.");
      return;
    }
    const header = "symbol,chain,dex,token_address,price_usd,mcap_usd,liquidity_usd,vol_1h_usd,vol_24h_usd,change_1h_pct,buys_1h,sells_1h";
    const lines = rows.map((r) =>
      [
        JSON.stringify(r.symbol),
        r.chain,
        r.dexId,
        r.tokenAddress,
        r.priceUsd,
        r.marketCapUsd,
        r.liquidityUsd,
        r.volume1hUsd,
        r.volume24hUsd,
        r.change1hPct,
        r.buys1h,
        r.sells1h,
      ].join(","),
    );
    const blob = new Blob([[header, ...lines].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `teras-web3-discover-${chain}-${mode}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`${rows.length} pool diekspor ke CSV.`);
  };

  return (
    <div className="space-y-3">
      {/* Control Strip */}
      <section className="trn-panel p-3">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            <h1 className="trn-display mr-2 text-xs font-bold uppercase tracking-wider text-[var(--trn-ink)]">
              Discover Screener
            </h1>
            {(
              [
                ["trending", "Trending Pools"],
                ["new_pools", "New Pools"],
                ["boosted", "Top Boosted"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setMode(k)}
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  mode === k
                    ? "bg-[var(--trn-pill-bg)] text-[var(--trn-pill-fg)]"
                    : "trn-btn-subtle text-[var(--trn-ink-muted)]"
                }`}
              >
                {label}
              </button>
            ))}
            <span className="trn-mono ml-1 text-[10px] text-[var(--trn-ink-dim)] uppercase">
              API: {mode === "boosted" || mode === "search" ? "DexScreener" : "GeckoTerminal v2"} ({chain})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <form onSubmit={handleSearch} className="flex items-center gap-1.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--trn-ink-dim)]" />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Cari ticker atau CA via DexScreener..."
                  aria-label="Cari token di DexScreener"
                  className="trn-input h-8 w-64 pl-8 pr-2.5 text-xs"
                />
              </div>
              <button type="submit" className="trn-btn-primary h-8 px-3 text-xs">
                Cari
              </button>
            </form>

            <button
              type="button"
              onClick={handleExportCsv}
              className="trn-btn-subtle inline-flex h-8 items-center gap-1.5 px-2.5 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>

            <button
              type="button"
              onClick={() => void refetch()}
              aria-label="Segarkan tabel Discover"
              className="trn-btn-subtle grid h-8 w-8 place-items-center text-[var(--trn-ink-muted)]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin text-[var(--trn-accent)]" : ""}`} />
            </button>
          </div>
        </div>
      </section>

      {/* Dense Flat Screener Table */}
      <section className="trn-panel overflow-hidden">
        <div
          tabIndex={0}
          role="region"
          aria-label="Tabel pasar Discover DEX live"
          className="trn-scroll-x"
        >
          <table className="w-full min-w-[1040px] text-left text-xs">
            <thead className="trn-surface-bar border-b border-[var(--trn-border)] text-[10px] uppercase tracking-wider text-[var(--trn-ink-dim)]">
              <tr>
                <th className="px-3 py-2">Pair / Token</th>
                <th className="px-3 py-2 text-right">Price</th>
                <th className="px-3 py-2 text-right">
                  <button type="button" onClick={() => toggleSort("ageMinutes")} className="hover:text-[var(--trn-ink)]">
                    Age {sortCol === "ageMinutes" ? (sortDesc ? "v" : "^") : ""}
                  </button>
                </th>
                <th className="px-3 py-2 text-right">
                  <button type="button" onClick={() => toggleSort("marketCapUsd")} className="hover:text-[var(--trn-ink)]">
                    MCap {sortCol === "marketCapUsd" ? (sortDesc ? "v" : "^") : ""}
                  </button>
                </th>
                <th className="px-3 py-2 text-right">
                  <button type="button" onClick={() => toggleSort("liquidityUsd")} className="hover:text-[var(--trn-ink)]">
                    Liq {sortCol === "liquidityUsd" ? (sortDesc ? "v" : "^") : ""}
                  </button>
                </th>
                <th className="px-3 py-2 text-right">
                  <button type="button" onClick={() => toggleSort("volume1hUsd")} className="hover:text-[var(--trn-ink)]">
                    Vol 1h {sortCol === "volume1hUsd" ? (sortDesc ? "v" : "^") : ""}
                  </button>
                </th>
                <th className="px-3 py-2 text-right">
                  <button type="button" onClick={() => toggleSort("volume24hUsd")} className="hover:text-[var(--trn-ink)]">
                    Vol 24h {sortCol === "volume24hUsd" ? (sortDesc ? "v" : "^") : ""}
                  </button>
                </th>
                <th className="px-3 py-2 text-right">5m %</th>
                <th className="px-3 py-2 text-right">
                  <button type="button" onClick={() => toggleSort("change1hPct")} className="hover:text-[var(--trn-ink)]">
                    1h % {sortCol === "change1hPct" ? (sortDesc ? "v" : "^") : ""}
                  </button>
                </th>
                <th className="px-3 py-2 text-right">24h %</th>
                <th className="px-3 py-2 text-right">1h B/S</th>
                <th className="px-3 py-2 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="trn-mono divide-y divide-[var(--trn-border)]">
              {isLoading ? (
                <tr>
                  <td colSpan={12} className="px-3 py-12 text-center text-[var(--trn-ink-muted)]">
                    <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-[var(--trn-accent)]" />
                    Mengambil data pool live dari {mode === "boosted" || mode === "search" ? "DexScreener" : "GeckoTerminal"}...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={12} className="px-3 py-10 text-center text-[var(--trn-ink-dim)]">
                    Tidak ada pool aktif yang cocok untuk filter atau jaringan ini.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={`${r.poolAddress}-${r.tokenAddress}`} className="hover:bg-[var(--trn-row-hover)]">
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openTokenInspector(r.chain, r.tokenAddress)}
                          className="text-left hover:text-[var(--trn-accent)]"
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-[var(--trn-ink)]">{r.symbol}</span>
                            <span className="text-[10px] uppercase text-[var(--trn-ink-dim)]">{r.dexId}</span>
                            {r.boostAmount ? (
                              <span className="trn-tag trn-tag-warn">{r.boostAmount}B</span>
                            ) : null}
                          </div>
                          <div className="text-[10px] text-[var(--trn-ink-dim)]">
                            {shortAddr(r.tokenAddress, 6, 4)}
                          </div>
                        </button>
                        <button
                          type="button"
                          aria-label={`Salin CA ${r.symbol}`}
                          onClick={() => {
                            void navigator.clipboard?.writeText(r.tokenAddress);
                            toast.success(`CA $${r.symbol} disalin.`);
                          }}
                          className="p-1 text-[var(--trn-ink-dim)] hover:text-[var(--trn-ink)]"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right text-[var(--trn-ink)]">{fmtPriceUsd(r.priceUsd)}</td>
                    <td className="px-3 py-2 text-right text-[var(--trn-ink-muted)]">{fmtAgeShort(r.ageMinutes)}</td>
                    <td className="px-3 py-2 text-right text-[var(--trn-ink)]">{fmtCompactUsd(r.marketCapUsd)}</td>
                    <td className="px-3 py-2 text-right text-[var(--trn-ink-muted)]">{fmtCompactUsd(r.liquidityUsd)}</td>
                    <td className="px-3 py-2 text-right text-[var(--trn-ink)]">{fmtCompactUsd(r.volume1hUsd)}</td>
                    <td className="px-3 py-2 text-right text-[var(--trn-ink-muted)]">{fmtCompactUsd(r.volume24hUsd)}</td>
                    <td className={`px-3 py-2 text-right ${r.change5mPct >= 0 ? "text-[var(--trn-up)]" : "text-[var(--trn-down)]"}`}>
                      {fmtPct(r.change5mPct)}
                    </td>
                    <td className={`px-3 py-2 text-right ${r.change1hPct >= 0 ? "text-[var(--trn-up)]" : "text-[var(--trn-down)]"}`}>
                      {fmtPct(r.change1hPct)}
                    </td>
                    <td className={`px-3 py-2 text-right ${r.change24hPct >= 0 ? "text-[var(--trn-up)]" : "text-[var(--trn-down)]"}`}>
                      {fmtPct(r.change24hPct)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <span className="text-[var(--trn-up)]">{r.buys1h}</span>
                      <span className="text-[var(--trn-ink-dim)]">/</span>
                      <span className="text-[var(--trn-down)]">{r.sells1h}</span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openTokenInspector(r.chain, r.tokenAddress)}
                          className="trn-btn-subtle px-2 py-1 text-[10px] font-semibold"
                        >
                          Audit
                        </button>
                        <button
                          type="button"
                          disabled={buyBusyAddr === r.tokenAddress}
                          onClick={() => void handlePaperBuy(r)}
                          className="trn-btn-buy px-2 py-1 text-[10px]"
                        >
                          {buyBusyAddr === r.tokenAddress ? "..." : `${quickBuySol} SOL`}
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
    </div>
  );
}
