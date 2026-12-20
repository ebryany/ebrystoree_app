import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, ChevronLeft, ChevronRight, ShieldCheck, Star } from "@/components/icons/lucide-compat";

import { HeroAppWindow } from "@/components/home/hero-app-window";
import { HomeButton } from "@/components/home/home-astryx";
import type { HomeEcosystemStats, ShelfProduct } from "@/lib/catalog.functions";
import { ANDROID_APP_RELEASE } from "@/lib/mobile-app-release";
import { homeBannerSlides } from "@/lib/website-settings";
import { cn } from "@/lib/utils";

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
  previewProducts?: ShelfProduct[];
  activePillar?: HomePillarKey;
  onSelectPillar?: (pillar: HomePillarKey) => void;
  platformRating?: { average: number; total: number } | null;
};

type PaymentAppBadge =
  | {
      kind: "single";
      name: string;
      iconSrc: string;
    }
  | {
      kind: "stack";
      name: string;
      ariaLabel: string;
      icons: ReadonlyArray<{ src: string; label: string }>;
    };

const PAYMENT_APP_BADGES: ReadonlyArray<PaymentAppBadge> = [
  { kind: "single", name: "DANA", iconSrc: "/images/payments/dana.webp" },
  { kind: "single", name: "OVO", iconSrc: "/images/payments/ovo.webp" },
  { kind: "single", name: "GoPay", iconSrc: "/images/payments/gopay.webp" },
  { kind: "single", name: "ShopeePay", iconSrc: "/images/payments/shopeepay.webp" },
  {
    kind: "stack",
    name: "m-Banking",
    ariaLabel: "m-Banking (BCA mobile, Livin' by Mandiri, BRImo)",
    icons: [
      { src: "/images/payments/bca-mobile.webp", label: "BCA mobile" },
      { src: "/images/payments/livin-mandiri.webp", label: "Livin' by Mandiri" },
      { src: "/images/payments/brimo.webp", label: "BRImo" },
    ],
  },
];

/**
 * Carousel banner promo berbasis native CSS scroll-snap.
 * Dipertahankan ekspornya agar banner unggahan admin tetap dapat dirender dengan aman.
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
      className="relative min-w-0 overflow-hidden rounded-2xl border border-[var(--home-border)] bg-[var(--home-surface)]"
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
 * Hero beranda "Dark Precision":
 * - Judul display besar di tengah, satu kalimat penjelas, satu tombol utama lime dan satu tombol sekunder.
 * - Baris bukti tenang (katalog nyata, rating publik, APK Android) tanpa kotak statistik.
 * - Visual utama berupa jendela aplikasi Ebrystore yang diisi produk asli, dengan satu glow lembut.
 * - Strip metode bayar QRIS di bawahnya, dipisah garis tipis.
 */
export function HomeHero({
  isAuthenticated = false,
  stats = null,
  sampleProduct = null,
  previewProducts = [],
  platformRating = null,
}: HomeHeroProps = {}) {
  const catalogTotal = (stats?.productCount ?? 0) + (stats?.serviceCount ?? 0);
  const activeStores = stats?.activeStoreCount ?? 0;
  const windowProducts =
    previewProducts.length > 0 ? previewProducts : sampleProduct ? [sampleProduct] : [];

  return (
    <section aria-labelledby="hero-heading" className="relative overflow-hidden">
      <div className="hp-frame pt-14 sm:pt-20 lg:pt-24">
        <div className="mx-auto flex max-w-4xl flex-col items-center text-center">
          <a
            href="#bukti-testimoni"
            className="block w-full max-w-[36ch] py-1.5 text-center text-xs font-medium leading-relaxed text-[var(--home-ink-muted)] underline-offset-4 transition-colors hover:text-[var(--home-ink)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:w-auto sm:max-w-none sm:text-[13px]"
          >
            <ShieldCheck
              className="mr-1.5 inline-block size-3.5 align-[-2px] text-[var(--home-accent-text)]"
              aria-hidden="true"
            />
            Setiap toko ditinjau sebelum tayang, setiap transaksi dilindungi escrow Ebrystore.
          </a>

          <h1
            id="hero-heading"
            className="hp-display mt-6 max-w-[16ch] text-[clamp(2.6rem,1.3rem+4.8vw,4.9rem)]"
          >
            Jualan digital, konten, dan chat pembeli. Satu tempat.
          </h1>

          <p className="mt-6 max-w-[52ch] text-pretty text-base leading-relaxed text-[var(--home-ink-muted)] sm:text-lg">
            Ebrystore menyatukan feed Teras ala media sosial, marketplace produk digital dan jasa
            ber-escrow, serta chat toko ala WhatsApp dalam satu akun.
          </p>

          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            {isAuthenticated ? (
              <HomeButton
                variant="primary"
                size="lg"
                href="/dashboard"
                label="Buka Teras"
                endContent={<ArrowRight className="size-4" aria-hidden="true" />}
              />
            ) : (
              <HomeButton
                variant="primary"
                size="lg"
                href="/auth?mode=daftar"
                label="Mulai gratis"
                endContent={<ArrowRight className="size-4" aria-hidden="true" />}
              />
            )}
            <HomeButton
              variant="secondary"
              size="lg"
              href="#etalase-langsung"
              label="Jelajahi katalog"
            />
          </div>

          <p className="mt-7 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-xs text-[var(--home-ink-muted)]">
            <span className="tabular-nums">
              {catalogTotal > 0 ? (
                <>
                  <strong className="font-semibold text-[var(--home-ink)]">
                    {catalogTotal.toLocaleString("id-ID")} produk &amp; jasa
                  </strong>
                  {activeStores > 0
                    ? ` dari ${activeStores.toLocaleString("id-ID")} toko`
                    : " siap dipesan"}
                </>
              ) : (
                <strong className="font-semibold text-[var(--home-ink)]">
                  QRIS, Saldo &amp; escrow aktif
                </strong>
              )}
            </span>
            {platformRating && platformRating.total > 0 ? (
              <>
                <span aria-hidden="true">·</span>
                <a
                  href="#rating-ebrystore"
                  className="inline-flex items-center gap-1 rounded hover:text-[var(--home-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <Star className="size-3 fill-current text-[var(--home-ink)]" aria-hidden="true" />
                  <span className="tabular-nums">
                    {platformRating.average.toFixed(1)} dari {platformRating.total} rating
                  </span>
                </a>
              </>
            ) : null}
            <span aria-hidden="true">·</span>
            <Link
              to="/terasppob"
              className="rounded underline-offset-4 hover:text-[var(--home-ink)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              TerasPPOB 24 jam
            </Link>
            <span aria-hidden="true">·</span>
            <a
              href="#download-app"
              className="rounded underline-offset-4 hover:text-[var(--home-ink)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Unduh APK Android v{ANDROID_APP_RELEASE.version}
            </a>
          </p>
        </div>

        {/* Jendela aplikasi dengan satu glow lembut di belakangnya */}
        <div className="relative mt-14 sm:mt-16 lg:mt-20">
          <div
            aria-hidden="true"
            className="hp-hero-glow pointer-events-none absolute -inset-x-24 -top-24 bottom-0"
          />
          <div className="hp-window-fade relative mx-auto max-w-5xl">
            <div className="hp-window-tilt">
              <HeroAppWindow products={windowProducts} />
            </div>
          </div>
        </div>
      </div>

      {/* Strip metode bayar */}
      <div className="hp-band">
        <div className="hp-frame flex flex-col items-center gap-4 py-8 sm:flex-row sm:justify-between">
          <p className="text-xs font-medium text-[var(--home-ink-muted)]">
            Bayar lewat QRIS dari aplikasi apa pun
          </p>
          <ul
            role="list"
            className="flex flex-wrap items-center justify-center gap-x-5 gap-y-3 sm:gap-x-7"
          >
            {PAYMENT_APP_BADGES.map((item) => (
              <li
                key={item.name}
                className="inline-flex items-center gap-2 text-sm font-semibold tracking-[-0.015em] text-[var(--home-ink)]"
              >
                {item.kind === "single" ? (
                  <img
                    src={item.iconSrc}
                    alt=""
                    width={28}
                    height={28}
                    loading="lazy"
                    decoding="async"
                    className="size-7 shrink-0 rounded-[7px] border border-[var(--home-border)] bg-white object-contain"
                  />
                ) : (
                  <span
                    role="img"
                    aria-label={item.ariaLabel}
                    className="inline-flex items-center gap-1"
                  >
                    {item.icons.map((bank) => (
                      <img
                        key={bank.label}
                        src={bank.src}
                        alt=""
                        width={24}
                        height={24}
                        loading="lazy"
                        decoding="async"
                        className="size-6 shrink-0 rounded-[6px] border border-[var(--home-border)] bg-white object-contain"
                      />
                    ))}
                  </span>
                )}
                <span>{item.name}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
