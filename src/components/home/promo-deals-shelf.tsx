import { useRef } from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { ArrowRight } from "@/components/icons/lucide-compat";

import { ShelfArrows, type ProductTileItem } from "@/components/ebry/product-shelf";
import { HomeButton } from "@/components/home/home-astryx";
import { HomeProductCard } from "@/components/home/home-product-card";
import { priceDetails } from "@/lib/format";

const MIN_PROMO_ITEMS = 2;

/**
 * Rak Promo Hemat & Terlaris terbuka berbasis kartu galeri Astryx.
 * Hanya dirender bila benar-benar ada minimal 2 produk diskon atau terlaris dari database.
 */
export function PromoDealsShelf({
  discounted,
  bestSellers,
}: {
  discounted: ProductTileItem[];
  bestSellers: ProductTileItem[];
}) {
  const track = useRef<HTMLUListElement>(null);

  const useDiscount = discounted.length >= MIN_PROMO_ITEMS;
  const items = useDiscount ? discounted : bestSellers;
  if (items.length < MIN_PROMO_ITEMS) return null;

  const maxDiscount = useDiscount
    ? Math.max(
        0,
        ...items.map((item) => priceDetails(item.price, item.discount_price).discountPercent),
      )
    : 0;

  const heading = useDiscount ? "Promo hemat hari ini" : "Paling banyak dibeli";
  const subtitle =
    useDiscount && maxDiscount > 0
      ? `Potongan harga langsung hingga ${maxDiscount}% dari toko aktif.`
      : "Produk yang paling sering dibeli dan terverifikasi.";

  return (
    <section aria-labelledby="promo-shelf-heading" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              id="promo-shelf-heading"
              className="hp-heading text-[clamp(1.6rem,1.2rem+1.4vw,2.25rem)]"
            >
              {heading}
            </h2>
            {useDiscount && maxDiscount > 0 ? (
              <Badge variant="teal" label={`Hemat hingga ${maxDiscount}%`} />
            ) : null}
          </div>
          <p className="mt-1 text-sm text-[var(--home-ink-muted)]">{subtitle}</p>
        </div>

        <div className="flex items-center gap-2">
          <HomeButton
            variant="ghost"
            size="sm"
            href="/produk"
            label="Lihat semua"
            endContent={<ArrowRight className="size-3.5" aria-hidden="true" />}
          />
          <ShelfArrows track={track} />
        </div>
      </div>

      <ul
        ref={track}
        role="list"
        className="relative -mx-3 flex snap-x snap-mandatory items-stretch gap-3.5 overflow-x-auto overscroll-x-contain px-3 pb-1 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {items.slice(0, 10).map((item, i) => (
          <li
            key={item.id}
            className="w-[11.5rem] shrink-0 snap-start sm:w-[13rem] lg:w-[14rem]"
          >
            <HomeProductCard item={item} rank={!useDiscount ? i + 1 : undefined} />
          </li>
        ))}
      </ul>
    </section>
  );
}
