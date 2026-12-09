import { useEffect, useRef, useState } from "react";
import { Link, Outlet, createFileRoute, useRouterState } from "@tanstack/react-router";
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
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { AccessProvider, AdminLoading } from "@/components/admin/admin-ui";
import { PortalSwitchSpinner, usePortalSwitch } from "@/components/security/portal-switcher";
import { SecurityErrorView } from "@/components/security-error-page";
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
import { AI_PORTAL_NAV_ITEMS, type AiNavItem } from "@/lib/ai-nav";
import { SECURITY_DETERRENT_404_DESCRIPTION } from "@/lib/error-page";
import { getPublicWebsiteHref } from "@/lib/portal-domains";
import { reportUnauthorizedRouteAccess } from "@/lib/security.functions";
import { clearUserBrowserStorage, cn } from "@/lib/utils";

export const Route = createFileRoute("/as/ai")({
  head: () => ({
    meta: [
      { title: "AI System Control Plane | Ebrystore" },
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
  const { session, loading: sessionLoading } = useSession();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const queryClient = useQueryClient();
  const fetchAccess = useServerFn(getMyAccess);
  const reportDenied = useServerFn(reportUnauthorizedRouteAccess);
  const signOutServer = useServerFn(adminPortalSignOut);
  const { switchPortal, switchingTo } = usePortalSwitch();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [isDark, setIsDark] = useState(false);
  const reportedRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof document === "undefined") return;
    setIsDark(document.documentElement.classList.contains("dark"));
  }, []);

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
    return <AdminLoading />;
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

  const renderNavLinks = (onNavigate?: () => void) => (
    <nav aria-label="Navigasi Portal AI" className="space-y-5">
      {groups.map((group) => (
        <div key={group}>
          <p className="px-3 text-xs font-semibold text-muted-foreground">{group}</p>
          <ul className="mt-1.5 space-y-1">
            {AI_PORTAL_NAV_ITEMS.filter((item) => item.group === group).map((item) => {
              const Icon = navIconFor(item.to);
              const active = item.exact
                ? pathname === item.to || pathname === `${item.to}/`
                : pathname === item.to || pathname.startsWith(`${item.to}/`);
              return (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-11 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                      active
                        ? "bg-primary/12 text-primary"
                        : "text-foreground/80 hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </Link>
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
  const isWideStudio = pathname === "/as/ai/agents" || pathname.startsWith("/as/ai/agents/");

  return (
    <AccessProvider value={data}>
      <div
        className={cn(
          "flex bg-background text-foreground",
          isFullBleedChat ? "h-dvh overflow-hidden" : "min-h-screen",
        )}
      >
        <aside className="hidden w-64 shrink-0 border-r border-border bg-card lg:flex lg:flex-col">
          <div className="flex h-16 items-center gap-2.5 border-b border-border px-4">
            <span className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Cpu className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold tracking-tight">Ebrystore AI System</p>
              <p className="truncate text-xs text-muted-foreground">aisystem.ebrystore.my.id</p>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-3 py-4">{renderNavLinks()}</div>

          <div className="border-t border-border p-3 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">Air-Gap Finansial Aktif</p>
            <p className="mt-0.5 leading-relaxed">
              Agen AI bersifat read-only terhadap saldo, rekber, refund, dan penarikan dana.
            </p>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-border bg-card px-4 lg:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                <SheetTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Buka menu navigasi AI"
                    className="min-h-11 min-w-11 lg:hidden"
                  >
                    <Menu className="size-5" aria-hidden="true" />
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="w-72 p-4">
                  <SheetHeader className="text-left">
                    <SheetTitle>Ebrystore AI System</SheetTitle>
                    <SheetDescription>Control plane Web dan Teras Sosial</SheetDescription>
                  </SheetHeader>
                  <div className="mt-4">{renderNavLinks(() => setMobileOpen(false))}</div>
                </SheetContent>
              </Sheet>

              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{currentItem.label}</p>
                <p className="hidden truncate text-xs text-muted-foreground sm:block">
                  {currentItem.description}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={toggleTheme}
                aria-label={isDark ? "Ganti ke mode terang" : "Ganti ke mode gelap"}
                className="min-h-11 min-w-11"
              >
                {isDark ? (
                  <Sun className="size-4" aria-hidden="true" />
                ) : (
                  <Moon className="size-4" aria-hidden="true" />
                )}
              </Button>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="outline" className="min-h-11 gap-2">
                    <span>Portal</span>
                    <ExternalLink className="size-4" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                  <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                    {data.isSuperAdmin ? "Akses Owner / Super Admin" : "Akses Staff AI"}
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="min-h-10 gap-2"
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
                    className="min-h-10 gap-2"
                    disabled={switchingTo === "scale"}
                    onSelect={() => void switchPortal("scale", "/as/scale")}
                  >
                    <PortalSwitchSpinner
                      active={switchingTo === "scale"}
                      fallback={<ExternalLink className="size-4" aria-hidden="true" />}
                    />
                    Scale Produk (scaleproduk)
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="min-h-10 gap-2"
                    disabled={switchingTo === "security"}
                    onSelect={() => void switchPortal("security", "/as/see/securityserv")}
                  >
                    <PortalSwitchSpinner
                      active={switchingTo === "security"}
                      fallback={<ExternalLink className="size-4" aria-hidden="true" />}
                    />
                    Security SOC (syssecurity-system)
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="min-h-10 gap-2"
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
                  <DropdownMenuItem asChild className="min-h-10">
                    <a href={getPublicWebsiteHref("/")}>Kembali ke Storefront Publik</a>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    disabled={signingOut}
                    className="min-h-10 text-destructive focus:text-destructive"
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
                  ? "mx-auto w-full max-w-[1400px] flex-1 px-4 py-5 lg:px-6"
                  : "mx-auto w-full max-w-6xl flex-1 px-4 py-6 lg:px-8",
            )}
          >
            <Outlet />
          </main>
        </div>
      </div>
    </AccessProvider>
  );
}
