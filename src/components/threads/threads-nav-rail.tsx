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
  Search,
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
  unreadOrders,
  unreadSocial = 0,
  unreadChats = 0,
}: {
  unread?: number;
  unreadOrders?: number;
  unreadSocial?: number;
  unreadChats?: number;
}) {
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const searchStr = useRouterState({ select: (s) => s.location.searchStr });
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
  const isSocialNotif = isNotif && new URLSearchParams(searchStr).get("tab") === "sosial";
  const isOrderNotif = isNotif && !isSocialNotif;
  const isProfile = pathname.startsWith("/dashboard/profil");
  const isMoreActive =
    pathname.startsWith("/dashboard/disukai") ||
    pathname.startsWith("/dashboard/po") ||
    pathname.startsWith("/dashboard/pengaturan");

  const orderNotifCount = unreadOrders ?? unread;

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
      "ios-press group relative flex min-h-11 items-center justify-center gap-3 rounded-xl px-3 text-[14.5px] tracking-[-0.01em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring xl:justify-start xl:px-3.5",
      active
        ? "font-semibold text-foreground"
        : "font-medium text-muted-foreground hover:bg-foreground/[0.045] hover:text-foreground dark:hover:bg-white/[0.06]",
    );

  const activeHalo = (
    <motion.span
      layoutId="teras-desktop-nav-pill"
      transition={pillTransition}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 rounded-xl bg-foreground/[0.06] dark:bg-white/[0.08]"
    />
  );

  return (
    <aside
      aria-label="Navigasi utama akun"
      className="sticky top-[80px] hidden h-[calc(100dvh-5.5rem)] w-[66px] shrink-0 flex-col pb-4 lg:flex xl:w-[224px]"
    >
      <nav aria-label="Menu utama" className="flex flex-col gap-0.5">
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
              isHome ? "text-foreground" : "text-muted-foreground group-hover:text-foreground",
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
              className={cn("size-[21px]", isChat && "text-foreground")}
              strokeWidth={isChat ? 2.2 : 1.75}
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
            className={cn("relative z-10 size-[21px] shrink-0", isOrders && "text-foreground")}
            strokeWidth={isOrders ? 2.2 : 1.75}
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
            className={cn("relative z-10 size-[21px] shrink-0", isProducts && "text-foreground")}
            strokeWidth={isProducts ? 2.2 : 1.75}
            aria-hidden="true"
          />
          <span className="relative z-10 hidden truncate xl:inline">Produk saya</span>
        </Link>

        <Link
          to="/dashboard/notifikasi"
          search={{ tab: "pesanan" }}
          title="Notifikasi Pesanan"
          aria-label={
            orderNotifCount > 0
              ? `Notifikasi Pesanan, ${orderNotifCount} belum dibaca`
              : "Notifikasi Pesanan"
          }
          aria-current={isOrderNotif ? "page" : undefined}
          className={navItemClass(isOrderNotif)}
        >
          {isOrderNotif ? activeHalo : null}
          <span className="relative z-10 shrink-0">
            <Bell
              className={cn("size-[21px]", isOrderNotif && "text-foreground")}
              strokeWidth={isOrderNotif ? 2.2 : 1.75}
              aria-hidden="true"
            />
            {orderNotifCount > 0 ? (
              <span className="absolute -right-2 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-emerald-600 px-1 text-[9.5px] font-bold tabular-nums text-white xl:hidden">
                {orderNotifCount > 9 ? "9+" : orderNotifCount}
              </span>
            ) : null}
          </span>
          <span className="relative z-10 hidden min-w-0 flex-1 truncate xl:inline">
            Notif Pesanan
          </span>
          {orderNotifCount > 0 ? (
            <span className="relative z-10 hidden h-5 min-w-5 place-items-center rounded-full bg-emerald-600 px-1.5 text-[11px] font-bold tabular-nums text-white xl:grid">
              {orderNotifCount > 9 ? "9+" : orderNotifCount}
            </span>
          ) : null}
        </Link>

        <Link
          to="/dashboard/notifikasi"
          search={{ tab: "sosial" }}
          title="Aktivitas Teras"
          aria-label={
            unreadSocial > 0
              ? `Aktivitas Teras, ${unreadSocial} belum dibaca`
              : "Aktivitas Teras"
          }
          aria-current={isSocialNotif ? "page" : undefined}
          className={navItemClass(isSocialNotif)}
        >
          {isSocialNotif ? activeHalo : null}
          <span className="relative z-10 shrink-0">
            <Heart
              className={cn("size-[21px]", isSocialNotif && "text-foreground")}
              strokeWidth={isSocialNotif ? 2.2 : 1.75}
              aria-hidden="true"
            />
            {unreadSocial > 0 ? (
              <span className="absolute -right-2 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-rose-600 px-1 text-[9.5px] font-bold tabular-nums text-white xl:hidden">
                {unreadSocial > 9 ? "9+" : unreadSocial}
              </span>
            ) : null}
          </span>
          <span className="relative z-10 hidden min-w-0 flex-1 truncate xl:inline">
            Aktivitas Teras
          </span>
          {unreadSocial > 0 ? (
            <span className="relative z-10 hidden h-5 min-w-5 place-items-center rounded-full bg-rose-600 px-1.5 text-[11px] font-bold tabular-nums text-white xl:grid">
              {unreadSocial > 9 ? "9+" : unreadSocial}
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
            className={cn("relative z-10 size-[21px] shrink-0", isProfile && "text-foreground")}
            strokeWidth={isProfile ? 2.2 : 1.75}
            aria-hidden="true"
          />
          <span className="relative z-10 hidden truncate xl:inline">Profil</span>
        </Link>
      </nav>

      {/* Tombol komposer monokrom tegas tanpa drop-shadow dekoratif */}
      <div className="mt-4">
        <button
          type="button"
          onClick={handleComposeClick}
          title="Buat Kiriman atau Reels Baru"
          aria-label="Buat Kiriman atau Reels Baru"
          className="ios-press inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-foreground px-3 text-sm font-semibold text-background transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 xl:px-4"
        >
          <PenSquare className="size-4 shrink-0" aria-hidden="true" />
          <span className="hidden xl:inline">Tulis kiriman</span>
        </button>
      </div>

      {/* Menu toko & lainnya di bagian bawah */}
      <div className="mt-auto flex flex-col gap-0.5 border-t border-border/55 pt-3">
        <Link
          to="/seller"
          title={storeActive ? "Dashboard Toko" : "Buka Toko"}
          aria-label={storeActive ? "Dashboard Toko" : "Buka Toko"}
          className="ios-press flex min-h-11 items-center justify-center gap-3 rounded-xl px-3 text-sm font-medium text-foreground/85 transition-colors hover:bg-foreground/[0.045] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-white/[0.06] xl:justify-start xl:px-3.5"
        >
          <Store className="size-5 shrink-0 text-primary" strokeWidth={1.85} aria-hidden="true" />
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

function DockHomeIcon({ active }: { active: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-6"
      fill={active ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={active ? 1.6 : 1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3.75 10.6 12 3.75l8.25 6.85v8.65a1.5 1.5 0 0 1-1.5 1.5h-4.5v-5.5a2.25 2.25 0 0 0-4.5 0v5.5h-4.5a1.5 1.5 0 0 1-1.5-1.5v-8.65Z" />
    </svg>
  );
}

function DockChatIcon({ active }: { active: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-[23px]"
      fill={active ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={active ? 1.6 : 1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3.75c4.83 0 8.75 3.55 8.75 7.93 0 4.38-3.92 7.92-8.75 7.92a9.4 9.4 0 0 1-3.44-.64l-3.96 1.29 1.15-3.45A7.46 7.46 0 0 1 3.25 11.68c0-4.38 3.92-7.93 8.75-7.93Z" />
    </svg>
  );
}

function DockProfileIcon({ active }: { active: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-6"
      fill={active ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={active ? 1.6 : 1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="8.25" r="3.75" />
      <path d="M5.25 19.75c.6-3.35 3.32-5.5 6.75-5.5s6.15 2.15 6.75 5.5" />
    </svg>
  );
}

/**
 * Native social bottom tab dock bergaya Meta Threads / Instagram untuk mobile (`< md`):
 * permukaan solid monokrom, ikon filled saat aktif, tombol `+` lembut sejajar tanpa FAB mencuat.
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
  const isProfile =
    pathname.startsWith("/dashboard/profil") ||
    pathname.startsWith("/dashboard/pesanan") ||
    pathname.startsWith("/dashboard/produk-saya");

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

  function handleSearchClick() {
    window.dispatchEvent(new CustomEvent("ebry:open-omni-search"));
  }

  const slotClass = (active: boolean) =>
    cn(
      "ios-press relative flex min-h-12 items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
      active ? "text-foreground" : "text-muted-foreground/75 hover:text-foreground",
    );

  return (
    <nav
      aria-label="Navigasi Teras mobile"
      className="teras-mobile-dock fixed inset-x-0 bottom-0 z-40 border-t border-border/45 pb-[max(0.25rem,env(safe-area-inset-bottom,0px))] pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)] md:hidden"
    >
      <div className="mx-auto grid h-[52px] max-w-lg grid-cols-5 items-center">
        <Link
          to="/dashboard"
          aria-label="Beranda Teras"
          aria-current={isHome ? "page" : undefined}
          className={slotClass(isHome)}
        >
          <DockHomeIcon active={isHome} />
          <span className="sr-only">Teras</span>
        </Link>

        <button
          type="button"
          onClick={handleSearchClick}
          aria-label="Cari di Teras dan katalog"
          className={slotClass(false)}
        >
          <Search className="size-[22px]" strokeWidth={1.95} aria-hidden="true" />
          <span className="sr-only">Cari</span>
        </button>

        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={handleComposeClick}
            aria-label="Buat kiriman atau Reels baru"
            className="ios-press grid h-10 w-12 place-items-center rounded-xl bg-foreground/[0.07] text-foreground/80 transition-colors hover:bg-foreground/[0.12] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-white/[0.1]"
          >
            <Plus className="size-[22px]" strokeWidth={2.25} aria-hidden="true" />
          </button>
        </div>

        <Link
          to="/dashboard/chat"
          aria-label={unreadChats > 0 ? `Chat, ${unreadChats} belum dibaca` : "Chat"}
          aria-current={isChat ? "page" : undefined}
          className={slotClass(isChat)}
        >
          <span className="relative">
            <DockChatIcon active={isChat} />
            {unreadChats > 0 ? (
              <span className="absolute -right-2 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[9.5px] font-bold tabular-nums text-destructive-foreground ring-2 ring-white dark:ring-[#0a0a0a]">
                {unreadChats > 9 ? "9+" : unreadChats}
              </span>
            ) : null}
          </span>
          <span className="sr-only">Chat</span>
        </Link>

        <Link
          to="/dashboard/profil"
          aria-label={
            pendingOrdersCount > 0
              ? `Profil Saya, ${pendingOrdersCount} pesanan aktif`
              : "Profil Saya"
          }
          aria-current={isProfile ? "page" : undefined}
          className={slotClass(isProfile)}
        >
          <span className="relative">
            <DockProfileIcon active={isProfile} />
            {pendingOrdersCount > 0 ? (
              <span
                className="absolute -right-1 -top-0.5 size-2.5 rounded-full bg-primary ring-2 ring-white dark:ring-[#0a0a0a]"
                aria-hidden="true"
              />
            ) : null}
          </span>
          <span className="sr-only">Profil</span>
        </Link>
      </div>
    </nav>
  );
}

export { Film as ThreadsReelsIcon };
