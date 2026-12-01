import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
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
 * Navigasi kiri terpadu untuk seluruh `/dashboard/*`:
 * - `xl+`: label teks + ikon jernih tanpa kartu melayang atau garis dekoratif.
 * - `lg`: rail kompak berbasis ikon dengan tooltip agar kolom utama tetap lega.
 */
export function ThreadsDesktopRail({
  unread = 0,
  unreadChats = 0,
}: {
  unread?: number;
  unreadChats?: number;
}) {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const fetchStore = useServerFn(getMyStore);
  const { data: storeData } = useQuery({
    queryKey: ["my-store"],
    queryFn: () => fetchStore({}),
    staleTime: 5 * 60_000,
  });
  const storeActive = (storeData?.store as any)?.status === "active";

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
      "group relative flex min-h-11 items-center justify-center gap-3 rounded-control px-2.5 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring xl:justify-start xl:px-3",
      active
        ? "bg-surface-selected font-bold text-primary"
        : "font-medium text-muted-foreground hover:bg-surface hover:text-foreground",
    );

  return (
    <aside
      aria-label="Navigasi utama akun"
      className="sticky top-[57px] hidden h-[calc(100dvh-3.6rem)] w-[58px] shrink-0 flex-col py-4 lg:flex xl:w-[208px]"
    >
      <nav aria-label="Menu utama" className="flex flex-col gap-1">
        <Link
          to="/dashboard"
          title="Beranda Teras"
          aria-label="Beranda Teras"
          aria-current={isHome ? "page" : undefined}
          className={navItemClass(isHome)}
        >
          <TerasMark className="size-5 shrink-0" />
          <span className="hidden truncate xl:inline">Beranda Teras</span>
        </Link>

        <Link
          to="/dashboard/chat"
          title="Chat Toko"
          aria-label={unreadChats > 0 ? `Chat Toko, ${unreadChats} belum dibaca` : "Chat Toko"}
          aria-current={isChat ? "page" : undefined}
          className={navItemClass(isChat)}
        >
          <span className="relative shrink-0">
            <MessagesSquare
              className="size-5"
              strokeWidth={isChat ? 2.25 : 1.85}
              aria-hidden="true"
            />
            {unreadChats > 0 ? (
              <span className="absolute -right-2 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[9.5px] font-bold tabular-nums text-destructive-foreground xl:hidden">
                {unreadChats > 9 ? "9+" : unreadChats}
              </span>
            ) : null}
          </span>
          <span className="hidden min-w-0 flex-1 truncate xl:inline">Chat Toko</span>
          {unreadChats > 0 ? (
            <span className="hidden h-5 min-w-5 place-items-center rounded-md bg-destructive px-1.5 text-[11px] font-bold tabular-nums text-destructive-foreground xl:grid">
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
          <ReceiptText
            className="size-5 shrink-0"
            strokeWidth={isOrders ? 2.25 : 1.85}
            aria-hidden="true"
          />
          <span className="hidden truncate xl:inline">Pesanan</span>
        </Link>

        <Link
          to="/dashboard/produk-saya"
          title="Produk Saya"
          aria-label="Produk Saya"
          aria-current={isProducts ? "page" : undefined}
          className={navItemClass(isProducts)}
        >
          <Package
            className="size-5 shrink-0"
            strokeWidth={isProducts ? 2.25 : 1.85}
            aria-hidden="true"
          />
          <span className="hidden truncate xl:inline">Produk saya</span>
        </Link>

        <Link
          to="/dashboard/notifikasi"
          title="Notifikasi"
          aria-label={unread > 0 ? `Notifikasi, ${unread} belum dibaca` : "Notifikasi"}
          aria-current={isNotif ? "page" : undefined}
          className={navItemClass(isNotif)}
        >
          <span className="relative shrink-0">
            <Bell className="size-5" strokeWidth={isNotif ? 2.25 : 1.85} aria-hidden="true" />
            {unread > 0 ? (
              <span className="absolute -right-2 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[9.5px] font-bold tabular-nums text-destructive-foreground xl:hidden">
                {unread > 9 ? "9+" : unread}
              </span>
            ) : null}
          </span>
          <span className="hidden min-w-0 flex-1 truncate xl:inline">Notifikasi</span>
          {unread > 0 ? (
            <span className="hidden h-5 min-w-5 place-items-center rounded-md bg-destructive px-1.5 text-[11px] font-bold tabular-nums text-destructive-foreground xl:grid">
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
          <UserRound
            className="size-5 shrink-0"
            strokeWidth={isProfile ? 2.25 : 1.85}
            aria-hidden="true"
          />
          <span className="hidden truncate xl:inline">Profil</span>
        </Link>
      </nav>

      {/* Satu tombol utama untuk menulis kiriman di desktop (tidak lagi diduplikasi oleh FAB) */}
      <div className="mt-4">
        <button
          type="button"
          onClick={handleComposeClick}
          title="Buat Kiriman atau Klip Baru"
          aria-label="Buat Kiriman atau Klip Baru"
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-control bg-primary px-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 xl:px-4"
        >
          <PenSquare className="size-4 shrink-0" aria-hidden="true" />
          <span className="hidden xl:inline">Tulis kiriman</span>
        </button>
      </div>

      {/* Menu toko & lainnya di bagian bawah */}
      <div className="mt-auto flex flex-col gap-1 border-t border-border pt-3">
        <Link
          to="/seller"
          title={storeActive ? "Dashboard Toko" : "Buka Toko"}
          aria-label={storeActive ? "Dashboard Toko" : "Buka Toko"}
          className="flex min-h-11 items-center justify-center gap-3 rounded-control px-2.5 text-sm font-medium text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring xl:justify-start xl:px-3"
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
              <Menu className="size-5 shrink-0" strokeWidth={1.9} aria-hidden="true" />
              <span className="hidden truncate xl:inline">Lainnya</span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="end" className="w-56 rounded-xl p-1.5">
            <DropdownMenuLabel className="px-2.5 text-xs font-semibold text-muted-foreground">
              Menu lainnya
            </DropdownMenuLabel>
            <DropdownMenuItem asChild className="min-h-10 gap-2.5 rounded-control">
              <Link to="/dashboard/disukai">
                <Heart className="size-4" /> Disukai &amp; diikuti
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="min-h-10 gap-2.5 rounded-control">
              <Link to="/dashboard/po">
                <MessageSquarePlus className="size-4" /> PO Custom
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="min-h-10 gap-2.5 rounded-control">
              <Link to="/dashboard/pengaturan">
                <Settings className="size-4" /> Pengaturan akun
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild className="min-h-10 gap-2.5 rounded-control">
              <Link to="/seller">
                <Store className="size-4 text-primary" />
                <span>{storeActive ? "Dashboard seller" : "Buka toko gratis"}</span>
              </Link>
            </DropdownMenuItem>
            {storeActive ? (
              <DropdownMenuItem asChild className="min-h-10 gap-2.5 rounded-control">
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
 * Bilah navigasi bawah mobile (`< md`), konsisten di seluruh `/dashboard/*`.
 */
export function ThreadsMobileDock({
  unread = 0,
  unreadChats = 0,
}: {
  unread?: number;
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
      "relative flex min-h-13 flex-1 flex-col items-center justify-center gap-0.5 text-[10.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
      active
        ? "text-primary after:absolute after:inset-x-4 after:top-0 after:border-t-2 after:border-primary"
        : "text-muted-foreground hover:text-foreground",
    );

  return (
    <nav
      aria-label="Navigasi Teras mobile"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <div className="mx-auto flex h-14 max-w-lg items-center px-1">
        <Link
          to="/dashboard"
          aria-label="Beranda Teras"
          aria-current={isHome ? "page" : undefined}
          className={slotClass(isHome)}
        >
          <TerasMark className="size-5" />
          <span>Teras</span>
        </Link>

        <Link
          to="/dashboard/chat"
          aria-label={unreadChats > 0 ? `Chat, ${unreadChats} belum dibaca` : "Chat"}
          aria-current={isChat ? "page" : undefined}
          className={slotClass(isChat)}
        >
          <span className="relative">
            <MessagesSquare
              className="size-5"
              strokeWidth={isChat ? 2.3 : 1.85}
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

        <div className="flex flex-1 items-center justify-center">
          <button
            type="button"
            onClick={handleComposeClick}
            aria-label="Buat kiriman atau Klip baru"
            className="grid h-10 w-12 place-items-center rounded-control bg-primary text-primary-foreground transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="size-5" strokeWidth={2.3} aria-hidden="true" />
          </button>
        </div>

        <Link
          to="/dashboard/pesanan"
          search={{ filter: "all" }}
          aria-label="Pesanan"
          aria-current={isOrders ? "page" : undefined}
          className={slotClass(isOrders)}
        >
          <span className="relative">
            <ReceiptText
              className="size-5"
              strokeWidth={isOrders ? 2.3 : 1.85}
              aria-hidden="true"
            />
            {unread > 0 ? (
              <span
                className="absolute -right-1.5 -top-1 size-2 rounded-full bg-destructive ring-2 ring-card"
                aria-hidden="true"
              />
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
          <UserRound className="size-5" strokeWidth={isProfile ? 2.3 : 1.85} aria-hidden="true" />
          <span>Profil</span>
        </Link>
      </div>
    </nav>
  );
}

export { Film as ThreadsReelsIcon };
