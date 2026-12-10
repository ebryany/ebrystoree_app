import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ChevronRight,
  Eye,
  EyeOff,
  HelpCircle,
  PlusCircle,
  ShieldCheck,
  Store,
  Wallet,
  Zap,
} from "lucide-react";

import { formatRupiah } from "@/lib/format";
import {
  formatPpobTargetPreview,
  resolvePpobGroup,
  type PpobCatalogItem,
  type PpobGroupKey,
  type PpobResellerContext,
} from "@/lib/terasppob";
import { cn } from "@/lib/utils";
import { OperatorBadge, PpobFeatureIcon, type PpobIconKey } from "./ppob-icons";
import { PpobSlidingRupiah } from "./ppob-motion";
import { computePpobPricing } from "./ppob-product-cards";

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
  featuredDeals: PpobCatalogItem[];
  onOpenGroup: (group: PpobGroupKey, prefill?: string) => void;
  onOpenAllFeatures: () => void;
  onOpenHistory: () => void;
  onOpenTopup: () => void;
  onOpenHelp: () => void;
}

type GridEntry =
  | { kind: "group"; key: PpobGroupKey; icon: PpobIconKey; label: string }
  | { kind: "riwayat"; icon: PpobIconKey; label: string }
  | { kind: "all"; icon: PpobIconKey; label: string };

const HUB_GRID: GridEntry[] = [
  { kind: "group", key: "pulsa", icon: "pulsa", label: "Pulsa" },
  { kind: "group", key: "data", icon: "data", label: "Paket Data" },
  { kind: "group", key: "pln", icon: "pln", label: "PLN" },
  { kind: "group", key: "ewallet", icon: "ewallet", label: "E-Wallet" },
  { kind: "group", key: "games", icon: "games", label: "Top up Game" },
  { kind: "group", key: "lainnya", icon: "lainnya", label: "Voucher" },
  { kind: "riwayat", icon: "riwayat", label: "Riwayat" },
  { kind: "all", icon: "semua", label: "Lihat semua" },
];

const QUICK_FALLBACK: Array<{ label: string; brand: string; group: PpobGroupKey }> = [
  { label: "Telkomsel", brand: "TELKOMSEL", group: "pulsa" },
  { label: "XL Axiata", brand: "XL", group: "pulsa" },
  { label: "Token PLN", brand: "PLN", group: "pln" },
  { label: "Paket Data", brand: "by.U", group: "data" },
];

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
  featuredDeals,
  onOpenGroup,
  onOpenAllFeatures,
  onOpenHistory,
  onOpenTopup,
  onOpenHelp,
}: PpobHubProps) {
  const [hideBalance, setHideBalance] = useState(false);
  const nextAuth = { next: "/terasppob" } as never;

  const tileBox =
    "ppob-surface-tile relative grid size-[58px] place-items-center rounded-[18px] transition-transform duration-150 group-hover:-translate-y-0.5 group-active:scale-95 motion-reduce:transition-none motion-reduce:group-hover:translate-y-0 motion-reduce:group-active:scale-100";
  const tileCaption =
    "mt-2 line-clamp-2 text-center text-[12px] font-medium leading-[1.2] text-[var(--ppob-text)]";

  return (
    <div className="ppob-screen-back w-full min-w-0">
      {/* Full-bleed Sunburst Header (identik struktur Beranda GoPay) */}
      <section
        aria-labelledby="ppob-hub-title"
        className="ppob-hero relative w-full overflow-hidden px-4 pb-8 pt-[max(0.85rem,env(safe-area-inset-top))] text-white lg:rounded-t-[28px] lg:px-7 lg:pt-6"
      >
        {/* Bar atas: logo + status pill + tombol bantuan bulat */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <h1
              id="ppob-hub-title"
              className="inline-flex shrink-0 items-center gap-1.5 font-display text-[17px] font-bold tracking-tight"
            >
              <span className="grid size-6 place-items-center rounded-lg bg-[#38BDF8] text-[#082F49]">
                <Wallet className="size-3.5" strokeWidth={2.5} aria-hidden="true" />
              </span>
              TerasPPOB
            </h1>

            <span
              className={cn(
                "inline-flex min-w-0 items-center gap-1.5 truncate rounded-full border px-2.5 py-1 text-[11px] font-medium",
                serviceActive || loading
                  ? "border-white/20 bg-black/25 text-white/95"
                  : "border-[var(--ppob-deal)]/60 bg-black/35 text-[var(--ppob-deal)]",
              )}
            >
              <ShieldCheck className="size-3.5 shrink-0 text-[#38BDF8]" aria-hidden="true" />
              <span className="truncate">
                {reseller?.enabled
                  ? `Reseller ${reseller.tier.toUpperCase()} aktif`
                  : serviceActive || loading
                    ? "Auto-refund 100%"
                    : "Dijeda sementara"}
              </span>
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenHelp}
            aria-label="Pusat bantuan TerasPPOB"
            className="grid size-10 shrink-0 place-items-center rounded-full border border-white/25 bg-black/15 text-white transition-colors hover:bg-black/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            <HelpCircle className="size-[18px]" aria-hidden="true" />
          </button>
        </div>

        {/* Baris Utama: Saldo di kiri + 2 tombol kotak bertumpuk di kanan */}
        <div className="mt-5 flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 pt-0.5">
            {isLoggedIn ? (
              <>
                <div className="flex items-center gap-2">
                  <p className="flex items-start gap-1 font-display tabular-nums">
                    <span className="mt-1 text-sm font-semibold text-white/90">Rp</span>
                    <span className="text-[2.25rem] font-bold leading-none tracking-tight sm:text-[2.5rem]">
                      {balanceLoading ? (
                        <span className="inline-block h-8 w-24 animate-pulse rounded-md bg-white/15 align-middle" />
                      ) : (
                        <PpobSlidingRupiah value={userBalance} hidden={hideBalance} />
                      )}
                    </span>
                  </p>
                  <button
                    type="button"
                    onClick={() => setHideBalance((v) => !v)}
                    aria-label={hideBalance ? "Tampilkan saldo" : "Sembunyikan saldo"}
                    aria-pressed={hideBalance}
                    className="grid size-9 place-items-center rounded-full text-white/85 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                  >
                    {hideBalance ? (
                      <EyeOff className="size-[18px]" aria-hidden="true" />
                    ) : (
                      <Eye className="size-[18px]" aria-hidden="true" />
                    )}
                  </button>
                </div>
                <p className="mt-1.5 text-xs font-medium text-white/80">
                  Saldo Ebrystore · Admin Rp0
                </p>
              </>
            ) : (
              <>
                <p className="font-display text-[1.4rem] font-bold leading-tight tracking-tight">
                  Bayar tagihan 1 ketuk
                </p>
                <p className="mt-1 max-w-[24ch] text-xs leading-relaxed text-white/80">
                  Masuk untuk bayar pakai Saldo, QRIS, dan simpan struk SN otomatis.
                </p>
              </>
            )}

            {/* Baris info 1 baris dengan ikon bulat (seperti banner pengumuman GoPay) */}
            <button
              type="button"
              onClick={() => onOpenGroup("pulsa")}
              className="mt-4 inline-flex max-w-full items-center gap-2 text-left text-xs font-medium text-white/95 transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:underline"
            >
              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-[#38BDF8] text-[#082F49]">
                <Zap className="size-3" fill="currentColor" aria-hidden="true" />
              </span>
              <span className="truncate">SN &amp; Token masuk otomatis ke WA</span>
              <ChevronRight className="size-3.5 shrink-0 text-white/75" aria-hidden="true" />
            </button>
          </div>

          {/* 2 Tombol Kanan Bertumpuk (persis Top up & Tarik Tunai GoPay) */}
          <div className="flex w-[90px] shrink-0 flex-col gap-2">
            {isLoggedIn ? (
              <>
                <button
                  type="button"
                  onClick={onOpenTopup}
                  className="flex min-h-[54px] w-full flex-col items-center justify-center gap-1 rounded-2xl border border-white/25 bg-black/15 px-2 text-xs font-semibold text-white transition-colors hover:bg-black/25 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                >
                  <PlusCircle className="size-[18px]" aria-hidden="true" />
                  <span>Top up</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenHistory}
                  className="flex min-h-[54px] w-full flex-col items-center justify-center gap-1 rounded-2xl border border-white/25 bg-black/15 px-2 text-xs font-semibold text-white transition-colors hover:bg-black/25 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                >
                  <ArrowDown className="size-[18px]" aria-hidden="true" />
                  <span>Riwayat</span>
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/auth"
                  search={nextAuth}
                  className="flex min-h-[54px] w-full flex-col items-center justify-center rounded-2xl bg-white px-2 text-sm font-bold text-[#0A4D5C] transition-colors hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  Masuk
                </Link>
                <button
                  type="button"
                  onClick={onOpenAllFeatures}
                  className="flex min-h-[50px] w-full flex-col items-center justify-center gap-0.5 rounded-2xl border border-white/25 bg-black/15 px-2 text-xs font-semibold text-white transition-colors hover:bg-black/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                >
                  <span>Semua fitur</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* 2 Pil Bawah Hero Seimbang (tidak terpotong di 390px) */}
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onOpenGroup("pln")}
            className="flex min-h-10 items-center justify-between gap-1.5 rounded-full border border-white/25 bg-black/15 px-3 text-xs font-medium text-white transition-colors hover:bg-black/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <ShieldCheck className="size-4 shrink-0 text-[#38BDF8]" aria-hidden="true" />
              <span className="truncate">Token PLN 24 Jam</span>
            </span>
            <ChevronRight className="size-3.5 shrink-0 text-white/75" aria-hidden="true" />
          </button>

          <Link
            to="/"
            className="flex min-h-10 items-center justify-between gap-1.5 rounded-full border border-white/25 bg-black/15 px-3 text-xs font-medium text-white transition-colors hover:bg-black/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <Store className="size-4 shrink-0 text-[#38BDF8]" aria-hidden="true" />
              <span className="truncate">Ke Ebrystore</span>
            </span>
            <ChevronRight className="size-3.5 shrink-0 text-white/75" aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* Sheet Gelap Menumpuk Hero (persis transisi melengkung GoPay) */}
      <div className="relative z-10 -mt-4 space-y-3.5 rounded-t-[26px] bg-[var(--ppob-bg)] px-3.5 pb-24 pt-4 lg:rounded-b-[28px] lg:px-6 lg:pb-8">
        {/* Panel 1: Grid 4x2 Fitur Utama */}
        <section
          aria-label="Layanan TerasPPOB"
          className="ppob-surface-panel rounded-[22px] px-2.5 py-4 sm:px-4"
        >
          <ul role="list" className="grid grid-cols-4 gap-x-1.5 gap-y-4 md:grid-cols-8">
            {HUB_GRID.map((entry) => {
              if (entry.kind === "riwayat") {
                return (
                  <li key="riwayat" className="min-w-0">
                    <button
                      type="button"
                      onClick={onOpenHistory}
                      className="group flex w-full flex-col items-center focus-visible:outline-none"
                    >
                      <span className={tileBox}>
                        <PpobFeatureIcon kind="riwayat" className="size-10" />
                      </span>
                      <span className={tileCaption}>{entry.label}</span>
                    </button>
                  </li>
                );
              }
              if (entry.kind === "all") {
                return (
                  <li key="all" className="min-w-0">
                    <button
                      type="button"
                      onClick={onOpenAllFeatures}
                      className="group flex w-full flex-col items-center focus-visible:outline-none"
                    >
                      <span className={tileBox}>
                        <PpobFeatureIcon kind="semua" className="size-10" />
                      </span>
                      <span className={tileCaption}>{entry.label}</span>
                    </button>
                  </li>
                );
              }

              const count = groupCounts[entry.key];
              const empty = !loading && count === 0;
              const hasDeal = !empty && groupDeals[entry.key];

              return (
                <li key={entry.key} className="min-w-0">
                  <button
                    type="button"
                    disabled={empty}
                    onClick={() => onOpenGroup(entry.key)}
                    aria-label={empty ? `${entry.label}, belum tersedia` : entry.label}
                    className="group flex w-full flex-col items-center focus-visible:outline-none disabled:cursor-not-allowed"
                  >
                    <span className={cn(tileBox, empty && "opacity-45")}>
                      <PpobFeatureIcon kind={entry.icon} className="size-10" />
                      {hasDeal ? <span className="ppob-icon-ribbon">Hemat</span> : null}
                    </span>
                    <span className={cn(tileCaption, empty && "text-[var(--ppob-muted)]")}>
                      {entry.label}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        {/* Panel 2: Akses Cepat Bulat (persis baris avatar/shortcut GoPay) */}
        <section
          aria-label="Akses cepat nomor dan operator"
          className="ppob-surface-panel rounded-[22px] px-3 py-4 sm:px-4"
        >
          <ul role="list" className="grid grid-cols-4 gap-2">
            {recentShortcuts.length > 0
              ? recentShortcuts.slice(0, 4).map((item) => {
                  const preview = formatPpobTargetPreview(item.group, item.value);
                  const shortDigits = item.value.slice(-4);
                  return (
                    <li key={`${item.group}:${item.value}`} className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpenGroup(item.group, item.value)}
                        aria-label={`Ulangi ke ${preview}`}
                        className="group flex w-full flex-col items-center gap-1.5 focus-visible:outline-none"
                      >
                        <span className="relative grid size-12 place-items-center rounded-full bg-[#223F47] font-display text-sm font-bold text-white transition-transform duration-150 group-active:scale-95">
                          {shortDigits}
                          <OperatorBadge
                            brand={item.brand}
                            size={20}
                            className="absolute -bottom-0.5 -right-0.5 ring-2 ring-[var(--ppob-panel)]"
                          />
                        </span>
                        <span className="w-full truncate text-center font-mono text-[11px] text-[var(--ppob-muted)]">
                          {preview}
                        </span>
                      </button>
                    </li>
                  );
                })
              : QUICK_FALLBACK.map((q) => (
                  <li key={q.label} className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenGroup(q.group)}
                      className="group flex w-full flex-col items-center gap-1.5 focus-visible:outline-none"
                    >
                      <span className="relative grid size-12 place-items-center rounded-full bg-[#223F47] font-display text-base font-bold text-white transition-transform duration-150 group-active:scale-95">
                        {q.label.charAt(0)}
                        <OperatorBadge
                          brand={q.brand}
                          size={22}
                          className="absolute -bottom-0.5 -right-0.5 ring-2 ring-[var(--ppob-panel)]"
                        />
                      </span>
                      <span className="w-full truncate text-center text-[12px] text-[var(--ppob-muted)]">
                        {q.label}
                      </span>
                    </button>
                  </li>
                ))}
          </ul>
        </section>

        {/* Section 3: Spesial buat kamu (data promo/hemat nyata dari katalog live) */}
        {featuredDeals.length > 0 ? (
          <section aria-labelledby="ppob-deals-heading" className="pt-1">
            <div className="mb-2.5 flex items-center justify-between px-1">
              <h2
                id="ppob-deals-heading"
                className="font-display text-[17px] font-bold tracking-tight text-[var(--ppob-text)]"
              >
                Spesial buat kamu
              </h2>
              <button
                type="button"
                onClick={() => onOpenGroup("pulsa")}
                className="text-xs font-semibold text-[var(--ppob-go-text)] hover:underline"
              >
                Lihat semua
              </button>
            </div>
            <div className="flex w-full min-w-0 gap-2.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {featuredDeals.map((deal) => {
                const p = computePpobPricing(deal);
                const group = resolvePpobGroup(deal.category, deal.brand);
                return (
                    <button
                      key={deal.buyer_sku_code}
                      type="button"
                      onClick={() => onOpenGroup(group)}
                      className="ppob-surface-card flex w-[220px] shrink-0 items-center justify-between gap-3 rounded-[20px] p-3.5 text-left hover:-translate-y-0.5 active:scale-[0.98] motion-reduce:transition-none motion-reduce:hover:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
                    >
                    <div className="min-w-0 flex-1">
                      <span className="block text-[11px] font-semibold text-[var(--ppob-go-text)]">
                        Hemat {formatRupiah(p.savings)}
                      </span>
                      <span className="mt-0.5 block truncate font-display text-sm font-bold text-[var(--ppob-text)]">
                        {deal.display_name}
                      </span>
                      <span className="mt-1 flex items-baseline gap-1.5">
                        <span className="font-display text-sm font-bold tabular-nums text-[var(--ppob-deal)]">
                          {formatRupiah(deal.selling_price_idr)}
                        </span>
                        {p.strikePrice ? (
                          <span className="text-[11px] tabular-nums text-[var(--ppob-muted)] line-through">
                            {formatRupiah(p.strikePrice)}
                          </span>
                        ) : null}
                      </span>
                    </div>
                    <OperatorBadge brand={deal.brand} size={42} shape="square" />
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
