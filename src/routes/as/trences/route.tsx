import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Outlet, createFileRoute, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Lock, RefreshCw, ShieldAlert } from "lucide-react";

import "@/components/trences/trences.css";
import {
  TrencesContext,
  fmtPriceUsd,
  type TrencesLoadedData,
} from "@/components/trences/trences-context";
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
      { title: "TRENCES | Multi-Market Trading Terminal & 100-Rule Anti-Rug Sniper" },
      {
        name: "description",
        content:
          "Terminal trading multi-pasar (Pulse, Discover, Sniper 100, Trackers, Hyperliquid Perpetuals, DeFi Yield, RugCheck Vision, Portfolio) khusus Super Administrator EBRYSTORE.",
      },
      { name: "robots", content: "noindex, nofollow, noarchive" },
    ],
  }),
  component: TrencesTerminalLayout,
});

const IDLE_LOCK_MS = 15 * 60 * 1000;
const QUICK_SOL_PRESETS = [0.05, 0.1, 0.25, 0.5, 1];

const NAV_ITEMS = [
  { to: "/as/trences/discover" as const, label: "Discover", exact: false },
  { to: "/as/trences" as const, label: "Pulse", exact: true },
  { to: "/as/trences/sniper" as const, label: "Sniper 100", exact: false },
  { to: "/as/trences/trackers" as const, label: "Trackers", exact: false },
  { to: "/as/trences/perpetuals" as const, label: "Perpetuals", exact: false },
  { to: "/as/trences/yield" as const, label: "Yield", exact: false },
  { to: "/as/trences/vision" as const, label: "Vision", exact: false },
  { to: "/as/trences/portfolio" as const, label: "Portfolio", exact: false },
];

const CHAIN_OPTIONS: Array<{ id: SupportedWeb3Chain; label: string }> = [
  { id: "solana", label: "SOL" },
  { id: "base", label: "BASE" },
  { id: "bsc", label: "BSC" },
  { id: "ethereum", label: "ETH" },
];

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

  if (!user || !authorized) {
    return (
      <SecurityErrorView
        status={404}
        title="Halaman tidak ditemukan"
        description={SECURITY_DETERRENT_404_DESCRIPTION}
      />
    );
  }

  if (stateRes && !stateRes.ok && stateRes.mfaRequired) {
    return (
      <div className="trn-root flex min-h-screen items-center justify-center p-6">
        <div className="trn-panel w-full max-w-md p-6">
          <div className="mb-3 flex items-center gap-2 text-[var(--trn-warn)]">
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            <h1 className="text-base font-bold text-[var(--trn-ink)]">
              Verifikasi MFA TOTP (AAL2) Diperlukan
            </h1>
          </div>
          <p className="text-xs leading-relaxed text-[var(--trn-ink-muted)]">
            Portal trading terisolasi{" "}
            <code className="trn-mono text-[var(--trn-ink)]">trences-system.ebrystore.my.id</code>{" "}
            mewajibkan sesi Super Admin terverifikasi AAL2.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link
              to="/as/feb/auth/admin"
              search={{ portal: "trences" }}
              className="trn-btn-primary inline-flex items-center justify-center px-4 py-2 text-xs"
            >
              Verifikasi Ulang MFA
            </Link>
            <button
              type="button"
              onClick={() => void switchPortal("finance", "/as/finance-os")}
              className="trn-btn-subtle inline-flex items-center justify-center px-4 py-2 text-xs font-semibold"
            >
              Buka Finance OS
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (stateLoading || !ctxValue || !loadedData) {
    return <AdminLoading label="Menyambungkan feed live Jupiter, Hyperliquid, GeckoTerminal & RugCheck..." />;
  }

  const { ticker } = loadedData;
  const syncTime = ticker.updatedAt
    ? new Date(ticker.updatedAt).toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "N/A";

  return (
    <TrencesContext.Provider value={ctxValue}>
      <div className="trn-root flex min-h-dvh flex-col pb-9">
        {/* Top Command Navigation Bar (Axiom 8-Workspace Single-Row) */}
        <header className="trn-topbar sticky top-0 z-30">
          <div className="mx-auto flex max-w-[1760px] items-center justify-between gap-3 px-3">
            {/* Brand + Scrollable 8-Workspace Navigation */}
            <div className="flex min-w-0 flex-1 items-center gap-4">
              <Link
                to="/as/trences"
                className="flex shrink-0 items-center gap-2 py-2.5 text-[var(--trn-ink)]"
              >
                <span className="trn-mono grid h-6 w-6 place-items-center rounded border border-[var(--trn-border-strong)] bg-[var(--trn-elevated)] text-[11px] font-bold text-[var(--trn-accent)]">
                  TR
                </span>
                <span className="trn-mono text-xs font-extrabold tracking-wide">TRENCES</span>
              </Link>

              <nav
                aria-label="Navigasi utama Trenches Terminal"
                className="trn-scroll-x flex min-w-0 items-center gap-0.5"
              >
                {NAV_ITEMS.map((item) => {
                  const active = item.exact
                    ? pathname === "/as/trences" || pathname === "/as/trences/"
                    : pathname.startsWith(item.to);
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      data-active={active ? "true" : "false"}
                      className="trn-nav-link px-2.5 py-3 text-xs font-semibold"
                    >
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
            </div>

            {/* Right Controls: Chain + Quick-Buy SOL + Finance OS Switch + Refresh + Lock */}
            <div className="flex shrink-0 items-center gap-2 py-1.5">
              <div
                role="group"
                aria-label="Pilih jaringan blockchain"
                className="hidden items-center rounded border border-[var(--trn-border)] bg-[#090c12] p-0.5 sm:flex"
              >
                {CHAIN_OPTIONS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setChain(c.id)}
                    className={`trn-mono rounded px-2 py-1 text-[11px] font-bold transition-colors ${
                      chain === c.id
                        ? "bg-[var(--trn-accent-soft)] text-[#8ab4ff]"
                        : "text-[var(--trn-ink-dim)] hover:text-[var(--trn-ink)]"
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              <div
                role="group"
                aria-label="Preset Quick Buy SOL"
                className="hidden items-center gap-0.5 rounded border border-[var(--trn-border)] bg-[#090c12] px-1.5 py-0.5 2xl:flex"
              >
                <span className="trn-mono px-1 text-[10px] text-[var(--trn-ink-dim)]">BUY</span>
                {QUICK_SOL_PRESETS.map((sol) => (
                  <button
                    key={sol}
                    type="button"
                    onClick={() => setQuickBuySol(sol)}
                    className={`trn-mono rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                      quickBuySol === sol
                        ? "bg-[var(--trn-accent)] text-[#060911]"
                        : "text-[var(--trn-ink-muted)] hover:text-[var(--trn-ink)]"
                    }`}
                  >
                    {sol}
                  </button>
                ))}
                <span className="trn-mono ml-1 border-l border-[var(--trn-border)] pl-1.5 text-[10px] text-[var(--trn-ink-dim)]">
                  {(loadedData.activeProfile.max_slippage_bps / 100).toFixed(1)}%
                </span>
              </div>

              <button
                type="button"
                disabled={switchingTo === "finance"}
                onClick={() => void switchPortal("finance", "/as/finance-os")}
                className="trn-btn-subtle hidden px-2.5 py-1.5 text-[11px] font-semibold md:inline-flex"
              >
                {switchingTo === "finance" ? "Membuka..." : "Finance OS"}
              </button>

              <button
                type="button"
                onClick={() => void refresh()}
                aria-label="Segarkan data pasar"
                className="trn-btn-subtle grid h-7 w-7 place-items-center text-[var(--trn-ink-muted)] hover:text-[var(--trn-ink)]"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${stateFetching ? "animate-spin text-[var(--trn-accent)]" : ""}`}
                />
              </button>

              <button
                type="button"
                onClick={() => setVaultLocked(true)}
                aria-label="Kunci layar terminal"
                className="trn-btn-subtle grid h-7 w-7 place-items-center text-[var(--trn-ink-muted)] hover:text-[var(--trn-ink)]"
              >
                <Lock className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </header>

        {/* Workspace Outlet */}
        <main className="mx-auto w-full max-w-[1760px] flex-1 space-y-3 p-3">
          {loadedData.migrationPending && (
            <div className="rounded border border-[var(--trn-warn)]/35 bg-[var(--trn-warn-soft)] px-3 py-2 text-xs text-[var(--trn-ink)]">
              <strong className="text-[var(--trn-warn)]">Migrasi DB Pending:</strong> Terapkan{" "}
              <code className="trn-mono">20261216160000_trences_sniper_100.sql</code> ke Supabase untuk menyimpan profil
              sniper &amp; log eksekusi. Feed pasar live tetap berjalan penuh.
            </div>
          )}

          <Outlet />
        </main>

        {/* Axiom-Style Persistent Bottom Live Telemetry Bar */}
        <footer
          aria-label="Telemetri pasar langsung"
          className="trn-statusbar fixed inset-x-0 bottom-0 z-20 px-3 py-1.5"
        >
          <div className="mx-auto flex max-w-[1760px] items-center justify-between gap-4 overflow-x-auto text-[11px]">
            <div className="trn-mono flex shrink-0 items-center gap-4">
              <span className="inline-flex items-center gap-1.5 text-[var(--trn-up)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--trn-up)]" aria-hidden="true" />
                LIVE
              </span>
              <span className="text-[var(--trn-ink-muted)]">
                SOL{" "}
                <strong className="text-[var(--trn-ink)]">
                  {ticker.solUsd > 0 ? fmtPriceUsd(ticker.solUsd) : "N/A"}
                </strong>
              </span>
              <span className="text-[var(--trn-ink-muted)]">
                BTC{" "}
                <strong className="text-[var(--trn-ink)]">
                  {ticker.btcUsd > 0 ? fmtPriceUsd(ticker.btcUsd) : "N/A"}
                </strong>
              </span>
              <span className="text-[var(--trn-ink-muted)]">
                ETH{" "}
                <strong className="text-[var(--trn-ink)]">
                  {ticker.ethUsd > 0 ? fmtPriceUsd(ticker.ethUsd) : "N/A"}
                </strong>
              </span>
              <span className="hidden text-[var(--trn-ink-muted)] lg:inline">
                JITO P50/P95{" "}
                <strong className="text-[var(--trn-ink)]">
                  {ticker.jitoTipP50Sol !== null
                    ? `${ticker.jitoTipP50Sol.toFixed(5)} / ${(ticker.jitoTipP95Sol ?? 0).toFixed(4)} SOL`
                    : "N/A"}
                </strong>
              </span>
              <span className="hidden text-[var(--trn-ink-muted)] xl:inline">
                SOL PRIO{" "}
                <strong className="text-[var(--trn-ink)]">
                  {ticker.solanaPriorityMicroLamports !== null
                    ? `${ticker.solanaPriorityMicroLamports.toLocaleString("en-US")} uL`
                    : "N/A"}
                </strong>
              </span>
              {ticker.solanaSlot !== null && (
                <span className="hidden text-[var(--trn-ink-dim)] 2xl:inline">
                  SLOT #{ticker.solanaSlot.toLocaleString("en-US")}
                </span>
              )}
            </div>

            <div className="trn-mono flex shrink-0 items-center gap-3 text-[10px]">
              <span
                className={
                  loadedData.degenRisk.realSwapLocked ? "text-[var(--trn-down)]" : "text-[var(--trn-up)]"
                }
              >
                {loadedData.degenRisk.realSwapLocked ? "RISK-CAP: PAPER ONLY" : "NON-CUSTODIAL (0 KEY)"}
              </span>
              <span className="text-[var(--trn-ink-dim)]">SYNC {syncTime}</span>
            </div>
          </div>
        </footer>

        <TokenTerminalDrawer />

        {vaultLocked && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Trenches Terminal Terkunci"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6"
          >
            <div className="trn-panel w-full max-w-sm space-y-4 p-6 text-center">
              <div className="mx-auto grid h-10 w-10 place-items-center rounded border border-[var(--trn-border-strong)] bg-[var(--trn-elevated)] text-[var(--trn-accent)]">
                <Lock className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[var(--trn-ink)]">Trenches Terminal Terkunci</h2>
                <p className="mt-1 text-xs text-[var(--trn-ink-muted)]">
                  Layar dikunci otomatis untuk menjaga privasi posisi dan profil sniper Anda.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setVaultLocked(false)}
                className="trn-btn-primary w-full px-4 py-2 text-xs"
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
