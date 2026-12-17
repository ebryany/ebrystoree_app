import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "@tanstack/react-router";
import {
  CheckCheck,
  Download,
  MessagesSquare,
  Package,
  RotateCcw,
  Send,
  ShieldCheck,
  ShoppingCart,
  Store,
  Wallet,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import type { HomePillarKey } from "@/components/home/hero";
import {
  ScrollHairline,
  ScrollRevealItem,
  ScrollRevealSection,
} from "@/components/home/scroll-choreography";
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
      "Unggah utas atau video pendek, tempel kartu produk dari etalase, dan nyalakan Auto-DM untuk membalas komentar yang berisi kata kunci.",
    ctaLabel: "Buka feed Teras",
    ctaTo: "/dashboard",
  },
  {
    key: "marketplace",
    index: "02",
    title: "Marketplace Digital & Jasa",
    summary:
      "Produk digital bisa diunduh begitu pembayaran terverifikasi. Untuk jasa, lingkup kerja ditulis di awal dan uangnya ditahan di escrow.",
    ctaLabel: "Lihat katalog produk",
    ctaTo: "/produk",
  },
  {
    key: "chat",
    index: "03",
    title: "Chat Toko ala WhatsApp",
    summary:
      "Tanya detail sebelum bayar, kirim kartu produk di obrolan, lihat tanda sudah dibaca, dan bayar tanpa pindah aplikasi.",
    ctaLabel: "Buka ruang chat",
    ctaTo: "/dashboard/chat",
  },
];

/**
 * Section 2-kolom terbuka tanpa latar WebGL, tanpa tilt 3D, dan tanpa bingkai 3-titik:
 * - Kiri: judul editorial + tablist vertikal 3 pilar (Teras & Klip, Marketplace, Chat Toko).
 * - Kanan: pratinjau antarmuka produk interaktif dalam kartu datar berbingkai 1px.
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
  const reduced = useReducedMotion();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [dmRunId, setDmRunId] = useState(0);
  const [marketMode, setMarketMode] = useState<"digital" | "escrow">("digital");
  const [chatExtended, setChatExtended] = useState(false);

  const activeIndex = Math.max(
    0,
    PILLARS.findIndex((p) => p.key === activePillar),
  );
  const current = PILLARS[activeIndex] ?? PILLARS[0];

  const displayName = sampleProduct?.name ?? "Contoh produk digital";
  const displayStore = sampleProduct?.store_name ?? "Contoh toko";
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

  const spring = reduced
    ? { duration: 0 }
    : { type: "spring" as const, stiffness: 360, damping: 32 };

  return (
    <section
      id="pilar-ekosistem"
      aria-labelledby={`${baseId}-heading`}
      className="scroll-mt-16 border-b border-border bg-card"
    >
      <ScrollRevealSection className="mx-auto w-full max-w-7xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8 lg:py-24 2xl:max-w-[88rem]">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:items-center lg:gap-14">
          {/* Kolom Kiri: Stepper editorial 3 pilar */}
          <div className="min-w-0">
            <h2
              id={`${baseId}-heading`}
              className="font-display text-2xl font-bold leading-[1.12] tracking-[-0.03em] text-foreground sm:text-3xl lg:text-[2.35rem]"
            >
              Dari unggahan Teras sampai pesanan selesai
            </h2>

            <p className="mt-3.5 max-w-lg text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
              Kreator mengunggah di Teras, pembeli membeli dari etalase, dan pertanyaan dijawab
              lewat chat toko. Semuanya memakai akun yang sama.
            </p>

            <ScrollHairline className="mt-7" />

            <div
              role="tablist"
              aria-label="Pilih pilar Ebrystore"
              aria-orientation="vertical"
              onKeyDown={onTabKeyDown}
              className="mt-4 space-y-2"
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
                      "group relative flex w-full items-start gap-4 rounded-xl border px-4 py-4 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none sm:px-5",
                      selected
                        ? "border-border bg-surface text-foreground"
                        : "border-transparent bg-transparent text-muted-foreground hover:border-border/70 hover:bg-surface/50 hover:text-foreground",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "mt-0.5 grid size-7 shrink-0 place-items-center rounded-md font-mono text-[11px] font-bold tabular-nums transition-colors",
                        selected
                          ? "bg-primary text-primary-foreground"
                          : "border border-border bg-card text-muted-foreground",
                      )}
                    >
                      {pillar.index}
                    </span>

                    <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          "block font-display text-base font-bold tracking-tight transition-colors",
                          selected
                            ? "text-foreground"
                            : "text-foreground/80 group-hover:text-foreground",
                        )}
                      >
                        {pillar.title}
                      </span>
                      <span className="mt-1 block text-xs leading-relaxed text-muted-foreground sm:text-sm">
                        {pillar.summary}
                      </span>
                    </span>

                    {selected ? (
                      <motion.span
                        layoutId="ebry-pillar-active-line"
                        transition={spring}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-3 left-0 w-[3px] rounded-full bg-primary"
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link
                to={resolvedCtaTo}
                className="saas-btn-primary inline-flex min-h-11 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {current.ctaLabel}
              </Link>
              <a
                href="#etalase-langsung"
                className="inline-flex min-h-11 items-center rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground shadow-[var(--elev-1)] transition-colors hover:border-primary/45 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                Lihat produk yang dijual
              </a>
            </div>
          </div>

          {/* Kolom Kanan: Panggung Pratinjau Modern SaaS Frame-Within-Frame */}
          <ScrollRevealItem index={0} yOffset={16} className="min-w-0">
            <div className="saas-bezel-stage rounded-[24px] p-2.5 sm:p-3">
              <div className="saas-stage-card overflow-hidden rounded-2xl">
                <div className="flex items-center justify-between gap-3 border-b border-border bg-surface/70 px-5 py-3">
                  <span className="text-xs font-semibold text-foreground">
                    Contoh tampilan · {current.title}
                  </span>
                  <span className="font-mono text-xs font-semibold tabular-nums text-primary">
                    {current.index} / 03
                  </span>
                </div>

                <div
                  role="tabpanel"
                  aria-labelledby={`${baseId}-tab-${current.key}`}
                >
              <AnimatePresence mode="wait" initial={false}>
                {activePillar === "teras" ? (
                  <motion.div
                    key={`teras-${dmRunId}`}
                    initial={reduced ? false : { opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduced ? undefined : { opacity: 0, y: -10 }}
                    transition={reduced ? { duration: 0 } : { duration: 0.18, ease: "linear" }}
                    className="divide-y divide-border"
                  >
                    {/* Utas Teras */}
                    <div className="p-5 sm:p-6">
                      <header className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-selected text-primary">
                            <TerasMark className="size-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-foreground">
                              Teras Ebrystore
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {sampleProduct ? displayStore : "Contoh kiriman kreator"}
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 text-xs font-semibold text-primary">
                          Auto-DM aktif
                        </span>
                      </header>

                      <p className="mt-3.5 text-sm leading-relaxed text-foreground">
                        Balas <span className="font-mono font-semibold text-primary">MAU</span> di
                        kolom balasan, atau ketuk produk di bawah untuk membelinya.
                      </p>

                      {/* Baris produk tersemat (tanpa kotak bertumpuk tebal) */}
                      <div className="mt-4 flex items-center gap-3 border-y border-border/80 py-3">
                        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface-selected text-primary">
                          <Package className="size-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {displayName}
                          </p>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                            <span className="inline-flex min-w-0 items-center gap-1">
                              <Store className="size-3 shrink-0" aria-hidden="true" />
                              <span className="truncate">{displayStore}</span>
                            </span>
                            {computedPrice !== null ? (
                              <span className="font-bold tabular-nums text-price">
                                {formatRupiah(computedPrice)}
                              </span>
                            ) : null}
                          </p>
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-control bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">
                          <ShoppingCart className="size-3.5" aria-hidden="true" />
                          Beli
                        </span>
                      </div>
                    </div>

                    {/* Alur Auto-DM langsung di bawah utas (hairline list, bukan 2 card terpisah) */}
                    <div className="space-y-3 bg-surface/55 p-5 sm:p-6">
                      <motion.div
                        initial={reduced ? false : { opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={reduced ? { duration: 0 } : { delay: 0.12, duration: 0.3 }}
                        className="flex items-baseline justify-between gap-3 text-xs sm:text-sm"
                      >
                        <p className="text-foreground">
                          <span className="font-semibold text-muted-foreground">Balasan masuk</span>{" "}
                          <span className="ml-1.5 font-mono font-bold text-primary">MAU</span>
                        </p>
                        <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                          01
                        </span>
                      </motion.div>

                      <motion.div
                        initial={reduced ? false : { opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={reduced ? { duration: 0 } : { delay: 0.26, duration: 0.3 }}
                        className="flex items-baseline justify-between gap-3 border-t border-border/70 pt-3 text-xs sm:text-sm"
                      >
                        <p className="leading-relaxed text-muted-foreground">
                          <span className="font-semibold text-foreground">Auto-DM terkirim</span>{" "}
                          tautan checkout {displayName} masuk ke obrolan pembeli.
                        </p>
                        <span className="shrink-0 font-mono text-[11px] text-primary">02</span>
                      </motion.div>

                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => setDmRunId((n) => n + 1)}
                          className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <RotateCcw className="size-3.5" aria-hidden="true" />
                          Putar ulang alur Auto-DM
                        </button>
                      </div>
                    </div>
                  </motion.div>
                ) : null}

                {activePillar === "marketplace" ? (
                  <motion.div
                    key="marketplace-stage"
                    initial={reduced ? false : { opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduced ? undefined : { opacity: 0, y: -10 }}
                    transition={reduced ? { duration: 0 } : { duration: 0.18, ease: "linear" }}
                    className="divide-y divide-border"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 p-5 sm:p-6">
                      <div>
                        <p className="font-display text-base font-bold text-foreground">
                          Pembayaran &amp; Serah Terima Otomatis
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Satu alur untuk produk instan maupun jasa seller
                        </p>
                      </div>

                      <div className="inline-flex rounded-lg border border-border bg-surface p-0.5">
                        {(
                          [
                            { id: "digital", label: "Produk Digital" },
                            { id: "escrow", label: "Escrow Jasa" },
                          ] as const
                        ).map((mode) => {
                          const active = marketMode === mode.id;
                          return (
                            <button
                              key={mode.id}
                              type="button"
                              onClick={() => setMarketMode(mode.id)}
                              className={cn(
                                "relative min-h-11 rounded-md px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                active
                                  ? "text-primary-foreground"
                                  : "text-muted-foreground hover:text-foreground",
                              )}
                            >
                              {active ? (
                                <motion.span
                                  layoutId="ebry-market-mode-pill"
                                  transition={spring}
                                  className="absolute inset-0 rounded-md bg-primary"
                                />
                              ) : null}
                              <span className="relative z-10">{mode.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 bg-surface/45 px-5 py-4 sm:px-6">
                      <div className="flex min-w-0 items-center gap-3">
                        <Wallet className="size-4 shrink-0 text-primary" aria-hidden="true" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {displayName}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {displayStore} &middot; QRIS &amp; Saldo Ebrystore
                          </p>
                        </div>
                      </div>
                      {computedPrice !== null ? (
                        <p className="shrink-0 font-display text-sm font-bold tabular-nums text-price">
                          {formatRupiah(computedPrice)}
                        </p>
                      ) : null}
                    </div>

                    <AnimatePresence mode="wait" initial={false}>
                      <motion.div
                        key={marketMode}
                        initial={reduced ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={reduced ? undefined : { opacity: 0, y: -6 }}
                        transition={reduced ? { duration: 0 } : { duration: 0.2 }}
                        className="divide-y divide-border"
                      >
                        <div
                          className={cn(
                            "flex items-start gap-3 px-5 py-4 transition-colors sm:px-6",
                            marketMode === "digital" ? "bg-surface-selected/40" : "bg-card",
                          )}
                        >
                          <Download
                            className="mt-0.5 size-4 shrink-0 text-primary"
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-foreground">Produk Digital</p>
                            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                              Setelah pembayaran terverifikasi, file terbuka di menu Produk Saya.
                              Seller tidak perlu sedang online.
                            </p>
                          </div>
                        </div>

                        <div
                          className={cn(
                            "flex items-start gap-3 px-5 py-4 transition-colors sm:px-6",
                            marketMode === "escrow" ? "bg-surface-selected/40" : "bg-card",
                          )}
                        >
                          <ShieldCheck
                            className="mt-0.5 size-4 shrink-0 text-primary"
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-foreground">Escrow Jasa</p>
                            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                              Dana ditahan sistem selama pengerjaan dan baru diteruskan ke saldo
                              seller setelah hasilnya kamu terima sesuai kesepakatan.
                            </p>
                          </div>
                        </div>
                      </motion.div>
                    </AnimatePresence>
                  </motion.div>
                ) : null}

                {activePillar === "chat" ? (
                  <motion.div
                    key="chat-stage"
                    initial={reduced ? false : { opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduced ? undefined : { opacity: 0, y: -10 }}
                    transition={reduced ? { duration: 0 } : { duration: 0.18, ease: "linear" }}
                  >
                    <header className="flex items-center justify-between gap-2 border-b border-wa-border bg-wa-chrome px-4 py-3 sm:px-5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-wa-brand text-wa-brand-fg">
                          <MessagesSquare className="size-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-foreground">
                            {displayStore}
                          </p>
                          <p className="text-[11px] font-semibold text-primary">
                            Chat toko real-time
                          </p>
                        </div>
                      </div>
                      <span className="text-xs text-muted-foreground">Dalam aplikasi</span>
                    </header>

                    <div className="space-y-3 bg-chat-wallpaper p-4 sm:p-5">
                      <div className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2.5 shadow-[var(--elev-1)]">
                        <Package className="size-4 shrink-0 text-primary" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-foreground">
                            {displayName}
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {displayStore}
                            {computedPrice !== null ? (
                              <>
                                {" "}
                                &middot;{" "}
                                <span className="font-bold tabular-nums text-price">
                                  {formatRupiah(computedPrice)}
                                </span>
                              </>
                            ) : null}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-control bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground">
                          Beli
                        </span>
                      </div>

                      <div className="max-w-[85%] rounded-xl rounded-tl-sm bg-wa-in px-3.5 py-2 text-xs leading-relaxed text-wa-in-fg shadow-[var(--elev-1)]">
                        Kak, setelah bayar QRIS apakah file langsung bisa diunduh?
                      </div>

                      <div className="ml-auto max-w-[88%] rounded-xl rounded-tr-sm bg-chat-out px-3.5 py-2 text-xs leading-relaxed text-chat-out-foreground shadow-[var(--elev-1)]">
                        <p>
                          Bisa, Kak. Begitu QRIS terverifikasi, file muncul di menu Produk Saya.
                        </p>
                        <p className="mt-1 flex items-center justify-end gap-1 text-[10px] tabular-nums text-wa-out-meta">
                          <span>Dibaca</span>
                          <CheckCheck className="size-3.5 text-wa-tick-read" aria-hidden="true" />
                        </p>
                      </div>

                      {chatExtended ? (
                        <motion.div
                          initial={reduced ? false : { opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={reduced ? { duration: 0 } : { duration: 0.22 }}
                          className="space-y-2.5"
                        >
                          <div className="max-w-[82%] rounded-xl rounded-tl-sm bg-wa-in px-3.5 py-2 text-xs leading-relaxed text-wa-in-fg shadow-[var(--elev-1)]">
                            Bisa bayar pakai Saldo Ebrystore juga?
                          </div>
                          <div className="ml-auto max-w-[86%] rounded-xl rounded-tr-sm bg-chat-out px-3.5 py-2 text-xs leading-relaxed text-chat-out-foreground shadow-[var(--elev-1)]">
                            <p>Bisa. Saldo terpotong dan file bisa diunduh saat itu juga.</p>
                            <p className="mt-1 flex items-center justify-end gap-1 text-[10px] tabular-nums text-wa-out-meta">
                              <span>Dibaca</span>
                              <CheckCheck
                                className="size-3.5 text-wa-tick-read"
                                aria-hidden="true"
                              />
                            </p>
                          </div>
                        </motion.div>
                      ) : null}
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-border bg-card px-4 py-2.5 sm:px-5">
                      <span className="truncate text-xs text-muted-foreground">
                        {chatExtended
                          ? "Percakapan tersimpan bersama riwayat pesanan"
                          : "Uji balasan di ruang obrolan toko"}
                      </span>
                      <button
                        type="button"
                        onClick={() => setChatExtended((prev) => !prev)}
                        className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-control bg-primary px-3.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Send className="size-3.5" aria-hidden="true" />
                        <span>{chatExtended ? "Reset contoh" : "Tanya saldo"}</span>
                      </button>
                    </div>
                  </motion.div>
                ) : null}
                </AnimatePresence>
                </div>
              </div>
            </div>
          </ScrollRevealItem>
        </div>
      </ScrollRevealSection>
    </section>
  );
}
