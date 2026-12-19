import { useEffect, useMemo } from "react";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft } from "@/components/icons/lucide-compat";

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

function ArtikelDetailSkeleton() {
  return (
    <PageShell>
      <div className="min-h-[60dvh] bg-background" aria-busy="true" aria-live="polite">
        <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
          <div className="h-4 w-32 animate-pulse rounded bg-muted" />
          <div className="mt-5 h-10 w-5/6 animate-pulse rounded bg-muted" />
          <div className="mt-3 h-5 w-2/3 animate-pulse rounded bg-muted" />
          <div className="mt-8 aspect-[16/9] w-full animate-pulse rounded-xl bg-muted" />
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

  const hasCover = isRenderableImageUrl(article.cover_url);
  const showToc = headings.length >= 2;

  return (
    <PageShell>
      <ReadingProgressBar />
      <div className="min-h-[60dvh] bg-background">
        <article>
          <header className="border-b border-border/80 bg-surface/55">
            <div className="mx-auto w-full max-w-5xl px-4 pb-10 pt-5 sm:px-6 sm:pb-12 sm:pt-8 lg:px-8">
              <Link
                to="/artikel"
                className="inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-medium text-muted-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
                <span>Semua artikel</span>
              </Link>

              {article.tags?.length ? (
                <div className="mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-semibold text-primary">
                  {article.tags.map((tag: string, i: number) => (
                    <span key={tag} className="inline-flex items-center gap-2.5">
                      {i > 0 ? (
                        <span aria-hidden="true" className="text-border">
                          /
                        </span>
                      ) : null}
                      <span>{tag}</span>
                    </span>
                  ))}
                </div>
              ) : null}

              <h1 className="mt-3 max-w-4xl font-display text-[clamp(1.85rem,1.2rem+2.5vw,3.15rem)] font-semibold leading-[1.08] tracking-[-0.035em] text-foreground">
                {article.title}
              </h1>

              {article.excerpt ? (
                <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                  {article.excerpt}
                </p>
              ) : null}

              <div className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-border/75 pt-4 text-sm text-muted-foreground">
                <span className="font-medium text-foreground">
                  {article.author_name ?? "Tim Ebrystore"}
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
                    <span className="tabular-nums">{article.reading_minutes} menit baca</span>
                  </>
                ) : null}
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
                className="aspect-[16/9] w-full rounded-xl border border-border/80 bg-surface object-cover"
              />
            </div>
          ) : null}

          <div
            className={cn(
              "mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14",
              showToc && "grid gap-10 lg:grid-cols-[14rem_minmax(0,1fr)] lg:items-start lg:gap-12",
            )}
          >
            {showToc ? (
              <aside className="hidden lg:block">
                <nav
                  aria-label="Daftar isi artikel"
                  data-orientation="vertical"
                  className="ebry-scrollspy-nav sticky top-24 space-y-1"
                >
                  <p className="mb-2.5 text-xs font-semibold text-foreground">Daftar isi</p>
                  {headings.map((item) => {
                    const isActive = activeHeadingId === item.id;
                    return (
                      <a
                        key={item.id}
                        href={`#${item.id}`}
                        aria-current={isActive ? "true" : undefined}
                        className={cn(
                          "block border-l-2 border-transparent py-1.5 text-xs leading-snug text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          item.level === 3 ? "pl-5" : "pl-3",
                          isActive && "target-current",
                        )}
                      >
                        {item.text}
                      </a>
                    );
                  })}
                </nav>
              </aside>
            ) : null}

            <div className="min-w-0 max-w-3xl">
              <ArticleContent content={article.content ?? ""} />

              <div className="mt-12 border-y border-border/80 py-6">
                <p className="font-display text-sm font-semibold text-foreground">
                  Bagikan panduan ini
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Kirim ke rekan atau tim yang mungkin membutuhkannya.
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
            className="border-t border-border/80 bg-surface/45 py-12 sm:py-16"
          >
            <div className="mx-auto w-full max-w-5xl px-4 sm:px-6 lg:px-8">
              <h2
                id="bacaan-terkait-heading"
                className="font-display text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
              >
                Artikel lainnya
              </h2>

              <ol className="mt-6 divide-y divide-border/80 border-y border-border/80">
                {related.map((item, idx) => (
                  <li key={item.id}>
                    <Link
                      to="/artikel/$slug"
                      params={{ slug: item.slug }}
                      className="group grid min-h-11 gap-3 py-5 transition-colors hover:bg-background/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:grid-cols-[2.5rem_minmax(0,1fr)_auto] sm:items-baseline sm:gap-6 sm:px-3"
                    >
                      <span className="font-mono text-xs font-medium tabular-nums text-primary">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <div className="min-w-0">
                        <p className="font-display text-base font-semibold leading-snug tracking-tight text-foreground transition-colors group-hover:text-primary">
                          {item.title}
                        </p>
                        {item.excerpt ? (
                          <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                            {item.excerpt}
                          </p>
                        ) : null}
                      </div>
                      <span className="text-xs font-semibold text-primary underline-offset-4 group-hover:underline">
                        Baca tulisan
                      </span>
                    </Link>
                  </li>
                ))}
              </ol>
            </div>
          </section>
        ) : null}
      </div>
    </PageShell>
  );
}
