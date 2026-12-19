import { useEffect, useId, useRef, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, ShieldAlert } from "@/components/icons/lucide-compat";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Dialog konfirmasi modal berbasis elemen native `<dialog>` + `showModal()`.
 * Mengikuti panduan Modern Web Guidance (`dialog`):
 * - Tanpa `role="dialog"` / `aria-modal` redundan (disediakan native oleh modal dialog).
 * - Fokus awal (`autoFocus`) pada tombol aman ("Batal") untuk aksi berisiko.
 * - Mereset `dialog.returnValue = ""` pada setiap event `close`.
 * - CSS `overscroll-behavior: contain` mencegah scroll halaman di belakang modal.
 */
export function AiConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = "Batal",
  destructive = false,
  busy = false,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    const handleClose = () => {
      const value = el.returnValue;
      el.returnValue = "";
      if (value === "confirm") {
        onConfirm();
      } else {
        onClose();
      }
    };
    el.addEventListener("close", handleClose);
    return () => el.removeEventListener("close", handleClose);
  }, [onClose, onConfirm]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descId}
      className="m-auto w-[min(92vw,460px)] rounded-xl border border-border bg-card p-6 text-card-foreground shadow-lg backdrop:bg-black/60 backdrop:overscroll-contain [&:modal]:overscroll-contain"
    >
      <h1 id={titleId} className="text-base font-semibold text-foreground">
        {title}
      </h1>
      <p id={descId} className="mt-2 text-sm leading-relaxed text-muted-foreground">
        {description}
      </p>
      <form method="dialog" className="mt-5 flex flex-wrap justify-end gap-2">
        <Button type="submit" value="cancel" variant="outline" autoFocus disabled={busy} className="min-h-11">
          {cancelLabel}
        </Button>
        <Button
          type="submit"
          value="confirm"
          variant={destructive ? "destructive" : "default"}
          disabled={busy}
          className="min-h-11"
        >
          {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" /> : null}
          {confirmLabel}
        </Button>
      </form>
    </dialog>
  );
}

/**
 * Kontainer tabel aksesibel mengikuti panduan Modern Web Guidance (`responsive-table`):
 * - `role="region"` + `tabIndex={0}` + `aria-labelledby` agar pengguna keyboard dapat menggulir tabel.
 */
export function AiTableRegion({
  captionId,
  caption,
  children,
  className,
}: {
  captionId: string;
  caption: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      tabIndex={0}
      role="region"
      aria-labelledby={captionId}
      className={cn(
        "max-h-[540px] w-full overflow-auto rounded-xl border border-border bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        className,
      )}
    >
      <table className="w-full border-separate border-spacing-0 text-left text-sm">
        <caption id={captionId} className="sr-only">
          {caption}
        </caption>
        {children}
      </table>
    </div>
  );
}

export function AiStatusBadge({
  tone,
  label,
}: {
  tone: "ok" | "warn" | "danger" | "neutral";
  label: string;
}) {
  const styles =
    tone === "ok"
      ? "border-emerald-700/30 bg-emerald-50 text-emerald-900 dark:border-emerald-400/30 dark:bg-emerald-950/60 dark:text-emerald-200"
      : tone === "warn"
        ? "border-amber-700/30 bg-amber-50 text-amber-950 dark:border-amber-400/30 dark:bg-amber-950/60 dark:text-amber-200"
        : tone === "danger"
          ? "border-red-700/30 bg-red-50 text-red-900 dark:border-red-400/30 dark:bg-red-950/60 dark:text-red-200"
          : "border-border bg-muted text-foreground";
  const Icon =
    tone === "ok"
      ? CheckCircle2
      : tone === "danger"
        ? ShieldAlert
        : tone === "warn"
          ? AlertTriangle
          : Info;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium",
        styles,
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function AiStateBanner({
  tone,
  title,
  detail,
  action,
}: {
  tone: "loading" | "empty" | "error" | "warn";
  title: string;
  detail: string;
  action?: ReactNode;
}) {
  const toneClass =
    tone === "error"
      ? "border-red-700/30 bg-red-50/70 text-red-950 dark:border-red-400/30 dark:bg-red-950/40 dark:text-red-100"
      : tone === "warn"
        ? "border-amber-700/30 bg-amber-50/70 text-amber-950 dark:border-amber-400/30 dark:bg-amber-950/40 dark:text-amber-100"
        : "border-border bg-card text-foreground";

  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn("flex flex-col gap-3 rounded-xl border p-5 sm:flex-row sm:items-center sm:justify-between", toneClass)}
    >
      <div className="flex items-start gap-3">
        {tone === "loading" ? (
          <Loader2 className="mt-0.5 size-5 shrink-0 animate-spin text-primary" aria-hidden="true" />
        ) : tone === "error" ? (
          <ShieldAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        ) : tone === "warn" ? (
          <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        ) : (
          <Info className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        )}
        <div>
          <p className="text-sm font-semibold">{title}</p>
          <p className="mt-0.5 text-xs leading-relaxed opacity-85">{detail}</p>
        </div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
