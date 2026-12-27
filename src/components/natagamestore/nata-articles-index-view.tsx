import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Clock,
  RotateCcw,
  Search,
  X,
} from "@/components/icons/lucide-compat";
import { listNataArticlesPublic } from "@/lib/natagamestore/storefront.functions";
import { resolveNataHref } from "@/lib/natagamestore/types";
import { NataShell, useNataShell } from "./nata-shell";

function formatEditorialDate(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" }).format(new Date(ts));
}

function estimateReadMinutes(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 180));
}

function NataArticlesIndexInner({
  data,
  isLoading,
  isError,
  onRetry,
}: {
  data: Awaited<ReturnType<typeof listNataArticlesPublic>> | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}) {
  const { lang } = useNataShell();
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState("Semua");

  const articles = data?.articles ?? [];

  const categories = useMemo(() => {
    const set = new Set<string>(["Semua"]);
    for (const a of articles) {
      if (a.category) set.add(a.category);
    }
    return Array.from(set);
  }, [articles]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return articles.filter((a) => {
      if (activeCategory !== "Semua" && a.category !== activeCategory) return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.excerpt.toLowerCase().includes(q) ||
        a.game_name.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
      );
    });
  }, [articles, query, activeCategory]);

  const lead = filtered[0] ?? null;
  const rest = filtered.slice(1);

  return (
    <div className="nata-explore mx-auto max-w-5xl px-4 pb-16 pt-6 sm:px-6 sm:pt-10">
      <header className="border-b border-[var(--nata-border)] pb-8">
        <a
          href={resolveNataHref("/")}
          className="inline-flex min-h-10 items-center gap-2 text-xs font-semibold text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{lang === "en" ? "Back to Home" : "Kembali ke Beranda"}</span>
        </a>

        <h1 className="nata-display mt-4 text-3xl font-extrabold tracking-tight text-[var(--nata-text)] sm:text-4xl">
          {lang === "en" ? "Articles & Guides" : "Artikel & Panduan"}
        </h1>
        <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-[var(--nata-muted)] sm:text-base">
          {lang === "en"
            ? "Practical guides on safe game top-ups, diamond tips, cut-off schedules, and 24/7 PPOB payments."
            : "Catatan praktis seputar top-up aman, strategi hemat diamond, jadwal cut-off server game, dan panduan PPOB 24 jam."}
        </p>

        {/* Pencarian + Filter Kategori */}
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="nata-tablist" role="tablist" aria-label="Kategori artikel">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={activeCategory === cat}
                onClick={() => setActiveCategory(cat)}
                className="nata-tab-btn"
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nata-muted)]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={lang === "en" ? "Search articles..." : "Cari artikel..."}
              aria-label="Cari artikel"
              className="nata-input !min-h-[40px] !rounded-full !py-2 !pl-9 !pr-9 !text-xs"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Hapus pencarian"
                className="absolute right-1 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {isLoading ? (
        <div className="mt-10 space-y-6">
          <div className="h-52 animate-pulse rounded-2xl bg-[var(--nata-surface-2)]" />
        </div>
      ) : isError ? (
        <div className="nata-card mt-10 p-8 text-center">
          <AlertCircle className="mx-auto h-8 w-8 text-[var(--nata-bad-ink)]" />
          <p className="mt-3 text-base font-bold text-[var(--nata-text)]">
            Gagal memuat daftar artikel
          </p>
          <button type="button" onClick={onRetry} className="nata-btn-primary mt-4">
            <RotateCcw className="h-4 w-4" />
            Muat Ulang
          </button>
        </div>
      ) : !lead ? (
        <div className="nata-card mt-12 p-10 text-center">
          <p className="text-base font-bold text-[var(--nata-text)]">Artikel belum ditemukan</p>
          <p className="mt-1.5 text-xs text-[var(--nata-muted)]">
            Ubah kata kunci pencarian atau pilih kategori &ldquo;Semua&rdquo;.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setActiveCategory("Semua");
            }}
            className="nata-btn-secondary mt-5"
          >
            Reset Filter
          </button>
        </div>
      ) : (
        <>
          {/* Artikel Utama: split dengan foto bila cover tersedia, atau editorial feature card rapi tanpa duplikasi judul */}
          <article className="mt-10">
            <a
              href={resolveNataHref(`/artikel/${lead.slug}`)}
              className={
                lead.cover_url
                  ? "group grid items-center gap-7 lg:grid-cols-12"
                  : "nata-card-interactive group block p-6 sm:p-8"
              }
            >
              {lead.cover_url ? (
                <div className="overflow-hidden rounded-2xl border border-[var(--nata-border)] bg-[var(--nata-surface-2)] lg:col-span-6">
                  <img
                    src={lead.cover_url}
                    alt={lead.title}
                    loading="eager"
                    decoding="async"
                    className="aspect-[16/10] w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                  />
                </div>
              ) : null}

              <div className={lead.cover_url ? "lg:col-span-6" : "max-w-3xl"}>
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--nata-muted)]">
                  <span className="rounded-md bg-[var(--nata-accent-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--nata-accent-soft-ink)]">
                    Pilihan Editor
                  </span>
                  <span className="text-[var(--nata-accent)]">{lead.category}</span>
                  <span>/</span>
                  <span>{lead.game_name}</span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {estimateReadMinutes(lead.content)} mnt baca
                  </span>
                </div>

                <h2 className="nata-display mt-3.5 text-2xl font-extrabold leading-tight text-[var(--nata-text)] transition-colors group-hover:text-[var(--nata-accent)] sm:text-3xl">
                  {lead.title}
                </h2>

                {lead.excerpt ? (
                  <p className="mt-3 text-sm leading-relaxed text-[var(--nata-muted)] sm:text-base">
                    {lead.excerpt}
                  </p>
                ) : null}

                <div className="mt-6 flex items-center justify-between border-t border-[var(--nata-border)] pt-4 text-xs">
                  <span className="text-[var(--nata-subtle)]">
                    {formatEditorialDate(lead.published_at)}
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-bold text-[var(--nata-text)] group-hover:text-[var(--nata-accent)]">
                    {lang === "en" ? "Read article" : "Baca artikel"}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </div>
            </a>
          </article>

          {/* Daftar Indeks Artikel Bernomor dengan Garis Hairline */}
          {rest.length > 0 ? (
            <section className="mt-10 border-t border-[var(--nata-border)]">
              <ul className="divide-y divide-[var(--nata-border)]">
                {rest.map((art, index) => (
                  <li key={art.id}>
                    <a
                      href={resolveNataHref(`/artikel/${art.slug}`)}
                      className="group grid items-start gap-4 rounded-xl py-6 transition-colors hover:bg-[var(--nata-surface-2)]/60 sm:grid-cols-[3.5rem_minmax(0,1fr)_auto] sm:px-3"
                    >
                      <span className="nata-mono pt-1 text-xs font-bold text-[var(--nata-subtle)]">
                        {String(index + 2).padStart(2, "0")}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--nata-muted)]">
                          <span className="font-semibold text-[var(--nata-accent)]">
                            {art.category}
                          </span>
                          <span>/</span>
                          <span>{art.game_name}</span>
                          <span>·</span>
                          <span>{formatEditorialDate(art.published_at)}</span>
                          <span>·</span>
                          <span>{estimateReadMinutes(art.content)} mnt</span>
                        </div>
                        <h3 className="nata-display mt-1.5 text-lg font-bold leading-snug text-[var(--nata-text)] group-hover:text-[var(--nata-accent)]">
                          {art.title}
                        </h3>
                        {art.excerpt ? (
                          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[var(--nata-muted)]">
                            {art.excerpt}
                          </p>
                        ) : null}
                      </div>
                      <ChevronRight className="mt-1 hidden h-5 w-5 text-[var(--nata-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--nata-text)] sm:block" />
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

export function NataArticlesIndexView() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-articles-public"],
    queryFn: () => listNataArticlesPublic(),
    staleTime: 30_000,
  });

  return (
    <NataShell brand={data?.brand} activeNav="explore">
      <NataArticlesIndexInner
        data={data}
        isLoading={isLoading}
        isError={isError}
        onRetry={() => void refetch()}
      />
    </NataShell>
  );
}
