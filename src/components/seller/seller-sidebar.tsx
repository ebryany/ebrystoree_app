import { useRef, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeftRight,
  BarChart3,
  BriefcaseBusiness,
  ClipboardList,
  ExternalLink,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Package,
  PackagePlus,
  ReceiptText,
  Repeat,
  Settings,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import { useScrollEdgeFade } from "@/components/seller/seller-ui";
import type { SellerBadges } from "@/hooks/use-seller-badges";
import { cn } from "@/lib/utils";

type Item = {
  to: string;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
  badge?: keyof SellerBadges;
};

/** Sumber kebenaran tunggal daftar menu Dashboard Seller (sidebar desktop & drawer navbar mobile). */
export const SELLER_NAV_GROUPS: { label: string; items: Item[] }[] = [
  {
    label: "Ringkasan",
    items: [{ to: "/seller", label: "Dashboard Toko", icon: LayoutDashboard, exact: true }],
  },
  {
    label: "Operasional",
    items: [
      { to: "/seller/pesanan", label: "Pesanan Produk", icon: ReceiptText, badge: "orders" },
      {
        to: "/seller/jasa-pesanan",
        label: "Pesanan Jasa",
        icon: ClipboardList,
        badge: "serviceOrders",
      },
      { to: "/seller/chat", label: "Chat Pembeli", icon: MessageSquare, badge: "chats" },
    ],
  },
  {
    label: "Katalog",
    items: [
      { to: "/seller/produk", label: "Produk Digital", icon: Package },
      { to: "/seller/jasa", label: "Jasa Saya", icon: BriefcaseBusiness },
    ],
  },
  {
    label: "Keuangan & Toko",
    items: [
      { to: "/seller/keuangan", label: "Saldo & Penarikan", icon: Wallet },
      { to: "/seller/performa", label: "Performa & Ulasan", icon: BarChart3 },
      { to: "/seller/pengaturan", label: "Pengaturan Toko", icon: Settings },
    ],
  },
];

function Count({ value, className }: { value: number; className?: string }) {
  if (!value) return null;
  return (
    <span
      className={cn(
        "grid min-w-5 place-items-center rounded-md bg-destructive/12 px-1.5 text-[11px] font-semibold leading-5 text-destructive tabular-nums",
        className,
      )}
    >
      {value > 99 ? "99+" : value}
    </span>
  );
}

/**
 * Sidebar seller (desktop, lg+): rel kiri arsitektural unboxed tanpa kotak luar tebal,
 * identitas toko, CTA tambah produk, navigasi kerja bersih, dan pengalih mode pembeli.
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
  return (
    <div className="flex flex-col">
      {storeCard ? <div className="pb-4">{storeCard}</div> : null}
      {canSell ? (
        <div className="space-y-2 border-y border-border/75 py-3.5">
          <Link
            to="/seller/produk/baru"
            className="ios-press flex min-h-10 items-center justify-center gap-2 rounded-xl bg-primary px-3.5 text-sm font-semibold text-primary-foreground shadow-xs transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <PackagePlus className="size-4" aria-hidden="true" />
            Tambah produk
          </Link>
          {isReseller ? (
            <Link
              to="/seller/produk/reseller"
              className="ios-press flex min-h-10 items-center justify-between gap-2 rounded-xl border border-border/90 bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Repeat className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span className="truncate">Produk otomatis</span>
              </span>
              <span className="shrink-0 rounded-md bg-surface px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-primary">
                Reseller
              </span>
            </Link>
          ) : null}
        </div>
      ) : null}
      <nav aria-label="Navigasi seller" className="space-y-5 py-4">
        {SELLER_NAV_GROUPS.map((g) => (
          <div key={g.label}>
            <p className="px-2.5 text-[10.5px] font-semibold uppercase tracking-[0.11em] text-muted-foreground/80">
              {g.label}
            </p>
            <ul className="mt-1.5 space-y-0.5">
              {g.items.map((item) => (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    activeOptions={{ exact: item.exact ?? false }}
                    className={cn(
                      "ios-press group flex min-h-10 items-center gap-2.5 rounded-xl px-2.5 text-sm font-medium text-muted-foreground transition-colors",
                      "hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    )}
                    activeProps={{
                      className:
                        "bg-primary/[0.09] font-semibold text-foreground dark:bg-primary/[0.15]",
                      "aria-current": "page",
                    }}
                  >
                    <item.icon
                      className="size-4 shrink-0 text-current opacity-80 group-hover:opacity-100 group-aria-[current=page]:text-primary group-aria-[current=page]:opacity-100"
                      aria-hidden="true"
                      strokeWidth={1.9}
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
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-border/80 pt-3">
        <Link
          to="/dashboard"
          className="flex min-h-10 items-center gap-2 rounded-lg px-2.5 text-xs font-semibold text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeftRight className="size-3.5 shrink-0" aria-hidden="true" />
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
  return (
    <div className="flex flex-1 flex-col">
      <div className="border-b border-border/80 px-4 py-4">{storeHeader}</div>

      {canSell ? (
        <div className="space-y-2 border-b border-border/80 px-4 py-3">
          <Link
            to="/seller/produk/baru"
            onClick={onClose}
            className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <PackagePlus className="size-4" aria-hidden="true" />
            Tambah produk baru
          </Link>
          {isReseller ? (
            <Link
              to="/seller/produk/reseller"
              onClick={onClose}
              className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-border/90 bg-card px-3.5 text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Repeat className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span className="truncate">Tambah produk otomatis</span>
              </span>
              <span className="shrink-0 rounded-md bg-surface px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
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
                const count = item.badge && badges ? badges[item.badge] : 0;
                return (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      activeOptions={{ exact: item.exact ?? false }}
                      onClick={onClose}
                      className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      activeProps={{
                        className: "bg-surface-selected font-semibold text-foreground",
                        "aria-current": "page",
                      }}
                    >
                      <item.icon className="size-4 shrink-0" aria-hidden="true" />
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

      <div className="mt-auto space-y-1 border-t border-border/80 px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        {canSell && storeSlug ? (
          <Link
            to="/toko/$slug"
            params={{ slug: storeSlug }}
            onClick={onClose}
            className="flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-sm font-semibold text-primary transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ExternalLink className="size-4 shrink-0" aria-hidden="true" />
            Lihat etalase toko
          </Link>
        ) : null}
        <Link
          to="/dashboard"
          onClick={onClose}
          className="flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-sm font-medium text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeftRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          Beralih ke akun pembeli
        </Link>
        <button
          type="button"
          onClick={onSignOut}
          className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm font-medium text-destructive transition-colors hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <LogOut className="size-4 shrink-0" aria-hidden="true" />
          Keluar
        </button>
      </div>
    </div>
  );
}

const MOBILE_ITEMS: Item[] = [
  { to: "/seller", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { to: "/seller/pesanan", label: "Pesanan", icon: ReceiptText, badge: "orders" },
  {
    to: "/seller/jasa-pesanan",
    label: "Pesanan Jasa",
    icon: ClipboardList,
    badge: "serviceOrders",
  },
  { to: "/seller/produk", label: "Produk", icon: Package },
  { to: "/seller/jasa", label: "Jasa Saya", icon: BriefcaseBusiness },
  { to: "/seller/chat", label: "Chat", icon: MessageSquare, badge: "chats" },
  { to: "/seller/keuangan", label: "Saldo", icon: Wallet },
  { to: "/seller/performa", label: "Performa", icon: BarChart3 },
  { to: "/seller/pengaturan", label: "Pengaturan", icon: Settings },
];

/**
 * Navigasi rute seller untuk tablet (md..lg).
 * Menggunakan elemen <nav> dan aria-current="page" karena memindahkan rute halaman.
 */
export function SellerMobileTabs({ badges }: { badges?: SellerBadges }) {
  const navRef = useRef<HTMLElement>(null);
  useScrollEdgeFade(navRef);

  return (
    <nav
      ref={navRef}
      aria-label="Navigasi halaman seller"
      className="ebry-tab-scroller -mx-4 flex gap-1 px-4 pb-0.5 lg:hidden"
    >
      {MOBILE_ITEMS.map((item) => {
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
            <item.icon className="size-3.5 shrink-0" aria-hidden="true" />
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
