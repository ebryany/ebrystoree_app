import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { FlashList } from "@shopify/flash-list";
import { BadgeCheck, Search, Tag, X } from "lucide-react-native";
import type { ProductCardDTO, ServiceCardDTO } from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { TerasHeaderAndDrawer } from "../components/TerasHeaderAndDrawer";
import { PublicBottomNav } from "../components/PublicBottomNav";
import { ProductCard } from "../components/ProductCard";
import { ServiceCard } from "../components/ServiceCard";
import { EmptyState, ErrorState, ProductGridSkeleton } from "../components/States";

type SortKey = "newest" | "popular" | "price_asc" | "price_desc";

/**
 * Full Redesign Katalog Produk & Jasa bergaya Meta Threads berlogo Teras:
 * - Header 52px Teras + flush 2-tab underline switcher (`Produk Digital | Jasa Seller`)
 * - Pill search bersih + pil kategori & filter monokrom hitam/putih tanpa breadcrumb web.
 */
export default function PublicCatalogScreen() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{
    tab?: string;
    category?: string;
    discount?: string;
    official?: string;
    q?: string;
  }>();

  const [mode, setMode] = useState<"products" | "services">(
    params.tab === "services" ? "services" : "products",
  );
  const [activeCategory, setActiveCategory] = useState<string | null>(params.category ?? null);
  const [searchDraft, setSearchDraft] = useState(params.q ?? "");
  const [appliedQuery, setAppliedQuery] = useState(params.q ?? "");
  const [officialOnly, setOfficialOnly] = useState(params.official === "1");
  const [discountOnly, setDiscountOnly] = useState(params.discount === "1");
  const [sort, setSort] = useState<SortKey>("newest");
  const [scrolled, setScrolled] = useState(false);
  const scrolledRef = useRef(false);

  const homeMetaQ = useQuery({
    queryKey: ["catalog-home"],
    queryFn: async () =>
      (
        await apiRequest<{
          categories: Array<{ id: string; name: string; slug: string }>;
        }>("/v1/catalog/home", { auth: false })
      ).data,
  });

  const productsQ = useQuery({
    queryKey: ["catalog-list-products", activeCategory, appliedQuery, officialOnly, discountOnly, sort],
    queryFn: async () => {
      const qs = new URLSearchParams();
      if (activeCategory) qs.set("category", activeCategory);
      if (appliedQuery) qs.set("q", appliedQuery);
      if (officialOnly) qs.set("official", "true");
      if (discountOnly) qs.set("discount", "true");
      if (sort !== "newest") qs.set("sort", sort);
      qs.set("limit", "30");
      return (
        await apiRequest<ProductCardDTO[]>(`/v1/catalog/products?${qs.toString()}`, {
          auth: false,
        })
      ).data;
    },
    enabled: mode === "products",
  });

  const servicesQ = useQuery({
    queryKey: ["catalog-list-services", appliedQuery],
    queryFn: async () => {
      const qs = appliedQuery ? `?q=${encodeURIComponent(appliedQuery)}` : "";
      return (await apiRequest<ServiceCardDTO[]>(`/v1/catalog/services${qs}`, { auth: false })).data;
    },
    enabled: mode === "services",
  });

  const items = useMemo(
    () => (mode === "products" ? (productsQ.data ?? []) : (servicesQ.data ?? [])),
    [mode, productsQ.data, servicesQ.data],
  );

  const cycleSort = useCallback(() => {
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

  const renderCatalogItem = useCallback(
    ({ item, index }: { item: any; index: number }) => (
      <View
        style={[
          styles.cell,
          index % 2 === 0
            ? { paddingLeft: 16, paddingRight: 5.5 }
            : { paddingLeft: 5.5, paddingRight: 16 },
        ]}
      >
        {mode === "products" ? (
          <ProductCard
            item={item as ProductCardDTO}
            onPress={() => router.push(`/product/${(item as ProductCardDTO).slug}`)}
          />
        ) : (
          <ServiceCard
            item={item as ServiceCardDTO}
            onPress={() => router.push(`/service/${(item as ServiceCardDTO).id}`)}
          />
        )}
      </View>
    ),
    [mode],
  );

  const sortLabel =
    sort === "newest"
      ? "Terbaru"
      : sort === "popular"
        ? "Terlaris"
        : sort === "price_asc"
          ? "Termurah"
          : "Termahal";

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <TerasHeaderAndDrawer scrolled={scrolled} />

      {/* Flush Threads Underline Tabs: Produk Digital | Jasa Seller */}
      <View
        style={[
          styles.modeTabsRow,
          { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
        ]}
      >
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: mode === "products" }}
          onPress={() => setMode("products")}
          style={[
            styles.modeTab,
            { borderBottomColor: mode === "products" ? colors.foreground : "transparent" },
          ]}
        >
          <Text
            allowFontScaling={false}
            numberOfLines={1}
            style={{
              fontFamily: mode === "products" ? FONTS.bodySemi : FONTS.bodyMedium,
              fontSize: 14,
              color: mode === "products" ? colors.foreground : colors.mutedForeground,
            }}
          >
            Produk Digital
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: mode === "services" }}
          onPress={() => setMode("services")}
          style={[
            styles.modeTab,
            { borderBottomColor: mode === "services" ? colors.foreground : "transparent" },
          ]}
        >
          <Text
            allowFontScaling={false}
            numberOfLines={1}
            style={{
              fontFamily: mode === "services" ? FONTS.bodySemi : FONTS.bodyMedium,
              fontSize: 14,
              color: mode === "services" ? colors.foreground : colors.mutedForeground,
            }}
          >
            Jasa Seller
          </Text>
        </Pressable>
      </View>

      <View style={{ flex: 1, backgroundColor: colors.terasCanvas }}>
        <FlashList
          data={items as any[]}
          numColumns={2}
          estimatedItemSize={260}
          keyExtractor={(it: any) => it.id}
          onScroll={(e) => {
            const next = e.nativeEvent.contentOffset.y > 6;
            if (next !== scrolledRef.current) {
              scrolledRef.current = next;
              setScrolled(next);
            }
          }}
          scrollEventThrottle={32}
          contentContainerStyle={{ paddingBottom: 108 }}
          refreshControl={
            <RefreshControl
              refreshing={productsQ.isRefetching || servicesQ.isRefetching}
              onRefresh={() => {
                if (mode === "products") void productsQ.refetch();
                else void servicesQ.refetch();
              }}
              tintColor={colors.foreground}
            />
          }
          ListHeaderComponent={
            <View style={styles.headerWrap}>
              {/* Pill Search ala Threads */}
              <View style={[styles.searchPill, { backgroundColor: colors.surface }]}>
                <Search size={16} color={colors.mutedForeground} />
                <TextInput
                  value={searchDraft}
                  onChangeText={setSearchDraft}
                  onSubmitEditing={() => setAppliedQuery(searchDraft.trim())}
                  returnKeyType="search"
                  placeholder={
                    mode === "products"
                      ? "Cari produk digital, akun, template..."
                      : "Cari jasa desain, website, tugas..."
                  }
                  placeholderTextColor={colors.mutedForeground}
                  style={[styles.searchInput, { color: colors.foreground }]}
                />
                {searchDraft || appliedQuery ? (
                  <Pressable
                    onPress={() => {
                      setSearchDraft("");
                      setAppliedQuery("");
                    }}
                    style={{ padding: 4 }}
                  >
                    <X size={15} color={colors.mutedForeground} />
                  </Pressable>
                ) : null}
              </View>

              {mode === "products" ? (
                <>
                  {/* Category Pills Monokrom */}
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.chipsScroll}
                  >
                    <Pressable
                      onPress={() => setActiveCategory(null)}
                      style={[
                        styles.catChip,
                        {
                          backgroundColor: activeCategory === null ? colors.primary : colors.surface,
                          borderColor: activeCategory === null ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          fontFamily: FONTS.bodySemi,
                          fontSize: 12.5,
                          color:
                            activeCategory === null ? colors.primaryForeground : colors.foreground,
                        }}
                      >
                        Semua
                      </Text>
                    </Pressable>
                    {(homeMetaQ.data?.categories ?? []).map((cat) => {
                      const active = activeCategory === cat.slug;
                      return (
                        <Pressable
                          key={cat.id}
                          onPress={() => setActiveCategory(active ? null : cat.slug)}
                          style={[
                            styles.catChip,
                            {
                              backgroundColor: active ? colors.primary : colors.surface,
                              borderColor: active ? colors.primary : colors.border,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              fontFamily: FONTS.bodySemi,
                              fontSize: 12.5,
                              color: active ? colors.primaryForeground : colors.foreground,
                            }}
                          >
                            {cat.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  {/* Official + Diskon + Urutkan Monokrom */}
                  <View style={styles.secondaryFiltersRow}>
                    <Pressable
                      onPress={() => setOfficialOnly((v) => !v)}
                      style={[
                        styles.togglePill,
                        {
                          backgroundColor: officialOnly ? colors.primary : colors.surface,
                          borderColor: officialOnly ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <BadgeCheck
                        size={13}
                        color={officialOnly ? colors.primaryForeground : colors.mutedForeground}
                      />
                      <Text
                        style={{
                          fontFamily: officialOnly ? FONTS.bodySemi : FONTS.bodyMedium,
                          fontSize: 12,
                          color: officialOnly ? colors.primaryForeground : colors.foreground,
                        }}
                      >
                        Official
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() => setDiscountOnly((v) => !v)}
                      style={[
                        styles.togglePill,
                        {
                          backgroundColor: discountOnly ? colors.primary : colors.surface,
                          borderColor: discountOnly ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <Tag
                        size={13}
                        color={discountOnly ? colors.primaryForeground : colors.mutedForeground}
                      />
                      <Text
                        style={{
                          fontFamily: discountOnly ? FONTS.bodySemi : FONTS.bodyMedium,
                          fontSize: 12,
                          color: discountOnly ? colors.primaryForeground : colors.foreground,
                        }}
                      >
                        Diskon
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={cycleSort}
                      style={[
                        styles.togglePill,
                        {
                          backgroundColor: sort !== "newest" ? colors.primary : colors.surface,
                          borderColor: sort !== "newest" ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          fontFamily: sort !== "newest" ? FONTS.bodySemi : FONTS.bodyMedium,
                          fontSize: 12,
                          color: sort !== "newest" ? colors.primaryForeground : colors.foreground,
                        }}
                      >
                        {sortLabel}
                      </Text>
                    </Pressable>
                  </View>
                </>
              ) : null}

              <Text style={[styles.countMeta, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                {mode === "products"
                  ? `${items.length} produk tersedia`
                  : `${items.length} jasa tersedia`}
              </Text>
            </View>
          }
          renderItem={renderCatalogItem}
          ListEmptyComponent={
            productsQ.isPending || servicesQ.isPending ? (
              <View style={{ paddingHorizontal: 16 }}>
                <ProductGridSkeleton count={6} />
              </View>
            ) : productsQ.isError || servicesQ.isError ? (
              <View style={{ paddingHorizontal: 16 }}>
                <ErrorState
                  title="Katalog belum dapat dimuat"
                  onRetry={() => {
                    if (mode === "products") void productsQ.refetch();
                    else void servicesQ.refetch();
                  }}
                />
              </View>
            ) : (
              <View style={{ paddingHorizontal: 16 }}>
                <EmptyState
                  title="Tidak ada hasil yang cocok"
                  description="Coba reset kata kunci atau filter kategori yang sedang aktif."
                  actionLabel="Reset filter"
                  onAction={() => {
                    setActiveCategory(null);
                    setSearchDraft("");
                    setAppliedQuery("");
                    setOfficialOnly(false);
                    setDiscountOnly(false);
                  }}
                />
              </View>
            )
          }
        />
      </View>

      <PublicBottomNav active={mode === "services" ? "services" : "products"} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  modeTabsRow: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modeTab: {
    flex: 1,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: 2,
  },
  headerWrap: {
    paddingHorizontal: SPACING.block,
    paddingTop: 12,
    paddingBottom: 10,
    gap: 10,
  },
  searchPill: {
    height: 42,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 14,
  },
  chipsScroll: {
    gap: 7,
  },
  catChip: {
    height: 33,
    paddingHorizontal: 13,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryFiltersRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
  },
  togglePill: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  countMeta: {
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  cell: {
    flex: 1,
    paddingBottom: 11,
  },
});
