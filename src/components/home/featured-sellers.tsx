import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, Star } from "@/components/icons/lucide-compat";

import { OnlineDot, PresenceLabel } from "@/components/ebry/online-status";
import { HomeButton } from "@/components/home/home-astryx";
import { listPopularSellers } from "@/lib/reviews.functions";
import { isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";

/**
 * Toko pilihan berdasarkan ulasan pembeli nyata.
 * Tersembunyi otomatis bila belum ada toko berulasan agar tidak ada bagian kosong.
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

  return (
    <section aria-labelledby="featured-sellers-heading" className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h2
            id="featured-sellers-heading"
            className="hp-heading text-[clamp(1.6rem,1.2rem+1.4vw,2.25rem)]"
          >
            Toko pilihan
          </h2>
          <p className="mt-1 text-sm text-[var(--home-ink-muted)]">
            Diurutkan dari ulasan pembeli yang sudah menerima pesanan.
          </p>
        </div>
        <HomeButton
          variant="ghost"
          size="sm"
          href="/produk"
          label="Jelajahi katalog toko"
          endContent={<ArrowRight className="size-3.5" aria-hidden="true" />}
        />
      </div>

      <div className="-mx-3 overflow-x-auto overscroll-x-contain px-3 pb-1 sm:-mx-6 sm:px-6 lg:mx-0 lg:overflow-visible lg:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <ul
          role="list"
          className="flex snap-x snap-mandatory gap-3.5 lg:grid lg:grid-cols-4"
        >
          {items.map((s) => {
            const logo = isRenderableImageUrl(s.logo_url) ? s.logo_url : null;
            return (
              <li key={s.id} className="w-[15.5rem] shrink-0 snap-start lg:w-auto">
                <Link
                  to="/toko/$slug"
                  params={{ slug: s.slug }}
                  className="group flex min-h-16 items-center gap-3 rounded-xl border border-[var(--home-border)] p-3.5 transition-colors hover:border-[var(--home-border-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span className="relative shrink-0">
                    {logo ? (
                      <img
                        src={optimizedMediaUrl(logo, 128)}
                        alt=""
                        width={44}
                        height={44}
                        loading="lazy"
                        decoding="async"
                        className="size-11 rounded-full object-cover ring-1 ring-[var(--home-border)]"
                      />
                    ) : (
                      <span className="grid size-11 place-items-center rounded-full bg-[var(--home-surface-muted)] font-display text-base font-bold text-[var(--home-ink)]">
                        {s.name.trim().slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <OnlineDot
                      presence={s.presence}
                      className="-bottom-0.5 -right-0.5 size-3 sm:size-3"
                    />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-[var(--home-ink)] group-hover:text-[var(--home-accent-text)]">
                      {s.name}
                    </span>
                    <PresenceLabel presence={s.presence} className="flex text-[11px]" />
                    <span className="mt-0.5 flex items-center gap-1 text-xs tabular-nums text-[var(--home-ink-muted)]">
                      <Star className="size-3.5 fill-current text-[var(--home-ink)]" aria-hidden="true" />
                      <span className="font-medium text-[var(--home-ink)]">
                        <span className="sr-only">Rating </span>
                        {s.rating.toFixed(1)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{s.reviews} ulasan</span>
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
