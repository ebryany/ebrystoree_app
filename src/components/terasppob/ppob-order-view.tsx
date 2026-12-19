import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import QRCode from "qrcode";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Loader2,
  QrCode,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from "@/components/icons/lucide-compat";

import { formatRupiah } from "@/lib/format";
import {
  QrisFrameStatusOverlay,
  useQrisAutoDetect,
  useQrisPaidSequence,
} from "@/components/ebry/qris-payment-transition";
import { cancelMyOrder, getMyOrder } from "@/lib/orders.functions";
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
import {
  formatPpobTargetPreview,
  resolvePpobGroup,
  type PpobGroupKey,
} from "@/lib/terasppob";
import { cn, safeExternalHref, toSafeUiErrorMessage } from "@/lib/utils";
import { OperatorBadge } from "./ppob-icons";
import { PpobCopyButton } from "./ppob-motion";

type QrisProvider =
  | "shopeepay_qris"
  | "digitalpedia"
  | "sennpayy"
  | "sumopod"
  | "shopeepay";

type QrisData = {
  amount?: number;
  fee?: number;
  total?: number;
  totalPayment?: number;
  uniqueCode?: number;
  expiredAt: string;
  qrString?: string;
  qrImageUrl?: string;
  payUrl?: string;
};

function useCountdown(expiresAt: string | null): number {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!expiresAt) {
      setLeft(0);
      return;
    }
    const tick = () => setLeft(Math.max(0, Math.floor((Date.parse(expiresAt) - Date.now()) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [expiresAt]);
  return left;
}

function formatPlnTokenDisplay(raw: string): string {
  const digitsOnly = raw.replace(/\s+/g, "");
  if (/^\d{20}$/.test(digitsOnly)) {
    return digitsOnly.replace(/(.{4})/g, "$1 ").trim();
  }
  return raw;
}

function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return "-";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

interface PpobOrderViewProps {
  orderId: string;
  isLoggedIn: boolean;
  onBackHub: () => void;
  onGoHistory: () => void;
  onRepeatOrder: (group: PpobGroupKey, target: string) => void;
}

/**
 * Layar Pembayaran QRIS & Struk SN Resmi native TerasPPOB (`/terasppob?pesanan=<uuid>`).
 * Menggantikan redirect ke halaman pesanan Marketplace agar seluruh siklus checkout -> bayar ->
 * proses Digiflazz -> SN/Token PLN 20-digit tetap dalam satu sistem desain gelap yang mulus.
 */
export function PpobOrderView({
  orderId,
  isLoggedIn,
  onBackHub,
  onGoHistory,
  onRepeatOrder,
}: PpobOrderViewProps) {
  const queryClient = useQueryClient();
  const fetchOrder = useServerFn(getMyOrder);
  const runCancel = useServerFn(cancelMyOrder);

  const startShopeepayQris = useServerFn(startShopeepayQrisPayment);
  const checkShopeepayQris = useServerFn(checkShopeepayQrisPayment);
  const startDigitalpedia = useServerFn(startDigitalpediaPayment);
  const checkDigitalpedia = useServerFn(checkDigitalpediaPayment);
  const startSennpayy = useServerFn(startSennpayyPayment);
  const checkSennpayy = useServerFn(checkSennpayyPayment);
  const startSumopod = useServerFn(startQrisPayment);
  const checkSumopod = useServerFn(checkQrisPayment);
  const startShopee = useServerFn(startShopeepayPayment);
  const checkShopee = useServerFn(checkShopeepayPayment);

  const orderQ = useQuery({
    queryKey: ["terasppob-order", orderId],
    queryFn: () => fetchOrder({ data: { id: orderId } }),
    enabled: isLoggedIn && Boolean(orderId),
    staleTime: 4_000,
  });

  const data = orderQ.data;
  const order = data?.order ?? null;
  const ppobJob = data?.ppobJob ?? null;
  const payments = Array.isArray(data?.payments) ? data.payments : [];
  const pendingPayment = payments.find((p: any) =>
    ["waiting_payment", "pending", "rejected"].includes(String(p.status ?? "")),
  );

  const [failedProviders, setFailedProviders] = useState<QrisProvider[]>([]);

  const shopeepayQrisMaxAmount = Number(data?.shopeepayQrisMaxAmount ?? 500_000);
  const payableBaseAmount = Number(
    pendingPayment?.expected_amount ?? order?.amount_due ?? order?.total ?? 0,
  );
  const availableProviders: QrisProvider[] = [
    ...(data?.shopeepayQrisAvailable &&
    (payableBaseAmount <= shopeepayQrisMaxAmount ||
      pendingPayment?.provider === "shopeepay_qris")
      ? (["shopeepay_qris"] as const)
      : []),
    ...(data?.digitalpediaAvailable ? (["digitalpedia"] as const) : []),
    ...(data?.sennpayyAvailable ? (["sennpayy"] as const) : []),
    ...(data?.qrisAvailable ? (["sumopod"] as const) : []),
    ...(data?.shopeepayAvailable ? (["shopeepay"] as const) : []),
  ];
  const activeProvider: QrisProvider | null =
    availableProviders.find((p) => !failedProviders.includes(p)) ?? availableProviders[0] ?? null;

  const [qris, setQris] = useState<QrisData | null>(null);
  const [qrImage, setQrImage] = useState<string | null>(null);
  const [remoteQrFailed, setRemoteQrFailed] = useState(false);
  const [qrisLoading, setQrisLoading] = useState(false);
  const [qrisError, setQrisError] = useState<string | null>(null);
  const [checkingPay, setCheckingPay] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [holdingQrisAnim, setHoldingQrisAnim] = useState(false);

  const startedGatewayKeyRef = useRef<string | null>(null);

  const rawAwaitingPayment = order?.status === "awaiting_payment";
  const isAwaitingPayment = Boolean(rawAwaitingPayment || holdingQrisAnim);

  const {
    phase: paidPhase,
    trigger: triggerPaidSequence,
    reset: resetPaidSequence,
  } = useQrisPaidSequence({
    onStart: () => setHoldingQrisAnim(true),
    onComplete: async () => {
      setHoldingQrisAnim(false);
      resetPaidSequence();
      toast.success("Pembayaran diterima. Memproses pengisian ke operator...");
      await Promise.all([
        orderQ.refetch(),
        queryClient.invalidateQueries({ queryKey: ["my-credit"] }),
        queryClient.invalidateQueries({ queryKey: ["terasppob-history"] }),
      ]);
    },
  });
  const isFulfilling =
    !isAwaitingPayment &&
    order &&
    !["cancelled", "expired", "refunded"].includes(order.status) &&
    (ppobJob
      ? ["queued", "dispatching", "pending"].includes(ppobJob.state)
      : ["paid", "processing", "fulfilling"].includes(order.status));

  const isSucceeded =
    ppobJob?.state === "succeeded" ||
    (!ppobJob && (order?.status === "completed" || order?.status === "delivered"));

  const isAutoRefunded = ppobJob?.state === "failed_refunded" || order?.status === "refunded";
  const isReview = ppobJob?.state === "review";
  const isCancelledOrExpired = order?.status === "cancelled" || order?.status === "expired";

  const startGateway = useCallback(
    async (paymentId: string, provider: QrisProvider, refresh = false) => {
      setQrisLoading(true);
      setQrisError(null);
      setRemoteQrFailed(false);
      try {
        const fn =
          provider === "shopeepay_qris"
            ? startShopeepayQris
            : provider === "digitalpedia"
              ? startDigitalpedia
              : provider === "sennpayy"
                ? startSennpayy
                : provider === "shopeepay"
                  ? startShopee
                  : startSumopod;
        const res: any = await (fn as any)({ data: { paymentId, refresh } });
        if (!res?.ok) {
          if (res?.shouldFailover && availableProviders.some((p) => p !== provider)) {
            setFailedProviders((prev) => (prev.includes(provider) ? prev : [...prev, provider]));
            return;
          }
          setQrisError(toSafeUiErrorMessage(res?.error, "Kode QRIS belum dapat dimuat."));
          return;
        }
        setQris(res.qris as QrisData);
      } catch {
        setQrisError("Gagal menyiapkan kode QRIS. Coba muat ulang.");
      } finally {
        setQrisLoading(false);
      }
    },
    [availableProviders, startDigitalpedia, startSennpayy, startShopee, startShopeepayQris, startSumopod],
  );

  // Auto-generate QRIS begitu halaman terbuka pada status awaiting_payment
  useEffect(() => {
    if (!isAwaitingPayment || !pendingPayment?.id || !activeProvider) return;
    const key = `${pendingPayment.id}:${activeProvider}`;
    if (startedGatewayKeyRef.current === key) return;
    startedGatewayKeyRef.current = key;
    void startGateway(pendingPayment.id, activeProvider, false);
  }, [isAwaitingPayment, pendingPayment?.id, activeProvider, startGateway]);

  // Render QR string ke DataURL
  useEffect(() => {
    let active = true;
    setQrImage(null);
    if (!qris?.qrString) return;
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

  const verifyPayment = useCallback(
    async (manualCheck: boolean) => {
      if (!pendingPayment?.id || !activeProvider || !rawAwaitingPayment || paidPhase !== "idle") return;
      setCheckingPay(true);
      try {
        const fn =
          activeProvider === "shopeepay_qris"
            ? checkShopeepayQris
            : activeProvider === "digitalpedia"
              ? checkDigitalpedia
              : activeProvider === "sennpayy"
                ? checkSennpayy
                : activeProvider === "shopeepay"
                  ? checkShopee
                  : checkSumopod;
        const res: any = await (fn as any)({ data: { paymentId: pendingPayment.id } });
        if (!res?.ok) {
          if (manualCheck) {
            toast.error(toSafeUiErrorMessage(res?.error, "Status pembayaran belum dapat diperiksa."));
          }
          return;
        }
        if (res.status === "paid") {
          triggerPaidSequence();
        } else if (manualCheck) {
          toast.info(
            res.cooldownSecondsLeft && res.message
              ? res.message
              : "Pembayaran belum terdeteksi. Coba lagi beberapa saat setelah membayar.",
          );
        }
      } finally {
        setCheckingPay(false);
      }
    },
    [
      pendingPayment?.id,
      activeProvider,
      rawAwaitingPayment,
      paidPhase,
      checkDigitalpedia,
      checkSennpayy,
      checkShopee,
      checkShopeepayQris,
      checkSumopod,
      triggerPaidSequence,
    ],
  );

  // Deteksi otomatis via Realtime (`payments`) + cek segera saat kembali dari e-wallet
  useQrisAutoDetect({
    table: "payments",
    recordId: pendingPayment?.id,
    enabled: Boolean(rawAwaitingPayment && qris && pendingPayment?.id && paidPhase === "idle"),
    onCheckNow: () => void verifyPayment(false),
    onDetectedPaid: () => triggerPaidSequence(),
  });

  // Auto-poll QRIS status
  useEffect(() => {
    if (!rawAwaitingPayment || !qris || !pendingPayment?.id || !activeProvider || paidPhase !== "idle") {
      return;
    }
    const ms =
      activeProvider === "digitalpedia"
        ? 31_000
        : activeProvider === "sennpayy"
          ? 12_000
          : activeProvider === "shopeepay_qris"
            ? 10_000
            : 8_000;
    const id = window.setInterval(() => void verifyPayment(false), ms);
    return () => window.clearInterval(id);
  }, [rawAwaitingPayment, qris, pendingPayment?.id, activeProvider, paidPhase, verifyPayment]);

  // Auto-poll Digiflazz fulfillment status tiap 4 detik saat sedang diproses
  useEffect(() => {
    if (!isFulfilling) return;
    const id = window.setInterval(() => {
      void orderQ.refetch();
    }, 4_000);
    return () => window.clearInterval(id);
  }, [isFulfilling, orderQ]);

  const secondsLeft = useCountdown(qris?.expiredAt ?? order?.expired_at ?? null);
  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const ss = String(secondsLeft % 60).padStart(2, "0");

  async function handleCancel() {
    if (!order || cancelling) return;
    setCancelling(true);
    try {
      const res: any = await runCancel({
        data: { orderId: order.id, reason: "Dibatalkan oleh pembeli dari TerasPPOB" },
      });
      if (!res?.ok) {
        toast.error(toSafeUiErrorMessage(res?.error, "Pesanan tidak dapat dibatalkan."));
        return;
      }
      toast.info("Pesanan telah dibatalkan.");
      await Promise.all([
        orderQ.refetch(),
        queryClient.invalidateQueries({ queryKey: ["terasppob-history"] }),
      ]);
    } catch {
      toast.error("Gagal membatalkan pesanan.");
    } finally {
      setCancelling(false);
    }
  }

  const qrDisplaySrc = qrImage ?? (!remoteQrFailed ? safeExternalHref(qris?.qrImageUrl) : null);

  function handleSaveQr() {
    if (!qrDisplaySrc) return;
    const link = document.createElement("a");
    link.href = qrDisplaySrc;
    link.download = `QRIS-${order?.order_number ?? "TerasPPOB"}.png`;
    link.click();
  }

  const group: PpobGroupKey = resolvePpobGroup(ppobJob?.category || "Pulsa", ppobJob?.brand || "");
  const isPln = group === "pln";
  const productTitle =
    ppobJob?.display_name ||
    (Array.isArray(data?.items) && data.items[0]?.name_snapshot) ||
    "Produk TerasPPOB";
  const targetDisplay = ppobJob?.customer_no
    ? formatPpobTargetPreview(group, ppobJob.customer_no)
    : "-";

  return (
    <div className="mx-auto w-full min-w-0 max-w-2xl px-4 pb-24 pt-3 lg:max-w-3xl lg:px-0 lg:pb-12 lg:pt-0">
      {/* Header Bar */}
      <div className="flex items-center justify-between gap-2 pb-3">
        <div className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            onClick={onGoHistory}
            aria-label="Kembali ke Riwayat TerasPPOB"
            className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-[var(--ppob-text)] transition-colors hover:bg-[var(--ppob-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
          >
            <ArrowLeft className="size-5" aria-hidden="true" />
          </button>
          <h1 className="truncate font-display text-xl font-bold tracking-tight text-[var(--ppob-text)]">
            {isAwaitingPayment ? "Pembayaran TerasPPOB" : "Struk transaksi"}
          </h1>
        </div>
        <button
          type="button"
          disabled={orderQ.isFetching}
          onClick={() => void orderQ.refetch()}
          aria-label="Perbarui status transaksi"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[var(--ppob-line)] bg-[var(--ppob-panel)] px-3.5 text-xs font-semibold text-[var(--ppob-text)] transition-colors hover:border-[var(--ppob-line-strong)]"
        >
          <RefreshCw className={cn("size-3.5", orderQ.isFetching && "animate-spin")} aria-hidden="true" />
          Segarkan
        </button>
      </div>

      {!isLoggedIn ? (
        <section className="ppob-surface-panel rounded-[22px] p-6 text-center">
          <p className="text-sm font-bold">Silakan masuk untuk melihat detail transaksi.</p>
          <Link
            to="/auth"
            search={{ next: `/terasppob?pesanan=${orderId}` } as never}
            className="ppob-cta-btn mt-4 inline-flex min-h-11 items-center rounded-full px-6 text-sm font-bold text-[var(--ppob-go-ink)]"
          >
            Masuk
          </Link>
        </section>
      ) : orderQ.isPending ? (
        <div className="space-y-3">
          <div className="h-44 animate-pulse rounded-[22px] border border-[var(--ppob-line)] bg-[var(--ppob-panel)]" />
          <div className="h-52 animate-pulse rounded-[22px] border border-[var(--ppob-line)] bg-[var(--ppob-panel)]" />
        </div>
      ) : !order || data?.error ? (
        <section className="ppob-surface-panel rounded-[22px] p-6 text-center">
          <AlertTriangle className="mx-auto size-10 text-[var(--ppob-deal)]" aria-hidden="true" />
          <p className="mt-3 text-sm font-bold">Transaksi tidak ditemukan</p>
          <p className="mt-1 text-xs text-[var(--ppob-muted)]">
            Pastikan kamu masuk menggunakan akun yang sama saat membuat transaksi ini.
          </p>
          <button
            type="button"
            onClick={onBackHub}
            className="ppob-cta-btn mt-4 inline-flex min-h-10 items-center rounded-full px-5 text-xs font-bold text-[var(--ppob-go-ink)]"
          >
            Ke Beranda TerasPPOB
          </button>
        </section>
      ) : (
        <div className="space-y-3.5">
          {/* FASE A: MENUNGGU PEMBAYARAN QRIS */}
          {isAwaitingPayment ? (
            <section className="ppob-surface-panel rounded-[24px] p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-[var(--ppob-muted)]">Total bayar QRIS</p>
                  <p className="mt-0.5 font-display text-2xl font-bold tabular-nums text-[var(--ppob-text)]">
                    {formatRupiah(Number(qris?.totalPayment ?? qris?.total ?? order.amount_due ?? order.total))}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ppob-deal)]/45 bg-[var(--ppob-field)] px-3 py-1 font-mono text-xs font-bold tabular-nums text-[var(--ppob-deal)]">
                  <Clock className="size-3.5" aria-hidden="true" />
                  {secondsLeft > 0 ? `${mm}:${ss}` : "Cek status"}
                </span>
              </div>

              {activeProvider ? (
                <div className="mt-4">
                  {qrisLoading ? (
                    <div className="grid h-[250px] place-items-center rounded-2xl border border-[var(--ppob-line)] bg-[var(--ppob-field)] text-center">
                      <div>
                        <span className="ppob-spinner mx-auto" aria-hidden="true" />
                        <p className="mt-3 text-xs font-semibold text-[var(--ppob-muted)]">
                          Menyiapkan kode QRIS...
                        </p>
                      </div>
                    </div>
                  ) : qrisError ? (
                    <div className="rounded-2xl border border-[var(--ppob-danger)]/35 bg-[var(--ppob-danger-soft)] p-4 text-center">
                      <p className="text-xs text-[var(--ppob-danger)]">{qrisError}</p>
                      {pendingPayment?.id ? (
                        <button
                          type="button"
                          onClick={() => void startGateway(pendingPayment.id, activeProvider, true)}
                          className="mt-3 inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[var(--ppob-card)] px-4 text-xs font-semibold text-[var(--ppob-text)]"
                        >
                          <RefreshCw className="size-3.5" aria-hidden="true" />
                          Coba buat QRIS lagi
                        </button>
                      ) : null}
                    </div>
                  ) : qrDisplaySrc || paidPhase !== "idle" ? (
                    <div className="flex flex-col items-center rounded-2xl bg-white p-4 text-[#111827] shadow-inner">
                      <div className="relative flex size-[220px] items-center justify-center overflow-hidden rounded-xl bg-white sm:size-[248px]">
                        {qrDisplaySrc ? (
                          <img
                            src={qrDisplaySrc}
                            alt={`QRIS pembayaran ${order.order_number}`}
                            onError={() => setRemoteQrFailed(true)}
                            className={cn(
                              "size-[220px] object-contain transition-[opacity,transform] duration-200 sm:size-[248px]",
                              paidPhase !== "idle" && "ebry-qris-img-exit",
                            )}
                          />
                        ) : null}
                        <QrisFrameStatusOverlay
                          phase={paidPhase}
                          confirmedSubtitle="Memproses pengisian operator..."
                        />
                      </div>
                      <p className="mt-2 text-center text-[11px] font-semibold text-[#374151]">
                        {paidPhase === "idle"
                          ? "Pindai via GoPay, DANA, OVO, ShopeePay, atau m-Banking"
                          : "Pembayaran terdeteksi otomatis"}
                      </p>
                    </div>
                  ) : null}

                  <div className="mt-4 grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={checkingPay}
                      onClick={() => void verifyPayment(true)}
                      className="ppob-cta-btn inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-4 text-xs font-bold text-[var(--ppob-go-ink)] disabled:opacity-55"
                    >
                      <RefreshCw className={cn("size-3.5", checkingPay && "animate-spin")} aria-hidden="true" />
                      {checkingPay ? "Mengecek..." : "Saya sudah bayar"}
                    </button>
                    {qrDisplaySrc ? (
                      <button
                        type="button"
                        onClick={handleSaveQr}
                        className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-[var(--ppob-line-strong)] bg-[var(--ppob-card)] px-4 text-xs font-semibold text-[var(--ppob-text)] hover:bg-[var(--ppob-hover-strong)]"
                      >
                        <Download className="size-3.5" aria-hidden="true" />
                        Simpan QR
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : (
                <div className="mt-4 rounded-2xl border border-[var(--ppob-line)] bg-[var(--ppob-field)] p-4 text-center">
                  <QrCode className="mx-auto size-8 text-[var(--ppob-muted)]" aria-hidden="true" />
                  <p className="mt-2 text-xs text-[var(--ppob-muted)]">
                    Metode QRIS otomatis sedang nonaktif. Selesaikan pembayaran lewat transfer manual.
                  </p>
                  <Link
                    to="/dashboard/pesanan/$id"
                    params={{ id: order.id }}
                    className="mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-full bg-[var(--ppob-select)] px-4 text-xs font-bold text-[var(--ppob-select-ink)] transition-opacity hover:opacity-90"
                  >
                    Lanjut ke Transfer Manual
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                  </Link>
                </div>
              )}

              <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--ppob-line)] pt-3 text-xs">
                <span className="text-[var(--ppob-muted)]">Pembayaran dicek otomatis</span>
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={() => void handleCancel()}
                  className="font-semibold text-[var(--ppob-danger)] hover:underline disabled:opacity-50"
                >
                  {cancelling ? "Membatalkan..." : "Batalkan pesanan"}
                </button>
              </div>
            </section>
          ) : null}

          {/* FASE B: SEDANG DIPROSES KE PROVIDER */}
          {isFulfilling ? (
            <section
              role="status"
              aria-live="polite"
              className="ppob-surface-panel rounded-[24px] p-5 text-center"
            >
              <span className="ppob-spinner mx-auto" aria-hidden="true" />
              <h2 className="mt-4 font-display text-lg font-bold text-[var(--ppob-text)]">
                Memproses ke operator...
              </h2>
              <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-[var(--ppob-muted)]">
                Pembayaran lunas. Sistem sedang meneruskan {productTitle} ke {targetDisplay}. Nomor SN
                atau Token PLN akan muncul otomatis di sini dalam beberapa detik.
              </p>
              <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-[var(--ppob-select)]/35 bg-[var(--ppob-green-tint)] px-3.5 py-1.5 text-[11.5px] font-semibold text-[var(--ppob-go-text)]">
                <ShieldCheck className="size-4" aria-hidden="true" />
                Dilindungi Auto-Refund 100%
              </div>
            </section>
          ) : null}

          {/* FASE C: SUKSES / AUTO-REFUND / REVIEW / BATAL */}
          {!isAwaitingPayment && !isFulfilling ? (
            <section className="ppob-surface-panel overflow-hidden rounded-[24px]">
              <div className="p-5 text-center">
                {isSucceeded ? (
                  <>
                    <span className="mx-auto grid size-14 place-items-center rounded-full bg-[#C6F432] text-[#08090A] ring-4 ring-[#C6F432]/20">
                      <CheckCircle2 className="size-7" aria-hidden="true" />
                    </span>
                    <p className="mt-3 text-xs font-bold uppercase tracking-wider text-[var(--ppob-go-text)]">
                      Transaksi Berhasil
                    </p>
                  </>
                ) : isAutoRefunded ? (
                  <>
                    <span className="mx-auto grid size-14 place-items-center rounded-full bg-[var(--ppob-danger-soft)] text-[var(--ppob-danger)] ring-4 ring-[var(--ppob-danger)]/15">
                      <RotateCcw className="size-7" aria-hidden="true" />
                    </span>
                    <p className="mt-3 text-xs font-bold uppercase tracking-wider text-[var(--ppob-danger)]">
                      Gagal Operator · Dana Auto-Refund
                    </p>
                  </>
                ) : isReview ? (
                  <>
                    <span className="mx-auto grid size-14 place-items-center rounded-full bg-[var(--ppob-field)] text-[var(--ppob-deal)] ring-4 ring-[var(--ppob-deal)]/20">
                      <Clock className="size-7" aria-hidden="true" />
                    </span>
                    <p className="mt-3 text-xs font-bold uppercase tracking-wider text-[var(--ppob-deal)]">
                      Dalam Pemeriksaan Tim
                    </p>
                  </>
                ) : (
                  <>
                    <span className="mx-auto grid size-14 place-items-center rounded-full bg-[var(--ppob-danger-soft)] text-[var(--ppob-danger)]">
                      <XCircle className="size-7" aria-hidden="true" />
                    </span>
                    <p className="mt-3 text-xs font-bold uppercase tracking-wider text-[var(--ppob-danger)]">
                      {isCancelledOrExpired && order.status === "expired"
                        ? "Pembayaran Kedaluwarsa"
                        : "Transaksi Dibatalkan"}
                    </p>
                  </>
                )}

                <p className="mt-1 font-display text-3xl font-bold tabular-nums text-[var(--ppob-text)]">
                  {formatRupiah(Number(order.total))}
                </p>
                <p className="mt-1 text-xs text-[var(--ppob-muted)]">
                  {productTitle} · {formatTimestamp(ppobJob?.completed_at ?? order.paid_at ?? order.created_at)}
                </p>

                {/* KOTAK SPOTLIGHT SN / TOKEN PLN 20 DIGIT */}
                {ppobJob?.provider_sn ? (
                  <div className="mt-5 rounded-2xl border border-[var(--ppob-select)]/30 bg-[var(--ppob-green-tint)] p-4 text-left">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--ppob-go-text)]">
                        {isPln ? "Token Listrik PLN (20 Digit)" : "Serial Number (SN) Resmi"}
                      </span>
                      <PpobCopyButton
                        value={ppobJob.provider_sn}
                        label={isPln ? "Salin Token" : "Salin SN"}
                      />
                    </div>
                    <p className="mt-2 select-all break-all font-mono text-lg font-bold tracking-wider text-[var(--ppob-text)] sm:text-xl">
                      {isPln ? formatPlnTokenDisplay(ppobJob.provider_sn) : ppobJob.provider_sn}
                    </p>
                  </div>
                ) : isAutoRefunded ? (
                  <p className="mt-4 rounded-2xl border border-[var(--ppob-line)] bg-[var(--ppob-field)] px-4 py-3 text-xs leading-relaxed text-[var(--ppob-muted)]">
                    Pengisian gagal diproses oleh operator ({ppobJob?.provider_message ?? "gangguan provider"}).
                    Dana {formatRupiah(Number(order.total))} telah dikembalikan otomatis ke Saldo Ebrystore kamu.
                  </p>
                ) : null}
              </div>
            </section>
          ) : null}

          {/* KARTU RINCIAN TRANSAKSI TERASPPOB */}
          <section className="ppob-surface-panel rounded-[22px] p-4 sm:p-5">
            <div className="flex items-center gap-3 pb-3.5 border-b border-[var(--ppob-line)]">
              <OperatorBadge brand={ppobJob?.brand || group} size={42} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-[15px] font-bold text-[var(--ppob-text)]">
                  {productTitle}
                </p>
                <p className="truncate font-mono text-xs text-[var(--ppob-muted)]">
                  {targetDisplay}
                  {ppobJob?.customer_label ? ` · ${ppobJob.customer_label}` : ""}
                </p>
              </div>
            </div>

            <dl className="mt-3 space-y-2 text-[13px]">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-[var(--ppob-muted)]">Nomor pesanan</dt>
                <dd className="flex items-center gap-1.5 font-mono text-xs font-semibold">
                  <span>{order.order_number}</span>
                  <PpobCopyButton value={order.order_number} label="nomor pesanan" compact />
                </dd>
              </div>
              {ppobJob?.ref_id ? (
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-[var(--ppob-muted)]">Referensi provider</dt>
                  <dd className="font-mono text-xs font-medium text-[var(--ppob-text)]">
                    {ppobJob.ref_id}
                  </dd>
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-3">
                <dt className="text-[var(--ppob-muted)]">Biaya admin</dt>
                <dd className="font-semibold text-[var(--ppob-go-text)]">Gratis</dd>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-dashed border-[var(--ppob-line-strong)] pt-2.5">
                <dt className="font-bold text-[var(--ppob-text)]">Total pembayaran</dt>
                <dd className="font-display text-base font-bold tabular-nums text-[var(--ppob-text)]">
                  {formatRupiah(Number(order.total))}
                </dd>
              </div>
            </dl>
          </section>

          {/* AKSI BAWAH */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {ppobJob?.customer_no ? (
              <button
                type="button"
                onClick={() => onRepeatOrder(group, ppobJob.customer_no)}
                className="ppob-cta-btn flex min-h-12 items-center justify-center gap-2 rounded-full px-5 text-sm font-bold text-[var(--ppob-go-ink)] transition-transform active:scale-[0.98]"
              >
                <RotateCcw className="size-4" aria-hidden="true" />
                Beli lagi
              </button>
            ) : (
              <button
                type="button"
                onClick={onBackHub}
                className="ppob-cta-btn flex min-h-12 items-center justify-center gap-2 rounded-full px-5 text-sm font-bold text-[var(--ppob-go-ink)]"
              >
                Ke Beranda TerasPPOB
              </button>
            )}
            <button
              type="button"
              onClick={onGoHistory}
              className="flex min-h-12 items-center justify-center gap-2 rounded-full border border-[var(--ppob-line-strong)] bg-[var(--ppob-panel)] px-5 text-sm font-bold text-[var(--ppob-text)] transition-colors hover:bg-[var(--ppob-hover)]"
            >
              <ReceiptText className="size-4" aria-hidden="true" />
              Lihat Riwayat
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
