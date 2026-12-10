import { useEffect, useId, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Check, ChevronUp, Loader2, QrCode, Wallet, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatRupiah } from "@/lib/format";
import {
  formatPpobTargetPreview,
  type DetectedCarrier,
  type PpobCatalogItem,
  type PpobGroupSpec,
} from "@/lib/terasppob";
import { cn } from "@/lib/utils";
import type { PlnVerifiedInfo } from "./ppob-target-card";

export type PpobPaymentMode = "credit" | "gateway";

interface PpobCheckoutTicketProps {
  spec: PpobGroupSpec;
  normalizedTarget: string;
  detectedCarrier: DetectedCarrier | null;
  plnInfo: PlnVerifiedInfo | null;
  selectedSku: PpobCatalogItem | null;
  isLoggedIn: boolean;
  userBalance: number;
  serviceActive: boolean;
  paymentMode: PpobPaymentMode;
  submittingMode: PpobPaymentMode | null;
  onPaymentModeChange: (next: PpobPaymentMode) => void;
  onValidateTarget: () => boolean;
  onFocusTarget: () => void;
  onExecuteCheckout: (payWithCredit: boolean) => void;
}

export function PpobCheckoutTicket({
  spec,
  normalizedTarget,
  detectedCarrier,
  plnInfo,
  selectedSku,
  isLoggedIn,
  userBalance,
  serviceActive,
  paymentMode,
  submittingMode,
  onPaymentModeChange,
  onValidateTarget,
  onFocusTarget,
  onExecuteCheckout,
}: PpobCheckoutTicketProps) {
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const mobileDialogRef = useRef<HTMLDialogElement | null>(null);
  const mobileSheetTitleId = useId();

  const formattedTarget = formatPpobTargetPreview(spec.key, normalizedTarget);
  const price = selectedSku?.selling_price_idr ?? 0;
  const canPayFullCredit = isLoggedIn && Boolean(selectedSku) && userBalance >= price;
  const effectivePayWithCredit = paymentMode === "credit" && canPayFullCredit;
  const balanceShortfall = selectedSku ? Math.max(0, price - userBalance) : 0;

  useEffect(() => {
    if (!selectedSku && mobileSheetOpen) {
      setMobileSheetOpen(false);
    }
  }, [selectedSku, mobileSheetOpen]);

  useEffect(() => {
    const dialog = mobileDialogRef.current;
    if (!dialog) return;
    if (mobileSheetOpen && selectedSku) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [mobileSheetOpen, selectedSku]);

  // Progressive light-dismiss fallback untuk browser tanpa dukungan native <dialog closedby="any">
  useEffect(() => {
    const dialog = mobileDialogRef.current;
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
      if (pressedOutside && isOutside(e)) dialog.close();
    };
    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, []);

  // Tutup sheet otomatis saat viewport membesar ke desktop (lg+)
  useEffect(() => {
    if (typeof window === "undefined" || !mobileSheetOpen) return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = () => {
      if (mq.matches) setMobileSheetOpen(false);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [mobileSheetOpen]);

  const openMobileSheetAfterCheck = () => {
    if (!onValidateTarget()) return;
    setMobileSheetOpen(true);
  };

  const handleMobileSheetPay = () => {
    if (!onValidateTarget()) {
      setMobileSheetOpen(false);
      return;
    }
    onExecuteCheckout(effectivePayWithCredit);
  };

  return (
    <>
      {/* Kolom Kanan Desktop (lg+): Kartu Tiket Pratinjau Transaksi (disembunyikan di mobile agar tidak duplikat) */}
      <aside
        aria-label="Ringkasan tiket pembelian TerasPPOB"
        className="hidden space-y-4 lg:sticky lg:top-20 lg:col-span-5 lg:block"
      >
        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-[var(--elev-1)]">
          {/* Header Tiket */}
          <div className="flex items-center justify-between gap-3 bg-surface px-5 py-4">
            <h2 className="font-display text-base font-semibold text-foreground">
              Ringkasan pembayaran
            </h2>
            <span className="rounded-control border border-border bg-card px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
              {spec.shortLabel}
            </span>
          </div>

          {/* Perforasi Tiket Khas Ebrystore */}
          <div aria-hidden="true" className="relative flex items-center">
            <span className="-ml-2.5 size-5 rounded-full border border-border bg-background" />
            <div className="w-full border-t border-dashed border-border" />
            <span className="-mr-2.5 size-5 rounded-full border border-border bg-background" />
          </div>

          <div className="space-y-4 p-5">
            {/* Rincian Live */}
            <dl className="space-y-2.5 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Nomor Tujuan</dt>
                <dd className="font-mono font-semibold text-foreground">
                  {formattedTarget || "Belum diisi"}
                </dd>
              </div>

              {detectedCarrier ? (
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">Operator</dt>
                  <dd className="font-medium text-foreground">{detectedCarrier.label}</dd>
                </div>
              ) : null}

              {plnInfo && plnInfo.customerNo === normalizedTarget ? (
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">Pelanggan PLN</dt>
                  <dd className="truncate text-right font-medium text-foreground">
                    {plnInfo.name}
                  </dd>
                </div>
              ) : null}

              <div className="flex items-start justify-between gap-3">
                <dt className="text-muted-foreground">Produk</dt>
                <dd className="text-right font-medium text-foreground">
                  {selectedSku ? selectedSku.display_name : "Pilih nominal di kiri"}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Biaya Admin</dt>
                <dd className="font-semibold text-success">Gratis (Rp0)</dd>
              </div>

              <div className="flex items-baseline justify-between gap-3 border-t border-border/80 pt-3">
                <dt className="font-semibold text-foreground">Total Bayar</dt>
                <dd className="font-display text-2xl font-bold tabular-nums text-primary">
                  {selectedSku ? formatRupiah(price) : "Rp0"}
                </dd>
              </div>
            </dl>

            {/* Pilihan Metode Pembayaran (khusus pengguna login) */}
            {isLoggedIn ? (
              <fieldset className="space-y-2">
                <legend className="text-xs font-medium text-muted-foreground">
                  Metode pembayaran
                </legend>
                <div className="grid grid-cols-2 gap-2">
                  <label
                    className={cn(
                      "flex cursor-pointer flex-col justify-between rounded-xl border-2 border-border/80 bg-surface/60 p-3 text-left transition-colors focus-within:outline-none focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-1",
                      "has-[:checked]:border-primary has-[:checked]:bg-surface-selected",
                      !canPayFullCredit && selectedSku && "cursor-not-allowed opacity-70",
                    )}
                  >
                    <input
                      type="radio"
                      name="ppob_payment_mode"
                      value="credit"
                      checked={effectivePayWithCredit}
                      disabled={Boolean(selectedSku) && !canPayFullCredit}
                      onChange={() => onPaymentModeChange("credit")}
                      className="sr-only"
                    />
                    <div className="flex items-center justify-between gap-1">
                      <Wallet className="size-4 text-primary" aria-hidden="true" />
                      {effectivePayWithCredit ? (
                        <Check className="size-3.5 text-primary" strokeWidth={3} aria-hidden="true" />
                      ) : null}
                    </div>
                    <div className="mt-2">
                      <p className="text-xs font-semibold text-foreground">Saldo Instan</p>
                      <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                        {formatRupiah(userBalance)}
                      </p>
                    </div>
                  </label>

                  <label
                    className={cn(
                      "flex cursor-pointer flex-col justify-between rounded-xl border-2 border-border/80 bg-surface/60 p-3 text-left transition-colors focus-within:outline-none focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-1",
                      "has-[:checked]:border-primary has-[:checked]:bg-surface-selected",
                    )}
                  >
                    <input
                      type="radio"
                      name="ppob_payment_mode"
                      value="gateway"
                      checked={!effectivePayWithCredit}
                      onChange={() => onPaymentModeChange("gateway")}
                      className="sr-only"
                    />
                    <div className="flex items-center justify-between gap-1">
                      <QrCode className="size-4 text-primary" aria-hidden="true" />
                      {!effectivePayWithCredit ? (
                        <Check className="size-3.5 text-primary" strokeWidth={3} aria-hidden="true" />
                      ) : null}
                    </div>
                    <div className="mt-2">
                      <p className="text-xs font-semibold text-foreground">QRIS / Transfer</p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        Semua e-wallet &amp; bank
                      </p>
                    </div>
                  </label>
                </div>

                {selectedSku && !canPayFullCredit ? (
                  <p className="text-[11px] text-muted-foreground">
                    Saldo kurang {formatRupiah(balanceShortfall)}. Gunakan QRIS / Transfer atau{" "}
                    <Link
                      to="/dashboard/saldo"
                      className="font-semibold text-primary underline underline-offset-2"
                    >
                      isi saldo
                    </Link>
                    .
                  </p>
                ) : null}
              </fieldset>
            ) : null}

            {/* Tombol CTA Utama dengan nominal tepat */}
            <div className="pt-1">
              {!isLoggedIn ? (
                <Button asChild className="ios-press min-h-[50px] w-full rounded-xl text-sm font-semibold">
                  <Link to="/auth" search={{ next: "/terasppob" } as never}>
                    {selectedSku
                      ? `Masuk & Bayar ${formatRupiah(price)}`
                      : "Masuk untuk Melanjutkan Pembelian"}
                  </Link>
                </Button>
              ) : (
                <Button
                  type="submit"
                  disabled={!serviceActive || submittingMode !== null}
                  className="ios-press min-h-[50px] w-full gap-2 rounded-xl text-sm font-semibold"
                >
                  {submittingMode !== null ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : effectivePayWithCredit ? (
                    <Wallet className="size-4" aria-hidden="true" />
                  ) : (
                    <QrCode className="size-4" aria-hidden="true" />
                  )}
                  {selectedSku
                    ? effectivePayWithCredit
                      ? `Bayar ${formatRupiah(price)} Pakai Saldo`
                      : `Lanjut Bayar ${formatRupiah(price)}`
                    : "Pilih Nominal untuk Melanjutkan"}
                </Button>
              )}
            </div>

            {/* Catatan faktual pengiriman SN & auto-refund */}
            <p className="border-t border-border/70 pt-3 text-xs leading-relaxed text-muted-foreground">
              SN/Token tampil otomatis di Struk Digital, PDF, dan WhatsApp setelah lunas. Transaksi
              gagal permanen dikembalikan ke Saldo Ebrystore.
            </p>
          </div>
        </div>
      </aside>

      {/* Mobile Sticky Bottom Checkout Bar (< lg, bebas bentrok MobileBottomNav) */}
      {selectedSku ? (
        <div className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card shadow-[var(--elev-2)] lg:hidden">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5">
            <button
              type="button"
              onClick={() => setMobileSheetOpen(true)}
              aria-expanded={mobileSheetOpen}
              aria-haspopup="dialog"
              className="min-h-11 min-w-0 flex-1 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <p className="inline-flex max-w-full items-center gap-1.5 text-xs text-muted-foreground">
                <span className="truncate font-medium text-foreground">
                  {selectedSku.display_name}
                </span>
                {isLoggedIn ? (
                  <span className="shrink-0 rounded-control bg-surface px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                    {effectivePayWithCredit ? "Saldo" : "QRIS"}
                  </span>
                ) : null}
                <ChevronUp className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </p>
              <p className="font-display text-lg font-bold leading-tight tabular-nums text-primary">
                {formatRupiah(price)}
              </p>
            </button>

            {isLoggedIn ? (
              <Button
                type="button"
                disabled={!serviceActive || submittingMode !== null}
                onClick={openMobileSheetAfterCheck}
                className="ios-press min-h-12 shrink-0 rounded-xl px-5 text-sm font-semibold"
              >
                {submittingMode !== null ? (
                  <>
                    <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
                    Proses...
                  </>
                ) : (
                  "Lanjut"
                )}
              </Button>
            ) : (
              <Button
                asChild
                className="ios-press min-h-12 shrink-0 rounded-xl px-5 text-sm font-semibold"
              >
                <Link to="/auth" search={{ next: "/terasppob" } as never}>
                  Masuk &amp; Beli
                </Link>
              </Button>
            )}
          </div>
        </div>
      ) : null}

      {/* Mobile Native <dialog> Confirmation Bottom Sheet (< lg) */}
      <dialog
        ref={mobileDialogRef}
        aria-labelledby={mobileSheetTitleId}
        {...({ closedby: "any" } as Record<string, string>)}
        onClose={() => {
          if (mobileDialogRef.current) mobileDialogRef.current.returnValue = "";
          setMobileSheetOpen(false);
        }}
        className="teras-sheet-dialog fixed inset-x-0 bottom-0 top-auto m-0 max-h-[88dvh] w-full max-w-none overflow-y-auto rounded-t-2xl border-t border-border bg-card p-0 text-foreground shadow-[var(--elev-3)] lg:hidden"
      >
        {selectedSku ? (
          <div className="pb-safe">
            <div aria-hidden="true" className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-border" />

            <div className="flex items-center justify-between gap-3 border-b border-border/80 px-4 py-3">
              <div className="min-w-0">
                <h2
                  id={mobileSheetTitleId}
                  className="font-display text-base font-semibold text-foreground"
                >
                  Konfirmasi pembayaran
                </h2>
                <p className="text-xs text-muted-foreground">{spec.label}</p>
              </div>
              <button
                type="button"
                aria-label="Tutup konfirmasi pembayaran"
                onClick={() => mobileDialogRef.current?.close()}
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4 px-4 py-4">
              <dl className="space-y-2.5 rounded-xl border border-border bg-surface/60 p-3.5 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">Nomor Tujuan</dt>
                  <dd className="flex items-center gap-2 font-mono font-semibold text-foreground">
                    <span>{formattedTarget || "Belum diisi"}</span>
                    <button
                      type="button"
                      onClick={() => {
                        mobileDialogRef.current?.close();
                        onFocusTarget();
                      }}
                      className="text-xs font-sans font-semibold text-primary underline underline-offset-2"
                    >
                      {formattedTarget ? "Ubah" : "Isi"}
                    </button>
                  </dd>
                </div>

                {detectedCarrier ? (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">Operator</dt>
                    <dd className="font-medium text-foreground">{detectedCarrier.label}</dd>
                  </div>
                ) : null}

                {plnInfo && plnInfo.customerNo === normalizedTarget ? (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">Pelanggan PLN</dt>
                    <dd className="truncate text-right font-medium text-foreground">
                      {plnInfo.name}
                    </dd>
                  </div>
                ) : null}

                <div className="flex items-start justify-between gap-3">
                  <dt className="text-muted-foreground">Produk</dt>
                  <dd className="text-right font-medium text-foreground">
                    {selectedSku.display_name}
                  </dd>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">Biaya Admin</dt>
                  <dd className="font-semibold text-success">Gratis (Rp0)</dd>
                </div>

                <div className="flex items-baseline justify-between gap-3 border-t border-border/80 pt-2.5">
                  <dt className="font-semibold text-foreground">Total Bayar</dt>
                  <dd className="font-display text-xl font-bold tabular-nums text-primary">
                    {formatRupiah(price)}
                  </dd>
                </div>
              </dl>

              {isLoggedIn ? (
                <fieldset className="space-y-2">
                  <legend className="text-xs font-medium text-muted-foreground">
                    Pilih metode pembayaran
                  </legend>
                  <div className="grid grid-cols-2 gap-2.5">
                    <label
                      className={cn(
                        "flex min-h-[76px] cursor-pointer flex-col justify-between rounded-xl border border-border bg-card p-3 text-left transition-colors focus-within:outline-none focus-within:ring-2 focus-within:ring-ring",
                        "has-[:checked]:border-primary has-[:checked]:bg-surface-selected has-[:checked]:ring-1 has-[:checked]:ring-primary",
                        !canPayFullCredit && "cursor-not-allowed opacity-65",
                      )}
                    >
                      <input
                        type="radio"
                        name="ppob_payment_mode_mobile"
                        value="credit"
                        checked={effectivePayWithCredit}
                        disabled={!canPayFullCredit}
                        onChange={() => onPaymentModeChange("credit")}
                        className="sr-only"
                      />
                      <div className="flex items-center justify-between gap-1">
                        <Wallet
                          className={cn(
                            "size-4",
                            effectivePayWithCredit ? "text-primary" : "text-muted-foreground",
                          )}
                          aria-hidden="true"
                        />
                        {effectivePayWithCredit ? (
                          <Check
                            className="size-3.5 text-primary"
                            strokeWidth={3}
                            aria-hidden="true"
                          />
                        ) : null}
                      </div>
                      <div className="mt-2">
                        <p className="text-xs font-semibold text-foreground">Saldo Instan</p>
                        <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                          {formatRupiah(userBalance)}
                        </p>
                      </div>
                    </label>

                    <label
                      className={cn(
                        "flex min-h-[76px] cursor-pointer flex-col justify-between rounded-xl border border-border bg-card p-3 text-left transition-colors focus-within:outline-none focus-within:ring-2 focus-within:ring-ring",
                        "has-[:checked]:border-primary has-[:checked]:bg-surface-selected has-[:checked]:ring-1 has-[:checked]:ring-primary",
                      )}
                    >
                      <input
                        type="radio"
                        name="ppob_payment_mode_mobile"
                        value="gateway"
                        checked={!effectivePayWithCredit}
                        onChange={() => onPaymentModeChange("gateway")}
                        className="sr-only"
                      />
                      <div className="flex items-center justify-between gap-1">
                        <QrCode
                          className={cn(
                            "size-4",
                            !effectivePayWithCredit ? "text-primary" : "text-muted-foreground",
                          )}
                          aria-hidden="true"
                        />
                        {!effectivePayWithCredit ? (
                          <Check
                            className="size-3.5 text-primary"
                            strokeWidth={3}
                            aria-hidden="true"
                          />
                        ) : null}
                      </div>
                      <div className="mt-2">
                        <p className="text-xs font-semibold text-foreground">QRIS / Transfer</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          Semua e-wallet &amp; bank
                        </p>
                      </div>
                    </label>
                  </div>

                  {!canPayFullCredit ? (
                    <p className="text-xs text-muted-foreground">
                      Saldo kurang {formatRupiah(balanceShortfall)}. Gunakan QRIS / Transfer atau{" "}
                      <Link
                        to="/dashboard/saldo"
                        onClick={() => mobileDialogRef.current?.close()}
                        className="font-semibold text-primary underline underline-offset-2"
                      >
                        isi saldo
                      </Link>
                      .
                    </p>
                  ) : null}
                </fieldset>
              ) : null}

              <div>
                {isLoggedIn ? (
                  <Button
                    type="button"
                    disabled={!serviceActive || submittingMode !== null}
                    onClick={handleMobileSheetPay}
                    className="ios-press min-h-[50px] w-full gap-2 rounded-xl text-sm font-semibold"
                  >
                    {submittingMode !== null ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    ) : effectivePayWithCredit ? (
                      <Wallet className="size-4" aria-hidden="true" />
                    ) : (
                      <QrCode className="size-4" aria-hidden="true" />
                    )}
                    {effectivePayWithCredit
                      ? `Bayar ${formatRupiah(price)} Pakai Saldo`
                      : `Bayar ${formatRupiah(price)} via QRIS`}
                  </Button>
                ) : (
                  <Button
                    asChild
                    className="ios-press min-h-[50px] w-full rounded-xl text-sm font-semibold"
                  >
                    <Link
                      to="/auth"
                      search={{ next: "/terasppob" } as never}
                      onClick={() => mobileDialogRef.current?.close()}
                    >
                      Masuk &amp; Bayar {formatRupiah(price)}
                    </Link>
                  </Button>
                )}
              </div>

              <p className="text-center text-[11px] leading-relaxed text-muted-foreground">
                SN/Token muncul otomatis di Struk Digital &amp; WhatsApp. Gagal permanen langsung
                kembali ke Saldo.
              </p>
            </div>
          </div>
        ) : null}
      </dialog>
    </>
  );
}
