import { useId, useMemo, useState } from "react";
import { Check, Clock, Search, SlidersHorizontal } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatRupiah } from "@/lib/format";
import {
  parsePpobDenomination,
  type DetectedCarrier,
  type PpobCatalogItem,
  type PpobGroupSpec,
} from "@/lib/terasppob";
import { cn } from "@/lib/utils";

type NominalSort = "price_asc" | "price_desc" | "default";

interface PpobNominalGridProps {
  spec: PpobGroupSpec;
  loading: boolean;
  groupItems: PpobCatalogItem[];
  visibleItems: PpobCatalogItem[];
  availableBrands: string[];
  brandFilter: string;
  detectedCarrier: DetectedCarrier | null;
  search: string;
  selectedSkuCode: string | null;
  onBrandChange: (next: string) => void;
  onSearchChange: (next: string) => void;
  onSelectSku: (skuCode: string) => void;
}

export function PpobNominalGrid({
  spec,
  loading,
  groupItems,
  visibleItems,
  availableBrands,
  brandFilter,
  detectedCarrier,
  search,
  selectedSkuCode,
  onBrandChange,
  onSearchChange,
  onSelectSku,
}: PpobNominalGridProps) {
  const searchId = useId();
  const sortId = useId();
  const [sortBy, setSortBy] = useState<NominalSort>("price_asc");
  const [typeFilter, setTypeFilter] = useState<string>("ALL");

  const availableTypes = useMemo(() => {
    const set = new Set<string>();
    for (const item of visibleItems) {
      if (item.type && item.type.trim()) set.add(item.type.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [visibleItems]);

  const effectiveTypeFilter =
    typeFilter === "ALL" || availableTypes.length <= 1 || !availableTypes.includes(typeFilter)
      ? "ALL"
      : typeFilter;

  const sortedItems = useMemo(() => {
    const byType =
      effectiveTypeFilter === "ALL"
        ? visibleItems
        : visibleItems.filter((item) => item.type.trim() === effectiveTypeFilter);

    const copy = [...byType];
    if (sortBy === "price_asc") {
      copy.sort((a, b) => a.selling_price_idr - b.selling_price_idr);
    } else if (sortBy === "price_desc") {
      copy.sort((a, b) => b.selling_price_idr - a.selling_price_idr);
    }
    return copy;
  }, [visibleItems, effectiveTypeFilter, sortBy]);

  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-[var(--elev-1)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground"
          >
            2
          </span>
          <div>
            <h2 className="text-sm font-semibold text-foreground">Pilih Nominal {spec.label}</h2>
            <p className="text-xs text-muted-foreground">
              Menampilkan {sortedItems.length} pilihan · harga final tanpa biaya admin.
            </p>
          </div>
        </div>

        {groupItems.length > 4 ? (
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <search className="relative min-w-0 flex-1 sm:w-48">
              <label htmlFor={searchId} className="sr-only">
                Cari nominal produk
              </label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id={searchId}
                type="search"
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Cari nominal..."
                className="min-h-10 rounded-xl bg-surface pl-8 text-sm"
              />
            </search>
            <div className="relative flex items-center">
              <label htmlFor={sortId} className="sr-only">
                Urutkan nominal
              </label>
              <SlidersHorizontal
                className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground"
                aria-hidden="true"
              />
              <select
                id={sortId}
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as NominalSort)}
                className="min-h-10 rounded-xl border border-input bg-surface pl-8 pr-3 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="price_asc">Termurah</option>
                <option value="price_desc">Terbesar</option>
                <option value="default">Urutan Toko</option>
              </select>
            </div>
          </div>
        ) : null}
      </div>

      {/* Filter Operator / Brand & Tipe */}
      {availableBrands.length > 1 || availableTypes.length > 1 ? (
        <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
          {detectedCarrier ? (
            <button
              type="button"
              onClick={() => onBrandChange(brandFilter === "AUTO" ? "ALL" : "AUTO")}
              className={cn(
                "min-h-8 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                brandFilter === "AUTO"
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-surface text-muted-foreground hover:text-foreground",
              )}
            >
              Sesuai Nomor ({detectedCarrier.label})
            </button>
          ) : null}

          {availableBrands.length > 1 ? (
            <>
              <button
                type="button"
                onClick={() => onBrandChange("ALL")}
                className={cn(
                  "min-h-8 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  brandFilter === "ALL" || (brandFilter === "AUTO" && !detectedCarrier)
                    ? "border-foreground bg-foreground text-background"
                    : "border-border bg-surface text-muted-foreground hover:text-foreground",
                )}
              >
                Semua ({groupItems.length})
              </button>
              {availableBrands.map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => onBrandChange(b)}
                  className={cn(
                    "min-h-8 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    brandFilter === b
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-surface text-muted-foreground hover:text-foreground",
                  )}
                >
                  {b}
                </button>
              ))}
            </>
          ) : null}

          {availableTypes.length > 1 ? (
            <div className="ml-auto flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setTypeFilter("ALL")}
                className={cn(
                  "min-h-7 rounded-md border px-2 text-[11px] font-medium transition-colors",
                  effectiveTypeFilter === "ALL"
                    ? "border-primary/40 bg-primary/10 text-primary"
                    : "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                Semua Tipe
              </button>
              {availableTypes.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(t)}
                  className={cn(
                    "min-h-7 rounded-md border px-2 text-[11px] font-medium transition-colors",
                    effectiveTypeFilter === t
                      ? "border-primary/40 bg-primary/10 text-primary"
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Grid Kartu Pilihan Native Radio (modern-web-guidance: card Choice Cards, zero layout shift) */}
      {loading ? (
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div
              key={n}
              className="h-28 animate-pulse rounded-xl border border-border bg-muted/40"
            />
          ))}
        </div>
      ) : sortedItems.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-border bg-surface/60 px-4 py-10 text-center text-sm text-muted-foreground">
          {groupItems.length === 0
            ? `Belum ada produk ${spec.label} yang diaktifkan oleh admin saat ini.`
            : "Tidak ada nominal yang cocok dengan nomor atau filter pencarian Anda."}
          {brandFilter === "AUTO" && detectedCarrier ? (
            <div className="mt-3">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onBrandChange("ALL")}
              >
                Tampilkan Semua Operator
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <fieldset className="mt-4">
          <legend className="sr-only">Pilihan nominal {spec.label}</legend>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
            {sortedItems.map((item) => {
              const unavailable = !item.provider_ready || item.in_cutoff;
              const selected = selectedSkuCode === item.buyer_sku_code;
              const denom = parsePpobDenomination(
                item.display_name,
                item.brand,
                item.category,
                item.type,
              );
              const realSavings =
                denom.faceValueIdr !== null && denom.faceValueIdr > item.selling_price_idr
                  ? denom.faceValueIdr - item.selling_price_idr
                  : 0;

              return (
                <label
                  key={item.buyer_sku_code}
                  className={cn(
                    "ios-press relative flex min-h-[112px] cursor-pointer flex-col justify-between rounded-xl border-2 border-border/80 bg-card p-3.5 transition-colors hover:border-foreground/35 focus-within:outline-none focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-1",
                    "has-[:checked]:border-primary has-[:checked]:bg-surface-selected has-[:checked]:shadow-[var(--elev-2)]",
                    unavailable && "cursor-not-allowed opacity-55 hover:border-border/80",
                  )}
                >
                  <input
                    type="radio"
                    name="ppob_sku"
                    value={item.buyer_sku_code}
                    checked={selected}
                    disabled={unavailable}
                    onChange={() => onSelectSku(item.buyer_sku_code)}
                    className="sr-only"
                  />

                  {/* Baris Atas: Brand + Indikator Pilihan Non-Warna (ruang tetap, 0 layout shift) */}
                  <div className="flex items-start justify-between gap-1.5">
                    <span className="truncate text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {item.brand}
                    </span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        "grid size-5 shrink-0 place-items-center rounded-full border transition-colors",
                        selected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border/80 bg-surface text-transparent",
                      )}
                    >
                      <Check className="size-3" strokeWidth={3} />
                    </span>
                  </div>

                  {/* Baris Tengah: Nominal Besar + Sublabel */}
                  <div className="my-1.5">
                    <p className="line-clamp-2 font-display text-base font-bold leading-tight tracking-tight text-foreground tabular-nums sm:text-[17px]">
                      {denom.headline}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {denom.subtitle}
                    </p>
                  </div>

                  {/* Baris Bawah: Harga Jual + Status Nyata / Hemat Nyata */}
                  <div className="flex flex-wrap items-center justify-between gap-1 border-t border-border/60 pt-2">
                    <span className="font-mono text-sm font-bold tabular-nums text-primary">
                      {formatRupiah(item.selling_price_idr)}
                    </span>

                    {item.in_cutoff ? (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-warning-foreground dark:text-warning">
                        <Clock className="size-3" aria-hidden="true" />
                        Cut-Off
                      </span>
                    ) : !item.provider_ready ? (
                      <span className="text-[10px] font-semibold text-destructive">Gangguan</span>
                    ) : realSavings >= 200 ? (
                      <span className="rounded-md bg-success/12 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-success">
                        Hemat {formatRupiah(realSavings)}
                      </span>
                    ) : null}
                  </div>
                </label>
              );
            })}
          </div>
        </fieldset>
      )}
    </section>
  );
}
