import "@/styles/artikel-saas.css";

import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { infiniteQueryOptions, useSuspenseInfiniteQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  Clock,
  Loader2,
  Search,
  X,
} from "@/components/icons/lucide-compat";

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
          "Catatan praktis seputar produk digital, jasa seller ber-escrow, pembayaran QRIS, dan panduan memakai Ebrystore.",
      },
      { property: "og:title", content: "Artikel & Panduan | Ebrystore" },
      {
        property: "og:description",
        content: "Kumpulan catatan praktis produk digital, jasa escrow, dan panduan dari Ebrystore.",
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
  view_count?: number | null;
};

type SortMode = "latest" | "popular" | "quick";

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
    summary: "Persiapan profil toko, penayangan produk dan jasa, hingga penarikan pendapatan.",
  },
];

const SORT_OPTIONS: ReadonlyArray<{ id: SortMode; label: string }> = [
  { id: "latest", label: "Terbaru" },
  { id: "popular", label: "Paling dibaca" },
  { id: "quick", label: "Bacaan singkat" },
];

function formatDate(value: string | null | undefined) {
  if (!value) return "";
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" }).format(new Date(value));
}

function formatViews(value: number | null | undefined) {
  if (!value || value <= 0) return "";
  return `${new Intl.NumberFormat("id-ID").format(value)} dibaca`;
}

function ArtikelIndexSkeleton() {
  return (
    <PageShell tone="precision">
      <div className="min-h-[60dvh] bg-background" aria-busy="true" aria-live="polite">
        <div className="border-b border-border/80 bg-card/70">
          <div className="mx-auto w-full max-w-6xl px-4 pb-10 pt-5 sm:px-6 sm:pb-12 sm:pt-8 lg:px-8">
            <div className="h-4 w-32 animate-pulse rounded bg-muted" />
            <div className="mt-4 grid gap-7 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)]">
              <div className="space-y-3">
                <div className="h-10 w-64 animate-pulse rounded bg-muted sm:w-80" />
                <div className="h-4 w-full max-w-lg animate-pulse rounded bg-muted" />
                <div className="mt-5 h-12 w-full max-w-xl animate-pulse rounded-xl bg-muted" />
              </div>
              <div className="h-44 w-full animate-pulse rounded-2xl bg-muted" />
            </div>
          </div>
        </div>
        <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
          <div className="grid gap-6 rounded-2xl border border-border bg-card p-6 lg:grid-cols-[minmax(0,1.18fr)_minmax(0,1fr)]">
            <div className="aspect-[16/10] w-full animate-pulse rounded-xl bg-muted" />
            <div className="space-y-3 py-2">
              <div className="h-4 w-44 animate-pulse rounded bg-muted" />
              <div className="h-8 w-full animate-pulse rounded bg-muted" />
              <div className="h-4 w-11/12 animate-pulse rounded bg-muted" />
              <div className="h-4 w-4/5 animate-pulse rounded bg-muted" />
            </div>
          </div>
        </div>
        <span className="sr-only">Memuat daftar artikel...</span>
      </div>
    </PageShell>
  );
}

function ArtikelIndex() {
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, refetch } =
    useSuspenseInfiniteQuery(articlesQuery);
  const [query, setQuery] = useState("");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<SortMode>("latest");
  const searchRef = useRef<HTMLInputElement | null>(null);

  // Pintasan keyboard `/` untuk fokus cepat ke pencarian artikel
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!searchRef.current) return;
      event.preventDefault();
      searchRef.current.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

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
      .map(([tag, count]) => ({ tag, count }));
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matched = items.filter((article) => {
      if (selectedTag && !(article.tags ?? []).includes(selectedTag)) return false;
      if (!q) return true;
      const haystack =
        `${article.title} ${article.excerpt ?? ""} ${(article.tags ?? []).join(" ")} ${article.author_name ?? ""}`.toLowerCase();
      return haystack.includes(q);
    });

    if (sortMode === "popular") {
      return [...matched].sort(
        (a, b) =>
          (b.view_count ?? 0) - (a.view_count ?? 0) ||
          Date.parse(b.published_at ?? "") - Date.parse(a.published_at ?? ""),
      );
    }
    if (sortMode === "quick") {
      return [...matched].sort(
        (a, b) =>
          (a.reading_minutes ?? 99) - (b.reading_minutes ?? 99) ||
          Date.parse(b.published_at ?? "") - Date.parse(a.published_at ?? ""),
      );
    }
    return matched;
  }, [items, query, selectedTag, sortMode]);

  const [featured, ...restArticles] = filtered;
  const secondaryPair = restArticles.slice(0, 2);
  const archiveRows = restArticles.slice(2);
  const hasActiveFilters = Boolean(query.trim() || selectedTag);

  return (
    <PageShell tone="precision">
      <div className="min-h-[60dvh] bg-background text-foreground">
        {/* Band 1: Command Hero Precision SaaS (selaras dengan Beranda & Pusat Bantuan) */}
        <header className="border-b border-border/80 bg-card/70">
          <div className="mx-auto w-full max-w-6xl px-4 pb-10 pt-5 sm:px-6 sm:pb-12 sm:pt-8 lg:px-8">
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
              <span aria-current="page" className="font-semibold text-foreground">
                Artikel
              </span>
            </nav>

            <div className="mt-4 grid gap-7 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)] lg:items-start lg:gap-10">
              <div className="min-w-0">
                <h1 className="font-display text-[clamp(1.95rem,1.25rem+2.5vw,3.15rem)] font-bold leading-[1.06] tracking-[-0.035em] text-foreground">
                  Artikel &amp; panduan Ebrystore
                </h1>
                <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-[15.5px]">
                  Catatan praktis tentang produk digital, alur kerja jasa seller ber-escrow,
                  pembaruan fitur, dan panduan operasional yang bisa langsung Anda praktikkan.
                </p>

                {items.length > 0 ? (
                  <div role="search" className="relative mt-6 max-w-xl">
                    <Search
                      className="pointer-events-none absolute left-4 top-1/2 size-4.5 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      ref={searchRef}
                      type="search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape" && query) {
                          setQuery("");
                        }
                      }}
                      placeholder="Cari judul artikel, topik, atau penulis..."
                      aria-label="Cari artikel"
                      className="h-12 rounded-xl border-border bg-background pl-11 pr-14 text-base shadow-[0_2px_10px_rgba(10,10,11,0.04)] focus-visible:border-[#3B6300] dark:focus-visible:border-[#C6F432] sm:text-sm"
                    />
                    {query ? (
                      <button
                        type="button"
                        onClick={() => {
                          setQuery("");
                          searchRef.current?.focus();
                        }}
                        aria-label="Hapus pencarian artikel"
                        className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <X className="size-4" aria-hidden="true" />
                      </button>
                    ) : (
                      <kbd
                        aria-hidden="true"
                        className="pointer-events-none absolute right-3.5 top-1/2 hidden -translate-y-1/2 rounded-md border border-border bg-muted px-2 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground sm:inline-block"
                      >
                        /
                      </kbd>
                    )}
                  </div>
                ) : null}

                {/* Filter topik nyata (hanya muncul bila artikel memiliki tag) */}
                {availableTags.length > 0 ? (
                  <div
                    role="group"
                    aria-label="Filter topik artikel"
                    className="mt-4 flex flex-wrap items-center gap-1.5"
                  >
                    <button
                      type="button"
                      aria-pressed={selectedTag === null}
                      onClick={() => setSelectedTag(null)}
                      className={cn(
                        "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                        selectedTag === null
                          ? "border-[#3B6300] bg-[#F0F9D6] font-semibold text-[#2E4D00] dark:border-[#C6F432] dark:bg-[#1D2412] dark:text-[#C6F432]"
                          : "border-border bg-background text-foreground/85 hover:border-foreground/30 hover:text-foreground",
                      )}
                    >
                      <span>Semua topik</span>
                      <span className="font-mono text-[11px] tabular-nums opacity-80">
                        {totalCount}
                      </span>
                    </button>
                    {availableTags.map(({ tag, count }) => {
                      const active = selectedTag === tag;
                      return (
                        <button
                          key={tag}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setSelectedTag(active ? null : tag)}
                          className={cn(
                            "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                            active
                              ? "border-[#3B6300] bg-[#F0F9D6] font-semibold text-[#2E4D00] dark:border-[#C6F432] dark:bg-[#1D2412] dark:text-[#C6F432]"
                              : "border-border bg-background text-foreground/85 hover:border-foreground/30 hover:text-foreground",
                          )}
                        >
                          <span>{tag}</span>
                          <span className="font-mono text-[11px] tabular-nums opacity-75">
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>

              {/* Panel Samping Pustaka Precision SaaS (seimbang dengan Meja CS di /bantuan) */}
              <aside
                aria-label="Navigasi pustaka dan panduan cepat"
                className="rounded-2xl border border-border bg-card p-5 shadow-[0_6px_24px_rgba(10,10,11,0.04)] dark:shadow-none"
              >
                <div className="flex items-start gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#C6F432] text-[#08090A]">
                    <BookOpen className="size-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="font-display text-sm font-bold text-foreground">
                      Pustaka Ebrystore
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground" aria-live="polite">
                      {totalCount > 0
                        ? `${totalCount} tulisan terbit${availableTags.length > 0 ? ` dalam ${availableTags.length} topik` : ""}`
                        : "Edisi perdana sedang disiapkan redaksi"}
                    </p>
                  </div>
                </div>

                <Link
                  to="/bantuan"
                  className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#C6F432] px-4 text-sm font-bold text-[#08090A] transition-colors hover:bg-[#B8E622] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B6300] focus-visible:ring-offset-2"
                >
                  <span>Buka Pusat Bantuan</span>
                  <ArrowUpRight className="size-4" aria-hidden="true" />
                </Link>

                <ul className="mt-4 divide-y divide-border/75 border-t border-border/75">
                  <li>
                    <Link
                      to="/produk"
                      className="group flex min-h-11 items-center justify-between gap-3 py-2 text-xs font-semibold text-foreground transition-colors hover:text-[#3B6300] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:text-[#C6F432]"
                    >
                      <span>Jelajahi produk digital</span>
                      <ChevronRight
                        className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/layanan"
                      className="group flex min-h-11 items-center justify-between gap-3 py-2 text-xs font-semibold text-foreground transition-colors hover:text-[#3B6300] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:text-[#C6F432]"
                    >
                      <span>Lihat jasa seller ber-escrow</span>
                      <ChevronRight
                        className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/dashboard"
                      className="group flex min-h-11 items-center justify-between gap-3 py-2 text-xs font-semibold text-foreground transition-colors hover:text-[#3B6300] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:text-[#C6F432]"
                    >
                      <span>Diskusi &amp; pembaruan di Teras</span>
                      <ChevronRight
                        className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                </ul>
              </aside>
            </div>
          </div>
        </header>

        {/* Band 2: Konten Utama Artikel */}
        <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-8 sm:px-6 sm:pt-10 lg:px-8">
          {firstError ? (
            <div className="space-y-4">
              <ErrorState message={firstError} />
              <Button
                type="button"
                variant="outline"
                className="min-h-11 rounded-xl"
                onClick={() => void refetch()}
              >
                Muat ulang artikel
              </Button>
            </div>
          ) : items.length === 0 ? (
            /* Empty state editorial jujur Precision SaaS (tanpa kotak dashed / angka fiktif) */
            <div className="grid gap-8 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] lg:items-start lg:gap-10">
              <section
                aria-labelledby="redaksi-heading"
                className="rounded-2xl border border-border bg-card p-6 sm:p-8"
              >
                <p className="font-mono text-xs font-semibold text-[#3B6300] dark:text-[#C6F432]">
                  Edisi perdana
                </p>
                <h2
                  id="redaksi-heading"
                  className="mt-3 font-display text-2xl font-bold leading-snug tracking-[-0.025em] text-foreground sm:text-[1.75rem]"
                >
                  Redaksi sedang menyiapkan tulisan pertama.
                </h2>
                <p className="mt-3 text-sm leading-7 text-muted-foreground sm:text-[15px]">
                  Belum ada artikel yang diterbitkan saat ini. Begitu tulisan pertama tayang,
                  seluruh catatan produk digital, panduan jasa seller, dan pembaruan fitur Ebrystore
                  akan muncul otomatis di halaman ini.
                </p>
                <div className="mt-6 flex flex-wrap items-center gap-2.5">
                  <Link
                    to="/produk"
                    className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#C6F432] px-4 text-sm font-bold text-[#08090A] transition-colors hover:bg-[#B8E622] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B6300] focus-visible:ring-offset-2"
                  >
                    Jelajahi produk digital
                  </Link>
                  <Link
                    to="/dashboard"
                    className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-background px-4 text-sm font-semibold text-foreground transition-colors hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Lihat diskusi di Teras
                  </Link>
                </div>
              </section>

              <section aria-labelledby="panduan-siap-baca-heading">
                <div className="mb-4">
                  <h2
                    id="panduan-siap-baca-heading"
                    className="font-display text-base font-bold tracking-tight text-foreground sm:text-lg"
                  >
                    Panduan yang sudah bisa dibaca sekarang
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                    Ringkasan operasional resmi langsung dari Pusat Bantuan Ebrystore.
                  </p>
                </div>

                <ol className="divide-y divide-border/80 overflow-hidden rounded-2xl border border-border bg-card">
                  {READY_GUIDES.map((guide) => (
                    <li key={guide.hash}>
                      <Link
                        to="/bantuan"
                        hash={guide.hash}
                        className="group grid min-h-11 grid-cols-[2.25rem_minmax(0,1fr)_auto] items-start gap-3 px-4 py-4 transition-colors hover:bg-surface/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-5"
                      >
                        <span className="mt-0.5 font-mono text-xs font-bold tabular-nums text-[#3B6300] dark:text-[#C6F432]">
                          {guide.code}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold leading-snug text-foreground transition-colors group-hover:text-[#3B6300] dark:group-hover:text-[#C6F432]">
                            {guide.title}
                          </span>
                          <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                            {guide.summary}
                          </span>
                        </span>
                        <ChevronRight
                          className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-[#3B6300] dark:group-hover:text-[#C6F432]"
                          aria-hidden="true"
                        />
                      </Link>
                    </li>
                  ))}
                </ol>
              </section>
            </div>
          ) : !featured ? (
            <div className="rounded-2xl border border-border bg-card px-5 py-10 sm:px-8">
              <p className="font-display text-base font-bold text-foreground">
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
                className="mt-5 min-h-11 rounded-xl"
                onClick={() => {
                  setQuery("");
                  setSelectedTag(null);
                  setSortMode("latest");
                }}
              >
                Tampilkan semua artikel
              </Button>
            </div>
          ) : (
            <>
              {/* Bar ringkasan hasil + pengurutan (tampil saat ada > 1 artikel atau filter aktif) */}
              {items.length > 1 || hasActiveFilters ? (
                <div className="mb-7 flex flex-wrap items-center justify-between gap-3 border-b border-border/80 pb-4">
                  <p
                    className="font-mono text-xs font-medium tabular-nums text-muted-foreground"
                    aria-live="polite"
                  >
                    {hasActiveFilters
                      ? `Menampilkan ${filtered.length} dari ${totalCount} tulisan`
                      : `${totalCount} tulisan terbit`}
                  </p>

                  <div
                    role="group"
                    aria-label="Urutkan artikel"
                    className="flex flex-wrap items-center gap-1.5"
                  >
                    {SORT_OPTIONS.map((opt) => {
                      const active = sortMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setSortMode(opt.id)}
                          className={cn(
                            "inline-flex min-h-10 items-center rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            active
                              ? "border-[#3B6300] bg-[#F0F9D6] font-semibold text-[#2E4D00] dark:border-[#C6F432] dark:bg-[#1D2412] dark:text-[#C6F432]"
                              : "border-border bg-card text-foreground/80 hover:border-foreground/30 hover:text-foreground",
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {/* 1. Sorotan Utama (container-query + :has(> img) content-based layout) */}
              {(() => {
                const featuredHasMedia = isRenderableImageUrl(featured.cover_url);
                const featuredViews = formatViews(featured.view_count);
                return (
                  <article
                    className={cn(
                      "artikel-card artikel-featured-card",
                      featuredHasMedia && "has-media",
                    )}
                  >
                    {featuredHasMedia && featured.cover_url ? (
                      <img
                        src={featured.cover_url}
                        alt={featured.title}
                        loading="eager"
                        fetchPriority="high"
                        decoding="async"
                      />
                    ) : null}

                    <div className="flex min-w-0 flex-col">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {featured.tags?.[0] ? (
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedTag(
                                selectedTag === featured.tags?.[0] ? null : featured.tags![0],
                              )
                            }
                            className="inline-flex min-h-8 items-center rounded-md border border-[#3B6300]/25 bg-[#F0F9D6] px-2.5 font-semibold text-[#2E4D00] transition-colors hover:border-[#3B6300] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-[#C6F432]/30 dark:bg-[#1D2412] dark:text-[#C6F432]"
                          >
                            {featured.tags[0]}
                          </button>
                        ) : (
                          <span className="inline-flex min-h-8 items-center rounded-md border border-border bg-muted px-2.5 font-semibold text-foreground">
                            Pilihan utama
                          </span>
                        )}
                        {featured.published_at ? (
                          <span className="text-muted-foreground">
                            {formatDate(featured.published_at)}
                          </span>
                        ) : null}
                        {featured.reading_minutes ? (
                          <span className="inline-flex items-center gap-1 tabular-nums text-muted-foreground">
                            <Clock className="size-3.5" aria-hidden="true" />
                            <span>{featured.reading_minutes} menit baca</span>
                          </span>
                        ) : null}
                      </div>

                      <h2 className="mt-3.5 font-display text-2xl font-bold leading-[1.15] tracking-[-0.025em] text-foreground sm:text-3xl lg:text-[2rem]">
                        <Link
                          to="/artikel/$slug"
                          params={{ slug: featured.slug }}
                          className="artikel-card-link transition-colors hover:text-[#3B6300] dark:hover:text-[#C6F432]"
                        >
                          {featured.title}
                        </Link>
                      </h2>

                      {featured.excerpt ? (
                        <p className="mt-3.5 line-clamp-4 text-sm leading-7 text-muted-foreground sm:text-[15.5px]">
                          {featured.excerpt}
                        </p>
                      ) : null}

                      <footer className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border/75 pt-4 text-xs">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-muted-foreground">
                          <span className="font-semibold text-foreground">
                            {featured.author_name ?? "Tim Ebrystore"}
                          </span>
                          {featuredViews ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">{featuredViews}</span>
                            </>
                          ) : null}
                        </div>
                        <span className="inline-flex items-center gap-1 font-bold text-[#3B6300] dark:text-[#C6F432]">
                          <span>Baca tulisan</span>
                          <ChevronRight className="size-4" aria-hidden="true" />
                        </span>
                      </footer>
                    </div>
                  </article>
                );
              })()}

              {/* 2. Sorotan Sekunder (2 kolom dengan subgrid alignment) */}
              {secondaryPair.length > 0 ? (
                <section aria-label="Tulisan pilihan lainnya" className="mt-8">
                  <div className="artikel-secondary-grid">
                    {secondaryPair.map((article) => {
                      const hasMedia = isRenderableImageUrl(article.cover_url);
                      const viewsLabel = formatViews(article.view_count);
                      return (
                        <article
                          key={article.id}
                          className={cn(
                            "artikel-card artikel-secondary-card",
                            hasMedia && "has-media",
                          )}
                        >
                          {hasMedia && article.cover_url ? (
                            <img
                              src={article.cover_url}
                              alt={article.title}
                              loading="lazy"
                              decoding="async"
                            />
                          ) : null}

                          <header className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                              {article.tags?.[0] ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSelectedTag(
                                      selectedTag === article.tags?.[0] ? null : article.tags![0],
                                    )
                                  }
                                  className="font-semibold text-[#3B6300] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-[#C6F432]"
                                >
                                  {article.tags[0]}
                                </button>
                              ) : null}
                              {article.tags?.[0] && article.published_at ? (
                                <span aria-hidden="true">·</span>
                              ) : null}
                              {article.published_at ? (
                                <span>{formatDate(article.published_at)}</span>
                              ) : null}
                              {article.reading_minutes ? (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="tabular-nums">
                                    {article.reading_minutes} menit
                                  </span>
                                </>
                              ) : null}
                            </div>
                            <h3 className="mt-2 font-display text-lg font-bold leading-snug tracking-[-0.02em] text-foreground sm:text-xl">
                              <Link
                                to="/artikel/$slug"
                                params={{ slug: article.slug }}
                                className="artikel-card-link transition-colors hover:text-[#3B6300] dark:hover:text-[#C6F432]"
                              >
                                {article.title}
                              </Link>
                            </h3>
                          </header>

                          {article.excerpt ? (
                            <p className="line-clamp-3 text-sm leading-relaxed text-muted-foreground">
                              {article.excerpt}
                            </p>
                          ) : (
                            <p className="sr-only">{article.title}</p>
                          )}

                          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border/75 pt-3 text-xs text-muted-foreground">
                            <span>
                              {article.author_name ?? "Tim Ebrystore"}
                              {viewsLabel ? ` · ${viewsLabel}` : ""}
                            </span>
                            <span className="font-semibold text-[#3B6300] dark:text-[#C6F432]">
                              Baca
                            </span>
                          </footer>
                        </article>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {/* 3. Indeks Arsip Tulisan (daftar terstruktur dalam kartu SaaS) */}
              {archiveRows.length > 0 ? (
                <section aria-labelledby="arsip-artikel-heading" className="mt-10">
                  <div className="mb-4 flex items-baseline justify-between gap-3">
                    <h2
                      id="arsip-artikel-heading"
                      className="font-display text-lg font-bold tracking-tight text-foreground"
                    >
                      Arsip tulisan
                    </h2>
                    <p className="font-mono text-xs tabular-nums text-muted-foreground">
                      {archiveRows.length} tulisan
                    </p>
                  </div>

                  <ol className="divide-y divide-border/80 overflow-hidden rounded-2xl border border-border bg-card">
                    {archiveRows.map((article, idx) => {
                      const code = String(idx + 1).padStart(2, "0");
                      const hasThumb = isRenderableImageUrl(article.cover_url);
                      return (
                        <li key={article.id}>
                          <article
                            className={cn(
                              "artikel-card artikel-archive-card",
                              hasThumb && "has-media",
                            )}
                          >
                            {hasThumb && article.cover_url ? (
                              <img
                                src={article.cover_url}
                                alt=""
                                loading="lazy"
                                decoding="async"
                              />
                            ) : null}

                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                                <span className="font-mono font-bold tabular-nums text-[#3B6300] dark:text-[#C6F432]">
                                  {code}
                                </span>
                                {article.tags?.[0] ? (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setSelectedTag(
                                          selectedTag === article.tags?.[0]
                                            ? null
                                            : article.tags![0],
                                        )
                                      }
                                      className="font-semibold text-foreground/85 hover:text-[#3B6300] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:text-[#C6F432]"
                                    >
                                      {article.tags[0]}
                                    </button>
                                  </>
                                ) : null}
                                {article.published_at ? (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{formatDate(article.published_at)}</span>
                                  </>
                                ) : null}
                                {article.reading_minutes ? (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="tabular-nums">
                                      {article.reading_minutes} menit baca
                                    </span>
                                  </>
                                ) : null}
                              </div>

                              <h3 className="mt-1.5 font-display text-base font-bold leading-snug tracking-tight text-foreground sm:text-lg">
                                <Link
                                  to="/artikel/$slug"
                                  params={{ slug: article.slug }}
                                  className="artikel-card-link transition-colors hover:text-[#3B6300] dark:hover:text-[#C6F432]"
                                >
                                  {article.title}
                                </Link>
                              </h3>

                              {article.excerpt ? (
                                <p className="mt-1.5 line-clamp-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                                  {article.excerpt}
                                </p>
                              ) : null}
                            </div>
                          </article>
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
                    className="min-h-11 rounded-xl px-6 font-semibold"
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

              {/* Jalur cepat ke Panduan Operasional Pusat Bantuan */}
              <section
                aria-labelledby="panduan-operasional-heading"
                className="artikel-strip-container mt-14 border-t border-border/80 pt-10"
              >
                <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h2
                      id="panduan-operasional-heading"
                      className="font-display text-base font-bold tracking-tight text-foreground sm:text-lg"
                    >
                      Butuh langkah cepat operasional?
                    </h2>
                    <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
                      Akses ringkasan resmi transaksi, QRIS, escrow jasa, dan pencairan saldo di
                      Pusat Bantuan.
                    </p>
                  </div>
                  <Link
                    to="/bantuan"
                    className="inline-flex min-h-10 items-center gap-1 text-xs font-bold text-[#3B6300] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-[#C6F432]"
                  >
                    <span>Lihat semua panduan</span>
                    <ArrowUpRight className="size-3.5" aria-hidden="true" />
                  </Link>
                </div>

                <ol className="artikel-guides-grid">
                  {READY_GUIDES.map((guide) => (
                    <li key={guide.hash}>
                      <Link
                        to="/bantuan"
                        hash={guide.hash}
                        className="group flex h-full items-start gap-3 rounded-2xl border border-border bg-card p-4 transition-colors hover:border-foreground/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:border-[#C6F432]/35"
                      >
                        <span className="mt-0.5 font-mono text-xs font-bold tabular-nums text-[#3B6300] dark:text-[#C6F432]">
                          {guide.code}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold leading-snug text-foreground transition-colors group-hover:text-[#3B6300] dark:group-hover:text-[#C6F432]">
                            {guide.title}
                          </span>
                          <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                            {guide.summary}
                          </span>
                        </span>
                        <ChevronRight
                          className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                          aria-hidden="true"
                        />
                      </Link>
                    </li>
                  ))}
                </ol>
              </section>
            </>
          )}
        </div>
      </div>
    </PageShell>
  );
}
