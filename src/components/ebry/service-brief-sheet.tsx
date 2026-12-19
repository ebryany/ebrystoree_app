import { useEffect, useId, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Briefcase, Loader2, ShieldCheck, X } from "@/components/icons/lucide-compat";

import {
  BANTUAN_TUGAS_CATEGORIES,
  createServiceBrief,
} from "@/lib/service-offers.functions";
import { cn } from "@/lib/utils";

export function ServiceBriefSheet({
  open,
  onOpenChange,
  providerType = "platform",
  storeId = null,
  storeName = null,
  marketplaceServiceId = null,
  inquiryId = null,
  defaultCategory = "proposal",
  defaultTitle = "",
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  providerType?: "platform" | "seller";
  storeId?: string | null;
  storeName?: string | null;
  marketplaceServiceId?: string | null;
  inquiryId?: string | null;
  defaultCategory?: string;
  defaultTitle?: string;
  onCreated?: (res: { id: string; offerNumber: string }) => void;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const submitBrief = useServerFn(createServiceBrief);
  const [categorySlug, setCategorySlug] = useState(defaultCategory);
  const [title, setTitle] = useState(defaultTitle);
  const [briefDescription, setBriefDescription] = useState("");
  const [budgetText, setBudgetText] = useState("");
  const [deadlineDate, setDeadlineDate] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setCategorySlug(defaultCategory);
      if (defaultTitle) setTitle(defaultTitle);
    }
  }, [open, defaultCategory, defaultTitle]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = "";
      onOpenChange(false);
    };
    dialog.addEventListener("close", handleClose);

    // Fallback light-dismiss untuk browser tanpa HTMLDialogElement.prototype.closedBy (Safari)
    let cleanupOutside: (() => void) | undefined;
    if (
      typeof HTMLDialogElement !== "undefined" &&
      !("closedBy" in HTMLDialogElement.prototype)
    ) {
      const outside = (e: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        );
      };
      let pressedOutside = false;
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = outside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && outside(e) && dialog.open) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener("pointerdown", onPointerDown);
      dialog.addEventListener("pointerup", onPointerUp);
      cleanupOutside = () => {
        dialog.removeEventListener("pointerdown", onPointerDown);
        dialog.removeEventListener("pointerup", onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
      cleanupOutside?.();
    };
  }, [onOpenChange]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (title.trim().length < 3) {
      toast.error("Tulis judul kebutuhan minimal 3 karakter.");
      return;
    }
    if (briefDescription.trim().length < 10) {
      toast.error("Jelaskan detail kebutuhan minimal 10 karakter agar estimasi akurat.");
      return;
    }

    const digits = budgetText.replace(/[^\d]/g, "");
    const budgetEstimate = digits ? Number(digits) : null;
    if (budgetEstimate !== null && budgetEstimate < 10_000) {
      toast.error("Estimasi anggaran minimal Rp 10.000 atau kosongkan saja.");
      return;
    }

    const requestedDeadlineAt = deadlineDate
      ? new Date(`${deadlineDate}T23:59:00+07:00`).toISOString()
      : null;

    setSubmitting(true);
    try {
      const res = await submitBrief({
        data: {
          providerType,
          title: title.trim(),
          categorySlug,
          briefDescription: briefDescription.trim(),
          storeId: providerType === "seller" ? storeId : null,
          marketplaceServiceId: providerType === "seller" ? marketplaceServiceId : null,
          inquiryId: inquiryId ?? null,
          requestedDeadlineAt,
          budgetEstimate,
        },
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Brief ${res.offerNumber} terkirim. Tunggu penawaran harga sebelum membayar.`);
      setTitle("");
      setBriefDescription("");
      setBudgetText("");
      setDeadlineDate("");
      onOpenChange(false);
      onCreated?.({ id: res.id, offerNumber: res.offerNumber });
    } catch {
      toast.error("Gagal mengirim brief. Pastikan kamu sudah masuk akun.");
    } finally {
      setSubmitting(false);
    }
  }

  const fieldCls =
    "min-h-11 w-full rounded-xl border border-[var(--home-border-strong,var(--color-border))] bg-[var(--home-bg,var(--color-background))] px-3.5 py-2.5 text-base text-[var(--home-ink,var(--color-foreground))] placeholder:text-[var(--home-ink-muted,var(--color-muted-foreground))] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:text-sm";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="hp-dialog"
      {...({ closedby: "any" } as Record<string, string>)}
    >
      <div className="flex items-start justify-between gap-4 border-b border-[var(--home-border,var(--color-border))] bg-[var(--home-bg-subtle,var(--color-surface))] px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <h1
            id={titleId}
            className="flex items-center gap-2 font-display text-lg font-semibold tracking-[-0.025em] text-[var(--home-ink,var(--color-foreground))]"
          >
            <Briefcase
              className="size-4 shrink-0 text-[var(--home-accent-text,var(--color-primary))]"
              aria-hidden="true"
            />
            <span className="min-w-0 break-words">
              {providerType === "seller"
                ? `Ajukan Brief ke ${storeName ?? "Seller"}`
                : "Ajukan Brief Bantuan Tugas & Proyek"}
            </span>
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-[var(--home-ink-muted,var(--color-muted-foreground))]">
            Gratis konsultasi (Rp0 di awal). Tim akan mengirim penawaran harga resmi beserta opsi{" "}
            <strong className="font-semibold text-[var(--home-ink,var(--color-foreground))]">
              DP 50% + Pelunasan 50%
            </strong>{" "}
            lewat QRIS atau Saldo Ebrystore.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          aria-label="Tutup formulir brief"
          className="grid size-11 shrink-0 place-items-center rounded-full border border-[var(--home-border-strong,var(--color-border))] text-[var(--home-ink-muted,var(--color-muted-foreground))] transition-colors hover:bg-[var(--home-control-secondary,var(--color-secondary))] hover:text-[var(--home-ink,var(--color-foreground))] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
          {providerType === "platform" ? (
            <fieldset className="space-y-2 border-0 p-0">
              <legend className="text-xs font-semibold text-[var(--home-ink,var(--color-foreground))] sm:text-sm">
                Jenis layanan
              </legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {BANTUAN_TUGAS_CATEGORIES.map((cat) => {
                  const active = categorySlug === cat.slug;
                  return (
                    <button
                      key={cat.slug}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setCategorySlug(cat.slug)}
                      className={cn(
                        "min-h-11 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                        active
                          ? "border-[var(--home-ink,var(--color-foreground))] bg-[var(--home-ink,var(--color-foreground))] text-[var(--home-bg,var(--color-background))]"
                          : "border-[var(--home-border-strong,var(--color-border))] bg-transparent text-[var(--home-ink,var(--color-foreground))] hover:bg-[var(--home-control-secondary,var(--color-secondary))]",
                      )}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ) : null}

          <div className="space-y-1.5">
            <label
              htmlFor="brief-title"
              className="block text-xs font-semibold text-[var(--home-ink,var(--color-foreground))] sm:text-sm"
            >
              Judul tugas atau proyek
            </label>
            <input
              id="brief-title"
              name="title"
              type="text"
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={160}
              placeholder="Contoh: Proposal Skripsi Sistem Informasi / Web Company Profile"
              required
              className={fieldCls}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="brief-desc"
              className="block text-xs font-semibold text-[var(--home-ink,var(--color-foreground))] sm:text-sm"
            >
              Detail kebutuhan & ruang lingkup
            </label>
            <textarea
              id="brief-desc"
              name="brief_description"
              value={briefDescription}
              onChange={(e) => setBriefDescription(e.target.value)}
              rows={4}
              maxLength={5000}
              placeholder="Ceritakan spesifikasi, jumlah halaman/fitur, format keluaran, dan panduan khusus jika ada..."
              required
              className={cn(fieldCls, "min-h-28 resize-y")}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="brief-deadline"
                className="block text-xs font-semibold text-[var(--home-ink,var(--color-foreground))] sm:text-sm"
              >
                Target selesai (opsional)
              </label>
              <input
                id="brief-deadline"
                name="requested_deadline_at"
                type="date"
                value={deadlineDate}
                onChange={(e) => setDeadlineDate(e.target.value)}
                className={fieldCls}
              />
            </div>
            <div className="space-y-1.5">
              <label
                htmlFor="brief-budget"
                className="block text-xs font-semibold text-[var(--home-ink,var(--color-foreground))] sm:text-sm"
              >
                Kisaran budget Rp (opsional)
              </label>
              <input
                id="brief-budget"
                name="budget_estimate"
                type="text"
                inputMode="numeric"
                value={budgetText}
                onChange={(e) => setBudgetText(e.target.value.replace(/[^\d]/g, ""))}
                placeholder="Contoh: 250000"
                className={fieldCls}
              />
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-[var(--home-border,var(--color-border))] bg-[var(--home-bg-subtle,var(--color-surface))] p-3.5 text-xs text-[var(--home-ink-muted,var(--color-muted-foreground))]">
            <ShieldCheck
              className="mt-0.5 size-4 shrink-0 text-[var(--home-accent-text,var(--color-primary))]"
              aria-hidden="true"
            />
            <p className="leading-relaxed">
              Dana DP 50% ditahan aman di Escrow Ebrystore. Kamu dapat mengecek pratinjau & meminta
              revisi sebelum membayar pelunasan 50% untuk membuka berkas final.
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-[var(--home-border,var(--color-border))] bg-[var(--home-surface,var(--color-card))] px-5 py-4 sm:px-6">
          <button
            type="button"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
            className="inline-flex min-h-11 items-center justify-center rounded-full border border-[var(--home-border-strong,var(--color-border))] bg-transparent px-5 text-sm font-semibold text-[var(--home-ink,var(--color-foreground))] transition-colors hover:bg-[var(--home-control-secondary,var(--color-secondary))] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[var(--home-accent,var(--color-primary))] px-5 text-sm font-semibold text-[var(--home-accent-ink,var(--color-primary-foreground))] transition-colors hover:bg-[var(--home-accent-hover,var(--color-primary))] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {submitting ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>Mengirim...</span>
              </>
            ) : (
              <span>Kirim Brief Gratis</span>
            )}
          </button>
        </div>
      </form>
    </dialog>
  );
}
