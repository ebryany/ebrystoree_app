import { useRef, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";

import {
  MetaArrowsLeftRightIcon,
  MetaArrowUpRightIcon,
  MetaBriefcaseIcon,
  MetaChartBarIcon,
  MetaChatIcon,
  MetaClipboardIcon,
  MetaGridIcon,
  MetaPackageIcon,
  MetaPlusIcon,
  MetaReceiptIcon,
  MetaRepostIcon,
  MetaSettingsIcon,
  MetaSignOutIcon,
  MetaWalletIcon,
  type MetaIconComponent,
} from "@/components/icons/meta-icons";
import { useScrollEdgeFade } from "@/components/seller/seller-ui";
import type { SellerBadges } from "@/hooks/use-seller-badges";
import { cn } from "@/lib/utils";

type Item = {
  to: string;
  label: string;
  icon: MetaIconComponent;
  exact?: boolean;
  badge?: keyof SellerBadges;
};

/** Sumber kebenaran tunggal daftar menu Dashboard Seller (sidebar desktop & drawer navbar mobile). */
export const SELLER_NAV_GROUPS: { label: string; items: Item[] }[] = [
  {
    label: "Ringkasan",
    items: [{ to: "/seller", label: "Dashboard Toko", icon: MetaGridIcon, exact: true }],
  },
  {
    label: "Operasional",
    items: [
      { to: "/seller/pesanan", label: "Pesanan Produk", icon: MetaReceiptIcon, badge: "orders" },
      {
        to: "/seller/jasa-pesanan",
        label: "Pesanan Jasa",
        icon: MetaClipboardIcon,
        badge: "serviceOrders",
      },
      { to: "/seller/chat", label: "Chat Pembeli", icon: MetaChatIcon, badge: "chats" },
    ],
  },
  {
    label: "Katalog",
    items: [
      { to: "/seller/produk", label: "Produk Digital", icon: MetaPackageIcon },
      { to: "/seller/jasa", label: "Jasa Saya", icon: MetaBriefcaseIcon },
    ],
  },
  {
    label: "Keuangan & Toko",
    items: [
      { to: "/seller/keuangan", label: "Saldo & Penarikan", icon: MetaWalletIcon },
      { to: "/seller/performa", label: "Performa & Ulasan", icon: MetaChartBarIcon },
      { to: "/seller/pengaturan", label: "Pengaturan Toko", icon: MetaSettingsIcon },
    ],
  },
];

function isNavItemActive(item: { to: string; exact?: boolean }, pathname: string) {
  if (item.exact) return pathname === item.to || pathname === `${item.to}/`;
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}

function Count({ value, className }: { value: number; className?: string }) {
  if (!value) return null;
  return (
    <span
      className={cn(
        "grid min-w-5 place-items-center rounded-full bg-destructive/12 px-1.5 text-[11px] font-semibold leading-5 text-destructive tabular-nums",
        className,
      )}
    >
      {value > 99 ? "99+" : value}
    </span>
  );
}

/**
 * Sidebar seller (desktop, lg+): rel kiri Dark Precision SaaS dengan ikon Meta
 * dual-state (outline saat idle, solid fill saat aktif), CTA pill tegas,
 * identitas toko, dan pengalih mode pembeli.
 */
export function SellerSidebar({
  storeCard,
  badges,
  canSell,
  isReseller,
}: {
  storeCard?: ReactNode;
  badges?: SellerBadges;
  canSell?: boolean;
  isReseller?: boolean;
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  return (
    <div className="flex flex-col">
      {storeCard ? <div className="pb-4">{storeCard}</div> : null}
      {canSell ? (
        <div className="space-y-2 border-y border-border py-3.5">
          <Link
            to="/seller/produk/baru"
            className="ios-press flex min-h-10 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <MetaPlusIcon className="size-4" aria-hidden="true" />
            Tambah produk
          </Link>
          {isReseller ? (
            <Link
              to="/seller/produk/reseller"
              className="ios-press flex min-h-10 items-center justify-between gap-2 rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <span className="flex min-w-0 items-center gap-2">
                <MetaRepostIcon
                  className="size-3.5 shrink-0 text-[var(--precision-lime-text)]"
                  aria-hidden="true"
                />
                <span className="truncate">Produk otomatis</span>
              </span>
              <span className="shrink-0 rounded-full bg-[var(--precision-lime-soft)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--precision-lime-text)]">
                Reseller
              </span>
            </Link>
          ) : null}
        </div>
      ) : null}
      <nav aria-label="Navigasi seller" className="space-y-5 py-4">
        {SELLER_NAV_GROUPS.map((g) => (
          <div key={g.label}>
            <p className="px-3 text-[10.5px] font-semibold uppercase tracking-[0.11em] text-muted-foreground/85">
              {g.label}
            </p>
            <ul className="mt-1.5 space-y-0.5">
              {g.items.map((item) => {
                const active = isNavItemActive(item, pathname);
                return (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      activeOptions={{ exact: item.exact ?? false }}
                      className={cn(
                        "ios-press group flex min-h-10 items-center gap-2.5 rounded-xl px-3 text-sm font-medium text-muted-foreground transition-colors",
                        "hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      )}
                      activeProps={{
                        className:
                          "bg-secondary font-semibold text-foreground dark:bg-[var(--precision-lime-soft)] dark:text-foreground",
                        "aria-current": "page",
                      }}
                    >
                      <item.icon
                        active={active}
                        className={cn(
                          "size-[18px] shrink-0 transition-colors",
                          active
                            ? "text-foreground dark:text-primary"
                            : "text-muted-foreground group-hover:text-foreground",
                        )}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {item.badge && badges ? (
                        <>
                          <Count value={badges[item.badge]} />
                          {badges[item.badge] ? (
                            <span className="sr-only">, {badges[item.badge]} perlu tindakan</span>
                          ) : null}
                        </>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-border pt-3">
        <Link
          to="/dashboard"
          className="flex min-h-10 items-center gap-2.5 rounded-xl px-3 text-xs font-semibold text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <MetaArrowsLeftRightIcon className="size-4 shrink-0" aria-hidden="true" />
          Beralih ke akun pembeli
        </Link>
      </div>
    </div>
  );
}

/**
 * Konten drawer hamburger Navbar untuk halaman Seller (dipakai langsung oleh
 * tombol hamburger tunggal di SiteHeader sehingga tidak ada dua menu hamburger).
 */
export function SellerNavbarDrawerContent({
  storeHeader,
  storeSlug,
  badges,
  canSell,
  isReseller,
  onClose,
  onSignOut,
}: {
  storeHeader: ReactNode;
  storeSlug?: string;
  badges?: SellerBadges;
  canSell?: boolean;
  isReseller?: boolean;
  onClose: () => void;
  onSignOut: () => void;
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  return (
    <div className="flex flex-1 flex-col bg-background">
      <div className="border-b border-border px-4 py-4">{storeHeader}</div>

      {canSell ? (
        <div className="space-y-2 border-b border-border px-4 py-3.5">
          <Link
            to="/seller/produk/baru"
            onClick={onClose}
            className="flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <MetaPlusIcon className="size-4" aria-hidden="true" />
            Tambah produk baru
          </Link>
          {isReseller ? (
            <Link
              to="/seller/produk/reseller"
              onClick={onClose}
              className="flex min-h-11 items-center justify-between gap-2 rounded-full border border-border bg-card px-4 text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex min-w-0 items-center gap-2">
                <MetaRepostIcon
                  className="size-4 shrink-0 text-[var(--precision-lime-text)]"
                  aria-hidden="true"
                />
                <span className="truncate">Tambah produk otomatis</span>
              </span>
              <span className="shrink-0 rounded-full bg-[var(--precision-lime-soft)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--precision-lime-text)]">
                Reseller
              </span>
            </Link>
          ) : null}
        </div>
      ) : null}

      <nav aria-label="Menu dashboard seller" className="space-y-5 p-3">
        {SELLER_NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <p className="px-3 text-[11px] font-semibold uppercase tracking-[0.11em] text-muted-foreground/85">
              {group.label}
            </p>
            <ul className="mt-1.5 space-y-0.5">
              {group.items.map((item) => {
                const active = isNavItemActive(item, pathname);
                const count = item.badge && badges ? badges[item.badge] : 0;
                return (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      activeOptions={{ exact: item.exact ?? false }}
                      onClick={onClose}
                      className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      activeProps={{
                        className:
                          "bg-secondary font-semibold text-foreground dark:bg-[var(--precision-lime-soft)]",
                        "aria-current": "page",
                      }}
                    >
                      <item.icon
                        active={active}
                        className={cn(
                          "size-[18px] shrink-0",
                          active ? "text-foreground dark:text-primary" : "text-muted-foreground",
                        )}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {count > 0 ? (
                        <>
                          <Count value={count} />
                          <span className="sr-only">, {count} perlu tindakan</span>
                        </>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="mt-auto space-y-1 border-t border-border px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        {canSell && storeSlug ? (
          <Link
            to="/toko/$slug"
            params={{ slug: storeSlug }}
            onClick={onClose}
            className="flex min-h-11 items-center gap-2.5 rounded-xl px-3 text-sm font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <MetaArrowUpRightIcon className="size-4 shrink-0" aria-hidden="true" />
            Lihat etalase toko
          </Link>
        ) : null}
        <Link
          to="/dashboard"
          onClick={onClose}
          className="flex min-h-11 items-center gap-2.5 rounded-xl px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <MetaArrowsLeftRightIcon className="size-4 shrink-0" aria-hidden="true" />
          Beralih ke akun pembeli
        </Link>
        <button
          type="button"
          onClick={onSignOut}
          className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-sm font-medium text-destructive transition-colors hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <MetaSignOutIcon className="size-4 shrink-0" aria-hidden="true" />
          Keluar
        </button>
      </div>
    </div>
  );
}

const MOBILE_ITEMS: Item[] = [
  { to: "/seller", label: "Dashboard", icon: MetaGridIcon, exact: true },
  { to: "/seller/pesanan", label: "Pesanan", icon: MetaReceiptIcon, badge: "orders" },
  {
    to: "/seller/jasa-pesanan",
    label: "Pesanan Jasa",
    icon: MetaClipboardIcon,
    badge: "serviceOrders",
  },
  { to: "/seller/produk", label: "Produk", icon: MetaPackageIcon },
  { to: "/seller/jasa", label: "Jasa Saya", icon: MetaBriefcaseIcon },
  { to: "/seller/chat", label: "Chat", icon: MetaChatIcon, badge: "chats" },
  { to: "/seller/keuangan", label: "Saldo", icon: MetaWalletIcon },
  { to: "/seller/performa", label: "Performa", icon: MetaChartBarIcon },
  { to: "/seller/pengaturan", label: "Pengaturan", icon: MetaSettingsIcon },
];

/**
 * Navigasi rute seller untuk tablet (md..lg).
 * Menggunakan elemen <nav> dan aria-current="page" karena memindahkan rute halaman.
 */
export function SellerMobileTabs({ badges }: { badges?: SellerBadges }) {
  const navRef = useRef<HTMLElement>(null);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  useScrollEdgeFade(navRef);

  return (
    <nav
      ref={navRef}
      aria-label="Navigasi halaman seller"
      className="ebry-tab-scroller -mx-4 flex gap-1 px-4 pb-0.5 lg:hidden"
    >
      {MOBILE_ITEMS.map((item) => {
        const active = isNavItemActive(item, pathname);
        const count = item.badge && badges ? badges[item.badge] : 0;
        return (
          <Link
            key={item.to}
            to={item.to}
            activeOptions={{ exact: item.exact ?? false }}
            className="flex min-h-11 shrink-0 snap-start items-center gap-1.5 border-b-2 border-transparent px-3 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            activeProps={{
              className: "border-primary text-foreground",
              "aria-current": "page",
            }}
          >
            <item.icon
              active={active}
              className={cn("size-4 shrink-0", active && "text-foreground dark:text-primary")}
              aria-hidden="true"
            />
            <span>{item.label}</span>
            {count ? (
              <>
                <Count value={count} className="min-w-[18px] text-[10px] leading-[18px]" />
                <span className="sr-only">perlu tindakan</span>
              </>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
