import { useEffect, useRef, useState } from "react";
import { Link, Outlet, createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  BarChart3,
  ChevronRight,
  ExternalLink,
  FileText,
  Link2,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  Search,
  Sun,
  TrendingUp,
} from "@/components/icons/lucide-compat";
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
import { StudioCommandPalette } from "@/components/studio/studio-ui";
import { SecurityErrorView } from "@/components/security-error-page";
import { SECURITY_DETERRENT_404_DESCRIPTION } from "@/lib/error-page";
import { usePortalSwitch } from "@/components/security/portal-switcher";
import { adminPortalSignOut } from "@/lib/admin-auth.functions";
import { getMyAccess } from "@/lib/admin.functions";
import { getPublicWebsiteHref } from "@/lib/portal-domains";
import { ALL_PROMO_NAV_ITEMS, PROMO_STUDIO_NAV_GROUPS } from "@/lib/promo-nav";
import { getPromoStudioSummary } from "@/lib/promo-studio.functions";
import { reportUnauthorizedRouteAccess } from "@/lib/security.functions";
import { useSession } from "@/hooks/use-session";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

/**
 * Shell terpadu Dashboard Pertumbuhan + Studio Promosi (`/see/*`).
 * Guard berlapis: sesi + cookie portal HMAC `seePortalVerified` + izin RBAC.
 */

export const Route = createFileRoute("/see/_dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard Pertumbuhan & Studio Promosi | Ebrystore" },
      {
        name: "description",
        content: "Trafik, konten, SEO, kampanye, dan Studio Promosi Ebrystore dalam satu dashboard.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: GrowthLayout,
});

const GROWTH_NAV: Array<{
  to: string;
  label: string;
  description: string;
  icon: typeof TrendingUp;
  exact?: boolean;
}> = [
  {
    to: "/see",
    label: "Ringkasan",
    description: "Trafik, penjualan, konten, SEO, dan kampanye dalam satu tampilan.",
    icon: TrendingUp,
    exact: true,
  },
  {
    to: "/see/marketing",
    label: "Marketing",
    description: "Dari mana pengunjung datang dan halaman mana yang bekerja.",
    icon: BarChart3,
  },
  {
    to: "/see/konten",
    label: "Konten",
    description: "Board editorial dan performa artikel yang sudah terbit.",
    icon: FileText,
  },
  {
    to: "/see/seo",
    label: "SEO & Ads",
    description: "Audit SEO, Google Search Console, GA4, serta Google/Meta/TikTok/LinkedIn Ads via Composio.",
    icon: Search,
  },
  {
    to: "/see/kampanye",
    label: "Kampanye",
    description: "Kanal yang menghasilkan order dan tautan UTM siap pakai.",
    icon: Megaphone,
  },
];

function GrowthLayout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { session, loading: sessionLoading } = useSession();
  const fetchAccess = useServerFn(getMyAccess);
  const fetchPromoSummary = useServerFn(getPromoStudioSummary);
  const signOutPortal = useServerFn(adminPortalSignOut);
  const reportDenied = useServerFn(reportUnauthorizedRouteAccess);
  const { switchPortal, switchingTo } = usePortalSwitch();
  const pathname = useRouterState({
    select: (s) => s.location.pathname.replace(/\/$/, "") || "/see",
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
      // ignore storage restrictions
    }
  }

  const access = useQuery({
    queryKey: ["my-access"],
    queryFn: () => fetchAccess({}),
    enabled: !!session,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!sessionLoading && !session) navigate({ to: "/see/masuk", replace: true });
  }, [sessionLoading, session, navigate]);

  const data = access.data;
  const canViewPromo =
    !!data &&
    Boolean(data.seePortalVerified) &&
    (data.isSuperAdmin || data.permissions.includes("promo.view"));
  const canEnter =
    !!data &&
    Boolean(data.seePortalVerified) &&
    (data.isSuperAdmin ||
      data.permissions.includes("admin.dashboard.view") ||
      data.permissions.includes("promo.view"));

  const promoBadgeQ = useQuery({
    queryKey: ["promo-studio-summary"],
    queryFn: () => fetchPromoSummary({}),
    enabled: canViewPromo,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (sessionLoading || !session || access.isPending || access.error || !data || canEnter) return;
    if (reportedRef.current === pathname) return;
    reportedRef.current = pathname;
    void reportDenied({ data: { area: "see", route: pathname } }).catch(() => {});
  }, [
    sessionLoading,
    session,
    access.isPending,
    access.error,
    data,
    canEnter,
    pathname,
    reportDenied,
  ]);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await queryClient.cancelQueries();
      queryClient.clear();
      await signOutPortal({}).catch(() => {});
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      await navigate({ to: "/see/masuk", replace: true });
    } catch {
      toast.error("Gagal keluar dari akun. Silakan coba lagi.");
    } finally {
      setSigningOut(false);
    }
  }

  if (sessionLoading || !session || access.isPending) {
    return (
      <div className="mx-auto w-full max-w-[1440px] px-4 py-10">
        <AdminLoading label="Memeriksa izin akses..." />
      </div>
    );
  }

  if (access.error) {
    return (
      <SecurityErrorView
        status={500}
        title="Gagal memeriksa akses."
        description="Izin akses belum dapat dimuat. Coba lagi atau kembali ke beranda."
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

  const isFounderOsRoute =
    pathname === "/see/studio/composio" || pathname.startsWith("/see/studio/composio/");
  const isStudioRoute = pathname === "/see/studio" || pathname.startsWith("/see/studio/");
  const activePromo = isFounderOsRoute
    ? {
        to: "/see/studio/composio",
        label: "Founder OS · Composio",
        description: "Skills Pipeline Marketing, Investor Email Outreach, dan OAuth Hub Composio.",
        icon: Link2,
      }
    : ALL_PROMO_NAV_ITEMS.find((item) =>
        item.exact ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`),
      );
  const activeGrowth = GROWTH_NAV.find((item) =>
    item.exact ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`),
  );
  const active = isStudioRoute
    ? (activePromo ?? ALL_PROMO_NAV_ITEMS[0])
    : (activeGrowth ?? GROWTH_NAV[0]);

  const promoCounts =
    promoBadgeQ.data && !promoBadgeQ.data.forbidden ? promoBadgeQ.data.counts : null;

  const canSwitchSoc =
    Boolean(data?.adminPortalVerified) &&
    Boolean(
      data?.isSuperAdmin ||
        data?.permissions.includes("security.events.read") ||
        data?.permissions.includes("security.events.view") ||
        data?.permissions.includes("audit_logs.view"),
    );

  const navList = (onNavigate?: () => void) => (
    <nav aria-label="Navigasi dashboard pertumbuhan dan studio promosi" className="space-y-5 px-3 py-4">
      <div>
        <p className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Pertumbuhan
        </p>
        <ul className="mt-1.5 space-y-0.5">
          {GROWTH_NAV.map((item) => {
            const isActive = !isStudioRoute && item.to === active.to;
            const Icon = item.icon;
            return (
              <li key={item.to}>
                <Link
                  to={item.to}
                  activeOptions={{ exact: true }}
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
                  <span className="min-w-0 truncate">{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>

      {canViewPromo ? (
        <div className="space-y-4 border-t border-border/80 pt-4">
          <div className="flex items-center justify-between px-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-foreground">
              Studio Promosi
            </p>
          </div>

          <div className="px-0.5">
            <Link
              to={"/see/studio/composio" as never}
              aria-current={isFounderOsRoute ? "page" : undefined}
              onClick={onNavigate}
              className={cn(
                "flex min-h-10 items-center gap-2.5 rounded-lg border px-2.5 py-2 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isFounderOsRoute
                  ? "border-primary/40 bg-surface-selected font-semibold text-primary"
                  : "border-border bg-card font-semibold text-foreground hover:bg-muted",
              )}
            >
              <Link2 className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">Founder OS · Composio</span>
            </Link>
          </div>

          {PROMO_STUDIO_NAV_GROUPS.map((group) => (
            <div key={group.label}>
              <p className="px-2.5 text-[11px] font-medium text-muted-foreground">{group.label}</p>
              <ul className="mt-1 space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    item.to === "/see/kampanye"
                      ? pathname === "/see/kampanye"
                      : item.exact
                        ? pathname === item.to
                        : pathname === item.to || pathname.startsWith(`${item.to}/`);
                  const badgeVal =
                    item.badgeKey && promoCounts
                      ? Number((promoCounts as Record<string, number>)[item.badgeKey] ?? 0)
                      : 0;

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
                          <span className="grid h-5 min-w-5 place-items-center rounded-full bg-warning px-1.5 text-[10.5px] font-bold tabular-nums text-warning-foreground">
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
        </div>
      ) : null}
    </nav>
  );

  return (
    <AccessProvider value={data}>
      <div className="min-h-dvh bg-background text-foreground">
        <a
          href="#see-main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-[60] focus:flex focus:min-h-11 focus:items-center focus:rounded-md focus:bg-primary focus:px-4 focus:text-primary-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
        >
          Lewati ke konten utama
        </a>
        <header className="sticky top-0 z-30 h-16 border-b border-border bg-card">
          <div className="flex h-full items-center justify-between gap-3 px-4 lg:px-6">
            <div className="flex min-w-0 items-center gap-2 lg:gap-6">
              <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                <SheetTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="min-h-11 min-w-11 shrink-0 lg:hidden"
                    aria-label="Buka menu pertumbuhan dan studio promosi"
                  >
                    <Menu className="size-5" aria-hidden="true" />
                  </Button>
                </SheetTrigger>
                <SheetContent
                  side="left"
                  className="flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-0 p-0 [&>button]:right-2 [&>button]:top-3 [&>button]:flex [&>button]:min-h-11 [&>button]:min-w-11 [&>button]:items-center [&>button]:justify-center"
                >
                  <SheetHeader className="shrink-0 border-b border-border px-4 py-5 pr-16 text-left">
                    <SheetTitle className="break-words font-display text-base">
                      Ebrystore Studio &amp; Pertumbuhan
                    </SheetTitle>
                    <SheetDescription className="break-words">
                      Marketing, konten, SEO, dan Studio Promosi.
                    </SheetDescription>
                  </SheetHeader>
                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                    {navList(() => setMobileOpen(false))}
                  </div>
                </SheetContent>
              </Sheet>
              <Link
                to={isStudioRoute ? "/see/studio" : "/see"}
                activeOptions={{ exact: true }}
                className="flex min-h-11 min-w-0 items-center rounded-md font-display text-base font-bold tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 lg:w-[224px]"
              >
                <span className="truncate">
                  Ebrystore{" "}
                  <span className="font-medium text-muted-foreground">
                    {isStudioRoute ? "Studio" : "Pertumbuhan"}
                  </span>
                </span>
              </Link>
              <p className="hidden text-sm text-muted-foreground lg:block">
                {isStudioRoute
                  ? "Studio Promosi konten, aset, dan distribusi"
                  : "Marketing, konten, dan SEO"}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {canViewPromo ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="hidden min-h-10 gap-2 text-xs text-muted-foreground shadow-none sm:inline-flex"
                  onClick={() => setPaletteOpen(true)}
                >
                  <Search className="size-3.5" aria-hidden="true" />
                  <span>Cari menu Studio...</span>
                  <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                    Ctrl+K
                  </kbd>
                </Button>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="min-h-11 min-w-11"
                onClick={toggleTheme}
                aria-label={isDark ? "Aktifkan mode terang" : "Aktifkan mode gelap"}
              >
                {isDark ? (
                  <Sun className="size-4" aria-hidden="true" />
                ) : (
                  <Moon className="size-4" aria-hidden="true" />
                )}
              </Button>
              <Button asChild variant="ghost" className="hidden min-h-11 md:inline-flex">
                <a href={getPublicWebsiteHref("/")}>
                  <ExternalLink className="size-4" aria-hidden="true" />
                  Lihat website
                </a>
              </Button>
              {data.adminPortalVerified ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="hidden min-h-11 xl:inline-flex"
                  disabled={switchingTo === "admin"}
                  onClick={() => void switchPortal("admin", "/admin")}
                >
                  <ExternalLink className="size-4" aria-hidden="true" />
                  Admin Cockpit
                </Button>
              ) : null}
              {data.adminPortalVerified ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="hidden min-h-11 xl:inline-flex"
                  disabled={switchingTo === "ai"}
                  onClick={() => void switchPortal("ai", "/as/ai")}
                >
                  <ExternalLink className="size-4" aria-hidden="true" />
                  AI System
                </Button>
              ) : null}
              {canSwitchSoc ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="hidden min-h-11 xl:inline-flex"
                  disabled={switchingTo === "security"}
                  onClick={() => void switchPortal("security", "/as/see/securityserv")}
                >
                  <ExternalLink className="size-4" aria-hidden="true" />
                  Security SOC
                </Button>
              ) : null}
              <Button
                variant="outline"
                className="min-h-11 shadow-none"
                disabled={signingOut}
                onClick={() => void handleSignOut()}
              >
                <LogOut className="size-4" aria-hidden="true" />
                {signingOut ? "Sedang keluar..." : "Keluar"}
              </Button>
            </div>
          </div>
        </header>
        <aside
          aria-label="Menu pertumbuhan dan studio promosi desktop"
          className="fixed bottom-0 left-0 top-16 hidden w-64 border-r border-border bg-card lg:block"
        >
          <div className="h-full overflow-y-auto overscroll-contain">{navList()}</div>
        </aside>
        <div className="min-w-0 lg:pl-64">
          <main
            id="see-main"
            tabIndex={-1}
            className="mx-auto min-w-0 w-full max-w-[1440px] break-words px-4 py-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-6 lg:px-8 lg:py-8"
          >
            <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4 sm:flex sm:flex-wrap sm:items-center sm:justify-between">
              <div className="min-w-0">
                <nav
                  aria-label="Breadcrumb"
                  className="flex items-center gap-1 text-xs text-muted-foreground"
                >
                  <Link to={isStudioRoute ? "/see/studio" : "/see"} className="hover:text-foreground">
                    {isStudioRoute ? "Studio Promosi" : "Pertumbuhan"}
                  </Link>
                  <ChevronRight className="size-3 shrink-0" aria-hidden="true" />
                  <span className="truncate text-foreground">{active.label}</span>
                </nav>
                <h1 className="mt-1 font-display text-xl font-bold tracking-tight sm:text-2xl [text-wrap:balance]">
                  {active.label}
                </h1>
                <p className="mt-1 text-sm text-muted-foreground [text-wrap:pretty]">
                  {active.description}
                </p>
              </div>
            </header>

            <div className="mt-6">
              <Outlet />
            </div>
          </main>
        </div>
      </div>
      {canViewPromo ? (
        <StudioCommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      ) : null}
    </AccessProvider>
  );
}
