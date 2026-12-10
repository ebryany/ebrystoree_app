import React, { useMemo, useState } from "react";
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
  Wallet,
} from "lucide-react-native";
import { formatIDR, type SellerOverviewDTO } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { SiteHeader } from "../../components/SiteHeader";
import { SellerVaultCard } from "../../components/SellerVaultCard";
import { SurfaceCard } from "../../components/SurfaceCard";
import { StatusPill } from "../../components/StatusPill";
import { EmptyState, ErrorState, SellerDashboardSkeleton } from "../../components/States";
import { SignInGate } from "../../components/SignInGate";
import { appAlert } from "../../components/FeedbackHost";

/**
 * Porting 1:1 Dashboard Seller Ringkasan (`src/routes/_authenticated/seller.index.tsx`
 * + `src/components/seller/seller-trend-chart.tsx`):
 * - `SiteHeader variant="seller"` + Operational Header (`StatusPill`, `Dashboard <NamaToko>`, narasi, Salin link + Refresh)
 * - `SellerVaultCard` + 3 Kartu Metrik Sekunder + Baris 2 CTA Mobile (`+ Tambah produk` | `Pesanan`)
 * - `StoreReadinessCard` lipat (4 langkah kesiapan toko)
 * - `OperationalQueue` 6 kartu (ikon kiri atas, angka 24px kanan atas, sorot merah hanya saat mendesak > 0)
 * - `Tren pendapatan dilepas` SVG Linear AreaChart (`7 / 14 / 30 Hari` + 3 kotak ringkasan)
 * - `Aktivitas pesanan terbaru`, `Aksi cepat`, dan tabel ringkas `Dana & katalog`.
 */
export default function SellerOverviewScreen() {
  const { colors } = useTheme();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const masked = useSessionStore((s) => s.hideSellerBalance);
  const toggleMask = useSessionStore((s) => s.toggleHideSellerBalance);

  const [queueFilter, setQueueFilter] = useState<"all" | "urgent">("all");
  const [trendRange, setTrendRange] = useState<7 | 14 | 30>(7);
  const [readinessOpen, setReadinessOpen] = useState(false);

  const hasActiveStore = bootstrap?.store?.status === "active";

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
    const H = 126;
    const padX = 8;
    const padTop = 10;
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
      <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.card }]}>
        <SiteHeader variant="seller" />
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <SignInGate
            icon={<Store size={26} color={colors.primary} />}
            title="Masuk ke Dashboard Seller"
            description="Masuk untuk mengelola saldo siap tarik, katalog produk digital, pesanan masuk, dan chat pembeli."
          />
        </View>
      </SafeAreaView>
    );
  }

  if (bootstrap && !hasActiveStore) {
    return (
      <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.card }]}>
        <SiteHeader variant="seller" />
        <View style={{ flex: 1, backgroundColor: colors.background, padding: 20 }}>
          <EmptyState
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
          icon: (c: string) => <ReceiptText size={16} color={c} />,
        },
        {
          label: "Pesanan jasa aktif",
          val: data.queue.activeServiceOrders,
          route: "/(seller)/orders",
          urgent: false,
          icon: (c: string) => <Briefcase size={16} color={c} />,
        },
        {
          label: "Chat belum dijawab",
          val: data.queue.unreadChats,
          route: "/(seller)/chat",
          urgent: true,
          icon: (c: string) => <MessageCircle size={16} color={c} />,
        },
        {
          label: "Stok menipis / habis",
          val: data.queue.lowStockAlerts,
          route: "/(seller)/catalog",
          urgent: true,
          icon: (c: string) => <Package size={16} color={c} />,
        },
        {
          label: "Menunggu konfirmasi",
          val: data.queue.awaitingReceipt,
          route: "/(seller)/orders",
          urgent: false,
          icon: (c: string) => <Clock size={16} color={c} />,
        },
        {
          label: "Refund aktif",
          val: data.queue.refundActive,
          route: "/(seller)/orders",
          urgent: true,
          icon: (c: string) => <AlertTriangle size={16} color={c} />,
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
    const link = `https://app.ebrystore.my.id/toko/${slug}`;
    await Clipboard.setStringAsync(link);
    appAlert("Tautan disalin", `Link toko (${link}) berhasil disalin ke clipboard.`);
  }

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.card }]}>
      <SiteHeader variant="seller" />

      <ScrollView
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={overviewQ.isRefetching}
            onRefresh={() => void overviewQ.refetch()}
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
          <>
            {/* 1. Operational Header (`seller.index.tsx` lines 778-845) */}
            <View style={styles.opHeader}>
              <View style={styles.opPillsRow}>
                <View
                  style={[
                    styles.opStatusPill,
                    {
                      backgroundColor:
                        urgentTotal > 0 ? colors.warningSoft : colors.successSoft,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.opDot,
                      {
                        backgroundColor:
                          urgentTotal > 0 ? colors.warning : colors.success,
                      },
                    ]}
                  />
                  <Text
                    style={[
                      styles.opStatusText,
                      TYPOGRAPHY.tabular,
                      {
                        color:
                          urgentTotal > 0 ? colors.warningText : colors.success,
                      },
                    ]}
                  >
                    {urgentTotal > 0 ? `${urgentTotal} perlu ditindak` : "Antrean terkendali"}
                  </Text>
                </View>

                {data.store.resellerEnabled ? (
                  <View
                    style={[
                      styles.opStatusPill,
                      { backgroundColor: colors.surfaceSelected },
                    ]}
                  >
                    <Text style={[styles.opStatusText, { color: colors.primary }]}>
                      Reseller Aktif
                    </Text>
                  </View>
                ) : null}
              </View>

              <Text style={[styles.dashboardH1, { color: colors.foreground }]}>
                Dashboard {data.store.name}
              </Text>
              <Text style={[styles.opNarrative, { color: colors.mutedForeground }]}>
                {urgentTotal > 0
                  ? "Ada antrean pesanan atau pesan pembeli yang memerlukan tindak lanjut segera."
                  : "Semua antrean terkendali. Etalase toko siap melayani pembeli hari ini."}
              </Text>

              <View style={styles.opActionsRow}>
                <Pressable
                  onPress={() => router.push("/modals/seller-store-form")}
                  style={[
                    styles.copyLinkBtn,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <Pencil size={13.5} color={colors.primary} />
                  <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.foreground }}>
                    Edit profil toko
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => void handleCopyStoreLink()}
                  style={[
                    styles.copyLinkBtn,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <Copy size={14} color={colors.foreground} />
                  <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.foreground }}>
                    Salin link
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Segarkan ringkasan toko"
                  onPress={() => void overviewQ.refetch()}
                  style={[
                    styles.refreshBtn,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <RefreshCw size={15} color={colors.foreground} />
                </Pressable>
              </View>
            </View>

            {/* 2. SellerVaultCard */}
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

            {/* 3. Tiga Kartu Metrik Sekunder */}
            <View style={styles.twoCol}>
              <SurfaceCard style={styles.metricCard}>
                <View style={styles.metricHeadRow}>
                  <View style={[styles.metricIcon, { backgroundColor: colors.successSoft }]}>
                    <ShoppingBag size={16} color={colors.success} />
                  </View>
                  <View style={[styles.miniPill, { backgroundColor: colors.surface }]}>
                    <Text style={{ fontFamily: FONTS.mono, fontSize: 10, color: colors.mutedForeground }}>
                      7H aktif
                    </Text>
                  </View>
                </View>
                <Text style={[styles.metricLabel, { color: colors.mutedForeground }]}>
                  Pendapatan dilepas
                </Text>
                <Text style={[styles.metricVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                  {masked ? "Rp ••••" : formatIDR(data.vault.releasedRevenue)}
                </Text>
                <Text style={[styles.metricSub, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                  {data.vault.soldCount} transaksi selesai
                </Text>
              </SurfaceCard>

              <Pressable style={{ flex: 1 }} onPress={() => router.push("/(seller)/catalog")}>
                <SurfaceCard style={styles.metricCard}>
                  <View style={styles.metricHeadRow}>
                    <View style={[styles.metricIcon, { backgroundColor: colors.surfaceSelected }]}>
                      <Package size={16} color={colors.primary} />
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
                      : `${catalogPct}% tayang di etalase`}
                  </Text>
                </SurfaceCard>
              </Pressable>
            </View>

            <SurfaceCard style={styles.repCard}>
              <View style={[styles.metricIcon, { backgroundColor: colors.warningSoft, marginBottom: 0 }]}>
                <Star size={16} color={colors.warning} fill={colors.warning} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[styles.metricLabel, { color: colors.mutedForeground }]}>
                  Reputasi toko
                </Text>
                <Text style={[styles.metricVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                  {data.reputation.reviewCount > 0
                    ? `${data.reputation.averageRating.toFixed(1)} / 5`
                    : "Belum ada ulasan"}
                </Text>
                <View style={styles.starRow}>
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star
                      key={s}
                      size={12}
                      color={data.reputation.averageRating >= s ? colors.warning : colors.border}
                      fill={data.reputation.averageRating >= s ? colors.warning : "none"}
                    />
                  ))}
                  <Text style={[styles.metricSub, { color: colors.mutedForeground, marginLeft: 5 }]}>
                    {data.reputation.reviewCount > 0
                      ? `${data.reputation.reviewCount} ulasan pembeli`
                      : "Menunggu ulasan pertama"}
                  </Text>
                </View>
              </View>
            </SurfaceCard>

            {/* 4. Baris 2 CTA Mobile (`+ Tambah produk` | `Pesanan`) */}
            <View style={styles.mobileQuickCtaRow}>
              <Pressable
                onPress={() => router.push("/modals/seller-product-form")}
                style={[styles.primaryQuickCta, { backgroundColor: colors.primary }]}
              >
                <Plus size={16} color={colors.primaryForeground} strokeWidth={2.3} />
                <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 13.5, color: colors.primaryForeground }}>
                  Tambah produk
                </Text>
              </Pressable>

              <Pressable
                onPress={() => router.push("/(seller)/orders")}
                style={[
                  styles.outlineQuickCta,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <ReceiptText size={16} color={colors.foreground} />
                <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 13.5, color: colors.foreground }}>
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

            {/* 5. StoreReadinessCard ("Kesiapan toko") */}
            <SurfaceCard style={{ gap: 10 }}>
              <Pressable
                onPress={() => setReadinessOpen((v) => !v)}
                style={styles.readinessHeader}
              >
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                      Kesiapan toko
                    </Text>
                    <Text
                      style={[
                        TYPOGRAPHY.tabular,
                        { fontFamily: FONTS.bodySemi, fontSize: 12, color: colors.primary },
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
                {readinessOpen ? (
                  <ChevronUp size={18} color={colors.mutedForeground} />
                ) : (
                  <ChevronDown size={18} color={colors.mutedForeground} />
                )}
              </Pressable>

              {readinessOpen ? (
                <View style={{ gap: 6 }}>
                  {readinessSteps.map((st) => (
                    <Pressable
                      key={st.label}
                      onPress={() => router.push(st.href as never)}
                      style={styles.checkRow}
                    >
                      {st.done ? (
                        <CheckCircle2 size={16} color={colors.success} />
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
            </SurfaceCard>

            {/* 6. OperationalQueue ("Yang perlu dikerjakan") */}
            <SurfaceCard style={{ gap: 12 }}>
              <View style={styles.queueHeader}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                  Yang perlu dikerjakan
                </Text>
                <View style={[styles.filterBar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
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
                        onPress={() => setQueueFilter(tabItem.key)}
                        style={[
                          styles.filterBtn,
                          { backgroundColor: active ? colors.card : "transparent" },
                        ]}
                      >
                        <Text
                          style={{
                            fontFamily: active ? FONTS.bodySemi : FONTS.bodyMedium,
                            fontSize: 11.5,
                            color: active ? colors.foreground : colors.mutedForeground,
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
                            ? colors.primary
                            : colors.mutedForeground;
                        return (
                          <Pressable
                            key={q.label}
                            onPress={() => router.push(q.route as never)}
                            style={[
                              styles.queueCol,
                              styles.queueCard,
                              {
                                backgroundColor: isAlert
                                  ? colors.destructiveSoft
                                  : q.val > 0
                                    ? colors.surfaceSelected
                                    : colors.surface,
                                borderColor: isAlert
                                  ? colors.destructive
                                  : q.val > 0
                                    ? colors.primary
                                    : colors.border,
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
                                    color: isAlert
                                      ? colors.destructive
                                      : q.val > 0
                                        ? colors.primary
                                        : colors.foreground,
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
                              <ArrowUpRight size={14} color={colors.mutedForeground} />
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  ))}
                </View>
              )}
            </SurfaceCard>

            {/* 7. Tren Pendapatan Dilepas (SVG Linear AreaChart + 3 Summary Boxes) */}
            <SurfaceCard style={{ gap: 12 }}>
              <View style={styles.chartHeader}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                  Tren pendapatan dilepas
                </Text>

                <View style={[styles.rangeRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  {([7, 14, 30] as const).map((r) => {
                    const active = trendRange === r;
                    return (
                      <Pressable
                        key={r}
                        onPress={() => setTrendRange(r)}
                        style={[
                          styles.rangeBtn,
                          active && { backgroundColor: colors.card },
                        ]}
                      >
                        <Text
                          style={[
                            TYPOGRAPHY.tabular,
                            {
                              fontFamily: active ? FONTS.bodySemi : FONTS.body,
                              fontSize: 11,
                              color: active ? colors.foreground : colors.mutedForeground,
                            },
                          ]}
                        >
                          {r} Hari
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* 3 Kotak Ringkasan di Atas Grafik (`Total X hari`, `Hari bertransaksi`, `Hari tertinggi`) */}
              <View style={styles.chartStatsRow}>
                <View style={[styles.chartStatBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <Text style={[styles.chartStatLabel, { color: colors.mutedForeground }]}>
                    Total {trendRange} hari
                  </Text>
                  <Text
                    style={[styles.chartStatVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                    numberOfLines={1}
                  >
                    {masked ? "Rp ••••" : formatIDR(periodSum)}
                  </Text>
                </View>

                <View style={[styles.chartStatBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <Text style={[styles.chartStatLabel, { color: colors.mutedForeground }]}>
                    Hari bertransaksi
                  </Text>
                  <Text style={[styles.chartStatVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                    {activeDays} / {trendRange} hari
                  </Text>
                </View>

                <View style={[styles.chartStatBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <Text style={[styles.chartStatLabel, { color: colors.mutedForeground }]}>
                    Hari tertinggi
                  </Text>
                  <Text
                    style={[styles.chartStatVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                    numberOfLines={1}
                  >
                    {masked ? "Rp ••••" : formatIDR(peakDay)}
                  </Text>
                </View>
              </View>

              {/* AreaChart SVG Native */}
              <View style={styles.svgWrap}>
                <Svg
                  width="100%"
                  height={132}
                  viewBox={`0 0 ${chartGeometry.W} ${chartGeometry.H}`}
                >
                  <Defs>
                    <LinearGradient id="sellerAreaGrad" x1="0" y1="0" x2="0" y2="1">
                      <Stop offset="0%" stopColor={colors.primary} stopOpacity="0.28" />
                      <Stop offset="100%" stopColor={colors.primary} stopOpacity="0.0" />
                    </LinearGradient>
                  </Defs>

                  {[22, 63, 104].map((gy) => (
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
                    <Path d={chartGeometry.areaPath} fill="url(#sellerAreaGrad)" />
                  ) : null}

                  {chartGeometry.linePath ? (
                    <Path
                      d={chartGeometry.linePath}
                      stroke={colors.primary}
                      strokeWidth={2.25}
                      fill="none"
                    />
                  ) : null}

                  {chartGeometry.peakPt ? (
                    <SvgCircle
                      cx={chartGeometry.peakPt.x}
                      cy={chartGeometry.peakPt.y}
                      r={4}
                      fill={colors.primary}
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
            </SurfaceCard>

            {/* 8. Aktivitas Pesanan Terbaru */}
            <SurfaceCard style={{ gap: 10 }}>
              <View style={styles.metricHeadRow}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                  Aktivitas pesanan terbaru
                </Text>
                <Pressable
                  onPress={() => router.push("/(seller)/orders")}
                  style={{ flexDirection: "row", alignItems: "center", gap: 3 }}
                >
                  <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12, color: colors.primary }}>
                    Semua
                  </Text>
                  <ArrowUpRight size={14} color={colors.primary} />
                </Pressable>
              </View>

              {(data.recentOrders ?? []).length === 0 ? (
                <Text style={{ fontFamily: FONTS.body, fontSize: 13, color: colors.mutedForeground }}>
                  Belum ada pesanan masuk. Bagikan link etalase toko Anda di Teras untuk mulai menerima
                  pembeli.
                </Text>
              ) : (
                (data.recentOrders ?? []).map((ord, idx, arr) => (
                  <Pressable
                    key={ord.id || String(idx)}
                    onPress={() => router.push("/(seller)/orders")}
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
            </SurfaceCard>

            {/* 9. Tabel Ringkas Dana & Katalog */}
            <SurfaceCard style={{ gap: 10 }}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                Dana & katalog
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
                onPress={() => router.push("/(seller)/finance")}
                style={[styles.financeLinkBtn, { borderTopColor: colors.border }]}
              >
                <Wallet size={15} color={colors.primary} />
                <Text style={{ flex: 1, fontFamily: FONTS.bodySemi, fontSize: 13, color: colors.primary }}>
                  Buka saldo & penarikan
                </Text>
                <ArrowUpRight size={15} color={colors.primary} />
              </Pressable>
            </SurfaceCard>
          </>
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
    gap: 14,
    paddingBottom: 32,
  },
  opHeader: {
    gap: 8,
  },
  opPillsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 7,
  },
  opStatusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
  },
  opDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  opStatusText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
  },
  dashboardH1: {
    fontFamily: FONTS.displayBold,
    fontSize: 23,
    letterSpacing: -0.6,
  },
  opNarrative: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 19,
  },
  opActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 2,
  },
  copyLinkBtn: {
    flex: 1,
    height: 38,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  refreshBtn: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  twoCol: {
    flexDirection: "row",
    gap: 12,
  },
  metricCard: {
    flex: 1,
    gap: 6,
  },
  metricHeadRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  metricIcon: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.control,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  miniPill: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
  },
  metricLabel: { fontFamily: FONTS.bodyMedium, fontSize: 12 },
  metricVal: { fontFamily: FONTS.displayBold, fontSize: 18, letterSpacing: -0.3 },
  metricSub: { fontFamily: FONTS.body, fontSize: 11.5 },
  progressTrack: {
    height: 5,
    borderRadius: RADIUS.full,
    overflow: "hidden",
    marginVertical: 2,
  },
  progressFill: {
    height: "100%",
    borderRadius: RADIUS.full,
  },
  repCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  starRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    marginTop: 2,
  },
  mobileQuickCtaRow: {
    flexDirection: "row",
    gap: 10,
  },
  primaryQuickCta: {
    flex: 1,
    height: 44,
    borderRadius: RADIUS.panel,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  outlineQuickCta: {
    flex: 1,
    height: 44,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  ctaBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 5,
  },
  ctaBadgeText: {
    color: "#FFFFFF",
    fontFamily: FONTS.bodyBold,
    fontSize: 10,
  },
  readinessHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  checkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingVertical: 4,
  },
  queueHeader: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  sectionTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 16,
    letterSpacing: -0.2,
  },
  filterBar: {
    flexDirection: "row",
    borderWidth: 1,
    borderRadius: RADIUS.control,
    padding: 2,
  },
  filterBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  queueRows: {
    gap: 10,
  },
  queuePair: {
    flexDirection: "row",
    gap: 10,
  },
  queueCol: {
    flex: 1,
  },
  queueCard: {
    minHeight: 86,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    padding: 11,
    justifyContent: "space-between",
    gap: 8,
  },
  queueCardTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  queueIconBox: {
    width: 30,
    height: 30,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  queueBigNum: {
    fontFamily: FONTS.displayBold,
    fontSize: 23,
    letterSpacing: -0.5,
  },
  queueCardBottom: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 4,
  },
  queueCardLabel: {
    flex: 1,
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
    lineHeight: 16,
  },
  chartHeader: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  rangeRow: {
    flexDirection: "row",
    borderWidth: 1,
    borderRadius: RADIUS.control,
    padding: 2,
    gap: 2,
  },
  rangeBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  chartStatsRow: {
    flexDirection: "row",
    gap: 7,
  },
  chartStatBox: {
    flex: 1,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    padding: 8,
    gap: 2,
  },
  chartStatLabel: {
    fontFamily: FONTS.body,
    fontSize: 10.5,
  },
  chartStatVal: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
  },
  svgWrap: {
    gap: 4,
  },
  axisRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 4,
  },
  axisText: {
    fontFamily: FONTS.mono,
    fontSize: 10,
  },
  recentOrderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingVertical: 9,
  },
  kvRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 8,
  },
  financeLinkBtn: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 11,
    marginTop: 2,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
});
