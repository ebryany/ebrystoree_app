import { useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ExternalLink, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { shortAddr, useTrences } from "@/components/trences/trences-context";
import type { SupportedWeb3Chain } from "@/lib/owner-finance-web3.server";
import {
  deleteTrencesWalletTracker,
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
        data: {
          id: row.id,
          chain: row.chain,
          wallet_address: row.wallet_address,
        },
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

  const rows =
    filterCat === "all"
      ? data.trackers
      : data.trackers.filter((t) => t.category === filterCat);

  const signatures = actRes && actRes.ok ? actRes.signatures : [];
  const liveBalance = actRes && actRes.ok ? actRes.balance : null;

  return (
    <div className="space-y-3">
      {/* Add Watch-Only Wallet Form */}
      <section className="trn-panel p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-sm font-bold text-[var(--trn-ink)]">
              Smart Money, KOL, Whale &amp; Known-Rugger Trackers (Live RPC)
            </h1>
            <p className="mt-0.5 text-xs text-[var(--trn-ink-muted)]">
              Watch-only public address. Kategori Known Rugger otomatis memblokir token terkait pada rule SN031.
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
            className="trn-input trn-mono h-8 px-2 text-xs md:col-span-2"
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
            className="trn-input h-8 px-2.5 text-xs md:col-span-2"
          />

          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Alamat publik dompet atau kontrak..."
            className="trn-input trn-mono h-8 px-2.5 text-xs md:col-span-4"
          />

          <select
            aria-label="Kategori tracker"
            value={category}
            onChange={(e) => setCategory(e.target.value as TrencesWalletTrackerRow["category"])}
            className="trn-input h-8 px-2 text-xs md:col-span-2"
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
            className="trn-btn-primary inline-flex h-8 items-center justify-center gap-1.5 px-3 text-xs disabled:opacity-50 md:col-span-2"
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
                className="trn-input trn-mono h-7 w-16 px-2 text-xs"
              />
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Catatan singkat (opsional)..."
              className="trn-input h-7 flex-1 min-w-[200px] px-2.5 text-xs"
            />
          </div>
        </form>
      </section>

      {/* Split Layout: Tracker Table + Live Solana RPC Activity Panel */}
      <section className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <div className="trn-panel overflow-hidden xl:col-span-8">
          <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--trn-border)] bg-[#0b0e14] px-3 py-2">
            {(["all", "smart_money", "kol", "whale", "dev_watch", "known_rugger"] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilterCat(cat)}
                className={`rounded px-2.5 py-1 text-[11px] font-semibold ${
                  filterCat === cat
                    ? "bg-[var(--trn-accent-soft)] text-[#8ab4ff]"
                    : "text-[var(--trn-ink-muted)] hover:text-[var(--trn-ink)]"
                }`}
              >
                {cat === "all" ? `Semua (${data.trackers.length})` : CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>

          <div tabIndex={0} role="region" aria-label="Daftar dompet terpantau" className="trn-scroll-x">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="bg-[#0b0e14] border-b border-[var(--trn-border)] text-[10px] uppercase text-[var(--trn-ink-dim)]">
                <tr>
                  <th className="px-3 py-2">Label &amp; Alamat</th>
                  <th className="px-3 py-2">Kategori</th>
                  <th className="px-3 py-2 text-right">WR</th>
                  <th className="px-3 py-2 text-right">Saldo Native</th>
                  <th className="px-3 py-2 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--trn-border)]">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-8 text-center text-[var(--trn-ink-dim)]">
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
                        <td className="px-3 py-2">
                          <div className="font-semibold text-[var(--trn-ink)]">{row.label}</div>
                          <div className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">
                            {row.chain.toUpperCase()} | {shortAddr(row.wallet_address, 8, 6)}
                          </div>
                        </td>
                        <td className="px-3 py-2">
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
                        <td className="trn-mono px-3 py-2 text-right text-[var(--trn-ink-muted)]">
                          {row.win_rate_est_pct}%
                        </td>
                        <td className="trn-mono px-3 py-2 text-right text-[var(--trn-ink)]">
                          {row.last_native_balance !== null
                            ? `${row.last_native_balance.toFixed(4)} ${
                                row.chain === "solana" ? "SOL" : row.chain === "bsc" ? "BNB" : "ETH"
                              }`
                            : "N/A"}
                        </td>
                        <td className="px-3 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setSelectedWallet(row)}
                              className="trn-btn-subtle px-2 py-1 text-[10px] font-semibold"
                            >
                              Live Tx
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

        {/* Right: Live On-Chain RPC Signature Feed */}
        <aside className="trn-panel overflow-hidden flex flex-col xl:col-span-4 max-h-[540px]">
          <div className="flex items-center justify-between border-b border-[var(--trn-border)] bg-[#0b0e14] px-3 py-2">
            <div>
              <h2 className="text-xs font-bold text-[var(--trn-ink)]">Live On-Chain Activity (RPC)</h2>
              <p className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">
                {selectedWallet ? `${selectedWallet.label} (${selectedWallet.chain.toUpperCase()})` : "Klik baris dompet di kiri"}
              </p>
            </div>
            {selectedWallet && (
              <button
                type="button"
                onClick={() => void refetchAct()}
                aria-label="Segarkan transaksi dompet"
                className="trn-btn-subtle p-1 text-[var(--trn-ink-muted)]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${actLoading ? "animate-spin text-[var(--trn-accent)]" : ""}`} />
              </button>
            )}
          </div>

          <div className="trn-scroll flex-1 overflow-y-auto p-3 space-y-2.5">
            {!selectedWallet ? (
              <p className="py-10 text-center text-xs text-[var(--trn-ink-dim)]">
                Pilih salah satu dompet Smart Money / Whale / Rugger untuk melihat saldo real-time dan 15 transaksi terakhir dari Solana Mainnet RPC.
              </p>
            ) : actLoading ? (
              <div className="py-12 text-center text-xs text-[var(--trn-ink-muted)]">
                <Loader2 className="mx-auto mb-2 h-4 w-4 animate-spin text-[var(--trn-accent)]" />
                Membaca getSignaturesForAddress &amp; getBalance...
              </div>
            ) : (
              <>
                <div className="trn-card p-2.5 text-xs">
                  <div className="text-[10px] uppercase text-[var(--trn-ink-dim)]">Live Watch-Only Balance</div>
                  <div className="trn-mono mt-0.5 text-sm font-bold text-[var(--trn-ink)]">
                    {liveBalance ? `${liveBalance.nativeBalance.toFixed(5)} ${liveBalance.symbol}` : "N/A"}
                  </div>
                  <div className="trn-mono mt-0.5 text-[10px] text-[var(--trn-ink-dim)] break-all">
                    {selectedWallet.wallet_address}
                  </div>
                </div>

                {selectedWallet.chain !== "solana" ? (
                  <p className="text-xs text-[var(--trn-ink-dim)]">
                    Feed transaksi RPC live saat ini aktif untuk jaringan Solana (getSignaturesForAddress).
                  </p>
                ) : signatures.length === 0 ? (
                  <p className="text-xs text-[var(--trn-ink-dim)]">
                    Tidak ada signature transaksi terbaru yang dikembalikan RPC.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--trn-border)] rounded border border-[var(--trn-border)]">
                    {signatures.map((sig) => {
                      const href = safeExternalHref(`https://solscan.io/tx/${encodeURIComponent(sig.signature)}`);
                      return (
                        <div key={sig.signature} className="flex items-center justify-between gap-2 px-2.5 py-2 text-[11px]">
                          <div className="min-w-0">
                            <div className="trn-mono flex items-center gap-1.5">
                              <span className={sig.err ? "text-[var(--trn-down)] font-bold" : "text-[var(--trn-up)] font-bold"}>
                                {sig.err ? "ERR" : "OK"}
                              </span>
                              {href ? (
                                <a
                                  href={href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[var(--trn-accent)] hover:underline"
                                >
                                  {shortAddr(sig.signature, 8, 6)}
                                  <ExternalLink className="h-2.5 w-2.5" />
                                </a>
                              ) : (
                                shortAddr(sig.signature, 8, 6)
                              )}
                            </div>
                            <div className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">
                              Slot #{sig.slot.toLocaleString("en-US")}
                              {sig.blockTimeIso
                                ? ` | ${new Date(sig.blockTimeIso).toLocaleTimeString("id-ID")}`
                                : ""}
                            </div>
                          </div>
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
