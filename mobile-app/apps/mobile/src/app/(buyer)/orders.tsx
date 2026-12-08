import React, { useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { FlashList } from "@shopify/flash-list";
import { Briefcase, Download, Package } from "lucide-react-native";
import type { BuyerOrderFilterKey, EntitlementDTO, OrderSummaryDTO } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import { FONTS, RADIUS, SPACING } from "../../theme/tokens";
import { OrderCard } from "../../components/OrderCard";
import { SurfaceCard } from "../../components/SurfaceCard";
import { EmptyState, ErrorState, ListRowSkeleton, OrderCardSkeleton } from "../../components/States";
import { TerasProductIcon } from "../../components/BrandMarks";
import { TerasHeaderAndDrawer } from "../../components/TerasHeaderAndDrawer";
import { SignInGate } from "../../components/SignInGate";

const FILTERS: Array<{ key: BuyerOrderFilterKey; label: string }> = [
  { key: "all", label: "Semua" },
  { key: "unpaid", label: "Belum bayar" },
  { key: "active", label: "Diproses" },
  { key: "completed", label: "Selesai" },
  { key: "cancelled", label: "Batal / Refund" },
];

export default function BuyerOrdersScreen() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const { colors } = useTheme();
  const userId = useSessionStore((s) => s.userId);
  const [section, setSection] = useState<"orders" | "services" | "library">(
    tab === "library" || tab === "entitlements"
      ? "library"
      : tab === "services"
        ? "services"
        : "orders",
  );
  const [filter, setFilter] = useState<BuyerOrderFilterKey>("all");

  useEffect(() => {
    if (tab === "library" || tab === "entitlements") setSection("library");
    else if (tab === "services") setSection("services");
    else if (tab === "orders") setSection("orders");
  }, [tab]);

  const ordersQ = useQuery({
    queryKey: ["buyer-orders", filter, userId],
    queryFn: async () => (await apiRequest<OrderSummaryDTO[]>(`/v1/orders?filter=${filter}`)).data,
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

  if (!userId) {
    return (
      <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.background }]}>
        <TerasHeaderAndDrawer scrolled />
        <SignInGate
          icon={<TerasProductIcon size={26} color={colors.primary} />}
          title="Pantau pesanan & produk dibeli"
          description="Masuk untuk melihat status pembayaran QRIS/Saldo Ebrystore, unduh produk digital, dan konfirmasi penerimaan rekber."
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <TerasHeaderAndDrawer scrolled />
      <View style={[styles.header, { backgroundColor: colors.terasCanvas }]}>
        <Text style={[styles.title, { color: colors.foreground }]}>Pesanan</Text>
      </View>

      {/* Flush Threads Underline Tabs: Produk | Jasa | Pustaka */}
      <View
        style={{
          flexDirection: "row",
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: colors.border,
          backgroundColor: colors.terasCanvas,
        }}
      >
        {(
          [
            { key: "orders", label: "Produk" },
            { key: "services", label: "Jasa" },
            { key: "library", label: "Pustaka" },
          ] as const
        ).map((s) => {
          const active = section === s.key;
          return (
            <Pressable
              key={s.key}
              onPress={() => setSection(s.key)}
              style={{
                flex: 1,
                height: 42,
                alignItems: "center",
                justifyContent: "center",
                borderBottomWidth: 2,
                borderBottomColor: active ? colors.foreground : "transparent",
              }}
            >
              <Text
                style={{
                  color: active ? colors.foreground : colors.mutedForeground,
                  fontFamily: active ? FONTS.bodySemi : FONTS.bodyMedium,
                  fontSize: 13.5,
                }}
              >
                {s.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {section === "orders" ? (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0 }}
            contentContainerStyle={styles.filterRow}
          >
            {FILTERS.map((f) => {
              const active = filter === f.key;
              return (
                <Pressable
                  key={f.key}
                  onPress={() => setFilter(f.key)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.primary : colors.surface,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? colors.primaryForeground : colors.foreground,
                      fontFamily: FONTS.bodySemi,
                      fontSize: 12.5,
                    }}
                  >
                    {f.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <FlashList
            data={ordersQ.data ?? []}
            estimatedItemSize={120}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.listContent}
            ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
            refreshControl={
              <RefreshControl
                refreshing={ordersQ.isRefetching}
                onRefresh={() => void ordersQ.refetch()}
                tintColor={colors.primary}
              />
            }
            renderItem={({ item }) => (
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
            )}
            ListEmptyComponent={
              ordersQ.isPending ? (
                <OrderCardSkeleton count={4} />
              ) : ordersQ.isError ? (
                <ErrorState onRetry={() => void ordersQ.refetch()} />
              ) : (
                <EmptyState
                  icon={<Package size={20} color={colors.mutedForeground} strokeWidth={1.8} />}
                  title="Belum ada pesanan"
                  description="Produk digital dan jasa yang Anda pesan akan tampil di sini."
                  actionLabel="Jelajahi katalog"
                  onAction={() => router.push("/catalog" as never)}
                />
              )
            }
          />
        </>
      ) : section === "services" ? (
        <FlashList
          data={svcOrdersQ.data ?? []}
          estimatedItemSize={110}
          keyExtractor={(item: any) => item.id}
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
          refreshControl={
            <RefreshControl
              refreshing={svcOrdersQ.isRefetching}
              onRefresh={() => void svcOrdersQ.refetch()}
              tintColor={colors.primary}
            />
          }
          renderItem={({ item }) => (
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
          )}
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
                actionLabel="Lihat katalog jasa"
                onAction={() => router.push("/catalog?tab=services" as never)}
              />
            )
          }
        />
      ) : (
        <FlashList
          data={libQ.data ?? []}
          estimatedItemSize={96}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
          refreshControl={
            <RefreshControl
              refreshing={libQ.isRefetching}
              onRefresh={() => void libQ.refetch()}
              tintColor={colors.primary}
            />
          }
          renderItem={({ item }) => (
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
                <Download size={18} color={colors.primary} />
              </SurfaceCard>
            </Pressable>
          )}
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
                actionLabel="Jelajahi produk"
                onAction={() => router.push("/catalog?tab=products" as never)}
              />
            )
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    paddingHorizontal: SPACING.block,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  title: { fontFamily: FONTS.displayBold, fontSize: 21, letterSpacing: -0.4 },
  segmentRow: { flexDirection: "row", gap: 8 },
  segBtn: {
    flex: 1,
    minHeight: SPACING.tapMin,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  filterRow: {
    paddingHorizontal: SPACING.block,
    paddingVertical: 10,
    gap: 8,
  },
  chip: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  listContent: { padding: SPACING.block, paddingBottom: 24 },
  libRow: { flexDirection: "row", alignItems: "center", gap: 12 },
});
