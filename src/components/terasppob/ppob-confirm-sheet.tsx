import { useEffect, useId, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronDown, ChevronRight, QrCode, SendHorizontal, ShieldCheck, Wallet, X } from "lucide-react";

import { formatRupiah } from "@/lib/format";
import {
  formatPpobTargetPreview,
  parsePpobPackageMeta,
  type DetectedCarrier,
  type PpobCatalogItem,
  type PpobGroupSpec,
} from "@/lib/terasppob";
import { cn } from "@/lib/utils";
import { OperatorBadge } from "./ppob-icons";
import { PpobLoadingOverlay } from "./ppob-loading";
import type { PlnVerifiedInfo } from "./ppob-product-screen";

export type PpobPaymentMode = "credit" | "gateway";

interface PpobConfirmSheetProps {
  open: boolean;
  spec: PpobGroupSpec;
  sku: PpobCatalogItem | null;
  normalizedTarget: string;
  detectedCarrier: DetectedCarrier | null;
  plnInfo: PlnVerifiedInfo | null;
  isLoggedIn: boolean;
  userBalance: number;
  serviceActive: boolean;
  paymentMode: PpobPaymentMode;
  submitting: boolean;
  onPaymentModeChange: (mode: PpobPaymentMode) => void;
  onClose: () => void;
  onOpenTopup: () => void;
  onPay: (payWithCredit: boolean) => void;
}

const panel = "ppob-surface-panel rounded-[22px]";

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5">
      <dt className="shrink-0 text-[13px] text-[var(--ppob-muted)]">{label}</dt>
      <dd
        className={cn(
          "min-w-0 text-right text-[13px] [overflow-wrap:anywhere]",
          strong ? "font-bold text-[var(--ppob-text)]" : "font-medium text-[var(--ppob-text)]",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

/**
 * Layar penuh "Konfirmasi pembayaran" persis GoPay Screenshot 7:
 * kartu tujuan & rincian pembelian menyatu, kartu rincian pembayaran, banner lengkung
 * perlindungan auto-refund di puncak dock, pemilih sumber dana (merah jika saldo kurang),
 * dan tombol pill hijau berkilau "Bayar Rp... ➤".
 */
export function PpobConfirmSheet({
  open,
  spec,
  sku,
  normalizedTarget,
  detectedCarrier,
  plnInfo,
  isLoggedIn,
  userBalance,
  serviceActive,
  paymentMode,
  submitting,
  onPaymentModeChange,
  onClose,
  onOpenTopup,
  onPay,
}: PpobConfirmSheetProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const methodListId = useId();
  const [methodOpen, setMethodOpen] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && sku) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, sku]);

  useEffect(() => {
    if (!open) setMethodOpen(false);
  }, [open]);

  // Light-dismiss untuk browser tanpa dukungan `closedby="any"` (panel tengah di desktop).
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e) && !submitting) dialog.close();
    };
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, [submitting]);

  const price = sku?.selling_price_idr ?? 0;
  const canPayCredit = isLoggedIn && Boolean(sku) && userBalance >= price;
  const payWithCredit = paymentMode === "credit" && canPayCredit;
  const shortfall = Math.max(0, price - userBalance);
  const meta = sku
    ? parsePpobPackageMeta(sku.display_name, sku.description)
    : { quota: null, validity: null };
  const preview = formatPpobTargetPreview(spec.key, normalizedTarget);
  const badgeBrand =
    spec.key === "pln"
      ? "PLN"
      : detectedCarrier
        ? detectedCarrier.canonicalBrand
        : (sku?.brand ?? spec.shortLabel);
  const description = sku?.description.trim() ?? "";
  const showDescription =
    Boolean(description) &&
    description.toLowerCase() !== (sku?.display_name ?? "").trim().toLowerCase();

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
      onCancel={(e) => {
        if (submitting) e.preventDefault();
      }}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = "";
        onClose();
      }}
      className="teras-sheet-dialog fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-[var(--ppob-bg)] p-0 text-[var(--ppob-text)] sm:m-auto sm:h-fit sm:max-h-[92dvh] sm:w-[min(100dvw-2rem,28rem)] sm:rounded-[28px] sm:border sm:border-[var(--ppob-line-strong)] sm:shadow-[var(--ppob-shadow-shell)]"
    >
      {sku ? (
        <div className="relative flex h-full flex-col sm:h-auto sm:max-h-[92dvh]">
          <header className="flex shrink-0 items-center gap-2 px-3 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              disabled={submitting}
              aria-label="Tutup konfirmasi pembayaran"
              className="grid size-11 place-items-center rounded-full text-[var(--ppob-text)] transition-colors hover:bg-[var(--ppob-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)] disabled:opacity-50"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
            <h1 id={titleId} className="font-display text-lg font-bold tracking-tight">
              Konfirmasi pembayaran
            </h1>
          </header>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pb-6">
            {/* Kartu 1 menyatu: Nomor tujuan + Rincian pembelian (persis GoPay Screenshot 7) */}
            <section className={cn(panel, "p-4")}>
              <h3 className="text-xs font-medium text-[var(--ppob-muted)]">Nomor tujuan</h3>
              <div className="mt-2 flex items-center gap-3 rounded-2xl border border-[var(--ppob-line)] bg-[var(--ppob-field)] px-3 py-2.5">
                <OperatorBadge brand={badgeBrand} size={42} />
                <div className="min-w-0">
                  <p className="truncate font-display text-[15px] font-bold tabular-nums">
                    {preview}
                  </p>
                  <p className="truncate text-xs text-[var(--ppob-muted)]">
                    {plnInfo && plnInfo.customerNo === normalizedTarget
                      ? `${plnInfo.name}${plnInfo.segmentPower ? ` · ${plnInfo.segmentPower}` : ""}`
                      : detectedCarrier
                        ? `${detectedCarrier.label} · ${normalizedTarget}`
                        : spec.label}
                  </p>
                </div>
              </div>

              <div className="mt-4 border-t border-[var(--ppob-line)] pt-3.5">
                <h3 className="font-display text-[15px] font-bold">Rincian pembelian</h3>
                <dl className="mt-1.5">
                  <Row label="Jenis produk" value={sku.display_name} strong />
                  {meta.quota ? <Row label="Rincian kuota" value={meta.quota} /> : null}
                  {meta.validity ? <Row label="Masa berlaku" value={meta.validity} /> : null}
                  <Row label="Kategori" value={spec.label} />
                  {showDescription ? <Row label="Keterangan" value={description} /> : null}
                </dl>
              </div>
            </section>

            {/* Kartu 2: Rincian pembayaran */}
            <section className={cn(panel, "px-4 py-3.5")}>
              <h3 className="font-display text-[15px] font-bold">Rincian pembayaran</h3>
              <dl className="mt-1.5">
                <Row label={`Harga ${spec.shortLabel.toLowerCase()}`} value={formatRupiah(price)} />
                <div className="flex items-start justify-between gap-4 py-1.5">
                  <dt className="text-[13px] text-[var(--ppob-muted)]">Biaya admin</dt>
                  <dd className="text-[13px] font-semibold text-[var(--ppob-go-text)]">Gratis</dd>
                </div>
                <div className="mt-1.5 flex items-baseline justify-between gap-4 border-t border-dashed border-[var(--ppob-line-strong)] pt-2.5">
                  <dt className="text-sm font-bold">Total</dt>
                  <dd className="font-display text-lg font-bold tabular-nums">
                    {formatRupiah(price)}
                  </dd>
                </div>
              </dl>
            </section>
          </div>

          {/* Banner lengkung perlindungan transaksi + Dock Bayar persis GoPay Screenshot 7 */}
          <div className="shrink-0">
            <div
              className="-mb-4 flex items-center justify-between gap-3 rounded-t-[24px] border-t border-[#0E7C71]/15 px-4 pb-6 pt-3 text-[#0F172A]"
              style={{ background: "var(--ppob-banner-grad)" }}
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white text-[#0E7C71] shadow-[0_2px_8px_rgba(14,124,113,0.14)]">
                  <ShieldCheck className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-bold leading-tight text-[#0F172A]">
                    Dilindungi Auto-Refund 100%
                  </p>
                  <p className="truncate text-[11px] font-medium text-[#475569]">
                    Gagal permanen otomatis kembali ke Saldo
                  </p>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#0E7C71]/20 bg-white/90 px-2.5 py-1 text-[11px] font-bold text-[#0E7C71]">
                <span className="size-1.5 rounded-full bg-[#0E7C71]" aria-hidden="true" />
                Aktif
              </span>
            </div>

            <footer className="relative z-10 rounded-t-[24px] border-t border-[var(--ppob-line)] bg-[var(--ppob-panel)] px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3.5 sm:rounded-b-[28px]">
              {isLoggedIn ? (
                <div className="mb-3 rounded-2xl border border-[var(--ppob-line)] bg-[var(--ppob-field)]">
                  <button
                    type="button"
                    aria-expanded={methodOpen}
                    aria-controls={methodListId}
                    onClick={() => setMethodOpen((v) => !v)}
                    className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[var(--ppob-green-tint)] text-[#0E7C71]">
                      {payWithCredit ? (
                        <Wallet className="size-5" aria-hidden="true" />
                      ) : (
                        <QrCode className="size-5" aria-hidden="true" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold">
                        {payWithCredit ? "Saldo Ebrystore" : "QRIS / Transfer"}
                      </span>
                      <span
                        className={cn(
                          "block truncate text-xs font-medium",
                          !canPayCredit ? "text-[var(--ppob-danger)]" : "text-[var(--ppob-muted)]",
                        )}
                      >
                        {payWithCredit
                          ? `Sisa saldo: ${formatRupiah(userBalance)}`
                          : !canPayCredit
                            ? `Sisa saldo: ${formatRupiah(userBalance)} (kurang ${formatRupiah(shortfall)})`
                            : "Bayar via semua e-wallet & bank"}
                      </span>
                    </span>
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-[var(--ppob-line-strong)] bg-[var(--ppob-panel)]">
                      <ChevronDown
                        className={cn("size-4 transition-transform", methodOpen && "rotate-180")}
                        aria-hidden="true"
                      />
                    </span>
                  </button>

                  {methodOpen ? (
                    <fieldset
                      id={methodListId}
                      style={{ minWidth: 0 }}
                      className="block w-full min-w-0 max-w-full space-y-1.5 border-0 border-t border-[var(--ppob-line)] p-2"
                    >
                      <legend className="sr-only">Pilih metode pembayaran</legend>
                      <label
                        className={cn(
                          "flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 transition-colors hover:bg-[var(--ppob-hover)] has-[:checked]:bg-[var(--ppob-green-tint)]",
                          !canPayCredit && "cursor-not-allowed opacity-60",
                        )}
                      >
                        <input
                          type="radio"
                          name="ppob_payment_mode"
                          value="credit"
                          checked={payWithCredit}
                          disabled={!canPayCredit}
                          onChange={() => {
                            onPaymentModeChange("credit");
                            setMethodOpen(false);
                          }}
                          className="size-4 shrink-0 accent-[var(--ppob-select)]"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold">Saldo Ebrystore</span>
                          <span
                            className={cn(
                              "block text-xs",
                              canPayCredit ? "text-[var(--ppob-muted)]" : "text-[var(--ppob-danger)]",
                            )}
                          >
                            Sisa saldo: {formatRupiah(userBalance)}
                          </span>
                        </span>
                      </label>
                      <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 transition-colors hover:bg-[var(--ppob-hover)] has-[:checked]:bg-[var(--ppob-green-tint)]">
                        <input
                          type="radio"
                          name="ppob_payment_mode"
                          value="gateway"
                          checked={!payWithCredit}
                          onChange={() => {
                            onPaymentModeChange("gateway");
                            setMethodOpen(false);
                          }}
                          className="size-4 shrink-0 accent-[var(--ppob-select)]"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold">QRIS / Transfer</span>
                          <span className="block text-xs text-[var(--ppob-muted)]">
                            Semua e-wallet &amp; mobile banking
                          </span>
                        </span>
                      </label>
                      {!canPayCredit ? (
                        <button
                          type="button"
                          onClick={() => {
                            dialogRef.current?.close();
                            onOpenTopup();
                          }}
                          className="flex min-h-11 w-full items-center justify-between rounded-xl px-2.5 text-sm font-semibold text-[var(--ppob-go-text)] hover:bg-[var(--ppob-hover)]"
                        >
                          <span>Isi Saldo Ebrystore</span>
                          <ChevronRight className="size-4" aria-hidden="true" />
                        </button>
                      ) : null}
                    </fieldset>
                  ) : null}
                </div>
              ) : null}

              {/* Tombol Pill Hijau Khas GoPay: "Bayar    Rp10.000  ➤" */}
              {isLoggedIn ? (
                <button
                  type="button"
                  disabled={!serviceActive || submitting}
                  onClick={() => onPay(payWithCredit)}
                  className="ppob-cta-btn flex min-h-[54px] w-full items-center justify-between gap-3 rounded-full px-6 text-white transition-transform duration-150 active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--ppob-panel)] disabled:cursor-not-allowed disabled:opacity-55"
                >
                  <span className="text-[16px] font-bold">
                    {serviceActive ? "Bayar" : "Layanan dijeda"}
                  </span>
                  <span className="flex items-center gap-2.5 font-display text-[16px] font-bold tabular-nums">
                    <span>{formatRupiah(price)}</span>
                    <SendHorizontal className="size-5 fill-current" aria-hidden="true" />
                  </span>
                </button>
              ) : (
                <Link
                  to="/auth"
                  search={{ next: "/terasppob" } as never}
                  className="ppob-cta-btn flex min-h-[54px] w-full items-center justify-between gap-3 rounded-full px-6 text-white transition-transform duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                >
                  <span className="text-[16px] font-bold">Masuk untuk bayar</span>
                  <span className="flex items-center gap-2.5 font-display text-[16px] font-bold tabular-nums">
                    <span>{formatRupiah(price)}</span>
                    <SendHorizontal className="size-5 fill-current" aria-hidden="true" />
                  </span>
                </Link>
              )}
            </footer>
          </div>

          <PpobLoadingOverlay show={submitting} label="Memproses pembayaran" className="absolute" />
        </div>
      ) : null}
    </dialog>
  );
}
