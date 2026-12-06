import { useEffect, useState } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { motion, useReducedMotion } from "motion/react";
import {
  Film,
  Heart,
  MessageSquarePlus,
  Plus,
  Repeat,
  Search,
  Settings,
  Store,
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
import { getSocialBootstrap } from "@/lib/social-threads.functions";
import { cn, isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";
import { SocialMenuIcon } from "./teras-brand";

function DockHomeIcon({ active }: { active: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-[23px] shrink-0"
      fill={active ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={active ? 1.5 : 1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3.75 10.6 12 3.75l8.25 6.85v8.65a1.5 1.5 0 0 1-1.5 1.5h-4.5v-5.5a2.25 2.25 0 0 0-4.5 0v5.5h-4.5a1.5 1.5 0 0 1-1.5-1.5v-8.65Z" />
    </svg>
  );
}

function SocialBellIcon({ active }: { active: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-[23px] shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth={active ? 1.5 : 1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path
        fill={active ? "currentColor" : "none"}
        d="M12 3.25c-3.73 0-6.5 2.77-6.5 6.5v3.15c0 .87-.32 1.71-.9 2.36l-.83.93a1 1 0 0 0 .75 1.66h14.96a1 1 0 0 0 .75-1.66l-.83-.93a3.55 3.55 0 0 1-.9-2.36V9.75c0-3.73-2.77-6.5-6.5-6.5Z"
      />
      {active ? (
        <path fill="currentColor" stroke="none" d="M9.35 19a2.65 2.65 0 0 0 5.3 0Z" />
      ) : (
        <path d="M9.5 18.25a2.5 2.5 0 0 0 5 0" />
      )}
    </svg>
  );
}

function DockChatIcon({ active }: { active: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-[23px] shrink-0"
      fill={active ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={active ? 1.5 : 1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3.75c4.83 0 8.75 3.55 8.75 7.93 0 4.38-3.92 7.92-8.75 7.92a9.4 9.4 0 0 1-3.44-.64l-3.96 1.29 1.15-3.45A7.46 7.46 0 0 1 3.25 11.68c0-4.38 3.92-7.93 8.75-7.93Z" />
    </svg>
  );
}

function SocialBagIcon({ active }: { active: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-[23px] shrink-0"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8.5 8.5V7a3.5 3.5 0 0 1 7 0v1.5" strokeWidth={active ? 2.1 : 1.9} />
      <path
        fill={active ? "currentColor" : "none"}
        strokeWidth={active ? 1.5 : 1.9}
        d="M5.6 8.5h12.8a1.6 1.6 0 0 1 1.59 1.44l.72 7.2A3 3 0 0 1 17.73 20.5H6.27a3 3 0 0 1-2.98-3.36l.72-7.2A1.6 1.6 0 0 1 5.6 8.5Z"
      />
    </svg>
  );
}

function SocialLibraryIcon({ active }: { active: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-[22px] shrink-0"
      fill={active ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={active ? 1.25 : 1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3.6" y="3.6" width="7.2" height="7.2" rx="2.3" />
      <rect x="13.2" y="3.6" width="7.2" height="7.2" rx="2.3" />
      <rect x="3.6" y="13.2" width="7.2" height="7.2" rx="2.3" />
      <rect x="13.2" y="13.2" width="7.2" height="7.2" rx="2.3" />
    </svg>
  );
}

function SocialQuillIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-[18px] shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.05}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20.24 12.24a6 6 0 0 0-8.49-8.49L5 10.5V19h8.5z" />
      <path d="M16 8 2 22" />
      <path d="M17.5 15H9" />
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

function RailProfileAvatar({
  displayName,
  avatarUrl,
  active,
}: {
  displayName: string;
  avatarUrl: string | null;
  active: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const safeImg = !imgFailed && isRenderableImageUrl(avatarUrl) ? avatarUrl : null;
  const initial = (displayName.trim()[0] ?? "E").toUpperCase();

  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative z-10 grid size-6 shrink-0 place-items-center overflow-hidden rounded-full text-[11px] font-bold transition-shadow",
        active
          ? "bg-foreground text-background ring-2 ring-foreground ring-offset-2 ring-offset-white dark:ring-offset-[#0a0a0a]"
          : "bg-foreground/[0.09] text-foreground/85 ring-1 ring-foreground/15 dark:bg-white/[0.12] dark:ring-white/15",
      )}
    >
      {safeImg ? (
        <img
          src={optimizedMediaUrl(safeImg, 96)}
          alt=""
          width={24}
          height={24}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="block size-full object-cover object-center"
        />
      ) : (
        initial
      )}
    </span>
  );
}

/**
 * Navigasi kiri bergaya media sosial modern (Threads / Instagram / X Web) untuk seluruh `/dashboard/*`:
 * - Ikon dual-state (outline saat idle, solid filled saat aktif) + avatar mini pengguna di menu Profil.
 * - `xl+`: label teks rapi + pengelompokan halus Sosial & Belanja; `lg`: rail kompak berbasis ikon.
 */
export function ThreadsDesktopRail({
  unread = 0,
  unreadOrders,
  unreadSocial = 0,
  unreadChats = 0,
  pendingOrdersCount = 0,
  userDisplayName = "Akun",
  userAvatarUrl = null,
}: {
  unread?: number;
  unreadOrders?: number;
  unreadSocial?: number;
  unreadChats?: number;
  pendingOrdersCount?: number;
  userDisplayName?: string;
  userAvatarUrl?: string | null;
}) {
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const fetchStore = useServerFn(getMyStore);
  const fetchBootstrap = useServerFn(getSocialBootstrap);
  const { data: storeData } = useQuery({
    queryKey: ["my-store"],
    queryFn: () => fetchStore({}),
    staleTime: 5 * 60_000,
  });
  const { data: bootstrap } = useQuery({
    queryKey: ["threads-bootstrap"],
    queryFn: () => fetchBootstrap(),
    staleTime: 60_000,
  });
  const storeRecord = storeData?.store as
    | { status?: string; reseller_enabled?: boolean }
    | null
    | undefined;
  const storeActive = storeRecord?.status === "active";
  const storeResellerEnabled = storeActive && Boolean(storeRecord?.reseller_enabled);
  const resolvedName = bootstrap?.me?.displayName || userDisplayName;
  const resolvedAvatar = bootstrap?.me?.avatarUrl || userAvatarUrl;

  const isHome =
    pathname === "/dashboard" ||
    pathname === "/dashboard/" ||
    pathname.startsWith("/dashboard/thread/");
  const isNotif = pathname.startsWith("/dashboard/notifikasi");
  const isProfile = pathname.startsWith("/dashboard/profil");
  const isChat = pathname.startsWith("/dashboard/chat");
  const isOrders = pathname.startsWith("/dashboard/pesanan");
  const isProducts = pathname.startsWith("/dashboard/produk-saya");
  const isMoreActive =
    pathname.startsWith("/dashboard/disukai") ||
    pathname.startsWith("/dashboard/po") ||
    pathname.startsWith("/dashboard/pengaturan");

  const orderNotifCount = unreadOrders ?? 0;
  const totalUnread = unreadOrders !== undefined ? orderNotifCount + unreadSocial : unread;
  const notifSearch: { tab?: "pesanan" | "sosial" } =
    orderNotifCount === 0 && unreadSocial > 0
      ? { tab: "sosial" }
      : orderNotifCount > 0 && unreadSocial === 0
        ? { tab: "pesanan" }
        : {};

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
      "ios-press group relative flex min-h-11 items-center justify-center gap-3.5 rounded-lg px-3 text-[15px] tracking-[-0.015em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring xl:justify-start xl:px-3.5",
      active
        ? "font-bold text-foreground"
        : "font-medium text-foreground/65 hover:bg-foreground/[0.045] hover:text-foreground dark:hover:bg-white/[0.06]",
    );

  const activeHalo = (
    <motion.span
      layoutId="teras-desktop-nav-pill"
      transition={pillTransition}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 rounded-lg bg-foreground/[0.055] dark:bg-white/[0.08]"
    />
  );

  return (
    <aside
      aria-label="Navigasi utama akun"
      className="sticky top-[80px] hidden h-[calc(100dvh-5.5rem)] w-[68px] shrink-0 flex-col pb-4 lg:flex xl:w-[228px]"
    >
      <nav aria-label="Menu utama" className="flex flex-col gap-1">
        {/* Kelompok inti media sosial Teras */}
        <Link
          to="/dashboard"
          title="Beranda Teras"
          aria-label="Beranda Teras"
          aria-current={isHome ? "page" : undefined}
          onClick={(e) => {
            if (pathname === "/dashboard" || pathname === "/dashboard/") {
              e.preventDefault();
              window.dispatchEvent(new CustomEvent("ebry:teras-scroll-top"));
            }
          }}
          className={navItemClass(isHome)}
        >
          {isHome ? activeHalo : null}
          <span className="relative z-10 shrink-0">
            <DockHomeIcon active={isHome} />
          </span>
          <span className="relative z-10 hidden truncate xl:inline">Beranda</span>
        </Link>

        <Link
          to="/dashboard/notifikasi"
          search={notifSearch}
          title="Notifikasi"
          aria-label={totalUnread > 0 ? `Notifikasi, ${totalUnread} belum dibaca` : "Notifikasi"}
          aria-current={isNotif ? "page" : undefined}
          className={navItemClass(isNotif)}
        >
          {isNotif ? activeHalo : null}
          <span className="relative z-10 shrink-0">
            <SocialBellIcon active={isNotif} />
            {totalUnread > 0 ? (
              <span className="absolute -right-2 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[9.5px] font-bold tabular-nums text-primary-foreground xl:hidden">
                {totalUnread > 9 ? "9+" : totalUnread}
              </span>
            ) : null}
          </span>
          <span className="relative z-10 hidden min-w-0 flex-1 truncate xl:inline">Notifikasi</span>
          {totalUnread > 0 ? (
            <span className="relative z-10 hidden h-5 min-w-5 place-items-center rounded-full bg-primary px-1.5 text-[11px] font-bold tabular-nums text-primary-foreground xl:grid">
              {totalUnread > 99 ? "99+" : totalUnread}
            </span>
          ) : null}
        </Link>

        <Link
          to="/dashboard/profil"
          title="Profil Saya"
          aria-label="Profil Saya"
          aria-current={isProfile ? "page" : undefined}
          className={navItemClass(isProfile)}
        >
          {isProfile ? activeHalo : null}
          <RailProfileAvatar
            displayName={resolvedName}
            avatarUrl={resolvedAvatar}
            active={isProfile}
          />
          <span className="relative z-10 hidden truncate xl:inline">Profil</span>
        </Link>

        <div className="mx-2 my-1.5 border-t border-border/50 xl:mx-3" aria-hidden="true" />

        {/* Kelompok transaksi, chat toko, & pustaka produk */}
        <Link
          to="/dashboard/chat"
          title="Chat Toko"
          aria-label={unreadChats > 0 ? `Chat Toko, ${unreadChats} belum dibaca` : "Chat Toko"}
          aria-current={isChat ? "page" : undefined}
          className={navItemClass(isChat)}
        >
          {isChat ? activeHalo : null}
          <span className="relative z-10 shrink-0">
            <DockChatIcon active={isChat} />
            {unreadChats > 0 ? (
              <span className="absolute -right-2 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[9.5px] font-bold tabular-nums text-primary-foreground xl:hidden">
                {unreadChats > 9 ? "9+" : unreadChats}
              </span>
            ) : null}
          </span>
          <span className="relative z-10 hidden min-w-0 flex-1 truncate xl:inline">Chat Toko</span>
          {unreadChats > 0 ? (
            <span className="relative z-10 hidden h-5 min-w-5 place-items-center rounded-full bg-primary px-1.5 text-[11px] font-bold tabular-nums text-primary-foreground xl:grid">
              {unreadChats > 9 ? "9+" : unreadChats}
            </span>
          ) : null}
        </Link>

        <Link
          to="/dashboard/pesanan"
          search={{ filter: "all" }}
          title="Pesanan Saya"
          aria-label={
            pendingOrdersCount > 0
              ? `Pesanan Saya, ${pendingOrdersCount} aktif`
              : "Pesanan Saya"
          }
          aria-current={isOrders ? "page" : undefined}
          className={navItemClass(isOrders)}
        >
          {isOrders ? activeHalo : null}
          <span className="relative z-10 shrink-0">
            <SocialBagIcon active={isOrders} />
            {pendingOrdersCount > 0 ? (
              <span className="absolute -right-2 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-foreground px-1 text-[9.5px] font-bold tabular-nums text-background xl:hidden">
                {pendingOrdersCount > 9 ? "9+" : pendingOrdersCount}
              </span>
            ) : null}
          </span>
          <span className="relative z-10 hidden min-w-0 flex-1 truncate xl:inline">Pesanan</span>
          {pendingOrdersCount > 0 ? (
            <span className="relative z-10 hidden h-5 min-w-5 place-items-center rounded-full bg-foreground/[0.09] px-1.5 text-[11px] font-semibold tabular-nums text-foreground dark:bg-white/[0.12] xl:grid">
              {pendingOrdersCount > 9 ? "9+" : pendingOrdersCount}
            </span>
          ) : null}
        </Link>

        <Link
          to="/dashboard/produk-saya"
          title="Produk Saya"
          aria-label="Produk Saya"
          aria-current={isProducts ? "page" : undefined}
          className={navItemClass(isProducts)}
        >
          {isProducts ? activeHalo : null}
          <span className="relative z-10 shrink-0">
            <SocialLibraryIcon active={isProducts} />
          </span>
          <span className="relative z-10 hidden truncate xl:inline">Produk Saya</span>
        </Link>
      </nav>

      {/* Tombol komposer monokrom crisp bergaya sosial */}
      <div className="mt-4">
        <button
          type="button"
          onClick={handleComposeClick}
          title="Tulis Kiriman atau Reels Baru"
          aria-label="Tulis Kiriman atau Reels Baru"
          className="ios-press inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-foreground px-3 text-[14.5px] font-semibold text-background transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 xl:px-4"
        >
          <SocialQuillIcon />
          <span className="hidden xl:inline">Tulis Kiriman</span>
        </button>
      </div>

      {/* Menu toko & lainnya di bagian bawah */}
      <div className="mt-auto flex flex-col gap-0.5 border-t border-border/50 pt-3">
        <Link
          to="/seller"
          title={storeActive ? "Dashboard Toko" : "Buka Toko"}
          aria-label={storeActive ? "Dashboard Toko" : "Buka Toko"}
          className="ios-press flex min-h-11 items-center justify-center gap-3.5 rounded-lg px-3 text-[14.5px] font-medium text-foreground/80 transition-colors hover:bg-foreground/[0.045] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-white/[0.06] xl:justify-start xl:px-3.5"
        >
          <Store className="size-[21px] shrink-0 text-primary" strokeWidth={1.9} aria-hidden="true" />
          <span className="hidden truncate xl:inline">
            {storeActive ? "Dashboard Toko" : "Buka Toko"}
          </span>
        </Link>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              title="Menu Lainnya"
              aria-label="Menu akun lainnya"
              className={navItemClass(isMoreActive)}
            >
              {isMoreActive ? activeHalo : null}
              <SocialMenuIcon className="relative z-10 size-[21px] shrink-0" />
              <span className="relative z-10 hidden truncate xl:inline">Lainnya</span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="right"
            align="end"
            className="w-56 rounded-2xl border border-border/80 p-1.5 shadow-[var(--elev-2)]"
          >
            <DropdownMenuLabel className="px-2.5 text-xs font-semibold text-muted-foreground">
              Menu Lainnya
            </DropdownMenuLabel>
            <DropdownMenuItem asChild className="min-h-10 gap-2.5 rounded-xl">
              <Link to="/dashboard/disukai">
                <Heart className="size-4" /> Disukai &amp; Diikuti
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="min-h-10 gap-2.5 rounded-xl">
              <Link to="/dashboard/po">
                <MessageSquarePlus className="size-4" /> PO Custom
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="min-h-10 gap-2.5 rounded-xl">
              <Link to="/dashboard/pengaturan">
                <Settings className="size-4" /> Pengaturan Akun
              </Link>
            </DropdownMenuItem>
            {storeActive ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild className="min-h-10 gap-2.5 rounded-xl">
                  <Link to="/seller/keuangan">
                    <Wallet className="size-4" /> Keuangan Toko
                  </Link>
                </DropdownMenuItem>
                {storeResellerEnabled ? (
                  <DropdownMenuItem asChild className="min-h-10 gap-2.5 rounded-xl">
                    <Link to="/seller/produk/reseller">
                      <Repeat className="size-4" /> Tambah Produk Otomatis
                    </Link>
                  </DropdownMenuItem>
                ) : null}
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </aside>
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
          onClick={(e) => {
            if (pathname === "/dashboard" || pathname === "/dashboard/") {
              e.preventDefault();
              window.dispatchEvent(new CustomEvent("ebry:teras-scroll-top"));
            }
          }}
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
              <span className="absolute -right-2 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[9.5px] font-bold tabular-nums text-primary-foreground ring-2 ring-white dark:ring-[#0a0a0a]">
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
