import { Link, useRouterState } from "@tanstack/react-router";
import { motion, useReducedMotion } from "motion/react";

import {
  MetaArrowRightIcon,
  MetaBriefcaseIcon,
  MetaChatIcon,
  MetaHomeIcon,
  MetaPackageIcon,
  MetaPlusCircleIcon,
  MetaReceiptIcon,
  MetaRepostIcon,
  MetaSettingsIcon,
  MetaStoreIcon,
  MetaWalletIcon,
  type MetaIconComponent,
} from "@/components/icons/meta-icons";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { SellerBadges } from "@/hooks/use-seller-badges";
import { cn } from "@/lib/utils";

type SellerDockKey = "store" | "orders" | "products" | "chat" | "wallet";

type DockSlot = {
  key: SellerDockKey;
  to: string;
  label: string;
  exact?: boolean;
  match?: string[];
  badge?: number;
  icon: MetaIconComponent;
};

function isSlotActive(slot: { to: string; exact?: boolean; match?: string[] }, pathname: string) {
  const under = (p: string) => pathname === p || pathname.startsWith(`${p}/`);
  if (slot.exact ? pathname === slot.to || pathname === `${slot.to}/` : under(slot.to)) {
    return true;
  }
  return Boolean(slot.match?.some(under));
}

/**
 * Bottom navbar Dark Precision SaaS khusus Dashboard Seller untuk mobile (`< md`):
 * - 5 tab berlabel jelas dengan ikon Meta dual-state (outline saat idle, solid fill saat aktif)
 * - Indikator pil aktif bergeser halus dengan dukungan prefers-reduced-motion
 * - Aman terhadap notch / gesture bar via env(safe-area-inset-bottom)
 */
export function SellerBottomNav({
  hasActiveStore,
  badges,
}: {
  hasActiveStore: boolean;
  badges?: SellerBadges;
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const reduced = useReducedMotion();

  if (!hasActiveStore) {
    const onboardingSlots = [
      { to: "/dashboard", label: "Beranda", icon: MetaHomeIcon, exact: true },
      { to: "/seller", label: "Toko", icon: MetaStoreIcon, exact: true },
      { to: "/dashboard/pengaturan", label: "Akun", icon: MetaSettingsIcon },
    ];
    return (
      <nav
        aria-label="Navigasi toko"
        className="seller-bottom-dock fixed inset-x-0 bottom-0 z-40 border-t border-border pb-[max(0.3rem,env(safe-area-inset-bottom,0px))] pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)] md:hidden"
      >
        <ul className="mx-auto grid h-[58px] max-w-md grid-cols-3 items-center px-2">
          {onboardingSlots.map((item) => {
            const active = isSlotActive(item, pathname);
            return (
              <li key={item.to} className="min-w-0">
                <Link
                  to={item.to}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "ios-press relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "text-foreground dark:text-primary"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <item.icon active={active} className="size-[21px] shrink-0" aria-hidden="true" />
                  <span
                    className={cn(
                      "truncate text-[10.5px] leading-tight",
                      active ? "font-semibold text-foreground" : "font-medium",
                    )}
                  >
                    {item.label}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    );
  }

  const orderBadge = (badges?.orders ?? 0) + (badges?.serviceOrders ?? 0);
  const chatBadge = badges?.chats ?? 0;

  const slots: DockSlot[] = [
    { key: "store", to: "/seller", label: "Toko", exact: true, icon: MetaStoreIcon },
    {
      key: "orders",
      to: "/seller/pesanan",
      label: "Pesanan",
      match: ["/seller/jasa-pesanan"],
      badge: orderBadge,
      icon: MetaReceiptIcon,
    },
    {
      key: "products",
      to: "/seller/produk",
      label: "Produk",
      match: ["/seller/jasa"],
      icon: MetaPackageIcon,
    },
    {
      key: "chat",
      to: "/seller/chat",
      label: "Chat",
      badge: chatBadge,
      icon: MetaChatIcon,
    },
    {
      key: "wallet",
      to: "/seller/keuangan",
      label: "Saldo",
      match: ["/seller/performa", "/seller/pengaturan"],
      icon: MetaWalletIcon,
    },
  ];

  return (
    <nav
      aria-label="Navigasi toko"
      className="seller-bottom-dock fixed inset-x-0 bottom-0 z-40 border-t border-border pb-[max(0.3rem,env(safe-area-inset-bottom,0px))] pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)] md:hidden"
    >
      <ul className="mx-auto grid h-[60px] max-w-lg grid-cols-5 items-center px-1.5">
        {slots.map((slot) => {
          const active = isSlotActive(slot, pathname);
          const count = slot.badge ?? 0;
          return (
            <li key={slot.key} className="min-w-0">
              <Link
                to={slot.to}
                aria-current={active ? "page" : undefined}
                aria-label={count > 0 ? `${slot.label}, ${count} perlu tindakan` : slot.label}
                className={cn(
                  "ios-press relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "text-foreground dark:text-primary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {active ? (
                  reduced ? (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-1.5 inset-y-1 rounded-2xl bg-secondary dark:bg-[var(--precision-lime-soft)]"
                    />
                  ) : (
                    <motion.span
                      layoutId="seller-bottom-active-pill"
                      aria-hidden="true"
                      transition={{ type: "spring", stiffness: 460, damping: 34, mass: 0.7 }}
                      className="pointer-events-none absolute inset-x-1.5 inset-y-1 rounded-2xl bg-secondary dark:bg-[var(--precision-lime-soft)]"
                    />
                  )
                ) : null}

                <span className="relative z-10 flex items-center justify-center">
                  <slot.icon active={active} className="size-[21px] shrink-0" aria-hidden="true" />
                  {count > 0 ? (
                    <span className="absolute -right-2.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[9.5px] font-bold leading-none tabular-nums text-destructive-foreground ring-2 ring-background">
                      {count > 99 ? "99+" : count}
                    </span>
                  ) : null}
                </span>

                <span
                  className={cn(
                    "relative z-10 max-w-full truncate text-[10.5px] leading-tight tracking-[-0.01em]",
                    active ? "font-semibold text-foreground" : "font-medium",
                  )}
                >
                  {slot.label}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/**
 * Sheet aksi cepat `+ Jual` untuk seller aktif (bisa dipanggil dari bar mobile
 * maupun tombol cepat) agar penambahan produk manual, produk otomatis reseller,
 * dan layanan jasa terasa cepat dan selalu 1 sentuhan.
 */
export function SellerQuickCreateSheet({
  open,
  onOpenChange,
  isReseller,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isReseller: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="home-precision top-auto bottom-0 left-1/2 max-w-md -translate-x-1/2 translate-y-0 rounded-t-3xl rounded-b-none border-x-0 border-b-0 bg-card p-5 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2 sm:rounded-2xl sm:border">
        <div
          aria-hidden="true"
          className="mx-auto mb-1 h-1 w-10 rounded-full bg-border sm:hidden"
        />
        <DialogHeader className="text-left">
          <DialogTitle className="font-display text-lg font-semibold tracking-[-0.025em] text-foreground">
            Mau tambahkan apa ke toko?
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed text-muted-foreground">
            Pilih jenis katalog yang ingin Anda buat sekarang.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-2 space-y-2.5">
          {isReseller ? (
            <Link
              to="/seller/produk/reseller"
              onClick={() => onOpenChange(false)}
              className="ios-press group flex min-h-[70px] items-center gap-3.5 rounded-2xl border border-border bg-[var(--precision-lime-soft)]/55 p-3.5 text-left transition-colors hover:bg-[var(--precision-lime-soft)]/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-[var(--precision-lime-soft)]"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground">
                <MetaRepostIcon className="size-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-foreground">
                  <span>Tambah Produk Otomatis</span>
                  <span className="rounded-full bg-card px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--precision-lime-text)] ring-1 ring-border">
                    Reseller
                  </span>
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  Impor dari katalog siap jual, stok dan kirim otomatis.
                </span>
              </span>
              <MetaArrowRightIcon
                className="size-4 shrink-0 text-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
                aria-hidden="true"
              />
            </Link>
          ) : null}

          <Link
            to="/seller/produk/baru"
            onClick={() => onOpenChange(false)}
            className="ios-press group flex min-h-[70px] items-center gap-3.5 rounded-2xl border border-border bg-card p-3.5 text-left transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-surface text-foreground ring-1 ring-border">
              <MetaPlusCircleIcon className="size-5" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-foreground">
                Produk Digital Manual
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Unggah berkas, template, akun, atau kode stok sendiri.
              </span>
            </span>
            <MetaArrowRightIcon
              className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none"
              aria-hidden="true"
            />
          </Link>

          <Link
            to="/seller/jasa"
            onClick={() => onOpenChange(false)}
            className="ios-press group flex min-h-[70px] items-center gap-3.5 rounded-2xl border border-border bg-card p-3.5 text-left transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-surface text-foreground ring-1 ring-border">
              <MetaBriefcaseIcon className="size-5" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-foreground">
                Layanan &amp; Jasa
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Buat penawaran jasa custom dengan perlindungan escrow.
              </span>
            </span>
            <MetaArrowRightIcon
              className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none"
              aria-hidden="true"
            />
          </Link>
        </div>

        <div className="mt-1 border-t border-border pt-3">
          <Link
            to="/seller/produk"
            onClick={() => onOpenChange(false)}
            className="flex min-h-11 items-center justify-between rounded-xl px-2 text-xs font-semibold text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex items-center gap-2">
              <MetaPackageIcon className="size-4" aria-hidden="true" />
              Kelola semua katalog produk
            </span>
            <MetaArrowRightIcon className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      </DialogContent>
    </Dialog>
  );
}
