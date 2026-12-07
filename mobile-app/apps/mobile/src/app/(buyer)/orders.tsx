import React, { useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { FlashList } from "@shopify/flash-list";
import { Download } from "lucide-react-native";
import type { BuyerOrderFilterKey, EntitlementDTO, OrderSummaryDTO } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { RADIUS, SPACING } from "../../theme/tokens";
import { OrderCard } from "../../components/OrderCard";
import { SurfaceCard } from "../../components/SurfaceCard";
import { CardSkeleton, EmptyState, ErrorState } from "../../components/States";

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
  const [section, setSection] = useState<"orders" | "library">(tab === "library" ? "library" : "orders");
  const [filter, setFilter] = useState<BuyerOrderFilterKey>("all");

  useEffect(() => {
    if (tab === "library") setSection("library");
    else if (tab === "orders") setSection("orders");
  }, [tab]);

  const ordersQ = useQuery({
    queryKey: ["buyer-orders", filter],
    queryFn: async () => (await apiRequest<OrderSummaryDTO[]>(`/v1/orders?filter=${filter}`)).data,
    enabled: section === "orders",
  });

  const libQ = useQuery({
    queryKey: ["buyer-entitlements"],
    queryFn: async () => (await apiRequest<EntitlementDTO[]>("/v1/orders/entitlements")).data,
    enabled: section === "library",
  });

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Text style={[styles.title, { color: colors.foreground }]}>Pesanan & Pustaka</Text>
        <View style={styles.segmentRow}>
          {(
            [
              { key: "orders", label: "Pesanan Saya" },
              { key: "library", label: "Produk Saya" },
            ] as const
          ).map((s) => {
            const active = section === s.key;
            return (
              <Pressable
                key={s.key}
                onPress={() => setSection(s.key)}
                style={[
                  styles.segBtn,
                  {
                    backgroundColor: active ? colors.primary : colors.surface,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
              >
                <Text style={{ color: active ? colors.primaryForeground : colors.foreground, fontWeight: "700", fontSize: 13 }}>
                  {s.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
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
                      backgroundColor: active ? colors.primary : colors.card,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text style={{ color: active ? colors.primaryForeground : colors.mutedForeground, fontSize: 12.5, fontWeight: "600" }}>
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
              <RefreshControl refreshing={ordersQ.isRefetching} onRefresh={() => void ordersQ.refetch()} tintColor={colors.primary} />
            }
            renderItem={({ item }) => (
              <OrderCard order={item} onPress={() => router.push(`/order/${item.id}`)} />
            )}
            ListEmptyComponent={
              ordersQ.isPending ? (
                <CardSkeleton rows={3} />
              ) : ordersQ.isError ? (
                <ErrorState onRetry={() => void ordersQ.refetch()} />
              ) : (
                <EmptyState
                  title="Belum ada pesanan"
                  description="Produk digital dan jasa yang Anda pesan akan tampil di sini."
                  actionLabel="Jelajahi katalog"
                  onAction={() => router.push("/(buyer)")}
                />
              )
            }
          />
        </>
      ) : (
        <FlashList
          data={libQ.data ?? []}
          estimatedItemSize={96}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
          refreshControl={
            <RefreshControl refreshing={libQ.isRefetching} onRefresh={() => void libQ.refetch()} tintColor={colors.primary} />
          }
          renderItem={({ item }) => (
            <Pressable onPress={() => router.push(`/order/${item.orderId}`)}>
              <SurfaceCard style={styles.libRow}>
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={{ color: colors.foreground, fontSize: 14.5, fontWeight: "700" }} numberOfLines={2}>
                    {item.productName}
                  </Text>
                  <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>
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
              <CardSkeleton rows={3} />
            ) : libQ.isError ? (
              <ErrorState onRetry={() => void libQ.refetch()} />
            ) : (
              <EmptyState
                title="Pustaka produk masih kosong"
                description="Produk digital yang sudah dibayar dan aktif akan langsung muncul di sini."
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
    paddingVertical: 12,
    borderBottomWidth: 1,
    gap: 10,
  },
  title: { fontSize: 20, fontWeight: "800" },
  segmentRow: { flexDirection: "row", gap: 8 },
  segBtn: {
    flex: 1,
    minHeight: SPACING.tapMin,
    borderRadius: RADIUS.control,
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
    minHeight: SPACING.tapMin,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  listContent: { padding: SPACING.block, paddingBottom: 24 },
  libRow: { flexDirection: "row", alignItems: "center", gap: 12 },
});
