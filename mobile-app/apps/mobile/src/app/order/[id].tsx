import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import * as Clipboard from "expo-clipboard";
import * as ImagePicker from "expo-image-picker";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowUpRight,
  Banknote,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  ExternalLink,
  ImagePlus,
  MessageSquare,
  Package,
  QrCode,
  RefreshCw,
  RotateCcw,
  Store,
  Upload,
  Wallet,
} from "lucide-react-native";
import {
  formatIDR,
  resolvePpobGroup,
  safeExternalHref,
  toSafeUiErrorMessage,
  type BuyerPpobJobDTO,
  type EntitlementDTO,
  type ManualPaymentAccountDTO,
  type QrisInvoiceDTO,
} from "@ebrystore/shared";

import { apiRequest } from "../../services/api";
import { useOrderRealtime } from "../../services/realtime";
import { supabase } from "../../services/supabase";
import { hapticLight, hapticSuccess, hapticTick } from "../../services/haptics";
import { unlockWebAudio } from "../../services/sounds";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { TerasTopNavbar } from "../../components/FacebookTopShell";
import { PublicBottomNav } from "../../components/PublicBottomNav";
import { StatusPill } from "../../components/StatusPill";
import { ErrorState, OrderDetailSkeleton } from "../../components/States";
import { openTopupSheet } from "../../components/TopupBottomSheet";
import {
  closeCheckoutSplash,
  showCheckoutSuccessSplash,
  startCheckoutSplash,
} from "../../components/CheckoutTransitionOverlay";
import {
  DigitalProductReceiptSlot,
  EbryOrderReceiptTicket,
  PpobReceiptSlotMobile,
  resolveReceiptPaymentMethod,
  type OrderReceiptData,
} from "../../components/EbryOrderReceiptTicket";
import {
  QrisFrameStatusOverlay,
  useForegroundResumeCheck,
  useMobileQrisPaidSequence,
} from "../../components/QrisFrameOverlay";
import {
  appAlert,
  completeActionPill,
  failActionPill,
  flashCheckPill,
  startActionPill,
} from "../../components/FeedbackHost";

const ALLOWED_PROOF_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
const CANCEL_PRESETS = [
  "Salah pilih produk atau varian",
  "Ingin mengubah jumlah pesanan",
  "Ingin mengganti metode pembayaran",
];

type OrderDetailResponse = {
  order: any;
  receipt: any;
  entitlements?: EntitlementDTO[];
  payments?: any[];
  histories?: Array<{
    previous_status: string | null;
    new_status: string;
    public_note: string | null;
    actor_type: string | null;
    created_at: string;
  }>;
  refunds?: Array<{
    refund_number: string;
    amount: number;
    status: string;
    reason: string | null;
    created_at: string;
  }>;
  store?: { id: string; name: string; slug: string | null } | null;
  supplierProgress?: string | null;
  ppobJob?: BuyerPpobJobDTO | null;
  manualAccount?: ManualPaymentAccountDTO;
  availableMethods?: {
    qris: boolean;
    digitalpedia: boolean;
    sennpayy: boolean;
    manual: boolean;
  };
};

function formatCountdown(targetIso: string | null | undefined, nowMs: number): string | null {
  if (!targetIso) return null;
  const end = Date.parse(targetIso);
  if (!Number.isFinite(end)) return null;
  const diff = Math.floor((end - nowMs) / 1000);
  if (diff <= 0) return "Waktu habis";
  const hours = Math.floor(diff / 3600);
  const mins = Math.floor((diff % 3600) / 60);
  const secs = diff % 60;
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return `${days}h ${remHours}j ${mins}m`;
  }
  if (hours > 0) return `${hours}j ${mins}m ${secs}d`;
  return `${mins}m ${secs}d`;
}

function statusTitle(status: string): string {
  const map: Record<string, string> = {
    awaiting_payment: "Menunggu pembayaran",
    payment_under_review: "Bukti sedang diverifikasi",
    paid: "Pembayaran diterima",
    processing: "Sedang diproses",
    delivered: "Produk terkirim",
    completed: "Pesanan selesai",
    cancelled: "Pesanan dibatalkan",
    expired: "Pesanan kedaluwarsa",
    refunded: "Dana dikembalikan",
  };
  return map[status] ?? status.replace(/_/g, " ");
}

export default function OrderDetailScreen() {
  const { id, autostartQris, justPaid } = useLocalSearchParams<{
    id: string;
    autostartQris?: string;
    justPaid?: string;
  }>();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const walletBalance = useSessionStore((s) => s.bootstrap?.wallet.creditBalance ?? 0);
  const buyerName = useSessionStore((s) => s.bootstrap?.user.fullName ?? null);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const prevOrderStatusRef = useRef<string | null>(null);
  const celebratedRef = useRef(false);
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const [historyExpanded, setHistoryExpanded] = useState(false);

  const [qrisInvoice, setQrisInvoice] = useState<QrisInvoiceDTO | null>(null);
  const [selectedChannel, setSelectedChannel] = useState<"qris" | "manual">("qris");
  const [selectedProvider, setSelectedProvider] = useState<"digitalpedia" | "sennpayy">(
    "digitalpedia",
  );
  const [autoStarted, setAutoStarted] = useState(false);
  const [checkCooldown, setCheckCooldown] = useState(0);
  const [revealedCodes, setRevealedCodes] = useState<Record<string, string>>({});
  const [showRefundForm, setShowRefundForm] = useState(false);
  const [refundReason, setRefundReason] = useState("");
  const [showCancelPanel, setShowCancelPanel] = useState(false);
  const [cancelReason, setCancelReason] = useState("");

  // Transfer manual bukti pembayaran
  const [senderName, setSenderName] = useState("");
  const [proofNote, setProofNote] = useState("");
  const [pickedProof, setPickedProof] = useState<{
    uri: string;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
    sizeBytes: number;
    fileName: string;
  } | null>(null);

  useEffect(() => {
    celebratedRef.current = false;
    prevOrderStatusRef.current = null;
    setAutoStarted(false);
    setSummaryExpanded(false);
    setHistoryExpanded(false);
  }, [id]);

  const orderQ = useQuery({
    queryKey: ["order-detail", id],
    queryFn: async () => (await apiRequest<OrderDetailResponse>(`/v1/orders/${id}`)).data,
    enabled: Boolean(id),
    refetchInterval: (query) => {
      const sp = query.state.data?.supplierProgress;
      const pj = query.state.data?.ppobJob;
      const ordStatus = query.state.data?.order?.status;
      const isPpobPending = Boolean(
        pj &&
          (pj.state === "queued" || pj.state === "dispatching" || pj.state === "pending") &&
          ordStatus &&
          ordStatus !== "awaiting_payment" &&
          ordStatus !== "cancelled" &&
          ordStatus !== "expired",
      );
      if (isPpobPending) return 4_000;
      return sp === "awaiting_approval" || sp === "approved" || sp === "processing" ? 4_000 : false;
    },
  });

  useOrderRealtime(id);

  const order = orderQ.data?.order;
  const receipt = orderQ.data?.receipt;
  const entitlements = orderQ.data?.entitlements ?? [];
  const payments = orderQ.data?.payments ?? [];
  const histories = orderQ.data?.histories ?? [];
  const refunds = orderQ.data?.refunds ?? [];
  const store = orderQ.data?.store ?? null;
  const supplierProgress = orderQ.data?.supplierProgress ?? null;
  const ppobJob = orderQ.data?.ppobJob ?? null;
  const manualAccount = orderQ.data?.manualAccount;
  const availableMethods = orderQ.data?.availableMethods ?? {
    qris: true,
    digitalpedia: true,
    sennpayy: false,
    manual: false,
  };

  const rawCanPay = order?.status === "awaiting_payment";
  const wasShowingQrisRef = useRef(false);

  const {
    phase: qrisPaidPhase,
    trigger: triggerQrisPaidAnim,
    reset: resetQrisPaidAnim,
  } = useMobileQrisPaidSequence({
    onComplete: () => {
      resetQrisPaidAnim();
      wasShowingQrisRef.current = false;
      celebratedRef.current = true;
      void queryClient.invalidateQueries({ queryKey: ["order-detail", id] });
      void queryClient.invalidateQueries({ queryKey: ["order-payment", id] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["ppob-history"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-entitlements"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
  });

  const canPay = Boolean(rawCanPay || qrisPaidPhase !== "idle");
  const isPaidOrLater = Boolean(
    order?.status &&
      [
        "paid",
        "processing",
        "in_progress",
        "delivered",
        "waiting_customer_review",
        "completed",
      ].includes(String(order.status)),
  );
  const amountDue = Number(order?.amount_due ?? order?.total_amount ?? 0);
  const creditUsed = Number(order?.credit_used ?? 0);
  const subtotal = Number(order?.subtotal ?? order?.total_amount ?? 0);
  const discountTotal = Number(order?.discount_total ?? 0);
  const adminFee = Number(order?.admin_fee ?? 0);
  const totalAmount = Number(order?.total_amount ?? order?.total ?? 0);
  const isServiceOrder = order?.order_type === "marketplace_service";
  const orderItems: any[] = Array.isArray(order?.order_items) ? order.order_items : [];
  const firstItem = orderItems[0] ?? null;

  const latestPayment = payments[0] ?? null;
  const receiptTicketData = useMemo<OrderReceiptData | null>(() => {
    if (!order) return null;
    return {
      orderNumber: String(order.order_number ?? ""),
      status: String(order.status ?? "awaiting_payment"),
      createdAt: String(order.created_at ?? ""),
      paidAt: order.paid_at ? String(order.paid_at) : null,
      subtotal,
      discountTotal,
      adminFee,
      creditUsed,
      amountDue,
      total: totalAmount,
      storeName: store?.name ?? (ppobJob ? "TerasPPOB · Ebrystore" : "Ebrystore"),
      buyerName,
      paymentNumber: latestPayment?.payment_number ? String(latestPayment.payment_number) : null,
      paymentMethod: latestPayment?.method ? String(latestPayment.method) : null,
      paymentProvider: latestPayment?.provider ? String(latestPayment.provider) : null,
      paymentStatus: latestPayment?.status ? String(latestPayment.status) : null,
      ppob: ppobJob
        ? {
            customerNo: ppobJob.customerNo,
            customerLabel: ppobJob.customerLabel,
            providerSn: ppobJob.providerSn,
            refId: ppobJob.refId,
            state: ppobJob.state,
            skuCode: ppobJob.buyerSkuCode,
          }
        : null,
      items: orderItems.map((it: any) => ({
        id: it.id ? String(it.id) : undefined,
        title: String(it.title ?? it.name_snapshot ?? "Produk"),
        quantity: Number(it.quantity ?? 1),
        unitPrice: Number(it.unit_price ?? 0),
        total: Number(it.total ?? 0),
      })),
    };
  }, [
    order,
    subtotal,
    discountTotal,
    adminFee,
    creditUsed,
    amountDue,
    totalAmount,
    store?.name,
    ppobJob,
    buyerName,
    latestPayment?.payment_number,
    latestPayment?.method,
    latestPayment?.provider,
    latestPayment?.status,
    orderItems,
  ]);

  const triggerSuccessMascot = useCallback(
    (methodOverride?: string) => {
      if (celebratedRef.current || !order) return;
      if (ppobJob?.state === "review" || ppobJob?.state === "failed_refunded") {
        celebratedRef.current = true;
        closeCheckoutSplash();
        return;
      }
      celebratedRef.current = true;
      const itemTitle =
        orderItems.length > 1
          ? `${String(firstItem?.title ?? "Pesanan")} (+${orderItems.length - 1} lainnya)`
          : String(firstItem?.title ?? ppobJob?.displayName ?? "Pesanan Ebrystore");
      const ppobSucceeded = ppobJob?.state === "succeeded";
      showCheckoutSuccessSplash({
        kind: ppobJob ? "ppob" : isServiceOrder ? "service" : "digital_product",
        orderId: String(order.id ?? id),
        orderNumber: String(order.order_number ?? ""),
        itemTitle,
        storeName: store?.name ?? (ppobJob ? "TerasPPOB · Ebrystore" : "Ebrystore"),
        amount: totalAmount,
        paymentMethodLabel:
          methodOverride ??
          (receiptTicketData ? resolveReceiptPaymentMethod(receiptTicketData) : "Pembayaran Resmi"),
        ppobTarget: ppobJob?.customerNo ?? null,
        ppobSn: ppobSucceeded ? (ppobJob?.providerSn ?? null) : null,
        ...(ppobJob
          ? {
              headlineTop: ppobSucceeded ? "Pengisian" : "Pembayaran",
              headlineAccent: ppobSucceeded ? "Berhasil!" : "Diterima!",
              subtitle: ppobSucceeded
                ? "Transaksi sukses dan SN/Token resmi sudah terbit."
                : "Pesanan sedang diteruskan ke operator. SN tampil otomatis di halaman struk.",
            }
          : {}),
        primaryLabel: ppobJob
          ? ppobSucceeded
            ? "Lihat SN & Struk"
            : "Pantau SN & Struk"
          : isServiceOrder
            ? "Buka Ruang Jasa"
            : "Akses Produk & Struk",
        onPrimary: () => {
          if (isServiceOrder && order?.id) {
            router.push(`/service-order/${order.id}` as never);
          }
        },
      });
    },
    [
      order,
      id,
      orderItems.length,
      firstItem?.title,
      ppobJob,
      isServiceOrder,
      store?.name,
      totalAmount,
      receiptTicketData,
    ],
  );

  // Tampilkan Maskot Sukses otomatis ketika QRIS/Transfer terverifikasi lunas via Realtime atau ?justPaid=1
  useEffect(() => {
    const curStatus = order?.status ? String(order.status) : null;
    if (!curStatus) return;

    if (justPaid === "1" && isPaidOrLater && !celebratedRef.current) {
      triggerSuccessMascot();
    } else if (
      prevOrderStatusRef.current &&
      (prevOrderStatusRef.current === "awaiting_payment" ||
        prevOrderStatusRef.current === "payment_under_review") &&
      isPaidOrLater
    ) {
      triggerSuccessMascot();
    }
    prevOrderStatusRef.current = curStatus;
  }, [order?.status, isPaidOrLater, justPaid, triggerSuccessMascot]);

  const enabledQrisProviders = useMemo(() => {
    const out: Array<{ key: "digitalpedia" | "sennpayy"; label: string }> = [];
    if (availableMethods.digitalpedia) out.push({ key: "digitalpedia", label: "QRIS DigitalPedia" });
    if (availableMethods.sennpayy) out.push({ key: "sennpayy", label: "QRIS SennPayy" });
    return out;
  }, [availableMethods.digitalpedia, availableMethods.sennpayy]);

  const paymentQ = useQuery({
    queryKey: ["order-payment", id],
    queryFn: async () => (await apiRequest<QrisInvoiceDTO>(`/v1/payments/order/${id}`)).data,
    enabled: Boolean(id) && (canPay || order?.status === "payment_under_review"),
    retry: false,
  });

  useEffect(() => {
    if (!paymentQ.data) return;
    setQrisInvoice(paymentQ.data);
    if (paymentQ.data.method === "manual" && !availableMethods.qris) {
      setSelectedChannel("manual");
    } else if (paymentQ.data.method === "manual" && paymentQ.data.status === "under_review") {
      setSelectedChannel("manual");
    } else if (paymentQ.data.provider === "sennpayy" || paymentQ.data.provider === "digitalpedia") {
      setSelectedChannel("qris");
      setSelectedProvider(paymentQ.data.provider);
    }
  }, [paymentQ.data, availableMethods.qris]);

  useEffect(() => {
    if (!availableMethods.qris && availableMethods.manual) {
      setSelectedChannel("manual");
    } else if (
      enabledQrisProviders.length > 0 &&
      !enabledQrisProviders.some((p) => p.key === selectedProvider)
    ) {
      setSelectedProvider(enabledQrisProviders[0]!.key);
    }
  }, [availableMethods.qris, availableMethods.manual, enabledQrisProviders, selectedProvider]);

  // Timer 1 detik untuk hitung mundur batas bayar
  useEffect(() => {
    const needsTick = Boolean(canPay && (order?.expired_at || qrisInvoice?.expiredAt));
    if (!needsTick) return;
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [canPay, order?.expired_at, qrisInvoice?.expiredAt]);

  // Realtime auto-refresh ter-debounce (350ms)
  const realtimeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!id) return;
    const refresh = () => {
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      realtimeTimerRef.current = setTimeout(() => {
        realtimeTimerRef.current = null;
        void queryClient.invalidateQueries({ queryKey: ["order-detail", id] });
        void queryClient.invalidateQueries({ queryKey: ["order-payment", id] });
        void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
        void queryClient.invalidateQueries({ queryKey: ["ppob-history"] });
        void queryClient.invalidateQueries({ queryKey: ["buyer-entitlements"] });
        void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      }, 350);
    };

    const channel = supabase
      .channel(`mobile-order-${id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "orders", filter: `id=eq.${id}` },
        refresh,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "payments", filter: `order_id=eq.${id}` },
        refresh,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "digital_order_receipts", filter: `order_id=eq.${id}` },
        refresh,
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "order_status_histories", filter: `order_id=eq.${id}` },
        refresh,
      )
      .subscribe();

    return () => {
      if (realtimeTimerRef.current) {
        clearTimeout(realtimeTimerRef.current);
        realtimeTimerRef.current = null;
      }
      void supabase.removeChannel(channel);
    };
  }, [id, queryClient]);

  const hasLiveQr = Boolean(
    qrisInvoice &&
      qrisInvoice.method === "qris" &&
      (qrisInvoice.qrImageUrl || qrisInvoice.payUrl) &&
      (!qrisInvoice.expiredAt || Date.parse(qrisInvoice.expiredAt) > nowMs + 10_000),
  );

  // Catat bila QRIS sedang aktif tampil agar saat Realtime webhook masuk lebih dulu,
  // layar menahan unmount sementara untuk memutar animasi loading -> centang hijau di tengah QRIS.
  useEffect(() => {
    if (rawCanPay && selectedChannel === "qris" && hasLiveQr) {
      wasShowingQrisRef.current = true;
      return;
    }
    if (
      wasShowingQrisRef.current &&
      !rawCanPay &&
      isPaidOrLater &&
      qrisPaidPhase === "idle"
    ) {
      wasShowingQrisRef.current = false;
      triggerQrisPaidAnim();
    }
  }, [rawCanPay, selectedChannel, hasLiveQr, isPaidOrLater, qrisPaidPhase, triggerQrisPaidAnim]);

  // Auto-poll status QRIS di background (SennPayy 12 dtk / DigitalPedia 32 dtk) + cek segera saat kembali dari e-wallet
  const silentPollBusyRef = useRef(false);
  const runSilentQrisCheck = useCallback(() => {
    if (
      silentPollBusyRef.current ||
      !rawCanPay ||
      amountDue <= 0 ||
      !hasLiveQr ||
      selectedChannel !== "qris" ||
      !qrisInvoice?.paymentId ||
      qrisPaidPhase !== "idle"
    ) {
      return;
    }
    silentPollBusyRef.current = true;
    void apiRequest<{ status: string; cooldownSecondsLeft: number }>(
      `/v1/payments/${qrisInvoice.paymentId}/check`,
      { method: "POST" },
    )
      .then((res) => {
        if (res.data.status === "paid") {
          triggerQrisPaidAnim();
        } else if (res.data.status === "expired") {
          void queryClient.invalidateQueries({ queryKey: ["order-payment", id] });
        }
      })
      .catch(() => {
        // Silent background poll: jangan mengganggu user saat jaringan melambat
      })
      .finally(() => {
        silentPollBusyRef.current = false;
      });
  }, [
    rawCanPay,
    amountDue,
    hasLiveQr,
    selectedChannel,
    qrisInvoice?.paymentId,
    qrisPaidPhase,
    triggerQrisPaidAnim,
    queryClient,
    id,
  ]);

  useForegroundResumeCheck(
    Boolean(rawCanPay && amountDue > 0 && hasLiveQr && selectedChannel === "qris" && qrisPaidPhase === "idle"),
    runSilentQrisCheck,
  );

  useEffect(() => {
    if (
      !rawCanPay ||
      amountDue <= 0 ||
      !hasLiveQr ||
      selectedChannel !== "qris" ||
      !qrisInvoice?.paymentId ||
      qrisPaidPhase !== "idle"
    ) {
      return;
    }
    const intervalMs = qrisInvoice.provider === "sennpayy" ? 12_000 : 32_000;
    const timer = setInterval(runSilentQrisCheck, intervalMs);
    return () => clearInterval(timer);
  }, [
    rawCanPay,
    amountDue,
    hasLiveQr,
    selectedChannel,
    qrisInvoice?.paymentId,
    qrisInvoice?.provider,
    qrisPaidPhase,
    runSilentQrisCheck,
  ]);

  const startQrisMut = useMutation({
    mutationFn: async (opts: {
      provider?: "digitalpedia" | "sennpayy";
      refresh?: boolean;
      silent?: boolean;
    }) => {
      const pillId = opts.silent ? null : startActionPill("Menyiapkan kode QRIS...");
      try {
        const res = await apiRequest<QrisInvoiceDTO>(`/v1/payments/order/${id}/qris`, {
          method: "POST",
          body: {
            provider: opts.provider ?? selectedProvider,
            refresh: Boolean(opts.refresh),
          },
        });
        return { data: res.data, pillId };
      } catch (err) {
        if (pillId) failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: ({ data, pillId }) => {
      setQrisInvoice(data);
      setSelectedChannel("qris");
      if (data.provider === "digitalpedia" || data.provider === "sennpayy") {
        setSelectedProvider(data.provider);
      }
      if (pillId) completeActionPill(pillId, "Kode QRIS siap dipindai");
      void queryClient.invalidateQueries({ queryKey: ["order-payment", id] });
    },
    onError: (err) => appAlert("QRIS belum tersedia", toSafeUiErrorMessage(err)),
  });

  useEffect(() => {
    if (
      autostartQris === "1" &&
      !autoStarted &&
      canPay &&
      amountDue > 0 &&
      availableMethods.qris &&
      !orderQ.isPending &&
      !paymentQ.isPending &&
      !hasLiveQr &&
      !startQrisMut.isPending
    ) {
      setAutoStarted(true);
      startQrisMut.mutate({ provider: selectedProvider, refresh: false, silent: true });
    }
  }, [
    autostartQris,
    autoStarted,
    canPay,
    amountDue,
    availableMethods.qris,
    orderQ.isPending,
    paymentQ.isPending,
    hasLiveQr,
    selectedProvider,
    startQrisMut,
  ]);

  useEffect(() => {
    if (checkCooldown <= 0) return;
    const timer = setInterval(() => {
      setCheckCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [checkCooldown]);

  const payCreditMut = useMutation({
    mutationFn: async (maxCredit?: number) => {
      const willSettleFull = maxCredit === undefined && walletBalance >= amountDue && amountDue > 0;
      const pillId = startActionPill("Memproses pembayaran Saldo Ebrystore...");
      if (willSettleFull) {
        startCheckoutSplash({
          title: "Memproses Pembayaran",
          subtitle: "Memotong Saldo Ebrystore dan menerbitkan struk resmi...",
          kind: ppobJob ? "ppob" : isServiceOrder ? "service" : "digital_product",
        });
      }
      try {
        const res = await apiRequest<any>("/v1/orders/pay-credit", {
          method: "POST",
          body: maxCredit !== undefined ? { orderId: id, maxCredit } : { orderId: id },
        });
        return { data: res.data, pillId };
      } catch (err) {
        closeCheckoutSplash();
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: ({ data, pillId }) => {
      const settled = Boolean(data?.settled) || Number(data?.amount_due ?? 0) === 0;
      completeActionPill(
        pillId,
        settled
          ? "Pembayaran lunas"
          : `Saldo diterapkan · sisa ${formatIDR(Number(data?.amount_due ?? 0))}`,
      );
      setQrisInvoice(null);
      if (settled) {
        hapticSuccess();
        triggerSuccessMascot("Saldo Ebrystore");
      } else {
        closeCheckoutSplash();
      }
      void queryClient.invalidateQueries({ queryKey: ["order-detail", id] });
      void queryClient.invalidateQueries({ queryKey: ["order-payment", id] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["ppob-history"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-entitlements"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
    onError: () => {
      closeCheckoutSplash();
    },
  });

  const switchManualMut = useMutation({
    mutationFn: async () => {
      const pillId = startActionPill("Mengalihkan ke Transfer Manual...");
      try {
        await apiRequest(`/v1/payments/order/${id}/switch-manual`, {
          method: "POST",
        });
        return { pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: ({ pillId }) => {
      setSelectedChannel("manual");
      completeActionPill(pillId, "Transfer Manual aktif");
      void queryClient.invalidateQueries({ queryKey: ["order-payment", id] });
      void queryClient.invalidateQueries({ queryKey: ["order-detail", id] });
    },
    onError: (err) => appAlert("Gagal ganti metode", toSafeUiErrorMessage(err)),
  });

  const checkQrisMut = useMutation({
    mutationFn: async (paymentId: string) => {
      const pillId = startActionPill("Memeriksa status pembayaran...");
      try {
        const res = await apiRequest<{ status: string; cooldownSecondsLeft: number }>(
          `/v1/payments/${paymentId}/check`,
          { method: "POST" },
        );
        return { data: res.data, pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: ({ data, pillId }) => {
      if (data.cooldownSecondsLeft > 0) {
        setCheckCooldown(data.cooldownSecondsLeft);
      }
      if (data.status === "paid") {
        completeActionPill(pillId, "Pembayaran terkonfirmasi lunas", { silent: true });
        triggerQrisPaidAnim();
      } else if (data.status === "expired") {
        failActionPill(pillId, "Kode QRIS kedaluwarsa, buat kode baru");
        void queryClient.invalidateQueries({ queryKey: ["order-payment", id] });
      } else {
        failActionPill(
          pillId,
          data.cooldownSecondsLeft > 0
            ? `Belum terdeteksi, cek lagi dalam ${data.cooldownSecondsLeft} dtk`
            : "Pembayaran belum masuk, coba sebentar lagi",
        );
      }
    },
  });

  const uploadManualProofMut = useMutation({
    mutationFn: async () => {
      if (!pickedProof) throw new Error("Pilih foto bukti transfer terlebih dahulu.");
      const cleanSender = senderName.trim();
      if (cleanSender.length < 2) throw new Error("Isi nama pengirim minimal 2 karakter.");

      const pillId = startActionPill("Mengunggah bukti transfer...");
      try {
        if (qrisInvoice?.method !== "manual") {
          await apiRequest(`/v1/payments/order/${id}/switch-manual`, { method: "POST" });
        }

        const prep = (
          await apiRequest<{ path: string; token: string }>(`/v1/payments/order/${id}/proof/prepare`, {
            method: "POST",
            body: {
              mimeType: pickedProof.mimeType,
              sizeBytes: pickedProof.sizeBytes,
            },
          })
        ).data;

        const fileRes = await fetch(pickedProof.uri);
        const buffer = await fileRes.arrayBuffer();
        const { error: upErr } = await supabase.storage
          .from("payment-proofs")
          .uploadToSignedUrl(prep.path, prep.token, buffer, {
            contentType: pickedProof.mimeType,
          });
        if (upErr) throw new Error("Unggahan bukti pembayaran gagal. Coba lagi.");

        await apiRequest(`/v1/payments/order/${id}/proof/submit`, {
          method: "POST",
          body: {
            filePath: prep.path,
            originalFilename: pickedProof.fileName,
            mimeType: pickedProof.mimeType,
            sizeBytes: pickedProof.sizeBytes,
            senderName: cleanSender,
            amountClaimed: amountDue,
            note: proofNote.trim() || undefined,
          },
        });
        return { pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: ({ pillId }) => {
      hapticSuccess();
      setPickedProof(null);
      setSenderName("");
      setProofNote("");
      completeActionPill(pillId, "Bukti transfer terkirim · menunggu verifikasi");
      void queryClient.invalidateQueries({ queryKey: ["order-detail", id] });
      void queryClient.invalidateQueries({ queryKey: ["order-payment", id] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
    },
    onError: (err) => appAlert("Gagal kirim bukti", toSafeUiErrorMessage(err)),
  });

  const startChatMut = useMutation({
    mutationFn: async () => {
      if (!store?.id) throw new Error("Toko penjual tidak tersedia untuk chat.");
      const pillId = startActionPill("Membuka chat penjual...");
      try {
        const data = (
          await apiRequest<{ inquiryId: string }>("/v1/chats/start", {
            method: "POST",
            body: {
              storeId: store.id,
              ...(firstItem?.product_id ? { productId: firstItem.product_id } : {}),
              ...(firstItem?.marketplace_service_id
                ? { serviceId: firstItem.marketplace_service_id }
                : {}),
              subject: `Pesanan ${order?.order_number ?? ""}`.trim(),
              initialMessage: `Halo kak, saya ingin menanyakan pesanan ${order?.order_number ?? ""}.`,
            },
          })
        ).data;
        return { data, pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: ({ data, pillId }) => {
      completeActionPill(pillId, "Chat penjual siap");
      router.push(`/chat/${data.inquiryId}?mode=customer` as never);
    },
    onError: (err) => appAlert("Chat belum bisa dibuka", toSafeUiErrorMessage(err)),
  });

  const downloadMut = useMutation({
    mutationFn: async (entitlementId: string) => {
      const pillId = startActionPill("Menyiapkan berkas unduhan...");
      try {
        const data = (
          await apiRequest<{ url: string; filename: string; remaining: number }>(
            `/v1/orders/entitlements/${entitlementId}/download`,
            { method: "POST" },
          )
        ).data;
        return { data, pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: async ({ data, pillId }) => {
      const safe = safeExternalHref(data.url);
      if (!safe) {
        failActionPill(pillId, "Tautan unduhan ditolak");
        appAlert("Tautan tidak valid", "URL unduhan ditolak demi keamanan.");
        return;
      }
      completeActionPill(pillId, "Berkas siap diunduh");
      await Linking.openURL(safe);
      void queryClient.invalidateQueries({ queryKey: ["order-detail", id] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-entitlements"] });
    },
    onError: (err) => appAlert("Unduhan gagal", toSafeUiErrorMessage(err)),
  });

  const confirmMut = useMutation({
    mutationFn: async () => {
      const pillId = startActionPill("Mengonfirmasi penerimaan...");
      try {
        await apiRequest(`/v1/orders/${id}/confirm-receipt`, { method: "POST" });
        return { pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res) => {
      hapticSuccess();
      completeActionPill(res.pillId, "Pesanan selesai · dana dilepas");
      void queryClient.invalidateQueries({ queryKey: ["order-detail", id] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
    },
  });

  const refundMut = useMutation({
    mutationFn: async (reason: string) => {
      const pillId = startActionPill("Mengirim pengajuan refund...");
      try {
        await apiRequest(`/v1/orders/${id}/refund`, {
          method: "POST",
          body: { reason },
        });
        return { pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: ({ pillId }) => {
      setShowRefundForm(false);
      setRefundReason("");
      completeActionPill(pillId, "Pengajuan refund terkirim");
      void queryClient.invalidateQueries({ queryKey: ["order-detail", id] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
    },
    onError: (err) => appAlert("Refund gagal", toSafeUiErrorMessage(err)),
  });

  const cancelMut = useMutation({
    mutationFn: async (reason: string) => {
      const pillId = startActionPill("Membatalkan pesanan...");
      try {
        await apiRequest(`/v1/orders/${id}/cancel`, {
          method: "POST",
          body: { reason },
        });
        return { pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res) => {
      setShowCancelPanel(false);
      setCancelReason("");
      completeActionPill(res.pillId, "Pesanan dibatalkan");
      void queryClient.invalidateQueries({ queryKey: ["order-detail", id] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["ppob-history"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
  });

  async function pickProofImage() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (perm.status !== "granted") {
      appAlert("Izin galeri dibutuhkan", "Aktifkan akses galeri untuk memilih foto bukti transfer.");
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.85,
      allowsMultipleSelection: false,
    });
    if (res.canceled || !res.assets[0]) return;
    const asset = res.assets[0];
    const mimeRaw = (asset.mimeType ?? "image/jpeg").toLowerCase();
    const mime = (ALLOWED_PROOF_MIMES.has(mimeRaw) ? mimeRaw : "image/jpeg") as
      | "image/jpeg"
      | "image/png"
      | "image/webp";
    const sizeBytes = asset.fileSize ?? 500_000;
    if (sizeBytes > 5 * 1024 * 1024) {
      appAlert("Ukuran terlalu besar", "Ukuran bukti transfer maksimal 5 MB.");
      return;
    }
    setPickedProof({
      uri: asset.uri,
      mimeType: mime,
      sizeBytes,
      fileName: asset.fileName ?? "bukti-transfer.jpg",
    });
    flashCheckPill("Foto bukti siap dikirim");
  }

  function confirmCancelOrder() {
    const clean = cancelReason.trim();
    if (clean.length < 5) {
      appAlert("Isi alasan pembatalan", "Pilih atau tuliskan alasan minimal 5 karakter.");
      return;
    }
    appAlert(
      "Batalkan pesanan ini?",
      "Pesanan yang dibatalkan tidak bisa dipulihkan. Jangan batalkan bila Anda sudah melakukan transfer.",
      [
        { text: "Kembali", style: "cancel" },
        { text: "Ya, batalkan", style: "destructive", onPress: () => cancelMut.mutate(clean) },
      ],
    );
  }

  function handleConfirmReceiptPrompt() {
    appAlert(
      "Konfirmasi produk diterima?",
      "Dana rekber akan langsung dilepaskan ke penjual dan pesanan ditandai selesai.",
      [
        { text: "Nanti", style: "cancel" },
        { text: "Ya, selesai", onPress: () => confirmMut.mutate() },
      ],
    );
  }

  const orderDeadlineLabel = formatCountdown(order?.expired_at, nowMs);
  const qrisDeadlineLabel = formatCountdown(qrisInvoice?.expiredAt, nowMs);
  const activePayUrl = safeExternalHref(qrisInvoice?.payUrl ?? null);
  const activeQrImage = safeExternalHref(qrisInvoice?.qrImageUrl ?? null);
  const creditCoversAll = walletBalance >= amountDue && amountDue > 0;
  const minQrisRemainder = availableMethods.manual
    ? 0
    : availableMethods.digitalpedia
      ? 500
      : availableMethods.sennpayy
        ? 1000
        : 0;

  const usableWalletCredit = useMemo(() => {
    if (walletBalance <= 0 || amountDue <= 0) return 0;
    if (walletBalance >= amountDue) return amountDue;
    if (minQrisRemainder > 0) {
      const rawRemainder = amountDue - walletBalance;
      if (rawRemainder > 0 && rawRemainder < minQrisRemainder) {
        return Math.max(0, amountDue - minQrisRemainder);
      }
    }
    return Math.min(walletBalance, amountDue);
  }, [walletBalance, amountDue, minQrisRemainder]);

  const isWaitingSupplier = Boolean(
    !isServiceOrder &&
      order?.paid_at &&
      (supplierProgress === "awaiting_approval" ||
        supplierProgress === "approved" ||
        supplierProgress === "processing"),
  );
  const isSupplierReview = Boolean(
    !isServiceOrder && order?.paid_at && supplierProgress === "review",
  );
  const isReceiptAccepted = Boolean(
    receipt?.status === "accepted" || Boolean(receipt?.accepted_at) || order?.status === "completed",
  );
  const hasActiveRefund = refunds.some((rf) =>
    ["requested", "under_review", "information_requested", "approved", "processing"].includes(
      String(rf.status ?? "").toLowerCase(),
    ),
  );
  const canConfirmReceipt = Boolean(
    receipt &&
      !isReceiptAccepted &&
      receipt.can_confirm === true &&
      !hasActiveRefund &&
      order?.status === "paid",
  );
  const canRequestDigitalRefund = Boolean(
    !isServiceOrder &&
      !ppobJob &&
      order?.status === "paid" &&
      !isReceiptAccepted &&
      !hasActiveRefund,
  );
  const showMethodSwitch = canPay && amountDue > 0 && availableMethods.qris && availableMethods.manual;

  // Slot akses produk yang ditanam langsung di dalam EbryOrderReceiptTicket (1:1 Website)
  const productAccessSlot = useMemo<React.ReactNode>(() => {
    if (!order || canPay) return null;

    if (order.status === "cancelled" && order.cancellation_reason) {
      return (
        <View style={styles.inlineSlotNote}>
          <Text style={[styles.noteLabel, { color: colors.mutedForeground }]}>ALASAN PEMBATALAN</Text>
          <Text style={[styles.noteBody, { color: colors.foreground }]}>
            {String(order.cancellation_reason)}
          </Text>
        </View>
      );
    }

    if (ppobJob && isPaidOrLater) {
      return (
        <PpobReceiptSlotMobile
          job={ppobJob}
          refreshing={orderQ.isRefetching}
          onRefreshStatus={() => {
            void orderQ.refetch();
            flashCheckPill("Memeriksa status & SN terbaru...");
          }}
        />
      );
    }

    if (isServiceOrder) {
      return (
        <Pressable
          onPress={() => {
            hapticLight();
            router.push(`/service-order/${order.id}` as never);
          }}
          style={({ pressed }) => [
            styles.serviceBridgeCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
            pressed && { opacity: 0.8 },
          ]}
        >
          <Briefcase size={20} color={colors.foreground} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.itemName, { color: colors.foreground }]}>
              Ruang Pengerjaan Jasa
            </Text>
            <Text style={[styles.itemSub, { color: colors.mutedForeground }]}>
              Lihat brief, hasil seller, revisi, dan konfirmasi rekber.
            </Text>
          </View>
          <ArrowUpRight size={18} color={colors.foreground} />
        </Pressable>
      );
    }

    const showDigitalSlot =
      !isServiceOrder &&
      ["paid", "completed", "refund_requested", "refund_processing", "refunded"].includes(
        String(order.status ?? ""),
      ) &&
      (entitlements.length > 0 || isWaitingSupplier || isSupplierReview || Boolean(receipt));

    if (showDigitalSlot) {
      return (
        <DigitalProductReceiptSlot
          entitlements={entitlements}
          receipt={receipt}
          supplierProgress={supplierProgress}
          locked={hasActiveRefund || order.status === "refunded" || order.status === "cancelled"}
          isReceiptAccepted={isReceiptAccepted}
          canConfirmReceipt={canConfirmReceipt}
          confirmPending={confirmMut.isPending}
          downloadPending={downloadMut.isPending}
          refreshing={orderQ.isRefetching}
          revealedCodes={revealedCodes}
          onRevealedCode={(entId, code) =>
            setRevealedCodes((prev) => ({ ...prev, [entId]: code }))
          }
          onDownloadFile={(entId) => downloadMut.mutate(entId)}
          onConfirmReceipt={handleConfirmReceiptPrompt}
          onRefreshStatus={() => {
            void orderQ.refetch();
            flashCheckPill("Status produk diperbarui");
          }}
        />
      );
    }

    return null;
  }, [
    order,
    canPay,
    ppobJob,
    isPaidOrLater,
    isServiceOrder,
    entitlements,
    isWaitingSupplier,
    isSupplierReview,
    receipt,
    supplierProgress,
    hasActiveRefund,
    isReceiptAccepted,
    canConfirmReceipt,
    confirmMut.isPending,
    downloadMut.isPending,
    orderQ,
    revealedCodes,
    colors.foreground,
    colors.mutedForeground,
    colors.surface,
    colors.border,
  ]);

  const receiptPrimaryAction = useMemo(() => {
    if (!order || canPay) return undefined;
    if (ppobJob) {
      const grp = resolvePpobGroup(ppobJob.category ?? "", ppobJob.brand ?? "");
      return {
        label: "Beli Lagi di TerasPPOB",
        onPress: () =>
          router.push(
            `/terasppob?group=${grp}&target=${encodeURIComponent(ppobJob.customerNo)}` as never,
          ),
      };
    }
    if (isServiceOrder) {
      return {
        label: "Buka Ruang Pengerjaan Jasa",
        onPress: () => router.push(`/service-order/${order.id}` as never),
      };
    }
    if (entitlements.length > 0 && isPaidOrLater) {
      return {
        label: "Buka Pustaka Produk Saya",
        onPress: () => router.push("/(buyer)/orders?tab=entitlements" as never),
      };
    }
    return undefined;
  }, [order, canPay, ppobJob, isServiceOrder, entitlements.length, isPaidOrLater]);

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <TerasTopNavbar />

      {/* Sub-header kompak: Kembali + No. Pesanan Salin + Status */}
      <View
        style={[
          styles.header,
          { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Kembali"
          onPress={() => {
            hapticTick();
            if (router.canGoBack()) {
              router.back();
              return;
            }
            const isPpobOrder =
              Boolean(ppobJob) ||
              orderItems.some(
                (it: any) =>
                  String(it?.store_name_snapshot ?? "").trim().toLowerCase() === "terasppob",
              );
            router.replace((isPpobOrder ? "/terasppob?view=history" : "/(buyer)/orders") as never);
          }}
          style={styles.backBtn}
        >
          <ArrowLeft size={20} color={colors.foreground} />
        </Pressable>

        <View style={styles.headerCenter}>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>
            {canPay ? "Pembayaran" : "Detail & Struk"}
          </Text>
          {order?.order_number ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Salin nomor pesanan"
              onPress={async () => {
                hapticTick();
                await Clipboard.setStringAsync(String(order.order_number));
                flashCheckPill("Nomor pesanan disalin");
              }}
              style={styles.orderNoCopyRow}
            >
              <Text style={[styles.orderNoSub, { color: colors.mutedForeground }]}>
                {order.order_number}
              </Text>
              <Copy size={11} color={colors.mutedForeground} />
            </Pressable>
          ) : null}
        </View>

        {order ? <StatusPill value={order.status} kind="order" /> : <View style={{ width: 44 }} />}
      </View>

      <ScrollView
        style={{ flex: 1, backgroundColor: colors.terasCanvas }}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={orderQ.isRefetching}
            onRefresh={() => {
              void orderQ.refetch();
              if (canPay || order?.status === "payment_under_review") void paymentQ.refetch();
              flashCheckPill("Status pesanan diperbarui");
            }}
            tintColor={colors.foreground}
          />
        }
      >
        {orderQ.isPending ? (
          <OrderDetailSkeleton />
        ) : orderQ.isError || !order ? (
          <View style={{ padding: 16 }}>
            <ErrorState onRetry={() => void orderQ.refetch()} />
          </View>
        ) : canPay && amountDue > 0 ? (
          /* ================================================================
           * MODE 1: MENUNGGU PEMBAYARAN — RINGKASAN 1-BARIS + QRIS ABOVE-THE-FOLD
           * ================================================================ */
          <>
            {/* 1. Ringkasan Pesanan 1-Baris Collapsible (1:1 Website Mobile) */}
            <View style={[styles.compactSummaryWrap, { borderBottomColor: colors.border }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: summaryExpanded }}
                onPress={() => {
                  hapticTick();
                  setSummaryExpanded((v) => !v);
                }}
                style={[
                  styles.compactSummaryBtn,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <View
                  style={[
                    styles.miniThumb,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  {firstItem?.thumbnailUrl ? (
                    <Image
                      source={{ uri: firstItem.thumbnailUrl }}
                      style={styles.itemThumbImg}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : isServiceOrder ? (
                    <Briefcase size={16} color={colors.mutedForeground} />
                  ) : (
                    <Package size={16} color={colors.mutedForeground} />
                  )}
                </View>

                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text
                    numberOfLines={1}
                    style={[styles.compactItemTitle, { color: colors.foreground }]}
                  >
                    {firstItem?.title ?? "Pesanan Ebrystore"}
                    {orderItems.length > 1 ? ` +${orderItems.length - 1}` : ""}
                  </Text>
                  <View style={styles.compactSubRow}>
                    <Text
                      style={[
                        styles.compactAmount,
                        TYPOGRAPHY.tabular,
                        { color: colors.foreground },
                      ]}
                    >
                      {formatIDR(amountDue)}
                    </Text>
                    {orderDeadlineLabel ? (
                      <View style={[styles.deadlineChip, { backgroundColor: colors.surface }]}>
                        <Clock
                          size={10.5}
                          color={
                            orderDeadlineLabel === "Waktu habis"
                              ? colors.destructive
                              : colors.mutedForeground
                          }
                        />
                        <Text
                          style={[
                            styles.deadlineChipText,
                            TYPOGRAPHY.tabular,
                            {
                              color:
                                orderDeadlineLabel === "Waktu habis"
                                  ? colors.destructive
                                  : colors.mutedForeground,
                            },
                          ]}
                        >
                          {orderDeadlineLabel}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>

                <View style={styles.expandHint}>
                  <Text style={[styles.expandHintText, { color: colors.mutedForeground }]}>
                    Rincian
                  </Text>
                  <ChevronDown
                    size={15}
                    color={colors.mutedForeground}
                    style={{ transform: [{ rotate: summaryExpanded ? "180deg" : "0deg" }] }}
                  />
                </View>
              </Pressable>

              {summaryExpanded ? (
                <View
                  style={[
                    styles.expandedSummaryCard,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  {orderItems.map((it: any) => (
                    <View key={it.id} style={styles.itemCardRow}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text numberOfLines={2} style={[styles.itemName, { color: colors.foreground }]}>
                          {it.title}
                        </Text>
                        <Text style={[styles.itemSub, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                          {it.quantity} x {formatIDR(it.unit_price)}
                        </Text>
                      </View>
                      <Text style={[styles.itemPrice, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                        {formatIDR(it.total)}
                      </Text>
                    </View>
                  ))}

                  <View style={[styles.breakdownBox, { borderTopColor: colors.border }]}>
                    <View style={styles.breakdownRow}>
                      <Text style={[styles.breakdownLabel, { color: colors.mutedForeground }]}>
                        Subtotal
                      </Text>
                      <Text style={[styles.breakdownVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                        {formatIDR(subtotal)}
                      </Text>
                    </View>
                    {discountTotal > 0 ? (
                      <View style={styles.breakdownRow}>
                        <Text style={[styles.breakdownLabel, { color: colors.mutedForeground }]}>
                          Diskon
                        </Text>
                        <Text style={[styles.breakdownVal, TYPOGRAPHY.tabular, { color: colors.successText }]}>
                          -{formatIDR(discountTotal)}
                        </Text>
                      </View>
                    ) : null}
                    {adminFee > 0 ? (
                      <View style={styles.breakdownRow}>
                        <Text style={[styles.breakdownLabel, { color: colors.mutedForeground }]}>
                          Biaya layanan
                        </Text>
                        <Text style={[styles.breakdownVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                          {formatIDR(adminFee)}
                        </Text>
                      </View>
                    ) : null}
                    {creditUsed > 0 ? (
                      <View style={styles.breakdownRow}>
                        <Text style={[styles.breakdownLabel, { color: colors.successText }]}>
                          Saldo Ebrystore terpakai
                        </Text>
                        <Text style={[styles.breakdownVal, TYPOGRAPHY.tabular, { color: colors.successText }]}>
                          -{formatIDR(creditUsed)}
                        </Text>
                      </View>
                    ) : null}
                    <View style={[styles.breakdownTotalRow, { borderTopColor: colors.border }]}>
                      <Text style={[styles.breakdownTotalLabel, { color: colors.foreground }]}>
                        {creditUsed > 0 ? "Sisa tagihan" : "Total pembayaran"}
                      </Text>
                      <Text
                        style={[styles.breakdownTotalVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                      >
                        {formatIDR(amountDue)}
                      </Text>
                    </View>
                  </View>

                  {order.customer_note ? (
                    <View
                      style={[
                        styles.noteBox,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <Text style={[styles.noteLabel, { color: colors.mutedForeground }]}>
                        Catatan pembeli
                      </Text>
                      <Text style={[styles.noteBody, { color: colors.foreground }]}>
                        {String(order.customer_note)}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>

            {/* 2. Selesaikan Pembayaran — QRIS Langsung Above-the-Fold */}
            <View style={[styles.section, { borderBottomColor: colors.border }]}>
              {/* Segmented Switcher Metode Bayar */}
              {showMethodSwitch ? (
                <View style={[styles.segmentTrack, { backgroundColor: colors.surface }]}>
                  <Pressable
                    onPress={() => {
                      hapticTick();
                      setSelectedChannel("qris");
                    }}
                    style={[
                      styles.segmentTab,
                      selectedChannel === "qris" && {
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                        borderWidth: StyleSheet.hairlineWidth,
                      },
                    ]}
                  >
                    <QrCode
                      size={14}
                      color={selectedChannel === "qris" ? colors.foreground : colors.mutedForeground}
                    />
                    <Text
                      style={[
                        styles.segmentText,
                        {
                          color:
                            selectedChannel === "qris" ? colors.foreground : colors.mutedForeground,
                        },
                      ]}
                    >
                      QRIS Instan
                    </Text>
                  </Pressable>
                  <Pressable
                    disabled={switchManualMut.isPending}
                    onPress={() => {
                      hapticTick();
                      if (qrisInvoice?.method !== "manual") {
                        switchManualMut.mutate();
                      } else {
                        setSelectedChannel("manual");
                      }
                    }}
                    style={[
                      styles.segmentTab,
                      selectedChannel === "manual" && {
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                        borderWidth: StyleSheet.hairlineWidth,
                      },
                    ]}
                  >
                    <Banknote
                      size={14}
                      color={selectedChannel === "manual" ? colors.foreground : colors.mutedForeground}
                    />
                    <Text
                      style={[
                        styles.segmentText,
                        {
                          color:
                            selectedChannel === "manual" ? colors.foreground : colors.mutedForeground,
                        },
                      ]}
                    >
                      Transfer {manualAccount?.method || "Manual"}
                    </Text>
                  </Pressable>
                </View>
              ) : null}

              {/* Panel QRIS Instan */}
              {selectedChannel === "qris" && availableMethods.qris ? (
                <View style={styles.payPanel}>
                  {enabledQrisProviders.length > 1 ? (
                    <View style={styles.providerRow}>
                      {enabledQrisProviders.map((prov) => {
                        const active = selectedProvider === prov.key;
                        return (
                          <Pressable
                            key={prov.key}
                            onPress={() => {
                              hapticTick();
                              setSelectedProvider(prov.key);
                              startQrisMut.mutate({ provider: prov.key, refresh: false });
                            }}
                            style={[
                              styles.providerChip,
                              {
                                backgroundColor: active ? colors.primary : colors.card,
                                borderColor: active ? colors.primary : colors.border,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.providerChipText,
                                { color: active ? colors.primaryForeground : colors.foreground },
                              ]}
                            >
                              {prov.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}

                  {hasLiveQr && qrisInvoice ? (
                    <View
                      style={[
                        styles.qrisCard,
                        { backgroundColor: colors.card, borderColor: colors.border },
                      ]}
                    >
                      <View style={styles.qrisTopRow}>
                        <Text style={[styles.qrisBrandLabel, { color: colors.foreground }]}>
                          QRIS {qrisInvoice.provider === "sennpayy" ? "SennPayy" : "DigitalPedia"}
                        </Text>
                        {qrisDeadlineLabel ? (
                          <View style={[styles.qrisTimerPill, { backgroundColor: colors.surface }]}>
                            <Clock size={11.5} color={colors.foreground} />
                            <Text
                              style={[
                                styles.qrisExpiry,
                                TYPOGRAPHY.tabular,
                                { color: colors.foreground },
                              ]}
                            >
                              {qrisDeadlineLabel}
                            </Text>
                          </View>
                        ) : null}
                      </View>

                      {qrisInvoice.isSandbox ? (
                        <Text style={[styles.sandboxBadge, { color: colors.warningText }]}>
                          Mode Sandbox (Pengujian)
                        </Text>
                      ) : null}

                      {activeQrImage || qrisPaidPhase !== "idle" ? (
                        <View style={styles.qrWhiteBox}>
                          {activeQrImage ? (
                            <Image
                              source={{ uri: activeQrImage }}
                              style={[
                                styles.qrImage,
                                qrisPaidPhase !== "idle" && { opacity: 0 },
                              ]}
                              contentFit="contain"
                              cachePolicy="memory"
                            />
                          ) : (
                            <View style={styles.qrImage} />
                          )}
                          <QrisFrameStatusOverlay
                            phase={qrisPaidPhase}
                            confirmedSubtitle="Membuka struk pesanan..."
                          />
                        </View>
                      ) : null}

                      {/* Total bayar persis + salin 1-tap */}
                      <View
                        style={[
                          styles.qrisAmountBox,
                          { backgroundColor: colors.surface, borderColor: colors.border },
                        ]}
                      >
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={[styles.qrisAmountHint, { color: colors.mutedForeground }]}>
                            Total bayar persis
                            {qrisInvoice.uniqueCode > 0
                              ? ` (kode unik +${qrisInvoice.uniqueCode})`
                              : qrisInvoice.fee > 0
                                ? ` (biaya ${formatIDR(qrisInvoice.fee)})`
                                : ""}
                          </Text>
                          <Text
                            style={[
                              styles.qrisTotalVal,
                              TYPOGRAPHY.tabular,
                              { color: colors.foreground },
                            ]}
                          >
                            {formatIDR(qrisInvoice.total)}
                          </Text>
                        </View>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Salin nominal QRIS"
                          onPress={async () => {
                            hapticTick();
                            await Clipboard.setStringAsync(String(qrisInvoice.total));
                            flashCheckPill("Nominal bayar disalin");
                          }}
                          style={[
                            styles.copyMiniBtn,
                            { backgroundColor: colors.card, borderColor: colors.border },
                          ]}
                        >
                          <Copy size={13} color={colors.foreground} />
                          <Text style={[styles.copyMiniText, { color: colors.foreground }]}>
                            Salin
                          </Text>
                        </Pressable>
                      </View>

                      <Pressable
                        disabled={checkCooldown > 0 || checkQrisMut.isPending}
                        onPress={() => {
                          unlockWebAudio();
                          hapticLight();
                          checkQrisMut.mutate(qrisInvoice.paymentId);
                        }}
                        style={({ pressed }) => [
                          styles.primaryPillBtn,
                          {
                            backgroundColor: colors.primary,
                            opacity: checkCooldown > 0 || checkQrisMut.isPending ? 0.5 : pressed ? 0.9 : 1,
                          },
                        ]}
                      >
                        {checkQrisMut.isPending ? (
                          <ActivityIndicator size="small" color={colors.primaryForeground} />
                        ) : (
                          <>
                            <RefreshCw size={15} color={colors.primaryForeground} />
                            <Text
                              style={[
                                styles.primaryPillBtnText,
                                { color: colors.primaryForeground },
                              ]}
                            >
                              {checkCooldown > 0
                                ? `Cek lagi dalam ${checkCooldown} dtk`
                                : "Saya Sudah Bayar · Cek Status"}
                            </Text>
                          </>
                        )}
                      </Pressable>

                      <View style={styles.qrisSecondaryRow}>
                        {activePayUrl ? (
                          <Pressable
                            onPress={() => {
                              hapticTick();
                              flashCheckPill("Membuka halaman pembayaran...");
                              void Linking.openURL(activePayUrl);
                            }}
                            style={[
                              styles.outlinePillBtn,
                              { backgroundColor: colors.surface, borderColor: colors.border, flex: 1 },
                            ]}
                          >
                            <ExternalLink size={14} color={colors.foreground} />
                            <Text style={[styles.outlinePillBtnText, { color: colors.foreground }]}>
                              Halaman Bayar
                            </Text>
                          </Pressable>
                        ) : null}
                        <Pressable
                          disabled={startQrisMut.isPending}
                          onPress={() => {
                            hapticTick();
                            startQrisMut.mutate({ provider: selectedProvider, refresh: true });
                          }}
                          style={[
                            styles.outlinePillBtn,
                            { backgroundColor: colors.surface, borderColor: colors.border, flex: 1 },
                          ]}
                        >
                          <QrCode size={14} color={colors.foreground} />
                          <Text style={[styles.outlinePillBtnText, { color: colors.foreground }]}>
                            {startQrisMut.isPending ? "Membuat..." : "Buat QR Baru"}
                          </Text>
                        </Pressable>
                      </View>

                      <Text style={[styles.autoDetectHint, { color: colors.mutedForeground }]}>
                        Pembayaran terdeteksi otomatis. Setelah scan berhasil, struk dan akses produk
                        langsung terbuka.
                      </Text>
                    </View>
                  ) : (
                    <Pressable
                      disabled={startQrisMut.isPending}
                      onPress={() => {
                        hapticLight();
                        startQrisMut.mutate({ provider: selectedProvider, refresh: false });
                      }}
                      style={[
                        styles.primaryPillBtn,
                        {
                          backgroundColor: colors.primary,
                          opacity: startQrisMut.isPending ? 0.55 : 1,
                        },
                      ]}
                    >
                      {startQrisMut.isPending ? (
                        <ActivityIndicator size="small" color={colors.primaryForeground} />
                      ) : (
                        <>
                          <QrCode size={16} color={colors.primaryForeground} />
                          <Text
                            style={[styles.primaryPillBtnText, { color: colors.primaryForeground }]}
                          >
                            Tampilkan Kode QRIS Instan
                          </Text>
                        </>
                      )}
                    </Pressable>
                  )}
                </View>
              ) : null}

              {/* Panel Transfer Manual Pesanan */}
              {selectedChannel === "manual" && availableMethods.manual && manualAccount ? (
                <View style={styles.payPanel}>
                  <View
                    style={[
                      styles.manualAccountBox,
                      { backgroundColor: colors.card, borderColor: colors.border },
                    ]}
                  >
                    <Text style={[styles.manualMethodTitle, { color: colors.mutedForeground }]}>
                      Transfer {manualAccount.method}
                    </Text>
                    <View style={styles.manualNumRow}>
                      <Text
                        selectable
                        style={[styles.manualNum, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                      >
                        {manualAccount.number}
                      </Text>
                      <Pressable
                        onPress={async () => {
                          hapticTick();
                          await Clipboard.setStringAsync(manualAccount.number);
                          flashCheckPill("Nomor rekening disalin");
                        }}
                        style={[
                          styles.copyMiniBtn,
                          { backgroundColor: colors.surface, borderColor: colors.border },
                        ]}
                      >
                        <Copy size={13} color={colors.foreground} />
                        <Text style={[styles.copyMiniText, { color: colors.foreground }]}>
                          Salin
                        </Text>
                      </Pressable>
                    </View>
                    <Text style={[styles.manualHolder, { color: colors.foreground }]}>
                      a.n. {manualAccount.holder}
                    </Text>
                    <Text style={[styles.manualInstr, { color: colors.mutedForeground }]}>
                      {manualAccount.instruction}
                    </Text>
                  </View>

                  <TextInput
                    value={senderName}
                    onChangeText={setSenderName}
                    placeholder="Nama pemilik rekening / akun pengirim"
                    placeholderTextColor={colors.mutedForeground}
                    style={[
                      styles.textInput,
                      {
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                        color: colors.foreground,
                      },
                    ]}
                  />
                  <TextInput
                    value={proofNote}
                    onChangeText={setProofNote}
                    placeholder="Catatan tambahan (opsional)"
                    placeholderTextColor={colors.mutedForeground}
                    style={[
                      styles.textInput,
                      {
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                        color: colors.foreground,
                      },
                    ]}
                  />

                  <Pressable
                    onPress={() => {
                      hapticTick();
                      void pickProofImage();
                    }}
                    style={[
                      styles.proofPickBox,
                      { backgroundColor: colors.card, borderColor: colors.border },
                    ]}
                  >
                    {pickedProof ? (
                      <Image
                        source={{ uri: pickedProof.uri }}
                        style={styles.proofThumb}
                        contentFit="cover"
                        cachePolicy="memory"
                      />
                    ) : (
                      <ImagePlus size={20} color={colors.mutedForeground} />
                    )}
                    <Text numberOfLines={1} style={[styles.proofPickText, { color: colors.foreground }]}>
                      {pickedProof ? pickedProof.fileName : "Pilih foto bukti transfer (maks. 5 MB)"}
                    </Text>
                  </Pressable>

                  <Pressable
                    disabled={
                      !pickedProof || senderName.trim().length < 2 || uploadManualProofMut.isPending
                    }
                    onPress={() => {
                      hapticLight();
                      uploadManualProofMut.mutate();
                    }}
                    style={[
                      styles.primaryPillBtn,
                      {
                        backgroundColor: colors.primary,
                        opacity:
                          !pickedProof ||
                          senderName.trim().length < 2 ||
                          uploadManualProofMut.isPending
                            ? 0.45
                            : 1,
                      },
                    ]}
                  >
                    {uploadManualProofMut.isPending ? (
                      <ActivityIndicator size="small" color={colors.primaryForeground} />
                    ) : (
                      <>
                        <Upload size={15} color={colors.primaryForeground} />
                        <Text
                          style={[styles.primaryPillBtnText, { color: colors.primaryForeground }]}
                        >
                          Kirim Bukti Transfer ({formatIDR(amountDue)})
                        </Text>
                      </>
                    )}
                  </Pressable>
                </View>
              ) : null}

              {/* Strip Saldo Ebrystore (Penuh / Parsial / Top-Up) */}
              {creditUsed === 0 ? (
                <View
                  style={[
                    styles.walletRow,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <View style={[styles.walletIconCircle, { backgroundColor: colors.surface }]}>
                    <Wallet size={17} color={colors.foreground} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.walletTitle, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                      Saldo Ebrystore · {formatIDR(walletBalance)}
                    </Text>
                    <Text style={[styles.walletSub, { color: colors.mutedForeground }]}>
                      {creditCoversAll
                        ? "Lunas instan 1 ketukan tanpa scan QRIS."
                        : usableWalletCredit > 0
                          ? `Potong ${formatIDR(usableWalletCredit)}, sisa ${formatIDR(amountDue - usableWalletCredit)} via QRIS.`
                          : walletBalance > 0
                            ? `Minimal sisa QRIS ${formatIDR(minQrisRemainder)}. Isi saldo atau lanjut QRIS.`
                            : "Isi saldo untuk checkout 1 ketukan."}
                    </Text>
                  </View>
                  {usableWalletCredit > 0 ? (
                    <Pressable
                      disabled={payCreditMut.isPending}
                      onPress={() => {
                        unlockWebAudio();
                        hapticLight();
                        payCreditMut.mutate(
                          !creditCoversAll && usableWalletCredit < walletBalance
                            ? usableWalletCredit
                            : undefined,
                        );
                      }}
                      style={[
                        styles.walletCta,
                        {
                          backgroundColor: colors.primary,
                          opacity: payCreditMut.isPending ? 0.5 : 1,
                        },
                      ]}
                    >
                      {payCreditMut.isPending ? (
                        <ActivityIndicator size="small" color={colors.primaryForeground} />
                      ) : (
                        <Text style={[styles.walletCtaText, { color: colors.primaryForeground }]}>
                          {creditCoversAll ? "Bayar" : "Pakai"}
                        </Text>
                      )}
                    </Pressable>
                  ) : (
                    <Pressable
                      onPress={() => {
                        hapticTick();
                        openTopupSheet();
                      }}
                      style={[
                        styles.walletCta,
                        { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
                      ]}
                    >
                      <Text style={[styles.walletCtaText, { color: colors.foreground }]}>
                        Isi Saldo
                      </Text>
                    </Pressable>
                  )}
                </View>
              ) : (
                <View
                  style={[
                    styles.noticeRow,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <CheckCircle2 size={16} color={colors.successText} />
                  <Text style={[styles.noticeText, { color: colors.foreground }]}>
                    Saldo Ebrystore terpakai {formatIDR(creditUsed)}. Lanjutkan sisa{" "}
                    {formatIDR(amountDue)} di atas.
                  </Text>
                </View>
              )}
            </View>

            {/* 3. Accordion Pembatalan Aman */}
            <View style={[styles.section, { borderBottomColor: colors.border }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: showCancelPanel }}
                onPress={() => {
                  hapticTick();
                  setShowCancelPanel((v) => !v);
                }}
                style={styles.cancelToggleRow}
              >
                <Text style={[styles.cancelToggleText, { color: colors.mutedForeground }]}>
                  Ingin membatalkan pesanan?
                </Text>
                <ChevronDown
                  size={16}
                  color={colors.mutedForeground}
                  style={{ transform: [{ rotate: showCancelPanel ? "180deg" : "0deg" }] }}
                />
              </Pressable>

              {showCancelPanel ? (
                <View style={{ gap: 10, marginTop: 6 }}>
                  <View style={styles.presetWrap}>
                    {CANCEL_PRESETS.map((preset) => {
                      const selected = cancelReason === preset;
                      return (
                        <Pressable
                          key={preset}
                          onPress={() => {
                            hapticTick();
                            setCancelReason(preset);
                          }}
                          style={[
                            styles.presetChip,
                            {
                              backgroundColor: selected ? colors.primary : colors.card,
                              borderColor: selected ? colors.primary : colors.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.presetChipText,
                              { color: selected ? colors.primaryForeground : colors.foreground },
                            ]}
                          >
                            {preset}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <TextInput
                    value={cancelReason}
                    onChangeText={setCancelReason}
                    placeholder="Atau tulis alasan pembatalan (min. 5 karakter)"
                    placeholderTextColor={colors.mutedForeground}
                    style={[
                      styles.textInput,
                      {
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                        color: colors.foreground,
                      },
                    ]}
                  />
                  <Pressable
                    disabled={cancelReason.trim().length < 5 || cancelMut.isPending}
                    onPress={confirmCancelOrder}
                    style={[
                      styles.outlinePillBtn,
                      {
                        borderColor: colors.destructive,
                        backgroundColor: colors.card,
                        opacity: cancelReason.trim().length < 5 || cancelMut.isPending ? 0.45 : 1,
                      },
                    ]}
                  >
                    <Text style={[styles.outlinePillBtnText, { color: colors.destructive }]}>
                      {cancelMut.isPending ? "Membatalkan..." : "Konfirmasi Batalkan Pesanan"}
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          </>
        ) : (
          /* ================================================================
           * MODE 2: POST-PAYMENT / TERMINAL — STRUK 1:1 WEBSITE EBRYSTORE DI ATAS
           * ================================================================ */
          <>
            {receiptTicketData ? (
              <View style={styles.receiptStageWrap}>
                <EbryOrderReceiptTicket
                  data={receiptTicketData}
                  productAccessSlot={productAccessSlot}
                  primaryAction={receiptPrimaryAction}
                />
              </View>
            ) : null}

            {/* Baris Toko & Chat Penjual */}
            {store ? (
              <View style={[styles.companionCardWrap]}>
                <View
                  style={[
                    styles.storeCompanionCard,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <Pressable
                    disabled={!store.slug}
                    onPress={() => {
                      hapticTick();
                      if (store.slug) router.push(`/store/${store.slug}` as never);
                    }}
                    style={styles.storeCompanionLeft}
                  >
                    <View style={[styles.storeOrb, { backgroundColor: colors.surface }]}>
                      <Store size={16} color={colors.foreground} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.storeKicker, { color: colors.mutedForeground }]}>
                        PENJUAL RESMI
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={[styles.storeNameText, { color: colors.foreground }]}
                      >
                        {store.name}
                      </Text>
                    </View>
                  </Pressable>

                  <Pressable
                    disabled={startChatMut.isPending}
                    onPress={() => {
                      hapticLight();
                      startChatMut.mutate();
                    }}
                    style={({ pressed }) => [
                      styles.chatPillBtn,
                      {
                        backgroundColor: colors.primary,
                        opacity: startChatMut.isPending ? 0.5 : pressed ? 0.86 : 1,
                      },
                    ]}
                  >
                    {startChatMut.isPending ? (
                      <ActivityIndicator size="small" color={colors.primaryForeground} />
                    ) : (
                      <>
                        <MessageSquare size={13.5} color={colors.primaryForeground} />
                        <Text style={[styles.chatPillText, { color: colors.primaryForeground }]}>
                          Chat
                        </Text>
                      </>
                    )}
                  </Pressable>
                </View>
              </View>
            ) : null}

            {/* Catatan Pembeli (jika ada) */}
            {order.customer_note ? (
              <View style={styles.companionCardWrap}>
                <View
                  style={[
                    styles.noteBox,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.noteLabel, { color: colors.mutedForeground }]}>
                    CATATAN PEMBELI
                  </Text>
                  <Text style={[styles.noteBody, { color: colors.foreground }]}>
                    {String(order.customer_note)}
                  </Text>
                </View>
              </View>
            ) : null}

            {/* Pengajuan Refund Aktif (jika ada) */}
            {refunds.length > 0 ? (
              <View style={styles.companionCardWrap}>
                <View
                  style={[
                    styles.companionBox,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.secTitle, { color: colors.foreground }]}>
                    Pengajuan Refund
                  </Text>
                  {refunds.map((rf) => (
                    <View
                      key={rf.refund_number}
                      style={[
                        styles.noteBox,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <View style={styles.sectionHeaderRow}>
                        <Text style={[styles.itemName, { color: colors.foreground }]}>
                          {rf.refund_number}
                        </Text>
                        <StatusPill value={rf.status} kind="order" />
                      </View>
                      <Text style={[styles.itemSub, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                        Nominal: {formatIDR(rf.amount)}
                      </Text>
                      {rf.reason ? (
                        <Text style={[styles.itemSub, { color: colors.mutedForeground }]}>
                          {rf.reason}
                        </Text>
                      ) : null}
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {/* Form Refund Accordion (hanya jika eligible) */}
            {canRequestDigitalRefund ? (
              <View style={styles.companionCardWrap}>
                <View
                  style={[
                    styles.companionBox,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: showRefundForm }}
                    onPress={() => {
                      hapticTick();
                      setShowRefundForm((v) => !v);
                    }}
                    style={styles.cancelToggleRow}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <RotateCcw size={15} color={colors.foreground} />
                      <Text style={[styles.cancelToggleText, { color: colors.foreground }]}>
                        Ada kendala? Ajukan Refund
                      </Text>
                    </View>
                    <ChevronDown
                      size={16}
                      color={colors.mutedForeground}
                      style={{ transform: [{ rotate: showRefundForm ? "180deg" : "0deg" }] }}
                    />
                  </Pressable>

                  {showRefundForm ? (
                    <View style={{ gap: 10, marginTop: 4 }}>
                      <TextInput
                        value={refundReason}
                        onChangeText={setRefundReason}
                        multiline
                        placeholder="Jelaskan kendala produk minimal 10 karakter..."
                        placeholderTextColor={colors.mutedForeground}
                        style={[
                          styles.textarea,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.border,
                            color: colors.foreground,
                          },
                        ]}
                      />
                      <Pressable
                        disabled={refundReason.trim().length < 10 || refundMut.isPending}
                        onPress={() => {
                          hapticLight();
                          refundMut.mutate(refundReason.trim());
                        }}
                        style={[
                          styles.primaryPillBtn,
                          {
                            backgroundColor: colors.destructive,
                            opacity: refundReason.trim().length < 10 || refundMut.isPending ? 0.45 : 1,
                          },
                        ]}
                      >
                        <Text style={[styles.primaryPillBtnText, { color: "#FFFFFF" }]}>
                          {refundMut.isPending ? "Mengirim..." : "Kirim Pengajuan Refund"}
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              </View>
            ) : null}

            {/* Timeline Riwayat Status (Accordion Rapi) */}
            {histories.length > 0 ? (
              <View style={styles.companionCardWrap}>
                <View
                  style={[
                    styles.companionBox,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: historyExpanded }}
                    onPress={() => {
                      hapticTick();
                      setHistoryExpanded((v) => !v);
                    }}
                    style={styles.cancelToggleRow}
                  >
                    <Text style={[styles.cancelToggleText, { color: colors.foreground }]}>
                      Riwayat Status Pesanan ({histories.length})
                    </Text>
                    <ChevronDown
                      size={16}
                      color={colors.mutedForeground}
                      style={{ transform: [{ rotate: historyExpanded ? "180deg" : "0deg" }] }}
                    />
                  </Pressable>

                  {historyExpanded ? (
                    <View style={[styles.timelineWrap, { marginTop: 8 }]}>
                      {histories.map((h, idx) => {
                        const isLast = idx === histories.length - 1;
                        return (
                          <View key={`${h.created_at}-${idx}`} style={styles.timelineRow}>
                            <View style={styles.timelineRailCol}>
                              <View
                                style={[
                                  styles.timelineDot,
                                  {
                                    backgroundColor: isLast
                                      ? colors.foreground
                                      : colors.mutedForeground,
                                  },
                                ]}
                              />
                              {!isLast ? (
                                <View
                                  style={[styles.timelineLine, { backgroundColor: colors.border }]}
                                />
                              ) : null}
                            </View>
                            <View style={styles.timelineBody}>
                              <Text
                                style={[
                                  styles.timelineTitle,
                                  { color: isLast ? colors.foreground : colors.mutedForeground },
                                ]}
                              >
                                {statusTitle(h.new_status)}
                              </Text>
                              {h.public_note ? (
                                <Text
                                  style={[styles.timelineNote, { color: colors.mutedForeground }]}
                                >
                                  {h.public_note}
                                </Text>
                              ) : null}
                              <Text style={[styles.timelineTime, { color: colors.mutedForeground }]}>
                                {new Date(h.created_at).toLocaleString("id-ID", {
                                  dateStyle: "medium",
                                  timeStyle: "short",
                                })}
                              </Text>
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  ) : null}
                </View>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>

      <PublicBottomNav active="none" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    width: SPACING.tapMin,
    height: SPACING.tapMin,
    alignItems: "center",
    justifyContent: "center",
  },
  headerCenter: { flex: 1, gap: 1 },
  headerTitle: { fontFamily: FONTS.displayBold, fontSize: 16, letterSpacing: -0.2 },
  orderNoCopyRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  orderNoSub: { fontFamily: FONTS.mono, fontSize: 11.5 },
  content: { paddingBottom: 118 },
  compactSummaryWrap: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  compactSummaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  miniThumb: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  compactItemTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  compactSubRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  compactAmount: {
    fontFamily: FONTS.displayBold,
    fontSize: 14,
  },
  deadlineChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: RADIUS.full,
  },
  deadlineChipText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
  },
  expandHint: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  expandHintText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11.5,
  },
  expandedSummaryCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 10,
  },
  section: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  receiptStageWrap: {
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 8,
  },
  companionCardWrap: {
    paddingHorizontal: 14,
    paddingTop: 10,
  },
  companionBox: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  storeCompanionCard: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 13,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  storeCompanionLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  storeOrb: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  storeKicker: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10,
    letterSpacing: 0.6,
  },
  storeNameText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
  },
  chatPillBtn: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  chatPillText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12.5,
  },
  inlineSlotNote: {
    gap: 4,
  },
  noticeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: RADIUS.panel,
    borderWidth: StyleSheet.hairlineWidth,
  },
  noticeText: { flex: 1, fontFamily: FONTS.body, fontSize: 13, lineHeight: 19 },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  secTitle: { fontFamily: FONTS.displayBold, fontSize: 15, letterSpacing: -0.2 },
  itemCardRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  itemThumbImg: { width: "100%", height: "100%" },
  itemName: { fontFamily: FONTS.bodySemi, fontSize: 14, lineHeight: 19 },
  itemSub: { fontFamily: FONTS.body, fontSize: 12.5, lineHeight: 18 },
  itemPrice: { fontFamily: FONTS.bodySemi, fontSize: 14 },
  breakdownBox: {
    paddingTop: 10,
    marginTop: 2,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 7,
  },
  breakdownRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  breakdownLabel: { fontFamily: FONTS.body, fontSize: 13 },
  breakdownVal: { fontFamily: FONTS.bodySemi, fontSize: 13 },
  breakdownTotalRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 10,
    marginTop: 2,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  breakdownTotalLabel: { fontFamily: FONTS.bodyBold, fontSize: 14 },
  breakdownTotalVal: { fontFamily: FONTS.displayBold, fontSize: 16 },
  noteBox: {
    padding: 12,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
  noteLabel: { fontFamily: FONTS.bodyBold, fontSize: 10.5, letterSpacing: 0.6 },
  noteBody: { fontFamily: FONTS.body, fontSize: 13, lineHeight: 19 },
  walletRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  walletIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  walletTitle: { fontFamily: FONTS.bodySemi, fontSize: 13.5 },
  walletSub: { fontFamily: FONTS.body, fontSize: 12, lineHeight: 16 },
  walletCta: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  walletCtaText: { fontFamily: FONTS.bodySemi, fontSize: 13 },
  segmentTrack: {
    flexDirection: "row",
    padding: 3,
    borderRadius: RADIUS.full,
    gap: 4,
  },
  segmentTab: {
    flex: 1,
    minHeight: 40,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  segmentText: { fontFamily: FONTS.bodySemi, fontSize: 13 },
  payPanel: { gap: 12 },
  providerRow: { flexDirection: "row", gap: 8 },
  providerChip: {
    flex: 1,
    minHeight: 38,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  providerChipText: { fontFamily: FONTS.bodySemi, fontSize: 12.5 },
  qrisCard: {
    padding: 16,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  qrisTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  qrisBrandLabel: { fontFamily: FONTS.displayBold, fontSize: 14.5 },
  qrisTimerPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
  },
  qrisExpiry: { fontFamily: FONTS.bodySemi, fontSize: 12 },
  sandboxBadge: { fontFamily: FONTS.bodySemi, fontSize: 12 },
  qrWhiteBox: {
    alignSelf: "center",
    backgroundColor: "#FFFFFF",
    padding: 12,
    borderRadius: 16,
    position: "relative",
    overflow: "hidden",
  },
  qrImage: { width: 218, height: 218 },
  qrisAmountBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  qrisAmountHint: { fontFamily: FONTS.body, fontSize: 11.5 },
  qrisTotalVal: { fontFamily: FONTS.displayBold, fontSize: 18 },
  copyMiniBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  copyMiniText: { fontFamily: FONTS.bodySemi, fontSize: 12 },
  primaryPillBtn: {
    minHeight: 48,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 16,
  },
  primaryPillBtnText: { fontFamily: FONTS.bodySemi, fontSize: 14.5 },
  qrisSecondaryRow: { flexDirection: "row", gap: 8 },
  outlinePillBtn: {
    minHeight: 42,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 14,
  },
  outlinePillBtnText: { fontFamily: FONTS.bodySemi, fontSize: 13 },
  autoDetectHint: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    lineHeight: 16.5,
    textAlign: "center",
  },
  manualAccountBox: {
    padding: 14,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  manualMethodTitle: { fontFamily: FONTS.bodySemi, fontSize: 12 },
  manualNumRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  manualNum: { fontFamily: FONTS.displayBold, fontSize: 19 },
  manualHolder: { fontFamily: FONTS.bodySemi, fontSize: 13.5 },
  manualInstr: { fontFamily: FONTS.body, fontSize: 12.5, lineHeight: 18, marginTop: 2 },
  textInput: {
    minHeight: 46,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    paddingHorizontal: 14,
    fontFamily: FONTS.body,
    fontSize: 14,
  },
  proofPickBox: {
    minHeight: 58,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  proofThumb: { width: 40, height: 40, borderRadius: 8 },
  proofPickText: { flex: 1, fontFamily: FONTS.bodySemi, fontSize: 13 },
  serviceBridgeCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 13,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  textarea: {
    minHeight: 92,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    padding: 12,
    fontFamily: FONTS.body,
    fontSize: 14,
    textAlignVertical: "top",
  },
  timelineWrap: { gap: 0 },
  timelineRow: { flexDirection: "row", gap: 12 },
  timelineRailCol: { width: 16, alignItems: "center" },
  timelineDot: { width: 8, height: 8, borderRadius: 4, marginTop: 5 },
  timelineLine: { width: 1.5, flex: 1, minHeight: 24, marginVertical: 4 },
  timelineBody: { flex: 1, paddingBottom: 14, gap: 2 },
  timelineTitle: { fontFamily: FONTS.bodySemi, fontSize: 13.5 },
  timelineNote: { fontFamily: FONTS.body, fontSize: 12.5, lineHeight: 18 },
  timelineTime: { fontFamily: FONTS.body, fontSize: 11.5 },
  cancelToggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 38,
  },
  cancelToggleText: { fontFamily: FONTS.bodySemi, fontSize: 13.5 },
  presetWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  presetChipText: { fontFamily: FONTS.bodySemi, fontSize: 12 },
});
