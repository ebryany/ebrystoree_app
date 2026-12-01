import { useId, useRef, type KeyboardEvent } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  CheckCheck,
  Download,
  MessagesSquare,
  Package,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Store,
} from "lucide-react";

import type { HomePillarKey } from "@/components/home/hero";
import { TerasMark } from "@/components/threads/teras-brand";
import { formatRupiah, priceDetails } from "@/lib/format";
import type { ShelfProduct } from "@/lib/catalog.functions";
import { cn } from "@/lib/utils";

type PillarDetail = {
  key: HomePillarKey;
  index: string;
  title: string;
  summary: string;
  ctaLabel: string;
  ctaTo: "/dashboard" | "/produk" | "/dashboard/chat" | "/auth";
};

const PILLARS: PillarDetail[] = [
  {
    key: "teras",
    index: "01",
    title: "Teras & Klip",
    summary:
      "Unggah utas atau video pendek, sematkan kartu produk langsung dari etalase, dan aktifkan Auto-DM untuk membalas komentar kata kunci secara otomatis.",
    ctaLabel: "Buka feed Teras",
    ctaTo: "/dashboard",
  },
  {
    key: "marketplace",
    index: "02",
    title: "Marketplace Digital & Jasa",
    summary:
      "Beli produk digital dengan akses unduhan terbit otomatis, atau pesan jasa seller dengan perjanjian kerja tertulis dan dana ditahan di escrow.",
    ctaLabel: "Lihat katalog produk",
    ctaTo: "/produk",
  },
  {
    key: "chat",
    index: "03",
    title: "Chat Toko ala WhatsApp",
    summary:
      "Tanya detail produk sebelum bayar, kirim kartu katalog langsung di dalam obrolan, pantau status baca, dan selesaikan pembelian tanpa pindah aplikasi.",
    ctaLabel: "Buka ruang chat",
    ctaTo: "/dashboard/chat",
  },
];

/**
 * Section 2-kolom asimetris: narasi 3 pilar di kiri dan kolase 3 kartu UI nyata
 * Ebrystore di kanan (adaptif lewat @container query, tanpa grafik fiktif).
 */
export function PillarShowcase({
  activePillar,
  onSelectPillar,
  sampleProduct = null,
  isAuthenticated = false,
}: {
  activePillar: HomePillarKey;
  onSelectPillar: (pillar: HomePillarKey) => void;
  sampleProduct?: ShelfProduct | null;
  isAuthenticated?: boolean;
}) {
  const baseId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeIndex = Math.max(
    0,
    PILLARS.findIndex((p) => p.key === activePillar),
  );
  const current = PILLARS[activeIndex] ?? PILLARS[0];

  const displayName = sampleProduct?.name ?? "Paket Template Desain & Aset Digital";
  const displayStore = sampleProduct?.store_name ?? "Toko Terverifikasi";
  const computedPrice = sampleProduct
    ? priceDetails(sampleProduct.price, sampleProduct.discount_price).price
    : null;

  function onTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      event.preventDefault();
      const next = (activeIndex + 1) % PILLARS.length;
      onSelectPillar(PILLARS[next].key);
      tabRefs.current[next]?.focus();
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      event.preventDefault();
      const prev = (activeIndex - 1 + PILLARS.length) % PILLARS.length;
      onSelectPillar(PILLARS[prev].key);
      tabRefs.current[prev]?.focus();
    }
  }

  const resolvedCtaTo =
    current.ctaTo === "/dashboard/chat" && !isAuthenticated ? "/auth" : current.ctaTo;

  return (
    <section
      id="pilar-ekosistem"
      aria-labelledby={`${baseId}-heading`}
      className="border-b border-border bg-card"
    >
      <div className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 sm:py-16 lg:border-x lg:border-border/70 lg:px-10 lg:py-20 2xl:max-w-[88rem]">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.15fr)] lg:items-center lg:gap-12">
          {/* Kolom Kiri: Narasi + Pemilih 3 Pilar */}
          <div className="min-w-0">
            <h2
              id={`${baseId}-heading`}
              className="font-display text-2xl font-bold leading-tight tracking-tight text-foreground sm:text-3xl"
            >
              Dari unggahan Teras sampai <span className="text-primary">pesanan selesai</span>
            </h2>
            <p className="mt-3 max-w-lg text-sm leading-relaxed text-muted-foreground">
              Tiga ruang utama Ebrystore saling terhubung agar konten kreator, etalase toko, dan
              obrolan transaksi tidak tercerai di aplikasi berbeda.
            </p>

            <div
              role="tablist"
              aria-label="Pilih pilar Ebrystore"
              aria-orientation="vertical"
              onKeyDown={onTabKeyDown}
              className="mt-6 space-y-2"
            >
              {PILLARS.map((pillar, i) => {
                const selected = pillar.key === activePillar;
                return (
                  <button
                    key={pillar.key}
                    ref={(el) => {
                      tabRefs.current[i] = el;
                    }}
                    id={`${baseId}-tab-${pillar.key}`}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => onSelectPillar(pillar.key)}
                    className={cn(
                      "group relative flex w-full items-start gap-3.5 rounded-2xl border p-4 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                      selected
                        ? "border-primary/35 bg-surface-selected/55"
                        : "border-transparent bg-transparent hover:border-border hover:bg-surface/65",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg font-mono text-xs font-bold tabular-nums",
                        selected
                          ? "bg-primary text-primary-foreground"
                          : "border border-border bg-card text-muted-foreground",
                      )}
                    >
                      {pillar.index}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-display text-sm font-bold text-foreground sm:text-base">
                        {pillar.title}
                      </span>
                      <span className="mt-1 block text-xs leading-relaxed text-muted-foreground sm:text-sm">
                        {pillar.summary}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link
                to={resolvedCtaTo}
                className="inline-flex min-h-11 items-center gap-2 rounded-control bg-primary px-5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>{current.ctaLabel}</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              <a
                href="#etalase-langsung"
                className="inline-flex min-h-11 items-center rounded-control border border-border bg-card px-4 text-sm font-semibold text-foreground transition-colors hover:border-primary/45 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Lihat etalase live
              </a>
            </div>
          </div>

          {/* Kolom Kanan: Kolase Kartu UI Nyata (container-type: inline-size) */}
          <div
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-${current.key}`}
            className="ebry-pillar-stage relative rounded-3xl border border-border bg-surface/85 p-4 sm:p-6"
          >
            <div className="ebry-pillar-collage grid gap-3.5">
              {/* Kartu 1: Teras Post + Kartu Produk Tersemat */}
              <article
                className={cn(
                  "rounded-2xl border bg-card p-4 transition-[transform,opacity,box-shadow,border-color] duration-200 motion-reduce:transition-none",
                  activePillar === "teras"
                    ? "border-primary/45 shadow-[var(--elev-2)] opacity-100"
                    : "border-border opacity-80",
                )}
              >
                <header className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-selected text-primary">
                      <TerasMark className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-foreground">Teras Ebrystore</p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {sampleProduct ? displayStore : "Contoh kiriman kreator"}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-md border border-border bg-surface px-2 py-0.5 text-[10px] font-semibold text-primary">
                    Auto-DM aktif
                  </span>
                </header>

                <p className="mt-2.5 text-xs leading-relaxed text-foreground">
                  Balas <span className="font-mono font-semibold text-primary">MAU</span> di kolom
                  balasan atau langsung ketuk kartu katalog di bawah untuk checkout cepat.
                </p>

                <div className="mt-3 flex items-center gap-2.5 rounded-xl border border-border bg-surface/75 p-2.5">
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg border border-border bg-card text-accent">
                    <Package className="size-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-foreground">{displayName}</p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Store className="size-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">{displayStore}</span>
                      {computedPrice !== null ? (
                        <span className="font-bold tabular-nums text-price">
                          {formatRupiah(computedPrice)}
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground">
                    <ShoppingCart className="size-3" aria-hidden="true" />
                    Beli
                  </span>
                </div>
              </article>

              {/* Kartu 2: Chat Toko bergaya WhatsApp */}
              <article
                className={cn(
                  "overflow-hidden rounded-2xl border bg-card transition-[transform,opacity,box-shadow,border-color] duration-200 motion-reduce:transition-none",
                  activePillar === "chat"
                    ? "border-primary/45 shadow-[var(--elev-2)] opacity-100"
                    : "border-border opacity-80",
                )}
              >
                <header className="flex items-center justify-between gap-2 border-b border-wa-border bg-wa-chrome px-3.5 py-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-wa-brand text-wa-brand-fg">
                      <MessagesSquare className="size-3.5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-foreground">{displayStore}</p>
                      <p className="text-[10px] font-medium text-wa-brand">Chat toko real-time</p>
                    </div>
                  </div>
                  <span className="rounded-md bg-wa-pill-active px-2 py-0.5 text-[10px] font-semibold text-wa-pill-active-fg">
                    Chat WA
                  </span>
                </header>

                <div className="space-y-2 bg-chat-wallpaper p-3">
                  <div className="max-w-[85%] rounded-xl rounded-tl-sm bg-wa-in px-3 py-2 text-xs leading-relaxed text-wa-in-fg shadow-[var(--elev-1)]">
                    Kak, setelah bayar QRIS apakah file langsung bisa diunduh?
                  </div>
                  <div className="ml-auto max-w-[88%] rounded-xl rounded-tr-sm bg-chat-out px-3 py-2 text-xs leading-relaxed text-chat-out-foreground shadow-[var(--elev-1)]">
                    <p>
                      Langsung aktif otomatis di menu Produk Saya, atau bisa lanjut diskusi di sini.
                    </p>
                    <p className="mt-1 flex items-center justify-end gap-1 text-[10px] tabular-nums text-wa-out-meta">
                      <span>Dibaca</span>
                      <CheckCheck className="size-3.5 text-wa-tick-read" aria-hidden="true" />
                    </p>
                  </div>
                </div>
              </article>

              {/* Kartu 3: Status Marketplace, Auto-Delivery & Escrow */}
              <article
                className={cn(
                  "ebry-pillar-wide rounded-2xl border bg-card p-4 transition-[transform,opacity,box-shadow,border-color] duration-200 motion-reduce:transition-none",
                  activePillar === "marketplace"
                    ? "border-primary/45 shadow-[var(--elev-2)] opacity-100"
                    : "border-border opacity-80",
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                      <ShoppingBag className="size-4" aria-hidden="true" />
                    </span>
                    <div>
                      <p className="text-xs font-bold text-foreground">
                        Pembayaran &amp; Serah Terima Otomatis
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Satu alur untuk produk instan maupun jasa seller
                      </p>
                    </div>
                  </div>
                  <span className="rounded-md bg-success/15 px-2 py-0.5 text-[11px] font-semibold text-success">
                    Terverifikasi
                  </span>
                </div>

                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <div className="flex items-start gap-2 rounded-xl border border-border bg-surface/65 p-2.5">
                    <Download className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-foreground">Produk Digital</p>
                      <p className="text-[11px] text-muted-foreground">
                        Akses file langsung terbuka di akun setelah bayar.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2 rounded-xl border border-border bg-surface/65 p-2.5">
                    <ShieldCheck
                      className="mt-0.5 size-4 shrink-0 text-accent"
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-foreground">Escrow Jasa</p>
                      <p className="text-[11px] text-muted-foreground">
                        Dana diteruskan ke seller setelah hasil Anda terima.
                      </p>
                    </div>
                  </div>
                </div>
              </article>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
