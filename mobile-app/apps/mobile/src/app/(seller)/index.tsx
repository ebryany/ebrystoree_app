import React, { useEffect, useId, useMemo, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Image } from "expo-image";
import * as Clipboard from "expo-clipboard";
import { useQuery } from "@tanstack/react-query";
import Svg, {
  Circle as SvgCircle,
  Defs,
  Line,
  LinearGradient,
  Path,
  Stop,
} from "react-native-svg";
import {
  AlertTriangle,
  ArrowUpRight,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Clock,
  Copy,
  MessageCircle,
  Package,
  Pencil,
  Plus,
  ReceiptText,
  RefreshCw,
  ShoppingBag,
  Star,
  Store,
  TrendingUp,
  Wallet,
} from "lucide-react-native";
import { formatIDR, type SellerOverviewDTO } from "@ebrystore/shared";

import { apiRequest } from "../../services/api";
import { supabase } from "../../services/supabase";
import { hapticLight, hapticTick } from "../../services/haptics";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { TerasTopNavbar } from "../../components/FacebookTopShell";
import { SellerVaultCard } from "../../components/SellerVaultCard";
import { StatusPill } from "../../components/StatusPill";
import { EmptyState, ErrorState, SellerDashboardSkeleton } from "../../components/States";
import { SignInGate } from "../../components/SignInGate";
import { flashCheckPill } from "../../components/FeedbackHost";

/**
 * Dashboard Seller Mobile bertema Modern SaaS Cockpit Monokrom Obsidian + iOS Glass:
 * - Navbar Teras Sosial di bagian atas + heartbeat kehadiran nyata `touch_store_presence`
 * - Identitas toko + bilah komando kaca (`Edit Toko`, `Salin Link`, `Segarkan`)
 * - Obsidian `SellerVaultCard`, CTA primer, Bento KPI, Kesiapan Toko, Antrean Operasional,
 *   Grafik Tren Pendapatan SVG, Aktivitas Pesanan Terbaru, dan Ringkasan Dana & Katalog.
 */
export default function SellerOverviewScreen() {
  const { colors, isDark } = useTheme();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const masked = useSessionStore((s) => s.hideSellerBalance);
  const toggleMask = useSessionStore((s) => s.toggleHideSellerBalance);

  const [queueFilter, setQueueFilter] = useState<"all" | "urgent">("all");
  const [trendRange, setTrendRange] = useState<7 | 14 | 30>(7);
  const [readinessOpen, setReadinessOpen] = useState(false);

  const areaGradId = useId();
  const hasActiveStore = bootstrap?.store?.status === "active";
  const canvasBg = isDark ? "#0A0B0E" : "#F7F8FA";
  const paperCard = useMemo(
    () => ({
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
    }),
    [colors.card, colors.border],
  );

  // Kirim heartbeat kehadiran toko nyata saat seller membuka dashboard mobile (1:1 dengan website)
  useEffect(() => {
    if (!userId || !hasActiveStore) return;
    const touch = () => {
      void (supabase as any).rpc("touch_store_presence").catch(() => {});
    };
    touch();
    const timer = setInterval(touch, 60_000);
    return () => {
      clearInterval(timer);
    };
  }, [userId, hasActiveStore]);

  const overviewQ = useQuery({
    queryKey: ["seller-overview", userId],
    queryFn: async () => (await apiRequest<SellerOverviewDTO>("/v1/seller/overview")).data,
    enabled: Boolean(userId) && hasActiveStore,
  });

  const data = overviewQ.data;

  const trendSlice = useMemo(() => {
    const raw = data?.trend ?? [];
    return raw.slice(-trendRange);
  }, [data?.trend, trendRange]);

  const periodSum = useMemo(
    () => trendSlice.reduce((acc, d) => acc + d.total, 0),
    [trendSlice],
  );
  const activeDays = useMemo(
    () => trendSlice.filter((d) => d.total > 0).length,
    [trendSlice],
  );
  const peakDay = useMemo(
    () => trendSlice.reduce((mx, d) => (d.total > mx ? d.total : mx), 0),
    [trendSlice],
  );

  // Perhitungan path AreaChart SVG (340 x 130)
  const chartGeometry = useMemo(() => {
    const W = 340;
    const H = 128;
    const padX = 8;
    const padTop = 12;
    const padBot = 10;
    const plotW = W - padX * 2;
    const plotH = H - padTop - padBot;

    if (trendSlice.length === 0) {
      return { linePath: "", areaPath: "", peakPt: null, W, H, baselineY: H - padBot };
    }

    const maxVal = Math.max(1, peakDay);
    const pts = trendSlice.map((pt, i) => {
      const ratioX = trendSlice.length === 1 ? 0.5 : i / (trendSlice.length - 1);
      const x = Number((padX + ratioX * plotW).toFixed(1));
      const y = Number((padTop + plotH - (pt.total / maxVal) * plotH).toFixed(1));
      return { x, y, total: pt.total };
    });

    const linePath = pts.map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x},${p.y}`).join(" ");
    const baselineY = padTop + plotH;
    const first = pts[0]!;
    const last = pts[pts.length - 1]!;
    const areaPath = `${linePath} L${last.x},${baselineY} L${first.x},${baselineY} Z`;
    const peakPt =
      peakDay > 0 ? pts.reduce((best, cur) => (cur.total > best.total ? cur : best), first) : null;

    return { linePath, areaPath, peakPt, W, H, baselineY };
  }, [peakDay, trendSlice]);

  if (!userId) {
    return (
      <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
        <TerasTopNavbar />
        <View style={{ flex: 1, backgroundColor: canvasBg }}>
          <SignInGate
            icon={<Store size={26} color={colors.foreground} />}
            title="Masuk ke Dashboard Seller"
            description="Masuk untuk mengelola saldo siap tarik, katalog produk digital, pesanan masuk, dan chat pembeli."
          />
        </View>
      </SafeAreaView>
    );
  }

  if (bootstrap && !hasActiveStore) {
    return (
      <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
        <TerasTopNavbar />
        <View style={{ flex: 1, backgroundColor: canvasBg, padding: 20 }}>
          <EmptyState
            icon={<Store size={24} color={colors.foreground} strokeWidth={1.8} />}
            title={
              bootstrap.store
                ? bootstrap.store.status === "pending"
                  ? "Toko menunggu verifikasi"
                  : bootstrap.store.status === "rejected"
                    ? "Pengajuan toko perlu perbaikan"
                    : bootstrap.store.status === "suspended"
                      ? "Toko ditangguhkan"
                      : "Toko belum aktif"
                : "Anda belum memiliki toko"
            }
            description={
              bootstrap.store
                ? bootstrap.store.status === "pending"
                  ? "Admin sedang meninjau profil toko Anda. Dashboard seller terbuka setelah toko disetujui."
                  : bootstrap.store.status === "rejected"
                    ? "Pengajuan toko belum dapat disetujui. Perbaiki data toko lalu ajukan ulang."
                    : bootstrap.store.status === "suspended"
                      ? "Akses dashboard seller dihentikan sementara. Lihat alasan dan langkah lanjutannya di halaman status toko."
                      : "Dashboard seller terbuka setelah toko Anda aktif."
                : "Ajukan buka toko gratis untuk mulai menjual produk digital dan layanan jasa dengan sistem rekber otomatis."
            }
            actionLabel={
              bootstrap.store
                ? bootstrap.store.status === "rejected"
                  ? "Perbaiki pengajuan toko"
                  : "Lihat status toko"
                : "Buka Toko Seller"
            }
            onAction={() => router.push("/onboarding-store")}
          />
        </View>
      </SafeAreaView>
    );
  }

  const queueItems = data
    ? [
        {
          label: "Pesanan perlu tindakan",
          val: data.queue.needDelivery,
          route: "/(seller)/orders",
          urgent: true,
          icon: (c: string) => <ReceiptText size={16} color={c} strokeWidth={2} />,
        },
        {
          label: "Pesanan jasa aktif",
          val: data.queue.activeServiceOrders,
          route: "/(seller)/orders",
          urgent: false,
          icon: (c: string) => <Briefcase size={16} color={c} strokeWidth={2} />,
        },
        {
          label: "Chat belum dijawab",
          val: data.queue.unreadChats,
          route: "/(seller)/chat",
          urgent: true,
          icon: (c: string) => <MessageCircle size={16} color={c} strokeWidth={2} />,
        },
        {
          label: "Stok menipis / habis",
          val: data.queue.lowStockAlerts,
          route: "/(seller)/catalog",
          urgent: true,
          icon: (c: string) => <Package size={16} color={c} strokeWidth={2} />,
        },
        {
          label: "Menunggu konfirmasi",
          val: data.queue.awaitingReceipt,
          route: "/(seller)/orders",
          urgent: false,
          icon: (c: string) => <Clock size={16} color={c} strokeWidth={2} />,
        },
        {
          label: "Refund aktif",
          val: data.queue.refundActive,
          route: "/(seller)/orders",
          urgent: true,
          icon: (c: string) => <AlertTriangle size={16} color={c} strokeWidth={2} />,
        },
      ]
    : [];

  const urgentTotal = queueItems.filter((i) => i.urgent).reduce((sum, i) => sum + i.val, 0);
  const visibleQueue =
    queueFilter === "urgent" ? queueItems.filter((i) => i.urgent && i.val > 0) : queueItems;
  const queuePairs = useMemo(() => {
    const pairs: Array<[(typeof visibleQueue)[number], (typeof visibleQueue)[number] | null]> = [];
    for (let i = 0; i < visibleQueue.length; i += 2) {
      pairs.push([visibleQueue[i]!, visibleQueue[i + 1] ?? null]);
    }
    return pairs;
  }, [visibleQueue]);

  const catalogPct =
    data && data.catalog.totalProducts > 0
      ? Math.min(100, Math.round((data.catalog.activeProducts / data.catalog.totalProducts) * 100))
      : 0;

  const readinessSteps = data
    ? [
        {
          label: "Lengkapi profil & deskripsi toko",
          done: Boolean(data.store.logoUrl || (data.store.description ?? "").trim().length >= 10),
          href: "/modals/seller-store-form",
        },
        {
          label: "Tayangkan produk digital atau jasa pertama",
          done: data.catalog.activeProducts > 0,
          href: "/modals/seller-product-form",
        },
        {
          label: "Bagikan kartu produk ke komunitas Teras Sosial",
          done: data.catalog.activeProducts > 0 && data.vault.soldCount > 0,
          href: "/modals/compose-thread?attach=1",
        },
        {
          label: "Selesaikan pesanan pertama pembeli",
          done: data.vault.soldCount > 0,
          href: "/(seller)/orders",
        },
      ]
    : [];
  const readinessDone = readinessSteps.filter((s) => s.done).length;
  const readinessPct =
    readinessSteps.length > 0 ? Math.round((readinessDone / readinessSteps.length) * 100) : 0;

  async function handleCopyStoreLink() {
    const slug = data?.store.slug ?? bootstrap?.store?.slug;
    if (!slug) return;
    hapticTick();
    const link = `https://app.ebrystore.my.id/toko/${slug}`;
    await Clipboard.setStringAsync(link);
    flashCheckPill("Tautan etalase disalin");
  }

  async function handleRefreshDashboard() {
    hapticTick();
    await overviewQ.refetch();
    flashCheckPill("Data toko diperbarui");
  }

  const storeInitial = (data?.store.name?.trim()[0] ?? "S").toUpperCase();

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <TerasTopNavbar />

      <ScrollView
        style={{ flex: 1, backgroundColor: canvasBg }}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={overviewQ.isRefetching}
            onRefresh={() => void handleRefreshDashboard()}
            tintColor={colors.primary}
          />
        }
      >
        {overviewQ.isPending ? (
          <SellerDashboardSkeleton />
        ) : overviewQ.isError || !data ? (
          <ErrorState
            title="Ringkasan toko belum bisa dimuat"
            onRetry={() => void overviewQ.refetch()}
          />
        ) : (
          <View style={styles.column}>
            {/* 1. SaaS Seller Command Header */}
            <View style={[styles.commandCard, paperCard]}>
              <View style={styles.commandTopRow}>
                <View style={[styles.storeAvatar, { backgroundColor: colors.primary }]}>
                  {data.store.logoUrl ? (
                    <Image
                      source={{ uri: data.store.logoUrl }}
                      style={StyleSheet.absoluteFill}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <Text style={[styles.storeAvatarText, { color: colors.primaryForeground }]}>
                      {storeInitial}
                    </Text>
                  )}
                </View>

                <View style={{ flex: 1, gap: 3 }}>
                  <View style={styles.badgeStrip}>
                    <View
                      style={[
                        styles.liveStatusPill,
                        {
                          backgroundColor:
                            urgentTotal > 0
                              ? colors.warningSoft
                              : isDark
                                ? "rgba(34, 197, 94, 0.14)"
                                : "#ECFDF5",
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.statusDot,
                          { backgroundColor: urgentTotal > 0 ? colors.warning : "#16A34A" },
                        ]}
                      />
                      <Text
                        style={[
                          styles.liveStatusText,
                          TYPOGRAPHY.tabular,
                          { color: urgentTotal > 0 ? colors.warningText : "#15803D" },
                        ]}
                      >
                        {urgentTotal > 0 ? `${urgentTotal} perlu ditindak` : "Toko siap melayani"}
                      </Text>
                    </View>

                    {data.store.resellerEnabled ? (
                      <View style={[styles.resellerPill, { backgroundColor: colors.primary }]}>
                        <Text style={[styles.resellerPillText, { color: colors.primaryForeground }]}>
                          Reseller
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  <Text style={[styles.dashboardH1, { color: colors.foreground }]} numberOfLines={1}>
                    {data.store.name}
                  </Text>
                  <Text style={[styles.storeSlug, { color: colors.mutedForeground }]} numberOfLines={1}>
                    ebrystore.my.id/toko/{data.store.slug}
                  </Text>
                </View>
              </View>

              <View style={[styles.commandActionsRow, { borderTopColor: colors.border }]}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    hapticTick();
                    router.push("/modals/seller-store-form");
                  }}
                  style={({ pressed }) => [
                    styles.cmdChipBtn,
                    { backgroundColor: colors.surface, opacity: pressed ? 0.75 : 1 },
                  ]}
                >
                  <Pencil size={13} color={colors.foreground} strokeWidth={2.1} />
                  <Text style={[styles.cmdChipText, { color: colors.foreground }]}>Edit toko</Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleCopyStoreLink()}
                  style={({ pressed }) => [
                    styles.cmdChipBtn,
                    { backgroundColor: colors.surface, opacity: pressed ? 0.75 : 1 },
                  ]}
                >
                  <Copy size={13} color={colors.foreground} strokeWidth={2.1} />
                  <Text style={[styles.cmdChipText, { color: colors.foreground }]}>Salin link</Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Segarkan ringkasan toko"
                  onPress={() => void handleRefreshDashboard()}
                  style={({ pressed }) => [
                    styles.cmdIconBtn,
                    { backgroundColor: colors.surface, opacity: pressed ? 0.7 : 1 },
                  ]}
                >
                  <RefreshCw size={14.5} color={colors.foreground} />
                </Pressable>
              </View>
            </View>

            {/* 2. Obsidian SaaS Vault Card */}
            <SellerVaultCard
              availableBalance={data.vault.availableBalance}
              heldBalance={data.vault.heldBalance}
              refundedTotal={data.vault.refundedTotal}
              masked={masked}
              onToggleMask={toggleMask}
              onWithdraw={() => router.push("/(seller)/finance")}
              onViewStorefront={
                data.store.slug ? () => router.push(`/store/${data.store.slug}`) : undefined
              }
            />

            {/* 3. Baris 2 CTA Primer Monokrom Obsidian + Glass */}
            <View style={styles.mobileQuickCtaRow}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  hapticLight();
                  router.push("/modals/seller-product-form");
                }}
                style={({ pressed }) => [
                  styles.primaryQuickCta,
                  {
                    backgroundColor: colors.primary,
                    opacity: pressed ? 0.88 : 1,
                    transform: [{ scale: pressed ? 0.98 : 1 }],
                  },
                ]}
              >
                <Plus size={16} color={colors.primaryForeground} strokeWidth={2.5} />
                <Text style={[styles.primaryQuickCtaText, { color: colors.primaryForeground }]}>
                  Tambah produk
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  hapticTick();
                  router.push("/(seller)/orders");
                }}
                style={({ pressed }) => [
                  styles.outlineQuickCta,
                  paperCard,
                  pressed && { opacity: 0.8, transform: [{ scale: 0.98 }] },
                ]}
              >
                <ReceiptText size={16} color={colors.foreground} strokeWidth={2} />
                <Text style={[styles.outlineQuickCtaText, { color: colors.foreground }]}>
                  Pesanan
                </Text>
                {data.queue.needDelivery > 0 ? (
                  <View style={[styles.ctaBadge, { backgroundColor: colors.destructive }]}>
                    <Text style={[styles.ctaBadgeText, TYPOGRAPHY.tabular]}>
                      {data.queue.needDelivery}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            </View>

            {/* 4. Bento KPI Metrik Utama */}
            <View style={styles.twoCol}>
              <View style={[styles.metricCard, paperCard]}>
                <View style={styles.metricHeadRow}>
                  <View style={[styles.metricIcon, { backgroundColor: colors.surface }]}>
                    <ShoppingBag size={16} color={colors.foreground} strokeWidth={2} />
                  </View>
                  <View style={[styles.miniPill, { backgroundColor: colors.surface }]}>
                    <TrendingUp size={10.5} color={colors.mutedForeground} />
                    <Text style={[styles.miniPillText, { color: colors.mutedForeground }]}>7H</Text>
                  </View>
                </View>
                <Text style={[styles.metricLabel, { color: colors.mutedForeground }]}>
                  Pendapatan dilepas
                </Text>
                <Text
                  style={[styles.metricVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                  numberOfLines={1}
                >
                  {masked ? "Rp ••••" : formatIDR(data.vault.releasedRevenue)}
                </Text>
                <Text style={[styles.metricSub, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                  {data.vault.soldCount} transaksi selesai
                </Text>
              </View>

              <Pressable
                style={{ flex: 1 }}
                onPress={() => {
                  hapticTick();
                  router.push("/(seller)/catalog");
                }}
              >
                <View style={[styles.metricCard, paperCard]}>
                  <View style={styles.metricHeadRow}>
                    <View style={[styles.metricIcon, { backgroundColor: colors.surface }]}>
                      <Package size={16} color={colors.foreground} strokeWidth={2} />
                    </View>
                    <ArrowUpRight size={15} color={colors.mutedForeground} />
                  </View>
                  <Text style={[styles.metricLabel, { color: colors.mutedForeground }]}>
                    Katalog aktif
                  </Text>
                  <Text style={[styles.metricVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                    {data.catalog.activeProducts}
                    <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: colors.mutedForeground }}>
                      {" "}
                      / {data.catalog.totalProducts}
                    </Text>
                  </Text>
                  <View style={[styles.progressTrack, { backgroundColor: colors.surface }]}>
                    <View
                      style={[
                        styles.progressFill,
                        { backgroundColor: colors.primary, width: `${catalogPct}%` },
                      ]}
                    />
                  </View>
                  <Text style={[styles.metricSub, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                    {data.catalog.totalProducts === 0
                      ? "Belum ada produk"
                      : `${catalogPct}% tayang`}
                  </Text>
                </View>
              </Pressable>
            </View>

            {/* Reputasi Toko Card */}
            <View style={[styles.repCard, paperCard]}>
              <View style={[styles.repIconOrb, { backgroundColor: colors.warningSoft }]}>
                <Star size={17} color={colors.warning} fill={colors.warning} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[styles.metricLabel, { color: colors.mutedForeground }]}>
                  Reputasi etalase
                </Text>
                <View style={styles.repValRow}>
                  <Text style={[styles.repVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                    {data.reputation.reviewCount > 0
                      ? `${data.reputation.averageRating.toFixed(1)} / 5`
                      : "Belum ada ulasan"}
                  </Text>
                  <View style={styles.starRow}>
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        size={11.5}
                        color={data.reputation.averageRating >= s ? colors.warning : colors.borderStrong}
                        fill={data.reputation.averageRating >= s ? colors.warning : "none"}
                      />
                    ))}
                  </View>
                </View>
                <Text style={[styles.metricSub, { color: colors.mutedForeground }]}>
                  {data.reputation.reviewCount > 0
                    ? `${data.reputation.reviewCount} ulasan pembeli terverifikasi`
                    : "Selesaikan pesanan pertama untuk membangun rating toko"}
                </Text>
              </View>
            </View>

            {/* 5. Checklist Kesiapan Toko */}
            <View style={[styles.sectionCard, paperCard]}>
              <Pressable
                onPress={() => {
                  hapticTick();
                  setReadinessOpen((v) => !v);
                }}
                style={styles.readinessHeader}
              >
                <View style={{ flex: 1, gap: 6 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                      Kesiapan toko
                    </Text>
                    <Text
                      style={[
                        TYPOGRAPHY.tabular,
                        { fontFamily: FONTS.bodyBold, fontSize: 12, color: colors.foreground },
                      ]}
                    >
                      {readinessDone}/{readinessSteps.length} selesai
                    </Text>
                  </View>
                  <View style={[styles.progressTrack, { backgroundColor: colors.surface }]}>
                    <View
                      style={[
                        styles.progressFill,
                        { backgroundColor: colors.primary, width: `${readinessPct}%` },
                      ]}
                    />
                  </View>
                </View>
                <View style={[styles.chevronOrb, { backgroundColor: colors.surface }]}>
                  {readinessOpen ? (
                    <ChevronUp size={16} color={colors.foreground} />
                  ) : (
                    <ChevronDown size={16} color={colors.foreground} />
                  )}
                </View>
              </Pressable>

              {readinessOpen ? (
                <View style={[styles.checkListWrap, { borderTopColor: colors.border }]}>
                  {readinessSteps.map((st) => (
                    <Pressable
                      key={st.label}
                      onPress={() => {
                        hapticTick();
                        router.push(st.href as never);
                      }}
                      style={({ pressed }) => [styles.checkRow, pressed && { opacity: 0.72 }]}
                    >
                      {st.done ? (
                        <CheckCircle2 size={16} color={colors.foreground} strokeWidth={2.2} />
                      ) : (
                        <Circle size={16} color={colors.mutedForeground} />
                      )}
                      <Text
                        style={{
                          flex: 1,
                          fontFamily: FONTS.bodyMedium,
                          fontSize: 13,
                          color: st.done ? colors.mutedForeground : colors.foreground,
                          textDecorationLine: st.done ? "line-through" : "none",
                        }}
                      >
                        {st.label}
                      </Text>
                      <ArrowUpRight size={14} color={colors.mutedForeground} />
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>

            {/* 6. Antrean Operasional Bento Grid */}
            <View style={[styles.sectionCard, paperCard]}>
              <View style={styles.queueHeader}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                  Yang perlu dikerjakan
                </Text>
                <View
                  style={[
                    styles.segmentBar,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  {(
                    [
                      { key: "all", label: `Semua (${queueItems.length})` },
                      { key: "urgent", label: "Mendesak" },
                    ] as const
                  ).map((tabItem) => {
                    const active = queueFilter === tabItem.key;
                    return (
                      <Pressable
                        key={tabItem.key}
                        onPress={() => {
                          hapticTick();
                          setQueueFilter(tabItem.key);
                        }}
                        style={[
                          styles.segmentBtn,
                          active && { backgroundColor: colors.primary },
                        ]}
                      >
                        <Text
                          style={{
                            fontFamily: active ? FONTS.bodySemi : FONTS.bodyMedium,
                            fontSize: 11,
                            color: active ? colors.primaryForeground : colors.mutedForeground,
                          }}
                        >
                          {tabItem.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {queuePairs.length === 0 ? (
                <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: colors.mutedForeground }}>
                  Tidak ada antrean mendesak saat ini.
                </Text>
              ) : (
                <View style={styles.queueRows}>
                  {queuePairs.map(([left, right]) => (
                    <View key={left.label} style={styles.queuePair}>
                      {[left, right].map((q, colIdx) => {
                        if (!q) {
                          return <View key={`empty-${colIdx}`} style={styles.queueCol} />;
                        }
                        const isAlert = q.urgent && q.val > 0;
                        const iconColor = isAlert
                          ? colors.destructive
                          : q.val > 0
                            ? colors.foreground
                            : colors.mutedForeground;
                        return (
                          <Pressable
                            key={q.label}
                            onPress={() => {
                              hapticTick();
                              router.push(q.route as never);
                            }}
                            style={({ pressed }) => [
                              styles.queueCol,
                              styles.queueCard,
                              {
                                backgroundColor: isAlert
                                  ? colors.destructiveSoft
                                  : colors.surface,
                                borderColor: isAlert
                                  ? colors.destructive
                                  : q.val > 0
                                    ? colors.borderStrong
                                    : colors.border,
                                opacity: pressed ? 0.78 : 1,
                              },
                            ]}
                          >
                            <View style={styles.queueCardTop}>
                              <View
                                style={[
                                  styles.queueIconBox,
                                  { backgroundColor: colors.card, borderColor: colors.border },
                                ]}
                              >
                                {q.icon(iconColor)}
                              </View>
                              <Text
                                style={[
                                  styles.queueBigNum,
                                  TYPOGRAPHY.tabular,
                                  {
                                    color: isAlert ? colors.destructive : colors.foreground,
                                  },
                                ]}
                              >
                                {q.val}
                              </Text>
                            </View>

                            <View style={styles.queueCardBottom}>
                              <Text
                                style={[styles.queueCardLabel, { color: colors.foreground }]}
                                numberOfLines={2}
                              >
                                {q.label}
                              </Text>
                              <ArrowUpRight size={13.5} color={colors.mutedForeground} />
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  ))}
                </View>
              )}
            </View>

            {/* 7. Grafik Tren Pendapatan SaaS */}
            <View style={[styles.sectionCard, paperCard]}>
              <View style={styles.chartHeader}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                  Tren pendapatan
                </Text>

                <View
                  style={[
                    styles.segmentBar,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  {([7, 14, 30] as const).map((r) => {
                    const active = trendRange === r;
                    return (
                      <Pressable
                        key={r}
                        onPress={() => {
                          hapticTick();
                          setTrendRange(r);
                        }}
                        style={[
                          styles.segmentBtn,
                          active && { backgroundColor: colors.primary },
                        ]}
                      >
                        <Text
                          style={[
                            TYPOGRAPHY.tabular,
                            {
                              fontFamily: active ? FONTS.bodySemi : FONTS.body,
                              fontSize: 11,
                              color: active ? colors.primaryForeground : colors.mutedForeground,
                            },
                          ]}
                        >
                          {r}H
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.chartStatsRow}>
                <View style={[styles.chartStatBox, { backgroundColor: colors.surface }]}>
                  <Text style={[styles.chartStatLabel, { color: colors.mutedForeground }]}>
                    Total {trendRange}H
                  </Text>
                  <Text
                    style={[styles.chartStatVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                    numberOfLines={1}
                  >
                    {masked ? "Rp ••••" : formatIDR(periodSum)}
                  </Text>
                </View>

                <View style={[styles.chartStatBox, { backgroundColor: colors.surface }]}>
                  <Text style={[styles.chartStatLabel, { color: colors.mutedForeground }]}>
                    Hari aktif
                  </Text>
                  <Text style={[styles.chartStatVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                    {activeDays} / {trendRange}
                  </Text>
                </View>

                <View style={[styles.chartStatBox, { backgroundColor: colors.surface }]}>
                  <Text style={[styles.chartStatLabel, { color: colors.mutedForeground }]}>
                    Tertinggi
                  </Text>
                  <Text
                    style={[styles.chartStatVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                    numberOfLines={1}
                  >
                    {masked ? "Rp ••••" : formatIDR(peakDay)}
                  </Text>
                </View>
              </View>

              <View style={styles.svgWrap}>
                <Svg
                  width="100%"
                  height={132}
                  viewBox={`0 0 ${chartGeometry.W} ${chartGeometry.H}`}
                >
                  <Defs>
                    <LinearGradient id={areaGradId} x1="0" y1="0" x2="0" y2="1">
                      <Stop offset="0%" stopColor={colors.foreground} stopOpacity="0.24" />
                      <Stop offset="100%" stopColor={colors.foreground} stopOpacity="0.0" />
                    </LinearGradient>
                  </Defs>

                  {[22, 64, 106].map((gy) => (
                    <Line
                      key={gy}
                      x1={8}
                      y1={gy}
                      x2={chartGeometry.W - 8}
                      y2={gy}
                      stroke={colors.border}
                      strokeWidth={1}
                      strokeDasharray="4 4"
                    />
                  ))}

                  {chartGeometry.areaPath ? (
                    <Path d={chartGeometry.areaPath} fill={`url(#${areaGradId})`} />
                  ) : null}

                  {chartGeometry.linePath ? (
                    <Path
                      d={chartGeometry.linePath}
                      stroke={colors.foreground}
                      strokeWidth={2.3}
                      fill="none"
                    />
                  ) : null}

                  {chartGeometry.peakPt ? (
                    <SvgCircle
                      cx={chartGeometry.peakPt.x}
                      cy={chartGeometry.peakPt.y}
                      r={4}
                      fill={colors.foreground}
                    />
                  ) : null}
                </Svg>

                {trendSlice.length > 1 ? (
                  <View style={styles.axisRow}>
                    <Text style={[styles.axisText, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                      {trendSlice[0]?.date.slice(5)}
                    </Text>
                    <Text style={[styles.axisText, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                      {trendSlice[Math.floor(trendSlice.length / 2)]?.date.slice(5)}
                    </Text>
                    <Text style={[styles.axisText, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                      {trendSlice[trendSlice.length - 1]?.date.slice(5)}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>

            {/* 8. Aktivitas Pesanan Terbaru */}
            <View style={[styles.sectionCard, paperCard]}>
              <View style={styles.metricHeadRow}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                  Pesanan terbaru
                </Text>
                <Pressable
                  onPress={() => {
                    hapticTick();
                    router.push("/(seller)/orders");
                  }}
                  style={{ flexDirection: "row", alignItems: "center", gap: 3 }}
                >
                  <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.foreground }}>
                    Semua
                  </Text>
                  <ArrowUpRight size={14} color={colors.foreground} />
                </Pressable>
              </View>

              {(data.recentOrders ?? []).length === 0 ? (
                <Text style={{ fontFamily: FONTS.body, fontSize: 13, lineHeight: 19, color: colors.mutedForeground }}>
                  Belum ada pesanan masuk. Bagikan link etalase toko Anda di Teras untuk mulai
                  menerima pembeli.
                </Text>
              ) : (
                (data.recentOrders ?? []).map((ord, idx, arr) => (
                  <Pressable
                    key={ord.id || String(idx)}
                    onPress={() => {
                      hapticTick();
                      router.push("/(seller)/orders");
                    }}
                    style={[
                      styles.recentOrderRow,
                      {
                        borderBottomColor: colors.border,
                        borderBottomWidth: idx === arr.length - 1 ? 0 : StyleSheet.hairlineWidth,
                      },
                    ]}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text
                        style={{ fontFamily: FONTS.bodySemi, fontSize: 13.5, color: colors.foreground }}
                        numberOfLines={1}
                      >
                        {ord.title}
                      </Text>
                      <Text
                        style={[
                          TYPOGRAPHY.tabular,
                          { fontFamily: FONTS.mono, fontSize: 11, color: colors.mutedForeground },
                        ]}
                      >
                        {ord.orderNumber || "ORD"} · {ord.buyerName}
                      </Text>
                    </View>
                    <View style={{ alignItems: "flex-end", gap: 4 }}>
                      <Text
                        style={[
                          TYPOGRAPHY.tabular,
                          { fontFamily: FONTS.bodyBold, fontSize: 13, color: colors.foreground },
                        ]}
                      >
                        {masked ? "Rp ••••" : formatIDR(ord.totalAmount)}
                      </Text>
                      <StatusPill value={ord.status} kind="order" />
                    </View>
                  </Pressable>
                ))
              )}
            </View>

            {/* 9. Ringkasan Dana & Katalog */}
            <View style={[styles.sectionCard, paperCard]}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                Ringkasan dana & katalog
              </Text>

              <KeyValueRow
                label="Dana ditahan (escrow)"
                value={masked ? "Rp ••••" : formatIDR(data.vault.heldBalance)}
              />
              <KeyValueRow
                label="Total refund"
                value={masked ? "Rp ••••" : formatIDR(data.vault.refundedTotal)}
              />
              <KeyValueRow
                label="Total produk terdaftar"
                value={`${data.catalog.totalProducts} produk`}
              />
              <KeyValueRow
                label="Menunggu moderasi"
                value={`${data.catalog.pendingModeration ?? 0} produk`}
              />
              <KeyValueRow
                label="Total pesanan selesai"
                value={`${data.vault.soldCount} pesanan`}
                last
              />

              <Pressable
                onPress={() => {
                  hapticTick();
                  router.push("/(seller)/finance");
                }}
                style={({ pressed }) => [
                  styles.financeLinkBtn,
                  { borderTopColor: colors.border, opacity: pressed ? 0.72 : 1 },
                ]}
              >
                <Wallet size={15} color={colors.foreground} />
                <Text style={{ flex: 1, fontFamily: FONTS.bodySemi, fontSize: 13, color: colors.foreground }}>
                  Buka saldo & penarikan
                </Text>
                <ArrowUpRight size={15} color={colors.foreground} />
              </Pressable>
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function KeyValueRow({
  label,
  value,
  last = false,
}: {
  label: string;
  value: string;
  last?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.kvRow,
        {
          borderBottomColor: colors.border,
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
        },
      ]}
    >
      <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: colors.mutedForeground }}>
        {label}
      </Text>
      <Text
        style={[
          TYPOGRAPHY.tabular,
          { fontFamily: FONTS.bodySemi, fontSize: 13, color: colors.foreground },
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: {
    padding: SPACING.block,
    paddingBottom: 28,
  },
  column: {
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
    gap: 14,
  },
  commandCard: {
    borderRadius: 22,
    padding: 16,
    gap: 13,
  },
  commandTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
  },
  storeAvatar: {
    width: 50,
    height: 50,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  storeAvatarText: {
    fontFamily: FONTS.displayBold,
    fontSize: 20,
  },
  badgeStrip: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  liveStatusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
  },
  statusDot: {
    width: 6.5,
    height: 6.5,
    borderRadius: 3.25,
  },
  liveStatusText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 10.5,
  },
  resellerPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
  },
  resellerPillText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10,
  },
  dashboardH1: {
    fontFamily: FONTS.displayBold,
    fontSize: 19,
    letterSpacing: -0.4,
  },
  storeSlug: {
    fontFamily: FONTS.mono,
    fontSize: 11,
  },
  commandActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  cmdChipBtn: {
    flex: 1,
    minHeight: 38,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 10,
  },
  cmdChipText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  cmdIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  mobileQuickCtaRow: {
    flexDirection: "row",
    gap: 10,
  },
  primaryQuickCta: {
    flex: 1,
    minHeight: 48,
    borderRadius: 15,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 14,
  },
  primaryQuickCtaText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
  },
  outlineQuickCta: {
    flex: 1,
    minHeight: 48,
    borderRadius: 15,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 14,
  },
  outlineQuickCtaText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14,
  },
  ctaBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  ctaBadgeText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10.5,
    color: "#FFFFFF",
  },
  twoCol: {
    flexDirection: "row",
    gap: 10,
  },
  metricCard: {
    flex: 1,
    borderRadius: 20,
    padding: 15,
    gap: 6,
  },
  metricHeadRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 2,
  },
  metricIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  miniPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
  },
  miniPillText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
  },
  metricLabel: {
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  metricVal: {
    fontFamily: FONTS.displayBold,
    fontSize: 18,
    letterSpacing: -0.4,
  },
  metricSub: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  progressTrack: {
    height: 5,
    borderRadius: 2.5,
    overflow: "hidden",
    marginVertical: 2,
  },
  progressFill: {
    height: "100%",
    borderRadius: 2.5,
  },
  repCard: {
    borderRadius: 20,
    padding: 15,
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
  },
  repIconOrb: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  repValRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  repVal: {
    fontFamily: FONTS.displayBold,
    fontSize: 16.5,
    letterSpacing: -0.3,
  },
  starRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  sectionCard: {
    borderRadius: 22,
    padding: 16,
    gap: 12,
  },
  sectionTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 15.5,
    letterSpacing: -0.25,
  },
  readinessHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  chevronOrb: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  checkListWrap: {
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  checkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 2,
  },
  queueHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  segmentBar: {
    flexDirection: "row",
    borderRadius: 11,
    padding: 3,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 2,
  },
  segmentBtn: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  queueRows: { gap: 9 },
  queuePair: { flexDirection: "row", gap: 9 },
  queueCol: { flex: 1 },
  queueCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 13,
    gap: 12,
  },
  queueCardTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  queueIconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  queueBigNum: {
    fontFamily: FONTS.displayBold,
    fontSize: 22,
    letterSpacing: -0.5,
  },
  queueCardBottom: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 6,
  },
  queueCardLabel: {
    flex: 1,
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
    lineHeight: 16,
  },
  chartHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  chartStatsRow: {
    flexDirection: "row",
    gap: 8,
  },
  chartStatBox: {
    flex: 1,
    borderRadius: 13,
    paddingHorizontal: 10,
    paddingVertical: 9,
    gap: 2,
  },
  chartStatLabel: {
    fontFamily: FONTS.body,
    fontSize: 10.5,
  },
  chartStatVal: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12.5,
  },
  svgWrap: {
    gap: 4,
    marginTop: 2,
  },
  axisRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 6,
  },
  axisText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
  },
  recentOrderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
  },
  kvRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 9,
    gap: 10,
  },
  financeLinkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingTop: 12,
    marginTop: 2,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
