import { useEffect, useRef, useState } from "react";
import { Link, Outlet, createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  Calculator,
  ChevronDown,
  ExternalLink,
  Layers,
  LogOut,
  Menu,
  Moon,
  PieChart,
  SlidersHorizontal,
  Sun,
  TrendingUp,
} from "lucide-react";
import { toast } from "sonner";

import { AccessProvider, AdminLoading } from "@/components/admin/admin-ui";
import { SecurityErrorView } from "@/components/security-error-page";
import { usePortalSwitch } from "@/components/security/portal-switcher";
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
import { useSession } from "@/hooks/use-session";
import { supabase } from "@/integrations/supabase/client";
import { adminPortalSignOut } from "@/lib/admin-auth.functions";
import { getMyAccess } from "@/lib/admin.functions";
import { getPublicWebsiteHref } from "@/lib/portal-domains";
import { reportUnauthorizedRouteAccess } from "@/lib/security.functions";
import { cn } from "@/lib/utils";

/**
 * Shell mandiri Portal Scale Produk (`scaleproduk.ebrystore.my.id`, `/as/scale/*`).
 * Isolasi ketat: wajib `adminPortalVerified` (cookie HMAC `/as/feb/auth/admin`,
 * menolak `/see/masuk` & `/auth`) + izin `isSuperAdmin` / `scale.view` / `reports.view`.
 */
export const Route = createFileRoute("/as/scale")({
  head: () => ({
    meta: [
      { title: "Scale Produk & Profitabilitas | Ebrystore" },
      {
        name: "description",
        content:
          "Pusat kendali tarif marketplace, biaya payment gateway, simulator anti-boncos, dan laba rugi Ebrystore.",
      },
      { name: "robots", content: "noindex, nofollow, noarchive" },
    ],
  }),
  component: ScalePortalLayout,
});

const SCALE_NAV_ITEMS = [
  { to: "/as/scale", label: "Pulse", icon: Activity, exact: true },
  { to: "/as/scale/tarif", label: "Tarif & Gateway", icon: SlidersHorizontal, exact: false },
  { to: "/as/scale/simulator", label: "Simulator", icon: Calculator, exact: false },
  { to: "/as/scale/laba-rugi", label: "Laba Rugi", icon: PieChart, exact: false },
  { to: "/as/scale/katalog", label: "Katalog 200", icon: Layers, exact: false },
] as const;

function ScalePortalLayout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { session, loading: sessionLoading } = useSession();
  const fetchAccess = useServerFn(getMyAccess);
  const signOutPortal = useServerFn(adminPortalSignOut);
  const reportDenied = useServerFn(reportUnauthorizedRouteAccess);
  const { switchPortal, switchingTo } = usePortalSwitch();
  const pathname = useRouterState({
    select: (s) => s.location.pathname.replace(/\/$/, "") || "/as/scale",
  });

  const [mobileOpen, setMobileOpen] = useState(false);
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
      // Abaikan galat akses storage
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
      void navigate({
        to: "/as/feb/auth/admin",
        search: { portal: "scale" },
        replace: true,
      });
    }
  }, [sessionLoading, session, navigate]);

  const data = access.data;
  const canEnter =
    !!data &&
    Boolean(data.adminPortalVerified) &&
    (data.isSuperAdmin ||
      data.permissions.includes("scale.view") ||
      data.permissions.includes("scale.manage") ||
      data.permissions.includes("reports.view") ||
      data.permissions.includes("settings.manage"));

  useEffect(() => {
    if (sessionLoading || !session || access.isPending || access.error || !data || canEnter) return;
    if (reportedRef.current === pathname) return;
    reportedRef.current = pathname;
    void reportDenied({ data: { area: "scale_portal", route: pathname } }).catch(() => {});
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
      await navigate({ to: "/as/feb/auth/admin", search: { portal: "scale" }, replace: true });
    } catch {
      toast.error("Gagal keluar dari sesi Scale Produk.");
    } finally {
      setSigningOut(false);
    }
  }

  if (sessionLoading || (session && access.isPending)) {
    return (
      <div className="min-h-dvh bg-[#f5f5f7] p-6 dark:bg-[#0a0d0f]">
        <AdminLoading />
      </div>
    );
  }

  if (!session) return null;

  if (access.error) {
    return (
      <SecurityErrorView
        status={500}
        title="Gagal memeriksa akses."
        description="Izin Portal Scale Produk belum dapat dimuat. Silakan coba lagi."
        onRetry={() => void access.refetch()}
        backTo="/"
        backLabel="Kembali ke beranda"
      />
    );
  }

  if (!data || !canEnter) {
    return <SecurityErrorView status={404} backTo="/" backLabel="Kembali ke beranda" />;
  }

  const isNavActive = (item: (typeof SCALE_NAV_ITEMS)[number]) =>
    item.exact ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`);

  return (
    <AccessProvider value={data}>
      <div className="min-h-dvh bg-[#f5f5f7] text-foreground dark:bg-[#0a0d0f]">
        <a
          href="#scale-main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-[60] focus:flex focus:min-h-11 focus:items-center focus:rounded-full focus:bg-primary focus:px-4 focus:text-primary-foreground"
        >
          Lewati ke konten utama
        </a>

        {/* Header bergaya Apple: translucent frosted glass, pill nav terpusat, kontras bersih */}
        <header className="sticky top-0 z-30 border-b border-border/60 bg-background/80 backdrop-blur-xl supports-[backdrop-filter]:bg-background/70">
          <div className="mx-auto flex h-16 max-w-[1360px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-2.5">
              <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                <SheetTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="min-h-11 min-w-11 shrink-0 rounded-full lg:hidden"
                    aria-label="Buka navigasi Scale Produk"
                  >
                    <Menu className="size-5" aria-hidden="true" />
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="w-80 max-w-[calc(100vw-2rem)] p-0">
                  <SheetHeader className="border-b border-border/60 px-5 py-5 text-left">
                    <SheetTitle className="font-display text-base">Ebrystore Scale</SheetTitle>
                    <SheetDescription>
                      Pusat kontrol tarif, gateway, dan profitabilitas marketplace.
                    </SheetDescription>
                  </SheetHeader>
                  <nav aria-label="Navigasi Scale Produk mobile" className="space-y-1 p-3">
                    {SCALE_NAV_ITEMS.map((item) => {
                      const active = isNavActive(item);
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.to}
                          to={item.to as never}
                          aria-current={active ? "page" : undefined}
                          onClick={() => setMobileOpen(false)}
                          className={cn(
                            "flex min-h-11 items-center gap-3 rounded-xl px-3.5 text-sm transition-colors",
                            active
                              ? "bg-primary/10 font-semibold text-foreground ring-1 ring-primary/25"
                              : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                          )}
                        >
                          <Icon className="size-4 shrink-0" aria-hidden="true" />
                          <span>{item.label}</span>
                        </Link>
                      );
                    })}
                  </nav>
                </SheetContent>
              </Sheet>

              <Link
                to={"/as/scale" as never}
                className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-full pr-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-foreground text-background shadow-sm">
                  <TrendingUp className="size-4" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-display text-sm font-semibold tracking-[-0.02em] text-foreground">
                    Scale Produk
                  </span>
                  <span className="hidden text-[11px] text-muted-foreground sm:block">
                    scaleproduk.ebrystore.my.id
                  </span>
                </span>
              </Link>
            </div>

            {/* Navigasi utama desktop (segmented glass pill, aria-current="page") */}
            <nav aria-label="Navigasi utama Scale Produk" className="hidden lg:block">
              <ul className="flex items-center gap-1 rounded-full border border-border/60 bg-muted/70 p-1">
                {SCALE_NAV_ITEMS.map((item) => {
                  const active = isNavActive(item);
                  const Icon = item.icon;
                  return (
                    <li key={item.to}>
                      <Link
                        to={item.to as never}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
                          active
                            ? "bg-card font-semibold text-foreground shadow-[0_1px_3px_rgba(15,23,42,0.1)] ring-1 ring-border/70"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                        <span>{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>

            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="min-h-11 min-w-11 rounded-full"
                onClick={toggleTheme}
                aria-label={isDark ? "Aktifkan mode terang" : "Aktifkan mode gelap"}
              >
                {isDark ? (
                  <Sun className="size-4" aria-hidden="true" />
                ) : (
                  <Moon className="size-4" aria-hidden="true" />
                )}
              </Button>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 gap-1.5 rounded-full border-border/70 bg-card/80 px-3.5 text-xs font-medium shadow-none"
                  >
                    <span>Portal</span>
                    <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60 rounded-2xl p-1.5">
                  <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                    {data.isSuperAdmin ? "Akses Penuh Owner / Super Admin" : "Akses Finance / Scale"}
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="min-h-10 rounded-xl"
                    disabled={switchingTo === "admin"}
                    onSelect={() => void switchPortal("admin", "/admin")}
                  >
                    <ExternalLink className="size-4" aria-hidden="true" />
                    Admin Cockpit (dash-sysadmin)
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="min-h-10 rounded-xl"
                    disabled={switchingTo === "studio"}
                    onSelect={() => void switchPortal("studio", "/see/studio")}
                  >
                    <ExternalLink className="size-4" aria-hidden="true" />
                    Studio Promosi (studio-sys)
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="min-h-10 rounded-xl"
                    disabled={switchingTo === "security"}
                    onSelect={() => void switchPortal("security", "/as/see/securityserv")}
                  >
                    <ExternalLink className="size-4" aria-hidden="true" />
                    Security SOC (syssecurity-system)
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild className="min-h-10 rounded-xl">
                    <a href={getPublicWebsiteHref("/")}>Kembali ke Website</a>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    disabled={signingOut}
                    className="min-h-10 rounded-xl text-destructive focus:text-destructive"
                    onSelect={() => void handleSignOut()}
                  >
                    <LogOut className="size-4" aria-hidden="true" />
                    {signingOut ? "Sedang keluar..." : "Keluar"}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </header>

        <main
          id="scale-main"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1360px] px-4 py-6 focus-visible:outline-none sm:px-6 sm:py-8 lg:px-8"
        >
          <Outlet />
        </main>
      </div>
    </AccessProvider>
  );
}
