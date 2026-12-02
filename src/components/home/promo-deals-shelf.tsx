import { useRef } from "react";
import { Link } from "@tanstack/react-router";
import { Flame, Tag } from "lucide-react";

import { ProductTile, ShelfArrows, type ProductTileItem } from "@/components/ebry/product-shelf";
import {
  ScrollHairline,
  ScrollLineMask,
  ScrollRevealItem,
  ScrollRevealSection,
} from "@/components/home/scroll-choreography";
import { priceDetails } from "@/lib/format";

const MIN_PROMO_ITEMS = 2;

/**
 * Rak Promo Hemat & Terlaris terbuka tanpa kotak gelap pembungkus.
 * Hanya dirender bila benar-benar ada minimal 2 produk diskon atau terlaris
 * dari database; persentase maksimal dihitung dari harga nyata.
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
  const Icon = useDiscount ? Tag : Flame;

  return (
    <ScrollRevealSection>
      <section aria-labelledby="promo-shelf-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <ScrollLineMask>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2
                  id="promo-shelf-heading"
                  className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl"
                >
                  {heading}
                </h2>
                {useDiscount && maxDiscount > 0 ? (
                  <span className="inline-flex items-center gap-1 font-display text-lg font-bold tabular-nums text-primary sm:text-xl">
                    <Icon className="size-4" aria-hidden="true" />-{maxDiscount}%
                  </span>
                ) : null}
              </div>
            </ScrollLineMask>
            <ScrollRevealItem index={0} yOffset={16}>
              <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
            </ScrollRevealItem>
          </div>

          <ScrollRevealItem index={1} yOffset={16} className="flex items-center gap-3">
            <Link
              to="/produk"
              className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Lihat semua
            </Link>
            <ShelfArrows track={track} />
          </ScrollRevealItem>
        </div>

        <ScrollHairline delay={0.08} />

        <ul
          ref={track}
          role="list"
          className="relative -mx-3 flex snap-x snap-mandatory items-stretch gap-3 overflow-x-auto overscroll-x-contain px-3 pb-1 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {items.slice(0, 10).map((item, i) => (
            <li
              key={item.id}
              className="w-[10.5rem] shrink-0 snap-start sm:w-[11.75rem] lg:w-[12.5rem]"
            >
              <ScrollRevealItem index={i % 6} stepDelay={0.05} yOffset={24} className="h-full">
                <ProductTile item={item} rank={!useDiscount ? i + 1 : undefined} />
              </ScrollRevealItem>
            </li>
          ))}
        </ul>
      </section>
    </ScrollRevealSection>
  );
}
