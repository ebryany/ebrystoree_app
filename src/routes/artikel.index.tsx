import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { ArrowRight, ArrowUpRight, Clock3, ImageIcon, Search, X } from "lucide-react";

import { PageShell } from "@/components/page-shell";
import {
  ScrollHairline,
  ScrollLineMask,
  ScrollRevealSection,
} from "@/components/home/scroll-choreography";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  EmptyState,
  ErrorState,
  HeroSkeleton,
  ProductGridSkeleton,
} from "@/components/catalog-states";
import { listArticles } from "@/lib/articles.functions";
import { RouteError } from "@/components/route-fallback";
import { SecurityErrorView } from "@/components/security-error-page";

const articlesQuery = queryOptions({
  queryKey: ["articles", "public"],
  queryFn: () => listArticles({ data: { page: 0, pageSize: 24 } }),
});

export const Route = createFileRoute("/artikel/")({
  head: () => ({
    meta: [
      { title: "Artikel & Panduan | Ebrystore" },
      {
        name: "description",
        content:
          "Panduan praktis seputar produk digital, jasa seller, dan cara memakai layanan Ebrystore. Ditulis ringkas dan bisa langsung dipakai.",
      },
      { property: "og:title", content: "Artikel & Panduan | Ebrystore" },
      {
        property: "og:description",
        content: "Kumpulan panduan praktis produk digital dan layanan dari Ebrystore.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(articlesQuery),
  pendingMs: 200,
  pendingComponent: () => (
    <PageShell>
      <div className="min-h-[60vh] bg-background">
        <div className="mx-auto w-full max-w-7xl space-y-8 px-4 py-8 sm:px-6 lg:px-8 2xl:max-w-[88rem]">
          <HeroSkeleton />
          <ProductGridSkeleton count={6} />
        </div>
      </div>
    </PageShell>
  ),
  errorComponent: () => (
    <RouteError message="Daftar artikel belum dapat dimuat. Muat ulang halaman untuk mencoba lagi." />
  ),
  notFoundComponent: () => (
    <SecurityErrorView
      status={404}
      title="Halaman tidak ditemukan."
      description="Tautan yang Anda buka mungkin keliru atau halaman sudah tidak tersedia."
      backTo="/artikel"
      backLabel="Lihat semua artikel"
    />
  ),
  component: ArtikelIndex,
});

type ArticleItem = {
  id: string;
  slug: string;
  title: string;
  excerpt?: string | null;
  cover_url?: string | null;
  published_at?: string | null;
  reading_minutes?: number | null;
};

function formatDate(value: string | null | undefined) {
  if (!value) return "";
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" }).format(new Date(value));
}

function ArtikelIndex() {
  const { data } = useSuspenseQuery(articlesQuery);
  const [query, setQuery] = useState("");
  const items = useMemo(() => (data.items ?? []) as ArticleItem[], [data.items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((article) =>
      `${article.title} ${article.excerpt ?? ""}`.toLowerCase().includes(q),
    );
  }, [items, query]);

  const [featured, ...moreArticles] = filtered;

  return (
    <PageShell>
      <div className="min-h-[60vh] bg-background">
        <div className="mx-auto w-full max-w-7xl px-4 pb-16 pt-6 sm:px-6 sm:pt-9 lg:px-8 2xl:max-w-[88rem]">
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
                Artikel
              </span>
            </nav>

            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="min-w-0">
                <ScrollLineMask>
                  <h1 className="font-display text-3xl font-semibold tracking-[-0.035em] text-foreground sm:text-4xl lg:text-[2.75rem] lg:leading-[1.06]">
                    Artikel &amp; panduan
                  </h1>
                </ScrollLineMask>
                <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                  Catatan dan panduan ringkas tentang produk digital, kreator, serta cara memakai
                  Ebrystore.
                </p>
              </div>

              {items.length > 0 ? (
                <div role="search" className="relative w-full min-w-0 sm:max-w-xs">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Cari artikel..."
                    aria-label="Cari artikel"
                    className="h-11 rounded-xl border-border/90 bg-card/60 pl-9 pr-11 text-sm shadow-none focus-visible:bg-background"
                  />
                  {query ? (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      aria-label="Hapus pencarian artikel"
                      className="absolute right-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>

            <ScrollHairline className="mt-7" />
          </ScrollRevealSection>

          <div className="mt-8">
            {data.error ? (
              <ErrorState message={data.error} />
            ) : items.length === 0 ? (
              <EmptyState
                title="Belum ada artikel terbit"
                description="Tim kami sedang menyiapkan panduan pertama. Sementara itu, Anda dapat menjelajahi produk digital, jasa seller, atau membaca panduan cepat di Pusat bantuan."
                action={
                  <Button asChild className="min-h-11 rounded-control px-5">
                    <Link to="/produk">
                      Jelajahi produk
                      <ArrowRight className="ml-1.5 size-4" aria-hidden="true" />
                    </Link>
                  </Button>
                }
                secondaryAction={
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <Button asChild variant="outline" className="min-h-11 rounded-control px-5">
                      <Link to="/layanan">Lihat jasa seller</Link>
                    </Button>
                    <Button asChild variant="ghost" className="min-h-11 rounded-control px-4">
                      <Link to="/bantuan">Buka pusat bantuan</Link>
                    </Button>
                  </div>
                }
              />
            ) : !featured ? (
              <EmptyState
                title="Artikel tidak ditemukan"
                description={`Belum ada artikel yang cocok dengan kata kunci "${query.trim()}".`}
                action={
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 rounded-control"
                    onClick={() => setQuery("")}
                  >
                    Tampilkan semua artikel
                  </Button>
                }
              />
            ) : (
              <>
                {/* Artikel unggulan unboxed editorial split */}
                <Link
                  key={featured.id}
                  to="/artikel/$slug"
                  params={{ slug: featured.slug }}
                  className="group grid items-center gap-6 border-b border-border/80 pb-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:grid-cols-[1.3fr_1fr] lg:gap-10"
                >
                  <div className="relative aspect-[16/10] overflow-hidden rounded-2xl border border-border/80 bg-surface">
                    {featured.cover_url ? (
                      <img
                        src={featured.cover_url}
                        alt={featured.title}
                        loading="eager"
                        fetchPriority="high"
                        decoding="async"
                        className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.02] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
                      />
                    ) : (
                      <div className="grid size-full place-items-center text-muted-foreground">
                        <ImageIcon className="size-10" aria-hidden="true" />
                      </div>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-col">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground">
                      <span className="font-semibold text-primary">Pilihan editor</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDate(featured.published_at)}</span>
                      {featured.reading_minutes ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock3 className="size-3.5" aria-hidden="true" />{" "}
                            {featured.reading_minutes} menit baca
                          </span>
                        </>
                      ) : null}
                    </div>
                    <h2 className="mt-3 font-display text-2xl font-semibold leading-tight tracking-[-0.025em] text-foreground transition-colors group-hover:text-primary sm:text-3xl">
                      {featured.title}
                    </h2>
                    {featured.excerpt ? (
                      <p className="mt-3 line-clamp-4 text-sm leading-relaxed text-muted-foreground sm:text-base">
                        {featured.excerpt}
                      </p>
                    ) : null}
                    <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                      Baca artikel
                      <ArrowUpRight
                        className="size-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transition-none"
                        aria-hidden="true"
                      />
                    </span>
                  </div>
                </Link>

                {moreArticles.length ? (
                  <section className="mt-10">
                    <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
                      <h2 className="font-display text-lg font-semibold tracking-tight text-foreground sm:text-xl">
                        Bacaan lainnya
                      </h2>
                      <p className="text-xs font-medium tabular-nums text-muted-foreground sm:text-sm">
                        {moreArticles.length} artikel
                      </p>
                    </div>
                    <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
                      {moreArticles.map((article) => (
                        <Link
                          key={article.id}
                          to="/artikel/$slug"
                          params={{ slug: article.slug }}
                          className="group flex min-w-0 flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <div className="aspect-video overflow-hidden rounded-xl border border-border/80 bg-surface">
                            {article.cover_url ? (
                              <img
                                src={article.cover_url}
                                alt={article.title}
                                loading="lazy"
                                decoding="async"
                                className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
                              />
                            ) : (
                              <div className="grid size-full place-items-center text-muted-foreground">
                                <ImageIcon className="size-8" aria-hidden="true" />
                              </div>
                            )}
                          </div>
                          <div className="mt-3.5 flex min-w-0 flex-1 flex-col">
                            <p className="text-xs text-muted-foreground">
                              {formatDate(article.published_at)}
                              {article.reading_minutes
                                ? ` · ${article.reading_minutes} menit baca`
                                : ""}
                            </p>
                            <h3 className="mt-1.5 line-clamp-2 font-display text-base font-semibold leading-snug tracking-tight text-foreground transition-colors group-hover:text-primary">
                              {article.title}
                            </h3>
                            {article.excerpt ? (
                              <p className="mt-1.5 line-clamp-2 text-sm leading-6 text-muted-foreground">
                                {article.excerpt}
                              </p>
                            ) : null}
                          </div>
                        </Link>
                      ))}
                    </div>
                  </section>
                ) : null}
              </>
            )}
          </div>
        </div>
      </div>
    </PageShell>
  );
}
