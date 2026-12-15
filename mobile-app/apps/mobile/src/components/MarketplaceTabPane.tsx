import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  Platform,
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
  ChevronRight,
  Package,
  ReceiptText,
  RotateCcw,
  Search,
  ShieldCheck,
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
import { useNestedHorizontalScrollProps, useWebHorizontalDrag } from "./SwipePager";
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
 * Tab Marketplace di dalam Teras Sosial:
 * - Palet monokrom bersih Obsidian (`#111418`) di atas putih (`#FFFFFF`) dengan aksen Ink-Teal tipis.
 * - Tanpa bottom navbar tambahan (sesuai Baseline 3).
 * - Seluruh rail horizontal dilindungi `useNestedHorizontalScrollProps` + `useWebHorizontalDrag`
 *   agar geser antar-tab Teras tetap mulus di Android APK maupun Web.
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

  const modeNestedProps = useNestedHorizontalScrollProps();
  const catNestedProps = useNestedHorizontalScrollProps();
  const storeNestedProps = useNestedHorizontalScrollProps();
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

  const resetFilters = useCallback(() => {
    hapticTick();
    setMode("explore");
    setActiveCat(null);
    setOfficialOnly(false);
    setSort("newest");
  }, []);

  const sortLabel =
    sort === "newest"
      ? "Terbaru"
      : sort === "popular"
        ? "Terlaris"
        : sort === "price_asc"
          ? "Termurah"
          : "Termahal";

  const hasActiveFilter = activeCat !== null || officialOnly || sort !== "newest";
  const canvasBg = isDark ? "#0A0B0E" : "#F4F5F7";
  const searchBg = isDark ? "#171A21" : "#F3F4F6";
  const pillIdleBg = isDark ? "rgba(255,255,255,0.08)" : "#F1F3F6";
  const accentTeal = isDark ? "#2DD4BF" : "#0E7C71";
  const subtleCardShadow = useMemo(
    () =>
      Platform.select({
        web: isDark
          ? ({ boxShadow: "0 1px 2px rgba(0, 0, 0, 0.25)" } as any)
          : ({ boxShadow: "0 2px 8px rgba(17, 20, 24, 0.045)" } as any),
        default: isDark
          ? {}
          : {
              shadowColor: "#111418",
              shadowOffset: { width: 0, height: 2 },
              shadowOpacity: 0.045,
              shadowRadius: 6,
              elevation: 1,
            },
      }),
    [isDark],
  );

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
                subtleCardShadow,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  opacity: pressed ? 0.86 : 1,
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
                  <BadgeCheck size={14} color={accentTeal} />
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
              <View
                style={[
                  styles.visitBtn,
                  { backgroundColor: colors.primary },
                ]}
              >
                <Text style={[styles.visitBtnText, { color: colors.primaryForeground }]}>
                  Kunjungi
                </Text>
              </View>
            </Pressable>
          </View>
        );
      }

      const cellPad =
        index % 2 === 0 ? { paddingLeft: 12, paddingRight: 5 } : { paddingLeft: 5, paddingRight: 12 };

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
            accentTeal={accentTeal}
            cardShadow={subtleCardShadow}
            onPress={() => {
              hapticTick();
              router.push(`/product/${prod.slug}`);
            }}
          />
        </View>
      );
    },
    [accentTeal, colors, mode, subtleCardShadow],
  );

  const popularStores = homeQ.data?.popularStores ?? [];
  const categories = homeQ.data?.categories ?? [];
  const showProductFilters = mode === "explore" || mode === "products" || mode === "discount";
  const showDiscoveryRail = mode === "explore" && !activeCat && !officialOnly;

  return (
    <View style={[styles.root, { backgroundColor: canvasBg }]}>
      <FlashList
        key={mode === "stores" ? "stores-1col" : "market-2col"}
        data={listData}
        numColumns={mode === "stores" ? 1 : 2}
        estimatedItemSize={mode === "stores" ? 86 : 276}
        nestedScrollEnabled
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
          <View style={{ marginBottom: 6 }}>
            {/* Header Marketplace Bersih: Search Bar Tactile + Aksi Pesanan & Keranjang */}
            <View
              style={[
                styles.topBlock,
                {
                  backgroundColor: colors.terasCanvas,
                  borderBottomColor: colors.border,
                },
              ]}
            >
              <View style={styles.searchRow}>
                <Pressable
                  accessibilityRole="search"
                  accessibilityLabel="Cari produk digital, jasa, atau toko"
                  onPress={() => {
                    hapticTick();
                    router.push("/modals/omni-search" as never);
                  }}
                  style={({ pressed }) => [
                    styles.searchBar,
                    {
                      backgroundColor: searchBg,
                      borderColor: colors.border,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Search size={16} color={colors.mutedForeground} strokeWidth={2.1} />
                  <Text
                    style={[styles.searchPlaceholder, { color: colors.mutedForeground }]}
                    numberOfLines={1}
                  >
                    Cari produk digital, jasa, atau toko...
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Pesanan Saya"
                  onPress={() => {
                    hapticTick();
                    router.push("/(buyer)/orders" as never);
                  }}
                  style={({ pressed }) => [
                    styles.iconCircle,
                    { backgroundColor: searchBg, opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  <ReceiptText size={17.5} color={colors.foreground} />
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
                    { backgroundColor: searchBg, opacity: pressed ? 0.72 : 1 },
                  ]}
                >
                  <ShoppingCart size={17.5} color={colors.foreground} />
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
              </View>

              {/* Pil Segmen Utama Monokrom Obsidian di atas Putih */}
              <ScrollView
                ref={modeScrollRef}
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.pillRow}
                {...modeNestedProps}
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
              </ScrollView>

              {/* Strip Akses Cepat 2-Kolom Sejajar (TerasPPOB & Jasa Ber-Escrow) */}
              {showDiscoveryRail ? (
                <View style={styles.quickAccessRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Buka TerasPPOB"
                    onPress={() => {
                      hapticTick();
                      router.push("/terasppob" as never);
                    }}
                    style={({ pressed }) => [
                      styles.quickAccessCard,
                      {
                        backgroundColor: searchBg,
                        borderColor: colors.border,
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.quickAccessIcon,
                        {
                          backgroundColor: isDark
                            ? "rgba(45, 212, 191, 0.14)"
                            : "rgba(14, 124, 113, 0.10)",
                        },
                      ]}
                    >
                      <Zap size={14.5} color={accentTeal} strokeWidth={2.2} />
                    </View>
                    <View style={styles.quickAccessTextCol}>
                      <Text
                        style={[styles.quickAccessTitle, { color: colors.foreground }]}
                        numberOfLines={1}
                      >
                        TerasPPOB
                      </Text>
                      <Text
                        style={[styles.quickAccessSub, { color: colors.mutedForeground }]}
                        numberOfLines={1}
                      >
                        Pulsa, Data &amp; PLN
                      </Text>
                    </View>
                    <ChevronRight size={14} color={colors.mutedForeground} />
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Jelajahi Jasa Seller Ber-Escrow"
                    onPress={() => {
                      hapticTick();
                      setMode("services");
                      setActiveCat(null);
                    }}
                    style={({ pressed }) => [
                      styles.quickAccessCard,
                      {
                        backgroundColor: searchBg,
                        borderColor: colors.border,
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.quickAccessIcon,
                        {
                          backgroundColor: colors.terasCanvas,
                          borderWidth: StyleSheet.hairlineWidth,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <ShieldCheck size={14.5} color={colors.foreground} strokeWidth={2.1} />
                    </View>
                    <View style={styles.quickAccessTextCol}>
                      <Text
                        style={[styles.quickAccessTitle, { color: colors.foreground }]}
                        numberOfLines={1}
                      >
                        Jasa Ber-Escrow
                      </Text>
                      <Text
                        style={[styles.quickAccessSub, { color: colors.mutedForeground }]}
                        numberOfLines={1}
                      >
                        Dana ditahan aman
                      </Text>
                    </View>
                    <ChevronRight size={14} color={colors.mutedForeground} />
                  </Pressable>
                </View>
              ) : null}

              {/* Baris Filter Sekunder (Urutan, Official, Kategori) — Tipis & Terpisah Hierarkinya */}
              {showProductFilters && categories.length > 0 ? (
                <ScrollView
                  ref={catScrollRef}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.catRow}
                  {...catNestedProps}
                >
                  <Pressable
                    onPress={cycleSort}
                    style={[
                      styles.filterChip,
                      {
                        backgroundColor: sort !== "newest" ? colors.primary : colors.terasCanvas,
                        borderColor: sort !== "newest" ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <ArrowUpDown
                      size={11.5}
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
                        backgroundColor: officialOnly ? colors.primary : colors.terasCanvas,
                        borderColor: officialOnly ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <BadgeCheck
                      size={12}
                      color={officialOnly ? colors.primaryForeground : accentTeal}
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
                            backgroundColor: active ? colors.primary : colors.terasCanvas,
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

            {/* Rail Toko Pilihan Kompak Horizontal (Ringkas agar Grid Produk Muncul di Layar Pertama) */}
            {showDiscoveryRail && popularStores.length > 0 ? (
              <View style={styles.storesSection}>
                <View style={styles.sectionHead}>
                  <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                    Toko Pilihan
                  </Text>
                  <Pressable
                    onPress={() => {
                      hapticTick();
                      setMode("stores");
                    }}
                    hitSlop={8}
                    style={styles.seeAllBtn}
                  >
                    <Text style={[styles.seeAllText, { color: colors.mutedForeground }]}>
                      Semua
                    </Text>
                    <ChevronRight size={13.5} color={colors.mutedForeground} />
                  </Pressable>
                </View>

                <ScrollView
                  ref={storeRailRef}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.storesRail}
                  {...storeNestedProps}
                >
                  {popularStores.slice(0, 8).map((s) => (
                    <Pressable
                      key={s.id}
                      onPress={() => {
                        hapticTick();
                        router.push(`/store/${s.slug}` as never);
                      }}
                      style={({ pressed }) => [
                        styles.storeSpotlightCard,
                        subtleCardShadow,
                        {
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                          opacity: pressed ? 0.82 : 1,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.storeSpotAvatar,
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
                          <Store size={16} color={colors.foreground} />
                        )}
                      </View>
                      <View style={styles.storeSpotBody}>
                        <View style={styles.storeSpotTitleRow}>
                          <Text
                            style={[styles.storeSpotName, { color: colors.foreground }]}
                            numberOfLines={1}
                          >
                            {s.name}
                          </Text>
                          <BadgeCheck size={12.5} color={accentTeal} />
                        </View>
                        <Text
                          style={[
                            styles.storeSpotCount,
                            TYPOGRAPHY.tabular,
                            { color: colors.mutedForeground },
                          ]}
                          numberOfLines={1}
                        >
                          {s.productCount} produk
                        </Text>
                      </View>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            ) : null}

            {/* Header Grid Produk / Jasa + Indikator Reset Filter */}
            <View style={styles.gridHeader}>
              <View style={styles.gridTitleRow}>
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
                <View
                  style={[
                    styles.countPill,
                    { backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "#E9ECF0" },
                  ]}
                >
                  <Text
                    style={[
                      styles.countPillText,
                      TYPOGRAPHY.tabular,
                      { color: colors.mutedForeground },
                    ]}
                  >
                    {listData.length}
                  </Text>
                </View>
              </View>

              {hasActiveFilter ? (
                <Pressable
                  onPress={resetFilters}
                  hitSlop={8}
                  style={styles.resetFilterBtn}
                >
                  <RotateCcw size={11.5} color={accentTeal} />
                  <Text style={[styles.resetFilterText, { color: accentTeal }]}>Reset</Text>
                </Pressable>
              ) : null}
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
                onAction={resetFilters}
              />
            </View>
          )
        }
      />
    </View>
  );
});

/**
 * Kartu Produk 2-Kolom Editorial Commerce (Monokrom Obsidian di atas Putih + Badge Inset Rapi).
 */
const ShopeeProductTile = React.memo(function ShopeeProductTile({
  item,
  accentTeal,
  cardShadow,
  onPress,
}: {
  item: ProductCardDTO;
  accentTeal: string;
  cardShadow: any;
  onPress: () => void;
}) {
  const { colors, isDark } = useTheme();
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
        styles.productCard,
        cardShadow,
        {
          backgroundColor: colors.card,
          borderColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(17,20,24,0.06)",
          transform: [{ scale: pressed ? 0.985 : 1 }],
        },
      ]}
    >
      <View style={[styles.thumbBox, { backgroundColor: colors.surface }]}>
        {item.thumbnailUrl ? (
          <Image
            source={{ uri: item.thumbnailUrl }}
            style={[styles.fillImg, isSoldOut && { opacity: 0.45 }]}
            contentFit="cover"
            cachePolicy="memory-disk"
            recyclingKey={`mp-${item.id}`}
            transition={100}
          />
        ) : (
          <View style={styles.thumbFallback}>
            <Package size={26} color={colors.mutedForeground} strokeWidth={1.6} />
          </View>
        )}

        {official ? (
          <View style={[styles.badgeInsetLeft, { backgroundColor: "rgba(17,20,24,0.88)" }]}>
            <BadgeCheck size={10.5} color="#2DD4BF" />
            <Text style={styles.badgeInsetLightText}>Official</Text>
          </View>
        ) : item.soldCount >= 10 ? (
          <View style={[styles.badgeInsetLeft, { backgroundColor: "rgba(17,20,24,0.82)" }]}>
            <Text style={styles.badgeInsetLightText}>Terlaris</Text>
          </View>
        ) : null}

        {pricing.hasDiscount ? (
          <View style={[styles.badgeInsetRight, { backgroundColor: colors.destructiveSoft }]}>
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
          <View style={[styles.soldOutTag, { backgroundColor: "rgba(17,20,24,0.84)" }]}>
            <Text style={styles.soldOutText}>Stok habis</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.cardBody}>
        <Text style={[styles.prodTitle, { color: colors.foreground }]} numberOfLines={2}>
          {item.name}
        </Text>

        <View style={styles.priceBlock}>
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
              <Text style={[styles.statTextBold, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                {item.ratingAvg.toFixed(1)}
              </Text>
            </View>
          ) : null}
          {item.ratingAvg > 0 ? (
            <Text style={[styles.statDot, { color: colors.mutedForeground }]}>·</Text>
          ) : null}
          {item.soldCount > 0 ? (
            <Text style={[styles.statText, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
              {item.soldCount} terjual
            </Text>
          ) : (
            <Text style={[styles.statText, { color: colors.mutedForeground }]}>Instan</Text>
          )}
        </View>

        {sellerName ? (
          <View style={[styles.sellerFooter, { borderTopColor: colors.border }]}>
            {official ? <BadgeCheck size={11.5} color={accentTeal} /> : null}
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
    paddingTop: 10,
    paddingBottom: 11,
    gap: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchRow: {
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchBar: {
    flex: 1,
    height: 38,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchPlaceholder: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  badge: {
    position: "absolute",
    top: -1,
    right: -2,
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
    paddingHorizontal: 12,
    gap: 7,
  },
  modePill: {
    height: 34,
    borderRadius: RADIUS.full,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  modePillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  quickAccessRow: {
    paddingHorizontal: 12,
    flexDirection: "row",
    gap: 8,
  },
  quickAccessCard: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  quickAccessIcon: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  quickAccessTextCol: {
    flex: 1,
    minWidth: 0,
  },
  quickAccessTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12.5,
  },
  quickAccessSub: {
    fontFamily: FONTS.body,
    fontSize: 10.5,
    marginTop: 1,
  },
  catRow: {
    paddingHorizontal: 12,
    gap: 6,
  },
  filterChip: {
    height: 29,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  filterChipText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11.5,
  },
  storesSection: {
    paddingTop: 12,
    paddingBottom: 2,
  },
  sectionHead: {
    paddingHorizontal: 12,
    paddingBottom: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 15.5,
    letterSpacing: -0.25,
  },
  seeAllBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 1,
  },
  seeAllText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
  },
  storesRail: {
    paddingHorizontal: 12,
    gap: 8,
    paddingBottom: 4,
  },
  storeSpotlightCard: {
    width: 176,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  storeSpotAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  storeSpotBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  storeSpotTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  storeSpotName: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12.5,
    flexShrink: 1,
  },
  storeSpotCount: {
    fontFamily: FONTS.body,
    fontSize: 11,
  },
  gridHeader: {
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 4,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  gridTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  countPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADIUS.full,
  },
  countPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
  },
  resetFilterBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  resetFilterText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  gridCell: {
    flex: 1,
    paddingBottom: 10,
  },
  productCard: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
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
  badgeInsetLeft: {
    position: "absolute",
    top: 8,
    left: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 3.5,
    paddingHorizontal: 7,
    paddingVertical: 3.5,
    borderRadius: 8,
  },
  badgeInsetLightText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10,
    color: "#FFFFFF",
  },
  badgeInsetRight: {
    position: "absolute",
    top: 8,
    right: 8,
    paddingHorizontal: 6.5,
    paddingVertical: 3,
    borderRadius: 8,
  },
  badgeMiniText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10.5,
  },
  soldOutTag: {
    position: "absolute",
    bottom: 8,
    right: 8,
    paddingHorizontal: 7.5,
    paddingVertical: 3,
    borderRadius: 7,
  },
  soldOutText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10,
    color: "#FFFFFF",
  },
  cardBody: {
    padding: 10.5,
    gap: 5,
    flex: 1,
  },
  prodTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    lineHeight: 17.5,
    minHeight: 35,
  },
  priceBlock: {
    flexDirection: "row",
    alignItems: "baseline",
    flexWrap: "wrap",
    gap: 5,
  },
  prodPrice: {
    fontFamily: FONTS.displayBold,
    fontSize: 15,
    letterSpacing: -0.2,
  },
  prodOrig: {
    fontFamily: FONTS.body,
    fontSize: 11,
    textDecorationLine: "line-through",
  },
  statsLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  ratingBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2.5,
  },
  statTextBold: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
  },
  statDot: {
    fontSize: 11,
  },
  statText: {
    fontFamily: FONTS.body,
    fontSize: 11,
  },
  sellerFooter: {
    marginTop: "auto",
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  sellerText: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 11,
  },
  storeRowWrap: {
    paddingHorizontal: 12,
    paddingBottom: 9,
  },
  storeListCard: {
    borderRadius: 15,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  storeLogoBox: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  storeCardName: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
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
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  visitBtnText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
});
