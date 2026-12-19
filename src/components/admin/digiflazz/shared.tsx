import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy } from "@/components/icons/lucide-compat";

import { Badge } from "@/components/ui/badge";
import { DIGIFLAZZ_JOB_STATE_LABELS, type DigiflazzJobState } from "@/lib/digiflazz";
import { cn } from "@/lib/utils";

export const DIGIFLAZZ_TAB_KEYS = [
  "koneksi",
  "katalog",
  "proteksi",
  "antrean",
  "reseller",
  "sandbox",
  "webhook",
] as const;

export type DigiflazzTabKey = (typeof DIGIFLAZZ_TAB_KEYS)[number];

export function normalizeDigiflazzTab(raw: unknown): DigiflazzTabKey {
  if (typeof raw === "string" && (DIGIFLAZZ_TAB_KEYS as readonly string[]).includes(raw)) {
    return raw as DigiflazzTabKey;
  }
  return "koneksi";
}

export const DIGIFLAZZ_SELECT_CLASS =
  "h-11 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function formatRupiah(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "Rp0";
  try {
    const num = typeof value === "number" ? BigInt(Math.round(value)) : BigInt(value);
    const sign = num < 0n ? "-" : "";
    const abs = num < 0n ? -num : num;
    return `${sign}Rp${abs.toLocaleString("id-ID")}`;
  } catch {
    return "Rp0";
  }
}

export function formatDateTimeId(value: string | null | undefined): string {
  if (!value) return "Belum ada data";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Waktu tidak valid";
  return date.toLocaleString("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function parseFloatSafe(raw: string, fallback = 0): number {
  const normalized = raw.replace(",", ".").replace(/[^0-9.]/g, "");
  if (!normalized) return fallback;
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function parseIntSafe(raw: string, fallback = 0): number {
  const digits = raw.replace(/[^0-9]/g, "");
  if (!digits) return fallback;
  const parsed = Number.parseInt(digits, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function JobStateBadge({ state }: { state: DigiflazzJobState }) {
  const cls =
    state === "succeeded"
      ? "border-success/35 bg-success/10 text-success"
      : state === "failed_refunded"
        ? "border-destructive/35 bg-destructive/10 text-destructive"
        : state === "review"
          ? "border-warning/40 bg-warning/15 text-warning-foreground dark:text-warning"
          : "border-accent/35 bg-accent/10 text-accent";

  return (
    <Badge variant="outline" className={cn("font-medium", cls)}>
      {DIGIFLAZZ_JOB_STATE_LABELS[state] ?? state}
    </Badge>
  );
}

export function ProviderStatusBadge({ status }: { status: string | null | undefined }) {
  const norm = (status ?? "").trim().toLowerCase();
  const cls =
    norm === "sukses"
      ? "border-success/35 bg-success/10 text-success"
      : norm === "gagal"
        ? "border-destructive/35 bg-destructive/10 text-destructive"
        : "border-warning/40 bg-warning/15 text-warning-foreground dark:text-warning";

  return (
    <Badge variant="outline" className={cn("font-medium", cls)}>
      {status?.trim() || "Pending"}
    </Badge>
  );
}

let lastDigiflazzCopyAnnouncement = "";

/**
 * Tombol salin aksesibel mengikuti panduan modern-web-guidance `copy-button`:
 * - Tidak men-disable tombol selama status tampil (fokus keyboard & retry tetap aktif)
 * - Live region `role="status"` berada di luar `<button>`
 * - Deduplikasi pengumuman VoiceOver menggunakan `\u00A0`
 */
export function CopyInlineControl({
  value,
  label,
  className,
}: {
  value: string;
  label: string;
  className?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const [announcement, setAnnouncement] = useState("");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const report = (ok: boolean) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    let msg = ok ? "Disalin" : "Gagal menyalin";
    if (msg === lastDigiflazzCopyAnnouncement) msg += "\u00A0";
    lastDigiflazzCopyAnnouncement = msg;
    setState(ok ? "copied" : "failed");
    setAnnouncement(msg);
    timerRef.current = setTimeout(() => {
      setState("idle");
      setAnnouncement("");
    }, 2000);
  };

  const handleCopy = async () => {
    const text = value.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      report(true);
    } catch {
      report(false);
    }
  };

  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label={label}
        data-copied={state === "copied" ? "" : undefined}
        data-failed={state === "failed" ? "" : undefined}
        className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-md border border-border bg-card px-1.5 text-xs text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {state === "copied" ? (
          <Check className="size-3.5 text-success" aria-hidden="true" />
        ) : (
          <Copy className="size-3.5" aria-hidden="true" />
        )}
      </button>
      <span
        role="status"
        className={cn(
          "text-[11px] font-medium transition-opacity duration-150",
          state === "idle"
            ? "pointer-events-none opacity-0"
            : state === "copied"
              ? "text-success opacity-100"
              : "text-destructive opacity-100",
        )}
      >
        {announcement}
      </span>
    </span>
  );
}

/**
 * Pembungkus tabel responsif aksesibel (`tabIndex={0}` + `role="region"`),
 * menjaga navigasi keyboard horizontal dan zero overflow di layar kecil.
 */
export function ResponsiveTableWrap({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div
      tabIndex={0}
      role="region"
      aria-label={label}
      className="max-w-full overflow-x-auto rounded-xl border border-border/80 bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </div>
  );
}
