import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ChevronRight,
  Eye,
  EyeOff,
  History,
  PlusCircle,
  ReceiptText,
  ShieldCheck,
  Tag,
} from "lucide-react";

import { formatPpobTargetPreview, type PpobGroupKey, type PpobResellerContext } from "@/lib/terasppob";
import { cn } from "@/lib/utils";
import { OperatorBadge, PPOB_GROUP_ICONS, PPOB_UTILITY_ICONS, PpobIllustration } from "./ppob-icons";

const HUB_TILES: Array<{ key: PpobGroupKey; label: string }> = [
  { key: "pulsa", label: "Pulsa" },
  { key: "data", label: "Paket Data" },
  { key: "pln", label: "Token PLN" },
  { key: "ewallet", label: "E-Wallet" },
  { key: "games", label: "Top up Game" },
  { key: "lainnya", label: "Voucher" },
];

export interface PpobRecentShortcut {
  group: PpobGroupKey;
  value: string;
  brand: string;
}

interface PpobHubProps {
  loading: boolean;
  serviceActive: boolean;
  isLoggedIn: boolean;
  userBalance: number;
  balanceLoading: boolean;
  groupCounts: Record<PpobGroupKey, number>;
  groupDeals: Record<PpobGroupKey, boolean>;
  reseller: PpobResellerContext | null;
  recentShortcuts: PpobRecentShortcut[];
  onOpenGroup: (group: PpobGroupKey, prefill?: string) => void;
}

const tileIconBox =
  "relative grid aspect-square w-full max-w-[4.5rem] place-items-center rounded-2xl border border-[var(--ppob-line)] bg-[var(--ppob-card)] transition-transform duration-150 group-active:scale-95 motion-reduce:transition-none motion-reduce:group-active:scale-100";
const tileLabel =
  "mt-1.5 line-clamp-2 text-center text-[13px] font-medium leading-tight text-[var(--ppob-text)]";

export function PpobHub({
  loading,
  serviceActive,
  isLoggedIn,
  userBalance,
  balanceLoading,
  groupCounts,
  groupDeals,
  reseller,
  recentShortcuts,
  onOpenGroup,
}: PpobHubProps) {
  const [hideBalance, setHideBalance] = useState(false);
  const nextAuth = { next: "/terasppob" } as never;

  return (
    <div className="ppob-screen-back space-y-4">
      {/* Header Saldo */}
      <section
        aria-labelledby="ppob-hub-title"
        className="ppob-hero relative overflow-hidden rounded-3xl px-5 pb-4 pt-4 text-white sm:px-7 sm:pb-5 sm:pt-6"
      >
        <div className="flex items-center justify-between gap-3">
          <h1
            id="ppob-hub-title"
            className="inline-flex items-center gap-2 font-display text-[15px] font-semibold tracking-tight"
          >
            <span className="grid size-6 place-items-center rounded-md bg-white/15">
              <ReceiptText className="size-3.5" aria-hidden="true" />
            </span>
            TerasPPOB
          </h1>
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium",
              serviceActive || loading
                ? "border-white/15 bg-black/20 text-white/90"
                : "border-[var(--ppob-deal)]/50 bg-black/30 text-[var(--ppob-deal)]",
            )}
          >
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            {serviceActive || loading ? "Refund otomatis bila gagal" : "Transaksi dijeda sementara"}
          </span>
        </div>

        <div className="mt-4 flex items-end justify-between gap-4">
          {isLoggedIn ? (
            <div className="min-w-0">
              <p className="text-xs text-white/75">Saldo Ebrystore</p>
              <div className="mt-1 flex items-center gap-2">
                <p className="flex items-start gap-1 font-display tabular-nums">
                  <span className="mt-1 text-sm font-semibold">Rp</span>
                  <span className="text-[2.25rem] font-bold leading-none sm:text-[2.6rem]">
                    {balanceLoading ? (
                      <span className="inline-block h-8 w-24 animate-pulse rounded-md bg-white/15 align-middle" />
                    ) : hideBalance ? (
                      "\u2022\u2022\u2022\u2022"
                    ) : (
                      userBalance.toLocaleString("id-ID")
                    )}
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() => setHideBalance((v) => !v)}
                  aria-label={hideBalance ? "Tampilkan saldo" : "Sembunyikan saldo"}
                  aria-pressed={hideBalance}
                  className="grid size-9 place-items-center rounded-full text-white/85 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                >
                  {hideBalance ? (
                    <EyeOff className="size-4" aria-hidden="true" />
                  ) : (
                    <Eye className="size-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          ) : (
            <div className="min-w-0">
              <p className="font-display text-xl font-semibold leading-tight">Masuk untuk bayar 1 ketuk</p>
              <p className="mt-1 max-w-[22ch] text-xs text-white/75">
                Pakai Saldo atau QRIS, riwayat dan SN tersimpan di akunmu.
              </p>
            </div>
          )}

          <div className="flex shrink-0 flex-col gap-2">
            {isLoggedIn ? (
              <>
                <Link
                  to="/dashboard/saldo"
                  className="flex min-h-12 min-w-[6.25rem] flex-col items-center justify-center gap-0.5 rounded-2xl border border-white/15 bg-black/20 px-3 text-xs font-medium text-white transition-colors hover:bg-black/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                >
                  <PlusCircle className="size-4" aria-hidden="true" />
                  Isi saldo
                </Link>
                <Link
                  to="/dashboard/pesanan"
                  search={{ filter: "all" }}
                  className="flex min-h-12 min-w-[6.25rem] flex-col items-center justify-center gap-0.5 rounded-2xl border border-white/15 bg-black/20 px-3 text-xs font-medium text-white transition-colors hover:bg-black/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                >
                  <History className="size-4" aria-hidden="true" />
                  Riwayat
                </Link>
              </>
            ) : (
              <Link
                to="/auth"
                search={nextAuth}
                className="flex min-h-12 min-w-[6.25rem] items-center justify-center rounded-2xl bg-white px-4 text-sm font-semibold text-[oklch(0.3_0.06_203)] transition-colors hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              >
                Masuk
              </Link>
            )}
          </div>
        </div>

        {/* Pil info nyata (bukan promo palsu) */}
        <div className="-mx-1 mt-4 flex gap-2 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {reseller?.enabled ? (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/15 bg-black/25 px-3 py-1.5 text-xs font-medium">
              <Tag className="size-3.5" aria-hidden="true" />
              Harga Reseller {reseller.tier.toUpperCase()} aktif
            </span>
          ) : null}
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/15 bg-black/25 px-3 py-1.5 text-xs font-medium">
            Biaya admin Rp0
          </span>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/15 bg-black/25 px-3 py-1.5 text-xs font-medium">
            SN dan token dikirim ke WhatsApp
          </span>
        </div>
      </section>

      {/* Grid Fitur */}
      <section
        aria-label="Layanan TerasPPOB"
        className="rounded-3xl border border-[var(--ppob-line)] bg-[var(--ppob-panel)] px-3 py-4 sm:px-5 sm:py-5"
      >
        <ul role="list" className="grid grid-cols-4 gap-x-2 gap-y-4 md:grid-cols-8">
          {HUB_TILES.map((tile) => {
            const count = groupCounts[tile.key];
            const disabled = !loading && count === 0;
            const showDeal = !disabled && groupDeals[tile.key];
            return (
              <li key={tile.key} className="min-w-0">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onOpenGroup(tile.key)}
                  aria-label={disabled ? `${tile.label}, segera hadir` : tile.label}
                  className="group flex w-full flex-col items-center rounded-2xl p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)] disabled:cursor-not-allowed"
                >
                  <span className={cn(tileIconBox, disabled && "opacity-45")}>
                    <PpobIllustration src={PPOB_GROUP_ICONS[tile.key]} className="size-[78%]" />
                    {showDeal ? (
                      <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 rounded-md bg-[var(--ppob-go)] px-1.5 py-px text-[10px] font-bold leading-4 text-white">
                        Hemat
                      </span>
                    ) : disabled ? (
                      <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-[var(--ppob-card-foot)] px-1.5 py-px text-[10px] font-semibold leading-4 text-[var(--ppob-muted)]">
                        Segera
                      </span>
                    ) : null}
                  </span>
                  <span className={cn(tileLabel, disabled && "text-[var(--ppob-muted)]")}>{tile.label}</span>
                </button>
              </li>
            );
          })}

          <li className="min-w-0">
            <Link
              to={isLoggedIn ? "/dashboard/pesanan" : "/auth"}
              search={isLoggedIn ? ({ filter: "all" } as never) : nextAuth}
              className="group flex w-full flex-col items-center rounded-2xl p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
            >
              <span className={tileIconBox}>
                <PpobIllustration src={PPOB_UTILITY_ICONS.riwayat} className="size-[78%]" />
              </span>
              <span className={tileLabel}>Riwayat</span>
            </Link>
          </li>
          <li className="min-w-0">
            <Link
              to={isLoggedIn ? "/dashboard/saldo" : "/auth"}
              search={isLoggedIn ? undefined : nextAuth}
              className="group flex w-full flex-col items-center rounded-2xl p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
            >
              <span className={tileIconBox}>
                <PpobIllustration src={PPOB_UTILITY_ICONS.topup} className="size-[78%]" />
              </span>
              <span className={tileLabel}>Isi Saldo</span>
            </Link>
          </li>
        </ul>
      </section>

      {/* Nomor yang sering dipakai */}
      {recentShortcuts.length > 0 ? (
        <section
          aria-labelledby="ppob-hub-recent"
          className="rounded-3xl border border-[var(--ppob-line)] bg-[var(--ppob-panel)] px-4 py-4 sm:px-5"
        >
          <h2 id="ppob-hub-recent" className="text-sm font-semibold text-[var(--ppob-text)]">
            Nomor yang sering dipakai
          </h2>
          <ul
            role="list"
            className="-mx-1 mt-3 flex gap-1 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {recentShortcuts.map((item) => {
              const preview = formatPpobTargetPreview(item.group, item.value);
              const groupLabel = HUB_TILES.find((t) => t.key === item.group)?.label ?? item.group;
              return (
                <li key={`${item.group}:${item.value}`} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenGroup(item.group, item.value)}
                    aria-label={`${groupLabel} ke ${preview}`}
                    className="flex w-[5.5rem] flex-col items-center gap-1.5 rounded-2xl px-1 py-1.5 transition-colors hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
                  >
                    <OperatorBadge brand={item.brand} size={48} />
                    <span className="w-full truncate text-center font-mono text-[11px] text-[var(--ppob-text)]">
                      {preview}
                    </span>
                    <span className="-mt-1 text-[10px] text-[var(--ppob-muted)]">{groupLabel}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {/* Catatan layanan faktual */}
      <section className="flex items-center gap-3 rounded-3xl border border-[var(--ppob-line)] bg-[var(--ppob-panel)] px-4 py-3.5 sm:px-5">
        <ShieldCheck className="size-5 shrink-0 text-[var(--ppob-go-text)]" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-xs leading-relaxed text-[var(--ppob-muted)]">
          SN dan token tampil di Struk Digital serta WhatsApp setelah lunas. Transaksi yang gagal permanen
          dikembalikan otomatis ke Saldo Ebrystore.
        </p>
        {isLoggedIn ? (
          <Link
            to="/dashboard/pesanan"
            search={{ filter: "all" }}
            aria-label="Buka riwayat pesanan"
            className="grid size-10 shrink-0 place-items-center rounded-full text-[var(--ppob-muted)] transition-colors hover:bg-white/5 hover:text-[var(--ppob-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </Link>
        ) : null}
      </section>
    </div>
  );
}
