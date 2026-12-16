import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Outlet, createFileRoute, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  Briefcase,
  Crosshair,
  ExternalLink,
  Landmark,
  Lock,
  Radar,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Zap,
} from "lucide-react";

import "@/components/trences/trences.css";
import { TrencesContext, type TrencesLoadedData } from "@/components/trences/trences-context";
import { TokenTerminalDrawer } from "@/components/trences/token-terminal-drawer";
import { AdminLoading } from "@/components/admin/admin-ui";
import { SecurityErrorView } from "@/components/security-error-page";
import { usePortalSwitch } from "@/components/security/portal-switcher";
import { SECURITY_DETERRENT_404_DESCRIPTION } from "@/lib/error-page";
import { getMyAccess } from "@/lib/admin.functions";
import type { SupportedWeb3Chain } from "@/lib/owner-finance-web3.server";
import { getTrencesTerminalState } from "@/lib/trences.functions";
import { reportUnauthorizedRouteAccess } from "@/lib/security.functions";
import { useSession } from "@/hooks/use-session";

export const Route = createFileRoute("/as/trences")({
  head: () => ({
    meta: [
      { title: "TRENCES | Pump.fun Terminal & 100-Rule Anti-Rug Sniper" },
      {
        name: "description",
        content:
          "Axiom-style Memecoin Trading Terminal & 100-Feature Defensive Anti-Rug Auto-Sniper khusus Super Administrator EBRYSTORE.",
      },
      { name: "robots", content: "noindex, nofollow, noarchive" },
    ],
  }),
  component: TrencesTerminalLayout,
});

const IDLE_LOCK_MS = 15 * 60 * 1000;
const QUICK_SOL_PRESETS = [0.05, 0.1, 0.25, 0.5, 1];

function TrencesTerminalLayout() {
  const { user, loading: sessionLoading } = useSession();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const queryClient = useQueryClient();
  const { switchPortal, switchingTo } = usePortalSwitch();

  const getAccessFn = useServerFn(getMyAccess);
  const getStateFn = useServerFn(getTrencesTerminalState);
  const reportUnauthFn = useServerFn(reportUnauthorizedRouteAccess);

  const [chain, setChain] = useState<SupportedWeb3Chain>("solana");
  const [quickBuySol, setQuickBuySol] = useState<number>(0.1);
  const [inspectTarget, setInspectTarget] = useState<{
    chain: SupportedWeb3Chain;
    tokenAddress: string;
  } | null>(null);
  const [vaultLocked, setVaultLocked] = useState(false);
  const reportedRef = useRef(false);

  const { data: access, isLoading: accessLoading } = useQuery({
    queryKey: ["admin-access", user?.id],
    queryFn: () => getAccessFn(),
    enabled: Boolean(user),
    staleTime: 60_000,
  });

  const authorized = Boolean(access?.adminPortalVerified && access?.isSuperAdmin);

  const {
    data: stateRes,
    isLoading: stateLoading,
    isFetching: stateFetching,
    refetch: refetchState,
  } = useQuery({
    queryKey: ["trences-terminal-state", chain],
    queryFn: () => getStateFn({ data: { chain } }),
    enabled: authorized,
    staleTime: 18_000,
    refetchInterval: 30_000,
  });

  useEffect(() => {
    if (sessionLoading || accessLoading) return;
    if (!user || !authorized) {
      if (!reportedRef.current) {
        reportedRef.current = true;
        reportUnauthFn({
          data: {
            pathname,
            reasonCode: !user ? "UNAUTHENTICATED_TRENCES" : "NON_SUPER_ADMIN_TRENCES",
          },
        }).catch(() => {});
      }
    }
  }, [sessionLoading, accessLoading, user, authorized, pathname, reportUnauthFn]);

  useEffect(() => {
    if (!authorized) return;
    let timer = window.setTimeout(() => setVaultLocked(true), IDLE_LOCK_MS);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setVaultLocked(true), IDLE_LOCK_MS);
    };
    const events: Array<keyof WindowEventMap> = ["mousemove", "keydown", "pointerdown", "scroll"];
    for (const ev of events) window.addEventListener(ev, reset, { passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const ev of events) window.removeEventListener(ev, reset);
    };
  }, [authorized]);

  const refresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["trences-terminal-state"] });
    await refetchState();
  }, [queryClient, refetchState]);

  const openTokenInspector = useCallback((c: SupportedWeb3Chain, tokenAddress: string) => {
    setInspectTarget({ chain: c, tokenAddress });
  }, []);

  const closeTokenInspector = useCallback(() => {
    setInspectTarget(null);
  }, []);

  const loadedData = stateRes && stateRes.ok ? (stateRes as TrencesLoadedData) : null;

  const ctxValue = useMemo(
    () =>
      loadedData
        ? {
            data: loadedData,
            chain,
            setChain,
            quickBuySol,
            setQuickBuySol,
            inspectTarget,
            openTokenInspector,
            closeTokenInspector,
            refresh,
            isRefreshing: stateFetching,
          }
        : null,
    [
      loadedData,
      chain,
      quickBuySol,
      inspectTarget,
      openTokenInspector,
      closeTokenInspector,
      refresh,
      stateFetching,
    ],
  );

  if (sessionLoading || accessLoading) {
    return <AdminLoading label="Memverifikasi sesi terisolasi Trenches Terminal..." />;
  }

  // Strict 404 deterrent for non-super_admin
  if (!user || !authorized) {
    return (
      <SecurityErrorView
        status={404}
        title="Halaman tidak ditemukan"
        description={SECURITY_DETERRENT_404_DESCRIPTION}
      />
    );
  }

  // Strict MFA AAL2 fail-closed gate
  if (stateRes && !stateRes.ok && stateRes.mfaRequired) {
    return (
      <div className="trn-root flex min-h-screen items-center justify-center p-6">
        <div className="trn-panel w-full max-w-md p-6">
          <div className="mb-3 flex items-center gap-2 text-amber-400">
            <ShieldAlert className="h-5 w-5" />
            <h1 className="text-base font-bold">Verifikasi MFA TOTP (AAL2) Diperlukan</h1>
          </div>
          <p className="text-sm text-[var(--trn-ink-muted)]">
            Portal trading terisolasi <code className="trn-mono text-white">trences-system.ebrystore.my.id</code>{" "}
            mewajibkan sesi Super Admin terverifikasi AAL2.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link
              to="/as/feb/auth/admin"
              search={{ portal: "trences" }}
              className="inline-flex items-center justify-center rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950"
            >
              Verifikasi Ulang MFA
            </Link>
            <button
              type="button"
              onClick={() => void switchPortal("finance", "/as/finance-os")}
              className="inline-flex items-center justify-center rounded-lg border border-white/15 px-4 py-2 text-xs font-semibold text-white"
            >
              Ke Finance OS
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (stateLoading || !ctxValue || !loadedData) {
    return <AdminLoading label="Menyambungkan feed Pump.fun Pulse & 100-Rule Anti-Rug Engine..." />;
  }

  const navItems = [
    { to: "/as/trences", label: "Pulse", icon: Activity, exact: true },
    { to: "/as/trences/sniper", label: "Auto-Sniper 100", icon: Crosshair, exact: false },
    { to: "/as/trences/trackers", label: "Trackers", icon: Radar, exact: false },
    { to: "/as/trences/portfolio", label: "Portfolio", icon: Briefcase, exact: false },
  ];

  return (
    <TrencesContext.Provider value={ctxValue}>
      <div className="trn-root flex flex-col">
        {/* Axiom-Style Single-Row Persistent Top Command Bar */}
        <header className="trn-topbar sticky top-0 z-30 px-3 py-2 lg:px-4">
          <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-2.5">
            {/* Brand + Main Nav */}
            <div className="flex flex-wrap items-center gap-3">
              <Link
                to="/as/trences"
                className="inline-flex items-center gap-2 rounded-lg px-1.5 py-1 text-white hover:bg-white/5"
              >
                <span className="grid h-7 w-7 place-items-center rounded-md bg-sky-500/20 text-[var(--trn-cyan)] ring-1 ring-sky-400/40">
                  <Crosshair className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="leading-none">
                  <span className="trn-mono block text-sm font-extrabold tracking-tight text-white">
                    TRENCES
                  </span>
                  <span className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">
                    ANTI-RUG 100
                  </span>
                </div>
              </Link>

              <nav aria-label="Navigasi Trenches Terminal" className="flex items-center gap-1">
                {navItems.map((item) => {
                  const active = item.exact
                    ? pathname === "/as/trences" || pathname === "/as/trences/"
                    : pathname.startsWith(item.to);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? "bg-white/12 text-white ring-1 ring-white/15"
                          : "text-[var(--trn-ink-muted)] hover:bg-white/5 hover:text-white"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{item.label}</span>
                      {item.to === "/as/trences/sniper" && (
                        <span className="trn-mono rounded bg-emerald-500/20 px-1 text-[10px] text-emerald-300">
                          100
                        </span>
                      )}
                    </Link>
                  );
                })}
              </nav>
            </div>

            {/* Right Telemetry Controls: Chain + Quick Buy SOL Presets + Slippage/MEV + Portal Switch */}
            <div className="flex flex-wrap items-center gap-2">
              {/* Chain Selector */}
              <div
                role="group"
                aria-label="Pilih jaringan blockchain"
                className="flex items-center rounded-md border border-[var(--trn-border)] bg-black/40 p-0.5"
              >
                {(["solana", "base", "bsc"] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setChain(c)}
                    className={`trn-mono rounded px-2 py-1 text-[11px] font-bold uppercase transition-colors ${
                      chain === c
                        ? "bg-sky-500/25 text-[var(--trn-cyan)]"
                        : "text-[var(--trn-ink-dim)] hover:text-white"
                    }`}
                  >
                    {c === "solana" ? "SOL" : c === "base" ? "BASE" : "BSC"}
                  </button>
                ))}
              </div>

              {/* Axiom Quick-Buy SOL Preset Selector */}
              <div
                role="group"
                aria-label="Preset Quick Buy SOL"
                className="hidden items-center gap-1 rounded-md border border-[var(--trn-border)] bg-black/40 px-2 py-1 xl:flex"
              >
                <Zap className="h-3.5 w-3.5 text-[var(--trn-cyan)]" aria-hidden="true" />
                {QUICK_SOL_PRESETS.map((sol) => (
                  <button
                    key={sol}
                    type="button"
                    onClick={() => setQuickBuySol(sol)}
                    className={`trn-mono rounded px-1.5 py-0.5 text-[11px] font-bold transition-colors ${
                      quickBuySol === sol
                        ? "bg-[var(--trn-blue)] text-white"
                        : "text-[var(--trn-ink-muted)] hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    {sol}
                  </button>
                ))}
                <span className="trn-mono ml-1 border-l border-white/10 pl-1.5 text-[10px] text-[var(--trn-ink-dim)]">
                  <SlidersHorizontal className="mr-0.5 inline h-2.5 w-2.5" />
                  {(loadedData.activeProfile.max_slippage_bps / 100).toFixed(1)}%
                  {loadedData.activeProfile.anti_mev_enabled ? " • MEV" : ""}
                </span>
              </div>

              {/* Risk Cap Live Status */}
              <span
                className={`trn-mono inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold ${
                  loadedData.degenRisk.realSwapLocked ? "trn-pill-red" : "trn-pill-green"
                }`}
              >
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                {loadedData.degenRisk.realSwapLocked ? "PAPER ONLY" : "0 KEY • SAFE"}
              </span>

              {/* Cross-Portal Switcher -> Finance OS (as-finance-system) */}
              <button
                type="button"
                disabled={switchingTo === "finance"}
                onClick={() => void switchPortal("finance", "/as/finance-os")}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--trn-border-strong)] bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-white/10"
              >
                <Landmark className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                <span>Finance OS</span>
                <ExternalLink className="h-3 w-3 opacity-60" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => void refresh()}
                aria-label="Segarkan feed Pulse"
                className="grid h-8 w-8 place-items-center rounded-md border border-[var(--trn-border)] bg-white/5 text-[var(--trn-ink-muted)] hover:bg-white/10 hover:text-white"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${stateFetching ? "animate-spin text-[var(--trn-cyan)]" : ""}`} />
              </button>

              <button
                type="button"
                onClick={() => setVaultLocked(true)}
                aria-label="Kunci layar terminal"
                className="grid h-8 w-8 place-items-center rounded-md border border-[var(--trn-border)] bg-white/5 text-[var(--trn-ink-muted)] hover:bg-white/10 hover:text-white"
              >
                <Lock className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </header>

        {/* Main Workspace */}
        <main className="mx-auto w-full max-w-[1680px] flex-1 space-y-3 p-3 lg:p-4">
          {loadedData.migrationPending && (
            <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
              <strong>Mode Preview Lokal (Migrasi Pending):</strong> Tabel{" "}
              <code className="trn-mono">sniper_profiles</code>, <code className="trn-mono">sniper_executions</code>, &{" "}
              <code className="trn-mono">smart_wallet_trackers</code> menunggu penerapan{" "}
              <code className="trn-mono">supabase/migrations/20261216160000_trences_sniper_100.sql</code> ke Supabase.
              Feed Pulse & inspeksi 100-rule live tetap berjalan penuh.
            </div>
          )}

          <Outlet />
        </main>

        <TokenTerminalDrawer />

        {vaultLocked && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Trenches Terminal Terkunci"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6 backdrop-blur-md"
          >
            <div className="trn-panel w-full max-w-sm space-y-4 p-6 text-center">
              <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-white/10 text-[var(--trn-cyan)]">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-white">Trenches Terminal Terkunci</h2>
                <p className="mt-1 text-xs text-[var(--trn-ink-muted)]">
                  Layar dikunci otomatis untuk menjaga privasi posisi & profil sniper Anda.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setVaultLocked(false)}
                className="w-full rounded-lg bg-sky-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-sky-400"
              >
                Buka Kembali Terminal
              </button>
            </div>
          </div>
        )}
      </div>
    </TrencesContext.Provider>
  );
}
