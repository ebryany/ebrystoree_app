import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Send,
  ShieldCheck,
} from "@/components/icons/lucide-compat";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatRupiah } from "@/lib/format";
import {
  respondServiceOffer,
  sendServiceOffer,
  type ServiceOfferDTO,
  type ServiceOfferPaymentScheme,
} from "@/lib/service-offers.functions";

const OFFER_STATUS_BADGE: Record<ServiceOfferDTO["status"], { label: string; cls: string }> = {
  brief_submitted: {
    label: "Menunggu Penawaran",
    cls: "border-border bg-muted text-foreground",
  },
  offer_sent: {
    label: "Penawaran Siap Ditinjau",
    cls: "border-primary/35 bg-primary/10 text-primary",
  },
  offer_rejected: {
    label: "Minta Penyesuaian",
    cls: "border-warning/40 bg-warning/15 text-warning-foreground dark:text-warning",
  },
  accepted: {
    label: "Deal Disetujui",
    cls: "border-[#16A34A]/30 bg-[#16A34A]/10 text-[#15803D] dark:text-[#4ADE80]",
  },
  expired: {
    label: "Kedaluwarsa",
    cls: "border-border bg-muted/60 text-muted-foreground",
  },
  cancelled: {
    label: "Dibatalkan",
    cls: "border-destructive/30 bg-destructive/10 text-destructive",
  },
};

export function ServiceOfferCard({
  offer,
  role,
  onUpdated,
  onAcceptedOrder,
}: {
  offer: ServiceOfferDTO;
  role: "buyer" | "provider";
  onUpdated: () => void | Promise<void>;
  onAcceptedOrder?: (orderId: string) => void;
}) {
  const respondFn = useServerFn(respondServiceOffer);
  const sendQuoteFn = useServerFn(sendServiceOffer);

  const [busy, setBusy] = useState(false);
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [rejectNote, setRejectNote] = useState("");

  // Form kirim penawaran untuk role === "provider"
  const [showQuoteForm, setShowQuoteForm] = useState(false);
  const [totalText, setTotalText] = useState(
    offer.quoted_total
      ? String(offer.quoted_total)
      : offer.budget_estimate
        ? String(offer.budget_estimate)
        : "",
  );
  const [scheme, setScheme] = useState<ServiceOfferPaymentScheme>(offer.payment_scheme);
  const [dpPercent, setDpPercent] = useState(String(offer.dp_percent || 50));
  const [days, setDays] = useState(String(offer.estimated_days || 3));
  const [revisions, setRevisions] = useState(String(offer.revision_limit ?? 2));
  const [scope, setScope] = useState(
    typeof offer.agreement?.scope === "string" ? offer.agreement.scope : offer.brief_description,
  );
  const [offerNote, setOfferNote] = useState(offer.offer_note ?? "");

  const badge = OFFER_STATUS_BADGE[offer.status] ?? OFFER_STATUS_BADGE.brief_submitted;
  const hasSplit = Boolean(offer.final_amount && offer.final_amount > 0);

  async function handleAccept() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await respondFn({
        data: {
          offerId: offer.id,
          accept: true,
          idempotencyKey: `accept-offer-${offer.id}`,
        },
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        hasSplit
          ? `Deal disetujui! Lanjutkan bayar DP ${offer.dp_percent}% lewat QRIS atau Saldo.`
          : "Deal disetujui! Lanjutkan pembayaran pesanan.",
      );
      await onUpdated();
      if (res.orderId && onAcceptedOrder) onAcceptedOrder(res.orderId);
    } finally {
      setBusy(false);
    }
  }

  async function handleReject() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await respondFn({
        data: {
          offerId: offer.id,
          accept: false,
          rejectReason: rejectNote.trim() || undefined,
        },
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.info("Catatan penyesuaian dikirim ke penyedia jasa.");
      setShowRejectBox(false);
      setRejectNote("");
      await onUpdated();
    } finally {
      setBusy(false);
    }
  }

  async function handleSendOffer(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const total = Number(totalText.replace(/[^\d]/g, ""));
    if (!Number.isFinite(total) || total < 10_000) {
      toast.error("Total penawaran minimal Rp 10.000.");
      return;
    }
    const pct = scheme === "full" ? 100 : scheme === "dp_50_50" ? 50 : Number(dpPercent) || 50;
    setBusy(true);
    try {
      const res = await sendQuoteFn({
        data: {
          offerId: offer.id,
          quotedTotal: total,
          paymentScheme: scheme,
          dpPercent: Math.min(100, Math.max(10, pct)),
          estimatedDays: Math.min(180, Math.max(1, Number(days) || 3)),
          revisionLimit: Math.min(20, Math.max(0, Number(revisions) || 2)),
          scope: scope.trim() || undefined,
          offerNote: offerNote.trim() || undefined,
        },
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Penawaran resmi terkirim ke klien.");
      setShowQuoteForm(false);
      await onUpdated();
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="rounded-2xl border border-border/90 bg-card p-4 shadow-[var(--elev-1)] sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="font-mono font-semibold text-foreground">{offer.offer_number}</span>
            <span>·</span>
            <span>
              {offer.provider_type === "platform"
                ? "Bantuan Tugas Resmi Ebrystore"
                : offer.store_name || "Seller Marketplace"}
            </span>
          </div>
          <h3 className="mt-1 font-display text-base font-semibold text-foreground sm:text-lg">
            {offer.title}
          </h3>
        </div>
        <span
          className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${badge.cls}`}
        >
          {badge.label}
        </span>
      </div>

      <p className="mt-2.5 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
        {offer.brief_description}
      </p>

      {offer.quoted_total != null ? (
        <div className="mt-4 rounded-xl border border-border/80 bg-surface/60 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Total kesepakatan</p>
              <p className="font-display text-xl font-bold tabular-nums text-foreground">
                {formatRupiah(offer.quoted_total)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              {offer.estimated_days ? (
                <span className="inline-flex items-center gap-1">
                  <CalendarClock className="size-3.5" aria-hidden="true" />
                  {offer.estimated_days} hari kerja
                </span>
              ) : null}
              <span className="inline-flex items-center gap-1">
                <RotateCcw className="size-3.5" aria-hidden="true" />
                {offer.revision_limit}x revisi
              </span>
            </div>
          </div>

          {hasSplit && offer.dp_amount != null && offer.final_amount != null ? (
            <div className="mt-3 grid gap-2 border-t border-border/70 pt-3 sm:grid-cols-2">
              <div className="rounded-lg border border-border/80 bg-card px-3 py-2">
                <p className="text-[11px] font-medium text-muted-foreground">
                  Termin 1 · DP {offer.dp_percent}% (Mulai Pengerjaan)
                </p>
                <p className="mt-0.5 font-display text-sm font-bold tabular-nums text-foreground">
                  {formatRupiah(offer.dp_amount)}
                </p>
              </div>
              <div className="rounded-lg border border-border/80 bg-card px-3 py-2">
                <p className="text-[11px] font-medium text-muted-foreground">
                  Termin 2 · Pelunasan {100 - offer.dp_percent}% (Buka File Final)
                </p>
                <p className="mt-0.5 font-display text-sm font-bold tabular-nums text-foreground">
                  {formatRupiah(offer.final_amount)}
                </p>
              </div>
            </div>
          ) : null}

          {offer.offer_note ? (
            <p className="mt-2.5 text-xs text-muted-foreground">
              <strong className="text-foreground">Catatan penyedia:</strong> {offer.offer_note}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-dashed border-border bg-surface/40 px-3.5 py-2.5 text-xs text-muted-foreground">
          <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>
            Belum ada tagihan. Kamu baru membayar setelah menyetujui penawaran resmi dari penyedia.
          </span>
        </div>
      )}

      {/* Aksi Pembeli */}
      {role === "buyer" && offer.status === "offer_sent" ? (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              type="button"
              disabled={busy}
              onClick={() => void handleAccept()}
              className="min-h-11 gap-1.5"
            >
              {busy ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="size-4" aria-hidden="true" />
              )}
              {hasSplit && offer.dp_amount
                ? `Setuju & Bayar DP ${formatRupiah(offer.dp_amount)}`
                : "Setuju & Lanjut Bayar"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setShowRejectBox((v) => !v)}
              className="min-h-11"
            >
              Minta penyesuaian
            </Button>
          </div>

          {showRejectBox ? (
            <div className="space-y-2 rounded-xl border border-border bg-surface/50 p-3">
              <Label htmlFor={`reject-${offer.id}`} className="text-xs">
                Catatan negosiasi (harga, durasi, atau ruang lingkup)
              </Label>
              <Textarea
                id={`reject-${offer.id}`}
                rows={2}
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
                placeholder="Contoh: Bisa dipercepat 2 hari atau total di kisaran Rp 200.000?"
              />
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void handleReject()}
                className="min-h-10"
              >
                Kirim catatan penyesuaian
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {offer.order_id ? (
        <div className="mt-4">
          <Button asChild variant="outline" className="min-h-11 gap-1.5">
            <Link to="/dashboard/pesanan/$id" params={{ id: offer.order_id }}>
              <span>Buka Pesanan & Pembayaran</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      ) : null}

      {/* Aksi Penyedia (Seller / Admin) */}
      {role === "provider" &&
      ["brief_submitted", "offer_sent", "offer_rejected"].includes(offer.status) ? (
        <div className="mt-4">
          {!showQuoteForm ? (
            <Button
              type="button"
              onClick={() => setShowQuoteForm(true)}
              className="min-h-11 gap-1.5"
            >
              <Send className="size-4" aria-hidden="true" />
              {offer.status === "brief_submitted"
                ? "Kirim Penawaran Harga & DP"
                : "Perbarui Penawaran"}
            </Button>
          ) : (
            <form
              onSubmit={(e) => void handleSendOffer(e)}
              className="space-y-3 rounded-xl border border-border bg-surface/60 p-4"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor={`total-${offer.id}`}>Total harga (Rp)</Label>
                  <Input
                    id={`total-${offer.id}`}
                    inputMode="numeric"
                    value={totalText}
                    onChange={(e) => setTotalText(e.target.value.replace(/[^\d]/g, ""))}
                    placeholder="300000"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`scheme-${offer.id}`}>Skema pembayaran</Label>
                  <select
                    id={`scheme-${offer.id}`}
                    value={scheme}
                    onChange={(e) => setScheme(e.target.value as ServiceOfferPaymentScheme)}
                    className="min-h-10 w-full rounded-md border border-border bg-background px-3 text-sm"
                  >
                    <option value="dp_50_50">DP 50% + Pelunasan 50% (Rekomendasi)</option>
                    <option value="custom_dp">DP Kustom (%)</option>
                    <option value="full">Bayar Penuh 100%</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                {scheme === "custom_dp" ? (
                  <div className="space-y-1">
                    <Label htmlFor={`dp-${offer.id}`}>Persen DP (10-100%)</Label>
                    <Input
                      id={`dp-${offer.id}`}
                      inputMode="numeric"
                      value={dpPercent}
                      onChange={(e) => setDpPercent(e.target.value.replace(/[^\d]/g, ""))}
                    />
                  </div>
                ) : null}
                <div className="space-y-1">
                  <Label htmlFor={`days-${offer.id}`}>Estimasi hari</Label>
                  <Input
                    id={`days-${offer.id}`}
                    inputMode="numeric"
                    value={days}
                    onChange={(e) => setDays(e.target.value.replace(/[^\d]/g, ""))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`rev-${offer.id}`}>Jatah revisi</Label>
                  <Input
                    id={`rev-${offer.id}`}
                    inputMode="numeric"
                    value={revisions}
                    onChange={(e) => setRevisions(e.target.value.replace(/[^\d]/g, ""))}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor={`scope-${offer.id}`}>Ruang lingkup kesepakatan</Label>
                <Textarea
                  id={`scope-${offer.id}`}
                  rows={2}
                  value={scope}
                  onChange={(e) => setScope(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor={`note-${offer.id}`}>Catatan tambahan (opsional)</Label>
                <Input
                  id={`note-${offer.id}`}
                  value={offerNote}
                  onChange={(e) => setOfferNote(e.target.value)}
                  placeholder="Contoh: Pratinjau demo dikirim sebelum pelunasan 50%."
                />
              </div>

              <div className="flex items-center gap-2">
                <Button type="submit" disabled={busy} className="min-h-10">
                  {busy ? "Mengirim..." : "Kirim Penawaran"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setShowQuoteForm(false)}
                  className="min-h-10"
                >
                  Batal
                </Button>
              </div>
            </form>
          )}
        </div>
      ) : null}
    </article>
  );
}
