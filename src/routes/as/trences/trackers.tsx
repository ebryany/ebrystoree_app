import { useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  Ban,
  Loader2,
  Plus,
  Radar,
  RefreshCw,
  Trash2,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { useTrences } from "@/components/trences/trences-context";
import type { SupportedWeb3Chain } from "@/lib/owner-finance-web3.server";
import {
  deleteTrencesWalletTracker,
  refreshTrencesTrackerBalance,
  upsertTrencesWalletTracker,
  type TrencesWalletTrackerRow,
} from "@/lib/trences.functions";

export const Route = createFileRoute("/as/trences/trackers")({
  component: TrencesTrackersPage,
});

const CATEGORY_LABELS: Record<TrencesWalletTrackerRow["category"], string> = {
  smart_money: "Smart Money",
  kol: "KOL",
  whale: "Whale",
  dev_watch: "Dev Watch",
  known_rugger: "Known Rugger (SN031 Block)",
};

function TrencesTrackersPage() {
  const { data, chain, openTokenInspector, refresh } = useTrences();
  const upsertFn = useServerFn(upsertTrencesWalletTracker);
  const deleteFn = useServerFn(deleteTrencesWalletTracker);
  const refreshBalFn = useServerFn(refreshTrencesTrackerBalance);

  const [walletChain, setWalletChain] = useState<SupportedWeb3Chain>(chain);
  const [address, setAddress] = useState("");
  const [label, setLabel] = useState("");
  const [category, setCategory] = useState<TrencesWalletTrackerRow["category"]>("smart_money");
  const [winRate, setWinRate] = useState<number>(65);
  const [notes, setNotes] = useState("");
  const [filterCat, setFilterCat] = useState<"all" | TrencesWalletTrackerRow["category"]>("all");
  const [submitting, setSubmitting] = useState(false);
  const [checkingId, setCheckingId] = useState<string | null>(null);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (address.trim().length < 20 || label.trim().length < 2) {
      toast.error("Isi label dan alamat dompet/kontrak yang valid.");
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

  return (
    <div className="space-y-4">
      {/* Header & Add Form */}
      <section className="trn-panel p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Radar className="h-4 w-4 text-[var(--trn-cyan)]" />
              <h1 className="text-base font-bold text-white">
                Smart Money, KOL, Whale &amp; Known-Rugger Denylist Trackers
              </h1>
            </div>
            <p className="mt-0.5 text-xs text-[var(--trn-ink-muted)]">
              100% Watch-Only Public Address. Alamat berkategori <strong>Known Rugger</strong> otomatis diblokir
              keras oleh aturan <strong>SN031</strong> di mesin Auto-Sniper 100-Rule.
            </p>
          </div>
          <span className="trn-pill-red trn-mono rounded px-2.5 py-1 text-xs font-bold">
            Known Ruggers Blocked: {data.stats.knownRuggerCount}
          </span>
        </div>

        <form onSubmit={handleAdd} className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
          <select
            aria-label="Chain dompet"
            value={walletChain}
            onChange={(e) => setWalletChain(e.target.value as SupportedWeb3Chain)}
            className="trn-mono h-9 rounded-md border border-[var(--trn-border-strong)] bg-black/60 px-2.5 text-xs text-white md:col-span-2"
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
            className="h-9 rounded-md border border-[var(--trn-border-strong)] bg-black/60 px-3 text-xs text-white md:col-span-2"
          />

          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Alamat publik dompet / kontrak token..."
            className="trn-mono h-9 rounded-md border border-[var(--trn-border-strong)] bg-black/60 px-3 text-xs text-white md:col-span-4"
          />

          <select
            aria-label="Kategori tracker"
            value={category}
            onChange={(e) => setCategory(e.target.value as TrencesWalletTrackerRow["category"])}
            className="h-9 rounded-md border border-[var(--trn-border-strong)] bg-black/60 px-2.5 text-xs text-white md:col-span-2"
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
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-sky-500 px-3 text-xs font-extrabold text-slate-950 hover:bg-sky-400 disabled:opacity-50 md:col-span-2"
          >
            {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            Tambah Tracker
          </button>

          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--trn-ink-muted)] md:col-span-12">
            <label className="inline-flex items-center gap-1.5">
              <span>Est. Win-Rate (%):</span>
              <input
                type="number"
                min={0}
                max={100}
                value={winRate}
                onChange={(e) => setWinRate(Number(e.target.value) || 0)}
                className="trn-mono w-16 rounded border border-white/15 bg-black/60 px-2 py-1 text-xs text-white"
              />
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Catatan singkat (opsional)..."
              className="h-8 flex-1 min-w-[200px] rounded border border-white/15 bg-black/50 px-2.5 text-xs text-white"
            />
          </div>
        </form>
      </section>

      {/* Filter Pills + Table */}
      <section className="trn-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(["all", "smart_money", "kol", "whale", "dev_watch", "known_rugger"] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilterCat(cat)}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                filterCat === cat
                  ? "bg-white/15 text-white"
                  : "bg-white/5 text-[var(--trn-ink-muted)] hover:bg-white/10"
              }`}
            >
              {cat === "all" ? `Semua (${data.trackers.length})` : CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="Daftar dompet dan denylist terpantau"
          className="trn-scroll-table rounded-lg border border-[var(--trn-border)]"
        >
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead className="bg-white/5 text-[10px] uppercase tracking-wider text-[var(--trn-ink-muted)]">
              <tr>
                <th className="px-3 py-2">Label &amp; Alamat</th>
                <th className="px-3 py-2">Kategori</th>
                <th className="px-3 py-2 text-right">Est. WR</th>
                <th className="px-3 py-2 text-right">Saldo Native</th>
                <th className="px-3 py-2">Catatan</th>
                <th className="px-3 py-2 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-[var(--trn-ink-dim)]">
                    Belum ada dompet terpantau pada kategori ini. Tambahkan alamat Smart Money atau Known Rugger di atas.
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.id} className="hover:bg-white/5">
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-white">{row.label}</div>
                      <div className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">
                        {row.chain.toUpperCase()} • {row.wallet_address}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold ${
                          row.category === "known_rugger"
                            ? "trn-pill-red"
                            : row.category === "smart_money"
                              ? "trn-pill-green"
                              : "trn-pill-cyan"
                        }`}
                      >
                        {row.category === "known_rugger" ? (
                          <Ban className="h-3 w-3" />
                        ) : (
                          <Wallet className="h-3 w-3" />
                        )}
                        {CATEGORY_LABELS[row.category]}
                      </span>
                    </td>
                    <td className="trn-mono px-3 py-2.5 text-right text-slate-200">
                      {row.win_rate_est_pct}%
                    </td>
                    <td className="trn-mono px-3 py-2.5 text-right text-white">
                      {row.last_native_balance !== null
                        ? `${row.last_native_balance.toFixed(4)} ${
                            row.chain === "solana" ? "SOL" : row.chain === "bsc" ? "BNB" : "ETH"
                          }`
                        : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-[11px] text-[var(--trn-ink-muted)] max-w-xs truncate">
                      {row.notes || "—"}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openTokenInspector(row.chain, row.wallet_address)}
                          className="rounded border border-white/10 bg-white/5 px-2 py-1 text-[10px] font-semibold text-slate-200 hover:bg-white/10"
                        >
                          Audit
                        </button>
                        <button
                          type="button"
                          disabled={checkingId === row.id}
                          onClick={() => void handleRefreshBal(row)}
                          aria-label={`Segarkan saldo ${row.label}`}
                          className="rounded border border-white/10 bg-white/5 p-1 text-slate-300 hover:bg-white/10"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${checkingId === row.id ? "animate-spin" : ""}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(row.id, row.label)}
                          aria-label={`Hapus ${row.label}`}
                          className="rounded border border-red-500/30 bg-red-500/10 p-1 text-red-400 hover:bg-red-500/20"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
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
