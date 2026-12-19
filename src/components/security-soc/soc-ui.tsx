import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ExternalLink,
  Moon,
  RefreshCw,
  Search,
  ShieldCheck,
  Sun,
} from "@/components/icons/lucide-compat";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ALL_SOC_NAV_ITEMS, type SocBadgeKey } from "@/lib/security-soc-nav";
import type { InternalPortalKind } from "@/lib/portal-domains";
import { cn } from "@/lib/utils";

export function formatSocWib(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return `${new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d)} WIB`;
}

export function SocStatStrip({
  items,
}: {
  items: Array<{
    label: string;
    value: string | number;
    hint?: string;
    tone?: "default" | "primary" | "warning" | "danger";
  }>;
}) {
  const colsClass =
    items.length === 3
      ? "grid-cols-1 sm:grid-cols-3"
      : items.length === 5
        ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
        : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4";

  return (
    <div className={cn("grid gap-3", colsClass)}>
      {items.map((item) => (
        <div
          key={item.label}
          className={cn(
            "relative overflow-hidden rounded-xl border bg-card px-4 py-3.5 transition-colors",
            item.tone === "danger"
              ? "border-destructive/35"
              : item.tone === "warning"
                ? "border-warning/45"
                : "border-border",
          )}
        >
          {item.tone && item.tone !== "default" ? (
            <span
              aria-hidden="true"
              className={cn(
                "absolute inset-x-0 top-0 h-[2px]",
                item.tone === "danger"
                  ? "bg-destructive"
                  : item.tone === "warning"
                    ? "bg-warning"
                    : "bg-primary",
              )}
            />
          ) : null}
          <p className="text-xs font-medium text-muted-foreground">{item.label}</p>
          <p
            className={cn(
              "mt-1.5 font-display text-2xl font-bold tracking-tight tabular-nums",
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
          {item.hint ? (
            <p className="mt-1 text-xs leading-snug text-muted-foreground">{item.hint}</p>
          ) : null}
        </div>
      ))}
    </div>
  );
}

export function SocSectionCard({
  title,
  description,
  action,
  children,
  className,
  bodyClassName,
  headingId,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  headingId?: string;
}) {
  return (
    <section className={cn("rounded-xl border border-border bg-card", className)}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/80 px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 id={headingId} className="font-display text-base font-semibold tracking-tight text-foreground">
            {title}
          </h2>
          {description ? (
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      <div className={cn("p-5", bodyClassName)}>{children}</div>
    </section>
  );
}

export function SocTableRegion({
  label,
  labelledBy,
  children,
  className,
}: {
  label?: string;
  labelledBy?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="region"
      tabIndex={0}
      aria-label={labelledBy ? undefined : label}
      aria-labelledby={labelledBy}
      className={cn("soc-table-wrap rounded-xl border border-border bg-card", className)}
    >
      {children}
    </div>
  );
}

export function SocSeverityBadge({ severity }: { severity: string }) {
  const s = severity.toUpperCase();
  const isCritical = s === "CRITICAL";
  const isHigh = s === "HIGH";
  const isMedium = s === "MEDIUM";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-bold tracking-wide",
        isCritical && "border-destructive bg-destructive text-destructive-foreground",
        isHigh && "border-destructive/45 bg-destructive/12 text-destructive",
        isMedium && "border-warning/50 bg-warning/15 text-warning-foreground dark:text-warning",
        !isCritical && !isHigh && !isMedium && "border-border bg-muted text-muted-foreground",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          isCritical
            ? "bg-destructive-foreground"
            : isHigh
              ? "bg-destructive"
              : isMedium
                ? "bg-warning-foreground dark:bg-warning"
                : "bg-muted-foreground",
        )}
      />
      {s}
    </span>
  );
}

export function SocStatusBadge({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "primary" | "warning" | "danger";
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold",
        tone === "primary" && "border-primary/35 bg-primary/10 text-primary",
        tone === "warning" &&
          "border-warning/50 bg-warning/15 text-warning-foreground dark:text-warning",
        tone === "danger" && "border-destructive/45 bg-destructive/12 text-destructive",
        tone === "neutral" && "border-border bg-muted/80 text-muted-foreground",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          tone === "primary" && "bg-primary",
          tone === "warning" && "bg-warning-foreground dark:bg-warning",
          tone === "danger" && "bg-destructive",
          tone === "neutral" && "bg-muted-foreground/70",
        )}
      />
      {label}
    </span>
  );
}

export function SocEmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-border bg-card/70 px-6 py-10 text-center">
      <div className="flex size-10 items-center justify-center rounded-lg border border-border bg-muted/60 text-primary">
        <ShieldCheck className="size-5" aria-hidden="true" />
      </div>
      <p className="mt-3 font-display text-sm font-semibold text-foreground">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">
        {description}
      </p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function SocErrorState({
  title = "Data keamanan belum dapat dimuat",
  description = "Terjadi kendala saat mengambil telemetri dari server. Coba muat ulang.",
  onRetry,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center rounded-xl border border-destructive/35 bg-destructive/5 px-6 py-8 text-center"
    >
      <AlertCircle className="size-6 text-destructive" aria-hidden="true" />
      <p className="mt-2.5 font-display text-sm font-semibold text-foreground">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">
        {description}
      </p>
      {onRetry ? (
        <Button type="button" size="sm" variant="outline" onClick={onRetry} className="mt-4 min-h-10">
          <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
          Muat Ulang
        </Button>
      ) : null}
    </div>
  );
}

type PaletteEntry = {
  id: string;
  group: "Modul SOC" | "Pindah Portal" | "Aksi Cepat";
  label: string;
  description: string;
  badge?: number;
  icon: typeof Search;
  keywords: string[];
  run: () => void;
};

export function SocCommandPalette({
  open,
  onOpenChange,
  badges,
  onSwitchPortal,
  onToggleTheme,
  isDark,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  badges?: Partial<Record<SocBadgeKey, number>> | null;
  onSwitchPortal?: (portal: InternalPortalKind, targetPath?: string) => void;
  onToggleTheme?: () => void;
  isDark?: boolean;
}) {
  const navigate = useNavigate();
  const listboxId = useId();
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);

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

  const entries = useMemo<PaletteEntry[]>(() => {
    const closeAndReset = () => {
      onOpenChange(false);
      setQuery("");
      setActiveIdx(0);
    };

    const navEntries: PaletteEntry[] = ALL_SOC_NAV_ITEMS.map((item) => ({
      id: `nav:${item.to}`,
      group: "Modul SOC",
      label: item.label,
      description: item.description,
      badge: item.badgeKey && badges ? Number(badges[item.badgeKey] ?? 0) : 0,
      icon: item.icon,
      keywords: item.keywords ?? [],
      run: () => {
        closeAndReset();
        void navigate({ to: item.to as never });
      },
    }));

    const portalEntries: PaletteEntry[] = onSwitchPortal
      ? [
          {
            id: "portal:admin",
            group: "Pindah Portal",
            label: "Admin Cockpit",
            description: "Pindah ke dashboard operasional utama Ebrystore (/admin).",
            icon: ExternalLink,
            keywords: ["portal", "admin", "cockpit", "dashboard"],
            run: () => {
              closeAndReset();
              onSwitchPortal("admin", "/admin");
            },
          },
          {
            id: "portal:scale",
            group: "Pindah Portal",
            label: "Scale Produk & Economics",
            description: "Pindah ke portal metrik bisnis & economics (/as/scale).",
            icon: ExternalLink,
            keywords: ["portal", "scale", "profit", "economics"],
            run: () => {
              closeAndReset();
              onSwitchPortal("scale", "/as/scale");
            },
          },
          {
            id: "portal:ai",
            group: "Pindah Portal",
            label: "AI System Control Plane",
            description: "Pindah ke pusat kendali agen AI Web & Aplikasi (/as/ai).",
            icon: ExternalLink,
            keywords: ["portal", "ai", "agent", "aisystem", "9router"],
            run: () => {
              closeAndReset();
              onSwitchPortal("ai", "/as/ai");
            },
          },
          {
            id: "portal:studio",
            group: "Pindah Portal",
            label: "Studio Promosi",
            description: "Pindah ke workspace Studio Promosi & analitik (/see/studio).",
            icon: ExternalLink,
            keywords: ["portal", "studio", "promosi", "see"],
            run: () => {
              closeAndReset();
              onSwitchPortal("studio", "/see/studio");
            },
          },
        ]
      : [];

    const actionEntries: PaletteEntry[] = onToggleTheme
      ? [
          {
            id: "action:theme",
            group: "Aksi Cepat",
            label: isDark ? "Ubah ke Mode Terang" : "Ubah ke Mode Gelap",
            description: "Ganti skema warna tampilan Security Command Center.",
            icon: isDark ? Sun : Moon,
            keywords: ["tema", "theme", "dark", "light", "gelap", "terang"],
            run: () => {
              closeAndReset();
              onToggleTheme();
            },
          },
        ]
      : [];

    return [...navEntries, ...portalEntries, ...actionEntries];
  }, [badges, isDark, navigate, onOpenChange, onSwitchPortal, onToggleTheme]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (i) =>
        i.label.toLowerCase().includes(q) ||
        i.description.toLowerCase().includes(q) ||
        i.group.toLowerCase().includes(q) ||
        i.keywords.some((k) => k.toLowerCase().includes(q)),
    );
  }, [entries, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, open]);

  const grouped = useMemo(() => {
    const order: PaletteEntry["group"][] = ["Modul SOC", "Pindah Portal", "Aksi Cepat"];
    return order
      .map((group) => ({
        group,
        items: filtered.filter((e) => e.group === group),
      }))
      .filter((g) => g.items.length > 0);
  }, [filtered]);

  function handleInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (filtered.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => (i + 1) % filtered.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => (i - 1 + filtered.length) % filtered.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      filtered[activeIdx]?.run();
    }
  }

  let runningIndex = -1;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b border-border px-4 py-3 text-left">
          <DialogTitle className="font-display text-sm font-semibold">
            Navigasi Cepat Security Command Center
          </DialogTitle>
          <DialogDescription className="text-xs">
            Lompat ke modul pemantauan, portal internal, atau aksi cepat (Ctrl+K).
          </DialogDescription>
        </DialogHeader>
        <div className="border-b border-border p-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder="Cari modul, webhook, teras, rls, portal, atau tema..."
              aria-label="Cari modul atau aksi Security Command Center"
              aria-controls={listboxId}
              aria-activedescendant={filtered[activeIdx] ? `${listboxId}-${activeIdx}` : undefined}
              className="h-10 pl-9"
              autoFocus
            />
          </div>
        </div>
        <div id={listboxId} role="listbox" className="max-h-80 overflow-y-auto p-2">
          {grouped.length === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-muted-foreground">
              Tidak ada modul atau aksi yang cocok dengan &quot;{query}&quot;.
            </p>
          ) : (
            grouped.map((section) => (
              <div key={section.group} className="mb-2 last:mb-0">
                <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {section.group}
                </p>
                <ul className="space-y-0.5">
                  {section.items.map((item) => {
                    runningIndex += 1;
                    const idx = runningIndex;
                    const isSelected = idx === activeIdx;
                    const Icon = item.icon;
                    return (
                      <li key={item.id} role="option" aria-selected={isSelected} id={`${listboxId}-${idx}`}>
                        <button
                          type="button"
                          onMouseEnter={() => setActiveIdx(idx)}
                          onClick={item.run}
                          className={cn(
                            "soc-focus-ring flex min-h-11 w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
                            isSelected ? "bg-surface-selected text-foreground" : "hover:bg-muted",
                          )}
                        >
                          <span
                            className={cn(
                              "flex size-8 shrink-0 items-center justify-center rounded-md border",
                              isSelected
                                ? "border-primary/35 bg-primary/10 text-primary"
                                : "border-border bg-background text-muted-foreground",
                            )}
                          >
                            <Icon className="size-4" aria-hidden="true" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13px] font-semibold text-foreground">
                              {item.label}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {item.description}
                            </p>
                          </div>
                          {item.badge && item.badge > 0 ? (
                            <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-destructive px-1.5 text-[10.5px] font-bold tabular-nums text-destructive-foreground">
                              {item.badge > 99 ? "99+" : item.badge}
                            </span>
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/35 px-4 py-2 text-[11px] text-muted-foreground">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px]">
                ↑↓
              </kbd>{" "}
              Navigasi
            </span>
            <span>
              <kbd className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px]">
                Enter
              </kbd>{" "}
              Buka
            </span>
            <span>
              <kbd className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px]">
                Esc
              </kbd>{" "}
              Tutup
            </span>
          </div>
          <span className="tabular-nums">{filtered.length} hasil</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
