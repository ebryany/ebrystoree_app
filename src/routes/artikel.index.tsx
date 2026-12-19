import { useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { infiniteQueryOptions, useSuspenseInfiniteQuery } from "@tanstack/react-query";
import { ChevronRight, Loader2, Search, X } from "@/components/icons/lucide-compat";

import { PageShell } from "@/components/page-shell";
import { ErrorState } from "@/components/catalog-states";
import { RouteError } from "@/components/route-fallback";
import { SecurityErrorView } from "@/components/security-error-page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { listArticles } from "@/lib/articles.functions";
import { cn, isRenderableImageUrl } from "@/lib/utils";

const PAGE_SIZE = 12;

const articlesQuery = infiniteQueryOptions({
  queryKey: ["articles", "public", PAGE_SIZE],
  queryFn: ({ pageParam }) => listArticles({ data: { page: pageParam, pageSize: PAGE_SIZE } }),
  initialPageParam: 0,
  getNextPageParam: (lastPage) => lastPage.nextPage,
});

export const Route = createFileRoute("/artikel/")({
  head: () => ({
    meta: [
      { title: "Artikel & Panduan | Ebrystore" },
      {
        name: "description",
        content:
          "Catatan praktis seputar produk digital, jasa seller, dan cara memakai layanan Ebrystore. Ditulis ringkas dan bisa langsung dipakai.",
      },
      { property: "og:title", content: "Artikel & Panduan | Ebrystore" },
      {
        property: "og:description",
        content: "Kumpulan catatan praktis produk digital dan layanan dari Ebrystore.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureInfiniteQueryData(articlesQuery),
  pendingMs: 200,
  pendingComponent: ArtikelIndexSkeleton,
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
  tags?: string[] | null;
  author_name?: string | null;
  published_at?: string | null;
  reading_minutes?: number | null;
};

type StarterGuide = {
  code: string;
  hash: string;
  title: string;
  summary: string;
};

const READY_GUIDES: StarterGuide[] = [
  {
    code: "01",
    hash: "beli-produk",
    title: "Cara membeli dan mengunduh produk digital",
    summary: "Langkah memilih variasi, bayar instan, hingga akses berkas di menu Produk saya.",
  },
  {
    code: "02",
    hash: "pembayaran",
    title: "Pembayaran QRIS instan, Saldo, dan transfer",
    summary: "Aturan verifikasi otomatis QRIS, isi saldo, serta batas waktu transfer manual.",
  },
  {
    code: "03",
    hash: "pesan-layanan",
    title: "Alur jasa seller, perlindungan escrow, dan revisi",
    summary: "Bagaimana dana ditahan sampai pekerjaan diterima serta jatah perbaikan hasil.",
  },
  {
    code: "04",
    hash: "seller-buka-toko",
    title: "Membuka toko dan mencairkan saldo seller",
    summary: "Persiapan profil toko, penayangan produk/jasa, hingga penarikan pendapatan.",
  },
];

function formatDate(value: string | null | undefined) {
  if (!value) return "";
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" }).format(new Date(value));
}

function ArtikelIndexSkeleton() {
  return (
    <PageShell>
      <div className="min-h-[60dvh] bg-background" aria-busy="true" aria-live="polite">
        <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-6 sm:px-6 sm:pt-9 lg:px-8">
          <div className="border-b-2 border-border pb-7">
            <div className="h-4 w-32 animate-pulse rounded bg-muted" />
            <div className="mt-4 h-10 w-64 animate-pulse rounded bg-muted sm:w-80" />
            <div className="mt-3 h-4 w-full max-w-lg animate-pulse rounded bg-muted" />
          </div>
          <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <div className="aspect-[16/10] w-full animate-pulse rounded-xl bg-muted" />
            <div className="space-y-3 py-2">
              <div className="h-4 w-44 animate-pulse rounded bg-muted" />
              <div className="h-8 w-full animate-pulse rounded bg-muted" />
              <div className="h-4 w-11/12 animate-pulse rounded bg-muted" />
              <div className="h-4 w-4/5 animate-pulse rounded bg-muted" />
            </div>
          </div>
          <div className="mt-10 divide-y divide-border border-t border-border">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="grid gap-4 py-6 sm:grid-cols-[3rem_minmax(0,1fr)]">
                <div className="h-4 w-8 animate-pulse rounded bg-muted" />
                <div className="space-y-2.5">
                  <div className="h-5 w-3/4 animate-pulse rounded bg-muted" />
                  <div className="h-4 w-full max-w-xl animate-pulse rounded bg-muted" />
                </div>
              </div>
            ))}
          </div>
        </div>
        <span className="sr-only">Memuat daftar artikel...</span>
      </div>
    </PageShell>
  );
}

function EditorialCover({
  article,
  priority = false,
  compact = false,
}: {
  article: ArticleItem;
  priority?: boolean;
  compact?: boolean;
}) {
  const hasImage = isRenderableImageUrl(article.cover_url);
  if (hasImage && article.cover_url) {
    return (
      <div className="aspect-[16/10] w-full overflow-hidden rounded-xl border border-border/80 bg-surface">
        <img
          src={article.cover_url}
          alt={article.title}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          decoding="async"
          className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.02] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
        />
      </div>
    );
  }

  const primaryTag = article.tags?.[0] ?? "Catatan Ebrystore";
  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex aspect-[16/10] w-full flex-col justify-between rounded-xl border border-border/80",
        compact
          ? "bg-surface p-4 text-foreground"
          : "bg-primary p-6 text-primary-foreground sm:p-8",
      )}
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <span
          className={cn("font-medium", compact ? "text-primary" : "text-primary-foreground/80")}
        >
          {primaryTag}
        </span>
        {article.reading_minutes ? (
          <span
            className={cn(
              "font-mono tabular-nums",
              compact ? "text-muted-foreground" : "text-primary-foreground/75",
            )}
          >
            {article.reading_minutes} mnt
          </span>
        ) : null}
      </div>
      <div className="space-y-3">
        <div className={cn("h-px w-10", compact ? "bg-primary/50" : "bg-primary-foreground/35")} />
        <p
          className={cn(
            "line-clamp-3 font-display font-semibold leading-snug tracking-[-0.02em]",
            compact ? "text-sm sm:text-base" : "text-xl sm:text-2xl",
          )}
        >
          {article.title}
        </p>
      </div>
    </div>
  );
}

function ArtikelIndex() {
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, refetch } =
    useSuspenseInfiniteQuery(articlesQuery);
  const [query, setQuery] = useState("");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const firstError = data.pages.find((p) => p.error)?.error ?? null;
  const items = useMemo(
    () => data.pages.flatMap((p) => (p.items ?? []) as ArticleItem[]),
    [data.pages],
  );
  const totalCount = data.pages[0]?.total ?? items.length;

  const availableTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const article of items) {
      for (const raw of article.tags ?? []) {
        const tag = raw.trim();
        if (!tag) continue;
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([tag]) => tag);
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((article) => {
      if (selectedTag && !(article.tags ?? []).includes(selectedTag)) return false;
      if (!q) return true;
      const haystack =
        `${article.title} ${article.excerpt ?? ""} ${(article.tags ?? []).join(" ")} ${article.author_name ?? ""}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [items, query, selectedTag]);

  const [featured, ...restArticles] = filtered;
  const secondaryPair = restArticles.slice(0, 2);
  const archiveRows = restArticles.slice(2);

  return (
    <PageShell>
      <div className="min-h-[60dvh] bg-background">
        <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-5 sm:px-6 sm:pt-8 lg:px-8">
          {/* Masthead editorial bergaris ganda arsitektural */}
          <header className="border-b-2 border-foreground/85 pb-7 sm:pb-8">
            <nav
              aria-label="Breadcrumb"
              className="flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground sm:text-sm"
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

            <div className="mt-3 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
              <div className="min-w-0">
                <h1 className="font-display text-[clamp(2rem,1.35rem+2.8vw,3.35rem)] font-semibold leading-[1.04] tracking-[-0.04em] text-foreground">
                  Artikel &amp; panduan
                </h1>
                <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                  Catatan praktis tentang produk digital, alur kerja seller, dan cara memakai fitur
                  Ebrystore tanpa berbelit.
                </p>
              </div>

              {items.length > 0 ? (
                <div className="flex w-full flex-col gap-2 sm:w-auto sm:min-w-[18rem] lg:items-end">
                  <p
                    className="font-mono text-xs tabular-nums text-muted-foreground"
                    aria-live="polite"
                  >
                    {query.trim() || selectedTag
                      ? `${filtered.length} dari ${totalCount} tulisan`
                      : `${totalCount} tulisan terbit`}
                  </p>
                  <div role="search" className="relative w-full sm:w-72">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      ref={searchRef}
                      type="search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Cari judul atau topik..."
                      aria-label="Cari artikel"
                      className="h-11 rounded-control border-border bg-background pl-9 pr-11 text-base shadow-none sm:text-sm"
                    />
                    {query ? (
                      <button
                        type="button"
                        onClick={() => {
                          setQuery("");
                          searchRef.current?.focus();
                        }}
                        aria-label="Hapus pencarian artikel"
                        className="absolute right-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-control text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <X className="size-4" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>

            {/* Filter tag nyata (hanya muncul bila artikel memiliki tag) */}
            {availableTags.length > 0 ? (
              <div
                role="group"
                aria-label="Filter topik artikel"
                className="mt-6 flex items-center gap-2 overflow-x-auto border-t border-border/75 pt-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                <button
                  type="button"
                  aria-pressed={selectedTag === null}
                  onClick={() => setSelectedTag(null)}
                  className={cn(
                    "inline-flex min-h-11 shrink-0 items-center rounded-control border px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    selectedTag === null
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-foreground/85 hover:border-foreground/40",
                  )}
                >
                  Semua topik
                </button>
                {availableTags.map((tag) => {
                  const active = selectedTag === tag;
                  return (
                    <button
                      key={tag}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedTag(active ? null : tag)}
                      className={cn(
                        "inline-flex min-h-11 shrink-0 items-center rounded-control border px-3.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background text-foreground/85 hover:border-foreground/40",
                      )}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </header>

          <div className="mt-8 sm:mt-10">
            {firstError ? (
              <div className="space-y-4">
                <ErrorState message={firstError} />
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 rounded-control"
                  onClick={() => void refetch()}
                >
                  Muat ulang artikel
                </Button>
              </div>
            ) : items.length === 0 ? (
              /* Empty state editorial jujur tanpa kotak dashed / ikon template */
              <div className="grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start lg:gap-12">
                <section
                  aria-labelledby="redaksi-heading"
                  className="rounded-xl border border-border bg-card p-6 sm:p-8"
                >
                  <p className="font-mono text-xs font-medium text-primary">Edisi perdana</p>
                  <h2
                    id="redaksi-heading"
                    className="mt-3 font-display text-2xl font-semibold leading-snug tracking-[-0.025em] text-foreground sm:text-[1.75rem]"
                  >
                    Redaksi sedang menyiapkan tulisan pertama.
                  </h2>
                  <p className="mt-3 text-sm leading-7 text-muted-foreground sm:text-[15px]">
                    Belum ada artikel yang diterbitkan saat ini. Begitu tulisan pertama tayang,
                    seluruh catatan produk digital, alur kerja seller, dan pembaruan fitur Ebrystore
                    akan muncul di halaman ini.
                  </p>
                  <div className="mt-6 flex flex-wrap items-center gap-2.5">
                    <Button asChild className="min-h-11 rounded-control px-4 font-semibold">
                      <Link to="/produk">Jelajahi produk digital</Link>
                    </Button>
                    <Button asChild variant="outline" className="min-h-11 rounded-control px-4">
                      <Link to="/dashboard">Lihat diskusi di Teras</Link>
                    </Button>
                  </div>
                </section>

                <section aria-labelledby="panduan-siap-baca-heading">
                  <div className="border-t-2 border-foreground/80 pt-4">
                    <h2
                      id="panduan-siap-baca-heading"
                      className="font-display text-base font-semibold tracking-tight text-foreground sm:text-lg"
                    >
                      Panduan yang sudah bisa dibaca sekarang
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                      Ringkasan operasional resmi dari Pusat Bantuan Ebrystore.
                    </p>
                  </div>

                  <ol className="mt-4 divide-y divide-border/80 border-y border-border/80">
                    {READY_GUIDES.map((guide) => (
                      <li key={guide.hash}>
                        <Link
                          to="/bantuan"
                          hash={guide.hash}
                          className="group grid min-h-11 grid-cols-[2.25rem_minmax(0,1fr)_auto] items-start gap-3 py-4 transition-colors hover:bg-surface/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-2"
                        >
                          <span className="mt-0.5 font-mono text-xs font-medium tabular-nums text-primary">
                            {guide.code}
                          </span>
                          <span className="min-w-0">
                            <span className="block text-sm font-semibold leading-snug text-foreground transition-colors group-hover:text-primary">
                              {guide.title}
                            </span>
                            <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                              {guide.summary}
                            </span>
                          </span>
                          <ChevronRight
                            className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                            aria-hidden="true"
                          />
                        </Link>
                      </li>
                    ))}
                  </ol>
                </section>
              </div>
            ) : !featured ? (
              <div className="rounded-xl border border-border bg-surface/65 px-5 py-10 sm:px-8">
                <p className="font-display text-base font-semibold text-foreground">
                  Tidak ada artikel yang cocok
                </p>
                <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-muted-foreground">
                  {query.trim()
                    ? `Belum ada tulisan untuk kata kunci "${query.trim()}"${selectedTag ? ` pada topik ${selectedTag}` : ""}.`
                    : `Belum ada tulisan pada topik ${selectedTag}.`}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-5 min-h-11 rounded-control"
                  onClick={() => {
                    setQuery("");
                    setSelectedTag(null);
                  }}
                >
                  Tampilkan semua artikel
                </Button>
              </div>
            ) : (
              <>
                {/* 1. Artikel utama (asimetris, proporsi editorial) */}
                <article className="border-b border-border/80 pb-10">
                  <Link
                    to="/artikel/$slug"
                    params={{ slug: featured.slug }}
                    className="group grid items-center gap-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-11"
                  >
                    <EditorialCover article={featured} priority />

                    <div className="flex min-w-0 flex-col">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
                        <span className="font-semibold text-primary">
                          {featured.tags?.[0] ?? "Terbaru"}
                        </span>
                        {featured.published_at ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{formatDate(featured.published_at)}</span>
                          </>
                        ) : null}
                        {featured.reading_minutes ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              {featured.reading_minutes} menit baca
                            </span>
                          </>
                        ) : null}
                      </div>

                      <h2 className="mt-3 font-display text-2xl font-semibold leading-[1.15] tracking-[-0.025em] text-foreground transition-colors group-hover:text-primary sm:text-3xl lg:text-[2.1rem]">
                        {featured.title}
                      </h2>

                      {featured.excerpt ? (
                        <p className="mt-3.5 line-clamp-4 text-sm leading-7 text-foreground/80 sm:text-base">
                          {featured.excerpt}
                        </p>
                      ) : null}

                      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border/75 pt-4 text-xs">
                        <span className="font-medium text-muted-foreground">
                          {featured.author_name ?? "Tim Ebrystore"}
                        </span>
                        <span className="font-semibold text-primary underline-offset-4 group-hover:underline">
                          Baca tulisan
                        </span>
                      </div>
                    </div>
                  </Link>
                </article>

                {/* 2. Pasangan artikel sorotan kedua (2 kolom editorial, bukan 3 kartu seragam) */}
                {secondaryPair.length > 0 ? (
                  <section
                    aria-label="Tulisan terbaru lainnya"
                    className="border-b border-border/80 py-10"
                  >
                    <div
                      className={cn(
                        "grid gap-8",
                        secondaryPair.length > 1 && "md:grid-cols-2 md:gap-10",
                      )}
                    >
                      {secondaryPair.map((article) => (
                        <article key={article.id} className="min-w-0">
                          <Link
                            to="/artikel/$slug"
                            params={{ slug: article.slug }}
                            className="group flex h-full flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <EditorialCover article={article} compact />
                            <div className="mt-4 flex flex-1 flex-col">
                              <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                                {article.tags?.[0] ? (
                                  <>
                                    <span className="font-semibold text-primary">
                                      {article.tags[0]}
                                    </span>
                                    <span aria-hidden="true">·</span>
                                  </>
                                ) : null}
                                <span>{formatDate(article.published_at)}</span>
                                {article.reading_minutes ? (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="tabular-nums">
                                      {article.reading_minutes} menit baca
                                    </span>
                                  </>
                                ) : null}
                              </p>
                              <h3 className="mt-2 font-display text-lg font-semibold leading-snug tracking-[-0.02em] text-foreground transition-colors group-hover:text-primary sm:text-xl">
                                {article.title}
                              </h3>
                              {article.excerpt ? (
                                <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-muted-foreground">
                                  {article.excerpt}
                                </p>
                              ) : null}
                            </div>
                          </Link>
                        </article>
                      ))}
                    </div>
                  </section>
                ) : null}

                {/* 3. Indeks arsip bernomor untuk daftar artikel berikutnya */}
                {archiveRows.length > 0 ? (
                  <section aria-labelledby="arsip-artikel-heading" className="pt-10">
                    <div className="mb-4 flex items-baseline justify-between gap-3">
                      <h2
                        id="arsip-artikel-heading"
                        className="font-display text-lg font-semibold tracking-tight text-foreground"
                      >
                        Arsip tulisan
                      </h2>
                      <p className="font-mono text-xs tabular-nums text-muted-foreground">
                        {archiveRows.length} tulisan
                      </p>
                    </div>

                    <ol className="divide-y divide-border/80 border-y border-border/80">
                      {archiveRows.map((article, idx) => {
                        const code = String(idx + 1).padStart(2, "0");
                        const hasThumb = isRenderableImageUrl(article.cover_url);
                        return (
                          <li key={article.id}>
                            <Link
                              to="/artikel/$slug"
                              params={{ slug: article.slug }}
                              className="group grid gap-4 py-6 transition-colors hover:bg-surface/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:grid-cols-[2.5rem_minmax(0,1fr)_auto] sm:items-start sm:gap-6 sm:px-2"
                            >
                              <span className="font-mono text-xs font-medium tabular-nums text-primary sm:mt-1">
                                {code}
                              </span>

                              <div className="min-w-0">
                                <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                                  {article.tags?.[0] ? (
                                    <>
                                      <span className="font-medium text-foreground/80">
                                        {article.tags[0]}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                    </>
                                  ) : null}
                                  <span>{formatDate(article.published_at)}</span>
                                  {article.reading_minutes ? (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="tabular-nums">
                                        {article.reading_minutes} menit baca
                                      </span>
                                    </>
                                  ) : null}
                                </p>
                                <h3 className="mt-1.5 font-display text-base font-semibold leading-snug tracking-tight text-foreground transition-colors group-hover:text-primary sm:text-lg">
                                  {article.title}
                                </h3>
                                {article.excerpt ? (
                                  <p className="mt-1.5 line-clamp-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                                    {article.excerpt}
                                  </p>
                                ) : null}
                              </div>

                              {hasThumb && article.cover_url ? (
                                <div className="aspect-[16/10] w-full overflow-hidden rounded-lg border border-border/80 bg-surface sm:w-40">
                                  <img
                                    src={article.cover_url}
                                    alt=""
                                    loading="lazy"
                                    decoding="async"
                                    className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none"
                                  />
                                </div>
                              ) : null}
                            </Link>
                          </li>
                        );
                      })}
                    </ol>
                  </section>
                ) : null}

                {/* Muat halaman berikutnya bila masih ada artikel */}
                {hasNextPage ? (
                  <div className="mt-10 flex justify-center">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={isFetchingNextPage}
                      onClick={() => void fetchNextPage()}
                      className="min-h-11 rounded-control px-6 font-semibold"
                    >
                      {isFetchingNextPage ? (
                        <>
                          <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                          Memuat artikel...
                        </>
                      ) : (
                        "Muat artikel lainnya"
                      )}
                    </Button>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>
      </div>
    </PageShell>
  );
}
