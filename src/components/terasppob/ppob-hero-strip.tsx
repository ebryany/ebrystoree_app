import type { KeyboardEvent, MutableRefObject } from "react";
import { Link } from "@tanstack/react-router";
import { Gamepad2, Smartphone, Tag, Wallet, Wifi, Zap } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatRupiah } from "@/lib/format";
import { PPOB_GROUPS, type PpobGroupKey } from "@/lib/terasppob";
import { cn } from "@/lib/utils";

const GROUP_ICONS: Record<PpobGroupKey, typeof Smartphone> = {
  pulsa: Smartphone,
  data: Wifi,
  pln: Zap,
  ewallet: Wallet,
  games: Gamepad2,
  lainnya: Tag,
};

interface PpobHeroStripProps {
  loading: boolean;
  serviceActive: boolean;
  isLoggedIn: boolean;
  userBalance: number;
  activeGroup: PpobGroupKey;
  groupCounts: Record<PpobGroupKey, number>;
  tabRefs: MutableRefObject<Record<string, HTMLButtonElement | null>>;
  onSelectGroup: (group: PpobGroupKey) => void;
  onTabKeyDown: (e: KeyboardEvent<HTMLButtonElement>, idx: number) => void;
}

export function PpobHeroStrip({
  loading,
  serviceActive,
  isLoggedIn,
  userBalance,
  activeGroup,
  groupCounts,
  tabRefs,
  onSelectGroup,
  onTabKeyDown,
}: PpobHeroStripProps) {
  return (
    <header className="w-full min-w-0 space-y-3.5 sm:space-y-5">
      {/* Masthead terbuka di atas kanvas; ringkas 1 baris di mobile agar langsung ke transaksi */}
      <div className="min-w-0 space-y-2.5 sm:space-y-3">
        <nav
          aria-label="Breadcrumb"
          className="hidden flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground sm:flex sm:text-sm"
        >
          <Link
            to="/"
            className="inline-flex min-h-9 items-center rounded-md transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Beranda
          </Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page" className="text-foreground">
            TerasPPOB
          </span>
        </nav>

        <div className="flex items-center justify-between gap-3 md:items-end">
          <div className="min-w-0">
            <h1 className="font-display text-xl font-semibold leading-tight tracking-[-0.03em] text-foreground sm:text-[clamp(1.65rem,1.25rem+1.6vw,2.35rem)] sm:leading-[1.08] sm:tracking-[-0.035em]">
              TerasPPOB
            </h1>
            <p className="mt-1.5 hidden max-w-xl text-sm leading-relaxed text-muted-foreground sm:block sm:text-base">
              Isi pulsa, paket data, token PLN, dan saldo e-wallet langsung ke operator tanpa biaya
              admin.
            </p>
            {!loading && !serviceActive ? (
              <p className="mt-1 text-xs font-medium text-warning-foreground dark:text-warning">
                Transaksi sedang dijeda sementara untuk pemeliharaan.
              </p>
            ) : null}
          </div>

          {/* Pill Saldo ringkas satu baris khusus mobile (< md) */}
          <div className="shrink-0 md:hidden">
            {isLoggedIn ? (
              <Link
                to="/dashboard/saldo"
                aria-label={`Saldo Ebrystore ${formatRupiah(userBalance)}, ketuk untuk isi saldo`}
                className="inline-flex min-h-11 items-center gap-2 rounded-control border border-border bg-card px-3 py-1.5 transition-colors hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Wallet className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="font-display text-sm font-semibold tabular-nums text-foreground">
                  {formatRupiah(userBalance)}
                </span>
                <span className="h-3.5 w-px bg-border" aria-hidden="true" />
                <span className="text-xs font-semibold text-primary">Isi</span>
              </Link>
            ) : (
              <Button
                asChild
                size="sm"
                variant="outline"
                className="min-h-11 shrink-0 rounded-control border-border/90 bg-card px-3.5 shadow-none hover:bg-surface"
              >
                <Link to="/auth" search={{ next: "/terasppob" } as never}>
                  Masuk
                </Link>
              </Button>
            )}
          </div>

          {/* Bilah Saldo Ebrystore datar untuk tablet/desktop (md+) */}
          <div className="hidden items-center justify-between gap-4 rounded-xl border border-border bg-card px-4 py-3 md:flex md:min-w-[270px]">
            {isLoggedIn ? (
              <>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Saldo Ebrystore</p>
                  <p className="mt-0.5 truncate font-display text-lg font-semibold tabular-nums text-foreground">
                    {formatRupiah(userBalance)}
                  </p>
                </div>
                <Button
                  asChild
                  size="sm"
                  variant="outline"
                  className="min-h-10 shrink-0 rounded-control border-border/90 bg-transparent shadow-none hover:bg-surface"
                >
                  <Link to="/dashboard/saldo">Isi saldo</Link>
                </Button>
              </>
            ) : (
              <>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-foreground">Bayar lewat akun</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Pakai Saldo, QRIS, dan simpan riwayat SN.
                  </p>
                </div>
                <Button
                  asChild
                  size="sm"
                  variant="outline"
                  className="min-h-10 shrink-0 rounded-control border-border/90 bg-transparent shadow-none hover:bg-surface"
                >
                  <Link to="/auth" search={{ next: "/terasppob" } as never}>
                    Masuk
                  </Link>
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Tab kategori layanan 1 baris geser horizontal yang aman dari overflow */}
      <nav aria-label="Pilih kategori TerasPPOB" className="w-full min-w-0 border-b border-border/80">
        <div
          role="tablist"
          aria-label="Kategori layanan TerasPPOB"
          className="-mb-px flex w-full min-w-0 snap-x snap-proximity gap-0.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:gap-1"
        >
          {PPOB_GROUPS.map((group, idx) => {
            const selected = activeGroup === group.key;
            const Icon = GROUP_ICONS[group.key];
            const count = groupCounts[group.key];

            return (
              <button
                key={group.key}
                ref={(el) => {
                  tabRefs.current[group.key] = el;
                }}
                id={`ppob-tab-${group.key}`}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => onSelectGroup(group.key)}
                onKeyDown={(e) => onTabKeyDown(e, idx)}
                className={cn(
                  "inline-flex min-h-11 snap-start shrink-0 items-center gap-1.5 border-b-2 px-2.5 py-2 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[46px] sm:gap-2 sm:px-3.5 sm:text-sm",
                  selected
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
                )}
              >
                <Icon
                  className={cn(
                    "size-4 shrink-0",
                    selected ? "text-primary" : "text-muted-foreground",
                  )}
                  aria-hidden="true"
                />
                <span>{group.shortLabel}</span>
                {count > 0 ? (
                  <span
                    className={cn(
                      "font-mono text-[11px] tabular-nums",
                      selected ? "text-primary" : "text-muted-foreground/80",
                    )}
                  >
                    {count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </nav>
    </header>
  );
}
