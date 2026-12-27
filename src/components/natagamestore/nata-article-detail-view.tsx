import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Clock,
  Link2,
  RotateCcw,
  Zap,
} from "@/components/icons/lucide-compat";
import { getNataArticleBySlug } from "@/lib/natagamestore/storefront.functions";
import { resolveNataHref } from "@/lib/natagamestore/types";
import { NataBrandEmblem, NataGameAppIcon } from "./nata-game-artwork";
import { NataShell, useNataShell } from "./nata-shell";

function formatLongDate(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "long" }).format(new Date(ts));
}

function estimateReadMinutes(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 180));
}

function NataArticleDetailInner({
  data,
  isLoading,
  isError,
  onRetry,
}: {
  data: Awaited<ReturnType<typeof getNataArticleBySlug>> | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}) {
  const { lang } = useNataShell();
  const [progress, setProgress] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      const doc = document.documentElement;
      const scrollable = doc.scrollHeight - doc.clientHeight;
      if (scrollable <= 0) {
        setProgress(0);
        return;
      }
      setProgress(Math.min(1, Math.max(0, window.scrollY / scrollable)));
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const handleCopyUrl = async () => {
    if (typeof window === "undefined") return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Abaikan bila izin clipboard dibatasi
    }
  };

  return (
    <>
      {/* Bilah progres baca tipis di puncak layar */}
      <div className="nata-reading-bar" aria-hidden="true">
        <div
          className="nata-reading-bar-fill"
          style={{ transform: `scaleX(${progress})` }}
        />
      </div>

      {isLoading ? (
        <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
          <div className="h-4 w-32 animate-pulse rounded bg-[var(--nata-surface-2)]" />
          <div className="mt-5 h-10 w-4/5 animate-pulse rounded bg-[var(--nata-surface-2)]" />
          <div className="mt-3 h-5 w-2/3 animate-pulse rounded bg-[var(--nata-surface-2)]" />
          <div className="mt-8 aspect-[16/9] animate-pulse rounded-2xl bg-[var(--nata-surface-2)]" />
        </div>
      ) : isError ? (
        <div className="mx-auto max-w-xl px-4 py-20 text-center">
          <div className="nata-card p-8">
            <AlertCircle className="mx-auto h-9 w-9 text-[var(--nata-bad-ink)]" />
            <h1 className="mt-3 text-xl font-bold text-[var(--nata-text)]">
              Gagal Memuat Artikel
            </h1>
            <button type="button" onClick={onRetry} className="nata-btn-primary mt-5">
              <RotateCcw className="h-4 w-4" />
              Muat Ulang
            </button>
          </div>
        </div>
      ) : !data?.found ? (
        <div className="mx-auto max-w-xl px-4 py-20 text-center">
          <div className="nata-card p-8">
            <h1 className="text-xl font-bold text-[var(--nata-text)]">Artikel Tidak Ditemukan</h1>
            <p className="mt-2 text-sm text-[var(--nata-muted)]">
              Artikel mungkin sudah diarsipkan atau tautannya keliru.
            </p>
            <a href={resolveNataHref("/artikel")} className="nata-btn-white mt-6">
              Lihat Semua Artikel
            </a>
          </div>
        </div>
      ) : (
        <article>
          {/* Header Editorial Adaptif Light/Dark */}
          <header className="border-b border-[var(--nata-border)] bg-[var(--nata-rail)]">
            <div className="mx-auto max-w-5xl px-4 pb-10 pt-6 sm:px-6 sm:pb-12 sm:pt-9">
              <a
                href={resolveNataHref("/artikel")}
                className="inline-flex min-h-10 items-center gap-2 text-xs font-semibold text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>{lang === "en" ? "All articles" : "Semua artikel"}</span>
              </a>

              <div className="mt-5 flex flex-wrap items-center gap-2 text-xs font-semibold">
                <span className="text-[var(--nata-accent)]">{data.article.category}</span>
                <span className="text-[var(--nata-subtle)]">/</span>
                <span className="text-[var(--nata-muted)]">{data.article.game_name}</span>
              </div>

              <h1 className="nata-display mt-3 max-w-3xl text-2xl font-extrabold leading-[1.18] tracking-tight text-[var(--nata-text)] sm:text-4xl">
                {data.article.title}
              </h1>

              {data.article.excerpt ? (
                <p className="mt-4 max-w-2xl text-base leading-relaxed text-[var(--nata-muted)]">
                  {data.article.excerpt}
                </p>
              ) : null}

              <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--nata-border)] pt-5 text-xs text-[var(--nata-muted)]">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-2 font-semibold text-[var(--nata-text)]">
                    <NataBrandEmblem size={20} />
                    Editorial {data.brand.brand_name}
                  </span>
                  <span className="text-[var(--nata-subtle)]">·</span>
                  <span>{formatLongDate(data.article.published_at)}</span>
                  <span className="text-[var(--nata-subtle)]">·</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" />
                    {estimateReadMinutes(data.article.content)} menit baca
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="nata-btn-secondary !min-h-[38px] !px-3.5 !text-xs"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-[var(--nata-good-ink)]" />
                  ) : (
                    <Link2 className="h-3.5 w-3.5" />
                  )}
                  <span>{copied ? "Tautan Disalin" : "Salin Tautan"}</span>
                </button>
              </div>
            </div>
          </header>

          {/* Konten Utama 2 Kolom: Prosa 65ch + Sidebar Top-Up Cepat */}
          <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-12">
            <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-12">
              <div className="min-w-0 lg:col-span-8">
                {data.article.cover_url ? (
                  <figure className="mb-8 overflow-hidden rounded-2xl border border-[var(--nata-border)] bg-[var(--nata-surface)]">
                    <img
                      src={data.article.cover_url}
                      alt={data.article.title}
                      loading="eager"
                      decoding="async"
                      className="aspect-[16/9] w-full object-cover"
                    />
                  </figure>
                ) : null}

                {/* Prosa Artikel Kontras Penuh di Light & Dark Mode */}
                <div className="max-w-[65ch] space-y-5 text-[15px] leading-[1.82] text-[var(--nata-text)] sm:text-base">
                  {data.article.content
                    .split(/\n{2,}/)
                    .map((para) => para.trim())
                    .filter(Boolean)
                    .map((para, idx) => (
                      <p key={idx} className="whitespace-pre-line">
                        {para}
                      </p>
                    ))}
                </div>

                {/* Artikel Terkait */}
                {data.related.length > 0 ? (
                  <section className="mt-14 border-t border-[var(--nata-border)] pt-8">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="nata-display text-lg font-bold text-[var(--nata-text)]">
                        Bacaan Terkait
                      </h2>
                      <a
                        href={resolveNataHref("/artikel")}
                        className="text-xs font-semibold text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                      >
                        Semua artikel
                      </a>
                    </div>

                    <ul className="mt-4 divide-y divide-[var(--nata-border)]">
                      {data.related.map((rel, i) => (
                        <li key={rel.id}>
                          <a
                            href={resolveNataHref(`/artikel/${rel.slug}`)}
                            className="group flex items-center justify-between gap-4 py-4"
                          >
                            <div className="flex items-start gap-3.5 min-w-0">
                              <span className="nata-mono pt-0.5 text-xs font-bold text-[var(--nata-subtle)]">
                                {String(i + 1).padStart(2, "0")}
                              </span>
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-[var(--nata-text)] group-hover:text-[var(--nata-accent)]">
                                  {rel.title}
                                </p>
                                <p className="mt-0.5 text-xs text-[var(--nata-muted)]">
                                  {rel.category} · {rel.game_name}
                                </p>
                              </div>
                            </div>
                            <ChevronRight className="h-4 w-4 shrink-0 text-[var(--nata-subtle)] group-hover:text-[var(--nata-text)]" />
                          </a>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
              </div>

              {/* Sidebar Kanan Sticky: Akses Top-Up Instan */}
              <aside className="space-y-5 lg:sticky lg:top-24 lg:col-span-4">
                <div className="nata-card p-5">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--nata-text)]">
                    <Zap className="h-4 w-4 text-[var(--nata-accent)]" />
                    <span>Top-Up Instan 24 Jam</span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-[var(--nata-muted)]">
                    Bayar lewat QRIS 0% biaya admin tanpa perlu login. Struk SN langsung terbit otomatis.
                  </p>

                  {data.quickGames.length > 0 ? (
                    <ul className="mt-4 divide-y divide-[var(--nata-border)] border-t border-[var(--nata-border)]">
                      {data.quickGames.map((g) => (
                        <li key={g.slug}>
                          <a
                            href={resolveNataHref(`/topup/${g.slug}`)}
                            className="group flex items-center justify-between gap-3 py-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="h-9 w-9 shrink-0 overflow-hidden rounded-xl border border-[var(--nata-border)]">
                                <NataGameAppIcon
                                  slug={g.slug}
                                  name={g.name}
                                  category={g.category}
                                  coverUrl={g.cover_url}
                                  accentHex={g.accent_hex}
                                />
                              </div>
                              <span className="truncate text-xs font-bold text-[var(--nata-text)] group-hover:text-[var(--nata-accent)]">
                                {g.name}
                              </span>
                            </div>
                            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--nata-subtle)] group-hover:text-[var(--nata-text)]" />
                          </a>
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  <a href={resolveNataHref("/")} className="nata-btn-white mt-4 w-full">
                    Buka Semua Katalog
                  </a>
                </div>
              </aside>
            </div>
          </div>
        </article>
      )}
    </>
  );
}

export function NataArticleDetailView({ slug }: { slug: string }) {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-article-detail", slug],
    queryFn: () => getNataArticleBySlug({ data: { slug } }),
    staleTime: 30_000,
  });

  return (
    <NataShell brand={data?.brand} activeNav="explore">
      <NataArticleDetailInner
        data={data}
        isLoading={isLoading}
        isError={isError}
        onRetry={() => void refetch()}
      />
    </NataShell>
  );
}
