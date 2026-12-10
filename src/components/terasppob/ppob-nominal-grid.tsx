import { useId, useMemo, useState } from "react";
import { Check, ChevronDown, Clock, Search, SlidersHorizontal } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatRupiah } from "@/lib/format";
import {
  matchesDetectedCarrier,
  parsePpobDenomination,
  type DetectedCarrier,
  type PpobCatalogItem,
  type PpobGroupSpec,
} from "@/lib/terasppob";
import { cn } from "@/lib/utils";

type NominalSort = "price_asc" | "price_desc" | "default";

const GENERIC_SUBTITLES = new Set([
  "pulsa reguler",
  "token listrik prabayar",
  "pulsa",
  "data",
  "pln",
  "umum",
]);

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

  const orderedBrands = useMemo(() => {
    if (!detectedCarrier) return availableBrands;
    const matched: string[] = [];
    const rest: string[] = [];
    for (const b of availableBrands) {
      if (matchesDetectedCarrier(b, detectedCarrier)) matched.push(b);
      else rest.push(b);
    }
    return [...matched, ...rest];
  }, [availableBrands, detectedCarrier]);

  const hasMatchedBrandChip = useMemo(
    () =>
      Boolean(
        detectedCarrier && availableBrands.some((b) => matchesDetectedCarrier(b, detectedCarrier)),
      ),
    [availableBrands, detectedCarrier],
  );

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

  const availableItems = useMemo(
    () => sortedItems.filter((item) => item.provider_ready && !item.in_cutoff),
    [sortedItems],
  );
  const unavailableItems = useMemo(
    () => sortedItems.filter((item) => !item.provider_ready || item.in_cutoff),
    [sortedItems],
  );

  const singleBrandView = useMemo(() => {
    const brands = new Set(sortedItems.map((i) => i.brand));
    return brands.size <= 1;
  }, [sortedItems]);

  const renderCard = (item: PpobCatalogItem) => {
    const unavailable = !item.provider_ready || item.in_cutoff;
    const selected = selectedSkuCode === item.buyer_sku_code;
    const denom = parsePpobDenomination(
      item.display_name,
      item.brand,
      item.category,
      item.type,
    );
    const subLower = denom.subtitle.trim().toLowerCase();
    const showSubtitle =
      Boolean(subLower) &&
      subLower !== denom.headline.trim().toLowerCase() &&
      subLower !== spec.label.toLowerCase() &&
      subLower !== spec.shortLabel.toLowerCase() &&
      !GENERIC_SUBTITLES.has(subLower);

    const resellerSavings =
      typeof item.retail_price_idr === "number" && item.retail_price_idr > item.selling_price_idr
        ? item.retail_price_idr - item.selling_price_idr
        : 0;
    const realSavings =
      resellerSavings > 0
        ? resellerSavings
        : denom.faceValueIdr !== null && denom.faceValueIdr > item.selling_price_idr
          ? denom.faceValueIdr - item.selling_price_idr
          : 0;

    return (
      <label
        key={item.buyer_sku_code}
        className={cn(
          "relative flex min-h-[86px] cursor-pointer flex-col justify-between rounded-xl border border-border bg-card p-3 transition-colors hover:border-foreground/35 focus-within:outline-none focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-1 sm:min-h-[96px] sm:p-3.5",
          "has-[:checked]:border-primary has-[:checked]:bg-surface-selected has-[:checked]:ring-1 has-[:checked]:ring-primary",
          unavailable && "cursor-not-allowed opacity-60 hover:border-border",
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

        {/* Baris Atas: Brand (hanya bila campur brand) atau Nominal Utama + Indikator Terpilih */}
        <div>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              {!singleBrandView ? (
                <span className="block truncate text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {item.brand}
                </span>
              ) : null}
              <p className="line-clamp-2 font-display text-base font-bold leading-snug tracking-tight text-foreground tabular-nums sm:text-[17px]">
                {denom.headline}
              </p>
            </div>
            <span
              aria-hidden="true"
              className={cn(
                "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full transition-colors",
                selected ? "bg-primary text-primary-foreground" : "bg-transparent text-transparent",
              )}
            >
              <Check className="size-2.5" strokeWidth={3} />
            </span>
          </div>

          {showSubtitle ? (
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{denom.subtitle}</p>
          ) : null}
        </div>

        {/* Baris Bawah: Harga Netral (aksen primary hanya saat terpilih) + Hemat / Status */}
        <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-x-1.5 gap-y-0.5">
          <div className="flex flex-wrap items-baseline gap-x-1.5">
            <span
              className={cn(
                "font-display text-sm font-bold tabular-nums sm:text-[15px]",
                selected ? "text-primary" : "text-foreground",
              )}
            >
              {formatRupiah(item.selling_price_idr)}
            </span>
            {resellerSavings > 0 && typeof item.retail_price_idr === "number" ? (
              <span className="text-[11px] tabular-nums text-muted-foreground line-through">
                {formatRupiah(item.retail_price_idr)}
              </span>
            ) : null}
          </div>

          {item.in_cutoff ? (
            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-warning-foreground dark:text-warning">
              <Clock className="size-3" aria-hidden="true" />
              Cut-Off
            </span>
          ) : !item.provider_ready ? (
            <span className="text-[10px] font-semibold text-destructive">Gangguan</span>
          ) : realSavings >= 200 ? (
            <span className="text-[10px] font-semibold tabular-nums text-success">
              Hemat {formatRupiah(realSavings)}
            </span>
          ) : null}
        </div>
      </label>
    );
  };

  return (
    <section className="w-full min-w-0 border-t border-border/70 pt-4 lg:rounded-xl lg:border lg:border-border lg:bg-card lg:p-5">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-baseline justify-between gap-2 sm:block">
          <h2 className="text-sm font-semibold text-foreground">Pilih nominal {spec.label}</h2>
          <p className="text-xs tabular-nums text-muted-foreground sm:mt-0.5">
            <span className="sm:hidden">
              {unavailableItems.length > 0 && availableItems.length > 0
                ? `${availableItems.length} siap · ${unavailableItems.length} gangguan`
                : `${sortedItems.length} produk`}
            </span>
            <span className="hidden sm:inline">
              {availableItems.length} pilihan siap transaksi, harga final tanpa biaya admin.
            </span>
          </p>
        </div>

        {groupItems.length > 4 ? (
          <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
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
                className="min-h-11 rounded-xl bg-card pl-8 text-sm sm:min-h-10 lg:bg-surface"
              />
            </search>
            <div className="relative flex shrink-0 items-center">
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
                className="min-h-11 rounded-xl border border-input bg-card pl-8 pr-3 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-10 lg:bg-surface"
              >
                <option value="price_asc">Termurah</option>
                <option value="price_desc">Terbesar</option>
                <option value="default">Urutan Toko</option>
              </select>
            </div>
          </div>
        ) : null}
      </div>

      {/* Filter Operator / Brand: 1 baris geser horizontal di dalam batas kolom (0 overflow) */}
      {orderedBrands.length > 1 || (detectedCarrier && !hasMatchedBrandChip) ? (
        <div className="mt-3 flex w-full min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mt-3.5 sm:flex-wrap sm:pb-0">
          {detectedCarrier && !hasMatchedBrandChip ? (
            <button
              type="button"
              onClick={() => onBrandChange(brandFilter === "AUTO" ? "ALL" : "AUTO")}
              className={cn(
                "min-h-10 shrink-0 whitespace-nowrap rounded-control border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9",
                brandFilter === "AUTO"
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-muted-foreground hover:text-foreground lg:bg-surface",
              )}
            >
              {detectedCarrier.label}
            </button>
          ) : null}

          {orderedBrands.length > 1 ? (
            <>
              <button
                type="button"
                onClick={() => onBrandChange("ALL")}
                className={cn(
                  "min-h-10 shrink-0 whitespace-nowrap rounded-control border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9",
                  brandFilter === "ALL" || (brandFilter === "AUTO" && !detectedCarrier)
                    ? "border-foreground bg-foreground text-background"
                    : "border-border bg-card text-muted-foreground hover:text-foreground lg:bg-surface",
                )}
              >
                Semua ({groupItems.length})
              </button>
              {orderedBrands.map((b) => {
                const isDetected = Boolean(
                  detectedCarrier && matchesDetectedCarrier(b, detectedCarrier),
                );
                const active = brandFilter === b || (brandFilter === "AUTO" && isDetected);
                return (
                  <button
                    key={b}
                    type="button"
                    onClick={() => onBrandChange(b)}
                    className={cn(
                      "min-h-10 shrink-0 whitespace-nowrap rounded-control border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9",
                      active
                        ? "border-foreground bg-foreground text-background"
                        : "border-border bg-card text-muted-foreground hover:text-foreground lg:bg-surface",
                    )}
                  >
                    {b}
                  </button>
                );
              })}
            </>
          ) : null}
        </div>
      ) : null}

      {/* Filter Tipe Produk sekunder (strip terpisah di dalam batas kolom) */}
      {availableTypes.length > 1 ? (
        <div className="mt-1.5 flex w-full min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mt-2 sm:flex-wrap">
          <button
            type="button"
            onClick={() => setTypeFilter("ALL")}
            className={cn(
              "min-h-9 shrink-0 whitespace-nowrap rounded-control border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8 sm:text-[11px]",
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
                "min-h-9 shrink-0 whitespace-nowrap rounded-control border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8 sm:text-[11px]",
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

      {/* Grid Kartu Pilihan Native Radio (modern-web-guidance: Choice Cards, tersedia di atas) */}
      {loading ? (
        <div className="mt-3.5 grid grid-cols-2 gap-2.5 sm:mt-4 sm:grid-cols-3 sm:gap-3">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div
              key={n}
              className="h-24 animate-pulse rounded-xl border border-border bg-muted/40"
            />
          ))}
        </div>
      ) : sortedItems.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground lg:bg-surface/60">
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
        <fieldset className="mt-3.5 min-w-0 sm:mt-4">
          <legend className="sr-only">Pilihan nominal {spec.label}</legend>
          {availableItems.length > 0 ? (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
              {availableItems.map(renderCard)}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
              {unavailableItems.map(renderCard)}
            </div>
          )}

          {availableItems.length > 0 && unavailableItems.length > 0 ? (
            <details className="group mt-4 rounded-xl border border-border/80 bg-surface/50">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2 text-xs font-medium text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
                <span>
                  {unavailableItems.length} nominal sedang gangguan atau cut-off dari provider
                </span>
                <ChevronDown
                  className="size-4 shrink-0 transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <div className="grid grid-cols-2 gap-2.5 border-t border-border/70 p-3 sm:grid-cols-3 sm:gap-3">
                {unavailableItems.map(renderCard)}
              </div>
            </details>
          ) : null}
        </fieldset>
      )}
    </section>
  );
}
