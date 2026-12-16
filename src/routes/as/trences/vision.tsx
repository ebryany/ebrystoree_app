import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Loader2, RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";

import { shortAddr, useTrences } from "@/components/trences/trences-context";
import type { RugCheckFeedToken } from "@/lib/trences-apis.server";
import { getTrencesVisionFeedFn, upsertTrencesWalletTracker } from "@/lib/trences.functions";

export const Route = createFileRoute("/as/trences/vision")({
  component: TrencesVisionPage,
});

function TrencesVisionPage() {
  const { openTokenInspector, refresh } = useTrences();
  const fetchVisionFn = useServerFn(getTrencesVisionFeedFn);
  const trackerFn = useServerFn(upsertTrencesWalletTracker);

  const [search, setSearch] = useState("");
  const [busyAddr, setBusyAddr] = useState<string | null>(null);

  const { data: res, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["trences-vision-rugcheck"],
    queryFn: () => fetchVisionFn(),
    staleTime: 25_000,
    refetchInterval: 45_000,
  });

  const filterList = (list: RugCheckFeedToken[]) => {
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (t) =>
        t.symbol.toLowerCase().includes(q) ||
        t.name.toLowerCase().includes(q) ||
        t.mint.toLowerCase().includes(q),
    );
  };

  const verifiedTokens = useMemo(
    () => filterList(res && res.ok ? res.verifiedTokens : []),
    [res, search],
  );
  const newTokens = useMemo(
    () => filterList(res && res.ok ? res.newTokens : []),
    [res, search],
  );

  const handleBlacklist = async (address: string, symbol: string, prefix: string) => {
    setBusyAddr(address);
    try {
      const out = await trackerFn({
        data: {
          chain: "solana",
          wallet_address: address,
          label: `${prefix}:${symbol}`.slice(0, 60),
          category: "known_rugger",
          win_rate_est_pct: 0,
          alert_enabled: true,
          copy_paper_auto: false,
          notes: "Ditandai dari RugCheck Vision Intel (SN031).",
        },
      });
      if (out.ok) {
        toast.success(`${prefix} $${symbol} masuk ke Known-Rugger Denylist.`);
        await refresh();
      } else {
        toast.error(out.error);
      }
    } finally {
      setBusyAddr(null);
    }
  };

  return (
    <div className="space-y-3">
      {/* Header */}
      <section className="trn-panel p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="trn-display text-xs font-bold uppercase tracking-wider text-[var(--trn-ink)]">
              Vision On-Chain Intel
            </h1>
            <span className="trn-tag trn-mono">RUGCHECK v1 LIVE FEED (SOLANA)</span>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--trn-ink-dim)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Saring simbol atau mint..."
                aria-label="Saring feed Vision"
                className="trn-input h-8 w-56 pl-8 pr-2.5 text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => void refetch()}
              aria-label="Segarkan feed RugCheck Vision"
              className="trn-btn-subtle grid h-8 w-8 place-items-center text-[var(--trn-ink-muted)]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin text-[var(--trn-accent)]" : ""}`} />
            </button>
          </div>
        </div>
      </section>

      {/* Dual Feed Columns */}
      {isLoading ? (
        <div className="trn-panel py-16 text-center text-xs text-[var(--trn-ink-muted)]">
          <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-[var(--trn-accent)]" />
          Menarik feed token terverifikasi dan mint terbaru dari RugCheck v1...
        </div>
      ) : (
        <section className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <VisionColumn
            title="RugCheck Verified Tokens"
            subtitle="Token Solana terverifikasi di indeks RugCheck (jup_strict & metadata valid)"
            tokens={verifiedTokens}
            busyAddr={busyAddr}
            onAudit={(mint) => openTokenInspector("solana", mint)}
            onBlacklist={handleBlacklist}
          />
          <VisionColumn
            title="Real-Time New Solana Mints"
            subtitle="Mint baru terdeteksi on-chain, wajib audit 100-Rule sebelum entry"
            tokens={newTokens}
            busyAddr={busyAddr}
            onAudit={(mint) => openTokenInspector("solana", mint)}
            onBlacklist={handleBlacklist}
          />
        </section>
      )}
    </div>
  );
}

function VisionColumn({
  title,
  subtitle,
  tokens,
  busyAddr,
  onAudit,
  onBlacklist,
}: {
  title: string;
  subtitle: string;
  tokens: RugCheckFeedToken[];
  busyAddr: string | null;
  onAudit: (mint: string) => void;
  onBlacklist: (address: string, symbol: string, prefix: string) => Promise<void>;
}) {
  return (
    <div className="trn-panel overflow-hidden flex flex-col max-h-[640px]">
      <div className="trn-surface-bar flex items-center justify-between border-b border-[var(--trn-border)] px-3 py-2.5">
        <div>
          <h2 className="trn-display text-xs font-bold text-[var(--trn-ink)]">{title}</h2>
          <p className="text-[10px] text-[var(--trn-ink-dim)]">{subtitle}</p>
        </div>
        <span className="trn-mono text-[11px] text-[var(--trn-ink-muted)]">{tokens.length}</span>
      </div>

      <div className="trn-scroll flex-1 overflow-y-auto divide-y divide-[var(--trn-border)]">
        {tokens.length === 0 ? (
          <div className="px-3 py-10 text-center text-xs text-[var(--trn-ink-dim)]">
            Tidak ada data token pada feed ini saat ini.
          </div>
        ) : (
          tokens.map((t) => (
            <div key={t.mint} className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-[var(--trn-row-hover)]">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onAudit(t.mint)}
                    className="trn-mono text-xs font-bold text-[var(--trn-ink)] hover:text-[var(--trn-accent)]"
                  >
                    ${t.symbol}
                  </button>
                  <span className="truncate text-[11px] text-[var(--trn-ink-muted)]">{t.name}</span>
                  {t.jupStrict && <span className="trn-tag trn-tag-up trn-mono">JUP STRICT</span>}
                  {t.verified && !t.jupStrict && <span className="trn-tag trn-tag-accent trn-mono">VERIFIED</span>}
                </div>
                <div className="trn-mono mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-[var(--trn-ink-dim)]">
                  <span>CA {shortAddr(t.mint, 6, 6)}</span>
                  <button
                    type="button"
                    aria-label={`Salin mint ${t.symbol}`}
                    onClick={() => {
                      void navigator.clipboard?.writeText(t.mint);
                      toast.success(`Mint $${t.symbol} disalin.`);
                    }}
                    className="hover:text-[var(--trn-ink)]"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                  {t.creator && <span>DEV {shortAddr(t.creator, 4, 4)}</span>}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onAudit(t.mint)}
                  className="trn-btn-subtle px-2 py-1 text-[10px] font-semibold"
                >
                  Audit 100
                </button>
                <button
                  type="button"
                  disabled={busyAddr === (t.creator ?? t.mint)}
                  onClick={() => void onBlacklist(t.creator ?? t.mint, t.symbol, t.creator ? "DEV" : "MINT")}
                  className="trn-tag trn-tag-down cursor-pointer disabled:opacity-40"
                >
                  Block
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
