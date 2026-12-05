import { useEffect, useRef, useState } from "react";
import { Link, Outlet, createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ChevronRight,
  ExternalLink,
  LogOut,
  Menu,
  Moon,
  Search,
  Shield,
  Sun,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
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
import { SocCommandPalette } from "@/components/security-soc/soc-ui";
import { usePortalSwitch } from "@/components/security/portal-switcher";
import { adminPortalSignOut } from "@/lib/admin-auth.functions";
import { getMyAccess } from "@/lib/admin.functions";
import { reportUnauthorizedRouteAccess } from "@/lib/security.functions";
import { getSocOverview } from "@/lib/security-soc.functions";
import { ALL_SOC_NAV_ITEMS, SECURITY_SOC_NAV_GROUPS } from "@/lib/security-soc-nav";
import { useSession } from "@/hooks/use-session";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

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
        content: "Pusat pemantauan keamanan arsitektur Ebrystore, Teras, Studio Promosi, dan infrastruktur.",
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
  const reportedRef = useRef<string | null>(null);

  useEffect(() => {
    setIsDark(document.documentElement.classList.contains("dark"));
  }, []);

  function toggleTheme() {
    const next = !isDark;
    document.documentElement.classList.toggle("dark", next);
    setIsDark(next);
    try {
      window.localStorage.setItem("ebrystore.theme", next ? "dark" : "light");
    } catch {
      // ignore storage errors
    }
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

  // Realtime auto-refresh bila muncul security_events / security_alerts baru
  useEffect(() => {
    if (!canEnter) return;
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
      .subscribe();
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
    return <SecurityErrorView status={404} backTo="/" backLabel="Kembali ke beranda" />;
  }

  const active =
    ALL_SOC_NAV_ITEMS.find((item) =>
      item.exact ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`),
    ) ?? ALL_SOC_NAV_ITEMS[0];

  const badges =
    overviewQ.data && !overviewQ.data.forbidden ? overviewQ.data.badges : null;

  const navList = (onNavigate?: () => void) => (
    <nav aria-label="Navigasi Security Monitoring Command Center" className="space-y-4 px-3 py-4">
      {SECURITY_SOC_NAV_GROUPS.map((group) => (
        <div key={group.label}>
          <p className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {group.label}
          </p>
          <ul className="mt-1 space-y-0.5">
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = item.exact
                ? pathname === item.to
                : pathname === item.to || pathname.startsWith(`${item.to}/`);
              const badgeVal =
                item.badgeKey && badges ? Number(badges[item.badgeKey] ?? 0) : 0;
              return (
                <li key={item.to}>
                  <Link
                    to={item.to as never}
                    activeOptions={{ exact: Boolean(item.exact) }}
                    activeProps={{}}
                    aria-current={isActive ? "page" : undefined}
                    onClick={onNavigate}
                    className={cn(
                      "flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isActive
                        ? "bg-surface-selected font-semibold text-primary"
                        : "font-medium text-foreground/85 hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {badgeVal > 0 ? (
                      <span
                        className={cn(
                          "grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[10.5px] font-bold tabular-nums",
                          item.badgeKey === "openAlerts" || item.badgeKey === "criticalHigh24h"
                            ? "bg-destructive text-destructive-foreground"
                            : "bg-warning text-warning-foreground",
                        )}
                      >
                        {badgeVal > 99 ? "99+" : badgeVal}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  return (
    <AccessProvider value={data}>
      <div className="min-h-dvh bg-background text-foreground">
        <a
          href="#soc-main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-[60] focus:flex focus:min-h-11 focus:items-center focus:rounded-md focus:bg-primary focus:px-4 focus:text-primary-foreground"
        >
          Lewati ke konten utama
        </a>
        <header className="sticky top-0 z-30 h-16 border-b border-border bg-card">
          <div className="flex h-full items-center justify-between gap-3 px-4 lg:px-6">
            <div className="flex min-w-0 items-center gap-2 lg:gap-5">
              <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                <SheetTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="min-h-11 min-w-11 shrink-0 lg:hidden"
                    aria-label="Buka menu Security Command Center"
                  >
                    <Menu className="size-5" aria-hidden="true" />
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-0 p-0">
                  <SheetHeader className="shrink-0 border-b border-border px-4 py-5 pr-16 text-left">
                    <SheetTitle className="font-display text-base">Ebrystore Security SOC</SheetTitle>
                    <SheetDescription>Pemantauan keamanan Ebrystore, Teras &amp; Studio.</SheetDescription>
                  </SheetHeader>
                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                    {navList(() => setMobileOpen(false))}
                  </div>
                </SheetContent>
              </Sheet>
              <Link
                to={"/as/see/securityserv" as never}
                className="flex min-h-11 min-w-0 items-center gap-2 font-display text-base font-bold tracking-tight lg:w-[228px]"
              >
                <Shield className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span className="truncate">
                  Ebrystore <span className="font-medium text-muted-foreground">Security</span>
                </span>
              </Link>
              <p className="hidden text-xs text-muted-foreground lg:block">
                SOC &amp; AppSec Monitoring (Ebrystore · Teras · Studio)
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="hidden min-h-10 gap-2 text-xs text-muted-foreground shadow-none sm:inline-flex"
                onClick={() => setPaletteOpen(true)}
              >
                <Search className="size-3.5" aria-hidden="true" />
                <span>Cari modul...</span>
                <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                  Ctrl+K
                </kbd>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="min-h-11 min-w-11"
                onClick={toggleTheme}
                aria-label={isDark ? "Aktifkan mode terang" : "Aktifkan mode gelap"}
              >
                {isDark ? <Sun className="size-4" aria-hidden="true" /> : <Moon className="size-4" aria-hidden="true" />}
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="hidden min-h-11 md:inline-flex"
                disabled={switchingTo === "admin"}
                onClick={() => void switchPortal("admin", "/admin")}
              >
                <ExternalLink className="size-4" aria-hidden="true" />
                Admin Cockpit
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="hidden min-h-11 xl:inline-flex"
                disabled={switchingTo === "scale"}
                onClick={() => void switchPortal("scale", "/as/scale")}
              >
                <ExternalLink className="size-4" aria-hidden="true" />
                Scale Produk
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="hidden min-h-11 xl:inline-flex"
                disabled={switchingTo === "studio"}
                onClick={() => void switchPortal("studio", "/see/studio")}
              >
                <ExternalLink className="size-4" aria-hidden="true" />
                Studio Promosi
              </Button>
              <Button
                variant="outline"
                className="min-h-11 shadow-none"
                disabled={signingOut}
                onClick={() => void handleSignOut()}
              >
                <LogOut className="size-4" aria-hidden="true" />
                {signingOut ? "Keluar..." : "Keluar"}
              </Button>
            </div>
          </div>
        </header>

        <aside
          aria-label="Menu Security Monitoring desktop"
          className="fixed bottom-0 left-0 top-16 hidden w-64 border-r border-border bg-card lg:block"
        >
          <div className="h-full overflow-y-auto overscroll-contain">{navList()}</div>
        </aside>

        <div className="min-w-0 lg:pl-64">
          <main
            id="soc-main"
            tabIndex={-1}
            className="mx-auto min-w-0 w-full max-w-[1440px] break-words px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
          >
            <header className="border-b border-border pb-4">
              <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-xs text-muted-foreground">
                <Link to={"/as/see/securityserv" as never} className="hover:text-foreground">
                  Security SOC
                </Link>
                <ChevronRight className="size-3 shrink-0" aria-hidden="true" />
                <span className="truncate text-foreground">{active.label}</span>
              </nav>
              <h1 className="mt-1 font-display text-xl font-bold tracking-tight sm:text-2xl">
                {active.label}
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">{active.description}</p>
            </header>

            <div className="mt-6">
              <Outlet />
            </div>
          </main>
        </div>
      </div>
      <SocCommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </AccessProvider>
  );
}
