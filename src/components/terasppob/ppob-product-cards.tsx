import { useId, useState } from "react";
import { Clock, Info } from "lucide-react";

import { formatRupiah } from "@/lib/format";
import {
  parsePpobDenomination,
  parsePpobPackageMeta,
  type PpobCatalogItem,
} from "@/lib/terasppob";
import { cn } from "@/lib/utils";

export interface PpobPricing {
  headline: string;
  strikePrice: number | null;
  savings: number;
  isDeal: boolean;
}

/** Hitung harga coret dan status "Hemat" dari selisih harga nyata (retail reseller atau nilai nominal). */
export function computePpobPricing(item: PpobCatalogItem): PpobPricing {
  const denom = parsePpobDenomination(item.display_name, item.brand, item.category, item.type);
  const price = item.selling_price_idr;
  const retail =
    typeof item.retail_price_idr === "number" && item.retail_price_idr > price
      ? item.retail_price_idr
      : null;
  const face = denom.faceValueIdr !== null && denom.faceValueIdr > price ? denom.faceValueIdr : null;
  const strikePrice = retail ?? face;
  const savings = strikePrice ? strikePrice - price : 0;
  const isDeal = savings > 0 && savings >= Math.max(500, Math.round(price * 0.04));
  return { headline: denom.headline, strikePrice, savings, isDeal };
}

function StatusNote({ item }: { item: PpobCatalogItem }) {
  if (item.in_cutoff) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--ppob-deal)]">
        <Clock className="size-3" aria-hidden="true" />
        Cut-off
      </span>
    );
  }
  if (!item.provider_ready) {
    return <span className="text-[11px] font-semibold text-[var(--ppob-danger)]">Gangguan</span>;
  }
  return null;
}

/** Kartu nominal 2 lapis (persis grid PLN & Pulsa GoPay dengan pita oranye berlipat dan dasar emas gelap). */
export function PpobNominalTile({
  item,
  selected,
  showBrand,
  onPick,
}: {
  item: PpobCatalogItem;
  selected: boolean;
  showBrand: boolean;
  onPick: (item: PpobCatalogItem) => void;
}) {
  const unavailable = !item.provider_ready || item.in_cutoff;
  const pricing = computePpobPricing(item);
  const showDeal = pricing.isDeal && !unavailable;

  return (
    <div className="relative min-w-0 pt-2.5">
      {showDeal ? <span className="ppob-ribbon">Hemat</span> : null}
      <button
        type="button"
        disabled={unavailable}
        aria-haspopup="dialog"
        aria-pressed={selected}
        aria-label={`${item.display_name}, harga ${formatRupiah(item.selling_price_idr)}${
          unavailable ? ", sedang tidak tersedia" : ""
        }`}
        onClick={() => onPick(item)}
        className={cn(
          "flex h-full w-full min-w-0 flex-col overflow-hidden rounded-[18px] border bg-[var(--ppob-card)] text-left transition-[transform,border-color,box-shadow] duration-150 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--ppob-panel)]",
          selected
            ? "border-[var(--ppob-select)] ring-1 ring-[var(--ppob-select)]"
            : "border-[var(--ppob-line)] hover:border-[var(--ppob-line-strong)]",
          unavailable && "cursor-not-allowed opacity-50",
        )}
      >
        <span className="block min-w-0 px-3.5 pb-2.5 pt-4">
          {showBrand ? (
            <span className="block truncate text-[10px] font-semibold uppercase tracking-wide text-[var(--ppob-muted)]">
              {item.brand}
            </span>
          ) : null}
          <span
            className={cn(
              "block font-display font-bold leading-tight tabular-nums text-[var(--ppob-text)]",
              /^[\d.]+$/.test(pricing.headline) ? "truncate text-[19px]" : "line-clamp-2 text-[15px]",
            )}
          >
            {pricing.headline}
          </span>
        </span>
        <span
          className={cn("mt-auto block min-w-0 px-3.5 py-2.5", !showDeal && "bg-[var(--ppob-card-foot)]")}
          style={showDeal ? { background: "var(--ppob-deal-bg)" } : undefined}
        >
          {pricing.strikePrice ? (
            <span className="block text-[11px] tabular-nums text-[var(--ppob-muted)] line-through">
              {formatRupiah(pricing.strikePrice)}
            </span>
          ) : null}
          <span className="flex items-center justify-between gap-2">
            <span
              className={cn(
                "font-display text-[15px] font-bold tabular-nums",
                showDeal ? "text-[var(--ppob-deal)]" : "text-[var(--ppob-text)]",
              )}
            >
              {formatRupiah(item.selling_price_idr)}
            </span>
            <StatusNote item={item} />
          </span>
        </span>
      </button>
    </div>
  );
}

/** Kartu paket 2 lapis (Kuota | Masa berlaku | Harga hijau + bar nama gelap) persis Paket Data GoPay. */
export function PpobPackageCard({
  item,
  selected,
  primaryLabel,
  onPick,
}: {
  item: PpobCatalogItem;
  selected: boolean;
  primaryLabel: string;
  onPick: (item: PpobCatalogItem) => void;
}) {
  const unavailable = !item.provider_ready || item.in_cutoff;
  const pricing = computePpobPricing(item);
  const meta = parsePpobPackageMeta(item.display_name, item.description);
  const [infoOpen, setInfoOpen] = useState(false);
  const infoId = useId();
  const description = item.description.trim();
  const hasInfo =
    Boolean(description) && description.toLowerCase() !== item.display_name.trim().toLowerCase();
  const primaryValue = meta.quota ?? pricing.headline;
  const primaryCaption = meta.quota ? "Kuota" : primaryLabel;

  return (
    <div className="relative min-w-0 pt-2.5">
      {pricing.isDeal && !unavailable ? <span className="ppob-ribbon">Hemat</span> : null}
      <div
        className={cn(
          "relative overflow-hidden rounded-[20px] border bg-[var(--ppob-card)] transition-[border-color,box-shadow] duration-150 motion-reduce:transition-none",
          selected
            ? "border-[var(--ppob-select)] ring-1 ring-[var(--ppob-select)]"
            : "border-[var(--ppob-line)] hover:border-[var(--ppob-line-strong)]",
          unavailable && "opacity-50",
        )}
      >
        <button
          type="button"
          disabled={unavailable}
          aria-haspopup="dialog"
          aria-pressed={selected}
          aria-label={`${item.display_name}, harga ${formatRupiah(item.selling_price_idr)}${
            unavailable ? ", sedang tidak tersedia" : ""
          }`}
          onClick={() => onPick(item)}
          className="block w-full min-w-0 text-left transition-transform duration-150 active:scale-[0.99] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ppob-select)] disabled:cursor-not-allowed"
        >
          <span
            className={cn(
              "grid min-w-0 items-start gap-3 px-4 pb-3 pt-4",
              meta.validity
                ? "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
                : "grid-cols-[minmax(0,1fr)_auto]",
            )}
          >
            <span className="block min-w-0">
              <span className="block text-[11px] text-[var(--ppob-muted)]">{primaryCaption}</span>
              <span className="mt-0.5 block font-display text-[19px] font-bold leading-tight tabular-nums text-[var(--ppob-text)] [overflow-wrap:anywhere]">
                {primaryValue}
              </span>
            </span>
            {meta.validity ? (
              <span className="block min-w-0 border-l border-dashed border-[var(--ppob-line-strong)] pl-3">
                <span className="block text-[11px] text-[var(--ppob-muted)]">Masa berlaku</span>
                <span className="mt-0.5 block text-[15px] font-bold text-[var(--ppob-text)]">
                  {meta.validity}
                </span>
              </span>
            ) : null}
            <span className="block border-l border-dashed border-[var(--ppob-line-strong)] pl-3 text-right">
              {pricing.strikePrice ? (
                <span className="block text-[11px] tabular-nums text-[var(--ppob-muted)] line-through">
                  {formatRupiah(pricing.strikePrice)}
                </span>
              ) : (
                <span className="block text-[11px] text-transparent" aria-hidden="true">
                  .
                </span>
              )}
              <span className="mt-0.5 block font-display text-[16px] font-bold tabular-nums text-[var(--ppob-go-text)]">
                {formatRupiah(item.selling_price_idr)}
              </span>
            </span>
          </span>
          <span className="flex min-h-10 items-center gap-2 bg-[var(--ppob-card-foot)] py-2 pl-4 pr-11">
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--ppob-muted)]">
              {item.display_name}
            </span>
            <StatusNote item={item} />
          </span>
        </button>

        {hasInfo ? (
          <button
            type="button"
            aria-label={`Lihat keterangan ${item.display_name}`}
            aria-expanded={infoOpen}
            aria-controls={infoId}
            onClick={() => setInfoOpen((v) => !v)}
            className="absolute bottom-0 right-1 grid size-10 place-items-center rounded-full text-[var(--ppob-muted)] transition-colors hover:text-[var(--ppob-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
          >
            <Info className="size-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {hasInfo && infoOpen ? (
        <p
          id={infoId}
          className="mx-1 mt-1.5 rounded-xl bg-[var(--ppob-card-foot)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--ppob-muted)]"
        >
          {description}
        </p>
      ) : null}
    </div>
  );
}
