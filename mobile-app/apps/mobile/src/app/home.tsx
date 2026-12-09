import React, { useCallback, useMemo, useRef, useState } from "react";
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
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import {
  ArrowRight,
  BadgeCheck,
  Briefcase,
  ChevronRight,
  Clock,
  MessageCircle,
  Search,
  ShieldCheck,
  Store,
  Tag,
  Wallet,
} from "lucide-react-native";
import {
  formatIDR,
  type CatalogStoreSummaryDTO,
  type ProductCardDTO,
  type ServiceCardDTO,
  type TerasPostDTO,
} from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { useTheme } from "../theme/ThemeProvider";
import { useSessionStore } from "../store/sessionStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { TerasHeaderAndDrawer } from "../components/TerasHeaderAndDrawer";
import { PublicBottomNav } from "../components/PublicBottomNav";
import { ProductCard } from "../components/ProductCard";
import { GuestHomeView } from "../components/GuestHomeView";
import { EmptyState, ErrorState, ProductGridSkeleton } from "../components/States";
import { AppUpdateBanner } from "../components/AppUpdateBanner";
import { openTopupSheet } from "../components/TopupBottomSheet";
import { openQuickCheckout } from "../components/QuickCheckoutSheet";

interface CatalogHomeResponse {
  branding?: { storeName: string; logoUrl: string | null };
  stats?: {
    activeProducts: number;
    activeServices: number;
    totalActiveListings: number;
    activeStores?: number;
    publicThreads?: number;
  };
  categories: Array<{ id: string; name: string; slug: string }>;
  featuredProducts: ProductCardDTO[];
  bestSellers?: ProductCardDTO[];
  featuredServices: ServiceCardDTO[];
  popularStores?: CatalogStoreSummaryDTO[];
}

/**
 * Full Redesign Beranda Marketplace bergaya Meta Threads dengan logo Teras:
 * - Header 52px Teras + flush switcher `Marketplace | Teras`
 * - Zero box-in-box, edge-to-edge hairline rhythm, filter pill monokrom hitam/putih
 * - Etalase Produk 2-kolom bersih, Jasa Seller berbentuk feed-row ala Threads, dan Kartu Kreator/Toko.
 */
export default function PublicHomeScreen() {
  const { colors } = useTheme();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const scrollRef = useRef<ScrollView>(null);

  const [scrolled, setScrolled] = useState(false);
  const [productTab, setProductTab] = useState<"newest" | "popular" | "discount" | string>(
    "newest",
  );

  const homeQ = useQuery({
    queryKey: ["catalog-home"],
    queryFn: async () =>
      (await apiRequest<CatalogHomeResponse>("/v1/catalog/home", { auth: false })).data,
  });

  const catProductsQ = useQuery({
    queryKey: ["home-cat-products", productTab],
    queryFn: async () => {
      if (productTab === "discount") {
        return (
          await apiRequest<ProductCardDTO[]>("/v1/catalog/products?discount=true&limit=8", {
            auth: false,
          })
        ).data;
      }
      return (
        await apiRequest<ProductCardDTO[]>(
          `/v1/catalog/products?category=${encodeURIComponent(productTab)}&limit=8`,
          { auth: false },
        )
      ).data;
    },
    enabled: productTab !== "newest" && productTab !== "popular",
  });

  const guestThreadsQ = useQuery({
    queryKey: ["teras-feed", "guest-home-preview"],
    queryFn: async () =>
      (await apiRequest<TerasPostDTO[]>("/v1/teras/feed?tab=for_you&limit=3", { auth: false }))
        .data,
    enabled: !userId,
    staleTime: 30_000,
  });

  const stats = homeQ.data?.stats;
  const activeProductsCount = stats?.activeProducts ?? homeQ.data?.featuredProducts.length ?? 0;
  const activeServicesCount = stats?.activeServices ?? homeQ.data?.featuredServices.length ?? 0;
  const totalActiveListings = stats?.totalActiveListings ?? activeProductsCount + activeServicesCount;

  const promoDeals = useMemo(
    () =>
      (homeQ.data?.featuredProducts ?? [])
        .filter((p) => p.discountPrice != null && p.discountPrice < p.price)
        .slice(0, 6),
    [homeQ.data?.featuredProducts],
  );

  const displayedProducts = useMemo(() => {
    if (productTab === "newest") return (homeQ.data?.featuredProducts ?? []).slice(0, 8);
    if (productTab === "popular") {
      return (homeQ.data?.bestSellers ?? homeQ.data?.featuredProducts ?? []).slice(0, 8);
    }
    return (catProductsQ.data ?? []).slice(0, 8);
  }, [catProductsQ.data, homeQ.data?.bestSellers, homeQ.data?.featuredProducts, productTab]);

  const services = useMemo(
    () => (homeQ.data?.featuredServices ?? []).slice(0, 4),
    [homeQ.data?.featuredServices],
  );
  const popularStores = useMemo(
    () => (homeQ.data?.popularStores ?? []).slice(0, 8),
    [homeQ.data?.popularStores],
  );
  const categories = homeQ.data?.categories ?? [];
  const hasActiveStore = bootstrap?.store?.status === "active";
  const creditBalance = bootstrap?.wallet.creditBalance ?? 0;

  const handleOpenProduct = useCallback((slug: string) => {
    router.push(`/product/${slug}`);
  }, []);

  const handleOpenService = useCallback((id: string) => {
    router.push(`/service/${id}`);
  }, []);

  const handleRefresh = useCallback(() => {
    void homeQ.refetch();
    if (!userId) {
      void guestThreadsQ.refetch();
    }
  }, [guestThreadsQ, homeQ, userId]);

  const handleBrandPress = useCallback(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: true });
    handleRefresh();
  }, [handleRefresh]);

  const productPairs = useMemo(() => {
    const pairs: Array<[ProductCardDTO, ProductCardDTO | null]> = [];
    for (let i = 0; i < displayedProducts.length; i += 2) {
      pairs.push([displayedProducts[i]!, displayedProducts[i + 1] ?? null]);
    }
    return pairs;
  }, [displayedProducts]);

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <TerasHeaderAndDrawer scrolled={scrolled} onBrandPress={handleBrandPress} />
      <AppUpdateBanner />

      {/* Mode Switcher hanya tampil untuk pengguna login; tamu langsung masuk ke pembuka editorial */}
      {userId ? (
        <View
          style={[
            styles.modeTabsRow,
            { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
          ]}
        >
          <View style={[styles.modeTab, { borderBottomColor: colors.foreground }]}>
            <Text
              allowFontScaling={false}
              numberOfLines={1}
              style={[styles.modeTabText, { color: colors.foreground }]}
            >
              Marketplace
            </Text>
          </View>
          <Pressable
            onPress={() => router.push("/(buyer)/teras")}
            style={[styles.modeTab, { borderBottomColor: "transparent" }]}
          >
            <Text
              allowFontScaling={false}
              numberOfLines={1}
              style={[styles.modeTabTextMuted, { color: colors.mutedForeground }]}
            >
              Teras Sosial
            </Text>
          </Pressable>
        </View>
      ) : null}

      <ScrollView
        ref={scrollRef}
        style={{ flex: 1, backgroundColor: colors.terasCanvas }}
        contentContainerStyle={{ paddingBottom: 24 }}
        onScroll={(e) => setScrolled(e.nativeEvent.contentOffset.y > 6)}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={homeQ.isRefetching || (!userId && guestThreadsQ.isRefetching)}
            onRefresh={handleRefresh}
            tintColor={colors.foreground}
          />
        }
      >
        {!userId ? (
          <GuestHomeView
            stats={stats}
            categories={categories}
            featuredProducts={homeQ.data?.featuredProducts ?? []}
            bestSellers={homeQ.data?.bestSellers ?? []}
            catProducts={catProductsQ.data ?? []}
            productTab={productTab}
            onSelectProductTab={setProductTab}
            isHomePending={homeQ.isPending}
            isHomeError={homeQ.isError}
            isCatPending={catProductsQ.isPending}
            onRetryHome={() => void homeQ.refetch()}
            services={services}
            popularStores={popularStores}
            previewThreads={guestThreadsQ.data ?? []}
            isThreadsPending={guestThreadsQ.isPending}
            isThreadsError={guestThreadsQ.isError}
            onRetryThreads={() => void guestThreadsQ.refetch()}
            onOpenProduct={handleOpenProduct}
            onOpenService={handleOpenService}
          />
        ) : (
          <>
        {/* 1. Pill Pencarian + Saldo Ringkas 1-Baris (tanpa tumpukan kartu) */}
        <View style={[styles.topBand, { borderBottomColor: colors.border }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cari produk, jasa, atau toko"
            onPress={() => router.push("/modals/omni-search")}
            style={[
              styles.searchPill,
              { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth },
            ]}
          >
            <Search size={17} color={colors.mutedForeground} strokeWidth={2} />
            <Text
              numberOfLines={1}
              style={[styles.searchPlaceholder, { color: colors.mutedForeground }]}
            >
              Cari produk digital, jasa, atau toko...
            </Text>
          </Pressable>

          {userId ? (
            <View style={styles.inlineWalletBar}>
              <Pressable onPress={() => router.push("/wallet")} style={styles.inlineWalletLeft}>
                <Wallet size={15} color={colors.mutedForeground} strokeWidth={1.9} />
                <Text style={[styles.inlineWalletLabel, { color: colors.mutedForeground }]}>
                  Saldo
                </Text>
                <Text
                  style={[
                    styles.inlineWalletVal,
                    TYPOGRAPHY.tabular,
                    { color: colors.foreground },
                  ]}
                >
                  {formatIDR(creditBalance)}
                </Text>
              </Pressable>

              <View style={styles.inlineWalletActions}>
                <Pressable
                  onPress={openTopupSheet}
                  style={[styles.miniSolidPill, { backgroundColor: colors.primary }]}
                >
                  <Text
                    allowFontScaling={false}
                    style={[styles.miniSolidPillText, { color: colors.primaryForeground }]}
                  >
                    + Top up
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => router.push("/(buyer)/chat")}
                  style={[
                    styles.miniIconPill,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <MessageCircle size={14} color={colors.foreground} strokeWidth={2} />
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.guestTrustRow}>
              <ShieldCheck size={13.5} color={colors.mutedForeground} strokeWidth={2} />
              <Text
                numberOfLines={1}
                style={[styles.guestTrustText, { color: colors.mutedForeground }]}
              >
                Produk digital instan · Jasa rekber aman · Chat toko langsung
              </Text>
            </View>
          )}
        </View>

        {/* 2. Sorotan Diskon (Horizontal Threads Media Cards) */}
        {promoDeals.length > 0 ? (
          <View style={[styles.band, { borderBottomColor: colors.border }]}>
            <View style={styles.bandHead}>
              <View style={styles.bandTitleRow}>
                <Tag size={15} color={colors.foreground} strokeWidth={2.1} />
                <Text style={[styles.bandTitle, { color: colors.foreground }]}>Sedang diskon</Text>
              </View>
              <Pressable
                onPress={() => router.push("/catalog?tab=products&discount=1" as never)}
                style={styles.seeAllBtn}
              >
                <Text style={[styles.seeAllText, { color: colors.mutedForeground }]}>Semua</Text>
                <ArrowRight size={13} color={colors.mutedForeground} />
              </Pressable>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.hShelf}
            >
              {promoDeals.map((item) => (
                <View key={item.id} style={styles.hCardWrap}>
                  <ProductCard item={item} onPress={() => handleOpenProduct(item.slug)} />
                </View>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {/* 3. Etalase Produk Digital + Filter Pill Monokrom Hitam/Putih */}
        <View style={[styles.band, { borderBottomColor: colors.border }]}>
          <View style={styles.bandHead}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.bandTitle, { color: colors.foreground }]}>Produk digital</Text>
              {homeQ.isPending ? (
                <Text style={[styles.bandSub, { color: colors.mutedForeground }]}>
                  Menyiapkan etalase terbaru...
                </Text>
              ) : !homeQ.isError && totalActiveListings > 0 ? (
                <Text style={[styles.bandSub, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                  {totalActiveListings} produk & jasa aktif
                </Text>
              ) : null}
            </View>
            <Pressable
              onPress={() => router.push("/catalog?tab=products" as never)}
              style={styles.seeAllBtn}
            >
              <Text allowFontScaling={false} style={[styles.seeAllText, { color: colors.mutedForeground }]}>
                Katalog
              </Text>
              <ArrowRight size={13} color={colors.mutedForeground} />
            </Pressable>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterPillsRow}
          >
            {(
              [
                { key: "newest", label: "Terbaru" },
                { key: "popular", label: "Terlaris" },
                { key: "discount", label: "Diskon" },
              ] as const
            ).map((tab) => {
              const active = productTab === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  onPress={() => setProductTab(tab.key)}
                  style={[
                    styles.filterChip,
                    {
                      backgroundColor: active ? colors.primary : colors.surface,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text
                    allowFontScaling={false}
                    numberOfLines={1}
                    style={[
                      styles.filterChipText,
                      { color: active ? colors.primaryForeground : colors.foreground },
                    ]}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}

            {categories.map((cat) => {
              const active = productTab === cat.slug;
              return (
                <Pressable
                  key={cat.id}
                  onPress={() => setProductTab(active ? "newest" : cat.slug)}
                  style={[
                    styles.filterChip,
                    {
                      backgroundColor: active ? colors.primary : colors.surface,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text
                    allowFontScaling={false}
                    numberOfLines={1}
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

          {homeQ.isPending ||
          (productTab !== "newest" && productTab !== "popular" && catProductsQ.isPending) ? (
            <ProductGridSkeleton count={4} />
          ) : homeQ.isError ? (
            <ErrorState title="Etalase belum dapat dimuat" onRetry={() => void homeQ.refetch()} />
          ) : productPairs.length === 0 ? (
            <EmptyState
              title="Belum ada produk di kategori ini"
              description="Coba filter lain atau lihat semua produk digital."
              actionLabel="Lihat terbaru"
              onAction={() => setProductTab("newest")}
            />
          ) : (
            <View style={styles.gridRows}>
              {productPairs.map(([left, right], pairIdx) => (
                <View key={left.id} style={styles.gridPair}>
                  <View style={styles.gridCol}>
                    <ProductCard
                      item={left}
                      rank={productTab === "popular" ? pairIdx * 2 + 1 : undefined}
                      onPress={() => handleOpenProduct(left.slug)}
                    />
                  </View>
                  <View style={styles.gridCol}>
                    {right ? (
                      <ProductCard
                        item={right}
                        rank={productTab === "popular" ? pairIdx * 2 + 2 : undefined}
                        onPress={() => handleOpenProduct(right.slug)}
                      />
                    ) : null}
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* 4. Jasa Seller Ber-Escrow (Threads-Style Edge-to-Edge Feed Rows) */}
        {services.length > 0 ? (
          <View style={[styles.bandNoPadBottom, { borderBottomColor: colors.border }]}>
            <View style={[styles.bandHead, { paddingHorizontal: SPACING.block }]}>
              <View>
                <Text style={[styles.bandTitle, { color: colors.foreground }]}>
                  Jasa ber-escrow
                </Text>
                <Text style={[styles.bandSub, { color: colors.mutedForeground }]}>
                  Dana aman di rekber sampai hasil disetujui
                </Text>
              </View>
              <Pressable
                onPress={() => router.push("/catalog?tab=services" as never)}
                style={styles.seeAllBtn}
              >
                <Text style={[styles.seeAllText, { color: colors.mutedForeground }]}>Semua</Text>
                <ArrowRight size={13} color={colors.mutedForeground} />
              </Pressable>
            </View>

            <View style={{ marginTop: 6 }}>
              {services.map((svc, idx) => (
                <Pressable
                  key={svc.id}
                  onPress={() => handleOpenService(svc.id)}
                  style={[
                    styles.svcRow,
                    idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                  ]}
                >
                  <View
                    style={[
                      styles.svcThumb,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    {svc.thumbnailUrl ? (
                      <Image
                        source={{ uri: svc.thumbnailUrl }}
                        style={styles.fillImg}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        transition={120}
                      />
                    ) : (
                      <Briefcase size={20} color={colors.mutedForeground} />
                    )}
                  </View>

                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={[styles.svcStore, { color: colors.mutedForeground }]} numberOfLines={1}>
                      {svc.storeName} · {svc.categoryName || "Jasa seller"}
                    </Text>
                    <Text style={[styles.svcTitle, { color: colors.foreground }]} numberOfLines={2}>
                      {svc.name}
                    </Text>
                    <View style={styles.svcMetaRow}>
                      <Clock size={11} color={colors.mutedForeground} />
                      <Text style={[styles.svcMetaText, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                        {svc.durationDays ?? 1} hari
                      </Text>
                      <Text style={{ color: colors.mutedForeground }}>·</Text>
                      <ShieldCheck size={11} color={colors.mutedForeground} />
                      <Text style={[styles.svcMetaText, { color: colors.mutedForeground }]}>
                        Rekber
                      </Text>
                    </View>
                  </View>

                  <View style={styles.svcRight}>
                    <Text style={[styles.svcPrice, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                      {formatIDR(svc.price)}
                    </Text>
                    <Pressable
                      onPress={(e) => {
                        e.stopPropagation();
                        openQuickCheckout({
                          kind: "service",
                          id: svc.id,
                          name: svc.name,
                          price: svc.price,
                          durationDays: svc.durationDays,
                          revisionLimit: svc.revisionLimit,
                          thumbnailUrl: svc.thumbnailUrl,
                          storeId: svc.storeId,
                          storeName: svc.storeName,
                          storeSlug: svc.storeSlug,
                        });
                      }}
                      style={[styles.svcOrderPill, { backgroundColor: colors.primary }]}
                    >
                      <Text style={[styles.svcOrderPillText, { color: colors.primaryForeground }]}>
                        Pesan
                      </Text>
                    </Pressable>
                  </View>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        {/* 5. Toko & Kreator Pilihan (Threads Profile Cards) */}
        {popularStores.length > 0 ? (
          <View style={[styles.band, { borderBottomColor: colors.border }]}>
            <View style={styles.bandHead}>
              <Text style={[styles.bandTitle, { color: colors.foreground }]}>
                Toko & kreator aktif
              </Text>
              <Pressable onPress={() => router.push("/(buyer)/teras")} style={styles.seeAllBtn}>
                <Text style={[styles.seeAllText, { color: colors.mutedForeground }]}>Teras</Text>
                <ArrowRight size={13} color={colors.mutedForeground} />
              </Pressable>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.hShelf}
            >
              {popularStores.map((st) => (
                <Pressable
                  key={st.id}
                  onPress={() => router.push(`/store/${st.slug}`)}
                  style={[
                    styles.storeCard,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <View
                    style={[
                      styles.storeAvatar,
                      { backgroundColor: colors.card, borderColor: colors.border },
                    ]}
                  >
                    {st.logoUrl ? (
                      <Image
                        source={{ uri: st.logoUrl }}
                        style={styles.fillImg}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        transition={120}
                      />
                    ) : (
                      <Text style={[styles.storeInit, { color: colors.foreground }]}>
                        {(st.name[0] ?? "T").toUpperCase()}
                      </Text>
                    )}
                  </View>
                  <View style={styles.storeNameRow}>
                    <Text style={[styles.storeCardName, { color: colors.foreground }]} numberOfLines={1}>
                      {st.name}
                    </Text>
                    <BadgeCheck size={13} color={colors.info} />
                  </View>
                  <Text
                    style={[
                      styles.storeCardMeta,
                      TYPOGRAPHY.tabular,
                      { color: colors.mutedForeground },
                    ]}
                    numberOfLines={1}
                  >
                    {st.productCount} produk aktif
                  </Text>
                  <View style={[styles.storeVisitPill, { backgroundColor: colors.primary }]}>
                    <Text style={[styles.storeVisitText, { color: colors.primaryForeground }]}>
                      Kunjungi
                    </Text>
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {/* 6. Baris Ringkas Buka Toko / Dashboard Seller (Edge-to-Edge Hairline Row) */}
        <Pressable
          onPress={() =>
            router.push(
              hasActiveStore ? "/(seller)" : userId ? "/onboarding-store" : "/(auth)/register",
            )
          }
          style={[styles.sellerStripRow, { borderBottomColor: colors.border }]}
        >
          <View
            style={[
              styles.sellerIconCircle,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Store size={19} color={colors.foreground} strokeWidth={1.9} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.sellerStripTitle, { color: colors.foreground }]}>
              {hasActiveStore
                ? `Kelola ${bootstrap?.store?.name ?? "Toko Saya"}`
                : "Buka Toko di Teras Sosial"}
            </Text>
            <Text style={[styles.sellerStripSub, { color: colors.mutedForeground }]}>
              {hasActiveStore
                ? "Pantau pesanan masuk, stok, dan saldo toko"
                : "Jual produk digital & jasa dengan pembayaran QRIS & rekber"}
            </Text>
          </View>
          <ChevronRight size={18} color={colors.mutedForeground} />
        </Pressable>
          </>
        )}
      </ScrollView>

      <PublicBottomNav active="home" />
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
  modeTabText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14,
  },
  modeTabTextMuted: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 14,
  },
  topBand: {
    paddingHorizontal: SPACING.block,
    paddingVertical: 12,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchPill: {
    height: 42,
    borderRadius: RADIUS.full,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 15,
  },
  searchPlaceholder: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13.5,
  },
  guestTrustRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 2,
  },
  guestTrustText: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  inlineWalletBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingTop: 2,
  },
  inlineWalletLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
  },
  inlineWalletLabel: {
    fontFamily: FONTS.body,
    fontSize: 13,
  },
  inlineWalletVal: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
  },
  inlineWalletActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  miniSolidPill: {
    height: 30,
    paddingHorizontal: 12,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  miniSolidPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  miniIconPill: {
    width: 30,
    height: 30,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  band: {
    paddingHorizontal: SPACING.block,
    paddingVertical: 16,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  bandNoPadBottom: {
    paddingTop: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  bandHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  bandTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  bandTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 17.5,
    letterSpacing: -0.3,
  },
  bandSub: {
    fontFamily: FONTS.body,
    fontSize: 12,
    marginTop: 1,
  },
  seeAllBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingVertical: 4,
    flexShrink: 0,
  },
  seeAllText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  hShelf: {
    gap: 10,
  },
  hCardWrap: {
    width: 164,
  },
  filterPillsRow: {
    gap: 8,
    paddingRight: 4,
  },
  filterChip: {
    minHeight: 42,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  filterChipText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
    includeFontPadding: false,
  },
  gridRows: {
    gap: 11,
  },
  gridPair: {
    flexDirection: "row",
    gap: 11,
  },
  gridCol: {
    flex: 1,
  },
  svcRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: SPACING.block,
    paddingVertical: 13,
  },
  svcThumb: {
    width: 54,
    height: 54,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  fillImg: { width: "100%", height: "100%" },
  svcStore: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  svcTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14,
    lineHeight: 19,
  },
  svcMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 1,
  },
  svcMetaText: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  svcRight: {
    alignItems: "flex-end",
    gap: 6,
  },
  svcPrice: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
  },
  svcOrderPill: {
    height: 30,
    paddingHorizontal: 13,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  svcOrderPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  storeCard: {
    width: 148,
    borderRadius: 16,
    borderWidth: 1,
    padding: 13,
    alignItems: "center",
    gap: 6,
  },
  storeAvatar: {
    width: 52,
    height: 52,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  storeInit: {
    fontFamily: FONTS.displayBold,
    fontSize: 19,
  },
  storeNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    maxWidth: "100%",
  },
  storeCardName: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    flexShrink: 1,
  },
  storeCardMeta: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  storeVisitPill: {
    marginTop: 4,
    width: "100%",
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  storeVisitText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  sellerStripRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: SPACING.block,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sellerIconCircle: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  sellerStripTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14,
  },
  sellerStripSub: {
    fontFamily: FONTS.body,
    fontSize: 12,
  },
});
