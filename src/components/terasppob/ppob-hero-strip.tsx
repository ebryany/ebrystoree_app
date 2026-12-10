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
    <header className="space-y-6">
      {/* Masthead terbuka di atas kanvas (selaras dengan /produk, /bantuan, /artikel) */}
      <div className="space-y-3">
        <nav
          aria-label="Breadcrumb"
          className="flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground sm:text-sm"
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

        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0">
            <h1 className="font-display text-[clamp(1.75rem,1.25rem+1.8vw,2.5rem)] font-semibold leading-[1.08] tracking-[-0.035em] text-foreground">
              TerasPPOB
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
              Isi pulsa, paket data, token PLN, dan saldo e-wallet langsung ke operator tanpa biaya
              admin.
            </p>
            {!loading && !serviceActive ? (
              <p className="mt-1.5 text-xs font-medium text-warning-foreground dark:text-warning">
                Transaksi sedang dijeda sementara untuk pemeliharaan.
              </p>
            ) : null}
          </div>

          {/* Bilah Saldo Ebrystore datar tanpa kartu bertumpuk */}
          <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-card px-4 py-3 md:min-w-[270px]">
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

      {/* Tab kategori layanan satu baris yang bisa digeser horizontal */}
      <nav aria-label="Pilih kategori TerasPPOB" className="border-b border-border/80">
        <div
          role="tablist"
          aria-label="Kategori layanan TerasPPOB"
          className="-mb-px flex gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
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
                  "inline-flex min-h-[46px] shrink-0 items-center gap-2 border-b-2 px-3.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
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
