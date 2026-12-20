import "@/styles/admin-saas.css";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, Outlet, createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  LogOut,
  Menu,
  MessagesSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Sun,
  User,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { AccessProvider, AdminLoading } from "@/components/admin/admin-ui";
import { AnnouncementPopup } from "@/components/ebry/announcement-popup";
import { AdminCommandPalette } from "@/components/admin/admin-command-palette";
import { NotificationBell } from "@/components/ebry/notification-bell";
import { SecurityErrorView } from "@/components/security-error-page";
import { SECURITY_DETERRENT_404_DESCRIPTION } from "@/lib/error-page";
import { usePortalSwitch } from "@/components/security/portal-switcher";
import {
  adminNav,
  canAccessAdminNavItem,
  findActiveAdminNav,
  ROLE_LABELS,
  type AdminBadgeKey,
} from "@/lib/admin-nav";
import { sumAdminBadges } from "@/lib/admin-badges";
import { adminPortalSignOut } from "@/lib/admin-auth.functions";
import { getMyAccess, type AdminBadges } from "@/lib/admin.functions";
import { getPublicWebsiteHref, type InternalPortalKind } from "@/lib/portal-domains";
import { useAdminBadges } from "@/hooks/use-admin-badges";
import { reportUnauthorizedRouteAccess } from "@/lib/security.functions";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin")({
  component: AdminLayout,
});

const SIDEBAR_STORAGE_KEY = "ebrystore.admin.sidebar.collapsed";
const THEME_STORAGE_KEY = "ebrystore.theme";

function applyThemeChoice(nextDark: boolean, persist: boolean) {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", nextDark);
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) meta.content = nextDark ? "dark" : "light";
  if (persist) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextDark ? "dark" : "light");
    } catch {
      // Abaikan error akses storage
    }
  }
}

function NavList({
  permissions,
  isSuperAdmin,
  badges,
  collapsed = false,
  onNavigate,
  onSelectBadge,
  onSwitchPortal,
}: {
  permissions: string[];
  isSuperAdmin: boolean;
  badges?: AdminBadges;
  collapsed?: boolean;
  onNavigate?: () => void;
  onSelectBadge?: (badgeKey: AdminBadgeKey) => void;
  onSwitchPortal?: (portal: InternalPortalKind, path?: string) => void;
}) {
  const [search, setSearch] = useState("");
  const navigationId = useId();
  const pathname = useRouterState({ select: (state) => state.location.pathname }).replace(
    /\/$/,
    "",
  );
  const groups = useMemo(
    () =>
      adminNav
        .map((group) => ({
          label: group.label,
          items: group.items.filter((item) =>
            canAccessAdminNavItem(item, { isSuperAdmin, permissions }),
          ),
        }))
        .filter((group) => group.items.length > 0),
    [permissions, isSuperAdmin],
  );

  const activeItem = useMemo(() => {
    return groups
      .flatMap((group) => group.items)
      .filter((item) => {
        if (!item.to) return false;
        return (
          pathname === item.to ||
          (!item.exact && item.to !== "/admin" && pathname.startsWith(`${item.to}/`))
        );
      })
      .sort((a, b) => (b.to?.length ?? 0) - (a.to?.length ?? 0))[0];
  }, [groups, pathname]);

  const terms = collapsed
    ? []
    : search.trim().toLocaleLowerCase("id").split(/\s+/).filter(Boolean);
  const filteredGroups = groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        terms.every((term) =>
          `${group.label} ${item.label} ${(item.keywords ?? []).join(" ")}`
            .toLocaleLowerCase("id")
            .includes(term),
        ),
      ),
    }))
    .filter((group) => group.items.length > 0);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {!collapsed ? (
        <div className="shrink-0 border-b border-border/80 px-3 py-3">
          <label className="sr-only" htmlFor={`${navigationId}-search`}>
            Cari menu admin
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id={`${navigationId}-search`}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Saring menu..."
              aria-label="Cari menu admin"
              aria-controls={navigationId}
              autoComplete="off"
              className="h-9 rounded-xl border-border bg-surface pl-8.5 text-xs shadow-none focus-visible:bg-card focus-visible:ring-2"
            />
          </div>
        </div>
      ) : null}

      <nav
        id={navigationId}
        aria-label="Navigasi admin"
        className={cn(
          "min-h-0 flex-1 overflow-y-auto overscroll-contain py-3.5",
          collapsed ? "space-y-2 px-2" : "space-y-5 px-2.5",
        )}
      >
        {filteredGroups.length === 0 ? (
          <p role="status" className="break-words px-3 text-xs text-muted-foreground">
            {terms.length
              ? "Tidak ada menu yang cocok. Coba kata kunci lain."
              : "Tidak ada menu admin yang tersedia untuk akun Anda."}
          </p>
        ) : (
          filteredGroups.map((group, groupIdx) => (
            <div key={group.label}>
              {collapsed ? (
                groupIdx > 0 ? (
                  <div className="mx-2 my-2 border-t border-border/75" />
                ) : null
              ) : (
                <p className="break-words px-2.5 text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted-foreground/80">
                  {group.label}
                </p>
              )}
              <ul className={cn(collapsed ? "space-y-1" : "mt-1.5 space-y-0.5")}>
                {group.items.map((item) => {
                  const isActive = item.to === activeItem?.to;
                  const badgeCount = item.badgeKey && badges ? badges[item.badgeKey] : 0;
                  const linkNode =
                    item.targetPortal && onSwitchPortal ? (
                      <button
                        type="button"
                        aria-label={collapsed ? item.label : undefined}
                        onClick={() => {
                          onNavigate?.();
                          onSwitchPortal(item.targetPortal!, item.to);
                        }}
                        className={cn(
                          "relative flex min-h-10 w-full items-center rounded-xl text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                          collapsed ? "justify-center px-0" : "gap-2.5 px-3 py-2",
                          "font-medium text-foreground/85 hover:bg-surface hover:text-foreground",
                        )}
                      >
                        <item.icon
                          className="size-4 shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                        {!collapsed ? (
                          <>
                            <span className="min-w-0 flex-1 truncate">{item.label}</span>
                            <ExternalLink className="size-3 shrink-0 opacity-55" aria-hidden="true" />
                          </>
                        ) : null}
                      </button>
                    ) : (
                      <Link
                        to={item.to}
                        activeOptions={{ exact: true }}
                        activeProps={{}}
                        aria-current={isActive ? "page" : undefined}
                        aria-label={
                          collapsed
                            ? badgeCount > 0
                              ? `${item.label}, ${badgeCount} perlu tindakan`
                              : item.label
                            : undefined
                        }
                        onClick={() => {
                          if (item.badgeKey) onSelectBadge?.(item.badgeKey);
                          onNavigate?.();
                        }}
                        className={cn(
                          "relative flex min-h-10 items-center rounded-xl text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                          collapsed ? "justify-center px-0" : "gap-2.5 px-3 py-2",
                          isActive
                            ? "admin-saas-nav-active"
                            : "font-medium text-foreground/85 hover:bg-surface hover:text-foreground",
                        )}
                      >
                        <item.icon
                          className={cn(
                            "size-4 shrink-0",
                            isActive ? "text-primary" : "text-muted-foreground",
                          )}
                          aria-hidden="true"
                        />
                        {!collapsed ? (
                          <span className="min-w-0 flex-1 truncate">{item.label}</span>
                        ) : null}
                        {badgeCount > 0 ? (
                          collapsed ? (
                            <span
                              aria-hidden="true"
                              className="absolute right-2 top-2 size-2 rounded-full bg-destructive ring-2 ring-card"
                            />
                          ) : (
                            <>
                              <span className="ml-auto inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-destructive px-1.5 text-[10px] font-bold leading-4 tabular-nums text-destructive-foreground">
                                {badgeCount > 99 ? "99+" : badgeCount}
                              </span>
                              <span className="sr-only">, {badgeCount} perlu tindakan</span>
                            </>
                          )
                        ) : null}
                      </Link>
                    );

                  return (
                    <li key={item.to}>
                      {collapsed ? (
                        <Tooltip>
                          <TooltipTrigger asChild>{linkNode}</TooltipTrigger>
                          <TooltipContent side="right" className="flex items-center gap-2 text-xs">
                            <span>{item.label}</span>
                            {badgeCount > 0 ? (
                              <span className="rounded-full bg-destructive px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums text-destructive-foreground">
                                {badgeCount > 99 ? "99+" : badgeCount}
                              </span>
                            ) : null}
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
          ))
        )}
      </nav>
    </div>
  );
}

function AdminLayout() {
  const fetchAccess = useServerFn(getMyAccess);
  const signOutPortal = useServerFn(adminPortalSignOut);
  const reportDenied = useServerFn(reportUnauthorizedRouteAccess);
  const { switchPortal, switchingTo } = usePortalSwitch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [open, setOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const reportedRef = useRef<string | null>(null);

  const { data, isPending, error, refetch } = useQuery({
    queryKey: ["my-access"],
    queryFn: () => fetchAccess({}),
  });

  const canEnter =
    !!data &&
    Boolean(data.adminPortalVerified) &&
    (data.isSuperAdmin || data.permissions.includes("admin.dashboard.view"));
  const { badges, markBadgeSeen } = useAdminBadges(canEnter, pathname);
  const totalBadgeCount = sumAdminBadges(badges);

  useEffect(() => {
    try {
      const savedSidebar = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
      if (savedSidebar === "1") setCollapsed(true);
      const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
      const isDark =
        savedTheme === "dark" ||
        (savedTheme !== "light" && document.documentElement.classList.contains("dark"));
      setDarkMode(isDark);
      applyThemeChoice(isDark, false);
    } catch {
      // Abaikan error storage
    }

    function onStorage(e: StorageEvent) {
      if (e.key === THEME_STORAGE_KEY) {
        const nextDark = e.newValue === "dark";
        setDarkMode(nextDark);
        applyThemeChoice(nextDark, false);
      }
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const toggleSidebar = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Abaikan error storage
      }
      return next;
    });
  }, []);

  const toggleTheme = useCallback(() => {
    setDarkMode((prev) => {
      const next = !prev;
      applyThemeChoice(next, true);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!canEnter) return;
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCmdOpen((prev) => !prev);
        return;
      }
      if (event.key === "[" && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const target = event.target as HTMLElement | null;
        const tag = target?.tagName?.toLowerCase();
        if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
          return;
        }
        event.preventDefault();
        toggleSidebar();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canEnter, toggleSidebar]);

  useEffect(() => {
    if (isPending || error || !data || canEnter) return;
    if (reportedRef.current === pathname) return;
    reportedRef.current = pathname;
    void reportDenied({ data: { area: "admin", route: pathname } }).catch(() => {});
  }, [isPending, error, data, canEnter, pathname, reportDenied]);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await queryClient.cancelQueries();
      queryClient.clear();
      await signOutPortal({}).catch(() => {});
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) throw signOutError;
      await navigate({ to: "/as/feb/auth/admin", replace: true });
    } catch {
      toast.error("Gagal keluar dari akun. Silakan coba lagi.");
    } finally {
      setSigningOut(false);
    }
  }

  if (isPending) {
    return (
      <div className="admin-saas-shell min-h-dvh">
        <div className="mx-auto w-full max-w-[1440px] px-4 py-10">
          <AdminLoading label="Memeriksa izin akses..." />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <SecurityErrorView
        status={500}
        title="Gagal memeriksa akses."
        description="Izin akses belum dapat dimuat saat ini. Muat ulang halaman atau kembali ke akun Anda."
        onRetry={() => void refetch()}
        backTo="/dashboard"
        backLabel="Kembali ke akun saya"
      />
    );
  }

  if (!canEnter) {
    return (
      <SecurityErrorView
        status={404}
        description={SECURITY_DETERRENT_404_DESCRIPTION}
        backTo="/"
        backLabel="Kembali ke beranda"
      />
    );
  }

  const roleLabel = data.roles.map((r) => ROLE_LABELS[r] ?? r).join(", ") || "Tanpa peran";
  const canViewOrders = data.isSuperAdmin || data.permissions.includes("orders.view");
  const activeNav = findActiveAdminNav(pathname);

  return (
    <AccessProvider value={data}>
      <TooltipProvider delayDuration={180}>
        <div className="admin-saas-shell min-h-dvh bg-background text-foreground">
          <a
            href="#admin-main"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-[60] focus:flex focus:min-h-11 focus:items-center focus:rounded-xl focus:bg-[#C6F432] focus:px-4 focus:text-sm focus:font-bold focus:text-[#08090A] focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
          >
            Lewati ke konten utama
          </a>

          <header className="admin-saas-topbar sticky top-0 z-30 h-15 border-b border-border">
            <div className="flex h-full items-center justify-between gap-2 px-3 lg:px-5">
              <div className="flex min-w-0 items-center gap-2 lg:gap-4">
                <Sheet open={open} onOpenChange={setOpen}>
                  <SheetTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="relative min-h-11 min-w-11 shrink-0 rounded-xl lg:hidden"
                      aria-label={
                        totalBadgeCount > 0
                          ? `Buka menu admin, ${totalBadgeCount} antrean menunggu tindakan`
                          : "Buka menu admin"
                      }
                    >
                      <Menu className="size-5" aria-hidden="true" />
                      {totalBadgeCount > 0 ? (
                        <span className="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-4 tabular-nums text-destructive-foreground">
                          {totalBadgeCount > 99 ? "99+" : totalBadgeCount}
                        </span>
                      ) : null}
                    </Button>
                  </SheetTrigger>
                  <SheetContent
                    side="left"
                    className="admin-saas-shell flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-0 p-0 [&>button]:right-2 [&>button]:top-3 [&>button]:flex [&>button]:min-h-11 [&>button]:min-w-11 [&>button]:items-center [&>button]:justify-center"
                  >
                    <SheetHeader className="shrink-0 border-b border-border px-4 py-4 pr-16 text-left">
                      <SheetTitle className="flex items-center gap-2.5 break-words font-display text-base">
                        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-[#C6F432] text-xs font-black text-[#08090A]">
                          E
                        </span>
                        <span>Ebrystore Admin OS</span>
                      </SheetTitle>
                      <SheetDescription className="break-words text-xs">
                        Pusat kendali operasional marketplace &amp; ekosistem.
                      </SheetDescription>
                    </SheetHeader>
                    <div className="min-h-0 flex-1 overflow-hidden">
                      <NavList
                        permissions={data.permissions}
                        isSuperAdmin={data.isSuperAdmin}
                        badges={badges}
                        onNavigate={() => setOpen(false)}
                        onSelectBadge={markBadgeSeen}
                        onSwitchPortal={(portal, path) => void switchPortal(portal, path)}
                      />
                    </div>
                  </SheetContent>
                </Sheet>

                <div
                  className={cn(
                    "flex items-center gap-2 transition-[width] duration-150",
                    collapsed ? "lg:w-12 lg:justify-center" : "lg:w-[228px]",
                  )}
                >
                  <Link
                    to="/admin"
                    activeOptions={{ exact: true }}
                    className="flex min-h-10 min-w-0 items-center gap-2.5 rounded-xl px-1 font-display text-sm font-bold tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-[#C6F432] font-display text-xs font-black text-[#08090A]">
                      E
                    </span>
                    <span className={cn("flex min-w-0 items-center gap-1.5", collapsed && "lg:hidden")}>
                      <span className="truncate text-[14.5px] font-bold text-foreground">
                        Ebrystore
                      </span>
                      <span className="shrink-0 rounded-md bg-surface-selected px-1.5 py-0.5 font-mono text-[10px] font-bold text-accent dark:text-primary">
                        OS
                      </span>
                    </span>
                  </Link>
                </div>

                <div className="hidden min-w-0 items-center gap-1.5 rounded-xl border border-border/80 bg-surface/80 px-3 py-1.5 text-xs text-muted-foreground lg:flex">
                  {activeNav ? (
                    <>
                      <span className="truncate">{activeNav.group}</span>
                      <ChevronRight
                        className="size-3.5 shrink-0 text-muted-foreground/60"
                        aria-hidden="true"
                      />
                      <span className="truncate font-semibold text-foreground">
                        {activeNav.item.label}
                      </span>
                    </>
                  ) : (
                    <span className="font-semibold text-foreground">Dashboard Operasional</span>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCmdOpen(true)}
                  aria-label="Buka pencarian cepat admin (Ctrl+K)"
                  className="min-h-10 gap-2 rounded-xl border-border bg-surface/80 px-3 text-xs text-muted-foreground shadow-none hover:bg-card hover:text-foreground sm:min-w-48 sm:justify-between md:min-w-60"
                >
                  <span className="inline-flex items-center gap-2 truncate">
                    <Search className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="hidden truncate sm:inline">Cari menu, order, seller...</span>
                  </span>
                  <kbd className="hidden rounded-md border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground sm:inline-block">
                    Ctrl K
                  </kbd>
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={toggleTheme}
                  aria-label={darkMode ? "Beralih ke mode terang" : "Beralih ke mode gelap"}
                  title={darkMode ? "Mode terang" : "Mode gelap"}
                  className="min-h-10 min-w-10 rounded-xl text-muted-foreground hover:bg-surface hover:text-foreground"
                >
                  {darkMode ? (
                    <Sun className="size-4" aria-hidden="true" />
                  ) : (
                    <Moon className="size-4" aria-hidden="true" />
                  )}
                </Button>

                <NotificationBell />

                {canViewOrders ? (
                  <Button
                    asChild
                    variant="ghost"
                    size="sm"
                    className="hidden min-h-10 gap-1.5 rounded-xl hover:bg-surface sm:inline-flex"
                  >
                    <Link to="/admin/chat" onClick={() => markBadgeSeen("chats")}>
                      <MessagesSquare className="size-4" aria-hidden="true" />
                      <span className="hidden xl:inline">Chat Produk</span>
                      {badges.chats > 0 ? (
                        <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-[10px] font-bold leading-4 tabular-nums text-destructive-foreground">
                          {badges.chats > 99 ? "99+" : badges.chats}
                        </span>
                      ) : null}
                    </Link>
                  </Button>
                ) : null}

                <Button
                  asChild
                  variant="ghost"
                  size="sm"
                  className="hidden min-h-10 gap-1.5 rounded-xl hover:bg-surface md:inline-flex"
                >
                  <a href={getPublicWebsiteHref("/")}>
                    <ExternalLink className="size-4" aria-hidden="true" />
                    <span className="hidden xl:inline">Lihat website</span>
                  </a>
                </Button>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className="min-h-10 min-w-10 gap-2 rounded-xl border-border bg-card shadow-none hover:bg-surface"
                      aria-label={`Menu akun admin, peran ${roleLabel}`}
                    >
                      <span className="grid size-6 shrink-0 place-items-center rounded-lg bg-surface-selected text-accent dark:text-primary">
                        <User className="size-3.5" aria-hidden="true" />
                      </span>
                      <span className="hidden max-w-36 truncate text-xs font-semibold sm:inline">
                        {roleLabel}
                      </span>
                      <ChevronDown
                        className="hidden size-3.5 shrink-0 text-muted-foreground sm:block"
                        aria-hidden="true"
                      />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    className="w-64 max-w-[calc(100vw-2rem)] rounded-2xl"
                  >
                    <DropdownMenuLabel className="break-words text-xs font-normal text-muted-foreground">
                      <span className="block font-semibold text-foreground">
                        Peran: {roleLabel}
                      </span>
                      {data.isSuperAdmin
                        ? "Akses penuh sebagai Super Admin"
                        : `${data.permissions.length} izin aktif`}
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="min-h-10 rounded-xl" onSelect={toggleTheme}>
                      {darkMode ? (
                        <Sun className="size-4" aria-hidden="true" />
                      ) : (
                        <Moon className="size-4" aria-hidden="true" />
                      )}
                      {darkMode ? "Mode terang" : "Mode gelap"}
                    </DropdownMenuItem>
                    {data.isSuperAdmin ||
                    data.permissions.includes("staff.portal.view") ||
                    data.permissions.includes("staff.directory.manage") ||
                    data.permissions.includes("admin.dashboard.view") ? (
                      <DropdownMenuItem
                        className="min-h-10 rounded-xl"
                        disabled={switchingTo === "staff"}
                        onSelect={() => void switchPortal("staff", "/staff")}
                      >
                        <ExternalLink className="size-4" aria-hidden="true" />
                        EbryOS Staff ERP (staff.ebrystore.com)
                      </DropdownMenuItem>
                    ) : null}
                    {data.isSuperAdmin ||
                    data.permissions.includes("promo.view") ||
                    data.permissions.includes("promo.create") ||
                    data.permissions.includes("promo.approve") ||
                    data.permissions.includes("promo.accounts.manage") ? (
                      <DropdownMenuItem
                        className="min-h-10 rounded-xl"
                        disabled={switchingTo === "studio"}
                        onSelect={() => void switchPortal("studio", "/see/studio")}
                      >
                        <ExternalLink className="size-4" aria-hidden="true" />
                        Studio Promosi (studio-sys)
                      </DropdownMenuItem>
                    ) : null}
                    {data.isSuperAdmin ||
                    data.permissions.includes("scale.view") ||
                    data.permissions.includes("scale.manage") ||
                    data.permissions.includes("reports.view") ||
                    data.permissions.includes("settings.manage") ? (
                      <DropdownMenuItem
                        className="min-h-10 rounded-xl"
                        disabled={switchingTo === "scale"}
                        onSelect={() => void switchPortal("scale", "/as/scale")}
                      >
                        <ExternalLink className="size-4" aria-hidden="true" />
                        Scale Produk (scaleproduk)
                      </DropdownMenuItem>
                    ) : null}
                    {data.isSuperAdmin ||
                    data.permissions.includes("ai.dashboard.view") ||
                    data.permissions.includes("ai.agents.manage") ||
                    data.permissions.includes("ai.budget.manage") ? (
                      <DropdownMenuItem
                        className="min-h-10 rounded-xl"
                        disabled={switchingTo === "ai"}
                        onSelect={() => void switchPortal("ai", "/as/ai")}
                      >
                        <ExternalLink className="size-4" aria-hidden="true" />
                        AI System (aisystem)
                      </DropdownMenuItem>
                    ) : null}
                    {data.isSuperAdmin ||
                    data.permissions.includes("security.events.read") ||
                    data.permissions.includes("security.events.view") ||
                    data.permissions.includes("audit_logs.view") ? (
                      <DropdownMenuItem
                        className="min-h-10 rounded-xl"
                        disabled={switchingTo === "security"}
                        onSelect={() => void switchPortal("security", "/as/see/securityserv")}
                      >
                        <ExternalLink className="size-4" aria-hidden="true" />
                        Security SOC (syssecurity-system)
                      </DropdownMenuItem>
                    ) : null}
                    {data.isSuperAdmin ? (
                      <>
                        <DropdownMenuItem
                          className="min-h-10 rounded-xl"
                          disabled={switchingTo === "finance"}
                          onSelect={() => void switchPortal("finance", "/as/finance-os")}
                        >
                          <ExternalLink className="size-4" aria-hidden="true" />
                          Owner Finance OS (as-finance-system)
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="min-h-10 rounded-xl"
                          disabled={switchingTo === "trences"}
                          onSelect={() => void switchPortal("trences", "/as/trences")}
                        >
                          <ExternalLink className="size-4" aria-hidden="true" />
                          Trenches Sniper (trences-system)
                        </DropdownMenuItem>
                      </>
                    ) : null}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild className="min-h-10 rounded-xl">
                      <a href={getPublicWebsiteHref("/dashboard")}>Akun saya</a>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild className="min-h-10 rounded-xl">
                      <a href={getPublicWebsiteHref("/")}>Kembali ke website</a>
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

          <aside
            aria-label="Menu admin desktop"
            className={cn(
              "fixed bottom-0 left-0 top-15 hidden border-r border-border bg-card transition-[width] duration-150 lg:flex lg:flex-col",
              collapsed ? "w-[68px]" : "w-[252px]",
            )}
          >
            <div className="min-h-0 flex-1 overflow-hidden">
              <NavList
                permissions={data.permissions}
                isSuperAdmin={data.isSuperAdmin}
                badges={badges}
                collapsed={collapsed}
                onSelectBadge={markBadgeSeen}
                onSwitchPortal={(portal, path) => void switchPortal(portal, path)}
              />
            </div>
            <div className="shrink-0 border-t border-border/80 bg-surface/50 p-2.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={toggleSidebar}
                aria-label={collapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
                title={collapsed ? "Perluas sidebar ([)" : "Ciutkan sidebar ([)"}
                className={cn(
                  "min-h-10 w-full rounded-xl text-xs text-muted-foreground hover:bg-card hover:text-foreground",
                  collapsed ? "justify-center px-0" : "justify-between px-2.5",
                )}
              >
                <span className={cn("inline-flex items-center gap-2 font-medium", collapsed && "sr-only")}>
                  <PanelLeftClose className="size-4" aria-hidden="true" />
                  Ciutkan sidebar
                </span>
                {collapsed ? (
                  <PanelLeftOpen className="size-4" aria-hidden="true" />
                ) : (
                  <kbd className="rounded-md border border-border bg-card px-1.5 py-0.5 font-mono text-[10px]">
                    [
                  </kbd>
                )}
              </Button>
            </div>
          </aside>

          <div
            className={cn(
              "min-w-0 transition-[padding-left] duration-150",
              collapsed ? "lg:pl-[68px]" : "lg:pl-[252px]",
            )}
          >
            <main
              id="admin-main"
              tabIndex={-1}
              className="mx-auto min-w-0 w-full max-w-[1440px] break-words px-4 py-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-6 lg:px-8 lg:py-7"
            >
              <Outlet />
            </main>
          </div>

          <AnnouncementPopup />

          <AdminCommandPalette
            open={cmdOpen}
            onOpenChange={setCmdOpen}
            permissions={data.permissions}
            isSuperAdmin={data.isSuperAdmin}
            badges={badges}
            darkMode={darkMode}
            onToggleTheme={toggleTheme}
            onToggleSidebar={toggleSidebar}
            onSelectBadge={markBadgeSeen}
          />
        </div>
      </TooltipProvider>
    </AccessProvider>
  );
}
