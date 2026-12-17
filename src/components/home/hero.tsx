import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  MessagesSquare,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Star,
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
 * Hero beranda Teras Editorial (asimetris, datar, dan langsung pada fungsi):
 * - Kolom kiri: judul display penuh kontras, ringkasan 1 paragraf, dua aksi utama,
 *   serta baris bukti nyata dari database (jumlah katalog/toko, rating publik, APK Android).
 * - Kolom kanan: pemilih tiga pilar (Teras & Klip, Marketplace, Chat Toko) tanpa grid latar,
 *   mesh dekoratif, kartu tempelan miring, maupun animasi border tak berujung.
 */
export function HomeHero({
  isAuthenticated = false,
  stats = null,
  stores = [],
  activePillar = "teras",
  onSelectPillar,
  platformRating = null,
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
      className="border-b border-border bg-card"
    >
      <div className="mx-auto w-full max-w-7xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8 lg:py-16 2xl:max-w-[88rem]">
        <div className="grid gap-10 lg:grid-cols-12 lg:items-center lg:gap-12">
          {/* Kolom Kiri: Headline penuh kontras, aksi utama, dan bukti katalog nyata */}
          <div className="min-w-0 lg:col-span-7">
            <div className="mb-4 flex items-center gap-2.5 text-sm font-semibold text-foreground">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-surface">
                {logoUrl ? (
                  <img
                    src={optimizedMediaUrl(logoUrl, 96)}
                    alt={`Logo ${brandName}`}
                    width={22}
                    height={22}
                    fetchPriority="high"
                    decoding="async"
                    className="size-5.5 object-contain"
                  />
                ) : (
                  <TerasMark className="size-4 text-primary" />
                )}
              </span>
              <span>{brandName}</span>
            </div>

            <h1
              id="hero-heading"
              className="max-w-[19ch] text-balance font-display text-[clamp(2rem,1.25rem+2.5vw,3.35rem)] font-bold leading-[1.08] tracking-[-0.038em] text-foreground"
            >
              Satu ruang untuk konten, jual beli digital, dan chat toko
            </h1>

            <p className="mt-4 max-w-[54ch] text-pretty text-sm leading-relaxed text-muted-foreground sm:mt-5 sm:text-base">
              Unggah karya di Teras, jual produk digital dan jasa ber-escrow, lalu jawab pembeli
              lewat chat toko. Pulsa, paket data, dan token PLN tersedia 24 jam di{" "}
              <Link
                to="/terasppob"
                className="font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                TerasPPOB
              </Link>
              . Semua berjalan dalam satu akun.
            </p>

            {/* Dua aksi utama: tegas, datar, dan berjarak rapi */}
            <div className="mt-7 flex flex-col gap-2.5 min-[400px]:flex-row min-[400px]:flex-wrap min-[400px]:items-center sm:mt-8 sm:gap-3">
              {isAuthenticated ? (
                <Link
                  to="/dashboard"
                  className="inline-flex min-h-11 items-center justify-center rounded-control bg-primary px-6 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-92 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  Buka Teras
                </Link>
              ) : (
                <Link
                  to="/auth"
                  search={{ mode: "daftar" }}
                  className="inline-flex min-h-11 items-center justify-center rounded-control bg-primary px-6 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-92 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  Daftar gratis
                </Link>
              )}

              <a
                href="#etalase-langsung"
                className="inline-flex min-h-11 items-center justify-center rounded-control border border-border bg-background px-5 text-sm font-semibold text-foreground transition-colors hover:border-primary/45 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                Jelajahi katalog
              </a>
            </div>

            {/* Baris bukti nyata dari database + rating publik + tautan APK Android */}
            <div className="mt-7 flex flex-col gap-3 border-t border-border pt-5 text-xs text-muted-foreground sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-5 sm:gap-y-2.5">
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

              <span aria-hidden="true" className="hidden h-4 w-px bg-border sm:block" />

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={ANDROID_APP_RELEASE.arm64.href}
                  download={ANDROID_APP_RELEASE.arm64.fileName}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-control border border-primary/35 bg-surface-selected px-3 text-xs font-semibold text-primary transition-colors hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <Download className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Unduh APK</span>
                </a>
                <a
                  href="#download-app"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-1.5 text-xs font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <Smartphone className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <span className="tabular-nums">
                    v{ANDROID_APP_RELEASE.version} ({ANDROID_APP_RELEASE.arm64.sizeLabel}) · SHA-256
                  </span>
                </a>
              </div>
            </div>
          </div>

          {/* Kolom Kanan: Pemilih 3 Pilar yang tenang, terstruktur, dan fungsional */}
          <div className="min-w-0 lg:col-span-5">
            <div className="overflow-hidden rounded-2xl border border-border bg-background">
              <div className="flex items-center justify-between gap-3 border-b border-border bg-surface px-4 py-3 sm:px-5">
                <p className="truncate text-xs font-semibold text-foreground">
                  Tiga pilar {brandName}
                </p>
                <a
                  href="#pilar-ekosistem"
                  className="inline-flex min-h-11 shrink-0 items-center text-xs font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  Lihat contoh
                </a>
              </div>

              <div className="divide-y divide-border">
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
                        "group relative flex w-full min-w-0 items-start gap-3.5 px-4 py-4 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring motion-reduce:transition-none sm:px-5",
                        selected ? "bg-surface-selected/65" : "bg-card hover:bg-surface/70",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "pointer-events-none absolute inset-y-0 left-0 w-[3px] transition-colors duration-150 motion-reduce:transition-none",
                          selected ? "bg-primary" : "bg-transparent group-hover:bg-border",
                        )}
                      />

                      <span
                        className={cn(
                          "mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg border border-border",
                          isChat
                            ? "bg-chat-out text-wa-brand"
                            : isTeras
                              ? "bg-surface-selected text-primary"
                              : "bg-surface text-primary",
                        )}
                      >
                        <PillarIcon pillar={pillar.key} />
                      </span>

                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="font-display text-sm font-bold text-foreground transition-colors group-hover:text-primary sm:text-[15px]">
                            {pillar.label}
                          </span>
                          <span className="flex items-center gap-2">
                            {selected ? (
                              <span className="rounded-md bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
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
                        </span>
                        <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                          {pillar.description}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
