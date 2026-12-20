import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "@/components/icons/lucide-compat";
import { listNataPublicPriceList } from "@/lib/natagamestore/storefront.functions";
import { formatIdr } from "@/lib/natagamestore/types";
import { NataShell } from "./nata-shell";

export function NataPriceListView() {
  const [search, setSearch] = useState("");
  const [brandFilter, setBrandFilter] = useState("all");

  const { data, isLoading } = useQuery({
    queryKey: ["nata-public-pricelist"],
    queryFn: () => listNataPublicPriceList(),
    staleTime: 30_000,
  });

  const brands = useMemo(() => {
    const set = new Set<string>();
    for (const r of data?.rows ?? []) {
      if (r.brand) set.add(r.brand);
    }
    return Array.from(set).sort();
  }, [data?.rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.rows ?? []).filter((r) => {
      if (brandFilter !== "all" && r.brand !== brandFilter) return false;
      if (!q) return true;
      return (
        r.display_name.toLowerCase().includes(q) ||
        r.brand.toLowerCase().includes(q) ||
        r.buyer_sku_code.toLowerCase().includes(q)
      );
    });
  }, [data?.rows, search, brandFilter]);

  return (
    <NataShell brand={data?.brand}>
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        <div>
          <h1 className="text-2xl font-extrabold text-[var(--nata-text)]">
            Daftar Harga Real-Time
          </h1>
          <p className="mt-1 text-sm text-[var(--nata-muted)]">
            Pantau harga jual dan status ketersediaan produk terbaru langsung dari server.
          </p>
        </div>

        <div className="nata-card grid gap-3 p-4 sm:grid-cols-12">
          <div className="relative sm:col-span-7">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nata-subtle)]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama produk, brand, atau kode SKU..."
              aria-label="Cari produk pada daftar harga"
              className="nata-input !pl-9"
            />
          </div>
          <div className="sm:col-span-5">
            <select
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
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
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="nata-pricelist-caption"
          className="nata-table-wrap max-h-[70vh]"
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
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="text-center text-[var(--nata-muted)]">
                    Memuat daftar harga...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="text-center text-[var(--nata-muted)]">
                    Tidak ada produk yang cocok dengan filter Anda.
                  </td>
                </tr>
              ) : (
                filtered.slice(0, 250).map((row) => (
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
                        <span className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                          Flash Sale
                        </span>
                      ) : null}
                    </td>
                    <td data-label="Harga" className="nata-num font-bold text-[var(--nata-accent)]">
                      {formatIdr(row.selling_price_idr)}
                    </td>
                    <td data-label="Status">
                      {row.availability === "ready" ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-300">
                          Tersedia
                        </span>
                      ) : row.availability === "cutoff" ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-300">
                          Cut-off {row.start_cut_off}-{row.end_cut_off}
                        </span>
                      ) : row.availability === "low_deposit" ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-300">
                          Stok Disesuaikan
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-2 py-0.5 text-xs font-semibold text-rose-300">
                          Kosong
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </NataShell>
  );
}
