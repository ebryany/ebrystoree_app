import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  CheckCircle2,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  HelpCircle,
  PlusCircle,
  ReceiptText,
  ShieldCheck,
  Store,
  Wallet,
  XCircle,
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
import type { PpobHistoryOrderItem } from "@/lib/terasppob.functions";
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
  hiddenGroups?: PpobGroupKey[];
  announcement?: string;
  reseller: PpobResellerContext | null;
  recentShortcuts: PpobRecentShortcut[];
  recentOrders?: PpobHistoryOrderItem[];
  featuredDeals: PpobCatalogItem[];
  onOpenGroup: (group: PpobGroupKey, prefill?: string) => void;
  onOpenAllFeatures: () => void;
  onOpenHistory: () => void;
  onOpenOrder: (orderId: string) => void;
  onOpenTopup: () => void;
  onOpenHelp: () => void;
}

type GridEntry =
  | { kind: "group"; key: PpobGroupKey; icon: PpobIconKey; label: string; desc: string }
  | { kind: "riwayat"; icon: PpobIconKey; label: string }
  | { kind: "all"; icon: PpobIconKey; label: string };

const HUB_GRID: GridEntry[] = [
  { kind: "group", key: "pulsa", icon: "pulsa", label: "Pulsa", desc: "Telkomsel, XL, Tri, Axis, by.U" },
  { kind: "group", key: "data", icon: "data", label: "Paket Data", desc: "Kuota harian & bulanan instan" },
  { kind: "group", key: "pln", icon: "pln", label: "PLN", desc: "Token listrik 20 digit 24 jam" },
  { kind: "group", key: "ewallet", icon: "ewallet", label: "E-Wallet", desc: "Isi saldo DANA, GoPay & lainnya" },
  { kind: "group", key: "games", icon: "games", label: "Top up Game", desc: "Diamond & kredit game online" },
  { kind: "group", key: "lainnya", icon: "lainnya", label: "Voucher", desc: "Voucher digital & layanan lain" },
  { kind: "riwayat", icon: "riwayat", label: "Riwayat" },
  { kind: "all", icon: "semua", label: "Lihat semua" },
];

const DESKTOP_SERVICES = HUB_GRID.filter(
  (entry): entry is Extract<GridEntry, { kind: "group" }> => entry.kind === "group",
);

const QUICK_FALLBACK: Array<{ label: string; sub: string; brand: string; group: PpobGroupKey }> = [
  { label: "Telkomsel", sub: "Pulsa reguler & transfer", brand: "TELKOMSEL", group: "pulsa" },
  { label: "XL Axiata", sub: "Pulsa instan semua nominal", brand: "XL", group: "pulsa" },
  { label: "Token PLN", sub: "Cek nama meteran sebelum bayar", brand: "PLN", group: "pln" },
  { label: "Paket Data", sub: "Kuota internet aktif cepat", brand: "by.U", group: "data" },
];

function miniStatus(item: PpobHistoryOrderItem): { label: string; tone: "ok" | "pending" | "err" } {
  if (item.jobState === "succeeded" || item.orderStatus === "completed" || item.orderStatus === "delivered") {
    return { label: "Sukses", tone: "ok" };
  }
  if (
    item.jobState === "failed_refunded" ||
    item.orderStatus === "refunded" ||
    item.orderStatus === "cancelled" ||
    item.orderStatus === "expired"
  ) {
    return { label: item.jobState === "failed_refunded" ? "Refund" : "Batal", tone: "err" };
  }
  return { label: item.orderStatus === "awaiting_payment" ? "Bayar" : "Proses", tone: "pending" };
}

export function PpobHub({
  loading,
  serviceActive,
  isLoggedIn,
  userBalance,
  balanceLoading,
  groupCounts,
  groupDeals,
  hiddenGroups = [],
  announcement = "",
  reseller,
  recentShortcuts,
  recentOrders = [],
  featuredDeals,
  onOpenGroup,
  onOpenAllFeatures,
  onOpenHistory,
  onOpenOrder,
  onOpenTopup,
  onOpenHelp,
}: PpobHubProps) {
  const [hideBalance, setHideBalance] = useState(false);
  const nextAuth = { next: "/terasppob" } as never;

  const tileBox =
    "ppob-surface-tile relative grid size-[58px] place-items-center rounded-[18px] transition-transform duration-150 group-hover:-translate-y-0.5 group-active:scale-95 motion-reduce:transition-none motion-reduce:group-hover:translate-y-0 motion-reduce:group-active:scale-100";
  const tileCaption =
    "mt-2 line-clamp-2 text-center text-[12px] font-medium leading-[1.2] text-[var(--ppob-text)]";
  const hiddenSet = new Set(hiddenGroups);
  const visibleMobileGrid = HUB_GRID.filter(
    (entry) => entry.kind !== "group" || !hiddenSet.has(entry.key),
  );
  const visibleDesktopServices = DESKTOP_SERVICES.filter((entry) => !hiddenSet.has(entry.key));

  return (
    <div className="ppob-screen-back w-full min-w-0 lg:grid lg:grid-cols-12 lg:items-start lg:gap-6">
      {/* KOLOM UTAMA (Mobile: full-bleed 100% | Desktop: 8 kolom cockpit kiri) */}
      <div className="min-w-0 lg:col-span-8 lg:space-y-6">
        {/* Kartu Saldo Hero (background baru dark emerald-sapphire mesh; Mobile full-bleed, Desktop elevated card) */}
        <section
          aria-labelledby="ppob-hub-title"
          className="ppob-hero relative w-full overflow-hidden px-4 pb-8 pt-[max(0.85rem,env(safe-area-inset-top))] text-white lg:rounded-[26px] lg:border lg:border-white/12 lg:px-7 lg:pb-6 lg:pt-6 lg:shadow-[var(--ppob-shadow-shell)]"
        >
          {/* Bar atas: logo + status pill + tombol bantuan bulat */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <h1
                id="ppob-hub-title"
                className="inline-flex shrink-0 items-center gap-1.5 font-display text-[17px] font-bold tracking-tight lg:text-[18px]"
              >
                <span className="grid size-6 place-items-center rounded-lg bg-[#38BDF8] text-[#082F49] lg:hidden">
                  <Wallet className="size-3.5" strokeWidth={2.5} aria-hidden="true" />
                </span>
                <span className="lg:hidden">TerasPPOB</span>
                <span className="hidden lg:inline">Dompet TerasPPOB</span>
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
              className="grid size-10 shrink-0 place-items-center rounded-full border border-white/20 bg-black/20 text-white transition-colors hover:bg-black/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
            >
              <HelpCircle className="size-[18px]" aria-hidden="true" />
            </button>
          </div>

          {/* Baris Utama: Saldo di kiri + Aksi di kanan */}
          <div className="mt-5 flex items-start justify-between gap-3 lg:mt-6 lg:items-end">
            <div className="min-w-0 flex-1 pt-0.5">
              {isLoggedIn ? (
                <>
                  <p className="hidden text-xs font-medium text-white/70 lg:block">
                    Saldo Ebrystore aktif
                  </p>
                  <div className="flex items-center gap-2 lg:mt-1">
                    <p className="flex items-baseline gap-1.5 font-display tabular-nums">
                      <span className="text-sm font-semibold text-white/85 lg:text-base">Rp</span>
                      <span className="text-[2.25rem] font-bold leading-none tracking-tight sm:text-[2.5rem] lg:text-[2.85rem]">
                        {balanceLoading ? (
                          <span className="inline-block h-9 w-28 animate-pulse rounded-md bg-white/15 align-middle" />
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
                      className="grid size-9 place-items-center rounded-full text-white/80 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                    >
                      {hideBalance ? (
                        <EyeOff className="size-[18px]" aria-hidden="true" />
                      ) : (
                        <Eye className="size-[18px]" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <p className="mt-1.5 text-xs font-medium text-white/80">
                    Saldo Ebrystore · Biaya admin Rp0
                  </p>
                </>
              ) : (
                <>
                  <p className="font-display text-[1.4rem] font-bold leading-tight tracking-tight lg:text-[1.85rem]">
                    Bayar tagihan 1 ketuk
                  </p>
                  <p className="mt-1.5 max-w-[34ch] text-xs leading-relaxed text-white/80 lg:text-[13.5px]">
                    Masuk untuk bayar pakai Saldo Ebrystore, QRIS instan, dan simpan struk SN &amp;
                    Token PLN 20-digit otomatis.
                  </p>
                </>
              )}

              {/* Baris info 1 baris */}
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

            {/* Aksi Mobile (< lg): 2 Tombol Kanan Bertumpuk persis GoPay */}
            <div className="flex w-[90px] shrink-0 flex-col gap-2 lg:hidden">
              {isLoggedIn ? (
                <>
                  <button
                    type="button"
                    onClick={onOpenTopup}
                    className="flex min-h-[54px] w-full flex-col items-center justify-center gap-1 rounded-2xl border border-white/20 bg-black/20 px-2 text-xs font-semibold text-white transition-colors hover:bg-black/30 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                  >
                    <PlusCircle className="size-[18px]" aria-hidden="true" />
                    <span>Top up</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenHistory}
                    className="flex min-h-[54px] w-full flex-col items-center justify-center gap-1 rounded-2xl border border-white/20 bg-black/20 px-2 text-xs font-semibold text-white transition-colors hover:bg-black/30 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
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
                    className="flex min-h-[50px] w-full flex-col items-center justify-center gap-0.5 rounded-2xl border border-white/20 bg-black/20 px-2 text-xs font-semibold text-white transition-colors hover:bg-black/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                  >
                    <span>Semua fitur</span>
                  </button>
                </>
              )}
            </div>

            {/* Aksi Desktop (lg:): Horizontal Command Pills */}
            <div className="hidden shrink-0 items-center gap-2.5 lg:flex">
              {isLoggedIn ? (
                <>
                  <button
                    type="button"
                    onClick={onOpenTopup}
                    className="ppob-cta-btn inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-bold text-white transition-transform hover:brightness-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                  >
                    <PlusCircle className="size-4" aria-hidden="true" />
                    Top up Saldo
                  </button>
                  <button
                    type="button"
                    onClick={onOpenHistory}
                    className="inline-flex min-h-11 items-center gap-2 rounded-full border border-white/20 bg-black/25 px-4 text-sm font-semibold text-white transition-colors hover:bg-black/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                  >
                    <ReceiptText className="size-4" aria-hidden="true" />
                    Riwayat
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/auth"
                    search={nextAuth}
                    className="ppob-cta-btn inline-flex min-h-11 items-center rounded-full px-6 text-sm font-bold text-white transition-transform hover:brightness-105 active:scale-95"
                  >
                    Masuk
                  </Link>
                  <button
                    type="button"
                    onClick={onOpenAllFeatures}
                    className="inline-flex min-h-11 items-center rounded-full border border-white/20 bg-black/25 px-4 text-sm font-semibold text-white transition-colors hover:bg-black/40"
                  >
                    Semua fitur
                  </button>
                </>
              )}
            </div>
          </div>

          {/* 2 Pil Bawah Hero (Mobile) */}
          <div className="mt-4 grid grid-cols-2 gap-2.5 lg:hidden">
            <button
              type="button"
              onClick={() => onOpenGroup("pln")}
              className="flex min-h-10 items-center justify-between gap-1.5 rounded-full border border-white/20 bg-black/20 px-3 text-xs font-medium text-white transition-colors hover:bg-black/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <ShieldCheck className="size-4 shrink-0 text-[#38BDF8]" aria-hidden="true" />
                <span className="truncate">Token PLN 24 Jam</span>
              </span>
              <ChevronRight className="size-3.5 shrink-0 text-white/75" aria-hidden="true" />
            </button>

            <Link
              to="/"
              className="flex min-h-10 items-center justify-between gap-1.5 rounded-full border border-white/20 bg-black/20 px-3 text-xs font-medium text-white transition-colors hover:bg-black/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <Store className="size-4 shrink-0 text-[#38BDF8]" aria-hidden="true" />
                <span className="truncate">Ke Ebrystore</span>
              </span>
              <ChevronRight className="size-3.5 shrink-0 text-white/75" aria-hidden="true" />
            </Link>
          </div>
        </section>

        {/* Sheet Gelap Menumpuk Hero di Mobile (< lg); di Desktop mengalir terbuka tanpa background ganda */}
        <div className="relative z-10 -mt-4 space-y-3.5 rounded-t-[26px] bg-[var(--ppob-bg)] px-3.5 pb-24 pt-4 lg:mt-0 lg:space-y-6 lg:rounded-none lg:bg-transparent lg:p-0">
          {announcement ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-[18px] border border-[var(--ppob-deal)]/40 bg-[var(--ppob-panel)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--ppob-deal)]"
            >
              <Zap className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{announcement}</span>
            </div>
          ) : null}

          {/* MOBILE (< lg): Panel 1 Grid 4x2 Ikon GoPay (dipertahankan penuh + Game/Voucher selalu bisa diklik) */}
          <section
            aria-label="Layanan TerasPPOB"
            className="ppob-surface-panel rounded-[22px] px-2.5 py-4 sm:px-4 lg:hidden"
          >
            <ul role="list" className="grid grid-cols-4 gap-x-1.5 gap-y-4">
              {visibleMobileGrid.map((entry) => {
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
                const hasDeal = count > 0 && groupDeals[entry.key];

                return (
                  <li key={entry.key} className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenGroup(entry.key)}
                      aria-label={entry.label}
                      className="group flex w-full flex-col items-center focus-visible:outline-none"
                    >
                      <span className={tileBox}>
                        <PpobFeatureIcon kind={entry.icon} className="size-10" />
                        {hasDeal ? <span className="ppob-icon-ribbon">Hemat</span> : null}
                      </span>
                      <span className={tileCaption}>{entry.label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* DESKTOP (lg:): Grid Bento 3x2 Layanan TerasPPOB dengan deskripsi & jumlah SKU nyata */}
          <section
            aria-labelledby="ppob-desktop-services-title"
            className="ppob-surface-panel hidden rounded-[24px] p-5 lg:block"
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2
                  id="ppob-desktop-services-title"
                  className="font-display text-[17px] font-bold tracking-tight text-[var(--ppob-text)]"
                >
                  Pilih layanan
                </h2>
                <p className="text-xs text-[var(--ppob-muted)]">
                  Pilih kategori untuk cek nominal, deteksi operator otomatis, dan bayar instan
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenAllFeatures}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--ppob-line)] bg-[var(--ppob-card)] px-3 py-1.5 text-xs font-semibold text-[var(--ppob-text)] transition-colors hover:border-[var(--ppob-select)]/60"
              >
                Semua fitur
                <ChevronRight className="size-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3">
              {visibleDesktopServices.map((entry) => {
                const count = groupCounts[entry.key];
                const hasDeal = count > 0 && groupDeals[entry.key];
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onClick={() => onOpenGroup(entry.key)}
                    className="ppob-surface-card group relative flex flex-col items-start gap-3 rounded-[20px] p-4 text-left hover:-translate-y-0.5 active:scale-[0.98] motion-reduce:transition-none motion-reduce:hover:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
                  >
                    <div className="flex w-full items-start justify-between gap-2">
                      <span className="ppob-surface-tile relative grid size-12 place-items-center rounded-[15px]">
                        <PpobFeatureIcon kind={entry.icon} className="size-9" />
                      </span>
                      {hasDeal ? (
                        <span className="rounded-full bg-[var(--ppob-ribbon-green)] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white">
                          Hemat
                        </span>
                      ) : count > 0 ? (
                        <span className="rounded-full border border-[var(--ppob-line)] bg-[var(--ppob-field)] px-2.5 py-0.5 text-[10.5px] font-semibold tabular-nums text-[var(--ppob-muted)]">
                          {count} produk
                        </span>
                      ) : (
                        <span className="rounded-full border border-[var(--ppob-line)] bg-[var(--ppob-field)] px-2.5 py-0.5 text-[10.5px] font-medium text-[var(--ppob-muted)]">
                          Segera
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 w-full">
                      <p className="font-display text-[15px] font-bold text-[var(--ppob-text)] group-hover:text-white">
                        {entry.label}
                      </p>
                      <p className="mt-0.5 line-clamp-1 text-xs text-[var(--ppob-muted)]">
                        {entry.desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* MOBILE (< lg): Panel 2 Akses Cepat Bulat (di Desktop pindah ke Sidebar Kanan) */}
          <section
            aria-label="Akses cepat nomor dan operator"
            className="ppob-surface-panel rounded-[22px] px-3 py-4 sm:px-4 lg:hidden"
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

          {/* Section 3: Spesial buat kamu (Mobile: scroll horizontal | Desktop: Grid 3 kolom rapi) */}
          {featuredDeals.length > 0 ? (
            <section
              aria-labelledby="ppob-deals-heading"
              className="pt-1 lg:rounded-[24px] lg:border lg:border-[var(--ppob-line)] lg:bg-[var(--ppob-panel)] lg:p-5 lg:shadow-[var(--ppob-shadow-panel)]"
            >
              <div className="mb-2.5 flex items-center justify-between px-1 lg:mb-4 lg:px-0">
                <div>
                  <h2
                    id="ppob-deals-heading"
                    className="font-display text-[17px] font-bold tracking-tight text-[var(--ppob-text)]"
                  >
                    Spesial buat kamu
                  </h2>
                  <p className="hidden text-xs text-[var(--ppob-muted)] lg:block">
                    Potongan harga terbaik dari katalog aktif hari ini
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenGroup("pulsa")}
                  className="text-xs font-semibold text-[var(--ppob-go-text)] hover:underline"
                >
                  Lihat semua
                </button>
              </div>
              <div className="flex w-full min-w-0 gap-2.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:grid lg:grid-cols-3 lg:gap-3 lg:overflow-visible lg:pb-0">
                {featuredDeals.map((deal) => {
                  const p = computePpobPricing(deal);
                  const group = resolvePpobGroup(deal.category, deal.brand);
                  return (
                    <button
                      key={deal.buyer_sku_code}
                      type="button"
                      onClick={() => onOpenGroup(group)}
                      className="ppob-surface-card flex w-[220px] shrink-0 items-center justify-between gap-3 rounded-[20px] p-3.5 text-left hover:-translate-y-0.5 active:scale-[0.98] motion-reduce:transition-none motion-reduce:hover:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)] lg:w-auto"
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

      {/* KOLOM KANAN STICKY KHUSUS DESKTOP (lg:col-span-4) */}
      <aside
        aria-label="Panel cepat TerasPPOB"
        className="hidden lg:sticky lg:top-[5.5rem] lg:col-span-4 lg:flex lg:flex-col lg:gap-5"
      >
        {/* Rail Card 1: Akses Cepat Nomor / Operator */}
        <section className="ppob-surface-panel rounded-[24px] p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-[15px] font-bold text-[var(--ppob-text)]">
              {recentShortcuts.length > 0 ? "Nomor sering dipakai" : "Akses cepat operator"}
            </h2>
            <span className="text-[11px] font-medium text-[var(--ppob-muted)]">1 klik</span>
          </div>
          <div className="space-y-2">
            {recentShortcuts.length > 0
              ? recentShortcuts.slice(0, 4).map((item) => {
                  const preview = formatPpobTargetPreview(item.group, item.value);
                  return (
                    <button
                      key={`${item.group}:${item.value}`}
                      type="button"
                      onClick={() => onOpenGroup(item.group, item.value)}
                      className="flex w-full items-center gap-3 rounded-2xl border border-[var(--ppob-line)] bg-[var(--ppob-field)] px-3 py-2.5 text-left transition-colors hover:border-[var(--ppob-select)]/55 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
                    >
                      <OperatorBadge brand={item.brand} size={34} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-mono text-[13px] font-bold text-[var(--ppob-text)]">
                          {preview}
                        </p>
                        <p className="truncate text-[11px] text-[var(--ppob-muted)]">
                          {item.brand} · Beli lagi
                        </p>
                      </div>
                      <ChevronRight className="size-4 shrink-0 text-[var(--ppob-muted)]" aria-hidden="true" />
                    </button>
                  );
                })
              : QUICK_FALLBACK.map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    onClick={() => onOpenGroup(q.group)}
                    className="flex w-full items-center gap-3 rounded-2xl border border-[var(--ppob-line)] bg-[var(--ppob-field)] px-3 py-2.5 text-left transition-colors hover:border-[var(--ppob-select)]/55 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
                  >
                    <OperatorBadge brand={q.brand} size={34} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-bold text-[var(--ppob-text)]">
                        {q.label}
                      </p>
                      <p className="truncate text-[11px] text-[var(--ppob-muted)]">{q.sub}</p>
                    </div>
                    <ChevronRight className="size-4 shrink-0 text-[var(--ppob-muted)]" aria-hidden="true" />
                  </button>
                ))}
          </div>
        </section>

        {/* Rail Card 2: Aktivitas Terbaru (Login) / Keunggulan (Tamu) */}
        <section className="ppob-surface-panel rounded-[24px] p-4">
          {isLoggedIn ? (
            <>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-display text-[15px] font-bold text-[var(--ppob-text)]">
                  Aktivitas terakhir
                </h2>
                <button
                  type="button"
                  onClick={onOpenHistory}
                  className="text-xs font-semibold text-[#38BDF8] hover:underline"
                >
                  Lihat semua
                </button>
              </div>
              {recentOrders.length > 0 ? (
                <div className="space-y-2">
                  {recentOrders.slice(0, 3).map((ord) => {
                    const st = miniStatus(ord);
                    return (
                      <button
                        key={ord.orderId}
                        type="button"
                        onClick={() => onOpenOrder(ord.orderId)}
                        className="flex w-full items-center gap-3 rounded-2xl border border-[var(--ppob-line)] bg-[var(--ppob-field)] px-3 py-2.5 text-left transition-colors hover:border-[var(--ppob-line-strong)] hover:bg-white/5"
                      >
                        <OperatorBadge brand={ord.brand || "pulsa"} size={32} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-[var(--ppob-text)]">
                            {ord.displayName}
                          </p>
                          <p className="truncate font-mono text-[11px] text-[var(--ppob-muted)]">
                            {ord.customerNo || ord.orderNumber}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="text-xs font-bold tabular-nums text-[var(--ppob-text)]">
                            {formatRupiah(ord.total)}
                          </p>
                          <span
                            className={cn(
                              "inline-flex items-center gap-0.5 text-[10.5px] font-semibold",
                              st.tone === "ok"
                                ? "text-[var(--ppob-go-text)]"
                                : st.tone === "err"
                                  ? "text-[var(--ppob-danger)]"
                                  : "text-[var(--ppob-deal)]",
                            )}
                          >
                            {st.tone === "ok" ? (
                              <CheckCircle2 className="size-3" aria-hidden="true" />
                            ) : st.tone === "err" ? (
                              <XCircle className="size-3" aria-hidden="true" />
                            ) : (
                              <Clock className="size-3" aria-hidden="true" />
                            )}
                            {st.label}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-[var(--ppob-line)] bg-[var(--ppob-field)] px-4 py-5 text-center">
                  <ReceiptText className="mx-auto size-7 text-[var(--ppob-muted)]" aria-hidden="true" />
                  <p className="mt-2 text-xs font-semibold text-[var(--ppob-text)]">
                    Belum ada transaksi PPOB
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--ppob-muted)]">
                    Struk SN dan Token PLN kamu akan muncul otomatis di sini.
                  </p>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-3">
              <h2 className="font-display text-[15px] font-bold text-[var(--ppob-text)]">
                Kenapa TerasPPOB?
              </h2>
              <ul className="space-y-2 text-xs text-[var(--ppob-muted)]">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-[var(--ppob-go-text)]" aria-hidden="true" />
                  <span>Biaya admin Rp0 dengan harga langsung dari supplier</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-[var(--ppob-go-text)]" aria-hidden="true" />
                  <span>SN &amp; Token PLN 20-digit tampil instan dan terkirim ke WA</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-[var(--ppob-go-text)]" aria-hidden="true" />
                  <span>Auto-Refund 100% ke Saldo bila operator gagal permanen</span>
                </li>
              </ul>
              <Link
                to="/auth"
                search={nextAuth}
                className="ppob-cta-btn flex min-h-10 w-full items-center justify-center rounded-full text-xs font-bold text-white"
              >
                Masuk ke Ebrystore
              </Link>
            </div>
          )}
        </section>

        {/* Rail Card 3: Jaminan & Navigasi Cepat */}
        <section className="ppob-surface-panel rounded-[24px] p-4 space-y-2.5">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--ppob-green-tint)] text-[var(--ppob-go-text)]">
              <ShieldCheck className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-[var(--ppob-text)]">Sistem Otomatis 24 Jam</p>
              <p className="text-[11px] text-[var(--ppob-muted)]">
                Pantau status real-time &amp; Auto-Refund penuh
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={onOpenHelp}
              className="flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-[var(--ppob-line)] bg-[var(--ppob-field)] px-3 text-xs font-semibold text-[var(--ppob-text)] transition-colors hover:border-[var(--ppob-line-strong)]"
            >
              <HelpCircle className="size-3.5 text-[#38BDF8]" aria-hidden="true" />
              Bantuan
            </button>
            <Link
              to="/"
              className="flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-[var(--ppob-line)] bg-[var(--ppob-field)] px-3 text-xs font-semibold text-[var(--ppob-text)] transition-colors hover:border-[var(--ppob-line-strong)]"
            >
              <Store className="size-3.5 text-[#38BDF8]" aria-hidden="true" />
              Marketplace
            </Link>
          </div>
        </section>
      </aside>
    </div>
  );
}
