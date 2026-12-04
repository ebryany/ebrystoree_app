import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowUpRight, Package, ShoppingCart, Store } from "lucide-react";

import { openQuickCheckout } from "@/components/ebry/quick-checkout-sheet";
import { listProductShelves, type ShelfProduct } from "@/lib/catalog.functions";
import { formatRupiah } from "@/lib/format";
import { isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";

/**
 * Hybrid Etalase ready-to-buy digital product grid inside the Teras "Etalase" tab.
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
        className="border-b border-border/80 px-4 py-4 sm:px-5"
      >
        <div className="mb-3 h-4 w-40 animate-pulse rounded bg-muted motion-reduce:animate-none" />
        <div className="grid grid-cols-2 gap-2.5">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="overflow-hidden rounded-xl border border-border bg-surface/50"
            >
              <div className="aspect-[4/3] animate-pulse bg-muted motion-reduce:animate-none" />
              <div className="space-y-2 p-2.5">
                <div className="h-3.5 w-4/5 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                <div className="h-3.5 w-1/2 animate-pulse rounded bg-muted motion-reduce:animate-none" />
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (shelvesQ.isError || shelvesQ.data?.error) {
    return (
      <section className="border-b border-border/80 px-4 py-4 sm:px-5">
        <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface/60 px-3 py-2.5 text-xs">
          <span className="text-muted-foreground">
            {shelvesQ.data?.error ?? "Etalase produk belum dapat dimuat."}
          </span>
          <button
            type="button"
            onClick={() => void shelvesQ.refetch()}
            className="min-h-8 shrink-0 rounded-lg px-2.5 font-semibold text-primary hover:bg-primary/10"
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
      className="border-b border-border/55 bg-surface/25 px-3.5 py-4 sm:px-5"
    >
      <div className="mb-3.5 flex items-center justify-between gap-2">
        <div>
          <h2
            id="teras-etalase-heading"
            className="font-display text-sm font-semibold tracking-tight text-foreground"
          >
            Produk Digital Siap Beli
          </h2>
          <p className="text-xs text-muted-foreground">
            Beli langsung dengan Saldo Ebrystore atau QRIS tanpa keluar dari Teras.
          </p>
        </div>
        <Link
          to="/produk"
          className="ios-press inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full bg-card px-3 text-xs font-semibold text-primary ring-1 ring-border/80 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>Semua</span>
          <ArrowUpRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        {featured.map((product) => {
          const thumb = isRenderableImageUrl(product.thumbnail_url) ? product.thumbnail_url : null;
          const activePrice = product.discount_price ?? product.price;
          const hasDiscount =
            product.discount_price !== null && product.discount_price < product.price;
          const storeLabel = product.store_name ?? (product.is_official ? "Ebrystore" : "Toko");

          return (
            <article
              key={product.id}
              className="group flex flex-col overflow-hidden rounded-2xl border border-border/70 bg-card shadow-[0_1px_2px_oklch(0.18_0.03_205/4%)] transition-colors hover:border-border"
            >
              <Link
                to="/produk/$slug"
                params={{ slug: product.slug }}
                className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-surface">
                  {thumb ? (
                    <img
                      src={optimizedMediaUrl(thumb, 360)}
                      alt={product.name}
                      loading="lazy"
                      className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none"
                    />
                  ) : (
                    <div className="grid size-full place-items-center text-muted-foreground">
                      <Package className="size-7" aria-hidden="true" />
                    </div>
                  )}
                </div>
                <div className="px-3 pt-2.5">
                  <p className="flex items-center gap-1 truncate text-[11px] text-muted-foreground">
                    <Store className="size-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">{storeLabel}</span>
                  </p>
                  <h3 className="mt-0.5 line-clamp-2 min-h-[2.25rem] font-display text-xs font-semibold leading-snug text-foreground">
                    {product.name}
                  </h3>
                </div>
              </Link>

              <div className="mt-auto px-3 pb-3 pt-1.5">
                <div className="flex flex-wrap items-baseline gap-1.5">
                  <span className="font-display text-sm font-semibold tabular-nums text-foreground">
                    {formatRupiah(activePrice)}
                  </span>
                  {hasDiscount ? (
                    <span className="text-[11px] tabular-nums text-muted-foreground line-through">
                      {formatRupiah(product.price)}
                    </span>
                  ) : null}
                </div>
                {product.sold_count > 0 ? (
                  <p className="mt-0.5 text-[10.5px] tabular-nums text-muted-foreground">
                    {product.sold_count} terjual
                  </p>
                ) : null}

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
                  className="ios-press mt-2.5 inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9"
                >
                  <ShoppingCart className="size-3.5" aria-hidden="true" />
                  <span>Beli cepat</span>
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
