import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Download,
  MessagesSquare,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Store,
} from "lucide-react";

import { TerasMark } from "@/components/threads/teras-brand";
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

const ORBIT_PILLARS: Array<{
  key: HomePillarKey;
  label: string;
  shortLabel: string;
  sublabel: string;
}> = [
  {
    key: "teras",
    label: "Teras & Klip",
    shortLabel: "Teras",
    sublabel: "Konten & Auto-DM",
  },
  {
    key: "marketplace",
    label: "Marketplace",
    shortLabel: "Katalog",
    sublabel: "Produk & Jasa",
  },
  {
    key: "chat",
    label: "Chat Toko",
    shortLabel: "Chat WA",
    sublabel: "Ala WhatsApp",
  },
];

function PillarIcon({ pillar, className }: { pillar: HomePillarKey; className?: string }) {
  if (pillar === "teras") {
    return <TerasMark className={cn("size-5", className)} />;
  }
  if (pillar === "marketplace") {
    return <ShoppingBag className={cn("size-5", className)} aria-hidden="true" />;
  }
  return <MessagesSquare className={cn("size-5", className)} aria-hidden="true" />;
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
 * Hero beranda gaya SaaS modern 3-Pilar (Teras & Klip, Marketplace Digital & Jasa, Chat Toko).
 * - Memakai bingkai struktural tipis dan palet ink-teal DESIGN.md tanpa glow biru-ungu atau angka fiktif.
 * - Busur ekosistem semilingkaran tampil penuh pada layar md+ dan beradaptasi rapi ke grid 3 kolom di 390px.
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
      <div className="ebry-saas-hero-wash mx-auto w-full max-w-7xl px-4 pb-8 pt-9 sm:px-6 sm:pb-12 sm:pt-14 lg:border-x lg:border-border/70 lg:px-10 lg:pb-14 lg:pt-16 2xl:max-w-[88rem]">
        <div className="mx-auto max-w-3xl text-center">
          <h1
            id="hero-heading"
            className="font-display text-[clamp(2rem,1.35rem+2.5vw,3.5rem)] font-bold leading-[1.09] tracking-[-0.03em] text-foreground"
          >
            <span className="block">Satu ruang untuk konten,</span>
            <span className="mt-1 inline-flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1">
              <span>jual beli</span>
              <span
                aria-hidden="true"
                className="inline-flex size-9 items-center justify-center rounded-xl border border-primary/25 bg-surface-selected text-primary align-middle sm:size-11"
              >
                <TerasMark className="size-5 sm:size-6" />
              </span>
              <span className="text-primary">digital,</span>
              <span>dan chat toko</span>
            </span>
          </h1>

          <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:mt-5 sm:text-base">
            Unggah karya di Teras, jual produk digital dan jasa dengan rekber otomatis, lalu layani
            pembeli lewat chat bergaya WhatsApp tanpa pindah aplikasi.
          </p>
        </div>

        {/* Panggung Orbit 3-Pilar: Desktop & Tablet (md+), grid deterministik tanpa tumpang tindih */}
        <div className="relative mx-auto mt-7 hidden max-w-5xl md:block lg:mt-9">
          {/* Baris atas: Flank Kiri (CTA) | Puncak Orbit (Marketplace) | Flank Kanan (Bukti DB) */}
          <div className="relative z-10 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4">
            {/* Flank Kiri: CTA Utama & Sekunder + Unduh Aplikasi Android */}
            <div className="flex flex-col items-start gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {isAuthenticated ? (
                  <Link
                    to="/dashboard"
                    className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-[var(--elev-1)] transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    <span>Buka Teras</span>
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                ) : (
                  <Link
                    to="/auth"
                    search={{ mode: "daftar" }}
                    className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-[var(--elev-1)] transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    <span>Daftar gratis</span>
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                )}
                <a
                  href="#etalase-langsung"
                  className="inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4 text-sm font-semibold text-foreground transition-colors hover:border-primary/45 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Jelajahi katalog
                </a>
              </div>

              <article
                aria-label="Unduh Aplikasi Android Ebrystore"
                className="flex w-full max-w-[376px] items-center justify-between gap-2 rounded-2xl border border-primary/25 bg-card/95 p-1.5 pl-2.5 shadow-[var(--elev-1)]"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-selected text-primary"
                  >
                    <Smartphone className="size-4" />
                  </span>
                  <div className="min-w-0 text-left">
                    <p className="truncate text-xs font-bold leading-tight text-foreground">
                      Aplikasi Android
                    </p>
                    <p className="mt-0.5 truncate text-[11px] leading-tight text-muted-foreground tabular-nums">
                      v{ANDROID_APP_RELEASE.version} · {ANDROID_APP_RELEASE.arm64.sizeLabel} ·{" "}
                      <a
                        href="#download-app"
                        className="font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        Info<span className="hidden xl:inline"> &amp; SHA-256</span>
                      </a>
                    </p>
                  </div>
                </div>
                <a
                  href={ANDROID_APP_RELEASE.arm64.href}
                  download={ANDROID_APP_RELEASE.arm64.fileName}
                  className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground shadow-[var(--elev-1)] transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 lg:px-3.5"
                >
                  <Download className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Unduh<span className="hidden lg:inline"> APK</span>
                  </span>
                </a>
              </article>
            </div>

            {/* Puncak Busur: Pilar 2 (Marketplace) */}
            <button
              type="button"
              onClick={() => handlePickPillar("marketplace")}
              aria-pressed={activePillar === "marketplace"}
              className={cn(
                "group flex min-h-12 items-center gap-2.5 rounded-2xl border bg-card px-4 py-2 text-left shadow-[var(--elev-2)] transition-[border-color,transform,box-shadow] duration-150 hover:-translate-y-0.5 hover:border-primary/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none motion-reduce:hover:translate-y-0",
                activePillar === "marketplace"
                  ? "border-primary/50 ring-2 ring-primary/15"
                  : "border-border",
              )}
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-accent">
                <PillarIcon pillar="marketplace" />
              </span>
              <span className="min-w-0">
                <span className="block whitespace-nowrap text-xs font-bold leading-tight text-foreground group-hover:text-primary">
                  Marketplace
                </span>
                <span className="block whitespace-nowrap text-[11px] leading-tight text-muted-foreground">
                  Produk &amp; Jasa
                </span>
              </span>
            </button>

            {/* Flank Kanan: Bukti Nyata dari Database (tanpa angka fiktif) */}
            <div className="flex justify-end">
              <div className="inline-flex items-center gap-3 rounded-2xl border border-border bg-card/95 px-3.5 py-2.5 shadow-[var(--elev-1)]">
                {visibleStores.length > 0 ? (
                  <div className="flex -space-x-2" aria-hidden="true">
                    {visibleStores.map((store) => (
                      <span
                        key={store.slug}
                        className="grid size-8 place-items-center overflow-hidden rounded-full border-2 border-card bg-surface-selected text-xs font-bold text-primary"
                      >
                        {isRenderableImageUrl(store.logoUrl) ? (
                          <img
                            src={optimizedMediaUrl(store.logoUrl!, 96)}
                            alt=""
                            width={32}
                            height={32}
                            decoding="async"
                            className="size-full object-cover"
                          />
                        ) : (
                          store.name.trim().slice(0, 1).toUpperCase()
                        )}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span
                    aria-hidden="true"
                    className="grid size-9 place-items-center rounded-xl bg-surface-selected text-primary"
                  >
                    <ShieldCheck className="size-4" />
                  </span>
                )}
                <div className="min-w-0 text-left">
                  {catalogTotal > 0 ? (
                    <>
                      <p className="font-display text-sm font-bold leading-tight tabular-nums text-foreground">
                        {catalogTotal.toLocaleString("id-ID")} produk &amp; jasa
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {activeStores > 0
                          ? `Dari ${activeStores.toLocaleString("id-ID")} toko terverifikasi`
                          : "Siap dipesan lewat QRIS & Saldo"}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-xs font-bold leading-tight text-foreground">
                        QRIS &amp; Saldo aktif
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        Auto-delivery &amp; escrow jasa
                      </p>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Baris orbit bawah: Busur SVG + Pilar Kiri (Teras) | Hub Pusat (Ebrystore) | Pilar Kanan (Chat Toko) */}
          <div className="relative mt-4 pt-6 pb-2">
            <svg
              viewBox="0 0 800 170"
              fill="none"
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 mx-auto h-[155px] w-full max-w-[740px] text-border"
            >
              <path d="M 75 162 A 330 220 0 0 1 725 162" stroke="currentColor" strokeWidth="1.25" />
              <path
                d="M 165 162 A 240 160 0 0 1 635 162"
                stroke="currentColor"
                strokeWidth="1"
                strokeDasharray="4 6"
                opacity="0.7"
              />
            </svg>

            <div className="relative z-10 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4 px-2 lg:px-8">
              {/* Pilar 1 Kiri: Teras & Klip */}
              <div className="flex justify-center lg:justify-start lg:pl-6">
                <button
                  type="button"
                  onClick={() => handlePickPillar("teras")}
                  aria-pressed={activePillar === "teras"}
                  className={cn(
                    "group flex min-h-12 items-center gap-2.5 rounded-2xl border bg-card px-4 py-2 text-left shadow-[var(--elev-2)] transition-[border-color,transform,box-shadow] duration-150 hover:-translate-y-0.5 hover:border-primary/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none motion-reduce:hover:translate-y-0",
                    activePillar === "teras"
                      ? "border-primary/50 ring-2 ring-primary/15"
                      : "border-border",
                  )}
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-selected text-primary">
                    <PillarIcon pillar="teras" />
                  </span>
                  <span className="min-w-0">
                    <span className="block whitespace-nowrap text-xs font-bold leading-tight text-foreground group-hover:text-primary">
                      Teras &amp; Klip
                    </span>
                    <span className="block whitespace-nowrap text-[11px] leading-tight text-muted-foreground">
                      Konten &amp; Auto-DM
                    </span>
                  </span>
                </button>
              </div>

              {/* Pusat Hub: Emblem Ebrystore + Scroll cue */}
              <div className="flex flex-col items-center">
                <div className="grid size-20 place-items-center rounded-3xl border border-border bg-card shadow-[var(--elev-2)]">
                  {logoUrl ? (
                    <img
                      src={optimizedMediaUrl(logoUrl, 128)}
                      alt={`Logo ${brandName}`}
                      width={48}
                      height={48}
                      fetchPriority="high"
                      decoding="async"
                      className="size-12 object-contain"
                    />
                  ) : (
                    <span className="grid size-13 place-items-center rounded-2xl bg-primary text-primary-foreground">
                      <ShoppingBag className="size-6" aria-hidden="true" />
                    </span>
                  )}
                </div>
                <a
                  href="#pilar-ekosistem"
                  aria-label="Lihat cara kerja tiga pilar Ebrystore"
                  className="mt-4 grid size-11 place-items-center rounded-full border border-border bg-card text-muted-foreground transition-colors hover:border-primary/45 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ArrowDown className="size-4" aria-hidden="true" />
                </a>
              </div>

              {/* Pilar 3 Kanan: Chat Toko ala WhatsApp */}
              <div className="flex justify-center lg:justify-end lg:pr-6">
                <button
                  type="button"
                  onClick={() => handlePickPillar("chat")}
                  aria-pressed={activePillar === "chat"}
                  className={cn(
                    "group flex min-h-12 items-center gap-2.5 rounded-2xl border bg-card px-4 py-2 text-left shadow-[var(--elev-2)] transition-[border-color,transform,box-shadow] duration-150 hover:-translate-y-0.5 hover:border-primary/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none motion-reduce:hover:translate-y-0",
                    activePillar === "chat"
                      ? "border-primary/50 ring-2 ring-primary/15"
                      : "border-border",
                  )}
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-chat-out text-wa-brand">
                    <PillarIcon pillar="chat" />
                  </span>
                  <span className="min-w-0">
                    <span className="block whitespace-nowrap text-xs font-bold leading-tight text-foreground group-hover:text-primary">
                      Chat Toko
                    </span>
                    <span className="block whitespace-nowrap text-[11px] leading-tight text-muted-foreground">
                      Ala WhatsApp
                    </span>
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Adaptasi Mobile (< md, dijamin bersih di 390px tanpa horizontal overflow) */}
        <div className="mt-6 space-y-4 md:hidden">
          <div className="grid grid-cols-1 gap-2.5 min-[360px]:grid-cols-2">
            {isAuthenticated ? (
              <Link
                to="/dashboard"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-[var(--elev-1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>Buka Teras</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            ) : (
              <Link
                to="/auth"
                search={{ mode: "daftar" }}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-[var(--elev-1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>Daftar gratis</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            )}
            <a
              href="#etalase-langsung"
              className="inline-flex min-h-11 items-center justify-center rounded-full border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Jelajahi katalog
            </a>
          </div>

          <article
            aria-label="Unduh Aplikasi Android Ebrystore"
            className="flex items-center justify-between gap-2.5 rounded-2xl border border-primary/25 bg-card p-2 pl-3 shadow-[var(--elev-1)]"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden="true"
                className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-selected text-primary"
              >
                <Smartphone className="size-4" />
              </span>
              <div className="min-w-0 text-left">
                <p className="truncate text-xs font-bold leading-tight text-foreground">
                  Aplikasi Android Ebrystore
                </p>
                <p className="mt-0.5 truncate text-[11px] leading-tight text-muted-foreground tabular-nums">
                  v{ANDROID_APP_RELEASE.version} · {ANDROID_APP_RELEASE.arm64.sizeLabel} ·{" "}
                  <a
                    href="#download-app"
                    className="font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Info &amp; SHA-256
                  </a>
                </p>
              </div>
            </div>
            <a
              href={ANDROID_APP_RELEASE.arm64.href}
              download={ANDROID_APP_RELEASE.arm64.fileName}
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-[var(--elev-1)] transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Download className="size-3.5 shrink-0" aria-hidden="true" />
              <span>Unduh APK</span>
            </a>
          </article>

          <div className="grid grid-cols-3 gap-2">
            {ORBIT_PILLARS.map((node) => {
              const selected = activePillar === node.key;
              const isChat = node.key === "chat";
              return (
                <button
                  key={`m-${node.key}`}
                  type="button"
                  onClick={() => handlePickPillar(node.key)}
                  aria-pressed={selected}
                  className={cn(
                    "flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-2xl border bg-card px-2 py-2.5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    selected ? "border-primary/50 bg-surface-selected/50" : "border-border",
                  )}
                >
                  <span
                    className={cn(
                      "grid size-8 place-items-center rounded-lg",
                      isChat
                        ? "bg-chat-out text-wa-brand"
                        : node.key === "teras"
                          ? "bg-surface-selected text-primary"
                          : "bg-primary/10 text-accent",
                    )}
                  >
                    <PillarIcon pillar={node.key} className="size-4" />
                  </span>
                  <span className="truncate text-xs font-semibold text-foreground">
                    {node.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface/70 px-3.5 py-2.5 text-xs">
            <span className="inline-flex min-w-0 items-center gap-2 font-medium text-foreground">
              {catalogTotal > 0 ? (
                <>
                  <Store className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span className="truncate tabular-nums">
                    {catalogTotal.toLocaleString("id-ID")} produk &amp; jasa aktif
                  </span>
                </>
              ) : (
                <>
                  <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span className="truncate">QRIS, Saldo &amp; Escrow aktif</span>
                </>
              )}
            </span>
            <Link
              to="/produk"
              className="shrink-0 font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Semua produk
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
