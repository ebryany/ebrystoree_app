import React, { useState } from "react";
import { Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { FlashList } from "@shopify/flash-list";
import { formatIDR } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { SurfaceCard } from "../../components/SurfaceCard";
import { StatusPill } from "../../components/StatusPill";
import { CardSkeleton, EmptyState, ErrorState } from "../../components/States";

export default function SellerOrdersScreen() {
  const { colors } = useTheme();
  const [tab, setTab] = useState<"products" | "services">("products");

  const ordersQ = useQuery({
    queryKey: ["seller-orders", tab],
    queryFn: async () =>
      (
        await apiRequest<any[]>(
          tab === "products" ? "/v1/seller/orders?filter=all" : "/v1/seller/service-orders",
        )
      ).data,
  });

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Text style={[styles.title, { color: colors.foreground }]}>Pesanan Masuk</Text>
        <View style={styles.segRow}>
          {(
            [
              { key: "products", label: "Produk Digital" },
              { key: "services", label: "Pesanan Jasa" },
            ] as const
          ).map((t) => {
            const active = tab === t.key;
            return (
              <Pressable
                key={t.key}
                onPress={() => setTab(t.key)}
                style={[
                  styles.segBtn,
                  {
                    backgroundColor: active ? colors.primary : colors.surface,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
              >
                <Text style={{ color: active ? colors.primaryForeground : colors.foreground, fontWeight: "700", fontSize: 13 }}>
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <FlashList
        data={ordersQ.data ?? []}
        estimatedItemSize={112}
        keyExtractor={(item, idx) => String(item.id ?? item.order_id ?? idx)}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
        refreshControl={
          <RefreshControl refreshing={ordersQ.isRefetching} onRefresh={() => void ordersQ.refetch()} tintColor={colors.primary} />
        }
        renderItem={({ item }) => (
          <SurfaceCard style={{ gap: 8 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <StatusPill value={String(item.status ?? "pending")} kind="order" />
              <Text style={{ fontFamily: "monospace", fontSize: 11.5, color: colors.mutedForeground }}>
                {String(item.order_number ?? "")}
              </Text>
            </View>
            <Text style={{ fontSize: 14.5, fontWeight: "700", color: colors.foreground }} numberOfLines={2}>
              {String(item.product_name ?? item.marketplace_services?.name ?? item.title ?? "Pesanan Toko")}
            </Text>
            <Text style={[{ fontSize: 13, fontWeight: "700", color: colors.price }, TYPOGRAPHY.tabular]}>
              {formatIDR(Number(item.total_amount ?? item.seller_amount ?? 0))}
            </Text>
          </SurfaceCard>
        )}
        ListEmptyComponent={
          ordersQ.isPending ? (
            <CardSkeleton rows={3} />
          ) : ordersQ.isError ? (
            <ErrorState onRetry={() => void ordersQ.refetch()} />
          ) : (
            <EmptyState
              title="Belum ada pesanan masuk"
              description="Pesanan pelanggan akan muncul secara otomatis di daftar ini."
            />
          )
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { paddingHorizontal: SPACING.block, paddingVertical: 12, borderBottomWidth: 1, gap: 10 },
  title: { fontSize: 20, fontWeight: "800" },
  segRow: { flexDirection: "row", gap: 8 },
  segBtn: {
    flex: 1,
    minHeight: SPACING.tapMin,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  list: { padding: SPACING.block, paddingBottom: 24 },
});
