import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AlertCircle, AlertTriangle, Loader2, X } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Dialog konfirmasi native `<dialog>` sesuai panduan modern-web-guidance (`dialog`):
 * - Menggunakan `showModal()`, `aria-labelledby`, tanpa `role="dialog"` / `aria-modal` duplikat.
 * - Tombol Batal (aksi aman) diprioritaskan fokus awal (`autoFocus`).
 * - Mereset `dialog.returnValue = ""` saat ditutup agar tidak membawa nilai lama.
 * - Tidak mengunci scroll `body` dengan `overflow: hidden`; memakai `overscroll-behavior: contain`.
 */
export function SocialConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  destructive = true,
  requireReason = true,
  reasonLabel = "Alasan tindakan (dicatat di Audit Log)",
  reasonPlaceholder = "Tuliskan alasan singkat dan jelas...",
  minReasonLength = 6,
  pending = false,
  extraFields,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  minReasonLength?: number;
  pending?: boolean;
  extraFields?: ReactNode;
  onConfirm: (reason: string) => void | Promise<void>;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const reasonId = useId();
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [liveMsg, setLiveMsg] = useState("");

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open) {
      setReason("");
      setTouched(false);
      setSubmitted(false);
      setLiveMsg("");
      if (!el.open) {
        try {
          el.showModal();
        } catch {
          /* fallback aman bila sudah terbuka */
        }
      }
    } else if (el.open) {
      el.close();
    }
  }, [open]);

  const reasonError =
    requireReason && (touched || submitted) && reason.trim().length < minReasonLength
      ? `Alasan wajib diisi minimal ${minReasonLength} karakter.`
      : "";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setTouched(true);
    if (requireReason && reason.trim().length < minReasonLength) {
      setLiveMsg(`Alasan wajib diisi minimal ${minReasonLength} karakter.`);
      document.getElementById(reasonId)?.focus();
      return;
    }
    setLiveMsg("");
    await onConfirm(reason.trim());
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={(e) => {
        e.currentTarget.returnValue = "";
        onOpenChange(false);
      }}
      className="m-auto w-[min(92vw,460px)] rounded-2xl border border-border bg-card p-0 text-foreground shadow-xl backdrop:bg-slate-950/50"
    >
      <div className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 id={titleId} className="font-display text-base font-bold text-foreground">
              {title}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{description}</p>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Tutup dialog"
            className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div aria-live="polite" className="sr-only">
          {liveMsg}
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-3.5">
          {extraFields}

          {requireReason ? (
            <div>
              <label htmlFor={reasonId} className="block text-xs font-semibold text-foreground">
                {reasonLabel}
              </label>
              <p id={`${reasonId}-hint`} className="mt-0.5 text-[11px] text-muted-foreground">
                Minimal {minReasonLength} karakter. Seluruh keputusan Super Admin tercatat permanen.
              </p>
              <textarea
                id={reasonId}
                rows={3}
                required
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                onBlur={() => setTouched(true)}
                placeholder={reasonPlaceholder}
                aria-invalid={reasonError ? "true" : "false"}
                aria-describedby={
                  reasonError ? `${reasonId}-hint ${reasonId}-err` : `${reasonId}-hint`
                }
                className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive"
              />
              {reasonError ? (
                <p
                  id={`${reasonId}-err`}
                  className="mt-1 flex items-center gap-1 text-xs text-destructive"
                >
                  <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{reasonError}</span>
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              autoFocus
              disabled={pending}
              onClick={() => onOpenChange(false)}
              className="inline-flex min-h-10 items-center rounded-xl border border-border bg-background px-4 text-xs font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={pending}
              className={cn(
                "inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                destructive
                  ? "bg-destructive text-destructive-foreground"
                  : "bg-primary text-primary-foreground",
              )}
            >
              {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
              <span>{confirmLabel}</span>
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}

/**
 * Pembungkus tabel data yang dapat digulir oleh pengguna keyboard (`tabIndex={0}`,
 * `role="region"`, `aria-labelledby`) sesuai panduan `responsive-table`.
 */
export function SocialTableRegion({
  captionId,
  children,
  className,
}: {
  captionId: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      tabIndex={0}
      role="region"
      aria-labelledby={captionId}
      className={cn(
        "max-w-full overflow-x-auto rounded-xl border border-border bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function SocialMigrationBanner({ pending }: { pending?: boolean }) {
  if (!pending) return null;
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-xl border border-amber-300/80 bg-amber-50/80 px-4 py-3 text-xs text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-100"
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
      <div className="min-w-0 leading-relaxed">
        <p className="font-semibold">
          Migrasi skema tata kelola sosial belum diterapkan ke database.
        </p>
        <p className="mt-0.5 opacity-90">
          Beberapa fitur baru (status antrean laporan, verifikasi Centang Biru, sanksi sosial, dan
          aturan blokir) membutuhkan penerapan file{" "}
          <code className="rounded bg-amber-200/70 px-1 py-0.5 font-mono text-[11px] dark:bg-amber-900/60">
            supabase/migrations/20261202100000_social_super_admin_governance.sql
          </code>
          .
        </p>
      </div>
    </div>
  );
}

export function SocialPageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 border-b border-border/80 pb-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
          {title}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function SocialStatCell({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "default" | "danger" | "warning" | "primary";
}) {
  return (
    <div className="px-4 py-3.5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-1 font-display text-2xl font-bold tracking-tight tabular-nums",
          tone === "danger"
            ? "text-destructive"
            : tone === "warning"
              ? "text-amber-600 dark:text-amber-400"
              : tone === "primary"
                ? "text-primary"
                : "text-foreground",
        )}
      >
        {value}
      </p>
      {hint ? <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function formatAdminDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatBytesCompact(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}
