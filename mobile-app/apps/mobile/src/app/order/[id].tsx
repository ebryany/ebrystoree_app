import React, { useEffect, useMemo, useRef, useState } from "react";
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
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Banknote,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Download,
  ExternalLink,
  ImagePlus,
  KeyRound,
  MessageSquare,
  Package,
  QrCode,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Store,
  Upload,
  Wallet,
} from "lucide-react-native";
import {
  formatIDR,
  safeExternalHref,
  toSafeUiErrorMessage,
  type BuyerPpobJobDTO,
  type EntitlementDTO,
  type ManualPaymentAccountDTO,
  type QrisInvoiceDTO,
} from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { supabase } from "../../services/supabase";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { StatusPill } from "../../components/StatusPill";
import { ErrorState, OrderDetailSkeleton } from "../../components/States";
import { openTopupSheet } from "../../components/TopupBottomSheet";
import {
  OrderReceiptCard,
  OrderReceiptModal,
  type OrderReceiptData,
} from "../../components/OrderReceiptModal";
import {
  appAlert,
  completeActionPill,
  failActionPill,
  flashCheckPill,
  showToast,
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
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [receiptCelebrate, setReceiptCelebrate] = useState(false);
  const prevOrderStatusRef = useRef<string | null>(null);
  const justPaidHandledRef = useRef(false);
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

  const canPay = order?.status === "awaiting_payment";
  const isPaidOrLater = Boolean(
    order?.status &&
      ["paid", "processing", "in_progress", "delivered", "waiting_customer_review", "completed"].includes(
        String(order.status),
      ),
  );
  const amountDue = Number(order?.amount_due ?? order?.total_amount ?? 0);
  const creditUsed = Number(order?.credit_used ?? 0);
  const subtotal = Number(order?.subtotal ?? order?.total_amount ?? 0);
  const discountTotal = Number(order?.discount_total ?? 0);
  const adminFee = Number(order?.admin_fee ?? 0);
  const totalAmount = Number(order?.total_amount ?? order?.total ?? 0);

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
          }
        : null,
      items: (order.order_items ?? []).map((it: any) => ({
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
  ]);

  // Buka Struk + Animasi After-Payment Checklist otomatis saat baru selesai bayar (?justPaid=1 atau transisi Realtime)
  useEffect(() => {
    const curStatus = order?.status ? String(order.status) : null;
    if (!curStatus) return;

    if (justPaid === "1" && isPaidOrLater && !justPaidHandledRef.current) {
      justPaidHandledRef.current = true;
      setReceiptCelebrate(true);
      setReceiptModalOpen(true);
    } else if (
      prevOrderStatusRef.current &&
      (prevOrderStatusRef.current === "awaiting_payment" ||
        prevOrderStatusRef.current === "payment_under_review") &&
      isPaidOrLater
    ) {
      setReceiptCelebrate(true);
      setReceiptModalOpen(true);
    }
    prevOrderStatusRef.current = curStatus;
  }, [order?.status, isPaidOrLater, justPaid]);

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

  // Sinkronkan channel & provider aktif dari payment server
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
    } else if (enabledQrisProviders.length > 0 && !enabledQrisProviders.some((p) => p.key === selectedProvider)) {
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

  // Realtime auto-refresh ter-debounce (350ms) agar burst update multi-tabel tidak memicu request ganda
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

  // Auto-generate QRIS jika datang dari QuickCheckout (autostartQris=1) dan belum punya QR aktif
  const hasLiveQr = Boolean(
    qrisInvoice &&
      qrisInvoice.method === "qris" &&
      (qrisInvoice.qrImageUrl || qrisInvoice.payUrl) &&
      (!qrisInvoice.expiredAt || Date.parse(qrisInvoice.expiredAt) > nowMs + 10_000),
  );

  const startQrisMut = useMutation({
    mutationFn: (opts: { provider?: "digitalpedia" | "sennpayy"; refresh?: boolean }) =>
      apiRequest<QrisInvoiceDTO>(`/v1/payments/order/${id}/qris`, {
        method: "POST",
        body: {
          provider: opts.provider ?? selectedProvider,
          refresh: Boolean(opts.refresh),
        },
      }),
    onSuccess: (res) => {
      setQrisInvoice(res.data);
      setSelectedChannel("qris");
      if (res.data.provider === "digitalpedia" || res.data.provider === "sennpayy") {
        setSelectedProvider(res.data.provider);
      }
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
      startQrisMut.mutate({ provider: selectedProvider, refresh: false });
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
      const pillId = startActionPill("Memproses pembayaran Saldo MyPay...");
      try {
        const res = await apiRequest<any>("/v1/orders/pay-credit", {
          method: "POST",
          body: maxCredit !== undefined ? { orderId: id, maxCredit } : { orderId: id },
        });
        return { data: res.data, pillId };
      } catch (err) {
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
        setReceiptCelebrate(true);
        setReceiptModalOpen(true);
      }
      void queryClient.invalidateQueries({ queryKey: ["order-detail", id] });
      void queryClient.invalidateQueries({ queryKey: ["order-payment", id] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-entitlements"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
  });

  const switchManualMut = useMutation({
    mutationFn: () =>
      apiRequest(`/v1/payments/order/${id}/switch-manual`, {
        method: "POST",
      }),
    onSuccess: () => {
      setSelectedChannel("manual");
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
        completeActionPill(pillId, "Pembayaran terkonfirmasi lunas");
        setReceiptCelebrate(true);
        setReceiptModalOpen(true);
        void queryClient.invalidateQueries({ queryKey: ["order-detail", id] });
        void queryClient.invalidateQueries({ queryKey: ["order-payment", id] });
        void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
        void queryClient.invalidateQueries({ queryKey: ["buyer-entitlements"] });
        void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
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

      // Pastikan payment sudah berada pada mode manual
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
    },
    onSuccess: () => {
      setPickedProof(null);
      setSenderName("");
      setProofNote("");
      showToast({
        title: "Bukti transfer terkirim",
        message: "Tim keuangan akan memverifikasi pembayaran Anda segera.",
        kind: "success",
      });
      void queryClient.invalidateQueries({ queryKey: ["order-detail", id] });
      void queryClient.invalidateQueries({ queryKey: ["order-payment", id] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
    },
    onError: (err) => appAlert("Gagal kirim bukti", toSafeUiErrorMessage(err)),
  });

  const startChatMut = useMutation({
    mutationFn: async () => {
      if (!store?.id) throw new Error("Toko penjual tidak tersedia untuk chat.");
      const firstItem = order?.order_items?.[0];
      return (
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
    },
    onSuccess: (res) => {
      router.push(`/chat/${res.inquiryId}?mode=customer` as never);
    },
    onError: (err) => appAlert("Chat belum bisa dibuka", toSafeUiErrorMessage(err)),
  });

  const revealCodeMut = useMutation({
    mutationFn: async (entitlementId: string) => {
      const pillId = startActionPill("Membuka kode lisensi...");
      try {
        const res = await apiRequest<{ code: string }>(`/v1/orders/entitlements/${entitlementId}/code`, {
          method: "POST",
        });
        return { entitlementId, code: res.data.code, pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: async ({ entitlementId, code, pillId }) => {
      setRevealedCodes((prev) => ({ ...prev, [entitlementId]: code }));
      await Clipboard.setStringAsync(code);
      completeActionPill(pillId, "Kode dibuka & disalin");
    },
  });

  const downloadMut = useMutation({
    mutationFn: async (entitlementId: string) =>
      (
        await apiRequest<{ url: string; filename: string; remaining: number }>(
          `/v1/orders/entitlements/${entitlementId}/download`,
          { method: "POST" },
        )
      ).data,
    onSuccess: async (data) => {
      const safe = safeExternalHref(data.url);
      if (!safe) {
        appAlert("Tautan tidak valid", "URL unduhan ditolak demi keamanan.");
        return;
      }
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
      completeActionPill(res.pillId, "Pesanan selesai · dana dilepas");
      void queryClient.invalidateQueries({ queryKey: ["order-detail", id] });
      void queryClient.invalidateQueries({ queryKey: ["buyer-orders"] });
    },
  });

  const refundMut = useMutation({
    mutationFn: (reason: string) =>
      apiRequest(`/v1/orders/${id}/refund`, {
        method: "POST",
        body: { reason },
      }),
    onSuccess: () => {
      setShowRefundForm(false);
      setRefundReason("");
      showToast({
        title: "Pengajuan refund terkirim",
        message: "Tim keuangan akan meninjau permohonan refund Anda.",
        kind: "success",
      });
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
  const isServiceOrder = order?.order_type === "marketplace_service";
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
    !isServiceOrder && order?.status === "paid" && !isReceiptAccepted && !hasActiveRefund,
  );
  const showMethodSwitch = canPay && amountDue > 0 && availableMethods.qris && availableMethods.manual;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      {/* Top Bar Monokrom ala Threads */}
      <View style={[styles.header, { backgroundColor: colors.background, borderBottomColor: colors.border }]}>
        <Pressable accessibilityLabel="Kembali" onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={21} color={colors.foreground} />
        </Pressable>
        <View style={styles.headerCenter}>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Detail Pesanan</Text>
          {order?.order_number ? (
            <Pressable
              onPress={async () => {
                await Clipboard.setStringAsync(String(order.order_number));
                flashCheckPill("Nomor pesanan disalin", { loadingLabel: "Menyalin..." });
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
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={orderQ.isRefetching}
            onRefresh={() => {
              void orderQ.refetch();
              if (canPay || order?.status === "payment_under_review") void paymentQ.refetch();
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
        ) : (
          <>
            {/* 1. Hero Amount & Live Countdown */}
            <View style={[styles.section, { borderBottomColor: colors.border }]}>
              <Text style={[styles.heroKicker, { color: colors.mutedForeground }]}>
                {canPay ? (creditUsed > 0 ? "SISA TAGIHAN" : "TOTAL TAGIHAN") : "TOTAL PESANAN"}
              </Text>
              <Text style={[styles.heroAmount, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                {formatIDR(canPay ? amountDue : totalAmount)}
              </Text>

              <View style={styles.heroMetaRow}>
                {canPay && orderDeadlineLabel ? (
                  <View
                    style={[
                      styles.metaPill,
                      {
                        backgroundColor: colors.surface,
                        borderColor: orderDeadlineLabel === "Waktu habis" ? colors.destructive : colors.border,
                      },
                    ]}
                  >
                    <Clock
                      size={13}
                      color={orderDeadlineLabel === "Waktu habis" ? colors.destructive : colors.foreground}
                    />
                    <Text
                      style={[
                        styles.metaPillText,
                        TYPOGRAPHY.tabular,
                        {
                          color:
                            orderDeadlineLabel === "Waktu habis" ? colors.destructive : colors.foreground,
                        },
                      ]}
                    >
                      Batas bayar · {orderDeadlineLabel}
                    </Text>
                  </View>
                ) : (
                  <Text style={[styles.metaMuted, { color: colors.mutedForeground }]}>
                    Dibuat{" "}
                    {new Date(order.created_at).toLocaleString("id-ID", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </Text>
                )}
              </View>

              {order.status === "payment_under_review" ? (
                <View
                  style={[
                    styles.noticeRow,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Clock size={16} color={colors.warning} />
                  <Text style={[styles.noticeText, { color: colors.foreground }]}>
                    Bukti transfer Anda sedang diverifikasi tim keuangan. Status diperbarui otomatis.
                  </Text>
                </View>
              ) : null}

              {order.status === "cancelled" && order.cancellation_reason ? (
                <View
                  style={[
                    styles.noticeRow,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.noticeText, { color: colors.mutedForeground }]}>
                    Alasan pembatalan: {String(order.cancellation_reason)}
                  </Text>
                </View>
              ) : null}

              {isPaidOrLater && receiptTicketData ? (
                <View style={{ marginTop: 12 }}>
                  <OrderReceiptCard
                    data={receiptTicketData}
                    onOpenReceipt={() => {
                      setReceiptCelebrate(false);
                      setReceiptModalOpen(true);
                    }}
                  />
                </View>
              ) : null}
            </View>

            {/* 2. Ringkasan Item & Rincian Biaya */}
            <View style={[styles.section, { borderBottomColor: colors.border }]}>
              <View style={styles.sectionHeaderRow}>
                <Text style={[styles.secTitle, { color: colors.foreground }]}>Ringkasan Pesanan</Text>
                {store ? (
                  <View style={styles.storeActionsRow}>
                    <Pressable
                      disabled={!store.slug}
                      onPress={() => store.slug && router.push(`/store/${store.slug}` as never)}
                      style={[styles.miniPill, { backgroundColor: colors.surface, borderColor: colors.border }]}
                    >
                      <Store size={12} color={colors.foreground} />
                      <Text
                        numberOfLines={1}
                        style={[styles.miniPillText, { color: colors.foreground, maxWidth: 110 }]}
                      >
                        {store.name}
                      </Text>
                    </Pressable>
                    <Pressable
                      disabled={startChatMut.isPending}
                      onPress={() => startChatMut.mutate()}
                      style={[styles.miniPill, { backgroundColor: colors.surface, borderColor: colors.border }]}
                    >
                      <MessageSquare size={12} color={colors.foreground} />
                      <Text style={[styles.miniPillText, { color: colors.foreground }]}>
                        {startChatMut.isPending ? "..." : "Chat"}
                      </Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>

              {(order.order_items ?? []).map((it: any) => (
                <View key={it.id} style={styles.itemCardRow}>
                  <View
                    style={[
                      styles.itemThumb,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    {it.thumbnailUrl ? (
                      <Image
                        source={{ uri: it.thumbnailUrl }}
                        style={styles.itemThumbImg}
                        contentFit="cover"
                      />
                    ) : isServiceOrder ? (
                      <Briefcase size={20} color={colors.mutedForeground} />
                    ) : (
                      <Package size={20} color={colors.mutedForeground} />
                    )}
                  </View>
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

              {/* Rincian Biaya */}
              <View style={[styles.breakdownBox, { borderTopColor: colors.border }]}>
                <View style={styles.breakdownRow}>
                  <Text style={[styles.breakdownLabel, { color: colors.mutedForeground }]}>Subtotal</Text>
                  <Text style={[styles.breakdownVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                    {formatIDR(subtotal)}
                  </Text>
                </View>
                {discountTotal > 0 ? (
                  <View style={styles.breakdownRow}>
                    <Text style={[styles.breakdownLabel, { color: colors.mutedForeground }]}>Diskon</Text>
                    <Text style={[styles.breakdownVal, TYPOGRAPHY.tabular, { color: colors.success }]}>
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
                    <Text style={[styles.breakdownLabel, { color: colors.success }]}>
                      Saldo MyPay terpakai
                    </Text>
                    <Text style={[styles.breakdownVal, TYPOGRAPHY.tabular, { color: colors.success }]}>
                      -{formatIDR(creditUsed)}
                    </Text>
                  </View>
                ) : null}
                <View style={[styles.breakdownTotalRow, { borderTopColor: colors.border }]}>
                  <Text style={[styles.breakdownTotalLabel, { color: colors.foreground }]}>
                    {canPay && creditUsed > 0 ? "Sisa tagihan" : "Total pembayaran"}
                  </Text>
                  <Text
                    style={[styles.breakdownTotalVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                  >
                    {formatIDR(canPay ? amountDue : totalAmount)}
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

            {/* 3. Mode Pembayaran Aktif (Saldo MyPay + QRIS DigitalPedia/SennPayy + Transfer Manual) */}
            {canPay && amountDue > 0 ? (
              <View style={[styles.section, { borderBottomColor: colors.border }]}>
                <Text style={[styles.secTitle, { color: colors.foreground }]}>
                  Selesaikan Pembayaran
                </Text>

                {/* Kartu Saldo MyPay (Penuh / Parsial Split / Top-Up) */}
                {creditUsed === 0 ? (
                  <View
                    style={[
                      styles.walletRow,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <View style={[styles.walletIconCircle, { backgroundColor: colors.card }]}>
                      <Wallet size={17} color={colors.foreground} />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[styles.walletTitle, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                        Saldo MyPay · {formatIDR(walletBalance)}
                      </Text>
                      <Text style={[styles.walletSub, { color: colors.mutedForeground }]}>
                        {creditCoversAll
                          ? "Cukup untuk melunasi pesanan instan tanpa QRIS."
                          : usableWalletCredit > 0
                            ? `Bisa potong ${formatIDR(usableWalletCredit)}, sisa ${formatIDR(amountDue - usableWalletCredit)} via QRIS.`
                            : walletBalance > 0
                              ? `Minimal sisa QRIS ${formatIDR(minQrisRemainder)}. Isi saldo atau bayar penuh via QRIS.`
                              : "Isi saldo untuk checkout 1 ketukan."}
                      </Text>
                    </View>
                    {usableWalletCredit > 0 ? (
                      <Pressable
                        disabled={payCreditMut.isPending}
                        onPress={() =>
                          payCreditMut.mutate(
                            !creditCoversAll && usableWalletCredit < walletBalance
                              ? usableWalletCredit
                              : undefined,
                          )
                        }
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
                        onPress={() => openTopupSheet()}
                        style={[
                          styles.walletCta,
                          { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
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
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <CheckCircle2 size={16} color={colors.success} />
                    <Text style={[styles.noticeText, { color: colors.foreground }]}>
                      Saldo MyPay terpakai {formatIDR(creditUsed)}. Lanjutkan sisa {formatIDR(amountDue)} di
                      bawah ini.
                    </Text>
                  </View>
                )}

                {/* Segmented Switcher Metode Bayar */}
                {showMethodSwitch ? (
                  <View style={[styles.segmentTrack, { backgroundColor: colors.surface }]}>
                    <Pressable
                      onPress={() => {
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
                                setSelectedProvider(prov.key);
                                startQrisMut.mutate({ provider: prov.key, refresh: false });
                              }}
                              style={[
                                styles.providerChip,
                                {
                                  backgroundColor: active ? colors.primary : colors.surface,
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
                          { backgroundColor: colors.surface, borderColor: colors.border },
                        ]}
                      >
                        <View style={styles.qrisTopRow}>
                          <Text style={[styles.qrisBrandLabel, { color: colors.foreground }]}>
                            QRIS {qrisInvoice.provider === "sennpayy" ? "SennPayy" : "DigitalPedia"}
                          </Text>
                          {qrisDeadlineLabel ? (
                            <Text
                              style={[
                                styles.qrisExpiry,
                                TYPOGRAPHY.tabular,
                                { color: colors.mutedForeground },
                              ]}
                            >
                              Berlaku {qrisDeadlineLabel}
                            </Text>
                          ) : null}
                        </View>

                        {qrisInvoice.isSandbox ? (
                          <Text style={[styles.sandboxBadge, { color: colors.warning }]}>
                            Mode Sandbox (Pengujian)
                          </Text>
                        ) : null}

                        {activeQrImage ? (
                          <View style={styles.qrWhiteBox}>
                            <Image
                              source={{ uri: activeQrImage }}
                              style={styles.qrImage}
                              contentFit="contain"
                            />
                          </View>
                        ) : null}

                        {/* Total persis scan + salin */}
                        <View
                          style={[
                            styles.qrisAmountBox,
                            { backgroundColor: colors.card, borderColor: colors.border },
                          ]}
                        >
                          <View style={{ flex: 1, gap: 2 }}>
                            <Text style={[styles.qrisAmountHint, { color: colors.mutedForeground }]}>
                              Total bayar persis
                              {qrisInvoice.uniqueCode > 0
                                ? ` (termasuk kode unik +${qrisInvoice.uniqueCode})`
                                : qrisInvoice.fee > 0
                                  ? ` (termasuk biaya ${formatIDR(qrisInvoice.fee)})`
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
                            onPress={async () => {
                              await Clipboard.setStringAsync(String(qrisInvoice.total));
                              showToast({ title: "Nominal disalin", kind: "success" });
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

                        <Pressable
                          disabled={checkCooldown > 0 || checkQrisMut.isPending}
                          onPress={() => checkQrisMut.mutate(qrisInvoice.paymentId)}
                          style={[
                            styles.primaryPillBtn,
                            {
                              backgroundColor: colors.primary,
                              opacity: checkCooldown > 0 || checkQrisMut.isPending ? 0.5 : 1,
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
                                  : "Cek Status Pembayaran"}
                              </Text>
                            </>
                          )}
                        </Pressable>

                        <View style={styles.qrisSecondaryRow}>
                          {activePayUrl ? (
                            <Pressable
                              onPress={() => void Linking.openURL(activePayUrl)}
                              style={[
                                styles.outlinePillBtn,
                                { backgroundColor: colors.card, borderColor: colors.border, flex: 1 },
                              ]}
                            >
                              <ExternalLink size={14} color={colors.foreground} />
                              <Text style={[styles.outlinePillBtnText, { color: colors.foreground }]}>
                                Buka Halaman Bayar
                              </Text>
                            </Pressable>
                          ) : null}
                          <Pressable
                            disabled={startQrisMut.isPending}
                            onPress={() =>
                              startQrisMut.mutate({ provider: selectedProvider, refresh: true })
                            }
                            style={[
                              styles.outlinePillBtn,
                              { backgroundColor: colors.card, borderColor: colors.border, flex: 1 },
                            ]}
                          >
                            <QrCode size={14} color={colors.foreground} />
                            <Text style={[styles.outlinePillBtnText, { color: colors.foreground }]}>
                              {startQrisMut.isPending ? "Membuat..." : "Buat QR Baru"}
                            </Text>
                          </Pressable>
                        </View>
                      </View>
                    ) : (
                      <Pressable
                        disabled={startQrisMut.isPending}
                        onPress={() =>
                          startQrisMut.mutate({ provider: selectedProvider, refresh: false })
                        }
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
                        { backgroundColor: colors.surface, borderColor: colors.border },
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
                            await Clipboard.setStringAsync(manualAccount.number);
                            showToast({ title: "Nomor rekening disalin", kind: "success" });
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
                          backgroundColor: colors.surface,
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
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                          color: colors.foreground,
                        },
                      ]}
                    />

                    <Pressable
                      onPress={() => void pickProofImage()}
                      style={[
                        styles.proofPickBox,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      {pickedProof ? (
                        <Image
                          source={{ uri: pickedProof.uri }}
                          style={styles.proofThumb}
                          contentFit="cover"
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
                      onPress={() => uploadManualProofMut.mutate()}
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
              </View>
            ) : null}

            {/* 4. CTA Workspace Pesanan Jasa (jika pesanan jasa sudah dibayar) */}
            {isServiceOrder && !canPay ? (
              <View style={[styles.section, { borderBottomColor: colors.border }]}>
                <Pressable
                  onPress={() => router.push(`/service-order/${order.id}` as never)}
                  style={[
                    styles.serviceBridgeCard,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Briefcase size={20} color={colors.foreground} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.itemName, { color: colors.foreground }]}>
                      Buka Ruang Pengerjaan Jasa
                    </Text>
                    <Text style={[styles.itemSub, { color: colors.mutedForeground }]}>
                      Lihat brief, hasil pekerjaan seller, revisi, dan konfirmasi rekber.
                    </Text>
                  </View>
                  <ArrowUpRight size={18} color={colors.foreground} />
                </Pressable>
              </View>
            ) : null}

            {/* 5. Progres Supplier Otomatis (LHIE) saat baru dibayar atau butuh review */}
            {isWaitingSupplier || isSupplierReview ? (
              <View style={[styles.section, { borderBottomColor: colors.border }]}>
                <View
                  style={[
                    styles.noticeRow,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  {isWaitingSupplier ? (
                    <ActivityIndicator size="small" color={colors.foreground} />
                  ) : (
                    <Clock size={16} color={colors.warning} />
                  )}
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[styles.itemName, { color: colors.foreground }]}>
                      {isSupplierReview
                        ? "Menunggu Pemeriksaan Tim"
                        : "Menyiapkan Produk Digital Anda"}
                    </Text>
                    <Text style={[styles.noticeText, { color: colors.mutedForeground }]}>
                      {isSupplierReview
                        ? "Pesanan memerlukan pemeriksaan tim sebelum hasil produk dapat dibuka."
                        : "Sistem supplier sedang menerbitkan akun/lisensi otomatis. Status diperbarui otomatis setiap beberapa detik."}
                    </Text>
                  </View>
                </View>
                <Pressable
                  disabled={orderQ.isRefetching}
                  onPress={() => void orderQ.refetch()}
                  style={[
                    styles.outlinePillBtn,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <RefreshCw size={14} color={colors.foreground} />
                  <Text style={[styles.outlinePillBtnText, { color: colors.foreground }]}>
                    {orderQ.isRefetching ? "Memuat ulang..." : "Muat Ulang Status"}
                  </Text>
                </Pressable>
              </View>
            ) : null}

            {/* 5b. Status Pengisian TerasPPOB & Serial Number / Token PLN (SN) */}
            {ppobJob && isPaidOrLater ? (
              <View style={[styles.section, { borderBottomColor: colors.border }]}>
                <Text style={[styles.secTitle, { color: colors.foreground }]}>
                  Status TerasPPOB
                </Text>

                {(() => {
                  const isOk = ppobJob.state === "succeeded";
                  const isRefunded = ppobJob.state === "failed_refunded";
                  const isReview = ppobJob.state === "review";
                  const isBusy = !isOk && !isRefunded && !isReview;
                  const sn = ppobJob.providerSn?.trim() ?? "";

                  const bannerBg = isOk
                    ? colors.successSoft
                    : isRefunded
                      ? colors.destructiveSoft
                      : isReview
                        ? colors.warningSoft
                        : colors.brandInkSoft;
                  const bannerFg = isOk
                    ? colors.successText
                    : isRefunded
                      ? colors.destructiveText
                      : isReview
                        ? colors.warningText
                        : colors.brandInk;
                  const bannerTitle = isOk
                    ? "Pengisian Berhasil"
                    : isRefunded
                      ? "Gagal · Dana Dikembalikan ke Saldo"
                      : isReview
                        ? "Sedang Diverifikasi Tim Admin"
                        : "Memproses Pengisian ke Provider";
                  const bannerDesc = isOk
                    ? "Produk PPOB telah terkirim ke nomor tujuan Anda. Simpan SN/Token di bawah sebagai bukti resmi."
                    : isRefunded
                      ? "Operator mengembalikan status gagal permanen. Dana otomatis dikembalikan ke Saldo Ebrystore Anda."
                      : isReview
                        ? "Transaksi membutuhkan pengecekan manual terhadap provider agar dana dan pengisian tetap aman."
                        : "Pembayaran diterima. Sistem sedang mengirim transaksi ke operator dan memperbarui SN otomatis.";

                  return (
                    <View style={{ gap: 12 }}>
                      <View
                        style={[
                          styles.ppobStatusBox,
                          { backgroundColor: bannerBg, borderColor: colors.border },
                        ]}
                      >
                        <View style={styles.ppobStatusHead}>
                          {isBusy ? (
                            <ActivityIndicator size="small" color={bannerFg} />
                          ) : isOk ? (
                            <CheckCircle2 size={16} color={bannerFg} strokeWidth={2.2} />
                          ) : isRefunded ? (
                            <RotateCcw size={16} color={bannerFg} strokeWidth={2.2} />
                          ) : (
                            <AlertTriangle size={16} color={bannerFg} strokeWidth={2.2} />
                          )}
                          <Text style={[styles.ppobStatusTitle, { color: bannerFg }]}>
                            {bannerTitle}
                          </Text>
                        </View>
                        <Text style={[styles.ppobStatusDesc, { color: colors.foreground }]}>
                          {bannerDesc}
                        </Text>
                      </View>

                      <View
                        style={[
                          styles.ppobMetaCard,
                          { backgroundColor: colors.surface, borderColor: colors.border },
                        ]}
                      >
                        <View style={styles.ppobMetaRow}>
                          <View style={styles.ppobMetaKeyRow}>
                            <Smartphone size={13} color={colors.mutedForeground} />
                            <Text style={[styles.ppobMetaKey, { color: colors.mutedForeground }]}>
                              Nomor Tujuan
                            </Text>
                          </View>
                          <Text style={[styles.ppobMetaMono, { color: colors.foreground }]}>
                            {ppobJob.customerNo}
                          </Text>
                        </View>

                        {ppobJob.customerLabel ? (
                          <View
                            style={[
                              styles.ppobMetaRow,
                              { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                            ]}
                          >
                            <Text style={[styles.ppobMetaKey, { color: colors.mutedForeground }]}>
                              Nama Pelanggan
                            </Text>
                            <Text
                              numberOfLines={1}
                              style={[styles.ppobMetaVal, { color: colors.foreground }]}
                            >
                              {ppobJob.customerLabel}
                            </Text>
                          </View>
                        ) : null}

                        <View
                          style={[
                            styles.ppobMetaRow,
                            { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                          ]}
                        >
                          <Text style={[styles.ppobMetaKey, { color: colors.mutedForeground }]}>
                            Produk
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={[styles.ppobMetaVal, { color: colors.foreground }]}
                          >
                            {ppobJob.displayName || ppobJob.buyerSkuCode}
                          </Text>
                        </View>

                        <View
                          style={[
                            styles.ppobMetaRow,
                            { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                          ]}
                        >
                          <Text style={[styles.ppobMetaKey, { color: colors.mutedForeground }]}>
                            Ref Provider
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={[styles.ppobMetaRef, { color: colors.mutedForeground }]}
                          >
                            {ppobJob.refId}
                          </Text>
                        </View>
                      </View>

                      {sn ? (
                        <View
                          style={[
                            styles.ppobSnCard,
                            { backgroundColor: colors.brandInkSoft, borderColor: colors.brandInkBorder },
                          ]}
                        >
                          <View style={styles.ppobSnTop}>
                            <Text style={[styles.ppobSnLabel, { color: colors.brandInk }]}>
                              SERIAL NUMBER / TOKEN (SN)
                            </Text>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel="Salin Serial Number atau Token"
                              onPress={async () => {
                                await Clipboard.setStringAsync(sn);
                                flashCheckPill("SN / Token disalin", {
                                  loadingLabel: "Menyalin...",
                                });
                              }}
                              style={({ pressed }) => [
                                styles.ppobSnCopyBtn,
                                {
                                  backgroundColor: colors.card,
                                  borderColor: colors.border,
                                  opacity: pressed ? 0.78 : 1,
                                },
                              ]}
                            >
                              <Copy size={13} color={colors.foreground} />
                              <Text style={[styles.ppobSnCopyText, { color: colors.foreground }]}>
                                Salin SN
                              </Text>
                            </Pressable>
                          </View>
                          <View
                            style={[
                              styles.ppobSnValueBox,
                              { backgroundColor: colors.card, borderColor: colors.border },
                            ]}
                          >
                            <Text
                              selectable
                              style={[styles.ppobSnValue, { color: colors.foreground }]}
                            >
                              {sn}
                            </Text>
                          </View>
                        </View>
                      ) : isBusy ? (
                        <Pressable
                          disabled={orderQ.isRefetching}
                          onPress={() => void orderQ.refetch()}
                          style={[
                            styles.outlinePillBtn,
                            { backgroundColor: colors.card, borderColor: colors.border },
                          ]}
                        >
                          <RefreshCw size={14} color={colors.foreground} />
                          <Text style={[styles.outlinePillBtnText, { color: colors.foreground }]}>
                            {orderQ.isRefetching ? "Memeriksa status..." : "Perbarui Status & SN"}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  );
                })()}
              </View>
            ) : null}

            {/* 6. Akses Produk Digital (Unduhan / Kode Lisensi) */}
            {entitlements.length > 0 ? (
              <View style={[styles.section, { borderBottomColor: colors.border }]}>
                <Text style={[styles.secTitle, { color: colors.foreground }]}>
                  Akses Produk Digital
                </Text>
                {entitlements.map((ent) => {
                  const isCode = ent.deliveryMode === "code";
                  const revealed = revealedCodes[ent.id];
                  const codeLockedBySupplier = isCode && (isWaitingSupplier || isSupplierReview);
                  return (
                    <View
                      key={ent.id}
                      style={[
                        styles.entCard,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <Text style={[styles.itemName, { color: colors.foreground }]}>
                        {ent.productName}
                      </Text>
                      <Text style={[styles.itemSub, { color: colors.mutedForeground }]}>
                        {isCode
                          ? "Pengiriman kode / kredensial instan"
                          : `Unduhan dipakai ${ent.downloadCount}${ent.downloadLimit ? ` / ${ent.downloadLimit}` : ""}`}
                      </Text>

                      {revealed ? (
                        <Pressable
                          onPress={async () => {
                            await Clipboard.setStringAsync(revealed);
                            showToast({ title: "Kode disalin ulang", kind: "success" });
                          }}
                          style={[
                            styles.codeBox,
                            { backgroundColor: colors.card, borderColor: colors.border },
                          ]}
                        >
                          <Text selectable style={[styles.codeText, { color: colors.foreground }]}>
                            {revealed}
                          </Text>
                          <Copy size={15} color={colors.mutedForeground} />
                        </Pressable>
                      ) : null}

                      {ent.revokedAt ? (
                        <Text style={{ fontFamily: FONTS.body, fontSize: 12.5, color: colors.destructive }}>
                          Akses dicabut karena pengembalian dana / moderasi.
                        </Text>
                      ) : hasActiveRefund ? (
                        <Text style={{ fontFamily: FONTS.body, fontSize: 12.5, color: colors.warning }}>
                          Akses produk ditangguhkan sementara selama pengajuan refund diproses.
                        </Text>
                      ) : codeLockedBySupplier ? (
                        <Text style={{ fontFamily: FONTS.body, fontSize: 12.5, color: colors.mutedForeground }}>
                          {isSupplierReview
                            ? "Kode belum dapat dibuka sambil menunggu pemeriksaan tim."
                            : "Kode/akun sedang diterbitkan otomatis. Tunggu beberapa detik..."}
                        </Text>
                      ) : isCode ? (
                        <Pressable
                          disabled={revealCodeMut.isPending}
                          onPress={() => revealCodeMut.mutate(ent.id)}
                          style={[styles.primaryPillBtn, { backgroundColor: colors.primary }]}
                        >
                          <KeyRound size={15} color={colors.primaryForeground} />
                          <Text style={[styles.primaryPillBtnText, { color: colors.primaryForeground }]}>
                            {revealed ? "Salin Ulang Kode" : "Tampilkan & Salin Kode"}
                          </Text>
                        </Pressable>
                      ) : (
                        <Pressable
                          disabled={downloadMut.isPending}
                          onPress={() => downloadMut.mutate(ent.id)}
                          style={[styles.primaryPillBtn, { backgroundColor: colors.primary }]}
                        >
                          <Download size={15} color={colors.primaryForeground} />
                          <Text style={[styles.primaryPillBtnText, { color: colors.primaryForeground }]}>
                            {downloadMut.isPending ? "Menyiapkan..." : "Unduh Berkas Produk"}
                          </Text>
                        </Pressable>
                      )}
                    </View>
                  );
                })}
              </View>
            ) : null}

            {/* 7. Konfirmasi Penerimaan & Rekber */}
            {receipt && !isServiceOrder && order.status !== "cancelled" && order.status !== "refunded" ? (
              <View style={[styles.section, { borderBottomColor: colors.border }]}>
                <View style={styles.sectionHeaderRow}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <ShieldCheck size={16} color={colors.foreground} />
                    <Text style={[styles.secTitle, { color: colors.foreground }]}>
                      {isReceiptAccepted ? "Penerimaan Dikonfirmasi" : "Perlindungan Rekber"}
                    </Text>
                  </View>
                </View>

                {isReceiptAccepted ? (
                  <View
                    style={[
                      styles.noticeRow,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <CheckCircle2 size={16} color={colors.success} />
                    <Text style={[styles.noticeText, { color: colors.foreground }]}>
                      Produk sudah dikonfirmasi diterima dan pesanan selesai
                      {receipt.accepted_at
                        ? ` pada ${new Date(receipt.accepted_at).toLocaleString("id-ID", {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}`
                        : ""}
                      .
                    </Text>
                  </View>
                ) : (
                  <>
                    <Text style={[styles.helperBody, { color: colors.mutedForeground }]}>
                      {canConfirmReceipt
                        ? "Pastikan file atau kode lisensi sudah berfungsi dengan baik sebelum melepaskan dana ke penjual."
                        : "Konfirmasi tersedia setelah seluruh produk siap diakses dan tidak ada pengajuan refund aktif."}
                    </Text>

                    <Pressable
                      disabled={!canConfirmReceipt || confirmMut.isPending}
                      onPress={() =>
                        appAlert(
                          "Konfirmasi produk diterima?",
                          "Dana rekber akan langsung dilepaskan ke penjual dan pesanan ditandai selesai.",
                          [
                            { text: "Nanti", style: "cancel" },
                            { text: "Ya, selesai", onPress: () => confirmMut.mutate() },
                          ],
                        )
                      }
                      style={[
                        styles.primaryPillBtn,
                        {
                          backgroundColor: colors.primary,
                          opacity: !canConfirmReceipt || confirmMut.isPending ? 0.45 : 1,
                        },
                      ]}
                    >
                      <CheckCircle2 size={15} color={colors.primaryForeground} />
                      <Text style={[styles.primaryPillBtnText, { color: colors.primaryForeground }]}>
                        {confirmMut.isPending ? "Memproses..." : "Konfirmasi Diterima & Lepas Dana"}
                      </Text>
                    </Pressable>

                    {canRequestDigitalRefund ? (
                      <>
                        <Pressable
                          onPress={() => setShowRefundForm((v) => !v)}
                          style={[
                            styles.outlinePillBtn,
                            { backgroundColor: colors.card, borderColor: colors.border },
                          ]}
                        >
                          <RotateCcw size={14} color={colors.foreground} />
                          <Text style={[styles.outlinePillBtnText, { color: colors.foreground }]}>
                            {showRefundForm ? "Tutup Form Refund" : "Ada Kendala? Ajukan Refund"}
                          </Text>
                        </Pressable>

                        {showRefundForm ? (
                          <View style={{ gap: 10 }}>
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
                              onPress={() => refundMut.mutate(refundReason.trim())}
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
                      </>
                    ) : null}
                  </>
                )}
              </View>
            ) : null}

            {/* 8. Riwayat Refund (jika ada) */}
            {refunds.length > 0 ? (
              <View style={[styles.section, { borderBottomColor: colors.border }]}>
                <Text style={[styles.secTitle, { color: colors.foreground }]}>Pengajuan Refund</Text>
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
            ) : null}

            {/* 9. Timeline Progres Pesanan (Vertical Rail ala Threads) */}
            {histories.length > 0 ? (
              <View style={[styles.section, { borderBottomColor: colors.border }]}>
                <Text style={[styles.secTitle, { color: colors.foreground }]}>Riwayat Pesanan</Text>
                <View style={styles.timelineWrap}>
                  {histories.map((h, idx) => {
                    const isLast = idx === histories.length - 1;
                    return (
                      <View key={`${h.created_at}-${idx}`} style={styles.timelineRow}>
                        <View style={styles.timelineRailCol}>
                          <View
                            style={[
                              styles.timelineDot,
                              {
                                backgroundColor: isLast ? colors.foreground : colors.mutedForeground,
                              },
                            ]}
                          />
                          {!isLast ? (
                            <View style={[styles.timelineLine, { backgroundColor: colors.border }]} />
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
                            <Text style={[styles.timelineNote, { color: colors.mutedForeground }]}>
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
              </View>
            ) : null}

            {/* 10. Accordion Pembatalan Aman (hanya saat awaiting_payment) */}
            {canPay ? (
              <View style={styles.section}>
                <Pressable
                  onPress={() => setShowCancelPanel((v) => !v)}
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
                  <View style={{ gap: 10, marginTop: 8 }}>
                    <View style={styles.presetWrap}>
                      {CANCEL_PRESETS.map((preset) => {
                        const selected = cancelReason === preset;
                        return (
                          <Pressable
                            key={preset}
                            onPress={() => setCancelReason(preset)}
                            style={[
                              styles.presetChip,
                              {
                                backgroundColor: selected ? colors.primary : colors.surface,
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
                          backgroundColor: colors.surface,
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
            ) : null}
          </>
        )}
      </ScrollView>

      <OrderReceiptModal
        visible={receiptModalOpen}
        data={receiptTicketData}
        celebrateAfterPayment={receiptCelebrate}
        onClose={() => setReceiptModalOpen(false)}
      />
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
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    width: SPACING.tapMin,
    height: SPACING.tapMin,
    alignItems: "center",
    justifyContent: "center",
  },
  headerCenter: { flex: 1, gap: 1 },
  headerTitle: { fontFamily: FONTS.displayBold, fontSize: 16.5, letterSpacing: -0.2 },
  orderNoCopyRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  orderNoSub: { fontFamily: FONTS.mono, fontSize: 11.5 },
  content: { paddingBottom: 44 },
  section: {
    paddingHorizontal: 16,
    paddingVertical: 18,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  heroKicker: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
    letterSpacing: 0.7,
  },
  heroAmount: {
    fontFamily: FONTS.displayBold,
    fontSize: 32,
    letterSpacing: -0.8,
  },
  heroMetaRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
  metaPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.full,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  metaPillText: { fontFamily: FONTS.bodySemi, fontSize: 12.5 },
  metaMuted: { fontFamily: FONTS.body, fontSize: 12.5 },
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
  secTitle: { fontFamily: FONTS.displayBold, fontSize: 15.5, letterSpacing: -0.2 },
  storeActionsRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  miniPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  miniPillText: { fontFamily: FONTS.bodySemi, fontSize: 12 },
  itemCardRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  itemThumb: {
    width: 52,
    height: 52,
    borderRadius: RADIUS.control,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  itemThumbImg: { width: "100%", height: "100%" },
  itemName: { fontFamily: FONTS.bodySemi, fontSize: 14, lineHeight: 19 },
  itemSub: { fontFamily: FONTS.body, fontSize: 12.5, lineHeight: 18 },
  itemPrice: { fontFamily: FONTS.bodySemi, fontSize: 14 },
  breakdownBox: {
    paddingTop: 12,
    marginTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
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
    borderRadius: RADIUS.control,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
  noteLabel: { fontFamily: FONTS.bodySemi, fontSize: 11.5 },
  noteBody: { fontFamily: FONTS.body, fontSize: 13, lineHeight: 19 },
  walletRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: RADIUS.panel,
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
    borderRadius: RADIUS.panel,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 14,
  },
  qrisTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  qrisBrandLabel: { fontFamily: FONTS.displayBold, fontSize: 14.5 },
  qrisExpiry: { fontFamily: FONTS.bodySemi, fontSize: 12 },
  sandboxBadge: { fontFamily: FONTS.bodySemi, fontSize: 12 },
  qrWhiteBox: {
    alignSelf: "center",
    backgroundColor: "#FFFFFF",
    padding: 12,
    borderRadius: RADIUS.panel,
  },
  qrImage: { width: 224, height: 224 },
  qrisAmountBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: RADIUS.control,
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
    minHeight: 44,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 14,
  },
  outlinePillBtnText: { fontFamily: FONTS.bodySemi, fontSize: 13 },
  manualAccountBox: {
    padding: 14,
    borderRadius: RADIUS.panel,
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
    borderRadius: RADIUS.control,
    paddingHorizontal: 14,
    fontFamily: FONTS.body,
    fontSize: 14,
  },
  proofPickBox: {
    minHeight: 58,
    borderRadius: RADIUS.control,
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
    padding: 14,
    borderRadius: RADIUS.panel,
    borderWidth: StyleSheet.hairlineWidth,
  },
  entCard: {
    padding: 14,
    borderRadius: RADIUS.panel,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  codeBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    padding: 12,
    borderRadius: RADIUS.control,
    borderWidth: StyleSheet.hairlineWidth,
  },
  codeText: { flex: 1, fontFamily: FONTS.mono, fontSize: 13.5 },
  helperBody: { fontFamily: FONTS.body, fontSize: 13, lineHeight: 19 },
  textarea: {
    minHeight: 92,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.control,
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
    minHeight: 40,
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
  ppobStatusBox: {
    padding: 12,
    borderRadius: RADIUS.card,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  ppobStatusHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  ppobStatusTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
  },
  ppobStatusDesc: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
    lineHeight: 18,
  },
  ppobMetaCard: {
    borderRadius: RADIUS.card,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
  },
  ppobMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingVertical: 10,
  },
  ppobMetaKeyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  ppobMetaKey: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
  },
  ppobMetaVal: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    textAlign: "right",
    flexShrink: 1,
  },
  ppobMetaMono: {
    fontFamily: FONTS.monoSemi,
    fontSize: 13.5,
    textAlign: "right",
  },
  ppobMetaRef: {
    fontFamily: FONTS.mono,
    fontSize: 11.5,
    textAlign: "right",
    flexShrink: 1,
  },
  ppobSnCard: {
    padding: 12,
    borderRadius: RADIUS.card,
    borderWidth: 1,
    gap: 10,
  },
  ppobSnTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  ppobSnLabel: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11,
    letterSpacing: 0.7,
  },
  ppobSnCopyBtn: {
    minHeight: 34,
    paddingHorizontal: 10,
    borderRadius: RADIUS.control,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  ppobSnCopyText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  ppobSnValueBox: {
    padding: 12,
    borderRadius: RADIUS.control,
    borderWidth: StyleSheet.hairlineWidth,
  },
  ppobSnValue: {
    fontFamily: FONTS.monoSemi,
    fontSize: 15,
    letterSpacing: 0.5,
  },
});
