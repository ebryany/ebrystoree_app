import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Check,
  ChevronUp,
  Loader2,
  QrCode,
  ShieldCheck,
  Wallet,
} from "lucide-react";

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
  onExecuteCheckout,
}: PpobCheckoutTicketProps) {
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  const formattedTarget = formatPpobTargetPreview(spec.key, normalizedTarget);
  const price = selectedSku?.selling_price_idr ?? 0;
  const canPayFullCredit = isLoggedIn && Boolean(selectedSku) && userBalance >= price;
  const effectivePayWithCredit = paymentMode === "credit" && canPayFullCredit;
  const balanceShortfall = selectedSku ? Math.max(0, price - userBalance) : 0;

  return (
    <>
      {/* Kolom Kanan Desktop: Kartu Tiket Pratinjau Transaksi */}
      <aside
        aria-label="Ringkasan tiket pembelian TerasPPOB"
        className="space-y-4 lg:sticky lg:top-20 lg:col-span-5"
      >
        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-[var(--elev-2)]">
          {/* Header Tiket */}
          <div className="flex items-center justify-between gap-3 bg-surface px-5 py-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                Pratinjau Struk
              </p>
              <h2 className="font-display text-base font-bold text-foreground">
                Ringkasan Pembayaran
              </h2>
            </div>
            <span className="rounded-full border border-border bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground">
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
                <legend className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  Metode Bayar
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

            {/* Alur Ringkas & Jaminan Auto-Refund */}
            <div className="rounded-xl border border-border/70 bg-surface/60 p-3 text-xs text-muted-foreground">
              <p className="flex items-center gap-1.5 font-semibold text-foreground">
                <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden="true" />
                Garansi Otomatis TerasPPOB
              </p>
              <p className="mt-1 leading-relaxed">
                Lunas langsung diproses ke operator. SN/Token tampil otomatis di Struk Digital, PDF,
                dan WhatsApp. Gagal permanen langsung dikembalikan ke Saldo Ebrystore.
              </p>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Floating Checkout Dock (< lg) */}
      {selectedSku ? (
        <div className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/96 shadow-[var(--elev-2)] backdrop-blur-md lg:hidden">
          {mobileDetailOpen ? (
            <div className="border-b border-border/70 bg-surface/70 px-4 py-3 text-xs">
              <div className="mx-auto max-w-6xl space-y-1.5">
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Tujuan</span>
                  <span className="font-mono font-semibold text-foreground">
                    {formattedTarget || "Belum diisi"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Produk</span>
                  <span className="truncate font-medium text-foreground">
                    {selectedSku.display_name}
                  </span>
                </div>
                {isLoggedIn ? (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Metode</span>
                    <span className="font-semibold text-primary">
                      {effectivePayWithCredit ? "Saldo Ebrystore (Instan)" : "QRIS / Transfer"}
                    </span>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
            <button
              type="button"
              onClick={() => setMobileDetailOpen((v) => !v)}
              aria-expanded={mobileDetailOpen}
              className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <p className="inline-flex max-w-full items-center gap-1 text-xs text-muted-foreground">
                <span className="truncate">{selectedSku.display_name}</span>
                <ChevronUp
                  className={cn(
                    "size-3.5 shrink-0 transition-transform",
                    mobileDetailOpen && "rotate-180",
                  )}
                  aria-hidden="true"
                />
              </p>
              <p className="font-display text-lg font-bold tabular-nums text-primary">
                {formatRupiah(price)}
              </p>
            </button>

            {isLoggedIn ? (
              <Button
                type="button"
                disabled={!serviceActive || submittingMode !== null}
                onClick={() => onExecuteCheckout(effectivePayWithCredit)}
                className="ios-press min-h-[48px] shrink-0 rounded-xl px-5 font-semibold"
              >
                {submittingMode !== null
                  ? "Memproses..."
                  : effectivePayWithCredit
                    ? "Bayar Saldo"
                    : "Lanjut Bayar"}
              </Button>
            ) : (
              <Button asChild className="ios-press min-h-[48px] shrink-0 rounded-xl px-5 font-semibold">
                <Link to="/auth" search={{ next: "/terasppob" } as never}>
                  Masuk &amp; Beli
                </Link>
              </Button>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
