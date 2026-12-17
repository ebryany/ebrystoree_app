import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Download,
  MessagesSquare,
  Package,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Star,
  Store,
  Wallet,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import { TerasMark } from "@/components/threads/teras-brand";
import { useWebsiteSettings } from "@/hooks/use-website-settings";
import type { HomeEcosystemStats, ShelfProduct } from "@/lib/catalog.functions";
import { formatRupiah, priceDetails } from "@/lib/format";
import { ANDROID_APP_RELEASE } from "@/lib/mobile-app-release";
import { homeBannerSlides } from "@/lib/website-settings";
import { cn, isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";

type BannerSlide = ReturnType<typeof homeBannerSlides>[number];

export type HomePillarKey = "teras" | "marketplace" | "chat";

export type HomeHeroStoreBadge = {
  name: string;
  slug: string;
  logoUrl?: string | null;
};

export type HomeHeroProps = {
  isAuthenticated?: boolean;
  stats?: HomeEcosystemStats | null;
  stores?: HomeHeroStoreBadge[];
  sampleProduct?: ShelfProduct | null;
  activePillar?: HomePillarKey;
  onSelectPillar?: (pillar: HomePillarKey) => void;
  platformRating?: { average: number; total: number } | null;
};

const HERO_PILLARS: Array<{
  key: HomePillarKey;
  index: string;
  label: string;
  description: string;
}> = [
    {
      key: "teras",
      index: "01",
      label: "Teras & Klip",
      description: "Unggah utas, video pendek, dan balas komentar pembeli lewat Auto-DM.",
    },
    {
      key: "marketplace",
      index: "02",
      label: "Marketplace",
      description: "Produk digital terkirim otomatis. Uang jasa ditahan di escrow sampai pekerjaan selesai.",
    },
    {
      key: "chat",
      index: "03",
      label: "Chat Toko",
      description: "Chat ala WhatsApp. Kirim kartu produk, pembeli bisa bayar dari obrolan.",
    },
  ];

function PillarIcon({ pillar, className }: { pillar: HomePillarKey; className?: string }) {
  if (pillar === "teras") {
    return <TerasMark className={cn("size-4", className)} />;
  }
  if (pillar === "marketplace") {
    return <ShoppingBag className={cn("size-4", className)} aria-hidden="true" />;
  }
  return <MessagesSquare className={cn("size-4", className)} aria-hidden="true" />;
}

/**
 * Carousel banner promo berbasis native CSS scroll-snap.
 * Tetap dipertahankan dan diekspor agar banner unggahan admin tetap tampil
 * secara kondisional di awal Babak 2 tanpa menutupi Hero SaaS 3-Pilar.
 * Mengikuti pola Modern Web Guidance:
 * - Slide 0 memakai fetchPriority="high" tanpa loading="lazy";
 *   slide berikutnya memakai fetchPriority="low" + loading="lazy".
 * - Kontrol Previous/Next berada sebelum track di DOM dengan pengalihan fokus di ujung slide.
 */
export function PromoBannerCarousel({
  slides,
  posX,
  posY,
}: {
  slides: BannerSlide[];
  posX: number;
  posY: number;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const prevRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const settledRef = useRef(0);
  const pendingRef = useRef<number | null>(null);
  const userInitiatedRef = useRef(false);
  const [active, setActive] = useState(0);
  const [announcement, setAnnouncement] = useState("");

  const total = slides.length;
  const isFirst = active === 0;
  const isLast = active === total - 1;

  const nearestSlide = useCallback(() => {
    const track = trackRef.current;
    if (!track || total <= 1) return 0;
    const width = track.clientWidth;
    if (width <= 0) return 0;
    return Math.max(0, Math.min(total - 1, Math.round(track.scrollLeft / width)));
  }, [total]);

  const scrollToSlide = useCallback(
    (target: number) => {
      const track = trackRef.current;
      if (!track || total <= 1) return;
      const clamped = Math.max(0, Math.min(total - 1, target));
      userInitiatedRef.current = true;
      pendingRef.current = clamped;
      setActive(clamped);
      const slideEl = track.children[clamped] as HTMLElement | undefined;
      if (slideEl) {
        const reduced =
          typeof window !== "undefined" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        track.scrollTo({
          left: slideEl.offsetLeft,
          behavior: reduced ? "auto" : "smooth",
        });
      }
    },
    [total],
  );

  const handleStep = useCallback(
    (dir: -1 | 1) => {
      const base = pendingRef.current ?? active;
      const next = Math.max(0, Math.min(total - 1, base + dir));
      if (next === base) return;
      scrollToSlide(next);
      if (dir === -1 && next === 0) {
        nextRef.current?.focus();
      } else if (dir === 1 && next === total - 1) {
        prevRef.current?.focus();
      }
    },
    [active, scrollToSlide, total],
  );

  useEffect(() => {
    const track = trackRef.current;
    if (!track || total <= 1) return;

    let rafId = 0;
    let fallbackTimer = 0;
    const supportsScrollEnd = "onscrollend" in window;

    const handleSettle = () => {
      const idx = nearestSlide();
      pendingRef.current = null;
      setActive(idx);
      if (userInitiatedRef.current && idx !== settledRef.current) {
        settledRef.current = idx;
        setAnnouncement(`Slide ${idx + 1} dari ${total}`);
      }
      userInitiatedRef.current = false;
    };

    const handleScroll = () => {
      if (pendingRef.current === null) {
        userInitiatedRef.current = true;
        if (!rafId) {
          rafId = window.requestAnimationFrame(() => {
            rafId = 0;
            const idx = nearestSlide();
            setActive((prev) => (prev === idx ? prev : idx));
          });
        }
      }
      if (!supportsScrollEnd) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = window.setTimeout(handleSettle, 140);
      }
    };

    track.addEventListener("scroll", handleScroll, { passive: true });
    if (supportsScrollEnd) {
      track.addEventListener("scrollend", handleSettle);
    }
    return () => {
      track.removeEventListener("scroll", handleScroll);
      if (supportsScrollEnd) {
        track.removeEventListener("scrollend", handleSettle);
      }
      if (rafId) window.cancelAnimationFrame(rafId);
      if (fallbackTimer) window.clearTimeout(fallbackTimer);
    };
  }, [nearestSlide, total]);

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label="Promo Ebrystore"
      className="relative min-w-0 overflow-hidden rounded-2xl border border-border bg-card shadow-[var(--elev-1)]"
    >
      {total > 1 ? (
        <div className="pointer-events-none absolute inset-x-2.5 top-1/2 z-10 flex -translate-y-1/2 justify-between">
          <button
            ref={prevRef}
            type="button"
            disabled={isFirst}
            onClick={() => handleStep(-1)}
            aria-label="Slide promo sebelumnya"
            className="pointer-events-auto grid size-11 place-items-center rounded-full border border-border bg-card/95 text-foreground shadow-card transition-colors hover:bg-card disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
          >
            <ChevronLeft className="size-5" aria-hidden="true" />
          </button>
          <button
            ref={nextRef}
            type="button"
            disabled={isLast}
            onClick={() => handleStep(1)}
            aria-label="Slide promo berikutnya"
            className="pointer-events-auto grid size-11 place-items-center rounded-full border border-border bg-card/95 text-foreground shadow-card transition-colors hover:bg-card disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
          >
            <ChevronRight className="size-5" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <div
        ref={trackRef}
        tabIndex={0}
        role="group"
        aria-label="Daftar slide promo"
        className="ebry-carousel-track h-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {slides.map((slide, i) => (
          <div
            key={`${i}-${slide.imageUrl}`}
            role="group"
            aria-roledescription="slide"
            aria-label={`Slide ${i + 1} dari ${total}`}
            className="relative aspect-[16/9] w-full shrink-0 snap-center bg-surface sm:aspect-[16/7] lg:aspect-auto lg:min-h-[260px]"
          >
            <picture>
              {slide.mobileUrl ? (
                <source media="(max-width: 639px)" srcSet={slide.mobileUrl} />
              ) : null}
              <img
                src={slide.imageUrl}
                alt={slide.alt || `Promo Ebrystore ${i + 1}`}
                width={1200}
                height={525}
                fetchPriority={i === 0 ? "high" : "low"}
                loading={i === 0 ? undefined : "lazy"}
                decoding="async"
                style={{ objectPosition: `${posX}% ${posY}%` }}
                className="size-full object-cover"
              />
            </picture>
          </div>
        ))}
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>

      {total > 1 ? (
        <nav
          aria-label="Pilih slide promo"
          className="absolute inset-x-0 bottom-2 z-10 flex items-center justify-center gap-0.5"
        >
          {slides.map((slide, i) => {
            const current = i === active;
            return (
              <button
                key={`marker-${i}-${slide.imageUrl}`}
                type="button"
                onClick={() => scrollToSlide(i)}
                aria-label={`Buka slide ${i + 1} dari ${total}`}
                aria-current={current ? "true" : undefined}
                className="grid min-h-11 min-w-8 place-items-center px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "block h-2.5 rounded-full border transition-all duration-200 motion-reduce:transition-none",
                    current
                      ? "w-7 border-primary-foreground/90 bg-primary shadow-sm"
                      : "w-2.5 border-foreground/30 bg-card/90 hover:bg-card",
                  )}
                />
              </button>
            );
          })}
        </nav>
      ) : null}
    </div>
  );
}

/**
 * Hero beranda Modern SaaS dalam identitas Ebrystore (Ink-Teal + Ivory):
 * - Kanvas studio terang dengan skylight radial `in oklab` halus dan garis bingkai arsitektural.
 * - Kolom kiri: judul display Sora dua warna berdaya kontras tinggi (`text-primary`), ringkasan,
 *   CTA taktil berlapis bayangan halus, serta baris bukti nyata dari database & APK Android.
 * - Kolom kanan: panggung produk interaktif "frame-within-frame" (recessed bezel + elevated stage)
 *   dengan segmented switcher 3 pilar yang langsung menampilkan pratinjau alur nyata di atas lipatan.
 */
export function HomeHero({
  isAuthenticated = false,
  stats = null,
  stores = [],
  sampleProduct = null,
  activePillar = "teras",
  onSelectPillar,
  platformRating = null,
}: HomeHeroProps = {}) {
  const settings = useWebsiteSettings();
  const reduced = useReducedMotion();
  const brandName = String(settings.store_name ?? "Ebrystore");
  const logoUrl = isRenderableImageUrl(settings.site_logo_url)
    ? String(settings.site_logo_url)
    : null;

  const catalogTotal = (stats?.productCount ?? 0) + (stats?.serviceCount ?? 0);
  const activeStores = stats?.activeStoreCount ?? 0;
  const visibleStores = stores.slice(0, 3);
  const currentPillar = HERO_PILLARS.find((p) => p.key === activePillar) ?? HERO_PILLARS[0];

  const previewName = sampleProduct?.name ?? "Template Produk Digital";
  const previewStore = sampleProduct?.store_name ?? visibleStores[0]?.name ?? "Toko Aktif Ebrystore";
  const previewPrice = sampleProduct
    ? priceDetails(sampleProduct.price, sampleProduct.discount_price).price
    : null;

  function handleSelectPillar(pillar: HomePillarKey) {
    onSelectPillar?.(pillar);
  }

  return (
    <section
      aria-labelledby="hero-heading"
      className="border-b border-border bg-surface/65 dark:bg-background lg:px-5 lg:py-5"
    >
      <div className="saas-hero-canvas relative mx-auto w-full max-w-[92rem] overflow-hidden lg:rounded-[28px] lg:border lg:border-border">
        {/* Garis pendaftaran arsitektural halus di sudut desktop (tanpa wallpaper grid) */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-5 top-5 hidden font-mono text-xs text-border select-none lg:block"
        >
          +
        </span>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-5 top-5 hidden font-mono text-xs text-border select-none lg:block"
        >
          +
        </span>

        <div className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6 sm:py-14 lg:px-10 lg:py-16 2xl:max-w-[84rem]">
          <div className="grid gap-10 lg:grid-cols-12 lg:items-center lg:gap-12">
            {/* Kolom Kiri: Tipografi Modern SaaS, CTA taktil, dan bukti katalog nyata */}
            <div className="min-w-0 lg:col-span-6">
              <div className="mb-5 inline-flex items-center gap-2.5 text-sm font-semibold text-foreground">
                <span className="grid size-8 shrink-0 place-items-center rounded-xl border border-border bg-card shadow-[var(--elev-1)]">
                  {logoUrl ? (
                    <img
                      src={optimizedMediaUrl(logoUrl, 96)}
                      alt={`Logo ${brandName}`}
                      width={20}
                      height={20}
                      fetchPriority="high"
                      decoding="async"
                      className="size-5 object-contain"
                    />
                  ) : (
                    <TerasMark className="size-4 text-primary" />
                  )}
                </span>
                <span>{brandName}</span>
                <span aria-hidden="true" className="text-border">
                  /
                </span>
                <span className="font-normal text-muted-foreground">
                  Teras, Marketplace &amp; PPOB
                </span>
              </div>

              <h1
                id="hero-heading"
                className="max-w-[16ch] text-balance font-display text-[clamp(2.25rem,1.45rem+2.8vw,3.75rem)] font-bold leading-[1.04] tracking-[-0.042em] text-foreground"
              >
                Satu ruang untuk konten,{" "}
                <span className="text-primary">jual beli digital</span>, dan chat toko
              </h1>

              <p className="mt-5 max-w-[50ch] text-pretty text-sm leading-relaxed text-muted-foreground sm:text-base">
                Unggah karya di Teras, jual produk digital otomatis dan jasa ber-escrow, lalu jawab
                pembeli lewat chat ala WhatsApp. Isi pulsa, data, dan token PLN 24 jam lewat{" "}
                <Link
                  to="/terasppob"
                  className="font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  TerasPPOB
                </Link>
                .
              </p>

              {/* Aksi utama taktil */}
              <div className="mt-7 flex flex-col gap-2.5 min-[400px]:flex-row min-[400px]:flex-wrap min-[400px]:items-center sm:mt-8 sm:gap-3">
                {isAuthenticated ? (
                  <Link
                    to="/dashboard"
                    className="saas-btn-primary inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    Buka Teras
                  </Link>
                ) : (
                  <Link
                    to="/auth"
                    search={{ mode: "daftar" }}
                    className="saas-btn-primary inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    Daftar gratis
                  </Link>
                )}

                <a
                  href="#etalase-langsung"
                  className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border bg-card px-5 text-sm font-semibold text-foreground shadow-[var(--elev-1)] transition-colors hover:border-primary/45 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  Jelajahi katalog
                </a>
              </div>

              {/* Pita bukti nyata dari database + rating publik + APK Android */}
              <div className="mt-8 space-y-3 border-t border-border/80 pt-5 text-xs text-muted-foreground">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <a
                    href="#etalase-langsung"
                    className="inline-flex min-h-11 items-center gap-2.5 rounded-lg transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    {visibleStores.length > 0 ? (
                      <span className="flex -space-x-2" aria-hidden="true">
                        {visibleStores.map((store) => (
                          <span
                            key={store.slug}
                            className="grid size-6 place-items-center overflow-hidden rounded-full border-2 border-card bg-surface-selected text-[0.65rem] font-bold text-primary"
                          >
                            {isRenderableImageUrl(store.logoUrl) ? (
                              <img
                                src={optimizedMediaUrl(store.logoUrl!, 96)}
                                alt=""
                                width={24}
                                height={24}
                                decoding="async"
                                className="size-full object-cover"
                              />
                            ) : (
                              store.name.trim().slice(0, 1).toUpperCase()
                            )}
                          </span>
                        ))}
                      </span>
                    ) : (
                      <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden="true" />
                    )}
                    <span className="tabular-nums">
                      {catalogTotal > 0 ? (
                        <>
                          <strong className="font-semibold text-foreground">
                            {catalogTotal.toLocaleString("id-ID")} produk &amp; jasa
                          </strong>
                          {activeStores > 0
                            ? ` dari ${activeStores.toLocaleString("id-ID")} toko terverifikasi`
                            : " siap dipesan lewat QRIS & Saldo"}
                        </>
                      ) : (
                        <>
                          <strong className="font-semibold text-foreground">
                            QRIS, Saldo &amp; escrow aktif
                          </strong>{" "}
                          untuk produk digital dan jasa
                        </>
                      )}
                    </span>
                  </a>

                  {platformRating && platformRating.total > 0 ? (
                    <>
                      <span aria-hidden="true" className="hidden h-4 w-px bg-border sm:block" />
                      <a
                        href="#rating-ebrystore"
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        <Star
                          className="size-3.5 shrink-0 fill-warning text-warning"
                          aria-hidden="true"
                        />
                        <span className="tabular-nums">
                          <strong className="font-semibold text-foreground">
                            {platformRating.average.toFixed(1)}
                          </strong>{" "}
                          ({platformRating.total} rating Ebrystore)
                        </span>
                      </a>
                    </>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={ANDROID_APP_RELEASE.arm64.href}
                    download={ANDROID_APP_RELEASE.arm64.fileName}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-primary/35 bg-surface-selected px-3.5 text-xs font-semibold text-primary transition-colors hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <Download className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>Unduh APK</span>
                  </a>
                  <a
                    href="#download-app"
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <Smartphone className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                    <span className="tabular-nums">
                      Android v{ANDROID_APP_RELEASE.version} ({ANDROID_APP_RELEASE.arm64.sizeLabel})
                      · SHA-256
                    </span>
                  </a>
                </div>
              </div>
            </div>

            {/* Kolom Kanan: Panggung Produk Modern SaaS ("Frame-Within-Frame") */}
            <div className="min-w-0 lg:col-span-6">
              <div className="saas-bezel-stage rounded-[24px] p-2.5 sm:p-3.5">
                {/* Segmented Control Tray 3 Pilar */}
                <div
                  role="group"
                  aria-label={`Tiga pilar ${brandName}`}
                  className="grid grid-cols-3 gap-1 rounded-xl border border-border/80 bg-surface p-1"
                >
                  {HERO_PILLARS.map((pillar) => {
                    const selected = activePillar === pillar.key;
                    return (
                      <button
                        key={pillar.key}
                        type="button"
                        onClick={() => handleSelectPillar(pillar.key)}
                        aria-pressed={selected}
                        className={cn(
                          "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none sm:text-[13px]",
                          selected
                            ? "bg-card text-foreground shadow-[var(--elev-1)] ring-1 ring-border/70"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <PillarIcon
                          pillar={pillar.key}
                          className={cn("size-3.5 shrink-0", selected ? "text-primary" : "")}
                        />
                        <span className="truncate">{pillar.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Jendela Pratinjau Produk Elevasi */}
                <div className="saas-stage-card mt-2.5 overflow-hidden rounded-2xl">
                  <div className="flex items-center justify-between gap-2 border-b border-border bg-surface/60 px-4 py-2.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="font-mono text-[11px] font-bold tabular-nums text-primary">
                        {currentPillar.index}
                      </span>
                      <span className="truncate text-xs font-semibold text-foreground">
                        {currentPillar.label}
                      </span>
                    </div>
                    <a
                      href="#pilar-ekosistem"
                      className="inline-flex min-h-9 shrink-0 items-center rounded-md px-2 text-xs font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      Lihat simulasi
                    </a>
                  </div>

                  <div className="p-4 sm:p-5">
                    <AnimatePresence mode="wait" initial={false}>
                      {activePillar === "teras" ? (
                        <motion.div
                          key="hero-preview-teras"
                          initial={reduced ? false : { opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={reduced ? undefined : { opacity: 0, y: -4 }}
                          transition={reduced ? { duration: 0 } : { duration: 0.16, ease: "linear" }}
                          className="space-y-3.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-selected text-primary">
                                <TerasMark className="size-4" />
                              </span>
                              <div className="min-w-0">
                                <p className="truncate text-sm font-bold text-foreground">
                                  {previewStore}
                                </p>
                                <p className="truncate text-xs text-muted-foreground">
                                  Utas &amp; Klip · Tertaut ke katalog
                                </p>
                              </div>
                            </div>
                            <span className="shrink-0 rounded-md bg-surface-selected px-2 py-0.5 text-[11px] font-semibold text-primary">
                              Auto-DM
                            </span>
                          </div>

                          <p className="text-xs leading-relaxed text-foreground sm:text-sm">
                            Balas{" "}
                            <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-xs font-semibold text-primary">
                              MAU
                            </span>{" "}
                            di komentar untuk terima tautan produk otomatis di chat.
                          </p>

                          <div className="flex items-center gap-3 rounded-xl border border-border bg-surface/75 p-3">
                            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-card text-primary shadow-[var(--elev-1)]">
                              <Package className="size-4" aria-hidden="true" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-foreground sm:text-sm">
                                {previewName}
                              </p>
                              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                                <Store className="size-3 shrink-0" aria-hidden="true" />
                                <span className="truncate">{previewStore}</span>
                                {previewPrice !== null ? (
                                  <span className="font-bold tabular-nums text-price">
                                    · {formatRupiah(previewPrice)}
                                  </span>
                                ) : null}
                              </p>
                            </div>
                            <span className="shrink-0 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">
                              Beli
                            </span>
                          </div>
                        </motion.div>
                      ) : activePillar === "marketplace" ? (
                        <motion.div
                          key="hero-preview-marketplace"
                          initial={reduced ? false : { opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={reduced ? undefined : { opacity: 0, y: -4 }}
                          transition={reduced ? { duration: 0 } : { duration: 0.16, ease: "linear" }}
                          className="space-y-3"
                        >
                          <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface/75 px-3.5 py-3">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <Wallet className="size-4 shrink-0 text-primary" aria-hidden="true" />
                              <div className="min-w-0">
                                <p className="truncate text-xs font-semibold text-foreground sm:text-sm">
                                  {previewName}
                                </p>
                                <p className="text-[11px] text-muted-foreground">
                                  QRIS &amp; Saldo Ebrystore
                                </p>
                              </div>
                            </div>
                            {previewPrice !== null ? (
                              <span className="shrink-0 font-display text-sm font-bold tabular-nums text-price">
                                {formatRupiah(previewPrice)}
                              </span>
                            ) : null}
                          </div>

                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            <div className="rounded-xl border border-border bg-card p-3">
                              <p className="text-xs font-bold text-foreground">Produk digital</p>
                              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                File langsung terbuka di akun setelah pembayaran terverifikasi.
                              </p>
                            </div>
                            <div className="rounded-xl border border-primary/30 bg-surface-selected/55 p-3">
                              <p className="text-xs font-bold text-foreground">Escrow jasa</p>
                              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                Dana ditahan sistem sampai hasil pekerjaan kamu terima.
                              </p>
                            </div>
                          </div>
                        </motion.div>
                      ) : (
                        <motion.div
                          key="hero-preview-chat"
                          initial={reduced ? false : { opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={reduced ? undefined : { opacity: 0, y: -4 }}
                          transition={reduced ? { duration: 0 } : { duration: 0.16, ease: "linear" }}
                          className="space-y-2.5 rounded-xl border border-wa-border bg-chat-wallpaper p-3.5"
                        >
                          <div className="max-w-[88%] rounded-xl rounded-tl-sm bg-wa-in px-3 py-2 text-xs leading-relaxed text-wa-in-fg shadow-[var(--elev-1)]">
                            Kak, file {previewName} langsung bisa diunduh setelah bayar QRIS?
                          </div>
                          <div className="ml-auto max-w-[90%] rounded-xl rounded-tr-sm bg-chat-out px-3 py-2 text-xs leading-relaxed text-chat-out-foreground shadow-[var(--elev-1)]">
                            <p>Langsung terbuka di menu Produk Saya begitu QRIS terkonfirmasi.</p>
                            <p className="mt-1 flex items-center justify-end gap-1 text-[10px] text-wa-out-meta">
                              <span>Dibaca</span>
                              <CheckCheck className="size-3 text-wa-tick-read" aria-hidden="true" />
                            </p>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* Baris ringkas 3 pilar di kaki panggung */}
                  <div className="border-t border-border bg-surface/55 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
                    <strong className="font-semibold text-foreground">{currentPillar.label}:</strong>{" "}
                    {currentPillar.description}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
