import { Link } from "@tanstack/react-router";
import { Home, LayoutGrid, Plus, ReceiptText, Store } from "lucide-react";

import { TerasMark } from "@/components/threads/teras-brand";
import { formatRupiah } from "@/lib/format";
import { cn } from "@/lib/utils";

export type PpobDesktopNavKey = "hub" | "all" | "history" | "product" | "order";

interface PpobDesktopBarProps {
  active: PpobDesktopNavKey;
  isLoggedIn: boolean;
  userBalance: number;
  balanceLoading: boolean;
  onGoHub: () => void;
  onGoAll: () => void;
  onGoHistory: () => void;
  onOpenTopup: () => void;
}

/**
 * Header mandiri frosted glass terang khusus desktop untuk TerasPPOB (menggantikan SiteHeader Marketplace).
 * Selaras dengan tema Light iOS 18 Liquid Glass TerasPPOB dengan pintu keluar 1-klik ke Ebrystore.
 */
export function PpobDesktopBar({
  active,
  isLoggedIn,
  userBalance,
  balanceLoading,
  onGoHub,
  onGoAll,
  onGoHistory,
  onOpenTopup,
}: PpobDesktopBarProps) {
  const navBtn = (isActive: boolean) =>
    cn(
      "relative inline-flex min-h-9 items-center gap-2 rounded-full px-3.5 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]",
      isActive
        ? "bg-[var(--ppob-green-tint)] font-bold text-[#0E7C71] ring-1 ring-[#0E7C71]/20"
        : "font-semibold text-[var(--ppob-muted)] hover:bg-[var(--ppob-hover)] hover:text-[var(--ppob-text)]",
    );

  return (
    <header className="ppob-glass-topbar sticky top-0 z-30 hidden lg:block">
      <div className="mx-auto flex h-16 max-w-[1220px] items-center justify-between gap-4 px-6">
        <div className="flex items-center gap-5">
          <button
            type="button"
            onClick={onGoHub}
            className="flex items-center gap-2.5 rounded-xl px-1 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
          >
            <span className="grid size-8 place-items-center rounded-[10px] bg-[#0E7C71] text-white shadow-[var(--ppob-shadow-tile)]">
              <TerasMark className="size-[18px]" />
            </span>
            <span className="leading-tight">
              <span className="block font-display text-[15px] font-bold tracking-tight text-[var(--ppob-text)]">
                TerasPPOB
              </span>
              <span className="block text-[11px] font-medium text-[var(--ppob-muted)]">
                Dompet &amp; Tagihan
              </span>
            </span>
          </button>

          <nav aria-label="Navigasi desktop TerasPPOB" className="flex items-center gap-1">
            <button
              type="button"
              onClick={onGoHub}
              aria-current={active === "hub" || active === "product" ? "page" : undefined}
              className={navBtn(active === "hub" || active === "product")}
            >
              <Home className="size-4" aria-hidden="true" />
              Beranda
            </button>
            <button
              type="button"
              onClick={onGoAll}
              aria-current={active === "all" ? "page" : undefined}
              className={navBtn(active === "all")}
            >
              <LayoutGrid className="size-4" aria-hidden="true" />
              Semua fitur
            </button>
            <button
              type="button"
              onClick={onGoHistory}
              aria-current={active === "history" || active === "order" ? "page" : undefined}
              className={navBtn(active === "history" || active === "order")}
            >
              <ReceiptText className="size-4" aria-hidden="true" />
              Riwayat
            </button>
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          {isLoggedIn ? (
            <>
              <div className="flex items-center gap-2 rounded-full border border-[var(--ppob-line)] bg-[var(--ppob-field)] px-3.5 py-1.5 text-xs">
                <span className="font-medium text-[var(--ppob-muted)]">Saldo</span>
                <span className="font-display font-bold tabular-nums text-[var(--ppob-text)]">
                  {balanceLoading ? "..." : formatRupiah(userBalance)}
                </span>
              </div>
              <button
                type="button"
                onClick={onOpenTopup}
                className="ppob-cta-btn inline-flex min-h-9 items-center gap-1.5 rounded-full px-4 text-[13px] font-bold text-white transition-transform duration-150 active:scale-95 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)] focus-visible:ring-offset-2"
              >
                <Plus className="size-4" strokeWidth={2.6} aria-hidden="true" />
                Top up
              </button>
            </>
          ) : (
            <Link
              to="/auth"
              search={{ next: "/terasppob" } as never}
              className="ppob-cta-btn inline-flex min-h-9 items-center rounded-full px-4 text-[13px] font-bold text-white transition-transform duration-150 active:scale-95 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)] focus-visible:ring-offset-2"
            >
              Masuk
            </Link>
          )}

          <Link
            to="/"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[var(--ppob-line-strong)] bg-[var(--ppob-panel)] px-3.5 text-[12.5px] font-semibold text-[var(--ppob-text)] transition-colors hover:border-[#0E7C71]/45 hover:bg-[var(--ppob-green-tint)]/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
          >
            <Store className="size-3.5 text-[#0E7C71]" aria-hidden="true" />
            Ke Ebrystore
          </Link>
        </div>
      </div>
    </header>
  );
}
