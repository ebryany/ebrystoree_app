import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, Loader2, X } from "@/components/icons/lucide-compat";
import { resolveNataHref } from "@/lib/natagamestore/types";

export type NataTone = "good" | "warning" | "bad" | "neutral";

const STATUS_MAP: Record<string, [string, NataTone]> = {
  // Status pembayaran
  paid: ["Lunas", "good"],
  waiting_payment: ["Menunggu bayar", "warning"],
  expired: ["Kedaluwarsa", "neutral"],
  cancelled: ["Dibatalkan", "neutral"],
  // Status pengiriman / fulfillment
  queued: ["Dalam antrean", "neutral"],
  dispatching: ["Sedang dikirim", "warning"],
  pending: ["Menunggu supplier", "warning"],
  succeeded: ["Terkirim", "good"],
  failed: ["Gagal", "bad"],
  review: ["Perlu ditinjau", "warning"],
  refunded: ["Dana kembali", "neutral"],
  // Status SKU / katalog
  ready: ["Siap dijual", "good"],
  cutoff: ["Jam cut-off", "warning"],
  low_deposit: ["Deposit tipis", "bad"],
  unavailable: ["Gangguan", "bad"],
  seller_off: ["Gangguan supplier", "bad"],
  buyer_off: ["Nonaktif", "neutral"],
  low_margin: ["Margin minus", "bad"],
  // Status refund & reward
  requested: ["Diajukan", "warning"],
  approved: ["Disetujui", "warning"],
  completed: ["Selesai", "good"],
  fulfilled: ["Dikirim", "good"],
  rejected: ["Ditolak", "bad"],
  // Status log & channel
  sent: ["Terkirim", "good"],
  skipped: ["Dilewati", "neutral"],
  matched: ["Cocok & lunas", "good"],
  // Status turnamen / livescore / rule
  open: ["Dibuka", "good"],
  ongoing: ["Berlangsung", "warning"],
  closed: ["Ditutup", "neutral"],
  live: ["LIVE", "bad"],
  upcoming: ["Mendatang", "neutral"],
  finished: ["Selesai", "good"],
  blacklist: ["Diblokir", "bad"],
  whitelist: ["VIP / Diizinkan", "good"],
};

export function NataAdminStatusBadge({
  value,
  label,
  tone,
}: {
  value?: string;
  label?: string;
  tone?: NataTone;
}) {
  const key = (value ?? "").trim().toLowerCase();
  const mapped = STATUS_MAP[key];
  const finalLabel = label ?? mapped?.[0] ?? (value || "Belum diketahui");
  const finalTone: NataTone = tone ?? mapped?.[1] ?? "neutral";
  return (
    <span className="na-badge" data-tone={finalTone}>
      <span aria-hidden className="na-badge-dot" />
      <span>{finalLabel}</span>
    </span>
  );
}

export function NataAdminBanner({
  tone,
  children,
  onDismiss,
}: {
  tone: NataTone;
  children: ReactNode;
  onDismiss?: () => void;
}) {
  const Icon =
    tone === "good"
      ? CheckCircle2
      : tone === "bad"
        ? AlertCircle
        : tone === "warning"
          ? AlertTriangle
          : Info;
  return (
    <div
      role={tone === "bad" || tone === "warning" ? "alert" : "status"}
      className="na-banner"
      data-tone={tone}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <Icon aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="min-w-0 font-semibold">{children}</div>
      </div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Tutup pemberitahuan"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-black/5"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}

export interface NataTabItem<K extends string = string> {
  key: K;
  label: string;
  count?: number;
}

/** Accessible single-row scrollable tablist (Modern Web Guidance: tabs). */
export function NataAdminTabs<K extends string>({
  items,
  activeKey,
  onChange,
  ariaLabel,
}: {
  items: ReadonlyArray<NataTabItem<K>>;
  activeKey: K;
  onChange: (key: K) => void;
  ariaLabel: string;
}) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const idx = items.findIndex((t) => t.key === activeKey);
    if (idx < 0) return;
    let nextIdx = idx;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % items.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + items.length) % items.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = items.length - 1;
    else return;

    e.preventDefault();
    const target = items[nextIdx];
    onChange(target.key);
    const btn = tabRefs.current[nextIdx];
    btn?.focus();
    btn?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className="na-tablist"
    >
      {items.map((item, idx) => {
        const selected = item.key === activeKey;
        return (
          <button
            key={item.key}
            ref={(el) => {
              tabRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={(e) => {
              onChange(item.key);
              e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
            }}
            className="na-tab"
          >
            <span>{item.label}</span>
            {typeof item.count === "number" ? (
              <span className="na-tab-count">{item.count}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** Navigasi sub-halaman horizontal satu baris memakai `<nav>` (bukan `role="tablist"` sesuai panduan MWG). */
export function NataAdminSubNav({
  items,
  activeKey,
  ariaLabel,
}: {
  items: ReadonlyArray<{ key: string; label: string; href: string }>;
  activeKey: string;
  ariaLabel: string;
}) {
  return (
    <nav aria-label={ariaLabel} className="na-tablist">
      {items.map((item) => {
        const isCurrent = item.key === activeKey;
        return (
          <a
            key={item.key}
            href={resolveNataHref(item.href)}
            aria-current={isCurrent ? "page" : undefined}
            className="na-tab"
          >
            {item.label}
          </a>
        );
      })}
    </nav>
  );
}

export interface NataMetricItem {
  label: string;
  value: string;
  hint?: string;
  tone?: NataTone;
}

export function NataAdminMetricStrip({ items }: { items: NataMetricItem[] }) {
  return (
    <section className="na-metric-strip" aria-label="Ringkasan angka utama">
      <dl className="na-metric-grid">
        {items.map((it) => (
          <div key={it.label} className="na-metric-item">
            <dt className="na-metric-label">{it.label}</dt>
            <dd className="na-metric-value" data-tone={it.tone}>
              {it.value}
            </dd>
            {it.hint ? <p className="na-metric-hint">{it.hint}</p> : null}
          </div>
        ))}
      </dl>
    </section>
  );
}

export function NataAdminStateBlock({
  kind,
  title,
  description,
  action,
}: {
  kind: "loading" | "empty" | "error" | "forbidden";
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div
      role={kind === "error" || kind === "forbidden" ? "alert" : "status"}
      className="nata-card flex flex-col items-center justify-center gap-2 px-6 py-10 text-center"
    >
      {kind === "loading" ? (
        <Loader2 aria-hidden className="h-5 w-5 animate-spin text-[var(--nata-accent)]" />
      ) : kind === "error" || kind === "forbidden" ? (
        <AlertCircle aria-hidden className="h-5 w-5 text-[var(--na-bad-ink)]" />
      ) : null}
      <p className="text-sm font-bold text-[var(--nata-text)]">{title}</p>
      {description ? (
        <p className="max-w-md text-xs text-[var(--nata-muted)]">{description}</p>
      ) : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

/** Dialog konfirmasi native `<dialog>` dengan `autoFocus` pada tombol aman Batal (MWG: dialog). */
export function NataAdminConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Ya, Lanjutkan",
  cancelLabel = "Batal",
  danger = true,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const handleClose = () => {
      dialog.returnValue = "";
      onCancel();
    };
    dialog.addEventListener("close", handleClose);
    return () => dialog.removeEventListener("close", handleClose);
  }, [onCancel]);

  return (
    <dialog
      ref={ref}
      className="nata-dialog"
      aria-labelledby={titleId}
      aria-describedby={descId}
    >
      <div className="space-y-4 p-5">
        <div className="space-y-1.5">
          <h2 id={titleId} className="text-base font-extrabold text-[var(--nata-text)]">
            {title}
          </h2>
          <p id={descId} className="text-xs leading-relaxed text-[var(--nata-muted)]">
            {description}
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--nata-border)] pt-4">
          <button
            type="button"
            autoFocus
            disabled={busy}
            onClick={onCancel}
            className="nata-btn-secondary !text-xs"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onConfirm()}
            className={danger ? "nata-btn-danger !text-xs" : "nata-btn-primary !text-xs"}
          >
            {busy ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> : null}
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}

/** Wrapper field form aksesibel yang memastikan `<label htmlFor>` selalu terhubung ke input. */
export function NataAdminField({
  label,
  hint,
  required,
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  children: (props: { id: string; describedBy?: string }) => ReactNode;
}) {
  const id = useId();
  const hintId = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-bold text-[var(--nata-text)]">
        {label}
        {required ? (
          <span aria-hidden="true" className="ml-0.5 text-[var(--nata-rose)]">
            *
          </span>
        ) : null}
      </label>
      {hint ? (
        <p id={hintId} className="text-[11px] leading-snug text-[var(--nata-muted)]">
          {hint}
        </p>
      ) : null}
      {children({ id, describedBy: hint ? hintId : undefined })}
    </div>
  );
}
