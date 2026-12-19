import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, Outlet, createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ChevronDown,
  ExternalLink,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Sun,
  TrendingUp,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { AccessProvider, AdminLoading } from "@/components/admin/admin-ui";
import { SecurityErrorView } from "@/components/security-error-page";
import { SECURITY_DETERRENT_404_DESCRIPTION } from "@/lib/error-page";
import { usePortalSwitch } from "@/components/security/portal-switcher";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useSession } from "@/hooks/use-session";
import { supabase } from "@/integrations/supabase/client";
import { adminPortalSignOut } from "@/lib/admin-auth.functions";
import { getMyAccess } from "@/lib/admin.functions";
import { getPublicWebsiteHref } from "@/lib/portal-domains";
import { ALL_SCALE_NAV_ITEMS, SCALE_NAV_GROUPS, findActiveScaleNav } from "@/lib/scale-nav";
import { reportUnauthorizedRouteAccess } from "@/lib/security.functions";
import { cn } from "@/lib/utils";

/**
 * Shell mandiri Portal Scale Produk (`scaleproduk.ebrystore.my.id`, `/as/scale/*`).
 * Gaya Apple macOS sidebar translucent + top bar kaca + isolasi ketat MFA admin.
 */
export const Route = createFileRoute("/as/scale")({
  head: () => ({
    meta: [
      { title: "Scale Produk & Profitabilitas | Ebrystore" },
      {
        name: "description",
        content:
          "Pusat kendali 10 domain ekonomi marketplace, tarif anti-boncos, gateway, escrow, retensi, dan laba rugi Ebrystore.",
      },
      { name: "robots", content: "noindex, nofollow, noarchive" },
    ],
  }),
  component: ScalePortalLayout,
});

const SIDEBAR_COLLAPSED_KEY = "ebrystore.scale.sidebar.collapsed";

function ScaleSidebarNav({
  pathname,
  collapsed = false,
  onNavigate,
}: {
  pathname: string;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const [search, setSearch] = useState("");
  const navId = useId();

  const terms = collapsed
    ? []
    : search
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);

  const filteredGroups = useMemo(
    () =>
      SCALE_NAV_GROUPS.map((group) => ({
        ...group,
        items: group.items.filter((item) =>
          terms.every((t) =>
            `${group.label} ${item.label} ${item.domainCode} ${item.description} ${item.keywords.join(" ")}`
              .toLowerCase()
              .includes(t),
          ),
        ),
      })).filter((group) => group.items.length > 0),
    [terms],
  );

  const isActive = (to: string, exact?: boolean) =>
    exact ? pathname === to : pathname === to || pathname.startsWith(`${to}/`);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {!collapsed ? (
        <div className="shrink-0 px-3 pb-2 pt-3">
          <label htmlFor={`${navId}-filter`} className="sr-only">
            Cari modul Scale Produk
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id={`${navId}-filter`}
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Saring 10 domain..."
              autoComplete="off"
              className="h-9 rounded-xl border-border/60 bg-background/80 pl-8 text-xs shadow-none"
            />
          </div>
        </div>
      ) : null}

      <nav
        id={navId}
        aria-label="Navigasi Portal Scale Produk"
        className={cn(
          "min-h-0 flex-1 overflow-y-auto overscroll-contain py-2",
          collapsed ? "space-y-1.5 px-2" : "space-y-4 px-2.5",
        )}
      >
        {filteredGroups.length === 0 ? (
          <p className="px-3 py-4 text-center text-xs text-muted-foreground">
            Tidak ada modul yang cocok.
          </p>
        ) : (
          filteredGroups.map((group) => (
            <div key={group.label} className="space-y-1">
              {!collapsed ? (
                <p className="px-2.5 pb-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground/85">
                  {group.label}
                </p>
              ) : null}
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const active = isActive(item.to, item.exact);
                  const Icon = item.icon;

                  const linkEl = (
                    <Link
                      to={item.to as never}
                      aria-current={active ? "page" : undefined}
                      onClick={onNavigate}
                      className={cn(
                        "group flex min-h-10 items-center rounded-xl text-[13px] transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
                        collapsed ? "justify-center px-0" : "justify-between gap-2 px-2.5",
                        active
                          ? "bg-primary/12 font-semibold text-foreground shadow-[0_1px_2px_rgba(15,23,42,0.05)] ring-1 ring-primary/25"
                          : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className={cn(
                            "size-4 shrink-0 transition-colors",
                            active
                              ? "text-primary"
                              : "text-muted-foreground group-hover:text-foreground",
                          )}
                          aria-hidden="true"
                        />
                        {!collapsed ? <span className="truncate">{item.label}</span> : null}
                      </span>
                      {!collapsed ? (
                        <span
                          className={cn(
                            "shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10px]",
                            active
                              ? "bg-card/90 font-semibold text-foreground"
                              : "bg-muted/80 text-muted-foreground",
                          )}
                        >
                          {item.domainCode}
                        </span>
                      ) : null}
                    </Link>
                  );

                  return (
                    <li key={item.to}>
                      {collapsed ? (
                        <Tooltip>
                          <TooltipTrigger asChild>{linkEl}</TooltipTrigger>
                          <TooltipContent side="right" className="text-xs">
                            <p className="font-semibold">{item.label}</p>
                            <p className="text-muted-foreground">{item.domainCode}</p>
                          </TooltipContent>
                        </Tooltip>
                      ) : (
                        linkEl
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </nav>
    </div>
  );
}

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
  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [isDark, setIsDark] = useState(false);
  const reportedRef = useRef<string | null>(null);

  useEffect(() => {
    setIsDark(document.documentElement.classList.contains("dark"));
    try {
      setCollapsed(window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1");
    } catch {
      // Abaikan galat storage
    }
  }, []);

  const toggleSidebar = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
      } catch {
        // Abaikan
      }
      return next;
    });
  }, []);

  // Pintasan keyboard Ctrl+K / Cmd+K (Quick Jump) dan [ (ciutkan sidebar)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "[" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleSidebar]);

  function toggleTheme() {
    const next = !isDark;
    document.documentElement.classList.toggle("dark", next);
    setIsDark(next);
    try {
      window.localStorage.setItem("ebrystore.theme", next ? "dark" : "light");
    } catch {
      // Abaikan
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

  const activeNav = useMemo(() => findActiveScaleNav(pathname), [pathname]);
  const paletteItems = useMemo(() => {
    const q = paletteQuery.trim().toLowerCase();
    if (!q) return ALL_SCALE_NAV_ITEMS;
    return ALL_SCALE_NAV_ITEMS.filter((item) =>
      `${item.label} ${item.domainCode} ${item.description} ${item.keywords.join(" ")}`
        .toLowerCase()
        .includes(q),
    );
  }, [paletteQuery]);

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
    return (
      <SecurityErrorView
        status={404}
        description={SECURITY_DETERRENT_404_DESCRIPTION}
        backTo="/"
        backLabel="Kembali ke beranda"
      />
    );
  }

  return (
    <AccessProvider value={data}>
      <TooltipProvider delayDuration={180}>
        <div className="min-h-dvh bg-[#f5f5f7] text-foreground dark:bg-[#0a0d0f]">
          <a
            href="#scale-main"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-[60] focus:flex focus:min-h-11 focus:items-center focus:rounded-full focus:bg-primary focus:px-4 focus:text-primary-foreground"
          >
            Lewati ke konten utama
          </a>

          {/* Header kaca translucent sticky (Apple macOS style) */}
          <header className="sticky top-0 z-30 h-14 border-b border-border/60 bg-background/80 backdrop-blur-xl supports-[backdrop-filter]:bg-background/72">
            <div className="flex h-full items-center justify-between gap-3 px-3 sm:px-5">
              <div className="flex min-w-0 items-center gap-2.5">
                <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                  <SheetTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="min-h-11 min-w-11 shrink-0 rounded-full lg:hidden"
                      aria-label="Buka sidebar Scale Produk"
                    >
                      <Menu className="size-5" aria-hidden="true" />
                    </Button>
                  </SheetTrigger>
                  <SheetContent
                    side="left"
                    className="flex w-[290px] max-w-[calc(100vw-2rem)] flex-col gap-0 p-0"
                  >
                    <SheetHeader className="shrink-0 border-b border-border/60 px-4 py-4 text-left">
                      <SheetTitle className="flex items-center gap-2 font-display text-base">
                        <span className="grid size-7 place-items-center rounded-lg bg-foreground text-background">
                          <TrendingUp className="size-3.5" aria-hidden="true" />
                        </span>
                        Scale Produk
                      </SheetTitle>
                      <SheetDescription className="text-xs">
                        10 Domain Ekonomi &amp; Skala Marketplace
                      </SheetDescription>
                    </SheetHeader>
                    <div className="min-h-0 flex-1 overflow-hidden">
                      <ScaleSidebarNav
                        pathname={pathname}
                        onNavigate={() => setMobileOpen(false)}
                      />
                    </div>
                  </SheetContent>
                </Sheet>

                <Link
                  to={"/as/scale" as never}
                  className={cn(
                    "flex min-h-10 min-w-0 items-center gap-2.5 rounded-xl pr-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
                    collapsed ? "lg:w-12 lg:justify-center lg:pr-0" : "lg:w-[244px]",
                  )}
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-foreground text-background shadow-sm">
                    <TrendingUp className="size-4" aria-hidden="true" />
                  </span>
                  {!collapsed ? (
                    <span className="min-w-0">
                      <span className="block truncate font-display text-sm font-semibold tracking-[-0.02em] text-foreground">
                        Scale Produk
                      </span>
                      <span className="hidden truncate text-[11px] text-muted-foreground sm:block">
                        scaleproduk.ebrystore.my.id
                      </span>
                    </span>
                  ) : null}
                </Link>

                <div className="hidden min-w-0 items-center gap-2 border-l border-border/60 pl-3 md:flex">
                  <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
                    {activeNav.domainCode}
                  </span>
                  <span className="truncate text-sm font-medium text-foreground">
                    {activeNav.label}
                  </span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  className="hidden min-h-9 gap-2 rounded-full border-border/65 bg-card/85 px-3 text-xs text-muted-foreground shadow-none sm:inline-flex"
                  onClick={() => {
                    setPaletteQuery("");
                    setPaletteOpen(true);
                  }}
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
                  className="min-h-10 min-w-10 rounded-full"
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
                      className="min-h-10 gap-1.5 rounded-full border-border/70 bg-card/85 px-3.5 text-xs font-medium shadow-none"
                    >
                      <span>Portal</span>
                      <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-60 rounded-2xl p-1.5">
                    <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                      {data.isSuperAdmin
                        ? "Akses Penuh Owner / Super Admin"
                        : "Akses Finance / Scale"}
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
                      disabled={switchingTo === "ai"}
                      onSelect={() => void switchPortal("ai", "/as/ai")}
                    >
                      <ExternalLink className="size-4" aria-hidden="true" />
                      AI System (aisystem)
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

          {/* Left Sidebar Desktop (Apple macOS translucent sidebar, collapsible) */}
          <aside
            aria-label="Sidebar desktop Scale Produk"
            className={cn(
              "fixed bottom-0 left-0 top-14 z-20 hidden border-r border-border/60 bg-card/85 backdrop-blur-xl transition-[width] duration-150 lg:flex lg:flex-col",
              collapsed ? "w-[72px]" : "w-[264px]",
            )}
          >
            <div className="min-h-0 flex-1 overflow-hidden">
              <ScaleSidebarNav pathname={pathname} collapsed={collapsed} />
            </div>
            <div className="shrink-0 border-t border-border/60 p-2">
              <Button
                type="button"
                variant="ghost"
                onClick={toggleSidebar}
                aria-label={collapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
                title={collapsed ? "Perluas sidebar ([)" : "Ciutkan sidebar ([)"}
                className={cn(
                  "min-h-10 w-full rounded-xl text-xs text-muted-foreground hover:text-foreground",
                  collapsed ? "justify-center px-0" : "justify-between px-2.5",
                )}
              >
                <span className={cn("inline-flex items-center gap-2", collapsed && "sr-only")}>
                  <PanelLeftClose className="size-4" aria-hidden="true" />
                  Ciutkan sidebar
                </span>
                {collapsed ? (
                  <PanelLeftOpen className="size-4" aria-hidden="true" />
                ) : (
                  <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px]">
                    [
                  </kbd>
                )}
              </Button>
            </div>
          </aside>

          {/* Konten Utama */}
          <div
            className={cn(
              "min-w-0 transition-[padding-left] duration-150",
              collapsed ? "lg:pl-[72px]" : "lg:pl-[264px]",
            )}
          >
            <main
              id="scale-main"
              tabIndex={-1}
              className="mx-auto w-full max-w-[1320px] px-4 py-6 focus-visible:outline-none sm:px-6 sm:py-7 lg:px-8"
            >
              <Outlet />
            </main>
          </div>

          {/* Quick Jump Palette (Ctrl+K) */}
          <Dialog open={paletteOpen} onOpenChange={setPaletteOpen}>
            <DialogContent className="max-w-lg rounded-[22px] p-0 overflow-hidden">
              <DialogHeader className="sr-only">
                <DialogTitle>Cari Modul Portal Scale Produk</DialogTitle>
                <DialogDescription>
                  Lompat cepat ke salah satu dari 10 domain ekonomi marketplace.
                </DialogDescription>
              </DialogHeader>
              <div className="border-b border-border/60 p-3">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    autoFocus
                    type="search"
                    value={paletteQuery}
                    onChange={(e) => setPaletteQuery(e.target.value)}
                    placeholder="Ketik nama domain (misal: Escrow, Fraud, Midtrans, OPEX)..."
                    className="h-11 rounded-xl border-0 bg-muted/60 pl-9 text-sm shadow-none focus-visible:ring-1"
                  />
                </div>
              </div>
              <ul className="max-h-80 overflow-y-auto p-2">
                {paletteItems.length === 0 ? (
                  <li className="px-3 py-6 text-center text-xs text-muted-foreground">
                    Tidak ada modul yang cocok.
                  </li>
                ) : (
                  paletteItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <li key={item.to}>
                        <button
                          type="button"
                          onClick={() => {
                            setPaletteOpen(false);
                            void navigate({ to: item.to as never });
                          }}
                          className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-muted/70"
                        >
                          <span className="flex min-w-0 items-center gap-3">
                            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface text-foreground">
                              <Icon className="size-4" aria-hidden="true" />
                            </span>
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-medium text-foreground">
                                {item.label}
                              </span>
                              <span className="block truncate text-xs text-muted-foreground">
                                {item.description}
                              </span>
                            </span>
                          </span>
                          <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
                            {item.domainCode}
                          </span>
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
            </DialogContent>
          </Dialog>
        </div>
      </TooltipProvider>
    </AccessProvider>
  );
}
