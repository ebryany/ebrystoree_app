import React, { useMemo, useState } from "react";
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
  ArrowLeft,
  ChevronRight,
  Eye,
  EyeOff,
  HelpCircle,
  PlusCircle,
  ShieldCheck,
  Store,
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
import { FONTS, TYPOGRAPHY } from "../../theme/tokens";
import { iosGlassStyle } from "../../theme/glass";
import { TerasMark } from "../BrandMarks";
import {
  OperatorBadge,
  PpobFeatureIcon,
  PpobIconRibbon,
  PpobSunburstBackdrop,
  type PpobIconKey,
} from "./PpobIcons";
import { computeMobilePpobPricing, usePpobTheme } from "./ppobTheme";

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
  onBack?: () => void;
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
 * Layar Beranda TerasPPOB selaras dengan bahasa visual Teras Sosial:
 * Obsidian Vault Hero beraksen kaca frosted iOS di atas, dipadukan sheet bersih Light/Dark
 * sambil mempertahankan 100% seluruh section, card, ikon 3D, shortcut bulat, dan promo.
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
  onBack,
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
  const { palette, shadows } = usePpobTheme();
  const heroGlass = useMemo(() => iosGlassStyle(true, "floatingDark"), []);
  const [hideBalance, setHideBalance] = useState(false);

  return (
    <ScrollView
      style={[styles.scroll, { backgroundColor: palette.bg }]}
      contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 104 }}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={palette.text}
          colors={[palette.primary]}
        />
      }
    >
      {/* Obsidian Vault Hero mengalir tepat di bawah Navbar Teras */}
      <View style={[styles.hero, { paddingTop: 18, backgroundColor: palette.heroTop }]}>
        <PpobSunburstBackdrop />

        {/* Bar Atas: Back + Logo T TerasPPOB + Status Pill + Bantuan Bulat */}
        <View style={styles.heroTopRow}>
          <View style={styles.brandRow}>
            {onBack ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Kembali ke Teras"
                onPress={onBack}
                hitSlop={6}
                style={({ pressed }) => [styles.heroCircleBtn, heroGlass, pressed && styles.pressed]}
              >
                <ArrowLeft size={17} color="#FFFFFF" strokeWidth={2.2} />
              </Pressable>
            ) : null}

            <View style={styles.brandIconBox}>
              <TerasMark size={15} color="#111418" />
            </View>
            <Text style={styles.brandWordmark}>TerasPPOB</Text>

            <View
              style={[
                styles.statusPill,
                heroGlass,
                !serviceActive && !loading && styles.statusPillWarn,
              ]}
            >
              <ShieldCheck size={12.5} color="#FFFFFF" strokeWidth={2.2} />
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
            style={({ pressed }) => [styles.heroCircleBtn, heroGlass, pressed && styles.pressed]}
          >
            <HelpCircle size={17} color="#FFFFFF" strokeWidth={2} />
          </Pressable>
        </View>

        {/* Baris Utama: Saldo di kiri + 2 tombol frosted glass di kanan */}
        <View style={styles.heroMainRow}>
          <View style={styles.heroLeft}>
            {isLoggedIn ? (
              <>
                <View style={styles.balanceLine}>
                  <Text style={styles.balanceRp}>Rp</Text>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[styles.balanceAmount, TYPOGRAPHY.tabular]}
                  >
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
                      <EyeOff size={18} color="rgba(255,255,255,0.86)" />
                    ) : (
                      <Eye size={18} color="rgba(255,255,255,0.86)" />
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
                <Zap size={11} color="#111418" fill="#111418" />
              </View>
              <Text numberOfLines={1} style={styles.announceText}>
                SN &amp; Token masuk otomatis ke WA
              </Text>
              <ChevronRight size={14} color="rgba(255,255,255,0.75)" />
            </Pressable>
          </View>

          <View style={styles.heroActions}>
            {isLoggedIn ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  onPress={onOpenTopup}
                  style={({ pressed }) => [
                    styles.heroPrimaryActionBtn,
                    pressed && styles.heroActionPressed,
                  ]}
                >
                  <PlusCircle size={18} color="#111418" strokeWidth={2.15} />
                  <Text style={styles.heroPrimaryActionLabel}>Top up</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={onGoHistory}
                  style={({ pressed }) => [
                    styles.heroActionBtn,
                    heroGlass,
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
                    styles.heroPrimaryActionBtn,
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
                    heroGlass,
                    pressed && styles.heroActionPressed,
                  ]}
                >
                  <Text style={styles.heroActionLabel}>Semua fitur</Text>
                </Pressable>
              </>
            )}
          </View>
        </View>

        {/* 2 Pil Kaca Bawah Hero Seimbang */}
        <View style={styles.heroPillGrid}>
          <Pressable
            onPress={() => onOpenGroup("pln")}
            style={({ pressed }) => [styles.heroPill, heroGlass, pressed && styles.heroActionPressed]}
          >
            <View style={styles.heroPillLeft}>
              <ShieldCheck size={14.5} color="#FFFFFF" strokeWidth={2.1} />
              <Text numberOfLines={1} style={styles.heroPillText}>
                Token PLN 24 Jam
              </Text>
            </View>
            <ChevronRight size={14} color="rgba(255,255,255,0.72)" />
          </Pressable>

          <Pressable
            onPress={onGoStore}
            style={({ pressed }) => [styles.heroPill, heroGlass, pressed && styles.heroActionPressed]}
          >
            <View style={styles.heroPillLeft}>
              <Store size={14.5} color="#FFFFFF" strokeWidth={2.1} />
              <Text numberOfLines={1} style={styles.heroPillText}>
                Ke Ebrystore
              </Text>
            </View>
            <ChevronRight size={14} color="rgba(255,255,255,0.72)" />
          </Pressable>
        </View>
      </View>

      {/* Sheet Melengkung Menumpuk Hero (Adaptif Light/Dark Teras Sosial) */}
      <View
        style={[
          styles.sheet,
          shadows.sheetUp,
          { backgroundColor: palette.bg },
        ]}
      >
        {catalogError ? (
          <View
            style={[
              styles.errorBanner,
              shadows.tile,
              {
                backgroundColor: palette.panel,
                borderColor: palette.danger,
              },
            ]}
          >
            <Text style={[styles.errorBannerText, { color: palette.text }]}>
              Katalog belum termuat. Periksa koneksi lalu coba lagi.
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={onRefresh}
              style={({ pressed }) => [
                styles.errorRetryBtn,
                { backgroundColor: palette.primary },
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.errorRetryText, { color: palette.primaryFg }]}>Muat ulang</Text>
            </Pressable>
          </View>
        ) : null}

        {/* Panel 1: Grid Fitur 4x2 */}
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
                      shadows.tile,
                      {
                        backgroundColor: palette.card,
                        borderColor: palette.line,
                        borderTopColor: palette.rimTop,
                      },
                      disabled && styles.iconDisabled,
                    ]}
                  >
                    <PpobFeatureIcon kind={entry.icon} size={36} />
                    {hasDeal ? <PpobIconRibbon label="HEMAT" /> : null}
                  </View>
                  <Text
                    numberOfLines={2}
                    style={[
                      styles.gridLabel,
                      { color: disabled ? palette.muted : palette.text },
                    ]}
                  >
                    {entry.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Panel 2: 4 Shortcut Bulat Ber-Sub-Badge Operator */}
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
                      <View
                        style={[
                          styles.avatarCircle,
                          shadows.tile,
                          {
                            backgroundColor: palette.avatarBg,
                            borderColor: palette.line,
                          },
                        ]}
                      >
                        <Text style={[styles.avatarDigits, { color: palette.avatarFg }]}>
                          {item.value.slice(-4)}
                        </Text>
                        <OperatorBadge
                          brand={item.brand}
                          size={22}
                          style={[styles.cornerBadge, { borderColor: palette.panel }]}
                        />
                      </View>
                      <Text
                        numberOfLines={1}
                        style={[styles.quickLabelMono, { color: palette.muted }]}
                      >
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
                    <View
                      style={[
                        styles.avatarCircle,
                        shadows.tile,
                        {
                          backgroundColor: palette.avatarBg,
                          borderColor: palette.line,
                        },
                      ]}
                    >
                      <Text style={[styles.avatarInitial, { color: palette.avatarFg }]}>
                        {q.label.charAt(0)}
                      </Text>
                      <OperatorBadge
                        brand={q.brand}
                        size={22}
                        style={[styles.cornerBadge, { borderColor: palette.panel }]}
                      />
                    </View>
                    <Text numberOfLines={1} style={[styles.quickLabel, { color: palette.muted }]}>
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
              <Text style={[styles.dealsTitle, { color: palette.text }]}>Spesial buat kamu</Text>
              <Pressable onPress={() => onOpenGroup("pulsa")} hitSlop={8}>
                <Text style={[styles.dealsMore, { color: palette.text }]}>Lihat semua</Text>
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
                      shadows.card,
                      {
                        backgroundColor: palette.panel,
                        borderColor: palette.line,
                        borderTopColor: palette.rimTop,
                      },
                      pressed && styles.cellPressed,
                    ]}
                  >
                    <View style={styles.dealBody}>
                      <Text numberOfLines={1} style={[styles.dealSaving, { color: palette.success }]}>
                        Hemat {formatIDR(p.savings)}
                      </Text>
                      <Text numberOfLines={1} style={[styles.dealName, { color: palette.text }]}>
                        {deal.displayName}
                      </Text>
                      <View style={styles.dealPriceRow}>
                        <Text
                          style={[
                            styles.dealPrice,
                            TYPOGRAPHY.tabular,
                            { color: palette.text },
                          ]}
                        >
                          {formatIDR(deal.sellingPriceIdr)}
                        </Text>
                        {p.strikePrice ? (
                          <Text
                            style={[
                              styles.dealStrike,
                              TYPOGRAPHY.tabular,
                              { color: palette.muted },
                            ]}
                          >
                            {formatIDR(p.strikePrice)}
                          </Text>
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
    gap: 8,
    minWidth: 0,
  },
  heroCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  brandIconBox: {
    width: 24,
    height: 24,
    borderRadius: 7,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  brandWordmark: {
    fontFamily: FONTS.displayBold,
    fontSize: 17,
    color: "#FFFFFF",
    letterSpacing: -0.35,
  },
  statusPill: {
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusPillWarn: {
    borderColor: "rgba(245,184,65,0.65)",
  },
  statusPillText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11,
    color: "#FFFFFF",
    flexShrink: 1,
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
    color: "rgba(255,255,255,0.84)",
    alignSelf: "flex-start",
    marginTop: 5,
  },
  balanceAmount: {
    fontFamily: FONTS.displayExtra,
    fontSize: 33,
    lineHeight: 37,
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
    color: "rgba(255,255,255,0.72)",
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
    color: "rgba(255,255,255,0.78)",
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
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  announceText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    color: "rgba(255,255,255,0.94)",
    flexShrink: 1,
  },
  heroActions: {
    width: 88,
    gap: 8,
  },
  heroPrimaryActionBtn: {
    minHeight: 54,
    borderRadius: 16,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    paddingHorizontal: 6,
  },
  heroPrimaryActionLabel: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
    color: "#111418",
  },
  heroActionBtn: {
    minHeight: 54,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    paddingHorizontal: 6,
  },
  heroActionPressed: {
    opacity: 0.84,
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
    color: "#111418",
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
    paddingHorizontal: 14,
    paddingTop: 16,
    gap: 14,
  },
  panel: {
    borderRadius: 22,
    borderWidth: 1,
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
    borderWidth: 1,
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
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitial: {
    fontFamily: FONTS.displayBold,
    fontSize: 18,
  },
  avatarDigits: {
    fontFamily: FONTS.monoSemi,
    fontSize: 13,
  },
  cornerBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    borderWidth: 2,
  },
  quickLabel: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    textAlign: "center",
  },
  quickLabelMono: {
    fontFamily: FONTS.mono,
    fontSize: 11,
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
    letterSpacing: -0.25,
  },
  dealsMore: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  dealsTrack: {
    gap: 10,
    paddingBottom: 6,
  },
  dealCard: {
    width: 226,
    borderRadius: 20,
    borderWidth: 1,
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
  },
  dealName: {
    marginTop: 2,
    fontFamily: FONTS.displayBold,
    fontSize: 14,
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
  },
  dealStrike: {
    fontFamily: FONTS.body,
    fontSize: 11,
    textDecorationLine: "line-through",
  },
  errorBanner: {
    borderRadius: 18,
    borderWidth: 1,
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
  },
  errorRetryBtn: {
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  errorRetryText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
});
