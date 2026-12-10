import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as Clipboard from "expo-clipboard";
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ReceiptText,
  RotateCcw,
  Share2,
  ShieldCheck,
  X,
  XCircle,
} from "lucide-react-native";
import { formatIDR } from "@ebrystore/shared";
import { playAppSound } from "../services/sounds";
import { hapticSuccess } from "../services/haptics";
import { SocialBottomSheet } from "./SocialBottomSheet";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { TerasMark } from "./BrandMarks";
import { completeActionPill, flashCheckPill } from "./FeedbackHost";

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
  } | null;
  items: OrderReceiptLineItem[];
}

function formatWibDateTime(iso: string | null | undefined): string {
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

function resolvePaymentMethodText(data: OrderReceiptData): string {
  if (data.creditUsed > 0 && data.amountDue <= 0) return "Saldo MyPay (Ebrystore)";
  const m = (data.paymentMethod ?? "").toLowerCase();
  const p = (data.paymentProvider ?? "").toLowerCase();
  if (p === "digitalpedia") return "QRIS Otomatis (DigitalPedia)";
  if (p === "sennpayy") return "QRIS Otomatis (SennPayy)";
  if (p === "shopeepay") return "ShopeePay QRIS";
  if (m === "qris") return "QRIS Otomatis";
  if (m === "manual_transfer" || m === "manual" || p === "manual") return "Transfer Manual";
  if (m === "credit" || p === "credit") return "Saldo MyPay (Ebrystore)";
  return "Pembayaran Resmi Ebrystore";
}

function resolveTicketState(status: string, paymentStatus?: string | null): {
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
      label: "Lunas",
      subtitle: "Pembayaran terkonfirmasi lunas. Akses produk tersedia di halaman pesanan.",
      tone: "success",
    };
  }
  if (
    s === "in_progress" ||
    s === "processing" ||
    s === "delivered" ||
    s === "waiting_customer_review"
  ) {
    return {
      label: "Diproses",
      subtitle: "Pembayaran diterima dan pesanan sedang diproses sesuai alur layanan.",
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
          ? "Dana telah dikembalikan ke Saldo MyPay akun Anda."
          : "Permohonan refund sedang ditinjau tim Ebrystore.",
      tone: "danger",
    };
  }
  if (s === "cancelled" || s === "expired") {
    return {
      label: s === "expired" ? "Kedaluwarsa" : "Dibatalkan",
      subtitle: "Pesanan ini tidak lagi aktif menunggu pembayaran.",
      tone: "danger",
    };
  }
  return {
    label: "Menunggu Bayar",
    subtitle: "Selesaikan pembayaran sebelum batas waktu berakhir.",
    tone: "pending",
  };
}

function buildShareReceiptText(data: OrderReceiptData): string {
  const state = resolveTicketState(data.status, data.paymentStatus);
  const method = resolvePaymentMethodText(data);
  const lines = [
    "STRUK TRANSAKSI RESMI EBRYSTORE",
    "------------------------------",
    `No. Pesanan : ${data.orderNumber}`,
    ...(data.paymentNumber ? [`No. Tagihan : ${data.paymentNumber}`] : []),
    `Waktu       : ${formatWibDateTime(data.paidAt ?? data.createdAt)}`,
    `Toko        : ${data.storeName || "Ebrystore"}`,
    `Metode      : ${method}`,
    `Status      : ${state.label.toUpperCase()}`,
    ...(data.ppob?.customerNo ? [`Tujuan      : ${data.ppob.customerNo}`] : []),
    ...(data.ppob?.customerLabel ? [`Pelanggan   : ${data.ppob.customerLabel}`] : []),
    ...(data.ppob?.providerSn?.trim() ? [`SN / Token  : ${data.ppob.providerSn.trim()}`] : []),
    "------------------------------",
    ...data.items.map((it) => `${it.quantity}x ${it.title} = ${formatIDR(it.total)}`),
    ...(data.discountTotal > 0 ? [`Diskon       : -${formatIDR(data.discountTotal)}`] : []),
    ...(data.adminFee > 0 ? [`Biaya Admin  : ${formatIDR(data.adminFee)}`] : []),
    ...(data.creditUsed > 0 ? [`Saldo MyPay  : -${formatIDR(data.creditUsed)}`] : []),
    `TOTAL BAYAR  : ${formatIDR(data.total)}`,
    "------------------------------",
    "Diverifikasi oleh app.ebrystore.my.id",
  ];
  return lines.join("\n");
}

/**
 * Kartu ringkas Struk Pembayaran Resmi pada halaman Detail Pesanan (setelah lunas/selesai).
 */
export function OrderReceiptCard({
  data,
  onOpenReceipt,
}: {
  data: OrderReceiptData;
  onOpenReceipt: () => void;
}) {
  const { colors } = useTheme();
  const state = resolveTicketState(data.status, data.paymentStatus);
  const method = resolvePaymentMethodText(data);

  async function handleShare() {
    try {
      await Share.share({ message: buildShareReceiptText(data) });
    } catch {
      // Pengguna membatalkan
    }
  }

  return (
    <View
      style={[
        styles.inlineCard,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <View style={styles.inlineTop}>
        <View
          style={[
            styles.squircleSm,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <TerasMark size={18} color={colors.foreground} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={styles.inlineTitleRow}>
            <Text style={[styles.inlineTitle, { color: colors.foreground }]}>
              Struk Pembayaran Resmi
            </Text>
            <View style={[styles.verifiedBadge, { backgroundColor: "rgba(22,163,74,0.12)" }]}>
              <Check size={11} color="#16A34A" strokeWidth={3} />
              <Text style={styles.verifiedBadgeText}>{state.label}</Text>
            </View>
          </View>
          <Text style={[styles.inlineMeta, { color: colors.mutedForeground }]} numberOfLines={1}>
            {method} · {formatWibDateTime(data.paidAt ?? data.createdAt)}
          </Text>
        </View>
      </View>

      <View style={[styles.inlineActions, { borderTopColor: colors.border }]}>
        <Pressable
          onPress={onOpenReceipt}
          style={[styles.inlinePrimaryBtn, { backgroundColor: colors.primary }]}
        >
          <ReceiptText size={14} color={colors.primaryForeground} />
          <Text style={[styles.inlinePrimaryText, { color: colors.primaryForeground }]}>
            Lihat Struk Lengkap
          </Text>
        </Pressable>
        <Pressable
          accessibilityLabel="Bagikan struk"
          onPress={() => void handleShare()}
          style={[styles.inlineIconBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <Share2 size={15} color={colors.foreground} />
        </Pressable>
      </View>
    </View>
  );
}

/**
 * Modal Struk Digital Resmi ala Apple Wallet / Threads dengan transisi After-Payment:
 * - Saat `celebrateAfterPayment` aktif: Loading spinner (520ms) -> Animasi spring Checklist + Haptic -> Struk lengkap.
 * - Saat dibuka manual: Loading kilas halus (240ms) -> Struk lengkap siap salin & bagikan.
 */
export function OrderReceiptModal({
  visible,
  data,
  celebrateAfterPayment = false,
  onClose,
}: {
  visible: boolean;
  data: OrderReceiptData | null;
  celebrateAfterPayment?: boolean;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const [stage, setStage] = useState<"loading" | "ready">("loading");
  const checkScale = useRef(new Animated.Value(0.45)).current;
  const contentOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible || !data) return;
    contentOpacity.setValue(0);
    checkScale.setValue(0.45);
    // Tanpa jeda buatan: struk langsung tampil, animasi centang tetap berjalan.
    setStage("ready");
    if (celebrateAfterPayment) {
      playAppSound("success");
      hapticSuccess();
      completeActionPill(null, "Pembayaran berhasil · Struk siap dilihat", { silent: true });
    }
    Animated.parallel([
      Animated.spring(checkScale, {
        toValue: 1,
        friction: 5,
        tension: 180,
        useNativeDriver: true,
      }),
      Animated.timing(contentOpacity, {
        toValue: 1,
        duration: 220,
        useNativeDriver: true,
      }),
    ]).start();
  }, [visible, data, celebrateAfterPayment, checkScale, contentOpacity]);

  if (!data) return null;

  const state = resolveTicketState(data.status, data.paymentStatus);
  const methodText = resolvePaymentMethodText(data);
  const StatusIcon =
    state.tone === "danger"
      ? /refund/i.test(data.status)
        ? RotateCcw
        : XCircle
      : state.tone === "pending"
        ? Clock
        : CheckCircle2;

  async function handleCopySummary() {
    if (!data) return;
    await Clipboard.setStringAsync(buildShareReceiptText(data));
    flashCheckPill("Ringkasan struk disalin", { loadingLabel: "Menyalin struk..." });
  }

  async function handleShareReceipt() {
    if (!data) return;
    try {
      await Share.share({ message: buildShareReceiptText(data) });
    } catch {
      // Pengguna membatalkan
    }
  }

  return (
    <SocialBottomSheet
      visible={visible}
      onClose={onClose}
      title="Struk Transaksi Resmi"
      maxHeightRatio={0.9}
      scrollable={false}
    >
      <View style={styles.receiptBody}>

          {stage === "loading" ? (
            <View style={styles.loadingState}>
              <View style={[styles.loadingCircle, { backgroundColor: colors.surface }]}>
                <ActivityIndicator size="large" color={colors.foreground} />
              </View>
              <Text style={[styles.loadingTitle, { color: colors.foreground }]}>
                {celebrateAfterPayment
                  ? "Memverifikasi pembayaran..."
                  : "Menyiapkan struk digital..."}
              </Text>
              <Text style={[styles.loadingSub, { color: colors.mutedForeground }]}>
                {celebrateAfterPayment
                  ? "Pembayaran diterima. Menerbitkan struk resmi pesanan Anda."
                  : "Mengambil rincian transaksi terverifikasi."}
              </Text>
            </View>
          ) : (
            <Animated.View style={{ opacity: contentOpacity, flexShrink: 1 }}>
              <ScrollView
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
              >
                {/* Hero Apple-Wallet / After-Payment Checkmark Header */}
                <View style={styles.heroWrap}>
                  {celebrateAfterPayment ? (
                    <Animated.View
                      style={[
                        styles.heroCheckBadge,
                        { transform: [{ scale: checkScale }] },
                      ]}
                    >
                      <Check size={28} color="#FFFFFF" strokeWidth={3} />
                    </Animated.View>
                  ) : (
                    <View
                      style={[
                        styles.squircleLg,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <TerasMark size={24} color={colors.foreground} />
                    </View>
                  )}

                  {celebrateAfterPayment ? (
                    <Text style={styles.celebrateKicker}>Pembayaran Berhasil</Text>
                  ) : null}

                  <Text
                    style={[styles.heroAmount, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                  >
                    {formatIDR(data.total)}
                  </Text>
                  <Text style={[styles.heroMerchant, { color: colors.foreground }]}>
                    {data.storeName || "Ebrystore"}
                  </Text>
                  <Text style={[styles.heroDate, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                    {formatWibDateTime(data.paidAt ?? data.createdAt)}
                  </Text>
                </View>

                {/* Grup 1: Status & Nomor Referensi */}
                <View
                  style={[
                    styles.groupCard,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <View style={styles.statusBlock}>
                    <View style={styles.kvRow}>
                      <Text style={[styles.kvKey, { color: colors.mutedForeground }]}>Status</Text>
                      <View style={styles.statusValueRow}>
                        <StatusIcon
                          size={15}
                          color={
                            state.tone === "danger"
                              ? colors.destructive
                              : state.tone === "pending"
                                ? colors.warning
                                : "#16A34A"
                          }
                        />
                        <Text
                          style={[
                            styles.statusValueText,
                            {
                              color:
                                state.tone === "danger"
                                  ? colors.destructive
                                  : state.tone === "pending"
                                    ? colors.warning
                                    : "#16A34A",
                            },
                          ]}
                        >
                          {state.label}
                        </Text>
                      </View>
                    </View>
                    <Text style={[styles.statusSubtitle, { color: colors.mutedForeground }]}>
                      {state.subtitle}
                    </Text>
                  </View>

                  <View style={[styles.divider, { backgroundColor: colors.border }]} />

                  <Pressable
                    onPress={async () => {
                      await Clipboard.setStringAsync(data.orderNumber);
                      flashCheckPill("Nomor pesanan disalin", { loadingLabel: "Menyalin..." });
                    }}
                    style={styles.copyRow}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.copyLabel, { color: colors.mutedForeground }]}>
                        Nomor Pesanan
                      </Text>
                      <Text
                        style={[styles.copyVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                        numberOfLines={1}
                      >
                        {data.orderNumber}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.copyMiniBtn,
                        { backgroundColor: colors.card, borderColor: colors.border },
                      ]}
                    >
                      <Copy size={12.5} color={colors.foreground} />
                      <Text style={[styles.copyMiniText, { color: colors.foreground }]}>Salin</Text>
                    </View>
                  </Pressable>

                  {data.paymentNumber ? (
                    <>
                      <View style={[styles.divider, { backgroundColor: colors.border }]} />
                      <Pressable
                        onPress={async () => {
                          await Clipboard.setStringAsync(data.paymentNumber ?? "");
                          flashCheckPill("Nomor tagihan disalin", { loadingLabel: "Menyalin..." });
                        }}
                        style={styles.copyRow}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.copyLabel, { color: colors.mutedForeground }]}>
                            Nomor Tagihan
                          </Text>
                          <Text
                            style={[styles.copyVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                            numberOfLines={1}
                          >
                            {data.paymentNumber}
                          </Text>
                        </View>
                        <Copy size={13} color={colors.mutedForeground} />
                      </Pressable>
                    </>
                  ) : null}

                  {data.ppob?.customerNo ? (
                    <>
                      <View style={[styles.divider, { backgroundColor: colors.border }]} />
                      <View style={styles.copyRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.copyLabel, { color: colors.mutedForeground }]}>
                            Nomor Tujuan PPOB
                          </Text>
                          <Text
                            style={[styles.copyVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                            numberOfLines={1}
                          >
                            {data.ppob.customerNo}
                            {data.ppob.customerLabel ? ` · ${data.ppob.customerLabel}` : ""}
                          </Text>
                        </View>
                      </View>
                    </>
                  ) : null}

                  {data.ppob?.providerSn?.trim() ? (
                    <>
                      <View style={[styles.divider, { backgroundColor: colors.border }]} />
                      <Pressable
                        onPress={async () => {
                          await Clipboard.setStringAsync(data.ppob?.providerSn?.trim() ?? "");
                          flashCheckPill("SN / Token disalin", { loadingLabel: "Menyalin..." });
                        }}
                        style={styles.copyRow}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.copyLabel, { color: colors.mutedForeground }]}>
                            Serial Number / Token (SN)
                          </Text>
                          <Text
                            selectable
                            style={[
                              styles.copyVal,
                              { fontFamily: FONTS.monoSemi, color: colors.foreground },
                            ]}
                          >
                            {data.ppob.providerSn.trim()}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.copyMiniBtn,
                            { backgroundColor: colors.card, borderColor: colors.border },
                          ]}
                        >
                          <Copy size={12.5} color={colors.foreground} />
                          <Text style={[styles.copyMiniText, { color: colors.foreground }]}>
                            Salin
                          </Text>
                        </View>
                      </Pressable>
                    </>
                  ) : null}
                </View>

                {/* Grup 2: Rincian Transaksi */}
                <Text style={[styles.groupHeading, { color: colors.mutedForeground }]}>
                  RINCIAN TRANSAKSI
                </Text>
                <View
                  style={[
                    styles.groupCard,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <View style={styles.ledgerPad}>
                    <View style={styles.kvRow}>
                      <Text style={[styles.kvKey, { color: colors.mutedForeground }]}>Metode</Text>
                      <Text style={[styles.kvVal, { color: colors.foreground }]}>{methodText}</Text>
                    </View>

                    <View style={[styles.divider, { backgroundColor: colors.border, marginVertical: 4 }]} />

                    {data.items.map((it, idx) => (
                      <View key={it.id ?? `${it.title}-${idx}`} style={styles.kvRow}>
                        <Text
                          style={[styles.kvKey, { flex: 1, color: colors.foreground }]}
                          numberOfLines={2}
                        >
                          {it.quantity > 1 ? `${it.title} x${it.quantity}` : it.title}
                        </Text>
                        <Text style={[styles.kvVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                          {formatIDR(it.total)}
                        </Text>
                      </View>
                    ))}

                    {data.discountTotal > 0 ? (
                      <View style={styles.kvRow}>
                        <Text style={[styles.kvKey, { color: colors.mutedForeground }]}>Diskon</Text>
                        <Text style={[styles.kvVal, TYPOGRAPHY.tabular, { color: "#16A34A" }]}>
                          -{formatIDR(data.discountTotal)}
                        </Text>
                      </View>
                    ) : null}

                    {data.adminFee > 0 ? (
                      <View style={styles.kvRow}>
                        <Text style={[styles.kvKey, { color: colors.mutedForeground }]}>
                          Biaya Layanan
                        </Text>
                        <Text style={[styles.kvVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                          {formatIDR(data.adminFee)}
                        </Text>
                      </View>
                    ) : null}

                    {data.creditUsed > 0 ? (
                      <View style={styles.kvRow}>
                        <Text style={[styles.kvKey, { color: "#16A34A" }]}>Potongan Saldo MyPay</Text>
                        <Text style={[styles.kvVal, TYPOGRAPHY.tabular, { color: "#16A34A" }]}>
                          -{formatIDR(data.creditUsed)}
                        </Text>
                      </View>
                    ) : null}

                    <View style={[styles.divider, { backgroundColor: colors.border, marginVertical: 4 }]} />

                    <View style={styles.kvRow}>
                      <Text style={[styles.totalKey, { color: colors.foreground }]}>
                        Total Pembayaran
                      </Text>
                      <Text style={[styles.totalVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                        {formatIDR(data.total)}
                      </Text>
                    </View>
                  </View>
                </View>

                <View style={styles.verifyFoot}>
                  <ShieldCheck size={13.5} color={colors.mutedForeground} />
                  <Text style={[styles.verifyFootText, { color: colors.mutedForeground }]}>
                    Struk digital resmi terverifikasi oleh app.ebrystore.my.id
                  </Text>
                </View>
              </ScrollView>

              {/* Footer Actions */}
              <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.card }]}>
                <View style={styles.footerSecondaryRow}>
                  <Pressable
                    onPress={() => void handleCopySummary()}
                    style={[
                      styles.secondaryBtn,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <Copy size={14} color={colors.foreground} />
                    <Text style={[styles.secondaryBtnText, { color: colors.foreground }]}>
                      Salin Struk
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void handleShareReceipt()}
                    style={[
                      styles.secondaryBtn,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <Share2 size={14} color={colors.foreground} />
                    <Text style={[styles.secondaryBtnText, { color: colors.foreground }]}>
                      Bagikan
                    </Text>
                  </Pressable>
                </View>
                <Pressable
                  onPress={onClose}
                  style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
                >
                  <Text style={[styles.primaryBtnText, { color: colors.primaryForeground }]}>
                    {celebrateAfterPayment ? "Lihat Akses Produk" : "Tutup Struk"}
                  </Text>
                </Pressable>
              </View>
            </Animated.View>
          )}
      </View>
    </SocialBottomSheet>
  );
}

const styles = StyleSheet.create({
  inlineCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  inlineTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    padding: 13,
  },
  squircleSm: {
    width: 38,
    height: 38,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  inlineTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    flexWrap: "wrap",
  },
  inlineTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
  },
  verifiedBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADIUS.full,
  },
  verifiedBadgeText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10.5,
    color: "#16A34A",
  },
  inlineMeta: {
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  inlineActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  inlinePrimaryBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  inlinePrimaryText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13,
  },
  inlineIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
  receiptBody: {
    flexShrink: 1,
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0, 0, 0, 0.58)",
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    maxHeight: "92%",
    overflow: "hidden",
  },
  handleWrap: {
    alignItems: "center",
    paddingTop: 10,
    paddingBottom: 4,
  },
  handleBar: {
    width: 38,
    height: 4,
    borderRadius: 99,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACING.block,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  sheetTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 16.5,
    letterSpacing: -0.2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  loadingState: {
    alignItems: "center",
    paddingVertical: 56,
    paddingHorizontal: 28,
    gap: 10,
  },
  loadingCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  loadingTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 17,
    textAlign: "center",
  },
  loadingSub: {
    fontFamily: FONTS.body,
    fontSize: 13,
    textAlign: "center",
    lineHeight: 19,
  },
  scrollContent: {
    paddingHorizontal: SPACING.block,
    paddingTop: 18,
    paddingBottom: 20,
    gap: 12,
  },
  heroWrap: {
    alignItems: "center",
    gap: 4,
    paddingBottom: 8,
  },
  heroCheckBadge: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: "#16A34A",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 6,
  },
  squircleLg: {
    width: 52,
    height: 52,
    borderRadius: 15,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 6,
  },
  celebrateKicker: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12.5,
    color: "#16A34A",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  heroAmount: {
    fontFamily: FONTS.displayBold,
    fontSize: 32,
    letterSpacing: -1,
  },
  heroMerchant: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14,
  },
  heroDate: {
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  groupHeading: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11,
    letterSpacing: 0.8,
    marginTop: 4,
    paddingHorizontal: 4,
  },
  groupCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  statusBlock: {
    padding: 14,
    gap: 5,
  },
  statusValueRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  statusValueText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13,
  },
  statusSubtitle: {
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17.5,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  copyRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  copyLabel: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11.5,
  },
  copyVal: {
    fontFamily: FONTS.mono,
    fontSize: 13,
    marginTop: 2,
  },
  copyMiniBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  copyMiniText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
  },
  ledgerPad: {
    padding: 14,
    gap: 9,
  },
  kvRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  kvKey: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 18,
  },
  kvVal: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "right",
  },
  totalKey: {
    fontFamily: FONTS.displayBold,
    fontSize: 14.5,
  },
  totalVal: {
    fontFamily: FONTS.displayBold,
    fontSize: 16,
  },
  verifyFoot: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingTop: 4,
  },
  verifyFootText: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  footer: {
    paddingHorizontal: SPACING.block,
    paddingTop: 12,
    paddingBottom: 22,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  footerSecondaryRow: {
    flexDirection: "row",
    gap: 8,
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  secondaryBtnText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  primaryBtn: {
    minHeight: 48,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 18,
  },
  primaryBtnText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14.5,
  },
});
