import { Link } from "@tanstack/react-router";
import { Home, LayoutGrid, Plus, ReceiptText } from "@/components/icons/lucide-compat";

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
 * Toolbar navigasi internal TerasPPOB khusus desktop (ditempatkan rapi di bawah navbar global Ebrystore
 * tanpa sticky bertumpuk). Menyediakan perpindahan cepat Beranda / Semua fitur / Riwayat serta akses Top up.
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
        ? "bg-[var(--ppob-green-tint)] font-bold text-[#111418] ring-1 ring-[#111418]/20"
        : "font-semibold text-[var(--ppob-muted)] hover:bg-[var(--ppob-hover)] hover:text-[var(--ppob-text)]",
    );

  return (
    <div className="ppob-surface-panel mb-5 hidden items-center justify-between gap-4 rounded-[20px] px-4 py-2.5 lg:flex">
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={onGoHub}
          className="flex items-center gap-2 rounded-xl px-1 py-0.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
        >
          <span className="grid size-7 place-items-center rounded-[9px] bg-[#111418] text-white shadow-[0_2px_6px_rgba(17,20,24,0.22)]">
            <TerasMark className="size-[15px]" />
          </span>
          <span className="font-display text-[14.5px] font-bold tracking-tight text-[var(--ppob-text)]">
            TerasPPOB
          </span>
        </button>

        <span aria-hidden="true" className="h-5 w-px bg-[var(--ppob-line)]" />

        <nav aria-label="Navigasi internal TerasPPOB" className="flex items-center gap-1">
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
      </div>
    </div>
  );
}
