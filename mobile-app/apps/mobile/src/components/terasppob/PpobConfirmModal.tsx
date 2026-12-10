import React, { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ChevronDown,
  ChevronRight,
  QrCode,
  SendHorizontal,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react-native";
import {
  formatIDR,
  formatPpobTargetPreview,
  parsePpobPackageMeta,
  type DetectedCarrier,
  type PpobCatalogItemDTO,
  type PpobGroupSpec,
  type PpobPlnInquiryDTO,
} from "@ebrystore/shared";
import { FONTS, TYPOGRAPHY } from "../../theme/tokens";
import { OperatorBadge, PpobLinearFill } from "./PpobIcons";
import { PpobLoadingOverlay } from "./PpobLoadingOverlay";
import { GOPAY, GOPAY_SHADOWS } from "./ppobTheme";

export type MobilePpobPaymentMode = "credit" | "qris";

interface PpobConfirmModalProps {
  open: boolean;
  spec: PpobGroupSpec;
  sku: PpobCatalogItemDTO | null;
  normalizedTarget: string;
  detectedCarrier: DetectedCarrier | null;
  plnInfo: PpobPlnInquiryDTO | null;
  isLoggedIn: boolean;
  userBalance: number;
  serviceActive: boolean;
  paymentMode: MobilePpobPaymentMode;
  submitting: boolean;
  onPaymentModeChange: (mode: MobilePpobPaymentMode) => void;
  onClose: () => void;
  onOpenTopup: () => void;
  onGoLogin: () => void;
  onPay: (payWithCredit: boolean) => void;
}

function DetailRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={[styles.detailValue, strong && styles.detailValueStrong]}>{value}</Text>
    </View>
  );
}

/**
 * Layar penuh native "Konfirmasi pembayaran" persis GoPay Screenshot 7:
 * kartu tujuan & rincian pembelian menyatu, kartu rincian pembayaran,
 * banner lengkung cyan auto-refund di puncak dock, pemilih sumber dana
 * (peringatan merah bila saldo kurang), dan tombol pill hijau berkilau "Bayar  Rp...  ➤".
 */
export function PpobConfirmModal({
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
  onGoLogin,
  onPay,
}: PpobConfirmModalProps) {
  const insets = useSafeAreaInsets();
  const [methodOpen, setMethodOpen] = useState(false);

  useEffect(() => {
    if (!open) setMethodOpen(false);
  }, [open]);

  if (!sku) return null;

  const price = sku.sellingPriceIdr;
  const canPayCredit = isLoggedIn && userBalance >= price;
  const payWithCredit = paymentMode === "credit" && canPayCredit;
  const shortfall = Math.max(0, price - userBalance);
  const meta = parsePpobPackageMeta(sku.displayName, sku.description);
  const preview = formatPpobTargetPreview(spec.key, normalizedTarget);
  const badgeBrand =
    spec.key === "pln"
      ? "PLN"
      : detectedCarrier
        ? detectedCarrier.canonicalBrand
        : sku.brand || spec.shortLabel;
  const description = sku.description.trim();
  const showDescription =
    Boolean(description) && description.toLowerCase() !== sku.displayName.trim().toLowerCase();

  return (
    <Modal
      visible={open}
      animationType="slide"
      statusBarTranslucent
      presentationStyle="fullScreen"
      onRequestClose={() => {
        if (!submitting) onClose();
      }}
    >
      <View style={styles.root}>
        {/* Top Bar */}
        <View style={[styles.header, { paddingTop: Math.max(insets.top, 14) + 6 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tutup konfirmasi pembayaran"
            disabled={submitting}
            onPress={onClose}
            hitSlop={8}
            style={({ pressed }) => [
              styles.closeBtn,
              submitting && styles.disabled,
              pressed && styles.pressed,
            ]}
          >
            <X size={21} color={GOPAY.text} strokeWidth={2.2} />
          </Pressable>
          <Text style={styles.headerTitle}>Konfirmasi pembayaran</Text>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Kartu 1 Menyatu: Nomor Tujuan + Rincian Pembelian */}
          <View style={[styles.panel, GOPAY_SHADOWS.panel]}>
            <Text style={styles.caption}>Nomor tujuan</Text>
            <View style={styles.targetBox}>
              <OperatorBadge brand={badgeBrand} size={42} />
              <View style={styles.targetBody}>
                <Text numberOfLines={1} style={[styles.targetMain, TYPOGRAPHY.tabular]}>
                  {preview}
                </Text>
                <Text numberOfLines={1} style={styles.targetSub}>
                  {plnInfo && plnInfo.customerNo === normalizedTarget
                    ? `${plnInfo.name}${plnInfo.segmentPower ? ` · ${plnInfo.segmentPower}` : ""}`
                    : detectedCarrier
                      ? `${detectedCarrier.label} · ${normalizedTarget}`
                      : spec.label}
                </Text>
              </View>
            </View>

            <View style={styles.sectionDivider}>
              <Text style={styles.sectionTitle}>Rincian pembelian</Text>
              <View style={styles.detailList}>
                <DetailRow label="Jenis produk" value={sku.displayName} strong />
                {meta.quota ? <DetailRow label="Rincian kuota" value={meta.quota} /> : null}
                {meta.validity ? <DetailRow label="Masa berlaku" value={meta.validity} /> : null}
                <DetailRow label="Kategori" value={spec.label} />
                {showDescription ? <DetailRow label="Keterangan" value={description} /> : null}
              </View>
            </View>
          </View>

          {/* Kartu 2: Rincian Pembayaran */}
          <View style={[styles.panel, GOPAY_SHADOWS.panel]}>
            <Text style={styles.sectionTitle}>Rincian pembayaran</Text>
            <View style={styles.detailList}>
              <DetailRow label={`Harga ${spec.shortLabel.toLowerCase()}`} value={formatIDR(price)} />
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Biaya admin</Text>
                <Text style={styles.freeValue}>Gratis</Text>
              </View>
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>Total</Text>
                <Text style={[styles.totalValue, TYPOGRAPHY.tabular]}>{formatIDR(price)}</Text>
              </View>
            </View>
          </View>
        </ScrollView>

        {/* Banner Lengkung Perlindungan Transaksi + Dock Bayar */}
        <View style={styles.dockWrap}>
          <View style={styles.protectionBanner}>
            <PpobLinearFill
              id="ppobProtectionGrad"
              from={GOPAY.bannerStart}
              to={GOPAY.bannerEnd}
              horizontal
            />
            <View style={styles.protectionLeft}>
              <View style={styles.protectionIcon}>
                <ShieldCheck size={19} color="#0A6C86" strokeWidth={2.3} />
              </View>
              <View style={styles.protectionCopy}>
                <Text numberOfLines={1} style={styles.protectionTitle}>
                  Dilindungi Auto-Refund 100%
                </Text>
                <Text numberOfLines={1} style={styles.protectionSub}>
                  Gagal permanen otomatis kembali ke Saldo
                </Text>
              </View>
            </View>
            <View style={styles.activePill}>
              <Text style={styles.activePillText}>Aktif</Text>
            </View>
          </View>

          <View
            style={[
              styles.dockCard,
              GOPAY_SHADOWS.sheetUp,
              { paddingBottom: Math.max(insets.bottom, 16) },
            ]}
          >
            {isLoggedIn ? (
              <View style={styles.methodBox}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: methodOpen }}
                  onPress={() => setMethodOpen((v) => !v)}
                  style={({ pressed }) => [styles.methodHeader, pressed && styles.pressed]}
                >
                  <View style={styles.methodIconCircle}>
                    {payWithCredit ? (
                      <Wallet size={19} color={GOPAY.cyanAccent} strokeWidth={2.1} />
                    ) : (
                      <QrCode size={19} color={GOPAY.cyanAccent} strokeWidth={2.1} />
                    )}
                  </View>

                  <View style={styles.methodBody}>
                    <Text numberOfLines={1} style={styles.methodTitle}>
                      {payWithCredit ? "Saldo Ebrystore" : "QRIS / Transfer"}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.methodSub,
                        !canPayCredit && styles.methodSubDanger,
                      ]}
                    >
                      {payWithCredit
                        ? `Sisa saldo: ${formatIDR(userBalance)}`
                        : !canPayCredit
                          ? `Sisa saldo: ${formatIDR(userBalance)} (kurang ${formatIDR(shortfall)})`
                          : "Bayar via semua e-wallet & bank"}
                    </Text>
                  </View>

                  <View style={styles.methodChevronBox}>
                    <ChevronDown
                      size={16}
                      color={GOPAY.text}
                      style={{ transform: [{ rotate: methodOpen ? "180deg" : "0deg" }] }}
                    />
                  </View>
                </Pressable>

                {methodOpen ? (
                  <View style={styles.methodDropdown}>
                    <Pressable
                      disabled={!canPayCredit}
                      onPress={() => {
                        onPaymentModeChange("credit");
                        setMethodOpen(false);
                      }}
                      style={({ pressed }) => [
                        styles.methodOption,
                        payWithCredit && styles.methodOptionActive,
                        !canPayCredit && styles.methodOptionDisabled,
                        pressed && canPayCredit && styles.pressed,
                      ]}
                    >
                      <View
                        style={[
                          styles.radioOuter,
                          payWithCredit && styles.radioOuterActive,
                        ]}
                      >
                        {payWithCredit ? <View style={styles.radioInner} /> : null}
                      </View>
                      <View style={styles.methodOptionBody}>
                        <Text style={styles.methodOptionTitle}>Saldo Ebrystore</Text>
                        <Text
                          style={[
                            styles.methodOptionSub,
                            !canPayCredit && styles.methodSubDanger,
                          ]}
                        >
                          Sisa saldo: {formatIDR(userBalance)}
                        </Text>
                      </View>
                    </Pressable>

                    <Pressable
                      onPress={() => {
                        onPaymentModeChange("qris");
                        setMethodOpen(false);
                      }}
                      style={({ pressed }) => [
                        styles.methodOption,
                        !payWithCredit && styles.methodOptionActive,
                        pressed && styles.pressed,
                      ]}
                    >
                      <View
                        style={[
                          styles.radioOuter,
                          !payWithCredit && styles.radioOuterActive,
                        ]}
                      >
                        {!payWithCredit ? <View style={styles.radioInner} /> : null}
                      </View>
                      <View style={styles.methodOptionBody}>
                        <Text style={styles.methodOptionTitle}>QRIS / Transfer</Text>
                        <Text style={styles.methodOptionSub}>
                          Semua e-wallet &amp; mobile banking
                        </Text>
                      </View>
                    </Pressable>

                    {!canPayCredit ? (
                      <Pressable
                        onPress={() => {
                          onClose();
                          onOpenTopup();
                        }}
                        style={({ pressed }) => [styles.topupLinkRow, pressed && styles.pressed]}
                      >
                        <Text style={styles.topupLinkText}>Isi Saldo Ebrystore</Text>
                        <ChevronRight size={16} color={GOPAY.goText} strokeWidth={2.2} />
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* Tombol Pill Hijau Berkilau Khas GoPay: "Bayar   Rp10.000  ➤" */}
            <View
              style={[
                styles.payCtaShadow,
                GOPAY_SHADOWS.greenCta,
                (!serviceActive || submitting) && isLoggedIn && styles.disabled,
              ]}
            >
              <Pressable
                accessibilityRole="button"
                disabled={isLoggedIn && (!serviceActive || submitting)}
                onPress={() => {
                  if (isLoggedIn) {
                    onPay(payWithCredit);
                  } else {
                    onClose();
                    onGoLogin();
                  }
                }}
                style={({ pressed }) => [styles.payCta, pressed && styles.payCtaPressed]}
              >
                <PpobLinearFill
                  id="ppobPayPillGrad"
                  from={GOPAY.goStart}
                  to={GOPAY.goEnd}
                  horizontal
                  specularTop
                />
                <Text style={styles.payCtaLabel}>
                  {isLoggedIn
                    ? serviceActive
                      ? "Bayar"
                      : "Layanan dijeda"
                    : "Masuk untuk bayar"}
                </Text>
                <View style={styles.payCtaRight}>
                  <Text style={[styles.payCtaPrice, TYPOGRAPHY.tabular]}>
                    {formatIDR(price)}
                  </Text>
                  <SendHorizontal size={19} color="#FFFFFF" fill="#FFFFFF" strokeWidth={2} />
                </View>
              </Pressable>
            </View>
          </View>
        </View>

        <PpobLoadingOverlay visible={submitting} accessibilityLabel="Memproses pembayaran" />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: GOPAY.bg,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 10,
  },
  closeBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 18.5,
    color: GOPAY.text,
    letterSpacing: -0.3,
  },
  pressed: {
    opacity: 0.76,
  },
  disabled: {
    opacity: 0.52,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingBottom: 22,
    gap: 12,
  },
  panel: {
    borderRadius: 22,
    backgroundColor: GOPAY.panel,
    borderWidth: 1,
    borderColor: GOPAY.line,
    borderTopColor: GOPAY.rimTop,
    padding: 15,
  },
  caption: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    color: GOPAY.muted,
  },
  targetBox: {
    marginTop: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: GOPAY.line,
    backgroundColor: GOPAY.field,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  targetBody: {
    flex: 1,
    minWidth: 0,
  },
  targetMain: {
    fontFamily: FONTS.displayBold,
    fontSize: 15.5,
    color: GOPAY.text,
  },
  targetSub: {
    marginTop: 2,
    fontFamily: FONTS.body,
    fontSize: 12,
    color: GOPAY.muted,
  },
  sectionDivider: {
    marginTop: 15,
    borderTopWidth: 1,
    borderTopColor: GOPAY.line,
    paddingTop: 14,
  },
  sectionTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 15,
    color: GOPAY.text,
  },
  detailList: {
    marginTop: 7,
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 14,
    paddingVertical: 5.5,
  },
  detailLabel: {
    fontFamily: FONTS.body,
    fontSize: 13,
    color: GOPAY.muted,
  },
  detailValue: {
    flex: 1,
    textAlign: "right",
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
    color: GOPAY.text,
  },
  detailValueStrong: {
    fontFamily: FONTS.bodyBold,
  },
  freeValue: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    color: GOPAY.goText,
  },
  totalRow: {
    marginTop: 6,
    borderTopWidth: 1,
    borderStyle: "dashed",
    borderTopColor: GOPAY.lineStrong,
    paddingTop: 10,
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 12,
  },
  totalLabel: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
    color: GOPAY.text,
  },
  totalValue: {
    fontFamily: FONTS.displayBold,
    fontSize: 18,
    color: GOPAY.text,
  },
  dockWrap: {
    backgroundColor: "transparent",
  },
  protectionBanner: {
    position: "relative",
    overflow: "hidden",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    marginBottom: -18,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 28,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  protectionLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    minWidth: 0,
  },
  protectionIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  protectionCopy: {
    flex: 1,
    minWidth: 0,
  },
  protectionTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13,
    color: "#FFFFFF",
  },
  protectionSub: {
    marginTop: 1,
    fontFamily: FONTS.body,
    fontSize: 11,
    color: "rgba(255,255,255,0.92)",
  },
  activePill: {
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.22)",
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  activePillText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11,
    color: "#FFFFFF",
  },
  dockCard: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: GOPAY.panel,
    borderTopWidth: 1,
    borderTopColor: GOPAY.rimTop,
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  methodBox: {
    marginBottom: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: GOPAY.line,
    backgroundColor: GOPAY.field,
    overflow: "hidden",
  },
  methodHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  methodIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(14,165,233,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  methodBody: {
    flex: 1,
    minWidth: 0,
  },
  methodTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
    color: GOPAY.text,
  },
  methodSub: {
    marginTop: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    color: GOPAY.muted,
  },
  methodSubDanger: {
    color: GOPAY.danger,
  },
  methodChevronBox: {
    width: 34,
    height: 34,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: GOPAY.lineStrong,
    backgroundColor: GOPAY.panel,
    alignItems: "center",
    justifyContent: "center",
  },
  methodDropdown: {
    borderTopWidth: 1,
    borderTopColor: GOPAY.line,
    padding: 8,
    gap: 5,
  },
  methodOption: {
    minHeight: 48,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  methodOptionActive: {
    backgroundColor: "rgba(9,177,61,0.18)",
  },
  methodOptionDisabled: {
    opacity: 0.55,
  },
  radioOuter: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: GOPAY.muted,
    alignItems: "center",
    justifyContent: "center",
  },
  radioOuterActive: {
    borderColor: GOPAY.select,
  },
  radioInner: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: GOPAY.select,
  },
  methodOptionBody: {
    flex: 1,
    minWidth: 0,
  },
  methodOptionTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
    color: GOPAY.text,
  },
  methodOptionSub: {
    marginTop: 1,
    fontFamily: FONTS.body,
    fontSize: 11.5,
    color: GOPAY.muted,
  },
  topupLinkRow: {
    minHeight: 42,
    borderRadius: 12,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  topupLinkText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
    color: GOPAY.goText,
  },
  payCtaShadow: {
    borderRadius: 999,
    backgroundColor: GOPAY.go,
  },
  payCta: {
    position: "relative",
    height: 54,
    borderRadius: 999,
    overflow: "hidden",
    paddingHorizontal: 22,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    borderWidth: 1,
    borderTopColor: "rgba(255,255,255,0.28)",
    borderColor: "rgba(255,255,255,0.1)",
  },
  payCtaPressed: {
    transform: [{ scale: 0.985 }],
    opacity: 0.93,
  },
  payCtaLabel: {
    fontFamily: FONTS.displayBold,
    fontSize: 16,
    color: "#FFFFFF",
  },
  payCtaRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  payCtaPrice: {
    fontFamily: FONTS.displayBold,
    fontSize: 16,
    color: "#FFFFFF",
  },
});
