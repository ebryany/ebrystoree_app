import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as Clipboard from "expo-clipboard";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  XCircle,
} from "lucide-react-native";
import {
  decodeStockAccount,
  extractStockCodeUrl,
  formatIDR,
  formatPlnTokenDisplay,
  toSafeUiErrorMessage,
  type BuyerPpobJobDTO,
  type EntitlementDTO,
} from "@ebrystore/shared";

import { apiRequest } from "../services/api";
import { hapticLight, hapticTick } from "../services/haptics";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS, TYPOGRAPHY } from "../theme/tokens";
import { TerasMark } from "./BrandMarks";
import { flashCheckPill } from "./FeedbackHost";

export interface OrderReceiptLineItem {
  id?: string;
  title: string;
  quantity: number;
  unitPrice?: number;
  total: number;
}

export interface OrderReceiptData {
  orderNumber: string;
  status: string;
  createdAt: string;
  paidAt?: string | null;
  subtotal: number;
  discountTotal: number;
  adminFee: number;
  creditUsed: number;
  amountDue: number;
  total: number;
  storeName?: string | null;
  buyerName?: string | null;
  paymentNumber?: string | null;
  paymentMethod?: string | null;
  paymentProvider?: string | null;
  paymentStatus?: string | null;
  ppob?: {
    customerNo: string;
    customerLabel?: string | null;
    providerSn?: string | null;
    refId?: string | null;
    state?: string | null;
    skuCode?: string | null;
  } | null;
  items: OrderReceiptLineItem[];
}

export function formatReceiptWibDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  try {
    return `${d.toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    })} WIB`;
  } catch {
    return d.toISOString();
  }
}

export function resolveReceiptPaymentMethod(data: OrderReceiptData): string {
  if (data.creditUsed > 0 && data.amountDue <= 0) return "Saldo Ebrystore";
  const m = (data.paymentMethod ?? "").toLowerCase();
  const p = (data.paymentProvider ?? "").toLowerCase();
  if (p === "digitalpedia") return "QRIS Otomatis (DigitalPedia)";
  if (p === "sennpayy") return "QRIS Otomatis (SennPayy)";
  if (p === "shopeepay") return "ShopeePay QRIS";
  if (m === "qris" || p === "sumopod") return "QRIS Otomatis";
  if (m === "manual_transfer" || m === "manual" || p === "manual") return "Transfer Manual";
  if (m === "credit" || p === "credit") return "Saldo Ebrystore";
  return "Pembayaran Resmi Ebrystore";
}

export function resolveReceiptTicketState(
  status: string,
  paymentStatus?: string | null,
): {
  label: string;
  subtitle: string;
  tone: "success" | "pending" | "danger";
} {
  const s = status.toLowerCase();
  const ps = (paymentStatus ?? "").toLowerCase();

  if (s === "completed") {
    return {
      label: "Selesai",
      subtitle: "Transaksi tuntas dan struk resmi tersimpan di akun Anda.",
      tone: "success",
    };
  }
  if (s === "paid") {
    return {
      label: "Berhasil",
      subtitle: "Pembayaran terkonfirmasi lunas. Akses produk tersedia di halaman ini.",
      tone: "success",
    };
  }
  if (
    s === "in_progress" ||
    s === "processing" ||
    s === "delivered" ||
    s === "waiting_customer_review" ||
    s === "queued"
  ) {
    return {
      label: "Diproses",
      subtitle: "Pembayaran diterima dan pesanan sedang ditangani sesuai alur layanan.",
      tone: "success",
    };
  }
  if (s === "payment_under_review" || ps === "waiting_verification" || ps === "under_review") {
    return {
      label: "Diperiksa",
      subtitle: "Tim keuangan sedang memverifikasi bukti transfer Anda.",
      tone: "pending",
    };
  }
  if (s === "refund_requested" || s === "refund_processing" || s === "refunded") {
    return {
      label: s === "refunded" ? "Direfund" : "Proses Refund",
      subtitle:
        s === "refunded"
          ? "Dana refund telah dikembalikan ke Saldo Ebrystore akun Anda."
          : "Permintaan refund Anda sedang ditinjau oleh tim Ebrystore.",
      tone: "danger",
    };
  }
  if (s === "cancelled" || s === "expired") {
    return {
      label: s === "expired" ? "Kedaluwarsa" : "Dibatalkan",
      subtitle:
        s === "expired"
          ? "Batas waktu pembayaran berakhir. Buat pesanan baru kapan saja bila masih perlu."
          : "Pesanan ini dibatalkan dan tidak lagi menunggu pembayaran.",
      tone: "danger",
    };
  }
  return {
    label: "Menunggu Pembayaran",
    subtitle: "Selesaikan pembayaran sebelum batas waktu berakhir agar pesanan diproses.",
    tone: "pending",
  };
}

export function buildShareReceiptText(data: OrderReceiptData): string {
  const state = resolveReceiptTicketState(data.status, data.paymentStatus);
  const method = resolveReceiptPaymentMethod(data);
  const snFormatted = data.ppob?.providerSn?.trim()
    ? formatPlnTokenDisplay(data.ppob.providerSn.trim())
    : "";
  const lines = [
    "STRUK TRANSAKSI RESMI EBRYSTORE",
    "------------------------------",
    `No. Pesanan : ${data.orderNumber}`,
    ...(data.paymentNumber ? [`No. Tagihan : ${data.paymentNumber}`] : []),
    `Waktu       : ${formatReceiptWibDateTime(data.paidAt ?? data.createdAt)}`,
    `Merchant    : ${data.storeName || "Ebrystore"}`,
    `Metode      : ${method}`,
    `Status      : ${state.label.toUpperCase()}`,
    ...(data.ppob?.customerNo ? [`Tujuan      : ${data.ppob.customerNo}`] : []),
    ...(data.ppob?.customerLabel ? [`Pelanggan   : ${data.ppob.customerLabel}`] : []),
    ...(snFormatted ? [`SN / Token  : ${snFormatted}`] : []),
    "------------------------------",
    ...data.items.map((it) => `${it.quantity}x ${it.title} = ${formatIDR(it.total)}`),
    ...(data.discountTotal > 0 ? [`Diskon       : -${formatIDR(data.discountTotal)}`] : []),
    ...(data.adminFee > 0 ? [`Biaya Layanan: ${formatIDR(data.adminFee)}`] : []),
    ...(data.creditUsed > 0 ? [`Saldo        : -${formatIDR(data.creditUsed)}`] : []),
    `TOTAL BAYAR  : ${formatIDR(data.total)}`,
    "------------------------------",
    "Terverifikasi oleh app.ebrystore.my.id",
  ];
  return lines.join("\n");
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function printReceiptPdfOnWeb(data: OrderReceiptData): boolean {
  if (Platform.OS !== "web") return false;
  const g = globalThis as any;
  const openWin = g?.window?.open;
  if (typeof openWin !== "function") return false;
  const win = openWin("", "_blank", "noopener,noreferrer,width=520,height=760");
  if (!win) return false;

  const state = resolveReceiptTicketState(data.status, data.paymentStatus);
  const methodText = resolveReceiptPaymentMethod(data);
  const brandName = data.storeName || "Ebrystore";

  const paymentRows: Array<[string, string]> = [
    ["Nomor Pesanan", data.orderNumber],
    ...(data.paymentNumber ? [["Nomor Tagihan", data.paymentNumber] as [string, string]] : []),
    ["Waktu Transaksi", formatReceiptWibDateTime(data.paidAt ?? data.createdAt)],
    ["Metode", methodText],
    ["Status", state.label],
  ];

  const ppobRows: Array<[string, string]> = data.ppob
    ? [
        ["Nomor Tujuan", data.ppob.customerNo],
        ...(data.ppob.customerLabel
          ? [["Nama Pelanggan", data.ppob.customerLabel] as [string, string]]
          : []),
        ...(data.ppob.skuCode ? [["Kode Produk", data.ppob.skuCode] as [string, string]] : []),
        ...(data.ppob.refId ? [["Ref Provider", data.ppob.refId] as [string, string]] : []),
        ...(data.ppob.providerSn?.trim()
          ? [
              [
                "Serial Number / Token (SN)",
                formatPlnTokenDisplay(data.ppob.providerSn.trim()),
              ] as [string, string],
            ]
          : []),
      ]
    : [];

  const productRows: Array<[string, string]> = [
    ...data.items.map(
      (it): [string, string] => [
        it.quantity > 1 ? `${it.title} x${it.quantity}` : it.title,
        formatIDR(it.total),
      ],
    ),
    ...(data.discountTotal > 0
      ? [["Diskon", `-${formatIDR(data.discountTotal)}`] as [string, string]]
      : []),
    ...(data.adminFee > 0 ? [["Biaya Layanan", formatIDR(data.adminFee)] as [string, string]] : []),
    ...(data.creditUsed > 0
      ? [["Potongan Saldo", `-${formatIDR(data.creditUsed)}`] as [string, string]]
      : []),
    ["Total Pembayaran", formatIDR(data.total)],
  ];

  const html = `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>Struk ${escapeHtml(data.orderNumber)} - ${escapeHtml(brandName)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif; background: #f5f5f5; color: #111111; margin: 0; padding: 28px; }
  .sheet { max-width: 420px; margin: 0 auto; background: #ffffff; border-radius: 18px; border: 1px solid #e5e5e5; padding: 28px 24px; }
  .hero { text-align: center; padding-bottom: 18px; border-bottom: 1px solid #ebebeb; }
  .mark { width: 44px; height: 44px; margin: 0 auto 12px; border-radius: 12px; border: 1px solid #e5e5e5; display: flex; align-items: center; justify-content: center; background: #111418; color: #ffffff; font-weight: 800; font-size: 20px; }
  .amount { font-size: 28px; font-weight: 700; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; margin: 0; }
  .merchant { font-size: 13px; font-weight: 600; margin: 6px 0 2px; color: #111111; }
  .sub { font-size: 12px; color: #737373; margin: 0; }
  h2 { font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase; color: #737373; margin: 18px 0 8px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  td { padding: 7px 0; vertical-align: top; border-bottom: 1px solid #f2f2f2; }
  tr:last-child td { border-bottom: 0; }
  td:first-child { color: #737373; padding-right: 12px; }
  td:last-child { text-align: right; font-weight: 600; font-variant-numeric: tabular-nums; color: #111111; }
  tr.total td { border-top: 1px solid #e5e5e5; border-bottom: 0; padding-top: 11px; font-size: 14px; color: #111111; font-weight: 700; }
  .foot { margin-top: 20px; padding-top: 14px; border-top: 1px dashed #e5e5e5; text-align: center; font-size: 11px; color: #737373; }
  @media print { body { background: #ffffff; padding: 0; } .sheet { border: none; } }
</style>
</head>
<body>
  <div class="sheet">
    <div class="hero">
      <div class="mark">T</div>
      <p class="amount">${escapeHtml(formatIDR(data.total))}</p>
      <p class="merchant">${escapeHtml(brandName)}</p>
      <p class="sub">${escapeHtml(formatReceiptWibDateTime(data.paidAt ?? data.createdAt))}</p>
    </div>
    <h2>Detail Pembayaran</h2>
    <table>${paymentRows.map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`).join("")}</table>
    ${
      ppobRows.length > 0
        ? `<h2>Detail Pengisian TerasPPOB</h2><table>${ppobRows.map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td style="font-family:monospace;word-break:break-all;">${escapeHtml(v)}</td></tr>`).join("")}</table>`
        : ""
    }
    <h2>Detail Produk</h2>
    <table>${productRows
      .map(([k, v], i) => {
        const cls = i === productRows.length - 1 ? ' class="total"' : "";
        return `<tr${cls}><td>${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`;
      })
      .join("")}</table>
    <p class="foot">Struk transaksi resmi app.ebrystore.my.id · Dicetak ${escapeHtml(formatReceiptWibDateTime(new Date().toISOString()))}</p>
  </div>
  <script>window.onload = function () { window.print(); };</script>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}

/**
 * Field salin bergaya Website `StockCodeAccess` (dengan tombol mata opsional untuk password).
 */
function SecretCopyField({
  label,
  value,
  secret = false,
}: {
  label: string;
  value: string;
  secret?: boolean;
}) {
  const { colors, isDark } = useTheme();
  const [shown, setShown] = useState(!secret);
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    hapticTick();
    await Clipboard.setStringAsync(value);
    setCopied(true);
    flashCheckPill(`${label} disalin`);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <View style={styles.secretFieldWrap}>
      <Text style={[styles.secretFieldLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <View
        style={[
          styles.secretFieldBox,
          {
            backgroundColor: isDark ? "#0D0E12" : "#FFFFFF",
            borderColor: colors.border,
          },
        ]}
      >
        <Text
          selectable
          style={[styles.secretFieldValue, { color: colors.foreground }]}
          numberOfLines={secret ? 1 : 3}
        >
          {shown ? value : "•".repeat(Math.min(12, Math.max(6, value.length)))}
        </Text>

        {secret ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={shown ? `Sembunyikan ${label}` : `Tampilkan ${label}`}
            hitSlop={6}
            onPress={() => {
              hapticTick();
              setShown((s) => !s);
            }}
            style={styles.secretIconBtn}
          >
            {shown ? (
              <EyeOff size={16} color={colors.mutedForeground} />
            ) : (
              <Eye size={16} color={colors.mutedForeground} />
            )}
          </Pressable>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Salin ${label}`}
          hitSlop={6}
          onPress={() => void handleCopy()}
          style={styles.secretIconBtn}
        >
          {copied ? (
            <Check size={16} color={colors.successText} strokeWidth={2.6} />
          ) : (
            <Copy size={15.5} color={colors.foreground} />
          )}
        </Pressable>
      </View>
    </View>
  );
}

/**
 * Kartu Akses Kode / Akun Digital (`StockCodeAccess` 1:1 Website) dengan `autoReveal`
 * dan pemisahan otomatis Email/Username + Password bermata + Catatan via `decodeStockAccount`.
 */
function EmbeddedStockCodeAccess({
  entitlementId,
  itemTitle,
  locked,
  cachedCode,
  onRevealed,
}: {
  entitlementId: string;
  itemTitle?: string | null;
  locked: boolean;
  cachedCode?: string;
  onRevealed?: (entitlementId: string, code: string) => void;
}) {
  const { colors, isDark } = useTheme();
  const [code, setCode] = useState<string | null>(cachedCode ?? null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const triggeredRef = useRef(false);

  const reveal = useCallback(async () => {
    setBusy(true);
    setFailure(null);
    try {
      const res = await apiRequest<{ code: string }>(
        `/v1/orders/entitlements/${entitlementId}/code`,
        { method: "POST" },
      );
      setCode(res.data.code);
      onRevealed?.(entitlementId, res.data.code);
    } catch (err) {
      setFailure(toSafeUiErrorMessage(err, "Data produk gagal dimuat."));
    } finally {
      setBusy(false);
    }
  }, [entitlementId, onRevealed]);

  useEffect(() => {
    if (cachedCode) {
      setCode(cachedCode);
      return;
    }
    if (locked || triggeredRef.current) return;
    triggeredRef.current = true;
    void reveal();
  }, [cachedCode, locked, reveal]);

  const visibleCode = locked ? null : code;
  const account = visibleCode ? decodeStockAccount(visibleCode) : null;
  const linkUrl = visibleCode && !account ? extractStockCodeUrl(visibleCode) : null;

  if (locked) {
    return (
      <View style={[styles.slotNoticeBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <ShieldAlert size={15} color={colors.warningText} />
        <Text style={[styles.slotNoticeText, { color: colors.mutedForeground }]}>
          Akses produk ditangguhkan sementara karena status refund / pembatalan.
        </Text>
      </View>
    );
  }

  if (busy && !visibleCode) {
    return (
      <View style={[styles.slotNoticeBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <ActivityIndicator size="small" color={colors.foreground} />
        <Text style={[styles.slotNoticeText, { color: colors.mutedForeground }]}>
          Memuat data produk Anda...
        </Text>
      </View>
    );
  }

  if (failure && !visibleCode) {
    return (
      <View
        style={[
          styles.slotNoticeBox,
          { backgroundColor: colors.destructiveSoft, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.slotNoticeText, { color: colors.destructiveText }]}>{failure}</Text>
        <Pressable
          onPress={() => {
            hapticTick();
            void reveal();
          }}
          style={[styles.miniRetryBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <RefreshCw size={12.5} color={colors.foreground} />
          <Text style={[styles.miniRetryText, { color: colors.foreground }]}>Muat</Text>
        </Pressable>
      </View>
    );
  }

  if (account) {
    return (
      <View
        style={[
          styles.accessCard,
          {
            backgroundColor: isDark ? "rgba(16, 185, 129, 0.08)" : "rgba(11, 97, 88, 0.045)",
            borderColor: isDark ? "rgba(16, 185, 129, 0.28)" : "rgba(11, 97, 88, 0.22)",
          },
        ]}
      >
        <View style={styles.accessHeadRow}>
          <KeyRound size={14} color={colors.successText} />
          <Text style={[styles.accessHeadTitle, { color: colors.foreground }]} numberOfLines={1}>
            {itemTitle ? `Data Akun · ${itemTitle}` : "Akun Anda"}
          </Text>
        </View>
        <SecretCopyField label="Email / username" value={account.login} />
        <SecretCopyField label="Password" value={account.password} secret />
        {account.note ? (
          <View style={[styles.accountNoteBox, { backgroundColor: colors.surface }]}>
            <Text style={[styles.accountNoteText, { color: colors.mutedForeground }]}>
              {account.note}
            </Text>
          </View>
        ) : null}
      </View>
    );
  }

  if (visibleCode) {
    return (
      <View
        style={[
          styles.accessCard,
          {
            backgroundColor: isDark ? "rgba(16, 185, 129, 0.08)" : "rgba(11, 97, 88, 0.045)",
            borderColor: isDark ? "rgba(16, 185, 129, 0.28)" : "rgba(11, 97, 88, 0.22)",
          },
        ]}
      >
        {itemTitle ? (
          <View style={styles.accessHeadRow}>
            <KeyRound size={14} color={colors.successText} />
            <Text style={[styles.accessHeadTitle, { color: colors.foreground }]} numberOfLines={1}>
              {itemTitle}
            </Text>
          </View>
        ) : null}
        <SecretCopyField label="Kode / link produk Anda" value={visibleCode} />
        {linkUrl ? (
          <Pressable
            onPress={() => {
              hapticLight();
              flashCheckPill("Membuka tautan produk...");
              void Linking.openURL(linkUrl);
            }}
            style={[
              styles.openLinkBtn,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <ExternalLink size={14} color={colors.foreground} />
            <Text style={[styles.openLinkText, { color: colors.foreground }]}>Buka link produk</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <Pressable
      onPress={() => {
        hapticTick();
        void reveal();
      }}
      style={[styles.slotPrimaryBtn, { backgroundColor: colors.primary }]}
    >
      <KeyRound size={15} color={colors.primaryForeground} />
      <Text style={[styles.slotPrimaryBtnText, { color: colors.primaryForeground }]}>
        Lihat Data Produk
      </Text>
    </Pressable>
  );
}

/**
 * Slot Data Produk Digital tertanam langsung di dalam `EbryOrderReceiptTicket` (1:1 Website `DigitalReceiptPanel embedded`).
 */
export function DigitalProductReceiptSlot({
  entitlements,
  receipt,
  supplierProgress,
  locked,
  isReceiptAccepted,
  canConfirmReceipt,
  confirmPending,
  downloadPending,
  refreshing,
  revealedCodes,
  onRevealedCode,
  onDownloadFile,
  onConfirmReceipt,
  onRefreshStatus,
}: {
  entitlements: EntitlementDTO[];
  receipt: any;
  supplierProgress: string | null;
  locked: boolean;
  isReceiptAccepted: boolean;
  canConfirmReceipt: boolean;
  confirmPending: boolean;
  downloadPending: boolean;
  refreshing: boolean;
  revealedCodes: Record<string, string>;
  onRevealedCode: (entId: string, code: string) => void;
  onDownloadFile: (entId: string) => void;
  onConfirmReceipt: () => void;
  onRefreshStatus: () => void;
}) {
  const { colors, isDark } = useTheme();
  const isWaitingSupplier =
    supplierProgress === "awaiting_approval" ||
    supplierProgress === "approved" ||
    supplierProgress === "processing";
  const isSupplierReview = supplierProgress === "review";

  const activeEntitlements = entitlements.filter((e) => !e.revokedAt);
  const codeEntitlements = activeEntitlements.filter(
    (e) => e.deliveryMode === "code" || supplierProgress === "ready",
  );
  const fileEntitlements = activeEntitlements.filter(
    (e) => e.deliveryMode !== "code" && supplierProgress !== "ready",
  );

  return (
    <View style={styles.slotWrap}>
      <View style={styles.slotHeaderRow}>
        <Text style={[styles.slotKicker, { color: colors.mutedForeground }]}>DATA PRODUK ANDA</Text>
        {isWaitingSupplier || (receipt && !canConfirmReceipt && !isReceiptAccepted) ? (
          <Pressable
            disabled={refreshing}
            onPress={() => {
              hapticTick();
              onRefreshStatus();
            }}
            style={styles.refreshInlineBtn}
          >
            <RefreshCw size={12} color={colors.foreground} />
            <Text style={[styles.refreshInlineText, { color: colors.foreground }]}>
              {refreshing ? "Memuat..." : "Muat ulang"}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {isSupplierReview ? (
        <View
          style={[
            styles.slotNoticeBox,
            { backgroundColor: colors.warningSoft, borderColor: colors.border },
          ]}
        >
          <ShieldAlert size={16} color={colors.warningText} />
          <Text style={[styles.slotNoticeText, { color: colors.foreground }]}>
            Pesanan memerlukan pemeriksaan tim sebelum hasil produk dapat dibuka.
          </Text>
        </View>
      ) : isWaitingSupplier ? (
        <View
          style={[
            styles.slotNoticeBox,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <ActivityIndicator size="small" color={colors.foreground} />
          <Text style={[styles.slotNoticeText, { color: colors.mutedForeground }]}>
            Pembayaran lunas. Sistem sedang menerbitkan akun/lisensi otomatis. Status diperbarui
            otomatis setiap beberapa detik.
          </Text>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {codeEntitlements.map((ent) => (
            <EmbeddedStockCodeAccess
              key={ent.id}
              entitlementId={ent.id}
              itemTitle={codeEntitlements.length > 1 ? ent.productName : null}
              locked={locked}
              cachedCode={revealedCodes[ent.id]}
              onRevealed={onRevealedCode}
            />
          ))}

          {fileEntitlements.map((ent) => (
            <View
              key={ent.id}
              style={[
                styles.fileAccessRow,
                {
                  backgroundColor: isDark ? "rgba(16, 185, 129, 0.08)" : "rgba(11, 97, 88, 0.045)",
                  borderColor: isDark ? "rgba(16, 185, 129, 0.28)" : "rgba(11, 97, 88, 0.22)",
                },
              ]}
            >
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text numberOfLines={2} style={[styles.fileAccessTitle, { color: colors.foreground }]}>
                  {ent.productName}
                </Text>
                <Text style={[styles.fileAccessSub, { color: colors.mutedForeground }]}>
                  Berkas siap diunduh · {ent.downloadCount}
                  {ent.downloadLimit ? `/${ent.downloadLimit}x` : "x"} dipakai
                </Text>
              </View>
              <Pressable
                disabled={locked || downloadPending}
                onPress={() => {
                  hapticLight();
                  onDownloadFile(ent.id);
                }}
                style={({ pressed }) => [
                  styles.fileDlBtn,
                  {
                    backgroundColor: colors.primary,
                    opacity: locked || downloadPending ? 0.45 : pressed ? 0.85 : 1,
                  },
                ]}
              >
                {downloadPending ? (
                  <ActivityIndicator size="small" color={colors.primaryForeground} />
                ) : (
                  <>
                    <Download size={14} color={colors.primaryForeground} />
                    <Text style={[styles.fileDlText, { color: colors.primaryForeground }]}>Unduh</Text>
                  </>
                )}
              </Pressable>
            </View>
          ))}
        </View>
      )}

      {/* Konfirmasi Penerimaan Rekber tertanam langsung di dalam struk */}
      {receipt ? (
        isReceiptAccepted ? (
          <View style={[styles.acceptedPill, { backgroundColor: colors.surface }]}>
            <CheckCircle2 size={14.5} color={colors.successText} />
            <Text style={[styles.acceptedText, { color: colors.foreground }]}>
              Produk dikonfirmasi diterima
              {receipt.accepted_at
                ? ` · ${new Date(receipt.accepted_at).toLocaleDateString("id-ID", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}`
                : ""}
            </Text>
          </View>
        ) : (
          <View style={{ gap: 6, marginTop: 2 }}>
            {!canConfirmReceipt ? (
              <Text style={[styles.confirmHint, { color: colors.mutedForeground }]}>
                Konfirmasi tersedia setelah seluruh produk siap dan tidak ada refund aktif.
              </Text>
            ) : null}
            <Pressable
              disabled={!canConfirmReceipt || confirmPending}
              onPress={() => {
                hapticLight();
                onConfirmReceipt();
              }}
              style={({ pressed }) => [
                styles.slotPrimaryBtn,
                {
                  backgroundColor: colors.primary,
                  opacity: !canConfirmReceipt || confirmPending ? 0.45 : pressed ? 0.88 : 1,
                },
              ]}
            >
              {confirmPending ? (
                <ActivityIndicator size="small" color={colors.primaryForeground} />
              ) : (
                <>
                  <ShieldCheck size={15} color={colors.primaryForeground} />
                  <Text style={[styles.slotPrimaryBtnText, { color: colors.primaryForeground }]}>
                    Konfirmasi Produk Diterima
                  </Text>
                </>
              )}
            </Pressable>
          </View>
        )
      ) : null}
    </View>
  );
}

/**
 * Slot Pengisian TerasPPOB & Spotlight Token PLN 20-digit / Serial Number (SN)
 * 1:1 Website `PpobReceiptSlot` + `PpobOrderView` tertanam langsung di dalam Struk!
 */
export function PpobReceiptSlotMobile({
  job,
  refreshing,
  onRefreshStatus,
}: {
  job: BuyerPpobJobDTO;
  refreshing: boolean;
  onRefreshStatus: () => void;
}) {
  const { colors, isDark } = useTheme();
  const [copiedSn, setCopiedSn] = useState(false);

  const isSuccess = job.state === "succeeded";
  const isRefunded = job.state === "failed_refunded";
  const isReview = job.state === "review";
  const isBusy = !isSuccess && !isRefunded && !isReview;
  const rawSn = job.providerSn?.trim() ?? "";
  const formattedSn = rawSn ? formatPlnTokenDisplay(rawSn) : "";
  const isPln =
    /pln|listrik|token/i.test(`${job.category ?? ""} ${job.brand ?? ""} ${job.displayName ?? ""}`) ||
    /^\d{20}$/.test(rawSn.replace(/[\s-]+/g, ""));

  async function handleCopySn() {
    if (!rawSn) return;
    hapticTick();
    await Clipboard.setStringAsync(rawSn);
    setCopiedSn(true);
    flashCheckPill(isPln ? "Token PLN disalin" : "SN resmi disalin");
    setTimeout(() => setCopiedSn(false), 1800);
  }

  const bannerBg = isSuccess
    ? isDark
      ? "rgba(16, 185, 129, 0.12)"
      : "rgba(11, 97, 88, 0.07)"
    : isRefunded
      ? colors.destructiveSoft
      : isReview
        ? colors.warningSoft
        : colors.surface;
  const bannerFg = isSuccess
    ? colors.successText
    : isRefunded
      ? colors.destructiveText
      : isReview
        ? colors.warningText
        : colors.foreground;

  const bannerTitle = isSuccess
    ? "Pengisian Berhasil"
    : isRefunded
      ? "Gagal · Dana Dikembalikan ke Saldo"
      : isReview
        ? "Sedang Diverifikasi Tim Admin"
        : "Memproses Pengisian ke Provider";

  const bannerDesc = isSuccess
    ? "Produk PPOB telah terkirim ke nomor tujuan Anda. Simpan SN/Token di bawah sebagai bukti resmi."
    : isRefunded
      ? "Provider mengembalikan status gagal permanen. Dana otomatis masuk kembali ke Saldo Ebrystore."
      : isReview
        ? "Transaksi membutuhkan pengecekan manual agar dana dan pengisian Anda tetap aman."
        : "Pembayaran diterima. Sistem sedang meneruskan ke operator dan menampilkan SN otomatis.";

  return (
    <View style={styles.slotWrap}>
      <View style={styles.slotHeaderRow}>
        <Text style={[styles.slotKicker, { color: colors.mutedForeground }]}>STATUS TERASPPOB</Text>
        {isBusy ? (
          <Pressable
            disabled={refreshing}
            onPress={() => {
              hapticTick();
              onRefreshStatus();
            }}
            style={styles.refreshInlineBtn}
          >
            <RefreshCw size={12} color={colors.foreground} />
            <Text style={[styles.refreshInlineText, { color: colors.foreground }]}>
              {refreshing ? "Mengecek..." : "Segarkan SN"}
            </Text>
          </Pressable>
        ) : null}
      </View>

      <View style={[styles.ppobBanner, { backgroundColor: bannerBg, borderColor: colors.border }]}>
        <View style={styles.ppobBannerHead}>
          {isBusy ? (
            <ActivityIndicator size="small" color={bannerFg} />
          ) : isSuccess ? (
            <CheckCircle2 size={15.5} color={bannerFg} strokeWidth={2.3} />
          ) : isRefunded ? (
            <RotateCcw size={15.5} color={bannerFg} strokeWidth={2.3} />
          ) : (
            <AlertTriangle size={15.5} color={bannerFg} strokeWidth={2.3} />
          )}
          <Text style={[styles.ppobBannerTitle, { color: bannerFg }]}>{bannerTitle}</Text>
        </View>
        <Text style={[styles.ppobBannerDesc, { color: colors.mutedForeground }]}>{bannerDesc}</Text>
      </View>

      {/* Detail Target PPOB */}
      <View style={[styles.ppobMetaCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.ppobMetaRow}>
          <View style={styles.ppobMetaKeyRow}>
            <Smartphone size={13} color={colors.mutedForeground} />
            <Text style={[styles.ppobMetaKey, { color: colors.mutedForeground }]}>Nomor Tujuan</Text>
          </View>
          <Text style={[styles.ppobMetaMono, { color: colors.foreground }]}>{job.customerNo}</Text>
        </View>

        {job.customerLabel ? (
          <View style={[styles.ppobMetaRow, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}>
            <Text style={[styles.ppobMetaKey, { color: colors.mutedForeground }]}>Nama Pelanggan</Text>
            <Text numberOfLines={1} style={[styles.ppobMetaVal, { color: colors.foreground }]}>
              {job.customerLabel}
            </Text>
          </View>
        ) : null}

        <View style={[styles.ppobMetaRow, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}>
          <Text style={[styles.ppobMetaKey, { color: colors.mutedForeground }]}>Produk</Text>
          <Text numberOfLines={1} style={[styles.ppobMetaVal, { color: colors.foreground }]}>
            {job.displayName || job.buyerSkuCode}
          </Text>
        </View>

        <View style={[styles.ppobMetaRow, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}>
          <Text style={[styles.ppobMetaKey, { color: colors.mutedForeground }]}>Ref Provider</Text>
          <Text numberOfLines={1} style={[styles.ppobMetaRef, { color: colors.mutedForeground }]}>
            {job.refId}
          </Text>
        </View>
      </View>

      {/* Spotlight SN / Token PLN 20-digit */}
      {formattedSn ? (
        <View
          style={[
            styles.snSpotlight,
            {
              backgroundColor: isDark ? "#11141B" : "#111418",
              borderColor: isDark ? "rgba(255,255,255,0.14)" : "#111418",
            },
          ]}
        >
          <View style={styles.snSpotHead}>
            <Text style={styles.snSpotKicker}>
              {isPln ? "TOKEN LISTRIK PLN (20 DIGIT)" : "SERIAL NUMBER (SN) RESMI"}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={isPln ? "Salin Token PLN" : "Salin Serial Number"}
              onPress={() => void handleCopySn()}
              style={({ pressed }) => [styles.snSpotCopyBtn, pressed && { opacity: 0.78 }]}
            >
              {copiedSn ? (
                <Check size={13} color="#111418" strokeWidth={2.8} />
              ) : (
                <Copy size={12.5} color="#111418" />
              )}
              <Text style={styles.snSpotCopyText}>
                {copiedSn ? "Disalin" : isPln ? "Salin Token" : "Salin SN"}
              </Text>
            </Pressable>
          </View>
          <Text selectable style={styles.snSpotCode}>
            {formattedSn}
          </Text>
        </View>
      ) : isBusy ? (
        <Text style={[styles.confirmHint, { color: colors.mutedForeground }]}>
          Status halaman ini diperbarui otomatis setiap 4 detik begitu SN diterbitkan operator.
        </Text>
      ) : null}
    </View>
  );
}

/**
 * Struk Transaksi Resmi 1:1 Website Ebrystore (`src/components/ebry/order-receipt-ticket.tsx`):
 * Kanvas Apple Wallet netral (#F5F5F5 / #0A0A0A) dengan:
 * - Header squircle brand + nominal hero tabular + merchant + WIB
 * - Grup 1: Status + Nomor Pesanan (Salin 1-tap)
 * - Grup 2 (opsional): `productAccessSlot` (Produk Digital / Akun ter-decode / TerasPPOB SN)
 * - Grup 3: Rincian Transaksi (iOS Inset Grouped Ledger)
 * - Tombol Aksi: CTA Utama + Unduh Struk PDF / Bagikan
 */
export function EbryOrderReceiptTicket({
  data,
  productAccessSlot,
  primaryAction,
  compact = false,
}: {
  data: OrderReceiptData;
  productAccessSlot?: React.ReactNode;
  primaryAction?: { label: string; onPress: () => void };
  compact?: boolean;
}) {
  const { colors, isDark } = useTheme();
  const [orderCopied, setOrderCopied] = useState(false);

  const state = resolveReceiptTicketState(data.status, data.paymentStatus);
  const methodText = resolveReceiptPaymentMethod(data);
  const StatusGlyph =
    state.tone === "danger"
      ? /refund/i.test(data.status)
        ? RotateCcw
        : XCircle
      : state.tone === "pending"
        ? Clock
        : CheckCircle2;

  const statusColor =
    state.tone === "danger"
      ? colors.destructiveText
      : state.tone === "pending"
        ? colors.warningText
        : colors.successText;

  const canvasBg = isDark ? "#0A0A0A" : "#F5F5F5";
  const groupBg = isDark ? "#161616" : "#FFFFFF";
  const groupBorder = isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
  const dividerColor = isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
  const copyBtnBg = isDark ? "rgba(255,255,255,0.08)" : "#F2F4F7";

  async function handleCopyOrderNumber() {
    hapticTick();
    await Clipboard.setStringAsync(data.orderNumber);
    setOrderCopied(true);
    flashCheckPill("Nomor pesanan disalin");
    setTimeout(() => setOrderCopied(false), 1800);
  }

  async function handleDownloadPdfOrCopy() {
    hapticLight();
    if (Platform.OS === "web") {
      const opened = printReceiptPdfOnWeb(data);
      if (opened) {
        flashCheckPill("Pratinjau cetak struk PDF dibuka");
        return;
      }
    }
    const text = buildShareReceiptText(data);
    try {
      await Share.share({ message: text });
      flashCheckPill("Struk resmi siap disimpan");
    } catch {
      await Clipboard.setStringAsync(text);
      flashCheckPill("Ringkasan struk disalin");
    }
  }

  async function handleShareReceipt() {
    hapticTick();
    const text = buildShareReceiptText(data);
    if (Platform.OS === "web") {
      await Clipboard.setStringAsync(text);
      flashCheckPill("Ringkasan struk disalin");
      return;
    }
    try {
      await Share.share({ message: text });
      flashCheckPill("Struk siap dibagikan");
    } catch {
      await Clipboard.setStringAsync(text);
      flashCheckPill("Ringkasan struk disalin");
    }
  }

  return (
    <View
      style={[
        styles.ticketCanvas,
        {
          backgroundColor: canvasBg,
          borderColor: groupBorder,
          padding: compact ? 14 : 18,
        },
      ]}
    >
      {/* Header Apple Wallet 1:1 Website */}
      <View style={[styles.hero, compact && { paddingBottom: 14 }]}>
        <View style={[styles.squircle, compact && styles.squircleCompact]}>
          <TerasMark size={compact ? 20 : 24} color="#111418" />
        </View>
        <Text
          style={[
            styles.heroAmount,
            TYPOGRAPHY.tabular,
            { color: colors.foreground },
            compact && { fontSize: 27 },
          ]}
        >
          {formatIDR(data.total)}
        </Text>
        <Text style={[styles.heroMerchant, { color: colors.foreground }]}>
          {data.storeName || "Ebrystore"}
        </Text>
        <Text style={[styles.heroDate, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
          {formatReceiptWibDateTime(data.paidAt ?? data.createdAt)}
        </Text>
      </View>

      {/* Grup 1: Status Transaksi + Nomor Pesanan */}
      <View style={[styles.groupCard, { backgroundColor: groupBg, borderColor: groupBorder }]}>
        <View style={styles.statusPad}>
          <View style={styles.kvRow}>
            <Text style={[styles.kvKey, { color: colors.mutedForeground }]}>Status</Text>
            <View style={styles.statusRight}>
              <StatusGlyph size={15} color={statusColor} strokeWidth={2.2} />
              <Text style={[styles.statusVal, { color: statusColor }]}>{state.label}</Text>
            </View>
          </View>
          <Text style={[styles.statusSub, { color: colors.mutedForeground }]}>{state.subtitle}</Text>
        </View>

        <View style={[styles.hairline, { backgroundColor: dividerColor }]} />

        <View style={styles.copyOrderRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.copyOrderLabel, { color: colors.mutedForeground }]}>
              Nomor Pesanan
            </Text>
            <Text
              numberOfLines={1}
              style={[styles.copyOrderVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}
            >
              {data.orderNumber}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Salin nomor pesanan"
            onPress={() => void handleCopyOrderNumber()}
            style={({ pressed }) => [
              styles.copyOrderBtn,
              { backgroundColor: copyBtnBg, opacity: pressed ? 0.78 : 1 },
            ]}
          >
            {orderCopied ? (
              <Check size={13} color={colors.successText} strokeWidth={2.6} />
            ) : (
              <Copy size={13} color={colors.mutedForeground} />
            )}
            <Text style={[styles.copyOrderBtnText, { color: colors.foreground }]}>
              {orderCopied ? "Disalin" : "Salin"}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Grup 2 (Opsional): Data Akses Produk / TerasPPOB SN Langsung di Dalam Struk */}
      {productAccessSlot ? (
        <View
          style={[
            styles.groupCard,
            styles.slotCardPad,
            { backgroundColor: groupBg, borderColor: groupBorder },
          ]}
        >
          {productAccessSlot}
        </View>
      ) : null}

      {/* Grup 3: Rincian Transaksi (iOS Inset Grouped Ledger 1:1 Website) */}
      <View style={styles.ledgerSection}>
        <Text style={[styles.ledgerHeading, { color: colors.mutedForeground }]}>
          RINCIAN TRANSAKSI
        </Text>
        <View style={[styles.groupCard, { backgroundColor: groupBg, borderColor: groupBorder }]}>
          {data.paymentNumber ? (
            <>
              <View style={styles.ledgerRow}>
                <Text style={[styles.kvKey, { color: colors.mutedForeground }]}>Nomor Tagihan</Text>
                <Text
                  numberOfLines={1}
                  style={[styles.ledgerMono, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                >
                  {data.paymentNumber}
                </Text>
              </View>
              <View style={[styles.hairline, { backgroundColor: dividerColor }]} />
            </>
          ) : null}

          <View style={styles.ledgerRow}>
            <Text style={[styles.kvKey, { color: colors.mutedForeground }]}>Metode</Text>
            <Text numberOfLines={1} style={[styles.kvVal, { color: colors.foreground }]}>
              {methodText}
            </Text>
          </View>

          {data.items.map((it, idx) => (
            <React.Fragment key={it.id ?? `${it.title}-${idx}`}>
              <View style={[styles.hairline, { backgroundColor: dividerColor }]} />
              <View style={styles.ledgerRow}>
                <Text
                  style={[styles.kvValLeft, { color: colors.foreground }]}
                  numberOfLines={2}
                >
                  {it.title}
                  {it.quantity > 1 ? ` x${it.quantity}` : ""}
                </Text>
                <Text style={[styles.kvVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                  {formatIDR(it.total)}
                </Text>
              </View>
            </React.Fragment>
          ))}

          {data.discountTotal > 0 ? (
            <>
              <View style={[styles.hairline, { backgroundColor: dividerColor }]} />
              <View style={styles.ledgerRow}>
                <Text style={[styles.kvKey, { color: colors.mutedForeground }]}>Diskon</Text>
                <Text style={[styles.kvVal, TYPOGRAPHY.tabular, { color: colors.successText }]}>
                  -{formatIDR(data.discountTotal)}
                </Text>
              </View>
            </>
          ) : null}

          {data.adminFee > 0 ? (
            <>
              <View style={[styles.hairline, { backgroundColor: dividerColor }]} />
              <View style={styles.ledgerRow}>
                <Text style={[styles.kvKey, { color: colors.mutedForeground }]}>Biaya Layanan</Text>
                <Text style={[styles.kvVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                  {formatIDR(data.adminFee)}
                </Text>
              </View>
            </>
          ) : null}

          {data.creditUsed > 0 ? (
            <>
              <View style={[styles.hairline, { backgroundColor: dividerColor }]} />
              <View style={styles.ledgerRow}>
                <Text style={[styles.kvKey, { color: colors.mutedForeground }]}>Potongan Saldo</Text>
                <Text style={[styles.kvVal, TYPOGRAPHY.tabular, { color: colors.successText }]}>
                  -{formatIDR(data.creditUsed)}
                </Text>
              </View>
            </>
          ) : null}

          <View style={[styles.hairline, { backgroundColor: dividerColor }]} />
          <View style={styles.ledgerTotalRow}>
            <Text style={[styles.totalKey, { color: colors.foreground }]}>Total</Text>
            <Text style={[styles.totalVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
              {formatIDR(data.total)}
            </Text>
          </View>
        </View>
      </View>

      {/* Tombol Aksi iOS Crisp 1:1 Website */}
      <View style={styles.actionsWrap}>
        {primaryAction ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              hapticLight();
              primaryAction.onPress();
            }}
            style={({ pressed }) => [
              styles.ticketPrimaryBtn,
              { backgroundColor: colors.primary, opacity: pressed ? 0.88 : 1 },
            ]}
          >
            <Text style={[styles.ticketPrimaryText, { color: colors.primaryForeground }]}>
              {primaryAction.label}
            </Text>
          </Pressable>
        ) : null}

        <View style={styles.ticketSecondaryRow}>
          <Pressable
            accessibilityRole="button"
            onPress={() => void handleDownloadPdfOrCopy()}
            style={({ pressed }) => [
              styles.ticketOutlineBtn,
              { backgroundColor: groupBg, borderColor: groupBorder, opacity: pressed ? 0.8 : 1 },
            ]}
          >
            <Download size={14.5} color={colors.mutedForeground} />
            <Text style={[styles.ticketOutlineText, { color: colors.foreground }]}>
              {Platform.OS === "web" ? "Unduh Struk PDF" : "Simpan Struk"}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Bagikan struk"
            onPress={() => void handleShareReceipt()}
            style={({ pressed }) => [
              styles.ticketShareBtn,
              { backgroundColor: groupBg, borderColor: groupBorder, opacity: pressed ? 0.8 : 1 },
            ]}
          >
            <Share2 size={15} color={colors.foreground} />
          </Pressable>
        </View>
      </View>

      <View style={styles.verifyFoot}>
        <ShieldCheck size={12.5} color={colors.mutedForeground} />
        <Text style={[styles.verifyFootText, { color: colors.mutedForeground }]}>
          Struk transaksi resmi app.ebrystore.my.id
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  ticketCanvas: {
    borderRadius: 22,
    borderWidth: 1,
    gap: 12,
  },
  hero: {
    alignItems: "center",
    paddingTop: 4,
    paddingBottom: 8,
  },
  squircle: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.08)",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
  },
  squircleCompact: {
    width: 42,
    height: 42,
    borderRadius: 12,
  },
  heroAmount: {
    marginTop: 12,
    fontFamily: FONTS.displayBold,
    fontSize: 32,
    lineHeight: 36,
    letterSpacing: -1,
  },
  heroMerchant: {
    marginTop: 5,
    fontFamily: FONTS.bodySemi,
    fontSize: 14,
  },
  heroDate: {
    marginTop: 2,
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  groupCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
  },
  slotCardPad: {
    padding: 14,
  },
  statusPad: {
    paddingHorizontal: 15,
    paddingVertical: 13,
  },
  kvRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  kvKey: {
    fontFamily: FONTS.body,
    fontSize: 13,
  },
  kvVal: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    flexShrink: 1,
    textAlign: "right",
  },
  kvValLeft: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
    lineHeight: 18,
  },
  statusRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  statusVal: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13,
  },
  statusSub: {
    marginTop: 6,
    fontFamily: FONTS.body,
    fontSize: 12.5,
    lineHeight: 18,
  },
  hairline: {
    height: StyleSheet.hairlineWidth,
  },
  copyOrderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 15,
    paddingVertical: 12,
  },
  copyOrderLabel: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11.5,
  },
  copyOrderVal: {
    marginTop: 2,
    fontFamily: FONTS.monoSemi,
    fontSize: 13,
  },
  copyOrderBtn: {
    minHeight: 34,
    minWidth: 72,
    borderRadius: 10,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  copyOrderBtnText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  ledgerSection: {
    gap: 6,
  },
  ledgerHeading: {
    paddingHorizontal: 6,
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
    letterSpacing: 0.7,
  },
  ledgerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 15,
    paddingVertical: 12,
  },
  ledgerMono: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    flexShrink: 1,
    textAlign: "right",
  },
  ledgerTotalRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 15,
    paddingVertical: 13,
  },
  totalKey: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14.5,
  },
  totalVal: {
    fontFamily: FONTS.displayBold,
    fontSize: 16.5,
  },
  actionsWrap: {
    gap: 8,
    marginTop: 2,
  },
  ticketPrimaryBtn: {
    minHeight: 46,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  ticketPrimaryText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
  },
  ticketSecondaryRow: {
    flexDirection: "row",
    gap: 8,
  },
  ticketOutlineBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 13,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 14,
  },
  ticketOutlineText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  ticketShareBtn: {
    width: 46,
    height: 46,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  verifyFoot: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingTop: 2,
  },
  verifyFootText: {
    fontFamily: FONTS.body,
    fontSize: 11,
  },
  slotWrap: {
    gap: 10,
  },
  slotHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  slotKicker: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11,
    letterSpacing: 0.7,
  },
  refreshInlineBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 2,
  },
  refreshInlineText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
  },
  slotNoticeBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 13,
    borderWidth: 1,
    padding: 12,
  },
  slotNoticeText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 12.5,
    lineHeight: 18,
  },
  miniRetryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    height: 32,
    borderRadius: 9,
    borderWidth: 1,
  },
  miniRetryText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  accessCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  accessHeadRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  accessHeadTitle: {
    flex: 1,
    fontFamily: FONTS.bodyBold,
    fontSize: 12.5,
  },
  secretFieldWrap: {
    gap: 4,
  },
  secretFieldLabel: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11,
  },
  secretFieldBox: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 11,
    borderWidth: 1,
    paddingLeft: 12,
    paddingRight: 4,
    minHeight: 42,
  },
  secretFieldValue: {
    flex: 1,
    fontFamily: FONTS.monoSemi,
    fontSize: 13,
    paddingVertical: 8,
  },
  secretIconBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  accountNoteBox: {
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  accountNoteText: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17,
  },
  openLinkBtn: {
    height: 40,
    borderRadius: 11,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  openLinkText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  fileAccessRow: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  fileAccessTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13,
    lineHeight: 18,
  },
  fileAccessSub: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  fileDlBtn: {
    height: 38,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  fileDlText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12.5,
  },
  acceptedPill: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  acceptedText: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
  },
  confirmHint: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    lineHeight: 16.5,
  },
  slotPrimaryBtn: {
    minHeight: 44,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 14,
  },
  slotPrimaryBtnText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13,
  },
  ppobBanner: {
    borderRadius: 13,
    borderWidth: 1,
    padding: 12,
    gap: 4,
  },
  ppobBannerHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  ppobBannerTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13,
  },
  ppobBannerDesc: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17.5,
  },
  ppobMetaCard: {
    borderRadius: 13,
    borderWidth: 1,
    overflow: "hidden",
  },
  ppobMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9.5,
  },
  ppobMetaKeyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  ppobMetaKey: {
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  ppobMetaVal: {
    flex: 1,
    textAlign: "right",
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  ppobMetaMono: {
    fontFamily: FONTS.monoSemi,
    fontSize: 12.5,
  },
  ppobMetaRef: {
    flex: 1,
    textAlign: "right",
    fontFamily: FONTS.mono,
    fontSize: 11,
  },
  snSpotlight: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 13,
    gap: 9,
  },
  snSpotHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  snSpotKicker: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10.5,
    letterSpacing: 0.7,
    color: "#F3C04B",
  },
  snSpotCopyBtn: {
    backgroundColor: "#FFFFFF",
    borderRadius: 9,
    paddingHorizontal: 10,
    height: 30,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  snSpotCopyText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11.5,
    color: "#111418",
  },
  snSpotCode: {
    fontFamily: FONTS.monoSemi,
    fontSize: 16.5,
    lineHeight: 23,
    letterSpacing: 0.9,
    color: "#FFFFFF",
  },
});
