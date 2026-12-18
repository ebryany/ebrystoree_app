import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  MetaArrowLeftIcon as ArrowLeft,
  MetaBanknoteIcon as Banknote,
  MetaCaretDownIcon as ChevronDown,
  MetaCheckCircleIcon as CheckCircle2,
  MetaPackageIcon as Package,
  MetaQrCodeIcon as QrCode,
  MetaSpinnerIcon as Loader2,
  MetaTimeIcon as Clock,
  MetaWalletIcon as Wallet,
} from "@/components/icons/meta-icons";

import { AdminError, AdminLoading } from "@/components/admin/admin-ui";
import {
  AssignmentSummary,
  ProgressList,
  ResultList,
  RevisionList,
} from "@/components/fulfillment/fulfillment-panel";
import { LiveOrderTimeline } from "@/components/ebry/live-timeline";
import { QrisPayment, type QrisProvider } from "@/components/ebry/qris-payment";
import { ManualPayment } from "@/components/ebry/manual-payment";
import { DigitalReceiptPanel } from "@/components/ebry/digital-receipt";
import { PpobReceiptSlot } from "@/components/ebry/ppob-receipt-slot";
import { OrderReceiptTicket } from "@/components/ebry/order-receipt-ticket";
import { MarketplaceServiceOrderDetail } from "@/components/ebry/marketplace-service-order";
import { canSubmitManualProof } from "@/lib/manual-payment";
import { StatusPill } from "@/components/ebry/status";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import {
  applyCreditToOrder,
  cancelMyOrder,
  getMyCredit,
  getMyOrder,
  requestMyRefund,
} from "@/lib/orders.functions";
import { switchPaymentToManual } from "@/lib/payments.functions";
import { getOrderFulfillment, reviewJobResult } from "@/lib/fulfillment.functions";
import { getServiceOrderDetail } from "@/lib/marketplace-service.functions";
import {
  approveServicePreviewAndUnlockFinal,
  getOrderPaymentStages,
} from "@/lib/service-offers.functions";
import { formatRupiah } from "@/lib/format";
import { PAYMENT_STATUS_LABEL } from "@/lib/transaction-labels";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/dashboard/pesanan/$id")({
  head: () => ({
    meta: [
      { title: "Detail Pesanan | Ebrystore" },
      {
        name: "description",
        content: "Rincian pesanan, instruksi pembayaran, dan riwayat status pesanan Ebrystore.",
      },
      { property: "og:title", content: "Detail Pesanan | Ebrystore" },
      { property: "og:description", content: "Rincian pesanan dan pembayaran Anda." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DetailPesanan,
});

function DetailPesanan() {
  const { id } = Route.useParams();
  const queryClient = useQueryClient();
  const fetchOrder = useServerFn(getMyOrder);
  const cancelOrder = useServerFn(cancelMyOrder);
  const requestRefund = useServerFn(requestMyRefund);

  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [revisionReason, setRevisionReason] = useState("");

  const { data, isPending, error } = useQuery({
    queryKey: ["my-order", id],
    queryFn: () => fetchOrder({ data: { id } }),
    refetchInterval: (query) => {
      const jobState = query.state.data?.ppobJob?.state;
      const ordStatus = query.state.data?.order?.status;
      if (
        ordStatus === "paid" &&
        (jobState === "queued" || jobState === "dispatching" || jobState === "pending")
      ) {
        return 4_000;
      }
      return false;
    },
  });
  const fetchFulfillment = useServerFn(getOrderFulfillment);
  const reviewResult = useServerFn(reviewJobResult);
  const { data: fulfillment } = useQuery({
    queryKey: ["order-fulfillment", id],
    queryFn: () => fetchFulfillment({ data: { orderId: id } }),
    enabled: data?.order?.order_type === "service",
  });

  const fetchCredit = useServerFn(getMyCredit);
  const applyCredit = useServerFn(applyCreditToOrder);
  const switchManual = useServerFn(switchPaymentToManual);
  const { data: credit } = useQuery({ queryKey: ["my-credit"], queryFn: () => fetchCredit({}) });
  const [applyingCredit, setApplyingCredit] = useState(false);
  const [switchingManual, setSwitchingManual] = useState(false);
  const [useQris, setUseQris] = useState(false);
  const [qrisChoice, setQrisChoice] = useState<QrisProvider | null>(null);
  const [failedOverProviders, setFailedOverProviders] = useState<QrisProvider[]>([]);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [holdingQrisAnim, setHoldingQrisAnim] = useState(false);
  const wasShowingQrisRef = useRef(false);

  // Query yang sama dengan MarketplaceServiceOrderDetail; React Query berbagi
  // cache sehingga timeline dan panel tidak melakukan fetch ganda.
  const fetchServiceOrder = useServerFn(getServiceOrderDetail);
  const { data: serviceOrder } = useQuery({
    queryKey: ["service-order", id],
    queryFn: () => fetchServiceOrder({ data: { orderId: id } }),
    enabled: data?.order?.order_type === "marketplace_service",
    refetchInterval: 15_000,
  });

  const fetchPaymentStages = useServerFn(getOrderPaymentStages);
  const unlockFinalStage = useServerFn(approveServicePreviewAndUnlockFinal);
  const [unlockingFinal, setUnlockingFinal] = useState(false);
  const { data: stageData } = useQuery({
    queryKey: ["order-payment-stages", id],
    queryFn: () => fetchPaymentStages({ data: { orderId: id } }),
    enabled:
      data?.order?.order_type === "marketplace_service" || data?.order?.order_type === "service",
    staleTime: 15_000,
  });
  const paymentStages = stageData?.stages ?? [];

  useRealtimeRefresh({
    channel: `order-${id}`,
    tables: [
      "orders",
      "payments",
      "operator_assignments",
      "job_progress",
      "job_results",
      "job_revisions",
      "order_status_histories",
      "marketplace_service_orders",
      "marketplace_service_deliveries",
      "marketplace_service_events",
    ],
    keys: [
      ["my-order", id],
      ["digital-receipt", id],
      ["order-fulfillment", id],
      ["service-order", id],
      ["my-orders"],
      ["customer-summary"],
    ],
  });

  // Tahan unmount kartu QRIS sesaat bila webhook Realtime menyelesaikan pembayaran terlebih dahulu
  // agar animasi QRIS hilang -> loading -> centang hijau di tengah kotak selalu sempat tampil penuh.
  const liveOrderStatus = data?.order?.status;
  const livePayment = data?.payments?.[0];
  const liveRawCanPay = Boolean(
    liveOrderStatus === "awaiting_payment" &&
      livePayment &&
      ["waiting_payment", "pending", "rejected"].includes(livePayment.status),
  );
  const liveHasQrisMethod = Boolean(
    data?.shopeepayQrisAvailable ||
      data?.qrisAvailable ||
      data?.shopeepayAvailable ||
      data?.sennpayyAvailable ||
      data?.digitalpediaAvailable,
  );
  const liveManualReady = Boolean(
    data && data.manualAvailable !== false && data.manualAccount?.active,
  );
  const liveShowQris = liveHasQrisMethod && (useQris || !liveManualReady);

  useEffect(() => {
    if (liveRawCanPay && liveShowQris) {
      wasShowingQrisRef.current = true;
      return;
    }
    if (
      wasShowingQrisRef.current &&
      !liveRawCanPay &&
      liveOrderStatus &&
      !["cancelled", "expired", "draft", "awaiting_payment"].includes(liveOrderStatus)
    ) {
      wasShowingQrisRef.current = false;
      setHoldingQrisAnim(true);
    }
  }, [liveOrderStatus, liveRawCanPay, liveShowQris]);

  if (isPending) return <AdminLoading label="Memuat pesanan…" />;
  if (error) return <AdminError />;
  if (!data.order) return <AdminError message="Pesanan tidak ditemukan." />;

  const order = data.order;
  const ppobJob = data.ppobJob ?? null;
  const isPpobOrder = Boolean(ppobJob);
  const payment = data.payments[0];
  const rawCanPay =
    order.status === "awaiting_payment" &&
    payment &&
    ["waiting_payment", "pending", "rejected"].includes(payment.status);
  const canPay = Boolean(rawCanPay || (holdingQrisAnim && payment));

  // Metode pembayaran mengikuti saklar admin (satu sumber kebenaran di server).
  const manualEnabled = data.manualAvailable !== false && data.manualAccount.active;
  const sumopodEnabled = data.qrisAvailable === true;
  const shopeepayEnabled = data.shopeepayAvailable === true;
  const sennpayyEnabled = data.sennpayyAvailable === true;
  const digitalpediaEnabled = data.digitalpediaAvailable === true;
  const shopeepayQrisMaxAmount = Number(data.shopeepayQrisMaxAmount ?? 500_000);
  const payableBaseAmount = Number(payment?.expected_amount ?? order.amount_due ?? order.total ?? 0);
  const shopeepayQrisEnabled =
    data.shopeepayQrisAvailable === true &&
    !failedOverProviders.includes("shopeepay_qris") &&
    (payableBaseAmount <= shopeepayQrisMaxAmount || payment?.provider === "shopeepay_qris");
  const enabledQrisProviders: readonly (readonly [QrisProvider, string])[] = [
    ...(shopeepayQrisEnabled ? ([["shopeepay_qris", "QRIS 0% Fee"]] as const) : []),
    ...(digitalpediaEnabled ? ([["digitalpedia", "QRIS DigitalPedia"]] as const) : []),
    ...(sennpayyEnabled ? ([["sennpayy", "QRIS SennPayy"]] as const) : []),
    ...(sumopodEnabled ? ([["sumopod", "QRIS"]] as const) : []),
    ...(shopeepayEnabled ? ([["shopeepay", "ShopeePay QRIS"]] as const) : []),
  ];
  const qrisEnabled = enabledQrisProviders.length > 0;
  const isProviderEnabled = (p: QrisProvider | null): p is QrisProvider =>
    Boolean(p && enabledQrisProviders.some(([key]) => key === p));
  // Provider QRIS: pilihan pembeli, lalu provider yang sedang dipakai tagihan ini.
  const qrisProvider: QrisProvider = isProviderEnabled(qrisChoice)
    ? qrisChoice
    : payment?.provider === "shopeepay_qris" && shopeepayQrisEnabled
      ? "shopeepay_qris"
      : payment?.provider === "digitalpedia" && digitalpediaEnabled
        ? "digitalpedia"
        : payment?.provider === "sennpayy" && sennpayyEnabled
          ? "sennpayy"
          : payment?.provider === "shopeepay" && shopeepayEnabled
            ? "shopeepay"
            : payment?.provider === "sumopod" && sumopodEnabled
              ? "sumopod"
              : (enabledQrisProviders[0]?.[0] ?? "sumopod");

  const manualConfigured =
    manualEnabled &&
    data.manualAccount.method.toLowerCase() === "dana" &&
    Boolean(data.manualAccount.number.trim() && data.manualAccount.holder.trim());
  const manualEligible =
    manualConfigured &&
    Boolean(payment) &&
    order.status === "awaiting_payment" &&
    ["waiting_payment", "pending", "rejected"].includes(payment.status) &&
    payment.reupload_count <= data.manualAccount.reuploadLimit &&
    (!payment.expired_at || new Date(payment.expired_at).getTime() > Date.now());
  const manualReady =
    manualConfigured &&
    payment &&
    canSubmitManualProof(payment, order.status, Date.now(), data.manualAccount.reuploadLimit);

  const showQris = qrisEnabled && (useQris || !manualReady);
  const noMethodAvailable = canPay && !manualEligible && !qrisEnabled;
  const canCancel = order.status === "awaiting_payment";
  const canRefund = isPpobOrder
    ? false
    : order.order_type === "digital_product"
      ? order.status === "paid"
      : order.order_type !== "marketplace_service" &&
        [
          "paid",
          "academic_review",
          "waiting_customer_data",
          "waiting_assignment",
          "assigned",
          "queued",
          "in_progress",
          "waiting_customer_review",
          "completed",
        ].includes(order.status);
  // Sebelum bukti transfer diunggah, halaman hanya menampilkan item dan cara bayar.
  // Lini masa dan rincian jasa muncul setelah pembayaran masuk proses verifikasi.
  const showProgress =
    order.order_type !== "marketplace_service" ||
    ["payment_under_review", "paid", "completed", "refunded", "refund_processing"].includes(
      order.status,
    ) ||
    (payment ? payment.status !== "waiting_payment" && payment.status !== "pending" : false);

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["my-order", id] });
    await queryClient.invalidateQueries({ queryKey: ["digital-receipt", id] });
    await queryClient.invalidateQueries({ queryKey: ["my-orders"] });
    await queryClient.invalidateQueries({ queryKey: ["customer-summary"] });
    await queryClient.invalidateQueries({ queryKey: ["my-credit"] });
  }

  async function handleUseCredit() {
    setApplyingCredit(true);
    const result = await applyCredit({ data: { orderId: order.id } });
    setApplyingCredit(false);
    if (!result.ok) return toast.error(result.error);
    const settledNow = Boolean(result.settled || Number(result.amount_due) === 0);
    // Saat lunas penuh, kartu notifikasi `order.paid` dari server sudah muncul (hindari toast ganda).
    if (!settledNow) {
      toast.success(
        `Saldo terpakai ${formatRupiah(result.credit_used)}. Sisa: ${formatRupiah(result.amount_due)}.`,
      );
    }
    await refresh();
    if (settledNow) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  async function handleSelectMethod(nextQris: boolean) {
    if (nextQris) {
      setUseQris(true);
      return;
    }
    if (manualReady || !payment) {
      setUseQris(false);
      return;
    }
    setSwitchingManual(true);
    const res = await switchManual({ data: { paymentId: payment.id } });
    setSwitchingManual(false);
    if (!res.ok) return toast.error(res.error);
    setUseQris(false);
    await refresh();
  }

  async function handleCancel() {
    if (reason.trim().length < 5) {
      toast.error("Alasan pembatalan minimal 5 karakter.");
      return;
    }
    setBusy(true);
    const result = await cancelOrder({ data: { orderId: order.id, reason: reason.trim() } });
    setBusy(false);
    if (!result.ok) return toast.error(result.error);
    // Tanpa toast sukses: kartu notifikasi "Pesanan dibatalkan" dari server sudah muncul.
    setReason("");
    await refresh();
  }

  async function handleRefund() {
    if (reason.trim().length < 10) {
      toast.error("Alasan refund minimal 10 karakter.");
      return;
    }
    setBusy(true);
    try {
      const result = await requestRefund({ data: { orderId: order.id, reason: reason.trim() } });
      if (!result.ok) return toast.error(result.error);
      toast.success("Pengajuan refund dikirim ke admin.");
      setReason("");
      await refresh();
    } catch {
      toast.error("Pengajuan belum terpastikan. Muat ulang status sebelum mencoba kembali.");
    } finally {
      setBusy(false);
    }
  }

  async function handleReview(decision: "approve" | "revision") {
    if (decision === "revision" && revisionReason.trim().length < 5) {
      return toast.error("Jelaskan alasan revisi minimal 5 karakter.");
    }
    setBusy(true);
    const result: any = await reviewResult({
      data: {
        orderId: order.id,
        decision,
        reason: decision === "revision" ? revisionReason.trim() : null,
      },
    });
    setBusy(false);
    if (!result.ok) return toast.error(result.error);
    toast.success(
      decision === "approve" ? "Hasil disetujui, pesanan selesai." : "Permintaan revisi dikirim.",
    );
    setRevisionReason("");
    await queryClient.invalidateQueries({ queryKey: ["order-fulfillment", id] });
    await refresh();
  }

  const amountDue = Number(order.amount_due ?? order.total);
  const creditUsed = Number(order.credit_used ?? 0);
  const balance = credit?.balance ?? 0;
  const creditCoversAll = balance >= amountDue;
  const showMethodSwitch = manualEligible && qrisEnabled;
  const itemCount = data.items.reduce((sum: number, item: any) => sum + Number(item.quantity || 1), 0);

  const renderSummaryBody = (showHeading: boolean) => (
    <>
      {showHeading ? (
        <div className="mb-4 flex items-baseline justify-between gap-3 border-b border-border/80 pb-3">
          <h2
            id="summary-title"
            className="font-display text-base font-semibold tracking-tight text-foreground"
          >
            Ringkasan pesanan
          </h2>
          <span className="text-xs text-muted-foreground tabular-nums">{itemCount} item</span>
        </div>
      ) : (
        <h2
          id="summary-title"
          className="mb-4 font-display text-base font-semibold tracking-tight text-foreground"
        >
          Ringkasan pesanan
        </h2>
      )}
      <ul className="space-y-3">
        {data.items.map((item: any) => (
          <li key={item.id} className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg border border-border/80 bg-surface text-muted-foreground">
              <Package className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm font-medium leading-snug text-foreground">
                {item.name_snapshot}
              </p>
              <p className="text-xs tabular-nums text-muted-foreground">
                {item.quantity} x{" "}
                {formatRupiah(Number(item.total) / Number(item.quantity || 1))}
              </p>
            </div>
            <p className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
              {formatRupiah(Number(item.total))}
            </p>
          </li>
        ))}
      </ul>
      <dl className="mt-4 space-y-2 border-t border-border/80 pt-4 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Subtotal</dt>
          <dd className="tabular-nums">{formatRupiah(Number(order.subtotal))}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Biaya admin</dt>
          <dd className="tabular-nums">{formatRupiah(Number(order.admin_fee))}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-4 border-t border-border/70 pt-3">
          <dt className="font-semibold text-foreground">Total pesanan</dt>
          <dd className="font-display text-xl font-bold tabular-nums text-foreground">
            {formatRupiah(Number(order.total))}
          </dd>
        </div>
        {creditUsed > 0 ? (
          <>
            <div className="flex justify-between gap-4 border-t border-border/60 pt-2">
              <dt className="text-muted-foreground">Saldo terpakai</dt>
              <dd className="tabular-nums text-success">-{formatRupiah(creditUsed)}</dd>
            </div>
            <div className="flex justify-between gap-4 font-semibold">
              <dt>Sisa tagihan</dt>
              <dd className="tabular-nums">
                {amountDue === 0 ? "Lunas pakai saldo" : formatRupiah(amountDue)}
              </dd>
            </div>
          </>
        ) : null}
      </dl>
    </>
  );

  const invoiceListBlock =
    data.payments.length > 0 ? (
      <section className={cn(canPay ? "rounded-2xl border border-border/80 bg-card p-4 sm:p-5" : "mt-5 border-t border-border/80 pt-4")}>
        <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          Tagihan
        </h3>
        <ul className="mt-2.5 space-y-2.5">
          {data.payments.map((p: any) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-mono text-xs">{p.payment_number}</p>
                <p className="text-xs tabular-nums text-muted-foreground">
                  {p.provider === "credit" && Number(p.expected_amount) === 0
                    ? `Dibayar saldo (${formatRupiah(creditUsed)})`
                    : formatRupiah(Number(p.expected_amount))}
                </p>
              </div>
              <StatusPill
                value={p.status}
                kind="payment"
                label={PAYMENT_STATUS_LABEL[p.status] ?? p.status}
              />
            </li>
          ))}
        </ul>
      </section>
    ) : null;

  const cancelOrRefundBlock =
    canCancel || canRefund ? (
      <details
        className={cn(
          "ebry-faq-details group",
          canPay
            ? "rounded-2xl border border-border/80 bg-card px-4 py-1 sm:px-5"
            : "border-t border-border/80 pt-4",
        )}
        open={reason.length > 0 || undefined}
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
          <span>{canCancel ? "Ingin membatalkan pesanan?" : "Ajukan refund"}</span>
          <ChevronDown
            className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none"
            aria-hidden="true"
          />
        </summary>
        <div className="pb-4 pt-2">
          <Label htmlFor="reason">Alasan</Label>
          <Textarea
            id="reason"
            value={reason}
            maxLength={500}
            rows={3}
            onChange={(e) => setReason(e.target.value)}
            className="mt-1.5"
            placeholder={
              canCancel ? "Contoh: salah pilih produk" : "Jelaskan alasan pengajuan refund"
            }
          />
          <p className="mt-1.5 text-xs text-muted-foreground">
            {canCancel
              ? "Pesanan yang dibatalkan tidak dapat dipulihkan. Jangan batalkan bila sudah transfer."
              : "Dana refund yang disetujui masuk ke Saldo Ebrystore. Akses unduhan atau kode ditangguhkan selama peninjauan refund."}
          </p>
          <Button
            variant={canCancel ? "destructive" : "outline"}
            className="mt-3 min-h-11 w-full"
            disabled={busy}
            onClick={canCancel ? handleCancel : handleRefund}
          >
            {busy ? "Memproses..." : canCancel ? "Batalkan pesanan" : "Ajukan refund"}
          </Button>
        </div>
      </details>
    ) : null;

  const timelineElement = showProgress ? (
    <LiveOrderTimeline
      order={order}
      histories={data.histories ?? []}
      payments={data.payments ?? []}
      fulfillment={fulfillment}
      serviceEvents={serviceOrder?.events ?? []}
      serviceWorkState={serviceOrder?.contract?.work_state ?? null}
      realtimeChannel={`order-${id}`}
    />
  ) : null;

  return (
    <div className={cn(canPay ? "space-y-5 sm:space-y-6" : "space-y-7 sm:space-y-8")}>
      <header className={cn("min-w-0 border-b border-border/80", canPay ? "pb-4" : "pb-5")}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            to="/dashboard/pesanan"
            search={{ filter: "all" }}
            className="-ml-1 inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Daftar pesanan
          </Link>
          <p className="text-xs text-muted-foreground tabular-nums">
            {new Date(order.created_at).toLocaleString("id-ID", {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </p>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h1 className="min-w-0 break-all font-display text-xl font-semibold tracking-[-0.03em] text-foreground sm:text-2xl">
            {order.order_number}
          </h1>
          <StatusPill value={order.status} kind="order" />
        </div>
      </header>

      {/* Strip Progres Pembayaran Bertahap (DP 50% + Pelunasan 50%) bila pesanan berasal dari Penawaran Jasa */}
      {paymentStages.length > 1 ? (
        <section
          aria-label="Tahapan pembayaran jasa"
          className="rounded-2xl border border-border/80 bg-card p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-display text-sm font-semibold text-foreground">
              Skema Pembayaran Bertahap (Escrow)
            </p>
            {paymentStages.some((s) => s.stage_code === "dp" && s.status === "paid") &&
            paymentStages.some((s) => s.stage_code === "final" && s.status === "locked") ? (
              <Button
                type="button"
                disabled={unlockingFinal}
                onClick={async () => {
                  setUnlockingFinal(true);
                  try {
                    const res = await unlockFinalStage({ data: { orderId: order.id } });
                    if (!res.ok) {
                      toast.error(res.error);
                      return;
                    }
                    toast.success("Pratinjau disetujui. Tagihan pelunasan kini siap dibayar.");
                    await Promise.all([
                      queryClient.invalidateQueries({ queryKey: ["order-payment-stages", id] }),
                      queryClient.invalidateQueries({ queryKey: ["my-order", id] }),
                      queryClient.invalidateQueries({ queryKey: ["service-order", id] }),
                    ]);
                  } finally {
                    setUnlockingFinal(false);
                  }
                }}
                className="min-h-10 text-xs"
              >
                {unlockingFinal ? "Membuka pelunasan..." : "Setujui Pratinjau & Buka Pelunasan"}
              </Button>
            ) : null}
          </div>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {paymentStages.map((st) => {
              const stLabel =
                st.status === "paid"
                  ? "Lunas"
                  : st.status === "payable"
                    ? "Siap dibayar"
                    : st.status === "locked"
                      ? "Menunggu pratinjau"
                      : st.status;
              return (
                <div
                  key={st.id}
                  className={cn(
                    "rounded-xl border px-3.5 py-2.5",
                    st.status === "paid"
                      ? "border-[#3B6300]/25 bg-[#EDF8C8]/75 dark:border-[#C6F432]/30 dark:bg-[#C6F432]/12"
                      : st.status === "payable"
                        ? "border-foreground/30 bg-surface"
                        : "border-border bg-surface/50",
                  )}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-foreground">{st.title}</span>
                    <span className="font-medium text-muted-foreground">{stLabel}</span>
                  </div>
                  <p className="mt-1 font-display text-sm font-bold tabular-nums text-foreground">
                    {formatRupiah(st.amount)}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {canPay ? (
        <>
          {/* Mode Checkout Aktif (Opsi A):
              Desktop: Ringkasan & Metode di Kiri, Kartu QRIS/Manual Sticky di Kanan.
              Mobile: Bar Ringkasan 1 baris + Kartu QRIS langsung terlihat penuh di atas layar. */}
          <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-start lg:gap-x-8 lg:gap-y-5">
            {/* Blok 1: Ringkasan Pesanan + Saldo Aktif (>0) + Pilih Metode */}
            <div className="min-w-0 space-y-4 lg:col-start-1">
              <section
                aria-labelledby="summary-title"
                className="min-w-0 overflow-hidden rounded-2xl border border-border bg-card"
              >
                {/* Mobile compact 1-row bar agar QRIS langsung muncul above-the-fold */}
                <button
                  type="button"
                  aria-expanded={summaryOpen}
                  aria-controls="checkout-summary-body"
                  onClick={() => setSummaryOpen((prev) => !prev)}
                  className="flex min-h-13 w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-surface/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring lg:hidden"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface text-muted-foreground">
                      <Package className="size-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-foreground">
                        {data.items[0]?.name_snapshot ?? "Ringkasan pesanan"}
                      </span>
                      <span className="block text-xs text-muted-foreground tabular-nums">
                        {itemCount} item · {summaryOpen ? "Tutup rincian" : "Lihat rincian"}
                      </span>
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <span className="font-display text-base font-bold tabular-nums text-foreground">
                      {formatRupiah(amountDue)}
                    </span>
                    <ChevronDown
                      className={cn(
                        "size-4 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none",
                        summaryOpen && "rotate-180",
                      )}
                      aria-hidden="true"
                    />
                  </span>
                </button>

                <div
                  id="checkout-summary-body"
                  className={cn(
                    "border-t border-border/80 p-4 sm:p-5 lg:block lg:border-t-0",
                    summaryOpen ? "block" : "hidden",
                  )}
                >
                  {renderSummaryBody(true)}
                </div>
              </section>

              {creditUsed === 0 && balance > 0 ? (
                <div className="flex flex-col gap-3 rounded-2xl border border-accent/40 bg-accent/5 p-4 sm:flex-row sm:items-center">
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent/15 text-accent">
                    <Wallet className="size-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground">
                      Saldo Ebrystore {formatRupiah(balance)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {creditCoversAll
                        ? "Cukup untuk melunasi pesanan ini tanpa scan QRIS."
                        : "Pakai untuk mengurangi tagihan, sisanya bayar lewat QRIS."}
                    </p>
                  </div>
                  <Button
                    className="min-h-11 w-full sm:w-auto"
                    disabled={applyingCredit}
                    onClick={handleUseCredit}
                  >
                    {applyingCredit ? (
                      <>
                        <Loader2
                          className="size-4 animate-spin motion-reduce:animate-none"
                          aria-hidden="true"
                        />
                        Menerapkan...
                      </>
                    ) : creditCoversAll ? (
                      "Bayar pakai saldo"
                    ) : (
                      `Pakai saldo ${formatRupiah(Math.min(balance, amountDue))}`
                    )}
                  </Button>
                </div>
              ) : null}

              {creditUsed > 0 ? (
                <div className="flex items-center gap-3 rounded-2xl border border-success/30 bg-success/5 p-3.5">
                  <CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden="true" />
                  <p className="text-sm">
                    Saldo terpakai <strong>{formatRupiah(creditUsed)}</strong>. Sisa tagihan{" "}
                    <strong>{formatRupiah(amountDue)}</strong>.
                  </p>
                </div>
              ) : null}

              {showMethodSwitch ? (
                <div className="space-y-2 rounded-2xl border border-border bg-card p-3.5 sm:p-4">
                  <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                    Metode pembayaran
                  </p>
                  <div
                    role="radiogroup"
                    aria-label="Metode pembayaran"
                    className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1"
                  >
                    {(
                      [
                        [true, "QRIS", QrCode],
                        [false, `Transfer ${data.manualAccount.method}`, Banknote],
                      ] as const
                    ).map(([value, label, Icon]) => {
                      const selected = value ? showQris : !showQris && Boolean(manualReady);
                      return (
                        <button
                          key={label}
                          type="button"
                          role="radio"
                          disabled={switchingManual}
                          aria-checked={selected}
                          onClick={() => void handleSelectMethod(value)}
                          className={cn(
                            "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60",
                            selected
                              ? "bg-card text-foreground shadow-sm"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          <Icon className="size-4" aria-hidden="true" />
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {showQris && enabledQrisProviders.length > 1 ? (
                <div className="space-y-2 rounded-2xl border border-border bg-card p-3.5 sm:p-4">
                  <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                    Jalur QRIS
                  </p>
                  <div
                    className={cn(
                      "grid gap-2",
                      enabledQrisProviders.length >= 3
                        ? "grid-cols-1 sm:grid-cols-3"
                        : "grid-cols-2",
                    )}
                    role="radiogroup"
                    aria-label="Penyedia QRIS"
                  >
                    {enabledQrisProviders.map(([value, label]) => (
                      <Button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={qrisProvider === value}
                        variant={qrisProvider === value ? "default" : "outline"}
                        className="min-h-11"
                        onClick={() => setQrisChoice(value)}
                      >
                        {label}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            {/* Blok 2: Kartu Fokus Pembayaran (Sticky Kanan di Desktop, Langsung di Atas di Mobile) */}
            <section
              aria-labelledby="pay-title"
              className="min-w-0 space-y-4 lg:sticky lg:top-20 lg:col-start-2 lg:row-span-2 lg:row-start-1"
            >
              <h2 id="pay-title" className="sr-only">
                Selesaikan pembayaran
              </h2>

              {!qrisEnabled && manualEligible && !manualReady ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4">
                  <p className="text-sm text-muted-foreground">
                    Tagihan ini sebelumnya memakai QRIS. Beralih ke transfer{" "}
                    {data.manualAccount.method} untuk mengunggah bukti pembayaran.
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    className="min-h-11"
                    disabled={switchingManual}
                    onClick={() => void handleSelectMethod(false)}
                  >
                    {switchingManual
                      ? "Mengalihkan..."
                      : `Gunakan transfer ${data.manualAccount.method}`}
                  </Button>
                </div>
              ) : null}

              {manualReady && !useQris ? (
                <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
                  <ManualPayment
                    key={payment.id}
                    paymentId={payment.id}
                    amount={Number(payment.expected_amount)}
                    expiredAt={payment.expired_at}
                    submissionCount={payment.reupload_count}
                    account={data.manualAccount}
                    instruction={data.instruction}
                    onSubmitted={refresh}
                  />
                </div>
              ) : null}

              {showQris ? (
                <QrisPayment
                  key={`${qrisProvider}:${payment.expected_amount}`}
                  paymentId={payment.id}
                  provider={qrisProvider}
                  orderNumber={order.order_number}
                  externalPaid={Boolean(!rawCanPay && holdingQrisAnim)}
                  onFailover={
                    enabledQrisProviders.length > 1
                      ? () => {
                          const nextProvider = enabledQrisProviders.find(
                            ([k]) => k !== qrisProvider,
                          )?.[0];
                          setFailedOverProviders((prev) =>
                            prev.includes(qrisProvider) ? prev : [...prev, qrisProvider],
                          );
                          if (nextProvider) {
                            setQrisChoice(nextProvider);
                            toast.info("Dialihkan otomatis ke jalur QRIS cadangan yang aktif.");
                          }
                        }
                      : undefined
                  }
                  onPaidTransitionStart={() => setHoldingQrisAnim(true)}
                  onPaid={async () => {
                    setHoldingQrisAnim(false);
                    wasShowingQrisRef.current = false;
                    await refresh();
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                />
              ) : null}

              {noMethodAvailable ? (
                <p className="rounded-2xl border border-warning/40 bg-warning/10 p-4 text-sm text-muted-foreground">
                  Belum ada metode pembayaran yang aktif. Hubungi tim Ebrystore untuk menyelesaikan
                  pembayaran pesanan ini.
                </p>
              ) : null}
            </section>

            {/* Blok 3: Saldo Rp0 ringkas, Tagihan, dan Opsi Batal (Kiri bawah di Desktop, Bawah QR di Mobile) */}
            <div className="min-w-0 space-y-4 lg:col-start-1">
              {creditUsed === 0 && balance === 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/80 bg-card px-4 py-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                      <Wallet className="size-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">
                        Saldo Ebrystore {formatRupiah(0)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Isi saldo untuk bayar instan pada transaksi berikutnya.
                      </p>
                    </div>
                  </div>
                  <Button asChild variant="outline" size="sm" className="min-h-11">
                    <Link to="/dashboard/saldo">Isi saldo</Link>
                  </Button>
                </div>
              ) : null}

              {invoiceListBlock}
              {cancelOrRefundBlock}
            </div>
          </div>

          {timelineElement ? (
            <details className="group rounded-2xl border border-border/80 bg-card px-4 py-1 sm:px-5">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                <span>Riwayat &amp; status pesanan</span>
                <ChevronDown
                  className="size-4 shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </summary>
              <div className="pb-4 pt-2">{timelineElement}</div>
            </details>
          ) : null}
        </>
      ) : (
        /* Mode Pasca-Bayar: Struk Tiket Resmi + Data Produk menyatu tanpa kotak duplikat */
        <div
          className={cn(
            "grid min-w-0 gap-6 lg:items-start lg:gap-8",
            order.order_type === "digital_product"
              ? "lg:grid-cols-[minmax(380px,0.92fr)_minmax(0,1.08fr)]"
              : "lg:grid-cols-[minmax(0,1.12fr)_minmax(370px,0.88fr)]",
          )}
        >
          {/* Struk Tiket Resmi Pesanan Marketplace (berisi Data Produk langsung di dalamnya) */}
          <aside
            aria-label="Struk resmi pesanan dan data produk"
            className={cn(
              "order-1 min-w-0 rounded-2xl border border-border bg-[#F4F4F2] p-4 dark:bg-[#08090A] sm:p-5 lg:sticky lg:top-20",
              order.order_type === "digital_product" ? "lg:order-1" : "lg:order-2",
            )}
          >
            <OrderReceiptTicket
              orderNumber={order.order_number}
              status={order.status}
              createdAt={order.created_at}
              paidAt={order.paid_at ?? payment?.paid_at ?? null}
              subtotal={Number(order.subtotal ?? 0)}
              adminFee={Number(order.admin_fee ?? 0)}
              creditUsed={creditUsed}
              amountDue={amountDue}
              total={Number(order.total ?? 0)}
              items={data.items.map((item: any) => ({
                id: item.id,
                name: item.name_snapshot,
                quantity: Number(item.quantity ?? 1),
                total: Number(item.total ?? 0),
              }))}
              paymentNumber={payment?.payment_number ?? null}
              paymentMethod={payment?.method ?? null}
              paymentProvider={payment?.provider ?? null}
              paymentStatus={payment?.status ?? null}
              ppobSummary={
                ppobJob
                  ? {
                      customerNo: ppobJob.customer_no,
                      skuCode: ppobJob.buyer_sku_code,
                      customerLabel: ppobJob.customer_label,
                      serialNumber: ppobJob.provider_sn,
                      refId: ppobJob.ref_id,
                    }
                  : null
              }
              productAccessSlot={
                ppobJob ? (
                  <PpobReceiptSlot job={ppobJob} />
                ) : order.order_type === "digital_product" &&
                  ["paid", "completed", "refund_requested", "refund_processing", "refunded"].includes(
                    order.status,
                  ) ? (
                  <DigitalReceiptPanel orderId={order.id} onConfirmed={refresh}
                    embedded
                    locked={[
                      "refund_requested",
                      "refund_processing",
                      "refunded",
                      "cancelled",
                      "expired",
                    ].includes(order.status)}
                    entitlementId={data.entitlements[0]?.id}
                    entitlements={data.entitlements}
                    productId={data.entitlements[0]?.product_id}
                    productName={data.items[0]?.name_snapshot}
                  />
                ) : undefined
              }
              primaryAction={
                ppobJob
                  ? { label: "Beli Lagi di TerasPPOB", to: "/terasppob" }
                  : data.entitlements.length > 0
                    ? { label: "Buka Produk Saya", to: "/dashboard/produk-saya" }
                    : undefined
              }
            />
          </aside>

          {/* Kolom Pendamping: Verifikasi Manual, Progres Jasa, Timeline & Refund */}
          <div
            className={cn(
              "order-2 min-w-0 space-y-6",
              order.order_type === "digital_product" ? "lg:order-2" : "lg:order-1",
            )}
          >
            {payment?.provider === "manual" && payment.status === "waiting_verification" ? (
              <section
                className="flex gap-3 rounded-2xl border border-info/30 bg-info/5 p-4 sm:p-5"
                role="status"
              >
                <Clock className="mt-0.5 size-5 shrink-0 text-info" aria-hidden="true" />
                <div>
                  <h2 className="font-semibold">Bukti sedang diperiksa</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Finance memeriksa transfer Anda. Pesanan belum lunas sampai pembayaran
                    disetujui. Jangan transfer ulang saat pemeriksaan berlangsung; halaman ini
                    diperbarui otomatis.
                  </p>
                </div>
              </section>
            ) : null}

            {showProgress && order.order_type === "marketplace_service" ? (
              <MarketplaceServiceOrderDetail orderId={order.id} embedded />
            ) : null}

            {order.order_type === "service" && (fulfillment as any)?.assignment ? (
              <section className="rounded-2xl border border-border/80 bg-card p-5">
                <h2 className="font-display text-base font-semibold tracking-tight">Pengerjaan</h2>
                <div className="mt-3">
                  <AssignmentSummary
                    assignment={(fulfillment as any).assignment}
                    operatorName={(fulfillment as any).operatorName}
                  />
                </div>
                <div className="mt-4">
                  <ProgressList items={(fulfillment as any).progress ?? []} />
                </div>
              </section>
            ) : null}

            {order.order_type === "service" && ((fulfillment as any)?.results ?? []).length ? (
              <section className="rounded-2xl border border-border/80 bg-card p-5">
                <h2 className="font-display text-base font-semibold tracking-tight">
                  Hasil pekerjaan
                </h2>
                <div className="mt-3">
                  <ResultList items={(fulfillment as any).results} />
                </div>

                {order.status === "waiting_customer_review" ? (
                  <div className="mt-5 space-y-3 border-l-2 border-primary/40 pl-4">
                    <p className="text-sm font-semibold">Tinjau hasil pekerjaan</p>
                    <p className="text-xs text-muted-foreground">
                      Setujui bila hasil sudah sesuai, atau minta revisi dengan alasan yang jelas.
                      Jatah revisi gratis:{" "}
                      {(fulfillment as any)?.serviceDetail?.revision_allowance ?? 0}.
                    </p>
                    <Textarea
                      maxLength={1000}
                      value={revisionReason}
                      onChange={(e) => setRevisionReason(e.target.value)}
                      placeholder="Alasan revisi (wajib bila meminta revisi)"
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        className="min-h-11"
                        disabled={busy}
                        onClick={() => handleReview("approve")}
                      >
                        Setujui hasil
                      </Button>
                      <Button
                        variant="outline"
                        className="min-h-11"
                        disabled={busy}
                        onClick={() => handleReview("revision")}
                      >
                        Minta revisi
                      </Button>
                    </div>
                  </div>
                ) : null}

                {((fulfillment as any)?.revisions ?? []).length ? (
                  <div className="mt-4">
                    <h3 className="text-sm font-semibold">Riwayat revisi</h3>
                    <div className="mt-2">
                      <RevisionList items={(fulfillment as any).revisions} />
                    </div>
                  </div>
                ) : null}
              </section>
            ) : null}

            {timelineElement}

            {data.refunds.length > 0 ? (
              <section className="rounded-2xl border border-border/80 bg-card p-5">
                <h2 className="font-display text-sm font-semibold text-foreground">
                  Riwayat Refund
                </h2>
                <ul className="mt-3 space-y-2.5">
                  {data.refunds.map((r: any) => (
                    <li
                      key={r.refund_number}
                      className="flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-mono text-xs">{r.refund_number}</p>
                        <p className="text-xs tabular-nums text-muted-foreground">
                          {formatRupiah(Number(r.amount))}
                        </p>
                      </div>
                      <StatusPill value={r.status} kind="raw" />
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {cancelOrRefundBlock}
          </div>
        </div>
      )}
    </div>
  );
}
