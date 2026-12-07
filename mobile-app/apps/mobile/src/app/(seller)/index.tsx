import React from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Package, ShoppingBag, Star } from "lucide-react-native";
import { formatIDR, type SellerOverviewDTO } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import { RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { SellerVaultCard } from "../../components/SellerVaultCard";
import { SurfaceCard } from "../../components/SurfaceCard";
import { CardSkeleton, ErrorState } from "../../components/States";

export default function SellerOverviewScreen() {
  const { colors } = useTheme();
  const masked = useSessionStore((s) => s.hideSellerBalance);
  const toggleMask = useSessionStore((s) => s.toggleHideSellerBalance);

  const overviewQ = useQuery({
    queryKey: ["seller-overview"],
    queryFn: async () => (await apiRequest<SellerOverviewDTO>("/v1/seller/overview")).data,
  });

  const data = overviewQ.data;

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.topBar, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Kembali ke Mode Pembeli"
          onPress={() => router.replace("/(buyer)")}
          style={[styles.backBtn, { backgroundColor: colors.surface }]}
        >
          <ArrowLeft size={18} color={colors.foreground} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={[styles.storeTitle, { color: colors.foreground }]} numberOfLines={1}>
            {data?.store.name ?? "Dashboard Toko"}
          </Text>
          <Text style={{ fontSize: 12, color: colors.mutedForeground }}>Mode Seller</Text>
        </View>
      </View>

      <ScrollView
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
          <CardSkeleton rows={4} />
        ) : overviewQ.isError || !data ? (
          <ErrorState
            title="Ringkasan toko belum bisa dimuat"
            onRetry={() => void overviewQ.refetch()}
          />
        ) : (
          <>
            <SellerVaultCard
              availableBalance={data.vault.availableBalance}
              heldBalance={data.vault.heldBalance}
              refundedTotal={data.vault.refundedTotal}
              masked={masked}
              onToggleMask={toggleMask}
              onWithdraw={() => router.push("/(seller)/finance")}
            />

            {/* 3 Metrik Utama: 2 kolom atas + 1 kartu penuh Reputasi toko (mirror .seller-metric-wide-mobile) */}
            <View style={styles.twoCol}>
              <SurfaceCard style={styles.metricCard}>
                <View style={[styles.metricIcon, { backgroundColor: colors.successSoft }]}>
                  <ShoppingBag size={17} color={colors.success} />
                </View>
                <Text style={[styles.metricLabel, { color: colors.mutedForeground }]}>
                  Pendapatan dilepas
                </Text>
                <Text style={[styles.metricVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                  {masked ? "Rp ••••" : formatIDR(data.vault.releasedRevenue)}
                </Text>
                <Text style={[styles.metricSub, { color: colors.mutedForeground }]}>
                  {data.vault.soldCount} transaksi terjual
                </Text>
              </SurfaceCard>

              <Pressable style={{ flex: 1 }} onPress={() => router.push("/(seller)/catalog")}>
                <SurfaceCard style={styles.metricCard}>
                  <View style={[styles.metricIcon, { backgroundColor: colors.surfaceSelected }]}>
                    <Package size={17} color={colors.primary} />
                  </View>
                  <Text style={[styles.metricLabel, { color: colors.mutedForeground }]}>
                    Katalog aktif
                  </Text>
                  <Text style={[styles.metricVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                    {data.catalog.activeProducts} / {data.catalog.totalProducts}
                  </Text>
                  <Text style={[styles.metricSub, { color: colors.mutedForeground }]}>
                    {data.catalog.outOfStock > 0
                      ? `${data.catalog.outOfStock} stok habis`
                      : "Stok aman"}
                  </Text>
                </SurfaceCard>
              </Pressable>
            </View>

            <SurfaceCard style={styles.repCard}>
              <View style={[styles.metricIcon, { backgroundColor: colors.warningSoft }]}>
                <Star size={17} color={colors.warning} fill={colors.warning} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.metricLabel, { color: colors.mutedForeground }]}>
                  Reputasi toko
                </Text>
                <Text style={[styles.metricVal, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                  {data.reputation.reviewCount > 0
                    ? `${data.reputation.averageRating.toFixed(1)} (${data.reputation.reviewCount} ulasan)`
                    : "Belum ada"}
                </Text>
              </View>
              <Text style={[styles.metricSub, { color: colors.mutedForeground }]}>
                {data.reputation.reviewCount > 0 ? "Terverifikasi" : "Menunggu ulasan"}
              </Text>
            </SurfaceCard>

            {/* Yang Perlu Dikerjakan (grid 2 kolom) */}
            <SurfaceCard style={{ gap: 12 }}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                Yang perlu dikerjakan
              </Text>
              <View style={styles.queueGrid}>
                {[
                  { label: "Perlu dikirim", val: data.queue.needDelivery, route: "/(seller)/orders" },
                  { label: "Chat belum dibaca", val: data.queue.unreadChats, route: "/(seller)/chat" },
                  { label: "Stok menipis", val: data.queue.lowStockAlerts, route: "/(seller)/catalog" },
                  { label: "Menunggu terima", val: data.queue.awaitingReceipt, route: "/(seller)/orders" },
                  { label: "Refund aktif", val: data.queue.refundActive, route: "/(seller)/orders" },
                  { label: "Pesanan jasa", val: data.queue.activeServiceOrders, route: "/(seller)/orders" },
                ].map((q) => (
                  <Pressable
                    key={q.label}
                    onPress={() => router.push(q.route)}
                    style={[
                      styles.queueItem,
                      {
                        backgroundColor: q.val > 0 ? colors.surfaceSelected : colors.surface,
                        borderColor: q.val > 0 ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.queueNum,
                        TYPOGRAPHY.tabular,
                        { color: q.val > 0 ? colors.primary : colors.foreground },
                      ]}
                    >
                      {q.val}
                    </Text>
                    <Text style={[styles.queueLbl, { color: colors.mutedForeground }]} numberOfLines={1}>
                      {q.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </SurfaceCard>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: SPACING.block,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  backBtn: {
    width: SPACING.tapMin,
    height: SPACING.tapMin,
    borderRadius: RADIUS.panel,
    alignItems: "center",
    justifyContent: "center",
  },
  storeTitle: { fontSize: 17, fontWeight: "800" },
  content: { padding: SPACING.block, gap: 14, paddingBottom: 32 },
  twoCol: { flexDirection: "row", gap: 12 },
  metricCard: { flex: 1, gap: 6 },
  metricIcon: { width: 34, height: 34, borderRadius: RADIUS.panel, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  metricLabel: { fontSize: 12, fontWeight: "500" },
  metricVal: { fontSize: 17, fontWeight: "800" },
  metricSub: { fontSize: 11.5 },
  repCard: { flexDirection: "row", alignItems: "center", gap: 12 },
  sectionTitle: { fontSize: 15.5, fontWeight: "700" },
  queueGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  queueItem: {
    width: "48%",
    minHeight: 72,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    padding: 12,
    justifyContent: "space-between",
  },
  queueNum: { fontSize: 20, fontWeight: "800" },
  queueLbl: { fontSize: 12, fontWeight: "600" },
});
