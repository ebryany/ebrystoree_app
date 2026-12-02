import { useEffect } from "react";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowUpRight, BookOpen, Clock3, ImageIcon, UserRound } from "lucide-react";

import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { Badge } from "@/components/ui/badge";
import { ArticleContent } from "@/components/ebry/article-content";
import { ReadingProgressBar } from "@/components/ebry/reading-progress";
import { ShareBar } from "@/components/ebry/share-bar";
import { HeroSkeleton } from "@/components/catalog-states";
import { RouteError, routeFailureHead } from "@/components/route-fallback";
import { SecurityErrorView } from "@/components/security-error-page";
import { getArticleBySlug } from "@/lib/articles.functions";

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
    const article = (loaderData as any)?.article;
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
  pendingComponent: () => (
    <div className="flex min-h-screen flex-col bg-background">
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
        <HeroSkeleton />
      </main>
    </div>
  ),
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

function formatDate(value: string | null) {
  if (!value) return "";
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "long" }).format(new Date(value));
}

function ArtikelDetail() {
  const { slug } = Route.useParams();
  const { data } = useSuspenseQuery(articleQuery(slug));
  const article = data.article as any;
  const related = (data.related ?? []) as any[];

  // Analitik: artikel dibaca. Endpoint yang menaikkan view_count (hanya untuk
  // pengunjung non-bot), sehingga angka di dashboard berasal dari pembaca nyata.
  useEffect(() => {
    void import("@/lib/analytics-track").then(({ trackEvent }) =>
      trackEvent("article_view", `/artikel/${slug}`),
    );
  }, [slug]);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <ReadingProgressBar />
      <SiteHeader />
      <main className="flex-1">
        <article>
          <header className="border-b border-border/80 bg-background">
            <div className="mx-auto w-full max-w-4xl px-4 pb-10 pt-6 sm:px-6 sm:pb-12 sm:pt-10">
              <Link
                to="/artikel"
                className="inline-flex min-h-11 items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground transition-colors hover:text-primary"
              >
                <ArrowLeft className="size-4" aria-hidden="true" /> Jurnal Ebrystore
              </Link>
              {article.tags?.length ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  {article.tags.map((tag: string) => (
                    <Badge key={tag} variant="secondary" className="font-medium">
                      {tag}
                    </Badge>
                  ))}
                </div>
              ) : null}
              <h1 className="mt-4 max-w-4xl font-display text-3xl font-semibold leading-[1.12] tracking-[-0.035em] text-foreground sm:text-5xl">
                {article.title}
              </h1>
              {article.excerpt ? (
                <p className="mt-5 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                  {article.excerpt}
                </p>
              ) : null}
              <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border/70 pt-5 text-sm text-muted-foreground">
                <span className="inline-flex items-center gap-1.5 font-medium text-foreground/85">
                  <UserRound className="size-4 text-muted-foreground" aria-hidden="true" />
                  {article.author_name ?? "Tim Ebrystore"}
                </span>
                <span aria-hidden="true">·</span>
                <span>{formatDate(article.published_at)}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock3 className="size-4" aria-hidden="true" /> {article.reading_minutes} menit
                  baca
                </span>
              </div>
            </div>
          </header>

          <div className="mx-auto w-full max-w-5xl px-4 pt-8 sm:px-6 sm:pt-10">
            {article.cover_url ? (
              <img
                src={article.cover_url}
                alt={article.title}
                loading="eager"
                fetchPriority="high"
                decoding="async"
                className="aspect-[16/9] w-full rounded-2xl border border-border/80 object-cover"
              />
            ) : (
              <div className="grid aspect-[16/9] w-full place-items-center rounded-2xl border border-border/80 bg-surface text-muted-foreground">
                <ImageIcon className="size-10" aria-hidden="true" />
              </div>
            )}
          </div>

          <div className="mx-auto grid w-full max-w-5xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[10rem_minmax(0,1fr)] lg:py-14">
            <aside className="hidden lg:block">
              <div className="sticky top-24 border-t border-border/80 pt-4">
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  Durasi baca
                </p>
                <div className="mt-2.5 flex items-center gap-2 text-sm font-semibold text-foreground">
                  <BookOpen className="size-4 text-primary" aria-hidden="true" />
                  {article.reading_minutes} menit
                </div>
              </div>
            </aside>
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
          <section className="border-t border-border/80 bg-background py-12 sm:py-16">
            <div className="mx-auto w-full max-w-5xl px-4 sm:px-6">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">
                Lanjut membaca
              </p>
              <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-foreground">
                Artikel lainnya
              </h2>
              <div className="mt-6 grid divide-y divide-border/80 border-y border-border/80 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                {related.map((item) => (
                  <Link
                    key={item.id}
                    to="/artikel/$slug"
                    params={{ slug: item.slug }}
                    className="group flex flex-col justify-between py-6 transition-colors hover:bg-surface/40 sm:px-6 sm:first:pl-0 sm:last:pr-0"
                  >
                    <div>
                      <p className="font-display text-base font-semibold leading-snug tracking-tight text-foreground transition-colors group-hover:text-primary">
                        {item.title}
                      </p>
                      {item.excerpt ? (
                        <p className="mt-2 line-clamp-2 text-sm leading-6 text-muted-foreground">
                          {item.excerpt}
                        </p>
                      ) : null}
                    </div>
                    <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-primary">
                      Baca selengkapnya
                      <ArrowUpRight className="size-3.5" aria-hidden="true" />
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        ) : null}
      </main>
      <SiteFooter />
    </div>
  );
}
