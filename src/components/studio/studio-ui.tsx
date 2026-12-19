import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Pause, Play, RotateCcw, Search } from "@/components/icons/lucide-compat";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ALL_PROMO_NAV_ITEMS } from "@/lib/promo-nav";
import { cn } from "@/lib/utils";

/** Header halaman Studio Promosi konsisten tanpa gradien atau dekorasi berlebihan. */
export function StudioPageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">{title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/** Strip KPI hairline datar dengan angka tabular-nums dan satuan jelas. */
export function StudioStatStrip({
  items,
}: {
  items: Array<{
    label: string;
    value: string | number;
    hint?: string;
    tone?: "default" | "primary" | "warning" | "danger";
  }>;
}) {
  return (
    <div
      className={cn(
        "grid gap-px overflow-hidden rounded-xl border border-border bg-border",
        items.length === 3
          ? "grid-cols-1 sm:grid-cols-3"
          : items.length === 5
            ? "grid-cols-2 lg:grid-cols-5"
            : "grid-cols-2 lg:grid-cols-4",
      )}
    >
      {items.map((item) => (
        <div key={item.label} className="bg-card px-4 py-3.5">
          <p className="text-xs font-medium text-muted-foreground">{item.label}</p>
          <p
            className={cn(
              "mt-1 font-display text-2xl font-bold tabular-nums",
              item.tone === "primary"
                ? "text-primary"
                : item.tone === "warning"
                  ? "text-warning-foreground dark:text-warning"
                  : item.tone === "danger"
                    ? "text-destructive"
                    : "text-foreground",
            )}
          >
            {item.value}
          </p>
          {item.hint ? <p className="mt-0.5 text-xs text-muted-foreground">{item.hint}</p> : null}
        </div>
      ))}
    </div>
  );
}

/** Banner netral apabila migrasi tambahan P2/P3 belum dijalankan di database target. */
export function StudioSchemaBanner({
  schemaReady,
  migrationName = "20261205020000_promo_studio_p2_p3.sql",
}: {
  schemaReady: boolean;
  migrationName?: string;
}) {
  if (schemaReady) return null;
  return (
    <div className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-foreground">
      <p className="font-semibold text-warning-foreground dark:text-warning">
        Skema database modul lanjutan belum diterapkan
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        Jalankan migrasi <code className="rounded bg-muted px-1.5 py-0.5">{migrationName}</code> di
        Supabase produksi untuk mengaktifkan penyimpanan permanen pada halaman ini. Data pratinjau
        dan katalog yang ada tetap dapat dibaca tanpa error.
      </p>
    </div>
  );
}

/** Empty state lugas dengan satu langkah berikutnya. */
export function StudioEmptyState({
  title,
  description,
  actionLabel,
  actionTo,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  actionTo?: string;
  onAction?: () => void;
}) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-card px-6 py-10 text-center">
      <p className="font-display text-base font-semibold text-foreground">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{description}</p>
      {actionLabel && actionTo ? (
        <Button asChild size="sm" className="mt-4">
          <Link to={actionTo as never}>
            {actionLabel}
            <ArrowRight className="ml-1.5 size-4" aria-hidden="true" />
          </Link>
        </Button>
      ) : actionLabel && onAction ? (
        <Button size="sm" className="mt-4" onClick={onAction}>
          {actionLabel}
        </Button>
      ) : null}
    </div>
  );
}

/** Badge status teks + warna kontras aman di mode Terang & Gelap. */
export function StudioStatusBadge({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "primary" | "success" | "warning" | "danger";
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold",
        tone === "primary" && "border-primary/30 bg-primary/10 text-primary",
        tone === "success" &&
          "border-primary/35 bg-primary/10 text-primary",
        tone === "warning" &&
          "border-warning/40 bg-warning/15 text-warning-foreground dark:text-warning",
        tone === "danger" && "border-destructive/40 bg-destructive/10 text-destructive",
        tone === "neutral" && "border-border bg-muted text-muted-foreground",
      )}
    >
      {label}
    </span>
  );
}

/** Command Palette Ctrl+K untuk lompat cepat ke seluruh 23 halaman Studio Promosi (Fitur #24). */
export function StudioCommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
}) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ALL_PROMO_NAV_ITEMS;
    return ALL_PROMO_NAV_ITEMS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        (item.keywords ?? []).some((k) => k.includes(q)),
    );
  }, [query]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg p-0">
        <DialogHeader className="border-b border-border px-4 py-3 text-left">
          <DialogTitle className="text-sm font-semibold">Lompat Cepat Studio Promosi</DialogTitle>
          <DialogDescription className="text-xs">
            Cari halaman, alur produksi, atau modul distribusi (tekan Ctrl+K kapan saja).
          </DialogDescription>
        </DialogHeader>
        <div className="p-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ketik: template, kalender, naskah, inbox, audio..."
              className="pl-9"
              autoFocus
            />
          </div>
          <ul className="mt-2 max-h-72 space-y-0.5 overflow-y-auto">
            {filtered.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.to}>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      setQuery("");
                      void navigate({ to: item.to as never });
                    }}
                    className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-foreground">{item.label}</p>
                      <p className="truncate text-xs text-muted-foreground">{item.description}</p>
                    </div>
                  </button>
                </li>
              );
            })}
            {filtered.length === 0 ? (
              <li className="px-3 py-6 text-center text-xs text-muted-foreground">
                Tidak ada menu Studio yang cocok.
              </li>
            ) : null}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export type SafeAreaMode = "none" | "tiktok" | "instagram" | "youtube" | "teras";

/**
 * Pemutar Pratinjau Animasi 9:16 / 4:5 langsung di browser dengan Brand Kit & overlay Safe Area.
 * Memenuhi fitur #101-#116 (tanpa video AI generik, berbasis data & brand nyata).
 */
export function StudioAnimationPreview({
  templateSlug,
  aspectRatio = "9:16",
  durationSec = 18,
  brandName = "Ebrystore",
  primaryHex = "#0F5C5C",
  accentHex = "#14B8A6",
  headline,
  subline,
  points,
  priceLabel,
  ctaLabel,
  safeArea = "tiktok",
  darkCanvas = true,
}: {
  templateSlug: string;
  aspectRatio?: "9:16" | "4:5" | "1:1" | "16:9";
  durationSec?: number;
  brandName?: string;
  primaryHex?: string;
  accentHex?: string;
  headline: string;
  subline?: string;
  points: string[];
  priceLabel?: string;
  ctaLabel: string;
  safeArea?: SafeAreaMode;
  darkCanvas?: boolean;
}) {
  const [playing, setPlaying] = useState(true);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setElapsed((prev) => (prev + 0.1 >= durationSec ? 0 : +(prev + 0.1).toFixed(1)));
    }, 100);
    return () => window.clearInterval(id);
  }, [playing, durationSec]);

  const progress = durationSec > 0 ? Math.min(1, elapsed / durationSec) : 0;
  const phase: "hook" | "body" | "cta" =
    progress < 0.24 ? "hook" : progress < 0.78 ? "body" : "cta";
  const activePointIndex =
    points.length > 0
      ? Math.min(
          points.length - 1,
          Math.floor(((Math.max(0, progress - 0.24)) / 0.54) * points.length),
        )
      : 0;

  const aspectClass =
    aspectRatio === "4:5"
      ? "aspect-[4/5] max-w-[300px]"
      : aspectRatio === "1:1"
        ? "aspect-square max-w-[300px]"
        : aspectRatio === "16:9"
          ? "aspect-video max-w-[420px]"
          : "aspect-[9/16] max-w-[270px]";

  const bgColor = darkCanvas ? "#0A0A0A" : "#FFFFFF";
  const fgColor = darkCanvas ? "#F9FAFB" : "#111827";
  const mutedColor = darkCanvas ? "#A1A1AA" : "#4B5563";

  return (
    <div className="flex flex-col items-center gap-3">
      <div
        className={cn(
          "relative w-full overflow-hidden rounded-2xl border border-border shadow-sm",
          aspectClass,
        )}
        style={{ backgroundColor: bgColor, color: fgColor }}
      >
        {/* Top brand bar */}
        <div className="absolute inset-x-4 top-4 z-10 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider">
          <span
            className="rounded px-2 py-0.5 text-white"
            style={{ backgroundColor: primaryHex }}
          >
            {brandName}
          </span>
          <span className="tabular-nums opacity-75">
            {elapsed.toFixed(1)}s / {durationSec}s
          </span>
        </div>

        {/* Main animated stage */}
        <div className="flex h-full flex-col justify-center px-5 py-14">
          {templateSlug === "before-after-9x16" ? (
            <div className="space-y-3">
              <div className="rounded-lg border border-white/15 bg-white/5 p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: mutedColor }}>
                  Sebelum
                </p>
                <p className="mt-1 text-xs leading-snug">{subline || "Susun manual berjam-jam dan format berantakan."}</p>
              </div>
              <div
                className="rounded-lg border p-3"
                style={{ borderColor: accentHex, backgroundColor: `${primaryHex}28` }}
              >
                <p className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: accentHex }}>
                  Sesudah
                </p>
                <p className="mt-1 font-display text-sm font-bold leading-snug">{headline}</p>
              </div>
            </div>
          ) : templateSlug === "mockup-25d-product" ? (
            <div className="space-y-3 text-center">
              <div
                className="mx-auto w-4/5 rounded-xl border p-3 text-left transition-transform duration-300"
                style={{
                  borderColor: accentHex,
                  backgroundColor: darkCanvas ? "#141414" : "#F8FAFC",
                  transform:
                    phase === "hook"
                      ? "perspective(400px) rotateY(-8deg) scale(0.98)"
                      : "perspective(400px) rotateY(4deg) scale(1.02)",
                }}
              >
                <div className="flex items-center gap-1 pb-2">
                  <span className="size-1.5 rounded-full bg-white/30" />
                  <span className="size-1.5 rounded-full bg-white/30" />
                  <span className="size-1.5 rounded-full bg-white/30" />
                </div>
                <p className="font-display text-sm font-bold leading-snug">{headline}</p>
                {priceLabel ? (
                  <p className="mt-2 text-xs font-semibold tabular-nums" style={{ color: accentHex }}>
                    {priceLabel}
                  </p>
                ) : null}
              </div>
              <p className="text-xs leading-snug" style={{ color: mutedColor }}>
                {points[activePointIndex] || ctaLabel}
              </p>
            </div>
          ) : phase === "hook" ? (
            <div className="space-y-2.5">
              <span
                className="inline-block rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white"
                style={{ backgroundColor: primaryHex }}
              >
                Hook 0-3 Detik
              </span>
              <p className="font-display text-xl font-bold leading-tight tracking-tight">
                {headline}
              </p>
              {subline ? (
                <p className="text-xs leading-relaxed" style={{ color: mutedColor }}>
                  {subline}
                </p>
              ) : null}
            </div>
          ) : phase === "body" ? (
            <div className="space-y-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: accentHex }}>
                Poin {activePointIndex + 1} dari {Math.max(1, points.length)}
              </p>
              <p className="font-display text-lg font-bold leading-snug">
                {points[activePointIndex] || headline}
              </p>
              <div className="flex gap-1 pt-1">
                {(points.length > 0 ? points : [headline]).map((_, idx) => (
                  <span
                    key={idx}
                    className="h-1 flex-1 rounded-full transition-colors"
                    style={{
                      backgroundColor: idx <= activePointIndex ? accentHex : "rgba(156,163,175,0.3)",
                    }}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-3 text-center">
              {priceLabel ? (
                <p className="font-display text-2xl font-bold tabular-nums" style={{ color: accentHex }}>
                  {priceLabel}
                </p>
              ) : null}
              <p className="font-display text-base font-bold leading-snug">{ctaLabel}</p>
              <span
                className="inline-block rounded-lg px-3.5 py-2 text-xs font-semibold text-white"
                style={{ backgroundColor: primaryHex }}
              >
                Cek di {brandName}
              </span>
            </div>
          )}
        </div>

        {/* Overlay Safe Area per Platform (Fitur #116) */}
        {safeArea !== "none" ? (
          <div className="pointer-events-none absolute inset-0 z-20">
            <div className="absolute inset-x-0 top-0 h-12 border-b border-dashed border-amber-400/70 bg-amber-500/10 px-2 pt-1 text-[9px] font-semibold text-amber-300">
              Zona UI atas ({safeArea})
            </div>
            <div className="absolute bottom-20 right-0 top-28 w-12 border-l border-dashed border-amber-400/70 bg-amber-500/10 p-1 text-[8px] font-semibold text-amber-300">
              Aksi
            </div>
            <div className="absolute inset-x-0 bottom-0 h-20 border-t border-dashed border-amber-400/70 bg-amber-500/10 px-2 pt-1 text-[9px] font-semibold text-amber-300">
              Zona caption &amp; tombol bawah
            </div>
          </div>
        ) : null}

        {/* Bottom progress line */}
        <div className="absolute inset-x-0 bottom-0 z-30 h-1 bg-white/15">
          <div
            className="h-full transition-all duration-100"
            style={{ width: `${Math.round(progress * 100)}%`, backgroundColor: accentHex }}
          />
        </div>
      </div>

      {/* Controls */}
      <div className="flex w-full max-w-[270px] items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setPlaying((p) => !p)}
          className="h-8 px-2.5"
        >
          {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
          <span className="ml-1.5 text-xs">{playing ? "Jeda" : "Putar"}</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setElapsed(0)}
          className="h-8 px-2"
          aria-label="Ulangi pratinjau"
        >
          <RotateCcw className="size-3.5" />
        </Button>
        <input
          type="range"
          min={0}
          max={durationSec}
          step={0.5}
          value={elapsed}
          onChange={(e) => setElapsed(Number(e.target.value))}
          aria-label="Geser waktu pratinjau"
          className="h-1.5 flex-1 accent-primary"
        />
      </div>
    </div>
  );
}
