import "@/styles/artikel-saas.css";

import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronRight,
  Clock,
  Link2,
  ListOrdered,
} from "@/components/icons/lucide-compat";

import { PageShell } from "@/components/page-shell";
import { ArticleContent, extractArticleHeadings } from "@/components/ebry/article-content";
import { ReadingProgressBar } from "@/components/ebry/reading-progress";
import { ShareBar } from "@/components/ebry/share-bar";
import { RouteError, routeFailureHead } from "@/components/route-fallback";
import { SecurityErrorView } from "@/components/security-error-page";
import { useSectionScrollspy } from "@/hooks/use-section-scrollspy";
import { getArticleBySlug } from "@/lib/articles.functions";
import { cn, isRenderableImageUrl } from "@/lib/utils";

type PublicArticleDetail = {
  id: string;
  slug: string;
  title: string;
  excerpt?: string | null;
  content?: string | null;
  cover_url?: string | null;
  tags?: string[] | null;
  reading_minutes?: number | null;
  author_name?: string | null;
  published_at?: string | null;
  view_count?: number | null;
};

type ArticleLoaderData = {
  article?: PublicArticleDetail | null;
  related?: PublicArticleDetail[];
};

const articleQuery = (slug: string) =>
  queryOptions({
    queryKey: ["article", slug],
    queryFn: () => getArticleBySlug({ data: { slug } }),
  });

export const Route = createFileRoute("/artikel/$slug")({
  loader: async ({ context, params }) => {
    const result = await context.queryClient.ensureQueryData(articleQuery(params.slug));
    if (result.error) throw new Error("Artikel tidak dapat dimuat.");
    if (!result.article) throw notFound();
    return result;
  },
  head: ({ loaderData, match, matches }) => {
    const failureHead = routeFailureHead(
      [...matches, match],
      "Artikel tidak ditemukan | Ebrystore",
    );
    if (failureHead) return failureHead;
    const article = (loaderData as ArticleLoaderData | undefined)?.article;
    const title = article ? `${article.title} | Ebrystore` : "Artikel | Ebrystore";
    const description =
      article?.excerpt ??
      "Panduan praktis dari Ebrystore seputar produk digital, jasa seller, dan ekosistem kreator.";
    return {
      meta: [
        { title },
        { name: "description", content: description.slice(0, 158) },
        { property: "og:title", content: title },
        { property: "og:description", content: description.slice(0, 158) },
        { property: "og:type", content: "article" },
        { name: "twitter:card", content: "summary_large_image" },
      ],
    };
  },
  pendingMs: 200,
  pendingComponent: ArtikelDetailSkeleton,
  errorComponent: () => (
    <RouteError
      message="Artikel belum dapat dimuat. Muat ulang halaman untuk mencoba lagi."
      href="/artikel"
      linkLabel="Lihat semua artikel"
    />
  ),
  notFoundComponent: () => (
    <SecurityErrorView
      status={404}
      title="Artikel tidak ditemukan."
      description="Artikel mungkin sudah diarsipkan atau tautannya keliru."
      backTo="/artikel"
      backLabel="Lihat semua artikel"
    />
  ),
  component: ArtikelDetail,
});

function formatDate(value: string | null | undefined) {
  if (!value) return "";
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "long" }).format(new Date(value));
}

function authorInitials(name: string | null | undefined) {
  const clean = (name ?? "Tim Ebrystore").trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "EB";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function ArtikelDetailSkeleton() {
  return (
    <PageShell tone="precision">
      <div className="min-h-[60dvh] bg-background" aria-busy="true" aria-live="polite">
        <div className="border-b border-border/80 bg-card/70">
          <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
            <div className="h-4 w-32 animate-pulse rounded bg-muted" />
            <div className="mt-5 h-10 w-5/6 animate-pulse rounded bg-muted" />
            <div className="mt-3 h-5 w-2/3 animate-pulse rounded bg-muted" />
          </div>
        </div>
        <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
          <div className="aspect-[16/9] w-full animate-pulse rounded-2xl bg-muted" />
          <div className="mt-8 space-y-3">
            <div className="h-4 w-full animate-pulse rounded bg-muted" />
            <div className="h-4 w-11/12 animate-pulse rounded bg-muted" />
            <div className="h-4 w-4/5 animate-pulse rounded bg-muted" />
          </div>
        </div>
        <span className="sr-only">Memuat isi artikel...</span>
      </div>
    </PageShell>
  );
}

function ArtikelDetail() {
  const { slug } = Route.useParams();
  const { data } = useSuspenseQuery(articleQuery(slug));
  const article = data.article as PublicArticleDetail;
  const related = (data.related ?? []) as PublicArticleDetail[];
  const [copiedUrl, setCopiedUrl] = useState(false);

  const headings = useMemo(
    () => extractArticleHeadings(String(article.content ?? "")),
    [article.content],
  );
  const headingIds = useMemo(() => headings.map((h) => h.id), [headings]);
  const activeHeadingId = useSectionScrollspy(headingIds);

  // Analitik: artikel dibaca. Endpoint menaikkan view_count hanya untuk pengunjung non-bot.
  useEffect(() => {
    void import("@/lib/analytics-track").then(({ trackEvent }) =>
      trackEvent("article_view", `/artikel/${slug}`),
    );
  }, [slug]);

  async function copyArticleUrl() {
    if (typeof window === "undefined" || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2200);
    } catch {
      // Clipboard bisa dibatasi pada konteks non-secure
    }
  }

  const hasCover = isRenderableImageUrl(article.cover_url);
  const showToc = headings.length >= 2;
  const authorLabel = article.author_name ?? "Tim Ebrystore";
  const viewCountLabel =
    article.view_count && article.view_count > 0
      ? `${new Intl.NumberFormat("id-ID").format(article.view_count)} dibaca`
      : "";

  return (
    <PageShell tone="precision">
      <ReadingProgressBar />
      <div className="min-h-[60dvh] bg-background text-foreground">
        <article>
          {/* Header Precision SaaS */}
          <header className="border-b border-border/80 bg-card/70">
            <div className="mx-auto w-full max-w-5xl px-4 pb-9 pt-5 sm:px-6 sm:pb-11 sm:pt-8 lg:px-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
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
                  <Link
                    to="/artikel"
                    className="inline-flex min-h-11 items-center rounded-md transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Artikel
                  </Link>
                </nav>

                <Link
                  to="/artikel"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground transition-colors hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ArrowLeft className="size-3.5" aria-hidden="true" />
                  <span>Semua artikel</span>
                </Link>
              </div>

              {article.tags?.length ? (
                <div className="mt-4 flex flex-wrap items-center gap-1.5">
                  {article.tags.map((tag: string) => (
                    <span
                      key={tag}
                      className="inline-flex min-h-7 items-center rounded-md border border-[#3B6300]/25 bg-[#F0F9D6] px-2.5 text-xs font-semibold text-[#2E4D00] dark:border-[#C6F432]/30 dark:bg-[#1D2412] dark:text-[#C6F432]"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              ) : null}

              <h1 className="mt-3.5 max-w-4xl font-display text-[clamp(1.85rem,1.2rem+2.5vw,3.1rem)] font-bold leading-[1.08] tracking-[-0.035em] text-foreground">
                {article.title}
              </h1>

              {article.excerpt ? (
                <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                  {article.excerpt}
                </p>
              ) : null}

              <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-border/75 pt-4">
                <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
                  <span className="inline-flex items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="grid size-8 place-items-center rounded-full border border-border bg-muted font-mono text-xs font-bold text-foreground"
                    >
                      {authorInitials(authorLabel)}
                    </span>
                    <span className="font-semibold text-foreground">{authorLabel}</span>
                  </span>
                  {article.published_at ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{formatDate(article.published_at)}</span>
                    </>
                  ) : null}
                  {article.reading_minutes ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="size-3.5" aria-hidden="true" />
                        <span>{article.reading_minutes} menit baca</span>
                      </span>
                    </>
                  ) : null}
                  {viewCountLabel ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-xs tabular-nums">{viewCountLabel}</span>
                    </>
                  ) : null}
                </div>

                <button
                  type="button"
                  onClick={() => void copyArticleUrl()}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground transition-colors hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {copiedUrl ? (
                    <Check
                      className="size-3.5 text-[#3B6300] dark:text-[#C6F432]"
                      aria-hidden="true"
                    />
                  ) : (
                    <Link2 className="size-3.5" aria-hidden="true" />
                  )}
                  <span>{copiedUrl ? "Tautan tersalin" : "Salin tautan"}</span>
                </button>
              </div>
            </div>
          </header>

          {hasCover && article.cover_url ? (
            <div className="mx-auto w-full max-w-5xl px-4 pt-8 sm:px-6 sm:pt-10 lg:px-8">
              <img
                src={article.cover_url}
                alt={article.title}
                loading="eager"
                fetchPriority="high"
                decoding="async"
                className="aspect-[16/9] w-full rounded-2xl border border-border bg-card object-cover"
              />
            </div>
          ) : null}

          <div
            className={cn(
              "mx-auto w-full max-w-5xl px-4 py-9 sm:px-6 lg:px-8 lg:py-12",
              showToc &&
                "grid gap-8 lg:grid-cols-[15.5rem_minmax(0,1fr)] lg:items-start lg:gap-11",
            )}
          >
            {showToc ? (
              <>
                {/* Daftar Isi ringkas untuk mobile/tablet (< lg) */}
                <details className="artikel-toc-disclosure rounded-2xl border border-border bg-card lg:hidden">
                  <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm font-bold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="inline-flex items-center gap-2">
                      <ListOrdered
                        className="size-4 text-[#3B6300] dark:text-[#C6F432]"
                        aria-hidden="true"
                      />
                      <span>Daftar isi ({headings.length} bagian)</span>
                    </span>
                    <ChevronRight
                      className="artikel-toc-chevron size-4 text-muted-foreground"
                      aria-hidden="true"
                    />
                  </summary>
                  <nav
                    aria-label="Daftar isi artikel mobile"
                    className="border-t border-border/75 px-3 py-2.5"
                  >
                    {headings.map((item) => {
                      const isActive = activeHeadingId === item.id;
                      return (
                        <a
                          key={item.id}
                          href={`#${item.id}`}
                          aria-current={isActive ? "true" : undefined}
                          className={cn(
                            "flex min-h-10 items-center rounded-lg px-2.5 text-xs leading-snug transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            item.level === 3 && "pl-5",
                            isActive
                              ? "bg-[#F0F9D6] font-semibold text-[#2E4D00] dark:bg-[#1D2412] dark:text-[#C6F432]"
                              : "text-muted-foreground",
                          )}
                        >
                          {item.text}
                        </a>
                      );
                    })}
                  </nav>
                </details>

                {/* Rail Daftar Isi Sticky untuk desktop (lg+) */}
                <aside className="hidden lg:block">
                  <div className="sticky top-24 space-y-4">
                    <nav
                      aria-label="Daftar isi artikel"
                      data-orientation="vertical"
                      className="ebry-scrollspy-nav rounded-2xl border border-border bg-card p-4"
                    >
                      <p className="mb-3 font-display text-xs font-bold text-foreground">
                        Daftar isi
                      </p>
                      <div className="space-y-0.5">
                        {headings.map((item) => {
                          const isActive = activeHeadingId === item.id;
                          return (
                            <a
                              key={item.id}
                              href={`#${item.id}`}
                              aria-current={isActive ? "true" : undefined}
                              className={cn(
                                "block rounded-r-lg border-l-2 border-transparent py-1.5 pr-2 text-xs leading-snug text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                item.level === 3 ? "pl-5" : "pl-3",
                                isActive && "target-current",
                              )}
                            >
                              {item.text}
                            </a>
                          );
                        })}
                      </div>
                    </nav>

                    <div className="rounded-2xl border border-border bg-card p-4">
                      <p className="font-display text-xs font-bold text-foreground">
                        Butuh bantuan langsung?
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        Cek langkah transaksi resmi atau hubungi tim CS Ebrystore.
                      </p>
                      <Link
                        to="/bantuan"
                        className="mt-3 inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[#C6F432] px-3 text-xs font-bold text-[#08090A] transition-colors hover:bg-[#B8E622] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B6300]"
                      >
                        <span>Buka Pusat Bantuan</span>
                        <ArrowUpRight className="size-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  </div>
                </aside>
              </>
            ) : null}

            <div className="min-w-0 max-w-3xl">
              <div className="rounded-2xl border border-border bg-card p-5 sm:p-8 lg:p-10">
                <ArticleContent content={article.content ?? ""} />
              </div>

              <div className="mt-6 rounded-2xl border border-border bg-card p-5 sm:p-6">
                <p className="font-display text-sm font-bold text-foreground">
                  Bagikan panduan ini
                </p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                  Kirim ke rekan atau tim yang sedang membutuhkan catatan ini.
                </p>
                <div className="mt-4">
                  <ShareBar title={article.title} text={article.excerpt ?? undefined} />
                </div>
              </div>
            </div>
          </div>
        </article>

        {related.length ? (
          <section
            aria-labelledby="bacaan-terkait-heading"
            className="border-t border-border/80 bg-card/45 py-12 sm:py-14"
          >
            <div className="mx-auto w-full max-w-5xl px-4 sm:px-6 lg:px-8">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2
                  id="bacaan-terkait-heading"
                  className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl"
                >
                  Artikel lainnya
                </h2>
                <Link
                  to="/artikel"
                  className="inline-flex min-h-10 items-center gap-1 text-xs font-bold text-[#3B6300] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-[#C6F432]"
                >
                  <span>Lihat semua tulisan</span>
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </Link>
              </div>

              <ol className="mt-6 divide-y divide-border/80 overflow-hidden rounded-2xl border border-border bg-card">
                {related.map((item, idx) => {
                  const hasThumb = isRenderableImageUrl(item.cover_url);
                  return (
                    <li key={item.id}>
                      <article
                        className={cn(
                          "artikel-card artikel-archive-card",
                          hasThumb && "has-media",
                        )}
                      >
                        {hasThumb && item.cover_url ? (
                          <img src={item.cover_url} alt="" loading="lazy" decoding="async" />
                        ) : null}

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                            <span className="font-mono font-bold tabular-nums text-[#3B6300] dark:text-[#C6F432]">
                              {String(idx + 1).padStart(2, "0")}
                            </span>
                            {item.published_at ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{formatDate(item.published_at)}</span>
                              </>
                            ) : null}
                            {item.reading_minutes ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">
                                  {item.reading_minutes} menit baca
                                </span>
                              </>
                            ) : null}
                          </div>
                          <h3 className="mt-1.5 font-display text-base font-bold leading-snug tracking-tight text-foreground">
                            <Link
                              to="/artikel/$slug"
                              params={{ slug: item.slug }}
                              className="artikel-card-link transition-colors hover:text-[#3B6300] dark:hover:text-[#C6F432]"
                            >
                              {item.title}
                            </Link>
                          </h3>
                          {item.excerpt ? (
                            <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                              {item.excerpt}
                            </p>
                          ) : null}
                        </div>
                      </article>
                    </li>
                  );
                })}
              </ol>
            </div>
          </section>
        ) : null}
      </div>
    </PageShell>
  );
}
