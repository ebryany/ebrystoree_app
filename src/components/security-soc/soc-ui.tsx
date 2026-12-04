import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Search } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ALL_SOC_NAV_ITEMS } from "@/lib/security-soc-nav";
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

export function SocSeverityBadge({ severity }: { severity: string }) {
  const s = severity.toUpperCase();
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold tracking-wide",
        s === "CRITICAL" && "border-destructive bg-destructive text-destructive-foreground",
        s === "HIGH" && "border-destructive/40 bg-destructive/15 text-destructive",
        s === "MEDIUM" &&
          "border-warning/40 bg-warning/15 text-warning-foreground dark:text-warning",
        (s === "LOW" || !["CRITICAL", "HIGH", "MEDIUM"].includes(s)) &&
          "border-border bg-muted text-muted-foreground",
      )}
    >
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
        "inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold",
        tone === "primary" && "border-primary/35 bg-primary/10 text-primary",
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

export function SocEmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-card px-6 py-10 text-center">
      <p className="font-display text-sm font-semibold text-foreground">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">{description}</p>
    </div>
  );
}

export function SocCommandPalette({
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
    if (!q) return ALL_SOC_NAV_ITEMS;
    return ALL_SOC_NAV_ITEMS.filter(
      (i) =>
        i.label.toLowerCase().includes(q) ||
        i.description.toLowerCase().includes(q) ||
        (i.keywords ?? []).some((k) => k.includes(q)),
    );
  }, [query]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg p-0">
        <DialogHeader className="border-b border-border px-4 py-3 text-left">
          <DialogTitle className="text-sm font-semibold">Navigasi Cepat Security Command Center</DialogTitle>
          <DialogDescription className="text-xs">
            Lompat ke modul pemantauan Ebrystore, Teras, Studio, DB, atau OWASP (Ctrl+K).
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
              placeholder="Cari: webhook, teras, rls, rate limit, owasp..."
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
                    className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  );
}
