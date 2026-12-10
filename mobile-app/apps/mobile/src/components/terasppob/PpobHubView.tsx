import React, { useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ArrowDown,
  ChevronRight,
  Eye,
  EyeOff,
  HelpCircle,
  PlusCircle,
  ShieldCheck,
  Store,
  Wallet,
  Zap,
} from "lucide-react-native";
import {
  formatIDR,
  formatPpobTargetPreview,
  resolvePpobGroup,
  type PpobCatalogItemDTO,
  type PpobGroupKey,
  type PpobResellerContextDTO,
} from "@ebrystore/shared";
import { FONTS } from "../../theme/tokens";
import {
  OperatorBadge,
  PpobFeatureIcon,
  PpobIconRibbon,
  PpobSunburstBackdrop,
  type PpobIconKey,
} from "./PpobIcons";
import { computeMobilePpobPricing, GOPAY, GOPAY_SHADOWS } from "./ppobTheme";

export interface MobileRecentShortcut {
  group: PpobGroupKey;
  value: string;
  brand: string;
}

type GridEntry =
  | { kind: "group"; key: PpobGroupKey; icon: PpobIconKey; label: string }
  | { kind: "riwayat"; icon: PpobIconKey; label: string }
  | { kind: "all"; icon: PpobIconKey; label: string };

const HUB_GRID: GridEntry[] = [
  { kind: "group", key: "pulsa", icon: "pulsa", label: "Pulsa" },
  { kind: "group", key: "data", icon: "data", label: "Paket Data" },
  { kind: "group", key: "pln", icon: "pln", label: "PLN" },
  { kind: "group", key: "ewallet", icon: "ewallet", label: "E-Wallet" },
  { kind: "group", key: "games", icon: "games", label: "Top up Game" },
  { kind: "group", key: "lainnya", icon: "lainnya", label: "Voucher" },
  { kind: "riwayat", icon: "riwayat", label: "Riwayat" },
  { kind: "all", icon: "semua", label: "Lihat semua" },
];

const QUICK_FALLBACK: Array<{ label: string; brand: string; group: PpobGroupKey }> = [
  { label: "Telkomsel", brand: "TELKOMSEL", group: "pulsa" },
  { label: "XL Axiata", brand: "XL", group: "pulsa" },
  { label: "Token PLN", brand: "PLN", group: "pln" },
  { label: "Paket Data", brand: "by.U", group: "data" },
];

interface PpobHubViewProps {
  loading: boolean;
  refreshing: boolean;
  catalogError?: boolean;
  serviceActive: boolean;
  isLoggedIn: boolean;
  walletBalance: number;
  reseller: PpobResellerContextDTO | null;
  groupCounts: Record<PpobGroupKey, number>;
  groupDeals: Record<PpobGroupKey, boolean>;
  recentShortcuts: MobileRecentShortcut[];
  featuredDeals: PpobCatalogItemDTO[];
  onRefresh: () => void;
  onOpenGroup: (group: PpobGroupKey, prefill?: string) => void;
  onOpenAllFeatures: () => void;
  onOpenTopup: () => void;
  onGoHistory: () => void;
  onGoLogin: () => void;
  onGoStore: () => void;
  onGoHelp: () => void;
}

/**
 * Layar Beranda TerasPPOB native 100% meniru struktur, sunburst hero, shadow gelap,
 * pita hijau miring, shortcut bulat, dan kartu promo GoPay.
 */
export function PpobHubView({
  loading,
  refreshing,
  catalogError = false,
  serviceActive,
  isLoggedIn,
  walletBalance,
  reseller,
  groupCounts,
  groupDeals,
  recentShortcuts,
  featuredDeals,
  onRefresh,
  onOpenGroup,
  onOpenAllFeatures,
  onOpenTopup,
  onGoHistory,
  onGoLogin,
  onGoStore,
  onGoHelp,
}: PpobHubViewProps) {
  const insets = useSafeAreaInsets();
  const [hideBalance, setHideBalance] = useState(false);

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 92 }}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor="#FFFFFF"
          colors={[GOPAY.cyanAccent]}
        />
      }
    >
      {/* Full-bleed Radial Sunburst Hero sampai ke belakang status bar */}
      <View style={[styles.hero, { paddingTop: Math.max(insets.top, 14) + 8 }]}>
        <PpobSunburstBackdrop />

        {/* Bar Atas: Logo + Status Pill + Bantuan Bulat */}
        <View style={styles.heroTopRow}>
          <View style={styles.brandRow}>
            <View style={styles.brandIconBox}>
              <Wallet size={14} color="#082F49" strokeWidth={2.5} />
            </View>
            <Text style={styles.brandWordmark}>TerasPPOB</Text>

            <View
              style={[
                styles.statusPill,
                !serviceActive && !loading && styles.statusPillWarn,
              ]}
            >
              <ShieldCheck size={13} color={GOPAY.cyanAccent} strokeWidth={2.2} />
              <Text numberOfLines={1} style={styles.statusPillText}>
                {reseller?.enabled
                  ? `Reseller ${reseller.tier.toUpperCase()} aktif`
                  : catalogError
                    ? "Koneksi bermasalah"
                    : serviceActive || loading
                      ? "Auto-refund 100%"
                      : "Dijeda sementara"}
              </Text>
            </View>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Bantuan TerasPPOB"
            onPress={onGoHelp}
            style={({ pressed }) => [styles.helpBtn, pressed && styles.pressed]}
          >
            <HelpCircle size={18} color="#FFFFFF" strokeWidth={2} />
          </Pressable>
        </View>

        {/* Baris Utama: Saldo di kiri + 2 tombol kotak bertumpuk di kanan */}
        <View style={styles.heroMainRow}>
          <View style={styles.heroLeft}>
            {isLoggedIn ? (
              <>
                <View style={styles.balanceLine}>
                  <Text style={styles.balanceRp}>Rp</Text>
                  <Text numberOfLines={1} adjustsFontSizeToFit style={styles.balanceAmount}>
                    {hideBalance ? "\u2022\u2022\u2022\u2022" : walletBalance.toLocaleString("id-ID")}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={hideBalance ? "Tampilkan saldo" : "Sembunyikan saldo"}
                    onPress={() => setHideBalance((v) => !v)}
                    hitSlop={10}
                    style={styles.eyeBtn}
                  >
                    {hideBalance ? (
                      <EyeOff size={18} color="rgba(255,255,255,0.88)" />
                    ) : (
                      <Eye size={18} color="rgba(255,255,255,0.88)" />
                    )}
                  </Pressable>
                </View>
                <Text style={styles.balanceSub}>Saldo Ebrystore · Admin Rp0</Text>
              </>
            ) : (
              <>
                <Text style={styles.guestHeadline}>Bayar tagihan 1 ketuk</Text>
                <Text style={styles.guestSub}>
                  Masuk untuk bayar pakai Saldo, QRIS, dan simpan struk SN otomatis.
                </Text>
              </>
            )}

            <Pressable
              onPress={() => onOpenGroup("pulsa")}
              style={({ pressed }) => [styles.announceRow, pressed && styles.pressed]}
            >
              <View style={styles.announceDot}>
                <Zap size={11} color="#082F49" fill="#082F49" />
              </View>
              <Text numberOfLines={1} style={styles.announceText}>
                SN &amp; Token masuk otomatis ke WA
              </Text>
              <ChevronRight size={14} color="rgba(255,255,255,0.8)" />
            </Pressable>
          </View>

          <View style={styles.heroActions}>
            {isLoggedIn ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  onPress={onOpenTopup}
                  style={({ pressed }) => [
                    styles.heroActionBtn,
                    pressed && styles.heroActionPressed,
                  ]}
                >
                  <PlusCircle size={18} color="#FFFFFF" strokeWidth={2} />
                  <Text style={styles.heroActionLabel}>Top up</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={onGoHistory}
                  style={({ pressed }) => [
                    styles.heroActionBtn,
                    pressed && styles.heroActionPressed,
                  ]}
                >
                  <ArrowDown size={18} color="#FFFFFF" strokeWidth={2} />
                  <Text style={styles.heroActionLabel}>Riwayat</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Pressable
                  accessibilityRole="button"
                  onPress={onGoLogin}
                  style={({ pressed }) => [
                    styles.heroLoginBtn,
                    pressed && styles.heroActionPressed,
                  ]}
                >
                  <Text style={styles.heroLoginLabel}>Masuk</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={onOpenAllFeatures}
                  style={({ pressed }) => [
                    styles.heroActionBtn,
                    pressed && styles.heroActionPressed,
                  ]}
                >
                  <Text style={styles.heroActionLabel}>Semua fitur</Text>
                </Pressable>
              </>
            )}
          </View>
        </View>

        {/* 2 Pil Bawah Hero Seimbang */}
        <View style={styles.heroPillGrid}>
          <Pressable
            onPress={() => onOpenGroup("pln")}
            style={({ pressed }) => [styles.heroPill, pressed && styles.heroActionPressed]}
          >
            <View style={styles.heroPillLeft}>
              <ShieldCheck size={15} color={GOPAY.cyanAccent} strokeWidth={2.2} />
              <Text numberOfLines={1} style={styles.heroPillText}>
                Token PLN 24 Jam
              </Text>
            </View>
            <ChevronRight size={14} color="rgba(255,255,255,0.8)" />
          </Pressable>

          <Pressable
            onPress={onGoStore}
            style={({ pressed }) => [styles.heroPill, pressed && styles.heroActionPressed]}
          >
            <View style={styles.heroPillLeft}>
              <Store size={15} color={GOPAY.cyanAccent} strokeWidth={2.2} />
              <Text numberOfLines={1} style={styles.heroPillText}>
                Ke Ebrystore
              </Text>
            </View>
            <ChevronRight size={14} color="rgba(255,255,255,0.8)" />
          </Pressable>
        </View>
      </View>

      {/* Sheet Gelap Melengkung Menumpuk Hero dengan Bayangan Naik Khas GoPay */}
      <View style={[styles.sheet, GOPAY_SHADOWS.sheetUp]}>
        {catalogError ? (
          <View style={[styles.errorBanner, GOPAY_SHADOWS.tile]}>
            <Text style={styles.errorBannerText}>
              Katalog belum termuat. Periksa koneksi lalu coba lagi.
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={onRefresh}
              style={({ pressed }) => [styles.errorRetryBtn, pressed && styles.pressed]}
            >
              <Text style={styles.errorRetryText}>Muat ulang</Text>
            </Pressable>
          </View>
        ) : null}

        {/* Panel 1: Grid Fitur 4x2 */}
        <View style={[styles.panel, GOPAY_SHADOWS.panel]}>
          <View style={styles.grid4}>
            {HUB_GRID.map((entry) => {
              const isGroup = entry.kind === "group";
              const count = isGroup ? groupCounts[entry.key] : 1;
              const disabled = isGroup && !loading && count === 0;
              const hasDeal = isGroup && !disabled && groupDeals[entry.key];

              const handlePress = () => {
                if (entry.kind === "riwayat") onGoHistory();
                else if (entry.kind === "all") onOpenAllFeatures();
                else onOpenGroup(entry.key);
              };

              return (
                <Pressable
                  key={entry.kind === "group" ? entry.key : entry.kind}
                  accessibilityRole="button"
                  disabled={disabled}
                  onPress={handlePress}
                  style={({ pressed }) => [
                    styles.gridCell,
                    pressed && !disabled && styles.cellPressed,
                  ]}
                >
                  <View
                    style={[
                      styles.iconSquircle,
                      GOPAY_SHADOWS.tile,
                      disabled && styles.iconDisabled,
                    ]}
                  >
                    <PpobFeatureIcon kind={entry.icon} size={36} />
                    {hasDeal ? <PpobIconRibbon label="HEMAT" /> : null}
                  </View>
                  <Text
                    numberOfLines={2}
                    style={[styles.gridLabel, disabled && styles.gridLabelMuted]}
                  >
                    {entry.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Panel 2: 4 Shortcut Bulat Ber-Sub-Badge Operator */}
        <View style={[styles.panel, GOPAY_SHADOWS.panel]}>
          <View style={styles.quickRow}>
            {recentShortcuts.length > 0
              ? recentShortcuts.slice(0, 4).map((item) => {
                  const preview = formatPpobTargetPreview(item.group, item.value);
                  return (
                    <Pressable
                      key={`${item.group}:${item.value}`}
                      onPress={() => onOpenGroup(item.group, item.value)}
                      style={({ pressed }) => [
                        styles.quickCell,
                        pressed && styles.cellPressed,
                      ]}
                    >
                      <View style={[styles.avatarCircle, GOPAY_SHADOWS.tile]}>
                        <Text style={styles.avatarDigits}>{item.value.slice(-4)}</Text>
                        <OperatorBadge
                          brand={item.brand}
                          size={22}
                          style={styles.cornerBadge}
                        />
                      </View>
                      <Text numberOfLines={1} style={styles.quickLabelMono}>
                        {preview}
                      </Text>
                    </Pressable>
                  );
                })
              : QUICK_FALLBACK.map((q) => (
                  <Pressable
                    key={q.label}
                    onPress={() => onOpenGroup(q.group)}
                    style={({ pressed }) => [
                      styles.quickCell,
                      pressed && styles.cellPressed,
                    ]}
                  >
                    <View style={[styles.avatarCircle, GOPAY_SHADOWS.tile]}>
                      <Text style={styles.avatarInitial}>{q.label.charAt(0)}</Text>
                      <OperatorBadge
                        brand={q.brand}
                        size={22}
                        style={styles.cornerBadge}
                      />
                    </View>
                    <Text numberOfLines={1} style={styles.quickLabel}>
                      {q.label}
                    </Text>
                  </Pressable>
                ))}
          </View>
        </View>

        {/* Section 3: Spesial buat kamu (promo nyata dari katalog live) */}
        {featuredDeals.length > 0 ? (
          <View style={styles.dealsSection}>
            <View style={styles.dealsHeader}>
              <Text style={styles.dealsTitle}>Spesial buat kamu</Text>
              <Pressable onPress={() => onOpenGroup("pulsa")} hitSlop={8}>
                <Text style={styles.dealsMore}>Lihat semua</Text>
              </Pressable>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.dealsTrack}
            >
              {featuredDeals.map((deal) => {
                const p = computeMobilePpobPricing(deal);
                const group = resolvePpobGroup(deal.category, deal.brand);
                return (
                  <Pressable
                    key={deal.buyerSkuCode}
                    onPress={() => onOpenGroup(group)}
                    style={({ pressed }) => [
                      styles.dealCard,
                      GOPAY_SHADOWS.card,
                      pressed && styles.cellPressed,
                    ]}
                  >
                    <View style={styles.dealBody}>
                      <Text numberOfLines={1} style={styles.dealSaving}>
                        Hemat {formatIDR(p.savings)}
                      </Text>
                      <Text numberOfLines={1} style={styles.dealName}>
                        {deal.displayName}
                      </Text>
                      <View style={styles.dealPriceRow}>
                        <Text style={styles.dealPrice}>
                          {formatIDR(deal.sellingPriceIdr)}
                        </Text>
                        {p.strikePrice ? (
                          <Text style={styles.dealStrike}>{formatIDR(p.strikePrice)}</Text>
                        ) : null}
                      </View>
                    </View>
                    <OperatorBadge brand={deal.brand} size={42} shape="square" />
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: GOPAY.bg,
  },
  hero: {
    position: "relative",
    paddingHorizontal: 16,
    paddingBottom: 30,
    overflow: "hidden",
  },
  heroTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  brandRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    minWidth: 0,
  },
  brandIconBox: {
    width: 24,
    height: 24,
    borderRadius: 7,
    backgroundColor: GOPAY.cyanAccent,
    alignItems: "center",
    justifyContent: "center",
  },
  brandWordmark: {
    fontFamily: FONTS.displayBold,
    fontSize: 17,
    color: "#FFFFFF",
    letterSpacing: -0.3,
  },
  statusPill: {
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.26)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
  },
  statusPillWarn: {
    borderColor: "rgba(245,184,65,0.65)",
    backgroundColor: "rgba(0,0,0,0.38)",
  },
  statusPillText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11,
    color: "#FFFFFF",
    flexShrink: 1,
  },
  helpBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    backgroundColor: "rgba(0,0,0,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: {
    opacity: 0.78,
  },
  heroMainRow: {
    marginTop: 20,
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  heroLeft: {
    flex: 1,
    minWidth: 0,
    paddingTop: 2,
  },
  balanceLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  balanceRp: {
    fontFamily: FONTS.display,
    fontSize: 14,
    color: "rgba(255,255,255,0.92)",
    alignSelf: "flex-start",
    marginTop: 5,
  },
  balanceAmount: {
    fontFamily: FONTS.displayExtra,
    fontSize: 34,
    lineHeight: 38,
    color: "#FFFFFF",
    letterSpacing: -0.8,
    flexShrink: 1,
  },
  eyeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  balanceSub: {
    marginTop: 5,
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    color: "rgba(255,255,255,0.82)",
  },
  guestHeadline: {
    fontFamily: FONTS.displayBold,
    fontSize: 22,
    lineHeight: 27,
    color: "#FFFFFF",
    letterSpacing: -0.4,
  },
  guestSub: {
    marginTop: 4,
    fontFamily: FONTS.body,
    fontSize: 12,
    lineHeight: 17,
    color: "rgba(255,255,255,0.84)",
  },
  announceRow: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  announceDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: GOPAY.cyanAccent,
    alignItems: "center",
    justifyContent: "center",
  },
  announceText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    color: "#FFFFFF",
    flexShrink: 1,
  },
  heroActions: {
    width: 88,
    gap: 8,
  },
  heroActionBtn: {
    minHeight: 54,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    backgroundColor: "rgba(0,0,0,0.18)",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    paddingHorizontal: 6,
  },
  heroLoginBtn: {
    minHeight: 54,
    borderRadius: 16,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  heroActionPressed: {
    opacity: 0.82,
    transform: [{ scale: 0.97 }],
  },
  heroActionLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
    color: "#FFFFFF",
  },
  heroLoginLabel: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
    color: GOPAY.heroTop,
  },
  heroPillGrid: {
    marginTop: 16,
    flexDirection: "row",
    gap: 10,
  },
  heroPill: {
    flex: 1,
    minHeight: 40,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    backgroundColor: "rgba(0,0,0,0.18)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    gap: 6,
  },
  heroPillLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minWidth: 0,
  },
  heroPillText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    color: "#FFFFFF",
    flexShrink: 1,
  },
  sheet: {
    marginTop: -18,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    backgroundColor: GOPAY.bg,
    paddingHorizontal: 14,
    paddingTop: 16,
    gap: 14,
  },
  panel: {
    borderRadius: 22,
    backgroundColor: GOPAY.panel,
    borderWidth: 1,
    borderColor: GOPAY.line,
    borderTopColor: GOPAY.rimTop,
    paddingHorizontal: 10,
    paddingVertical: 16,
  },
  grid4: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: 16,
  },
  gridCell: {
    width: "25%",
    alignItems: "center",
    paddingHorizontal: 3,
  },
  cellPressed: {
    transform: [{ scale: 0.95 }],
    opacity: 0.88,
  },
  iconSquircle: {
    position: "relative",
    width: 58,
    height: 58,
    borderRadius: 18,
    backgroundColor: GOPAY.card,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)",
    borderTopColor: "rgba(255,255,255,0.1)",
    alignItems: "center",
    justifyContent: "center",
  },
  iconDisabled: {
    opacity: 0.44,
  },
  gridLabel: {
    marginTop: 8,
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    lineHeight: 14.5,
    textAlign: "center",
    color: GOPAY.text,
  },
  gridLabelMuted: {
    color: GOPAY.muted,
  },
  quickRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 6,
  },
  quickCell: {
    flex: 1,
    alignItems: "center",
    gap: 7,
  },
  avatarCircle: {
    position: "relative",
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: GOPAY.avatarBg,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitial: {
    fontFamily: FONTS.displayBold,
    fontSize: 18,
    color: "#FFFFFF",
  },
  avatarDigits: {
    fontFamily: FONTS.monoSemi,
    fontSize: 13,
    color: "#FFFFFF",
  },
  cornerBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    borderWidth: 2,
    borderColor: GOPAY.panel,
  },
  quickLabel: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    color: GOPAY.muted,
    textAlign: "center",
  },
  quickLabelMono: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: GOPAY.muted,
    textAlign: "center",
  },
  dealsSection: {
    paddingTop: 4,
  },
  dealsHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
    marginBottom: 10,
  },
  dealsTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 17,
    color: GOPAY.text,
    letterSpacing: -0.2,
  },
  dealsMore: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
    color: GOPAY.goText,
  },
  dealsTrack: {
    gap: 10,
    paddingBottom: 6,
  },
  dealCard: {
    width: 222,
    borderRadius: 20,
    backgroundColor: GOPAY.panel,
    borderWidth: 1,
    borderColor: GOPAY.line,
    borderTopColor: GOPAY.rimTop,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  dealBody: {
    flex: 1,
    minWidth: 0,
  },
  dealSaving: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
    color: GOPAY.goText,
  },
  dealName: {
    marginTop: 2,
    fontFamily: FONTS.displayBold,
    fontSize: 14,
    color: GOPAY.text,
  },
  dealPriceRow: {
    marginTop: 5,
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
  },
  dealPrice: {
    fontFamily: FONTS.displayBold,
    fontSize: 14,
    color: GOPAY.dealGold,
  },
  dealStrike: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: GOPAY.muted,
    textDecorationLine: "line-through",
  },
  errorBanner: {
    borderRadius: 18,
    backgroundColor: GOPAY.panel,
    borderWidth: 1,
    borderColor: "rgba(239,68,68,0.35)",
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  errorBannerText: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    lineHeight: 16.5,
    color: GOPAY.text,
  },
  errorRetryBtn: {
    borderRadius: 999,
    backgroundColor: GOPAY.go,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  errorRetryText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
    color: "#FFFFFF",
  },
});
