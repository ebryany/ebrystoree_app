import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { motion, useReducedMotion } from "motion/react";
import {
  Bell,
  Film,
  Heart,
  Menu,
  MessageSquarePlus,
  MessagesSquare,
  Package,
  PenSquare,
  Plus,
  ReceiptText,
  Settings,
  Store,
  UserRound,
  Wallet,
} from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { getMyStore } from "@/lib/seller.functions";
import { cn } from "@/lib/utils";
import { TerasMark } from "./teras-brand";

/**
 * Navigasi kiri terpadu bergaya Apple macOS / Threads Web untuk seluruh `/dashboard/*`:
 * - `xl+`: label teks + ikon dengan active capsule spring lembut.
 * - `lg`: rail kompak berbasis ikon agar kolom linimasa tetap lega.
 */
export function ThreadsDesktopRail({
  unread = 0,
  unreadChats = 0,
}: {
  unread?: number;
  unreadChats?: number;
}) {
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const fetchStore = useServerFn(getMyStore);
  const { data: storeData } = useQuery({
    queryKey: ["my-store"],
    queryFn: () => fetchStore({}),
    staleTime: 5 * 60_000,
  });
  const storeActive = (storeData?.store as { status?: string } | null)?.status === "active";

  const isHome =
    pathname === "/dashboard" ||
    pathname === "/dashboard/" ||
    pathname.startsWith("/dashboard/thread/");
  const isChat = pathname.startsWith("/dashboard/chat");
  const isOrders = pathname.startsWith("/dashboard/pesanan");
  const isProducts = pathname.startsWith("/dashboard/produk-saya");
  const isNotif = pathname.startsWith("/dashboard/notifikasi");
  const isProfile = pathname.startsWith("/dashboard/profil");
  const isMoreActive =
    pathname.startsWith("/dashboard/disukai") ||
    pathname.startsWith("/dashboard/po") ||
    pathname.startsWith("/dashboard/pengaturan");

  const pillTransition = reduced
    ? { duration: 0 }
    : { type: "spring" as const, stiffness: 460, damping: 36 };

  function handleComposeClick() {
    if (pathname === "/dashboard" || pathname === "/dashboard/") {
      window.dispatchEvent(new CustomEvent("ebry:threads-compose"));
      return;
    }
    void navigate({ to: "/dashboard" }).then(() => {
      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent("ebry:threads-compose"));
      }, 120);
    });
  }

  const navItemClass = (active: boolean) =>
    cn(
      "ios-press group relative flex min-h-11 items-center justify-center gap-3 rounded-2xl px-3 text-[14.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring xl:justify-start xl:px-3.5",
      active
        ? "font-semibold text-foreground"
        : "font-medium text-muted-foreground hover:bg-card/80 hover:text-foreground dark:hover:bg-surface/70",
    );

  const activeHalo = (
    <motion.span
      layoutId="teras-desktop-nav-pill"
      transition={pillTransition}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 rounded-2xl border border-border/80 bg-card shadow-[0_2px_8px_-3px_oklch(0.18_0.03_205/12%)] dark:bg-surface-selected"
    />
  );

  return (
    <aside
      aria-label="Navigasi utama akun"
      className="sticky top-[80px] hidden h-[calc(100dvh-5rem)] w-[66px] shrink-0 flex-col pb-4 lg:flex xl:w-[228px]"
    >
      <nav aria-label="Menu utama" className="flex flex-col gap-1">
        <Link
          to="/dashboard"
          title="Beranda Teras"
          aria-label="Beranda Teras"
          aria-current={isHome ? "page" : undefined}
          className={navItemClass(isHome)}
        >
          {isHome ? activeHalo : null}
          <TerasMark
            className={cn(
              "relative z-10 size-[21px] shrink-0 transition-colors",
              isHome ? "text-primary" : "text-muted-foreground group-hover:text-foreground",
            )}
          />
          <span className="relative z-10 hidden truncate xl:inline">Beranda Teras</span>
        </Link>

        <Link
          to="/dashboard/chat"
          title="Chat Toko"
          aria-label={unreadChats > 0 ? `Chat Toko, ${unreadChats} belum dibaca` : "Chat Toko"}
          aria-current={isChat ? "page" : undefined}
          className={navItemClass(isChat)}
        >
          {isChat ? activeHalo : null}
          <span className="relative z-10 shrink-0">
            <MessagesSquare
              className={cn("size-[21px]", isChat && "text-primary")}
              strokeWidth={isChat ? 2.25 : 1.8}
              aria-hidden="true"
            />
            {unreadChats > 0 ? (
              <span className="absolute -right-2 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[9.5px] font-bold tabular-nums text-destructive-foreground xl:hidden">
                {unreadChats > 9 ? "9+" : unreadChats}
              </span>
            ) : null}
          </span>
          <span className="relative z-10 hidden min-w-0 flex-1 truncate xl:inline">Chat Toko</span>
          {unreadChats > 0 ? (
            <span className="relative z-10 hidden h-5 min-w-5 place-items-center rounded-full bg-destructive px-1.5 text-[11px] font-bold tabular-nums text-destructive-foreground xl:grid">
              {unreadChats > 9 ? "9+" : unreadChats}
            </span>
          ) : null}
        </Link>

        <Link
          to="/dashboard/pesanan"
          search={{ filter: "all" }}
          title="Pesanan Saya"
          aria-label="Pesanan Saya"
          aria-current={isOrders ? "page" : undefined}
          className={navItemClass(isOrders)}
        >
          {isOrders ? activeHalo : null}
          <ReceiptText
            className={cn("relative z-10 size-[21px] shrink-0", isOrders && "text-primary")}
            strokeWidth={isOrders ? 2.25 : 1.8}
            aria-hidden="true"
          />
          <span className="relative z-10 hidden truncate xl:inline">Pesanan</span>
        </Link>

        <Link
          to="/dashboard/produk-saya"
          title="Produk Saya"
          aria-label="Produk Saya"
          aria-current={isProducts ? "page" : undefined}
          className={navItemClass(isProducts)}
        >
          {isProducts ? activeHalo : null}
          <Package
            className={cn("relative z-10 size-[21px] shrink-0", isProducts && "text-primary")}
            strokeWidth={isProducts ? 2.25 : 1.8}
            aria-hidden="true"
          />
          <span className="relative z-10 hidden truncate xl:inline">Produk saya</span>
        </Link>

        <Link
          to="/dashboard/notifikasi"
          title="Notifikasi"
          aria-label={unread > 0 ? `Notifikasi, ${unread} belum dibaca` : "Notifikasi"}
          aria-current={isNotif ? "page" : undefined}
          className={navItemClass(isNotif)}
        >
          {isNotif ? activeHalo : null}
          <span className="relative z-10 shrink-0">
            <Bell
              className={cn("size-[21px]", isNotif && "text-primary")}
              strokeWidth={isNotif ? 2.25 : 1.8}
              aria-hidden="true"
            />
            {unread > 0 ? (
              <span className="absolute -right-2 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[9.5px] font-bold tabular-nums text-destructive-foreground xl:hidden">
                {unread > 9 ? "9+" : unread}
              </span>
            ) : null}
          </span>
          <span className="relative z-10 hidden min-w-0 flex-1 truncate xl:inline">Notifikasi</span>
          {unread > 0 ? (
            <span className="relative z-10 hidden h-5 min-w-5 place-items-center rounded-full bg-destructive px-1.5 text-[11px] font-bold tabular-nums text-destructive-foreground xl:grid">
              {unread > 9 ? "9+" : unread}
            </span>
          ) : null}
        </Link>

        <Link
          to="/dashboard/profil"
          title="Profil Teras Saya"
          aria-label="Profil Teras Saya"
          aria-current={isProfile ? "page" : undefined}
          className={navItemClass(isProfile)}
        >
          {isProfile ? activeHalo : null}
          <UserRound
            className={cn("relative z-10 size-[21px] shrink-0", isProfile && "text-primary")}
            strokeWidth={isProfile ? 2.25 : 1.8}
            aria-hidden="true"
          />
          <span className="relative z-10 hidden truncate xl:inline">Profil</span>
        </Link>
      </nav>

      {/* Tombol utama gaya sosial iOS/X: kapsul taktil tunggal tanpa FAB ganda */}
      <div className="mt-5">
        <button
          type="button"
          onClick={handleComposeClick}
          title="Buat Kiriman atau Klip Baru"
          aria-label="Buat Kiriman atau Klip Baru"
          className="ios-press inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-primary px-3 text-sm font-semibold text-primary-foreground shadow-[0_6px_18px_-8px_oklch(0.32_0.06_205/50%)] hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 xl:px-4"
        >
          <PenSquare className="size-4 shrink-0" aria-hidden="true" />
          <span className="hidden xl:inline">Tulis kiriman</span>
        </button>
      </div>

      {/* Menu toko & lainnya di bagian bawah */}
      <div className="mt-auto flex flex-col gap-1 border-t border-border/75 pt-3">
        <Link
          to="/seller"
          title={storeActive ? "Dashboard Toko" : "Buka Toko"}
          aria-label={storeActive ? "Dashboard Toko" : "Buka Toko"}
          className="ios-press flex min-h-11 items-center justify-center gap-3 rounded-2xl px-3 text-sm font-medium text-foreground transition-colors hover:bg-card/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-surface/70 xl:justify-start xl:px-3.5"
        >
          <Store className="size-5 shrink-0 text-primary" strokeWidth={1.9} aria-hidden="true" />
          <span className="hidden truncate xl:inline">
            {storeActive ? "Dashboard toko" : "Buka toko"}
          </span>
        </Link>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              title="Menu lainnya"
              aria-label="Menu akun lainnya"
              className={navItemClass(isMoreActive)}
            >
              {isMoreActive ? activeHalo : null}
              <Menu
                className="relative z-10 size-5 shrink-0"
                strokeWidth={1.9}
                aria-hidden="true"
              />
              <span className="relative z-10 hidden truncate xl:inline">Lainnya</span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="right"
            align="end"
            className="w-56 rounded-2xl border border-border/80 p-1.5 shadow-[var(--elev-2)]"
          >
            <DropdownMenuLabel className="px-2.5 text-xs font-semibold text-muted-foreground">
              Menu lainnya
            </DropdownMenuLabel>
            <DropdownMenuItem asChild className="min-h-10 gap-2.5 rounded-xl">
              <Link to="/dashboard/disukai">
                <Heart className="size-4" /> Disukai &amp; diikuti
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="min-h-10 gap-2.5 rounded-xl">
              <Link to="/dashboard/po">
                <MessageSquarePlus className="size-4" /> PO Custom
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="min-h-10 gap-2.5 rounded-xl">
              <Link to="/dashboard/pengaturan">
                <Settings className="size-4" /> Pengaturan akun
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild className="min-h-10 gap-2.5 rounded-xl">
              <Link to="/seller">
                <Store className="size-4 text-primary" />
                <span>{storeActive ? "Dashboard seller" : "Buka toko gratis"}</span>
              </Link>
            </DropdownMenuItem>
            {storeActive ? (
              <DropdownMenuItem asChild className="min-h-10 gap-2.5 rounded-xl">
                <Link to="/seller/keuangan">
                  <Wallet className="size-4" /> Keuangan toko
                </Link>
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </aside>
  );
}

/**
 * Floating Apple iOS 26 Liquid Glass Tab Dock untuk mobile (`< md`), konsisten di seluruh `/dashboard/*`.
 */
export function ThreadsMobileDock({
  pendingOrdersCount = 0,
  unreadChats = 0,
}: {
  pendingOrdersCount?: number;
  unreadChats?: number;
}) {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isHome =
    pathname === "/dashboard" ||
    pathname === "/dashboard/" ||
    pathname.startsWith("/dashboard/thread/");
  const isChat = pathname.startsWith("/dashboard/chat");
  const isOrders =
    pathname.startsWith("/dashboard/pesanan") || pathname.startsWith("/dashboard/produk-saya");
  const isProfile = pathname.startsWith("/dashboard/profil");

  function handleComposeClick() {
    if (pathname === "/dashboard" || pathname === "/dashboard/") {
      window.dispatchEvent(new CustomEvent("ebry:threads-compose"));
      return;
    }
    void navigate({ to: "/dashboard" }).then(() => {
      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent("ebry:threads-compose"));
      }, 120);
    });
  }

  const slotClass = (active: boolean) =>
    cn(
      "ios-press relative flex min-h-12 flex-col items-center justify-center gap-0.5 text-[10.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
      active ? "font-semibold text-foreground" : "text-muted-foreground hover:text-foreground",
    );

  return (
    <nav
      aria-label="Navigasi Teras mobile"
      className="teras-mobile-dock ios-glass-bar fixed inset-x-0 bottom-0 z-40 border-t border-border/75 pb-[max(0.25rem,env(safe-area-inset-bottom,0px))] pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)] md:hidden"
    >
      <div className="mx-auto grid h-14 max-w-lg grid-cols-5 items-center">
        <Link
          to="/dashboard"
          aria-label="Beranda Teras"
          aria-current={isHome ? "page" : undefined}
          className={slotClass(isHome)}
        >
          {isHome ? (
            <span className="absolute top-0 h-0.5 w-6 rounded-full bg-primary" aria-hidden="true" />
          ) : null}
          <TerasMark className={cn("size-5", isHome && "text-primary")} />
          <span>Teras</span>
        </Link>

        <Link
          to="/dashboard/chat"
          aria-label={unreadChats > 0 ? `Chat, ${unreadChats} belum dibaca` : "Chat"}
          aria-current={isChat ? "page" : undefined}
          className={slotClass(isChat)}
        >
          {isChat ? (
            <span className="absolute top-0 h-0.5 w-6 rounded-full bg-primary" aria-hidden="true" />
          ) : null}
          <span className="relative">
            <MessagesSquare
              className={cn("size-5", isChat && "text-primary")}
              strokeWidth={isChat ? 2.2 : 1.8}
              aria-hidden="true"
            />
            {unreadChats > 0 ? (
              <span className="absolute -right-2 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[9.5px] font-bold tabular-nums text-destructive-foreground ring-2 ring-card">
                {unreadChats > 9 ? "9+" : unreadChats}
              </span>
            ) : null}
          </span>
          <span>Chat</span>
        </Link>

        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={handleComposeClick}
            aria-label="Buat kiriman atau Klip baru"
            className="ios-press grid size-11 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-[0_6px_16px_-6px_oklch(0.32_0.06_205/45%)] transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="size-5" strokeWidth={2.35} aria-hidden="true" />
          </button>
        </div>

        <Link
          to="/dashboard/pesanan"
          search={{ filter: "all" }}
          aria-label={pendingOrdersCount > 0 ? `Pesanan, ${pendingOrdersCount} aktif` : "Pesanan"}
          aria-current={isOrders ? "page" : undefined}
          className={slotClass(isOrders)}
        >
          {isOrders ? (
            <span className="absolute top-0 h-0.5 w-6 rounded-full bg-primary" aria-hidden="true" />
          ) : null}
          <span className="relative">
            <ReceiptText
              className={cn("size-5", isOrders && "text-primary")}
              strokeWidth={isOrders ? 2.2 : 1.8}
              aria-hidden="true"
            />
            {pendingOrdersCount > 0 ? (
              <span className="absolute -right-2 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[9.5px] font-bold tabular-nums text-primary-foreground ring-2 ring-card">
                {pendingOrdersCount > 9 ? "9+" : pendingOrdersCount}
              </span>
            ) : null}
          </span>
          <span>Pesanan</span>
        </Link>

        <Link
          to="/dashboard/profil"
          aria-label="Profil Saya"
          aria-current={isProfile ? "page" : undefined}
          className={slotClass(isProfile)}
        >
          {isProfile ? (
            <span className="absolute top-0 h-0.5 w-6 rounded-full bg-primary" aria-hidden="true" />
          ) : null}
          <UserRound
            className={cn("size-5", isProfile && "text-primary")}
            strokeWidth={isProfile ? 2.2 : 1.8}
            aria-hidden="true"
          />
          <span>Profil</span>
        </Link>
      </div>
    </nav>
  );
}

export { Film as ThreadsReelsIcon };
