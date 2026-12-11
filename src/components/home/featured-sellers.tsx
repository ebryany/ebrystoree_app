import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Star } from "lucide-react";

import { ScrollRevealItem, ScrollRevealSection } from "@/components/home/scroll-choreography";
import { listPopularSellers } from "@/lib/reviews.functions";
import { cn, isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";
import { OnlineDot, PresenceLabel } from "@/components/ebry/online-status";

/**
 * Toko pilihan bergaya Tasked:
 * - Sorotan 3 toko teratas dalam susunan kartu squircle berbingkai putih sedikit miring
 *   dengan label pill mengambang, diikuti grid lengkap seluruh toko berulasan nyata.
 * - Tersembunyi otomatis bila belum ada toko berulasan nyata.
 */
export function FeaturedSellers() {
  const fetchSellers = useServerFn(listPopularSellers);
  const { data } = useQuery({
    queryKey: ["popular-sellers"],
    queryFn: () => fetchSellers(),
    staleTime: 5 * 60_000,
  });
  const items = (data?.items ?? []).slice(0, 8);
  if (!items.length) return null;

  const spotlight = items.slice(0, 3);

  return (
    <ScrollRevealSection>
      <section aria-labelledby="featured-sellers-heading" className="space-y-6">
        {/* Tasked-inspired Studio Showcase Stage untuk 3 Toko Terbaik */}
        <ScrollRevealItem index={0}>
          <div className="home-float-card relative overflow-hidden rounded-[28px] px-5 py-10 text-center sm:px-10 sm:py-12">
            <div
              aria-hidden="true"
              className="home-studio-dots pointer-events-none absolute inset-0 opacity-65"
            />

            <div className="relative z-10 mx-auto flex max-w-2xl flex-col items-center">
              {/* Susunan Squircle Miring Berbingkai Putih (Tasked signature) */}
              <div className="relative flex items-center justify-center py-4">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute size-28 rounded-[28px] bg-foreground/90 shadow-lg dark:bg-surface-selected sm:size-36"
                />
                <div className="relative z-10 flex items-center justify-center -space-x-3 sm:-space-x-2">
                  {spotlight.map((s, idx) => {
                    const logo = isRenderableImageUrl(s.logo_url) ? s.logo_url : null;
                    const tiltClass =
                      spotlight.length === 1
                        ? "rotate-0 z-10"
                        : idx === 0
                          ? "-rotate-6 translate-y-1 hover:rotate-0"
                          : idx === 1
                            ? "z-20 -translate-y-1 scale-[1.06]"
                            : "rotate-6 translate-y-1 hover:rotate-0";

                    return (
                      <Link
                        key={s.id}
                        to="/toko/$slug"
                        params={{ slug: s.slug }}
                        aria-label={`Buka toko ${s.name}, rating ${s.rating.toFixed(1)} dari ${s.reviews} ulasan`}
                        className={cn(
                          "group relative block size-22 overflow-hidden rounded-[22px] border-4 border-card bg-surface-selected shadow-[0_18px_36px_-14px_rgba(15,23,42,0.28)] transition-transform duration-200 focus-visible:z-30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none sm:size-28 sm:rounded-[26px]",
                          tiltClass,
                        )}
                      >
                        {logo ? (
                          <img
                            src={optimizedMediaUrl(logo, 240)}
                            alt=""
                            width={112}
                            height={112}
                            loading="lazy"
                            decoding="async"
                            className="size-full object-cover"
                          />
                        ) : (
                          <span className="grid size-full place-items-center bg-gradient-to-br from-surface-selected to-card font-display text-2xl font-bold text-primary sm:text-3xl">
                            {s.name.trim().slice(0, 1).toUpperCase()}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              </div>

              {/* Label Pill Toko Nyata */}
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                {spotlight.map((s) => (
                  <Link
                    key={`pill-${s.id}`}
                    to="/toko/$slug"
                    params={{ slug: s.slug }}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border/80 bg-card/95 px-3 py-1 text-xs font-semibold text-foreground shadow-xs transition-colors hover:border-primary/45 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <span className="max-w-[9rem] truncate">{s.name}</span>
                    <span className="inline-flex items-center gap-0.5 tabular-nums text-muted-foreground">
                      <Star className="size-3 fill-warning text-warning" aria-hidden="true" />
                      {s.rating.toFixed(1)}
                    </span>
                  </Link>
                ))}
              </div>

              <h2
                id="featured-sellers-heading"
                className="mt-5 font-display text-3xl font-bold tracking-[-0.04em] text-foreground sm:text-5xl"
              >
                Toko pilihan
              </h2>
              <p className="mt-2 text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
                Diurutkan dari ulasan pembeli yang sudah menerima hasil
              </p>
            </div>
          </div>
        </ScrollRevealItem>

        {/* Grid / Rail Responsif Semua Toko Pilihan */}
        <div className="-mx-3 overflow-x-auto overscroll-x-contain px-3 pb-1 sm:-mx-6 sm:px-6 lg:mx-0 lg:overflow-visible lg:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <ul
            role="list"
            className="flex snap-x snap-mandatory gap-3 lg:grid lg:grid-cols-4 lg:gap-4"
          >
            {items.map((s, idx) => {
              const logo = isRenderableImageUrl(s.logo_url) ? s.logo_url : null;
              return (
                <li key={s.id} className="w-[15.5rem] shrink-0 snap-start lg:w-auto">
                  <ScrollRevealItem index={idx} stepDelay={0.055} yOffset={20}>
                    <Link
                      to="/toko/$slug"
                      params={{ slug: s.slug }}
                      className="home-float-card home-studio-lift group relative flex min-h-16 items-center gap-3 rounded-2xl p-3.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      <span className="relative shrink-0">
                        {logo ? (
                          <img
                            src={optimizedMediaUrl(logo, 128)}
                            alt=""
                            width={48}
                            height={48}
                            loading="lazy"
                            decoding="async"
                            className="size-12 rounded-xl border border-border object-cover"
                          />
                        ) : (
                          <span className="grid size-12 place-items-center rounded-xl bg-surface-selected font-display text-lg font-bold text-primary">
                            {s.name.trim().slice(0, 1).toUpperCase()}
                          </span>
                        )}
                        <OnlineDot
                          presence={s.presence}
                          className="-bottom-0.5 -right-0.5 size-3 sm:size-3"
                        />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-foreground group-hover:text-primary">
                          {s.name}
                        </span>
                        <PresenceLabel presence={s.presence} className="flex text-[11px]" />
                        <span className="mt-0.5 flex items-center gap-1 text-xs tabular-nums text-muted-foreground">
                          <Star className="size-3.5 fill-warning text-warning" aria-hidden="true" />
                          <span>
                            <span className="sr-only">Rating </span>
                            {s.rating.toFixed(1)}
                          </span>
                          <span aria-hidden="true">·</span>
                          {s.reviews} ulasan
                        </span>
                      </span>
                    </Link>
                  </ScrollRevealItem>
                </li>
              );
            })}
          </ul>
        </div>
      </section>
    </ScrollRevealSection>
  );
}
