import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, Outlet, createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Eye, EyeOff, Lock, Moon, RefreshCw, Search, ShieldAlert, Sun, Wallet, X } from "@/components/icons/lucide-compat";

import "@/components/trences/trences.css";
import { TerasMark } from "@/components/threads/teras-brand";
import {
  TrencesContext,
  fmtPriceUsd,
  maskValue,
  shortAddr,
  type TerasWeb3ThemePreference,
  type TrencesLoadedData,
} from "@/components/trences/trences-context";
import { TrencesWalletProvider, useTrencesWallet } from "@/components/trences/wallet-provider";
import { TrencesEvmWalletProvider, useTrencesEvmWallet } from "@/components/trences/evm-wallet-provider";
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
      { title: "Teras Web3 | Terminal Multi-Chain & 400-Fitur Arsitektur Non-Custodial" },
      {
        name: "description",
        content:
          "Teras Web3: terminal trading & arsitektur Web3 non-custodial 10 workspace dengan tema Teras Social Media khusus Super Administrator EBRYSTORE.",
      },
      { name: "robots", content: "noindex, nofollow, noarchive" },
    ],
  }),
  component: TrencesTerminalLayoutRoot,
});

const IDLE_LOCK_MS = 15 * 60 * 1000;
const THEME_STORAGE_KEY = "ebry-teras-web3-theme";
const QUICK_SOL_PRESETS = [0.05, 0.1, 0.25, 0.5, 1];

const NAV_ITEMS = [
  { to: "/as/trences/discover" as const, label: "Discover", exact: false },
  { to: "/as/trences" as const, label: "Pulse", exact: true },
  { to: "/as/trences/sniper" as const, label: "Sniper 100", exact: false },
  { to: "/as/trences/trackers" as const, label: "Trackers", exact: false },
  { to: "/as/trences/perpetuals" as const, label: "Perpetuals", exact: false },
  { to: "/as/trences/yield" as const, label: "Yield", exact: false },
  { to: "/as/trences/vision" as const, label: "Vision", exact: false },
  { to: "/as/trences/bridge" as const, label: "Bridge & EVM", exact: false },
  { to: "/as/trences/portfolio" as const, label: "Portfolio", exact: false },
  { to: "/as/trences/architecture" as const, label: "Web3 400", exact: false },
];

const CHAIN_OPTIONS: Array<{ id: SupportedWeb3Chain; label: string }> = [
  { id: "solana", label: "SOL" },
  { id: "base", label: "BASE" },
  { id: "bsc", label: "BSC" },
  { id: "ethereum", label: "ETH" },
];

function TrencesTerminalLayoutRoot() {
  return (
    <TrencesWalletProvider>
      <TrencesEvmWalletProvider>
        <TrencesTerminalLayoutInner />
      </TrencesEvmWalletProvider>
    </TrencesWalletProvider>
  );
}

function TrencesTerminalLayoutInner() {
  const { user, loading: sessionLoading } = useSession();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { switchPortal, switchingTo } = usePortalSwitch();
  const wallet = useTrencesWallet();
  const evmWallet = useTrencesEvmWallet();

  const getAccessFn = useServerFn(getMyAccess);
  const getStateFn = useServerFn(getTrencesTerminalState);
  const reportUnauthFn = useServerFn(reportUnauthorizedRouteAccess);

  const [chain, setChain] = useState<SupportedWeb3Chain>("solana");
  const [quickBuySol, setQuickBuySol] = useState<number>(0.1);
  const [stealthMode, setStealthMode] = useState<boolean>(false);
  const [themePreference, setThemePreferenceState] = useState<TerasWeb3ThemePreference>("light");
  const [systemDark, setSystemDark] = useState<boolean>(false);
  const [cmdOpen, setCmdOpen] = useState<boolean>(false);
  const [cmdQuery, setCmdQuery] = useState<string>("");
  const [inspectTarget, setInspectTarget] = useState<{
    chain: SupportedWeb3Chain;
    tokenAddress: string;
  } | null>(null);
  const [vaultLocked, setVaultLocked] = useState(false);
  const reportedRef = useRef(false);

  // Sync Teras Light/Dark preference with localStorage, cross-tab storage event, & matchMedia change
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === "light" || saved === "dark" || saved === "system") {
        setThemePreferenceState(saved);
      }
    } catch {
      // ignore storage errors
    }

    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    setSystemDark(mq.matches);
    const onMq = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", onMq);

    const onStorage = (e: StorageEvent) => {
      if (e.key !== THEME_STORAGE_KEY) return;
      if (e.newValue === "light" || e.newValue === "dark" || e.newValue === "system") {
        setThemePreferenceState(e.newValue);
      } else {
        setThemePreferenceState("light");
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      mq.removeEventListener("change", onMq);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const setThemePreference = useCallback((pref: TerasWeb3ThemePreference) => {
    setThemePreferenceState(pref);
    try {
      if (pref === "system") window.localStorage.removeItem(THEME_STORAGE_KEY);
      else window.localStorage.setItem(THEME_STORAGE_KEY, pref);
    } catch {
      // ignore storage errors
    }
  }, []);

  const resolvedTheme: "light" | "dark" =
    themePreference === "system" ? (systemDark ? "dark" : "light") : themePreference;

  const toggleTheme = useCallback(() => {
    const next: "light" | "dark" = resolvedTheme === "dark" ? "light" : "dark";
    setThemePreference(next);
  }, [resolvedTheme, setThemePreference]);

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

  // Global shortcuts: Ctrl+Shift+H (Stealth), Ctrl+K (Command Palette), Esc (Close Palette)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "h") {
        e.preventDefault();
        setStealthMode((s) => !s);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((o) => !o);
      } else if (e.key === "Escape") {
        setCmdOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Idle Auto-Lock + Disconnect both Solana & EVM wallets (W3-019)
  useEffect(() => {
    if (!authorized) return;
    const triggerLock = () => {
      setVaultLocked(true);
      void wallet.disconnectWallet();
      evmWallet.disconnectEvmWallet();
    };
    let timer = window.setTimeout(triggerLock, IDLE_LOCK_MS);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(triggerLock, IDLE_LOCK_MS);
    };
    const events: Array<keyof WindowEventMap> = ["mousemove", "keydown", "pointerdown", "scroll"];
    for (const ev of events) window.addEventListener(ev, reset, { passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const ev of events) window.removeEventListener(ev, reset);
    };
  }, [authorized, wallet.disconnectWallet, evmWallet.disconnectEvmWallet]);

  const refresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["trences-terminal-state"] });
    await refetchState();
    await wallet.refreshHoldings();
  }, [queryClient, refetchState, wallet.refreshHoldings]);

  const toggleStealthMode = useCallback(() => {
    setStealthMode((s) => !s);
  }, []);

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
            stealthMode,
            toggleStealthMode,
            themePreference,
            resolvedTheme,
            setThemePreference,
            toggleTheme,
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
      stealthMode,
      toggleStealthMode,
      themePreference,
      resolvedTheme,
      setThemePreference,
      toggleTheme,
      inspectTarget,
      openTokenInspector,
      closeTokenInspector,
      refresh,
      stateFetching,
    ],
  );

  const handleCmdSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = cmdQuery.trim();
    if (!cleaned) return;
    if (/^[1-9A-HJ-NP-Za-km-z]{32,48}$/.test(cleaned)) {
      openTokenInspector("solana", cleaned);
      setCmdOpen(false);
      setCmdQuery("");
      return;
    }
    if (/^0x[a-fA-F0-9]{40}$/.test(cleaned)) {
      openTokenInspector(chain === "solana" ? "base" : chain, cleaned);
      setCmdOpen(false);
      setCmdQuery("");
      return;
    }
    const matchedNav = NAV_ITEMS.find((n) => n.label.toLowerCase().includes(cleaned.toLowerCase()));
    if (matchedNav) {
      void navigate({ to: matchedNav.to });
      setCmdOpen(false);
      setCmdQuery("");
    }
  };

  if (sessionLoading || accessLoading) {
    return <AdminLoading label="Memverifikasi sesi terisolasi Teras Web3..." />;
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
      <div data-trn-theme={resolvedTheme} className="trn-root flex min-h-screen items-center justify-center p-6">
        <div className="trn-panel w-full max-w-md p-6">
          <div className="mb-3 flex items-center gap-2 text-[var(--trn-warn)]">
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            <h1 className="trn-display text-base font-bold text-[var(--trn-ink)]">
              Verifikasi MFA TOTP (AAL2) Diperlukan
            </h1>
          </div>
          <p className="text-xs leading-relaxed text-[var(--trn-ink-muted)]">
            Portal Teras Web3{" "}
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
    return <AdminLoading label="Menyambungkan Teras Web3 (Solana, Hyperliquid, DeFiLlama, deBridge & EVM)..." />;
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
      <div data-trn-theme={resolvedTheme} className="trn-root flex min-h-dvh flex-col pb-10">
        {/* Teras Social Media Signature Header */}
        <header className="trn-topbar sticky top-0 z-30">
          <div className="mx-auto max-w-[1680px] px-3 sm:px-4">
            {/* Row 1: Teras Brand + Search Pill + Wallet + Theme + Controls */}
            <div className="flex items-center justify-between gap-3 py-2.5">
              <div className="flex items-center gap-3">
                <Link
                  to="/as/trences"
                  className="inline-flex select-none items-center gap-2 text-[var(--trn-ink)]"
                >
                  <TerasMark className="size-[22px] shrink-0" />
                  <span className="trn-display text-[17px] font-semibold leading-none tracking-[-0.025em]">
                    Teras
                  </span>
                  <span className="trn-tag trn-tag-accent trn-mono">Web3</span>
                </Link>

                <button
                  type="button"
                  onClick={() => setCmdOpen(true)}
                  className="trn-btn-subtle hidden h-9 items-center gap-2 px-3 text-xs text-[var(--trn-ink-muted)] md:inline-flex"
                >
                  <Search className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  <span>Cari CA atau menu</span>
                  <kbd className="trn-kbd">Ctrl K</kbd>
                </button>
              </div>

              <div className="flex items-center gap-2">
                {/* Chain Switcher (nested 8px -> 6px radius) */}
                <div
                  role="group"
                  aria-label="Pilih jaringan blockchain"
                  className="hidden items-center gap-0.5 rounded-lg border border-[var(--trn-border)] bg-[var(--trn-surface)] p-0.5 lg:flex"
                >
                  {CHAIN_OPTIONS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setChain(c.id)}
                      className={`trn-mono rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        chain === c.id
                          ? "bg-[var(--trn-pill-bg)] text-[var(--trn-pill-fg)]"
                          : "text-[var(--trn-ink-muted)] hover:text-[var(--trn-ink)]"
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>

                {/* Quick Buy SOL Presets (WCAG AA pill-bg contrast in both Light & Dark) */}
                <div
                  role="group"
                  aria-label="Preset Quick Buy SOL"
                  className="hidden items-center gap-0.5 rounded-lg border border-[var(--trn-border)] bg-[var(--trn-surface)] px-1.5 py-0.5 2xl:flex"
                >
                  <span className="trn-mono px-1.5 text-[10px] font-medium text-[var(--trn-ink-dim)]">SOL</span>
                  {QUICK_SOL_PRESETS.map((sol) => (
                    <button
                      key={sol}
                      type="button"
                      onClick={() => setQuickBuySol(sol)}
                      className={`trn-mono rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                        quickBuySol === sol
                          ? "bg-[var(--trn-pill-bg)] text-[var(--trn-pill-fg)]"
                          : "text-[var(--trn-ink-muted)] hover:text-[var(--trn-ink)]"
                      }`}
                    >
                      {sol}
                    </button>
                  ))}
                </div>

                {/* Real Non-Custodial Wallet Connect */}
                <button
                  type="button"
                  onClick={() => wallet.setWalletModalOpen(true)}
                  className={`trn-mono inline-flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-medium ${
                    wallet.walletAddress
                      ? "border border-[var(--trn-up)]/35 bg-[var(--trn-up-soft)] text-[var(--trn-up)]"
                      : "trn-btn-primary"
                  }`}
                >
                  <Wallet className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  {wallet.walletAddress ? (
                    <>
                      <span>{maskValue(shortAddr(wallet.walletAddress, 4, 4), stealthMode)}</span>
                      {wallet.holdings && (
                        <span className="hidden text-[var(--trn-ink)] sm:inline">
                          {maskValue(`${wallet.holdings.solBalance.toFixed(3)} SOL`, stealthMode)}
                        </span>
                      )}
                    </>
                  ) : (
                    <span>Connect Wallet</span>
                  )}
                </button>

                {/* Teras Light / Dark Toggle */}
                <button
                  type="button"
                  onClick={toggleTheme}
                  title={resolvedTheme === "dark" ? "Beralih ke Teras Light" : "Beralih ke Teras Dark"}
                  aria-label={resolvedTheme === "dark" ? "Beralih ke mode terang" : "Beralih ke mode gelap"}
                  className="trn-btn-subtle grid h-9 w-9 place-items-center text-[var(--trn-ink-muted)] hover:text-[var(--trn-ink)]"
                >
                  {resolvedTheme === "dark" ? (
                    <Sun className="h-4 w-4" strokeWidth={1.5} />
                  ) : (
                    <Moon className="h-4 w-4" strokeWidth={1.5} />
                  )}
                </button>

                <button
                  type="button"
                  onClick={toggleStealthMode}
                  title="Mode Privasi Stealth (Ctrl+Shift+H)"
                  aria-label={stealthMode ? "Matikan mode privasi" : "Aktifkan mode privasi"}
                  className={`trn-btn-subtle grid h-9 w-9 place-items-center ${
                    stealthMode ? "text-[var(--trn-accent)]" : "text-[var(--trn-ink-muted)]"
                  }`}
                >
                  {stealthMode ? (
                    <EyeOff className="h-4 w-4" strokeWidth={1.5} />
                  ) : (
                    <Eye className="h-4 w-4" strokeWidth={1.5} />
                  )}
                </button>

                <button
                  type="button"
                  disabled={switchingTo === "finance"}
                  onClick={() => void switchPortal("finance", "/as/finance-os")}
                  className="trn-btn-subtle hidden h-9 items-center px-3 text-xs font-medium xl:inline-flex"
                >
                  {switchingTo === "finance" ? "Memuat" : "Finance OS"}
                </button>

                <button
                  type="button"
                  onClick={() => void refresh()}
                  aria-label="Segarkan data pasar"
                  className="trn-btn-subtle grid h-9 w-9 place-items-center text-[var(--trn-ink-muted)] hover:text-[var(--trn-ink)]"
                >
                  <RefreshCw
                    strokeWidth={1.5}
                    className={`h-4 w-4 ${stateFetching ? "animate-spin text-[var(--trn-accent)]" : ""}`}
                  />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setVaultLocked(true);
                    void wallet.disconnectWallet();
                    evmWallet.disconnectEvmWallet();
                  }}
                  aria-label="Kunci layar terminal"
                  className="trn-btn-subtle grid h-9 w-9 place-items-center text-[var(--trn-ink-muted)] hover:text-[var(--trn-ink)]"
                >
                  <Lock className="h-4 w-4" strokeWidth={1.5} />
                </button>
              </div>
            </div>

            {/* Row 2: Signature Teras Social Media Obsidian Pill Navigation (10 Workspaces) */}
            <nav
              aria-label="Navigasi utama Teras Web3"
              className="trn-scroll-x flex items-center gap-1.5 border-t border-[var(--trn-border)] py-2"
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
                    className="trn-nav-link px-3.5 py-1.5 text-xs font-semibold"
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1680px] flex-1 space-y-3 p-3 sm:p-4">
          {loadedData.migrationPending && (
            <div className="rounded-xl border border-[var(--trn-warn)]/35 bg-[var(--trn-warn-soft)] px-4 py-2.5 text-xs text-[var(--trn-ink)]">
              <strong className="text-[var(--trn-warn)]">Migrasi DB Pending:</strong> Terapkan{" "}
              <code className="trn-mono">20261216160000_trences_sniper_100.sql</code> ke Supabase untuk menyimpan profil
              sniper &amp; log eksekusi. Feed pasar live tetap berjalan penuh.
            </div>
          )}

          <Outlet />
        </main>

        {/* Teras Clean Sticky Bottom Live Telemetry Strip */}
        <footer
          aria-label="Telemetri pasar langsung"
          className="trn-statusbar fixed inset-x-0 bottom-0 z-20 px-3 py-2"
        >
          <div className="mx-auto flex max-w-[1680px] items-center justify-between gap-4 overflow-x-auto text-[11px]">
            <div className="trn-mono flex shrink-0 items-center gap-4">
              <span className="inline-flex items-center gap-1.5 font-bold text-[var(--trn-up)]">
                <span className="h-2 w-2 rounded-full bg-[var(--trn-up)]" aria-hidden="true" />
                LIVE
              </span>
              <span className="text-[var(--trn-ink-muted)]">
                SOL <strong className="text-[var(--trn-ink)]">{ticker.solUsd > 0 ? fmtPriceUsd(ticker.solUsd) : "N/A"}</strong>
              </span>
              <span className="text-[var(--trn-ink-muted)]">
                BTC <strong className="text-[var(--trn-ink)]">{ticker.btcUsd > 0 ? fmtPriceUsd(ticker.btcUsd) : "N/A"}</strong>
              </span>
              <span className="text-[var(--trn-ink-muted)]">
                ETH <strong className="text-[var(--trn-ink)]">{ticker.ethUsd > 0 ? fmtPriceUsd(ticker.ethUsd) : "N/A"}</strong>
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
                PRIO{" "}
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
              <span className={wallet.walletAddress ? "font-bold text-[var(--trn-up)]" : "text-[var(--trn-ink-dim)]"}>
                SOL: {wallet.walletAddress ? (wallet.siwsVerified ? "SIWS OK" : "CONNECTED") : "OFF"}
              </span>
              <span className={evmWallet.evmAddress ? "font-bold text-[var(--trn-up)]" : "text-[var(--trn-ink-dim)]"}>
                EVM: {evmWallet.evmAddress ? shortAddr(evmWallet.evmAddress, 4, 3) : "OFF"}
              </span>
              <span className="text-[var(--trn-ink-dim)]">SYNC {syncTime}</span>
            </div>
          </div>
        </footer>

        <TokenTerminalDrawer />

        {/* Global Ctrl+K Command Palette (W3-188) */}
        {cmdOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Pencarian cepat Teras Web3"
            className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 p-4 pt-20"
            onClick={(e) => {
              if (e.target === e.currentTarget) setCmdOpen(false);
            }}
          >
            <div className="trn-panel w-full max-w-lg overflow-hidden">
              <form onSubmit={handleCmdSubmit} className="flex items-center gap-2 border-b border-[var(--trn-border)] px-4 py-3">
                <Search className="h-4 w-4 text-[var(--trn-ink-dim)]" strokeWidth={1.5} />
                <input
                  type="text"
                  autoFocus
                  value={cmdQuery}
                  onChange={(e) => setCmdQuery(e.target.value)}
                  placeholder="Tempel alamat kontrak Solana/EVM atau nama workspace"
                  className="trn-mono flex-1 rounded-md bg-transparent px-1.5 py-1 text-xs text-[var(--trn-ink)] focus-visible:outline-2 focus-visible:outline-[var(--trn-accent)]"
                />
                <button
                  type="button"
                  onClick={() => setCmdOpen(false)}
                  aria-label="Tutup pencarian cepat"
                  className="trn-btn-subtle grid h-8 w-8 place-items-center"
                >
                  <X className="h-4 w-4" strokeWidth={1.5} />
                </button>
              </form>
              <div className="p-3 space-y-2">
                <div className="px-2 text-xs font-medium text-[var(--trn-ink-dim)]">
                  Workspace Teras Web3
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {NAV_ITEMS.filter(
                    (n) => !cmdQuery.trim() || n.label.toLowerCase().includes(cmdQuery.trim().toLowerCase()),
                  ).map((n) => (
                    <button
                      key={n.to}
                      type="button"
                      onClick={() => {
                        void navigate({ to: n.to });
                        setCmdOpen(false);
                        setCmdQuery("");
                      }}
                      className="trn-card px-3 py-2 text-left text-xs font-semibold text-[var(--trn-ink)]"
                    >
                      {n.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {vaultLocked && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Teras Web3 Terkunci"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6"
          >
            <div className="trn-panel w-full max-w-sm space-y-4 p-6 text-center">
              <div className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-[var(--trn-surface)] text-[var(--trn-ink)]">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <h2 className="trn-display text-sm font-bold text-[var(--trn-ink)]">Teras Web3 Terkunci</h2>
                <p className="mt-1 text-xs text-[var(--trn-ink-muted)]">
                  Layar dikunci otomatis dan koneksi wallet diputus demi menjaga keamanan sesi Anda.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setVaultLocked(false)}
                className="trn-btn-primary w-full px-4 py-2.5 text-xs"
              >
                Buka Kembali Teras Web3
              </button>
            </div>
          </div>
        )}
      </div>
    </TrencesContext.Provider>
  );
}
