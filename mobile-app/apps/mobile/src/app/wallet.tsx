import React, { useMemo, useState } from "react";
import {
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from "react-native-svg";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  Clock,
  Download,
  Eye,
  EyeOff,
  Plus,
  ReceiptText,
  ShieldCheck,
  Smartphone,
} from "lucide-react-native";
import { formatIDR, type PendingTopupDTO } from "@ebrystore/shared";

import { apiRequest } from "../services/api";
import { hapticLight, hapticTick } from "../services/haptics";
import { useSessionStore } from "../store/sessionStore";
import { useTheme } from "../theme/ThemeProvider";
import { iosGlassStyle } from "../theme/glass";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { TerasMark } from "../components/BrandMarks";
import { TerasTopNavbar } from "../components/FacebookTopShell";
import { PublicBottomNav } from "../components/PublicBottomNav";
import { openTopupSheet } from "../components/TopupBottomSheet";
import { EmptyState, ErrorState, WalletHeroSkeleton } from "../components/States";
import { flashCheckPill } from "../components/FeedbackHost";

type WalletEntry = {
  id: string;
  amount: number;
  entryType: string;
  description: string;
  createdAt: string;
};

type LedgerFilter = "all" | "in" | "out";

function formatEntryTypeLabel(raw: string, amount: number): string {
  const k = raw.toLowerCase();
  if (k.includes("topup") || k.includes("deposit")) return "Isi Saldo";
  if (k.includes("refund")) return "Refund";
  if (k.includes("admin") || k.includes("adjust")) return "Penyesuaian";
  if (k.includes("bonus") || k.includes("cashback")) return "Bonus";
  if (k.includes("order") || k.includes("checkout") || k.includes("purchase") || k.includes("ppob")) {
    return "Pembayaran";
  }
  return amount >= 0 ? "Saldo Masuk" : "Saldo Keluar";
}

function formatDateGroupLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Riwayat";
  const now = new Date();
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

  if (sameDay(d, now)) return "Hari ini";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, yesterday)) return "Kemarin";

  return d.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: d.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

function formatTimeWib(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Halaman Dompet Ebrystore (`/wallet`) bergaya Apple Wallet / iOS 18 Glassmorphism:
 * - Header menggunakan `<TerasTopNavbar />` + navigasi bawah `<PublicBottomNav />`.
 * - Kartu Saldo Frosted Glass berlapis di atas kanvas atmosfer obsidian-silver dengan
 *   toggle sembunyikan saldo, ringkasan masuk/keluar nyata, dan CTA Isi Saldo kontras tinggi.
 * - 4 pintasan cepat bergaya iOS Control Center + banner top-up aktif + riwayat mutasi
 *   terkelompok per tanggal dengan segmented filter (`Semua` · `Masuk` · `Keluar`).
 */
export default function WalletScreen() {
  const { colors, isDark } = useTheme();
  const userName = useSessionStore((s) => s.bootstrap?.user.fullName?.trim() || null);

  const [hideBalance, setHideBalance] = useState(false);
  const [filter, setFilter] = useState<LedgerFilter>("all");

  const cardGlass = useMemo(() => iosGlassStyle(isDark, "card"), [isDark]);
  const frostedHeroStyle = useMemo<ViewStyle>(() => {
    const isWeb = Platform.OS === "web";
    return {
      backgroundColor: isDark ? "rgba(255, 255, 255, 0.08)" : "rgba(255, 255, 255, 0.13)",
      borderWidth: 1,
      borderColor: isDark ? "rgba(255, 255, 255, 0.20)" : "rgba(255, 255, 255, 0.30)",
      ...(isWeb
        ? ({
            backdropFilter: "blur(26px) saturate(190%)",
            WebkitBackdropFilter: "blur(26px) saturate(190%)",
            boxShadow:
              "inset 0 1px 0 rgba(255, 255, 255, 0.42), inset 0 -1px 0 rgba(255, 255, 255, 0.08), 0 18px 40px rgba(8, 11, 18, 0.28)",
          } as unknown as ViewStyle)
        : {}),
    };
  }, [isDark]);

  const walletQ = useQuery({
    queryKey: ["buyer-wallet"],
    queryFn: async () =>
      (
        await apiRequest<{
          balance: number;
          entries: WalletEntry[];
        }>("/v1/me/wallet")
      ).data,
  });

  const pendingQ = useQuery({
    queryKey: ["pending-topup"],
    queryFn: async () =>
      (await apiRequest<PendingTopupDTO | null>("/v1/payments/topup/pending")).data,
  });

  const pending = pendingQ.data;
  const entries = useMemo(() => walletQ.data?.entries ?? [], [walletQ.data?.entries]);

  const cashflow = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    for (const e of entries) {
      if (e.amount >= 0) totalIn += e.amount;
      else totalOut += Math.abs(e.amount);
    }
    return { totalIn, totalOut };
  }, [entries]);

  const filteredEntries = useMemo(() => {
    if (filter === "in") return entries.filter((e) => e.amount >= 0);
    if (filter === "out") return entries.filter((e) => e.amount < 0);
    return entries;
  }, [entries, filter]);

  const groupedEntries = useMemo(() => {
    const map = new Map<string, WalletEntry[]>();
    for (const item of filteredEntries) {
      const key = formatDateGroupLabel(item.createdAt);
      const list = map.get(key);
      if (list) list.push(item);
      else map.set(key, [item]);
    }
    return Array.from(map.entries());
  }, [filteredEntries]);

  const canvasBg = isDark ? "#090A0D" : "#F2F3F7";
  const segmentBg = isDark ? "rgba(255, 255, 255, 0.08)" : "rgba(17, 20, 24, 0.06)";
  const segmentActiveBg = isDark ? "#1C1F26" : "#FFFFFF";

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <TerasTopNavbar />

      <ScrollView
        style={{ flex: 1, backgroundColor: canvasBg }}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={walletQ.isRefetching || pendingQ.isRefetching}
            onRefresh={() => {
              void walletQ.refetch();
              void pendingQ.refetch();
              flashCheckPill("Saldo & mutasi diperbarui");
            }}
            tintColor={colors.foreground}
            colors={[colors.foreground]}
          />
        }
      >
        {/* Editorial iOS Large Header Row */}
        <View style={styles.pageHead}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text style={[styles.pageTitle, { color: colors.foreground }]}>Dompet</Text>
            <Text style={[styles.pageSub, { color: colors.mutedForeground }]} numberOfLines={1}>
              {userName ? `${userName} · Saldo Ebrystore` : "Saldo Ebrystore · Instan & Bebas Hangus"}
            </Text>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Isi saldo Ebrystore"
            onPress={() => {
              hapticLight();
              openTopupSheet();
            }}
            style={({ pressed }) => [
              styles.headerTopupBtn,
              {
                backgroundColor: colors.primary,
                opacity: pressed ? 0.86 : 1,
                transform: [{ scale: pressed ? 0.97 : 1 }],
              },
            ]}
          >
            <Plus size={14} color={colors.primaryForeground} strokeWidth={2.7} />
            <Text style={[styles.headerTopupText, { color: colors.primaryForeground }]}>
              Isi Saldo
            </Text>
          </Pressable>
        </View>

        {walletQ.isPending ? (
          <View style={{ paddingHorizontal: 14 }}>
            <WalletHeroSkeleton />
          </View>
        ) : walletQ.isError || !walletQ.data ? (
          <View style={{ padding: SPACING.block }}>
            <ErrorState onRetry={() => void walletQ.refetch()} />
          </View>
        ) : (
          <View style={styles.bodyStack}>
            {/* 1. HERO BALANCE CARD: iOS 18 LIQUID GLASSMORPHISM */}
            <View style={styles.heroStageOuter}>
              {/* Layer Belakang: Kanvas Atmosfer Obsidian-Titanium untuk Efek Blur Kaca Nyata */}
              <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                <Svg width="100%" height="100%" viewBox="0 0 380 232" preserveAspectRatio="xMidYMid slice">
                  <Defs>
                    <LinearGradient id="walletBaseGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <Stop offset="0%" stopColor={isDark ? "#0E1117" : "#151922"} />
                      <Stop offset="52%" stopColor={isDark ? "#171C26" : "#1E2533"} />
                      <Stop offset="100%" stopColor={isDark ? "#111621" : "#121722"} />
                    </LinearGradient>
                    <RadialGradient id="walletOrbCool" cx="84%" cy="18%" r="58%">
                      <Stop offset="0%" stopColor="#7DD3FC" stopOpacity={isDark ? "0.38" : "0.48"} />
                      <Stop offset="55%" stopColor="#38BDF8" stopOpacity={isDark ? "0.14" : "0.18"} />
                      <Stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
                    </RadialGradient>
                    <RadialGradient id="walletOrbSilver" cx="14%" cy="90%" r="62%">
                      <Stop offset="0%" stopColor="#E2E8F0" stopOpacity={isDark ? "0.24" : "0.32"} />
                      <Stop offset="55%" stopColor="#94A3B8" stopOpacity="0.1" />
                      <Stop offset="100%" stopColor="#94A3B8" stopOpacity="0" />
                    </RadialGradient>
                    <LinearGradient id="walletGlassSheen" x1="0%" y1="0%" x2="100%" y2="70%">
                      <Stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.22" />
                      <Stop offset="38%" stopColor="#FFFFFF" stopOpacity="0.04" />
                      <Stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
                    </LinearGradient>
                  </Defs>
                  <Rect x="0" y="0" width="380" height="232" fill="url(#walletBaseGrad)" />
                  <Circle cx="322" cy="40" r="138" fill="url(#walletOrbCool)" />
                  <Circle cx="52" cy="212" r="145" fill="url(#walletOrbSilver)" />
                  <Rect x="0" y="0" width="380" height="232" fill="url(#walletGlassSheen)" />
                </Svg>
              </View>

              {/* Layer Depan: Kartu Kaca Frosted iOS 18 */}
              <View style={[styles.glassBalanceCard, frostedHeroStyle]}>
                {/* Top Bar Kartu */}
                <View style={styles.glassTopRow}>
                  <View style={styles.glassBrandLockup}>
                    <View style={styles.glassBrandOrb}>
                      <TerasMark size={16} color="#FFFFFF" />
                    </View>
                    <View style={{ gap: 1 }}>
                      <Text style={styles.glassKicker}>EBRYSTORE WALLET</Text>
                      <Text style={styles.glassSubBrand}>Saldo Aktif</Text>
                    </View>
                  </View>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={hideBalance ? "Tampilkan saldo" : "Sembunyikan saldo"}
                    onPress={() => {
                      hapticTick();
                      setHideBalance((prev) => !prev);
                    }}
                    hitSlop={8}
                    style={({ pressed }) => [
                      styles.glassEyeBtn,
                      pressed && { opacity: 0.72, transform: [{ scale: 0.94 }] },
                    ]}
                  >
                    {hideBalance ? (
                      <EyeOff size={16} color="rgba(255,255,255,0.9)" />
                    ) : (
                      <Eye size={16} color="rgba(255,255,255,0.9)" />
                    )}
                  </Pressable>
                </View>

                {/* Nominal Saldo Hero */}
                <View style={styles.glassAmountBlock}>
                  <Text
                    style={[styles.glassHeroAmount, TYPOGRAPHY.tabular]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                  >
                    {hideBalance ? "Rp •••••••" : formatIDR(walletQ.data.balance)}
                  </Text>
                  <View style={styles.glassTrustPill}>
                    <ShieldCheck size={12} color="rgba(255,255,255,0.88)" />
                    <Text style={styles.glassTrustText}>
                      Checkout instan Marketplace &amp; TerasPPOB
                    </Text>
                  </View>
                </View>

                <View style={styles.glassHairline} />

                {/* Footer Kartu: Arus Kas Nyata + Tombol Isi Saldo */}
                <View style={styles.glassFooterRow}>
                  <View style={styles.glassMetricsRow}>
                    <View style={styles.glassMetricCol}>
                      <Text style={styles.glassMetricLabel}>Masuk</Text>
                      <Text
                        style={[styles.glassMetricVal, TYPOGRAPHY.tabular]}
                        numberOfLines={1}
                      >
                        {hideBalance ? "••••" : formatIDR(cashflow.totalIn)}
                      </Text>
                    </View>

                    <View style={styles.glassMetricDivider} />

                    <View style={styles.glassMetricCol}>
                      <Text style={styles.glassMetricLabel}>Keluar</Text>
                      <Text
                        style={[styles.glassMetricVal, TYPOGRAPHY.tabular]}
                        numberOfLines={1}
                      >
                        {hideBalance ? "••••" : formatIDR(cashflow.totalOut)}
                      </Text>
                    </View>
                  </View>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Isi saldo sekarang"
                    onPress={() => {
                      hapticLight();
                      openTopupSheet();
                    }}
                    style={({ pressed }) => [
                      styles.glassPrimaryCta,
                      pressed && { opacity: 0.88, transform: [{ scale: 0.96 }] },
                    ]}
                  >
                    <Plus size={14} color="#111418" strokeWidth={2.7} />
                    <Text style={styles.glassPrimaryCtaText}>Top Up</Text>
                  </Pressable>
                </View>
              </View>
            </View>

            {/* 2. KARTU ISI SALDO AKTIF (JIKA ADA PENDING TOP-UP) */}
            {pending ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  hapticLight();
                  openTopupSheet();
                }}
                style={({ pressed }) => [
                  styles.pendingGlassCard,
                  cardGlass,
                  pressed && { opacity: 0.86, transform: [{ scale: 0.99 }] },
                ]}
              >
                <View
                  style={[
                    styles.pendingOrb,
                    { backgroundColor: isDark ? "rgba(245,158,11,0.18)" : "rgba(245,158,11,0.14)" },
                  ]}
                >
                  <Clock size={18} color={colors.warningText} strokeWidth={2.2} />
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <View style={styles.pendingTopLine}>
                    <Text
                      style={[styles.pendingTitle, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                      numberOfLines={1}
                    >
                      Top Up Aktif · {formatIDR(pending.amount)}
                    </Text>
                  </View>
                  <Text style={[styles.pendingSub, { color: colors.mutedForeground }]} numberOfLines={1}>
                    {pending.proofSubmitted
                      ? "Bukti terkirim · menunggu verifikasi tim keuangan"
                      : pending.provider === "manual"
                        ? `Transfer ke ${pending.method?.name ?? "rekening tujuan"}`
                        : "Ketuk untuk lanjut scan QRIS otomatis"}
                  </Text>
                </View>
                <View style={[styles.resumePill, { backgroundColor: colors.primary }]}>
                  <Text style={[styles.resumePillText, { color: colors.primaryForeground }]}>
                    Lanjut
                  </Text>
                  <ChevronRight size={13} color={colors.primaryForeground} strokeWidth={2.6} />
                </View>
              </Pressable>
            ) : null}

            {/* 3. BARIS 4 PINTASAN CEPAT: iOS FROSTED CONTROL STRIP */}
            <View style={[styles.quickStrip, cardGlass]}>
              <WalletQuickTile
                icon={<Plus size={19} color={colors.foreground} strokeWidth={2.3} />}
                label="Isi Saldo"
                onPress={openTopupSheet}
              />
              <WalletQuickTile
                icon={<Smartphone size={19} color={colors.foreground} strokeWidth={2.0} />}
                label="TerasPPOB"
                onPress={() => router.push("/terasppob" as never)}
              />
              <WalletQuickTile
                icon={<ReceiptText size={19} color={colors.foreground} strokeWidth={2.0} />}
                label="Pesanan"
                onPress={() => router.push("/(buyer)/orders" as never)}
              />
              <WalletQuickTile
                icon={<Download size={19} color={colors.foreground} strokeWidth={2.0} />}
                label="Pustaka"
                onPress={() => router.push("/(buyer)/orders?tab=entitlements" as never)}
              />
            </View>

            {/* 4. RIWAYAT MUTASI: iOS SEGMENTED CONTROL + INSET GROUPED PER TANGGAL */}
            <View style={styles.ledgerSection}>
              <View style={styles.ledgerHeaderRow}>
                <Text style={[styles.ledgerHeading, { color: colors.foreground }]}>
                  Riwayat Mutasi
                </Text>
                <Text
                  style={[styles.ledgerCount, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}
                >
                  {filteredEntries.length} transaksi
                </Text>
              </View>

              {/* iOS Segmented Filter */}
              <View style={[styles.segmentTrack, { backgroundColor: segmentBg }]}>
                {(
                  [
                    { key: "all", label: "Semua" },
                    { key: "in", label: "Masuk" },
                    { key: "out", label: "Keluar" },
                  ] as const
                ).map((tab) => {
                  const active = filter === tab.key;
                  return (
                    <Pressable
                      key={tab.key}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                      onPress={() => {
                        if (!active) hapticTick();
                        setFilter(tab.key);
                      }}
                      style={[
                        styles.segmentTab,
                        active && [
                          styles.segmentTabActive,
                          {
                            backgroundColor: segmentActiveBg,
                            borderColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.04)",
                          },
                        ],
                      ]}
                    >
                      <Text
                        style={[
                          styles.segmentLabel,
                          {
                            color: active ? colors.foreground : colors.mutedForeground,
                            fontFamily: active ? FONTS.bodyBold : FONTS.bodyMedium,
                          },
                        ]}
                      >
                        {tab.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {filteredEntries.length === 0 ? (
                <View style={[styles.emptyCard, cardGlass]}>
                  <EmptyState
                    title={
                      entries.length === 0
                        ? "Belum ada transaksi saldo"
                        : filter === "in"
                          ? "Belum ada saldo masuk"
                          : "Belum ada pemakaian saldo"
                    }
                    description={
                      entries.length === 0
                        ? "Isi saldo lewat QRIS Instan atau Transfer Manual untuk checkout 1 ketukan di Marketplace & TerasPPOB."
                        : "Riwayat mutasi sesuai filter ini akan muncul otomatis setelah transaksi tercatat."
                    }
                    actionLabel={entries.length === 0 ? "Isi saldo sekarang" : undefined}
                    onAction={entries.length === 0 ? openTopupSheet : undefined}
                  />
                </View>
              ) : (
                <View style={styles.dateGroupsWrap}>
                  {groupedEntries.map(([dateLabel, dayEntries]) => (
                    <View key={dateLabel} style={styles.dateGroupBlock}>
                      <Text style={[styles.dateGroupKicker, { color: colors.mutedForeground }]}>
                        {dateLabel.toUpperCase()}
                      </Text>
                      <View style={[styles.insetGroupCard, cardGlass]}>
                        {dayEntries.map((entry, idx) => {
                          const isCredit = entry.amount >= 0;
                          const isLast = idx === dayEntries.length - 1;
                          const typeTag = formatEntryTypeLabel(entry.entryType, entry.amount);
                          const timeStr = formatTimeWib(entry.createdAt);
                          return (
                            <View key={entry.id}>
                              <View style={styles.txRow}>
                                <View
                                  style={[
                                    styles.txIconOrb,
                                    {
                                      backgroundColor: isCredit
                                        ? isDark
                                          ? "rgba(16, 185, 129, 0.16)"
                                          : "rgba(11, 97, 88, 0.10)"
                                        : isDark
                                          ? "rgba(255, 255, 255, 0.08)"
                                          : "rgba(17, 20, 24, 0.06)",
                                    },
                                  ]}
                                >
                                  {isCredit ? (
                                    <ArrowDownLeft
                                      size={16.5}
                                      color={colors.successText}
                                      strokeWidth={2.2}
                                    />
                                  ) : (
                                    <ArrowUpRight
                                      size={16.5}
                                      color={colors.foreground}
                                      strokeWidth={2.2}
                                    />
                                  )}
                                </View>

                                <View style={styles.txCopyCol}>
                                  <Text
                                    style={[styles.txTitle, { color: colors.foreground }]}
                                    numberOfLines={2}
                                  >
                                    {entry.description || typeTag}
                                  </Text>
                                  <View style={styles.txMetaLine}>
                                    <Text style={[styles.txMetaText, { color: colors.mutedForeground }]}>
                                      {typeTag}
                                      {timeStr ? ` · ${timeStr}` : ""}
                                    </Text>
                                  </View>
                                </View>

                                <Text
                                  style={[
                                    styles.txAmount,
                                    TYPOGRAPHY.tabular,
                                    {
                                      color: isCredit ? colors.successText : colors.foreground,
                                    },
                                  ]}
                                >
                                  {hideBalance
                                    ? "••••"
                                    : `${isCredit ? "+" : "-"}${formatIDR(Math.abs(entry.amount))}`}
                                </Text>
                              </View>
                              {!isLast ? (
                                <View
                                  style={[styles.txDivider, { backgroundColor: colors.border }]}
                                />
                              ) : null}
                            </View>
                          );
                        })}
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>
          </View>
        )}
      </ScrollView>

      <PublicBottomNav active="none" />
    </SafeAreaView>
  );
}

function WalletQuickTile({
  icon,
  label,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  onPress: () => void;
}) {
  const { colors, isDark } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        hapticTick();
        onPress();
      }}
      style={({ pressed }) => [
        styles.quickTile,
        pressed && { opacity: 0.76, transform: [{ scale: 0.95 }] },
      ]}
    >
      <View
        style={[
          styles.quickTileSquircle,
          {
            backgroundColor: isDark ? "rgba(255, 255, 255, 0.08)" : "rgba(17, 20, 24, 0.055)",
            borderColor: isDark ? "rgba(255, 255, 255, 0.10)" : "rgba(17, 20, 24, 0.06)",
          },
        ]}
      >
        {icon}
      </View>
      <Text style={[styles.quickTileLabel, { color: colors.foreground }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scrollContent: {
    paddingBottom: 120,
  },
  pageHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 10,
    gap: 10,
  },
  pageTitle: {
    fontFamily: FONTS.displayExtra,
    fontSize: 26,
    letterSpacing: -0.65,
  },
  pageSub: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
  },
  headerTopupBtn: {
    height: 36,
    paddingHorizontal: 13,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  headerTopupText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12.5,
  },
  bodyStack: {
    paddingHorizontal: 14,
    gap: 14,
  },
  /* Hero iOS Glassmorphism Stage */
  heroStageOuter: {
    borderRadius: 28,
    overflow: "hidden",
    padding: 8,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.22,
    shadowRadius: 28,
    elevation: 10,
  },
  glassBalanceCard: {
    borderRadius: 22,
    padding: 18,
    gap: 16,
  },
  glassTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  glassBrandLockup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  glassBrandOrb: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: "rgba(255, 255, 255, 0.14)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.24)",
    alignItems: "center",
    justifyContent: "center",
  },
  glassKicker: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10,
    letterSpacing: 1.1,
    color: "rgba(255, 255, 255, 0.66)",
  },
  glassSubBrand: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    color: "#FFFFFF",
  },
  glassEyeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(255, 255, 255, 0.12)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.20)",
    alignItems: "center",
    justifyContent: "center",
  },
  glassAmountBlock: {
    gap: 8,
  },
  glassHeroAmount: {
    fontFamily: FONTS.displayExtra,
    fontSize: 34,
    letterSpacing: -1.1,
    color: "#FFFFFF",
  },
  glassTrustPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    backgroundColor: "rgba(255, 255, 255, 0.10)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.16)",
  },
  glassTrustText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11.5,
    color: "rgba(255, 255, 255, 0.88)",
  },
  glassHairline: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255, 255, 255, 0.18)",
  },
  glassFooterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  glassMetricsRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  glassMetricCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  glassMetricLabel: {
    fontFamily: FONTS.body,
    fontSize: 10.5,
    color: "rgba(255, 255, 255, 0.62)",
  },
  glassMetricVal: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12.5,
    color: "#FFFFFF",
  },
  glassMetricDivider: {
    width: StyleSheet.hairlineWidth,
    height: 24,
    backgroundColor: "rgba(255, 255, 255, 0.20)",
  },
  glassPrimaryCta: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  glassPrimaryCtaText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12.5,
    color: "#111418",
  },
  /* Pending Top-up Glass Banner */
  pendingGlassCard: {
    borderRadius: 20,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    padding: 13,
  },
  pendingOrb: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  pendingTopLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  pendingTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
  },
  pendingSub: {
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  resumePill: {
    height: 34,
    paddingLeft: 12,
    paddingRight: 9,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  resumePillText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
  },
  /* 4 Quick Tiles */
  quickStrip: {
    borderRadius: 22,
    paddingVertical: 14,
    paddingHorizontal: 8,
    flexDirection: "row",
  },
  quickTile: {
    flex: 1,
    alignItems: "center",
    gap: 7,
  },
  quickTileSquircle: {
    width: 46,
    height: 46,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  quickTileLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
  },
  /* Ledger Section */
  ledgerSection: {
    gap: 10,
    marginTop: 2,
  },
  ledgerHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
  },
  ledgerHeading: {
    fontFamily: FONTS.displayBold,
    fontSize: 17,
    letterSpacing: -0.3,
  },
  ledgerCount: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
  },
  segmentTrack: {
    flexDirection: "row",
    padding: 3.5,
    borderRadius: 14,
    gap: 3,
  },
  segmentTab: {
    flex: 1,
    height: 34,
    borderRadius: 10.5,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentTabActive: {
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 1,
  },
  segmentLabel: {
    fontSize: 12.5,
  },
  emptyCard: {
    borderRadius: 22,
    padding: 18,
  },
  dateGroupsWrap: {
    gap: 14,
  },
  dateGroupBlock: {
    gap: 6,
  },
  dateGroupKicker: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10.5,
    letterSpacing: 0.7,
    paddingHorizontal: 6,
  },
  insetGroupCard: {
    borderRadius: 20,
    overflow: "hidden",
  },
  txRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  txIconOrb: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  txCopyCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  txTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
    lineHeight: 18.5,
  },
  txMetaLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  txMetaText: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  txAmount: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
    textAlign: "right",
  },
  txDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 64,
  },
});
