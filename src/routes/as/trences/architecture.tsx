import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, Loader2, RefreshCw, Search } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { useTrences, type TerasWeb3ThemePreference } from "@/components/trences/trences-context";
import {
  WEB3_400_ALL_FEATURES,
  WEB3_400_COUNTS,
  WEB3_400_DOMAINS,
  type Web3FeatureDeliveryStatus,
} from "@/lib/trences-web3-400-registry";
import { getTrencesUpstreamHealthFn } from "@/lib/trences.functions";

export const Route = createFileRoute("/as/trences/architecture")({
  component: TrencesWeb3Architecture400Page,
});

function TrencesWeb3Architecture400Page() {
  const { data, themePreference, setThemePreference, resolvedTheme } = useTrences();
  const healthFn = useServerFn(getTrencesUpstreamHealthFn);

  const [domainFilter, setDomainFilter] = useState<number>(0);
  const [statusFilter, setStatusFilter] = useState<"ALL" | Web3FeatureDeliveryStatus>("ALL");
  const [search, setSearch] = useState("");

  const {
    data: healthRes,
    isLoading: healthLoading,
    isFetching: healthFetching,
    refetch: refetchHealth,
  } = useQuery({
    queryKey: ["trences-upstream-health"],
    queryFn: () => healthFn(),
    staleTime: 60_000,
  });

  const filteredFeatures = useMemo(() => {
    const q = search.trim().toLowerCase();
    return WEB3_400_ALL_FEATURES.filter((f) => {
      if (domainFilter !== 0 && f.domainNo !== domainFilter) return false;
      if (statusFilter !== "ALL" && f.status !== statusFilter) return false;
      if (!q) return true;
      return (
        f.id.toLowerCase().includes(q) ||
        f.name.toLowerCase().includes(q) ||
        f.mechanism.toLowerCase().includes(q) ||
        f.domainTitle.toLowerCase().includes(q)
      );
    });
  }, [domainFilter, statusFilter, search]);

  const handleDownloadWatchOnlyBackup = () => {
    const backup = {
      exportedAt: new Date().toISOString(),
      notice: "Watch-only backup (0 private keys, 0 seed phrases).",
      activeProfile: data.activeProfile,
      trackers: data.trackers.map((t) => ({
        chain: t.chain,
        label: t.label,
        category: t.category,
        wallet_address: t.wallet_address,
        notes: t.notes,
      })),
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `teras-web3-watchonly-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Backup konfigurasi watch-only JSON berhasil diunduh (0 private key).");
  };

  const matrix = healthRes && healthRes.ok ? healthRes.matrix : null;

  return (
    <div className="space-y-4">
      {/* Summary & Theme + Watch-Only Backup Controls */}
      <section className="trn-panel p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="trn-display text-base font-bold text-[var(--trn-ink)]">
              Arsitektur Full Web3: 400 Fitur Real (`W3-001` sampai `W3-400`)
            </h1>
            <p className="mt-0.5 text-xs text-[var(--trn-ink-muted)]">
              Pemetaan transparan seluruh 16 domain arsitektur Web3 pada Teras Web3 (0 mockup, 0 private key di server).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Pilih tema tampilan Teras Web3"
              className="flex items-center rounded-full border border-[var(--trn-border)] bg-[var(--trn-surface)] p-0.5 text-[11px]"
            >
              {(["light", "dark", "system"] as TerasWeb3ThemePreference[]).map((pref) => (
                <button
                  key={pref}
                  type="button"
                  onClick={() => setThemePreference(pref)}
                  className={`rounded-full px-2.5 py-1 font-semibold capitalize ${
                    themePreference === pref
                      ? "bg-[var(--trn-pill-bg)] text-[var(--trn-pill-fg)]"
                      : "text-[var(--trn-ink-muted)] hover:text-[var(--trn-ink)]"
                  }`}
                >
                  {pref === "system" ? `System (${resolvedTheme})` : pref}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleDownloadWatchOnlyBackup}
              className="trn-btn-subtle inline-flex h-8 items-center gap-1.5 px-3 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" /> Backup JSON
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
          <div className="trn-card p-3">
            <div className="text-[11px] text-[var(--trn-ink-dim)]">Total arsitektur</div>
            <div className="trn-mono mt-1 text-xl font-semibold text-[var(--trn-ink)]">
              {WEB3_400_COUNTS.total} fitur
            </div>
          </div>
          <div className="trn-card p-3">
            <div className="text-[11px] text-[var(--trn-ink-dim)]">Live aktif (tanpa kunci)</div>
            <div className="trn-mono mt-1 text-xl font-semibold text-[var(--trn-up)]">
              {WEB3_400_COUNTS.liveActive}
            </div>
          </div>
          <div className="trn-card p-3">
            <div className="text-[11px] text-[var(--trn-ink-dim)]">Siap tanda tangan dompet</div>
            <div className="trn-mono mt-1 text-xl font-semibold text-[var(--trn-accent)]">
              {WEB3_400_COUNTS.walletSignReady}
            </div>
          </div>
          <div className="trn-card p-3">
            <div className="text-[11px] text-[var(--trn-ink-dim)]">Opsional kunci API berbayar</div>
            <div className="trn-mono mt-1 text-xl font-semibold text-[var(--trn-warn)]">
              {WEB3_400_COUNTS.envKeyOptional}
            </div>
          </div>
        </div>
      </section>

      {/* Live 12-Provider Upstream Health & Latency Matrix + Optional Enterprise Keys */}
      <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="trn-panel overflow-hidden xl:col-span-8">
          <div className="trn-surface-bar flex items-center justify-between border-b border-[var(--trn-border)] px-4 py-2.5">
            <div>
              <h2 className="trn-display text-xs font-bold text-[var(--trn-ink)]">
                Live Upstream Web3 Provider Health Matrix (12 Node &amp; API)
              </h2>
              <p className="text-[10px] text-[var(--trn-ink-dim)]">
                Probe HTTP 200 &amp; latensi RTT nyata langsung dari server Nitro.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void refetchHealth()}
              className="trn-btn-subtle inline-flex h-7 items-center gap-1 px-2.5 text-[11px] font-semibold"
            >
              <RefreshCw className={`h-3 w-3 ${healthFetching ? "animate-spin" : ""}`} /> Probe Ulang
            </button>
          </div>

          {healthLoading && !matrix ? (
            <div className="py-10 text-center text-xs text-[var(--trn-ink-dim)]">
              <Loader2 className="mx-auto mb-2 h-4 w-4 animate-spin text-[var(--trn-accent)]" />
              Memeriksa 12 endpoint Web3 secara paralel...
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-2 md:grid-cols-3 text-xs">
              {(matrix?.providers ?? []).map((p) => (
                <div key={p.name} className="trn-card flex items-center justify-between gap-2 px-3 py-2">
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[var(--trn-ink)]">{p.name}</div>
                    <div className="text-[10px] text-[var(--trn-ink-dim)]">{p.category}</div>
                  </div>
                  <span className={`trn-tag trn-mono shrink-0 ${p.ok ? "trn-tag-up" : "trn-tag-down"}`}>
                    {p.ok ? `${p.latencyMs}ms` : "DOWN"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="trn-panel p-4 space-y-2.5 xl:col-span-4">
          <h2 className="trn-display text-xs font-bold text-[var(--trn-ink)]">
            Slot API Komersial Opsional (Transparan)
          </h2>
          <p className="text-[11px] text-[var(--trn-ink-muted)]">
            4 fitur enterprise berikut tidak pernah dimockup; otomatis aktif segera setelah env key diisi di server VPS:
          </p>
          <div className="space-y-2">
            {(matrix?.optionalEnterpriseKeys ?? []).map((k) => (
              <div key={k.envVar} className="trn-card p-2.5 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <code className="trn-mono font-bold text-[var(--trn-ink)]">{k.envVar}</code>
                  <span className={`trn-tag trn-mono ${k.configured ? "trn-tag-up" : "trn-tag-warn"}`}>
                    {k.configured ? "ACTIVE" : "NOT SET"}
                  </span>
                </div>
                <div className="text-[11px] text-[var(--trn-ink-muted)]">{k.unlocks}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Complete Interactive 400-Feature Table */}
      <section className="trn-panel overflow-hidden">
        <div className="trn-surface-bar space-y-2.5 border-b border-[var(--trn-border)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(["ALL", "LIVE_ACTIVE", "WALLET_SIGN_READY", "ENV_KEY_OPTIONAL"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-lg px-3 py-1.5 text-[11px] font-medium ${
                    statusFilter === st
                      ? "bg-[var(--trn-pill-bg)] text-[var(--trn-pill-fg)]"
                      : "trn-btn-subtle text-[var(--trn-ink-muted)]"
                  }`}
                >
                  {st === "ALL" ? `Semua (${WEB3_400_COUNTS.total})` : st.replace(/_/g, " ")}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--trn-ink-dim)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari W3-001..W3-400 atau protokol"
                className="trn-input h-8 w-full pl-8 pr-2.5 text-xs"
              />
            </div>
          </div>

          <div className="trn-scroll-x flex items-center gap-1">
            <button
              type="button"
              onClick={() => setDomainFilter(0)}
              className={`trn-mono shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                domainFilter === 0 ? "bg-[var(--trn-pill-bg)] text-[var(--trn-pill-fg)]" : "trn-btn-subtle text-[var(--trn-ink-muted)]"
              }`}
            >
              16 Domain
            </button>
            {WEB3_400_DOMAINS.map((d) => (
              <button
                key={d.code}
                type="button"
                onClick={() => setDomainFilter(d.domainNo)}
                className={`trn-mono shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                  domainFilter === d.domainNo
                    ? "bg-[var(--trn-pill-bg)] text-[var(--trn-pill-fg)]"
                    : "trn-btn-subtle text-[var(--trn-ink-muted)]"
                }`}
              >
                {d.code}
              </button>
            ))}
          </div>
        </div>

        <div tabIndex={0} role="region" aria-label="Tabel 400 fitur arsitektur Web3" className="trn-scroll-x max-h-[560px] overflow-y-auto">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead className="trn-surface-bar sticky top-0 border-b border-[var(--trn-border)] text-[10px] uppercase text-[var(--trn-ink-dim)]">
              <tr>
                <th className="px-3 py-2 w-24">ID</th>
                <th className="px-3 py-2">Fitur Arsitektur Web3</th>
                <th className="px-3 py-2">Implementasi / Protokol Nyata</th>
                <th className="px-3 py-2 w-36">Status</th>
                <th className="px-3 py-2 w-24 text-right">Buka</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--trn-border)]">
              {filteredFeatures.map((f) => (
                <tr key={f.id} className="hover:bg-[var(--trn-row-hover)]">
                  <td className="trn-mono px-3 py-2 font-bold text-[var(--trn-accent)]">{f.id}</td>
                  <td className="px-3 py-2">
                    <div className="font-semibold text-[var(--trn-ink)]">{f.name}</div>
                    <div className="text-[10px] text-[var(--trn-ink-dim)]">
                      {f.domainCode}: {f.domainTitle}
                    </div>
                  </td>
                  <td className="trn-mono px-3 py-2 text-[11px] text-[var(--trn-ink-muted)]">{f.mechanism}</td>
                  <td className="px-3 py-2">
                    <span
                      className={`trn-tag trn-mono ${
                        f.status === "LIVE_ACTIVE"
                          ? "trn-tag-up"
                          : f.status === "WALLET_SIGN_READY"
                            ? "trn-tag-accent"
                            : "trn-tag-warn"
                      }`}
                    >
                      {f.status === "LIVE_ACTIVE"
                        ? "LIVE"
                        : f.status === "WALLET_SIGN_READY"
                          ? "WALLET SIGN"
                          : "ENV KEY"}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Link to={f.routeTo} className="text-xs font-semibold text-[var(--trn-accent)] hover:underline">
                      Buka
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
