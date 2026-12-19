import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Outlet, createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Globe,
  LayoutGrid,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Radio,
  Search,
  Shield,
  ShieldCheck,
  Sun,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { AccessProvider, AdminLoading } from "@/components/admin/admin-ui";
import { SecurityErrorView } from "@/components/security-error-page";
import { SECURITY_DETERRENT_404_DESCRIPTION } from "@/lib/error-page";
import { getPublicWebsiteHref } from "@/lib/portal-domains";
import { SocCommandPalette } from "@/components/security-soc/soc-ui";
import { PortalSwitchSpinner, usePortalSwitch } from "@/components/security/portal-switcher";
import { adminPortalSignOut } from "@/lib/admin-auth.functions";
import { getMyAccess } from "@/lib/admin.functions";
import { reportUnauthorizedRouteAccess } from "@/lib/security.functions";
import { getSocOverview } from "@/lib/security-soc.functions";
import { ALL_SOC_NAV_ITEMS, SECURITY_SOC_NAV_GROUPS } from "@/lib/security-soc-nav";
import { useSession } from "@/hooks/use-session";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

const THEME_STORAGE_KEY = "ebrystore.theme";
const SIDEBAR_STORAGE_KEY = "ebrystore.soc.sidebar_collapsed";

function syncDocumentColorScheme(stored: "light" | "dark" | null) {
  if (typeof document === "undefined") return false;
  const prefersDark =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  const resolvedDark = stored ? stored === "dark" : prefersDark;
  document.documentElement.classList.toggle("dark", resolvedDark);

  let meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "color-scheme";
    document.head.appendChild(meta);
  }
  meta.content = stored ?? "light dark";
  return resolvedDark;
}

/**
 * Shell mandiri Dashboard Security Monitoring (`/as/see/securityserv/*`).
 * Isolasi ketat: wajib `adminPortalVerified` (cookie HMAC `/as/feb/auth/admin`,
 * MENOLAK `/see/masuk` & `/auth`) + `isSuperAdmin` atau `security.events.view` / `audit_logs.view`.
 */
export const Route = createFileRoute("/as/see/securityserv")({
  head: () => ({
    meta: [
      { title: "Security Monitoring Command Center | Ebrystore & Teras" },
      {
        name: "description",
        content:
          "Pusat pemantauan keamanan arsitektur Ebrystore, Teras, Studio Promosi, dan infrastruktur.",
      },
      { name: "robots", content: "noindex, nofollow, noarchive" },
    ],
  }),
  component: SecuritySocLayout,
});

function SecuritySocLayout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { session, loading: sessionLoading } = useSession();
  const fetchAccess = useServerFn(getMyAccess);
  const fetchOverview = useServerFn(getSocOverview);
  const signOutPortal = useServerFn(adminPortalSignOut);
  const reportDenied = useServerFn(reportUnauthorizedRouteAccess);
  const { switchPortal, switchingTo } = usePortalSwitch();
  const pathname = useRouterState({
    select: (s) => s.location.pathname.replace(/\/$/, "") || "/as/see/securityserv",
  });

  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [isDark, setIsDark] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [realtimeState, setRealtimeState] = useState<"connecting" | "live" | "degraded">(
    "connecting",
  );
  const reportedRef = useRef<string | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      const valid = saved === "dark" || saved === "light" ? saved : null;
      setIsDark(syncDocumentColorScheme(valid));
      const savedRail = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
      if (savedRail === "1") setSidebarCollapsed(true);
    } catch {
      setIsDark(document.documentElement.classList.contains("dark"));
    }

    function onStorage(e: StorageEvent) {
      if (e.key === THEME_STORAGE_KEY) {
        const next = e.newValue === "dark" || e.newValue === "light" ? e.newValue : null;
        setIsDark(syncDocumentColorScheme(next));
      }
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const toggleTheme = useCallback(() => {
    const prefersDark =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches;
    const target: "dark" | "light" = isDark ? "light" : "dark";
    const matchesSystem = (target === "dark") === prefersDark;
    const nextStored = matchesSystem ? null : target;

    const resolvedDark = syncDocumentColorScheme(nextStored);
    setIsDark(resolvedDark);
    try {
      if (nextStored === null) window.localStorage.removeItem(THEME_STORAGE_KEY);
      else window.localStorage.setItem(THEME_STORAGE_KEY, nextStored);
    } catch {
      // Abaikan kegagalan storage (mis. private browsing)
    }
  }, [isDark]);

  function toggleSidebarRail() {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Abaikan error storage
      }
      return next;
    });
  }

  const access = useQuery({
    queryKey: ["my-access"],
    queryFn: () => fetchAccess({}),
    enabled: !!session,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!sessionLoading && !session) {
      void navigate({ to: "/as/feb/auth/admin", replace: true });
    }
  }, [sessionLoading, session, navigate]);

  const data = access.data;
  const canEnter =
    !!data &&
    Boolean(data.adminPortalVerified) &&
    (data.isSuperAdmin ||
      data.permissions.includes("security.events.read") ||
      data.permissions.includes("security.events.view") ||
      data.permissions.includes("audit_logs.view"));

  const overviewQ = useQuery({
    queryKey: ["soc-overview"],
    queryFn: () => fetchOverview({}),
    enabled: canEnter,
    staleTime: 30_000,
  });

  // Realtime auto-refresh bila muncul security_events / security_alerts / ip_blocks baru
  useEffect(() => {
    if (!canEnter) return;
    setRealtimeState("connecting");
    const channel = supabase
      .channel("soc-security-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "security_events" }, () => {
        void queryClient.invalidateQueries({ queryKey: ["soc-overview"] });
        void queryClient.invalidateQueries({ queryKey: ["soc-events"] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "security_alerts" }, () => {
        void queryClient.invalidateQueries({ queryKey: ["soc-overview"] });
        void queryClient.invalidateQueries({ queryKey: ["soc-alerts"] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "security_ip_blocks" }, () => {
        void queryClient.invalidateQueries({ queryKey: ["soc-live-radar"] });
        void queryClient.invalidateQueries({ queryKey: ["soc-settings-blocks"] });
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") setRealtimeState("live");
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          setRealtimeState("degraded");
        }
      });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [canEnter, queryClient]);

  useEffect(() => {
    if (sessionLoading || !session || access.isPending || access.error || !data || canEnter) return;
    if (reportedRef.current === pathname) return;
    reportedRef.current = pathname;
    void reportDenied({ data: { area: "security_soc", route: pathname } }).catch(() => {});
  }, [sessionLoading, session, access.isPending, access.error, data, canEnter, pathname, reportDenied]);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await queryClient.cancelQueries();
      queryClient.clear();
      await signOutPortal({}).catch(() => {});
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      await navigate({ to: "/as/feb/auth/admin", replace: true });
    } catch {
      toast.error("Gagal keluar dari sesi keamanan.");
    } finally {
      setSigningOut(false);
    }
  }

  if (sessionLoading || !session || access.isPending) {
    return (
      <div className="mx-auto w-full max-w-[1440px] px-4 py-10">
        <AdminLoading label="Memverifikasi sesi Security Command Center..." />
      </div>
    );
  }

  if (access.error) {
    return (
      <SecurityErrorView
        status={500}
        title="Gagal memeriksa akses."
        description="Izin keamanan belum dapat dimuat. Silakan coba lagi."
        onRetry={() => void access.refetch()}
        backTo="/"
        backLabel="Kembali ke beranda"
      />
    );
  }

  if (!data || !canEnter) {
    return (
      <SecurityErrorView
        status={404}
        description={SECURITY_DETERRENT_404_DESCRIPTION}
        backTo="/"
        backLabel="Kembali ke beranda"
      />
    );
  }

  const active =
    ALL_SOC_NAV_ITEMS.find((item) =>
      item.exact ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`),
    ) ?? ALL_SOC_NAV_ITEMS[0];

  const activeGroup =
    SECURITY_SOC_NAV_GROUPS.find((g) => g.items.some((i) => i.to === active.to))?.label ??
    "Ringkasan";

  const overview = overviewQ.data && !overviewQ.data.forbidden ? overviewQ.data : null;
  const badges = overview?.badges ?? null;
  const postureScore = overview?.postureScore ?? null;
  const openAlerts = Number(badges?.openAlerts ?? 0);
  const roleLabel = data.isSuperAdmin ? "Super Admin" : "Security Analyst";

  const realtimeLabel =
    realtimeState === "live"
      ? "Realtime Aktif"
      : realtimeState === "degraded"
        ? "Realtime Terputus"
        : "Menghubungkan...";

  const renderNavList = (opts: { collapsed?: boolean; onNavigate?: () => void }) => {
    const isCompact = Boolean(opts.collapsed);
    return (
      <nav
        aria-label="Navigasi Security Monitoring Command Center"
        className={cn("space-y-4 py-3", isCompact ? "px-2" : "px-3")}
      >
        {SECURITY_SOC_NAV_GROUPS.map((group) => (
          <div key={group.label}>
            {isCompact ? (
              <div className="mx-auto my-2 h-px w-6 bg-sidebar-border" aria-hidden="true" />
            ) : (
              <p className="px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-sidebar-foreground/60">
                {group.label}
              </p>
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = item.exact
                  ? pathname === item.to
                  : pathname === item.to || pathname.startsWith(`${item.to}/`);
                const badgeVal =
                  item.badgeKey && badges ? Number(badges[item.badgeKey] ?? 0) : 0;
                const isDangerBadge =
                  item.badgeKey === "openAlerts" || item.badgeKey === "criticalHigh24h";
                return (
                  <li key={item.to}>
                    <Link
                      to={item.to as never}
                      activeOptions={{ exact: Boolean(item.exact) }}
                      activeProps={{}}
                      aria-current={isActive ? "page" : undefined}
                      aria-label={isCompact ? item.label : undefined}
                      title={isCompact ? item.label : undefined}
                      onClick={opts.onNavigate}
                      className={cn(
                        "soc-nav-link soc-touch-target flex min-h-10 items-center rounded-lg text-[13px] transition-colors",
                        isCompact ? "justify-center px-2 py-2" : "gap-2.5 pl-3.5 pr-2.5 py-2",
                        isActive
                          ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground"
                          : "font-medium text-sidebar-foreground/80 hover:bg-sidebar-accent/65 hover:text-sidebar-foreground",
                      )}
                    >
                      <Icon
                        className={cn(
                          "size-4 shrink-0",
                          isActive ? "text-sidebar-primary" : "text-sidebar-foreground/70",
                        )}
                        aria-hidden="true"
                      />
                      {isCompact ? (
                        badgeVal > 0 ? (
                          <span
                            className={cn(
                              "absolute right-1.5 top-1.5 size-2 rounded-full",
                              isDangerBadge ? "bg-destructive" : "bg-warning",
                            )}
                            aria-hidden="true"
                          />
                        ) : null
                      ) : (
                        <>
                          <span className="min-w-0 flex-1 truncate">{item.label}</span>
                          {badgeVal > 0 ? (
                            <span
                              className={cn(
                                "grid h-5 min-w-5 shrink-0 place-items-center rounded-full px-1.5 text-[10.5px] font-bold tabular-nums",
                                isDangerBadge
                                  ? "bg-destructive text-destructive-foreground"
                                  : "bg-warning text-warning-foreground",
                              )}
                            >
                              {badgeVal > 99 ? "99+" : badgeVal}
                            </span>
                          ) : null}
                        </>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    );
  };

  return (
    <AccessProvider value={data}>
      <div className="min-h-dvh bg-background text-foreground">
        <a
          href="#soc-main-heading"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-[60] focus:flex focus:min-h-11 focus:items-center focus:rounded-md focus:bg-primary focus:px-4 focus:text-sm focus:font-semibold focus:text-primary-foreground"
        >
          Lewati ke konten utama
        </a>

        {/* ================================================================ */}
        {/* DESKTOP COMMAND SIDEBAR (Signature Ink-Teal Rail)                */}
        {/* ================================================================ */}
        <aside
          aria-label="Menu Security Monitoring desktop"
          className={cn(
            "fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 lg:flex",
            sidebarCollapsed ? "w-[72px]" : "w-64",
          )}
        >
          {/* Brand Lockup */}
          <div
            className={cn(
              "flex h-14 shrink-0 items-center border-b border-sidebar-border",
              sidebarCollapsed ? "justify-center px-2" : "justify-between px-4",
            )}
          >
            <Link
              to={"/as/see/securityserv" as never}
              aria-label="Beranda Ebrystore Security SOC"
              className="soc-focus-ring flex min-h-10 min-w-0 items-center gap-2.5 rounded-md"
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                <Shield className="size-4" aria-hidden="true" />
              </span>
              {!sidebarCollapsed ? (
                <div className="min-w-0">
                  <p className="truncate font-display text-[14px] font-bold leading-tight tracking-tight text-sidebar-foreground">
                    Ebrystore SOC
                  </p>
                  <p className="truncate text-[11px] leading-tight text-sidebar-foreground/65">
                    Security Command
                  </p>
                </div>
              ) : null}
            </Link>
          </div>

          {/* Live Posture Mini-Monitor */}
          {!sidebarCollapsed ? (
            <div className="shrink-0 border-b border-sidebar-border px-3 py-3">
              <div className="rounded-lg border border-sidebar-border bg-sidebar-accent/70 px-3 py-2.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-medium text-sidebar-foreground/85">
                    <span
                      className={cn(
                        "size-2 shrink-0 rounded-full",
                        realtimeState === "live"
                          ? "bg-emerald-400"
                          : realtimeState === "degraded"
                            ? "bg-destructive"
                            : "bg-warning",
                      )}
                      aria-hidden="true"
                    />
                    {realtimeLabel}
                  </span>
                  <span className="font-mono font-bold tabular-nums text-sidebar-primary">
                    {postureScore !== null ? `${postureScore}/100` : "..."}
                  </span>
                </div>
                <div
                  className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-sidebar"
                  role="progressbar"
                  aria-label="Skor postur keamanan"
                  aria-valuenow={postureScore ?? 0}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className={cn(
                      "h-full rounded-full transition-[width] duration-300",
                      postureScore !== null && postureScore < 65
                        ? "bg-destructive"
                        : postureScore !== null && postureScore < 85
                          ? "bg-warning"
                          : "bg-sidebar-primary",
                    )}
                    style={{ width: `${postureScore ?? 0}%` }}
                  />
                </div>
              </div>
            </div>
          ) : null}

          {/* Scrollable Navigation Groups */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {renderNavList({ collapsed: sidebarCollapsed })}
          </div>

          {/* Operator Identity Footer */}
          <div className="shrink-0 border-t border-sidebar-border p-3">
            {sidebarCollapsed ? (
              <div className="flex justify-center">
                <span
                  title={`${roleLabel} (${realtimeLabel})`}
                  className="flex size-9 items-center justify-center rounded-lg bg-sidebar-accent text-xs font-bold text-sidebar-primary"
                >
                  {data.isSuperAdmin ? "SA" : "OC"}
                </span>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 rounded-lg bg-sidebar-accent/55 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-sidebar-foreground">
                    {roleLabel}
                  </p>
                  <p className="truncate font-mono text-[10.5px] text-sidebar-foreground/65">
                    {session.user.email ?? "sesi terverifikasi"}
                  </p>
                </div>
                <ShieldCheck
                  className="size-4 shrink-0 text-sidebar-primary"
                  aria-hidden="true"
                />
              </div>
            )}
          </div>
        </aside>

        {/* ================================================================ */}
        {/* MAIN WORKSPACE COLUMN + COMPACT SINGLE-ROW TOP NAVBAR            */}
        {/* ================================================================ */}
        <div
          className={cn(
            "min-w-0 transition-[padding] duration-200",
            sidebarCollapsed ? "lg:pl-[72px]" : "lg:pl-64",
          )}
        >
          <header className="sticky top-0 z-30 h-14 border-b border-border bg-card/95 backdrop-blur-sm">
            <div className="flex h-full items-center justify-between gap-2 px-3 sm:px-5 lg:px-6">
              {/* Left: Mobile Menu / Desktop Collapse + Live Breadcrumb */}
              <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                  <SheetTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="min-h-11 gap-1.5 px-2.5 text-xs font-semibold shadow-none lg:hidden"
                      aria-label="Buka menu navigasi Security Command Center"
                    >
                      <Menu className="size-4" aria-hidden="true" />
                      <span>Menu</span>
                    </Button>
                  </SheetTrigger>
                  <SheetContent
                    side="left"
                    className="flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-0 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground"
                  >
                    <SheetHeader className="shrink-0 border-b border-sidebar-border px-4 py-4 pr-14 text-left">
                      <div className="flex items-center gap-2.5">
                        <span className="flex size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                          <Shield className="size-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <SheetTitle className="font-display text-sm font-bold text-sidebar-foreground">
                            Ebrystore Security SOC
                          </SheetTitle>
                          <SheetDescription className="text-[11px] text-sidebar-foreground/70">
                            {postureScore !== null
                              ? `Postur ${postureScore}/100 · ${realtimeLabel}`
                              : realtimeLabel}
                          </SheetDescription>
                        </div>
                      </div>
                    </SheetHeader>

                    <div className="shrink-0 border-b border-sidebar-border px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setMobileOpen(false);
                          setPaletteOpen(true);
                        }}
                        className="soc-focus-ring flex min-h-11 w-full items-center gap-2 rounded-lg border border-sidebar-border bg-sidebar-accent/70 px-3 text-xs text-sidebar-foreground/85 hover:bg-sidebar-accent"
                      >
                        <Search className="size-3.5 shrink-0" aria-hidden="true" />
                        <span className="flex-1 text-left">Cari modul atau portal...</span>
                      </button>
                    </div>

                    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                      {renderNavList({ onNavigate: () => setMobileOpen(false) })}
                    </div>

                    <div className="shrink-0 space-y-2 border-t border-sidebar-border p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                      <p className="px-1 text-[10.5px] font-semibold uppercase tracking-wider text-sidebar-foreground/60">
                        Pindah Portal
                      </p>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          disabled={switchingTo === "admin"}
                          onClick={() => {
                            setMobileOpen(false);
                            void switchPortal("admin", "/admin");
                          }}
                          className="soc-focus-ring flex min-h-11 items-center justify-center rounded-md border border-sidebar-border bg-sidebar-accent/60 px-2 text-[11px] font-medium text-sidebar-foreground hover:bg-sidebar-accent"
                        >
                          Admin
                        </button>
                        <button
                          type="button"
                          disabled={switchingTo === "ai"}
                          onClick={() => {
                            setMobileOpen(false);
                            void switchPortal("ai", "/as/ai");
                          }}
                          className="soc-focus-ring flex min-h-11 items-center justify-center rounded-md border border-sidebar-border bg-sidebar-accent/60 px-2 text-[11px] font-medium text-sidebar-foreground hover:bg-sidebar-accent"
                        >
                          AI System
                        </button>
                        <button
                          type="button"
                          disabled={switchingTo === "scale"}
                          onClick={() => {
                            setMobileOpen(false);
                            void switchPortal("scale", "/as/scale");
                          }}
                          className="soc-focus-ring flex min-h-11 items-center justify-center rounded-md border border-sidebar-border bg-sidebar-accent/60 px-2 text-[11px] font-medium text-sidebar-foreground hover:bg-sidebar-accent"
                        >
                          Scale
                        </button>
                        <button
                          type="button"
                          disabled={switchingTo === "studio"}
                          onClick={() => {
                            setMobileOpen(false);
                            void switchPortal("studio", "/see/studio");
                          }}
                          className="soc-focus-ring flex min-h-11 items-center justify-center rounded-md border border-sidebar-border bg-sidebar-accent/60 px-2 text-[11px] font-medium text-sidebar-foreground hover:bg-sidebar-accent"
                        >
                          Studio
                        </button>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={signingOut}
                        onClick={() => {
                          setMobileOpen(false);
                          void handleSignOut();
                        }}
                        className="min-h-11 w-full border-sidebar-border bg-transparent text-xs text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
                      >
                        <LogOut className="mr-1.5 size-3.5" aria-hidden="true" />
                        {signingOut ? "Keluar..." : "Keluar dari Sesi"}
                      </Button>
                    </div>
                  </SheetContent>
                </Sheet>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={toggleSidebarRail}
                  className="hidden min-h-10 min-w-10 shrink-0 text-muted-foreground hover:text-foreground lg:inline-flex"
                  aria-label={sidebarCollapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
                  aria-expanded={!sidebarCollapsed}
                >
                  {sidebarCollapsed ? (
                    <PanelLeftOpen className="size-4" aria-hidden="true" />
                  ) : (
                    <PanelLeftClose className="size-4" aria-hidden="true" />
                  )}
                </Button>

                <nav
                  aria-label="Breadcrumb"
                  className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"
                >
                  <Link
                    to={"/as/see/securityserv" as never}
                    className="hidden shrink-0 font-medium hover:text-foreground sm:inline"
                  >
                    Security SOC
                  </Link>
                  <ChevronRight className="hidden size-3.5 shrink-0 sm:inline" aria-hidden="true" />
                  <span className="hidden shrink-0 md:inline">{activeGroup}</span>
                  <ChevronRight className="hidden size-3.5 shrink-0 md:inline" aria-hidden="true" />
                  <span className="truncate font-semibold text-foreground">{active.label}</span>
                </nav>
              </div>

              {/* Right: Status Pill + Quick Search + Portal Dropdown + Theme + Sign Out */}
              <div className="flex shrink-0 items-center gap-1.5">
                {openAlerts > 0 ? (
                  <Link
                    to={"/as/see/securityserv/alerts" as never}
                    className="soc-focus-ring hidden min-h-9 items-center gap-1.5 rounded-md border border-destructive/40 bg-destructive/10 px-2.5 text-xs font-semibold text-destructive transition-colors hover:bg-destructive/15 sm:inline-flex"
                  >
                    <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="tabular-nums">{openAlerts} Alert Aktif</span>
                  </Link>
                ) : postureScore !== null ? (
                  <Link
                    to={"/as/see/securityserv" as never}
                    className="soc-focus-ring hidden min-h-9 items-center gap-1.5 rounded-md border border-border bg-muted/50 px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted xl:inline-flex"
                  >
                    <Radio
                      className={cn(
                        "size-3.5 shrink-0",
                        realtimeState === "live" ? "text-primary" : "text-warning",
                      )}
                      aria-hidden="true"
                    />
                    <span className="tabular-nums">Postur {postureScore}/100</span>
                  </Link>
                ) : null}

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-11 gap-2 px-2.5 text-xs text-muted-foreground shadow-none sm:min-h-9"
                  onClick={() => setPaletteOpen(true)}
                  aria-label="Cari modul atau portal (Ctrl+K)"
                >
                  <Search className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="hidden md:inline">Cari modul...</span>
                  <kbd className="hidden rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground md:inline">
                    Ctrl+K
                  </kbd>
                </Button>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="hidden min-h-9 gap-1.5 px-2.5 text-xs font-medium shadow-none sm:inline-flex"
                    >
                      <LayoutGrid className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                      <span>Portal</span>
                      <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuLabel className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Pindah Portal Internal
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      disabled={switchingTo === "admin"}
                      onSelect={() => void switchPortal("admin", "/admin")}
                      className="min-h-10 cursor-pointer gap-2.5"
                    >
                      <PortalSwitchSpinner
                        active={switchingTo === "admin"}
                        fallback={<ExternalLink className="size-3.5 text-muted-foreground" />}
                      />
                      <div>
                        <p className="text-xs font-semibold">Admin Cockpit</p>
                        <p className="text-[11px] text-muted-foreground">Operasional &amp; transaksi</p>
                      </div>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={switchingTo === "scale"}
                      onSelect={() => void switchPortal("scale", "/as/scale")}
                      className="min-h-10 cursor-pointer gap-2.5"
                    >
                      <PortalSwitchSpinner
                        active={switchingTo === "scale"}
                        fallback={<ExternalLink className="size-3.5 text-muted-foreground" />}
                      />
                      <div>
                        <p className="text-xs font-semibold">Scale Produk</p>
                        <p className="text-[11px] text-muted-foreground">Unit economics &amp; margin</p>
                      </div>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={switchingTo === "ai"}
                      onSelect={() => void switchPortal("ai", "/as/ai")}
                      className="min-h-10 cursor-pointer gap-2.5"
                    >
                      <PortalSwitchSpinner
                        active={switchingTo === "ai"}
                        fallback={<ExternalLink className="size-3.5 text-muted-foreground" />}
                      />
                      <div>
                        <p className="text-xs font-semibold">AI System</p>
                        <p className="text-[11px] text-muted-foreground">Control plane Web &amp; Mobile</p>
                      </div>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={switchingTo === "studio"}
                      onSelect={() => void switchPortal("studio", "/see/studio")}
                      className="min-h-10 cursor-pointer gap-2.5"
                    >
                      <PortalSwitchSpinner
                        active={switchingTo === "studio"}
                        fallback={<ExternalLink className="size-3.5 text-muted-foreground" />}
                      />
                      <div>
                        <p className="text-xs font-semibold">Studio Promosi</p>
                        <p className="text-[11px] text-muted-foreground">Konten, SEO &amp; analitik</p>
                      </div>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild className="min-h-10 cursor-pointer gap-2.5">
                      <a href={getPublicWebsiteHref("/")} target="_blank" rel="noopener noreferrer">
                        <Globe className="size-3.5 text-muted-foreground" aria-hidden="true" />
                        <span className="text-xs font-medium">Buka Storefront Publik</span>
                      </a>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9"
                  onClick={toggleTheme}
                  aria-label={isDark ? "Aktifkan mode terang" : "Aktifkan mode gelap"}
                >
                  {isDark ? (
                    <Sun className="size-4" aria-hidden="true" />
                  ) : (
                    <Moon className="size-4" aria-hidden="true" />
                  )}
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="hidden min-h-9 gap-1.5 px-2.5 text-xs shadow-none sm:inline-flex"
                  disabled={signingOut}
                  onClick={() => void handleSignOut()}
                >
                  <LogOut className="size-3.5" aria-hidden="true" />
                  <span>{signingOut ? "Keluar..." : "Keluar"}</span>
                </Button>
              </div>
            </div>
          </header>

          <main
            id="soc-main"
            className="mx-auto min-w-0 w-full max-w-[1440px] break-words px-4 py-5 sm:px-6 lg:px-8 lg:py-7"
          >
            <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
              <div className="min-w-0">
                <h1
                  id="soc-main-heading"
                  tabIndex={-1}
                  className="font-display text-xl font-bold tracking-tight text-foreground focus:outline-none sm:text-2xl"
                >
                  {active.label}
                </h1>
                <p className="mt-1 max-w-3xl text-xs leading-relaxed text-muted-foreground sm:text-sm">
                  {active.description}
                </p>
              </div>
              <div className="hidden items-center gap-2 text-[11px] text-muted-foreground md:flex">
                <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 font-medium">
                  <span
                    className={cn(
                      "size-1.5 rounded-full",
                      realtimeState === "live"
                        ? "bg-emerald-500"
                        : realtimeState === "degraded"
                          ? "bg-destructive"
                          : "bg-warning",
                    )}
                    aria-hidden="true"
                  />
                  {realtimeLabel}
                </span>
              </div>
            </header>

            <div className="mt-6">
              <Outlet />
            </div>
          </main>
        </div>
      </div>

      <SocCommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        badges={badges}
        onSwitchPortal={(portal, path) => void switchPortal(portal, path)}
        onToggleTheme={toggleTheme}
        isDark={isDark}
      />
    </AccessProvider>
  );
}
