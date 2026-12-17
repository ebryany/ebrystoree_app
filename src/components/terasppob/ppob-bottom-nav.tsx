import { Link } from "@tanstack/react-router";

import {
  MetaGridIcon,
  MetaHomeIcon,
  MetaReceiptIcon,
  MetaStoreIcon,
  MetaWalletIcon,
} from "@/components/icons/meta-icons";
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
 * Full-Width Clean Bar Dark Precision SaaS x Meta Icons untuk TerasPPOB (< lg):
 * - Menempel penuh di tepi bawah layar tanpa tombol tengah menonjol
 * - 5 tab sejajar presisi (Beranda | Fitur | Top up | Riwayat | Toko)
 * - Ikon dual-state Outline <-> Solid Fill + indikator aktif non-warna di tepi atas.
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

  const activeCls = "font-bold text-[var(--ppob-select)]";
  const idleCls = "font-medium text-[var(--ppob-muted)] hover:text-[var(--ppob-text)]";

  const topIndicator = (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute top-0 left-1/2 h-[2.5px] w-6 -translate-x-1/2 rounded-b-[2px] bg-[var(--ppob-select)]"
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
            <MetaHomeIcon active={active === "hub"} className="size-[21px]" aria-hidden="true" />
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
            <MetaGridIcon active={active === "all"} className="size-[21px]" aria-hidden="true" />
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
              <MetaWalletIcon className="size-[21px]" aria-hidden="true" />
              <span className="truncate leading-none">Top up</span>
            </button>
          ) : (
            <Link
              to="/auth"
              search={{ next: "/terasppob" } as never}
              aria-label="Masuk dan Isi Saldo"
              className={cn(itemCls, idleCls)}
            >
              <MetaWalletIcon className="size-[21px]" aria-hidden="true" />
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
            <MetaReceiptIcon active={active === "history"} className="size-[21px]" aria-hidden="true" />
            <span className="truncate leading-none">Riwayat</span>
          </button>
        </li>

        <li className="min-w-0">
          <Link to="/" className={cn(itemCls, idleCls)}>
            <MetaStoreIcon className="size-[21px]" aria-hidden="true" />
            <span className="truncate leading-none">Toko</span>
          </Link>
        </li>
      </ul>
    </nav>
  );
}
