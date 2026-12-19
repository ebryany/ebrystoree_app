import { useMemo, useState } from "react";
import { createFileRoute, Link, stripSearchParams, useNavigate } from "@tanstack/react-router";
import {
  infiniteQueryOptions,
  queryOptions,
  useSuspenseInfiniteQuery,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { ArrowUpRight, Briefcase, RefreshCw, ShieldCheck, TriangleAlert } from "@/components/icons/lucide-compat";

import { CatalogFilters } from "@/components/catalog-filters";
import { ServiceBriefSheet } from "@/components/ebry/service-brief-sheet";
import { HomeAstryxProvider, HomeButton } from "@/components/home/home-astryx";
import { ServiceTile } from "@/components/home/service-tile";
import { PageShell } from "@/components/page-shell";
import { RouteError } from "@/components/route-fallback";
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

const ESCROW_STEPS = [
  {
    index: "01",
    title: "Kirim brief · Rp0",
    detail: "Jelaskan ruang lingkup dan target waktu tanpa biaya di awal.",
  },
  {
    index: "02",
    title: "Deal & DP 50% di Escrow",
    detail: "Terima penawaran resmi lalu bayar DP lewat QRIS atau Saldo.",
  },
  {
    index: "03",
    title: "Pratinjau & pelunasan 50%",
    detail: "Periksa hasil dan minta revisi sebelum membuka berkas final.",
  },
] as const;

const PRECISION_SERVICE_GRID =
  "grid grid-cols-1 gap-x-5 gap-y-8 min-[520px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4";

function PrecisionServiceSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className={PRECISION_SERVICE_GRID} aria-busy="true" aria-live="polite">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="min-w-0">
          <div className="aspect-[16/10] animate-pulse rounded-xl border border-[var(--home-border)] bg-[var(--home-surface-muted)] motion-reduce:animate-none" />
          <div className="mt-3.5 h-3 w-1/3 animate-pulse rounded bg-[var(--home-surface-muted)] motion-reduce:animate-none" />
          <div className="mt-2 h-4 w-4/5 animate-pulse rounded bg-[var(--home-surface-muted)] motion-reduce:animate-none" />
          <div className="mt-2.5 h-4 w-2/5 animate-pulse rounded bg-[var(--home-surface-muted)] motion-reduce:animate-none" />
        </div>
      ))}
      <span className="sr-only">Memuat katalog layanan...</span>
    </div>
  );
}

function PrecisionServiceError({ message, onRetry }: { message: string; onRetry: () => void }) {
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
      { title: "Jasa Seller & Bantuan Tugas | Ebrystore" },
      {
        name: "description",
        content:
          "Lihat jasa seller Ebrystore yang sudah disetujui atau ajukan brief bantuan tugas & proyek dengan skema deal dulu dan DP 50% di Escrow.",
      },
      { property: "og:title", content: "Jasa Seller & Bantuan Tugas | Ebrystore" },
      {
        property: "og:description",
        content: "Katalog jasa seller dan pengajuan brief proyek dengan perlindungan Escrow.",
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
    <PageShell tone="precision">
      <HomeAstryxProvider>
        <div className="min-h-[60vh]">
          <div className="hp-frame py-10">
            <PrecisionServiceSkeleton count={8} />
          </div>
        </div>
      </HomeAstryxProvider>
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
    <PageShell tone="precision">
      <HomeAstryxProvider>
        <div className="min-h-[60vh]">
          {/* Band 1: Header arsitektural & 3 langkah Escrow */}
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
                Jasa seller
              </span>
            </nav>

            <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
              <div className="min-w-0">
                <h1 className="hp-heading text-[clamp(2rem,4.4vw,3.25rem)]">
                  Layanan Jasa & Bantuan Tugas
                </h1>
                <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[var(--home-ink-muted)] sm:text-base">
                  Ajukan brief terlebih dahulu, sepakat harga dulu, lalu bayar DP 50% lewat QRIS
                  atau Saldo. Dana aman di Escrow hingga hasil akhir kamu terima.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <HomeButton
                  type="button"
                  variant="primary"
                  size="md"
                  label="Ajukan Brief Gratis"
                  icon={<Briefcase className="size-4" aria-hidden="true" />}
                  onClick={() => {
                    setBriefCategory("proposal");
                    setBriefOpen(true);
                  }}
                />
                <HomeButton
                  variant="secondary"
                  size="md"
                  href="/produk"
                  label="Cari produk digital"
                  endContent={<ArrowUpRight className="size-4" aria-hidden="true" />}
                />
              </div>
            </div>

            <ol
              aria-label="Alur pemesanan jasa Escrow"
              className="mt-8 grid divide-y divide-[var(--home-border)] border-t border-[var(--home-border)] md:grid-cols-3 md:divide-x md:divide-y-0"
            >
              {ESCROW_STEPS.map((step, i) => (
                <li
                  key={step.index}
                  className={
                    i === 0
                      ? "py-4 md:pb-0 md:pr-6 md:pt-5"
                      : i === 2
                        ? "py-4 md:pb-0 md:pl-6 md:pt-5"
                        : "py-4 md:px-6 md:pb-0 md:pt-5"
                  }
                >
                  <div className="flex items-baseline gap-2.5">
                    <span className="font-mono text-xs font-semibold tabular-nums text-[var(--home-accent-text)]">
                      {step.index}
                    </span>
                    <span className="text-sm font-semibold tracking-[-0.015em] text-[var(--home-ink)]">
                      {step.title}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-[var(--home-ink-muted)]">
                    {step.detail}
                  </p>
                </li>
              ))}
            </ol>
          </header>

          {/* Band 2: Bantuan Tugas & Proyek Resmi (daftar asimetris bernomor 01-05) */}
          <section
            aria-label="Bantuan Tugas dan Proyek Resmi Ebrystore"
            className="hp-band"
          >
            <div className="hp-frame grid gap-8 py-10 sm:py-14 lg:grid-cols-12 lg:gap-10">
              <div className="lg:col-span-5">
                <p className="inline-flex items-center gap-2 text-xs font-medium text-[var(--home-ink-muted)]">
                  <span
                    aria-hidden="true"
                    className="size-2 shrink-0 rounded-full bg-[var(--home-accent)]"
                  />
                  <span>Bantuan Tugas & Proyek Resmi · Deal dulu, bisa DP 50%</span>
                </p>
                <h2 className="hp-heading mt-3 text-[clamp(1.55rem,2.6vw,2.25rem)]">
                  Proposal, Makalah, Website, Android & Pembuatan Aplikasi
                </h2>
                <p className="mt-4 max-w-md text-sm leading-relaxed text-[var(--home-ink-muted)]">
                  Pilih kebutuhan proyek di samping untuk mengirim brief langsung ke tim resmi
                  Ebrystore. Kamu terima penawaran harga dan estimasi pengerjaan sebelum membayar.
                </p>
                <p className="mt-5 inline-flex items-center gap-2 text-xs font-medium text-[var(--home-ink-muted)]">
                  <ShieldCheck
                    className="size-4 shrink-0 text-[var(--home-accent-text)]"
                    aria-hidden="true"
                  />
                  <span>Konsultasi Rp0 · DP 50% ditahan di Escrow + Pelunasan 50%</span>
                </p>
              </div>

              <ol className="divide-y divide-[var(--home-border)] border-y border-[var(--home-border)] lg:col-span-7">
                {BANTUAN_TUGAS_CATEGORIES.map((cat, idx) => (
                  <li key={cat.slug}>
                    <button
                      type="button"
                      onClick={() => {
                        setBriefCategory(cat.slug);
                        setBriefOpen(true);
                      }}
                      className="group grid w-full min-h-16 grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-2 py-4 text-left transition-colors hover:bg-[var(--home-bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:px-3"
                    >
                      <span className="font-mono text-xs font-semibold tabular-nums text-[var(--home-accent-text)] sm:text-sm">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <span className="min-w-0">
                        <span className="block font-display text-[15px] font-semibold tracking-[-0.015em] text-[var(--home-ink)] group-hover:text-[var(--home-accent-text)]">
                          {cat.label}
                        </span>
                        <span className="mt-0.5 block text-xs leading-relaxed text-[var(--home-ink-muted)]">
                          {cat.summary}
                        </span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-0.5">
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--home-ink)] group-hover:text-[var(--home-accent-text)]">
                          <span>Ajukan brief</span>
                          <ArrowUpRight
                            className="size-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transition-none"
                            aria-hidden="true"
                          />
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-[var(--home-ink-muted)]">
                          Est. {cat.defaultDays} hari
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          </section>

          <ServiceBriefSheet
            open={briefOpen}
            onOpenChange={setBriefOpen}
            providerType="platform"
            defaultCategory={briefCategory}
            onCreated={() => {
              void navigate({ to: "/dashboard/jasa-penawaran" });
            }}
          />

          {/* Band 3: Bilah pencarian, kategori & sortir Dark Precision */}
          <div className="hp-band">
            <div className="hp-frame py-6">
              <CatalogFilters
                q={filters.q}
                category={filters.category}
                categories={categories.data.items}
                placeholder="Cari jasa seller..."
                action="/layanan"
                tone="precision"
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

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--home-border)] pt-5">
                <p className="text-xs leading-relaxed text-[var(--home-ink-muted)] sm:text-sm">
                  Diskusikan kebutuhan lewat tombol Chat sebelum memesan.
                </p>
                <div className="flex w-full min-w-0 max-w-full flex-wrap items-center gap-2.5 sm:w-auto">
                  <label
                    htmlFor="layanan-sort"
                    className="shrink-0 text-xs font-medium text-[var(--home-ink-muted)] sm:text-sm"
                  >
                    Urutkan
                  </label>
                  <select
                    id="layanan-sort"
                    name="sort"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as ServiceSort)}
                    className="hp-select min-w-0 max-w-full flex-1 text-base sm:flex-none sm:text-sm"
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
                  <PrecisionServiceError
                    message={categories.data.error}
                    onRetry={() => {
                      void categories.refetch();
                    }}
                  />
                </div>
              ) : null}
            </div>
          </div>

          {/* Band 4: Galeri jasa seller tanpa bingkai berat */}
          <div className="hp-band">
            <section
              aria-label="Hasil katalog layanan"
              className="hp-frame pb-16 pt-8 sm:pb-20 sm:pt-10"
            >
              {firstPage.error ? (
                <PrecisionServiceError
                  message={firstPage.error}
                  onRetry={() => {
                    void query.refetch();
                  }}
                />
              ) : items.length === 0 ? (
                <div className="rounded-2xl border border-[var(--home-border)] bg-[var(--home-bg-subtle)] px-6 py-14 text-center">
                  <p className="font-display text-lg font-semibold tracking-[-0.02em] text-[var(--home-ink)]">
                    {isFiltered ? "Tidak ada layanan yang cocok." : "Belum ada layanan tersedia."}
                  </p>
                  <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[var(--home-ink-muted)]">
                    {isFiltered
                      ? "Coba kata kunci lain atau hapus filter pencarian."
                      : "Layanan yang sudah dipublikasikan akan tampil di katalog ini."}
                  </p>
                  {isFiltered ? (
                    <div className="mt-6 flex justify-center">
                      <HomeButton
                        type="button"
                        variant="secondary"
                        size="md"
                        label="Reset semua filter"
                        onClick={() => {
                          setSortBy("latest");
                          void navigate({ search: { q: "", kategori: "" }, replace: true });
                        }}
                      />
                    </div>
                  ) : null}
                </div>
              ) : (
                <>
                  <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="font-display text-lg font-semibold tracking-[-0.025em] text-[var(--home-ink)] sm:text-xl">
                      {isFiltered ? "Hasil pencarian" : "Pilihan jasa seller"}
                    </h2>
                    <p
                      className="font-mono text-xs tabular-nums text-[var(--home-ink-muted)] sm:text-[13px]"
                      aria-live="polite"
                    >
                      {items.length} layanan ditampilkan
                    </p>
                  </div>

                  <ul role="list" className={PRECISION_SERVICE_GRID}>
                    {items.map((item, i) => (
                      <li key={item.id} className="min-w-0">
                        <ServiceTile item={item} priority={i < 3} />
                      </li>
                    ))}
                  </ul>

                  {query.isFetchingNextPage ? (
                    <div className="mt-8">
                      <PrecisionServiceSkeleton count={4} />
                    </div>
                  ) : null}

                  {nextPageFailed ? (
                    <div className="mt-8">
                      <PrecisionServiceError
                        message="Layanan berikutnya gagal dimuat. Layanan sebelumnya tetap tersedia."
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
                      Semua layanan sudah ditampilkan.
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
