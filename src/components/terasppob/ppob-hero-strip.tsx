import type { KeyboardEvent, MutableRefObject } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Gamepad2,
  ShieldCheck,
  Smartphone,
  Tag,
  Wallet,
  Wifi,
  Zap,
} from "lucide-react";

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
    <header className="space-y-4">
      {/* Banner Fintech Editorial Ink-Teal */}
      <div className="relative overflow-hidden rounded-2xl border border-primary/20 bg-primary px-5 py-6 text-primary-foreground shadow-[var(--elev-2)] sm:px-7 sm:py-7">
        {/* Garis kontur geometris halus sebagai aksen identitas (bukan blur orb) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 hidden w-80 border-l border-primary-foreground/10 sm:block"
        />
        <div className="relative grid gap-5 lg:grid-cols-12 lg:items-center">
          <div className="space-y-3 lg:col-span-8">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-full border border-primary-foreground/20 bg-primary-foreground/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.12em]">
                TerasPPOB · Ebrystore
              </span>
              {loading ? null : serviceActive ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-primary-foreground/20 bg-primary-foreground/15 px-2.5 py-0.5 text-xs font-medium">
                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                  Sistem Aktif 24 Jam
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-primary-foreground/25 bg-primary-foreground/15 px-2.5 py-0.5 text-xs font-medium">
                  <AlertTriangle className="size-3.5" aria-hidden="true" />
                  Sedang Pemeliharaan
                </span>
              )}
            </div>

            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
                Isi Pulsa, Data &amp; Token Listrik Sekejap
              </h1>
              <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-primary-foreground/85">
                Deteksi operator otomatis, cek nama pelanggan PLN sebelum bayar, serta Serial Number
                resmi langsung ke Struk Digital &amp; WhatsApp.
              </p>
            </div>

            <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-0.5 text-xs text-primary-foreground/85">
              <li className="inline-flex items-center gap-1.5">
                <Zap className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Proses otomatis</span>
              </li>
              <li className="inline-flex items-center gap-1.5">
                <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Auto-refund bila gagal permanen</span>
              </li>
              <li className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Biaya admin Rp0</span>
              </li>
            </ul>
          </div>

          {/* Kartu Saldo / Akses Cepat */}
          <div className="lg:col-span-4">
            <div className="rounded-xl border border-primary-foreground/20 bg-primary-foreground/10 p-4 backdrop-blur-sm">
              {isLoggedIn ? (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="inline-flex items-center gap-1.5 text-xs font-medium text-primary-foreground/80">
                      <Wallet className="size-3.5" aria-hidden="true" />
                      Saldo Ebrystore
                    </p>
                    <p className="mt-1 truncate font-display text-xl font-bold tabular-nums">
                      {formatRupiah(userBalance)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-primary-foreground/75">
                      Bayar 1-klik tanpa pindah aplikasi
                    </p>
                  </div>
                  <Button
                    asChild
                    size="sm"
                    variant="secondary"
                    className="min-h-10 shrink-0 gap-1 rounded-lg bg-primary-foreground text-primary hover:bg-primary-foreground/90"
                  >
                    <Link to="/dashboard/saldo">
                      Isi Saldo
                      <ArrowUpRight className="size-3.5" aria-hidden="true" />
                    </Link>
                  </Button>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold">Bayar Instan dengan Akun</p>
                    <p className="mt-0.5 text-xs text-primary-foreground/80">
                      Masuk untuk bayar via Saldo, QRIS, &amp; simpan riwayat SN.
                    </p>
                  </div>
                  <Button
                    asChild
                    size="sm"
                    variant="secondary"
                    className="min-h-10 shrink-0 rounded-lg bg-primary-foreground text-primary hover:bg-primary-foreground/90"
                  >
                    <Link to="/auth" search={{ next: "/terasppob" } as never}>
                      Masuk
                    </Link>
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Service Category Dock: single-row scrollable accessible tablist (modern-web-guidance: tabs) */}
      <nav aria-label="Pilih kategori TerasPPOB" className="border-b border-border/80">
        <div
          role="tablist"
          aria-label="Kategori layanan TerasPPOB"
          className="-mb-px flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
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
                  "ios-press inline-flex min-h-[48px] shrink-0 items-center gap-2 border-b-2 px-3.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  selected
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid size-7 shrink-0 place-items-center rounded-lg transition-colors",
                    selected
                      ? "bg-primary text-primary-foreground"
                      : "bg-surface text-muted-foreground",
                  )}
                >
                  <Icon className="size-4" />
                </span>
                <span>{group.shortLabel}</span>
                {count > 0 ? (
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums",
                      selected
                        ? "bg-primary/12 text-primary"
                        : "bg-muted text-muted-foreground",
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
