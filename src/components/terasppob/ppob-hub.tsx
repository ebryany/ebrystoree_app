import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  CheckCircle2,
  ChevronRight,
  Clock,
  Clock3,
  Eye,
  EyeOff,
  HelpCircle,
  Plus,
  ReceiptText,
  ShieldCheck,
  Store,
  XCircle,
  Zap,
} from "lucide-react";

import walletMascotImg from "@/assets/terasppob/wallet-mascot.png";
import { TerasMark } from "@/components/threads/teras-brand";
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

function getTileTintClass(icon: PpobIconKey): string {
  switch (icon) {
    case "pulsa":
      return "ppob-tile-pulsa";
    case "data":
      return "ppob-tile-data";
    case "pln":
      return "ppob-tile-pln";
    case "ewallet":
      return "ppob-tile-ewallet";
    case "games":
      return "ppob-tile-games";
    case "lainnya":
      return "ppob-tile-lainnya";
    default:
      return "ppob-tile-neutral";
  }
}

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

  const tileBoxBase =
    "ppob-surface-tile relative grid size-[56px] place-items-center rounded-[18px] transition-transform duration-150 group-hover:-translate-y-0.5 group-active:scale-95 motion-reduce:transition-none motion-reduce:group-hover:translate-y-0 motion-reduce:group-active:scale-100";
  const tileCaption =
    "mt-2 line-clamp-2 text-center text-[11.5px] font-semibold leading-[1.2] text-[var(--ppob-text)]";

  const hiddenSet = useMemo(() => new Set(hiddenGroups), [hiddenGroups]);
  const visibleMobileGrid = useMemo(
    () => HUB_GRID.filter((entry) => entry.kind !== "group" || !hiddenSet.has(entry.key)),
    [hiddenSet],
  );
  const visibleDesktopServices = useMemo(
    () => DESKTOP_SERVICES.filter((entry) => !hiddenSet.has(entry.key)),
    [hiddenSet],
  );
  const activeCategoryCount = useMemo(
    () =>
      (["pulsa", "data", "pln", "ewallet", "games", "lainnya"] as PpobGroupKey[]).filter(
        (k) => !hiddenSet.has(k) && (groupCounts[k] ?? 0) > 0,
      ).length,
    [groupCounts, hiddenSet],
  );

  const statusLabel = reseller?.enabled
    ? `Reseller ${reseller.tier.toUpperCase()}`
    : serviceActive || loading
      ? "Auto-refund 100%"
      : "Dijeda sementara";

  return (
    <div className="ppob-screen-back w-full min-w-0 px-3.5 pb-24 pt-[max(0.85rem,env(safe-area-inset-top))] lg:grid lg:grid-cols-12 lg:items-start lg:gap-6 lg:px-0 lg:pb-8 lg:pt-0">
      {/* KOLOM UTAMA (Mobile: 1 kolom lega | Desktop: 8 kolom cockpit kiri) */}
      <div className="min-w-0 space-y-3.5 lg:col-span-8 lg:space-y-6">
        {/* 1. Floating Light iOS 18 Liquid Glassmorphism Wallet Card + Maskot TerasPPOB */}
        <section
          aria-labelledby="ppob-hub-title"
          className="ppob-hero relative w-full overflow-hidden rounded-[26px] p-[6px] lg:rounded-[28px] lg:p-[7px]"
        >
          <div className="ppob-glass-sheet relative overflow-hidden rounded-[21px] px-4 pb-3.5 pt-4 lg:rounded-[22px] lg:px-6 lg:pb-5 lg:pt-5">
            {/* Specular highlight line di puncak panel kaca */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-5 top-0 h-[1.5px] rounded-full bg-white/95"
            />

            {/* Header Kartu: Emblem TerasPPOB + Pill Status Live + Bantuan */}
            <div className="relative z-10 flex items-center justify-between gap-2">
              <h1
                id="ppob-hub-title"
                className="inline-flex min-w-0 shrink-0 items-center gap-2 font-display text-[16.5px] font-bold tracking-tight text-[#0F172A] lg:text-[18px]"
              >
                <span className="grid size-[26px] shrink-0 place-items-center rounded-[8px] bg-[#0E7C71] text-white shadow-[0_2px_6px_rgba(14,124,113,0.28)]">
                  <TerasMark className="size-[15px]" />
                </span>
                <span className="truncate">TerasPPOB</span>
              </h1>

              <div className="flex shrink-0 items-center gap-1.5">
                <span className="ppob-glass-pill inline-flex max-w-[165px] items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] sm:max-w-none">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "size-[7px] shrink-0 rounded-full",
                      serviceActive || loading ? "bg-[#0E7C71]" : "bg-[#D97706]",
                    )}
                  />
                  <span className="truncate">{statusLabel}</span>
                </span>

                <button
                  type="button"
                  onClick={onOpenHelp}
                  aria-label="Pusat bantuan TerasPPOB"
                  className="ppob-glass-pill grid size-9 shrink-0 place-items-center rounded-full text-[#334155] transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
                >
                  <HelpCircle className="size-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Baris Utama: Saldo Ebrystore di Kiri + Panggung Maskot Editorial di Kanan */}
            <div className="relative z-10 mt-3.5 flex items-end justify-between gap-2 lg:mt-4 lg:gap-4">
              <div className="min-w-0 flex-1 pb-2.5 lg:pb-3.5">
                {isLoggedIn ? (
                  <>
                    <p className="truncate text-[12px] font-medium text-[#475569] lg:text-[13px]">
                      Saldo Ebrystore · Biaya admin Rp0
                    </p>
                    <div className="mt-1 flex items-center gap-1.5 sm:gap-2">
                      <p className="flex min-w-0 items-baseline gap-1 font-display tabular-nums text-[#0F172A]">
                        <span className="text-[14px] font-bold text-[#475569] lg:text-[16px]">
                          Rp
                        </span>
                        <span className="truncate text-[2rem] font-extrabold leading-none tracking-[-0.03em] sm:text-[2.35rem] lg:text-[2.75rem]">
                          {balanceLoading ? (
                            <span className="inline-block h-8 w-28 animate-pulse rounded-lg bg-[#0F172A]/10 align-middle" />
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
                        className="grid size-9 shrink-0 place-items-center rounded-full text-[#334155] transition-colors hover:bg-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
                      >
                        {hideBalance ? (
                          <EyeOff className="size-[17px]" aria-hidden="true" />
                        ) : (
                          <Eye className="size-[17px]" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="font-display text-[1.2rem] font-bold leading-snug tracking-tight text-[#0F172A] sm:text-[1.45rem] lg:text-[1.7rem]">
                      Isi pulsa &amp; token dalam 1 ketuk
                    </p>
                    <p className="mt-1 max-w-[34ch] text-xs leading-relaxed text-[#475569] lg:text-[13px]">
                      Bayar pakai Saldo Ebrystore atau QRIS, SN &amp; Token PLN masuk otomatis ke
                      WhatsApp.
                    </p>
                  </>
                )}
              </div>

              {/* Maskot Karakter TerasPPOB di Atas Medali Emas + Bezel Kaca Frosted */}
              <div
                aria-hidden="true"
                className="pointer-events-none relative -mb-3 h-[108px] w-[108px] shrink-0 sm:h-[118px] sm:w-[118px] lg:-mb-3.5 lg:h-[140px] lg:w-[144px]"
              >
                <div className="absolute right-0.5 top-2 size-[94px] rounded-full border-[1.5px] border-white/95 bg-white/60 shadow-[0_6px_18px_rgba(14,124,113,0.10)] sm:size-[102px] lg:size-[122px]" />
                <div className="absolute right-[7px] top-[13px] size-[82px] rounded-full bg-[#F3C04B] shadow-[inset_0_2px_8px_rgba(255,255,255,0.45)] sm:size-[90px] lg:right-[8px] lg:top-[15px] lg:size-[108px]" />
                <img
                  src={walletMascotImg}
                  alt=""
                  width={144}
                  height={144}
                  decoding="async"
                  className="relative z-10 size-full object-contain object-bottom drop-shadow-[0_6px_10px_rgba(15,23,42,0.12)]"
                />
              </div>
            </div>

            {/* Bar Aksi Horizontal Rapi (menutup pangkal bawah maskot secara mulus) */}
            <div className="relative z-20 flex items-center gap-2.5 lg:gap-3">
              {isLoggedIn ? (
                <>
                  <button
                    type="button"
                    onClick={onOpenTopup}
                    className="ppob-cta-btn inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[14px] px-4 text-[13.5px] font-bold text-white transition-transform duration-150 active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)] focus-visible:ring-offset-2 lg:min-h-[46px] lg:text-sm"
                  >
                    <Plus className="size-4 shrink-0" strokeWidth={2.6} aria-hidden="true" />
                    <span className="truncate">Top up saldo</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenHistory}
                    className="ppob-glass-secondary-btn inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[14px] px-4 text-[13.5px] font-bold text-[#0F172A] transition-[background-color,border-color,transform] duration-150 active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)] lg:min-h-[46px] lg:text-sm"
                  >
                    <Clock3 className="size-4 shrink-0 text-[#0F172A]" strokeWidth={2.1} aria-hidden="true" />
                    <span className="truncate">Riwayat</span>
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/auth"
                    search={nextAuth}
                    className="ppob-cta-btn inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[14px] px-4 text-[13.5px] font-bold text-white transition-transform duration-150 active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)] focus-visible:ring-offset-2 lg:min-h-[46px] lg:text-sm"
                  >
                    Masuk akun
                  </Link>
                  <button
                    type="button"
                    onClick={onOpenAllFeatures}
                    className="ppob-glass-secondary-btn inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[14px] px-4 text-[13.5px] font-bold text-[#0F172A] transition-[background-color,border-color,transform] duration-150 active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)] lg:min-h-[46px] lg:text-sm"
                  >
                    Lihat layanan
                  </button>
                </>
              )}
            </div>

            {/* Kapsul Info Kaca Frosted di Kaki Kartu */}
            <button
              type="button"
              onClick={() => onOpenGroup("pulsa")}
              className="ppob-glass-footer relative z-20 mt-3 flex w-full items-center justify-between gap-2 rounded-[14px] px-3.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Zap
                  className="size-3.5 shrink-0 fill-[#0E7C71] text-[#0E7C71]"
                  aria-hidden="true"
                />
                <span className="truncate text-[12px] font-semibold text-[#334155]">
                  SN &amp; Token masuk otomatis ke WA dan struk
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-[#64748B]" aria-hidden="true" />
            </button>
          </div>
        </section>

        {/* Pengumuman Layanan (Bila Admin Menambahkan Banner Info) */}
        {announcement ? (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-[18px] border border-[#0E7C71]/25 bg-[var(--ppob-green-tint)] px-3.5 py-2.5 text-xs font-medium leading-relaxed text-[#0E7C71]"
          >
            <Zap className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{announcement}</span>
          </div>
        ) : null}

        {/* 2. MOBILE (< lg): Dua Akses Cepat Terstruktur (Token PLN 24 Jam & Toko Ebrystore) */}
        <div className="grid grid-cols-2 gap-2.5 lg:hidden">
          <button
            type="button"
            onClick={() => onOpenGroup("pln")}
            className="ppob-surface-panel flex min-h-[58px] items-center gap-2.5 rounded-[18px] px-3 py-2.5 text-left transition-transform duration-150 active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-[var(--ppob-green-tint)] text-[#0E7C71]">
              <ShieldCheck className="size-4" strokeWidth={2.2} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] font-bold leading-tight text-[var(--ppob-text)]">
                Token PLN 24 Jam
              </span>
              <span className="mt-0.5 block truncate text-[10.5px] font-medium text-[var(--ppob-muted)]">
                Cek nama &amp; daya
              </span>
            </span>
            <ChevronRight className="size-3.5 shrink-0 text-[var(--ppob-muted)]" aria-hidden="true" />
          </button>

          <Link
            to="/"
            className="ppob-surface-panel flex min-h-[58px] items-center gap-2.5 rounded-[18px] px-3 py-2.5 text-left transition-transform duration-150 active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-[#0F172A]/[0.065] text-[#0F172A]">
              <Store className="size-4" strokeWidth={2.1} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] font-bold leading-tight text-[var(--ppob-text)]">
                Ke Ebrystore
              </span>
              <span className="mt-0.5 block truncate text-[10.5px] font-medium text-[var(--ppob-muted)]">
                Produk &amp; jasa
              </span>
            </span>
            <ChevronRight className="size-3.5 shrink-0 text-[var(--ppob-muted)]" aria-hidden="true" />
          </Link>
        </div>

        {/* 3. MOBILE (< lg): Panel Layanan Cepat 4x2 Ber-Header & Halo Warna Lembut */}
        <section
          aria-labelledby="ppob-mobile-services-title"
          className="ppob-surface-panel rounded-[22px] p-4 lg:hidden"
        >
          <div className="mb-3.5 flex items-center justify-between gap-2">
            <h2
              id="ppob-mobile-services-title"
              className="font-display text-[15px] font-bold tracking-tight text-[var(--ppob-text)]"
            >
              Layanan cepat
            </h2>
            {activeCategoryCount > 0 ? (
              <span className="rounded-full bg-[var(--ppob-green-tint)] px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-[#0E7C71]">
                {activeCategoryCount} kategori aktif
              </span>
            ) : null}
          </div>

          <ul role="list" className="grid grid-cols-4 gap-x-1.5 gap-y-4">
            {visibleMobileGrid.map((entry) => {
              const boxCls = cn(tileBoxBase, getTileTintClass(entry.icon));

              if (entry.kind === "riwayat") {
                return (
                  <li key="riwayat" className="min-w-0">
                    <button
                      type="button"
                      onClick={onOpenHistory}
                      className="group flex w-full flex-col items-center focus-visible:outline-none"
                    >
                      <span className={boxCls}>
                        <PpobFeatureIcon kind="riwayat" className="size-9" />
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
                      <span className={boxCls}>
                        <PpobFeatureIcon kind="semua" className="size-9" />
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
                    <span className={boxCls}>
                      <PpobFeatureIcon kind={entry.icon} className="size-9" />
                      {hasDeal ? <span className="ppob-icon-ribbon">Hemat</span> : null}
                    </span>
                    <span className={tileCaption}>{entry.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        {/* 3B. DESKTOP (lg:): Grid Bento 3x2 Layanan TerasPPOB dengan halo warna kategori lembut */}
        <section
          aria-labelledby="ppob-desktop-services-title"
          className="ppob-surface-panel hidden rounded-[24px] p-5 lg:block"
        >
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2.5">
                <h2
                  id="ppob-desktop-services-title"
                  className="font-display text-[17px] font-bold tracking-tight text-[var(--ppob-text)]"
                >
                  Layanan cepat
                </h2>
                {activeCategoryCount > 0 ? (
                  <span className="rounded-full bg-[var(--ppob-green-tint)] px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-[#0E7C71]">
                    {activeCategoryCount} kategori aktif
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 text-xs text-[var(--ppob-muted)]">
                Pilih kategori untuk cek nominal, deteksi operator otomatis, dan bayar instan
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenAllFeatures}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--ppob-line)] bg-[var(--ppob-field)] px-3.5 py-1.5 text-xs font-semibold text-[var(--ppob-text)] transition-colors hover:border-[#0E7C71]/45 hover:bg-[var(--ppob-green-tint)]/60 hover:text-[#0E7C71] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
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
                    <span
                      className={cn(
                        "ppob-surface-tile relative grid size-12 place-items-center rounded-[15px]",
                        getTileTintClass(entry.icon),
                      )}
                    >
                      <PpobFeatureIcon kind={entry.icon} className="size-8" />
                    </span>
                    {hasDeal ? (
                      <span className="rounded-full bg-[var(--ppob-ribbon-green)] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white">
                        Hemat
                      </span>
                    ) : count > 0 ? (
                      <span className="rounded-full border border-[var(--ppob-line)] bg-[var(--ppob-panel)] px-2.5 py-0.5 text-[10.5px] font-semibold tabular-nums text-[var(--ppob-muted)]">
                        {count} produk
                      </span>
                    ) : (
                      <span className="rounded-full border border-[var(--ppob-line)] bg-[var(--ppob-panel)] px-2.5 py-0.5 text-[10.5px] font-medium text-[var(--ppob-muted)]">
                        Segera
                      </span>
                    )}
                  </div>
                  <div className="w-full min-w-0">
                    <p className="font-display text-[15px] font-bold text-[var(--ppob-text)] transition-colors group-hover:text-[#0E7C71]">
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

        {/* 4. MOBILE (< lg): Panel Beli Lagi Cepat / Operator Populer Ber-Judul */}
        <section
          aria-labelledby="ppob-mobile-quick-title"
          className="ppob-surface-panel rounded-[22px] p-4 lg:hidden"
        >
          <div className="mb-3.5 flex items-center justify-between gap-2">
            <h2
              id="ppob-mobile-quick-title"
              className="font-display text-[15px] font-bold tracking-tight text-[var(--ppob-text)]"
            >
              {recentShortcuts.length > 0 ? "Beli lagi cepat" : "Operator populer"}
            </h2>
            <span className="text-[11px] font-medium text-[var(--ppob-muted)]">1 ketuk</span>
          </div>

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
                        <span className="relative grid size-12 place-items-center rounded-full border border-[var(--ppob-line)] bg-[var(--ppob-card-foot)] font-display text-sm font-bold text-[var(--ppob-text)] transition-transform duration-150 group-active:scale-95">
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
                      <span className="relative grid size-12 place-items-center rounded-full border border-[var(--ppob-line)] bg-[var(--ppob-card-foot)] font-display text-base font-bold text-[var(--ppob-text)] transition-transform duration-150 group-active:scale-95">
                        {q.label.charAt(0)}
                        <OperatorBadge
                          brand={q.brand}
                          size={22}
                          className="absolute -bottom-0.5 -right-0.5 ring-2 ring-[var(--ppob-panel)]"
                        />
                      </span>
                      <span className="w-full truncate text-center text-[11.5px] font-medium text-[var(--ppob-muted)]">
                        {q.label}
                      </span>
                    </button>
                  </li>
                ))}
          </ul>
        </section>

        {/* 5. Spesial Buat Kamu (Mobile: scroll horizontal | Desktop: Grid 3 kolom rapi) */}
        {featuredDeals.length > 0 ? (
          <section
            aria-labelledby="ppob-deals-heading"
            className="pt-1 lg:rounded-[24px] lg:border lg:border-[var(--ppob-line)] lg:bg-[var(--ppob-panel)] lg:p-5 lg:shadow-[var(--ppob-shadow-panel)]"
          >
            <div className="mb-2.5 flex items-center justify-between px-1 lg:mb-4 lg:px-0">
              <div>
                <h2
                  id="ppob-deals-heading"
                  className="font-display text-[16px] font-bold tracking-tight text-[var(--ppob-text)] lg:text-[17px]"
                >
                  Spesial buat kamu
                </h2>
                <p className="text-[11.5px] text-[var(--ppob-muted)] lg:text-xs">
                  Harga terbaik langsung dari katalog live
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenGroup("pulsa")}
                className="text-xs font-bold text-[#0E7C71] hover:underline"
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
                    className="ppob-surface-card flex w-[228px] shrink-0 items-center justify-between gap-3 rounded-[20px] bg-[var(--ppob-panel)] p-3.5 text-left hover:-translate-y-0.5 active:scale-[0.98] motion-reduce:transition-none motion-reduce:hover:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)] lg:w-auto lg:bg-[var(--ppob-card)]"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="inline-flex rounded-full bg-[var(--ppob-green-tint)] px-2 py-0.5 text-[10.5px] font-bold text-[#0E7C71]">
                        Hemat {formatRupiah(p.savings)}
                      </span>
                      <span className="mt-1.5 block truncate font-display text-sm font-bold text-[var(--ppob-text)]">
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

      {/* KOLOM KANAN STICKY KHUSUS DESKTOP (lg:col-span-4) */}
      <aside
        aria-label="Panel cepat TerasPPOB"
        className="hidden lg:sticky lg:top-[5.5rem] lg:col-span-4 lg:flex lg:flex-col lg:gap-5"
      >
        {/* Rail Card 1: Akses Cepat Nomor / Operator */}
        <section className="ppob-surface-panel rounded-[24px] p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-[15px] font-bold text-[var(--ppob-text)]">
              {recentShortcuts.length > 0 ? "Nomor sering dipakai" : "Operator populer"}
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
                      className="flex w-full items-center gap-3 rounded-2xl border border-[var(--ppob-line)] bg-[var(--ppob-field)] px-3 py-2.5 text-left transition-colors hover:border-[#0E7C71]/40 hover:bg-[var(--ppob-green-tint)]/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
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
                    className="flex w-full items-center gap-3 rounded-2xl border border-[var(--ppob-line)] bg-[var(--ppob-field)] px-3 py-2.5 text-left transition-colors hover:border-[#0E7C71]/40 hover:bg-[var(--ppob-green-tint)]/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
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
                  className="text-xs font-bold text-[#0E7C71] hover:underline"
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
                        className="flex w-full items-center gap-3 rounded-2xl border border-[var(--ppob-line)] bg-[var(--ppob-field)] px-3 py-2.5 text-left transition-colors hover:border-[#0E7C71]/40 hover:bg-[var(--ppob-green-tint)]/45"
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
                                  : "text-[#D97706]",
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
                  <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-[#0E7C71]" aria-hidden="true" />
                  <span>Biaya admin Rp0 dengan harga langsung dari supplier</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-[#0E7C71]" aria-hidden="true" />
                  <span>SN &amp; Token PLN 20-digit tampil instan dan terkirim ke WA</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-[#0E7C71]" aria-hidden="true" />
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
        <section className="ppob-surface-panel space-y-2.5 rounded-[24px] p-4">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--ppob-green-tint)] text-[#0E7C71]">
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
              className="flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-[var(--ppob-line)] bg-[var(--ppob-field)] px-3 text-xs font-semibold text-[var(--ppob-text)] transition-colors hover:border-[#0E7C71]/40 hover:bg-[var(--ppob-green-tint)]/50"
            >
              <HelpCircle className="size-3.5 text-[#0E7C71]" aria-hidden="true" />
              Bantuan
            </button>
            <Link
              to="/"
              className="flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-[var(--ppob-line)] bg-[var(--ppob-field)] px-3 text-xs font-semibold text-[var(--ppob-text)] transition-colors hover:border-[#0E7C71]/40 hover:bg-[var(--ppob-green-tint)]/50"
            >
              <Store className="size-3.5 text-[#0E7C71]" aria-hidden="true" />
              Marketplace
            </Link>
          </div>
        </section>
      </aside>
    </div>
  );
}
