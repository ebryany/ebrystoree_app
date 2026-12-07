import React, { useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { FlashList } from "@shopify/flash-list";
import { Bell, Search, ShieldCheck } from "lucide-react-native";
import type { ProductCardDTO, ServiceCardDTO } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import { RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { ProductCard } from "../../components/ProductCard";
import { CardSkeleton, EmptyState, ErrorState } from "../../components/States";

interface CatalogHomeResponse {
  categories: Array<{ id: string; name: string; slug: string }>;
  featuredProducts: ProductCardDTO[];
  featuredServices: ServiceCardDTO[];
}

export default function BuyerExploreScreen() {
  const { colors } = useTheme();
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const unreadNotif = useSessionStore((s) => s.bootstrap?.badges.unreadNotifications ?? 0);
  const pendingOrders = useSessionStore((s) => s.bootstrap?.badges.pendingBuyerOrders ?? 0);

  const homeQ = useQuery({
    queryKey: ["catalog-home"],
    queryFn: async () => (await apiRequest<CatalogHomeResponse>("/v1/catalog/home", { auth: false })).data,
  });

  const productsQ = useQuery({
    queryKey: ["catalog-products", activeCategory],
    queryFn: async () => {
      const qs = activeCategory ? `?category=${encodeURIComponent(activeCategory)}` : "";
      return (await apiRequest<ProductCardDTO[]>(`/v1/catalog/products${qs}`, { auth: false })).data;
    },
  });

  const products = productsQ.data ?? homeQ.data?.featuredProducts ?? [];

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={[styles.topBar, { borderBottomColor: colors.border, backgroundColor: colors.card }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Cari produk, jasa, atau toko"
          onPress={() => router.push("/modals/omni-search")}
          style={[styles.searchBox, { backgroundColor: colors.muted, borderColor: colors.border }]}
        >
          <Search size={17} color={colors.mutedForeground} />
          <Text style={[styles.searchPlaceholder, { color: colors.mutedForeground }]} numberOfLines={1}>
            Cari produk digital, jasa, atau toko...
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Notifikasi"
          onPress={() => router.push("/notifications")}
          style={[styles.bellBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <Bell size={19} color={colors.foreground} />
          {unreadNotif > 0 ? (
            <View style={[styles.badgeDot, { backgroundColor: colors.primary }]}>
              <Text style={[styles.badgeText, TYPOGRAPHY.tabular, { color: colors.primaryForeground }]}>
                {unreadNotif > 9 ? "9+" : unreadNotif}
              </Text>
            </View>
          ) : null}
        </Pressable>
      </View>

      <FlashList
        data={products}
        numColumns={2}
        estimatedItemSize={245}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={homeQ.isRefetching || productsQ.isRefetching}
            onRefresh={() => {
              void homeQ.refetch();
              void productsQ.refetch();
            }}
            tintColor={colors.primary}
          />
        }
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            {pendingOrders > 0 ? (
              <Pressable
                onPress={() => router.push("/(buyer)/orders")}
                style={[
                  styles.actionBanner,
                  { backgroundColor: colors.warningSoft, borderColor: colors.warning },
                ]}
              >
                <ShieldCheck size={18} color={colors.warningText} />
                <Text style={[styles.actionText, { color: colors.foreground }]}>
                  Ada {pendingOrders} pesanan yang memerlukan tindakan Anda. Ketuk untuk melihat.
                </Text>
              </Pressable>
            ) : null}

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.catRow}
            >
              <Pressable
                onPress={() => setActiveCategory(null)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: activeCategory === null ? colors.primary : colors.card,
                    borderColor: activeCategory === null ? colors.primary : colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: activeCategory === null ? colors.primaryForeground : colors.foreground },
                  ]}
                >
                  Semua
                </Text>
              </Pressable>
              {(homeQ.data?.categories ?? []).map((cat) => {
                const selected = activeCategory === cat.slug;
                return (
                  <Pressable
                    key={cat.id}
                    onPress={() => setActiveCategory(selected ? null : cat.slug)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: selected ? colors.primary : colors.card,
                        borderColor: selected ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        { color: selected ? colors.primaryForeground : colors.foreground },
                      ]}
                    >
                      {cat.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
              Produk Digital Pilihan
            </Text>
          </View>
        }
        renderItem={({ item, index }) => (
          <View style={{ flex: 1, paddingLeft: index % 2 === 1 ? 6 : 0, paddingRight: index % 2 === 0 ? 6 : 0, paddingBottom: 12 }}>
            <ProductCard
              item={item}
              onPress={() => router.push(`/product/${item.slug}`)}
            />
          </View>
        )}
        ListEmptyComponent={
          productsQ.isPending ? (
            <CardSkeleton rows={3} />
          ) : productsQ.isError ? (
            <ErrorState onRetry={() => void productsQ.refetch()} />
          ) : (
            <EmptyState
              title="Belum ada produk di kategori ini"
              description="Coba pilih kategori lain atau cari produk melalui kolom pencarian."
            />
          )
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: SPACING.block,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  searchBox: {
    flex: 1,
    minHeight: SPACING.tapMin,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
  },
  searchPlaceholder: { fontSize: 13.5, flex: 1 },
  bellBtn: {
    width: SPACING.tapMin,
    height: SPACING.tapMin,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeDot: {
    position: "absolute",
    top: 4,
    right: 4,
    minWidth: 16,
    height: 16,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  badgeText: { fontSize: 9.5, fontWeight: "700" },
  listContent: { paddingHorizontal: SPACING.block, paddingBottom: 24 },
  headerBlock: { gap: 12, paddingTop: 12, paddingBottom: 12 },
  actionBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
  },
  actionText: { flex: 1, fontSize: 13, fontWeight: "600", lineHeight: 18 },
  catRow: { gap: 8 },
  chip: {
    minHeight: SPACING.tapMin,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  chipText: { fontSize: 12.5, fontWeight: "600" },
  sectionTitle: { fontSize: 17, fontWeight: "700", marginTop: 4 },
});
