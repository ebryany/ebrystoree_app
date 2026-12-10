import { Link } from "@tanstack/react-router";
import { Home, LayoutGrid, Plus, ReceiptText, Store } from "lucide-react";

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
 * Navigasi bawah 5 slot bergaya GoPay dengan tombol tengah bulat menonjol (Top up Saldo)
 * khusus viewport mobile (< lg) pada layar Beranda, Semua Fitur, dan Riwayat TerasPPOB.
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
    "flex min-h-14 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ppob-select)]";

  return (
    <nav
      aria-label="Navigasi TerasPPOB"
      className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-[var(--ppob-line)] bg-[#16191D] shadow-[0_-4px_20px_oklch(0_0_0/45%)] lg:hidden"
    >
      <ul role="list" className="grid grid-cols-5 items-end">
        <li className="min-w-0">
          <button
            type="button"
            onClick={onGoHub}
            aria-current={active === "hub" ? "page" : undefined}
            className={cn(
              itemCls,
              "w-full",
              active === "hub" ? "text-[#38BDF8]" : "text-[var(--ppob-muted)] hover:text-[var(--ppob-text)]",
            )}
          >
            <Home
              className="size-5"
              strokeWidth={active === "hub" ? 2.3 : 1.8}
              fill={active === "hub" ? "currentColor" : "none"}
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
            className={cn(
              itemCls,
              "w-full",
              active === "all" ? "text-[#38BDF8]" : "text-[var(--ppob-muted)] hover:text-[var(--ppob-text)]",
            )}
          >
            <LayoutGrid
              className="size-5"
              strokeWidth={active === "all" ? 2.3 : 1.8}
              aria-hidden="true"
            />
            <span className="truncate leading-none">Fitur</span>
          </button>
        </li>

        {/* Tombol Tengah Bulat Menonjol (signature GoPay center FAB) */}
        <li className="flex min-w-0 flex-col items-center justify-end pb-1.5">
          {isLoggedIn ? (
            <button
              type="button"
              onClick={onOpenTopup}
              aria-label="Isi Saldo Ebrystore"
              className="group flex flex-col items-center focus-visible:outline-none"
            >
              <span
                className="-mt-6 grid size-[54px] place-items-center rounded-full text-white ring-[5px] ring-[#16191D] transition-transform duration-150 group-active:scale-95 group-focus-visible:ring-[var(--ppob-select)]"
                style={{ background: "var(--ppob-fab-grad)", boxShadow: "var(--ppob-shadow-fab)" }}
              >
                <Plus className="size-6" strokeWidth={2.6} aria-hidden="true" />
              </span>
              <span className="mt-1 text-[11px] font-medium leading-none text-[var(--ppob-text)]">
                Top up
              </span>
            </button>
          ) : (
            <Link
              to="/auth"
              search={{ next: "/terasppob" } as never}
              aria-label="Masuk dan Isi Saldo"
              className="group flex flex-col items-center focus-visible:outline-none"
            >
              <span
                className="-mt-6 grid size-[54px] place-items-center rounded-full text-white ring-[5px] ring-[#16191D] transition-transform duration-150 group-active:scale-95 group-focus-visible:ring-[var(--ppob-select)]"
                style={{ background: "var(--ppob-fab-grad)", boxShadow: "var(--ppob-shadow-fab)" }}
              >
                <Plus className="size-6" strokeWidth={2.6} aria-hidden="true" />
              </span>
              <span className="mt-1 text-[11px] font-medium leading-none text-[var(--ppob-text)]">
                Top up
              </span>
            </Link>
          )}
        </li>

        <li className="min-w-0">
          <button
            type="button"
            onClick={onGoHistory}
            aria-current={active === "history" ? "page" : undefined}
            className={cn(
              itemCls,
              "w-full",
              active === "history"
                ? "text-[#38BDF8]"
                : "text-[var(--ppob-muted)] hover:text-[var(--ppob-text)]",
            )}
          >
            <ReceiptText
              className="size-5"
              strokeWidth={active === "history" ? 2.3 : 1.8}
              aria-hidden="true"
            />
            <span className="truncate leading-none">Riwayat</span>
          </button>
        </li>

        <li className="min-w-0">
          <Link
            to="/"
            className={cn(itemCls, "text-[var(--ppob-muted)] hover:text-[var(--ppob-text)]")}
          >
            <Store className="size-5" strokeWidth={1.8} aria-hidden="true" />
            <span className="truncate leading-none">Toko</span>
          </Link>
        </li>
      </ul>
    </nav>
  );
}
