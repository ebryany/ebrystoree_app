import { useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ExternalLink, Loader2, RefreshCw, Trash2 } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { fmtCompactUsd, shortAddr, useTrences } from "@/components/trences/trences-context";
import type { SupportedWeb3Chain } from "@/lib/owner-finance-web3.server";
import {
  deleteTrencesWalletTracker,
  getTrencesParsedWalletIntelFn,
  getTrencesWalletActivityFn,
  refreshTrencesTrackerBalance,
  upsertTrencesWalletTracker,
  type TrencesWalletTrackerRow,
} from "@/lib/trences.functions";
import { safeExternalHref } from "@/lib/utils";

export const Route = createFileRoute("/as/trences/trackers")({
  component: TrencesTrackersPage,
});

const CATEGORY_LABELS: Record<TrencesWalletTrackerRow["category"], string> = {
  smart_money: "Smart Money",
  kol: "KOL",
  whale: "Whale",
  dev_watch: "Dev Watch",
  known_rugger: "Known Rugger (SN031)",
};

function TrencesTrackersPage() {
  const { data, chain, openTokenInspector, refresh } = useTrences();
  const upsertFn = useServerFn(upsertTrencesWalletTracker);
  const deleteFn = useServerFn(deleteTrencesWalletTracker);
  const refreshBalFn = useServerFn(refreshTrencesTrackerBalance);
  const walletActFn = useServerFn(getTrencesWalletActivityFn);
  const parsedIntelFn = useServerFn(getTrencesParsedWalletIntelFn);

  const [walletChain, setWalletChain] = useState<SupportedWeb3Chain>(chain);
  const [address, setAddress] = useState("");
  const [label, setLabel] = useState("");
  const [category, setCategory] = useState<TrencesWalletTrackerRow["category"]>("smart_money");
  const [winRate, setWinRate] = useState<number>(65);
  const [notes, setNotes] = useState("");
  const [filterCat, setFilterCat] = useState<"all" | TrencesWalletTrackerRow["category"]>("all");
  const [submitting, setSubmitting] = useState(false);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [selectedWallet, setSelectedWallet] = useState<TrencesWalletTrackerRow | null>(null);
  const [inspectorTab, setInspectorTab] = useState<"swaps" | "holdings" | "sigs">("swaps");

  const { data: actRes, isLoading: actLoading, refetch: refetchAct } = useQuery({
    queryKey: ["trences-wallet-activity", selectedWallet?.chain, selectedWallet?.wallet_address],
    queryFn: () =>
      walletActFn({
        data: {
          chain: selectedWallet!.chain,
          walletAddress: selectedWallet!.wallet_address,
        },
      }),
    enabled: Boolean(selectedWallet),
    staleTime: 15_000,
  });

  const { data: intelRes, isLoading: intelLoading, refetch: refetchIntel } = useQuery({
    queryKey: ["trences-wallet-parsed-intel", selectedWallet?.wallet_address],
    queryFn: () => parsedIntelFn({ data: { walletAddress: selectedWallet!.wallet_address } }),
    enabled: Boolean(selectedWallet && selectedWallet.chain === "solana"),
    staleTime: 25_000,
  });

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (address.trim().length < 20 || label.trim().length < 2) {
      toast.error("Isi label dan alamat dompet atau kontrak yang valid.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await upsertFn({
        data: {
          chain: walletChain,
          wallet_address: address.trim(),
          label: label.trim(),
          category,
          win_rate_est_pct: winRate,
          alert_enabled: true,
          copy_paper_auto: category === "smart_money",
          notes: notes.trim(),
        },
      });
      if (res.ok) {
        toast.success(`Tracker "${label.trim()}" ditambahkan (Watch-Only, 0 private key).`);
        setAddress("");
        setLabel("");
        setNotes("");
        await refresh();
      } else {
        toast.error(res.error);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefreshBal = async (row: TrencesWalletTrackerRow) => {
    setCheckingId(row.id);
    try {
      const res = await refreshBalFn({
        data: { id: row.id, chain: row.chain, wallet_address: row.wallet_address },
      });
      if (res.ok) {
        toast.success(`Saldo ${row.label}: ${res.balance} ${res.symbol}`);
        await refresh();
      } else {
        toast.error(res.error);
      }
    } finally {
      setCheckingId(null);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    const res = await deleteFn({ data: { id } });
    if (res.ok) {
      if (selectedWallet?.id === id) setSelectedWallet(null);
      toast.success(`Tracker "${name}" dihapus.`);
      await refresh();
    } else {
      toast.error(res.error);
    }
  };

  const rows = filterCat === "all" ? data.trackers : data.trackers.filter((t) => t.category === filterCat);
  const signatures = actRes && actRes.ok ? actRes.signatures : [];
  const liveBalance = actRes && actRes.ok ? actRes.balance : null;
  const parsedSwaps = intelRes && intelRes.ok ? intelRes.swaps : [];
  const trackedHoldings = intelRes && intelRes.ok ? intelRes.holdings : null;

  return (
    <div className="space-y-4">
      {/* Add Watch-Only Wallet Form */}
      <section className="trn-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="trn-display text-sm font-bold text-[var(--trn-ink)]">
              Smart Money, KOL, Whale &amp; Known-Rugger Trackers (Live RPC Decoder)
            </h1>
            <p className="mt-0.5 text-xs text-[var(--trn-ink-muted)]">
              Watch-only public address dengan Parsed Swap Decoder, label CEX Hot Wallet, &amp; SPL Snapshot live.
            </p>
          </div>
          <span className="trn-tag trn-tag-down trn-mono">
            RUGGER BLOCKLIST: {data.stats.knownRuggerCount}
          </span>
        </div>

        <form onSubmit={handleAdd} className="grid grid-cols-1 gap-2 md:grid-cols-12">
          <select
            aria-label="Chain dompet"
            value={walletChain}
            onChange={(e) => setWalletChain(e.target.value as SupportedWeb3Chain)}
            className="trn-input trn-mono h-9 px-2.5 text-xs md:col-span-2"
          >
            <option value="solana">Solana</option>
            <option value="base">Base</option>
            <option value="bsc">BSC</option>
            <option value="ethereum">Ethereum</option>
          </select>

          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Label (mis. Whale Alpha / Rugger #1)"
            className="trn-input h-9 px-2.5 text-xs md:col-span-2"
          />

          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Alamat publik dompet atau kontrak..."
            className="trn-input trn-mono h-9 px-2.5 text-xs md:col-span-4"
          />

          <select
            aria-label="Kategori tracker"
            value={category}
            onChange={(e) => setCategory(e.target.value as TrencesWalletTrackerRow["category"])}
            className="trn-input h-9 px-2.5 text-xs md:col-span-2"
          >
            <option value="smart_money">Smart Money</option>
            <option value="kol">KOL</option>
            <option value="whale">Whale</option>
            <option value="dev_watch">Dev Watch</option>
            <option value="known_rugger">Known Rugger (Block)</option>
          </select>

          <button
            type="submit"
            disabled={submitting}
            className="trn-btn-primary inline-flex h-9 items-center justify-center gap-1.5 px-3 text-xs disabled:opacity-50 md:col-span-2"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Tambah Tracker
          </button>

          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--trn-ink-muted)] md:col-span-12">
            <label className="inline-flex items-center gap-1.5 text-[11px]">
              <span>Est. Win-Rate (%):</span>
              <input
                type="number"
                min={0}
                max={100}
                value={winRate}
                onChange={(e) => setWinRate(Number(e.target.value) || 0)}
                className="trn-input trn-mono h-8 w-16 px-2 text-xs"
              />
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Catatan singkat (opsional)..."
              className="trn-input h-8 flex-1 min-w-[200px] px-2.5 text-xs"
            />
          </div>
        </form>
      </section>

      {/* Split Layout: Trackers Table + Deep Parsed Wallet Inspector */}
      <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="trn-panel overflow-hidden xl:col-span-7">
          <div className="trn-surface-bar flex flex-wrap items-center gap-1.5 border-b border-[var(--trn-border)] px-3 py-2">
            {(["all", "smart_money", "kol", "whale", "dev_watch", "known_rugger"] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilterCat(cat)}
                className={`rounded-full px-3 py-1 text-[11px] font-semibold ${
                  filterCat === cat
                    ? "bg-[var(--trn-pill-bg)] text-[var(--trn-pill-fg)]"
                    : "text-[var(--trn-ink-muted)] hover:text-[var(--trn-ink)]"
                }`}
              >
                {cat === "all" ? `Semua (${data.trackers.length})` : CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>

          <div tabIndex={0} role="region" aria-label="Daftar dompet terpantau" className="trn-scroll-x">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="trn-surface-bar border-b border-[var(--trn-border)] text-[10px] uppercase text-[var(--trn-ink-dim)]">
                <tr>
                  <th className="px-3 py-2">Label &amp; Alamat</th>
                  <th className="px-3 py-2">Kategori</th>
                  <th className="px-3 py-2 text-right">Saldo Native</th>
                  <th className="px-3 py-2 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--trn-border)]">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-8 text-center text-[var(--trn-ink-dim)]">
                      Belum ada dompet terpantau pada kategori ini.
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => {
                    const isSelected = selectedWallet?.id === row.id;
                    return (
                      <tr
                        key={row.id}
                        onClick={() => setSelectedWallet(row)}
                        className={`cursor-pointer ${
                          isSelected ? "bg-[var(--trn-accent-soft)]" : "hover:bg-[var(--trn-row-hover)]"
                        }`}
                      >
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-[var(--trn-ink)]">{row.label}</div>
                          <div className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">
                            {row.chain.toUpperCase()} | {shortAddr(row.wallet_address, 8, 6)}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`trn-tag ${
                              row.category === "known_rugger"
                                ? "trn-tag-down"
                                : row.category === "smart_money"
                                  ? "trn-tag-up"
                                  : "trn-tag-accent"
                            }`}
                          >
                            {CATEGORY_LABELS[row.category]}
                          </span>
                        </td>
                        <td className="trn-mono px-3 py-2.5 text-right text-[var(--trn-ink)]">
                          {row.last_native_balance !== null
                            ? `${row.last_native_balance.toFixed(4)} ${
                                row.chain === "solana" ? "SOL" : row.chain === "bsc" ? "BNB" : "ETH"
                              }`
                            : "N/A"}
                        </td>
                        <td className="px-3 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setSelectedWallet(row)}
                              className="trn-btn-subtle px-2.5 py-1 text-[10px] font-semibold"
                            >
                              Intel
                            </button>
                            <button
                              type="button"
                              onClick={() => openTokenInspector(row.chain, row.wallet_address)}
                              className="trn-btn-subtle px-2 py-1 text-[10px] font-semibold"
                            >
                              Audit
                            </button>
                            <button
                              type="button"
                              disabled={checkingId === row.id}
                              onClick={() => void handleRefreshBal(row)}
                              aria-label={`Segarkan saldo ${row.label}`}
                              className="trn-btn-subtle p-1 text-[var(--trn-ink-muted)]"
                            >
                              <RefreshCw className={`h-3.5 w-3.5 ${checkingId === row.id ? "animate-spin" : ""}`} />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDelete(row.id, row.label)}
                              aria-label={`Hapus ${row.label}`}
                              className="trn-tag trn-tag-down p-1 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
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
        </div>

        {/* Right: Parsed Swap Decoder + SPL Portfolio Snapshot + Signatures */}
        <aside className="trn-panel overflow-hidden flex flex-col xl:col-span-5 max-h-[600px]">
          <div className="trn-surface-bar flex items-center justify-between border-b border-[var(--trn-border)] px-3.5 py-2.5">
            <div>
              <h2 className="trn-display text-xs font-bold text-[var(--trn-ink)]">Live On-Chain Wallet Intel</h2>
              <p className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">
                {selectedWallet ? `${selectedWallet.label} (${selectedWallet.chain.toUpperCase()})` : "Klik baris dompet di kiri"}
              </p>
            </div>
            {selectedWallet && (
              <button
                type="button"
                onClick={() => {
                  void refetchAct();
                  void refetchIntel();
                }}
                aria-label="Segarkan intel dompet"
                className="trn-btn-subtle p-1.5 text-[var(--trn-ink-muted)]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${actLoading || intelLoading ? "animate-spin text-[var(--trn-accent)]" : ""}`} />
              </button>
            )}
          </div>

          {selectedWallet && selectedWallet.chain === "solana" && (
            <div className="flex items-center gap-1 border-b border-[var(--trn-border)] px-3 py-1.5 text-[11px]">
              {(
                [
                  ["swaps", `Parsed Swaps (${parsedSwaps.length})`],
                  ["holdings", `SPL Holdings (${trackedHoldings?.holdings.length ?? 0})`],
                  ["sigs", `Raw Sigs (${signatures.length})`],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setInspectorTab(k)}
                  className={`rounded-full px-2.5 py-1 font-semibold ${
                    inspectorTab === k
                      ? "bg-[var(--trn-pill-bg)] text-[var(--trn-pill-fg)]"
                      : "text-[var(--trn-ink-muted)] hover:text-[var(--trn-ink)]"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          )}

          <div className="trn-scroll flex-1 overflow-y-auto p-3 space-y-2.5">
            {!selectedWallet ? (
              <p className="py-12 text-center text-xs text-[var(--trn-ink-dim)]">
                Pilih salah satu dompet untuk melihat Parsed Swap BUY/SELL, label CEX Hot Wallet, dan saldo SPL live dari Solana RPC.
              </p>
            ) : actLoading && intelLoading ? (
              <div className="py-12 text-center text-xs text-[var(--trn-ink-muted)]">
                <Loader2 className="mx-auto mb-2 h-4 w-4 animate-spin text-[var(--trn-accent)]" />
                Mendekode transaksi &amp; saldo SPL on-chain...
              </div>
            ) : (
              <>
                <div className="trn-card p-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Live Watch-Only Balance</span>
                    {trackedHoldings && (
                      <span className="trn-mono font-bold text-[var(--trn-up)]">
                        Est. {fmtCompactUsd(trackedHoldings.totalPortfolioUsd)}
                      </span>
                    )}
                  </div>
                  <div className="trn-mono mt-0.5 text-sm font-bold text-[var(--trn-ink)]">
                    {liveBalance ? `${liveBalance.nativeBalance.toFixed(5)} ${liveBalance.symbol}` : "N/A"}
                  </div>
                </div>

                {selectedWallet.chain !== "solana" ? (
                  <p className="text-xs text-[var(--trn-ink-dim)]">
                    Untuk alamat EVM (Base/BSC/ETH), gunakan menu Bridge &amp; EVM untuk memindai saldo ERC-20 &amp; spender allowance.
                  </p>
                ) : inspectorTab === "swaps" ? (
                  parsedSwaps.length === 0 ? (
                    <p className="text-xs text-[var(--trn-ink-dim)]">Tidak ada swap terdekode pada 5 transaksi terakhir.</p>
                  ) : (
                    <div className="divide-y divide-[var(--trn-border)] rounded-xl border border-[var(--trn-border)]">
                      {parsedSwaps.map((sw) => {
                        const href = safeExternalHref(`https://solscan.io/tx/${encodeURIComponent(sw.signature)}`);
                        return (
                          <div key={sw.signature} className="p-2.5 text-xs space-y-1">
                            <div className="trn-mono flex items-center justify-between gap-2">
                              <span
                                className={`trn-tag ${
                                  sw.action === "BUY"
                                    ? "trn-tag-up"
                                    : sw.action === "SELL"
                                      ? "trn-tag-down"
                                      : ""
                                }`}
                              >
                                {sw.action}
                              </span>
                              <span className={sw.solDelta >= 0 ? "font-bold text-[var(--trn-up)]" : "font-bold text-[var(--trn-down)]"}>
                                {sw.solDelta >= 0 ? "+" : ""}
                                {sw.solDelta.toFixed(4)} SOL
                              </span>
                            </div>
                            <div className="trn-mono flex flex-wrap items-center justify-between gap-1 text-[10px] text-[var(--trn-ink-muted)]">
                              {sw.mintTraded ? (
                                <button
                                  type="button"
                                  onClick={() => openTokenInspector("solana", sw.mintTraded!)}
                                  className="text-[var(--trn-accent)] hover:underline"
                                >
                                  Audit Mint {shortAddr(sw.mintTraded, 5, 4)}
                                </button>
                              ) : (
                                <span>Native Transfer</span>
                              )}
                              {sw.counterpartyLabel && (
                                <span className="trn-tag trn-tag-warn">{sw.counterpartyLabel}</span>
                              )}
                              {href && (
                                <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-[var(--trn-accent)] hover:underline">
                                  TX <ExternalLink className="h-2.5 w-2.5" />
                                </a>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )
                ) : inspectorTab === "holdings" ? (
                  !trackedHoldings || trackedHoldings.holdings.length === 0 ? (
                    <p className="text-xs text-[var(--trn-ink-dim)]">Tidak ada saldo token SPL terdeteksi pada dompet ini.</p>
                  ) : (
                    <div className="divide-y divide-[var(--trn-border)] rounded-xl border border-[var(--trn-border)]">
                      {trackedHoldings.holdings.slice(0, 15).map((h) => (
                        <div key={h.tokenAccount} className="trn-mono flex items-center justify-between px-3 py-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() => openTokenInspector("solana", h.mint)}
                            className="text-left hover:text-[var(--trn-accent)]"
                          >
                            <div className="font-bold text-[var(--trn-ink)]">${h.symbol}</div>
                            <div className="text-[10px] text-[var(--trn-ink-dim)]">{h.uiAmount.toLocaleString("en-US", { maximumFractionDigits: 3 })}</div>
                          </button>
                          <span className="font-bold text-[var(--trn-ink)]">{fmtCompactUsd(h.valueUsd)}</span>
                        </div>
                      ))}
                    </div>
                  )
                ) : (
                  <div className="divide-y divide-[var(--trn-border)] rounded-xl border border-[var(--trn-border)]">
                    {signatures.map((sig) => {
                      const href = safeExternalHref(`https://solscan.io/tx/${encodeURIComponent(sig.signature)}`);
                      return (
                        <div key={sig.signature} className="trn-mono flex items-center justify-between px-3 py-2 text-[11px]">
                          <span className={sig.err ? "font-bold text-[var(--trn-down)]" : "font-bold text-[var(--trn-up)]"}>
                            {sig.err ? "ERR" : "OK"}
                          </span>
                          {href ? (
                            <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[var(--trn-accent)] hover:underline">
                              {shortAddr(sig.signature, 8, 6)} <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          ) : (
                            shortAddr(sig.signature, 8, 6)
                          )}
                          <span className="text-[10px] text-[var(--trn-ink-dim)]">#{sig.slot}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </aside>
      </section>
    </div>
  );
}
