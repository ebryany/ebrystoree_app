import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Search,
} from "@/components/icons/lucide-compat";
import { listNataPublicPriceList } from "@/lib/natagamestore/storefront.functions";
import { formatIdr, resolveNataHref } from "@/lib/natagamestore/types";
import { NataShell, useNataShell } from "./nata-shell";

const PAGE_SIZE = 50;

type SortKey = "price_asc" | "price_desc" | "name_asc";
type AvailabilityFilter = "all" | "ready" | "unavailable";

function NataPriceListInner({
  data,
  isLoading,
  isError,
  onRetry,
}: {
  data: Awaited<ReturnType<typeof listNataPublicPriceList>> | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}) {
  const { lang } = useNataShell();
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [brandFilter, setBrandFilter] = useState("all");
  const [availabilityFilter, setAvailabilityFilter] = useState<AvailabilityFilter>("all");
  const [sortBy, setSortBy] = useState<SortKey>("price_asc");
  const [page, setPage] = useState(1);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const r of data?.rows ?? []) {
      if (r.category) set.add(r.category);
    }
    return Array.from(set).sort();
  }, [data?.rows]);

  const brands = useMemo(() => {
    const set = new Set<string>();
    for (const r of data?.rows ?? []) {
      if (categoryFilter !== "all" && r.category !== categoryFilter) continue;
      if (r.brand) set.add(r.brand);
    }
    return Array.from(set).sort();
  }, [data?.rows, categoryFilter]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (data?.rows ?? []).filter((r) => {
      if (categoryFilter !== "all" && r.category !== categoryFilter) return false;
      if (brandFilter !== "all" && r.brand !== brandFilter) return false;
      if (availabilityFilter === "ready" && r.availability !== "ready") return false;
      if (availabilityFilter === "unavailable" && r.availability === "ready") return false;
      if (!q) return true;
      return (
        r.display_name.toLowerCase().includes(q) ||
        r.brand.toLowerCase().includes(q) ||
        r.buyer_sku_code.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q)
      );
    });

    const sorted = [...list];
    if (sortBy === "price_asc") {
      sorted.sort((a, b) => a.selling_price_idr - b.selling_price_idr);
    } else if (sortBy === "price_desc") {
      sorted.sort((a, b) => b.selling_price_idr - a.selling_price_idr);
    } else {
      sorted.sort((a, b) => a.display_name.localeCompare(b.display_name, "id"));
    }
    return sorted;
  }, [data?.rows, search, categoryFilter, brandFilter, availabilityFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[var(--nata-text)]">
            {lang === "en" ? "Live Price List" : "Daftar Harga Real-Time"}
          </h1>
          <p className="mt-1 text-sm text-[var(--nata-muted)]">
            {lang === "en"
              ? "Browse live retail prices, availability status, and jump straight to checkout."
              : "Pantau harga jual terbaru, cek status ketersediaan server, dan langsung pesan dalam 1 klik."}
          </p>
        </div>
        {data ? (
          <span className="nata-mono rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--nata-muted)]">
            {filtered.length} dari {data.rows.length} SKU
          </span>
        ) : null}
      </div>

      {isError ? (
        <div className="nata-card flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="flex items-center gap-2.5 text-sm text-[var(--nata-bad-ink)]">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>Gagal memuat daftar harga dari server.</span>
          </div>
          <button type="button" onClick={onRetry} className="nata-btn-primary !min-h-[38px] !text-xs">
            <RotateCcw className="h-3.5 w-3.5" />
            Coba Lagi
          </button>
        </div>
      ) : null}

      <div className="nata-card grid gap-3 p-4 sm:grid-cols-12">
        <div className="relative sm:col-span-4">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nata-subtle)]" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder={lang === "en" ? "Search product, brand, or SKU..." : "Cari produk, brand, atau kode SKU..."}
            aria-label="Cari produk pada daftar harga"
            className="nata-input !pl-9"
          />
        </div>
        <div className="sm:col-span-2">
          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setBrandFilter("all");
              setPage(1);
            }}
            aria-label="Filter berdasarkan kategori"
            className="nata-input"
          >
            <option value="all">Semua Kategori</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <select
            value={brandFilter}
            onChange={(e) => {
              setBrandFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter berdasarkan brand"
            className="nata-input"
          >
            <option value="all">Semua Brand ({brands.length})</option>
            {brands.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <select
            value={availabilityFilter}
            onChange={(e) => {
              setAvailabilityFilter(e.target.value as AvailabilityFilter);
              setPage(1);
            }}
            aria-label="Filter berdasarkan status ketersediaan"
            className="nata-input"
          >
            <option value="all">Semua Status</option>
            <option value="ready">Tersedia Saja</option>
            <option value="unavailable">Gangguan / Cut-off</option>
          </select>
        </div>
        <div className="sm:col-span-2">
          <select
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value as SortKey);
              setPage(1);
            }}
            aria-label="Urutkan daftar harga"
            className="nata-input"
          >
            <option value="price_asc">Harga Termurah</option>
            <option value="price_desc">Harga Termahal</option>
            <option value="name_asc">Nama A-Z</option>
          </select>
        </div>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-labelledby="nata-pricelist-caption"
        className="nata-table-wrap nata-thin-scroll max-h-[70vh]"
      >
        <table className="nata-table nata-table-stackable">
          <caption id="nata-pricelist-caption" className="sr-only">
            Daftar harga real-time produk NataGamestore
          </caption>
          <thead>
            <tr>
              <th>Kode</th>
              <th>Brand</th>
              <th>Produk</th>
              <th>Harga</th>
              <th>Status</th>
              <th className="text-right">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={6} className="text-center text-[var(--nata-muted)]">
                  Memuat daftar harga...
                </td>
              </tr>
            ) : paginatedRows.length === 0 ? (
              <tr>
                <td colSpan={6} className="text-center text-[var(--nata-muted)]">
                  Tidak ada produk yang cocok dengan filter Anda.
                </td>
              </tr>
            ) : (
              paginatedRows.map((row) => {
                const buyHref = row.game_slug
                  ? resolveNataHref(
                      `/topup/${row.game_slug}?sku=${encodeURIComponent(row.buyer_sku_code)}`,
                    )
                  : null;
                return (
                  <tr key={row.buyer_sku_code}>
                    <td data-label="Kode" className="nata-mono text-xs text-[var(--nata-muted)]">
                      {row.buyer_sku_code}
                    </td>
                    <td data-label="Brand" className="font-semibold text-[var(--nata-text)]">
                      {row.brand}
                    </td>
                    <td data-label="Produk" className="text-[var(--nata-text)]">
                      {row.display_name}
                      {row.is_flash_sale ? (
                        <span className="ml-2 rounded border border-[var(--nata-warn-border)] bg-[var(--nata-warn-bg)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--nata-warn-ink)]">
                          Flash Sale
                        </span>
                      ) : null}
                    </td>
                    <td data-label="Harga" className="nata-num font-bold text-[var(--nata-accent)]">
                      {formatIdr(row.selling_price_idr)}
                    </td>
                    <td data-label="Status">
                      {row.availability === "ready" ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-[var(--nata-good-border)] bg-[var(--nata-good-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--nata-good-ink)]">
                          Tersedia
                        </span>
                      ) : row.availability === "cutoff" ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-[var(--nata-warn-border)] bg-[var(--nata-warn-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--nata-warn-ink)]">
                          Cut-off {row.start_cut_off}-{row.end_cut_off}
                        </span>
                      ) : row.availability === "low_deposit" ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-[var(--nata-warn-border)] bg-[var(--nata-warn-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--nata-warn-ink)]">
                          Stok Disesuaikan
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md border border-[var(--nata-bad-border)] bg-[var(--nata-bad-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--nata-bad-ink)]">
                          Kosong
                        </span>
                      )}
                    </td>
                    <td data-label="Aksi" className="sm:text-right">
                      {row.availability === "ready" && buyHref ? (
                        <a
                          href={buyHref}
                          className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-[var(--nata-accent)] px-3 py-1.5 text-xs font-bold text-[var(--nata-accent-ink)] transition-opacity hover:opacity-90"
                        >
                          <span>{lang === "en" ? "Buy" : "Beli"}</span>
                          <ArrowRight className="h-3 w-3" aria-hidden="true" />
                        </a>
                      ) : (
                        <span className="text-xs text-[var(--nata-subtle)]">-</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Bar */}
      {filtered.length > PAGE_SIZE ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[var(--nata-muted)]">
            Menampilkan {(safePage - 1) * PAGE_SIZE + 1}-
            {Math.min(safePage * PAGE_SIZE, filtered.length)} dari {filtered.length} produk
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="nata-btn-secondary !min-h-[38px] !px-3 !text-xs"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Sebelumnya
            </button>
            <span className="nata-mono px-2 text-xs font-bold text-[var(--nata-text)]">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="nata-btn-secondary !min-h-[38px] !px-3 !text-xs"
            >
              Berikutnya
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function NataPriceListView() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-public-pricelist"],
    queryFn: () => listNataPublicPriceList(),
    staleTime: 30_000,
  });

  return (
    <NataShell brand={data?.brand}>
      <NataPriceListInner
        data={data}
        isLoading={isLoading}
        isError={isError}
        onRetry={() => void refetch()}
      />
    </NataShell>
  );
}
