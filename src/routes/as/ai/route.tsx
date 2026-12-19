import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Outlet, createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Bot,
  CheckSquare,
  Cpu,
  Database,
  ExternalLink,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sun,
  TrendingUp,
  Wallet,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { AccessProvider, AdminLoading } from "@/components/admin/admin-ui";
import { PortalSwitchSpinner, usePortalSwitch } from "@/components/security/portal-switcher";
import { SecurityErrorView } from "@/components/security-error-page";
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
import { AI_PORTAL_NAV_ITEMS, type AiNavItem } from "@/lib/ai-nav";
import { SECURITY_DETERRENT_404_DESCRIPTION } from "@/lib/error-page";
import { getPublicWebsiteHref } from "@/lib/portal-domains";
import { reportUnauthorizedRouteAccess } from "@/lib/security.functions";
import { clearUserBrowserStorage, cn } from "@/lib/utils";

const SIDEBAR_COLLAPSED_KEY = "ebrystore.ai.sidebar.collapsed";

export const Route = createFileRoute("/as/ai")({
  head: () => ({
    meta: [
      { title: "Ebrystore AI System | Control Plane" },
      { name: "robots", content: "noindex, nofollow, noarchive" },
    ],
  }),
  component: AiPortalLayout,
});

function navIconFor(to: AiNavItem["to"]) {
  switch (to) {
    case "/as/ai":
      return Cpu;
    case "/as/ai/chat":
      return MessageSquare;
    case "/as/ai/mobile":
      return Smartphone;
    case "/as/ai/approvals":
      return CheckSquare;
    case "/as/ai/agents":
      return Bot;
    case "/as/ai/knowledge":
      return Database;
    case "/as/ai/guardrails":
      return ShieldCheck;
    case "/as/ai/budget":
      return Wallet;
    default:
      return SlidersHorizontal;
  }
}

function AiPortalLayout() {
  const navigate = useNavigate();
  const { session, loading: sessionLoading } = useSession();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const queryClient = useQueryClient();
  const fetchAccess = useServerFn(getMyAccess);
  const reportDenied = useServerFn(reportUnauthorizedRouteAccess);
  const signOutServer = useServerFn(adminPortalSignOut);
  const { switchPortal, switchingTo } = usePortalSwitch();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [isDark, setIsDark] = useState(false);
  const reportedRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof document === "undefined") return;
    setIsDark(document.documentElement.classList.contains("dark"));
    try {
      setCollapsed(window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1");
    } catch {
      /* abaikan bila storage terkunci */
    }
  }, []);

  const toggleSidebar = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
      } catch {
        /* abaikan */
      }
      return next;
    });
  }, []);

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
    if (typeof document === "undefined") return;
    const next = !isDark;
    document.documentElement.classList.toggle("dark", next);
    setIsDark(next);
    try {
      window.localStorage.setItem("ebrystore.theme", next ? "dark" : "light");
    } catch {
      /* abaikan bila storage terkunci */
    }
  }

  const access = useQuery({
    queryKey: ["my-access"],
    queryFn: () => fetchAccess({}),
    enabled: Boolean(session),
    staleTime: 60_000,
  });

  const data = access.data;
  const canEnter =
    Boolean(data) &&
    Boolean(data?.adminPortalVerified) &&
    Boolean(
      data?.isSuperAdmin ||
        data?.permissions.includes("ai.dashboard.view") ||
        data?.permissions.includes("ai.agents.manage") ||
        data?.permissions.includes("ai.budget.manage") ||
        data?.permissions.includes("ai.approvals.review") ||
        data?.permissions.includes("ai.knowledge.manage"),
    );

  useEffect(() => {
    if (sessionLoading || !session || access.isPending || access.error || !data || canEnter) return;
    if (reportedRef.current === pathname) return;
    reportedRef.current = pathname;
    void reportDenied({ data: { area: "ai_portal", route: pathname } }).catch(() => {});
  }, [sessionLoading, session, access.isPending, access.error, data, canEnter, pathname, reportDenied]);

  const paletteItems = useMemo(() => {
    const q = paletteQuery.trim().toLowerCase();
    if (!q) return AI_PORTAL_NAV_ITEMS;
    return AI_PORTAL_NAV_ITEMS.filter((item) =>
      `${item.label} ${item.shortLabel} ${item.description} ${item.group}`.toLowerCase().includes(q),
    );
  }, [paletteQuery]);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOutServer({});
      await supabase.auth.signOut();
      clearUserBrowserStorage();
      queryClient.clear();
      toast.success("Sesi Portal AI ditutup.");
      window.location.assign(getPublicWebsiteHref("/"));
    } catch {
      toast.error("Gagal menutup sesi. Coba lagi.");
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

  // Strict stealth deterrent 404: tidak pernah mengarahkan pengunjung luar ke login admin
  if (!session || access.error || !data || !canEnter) {
    return (
      <SecurityErrorView
        status={404}
        description={SECURITY_DETERRENT_404_DESCRIPTION}
      />
    );
  }

  const groups: Array<"Operasional" | "Konfigurasi & Keamanan"> = [
    "Operasional",
    "Konfigurasi & Keamanan",
  ];

  const renderNavLinks = (isCollapsed = false, onNavigate?: () => void) => (
    <nav aria-label="Navigasi Portal AI" className={cn(isCollapsed ? "space-y-2" : "space-y-5")}>
      {groups.map((group) => (
        <div key={group}>
          {!isCollapsed ? (
            <p className="px-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground/85">
              {group}
            </p>
          ) : null}
          <ul className={cn("space-y-1", !isCollapsed && "mt-1.5")}>
            {AI_PORTAL_NAV_ITEMS.filter((item) => item.group === group).map((item) => {
              const Icon = navIconFor(item.to);
              const active = item.exact
                ? pathname === item.to || pathname === `${item.to}/`
                : pathname === item.to || pathname.startsWith(`${item.to}/`);

              const linkNode = (
                <Link
                  to={item.to}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "group flex min-h-10 items-center rounded-xl text-[13px] transition-all active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                    isCollapsed ? "justify-center px-0" : "gap-2.5 px-3 py-2",
                    active
                      ? "bg-primary/12 font-semibold text-foreground shadow-[0_1px_2px_rgba(15,23,42,0.05)] ring-1 ring-primary/25"
                      : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                  )}
                >
                  <Icon
                    className={cn(
                      "size-4 shrink-0 transition-colors",
                      active ? "text-primary" : "text-muted-foreground group-hover:text-foreground",
                    )}
                    aria-hidden="true"
                  />
                  {!isCollapsed ? <span className="truncate">{item.label}</span> : null}
                </Link>
              );

              return (
                <li key={item.to}>
                  {isCollapsed ? (
                    <Tooltip>
                      <TooltipTrigger asChild>{linkNode}</TooltipTrigger>
                      <TooltipContent side="right" className="text-xs">
                        <p className="font-semibold">{item.label}</p>
                        <p className="text-muted-foreground">{item.shortLabel}</p>
                      </TooltipContent>
                    </Tooltip>
                  ) : (
                    linkNode
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  const currentItem =
    AI_PORTAL_NAV_ITEMS.find((item) =>
      item.exact
        ? pathname === item.to || pathname === `${item.to}/`
        : pathname === item.to || pathname.startsWith(`${item.to}/`),
    ) ?? AI_PORTAL_NAV_ITEMS[0];

  const isFullBleedChat = pathname === "/as/ai/chat" || pathname.startsWith("/as/ai/chat/");
  const isWideStudio =
    pathname === "/as/ai" ||
    pathname === "/as/ai/" ||
    pathname === "/as/ai/agents" ||
    pathname.startsWith("/as/ai/agents/");

  return (
    <AccessProvider value={data}>
      <TooltipProvider delayDuration={180}>
        <div
          className={cn(
            "flex bg-[#f5f5f7] text-foreground dark:bg-[#0a0d0f]",
            isFullBleedChat ? "h-dvh overflow-hidden" : "min-h-dvh",
          )}
        >
          {/* Solid Apple macOS Desktop Sidebar */}
          <aside
            className={cn(
              "hidden shrink-0 border-r border-border/65 bg-card/95 transition-[width] duration-200 lg:flex lg:flex-col",
              collapsed ? "w-[72px]" : "w-64",
            )}
          >
            <div
              className={cn(
                "flex h-14 items-center border-b border-border/60",
                collapsed ? "justify-center px-2" : "justify-between gap-2 px-4",
              )}
            >
              <Link
                to="/as/ai"
                className="flex min-w-0 items-center gap-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs">
                  <Cpu className="size-4" aria-hidden="true" />
                </span>
                {!collapsed ? (
                  <div className="min-w-0">
                    <p className="truncate font-display text-sm font-semibold tracking-[-0.02em]">
                      Ebrystore AI
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">Control Plane</p>
                  </div>
                ) : null}
              </Link>
              {!collapsed ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={toggleSidebar}
                  aria-label="Ciutkan sidebar navigasi"
                  className="size-8 shrink-0 rounded-lg text-muted-foreground hover:text-foreground"
                >
                  <PanelLeftClose className="size-4" aria-hidden="true" />
                </Button>
              ) : null}
            </div>

            <div className={cn("flex-1 overflow-y-auto overscroll-contain py-4", collapsed ? "px-2" : "px-3")}>
              {renderNavLinks(collapsed)}
            </div>

            {!collapsed ? (
              <div className="m-3 rounded-2xl border border-border/60 bg-background/80 p-3 text-xs">
                <p className="font-semibold text-foreground">Air-Gap Finansial Aktif</p>
                <p className="mt-1 leading-relaxed text-muted-foreground">
                  Agen bersifat read-only terhadap saldo, rekber, refund, dan RBAC.
                </p>
              </div>
            ) : (
              <div className="flex justify-center border-t border-border/60 py-2.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={toggleSidebar}
                  aria-label="Perluas sidebar navigasi"
                  className="size-9 rounded-xl text-muted-foreground hover:text-foreground"
                >
                  <PanelLeftOpen className="size-4" aria-hidden="true" />
                </Button>
              </div>
            )}
          </aside>

          <div className="flex min-w-0 flex-1 flex-col">
            {/* Glassmorphism Element #1 (R-10 Dose Cap): Sticky Translucent Apple macOS Header */}
            <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border/60 bg-background/78 px-4 backdrop-blur-xl supports-[backdrop-filter]:bg-background/70 lg:px-6">
              <div className="flex min-w-0 items-center gap-2.5">
                <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                  <SheetTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label="Buka menu navigasi AI"
                      className="min-h-11 gap-1.5 rounded-full px-3 lg:hidden"
                    >
                      <Menu className="size-4" aria-hidden="true" />
                      <span className="text-xs font-medium">Menu</span>
                    </Button>
                  </SheetTrigger>
                  <SheetContent side="left" className="w-72 p-4">
                    <SheetHeader className="text-left">
                      <SheetTitle className="font-display">Ebrystore AI System</SheetTitle>
                      <SheetDescription>Control plane Web, Teras, Scale &amp; SOC</SheetDescription>
                    </SheetHeader>
                    <div className="mt-4">{renderNavLinks(false, () => setMobileOpen(false))}</div>
                  </SheetContent>
                </Sheet>

                <div className="min-w-0">
                  <p className="truncate font-display text-sm font-semibold tracking-[-0.02em]">
                    {currentItem.label}
                  </p>
                  <p className="hidden truncate text-[11px] text-muted-foreground sm:block">
                    {currentItem.description}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setPaletteOpen(true)}
                  className="hidden h-9 items-center gap-2 rounded-full border-border/65 bg-card/85 px-3 text-xs text-muted-foreground shadow-none hover:text-foreground md:inline-flex"
                >
                  <Search className="size-3.5" aria-hidden="true" />
                  <span>Cari modul...</span>
                  <kbd className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                    Ctrl K
                  </kbd>
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={toggleTheme}
                  aria-label={isDark ? "Ganti ke mode terang" : "Ganti ke mode gelap"}
                  className="min-h-10 min-w-10 rounded-full"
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
                      className="min-h-10 gap-2 rounded-full border-border/65 bg-card/85 px-3.5 text-xs font-medium"
                    >
                      <span>Portal</span>
                      <ExternalLink className="size-3.5" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-64 rounded-2xl p-1.5">
                    <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                      {data.isSuperAdmin ? "Akses Owner / Super Admin" : "Akses Staff AI"}
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="min-h-10 gap-2 rounded-xl"
                      disabled={switchingTo === "scale"}
                      onSelect={() => void switchPortal("scale", "/as/scale/ai-advisor")}
                    >
                      <PortalSwitchSpinner
                        active={switchingTo === "scale"}
                        fallback={<TrendingUp className="size-4 text-primary" aria-hidden="true" />}
                      />
                      Scale Produk + Profit AI
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="min-h-10 gap-2 rounded-xl"
                      disabled={switchingTo === "security"}
                      onSelect={() => void switchPortal("security", "/as/see/securityserv/ai-analyst")}
                    >
                      <PortalSwitchSpinner
                        active={switchingTo === "security"}
                        fallback={<ShieldCheck className="size-4 text-primary" aria-hidden="true" />}
                      />
                      Security SOC + AI Analyst
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="min-h-10 gap-2 rounded-xl"
                      disabled={switchingTo === "admin"}
                      onSelect={() => void switchPortal("admin", "/admin")}
                    >
                      <PortalSwitchSpinner
                        active={switchingTo === "admin"}
                        fallback={<ExternalLink className="size-4" aria-hidden="true" />}
                      />
                      Admin Cockpit (dash-sysadmin)
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="min-h-10 gap-2 rounded-xl"
                      disabled={switchingTo === "studio"}
                      onSelect={() => void switchPortal("studio", "/see/studio")}
                    >
                      <PortalSwitchSpinner
                        active={switchingTo === "studio"}
                        fallback={<ExternalLink className="size-4" aria-hidden="true" />}
                      />
                      Studio Promosi (studio-sys)
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild className="min-h-10 rounded-xl">
                      <a href={getPublicWebsiteHref("/")}>Kembali ke Storefront Publik</a>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      disabled={signingOut}
                      className="min-h-10 rounded-xl text-destructive focus:text-destructive"
                      onSelect={() => void handleSignOut()}
                    >
                      <LogOut className="size-4" aria-hidden="true" />
                      {signingOut ? "Menutup sesi..." : "Keluar Portal"}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </header>

            <main
              className={cn(
                isFullBleedChat
                  ? "flex min-h-0 flex-1 flex-col overflow-hidden"
                  : isWideStudio
                    ? "mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 lg:px-7"
                    : "mx-auto w-full max-w-6xl flex-1 px-4 py-6 lg:px-8",
              )}
            >
              <Outlet />
            </main>
          </div>
        </div>

        {/* Cmd+K / Ctrl+K Quick Jump Command Palette */}
        <Dialog open={paletteOpen} onOpenChange={setPaletteOpen}>
          <DialogContent className="max-w-lg rounded-2xl p-0">
            <DialogHeader className="border-b border-border/60 px-4 pt-4 pb-3 text-left">
              <DialogTitle className="font-display text-sm">Lompat Cepat AI Control Plane</DialogTitle>
              <DialogDescription className="text-xs">
                Pilih modul AI System atau pindah langsung ke Scale Profit AI &amp; SOC AI Analyst.
              </DialogDescription>
            </DialogHeader>
            <div className="p-3">
              <Input
                type="search"
                autoFocus
                value={paletteQuery}
                onChange={(e) => setPaletteQuery(e.target.value)}
                placeholder="Ketik nama modul (chat, agen, budget, guardrail)..."
                className="h-10 rounded-xl"
              />
              <ul className="mt-2.5 max-h-72 space-y-1 overflow-y-auto">
                {paletteItems.map((item) => {
                  const Icon = navIconFor(item.to);
                  return (
                    <li key={item.to}>
                      <button
                        type="button"
                        onClick={() => {
                          setPaletteOpen(false);
                          setPaletteQuery("");
                          void navigate({ to: item.to });
                        }}
                        className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-foreground">{item.label}</p>
                          <p className="truncate text-xs text-muted-foreground">{item.description}</p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </DialogContent>
        </Dialog>
      </TooltipProvider>
    </AccessProvider>
  );
}
