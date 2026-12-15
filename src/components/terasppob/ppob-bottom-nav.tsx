import { Link } from "@tanstack/react-router";
import { Home, LayoutGrid, ReceiptText, Store, Wallet } from "lucide-react";

import { cn } from "@/lib/utils";

interface PpobBottomNavProps {
  active: "hub" | "all" | "history";
  isLoggedIn: boolean;
  onGoHub: () => void;
  onGoAll: () => void;
  onGoHistory: () => void;
  onOpenTopup: () => void;
}

/**
 * Full-Width Clean Glass Bottom Navbar ala GoPay / iOS modern untuk TerasPPOB (< lg):
 * - Menempel penuh di tepi bawah layar tanpa tombol tengah menonjol
 * - 5 tab sejajar presisi (Beranda | Fitur | Top up | Riwayat | Toko)
 * - Indikator aktif non-warna berupa garis tipis monokrom hitam (#111418) di tepi atas + bobot tebal.
 */
export function PpobBottomNav({
  active,
  isLoggedIn,
  onGoHub,
  onGoAll,
  onGoHistory,
  onOpenTopup,
}: PpobBottomNavProps) {
  const itemCls =
    "relative flex min-h-[56px] w-full flex-col items-center justify-center gap-1 px-1 pt-1.5 pb-1 text-[10.5px] leading-tight transition-colors active:scale-[0.96] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ppob-select)]";

  const activeCls = "font-bold text-[#111418]";
  const idleCls = "font-medium text-[var(--ppob-muted)] hover:text-[var(--ppob-text)]";

  const topIndicator = (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute top-0 left-1/2 h-[2.5px] w-6 -translate-x-1/2 rounded-b-[2px] bg-[#111418]"
    />
  );

  return (
    <nav
      aria-label="Navigasi TerasPPOB"
      className="ppob-glass-bottomnav fixed inset-x-0 bottom-0 z-40 pb-[max(0.375rem,env(safe-area-inset-bottom))] lg:hidden"
    >
      <ul role="list" className="grid h-[58px] grid-cols-5 items-stretch px-1">
        <li className="min-w-0">
          <button
            type="button"
            onClick={onGoHub}
            aria-current={active === "hub" ? "page" : undefined}
            className={cn(itemCls, active === "hub" ? activeCls : idleCls)}
          >
            {active === "hub" ? topIndicator : null}
            <Home
              className="size-[21px]"
              strokeWidth={active === "hub" ? 2.25 : 1.8}
              aria-hidden="true"
            />
            <span className="truncate leading-none">Beranda</span>
          </button>
        </li>

        <li className="min-w-0">
          <button
            type="button"
            onClick={onGoAll}
            aria-current={active === "all" ? "page" : undefined}
            className={cn(itemCls, active === "all" ? activeCls : idleCls)}
          >
            {active === "all" ? topIndicator : null}
            <LayoutGrid
              className="size-[21px]"
              strokeWidth={active === "all" ? 2.25 : 1.8}
              aria-hidden="true"
            />
            <span className="truncate leading-none">Fitur</span>
          </button>
        </li>

        <li className="min-w-0">
          {isLoggedIn ? (
            <button
              type="button"
              onClick={onOpenTopup}
              aria-label="Isi Saldo Ebrystore"
              className={cn(itemCls, idleCls)}
            >
              <Wallet className="size-[21px]" strokeWidth={1.85} aria-hidden="true" />
              <span className="truncate leading-none">Top up</span>
            </button>
          ) : (
            <Link
              to="/auth"
              search={{ next: "/terasppob" } as never}
              aria-label="Masuk dan Isi Saldo"
              className={cn(itemCls, idleCls)}
            >
              <Wallet className="size-[21px]" strokeWidth={1.85} aria-hidden="true" />
              <span className="truncate leading-none">Top up</span>
            </Link>
          )}
        </li>

        <li className="min-w-0">
          <button
            type="button"
            onClick={onGoHistory}
            aria-current={active === "history" ? "page" : undefined}
            className={cn(itemCls, active === "history" ? activeCls : idleCls)}
          >
            {active === "history" ? topIndicator : null}
            <ReceiptText
              className="size-[21px]"
              strokeWidth={active === "history" ? 2.25 : 1.8}
              aria-hidden="true"
            />
            <span className="truncate leading-none">Riwayat</span>
          </button>
        </li>

        <li className="min-w-0">
          <Link to="/" className={cn(itemCls, idleCls)}>
            <Store className="size-[21px]" strokeWidth={1.8} aria-hidden="true" />
            <span className="truncate leading-none">Toko</span>
          </Link>
        </li>
      </ul>
    </nav>
  );
}
