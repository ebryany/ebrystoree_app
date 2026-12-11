import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { router } from "expo-router";
import { FlashList } from "@shopify/flash-list";
import { Image } from "expo-image";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpDown,
  BadgeCheck,
  Briefcase,
  Package,
  ReceiptText,
  Search,
  ShoppingCart,
  Star,
  Store,
  Tag,
  Zap,
} from "lucide-react-native";
import {
  formatIDR,
  priceDetails,
  type CatalogStoreSummaryDTO,
  type ProductCardDTO,
  type ServiceCardDTO,
} from "@ebrystore/shared";

import { apiRequest } from "../services/api";
import { hapticTick } from "../services/haptics";
import { useSessionStore } from "../store/sessionStore";
import { useCartStore } from "../store/cartStore";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS, TYPOGRAPHY } from "../theme/tokens";
import { useWebHorizontalDrag } from "./SwipePager";
import { ServiceCard } from "./ServiceCard";
import { EmptyState, ErrorState, ProductGridSkeleton } from "./States";

type MarketMode = "explore" | "products" | "services" | "discount" | "stores";
type SortKey = "newest" | "popular" | "price_asc" | "price_desc";

interface CatalogHomeResponse {
  categories: Array<{ id: string; name: string; slug: string }>;
  featuredProducts: ProductCardDTO[];
  bestSellers: ProductCardDTO[];
  featuredServices: ServiceCardDTO[];
  popularStores: CatalogStoreSummaryDTO[];
}

const MARKET_MODES: Array<{ id: MarketMode; label: string }> = [
  { id: "explore", label: "Pilihan Hari Ini" },
  { id: "products", label: "Produk Digital" },
  { id: "services", label: "Jasa Seller" },
  { id: "discount", label: "Diskon" },
  { id: "stores", label: "Toko" },
];

/**
 * Tab 3 (`Marketplace`) monokrom Obsidian/Putih ala Etalase Ebrystore Official + Shopee:
 * - Seluruh pil aktif, harga, badge Official, dan CTA memakai hitam solid (`#111418`) di atas putih (`#FFFFFF`).
 * - Dilengkapi Floating iOS Glass Bottom Nav khusus Marketplace ala Shopee / ShopeePay
 *   (`Beranda | Jasa | [PPOB] | Pesanan | Dompet`).
 */
export const MarketplaceTabPane = React.memo(function MarketplaceTabPane({
  isActive,
}: {
  isActive: boolean;
}) {
  const { colors, isDark } = useTheme();
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const cartItems = useCartStore((s) => s.items);
  const cartCount = useMemo(
    () => cartItems.reduce((sum, it) => sum + it.quantity, 0),
    [cartItems],
  );
  const pendingOrders = bootstrap?.badges.pendingBuyerOrders ?? 0;

  const modeScrollRef = useRef<ScrollView>(null);
  const catScrollRef = useRef<ScrollView>(null);
  const storeRailRef = useRef<ScrollView>(null);

  useWebHorizontalDrag(modeScrollRef, { stopOuterPager: true });
  useWebHorizontalDrag(catScrollRef, { stopOuterPager: true });
  useWebHorizontalDrag(storeRailRef, { stopOuterPager: true });

  const [mode, setMode] = useState<MarketMode>("explore");
  const [activeCat, setActiveCat] = useState<string | null>(null);
  const [officialOnly, setOfficialOnly] = useState(false);
  const [sort, setSort] = useState<SortKey>("newest");

  const homeQ = useQuery({
    queryKey: ["marketplace-home-tab"],
    queryFn: async () =>
      (await apiRequest<CatalogHomeResponse>("/v1/catalog/home", { auth: false })).data,
    enabled: isActive || true,
    staleTime: 45_000,
  });

  const needsFilteredProducts =
    mode === "products" ||
    mode === "discount" ||
    activeCat !== null ||
    officialOnly ||
    sort !== "newest";

  const productsQ = useQuery({
    queryKey: [
      "marketplace-products-tab",
      activeCat ?? "",
      mode === "discount",
      officialOnly,
      sort,
    ],
    queryFn: async () => {
      const qs = new URLSearchParams();
      if (activeCat) qs.set("category", activeCat);
      if (mode === "discount") qs.set("discount", "true");
      if (officialOnly) qs.set("official", "true");
      if (sort !== "newest") qs.set("sort", sort);
      qs.set("limit", "30");
      return (
        await apiRequest<ProductCardDTO[]>(`/v1/catalog/products?${qs.toString()}`, {
          auth: false,
        })
      ).data;
    },
    enabled: needsFilteredProducts,
    staleTime: 30_000,
  });

  const servicesQ = useQuery({
    queryKey: ["marketplace-services-tab"],
    queryFn: async () =>
      (await apiRequest<ServiceCardDTO[]>("/v1/catalog/services", { auth: false })).data,
    enabled: mode === "services",
    staleTime: 30_000,
  });

  const exploreProducts = useMemo(() => {
    const merged: ProductCardDTO[] = [];
    const seen = new Set<string>();
    for (const list of [homeQ.data?.bestSellers ?? [], homeQ.data?.featuredProducts ?? []]) {
      for (const p of list) {
        if (seen.has(p.id)) continue;
        seen.add(p.id);
        merged.push(p);
      }
    }
    return merged;
  }, [homeQ.data]);

  const listData: any[] = useMemo(() => {
    if (mode === "stores") return homeQ.data?.popularStores ?? [];
    if (mode === "services") return servicesQ.data ?? homeQ.data?.featuredServices ?? [];
    if (needsFilteredProducts) return productsQ.data ?? [];
    return exploreProducts;
  }, [
    exploreProducts,
    homeQ.data?.featuredServices,
    homeQ.data?.popularStores,
    mode,
    needsFilteredProducts,
    productsQ.data,
    servicesQ.data,
  ]);

  const isLoading =
    (mode === "stores" && homeQ.isPending) ||
    (mode === "services" && servicesQ.isPending && !homeQ.data?.featuredServices?.length) ||
    (mode !== "stores" &&
      mode !== "services" &&
      (needsFilteredProducts ? productsQ.isPending : homeQ.isPending));

  const isError =
    (mode === "services" && servicesQ.isError) ||
    (needsFilteredProducts ? productsQ.isError : homeQ.isError);

  const cycleSort = useCallback(() => {
    hapticTick();
    setSort((prev) =>
      prev === "newest"
        ? "popular"
        : prev === "popular"
          ? "price_asc"
          : prev === "price_asc"
            ? "price_desc"
            : "newest",
    );
  }, []);

  const sortLabel =
    sort === "newest"
      ? "Terbaru"
      : sort === "popular"
        ? "Terlaris"
        : sort === "price_asc"
          ? "Termurah"
          : "Termahal";

  const canvasBg = isDark ? "#0A0A0A" : "#F3F4F6";
  const circleBg = isDark ? "rgba(255,255,255,0.08)" : "#F2F4F7";
  const pillIdleBg = isDark ? "rgba(255,255,255,0.08)" : "#EEF0F4";

  const renderItem = useCallback(
    ({ item, index }: { item: any; index: number }) => {
      if (mode === "stores") {
        const s = item as CatalogStoreSummaryDTO;
        return (
          <View style={styles.storeRowWrap}>
            <Pressable
              onPress={() => {
                hapticTick();
                router.push(`/store/${s.slug}` as never);
              }}
              style={({ pressed }) => [
                styles.storeListCard,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <View
                style={[
                  styles.storeLogoBox,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                {s.logoUrl ? (
                  <Image
                    source={{ uri: s.logoUrl }}
                    style={styles.fillImg}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                ) : (
                  <Store size={20} color={colors.foreground} />
                )}
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <Text
                    style={[styles.storeCardName, { color: colors.foreground }]}
                    numberOfLines={1}
                  >
                    {s.name}
                  </Text>
                  <BadgeCheck size={14} color={colors.foreground} />
                </View>
                <Text
                  style={[styles.storeCardDesc, { color: colors.mutedForeground }]}
                  numberOfLines={1}
                >
                  {s.description || `${s.productCount} produk digital tersedia`}
                </Text>
                <Text
                  style={[styles.storeCardMeta, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                  numberOfLines={1}
                >
                  {s.productCount} produk aktif
                </Text>
              </View>
              <View style={[styles.visitBtn, { borderColor: colors.foreground }]}>
                <Text style={[styles.visitBtnText, { color: colors.foreground }]}>Kunjungi</Text>
              </View>
            </Pressable>
          </View>
        );
      }

      const cellPad =
        index % 2 === 0 ? { paddingLeft: 10, paddingRight: 4 } : { paddingLeft: 4, paddingRight: 10 };

      if (mode === "services") {
        const svc = item as ServiceCardDTO;
        return (
          <View style={[styles.gridCell, cellPad]}>
            <ServiceCard item={svc} onPress={() => router.push(`/service/${svc.id}`)} />
          </View>
        );
      }

      const prod = item as ProductCardDTO;
      return (
        <View style={[styles.gridCell, cellPad]}>
          <ShopeeProductTile
            item={prod}
            onPress={() => {
              hapticTick();
              router.push(`/product/${prod.slug}`);
            }}
          />
        </View>
      );
    },
    [colors, mode],
  );

  const popularStores = homeQ.data?.popularStores ?? [];
  const categories = homeQ.data?.categories ?? [];
  const showProductFilters = mode === "explore" || mode === "products" || mode === "discount";

  return (
    <View style={[styles.root, { backgroundColor: canvasBg }]}>
      <FlashList
        key={mode === "stores" ? "stores-1col" : "market-2col"}
        data={listData}
        numColumns={mode === "stores" ? 1 : 2}
        estimatedItemSize={mode === "stores" ? 84 : 268}
        keyExtractor={(it: any) => String(it.id)}
        renderItem={renderItem}
        contentContainerStyle={{ paddingBottom: 32 }}
        refreshControl={
          <RefreshControl
            refreshing={homeQ.isRefetching || productsQ.isRefetching || servicesQ.isRefetching}
            onRefresh={() => {
              void homeQ.refetch();
              if (needsFilteredProducts) void productsQ.refetch();
              if (mode === "services") void servicesQ.refetch();
            }}
            tintColor={colors.foreground}
            colors={[colors.foreground]}
          />
        }
        ListHeaderComponent={
          <View style={{ marginBottom: 8 }}>
            {/* Header Marketplace Monokrom Bersih */}
            <View style={[styles.topBlock, { backgroundColor: colors.terasCanvas }]}>
              <View style={styles.headRow}>
                <Text style={[styles.pageTitle, { color: colors.foreground }]}>Marketplace</Text>

                <View style={styles.headActions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Pesanan Saya"
                    onPress={() => {
                      hapticTick();
                      router.push("/(buyer)/orders" as never);
                    }}
                    style={({ pressed }) => [
                      styles.iconCircle,
                      { backgroundColor: circleBg, opacity: pressed ? 0.72 : 1 },
                    ]}
                  >
                    <ReceiptText size={18} color={colors.foreground} />
                    {pendingOrders > 0 ? (
                      <View style={[styles.badge, { backgroundColor: colors.primary }]}>
                        <Text
                          style={[
                            styles.badgeText,
                            TYPOGRAPHY.tabular,
                            { color: colors.primaryForeground },
                          ]}
                        >
                          {pendingOrders > 9 ? "9+" : pendingOrders}
                        </Text>
                      </View>
                    ) : null}
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Keranjang Belanja"
                    onPress={() => {
                      hapticTick();
                      router.push("/cart" as never);
                    }}
                    style={({ pressed }) => [
                      styles.iconCircle,
                      { backgroundColor: circleBg, opacity: pressed ? 0.72 : 1 },
                    ]}
                  >
                    <ShoppingCart size={18} color={colors.foreground} />
                    {cartCount > 0 ? (
                      <View style={[styles.badge, { backgroundColor: colors.primary }]}>
                        <Text
                          style={[
                            styles.badgeText,
                            TYPOGRAPHY.tabular,
                            { color: colors.primaryForeground },
                          ]}
                        >
                          {cartCount > 9 ? "9+" : cartCount}
                        </Text>
                      </View>
                    ) : null}
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Cari produk dan jasa"
                    onPress={() => {
                      hapticTick();
                      router.push("/modals/omni-search" as never);
                    }}
                    style={({ pressed }) => [
                      styles.iconCircle,
                      { backgroundColor: circleBg, opacity: pressed ? 0.72 : 1 },
                    ]}
                  >
                    <Search size={18} color={colors.foreground} />
                  </Pressable>
                </View>
              </View>

              {/* Pil Cepat Monokrom Hitam di atas Putih (selaras Store Ebrystore Official) */}
              <ScrollView
                ref={modeScrollRef}
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.pillRow}
              >
                {MARKET_MODES.map((m) => {
                  const active = mode === m.id;
                  return (
                    <Pressable
                      key={m.id}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                      onPress={() => {
                        hapticTick();
                        setMode(m.id);
                        if (m.id !== "products" && m.id !== "explore") setActiveCat(null);
                      }}
                      style={({ pressed }) => [
                        styles.modePill,
                        {
                          backgroundColor: active ? colors.primary : pillIdleBg,
                          opacity: pressed ? 0.82 : 1,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.modePillText,
                          { color: active ? colors.primaryForeground : colors.foreground },
                        ]}
                      >
                        {m.label}
                      </Text>
                    </Pressable>
                  );
                })}

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Buka TerasPPOB"
                  onPress={() => {
                    hapticTick();
                    router.push("/terasppob" as never);
                  }}
                  style={({ pressed }) => [
                    styles.modePill,
                    {
                      backgroundColor: colors.card,
                      borderWidth: 1,
                      borderColor: colors.borderStrong,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Zap size={13} color={colors.foreground} strokeWidth={2.3} />
                  <Text style={[styles.modePillText, { color: colors.foreground }]}>
                    TerasPPOB
                  </Text>
                </Pressable>
              </ScrollView>

              {/* Filter Kategori + Urutan Monokrom */}
              {showProductFilters && categories.length > 0 ? (
                <ScrollView
                  ref={catScrollRef}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.catRow}
                >
                  <Pressable
                    onPress={cycleSort}
                    style={[
                      styles.filterChip,
                      {
                        backgroundColor: sort !== "newest" ? colors.primary : colors.surface,
                        borderColor: sort !== "newest" ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <ArrowUpDown
                      size={12}
                      color={sort !== "newest" ? colors.primaryForeground : colors.mutedForeground}
                    />
                    <Text
                      style={[
                        styles.filterChipText,
                        { color: sort !== "newest" ? colors.primaryForeground : colors.foreground },
                      ]}
                    >
                      {sortLabel}
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      hapticTick();
                      setOfficialOnly((v) => !v);
                    }}
                    style={[
                      styles.filterChip,
                      {
                        backgroundColor: officialOnly ? colors.primary : colors.surface,
                        borderColor: officialOnly ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <BadgeCheck
                      size={12.5}
                      color={officialOnly ? colors.primaryForeground : colors.mutedForeground}
                    />
                    <Text
                      style={[
                        styles.filterChipText,
                        { color: officialOnly ? colors.primaryForeground : colors.foreground },
                      ]}
                    >
                      Official
                    </Text>
                  </Pressable>

                  {categories.map((cat) => {
                    const active = activeCat === cat.slug;
                    return (
                      <Pressable
                        key={cat.id}
                        onPress={() => {
                          hapticTick();
                          setActiveCat(active ? null : cat.slug);
                        }}
                        style={[
                          styles.filterChip,
                          {
                            backgroundColor: active ? colors.primary : colors.surface,
                            borderColor: active ? colors.primary : colors.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.filterChipText,
                            { color: active ? colors.primaryForeground : colors.foreground },
                          ]}
                        >
                          {cat.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              ) : null}
            </View>

            {/* Rail Horizontal Toko Pilihan */}
            {mode === "explore" && popularStores.length > 0 && !activeCat && !officialOnly ? (
              <View style={[styles.storesRailBlock, { backgroundColor: colors.terasCanvas }]}>
                <View style={styles.sectionHead}>
                  <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                    Toko Pilihan
                  </Text>
                  <Pressable onPress={() => setMode("stores")} hitSlop={8}>
                    <Text style={[styles.seeAllText, { color: colors.foreground }]}>
                      Lihat semua
                    </Text>
                  </Pressable>
                </View>

                <ScrollView
                  ref={storeRailRef}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.storesRail}
                >
                  {popularStores.slice(0, 8).map((s) => (
                    <Pressable
                      key={s.id}
                      onPress={() => {
                        hapticTick();
                        router.push(`/store/${s.slug}` as never);
                      }}
                      style={({ pressed }) => [
                        styles.storeMiniCard,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                          opacity: pressed ? 0.8 : 1,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.storeMiniAvatar,
                          { backgroundColor: colors.card, borderColor: colors.border },
                        ]}
                      >
                        {s.logoUrl ? (
                          <Image
                            source={{ uri: s.logoUrl }}
                            style={styles.fillImg}
                            contentFit="cover"
                            cachePolicy="memory-disk"
                          />
                        ) : (
                          <Store size={16} color={colors.foreground} />
                        )}
                      </View>
                      <Text
                        style={[styles.storeMiniName, { color: colors.foreground }]}
                        numberOfLines={1}
                      >
                        {s.name}
                      </Text>
                      <Text
                        style={[
                          styles.storeMiniCount,
                          TYPOGRAPHY.tabular,
                          { color: colors.mutedForeground },
                        ]}
                        numberOfLines={1}
                      >
                        {s.productCount} produk
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            ) : null}

            {/* Judul Grid Produk */}
            <View style={styles.gridHeader}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                {mode === "stores"
                  ? "Semua Toko Aktif"
                  : mode === "services"
                    ? "Jasa Seller Ber-Escrow"
                    : mode === "discount"
                      ? "Promo & Diskon Hari Ini"
                      : activeCat
                        ? `Kategori ${categories.find((c) => c.slug === activeCat)?.name ?? activeCat}`
                        : "Pilihan Hari Ini"}
              </Text>
              <Text
                style={[styles.countLabel, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}
              >
                {listData.length} item
              </Text>
            </View>
          </View>
        }
        ListEmptyComponent={
          isLoading ? (
            <View style={{ paddingHorizontal: 12 }}>
              <ProductGridSkeleton count={6} />
            </View>
          ) : isError ? (
            <View style={{ padding: 16 }}>
              <ErrorState
                title="Marketplace belum dapat dimuat"
                onRetry={() => {
                  void homeQ.refetch();
                  if (needsFilteredProducts) void productsQ.refetch();
                  if (mode === "services") void servicesQ.refetch();
                }}
              />
            </View>
          ) : (
            <View style={{ padding: 20 }}>
              <EmptyState
                icon={
                  mode === "services" ? (
                    <Briefcase size={20} color={colors.mutedForeground} />
                  ) : mode === "discount" ? (
                    <Tag size={20} color={colors.mutedForeground} />
                  ) : (
                    <Package size={20} color={colors.mutedForeground} />
                  )
                }
                title="Belum ada item yang cocok"
                description="Coba reset filter kategori atau pilih segmen lainnya."
                actionLabel="Reset filter"
                onAction={() => {
                  setMode("explore");
                  setActiveCat(null);
                  setOfficialOnly(false);
                  setSort("newest");
                }}
              />
            </View>
          )
        }
      />
    </View>
  );
});

/**
 * Kartu Produk 2-Kolom khas Shopee berpalet Monokrom Hitam-Putih (selaras Store Ebrystore Official).
 */
const ShopeeProductTile = React.memo(function ShopeeProductTile({
  item,
  onPress,
}: {
  item: ProductCardDTO;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const pricing = priceDetails(item.price, item.discountPrice);
  const official = Boolean(item.isOfficial);
  const sellerName = official ? item.storeName || "Ebrystore Official" : item.storeName;
  const isSupplier = typeof item.supplierAvailable === "boolean";
  const isSoldOut = isSupplier
    ? !item.supplierAvailable
    : (item.deliveryMode === "code" || item.deliveryMode === "unique") &&
      item.stockCount != null &&
      item.stockCount < 1;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${item.name}, ${formatIDR(pricing.effectivePrice)}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.shopeeCard,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          transform: [{ scale: pressed ? 0.985 : 1 }],
        },
      ]}
    >
      <View style={[styles.thumbBox, { backgroundColor: colors.surface }]}>
        {item.thumbnailUrl ? (
          <Image
            source={{ uri: item.thumbnailUrl }}
            style={[styles.fillImg, isSoldOut && { opacity: 0.5 }]}
            contentFit="cover"
            cachePolicy="memory-disk"
            recyclingKey={`mp-${item.id}`}
            transition={100}
          />
        ) : (
          <View style={styles.thumbFallback}>
            <Package size={26} color={colors.mutedForeground} strokeWidth={1.7} />
          </View>
        )}

        {official ? (
          <View style={[styles.badgeLeft, { backgroundColor: colors.primary }]}>
            <Text style={[styles.badgeMiniText, { color: colors.primaryForeground }]}>
              Official
            </Text>
          </View>
        ) : item.soldCount >= 10 ? (
          <View style={[styles.badgeLeft, { backgroundColor: colors.primary }]}>
            <Text style={[styles.badgeMiniText, { color: colors.primaryForeground }]}>
              Terlaris
            </Text>
          </View>
        ) : null}

        {pricing.hasDiscount ? (
          <View style={[styles.badgeRight, { backgroundColor: colors.destructiveSoft }]}>
            <Text
              style={[
                styles.badgeMiniText,
                TYPOGRAPHY.tabular,
                { color: colors.destructiveText },
              ]}
            >
              -{pricing.discountPercent}%
            </Text>
          </View>
        ) : null}

        {isSoldOut ? (
          <View style={[styles.soldOutTag, { backgroundColor: "rgba(17,20,24,0.82)" }]}>
            <Text style={styles.soldOutText}>Habis</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.cardBody}>
        <Text style={[styles.prodTitle, { color: colors.foreground }]} numberOfLines={2}>
          {item.name}
        </Text>

        <View style={styles.priceRow}>
          <Text
            style={[styles.prodPrice, TYPOGRAPHY.tabular, { color: colors.foreground }]}
            numberOfLines={1}
          >
            {formatIDR(pricing.effectivePrice)}
          </Text>
          {pricing.hasDiscount ? (
            <Text
              style={[styles.prodOrig, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}
              numberOfLines={1}
            >
              {formatIDR(pricing.originalPrice)}
            </Text>
          ) : null}
        </View>

        <View style={styles.statsLine}>
          {item.ratingAvg > 0 ? (
            <View style={styles.ratingBox}>
              <Star size={11} color="#F59E0B" fill="#F59E0B" />
              <Text style={[styles.statText, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                {item.ratingAvg.toFixed(1)}
              </Text>
            </View>
          ) : null}
          {item.soldCount > 0 ? (
            <Text style={[styles.statText, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
              {item.soldCount} terjual
            </Text>
          ) : (
            <Text style={[styles.statText, { color: colors.mutedForeground }]}>Digital instan</Text>
          )}
        </View>

        {sellerName ? (
          <View style={styles.sellerLine}>
            {official ? <BadgeCheck size={12} color={colors.foreground} /> : null}
            <Text style={[styles.sellerText, { color: colors.mutedForeground }]} numberOfLines={1}>
              {sellerName}
            </Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  root: {
    flex: 1,
    position: "relative",
  },
  topBlock: {
    paddingBottom: 10,
  },
  headRow: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  pageTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 22,
    letterSpacing: -0.4,
  },
  headActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  badge: {
    position: "absolute",
    top: -2,
    right: -3,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10,
  },
  pillRow: {
    paddingHorizontal: 14,
    paddingBottom: 8,
    gap: 8,
  },
  modePill: {
    height: 35,
    borderRadius: RADIUS.full,
    paddingHorizontal: 15,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  modePillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  catRow: {
    paddingHorizontal: 14,
    paddingTop: 2,
    gap: 7,
  },
  filterChip: {
    height: 30,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    paddingHorizontal: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  filterChipText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
  },
  storesRailBlock: {
    marginTop: 6,
    paddingVertical: 12,
  },
  sectionHead: {
    paddingHorizontal: 14,
    paddingBottom: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 15.5,
    letterSpacing: -0.2,
  },
  seeAllText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  storesRail: {
    paddingHorizontal: 14,
    gap: 8,
  },
  storeMiniCard: {
    width: 110,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    alignItems: "center",
    gap: 5,
  },
  storeMiniAvatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  storeMiniName: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
    textAlign: "center",
  },
  storeMiniCount: {
    fontFamily: FONTS.body,
    fontSize: 10.5,
  },
  gridHeader: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 2,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  countLabel: {
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  gridCell: {
    flex: 1,
    paddingBottom: 8,
  },
  shopeeCard: {
    flex: 1,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  thumbBox: {
    width: "100%",
    aspectRatio: 1,
    position: "relative",
    overflow: "hidden",
  },
  fillImg: {
    width: "100%",
    height: "100%",
  },
  thumbFallback: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeLeft: {
    position: "absolute",
    top: 7,
    left: 0,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderTopRightRadius: 6,
    borderBottomRightRadius: 6,
  },
  badgeRight: {
    position: "absolute",
    top: 7,
    right: 7,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  badgeMiniText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10.5,
  },
  soldOutTag: {
    position: "absolute",
    bottom: 6,
    right: 6,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 5,
  },
  soldOutText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10,
    color: "#FFFFFF",
  },
  cardBody: {
    padding: 9.5,
    gap: 4,
    flex: 1,
  },
  prodTitle: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
    lineHeight: 17,
    minHeight: 34,
  },
  priceRow: {
    flexDirection: "row",
    alignItems: "baseline",
    flexWrap: "wrap",
    gap: 5,
  },
  prodPrice: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14.5,
  },
  prodOrig: {
    fontFamily: FONTS.body,
    fontSize: 11,
    textDecorationLine: "line-through",
  },
  statsLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  ratingBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2.5,
  },
  statText: {
    fontFamily: FONTS.body,
    fontSize: 11,
  },
  sellerLine: {
    marginTop: "auto",
    paddingTop: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  sellerText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 11,
  },
  storeRowWrap: {
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  storeListCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  storeLogoBox: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  storeCardName: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14.5,
    flexShrink: 1,
  },
  storeCardDesc: {
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  storeCardMeta: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
  },
  visitBtn: {
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  visitBtnText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
});
