import { useMemo, useState } from "react";
import { createFileRoute, Link, stripSearchParams, useNavigate } from "@tanstack/react-router";
import {
  infiniteQueryOptions,
  queryOptions,
  useSuspenseInfiniteQuery,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { ArrowUpRight, BadgeCheck, RefreshCw, Tag, TriangleAlert } from "@/components/icons/lucide-compat";

import { CatalogFilters } from "@/components/catalog-filters";
import { HomeAstryxProvider, HomeButton } from "@/components/home/home-astryx";
import { HomeProductCard } from "@/components/home/home-product-card";
import { PageShell } from "@/components/page-shell";
import { RouteError } from "@/components/route-fallback";
import { listCatalogCategories, listProducts } from "@/lib/catalog.functions";
import { priceDetails } from "@/lib/format";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 12;
type ProductSort = "latest" | "popular" | "price_asc" | "price_desc" | "discount_desc";

const SORT_OPTIONS: Array<{ value: ProductSort; label: string }> = [
  { value: "latest", label: "Terbaru" },
  { value: "popular", label: "Terlaris" },
  { value: "price_asc", label: "Harga terendah" },
  { value: "price_desc", label: "Harga tertinggi" },
  { value: "discount_desc", label: "Diskon terbesar" },
];

const PRECISION_PRODUCT_GRID =
  "grid grid-cols-2 gap-x-3.5 gap-y-7 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-8 lg:grid-cols-4 xl:grid-cols-5";

function PrecisionGallerySkeleton({ count = 10 }: { count?: number }) {
  return (
    <div className={PRECISION_PRODUCT_GRID} aria-busy="true" aria-live="polite">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="min-w-0">
          <div className="aspect-square animate-pulse rounded-xl border border-[var(--home-border)] bg-[var(--home-surface-muted)] motion-reduce:animate-none" />
          <div className="mt-3 h-3.5 w-4/5 animate-pulse rounded bg-[var(--home-surface-muted)] motion-reduce:animate-none" />
          <div className="mt-2 h-4 w-2/5 animate-pulse rounded bg-[var(--home-surface-muted)] motion-reduce:animate-none" />
        </div>
      ))}
      <span className="sr-only">Memuat katalog produk...</span>
    </div>
  );
}

function PrecisionErrorNotice({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-xl border border-destructive/35 bg-destructive/5 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="flex min-w-0 items-start gap-2.5 text-sm text-[var(--home-ink)]">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
        <span className="min-w-0 break-words">{message}</span>
      </p>
      <HomeButton
        type="button"
        variant="secondary"
        size="sm"
        onClick={onRetry}
        label="Coba lagi"
        icon={<RefreshCw className="size-3.5" aria-hidden="true" />}
      />
    </div>
  );
}

const productsQuery = (filters: { q: string; category: string; store: string }) =>
  infiniteQueryOptions({
    queryKey: ["products", "infinite", PAGE_SIZE, filters.q, filters.category, filters.store],
    queryFn: ({ pageParam }) =>
      listProducts({
        data: {
          page: pageParam,
          pageSize: PAGE_SIZE,
          q: filters.q || undefined,
          category: filters.category || undefined,
          store: filters.store || undefined,
        },
      }),
    initialPageParam: 0,
    getNextPageParam: (lastPage) => lastPage.nextPage,
  });

const categoriesQuery = queryOptions({
  queryKey: ["categories", "product"],
  queryFn: () => listCatalogCategories({ data: { kind: "product" } }),
  staleTime: 5 * 60_000,
});

export const Route = createFileRoute("/produk/")({
  validateSearch: (search: {
    q?: unknown;
    kategori?: unknown;
    toko?: unknown;
  }): { q?: string; kategori?: string; toko?: string } => ({
    q: typeof search.q === "string" ? search.q.slice(0, 80) : "",
    kategori: typeof search.kategori === "string" ? search.kategori.slice(0, 80) : "",
    toko: typeof search.toko === "string" ? search.toko.slice(0, 80) : "",
  }),
  search: { middlewares: [stripSearchParams({ q: "", kategori: "", toko: "" })] },
  loaderDeps: ({ search }) => ({
    q: search.q ?? "",
    category: search.kategori ?? "",
    store: search.toko ?? "",
  }),
  head: () => ({
    meta: [
      { title: "Produk Digital | Ebrystore" },
      {
        name: "description",
        content:
          "Cari produk digital berdasarkan kategori dan toko. Periksa harga serta detail produk sebelum membeli di Ebrystore.",
      },
      { property: "og:title", content: "Produk Digital | Ebrystore" },
      {
        property: "og:description",
        content: "Katalog produk digital dari berbagai toko di Ebrystore.",
      },
    ],
  }),
  loader: async ({ context, deps }) => {
    await Promise.all([
      context.queryClient.ensureInfiniteQueryData(productsQuery(deps)),
      context.queryClient.ensureQueryData(categoriesQuery),
    ]);
  },
  pendingMs: 200,
  pendingComponent: () => (
    <PageShell tone="precision">
      <HomeAstryxProvider>
        <div className="min-h-[60vh]">
          <div className="hp-frame py-10">
            <PrecisionGallerySkeleton count={10} />
          </div>
        </div>
      </HomeAstryxProvider>
    </PageShell>
  ),
  errorComponent: () => (
    <RouteError message="Katalog produk belum dapat dimuat. Muat ulang halaman untuk mencoba lagi." />
  ),
  component: HalamanProduk,
});

function HalamanProduk() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/produk/" });
  const filters = { q: search.q ?? "", category: search.kategori ?? "", store: search.toko ?? "" };
  const query = useSuspenseInfiniteQuery(productsQuery(filters));
  const categories = useSuspenseQuery(categoriesQuery);
  const [sortBy, setSortBy] = useState<ProductSort>("latest");
  const [onlyOfficial, setOnlyOfficial] = useState(false);
  const [onlyDiscount, setOnlyDiscount] = useState(false);

  const firstPage = query.data.pages[0];
  const rawItems = useMemo(
    () => query.data.pages.flatMap((page) => page.items),
    [query.data.pages],
  );

  const items = useMemo(() => {
    let list = rawItems;
    if (onlyOfficial) list = list.filter((item) => Boolean(item.is_official));
    if (onlyDiscount) {
      list = list.filter((item) => priceDetails(item.price, item.discount_price).hasDiscount);
    }
    if (sortBy === "latest") return list;
    const sorted = [...list];
    if (sortBy === "popular") {
      sorted.sort((a, b) => Number(b.sold_count ?? 0) - Number(a.sold_count ?? 0));
    } else if (sortBy === "price_asc") {
      sorted.sort(
        (a, b) =>
          priceDetails(a.price, a.discount_price).price -
          priceDetails(b.price, b.discount_price).price,
      );
    } else if (sortBy === "price_desc") {
      sorted.sort(
        (a, b) =>
          priceDetails(b.price, b.discount_price).price -
          priceDetails(a.price, a.discount_price).price,
      );
    } else if (sortBy === "discount_desc") {
      sorted.sort(
        (a, b) =>
          priceDetails(b.price, b.discount_price).discountPercent -
          priceDetails(a.price, a.discount_price).discountPercent,
      );
    }
    return sorted;
  }, [rawItems, onlyOfficial, onlyDiscount, sortBy]);

  const isFiltered = Boolean(
    filters.q || filters.category || filters.store || onlyOfficial || onlyDiscount,
  );
  const nextPageFailed =
    query.isFetchNextPageError || query.data.pages.slice(1).some((page) => Boolean(page.error));

  function resetAll() {
    setOnlyOfficial(false);
    setOnlyDiscount(false);
    setSortBy("latest");
    void navigate({ search: { q: "", kategori: "", toko: "" }, replace: true });
  }

  return (
    <PageShell tone="precision">
      <HomeAstryxProvider>
        <div className="min-h-[60vh]">
          {/* Band 1: Header katalog arsitektural */}
          <header className="hp-frame pb-8 pt-6 sm:pb-10 sm:pt-10">
            <nav
              aria-label="Breadcrumb"
              className="mb-3 flex flex-wrap items-center gap-2 text-xs font-medium text-[var(--home-ink-muted)] sm:text-sm"
            >
              <Link
                to="/"
                className="inline-flex min-h-11 items-center rounded-md transition-colors hover:text-[var(--home-ink)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                Beranda
              </Link>
              <span aria-hidden="true">/</span>
              <span aria-current="page" className="text-[var(--home-ink)]">
                Produk digital
              </span>
            </nav>

            <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
              <div className="min-w-0">
                <h1 className="hp-heading text-[clamp(2rem,4.4vw,3.25rem)]">Produk digital</h1>
                <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[var(--home-ink-muted)] sm:text-base">
                  Bandingkan produk dan toko. Cek isi, harga, serta ketentuan akses sebelum membeli.
                </p>
              </div>
              <div className="shrink-0">
                <HomeButton
                  variant="secondary"
                  size="md"
                  href="/layanan"
                  label="Lihat jasa seller"
                  endContent={<ArrowUpRight className="size-4" aria-hidden="true" />}
                />
              </div>
            </div>
          </header>

          {/* Band 2: Bilah pencarian, kategori & sortir Dark Precision */}
          <div className="hp-band">
            <div className="hp-frame py-6">
              <CatalogFilters
                q={filters.q}
                category={filters.category}
                categories={categories.data.items}
                placeholder="Cari produk digital..."
                action="/produk"
                tone="precision"
                onChange={(next) =>
                  void navigate({
                    search: (prev) => ({
                      q: next.q ?? prev.q ?? "",
                      kategori: next.category ?? prev.kategori ?? "",
                      toko: prev.toko ?? "",
                    }),
                    replace: true,
                  })
                }
              />

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--home-border)] pt-5">
                <div
                  className="flex flex-wrap items-center gap-2"
                  role="group"
                  aria-label="Filter cepat"
                >
                  <button
                    type="button"
                    aria-pressed={onlyOfficial}
                    onClick={() => setOnlyOfficial((v) => !v)}
                    className={cn(
                      "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:text-sm",
                      onlyOfficial
                        ? "border-[var(--home-accent-text)]/35 bg-[var(--home-accent-soft)] text-[var(--home-accent-text)]"
                        : "border-[var(--home-border-strong)] bg-transparent text-[var(--home-ink-muted)] hover:border-[var(--home-ink)]/35 hover:bg-[var(--home-control-secondary)] hover:text-[var(--home-ink)]",
                    )}
                  >
                    <BadgeCheck className="size-4 shrink-0" aria-hidden="true" />
                    <span>Official</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={onlyDiscount}
                    onClick={() => setOnlyDiscount((v) => !v)}
                    className={cn(
                      "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:text-sm",
                      onlyDiscount
                        ? "border-[var(--home-accent-text)]/35 bg-[var(--home-accent-soft)] text-[var(--home-accent-text)]"
                        : "border-[var(--home-border-strong)] bg-transparent text-[var(--home-ink-muted)] hover:border-[var(--home-ink)]/35 hover:bg-[var(--home-control-secondary)] hover:text-[var(--home-ink)]",
                    )}
                  >
                    <Tag className="size-4 shrink-0" aria-hidden="true" />
                    <span>Sedang diskon</span>
                  </button>
                </div>

                <div className="flex w-full min-w-0 max-w-full flex-wrap items-center gap-2.5 sm:w-auto">
                  <label
                    htmlFor="produk-sort"
                    className="shrink-0 text-xs font-medium text-[var(--home-ink-muted)] sm:text-sm"
                  >
                    Urutkan
                  </label>
                  <select
                    id="produk-sort"
                    name="sort"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as ProductSort)}
                    className="hp-select min-w-0 max-w-full flex-1 text-base sm:flex-none sm:text-sm"
                  >
                    {SORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {categories.data.error ? (
                <div className="mt-4">
                  <PrecisionErrorNotice
                    message={categories.data.error}
                    onRetry={() => {
                      void categories.refetch();
                    }}
                  />
                </div>
              ) : null}

              {filters.store ? (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--home-border)] pt-4">
                  <span className="min-w-0 break-words text-sm text-[var(--home-ink)]">
                    Filter toko: <strong className="font-semibold">{filters.store}</strong>
                  </span>
                  <HomeButton
                    type="button"
                    variant="secondary"
                    size="sm"
                    label="Hapus filter toko"
                    onClick={() =>
                      void navigate({ search: (prev) => ({ ...prev, toko: "" }), replace: true })
                    }
                  />
                </div>
              ) : null}
            </div>
          </div>

          {/* Band 3: Galeri katalog tanpa bingkai berat */}
          <div className="hp-band">
            <section
              aria-label="Hasil katalog produk"
              className="hp-frame pb-16 pt-8 sm:pb-20 sm:pt-10"
            >
              {firstPage.error ? (
                <PrecisionErrorNotice
                  message={firstPage.error}
                  onRetry={() => {
                    void query.refetch();
                  }}
                />
              ) : items.length === 0 ? (
                <div className="rounded-2xl border border-[var(--home-border)] bg-[var(--home-bg-subtle)] px-6 py-14 text-center">
                  <p className="font-display text-lg font-semibold tracking-[-0.02em] text-[var(--home-ink)]">
                    {isFiltered ? "Tidak ada produk yang cocok." : "Belum ada produk tersedia."}
                  </p>
                  <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[var(--home-ink-muted)]">
                    {isFiltered
                      ? "Coba kata kunci lain atau hapus filter pencarian."
                      : "Produk yang sudah dipublikasikan akan tampil di katalog ini."}
                  </p>
                  {isFiltered ? (
                    <div className="mt-6 flex justify-center">
                      <HomeButton
                        type="button"
                        variant="secondary"
                        size="md"
                        label="Reset semua filter"
                        onClick={resetAll}
                      />
                    </div>
                  ) : null}
                </div>
              ) : (
                <>
                  <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="font-display text-lg font-semibold tracking-[-0.025em] text-[var(--home-ink)] sm:text-xl">
                      {isFiltered ? "Hasil pencarian" : "Katalog produk"}
                    </h2>
                    <p
                      className="font-mono text-xs tabular-nums text-[var(--home-ink-muted)] sm:text-[13px]"
                      aria-live="polite"
                    >
                      {items.length} produk ditampilkan
                    </p>
                  </div>

                  <ul role="list" className={PRECISION_PRODUCT_GRID}>
                    {items.map((item, i) => (
                      <li key={item.id} className="min-w-0">
                        <HomeProductCard item={item} priority={i < 4} />
                      </li>
                    ))}
                  </ul>

                  {query.isFetchingNextPage ? (
                    <div className="mt-8">
                      <PrecisionGallerySkeleton count={5} />
                    </div>
                  ) : null}

                  {nextPageFailed ? (
                    <div className="mt-8">
                      <PrecisionErrorNotice
                        message="Produk berikutnya gagal dimuat. Produk sebelumnya tetap tersedia."
                        onRetry={() => {
                          void (query.isFetchNextPageError
                            ? query.fetchNextPage()
                            : query.refetch());
                        }}
                      />
                    </div>
                  ) : query.hasNextPage ? (
                    <div className="mt-10 flex justify-center">
                      <HomeButton
                        type="button"
                        variant="secondary"
                        size="md"
                        label={query.isFetchingNextPage ? "Memuat..." : "Muat lebih banyak"}
                        onClick={() => {
                          void query.fetchNextPage();
                        }}
                        isLoading={query.isFetchingNextPage}
                      />
                    </div>
                  ) : (
                    <p className="mt-12 border-t border-[var(--home-border)] pt-6 text-center text-xs text-[var(--home-ink-muted)] sm:text-sm">
                      Semua produk sudah ditampilkan.
                    </p>
                  )}
                </>
              )}
            </section>
          </div>
        </div>
      </HomeAstryxProvider>
    </PageShell>
  );
}
