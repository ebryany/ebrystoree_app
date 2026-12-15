import React, { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { FlashList } from "@shopify/flash-list";
import { ArrowLeft, Briefcase, ChevronRight, Download, Package, ShoppingCart, Zap } from "lucide-react-native";
import type { BuyerOrderFilterKey, EntitlementDTO, OrderSummaryDTO } from "@ebrystore/shared";

import { apiRequest } from "../../services/api";
import { hapticTick } from "../../services/haptics";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import { FONTS, RADIUS, SPACING } from "../../theme/tokens";
import { OrderCard } from "../../components/OrderCard";
import { SurfaceCard } from "../../components/SurfaceCard";
import { EmptyState, ErrorState, ListRowSkeleton, OrderCardSkeleton } from "../../components/States";
import { TerasProductIcon } from "../../components/BrandMarks";
import { SignInGate } from "../../components/SignInGate";
import { TerasTopNavbar } from "../../components/FacebookTopShell";
import { PublicBottomNav } from "../../components/PublicBottomNav";
import { flashCheckPill } from "../../components/FeedbackHost";

const ListItemGap10 = () => <View style={{ height: 10 }} />;

const FILTERS: Array<{ key: BuyerOrderFilterKey; label: string }> = [
  { key: "all", label: "Semua" },
  { key: "unpaid", label: "Belum Bayar" },
  { key: "active", label: "Diproses" },
  { key: "completed", label: "Selesai" },
  { key: "cancelled", label: "Dibatalkan" },
];

function mapStatusParam(status?: string): BuyerOrderFilterKey | null {
  if (!status) return null;
  const s = status.toLowerCase();
  if (s === "pending" || s === "unpaid") return "unpaid";
  if (s === "processing" || s === "active") return "active";
  if (s === "completed") return "completed";
  if (s === "cancelled") return "cancelled";
  return null;
}

/**
 * Layar Pesanan Saya bergaya Shopee (`#2` / `#3`):
 * - Top bar bersih (`← Pesanan Saya` + ikon Keranjang)
 * - Switcher segmen (`Produk | Jasa | Pustaka`) + Bilah tab status horizontal ber-indikator Ink-Teal `#0E7C71`
 * - Kanvas `#F0F2F5` membingkai kartu pesanan putih yang mudah dipindai.
 */
export default function BuyerOrdersScreen() {
  const { tab, status } = useLocalSearchParams<{ tab?: string; status?: string }>();
  const { colors, isDark } = useTheme();
  const userId = useSessionStore((s) => s.userId);
  const [section, setSection] = useState<"orders" | "services" | "library">(
    tab === "library" || tab === "entitlements"
      ? "library"
      : tab === "services"
        ? "services"
        : "orders",
  );
  const [filter, setFilter] = useState<BuyerOrderFilterKey>(mapStatusParam(status) ?? "all");

  useEffect(() => {
    if (tab === "library" || tab === "entitlements") setSection("library");
    else if (tab === "services") setSection("services");
    else if (tab === "orders") setSection("orders");
  }, [tab]);

  useEffect(() => {
    const mapped = mapStatusParam(status);
    if (mapped) {
      setSection("orders");
      setFilter(mapped);
    }
  }, [status]);

  const ordersQ = useQuery({
    queryKey: ["buyer-orders", "marketplace", filter, userId],
    queryFn: async () => {
      const list = (
        await apiRequest<OrderSummaryDTO[]>(`/v1/orders?filter=${filter}&scope=marketplace`)
      ).data;
      // Guard defensif klien: pisahkan penuh transaksi TerasPPOB ke layar Riwayat TerasPPOB
      return list.filter(
        (item) =>
          !item.isPpob &&
          String(item.storeName ?? "").trim().toLowerCase() !== "terasppob",
      );
    },
    enabled: Boolean(userId) && section === "orders",
  });

  const svcOrdersQ = useQuery({
    queryKey: ["buyer-service-orders", userId],
    queryFn: async () => (await apiRequest<any[]>("/v1/orders/service-orders")).data,
    enabled: Boolean(userId) && section === "services",
  });

  const libQ = useQuery({
    queryKey: ["buyer-entitlements", userId],
    queryFn: async () => (await apiRequest<EntitlementDTO[]>("/v1/orders/entitlements")).data,
    enabled: Boolean(userId) && section === "library",
  });

  const canvasBg = isDark ? "#0A0A0A" : "#F0F2F5";

  const renderOrderItem = useCallback(
    ({ item }: { item: OrderSummaryDTO }) => (
      <OrderCard
        order={item}
        onPress={() =>
          router.push(
            item.orderType === "marketplace_service" && item.status !== "awaiting_payment"
              ? `/service-order/${item.id}`
              : `/order/${item.id}`,
          )
        }
      />
    ),
    [],
  );

  const renderServiceOrderItem = useCallback(
    ({ item }: { item: any }) => (
      <OrderCard
        order={{
          id: String(item.id),
          orderNumber: String(item.order_number ?? ""),
          orderType: "marketplace_service",
          status: String(item.status ?? "paid"),
          paymentStatus: "paid",
          totalAmount: Number(item.total_amount ?? 0),
          title: String(item.service_name ?? "Pesanan Jasa"),
          createdAt: String(item.created_at),
        }}
        onPress={() => router.push(`/service-order/${item.id}`)}
      />
    ),
    [],
  );

  const renderLibraryItem = useCallback(
    ({ item }: { item: EntitlementDTO }) => (
      <Pressable onPress={() => router.push(`/order/${item.orderId}`)}>
        <SurfaceCard style={styles.libRow}>
          <View style={{ flex: 1, gap: 3 }}>
            <Text
              style={{ color: colors.foreground, fontFamily: FONTS.bodySemi, fontSize: 14.5 }}
              numberOfLines={2}
            >
              {item.productName}
            </Text>
            <Text style={{ color: colors.mutedForeground, fontFamily: FONTS.body, fontSize: 12 }}>
              {item.deliveryMode === "code"
                ? "Akses kode stok / lisensi"
                : `Unduhan: ${item.downloadCount}${item.downloadLimit ? `/${item.downloadLimit}` : ""}`}
            </Text>
          </View>
          <View style={[styles.dlPill, { backgroundColor: colors.surface }]}>
            <Download size={16} color={colors.foreground} />
          </View>
        </SurfaceCard>
      </Pressable>
    ),
    [colors.foreground, colors.mutedForeground, colors.surface],
  );

  function handleBack() {
    if (router.canGoBack()) router.back();
    else router.replace("/(buyer)/teras" as never);
  }

  if (!userId) {
    return (
      <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
        <TerasTopNavbar />
        <View style={[styles.subBar, { borderBottomColor: colors.border }]}>
          <Pressable onPress={handleBack} style={styles.iconBtn} accessibilityLabel="Kembali">
            <ArrowLeft size={19} color={colors.foreground} />
          </Pressable>
          <Text style={[styles.topTitle, { color: colors.foreground }]}>Pesanan Saya</Text>
          <View style={styles.iconBtn} />
        </View>
        <View style={{ flex: 1, paddingBottom: 92 }}>
          <SignInGate
            icon={<TerasProductIcon size={26} color={colors.brandInk} />}
            title="Pantau pesanan & produk dibeli"
            description="Masuk untuk melihat status pembayaran QRIS/Saldo Ebrystore, unduh produk digital, dan konfirmasi penerimaan rekber."
          />
        </View>
        <PublicBottomNav active="none" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <TerasTopNavbar />

      {/* Sub-header ringkas Pesanan Saya */}
      <View
        style={[
          styles.subBar,
          { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
        ]}
      >
        <Pressable onPress={handleBack} style={styles.iconBtn} accessibilityLabel="Kembali">
          <ArrowLeft size={19} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.topTitle, { color: colors.foreground }]}>Pesanan Saya</Text>
        <Pressable
          onPress={() => {
            hapticTick();
            router.push("/cart" as never);
          }}
          style={styles.iconBtn}
          accessibilityLabel="Keranjang"
        >
          <ShoppingCart size={19} color={colors.foreground} />
        </Pressable>
      </View>

      {/* Segmen Jenis Pesanan: Produk | Jasa | Pustaka */}
      <View style={[styles.segmentBar, { backgroundColor: colors.terasCanvas }]}>
        {(
          [
            { key: "orders", label: "Produk" },
            { key: "services", label: "Jasa Seller" },
            { key: "library", label: "Pustaka Siap" },
          ] as const
        ).map((s) => {
          const active = section === s.key;
          return (
            <Pressable
              key={s.key}
              onPress={() => {
                hapticTick();
                setSection(s.key);
              }}
              style={[
                styles.segPill,
                {
                  backgroundColor: active ? colors.primary : colors.surface,
                  borderColor: active ? colors.primary : colors.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.segPillText,
                  { color: active ? colors.primaryForeground : colors.mutedForeground },
                ]}
              >
                {s.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Pintasan terpisah menuju Riwayat TerasPPOB agar transaksi Pulsa/Data/PLN tidak bercampur */}
      <View
        style={[
          styles.ppobSwitchWrap,
          { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
        ]}
      >
        <Pressable
          onPress={() => {
            hapticTick();
            router.push("/terasppob?view=history" as never);
          }}
          accessibilityLabel="Buka riwayat transaksi TerasPPOB"
          style={({ pressed }) => [
            styles.ppobSwitchBanner,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              opacity: pressed ? 0.8 : 1,
            },
          ]}
        >
          <View style={styles.ppobSwitchLeft}>
            <View style={[styles.ppobSwitchIcon, { backgroundColor: colors.primary }]}>
              <Zap size={13} color={colors.primaryForeground} strokeWidth={2.2} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.ppobSwitchTitle, { color: colors.foreground }]} numberOfLines={1}>
                Riwayat TerasPPOB terpisah di sini
              </Text>
              <Text
                style={[styles.ppobSwitchSub, { color: colors.mutedForeground }]}
                numberOfLines={1}
              >
                Pulsa, Paket Data, Token PLN, SN &amp; Isi Saldo
              </Text>
            </View>
          </View>
          <ChevronRight size={16} color={colors.mutedForeground} />
        </Pressable>
      </View>

      {section === "orders" ? (
        <>
          {/* Shopee Underline Status Tabs (`#2`) */}
          <View
            style={[
              styles.statusTabsWrap,
              { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
            ]}
          >
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.statusTabsScroll}
            >
              {FILTERS.map((f) => {
                const active = filter === f.key;
                return (
                  <Pressable
                    key={f.key}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      hapticTick();
                      setFilter(f.key);
                    }}
                    style={[
                      styles.statusTab,
                      { borderBottomColor: active ? colors.foreground : "transparent" },
                    ]}
                  >
                    <Text
                      style={{
                        color: active ? colors.foreground : colors.mutedForeground,
                        fontFamily: active ? FONTS.bodyBold : FONTS.bodyMedium,
                        fontSize: 13,
                      }}
                    >
                      {f.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          <View style={{ flex: 1, backgroundColor: canvasBg }}>
            <FlashList
              data={ordersQ.data ?? []}
              estimatedItemSize={120}
              keyExtractor={(item) => item.id}
              contentContainerStyle={styles.listContent}
              ItemSeparatorComponent={ListItemGap10}
              refreshControl={
                <RefreshControl
                  refreshing={ordersQ.isRefetching}
                  onRefresh={() => {
                    void ordersQ.refetch().then(() => flashCheckPill("Pesanan diperbarui"));
                  }}
                  tintColor={colors.foreground}
                  colors={[colors.foreground]}
                />
              }
              renderItem={renderOrderItem}
              ListEmptyComponent={
                ordersQ.isPending ? (
                  <OrderCardSkeleton count={4} />
                ) : ordersQ.isError ? (
                  <ErrorState onRetry={() => void ordersQ.refetch()} />
                ) : (
                  <EmptyState
                    icon={<Package size={20} color={colors.mutedForeground} strokeWidth={1.8} />}
                    title="Belum ada pesanan Marketplace"
                    description="Produk digital dan jasa seller yang kamu pesan akan tampil di sini. Transaksi Pulsa & PLN ada di Riwayat TerasPPOB."
                    actionLabel="Buka Marketplace"
                    onAction={() => router.replace("/(buyer)/teras?tab=marketplace" as never)}
                  />
                )
              }
            />
          </View>
        </>
      ) : section === "services" ? (
        <View style={{ flex: 1, backgroundColor: canvasBg }}>
          <FlashList
            data={svcOrdersQ.data ?? []}
            estimatedItemSize={110}
            keyExtractor={(item: any) => item.id}
            contentContainerStyle={styles.listContent}
            ItemSeparatorComponent={ListItemGap10}
            refreshControl={
              <RefreshControl
                refreshing={svcOrdersQ.isRefetching}
                onRefresh={() => {
                  void svcOrdersQ.refetch().then(() => flashCheckPill("Pesanan jasa diperbarui"));
                }}
                tintColor={colors.foreground}
                colors={[colors.foreground]}
              />
            }
            renderItem={renderServiceOrderItem}
            ListEmptyComponent={
              svcOrdersQ.isPending ? (
                <OrderCardSkeleton count={3} />
              ) : svcOrdersQ.isError ? (
                <ErrorState onRetry={() => void svcOrdersQ.refetch()} />
              ) : (
                <EmptyState
                  icon={<Briefcase size={20} color={colors.mutedForeground} strokeWidth={1.8} />}
                  title="Belum ada pesanan jasa"
                  description="Pesan jasa desain, website, atau konsultasi seller dengan perlindungan Rekber."
                  actionLabel="Lihat Jasa Seller"
                  onAction={() => router.push("/catalog?tab=services" as never)}
                />
              )
            }
          />
        </View>
      ) : (
        <View style={{ flex: 1, backgroundColor: canvasBg }}>
          <FlashList
            data={libQ.data ?? []}
            estimatedItemSize={96}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.listContent}
            ItemSeparatorComponent={ListItemGap10}
            refreshControl={
              <RefreshControl
                refreshing={libQ.isRefetching}
                onRefresh={() => {
                  void libQ.refetch().then(() => flashCheckPill("Pustaka diperbarui"));
                }}
                tintColor={colors.foreground}
                colors={[colors.foreground]}
              />
            }
            renderItem={renderLibraryItem}
            ListEmptyComponent={
              libQ.isPending ? (
                <ListRowSkeleton rows={4} />
              ) : libQ.isError ? (
                <ErrorState onRetry={() => void libQ.refetch()} />
              ) : (
                <EmptyState
                  icon={<Download size={20} color={colors.mutedForeground} strokeWidth={1.8} />}
                  title="Pustaka produk masih kosong"
                  description="Produk digital yang sudah dibayar dan aktif akan langsung muncul di sini."
                  actionLabel="Jelajahi Marketplace"
                  onAction={() => router.replace("/(buyer)/teras?tab=marketplace" as never)}
                />
              )
            }
          />
        </View>
      )}

      <PublicBottomNav active="none" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  subBar: {
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconBtn: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
  },
  topTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 16,
    letterSpacing: -0.25,
  },
  segmentBar: {
    flexDirection: "row",
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 8,
    gap: 8,
  },
  segPill: {
    flex: 1,
    height: 34,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  segPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  ppobSwitchWrap: {
    paddingHorizontal: 14,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  ppobSwitchBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  ppobSwitchLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  ppobSwitchIcon: {
    width: 28,
    height: 28,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  ppobSwitchTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  ppobSwitchSub: {
    fontFamily: FONTS.body,
    fontSize: 11,
    marginTop: 1,
  },
  statusTabsWrap: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  statusTabsScroll: {
    paddingHorizontal: 8,
    gap: 4,
  },
  statusTab: {
    height: 40,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: 2.5,
  },
  listContent: { padding: SPACING.gutter, paddingBottom: 112 },
  libRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  dlPill: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
});
