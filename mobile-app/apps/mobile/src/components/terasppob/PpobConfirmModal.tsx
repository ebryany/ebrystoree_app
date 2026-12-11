import React, { useEffect, useMemo, useState } from "react";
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
import { iosGlassStyle } from "../../theme/glass";
import { OperatorBadge, PpobLinearFill } from "./PpobIcons";
import { PpobLoadingOverlay } from "./PpobLoadingOverlay";
import { usePpobTheme } from "./ppobTheme";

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
  const { palette } = usePpobTheme();
  return (
    <View style={styles.detailRow}>
      <Text style={[styles.detailLabel, { color: palette.muted }]}>{label}</Text>
      <Text
        style={[
          styles.detailValue,
          { color: palette.text },
          strong && styles.detailValueStrong,
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

/**
 * Layar penuh "Konfirmasi pembayaran" TerasPPOB dengan tema monokrom Teras Sosial
 * (Light & Dark), Obsidian protection banner dengan pil kaca iOS, pemilih sumber dana,
 * dan CTA utama monokrom Obsidian/Putih "Bayar  Rp...  ➤".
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
  const { palette, shadows } = usePpobTheme();
  const activeGlass = useMemo(() => iosGlassStyle(true, "floatingDark"), []);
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
      <View style={[styles.root, { backgroundColor: palette.bg }]}>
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
              {
                backgroundColor: palette.panel,
                borderColor: palette.line,
              },
              submitting && styles.disabled,
              pressed && styles.pressed,
            ]}
          >
            <X size={20} color={palette.text} strokeWidth={2.2} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: palette.text }]}>Konfirmasi pembayaran</Text>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Kartu 1 Menyatu: Nomor Tujuan + Rincian Pembelian */}
          <View
            style={[
              styles.panel,
              shadows.panel,
              {
                backgroundColor: palette.panel,
                borderColor: palette.line,
                borderTopColor: palette.rimTop,
              },
            ]}
          >
            <Text style={[styles.caption, { color: palette.muted }]}>Nomor tujuan</Text>
            <View
              style={[
                styles.targetBox,
                {
                  backgroundColor: palette.field,
                  borderColor: palette.line,
                },
              ]}
            >
              <OperatorBadge brand={badgeBrand} size={42} />
              <View style={styles.targetBody}>
                <Text
                  numberOfLines={1}
                  style={[styles.targetMain, TYPOGRAPHY.tabular, { color: palette.text }]}
                >
                  {preview}
                </Text>
                <Text numberOfLines={1} style={[styles.targetSub, { color: palette.muted }]}>
                  {plnInfo && plnInfo.customerNo === normalizedTarget
                    ? `${plnInfo.name}${plnInfo.segmentPower ? ` · ${plnInfo.segmentPower}` : ""}`
                    : detectedCarrier
                      ? `${detectedCarrier.label} · ${normalizedTarget}`
                      : spec.label}
                </Text>
              </View>
            </View>

            <View style={[styles.sectionDivider, { borderTopColor: palette.line }]}>
              <Text style={[styles.sectionTitle, { color: palette.text }]}>Rincian pembelian</Text>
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
          <View
            style={[
              styles.panel,
              shadows.panel,
              {
                backgroundColor: palette.panel,
                borderColor: palette.line,
                borderTopColor: palette.rimTop,
              },
            ]}
          >
            <Text style={[styles.sectionTitle, { color: palette.text }]}>Rincian pembayaran</Text>
            <View style={styles.detailList}>
              <DetailRow label={`Harga ${spec.shortLabel.toLowerCase()}`} value={formatIDR(price)} />
              <View style={styles.detailRow}>
                <Text style={[styles.detailLabel, { color: palette.muted }]}>Biaya admin</Text>
                <Text style={[styles.freeValue, { color: palette.success }]}>Gratis</Text>
              </View>
              <View style={[styles.totalRow, { borderTopColor: palette.lineStrong }]}>
                <Text style={[styles.totalLabel, { color: palette.text }]}>Total</Text>
                <Text style={[styles.totalValue, TYPOGRAPHY.tabular, { color: palette.text }]}>
                  {formatIDR(price)}
                </Text>
              </View>
            </View>
          </View>
        </ScrollView>

        {/* Banner Lengkung Perlindungan Transaksi Obsidian + Dock Bayar */}
        <View style={styles.dockWrap}>
          <View style={styles.protectionBanner}>
            <PpobLinearFill
              id="ppobProtectionObsidian"
              from={palette.heroTop}
              to={palette.heroMid}
              horizontal
              specularTop
            />
            <View style={styles.protectionLeft}>
              <View style={styles.protectionIcon}>
                <ShieldCheck size={18} color="#111418" strokeWidth={2.3} />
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
            <View style={[styles.activePill, activeGlass]}>
              <Text style={styles.activePillText}>Aktif</Text>
            </View>
          </View>

          <View
            style={[
              styles.dockCard,
              shadows.sheetUp,
              {
                backgroundColor: palette.panel,
                borderTopColor: palette.rimTop,
                paddingBottom: Math.max(insets.bottom, 16),
              },
            ]}
          >
            {isLoggedIn ? (
              <View
                style={[
                  styles.methodBox,
                  {
                    backgroundColor: palette.field,
                    borderColor: palette.line,
                  },
                ]}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: methodOpen }}
                  onPress={() => setMethodOpen((v) => !v)}
                  style={({ pressed }) => [styles.methodHeader, pressed && styles.pressed]}
                >
                  <View
                    style={[
                      styles.methodIconCircle,
                      { backgroundColor: palette.primarySoft },
                    ]}
                  >
                    {payWithCredit ? (
                      <Wallet size={19} color={palette.text} strokeWidth={2.1} />
                    ) : (
                      <QrCode size={19} color={palette.text} strokeWidth={2.1} />
                    )}
                  </View>

                  <View style={styles.methodBody}>
                    <Text numberOfLines={1} style={[styles.methodTitle, { color: palette.text }]}>
                      {payWithCredit ? "Saldo Ebrystore" : "QRIS / Transfer"}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.methodSub,
                        { color: !canPayCredit ? palette.danger : palette.muted },
                      ]}
                    >
                      {payWithCredit
                        ? `Sisa saldo: ${formatIDR(userBalance)}`
                        : !canPayCredit
                          ? `Sisa saldo: ${formatIDR(userBalance)} (kurang ${formatIDR(shortfall)})`
                          : "Bayar via semua e-wallet & bank"}
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.methodChevronBox,
                      {
                        backgroundColor: palette.panel,
                        borderColor: palette.lineStrong,
                      },
                    ]}
                  >
                    <ChevronDown
                      size={16}
                      color={palette.text}
                      style={{ transform: [{ rotate: methodOpen ? "180deg" : "0deg" }] }}
                    />
                  </View>
                </Pressable>

                {methodOpen ? (
                  <View style={[styles.methodDropdown, { borderTopColor: palette.line }]}>
                    <Pressable
                      disabled={!canPayCredit}
                      onPress={() => {
                        onPaymentModeChange("credit");
                        setMethodOpen(false);
                      }}
                      style={({ pressed }) => [
                        styles.methodOption,
                        payWithCredit && { backgroundColor: palette.primarySoft },
                        !canPayCredit && styles.methodOptionDisabled,
                        pressed && canPayCredit && styles.pressed,
                      ]}
                    >
                      <View
                        style={[
                          styles.radioOuter,
                          { borderColor: payWithCredit ? palette.primary : palette.muted },
                        ]}
                      >
                        {payWithCredit ? (
                          <View
                            style={[styles.radioInner, { backgroundColor: palette.primary }]}
                          />
                        ) : null}
                      </View>
                      <View style={styles.methodOptionBody}>
                        <Text style={[styles.methodOptionTitle, { color: palette.text }]}>
                          Saldo Ebrystore
                        </Text>
                        <Text
                          style={[
                            styles.methodOptionSub,
                            { color: !canPayCredit ? palette.danger : palette.muted },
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
                        !payWithCredit && { backgroundColor: palette.primarySoft },
                        pressed && styles.pressed,
                      ]}
                    >
                      <View
                        style={[
                          styles.radioOuter,
                          { borderColor: !payWithCredit ? palette.primary : palette.muted },
                        ]}
                      >
                        {!payWithCredit ? (
                          <View
                            style={[styles.radioInner, { backgroundColor: palette.primary }]}
                          />
                        ) : null}
                      </View>
                      <View style={styles.methodOptionBody}>
                        <Text style={[styles.methodOptionTitle, { color: palette.text }]}>
                          QRIS / Transfer
                        </Text>
                        <Text style={[styles.methodOptionSub, { color: palette.muted }]}>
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
                        <Text style={[styles.topupLinkText, { color: palette.text }]}>
                          Isi Saldo Ebrystore
                        </Text>
                        <ChevronRight size={16} color={palette.text} strokeWidth={2.2} />
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* Tombol Pill Utama Monokrom Obsidian/Putih: "Bayar   Rp10.000  ➤" */}
            <View
              style={[
                styles.payCtaShadow,
                shadows.cta,
                { backgroundColor: palette.primary },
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
                style={({ pressed }) => [
                  styles.payCta,
                  { backgroundColor: palette.primary },
                  pressed && styles.payCtaPressed,
                ]}
              >
                <Text style={[styles.payCtaLabel, { color: palette.primaryFg }]}>
                  {isLoggedIn
                    ? serviceActive
                      ? "Bayar"
                      : "Layanan dijeda"
                    : "Masuk untuk bayar"}
                </Text>
                <View style={styles.payCtaRight}>
                  <Text
                    style={[
                      styles.payCtaPrice,
                      TYPOGRAPHY.tabular,
                      { color: palette.primaryFg },
                    ]}
                  >
                    {formatIDR(price)}
                  </Text>
                  <SendHorizontal
                    size={19}
                    color={palette.primaryFg}
                    fill={palette.primaryFg}
                    strokeWidth={2}
                  />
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
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 12,
  },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 18.5,
    letterSpacing: -0.35,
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
    borderWidth: 1,
    padding: 15,
  },
  caption: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
  },
  targetBox: {
    marginTop: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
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
  },
  targetSub: {
    marginTop: 2,
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  sectionDivider: {
    marginTop: 15,
    borderTopWidth: 1,
    paddingTop: 14,
  },
  sectionTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 15,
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
  },
  detailValue: {
    flex: 1,
    textAlign: "right",
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
  },
  detailValueStrong: {
    fontFamily: FONTS.bodyBold,
  },
  freeValue: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  totalRow: {
    marginTop: 6,
    borderTopWidth: 1,
    borderStyle: "dashed",
    paddingTop: 10,
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 12,
  },
  totalLabel: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
  },
  totalValue: {
    fontFamily: FONTS.displayBold,
    fontSize: 18,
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
    color: "rgba(255,255,255,0.82)",
  },
  activePill: {
    borderRadius: 999,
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
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  methodBox: {
    marginBottom: 12,
    borderRadius: 16,
    borderWidth: 1,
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
  },
  methodSub: {
    marginTop: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
  },
  methodChevronBox: {
    width: 34,
    height: 34,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  methodDropdown: {
    borderTopWidth: 1,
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
  methodOptionDisabled: {
    opacity: 0.55,
  },
  radioOuter: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  radioInner: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
  },
  methodOptionBody: {
    flex: 1,
    minWidth: 0,
  },
  methodOptionTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  methodOptionSub: {
    marginTop: 1,
    fontFamily: FONTS.body,
    fontSize: 11.5,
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
  },
  payCtaShadow: {
    borderRadius: 999,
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
  },
  payCtaPressed: {
    transform: [{ scale: 0.985 }],
    opacity: 0.92,
  },
  payCtaLabel: {
    fontFamily: FONTS.displayBold,
    fontSize: 16,
  },
  payCtaRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  payCtaPrice: {
    fontFamily: FONTS.displayBold,
    fontSize: 16,
  },
});
