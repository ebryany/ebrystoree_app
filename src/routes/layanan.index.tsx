import { useMemo, useState } from "react";
import { createFileRoute, Link, stripSearchParams, useNavigate } from "@tanstack/react-router";
import {
  infiniteQueryOptions,
  queryOptions,
  useSuspenseInfiniteQuery,
  useSuspenseQuery,
} from "@tanstack/react-query";

import { ArrowUpRight, Briefcase, ShieldCheck } from "lucide-react";

import { PageShell } from "@/components/page-shell";
import { RouteError } from "@/components/route-fallback";
import { Button } from "@/components/ui/button";
import { ServiceBriefSheet } from "@/components/ebry/service-brief-sheet";
import { ServiceTile } from "@/components/home/service-tile";
import { CardsSkeleton, SectionEmpty, SectionError } from "@/components/home/section-states";
import {
  ScrollHairline,
  ScrollLineMask,
  ScrollRevealSection,
} from "@/components/home/scroll-choreography";
import { CatalogFilters } from "@/components/catalog-filters";
import { listCatalogCategories, listPublicMarketplaceServices } from "@/lib/catalog.functions";
import { BANTUAN_TUGAS_CATEGORIES } from "@/lib/service-offers.functions";

const PAGE_SIZE = 12;
type ServiceSort = "latest" | "price_asc" | "price_desc" | "fastest" | "most_revisions";

const SERVICE_SORT_OPTIONS: Array<{ value: ServiceSort; label: string }> = [
  { value: "latest", label: "Terbaru" },
  { value: "price_asc", label: "Harga terendah" },
  { value: "price_desc", label: "Harga tertinggi" },
  { value: "fastest", label: "Pengerjaan tercepat" },
  { value: "most_revisions", label: "Revisi terbanyak" },
];

const servicesQuery = (filters: { q: string; category: string }) =>
  infiniteQueryOptions({
    queryKey: ["seller-services", "infinite", PAGE_SIZE, filters.q, filters.category],
    queryFn: ({ pageParam }) =>
      listPublicMarketplaceServices({
        data: {
          page: pageParam,
          pageSize: PAGE_SIZE,
          q: filters.q || undefined,
          category: filters.category || undefined,
        },
      }),
    initialPageParam: 0,
    getNextPageParam: (lastPage) => lastPage.nextPage,
  });

const categoriesQuery = queryOptions({
  queryKey: ["categories", "service"],
  queryFn: () => listCatalogCategories({ data: { kind: "service" } }),
  staleTime: 5 * 60_000,
});

export const Route = createFileRoute("/layanan/")({
  validateSearch: (search: {
    q?: unknown;
    kategori?: unknown;
  }): { q?: string; kategori?: string } => ({
    q: typeof search.q === "string" ? search.q.slice(0, 80) : "",
    kategori: typeof search.kategori === "string" ? search.kategori.slice(0, 80) : "",
  }),
  search: { middlewares: [stripSearchParams({ q: "", kategori: "" })] },
  loaderDeps: ({ search }) => ({ q: search.q ?? "", category: search.kategori ?? "" }),
  head: () => ({
    meta: [
      { title: "Jasa Seller | Ebrystore" },
      {
        name: "description",
        content:
          "Lihat jasa seller Ebrystore yang sudah disetujui. Bandingkan toko, harga, durasi, revisi, dan kesepakatan pekerjaan.",
      },
      { property: "og:title", content: "Jasa Seller | Ebrystore" },
      {
        property: "og:description",
        content: "Katalog jasa seller dengan harga dan kesepakatan pekerjaan.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: async ({ context, deps }) => {
    await Promise.all([
      context.queryClient.ensureInfiniteQueryData(servicesQuery(deps)),
      context.queryClient.ensureQueryData(categoriesQuery),
    ]);
  },
  pendingMs: 200,
  pendingComponent: () => (
    <PageShell>
      <div className="mx-auto w-full max-w-7xl px-3 py-8 sm:px-6 lg:px-8 2xl:max-w-[88rem]">
        <CardsSkeleton count={3} />
      </div>
    </PageShell>
  ),
  errorComponent: () => (
    <RouteError message="Katalog layanan belum dapat dimuat. Muat ulang halaman untuk mencoba lagi." />
  ),
  component: HalamanLayanan,
});

function HalamanLayanan() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/layanan/" });
  const filters = { q: search.q ?? "", category: search.kategori ?? "" };
  const query = useSuspenseInfiniteQuery(servicesQuery(filters));
  const categories = useSuspenseQuery(categoriesQuery);
  const [sortBy, setSortBy] = useState<ServiceSort>("latest");
  const [briefOpen, setBriefOpen] = useState(false);
  const [briefCategory, setBriefCategory] = useState("proposal");

  const firstPage = query.data.pages[0];
  const rawItems = useMemo(
    () => query.data.pages.flatMap((page) => page.items),
    [query.data.pages],
  );

  const items = useMemo(() => {
    if (sortBy === "latest") return rawItems;
    const sorted = [...rawItems];
    if (sortBy === "price_asc") {
      sorted.sort((a, b) => Number(a.price) - Number(b.price));
    } else if (sortBy === "price_desc") {
      sorted.sort((a, b) => Number(b.price) - Number(a.price));
    } else if (sortBy === "fastest") {
      sorted.sort((a, b) => Number(a.agreement.durationDays) - Number(b.agreement.durationDays));
    } else if (sortBy === "most_revisions") {
      sorted.sort((a, b) => Number(b.agreement.revisionLimit) - Number(a.agreement.revisionLimit));
    }
    return sorted;
  }, [rawItems, sortBy]);

  const isFiltered = Boolean(filters.q || filters.category);
  const nextPageFailed =
    query.isFetchNextPageError || query.data.pages.slice(1).some((page) => Boolean(page.error));

  return (
    <PageShell>
      <div className="min-h-[60vh] bg-background">
        <div className="mx-auto w-full max-w-7xl px-3 pb-14 pt-6 sm:px-6 sm:pb-16 sm:pt-9 lg:px-8 2xl:max-w-[88rem]">
          <ScrollRevealSection>
            <nav
              aria-label="Breadcrumb"
              className="mb-4 flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground sm:text-sm"
            >
              <Link
                to="/"
                className="inline-flex min-h-11 items-center rounded-md transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Beranda
              </Link>
              <span aria-hidden="true">/</span>
              <span aria-current="page" className="text-foreground">
                Jasa seller
              </span>
            </nav>

            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="min-w-0">
                <ScrollLineMask>
                  <h1 className="font-display text-3xl font-semibold tracking-[-0.035em] text-foreground sm:text-4xl lg:text-[2.75rem] lg:leading-[1.06]">
                    Layanan Jasa & Bantuan Tugas
                  </h1>
                </ScrollLineMask>
                <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                  Ajukan brief terlebih dahulu, sepakat harga dulu, lalu bayar DP 50% lewat QRIS
                  atau Saldo. Dana aman di Escrow hingga hasil akhir kamu terima.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  onClick={() => {
                    setBriefCategory("proposal");
                    setBriefOpen(true);
                  }}
                  className="min-h-11 gap-1.5 rounded-control"
                >
                  <Briefcase className="size-4" aria-hidden="true" />
                  <span>Ajukan Brief Gratis</span>
                </Button>
                <Button
                  asChild
                  variant="outline"
                  className="min-h-11 w-fit shrink-0 rounded-control border-border/90 bg-transparent shadow-none hover:bg-surface"
                >
                  <Link to="/produk" className="gap-1.5">
                    <span>Cari produk digital</span>
                    <ArrowUpRight className="size-4 text-muted-foreground" aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            </div>

            {/* Bagian Bantuan Tugas & Proyek Resmi Ebrystore (Deal Dulu + DP 50%) */}
            <section
              aria-label="Bantuan Tugas dan Proyek Resmi Ebrystore"
              className="mt-6 rounded-2xl border border-border/90 bg-surface/55 p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                    Bantuan Tugas & Proyek Resmi · Deal Dulu, Bisa DP 50%
                  </p>
                  <h2 className="mt-0.5 font-display text-lg font-semibold text-foreground sm:text-xl">
                    Proposal, Makalah, Website, Android & Pembuatan Aplikasi
                  </h2>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground">
                  <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
                  Konsultasi Rp0 · DP 50% + Pelunasan 50%
                </span>
              </div>

              <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                {BANTUAN_TUGAS_CATEGORIES.map((cat) => (
                  <button
                    key={cat.slug}
                    type="button"
                    onClick={() => {
                      setBriefCategory(cat.slug);
                      setBriefOpen(true);
                    }}
                    className="group flex flex-col justify-between rounded-xl border border-border/80 bg-card p-3.5 text-left transition-colors hover:border-foreground/30 hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div>
                      <p className="font-display text-sm font-semibold text-foreground">
                        {cat.label}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        {cat.summary}
                      </p>
                    </div>
                    <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-primary">
                      Ajukan brief
                      <ArrowUpRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </span>
                  </button>
                ))}
              </div>
            </section>

            <ScrollHairline className="mt-7" />
          </ScrollRevealSection>

          <ServiceBriefSheet
            open={briefOpen}
            onOpenChange={setBriefOpen}
            providerType="platform"
            defaultCategory={briefCategory}
            onCreated={() => {
              void navigate({ to: "/dashboard/jasa-penawaran" });
            }}
          />

          <div className="border-b border-border/80 py-5">
            <CatalogFilters
              q={filters.q}
              category={filters.category}
              categories={categories.data.items}
              placeholder="Cari jasa seller..."
              onChange={(next) =>
                void navigate({
                  search: (prev) => ({
                    q: next.q ?? prev.q ?? "",
                    kategori: next.category ?? prev.kategori ?? "",
                  }),
                  replace: true,
                })
              }
            />

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-xs text-muted-foreground">
                Diskusikan kebutuhan lewat tombol Chat sebelum memesan.
              </p>
              <div className="flex w-full min-w-0 max-w-full flex-wrap items-center gap-2 sm:w-auto">
                <label
                  htmlFor="layanan-sort"
                  className="shrink-0 text-xs font-medium text-muted-foreground sm:text-sm"
                >
                  Urutkan
                </label>
                <select
                  id="layanan-sort"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as ServiceSort)}
                  className="min-h-11 min-w-0 max-w-full flex-1 rounded-lg border border-border/90 bg-background px-3 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-none"
                >
                  {SERVICE_SORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {categories.data.error ? (
              <div className="mt-4">
                <SectionError
                  message={categories.data.error}
                  onRetry={() => {
                    void categories.refetch();
                  }}
                />
              </div>
            ) : null}
          </div>

          <section aria-label="Hasil katalog layanan" className="mt-8">
            {firstPage.error ? (
              <SectionError
                message={firstPage.error}
                onRetry={() => {
                  void query.refetch();
                }}
              />
            ) : items.length === 0 ? (
              <div className="space-y-3">
                <SectionEmpty
                  title={
                    isFiltered ? "Tidak ada layanan yang cocok." : "Belum ada layanan tersedia."
                  }
                  description={
                    isFiltered
                      ? "Coba kata kunci lain atau hapus filter pencarian."
                      : "Layanan yang sudah dipublikasikan akan tampil di katalog ini."
                  }
                />
                {isFiltered ? (
                  <div className="flex justify-center">
                    <Button
                      variant="outline"
                      className="min-h-11"
                      onClick={() => {
                        setSortBy("latest");
                        void navigate({ search: { q: "", kategori: "" }, replace: true });
                      }}
                    >
                      Reset semua filter
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : (
              <>
                <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-display text-lg font-semibold tracking-tight text-foreground sm:text-xl">
                    {isFiltered ? "Hasil pencarian" : "Pilihan jasa seller"}
                  </h2>
                  <p
                    className="text-xs font-medium tabular-nums text-muted-foreground sm:text-sm"
                    aria-live="polite"
                  >
                    {items.length} layanan ditampilkan
                  </p>
                </div>
                <ul
                  role="list"
                  className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
                >
                  {items.map((item) => (
                    <li key={item.id} className="min-w-0">
                      <ServiceTile item={item} />
                    </li>
                  ))}
                </ul>
                {query.isFetchingNextPage ? (
                  <div className="mt-6">
                    <CardsSkeleton count={3} />
                  </div>
                ) : null}
                {nextPageFailed ? (
                  <div className="mt-6">
                    <SectionError
                      message="Layanan berikutnya gagal dimuat. Layanan sebelumnya tetap tersedia."
                      onRetry={() => {
                        void (query.isFetchNextPageError ? query.fetchNextPage() : query.refetch());
                      }}
                    />
                  </div>
                ) : query.hasNextPage ? (
                  <div className="mt-8 flex justify-center">
                    <Button
                      variant="outline"
                      className="min-h-11 rounded-control px-6"
                      onClick={() => {
                        void query.fetchNextPage();
                      }}
                      disabled={query.isFetchingNextPage}
                    >
                      {query.isFetchingNextPage ? "Memuat..." : "Muat lebih banyak"}
                    </Button>
                  </div>
                ) : (
                  <p className="mt-8 border-t border-border/70 pt-6 text-center text-xs text-muted-foreground sm:text-sm">
                    Semua layanan sudah ditampilkan.
                  </p>
                )}
              </>
            )}
          </section>
        </div>
      </div>
    </PageShell>
  );
}
