import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Download,
  MessagesSquare,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
} from "lucide-react";

import { TerasMark } from "@/components/threads/teras-brand";
import { BorderTrail, SlidingNumber, SpotlightCard } from "@/components/home/motion-primitives";
import { useWebsiteSettings } from "@/hooks/use-website-settings";
import type { HomeEcosystemStats } from "@/lib/catalog.functions";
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
  activePillar?: HomePillarKey;
  onSelectPillar?: (pillar: HomePillarKey) => void;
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
    description: "Produk digital kirim otomatis dan jasa seller dengan dana aman di escrow.",
  },
  {
    key: "chat",
    index: "03",
    label: "Chat Toko",
    description: "Obrolan ala WhatsApp lengkap dengan kartu katalog dan beli langsung di chat.",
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
 * Hero beranda editorial terstruktur 3-Pilar (Teras & Klip, Marketplace, Chat Toko).
 * - Poros tengah tunggal (headline, subheadline, CTA utama, meta bukti & APK) yang mendarat
 *   pada dock 3-pilar berbingkai rendah sesuai DESIGN.md tanpa kartu mengambang bertabrakan.
 * - Satu pohon komponen responsif dari 390px hingga 1440px dengan kontras AA/AAA di Light & Dark.
 */
export function HomeHero({
  isAuthenticated = false,
  stats = null,
  stores = [],
  activePillar = "teras",
  onSelectPillar,
}: HomeHeroProps = {}) {
  const settings = useWebsiteSettings();
  const brandName = String(settings.store_name ?? "Ebrystore");
  const logoUrl = isRenderableImageUrl(settings.site_logo_url)
    ? String(settings.site_logo_url)
    : null;

  const catalogTotal = (stats?.productCount ?? 0) + (stats?.serviceCount ?? 0);
  const activeStores = stats?.activeStoreCount ?? 0;
  const visibleStores = stores.slice(0, 3);

  function handlePickPillar(pillar: HomePillarKey) {
    onSelectPillar?.(pillar);
    if (typeof document !== "undefined") {
      const target = document.getElementById("pilar-ekosistem");
      if (target) {
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
      }
    }
  }

  return (
    <section
      aria-labelledby="hero-heading"
      className="relative overflow-x-clip border-b border-border bg-card"
    >
      {/* Latar PatternCraft architectural grid + FeralUI calm ink-teal/ivory mesh (CSS murni, 0 KB JS) */}
      <div
        aria-hidden="true"
        className="ebry-patterncraft-grid pointer-events-none absolute inset-0"
      />
      <div aria-hidden="true" className="ebry-feral-mesh pointer-events-none absolute inset-0" />

      <div className="relative z-10 mx-auto w-full max-w-7xl px-4 pb-8 pt-10 sm:px-6 sm:pb-12 sm:pt-14 lg:border-x lg:border-border/70 lg:px-10 lg:pb-14 lg:pt-16 2xl:max-w-[88rem]">
        {/* Poros Tengah Editorial: Judul, Subjudul, dan Aksi Utama */}
        <div className="mx-auto max-w-4xl text-center">
          <h1
            id="hero-heading"
            className="text-balance font-display text-[clamp(2rem,1.35rem+2.35vw,3.25rem)] font-bold leading-[1.1] tracking-[-0.03em] text-foreground"
          >
            Satu ruang untuk konten,
            <br className="hidden sm:block" />{" "}
            <span className="text-primary">jual beli digital,</span> dan chat toko
          </h1>

          <p className="mx-auto mt-4 max-w-[56ch] text-pretty text-sm leading-relaxed text-muted-foreground sm:mt-5 sm:text-base">
            Unggah karya di Teras, jual produk digital dan jasa dengan rekber otomatis, lalu layani
            pembeli lewat chat bergaya WhatsApp tanpa pindah aplikasi.
          </p>

          {/* Aksi Utama & Sekunder Terpusat */}
          <div className="mt-6 grid grid-cols-1 gap-2.5 min-[360px]:grid-cols-2 sm:mt-7 sm:flex sm:flex-wrap sm:items-center sm:justify-center sm:gap-3">
            {isAuthenticated ? (
              <Link
                to="/dashboard"
                className="group inline-flex min-h-11 items-center justify-center gap-2 rounded-control bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-[var(--elev-1)] transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <span>Buka Teras</span>
                <ArrowRight
                  className="size-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </Link>
            ) : (
              <Link
                to="/auth"
                search={{ mode: "daftar" }}
                className="group inline-flex min-h-11 items-center justify-center gap-2 rounded-control bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-[var(--elev-1)] transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <span>Daftar gratis</span>
                <ArrowRight
                  className="size-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </Link>
            )}

            <a
              href="#etalase-langsung"
              className="ebry-transition-card inline-flex min-h-11 items-center justify-center rounded-control border border-border bg-card/95 px-5 text-sm font-semibold text-foreground hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Jelajahi katalog
            </a>
          </div>

          {/* Baris Meta Rapi: Bukti Katalog Nyata + Tautan Unduh APK Android */}
          <div className="mt-6 flex flex-col items-center justify-center gap-2.5 text-xs text-muted-foreground sm:mt-7 sm:flex-row sm:flex-wrap sm:gap-x-5 sm:gap-y-2">
            {/* Bukti Katalog Langsung dari Database */}
            <a
              href="#etalase-langsung"
              className="inline-flex min-h-11 items-center gap-2.5 rounded-control px-2.5 py-1.5 transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                      <SlidingNumber value={catalogTotal} suffix=" produk & jasa" />
                    </strong>
                    {activeStores > 0 ? (
                      <SlidingNumber
                        value={activeStores}
                        prefix=" dari "
                        suffix=" toko terverifikasi"
                      />
                    ) : (
                      " siap dipesan lewat QRIS & Saldo"
                    )}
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

            <span aria-hidden="true" className="hidden h-4 w-px bg-border sm:block" />

            {/* Baris Ringkas Unduh Aplikasi Android */}
            <div className="flex w-full max-w-sm items-center justify-between gap-2.5 rounded-xl border border-border bg-surface/65 px-3 py-1.5 text-left sm:w-auto sm:max-w-none sm:border-0 sm:bg-transparent sm:p-0 sm:text-center">
              <a
                href="#download-app"
                className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:hidden"
              >
                <Smartphone className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block truncate font-medium text-foreground tabular-nums">
                    Android v{ANDROID_APP_RELEASE.version} ({ANDROID_APP_RELEASE.arm64.sizeLabel})
                  </span>
                  <span className="block text-xs font-medium text-primary">Info &amp; SHA-256</span>
                </span>
              </a>
              <span className="hidden min-w-0 items-center gap-2 tabular-nums sm:inline-flex">
                <Smartphone className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span>
                  Android v{ANDROID_APP_RELEASE.version} ({ANDROID_APP_RELEASE.arm64.sizeLabel})
                </span>
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                <a
                  href={ANDROID_APP_RELEASE.arm64.href}
                  download={ANDROID_APP_RELEASE.arm64.fileName}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-control border border-primary/30 bg-surface-selected/70 px-3 text-xs font-semibold text-primary transition-colors hover:border-primary/55 hover:bg-surface-selected focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Download className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Unduh APK</span>
                </a>
                <a
                  href="#download-app"
                  className="hidden min-h-11 items-center rounded-control px-1.5 text-xs font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex"
                >
                  SHA-256
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* Dock 3-Pilar Terstruktur dengan BorderTrail ink-teal halus & SpotlightCard per pilar */}
        <SpotlightCard className="mx-auto mt-8 max-w-5xl rounded-2xl border border-border bg-card/95 shadow-[var(--elev-1)] sm:mt-10">
          <BorderTrail size={84} />
          {/* Header Tipis Dock: Identitas Brand + Navigasi Cepat ke Pratinjau */}
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-border bg-surface/65 px-4 py-2.5 sm:px-5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="grid size-7 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-card">
                {logoUrl ? (
                  <img
                    src={optimizedMediaUrl(logoUrl, 128)}
                    alt={`Logo ${brandName}`}
                    width={20}
                    height={20}
                    fetchPriority="high"
                    decoding="async"
                    className="size-5 object-contain"
                  />
                ) : (
                  <ShoppingBag className="size-3.5 text-primary" aria-hidden="true" />
                )}
              </span>
              <p className="truncate text-xs font-semibold text-foreground">
                Tiga pilar {brandName}
              </p>
              <span className="hidden text-xs text-muted-foreground sm:inline">
                Pilih pilar untuk melihat pratinjau langsung
              </span>
            </div>

            <a
              href="#pilar-ekosistem"
              className="group inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-primary transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>Lihat pratinjau</span>
              <ArrowRight
                className="size-3.5 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none"
                aria-hidden="true"
              />
            </a>
          </div>

          {/* Grid 3 Kolom Deterministik: 1 kolom di mobile, 3 kolom simetris di md+ */}
          <div className="relative z-10 grid grid-cols-1 divide-y divide-border md:grid-cols-3 md:divide-x md:divide-y-0">
            {HERO_PILLARS.map((pillar) => {
              const selected = activePillar === pillar.key;
              const isChat = pillar.key === "chat";
              const isTeras = pillar.key === "teras";

              return (
                <button
                  key={pillar.key}
                  type="button"
                  onClick={() => handlePickPillar(pillar.key)}
                  aria-pressed={selected}
                  className={cn(
                    "group relative flex w-full min-w-0 flex-col items-start px-4 py-4 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none sm:px-5 sm:py-5",
                    selected ? "bg-surface-selected/60" : "bg-card/90 hover:bg-surface/70",
                  )}
                >
                  {/* Garis indikator aktif fungsional di sisi atas sel */}
                  <span
                    aria-hidden="true"
                    className={cn(
                      "pointer-events-none absolute inset-x-0 top-0 h-0.5 transition-colors duration-150 motion-reduce:transition-none",
                      selected ? "bg-primary" : "bg-transparent group-hover:bg-border",
                    )}
                  />

                  <div className="flex w-full items-center justify-between gap-2">
                    <span
                      className={cn(
                        "grid size-9 shrink-0 place-items-center rounded-xl transition-transform duration-150 group-hover:scale-[1.03] motion-reduce:transition-none",
                        isChat
                          ? "bg-chat-out text-wa-brand"
                          : isTeras
                            ? "bg-surface-selected text-primary"
                            : "bg-primary/10 text-accent",
                      )}
                    >
                      <PillarIcon pillar={pillar.key} />
                    </span>

                    <span className="flex items-center gap-2">
                      {selected ? (
                        <span className="rounded-md bg-primary/12 px-2 py-0.5 text-xs font-semibold text-primary">
                          Aktif
                        </span>
                      ) : null}
                      <span
                        aria-hidden="true"
                        className="font-mono text-xs font-semibold tabular-nums text-muted-foreground"
                      >
                        {pillar.index}
                      </span>
                    </span>
                  </div>

                  <span className="mt-3.5 block font-display text-sm font-bold text-foreground transition-colors group-hover:text-primary sm:text-base">
                    {pillar.label}
                  </span>
                  <span className="mt-1 block text-xs leading-relaxed text-muted-foreground sm:text-sm">
                    {pillar.description}
                  </span>
                </button>
              );
            })}
          </div>
        </SpotlightCard>
      </div>
    </section>
  );
}
