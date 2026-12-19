import { Link } from "@tanstack/react-router";
import { BadgeCheck, Star } from "@/components/icons/lucide-compat";

import { OnlineDot } from "@/components/ebry/online-status";
import type { ProductTileItem } from "@/components/ebry/product-shelf";
import { formatRupiah, priceDetails } from "@/lib/format";
import { cn, isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";

function productMonogram(name: string): string {
  const words = name
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return (words[0]?.slice(0, 2) || "EB").toUpperCase();
}

/**
 * Kartu produk editorial khusus halaman Beranda (berbasis ritme galeri Astryx):
 * - Foto rasio 1:1 bersih tanpa tumpukan pita sudut (#1 / Official / Terlaris).
 * - Produk tanpa foto memakai sampul monogram tipografi tenang (bukan ikon kotak berulang).
 * - Tipografi lega, harga tinta bersih (`tabular-nums`), lencana diskon tunggal saat diskon,
 *   serta baris toko tenang di bawah.
 */
export function HomeProductCard({
  item,
  rank,
  priority = false,
}: {
  item: ProductTileItem;
  rank?: number;
  priority?: boolean;
}) {
  const {
    price,
    basePrice,
    hasDiscount,
    discountPercent: discountPct,
  } = priceDetails(item.price, item.discount_price);

  const thumb = isRenderableImageUrl(item.thumbnail_url) ? item.thumbnail_url : null;
  const sold = item.sold_count ?? 0;
  const official = Boolean(item.is_official);
  const logo = isRenderableImageUrl(item.store_logo_url) ? item.store_logo_url : null;
  const sellerName = official ? (item.store_name ?? "Ebrystore") : item.store_name;
  const hasSeller = Boolean(sellerName);
  const hasStats = Boolean(item.store_rating || sold > 0);
  const monogram = productMonogram(item.name);

  return (
    <Link
      to="/produk/$slug"
      params={{ slug: item.slug }}
      className="group block h-full rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <article className="home-gallery-card relative flex h-full flex-col overflow-hidden rounded-xl">
        {/* Media 1:1 bersih tanpa tumpukan pita warna */}
        <div className="home-gallery-media relative aspect-square overflow-hidden rounded-xl">
          {thumb ? (
            <img
              src={optimizedMediaUrl(thumb, 480)}
              alt=""
              width={480}
              height={480}
              fetchPriority={priority ? "high" : undefined}
              loading={priority ? "eager" : "lazy"}
              decoding="async"
              className="size-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
            />
          ) : (
            <span className="flex size-full flex-col items-center justify-center gap-2 px-4 text-center">
              <span
                aria-hidden="true"
                className="grid size-14 place-items-center rounded-2xl border border-[var(--home-border)] bg-[var(--home-surface)] font-display text-lg font-bold tracking-[-0.03em] text-[var(--home-accent-text)]"
              >
                {monogram}
              </span>
              <span className="max-w-full truncate text-[11px] font-medium text-[var(--home-ink-muted)]">
                {sellerName || "Produk digital"}
              </span>
            </span>
          )}

          {/* Maksimal satu penanda sudut tenang: nomor peringkat terlaris saja */}
          {rank && rank <= 3 ? (
            <span className="absolute left-2.5 top-2.5 rounded-md bg-[var(--home-surface)]/92 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[var(--home-ink)] ring-1 ring-[var(--home-border)]">
              #{rank}
            </span>
          ) : null}
        </div>

        {/* Detail produk lega dengan hierarki tipografi jelas */}
        <div className="flex flex-1 flex-col px-0.5 pt-3">
          <h3 className="line-clamp-2 text-[13.5px] font-semibold leading-[1.35] tracking-[-0.01em] text-[var(--home-ink)] transition-colors group-hover:text-[var(--home-accent-text)] sm:text-sm">
            {item.name}
          </h3>

          <div className="mt-2">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <p className="font-display text-[15px] font-bold tracking-[-0.02em] tabular-nums text-[var(--home-ink)]">
                {formatRupiah(price)}
              </p>
              {hasDiscount ? (
                <span
                  className={cn(
                    "inline-flex items-center rounded-md bg-[var(--home-accent-soft)] px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--home-accent-text)]",
                  )}
                >
                  -{discountPct}%
                </span>
              ) : null}
            </div>
            {hasDiscount ? (
              <s className="mt-0.5 block text-[11.5px] tabular-nums text-[var(--home-ink-muted)]">
                <span className="sr-only">Harga sebelumnya </span>
                {formatRupiah(basePrice)}
              </s>
            ) : null}
          </div>

          {hasStats ? (
            <p className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] tabular-nums text-[var(--home-ink-muted)]">
              {item.store_rating ? (
                <span className="inline-flex items-center gap-1">
                  <Star className="size-3 fill-current text-[var(--home-ink)]" aria-hidden="true" />
                  <span className="sr-only">Rating toko </span>
                  <span className="font-medium text-[var(--home-ink)]">
                    {item.store_rating.toFixed(1)}
                  </span>
                </span>
              ) : null}
              {item.store_rating && sold > 0 ? <span aria-hidden="true">·</span> : null}
              {sold > 0 ? <span>{sold} terjual</span> : null}
            </p>
          ) : null}

          {hasSeller ? (
            <div className="mt-auto flex items-center gap-1.5 pt-2.5 text-xs text-[var(--home-ink-muted)]">
              <span className="relative shrink-0">
                {logo ? (
                  <img
                    src={optimizedMediaUrl(logo, 96)}
                    alt=""
                    width={18}
                    height={18}
                    loading="lazy"
                    decoding="async"
                    className="size-[18px] rounded-full object-cover ring-1 ring-[var(--home-border)]"
                  />
                ) : (
                  <span className="grid size-[18px] place-items-center rounded-full bg-[var(--home-surface-muted)] text-[9.5px] font-bold text-[var(--home-ink)]">
                    {(sellerName?.trim()[0] ?? "?").toUpperCase()}
                  </span>
                )}
                {item.store_presence ? (
                  <OnlineDot
                    presence={item.store_presence}
                    className="-bottom-0.5 -right-0.5 size-2 sm:size-2"
                  />
                ) : null}
              </span>
              <span className="min-w-0 flex-1 truncate font-medium">{sellerName}</span>
              {official ? (
                <BadgeCheck
                  className="size-3.5 shrink-0 text-[var(--home-accent-text)]"
                  aria-label="Toko resmi Ebrystore"
                />
              ) : null}
            </div>
          ) : null}
        </div>
      </article>
    </Link>
  );
}
