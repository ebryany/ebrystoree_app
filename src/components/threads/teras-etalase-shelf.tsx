import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowUpRight, Package, ShoppingBag, Store } from "@/components/icons/lucide-compat";

import { openQuickCheckout } from "@/components/ebry/quick-checkout-sheet";
import { listProductShelves, type ShelfProduct } from "@/lib/catalog.functions";
import { formatRupiah } from "@/lib/format";
import { isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";

/**
 * Editorial Social-Commerce Etalase grid inside the Teras "Etalase" tab.
 * 100% backed by live `listProductShelves` data; hides cleanly if catalog is empty.
 */
export function TerasEtalaseShelf() {
  const fetchShelves = useServerFn(listProductShelves);
  const shelvesQ = useQuery({
    queryKey: ["catalog-shelves-teras"],
    queryFn: () => fetchShelves(),
    staleTime: 30_000,
  });

  const featured = useMemo(() => {
    const raw = [...(shelvesQ.data?.bestSellers ?? []), ...(shelvesQ.data?.latest ?? [])];
    const seen = new Set<string>();
    const unique: ShelfProduct[] = [];
    for (const item of raw) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      unique.push(item);
      if (unique.length >= 6) break;
    }
    return unique;
  }, [shelvesQ.data]);

  if (shelvesQ.isPending) {
    return (
      <section
        aria-label="Memuat produk siap beli"
        className="border-b border-border/55 px-4 py-5 sm:px-5"
      >
        <div className="mb-3.5 h-4 w-36 animate-pulse rounded bg-muted motion-reduce:animate-none" />
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div key={idx} className="space-y-2">
              <div className="aspect-[4/3] animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
              <div className="h-3.5 w-4/5 animate-pulse rounded bg-muted motion-reduce:animate-none" />
              <div className="h-3.5 w-1/2 animate-pulse rounded bg-muted motion-reduce:animate-none" />
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (shelvesQ.isError || shelvesQ.data?.error) {
    return (
      <section className="border-b border-border/55 px-4 py-4 sm:px-5">
        <div className="flex items-center justify-between gap-2 rounded-xl border border-border/70 px-3.5 py-2.5 text-xs">
          <span className="text-muted-foreground">
            {shelvesQ.data?.error ?? "Etalase produk belum dapat dimuat."}
          </span>
          <button
            type="button"
            onClick={() => void shelvesQ.refetch()}
            className="min-h-9 shrink-0 rounded-lg px-2.5 font-semibold text-foreground hover:bg-foreground/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Coba lagi
          </button>
        </div>
      </section>
    );
  }

  if (featured.length === 0) return null;

  return (
    <section
      aria-labelledby="teras-etalase-heading"
      className="border-b border-border/55 px-4 py-5 sm:px-5"
    >
      <div className="mb-4 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2
            id="teras-etalase-heading"
            className="font-display text-[15px] font-semibold tracking-[-0.015em] text-foreground"
          >
            Etalase pilihan
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Checkout langsung pakai Saldo Ebrystore atau QRIS.
          </p>
        </div>
        <Link
          to="/produk"
          className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-foreground/85 transition-colors hover:bg-foreground/[0.05] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>Lihat katalog</span>
          <ArrowUpRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 sm:gap-x-3.5">
        {featured.map((product) => {
          const thumb = isRenderableImageUrl(product.thumbnail_url) ? product.thumbnail_url : null;
          const activePrice = product.discount_price ?? product.price;
          const hasDiscount =
            product.discount_price !== null && product.discount_price < product.price;
          const discountPct =
            hasDiscount && product.price > 0
              ? Math.round(((product.price - activePrice) / product.price) * 100)
              : 0;
          const storeLabel = product.store_name ?? (product.is_official ? "Ebrystore" : "Toko");

          return (
            <article key={product.id} className="group flex min-w-0 flex-col">
              <Link
                to="/produk/$slug"
                params={{ slug: product.slug }}
                className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-border/55 bg-surface">
                  {thumb ? (
                    <img
                      src={optimizedMediaUrl(thumb, 360)}
                      alt={product.name}
                      loading="lazy"
                      className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none"
                    />
                  ) : (
                    <div className="grid size-full place-items-center text-muted-foreground/70">
                      <Package className="size-6" aria-hidden="true" />
                    </div>
                  )}
                  {discountPct >= 5 ? (
                    <span className="absolute left-2 top-2 rounded-md bg-foreground/90 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-background">
                      -{discountPct}%
                    </span>
                  ) : null}
                </div>

                <div className="mt-2 min-w-0">
                  <p className="flex items-center gap-1 truncate text-[11px] text-muted-foreground">
                    <Store className="size-3 shrink-0 opacity-75" aria-hidden="true" />
                    <span className="truncate">{storeLabel}</span>
                    {product.sold_count > 0 ? (
                      <span className="shrink-0 tabular-nums">· {product.sold_count} terjual</span>
                    ) : null}
                  </p>
                  <h3 className="mt-0.5 line-clamp-2 min-h-[2.2rem] text-[13px] font-semibold leading-[1.35] text-foreground transition-colors group-hover:text-primary">
                    {product.name}
                  </h3>
                </div>
              </Link>

              <div className="mt-auto flex items-end justify-between gap-2 pt-2">
                <div className="min-w-0">
                  <p className="truncate font-display text-[13.5px] font-bold leading-tight tabular-nums text-foreground">
                    {formatRupiah(activePrice)}
                  </p>
                  {hasDiscount ? (
                    <p className="truncate text-[10.5px] tabular-nums text-muted-foreground line-through">
                      {formatRupiah(product.price)}
                    </p>
                  ) : null}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    openQuickCheckout({
                      kind: "product",
                      id: product.id,
                      slug: product.slug,
                      name: product.name,
                      price: product.price,
                      discountPrice: product.discount_price,
                      thumbnailUrl: product.thumbnail_url,
                      storeName: storeLabel,
                    });
                  }}
                  aria-label={`Beli cepat ${product.name}`}
                  className="ios-press inline-flex min-h-10 shrink-0 items-center gap-1 rounded-lg border border-border/80 bg-transparent px-2.5 text-xs font-semibold text-foreground transition-colors hover:border-foreground hover:bg-foreground hover:text-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8"
                >
                  <ShoppingBag className="size-3.5" aria-hidden="true" />
                  <span>Beli</span>
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
