import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Check,
  ChevronDown,
  Clock,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
} from "@/components/icons/lucide-compat";
import QRCode from "qrcode";

import { Button } from "@/components/ui/button";
import { formatRupiah } from "@/lib/format";
import { cn, safeExternalHref, toSafeUiErrorMessage } from "@/lib/utils";
import {
  QrisFrameStatusOverlay,
  useQrisAutoDetect,
  useQrisPaidSequence,
} from "@/components/ebry/qris-payment-transition";
import {
  checkDigitalpediaPayment,
  checkQrisPayment,
  checkSennpayyPayment,
  checkShopeepayPayment,
  checkShopeepayQrisPayment,
  startDigitalpediaPayment,
  startQrisPayment,
  startSennpayyPayment,
  startShopeepayPayment,
  startShopeepayQrisPayment,
} from "@/lib/payments.functions";

type Qris = {
  payUrl: string;
  amount: number;
  fee: number;
  total: number;
  expiredAt: string;
  qrString?: string;
  qrImageUrl?: string;
  uniqueCode?: number;
  reference?: string;
  isSandbox?: boolean;
};

export type QrisProvider =
  | "shopeepay_qris"
  | "sumopod"
  | "shopeepay"
  | "sennpayy"
  | "digitalpedia";

const STATUS_TEXT: Record<string, string> = {
  pending: "Menunggu pembayaran",
  under_review: "Bukti sedang diperiksa",
  paid: "Pembayaran diterima",
  expired: "QRIS kedaluwarsa",
  failed: "Perlu pemeriksaan tim",
  unavailable: "Status belum bisa dicek",
};

const PROVIDER_SUBTITLE: Record<QrisProvider, string> = {
  shopeepay_qris: "ShopeePay 0% Fee",
  digitalpedia: "DigitalPedia",
  sennpayy: "SennPayy",
  shopeepay: "ShopeePay",
  sumopod: "Instan",
};

function useCountdown(target: string | null) {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!target) return;
    const tick = () =>
      setLeft(Math.max(0, Math.floor((new Date(target).getTime() - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [target]);
  return left;
}

async function buildBrandedQrPng(
  qrSrc: string,
  totalAmount: number,
  orderNumber?: string,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const width = 760;
        const height = 940;
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("Canvas unavailable"));

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);

        ctx.fillStyle = "#18363b";
        ctx.font = "700 34px system-ui, -apple-system, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("QRIS Pembayaran Ebrystore", width / 2, 68);

        if (orderNumber) {
          ctx.fillStyle = "#526569";
          ctx.font = "500 22px ui-monospace, monospace";
          ctx.fillText(orderNumber, width / 2, 104);
        }

        const qrSize = 600;
        const qrX = (width - qrSize) / 2;
        const qrY = 132;
        ctx.drawImage(img, qrX, qrY, qrSize, qrSize);

        ctx.fillStyle = "#112428";
        ctx.font = "700 40px system-ui, -apple-system, sans-serif";
        ctx.fillText(formatRupiah(totalAmount), width / 2, 808);

        ctx.fillStyle = "#526569";
        ctx.font = "500 22px system-ui, -apple-system, sans-serif";
        ctx.fillText("Pindai dari Galeri di e-wallet atau m-banking", width / 2, 858);

        resolve(canvas.toDataURL("image/png"));
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error("Image load failed"));
    img.src = qrSrc;
  });
}

export function QrisPayment({
  paymentId,
  onPaid,
  onPaidTransitionStart,
  onFailover,
  externalPaid = false,
  provider = "sumopod",
  orderNumber,
}: {
  paymentId: string;
  onPaid: () => void | Promise<void>;
  onPaidTransitionStart?: () => void;
  onFailover?: () => void;
  externalPaid?: boolean;
  provider?: QrisProvider;
  orderNumber?: string;
}) {
  const isShopeepayQris = provider === "shopeepay_qris";
  const isShopee = provider === "shopeepay";
  const isSennpayy = provider === "sennpayy";
  const isDigitalpedia = provider === "digitalpedia";
  const startSumopod = useServerFn(startQrisPayment);
  const checkSumopod = useServerFn(checkQrisPayment);
  const startShopee = useServerFn(startShopeepayPayment);
  const checkShopee = useServerFn(checkShopeepayPayment);
  const startShopeeQris = useServerFn(startShopeepayQrisPayment);
  const checkShopeeQris = useServerFn(checkShopeepayQrisPayment);
  const startSennpayy = useServerFn(startSennpayyPayment);
  const checkSennpayy = useServerFn(checkSennpayyPayment);
  const startDigitalpedia = useServerFn(startDigitalpediaPayment);
  const checkDigitalpedia = useServerFn(checkDigitalpediaPayment);
  const start = isShopeepayQris
    ? startShopeeQris
    : isDigitalpedia
      ? startDigitalpedia
      : isSennpayy
        ? startSennpayy
        : isShopee
          ? startShopee
          : startSumopod;
  const check = isShopeepayQris
    ? checkShopeeQris
    : isDigitalpedia
      ? checkDigitalpedia
      : isSennpayy
        ? checkSennpayy
        : isShopee
          ? checkShopee
          : checkSumopod;

  const [qris, setQris] = useState<Qris | null>(null);
  const [qrImage, setQrImage] = useState<string | null>(null);
  const [remoteQrFailed, setRemoteQrFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [savingQr, setSavingQr] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copyAnnouncement, setCopyAnnouncement] = useState("");
  const [failed, setFailed] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [status, setStatus] = useState<string>("pending");
  const [notice, setNotice] = useState<string | null>(null);
  const settled = useRef(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAnnouncement = useRef("");

  const {
    phase: paidPhase,
    trigger: triggerPaidSequence,
    reset: resetPaidSequence,
  } = useQrisPaidSequence({
    onStart: () => {
      settled.current = true;
      setStatus("paid");
      onPaidTransitionStart?.();
    },
    onComplete: async () => {
      // Tanpa toast sukses redundan: kartu notifikasi `order.paid` dari server dan panel struk lunas sudah tampil.
      await onPaid();
    },
  });

  const secondsLeft = useCountdown(qris?.expiredAt ?? null);

  useEffect(() => {
    if (externalPaid) {
      triggerPaidSequence();
    }
  }, [externalPaid, triggerPaidSequence]);

  useEffect(() => {
    return () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);

  const load = useCallback(
    async (refresh = false) => {
      setLoading(true);
      setFailed(null);
      setRemoteQrFailed(false);
      const result: any = await (start as any)({ data: { paymentId, refresh } });
      setLoading(false);
      if (!result.ok) {
        if (result.shouldFailover && onFailover) {
          onFailover();
          return;
        }
        setUnavailable(result.unavailable === true);
        setFailed(toSafeUiErrorMessage(result.error, "Kode QRIS belum dapat dimuat."));
        return;
      }
      setStatus("pending");
      setNotice(null);
      settled.current = false;
      resetPaidSequence();
      setQris(result.qris);
    },
    [onFailover, paymentId, resetPaidSequence, start],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  useEffect(() => {
    let active = true;
    if (!qris?.qrString) {
      setQrImage(null);
      return;
    }
    void QRCode.toDataURL(qris.qrString, { width: 640, margin: 2, errorCorrectionLevel: "M" })
      .then((url) => {
        if (active) setQrImage(url);
      })
      .catch(() => {
        if (active) setQrImage(null);
      });
    return () => {
      active = false;
    };
  }, [qris?.qrString]);

  const verify = useCallback(
    async (manual: boolean) => {
      if (settled.current) return;
      setChecking(true);
      const result: any = await (check as any)({ data: { paymentId } });
      setChecking(false);
      if (!result.ok) {
        if (manual) {
          toast.error(
            toSafeUiErrorMessage(result.error, "Status pembayaran belum dapat diperiksa."),
          );
        }
        return;
      }
      if (typeof result.status === "string" && STATUS_TEXT[result.status]) setStatus(result.status);
      if (result.message) setNotice(result.message);
      if (result.status === "paid") {
        triggerPaidSequence();
      } else if (result.status === "failed") {
        settled.current = true;
        if (manual) toast.error(result.message ?? "Pembayaran perlu diperiksa tim Ebrystore.");
      } else if (manual) {
        toast.info(
          result.cooldownSecondsLeft && result.message
            ? result.message
            : "Pembayaran belum terdeteksi. Coba lagi beberapa saat setelah membayar.",
        );
      }
    },
    [check, paymentId, triggerPaidSequence],
  );

  useQrisAutoDetect({
    table: "payments",
    recordId: paymentId,
    enabled: Boolean(qris) && paidPhase === "idle" && !settled.current,
    onCheckNow: () => void verify(false),
    onDetectedPaid: () => {
      triggerPaidSequence();
    },
  });

  useEffect(() => {
    if (!qris || paidPhase !== "idle") return;
    // DigitalPedia cooldown 30 detik per deposit_id; SennPayy 12 detik; ShopeePay QRIS Mutasi 10 detik.
    const intervalMs = isDigitalpedia
      ? 31_000
      : isSennpayy
        ? 12_000
        : isShopeepayQris
          ? 10_000
          : 8_000;
    const id = setInterval(() => void verify(false), intervalMs);
    return () => clearInterval(id);
  }, [isDigitalpedia, isSennpayy, isShopeepayQris, paidPhase, qris, verify]);

  const expired = secondsLeft <= 0;
  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const ss = String(secondsLeft % 60).padStart(2, "0");
  const urgent = !expired && secondsLeft > 0 && secondsLeft <= 180;
  const shownStatus = expired && status === "pending" ? "expired" : status;
  const safeQrImageUrl = safeExternalHref(qris?.qrImageUrl);
  const displayQrSrc = qrImage ?? (!remoteQrFailed && safeQrImageUrl ? safeQrImageUrl : null);
  const safePayUrl = safeExternalHref(qris?.payUrl);

  async function handleDownloadQr() {
    if (!displayQrSrc || expired) return;
    setSavingQr(true);
    const slug = (orderNumber ?? paymentId.slice(0, 8)).replace(/[^a-zA-Z0-9_-]/g, "");
    const fileName = `QRIS-Ebrystore-${slug}.png`;
    try {
      const dataUrl = await buildBrandedQrPng(
        displayQrSrc,
        Number(qris?.total ?? 0),
        orderNumber,
      );
      const link = document.createElement("a");
      link.href = dataUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast.success("QRIS tersimpan. Buka e-wallet/m-banking lalu pilih Scan dari Galeri.");
    } catch {
      const link = document.createElement("a");
      link.href = displayQrSrc;
      link.download = fileName;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast.info("Gambar QRIS dibuka. Simpan lalu unggah lewat menu Scan dari Galeri.");
    } finally {
      setSavingQr(false);
    }
  }

  async function handleCopyQrCode() {
    if (!qris?.qrString || expired) return;
    const announce = (msg: string) => {
      const next = msg === lastAnnouncement.current ? `${msg}\u00A0` : msg;
      lastAnnouncement.current = next;
      setCopyAnnouncement(next);
    };
    try {
      await navigator.clipboard.writeText(qris.qrString);
      setCopiedCode(true);
      announce("Kode QRIS disalin");
      toast.success("Kode QRIS disalin.");
    } catch {
      announce("Gagal menyalin kode QRIS");
      toast.error("Gagal menyalin kode.");
    }
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => {
      setCopiedCode(false);
      setCopyAnnouncement("");
    }, 2000);
  }

  if (loading) {
    return (
      <div
        className="overflow-hidden rounded-2xl border border-border bg-card p-5"
        role="status"
        aria-live="polite"
      >
        <div className="flex items-center justify-between gap-2 border-b border-border/80 pb-3.5">
          <div className="h-5 w-24 animate-pulse rounded bg-muted motion-reduce:animate-none" />
          <div className="h-6 w-28 animate-pulse rounded-full bg-muted motion-reduce:animate-none" />
        </div>
        <div className="flex flex-col items-center gap-4 pt-5">
          <div className="mx-auto aspect-square w-full max-w-[248px] animate-pulse rounded-xl bg-muted/80 motion-reduce:animate-none sm:max-w-[264px]" />
          <p className="text-sm text-muted-foreground">
            {isShopeepayQris
              ? "Menyiapkan kode QRIS ShopeePay 0% Fee..."
              : isDigitalpedia
                ? "Menyiapkan kode QRIS DigitalPedia..."
                : isSennpayy
                  ? "Menyiapkan kode QRIS SennPayy..."
                  : "Menyiapkan kode QRIS..."}
          </p>
        </div>
      </div>
    );
  }

  if (failed) {
    return (
      <div
        className="space-y-3 rounded-2xl border border-dashed border-border bg-card p-5 text-sm"
        role="alert"
      >
        <p className="font-semibold text-foreground">
          QRIS {PROVIDER_SUBTITLE[provider]} belum dapat dimuat
        </p>
        <p className="text-muted-foreground">{failed}</p>
        {unavailable ? null : (
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => void load(true)}
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            Muat ulang QRIS
          </Button>
        )}
      </div>
    );
  }

  const pollSeconds = isDigitalpedia ? 31 : isSennpayy ? 12 : isShopeepayQris ? 10 : 8;

  return (
    <div className="@container space-y-3.5">
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-[var(--elev-1)]">
        {/* Header kartu QRIS: identitas jelas + hitung mundur menonjol */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 bg-surface/60 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center rounded-md bg-foreground px-2 py-0.5 font-display text-xs font-bold tracking-wider text-background">
              QRIS
            </span>
            <span className="text-xs font-medium text-muted-foreground">
              {PROVIDER_SUBTITLE[provider]}
            </span>
            {qris?.isSandbox ? (
              <span className="rounded bg-warning/20 px-1.5 py-0.5 text-[11px] font-semibold text-warning-foreground dark:text-warning">
                Sandbox
              </span>
            ) : null}
          </div>
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums",
              expired
                ? "bg-destructive/10 text-destructive"
                : urgent
                  ? "bg-warning/20 text-warning-foreground dark:text-warning"
                  : "bg-muted text-foreground",
            )}
          >
            <Clock className="size-3.5 shrink-0" aria-hidden="true" />
            {expired ? "Kedaluwarsa" : `Berlaku ${mm}:${ss}`}
          </span>
        </div>

        {/* Badan kartu QRIS: adaptif container query agar rapi di kolom sticky maupun mobile */}
        <div className="flex flex-col items-center gap-4 p-4 sm:p-5">
          {/* Bingkai QR putih solid (aman untuk scan kamera pada mode terang & gelap) */}
          {(!expired || paidPhase !== "idle") && (displayQrSrc || paidPhase !== "idle") ? (
            <div className="relative overflow-hidden mx-auto flex w-full max-w-[248px] items-center justify-center rounded-xl border border-border/90 bg-white p-3 shadow-[var(--elev-1)] sm:max-w-[264px]">
              {displayQrSrc ? (
                <img
                  src={displayQrSrc}
                  alt="Kode QRIS pembayaran Ebrystore"
                  className={cn(
                    "block aspect-square h-auto w-full object-contain transition-[opacity,transform] duration-200",
                    paidPhase !== "idle" && "ebry-qris-img-exit",
                  )}
                  width={240}
                  height={240}
                  onError={() => {
                    if (!qrImage) setRemoteQrFailed(true);
                  }}
                />
              ) : (
                <div className="block aspect-square h-auto w-full" aria-hidden="true" />
              )}
              <QrisFrameStatusOverlay
                phase={paidPhase}
                confirmedSubtitle="Menampilkan struk pesanan..."
              />
            </div>
          ) : !expired && qris && !displayQrSrc ? (
            <div className="mx-auto flex aspect-square w-full max-w-[248px] flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-muted/30 px-4 text-center text-xs text-muted-foreground sm:max-w-[264px]">
              <span>
                {isSennpayy && safePayUrl
                  ? "Selesaikan pembayaran melalui halaman checkout SennPayy."
                  : "Gambar QRIS belum tersedia."}
              </span>
              {isSennpayy && safePayUrl ? (
                <Button className="min-h-11" asChild>
                  <a href={safePayUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="size-4" aria-hidden="true" />
                    Buka halaman bayar
                  </a>
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => void load(true)}
                >
                  Muat ulang kode
                </Button>
              )}
            </div>
          ) : (
            <div className="mx-auto flex aspect-square w-full max-w-[248px] flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-destructive/40 bg-destructive/5 px-4 text-center text-xs text-muted-foreground sm:max-w-[264px]">
              <span className="font-medium text-foreground">Kode QRIS kedaluwarsa</span>
              <span>Buat kode baru untuk melanjutkan pembayaran pesanan ini.</span>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={() => void load(true)}
              >
                <RefreshCw className="size-4" aria-hidden="true" />
                Buat ulang QRIS
              </Button>
            </div>
          )}

          {/* Nominal & status verifikasi live */}
          <div className="w-full space-y-1 text-center">
            <p className="text-xs font-medium text-muted-foreground">Total bayar QRIS</p>
            <p className="font-display text-2xl font-bold tracking-tight tabular-nums text-foreground sm:text-[1.75rem]">
              {formatRupiah(Number(qris?.total ?? 0))}
            </p>
            {qris?.fee || qris?.uniqueCode ? (
              <p className="text-xs tabular-nums text-muted-foreground">
                Tagihan {formatRupiah(Number(qris?.amount ?? 0))}
                {qris?.fee ? ` + layanan ${formatRupiah(Number(qris.fee))}` : ""}
                {qris?.uniqueCode ? ` + kode unik ${formatRupiah(Number(qris.uniqueCode))}` : ""}
              </p>
            ) : null}
            <p
              role="status"
              aria-live="polite"
              className={cn(
                "inline-flex items-center justify-center gap-1.5 pt-0.5 text-xs font-medium",
                shownStatus === "paid"
                  ? "text-success"
                  : shownStatus === "failed" || shownStatus === "expired"
                    ? "text-destructive"
                    : "text-muted-foreground",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  shownStatus === "paid"
                    ? "bg-success"
                    : shownStatus === "failed" || shownStatus === "expired"
                      ? "bg-destructive"
                      : "bg-primary",
                )}
              />
              {STATUS_TEXT[shownStatus] ?? shownStatus}
              {shownStatus === "pending" ? ` · cek otomatis tiap ${pollSeconds} dtk` : ""}
            </p>
            {qris?.reference ? (
              <p className="break-all pt-0.5 font-mono text-[11px] text-muted-foreground">
                Ref. {qris.reference}
              </p>
            ) : null}
          </div>

          {notice ? (
            <p
              role="status"
              className="w-full rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs leading-relaxed text-foreground"
            >
              {notice}
            </p>
          ) : null}

          {/* Aksi utama dan sekunder (semua target sentuh >= 44px) */}
          <div className="w-full space-y-2.5 pt-1">
            <Button
              type="button"
              className="min-h-11 w-full font-semibold"
              onClick={() => void verify(true)}
              disabled={checking || expired}
            >
              <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
              {checking ? "Memeriksa pembayaran..." : "Saya sudah bayar"}
            </Button>

            <div className="grid grid-cols-2 gap-2">
              {displayQrSrc && !expired ? (
                <Button
                  type="button"
                  variant="secondary"
                  className="min-h-11 w-full"
                  disabled={savingQr}
                  onClick={() => void handleDownloadQr()}
                >
                  <Download className="size-4 shrink-0" aria-hidden="true" />
                  {savingQr ? "Menyimpan..." : "Simpan QRIS"}
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                className={cn("min-h-11 w-full", !displayQrSrc || expired ? "col-span-2" : "")}
                onClick={() => void load(true)}
              >
                <RefreshCw className="size-4 shrink-0" aria-hidden="true" />
                Buat ulang
              </Button>
            </div>

            {(qris?.qrString && !expired) || (safePayUrl && !expired) ? (
              <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 pt-0.5">
                {qris?.qrString && !expired ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className="min-h-11 px-3 text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => void handleCopyQrCode()}
                  >
                    {copiedCode ? (
                      <Check className="size-3.5 text-success" aria-hidden="true" />
                    ) : (
                      <Copy className="size-3.5" aria-hidden="true" />
                    )}
                    {copiedCode ? "Kode disalin" : "Salin kode QRIS"}
                  </Button>
                ) : null}
                {safePayUrl && !expired ? (
                  <Button
                    variant="ghost"
                    className="min-h-11 px-3 text-xs text-muted-foreground hover:text-foreground"
                    asChild
                  >
                    <a href={safePayUrl} target="_blank" rel="noopener noreferrer">
                      <ExternalLink className="size-3.5" aria-hidden="true" />
                      Halaman bayar
                    </a>
                  </Button>
                ) : null}
              </div>
            ) : null}
            <span className="sr-only" role="status" aria-live="polite">
              {copyAnnouncement}
            </span>
          </div>
        </div>

        {/* Panduan bayar ringkas (mendukung Scan Kamera & Upload dari Galeri HP) */}
        <details className="group border-t border-border/80 bg-surface/40 px-4 sm:px-5">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            <span>Cara bayar (Scan HP / Galeri)</span>
            <ChevronDown
              className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </summary>
          <div className="space-y-2.5 pb-4 pt-1 text-xs leading-relaxed text-muted-foreground">
            <ol className="space-y-1.5">
              <li>
                <strong className="text-foreground">1. Dari HP yang sama:</strong> ketuk{" "}
                <strong className="text-foreground">Simpan QRIS</strong>, buka e-wallet/m-banking,
                pilih menu Scan lalu unggah dari Galeri.
              </li>
              <li>
                <strong className="text-foreground">2. Dari komputer:</strong> arahkan kamera
                aplikasi bayar di HP Anda ke kode QR di atas.
              </li>
              <li>
                <strong className="text-foreground">3. Konfirmasi otomatis:</strong> status pesanan
                berubah lunas otomatis beberapa detik setelah pembayaran berhasil.
              </li>
            </ol>
            <p className="border-t border-border/70 pt-2 text-[11px]">
              Mendukung GoPay, OVO, DANA, ShopeePay, LinkAja, BCA, Mandiri, BRI, BNI, dan aplikasi
              berlogo QRIS lainnya.
            </p>
          </div>
        </details>
      </div>
    </div>
  );
}
