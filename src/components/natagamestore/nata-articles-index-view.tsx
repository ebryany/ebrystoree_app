import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Clock,
  Search,
  X,
} from "@/components/icons/lucide-compat";
import { listNataArticlesPublic } from "@/lib/natagamestore/storefront.functions";
import { resolveNataHref } from "@/lib/natagamestore/types";
import { NataBrandEmblem } from "./nata-game-artwork";
import { NataShell } from "./nata-shell";

function formatEditorialDate(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" }).format(new Date(ts));
}

function estimateReadMinutes(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 180));
}

export function NataArticlesIndexView() {
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState("Semua");

  const { data, isLoading } = useQuery({
    queryKey: ["nata-articles-public"],
    queryFn: () => listNataArticlesPublic(),
    staleTime: 30_000,
  });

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
    <NataShell brand={data?.brand} activeNav="explore">
      <div className="mx-auto max-w-5xl px-4 pb-16 pt-6 sm:px-6 sm:pt-10">
        {/* Header Editorial ala Ebrystore /artikel dalam Precision SaaS Obsidian */}
        <header className="border-b border-[var(--nata-border)] pb-8">
          <a
            href={resolveNataHref("/")}
            className="inline-flex min-h-10 items-center gap-2 text-xs font-semibold text-[var(--nata-muted)] hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Kembali ke Beranda</span>
          </a>

          <h1 className="nata-display mt-4 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
            Artikel & Panduan
          </h1>
          <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-[var(--nata-muted)] sm:text-base">
            Catatan praktis seputar top-up aman, strategi hemat diamond, jadwal cut-off server game, dan panduan PPOB 24 jam.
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
                placeholder="Cari artikel..."
                aria-label="Cari artikel"
                className="nata-input !rounded-full !py-2 !pl-9 !pr-8 !text-xs"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Hapus pencarian"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--nata-muted)] hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          </div>
        </header>

        {isLoading ? (
          <div className="mt-10 space-y-6">
            <div className="grid gap-8 lg:grid-cols-12">
              <div className="aspect-[16/10] animate-pulse rounded-2xl bg-[var(--nata-surface)] lg:col-span-7" />
              <div className="space-y-3 lg:col-span-5">
                <div className="h-4 w-32 animate-pulse rounded bg-[var(--nata-surface)]" />
                <div className="h-8 w-full animate-pulse rounded bg-[var(--nata-surface)]" />
                <div className="h-4 w-5/6 animate-pulse rounded bg-[var(--nata-surface)]" />
              </div>
            </div>
          </div>
        ) : !lead ? (
          <div className="mt-12 rounded-2xl border border-[var(--nata-border)] bg-[var(--nata-surface)] p-10 text-center">
            <p className="text-base font-bold text-white">Artikel belum ditemukan</p>
            <p className="mt-1.5 text-xs text-[var(--nata-muted)]">
              Ubah kata kunci pencarian atau pilih kategori "Semua".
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
            {/* Artikel Utama (2-Kolom Split Editorial ala Ebrystore) */}
            <article className="mt-10">
              <a
                href={resolveNataHref(`/artikel/${lead.slug}`)}
                className="group grid items-center gap-7 lg:grid-cols-12"
              >
                <div className="overflow-hidden rounded-2xl border border-[var(--nata-border)] bg-[var(--nata-surface)] lg:col-span-7">
                  {lead.cover_url ? (
                    <img
                      src={lead.cover_url}
                      alt={lead.title}
                      className="aspect-[16/10] w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                  ) : (
                    <div className="flex aspect-[16/10] w-full flex-col justify-between bg-[#0b0c0e] p-6 sm:p-8">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--nata-muted)]">
                          <span className="h-1.5 w-1.5 rounded-full bg-[var(--nata-accent)]" />
                          {lead.category}
                        </span>
                        <NataBrandEmblem size={28} />
                      </div>
                      <div>
                        <p className="nata-mono text-xs uppercase tracking-widest text-[var(--nata-subtle)]">
                          {lead.game_name}
                        </p>
                        <p className="nata-display mt-2 max-w-md text-xl font-bold leading-snug text-white sm:text-2xl">
                          {lead.title}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="lg:col-span-5">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--nata-muted)]">
                    <span className="text-[var(--nata-accent)]">{lead.category}</span>
                    <span>/</span>
                    <span>{lead.game_name}</span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {estimateReadMinutes(lead.content)} mnt baca
                    </span>
                  </div>

                  <h2 className="nata-display mt-3 text-2xl font-extrabold leading-tight text-white transition-colors group-hover:text-[var(--nata-gold-text)] sm:text-3xl">
                    {lead.title}
                  </h2>

                  {lead.excerpt ? (
                    <p className="mt-3 text-sm leading-relaxed text-[var(--nata-muted)]">
                      {lead.excerpt}
                    </p>
                  ) : null}

                  <div className="mt-5 flex items-center justify-between border-t border-[var(--nata-border)] pt-4 text-xs">
                    <span className="text-[var(--nata-subtle)]">
                      {formatEditorialDate(lead.published_at)}
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-bold text-white group-hover:text-[var(--nata-accent)]">
                      Baca artikel
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </div>
              </a>
            </article>

            {/* Daftar Indeks Artikel Bernomor dengan Garis Hairline (1:1 spirit Ebrystore /artikel) */}
            {rest.length > 0 ? (
              <section className="mt-12 border-t border-[var(--nata-border)]">
                <ul className="divide-y divide-[var(--nata-border)]">
                  {rest.map((art, index) => (
                    <li key={art.id}>
                      <a
                        href={resolveNataHref(`/artikel/${art.slug}`)}
                        className="group grid items-start gap-4 py-6 transition-colors hover:bg-white/[0.015] sm:grid-cols-[3.5rem_minmax(0,1fr)_auto] sm:px-3"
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
                          <h3 className="nata-display mt-1.5 text-lg font-bold leading-snug text-white group-hover:text-[var(--nata-gold-text)]">
                            {art.title}
                          </h3>
                          {art.excerpt ? (
                            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[var(--nata-muted)]">
                              {art.excerpt}
                            </p>
                          ) : null}
                        </div>
                        <ChevronRight className="mt-1 hidden h-5 w-5 text-[var(--nata-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-white sm:block" />
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </>
        )}
      </div>
    </NataShell>
  );
}
