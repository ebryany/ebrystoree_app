import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, ShieldAlert } from "@/components/icons/lucide-compat";

import { formatRupiah } from "@/lib/format";
import type { PricingSimulationPoint } from "@/lib/scale-economics";
import { cn } from "@/lib/utils";

/** Kartu permukaan bergaya Apple (sudut lega, garis halus, elevasi tenang). */
export function ScaleCard({
  children,
  className,
  contain = false,
}: {
  children: ReactNode;
  className?: string;
  contain?: boolean;
}) {
  return (
    <section
      className={cn(
        "rounded-[22px] border border-border/65 bg-card/95 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_28px_-18px_rgba(15,23,42,0.12)] sm:p-6",
        contain && "[contain:layout_style_paint]",
        className,
      )}
    >
      {children}
    </section>
  );
}

export function ScaleSectionHeader({
  eyebrow,
  title,
  description,
  action,
  id,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
  id?: string;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0 space-y-1">
        {eyebrow ? (
          <p className="text-[11px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
            {eyebrow}
          </p>
        ) : null}
        <h2
          id={id}
          className="font-display text-lg font-semibold tracking-[-0.025em] text-foreground sm:text-xl"
        >
          {title}
        </h2>
        {description ? (
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function ScaleMetricTile({
  label,
  value,
  subtext,
  tone = "neutral",
  icon,
}: {
  label: string;
  value: string;
  subtext?: string;
  tone?: "neutral" | "positive" | "warning" | "danger";
  icon?: ReactNode;
}) {
  return (
    <div className="flex flex-col justify-between gap-3 rounded-[20px] border border-border/65 bg-card/95 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_20px_-16px_rgba(15,23,42,0.1)]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        {icon ? (
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface text-muted-foreground">
            {icon}
          </span>
        ) : null}
      </div>
      <div className="space-y-1">
        <p
          className={cn(
            "font-display text-2xl font-semibold tracking-[-0.03em] tabular-nums",
            tone === "positive" && "text-emerald-700 dark:text-emerald-400",
            tone === "warning" && "text-amber-700 dark:text-amber-400",
            tone === "danger" && "text-destructive",
            tone === "neutral" && "text-foreground",
          )}
        >
          {value}
        </p>
        {subtext ? (
          <p className="text-xs leading-relaxed text-muted-foreground">{subtext}</p>
        ) : null}
      </div>
    </div>
  );
}

export function ScaleSegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (next: T) => void;
  className?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(
        "inline-flex flex-wrap items-center gap-1 rounded-full border border-border/60 bg-muted/75 p-1",
        className,
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              "inline-flex min-h-10 items-center justify-center rounded-full px-3.5 text-xs font-medium transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring sm:text-[13px]",
              active
                ? "bg-card font-semibold text-foreground shadow-[0_1px_3px_rgba(15,23,42,0.1)]"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export function ScaleStatusPill({
  tone,
  children,
}: {
  tone: "ok" | "warn" | "danger" | "neutral";
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
        tone === "ok" &&
          "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/18 dark:text-emerald-300",
        tone === "warn" &&
          "bg-amber-500/14 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
        tone === "danger" &&
          "bg-destructive/12 text-destructive dark:bg-destructive/20",
        tone === "neutral" && "bg-muted text-muted-foreground",
      )}
    >
      {tone === "ok" ? <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" /> : null}
      {tone === "warn" ? <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" /> : null}
      {tone === "danger" ? <ShieldAlert className="size-3.5 shrink-0" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

/** Pembungkus tabel aksesibel sesuai panduan `responsive-table` (keyboard scrollable region). */
export function ScaleTableRegion({
  labelledBy,
  children,
  className,
}: {
  labelledBy: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      tabIndex={0}
      role="region"
      aria-labelledby={labelledBy}
      className={cn(
        "max-h-[540px] overflow-auto rounded-2xl border border-border/60 bg-background/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Tabel simulasi 8 titik harga Anti-Boncos (dipakai bersama di Pulse, Tarif, & Simulator). */
export function GuardrailTierTable({
  captionId,
  caption,
  points,
  compact = false,
}: {
  captionId: string;
  caption: string;
  points: PricingSimulationPoint[];
  compact?: boolean;
}) {
  return (
    <ScaleTableRegion labelledBy={captionId}>
      <table className="w-full min-w-[600px] border-separate border-spacing-0 text-left text-xs sm:text-[13px]">
        <caption id={captionId} className="sr-only">
          {caption}
        </caption>
        <thead className="sticky top-0 z-10 bg-card/95 backdrop-blur">
          <tr className="border-b border-border/70 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            <th scope="col" className="border-b border-border/70 px-3.5 py-2.5">
              Harga Produk
            </th>
            <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">
              Buyer Bayar
            </th>
            <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">
              Fee Gateway
            </th>
            {!compact ? (
              <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">
                Komisi
              </th>
            ) : null}
            {!compact ? (
              <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">
                Terima Seller
              </th>
            ) : null}
            <th scope="col" className="border-b border-border/70 px-3 py-2.5 text-right">
              Laba Bersih
            </th>
            <th scope="col" className="border-b border-border/70 px-3.5 py-2.5 text-right">
              Status
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/50">
          {points.map((pt) => (
            <tr
              key={pt.price}
              className={cn(
                "transition-colors hover:bg-surface/60",
                pt.blockedByMinOrder && "opacity-55",
                pt.isLoss && !pt.blockedByMinOrder && "bg-destructive/[0.04]",
              )}
            >
              <th
                scope="row"
                className="whitespace-nowrap px-3.5 py-2.5 font-semibold tabular-nums text-foreground"
              >
                {formatRupiah(pt.price)}
              </th>
              <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-foreground">
                {formatRupiah(pt.buyerTotal)}
              </td>
              <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                -{formatRupiah(pt.merchantGatewayFee)}
              </td>
              {!compact ? (
                <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-foreground">
                  {formatRupiah(pt.commissionFee)}
                </td>
              ) : null}
              {!compact ? (
                <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                  {formatRupiah(pt.sellerReceives)}
                </td>
              ) : null}
              <td
                className={cn(
                  "whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums",
                  pt.isLoss
                    ? "text-destructive"
                    : pt.isThin
                      ? "text-amber-700 dark:text-amber-400"
                      : "text-emerald-700 dark:text-emerald-400",
                )}
              >
                {pt.platformNet >= 0 ? "+" : ""}
                {formatRupiah(pt.platformNet)}{" "}
                <span className="font-normal text-muted-foreground">
                  ({pt.netMarginPercent.toFixed(1)}%)
                </span>
              </td>
              <td className="whitespace-nowrap px-3.5 py-2.5 text-right">
                {pt.blockedByMinOrder ? (
                  <ScaleStatusPill tone="neutral">Di bawah min</ScaleStatusPill>
                ) : pt.isLoss ? (
                  <ScaleStatusPill tone="danger">Boncos</ScaleStatusPill>
                ) : pt.isThin ? (
                  <ScaleStatusPill tone="warn">Tipis</ScaleStatusPill>
                ) : (
                  <ScaleStatusPill tone="ok">Aman</ScaleStatusPill>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScaleTableRegion>
  );
}
