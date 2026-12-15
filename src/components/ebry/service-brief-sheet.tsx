import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Briefcase, Loader2, ShieldCheck } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  BANTUAN_TUGAS_CATEGORIES,
  createServiceBrief,
} from "@/lib/service-offers.functions";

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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto p-0">
        <DialogHeader className="border-b border-border/80 bg-surface/50 px-5 py-4 text-left">
          <DialogTitle className="flex items-center gap-2 font-display text-lg">
            <Briefcase className="size-4 text-primary" aria-hidden="true" />
            {providerType === "seller"
              ? `Ajukan Brief ke ${storeName ?? "Seller"}`
              : "Ajukan Brief Bantuan Tugas & Proyek"}
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            Gratis konsultasi (Rp0 di awal). Tim akan mengirim penawaran harga resmi beserta opsi{" "}
            <strong className="text-foreground">DP 50% + Pelunasan 50%</strong> lewat QRIS atau
            Saldo Ebrystore.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 px-5 py-4">
          {providerType === "platform" ? (
            <div className="space-y-2">
              <Label>Jenis layanan</Label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {BANTUAN_TUGAS_CATEGORIES.map((cat) => {
                  const active = categorySlug === cat.slug;
                  return (
                    <button
                      key={cat.slug}
                      type="button"
                      onClick={() => setCategorySlug(cat.slug)}
                      className={`min-h-10 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                        active
                          ? "border-foreground bg-foreground text-background"
                          : "border-border bg-card text-foreground hover:bg-surface"
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="brief-title">Judul tugas atau proyek</Label>
            <Input
              id="brief-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={160}
              placeholder="Contoh: Proposal Skripsi Sistem Informasi / Web Company Profile"
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="brief-desc">Detail kebutuhan & ruang lingkup</Label>
            <Textarea
              id="brief-desc"
              value={briefDescription}
              onChange={(e) => setBriefDescription(e.target.value)}
              rows={4}
              maxLength={5000}
              placeholder="Ceritakan spesifikasi, jumlah halaman/fitur, format keluaran, dan panduan khusus jika ada..."
              required
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="brief-deadline">Target selesai (opsional)</Label>
              <Input
                id="brief-deadline"
                type="date"
                value={deadlineDate}
                onChange={(e) => setDeadlineDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="brief-budget">Kisaran budget Rp (opsional)</Label>
              <Input
                id="brief-budget"
                inputMode="numeric"
                value={budgetText}
                onChange={(e) => setBudgetText(e.target.value.replace(/[^\d]/g, ""))}
                placeholder="Contoh: 250000"
              />
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-border/80 bg-surface/60 p-3 text-xs text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <p className="leading-relaxed">
              Dana DP 50% ditahan aman di Escrow Ebrystore. Kamu dapat mengecek pratinjau & meminta
              revisi sebelum membayar pelunasan 50% untuk membuka berkas final.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-border/70 pt-3">
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
              className="min-h-11"
            >
              Batal
            </Button>
            <Button type="submit" disabled={submitting} className="min-h-11">
              {submitting ? (
                <>
                  <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
                  Mengirim...
                </>
              ) : (
                "Kirim Brief Gratis"
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
