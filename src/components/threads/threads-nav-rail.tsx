import { useEffect, useState } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { motion, useReducedMotion } from "motion/react";
import {
  BadgeCheck,
  Compass,
  Film,
  Heart,
  MessageSquarePlus,
  Plus,
  Repeat,
  Settings,
  Store,
  Users,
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
import { formatCompactCount } from "@/lib/social-threads.shared";
import { cn, isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";
import { SocialVerificationBadge } from "./social-verification-badge";
import { SocialMenuIcon } from "./teras-brand";
import { AuthorAvatar } from "./thread-card";

function DockHomeIcon({ active }: { active: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-[21px] shrink-0"
      fill={active ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={active ? 1.55 : 1.9}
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
      className="size-[21px] shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth={active ? 1.55 : 1.9}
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
      className="size-[21px] shrink-0"
      fill={active ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={active ? 1.55 : 1.9}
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
      className="size-[21px] shrink-0"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8.5 8.5V7a3.5 3.5 0 0 1 7 0v1.5" strokeWidth={active ? 2.1 : 1.9} />
      <path
        fill={active ? "currentColor" : "none"}
        strokeWidth={active ? 1.55 : 1.9}
        d="M5.6 8.5h12.8a1.6 1.6 0 0 1 1.59 1.44l.72 7.2A3 3 0 0 1 17.73 20.5H6.27a3 3 0 0 1-2.98-3.36l.72-7.2A1.6 1.6 0 0 1 5.6 8.5Z"
      />
    </svg>
  );
}

function SocialLibraryIcon({ active }: { active: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-[20px] shrink-0"
      fill={active ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={active ? 1.3 : 1.9}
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
      className="size-[17px] shrink-0"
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
      className="size-[21px]"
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
  size = "sm",
}: {
  displayName: string;
  avatarUrl: string | null;
  active: boolean;
  size?: "sm" | "dock";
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
        "relative z-10 grid shrink-0 place-items-center overflow-hidden rounded-full text-[10.5px] font-bold transition-shadow",
        size === "dock" ? "size-[22px]" : "size-6",
        active
          ? size === "dock"
            ? "bg-primary text-primary-foreground ring-2 ring-primary ring-offset-1 ring-offset-card"
            : "bg-primary-foreground text-primary ring-2 ring-primary-foreground/75"
          : "bg-surface text-foreground/85 ring-1 ring-border",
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
 * Kolom kiri Desktop Teras Sosial 3-kolom modern (sintesis referensi + style Ebrystore):
 * - Kartu Mini Profil dengan 3 statistik real (Kiriman, Pengikut, Mengikuti).
 * - Kartu Navigasi dengan pil aktif ink-teal solid (`bg-primary text-primary-foreground`).
 * - Kartu Kontak / Akun Diikuti real lengkap dengan indikator online & tautan cepat.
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
    queryKey: ["social-bootstrap"],
    queryFn: () => fetchBootstrap(),
    staleTime: 60_000,
  });
  const storeRecord = storeData?.store as
    | { status?: string; reseller_enabled?: boolean }
    | null
    | undefined;
  const storeActive = storeRecord?.status === "active";
  const storeResellerEnabled = storeActive && Boolean(storeRecord?.reseller_enabled);
  const me = bootstrap?.me ?? null;
  const myPostsCount = bootstrap?.myPostsCount ?? 0;
  const followedContacts = bootstrap?.followedContacts ?? [];
  const resolvedName = me?.displayName || userDisplayName;
  const resolvedAvatar = me?.avatarUrl || userAvatarUrl;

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
      "ios-press group relative flex min-h-11 items-center justify-center gap-3 rounded-xl px-3 text-[14px] tracking-[-0.01em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring xl:justify-start xl:px-3.5",
      active
        ? "font-semibold text-primary-foreground"
        : "font-medium text-foreground/75 hover:bg-surface hover:text-foreground",
    );

  const activeHalo = (
    <motion.span
      layoutId="teras-desktop-nav-pill"
      transition={pillTransition}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 rounded-xl bg-primary shadow-xs"
    />
  );

  return (
    <aside
      aria-label="Navigasi utama akun"
      className="sticky top-[80px] hidden max-h-[calc(100dvh-5.5rem)] w-[72px] shrink-0 flex-col gap-3.5 overflow-y-auto overscroll-contain pb-6 [scrollbar-width:none] lg:flex xl:w-[264px] [&::-webkit-scrollbar]:hidden"
    >
      {/* 1. Kartu Mini Profil & 3 Statistik Real (xl+) */}
      <section
        aria-label="Ringkasan profil Anda"
        className="hidden rounded-2xl border border-border/75 bg-card p-4 shadow-[var(--elev-1)] xl:block"
      >
        <Link
          to="/dashboard/profil"
          className="group flex items-center gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <AuthorAvatar
            authorId={me?.id}
            displayName={resolvedName}
            avatarUrl={resolvedAvatar}
            size="lg"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1">
              <p className="truncate font-display text-[14.5px] font-bold leading-tight text-foreground group-hover:underline">
                {resolvedName}
              </p>
              {me?.verificationTier && me.verificationTier !== "none" ? (
                <SocialVerificationBadge
                  tier={me.verificationTier}
                  label={me.verificationLabel}
                  size="xs"
                />
              ) : me?.verifiedStore ? (
                <BadgeCheck className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
              ) : null}
            </div>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {me?.handle ? `@${me.handle}` : "Profil Teras"}
            </p>
          </div>
        </Link>

        {me ? (
          <div className="mt-3.5 grid grid-cols-3 divide-x divide-border/65 rounded-xl bg-surface/75 py-2.5 text-center">
            <Link
              to="/dashboard/profil"
              className="px-1 transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-l-xl"
            >
              <p className="font-display text-[14.5px] font-bold leading-none tabular-nums text-foreground">
                {formatCompactCount(myPostsCount)}
              </p>
              <p className="mt-1 text-[11px] font-medium text-muted-foreground">Kiriman</p>
            </Link>
            <Link
              to="/dashboard/profil"
              className="px-1 transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <p className="font-display text-[14.5px] font-bold leading-none tabular-nums text-foreground">
                {formatCompactCount(me.followersCount)}
              </p>
              <p className="mt-1 text-[11px] font-medium text-muted-foreground">Pengikut</p>
            </Link>
            <Link
              to="/dashboard/disukai"
              className="px-1 transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-r-xl"
            >
              <p className="font-display text-[14.5px] font-bold leading-none tabular-nums text-foreground">
                {formatCompactCount(me.followingCount)}
              </p>
              <p className="mt-1 text-[11px] font-medium text-muted-foreground">Mengikuti</p>
            </Link>
          </div>
        ) : null}
      </section>

      {/* 2. Kartu Navigasi Utama */}
      <div className="rounded-2xl border border-border/75 bg-card p-2 shadow-[var(--elev-1)]">
        <nav aria-label="Menu utama" className="flex flex-col gap-1">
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
                <span className="absolute -right-2 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[9.5px] font-bold tabular-nums text-primary-foreground ring-2 ring-card xl:hidden">
                  {totalUnread > 9 ? "9+" : totalUnread}
                </span>
              ) : null}
            </span>
            <span className="relative z-10 hidden min-w-0 flex-1 truncate xl:inline">
              Notifikasi
            </span>
            {totalUnread > 0 ? (
              <span
                className={cn(
                  "relative z-10 hidden h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-bold tabular-nums xl:grid",
                  isNotif
                    ? "bg-primary-foreground/20 text-primary-foreground"
                    : "bg-primary text-primary-foreground",
                )}
              >
                {totalUnread > 99 ? "99+" : totalUnread}
              </span>
            ) : null}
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
              <DockChatIcon active={isChat} />
              {unreadChats > 0 ? (
                <span className="absolute -right-2 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[9.5px] font-bold tabular-nums text-primary-foreground ring-2 ring-card xl:hidden">
                  {unreadChats > 9 ? "9+" : unreadChats}
                </span>
              ) : null}
            </span>
            <span className="relative z-10 hidden min-w-0 flex-1 truncate xl:inline">
              Chat Toko
            </span>
            {unreadChats > 0 ? (
              <span
                className={cn(
                  "relative z-10 hidden h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-bold tabular-nums xl:grid",
                  isChat
                    ? "bg-primary-foreground/20 text-primary-foreground"
                    : "bg-primary text-primary-foreground",
                )}
              >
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
                <span className="absolute -right-2 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-foreground px-1 text-[9.5px] font-bold tabular-nums text-background ring-2 ring-card xl:hidden">
                  {pendingOrdersCount > 9 ? "9+" : pendingOrdersCount}
                </span>
              ) : null}
            </span>
            <span className="relative z-10 hidden min-w-0 flex-1 truncate xl:inline">Pesanan</span>
            {pendingOrdersCount > 0 ? (
              <span
                className={cn(
                  "relative z-10 hidden h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums xl:grid",
                  isOrders
                    ? "bg-primary-foreground/20 text-primary-foreground"
                    : "bg-surface text-foreground",
                )}
              >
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

          <div className="mx-2 my-1 border-t border-border/60" aria-hidden="true" />

          <Link
            to="/seller"
            title={storeActive ? "Dashboard Toko" : "Buka Toko"}
            aria-label={storeActive ? "Dashboard Toko" : "Buka Toko"}
            className="ios-press flex min-h-11 items-center justify-center gap-3 rounded-xl px-3 text-[14px] font-medium text-foreground/80 transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring xl:justify-start xl:px-3.5"
          >
            <Store className="size-[20px] shrink-0 text-primary" strokeWidth={1.9} aria-hidden="true" />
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
                <SocialMenuIcon className="relative z-10 size-[20px] shrink-0" />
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
        </nav>

        {/* Tombol komposer cepat di rail kiri (terutama berguna saat di luar Beranda / di lg rail) */}
        <div className="mt-2.5 border-t border-border/60 pt-2.5">
          <button
            type="button"
            onClick={handleComposeClick}
            title="Tulis Kiriman atau Reels Baru"
            aria-label="Tulis Kiriman atau Reels Baru"
            className="ios-press inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-foreground px-3 text-[13.5px] font-semibold text-background transition-opacity hover:opacity-92 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 xl:px-4"
          >
            <SocialQuillIcon />
            <span className="hidden xl:inline">Tulis Kiriman</span>
          </button>
        </div>
      </div>

      {/* 3. Kartu Kontak / Akun Diikuti Real (xl+, referensi kolom kiri) */}
      <section
        aria-label="Kreator dan toko yang diikuti"
        className="hidden rounded-2xl border border-border/75 bg-card p-3.5 shadow-[var(--elev-1)] xl:block"
      >
        <div className="mb-2.5 flex items-center justify-between gap-2 px-0.5">
          <h2 className="inline-flex items-center gap-1.5 font-display text-[13px] font-semibold text-foreground">
            <Users className="size-3.5 text-primary" aria-hidden="true" />
            <span>Diikuti</span>
          </h2>
          {followedContacts.length > 0 ? (
            <Link
              to="/dashboard/disukai"
              className="text-[11.5px] font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
            >
              Lihat semua
            </Link>
          ) : null}
        </div>

        {followedContacts.length > 0 ? (
          <ul className="space-y-1">
            {followedContacts.slice(0, 5).map((contact) => (
              <li key={contact.id}>
                <Link
                  to="/u/$handle"
                  params={{ handle: contact.handle }}
                  className="group flex min-h-11 items-center gap-2.5 rounded-xl px-1.5 py-1.5 transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <AuthorAvatar
                    authorId={contact.id}
                    displayName={contact.displayName}
                    avatarUrl={contact.avatarUrl}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                      <span className="truncate text-[13px] font-semibold text-foreground group-hover:underline">
                        {contact.verifiedStore?.name ?? contact.displayName}
                      </span>
                      {contact.verificationTier && contact.verificationTier !== "none" ? (
                        <SocialVerificationBadge
                          tier={contact.verificationTier}
                          label={contact.verificationLabel}
                          size="xs"
                        />
                      ) : contact.verifiedStore ? (
                        <BadgeCheck className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                      ) : null}
                    </div>
                    <p className="truncate text-[11.5px] text-muted-foreground">
                      @{contact.handle}
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-0.5 text-xs leading-relaxed text-muted-foreground">
            Ikuti kreator atau toko dari linimasa dan panel saran untuk melihat daftar kontak Anda
            di sini.
          </p>
        )}
      </section>

      {/* Footer mikro informatif (xl+) */}
      <footer className="hidden flex-wrap items-center gap-x-2.5 gap-y-1 px-2 text-[11px] text-muted-foreground xl:flex">
        <Link to="/bantuan" className="hover:text-foreground hover:underline">
          Bantuan
        </Link>
        <span aria-hidden="true">·</span>
        <Link to="/kebijakan-privasi" className="hover:text-foreground hover:underline">
          Privasi
        </Link>
        <span aria-hidden="true">·</span>
        <Link to="/syarat-ketentuan" className="hover:text-foreground hover:underline">
          Ketentuan
        </Link>
      </footer>
    </aside>
  );
}

/**
 * Floating capsule mobile bottom navigation dock baru (`< md`):
 * target sentuh >= 48px, label mikro jelas, safe-area aware, tombol `+` ink-teal di pusat jempol.
 */
export function ThreadsMobileDock({
  pendingOrdersCount = 0,
  unreadChats = 0,
  userDisplayName = "Akun",
  userAvatarUrl = null,
}: {
  pendingOrdersCount?: number;
  unreadChats?: number;
  userDisplayName?: string;
  userAvatarUrl?: string | null;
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
      "ios-press relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
      active
        ? "font-bold text-primary"
        : "font-medium text-muted-foreground hover:text-foreground",
    );

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.625rem,env(safe-area-inset-bottom,0px))] pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] md:hidden">
      <nav
        aria-label="Navigasi Teras mobile"
        className="teras-mobile-dock pointer-events-auto mx-auto grid h-[60px] max-w-md grid-cols-5 items-center rounded-2xl border px-1.5"
      >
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
          <span>Teras</span>
        </Link>

        <button
          type="button"
          onClick={handleSearchClick}
          aria-label="Cari di Teras dan katalog"
          className={slotClass(false)}
        >
          <Compass className="size-[21px]" strokeWidth={1.9} aria-hidden="true" />
          <span>Jelajah</span>
        </button>

        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={handleComposeClick}
            aria-label="Buat kiriman atau Reels baru"
            className="ios-press grid h-10 w-12 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm transition-opacity hover:opacity-92 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <Plus className="size-[22px]" strokeWidth={2.35} aria-hidden="true" />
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
              <span className="absolute -right-2 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[9.5px] font-bold tabular-nums text-primary-foreground ring-2 ring-card">
                {unreadChats > 9 ? "9+" : unreadChats}
              </span>
            ) : null}
          </span>
          <span>Chat</span>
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
            {userAvatarUrl ? (
              <RailProfileAvatar
                displayName={userDisplayName}
                avatarUrl={userAvatarUrl}
                active={isProfile}
                size="dock"
              />
            ) : (
              <DockProfileIcon active={isProfile} />
            )}
            {pendingOrdersCount > 0 ? (
              <span
                className="absolute -right-1 -top-0.5 size-2.5 rounded-full bg-primary ring-2 ring-card"
                aria-hidden="true"
              />
            ) : null}
          </span>
          <span>Profil</span>
        </Link>
      </nav>
    </div>
  );
}

export { Film as ThreadsReelsIcon };
