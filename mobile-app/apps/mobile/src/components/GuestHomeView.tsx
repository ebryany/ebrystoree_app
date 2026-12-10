import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { router } from "expo-router";
import { Image } from "expo-image";
import {
  ArrowRight,
  BadgeCheck,
  Briefcase,
  Clock,
  Heart,
  MessageCircle,
  Package,
  Search,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Star,
} from "lucide-react-native";
import {
  formatCompactCount,
  formatIDR,
  priceDetails,
  shortChatTime,
  type CatalogStoreSummaryDTO,
  type ProductCardDTO,
  type ServiceCardDTO,
  type TerasPostDTO,
} from "@ebrystore/shared";
import { useTheme } from "../theme/ThemeProvider";
import { hapticTick } from "../services/haptics";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { TerasMark } from "./BrandMarks";
import { ProductCard } from "./ProductCard";
import { EmptyState, ErrorState, ProductGridSkeleton, ThreadFeedSkeleton } from "./States";
import { openQuickCheckout } from "./QuickCheckoutSheet";

export interface GuestCatalogStats {
  activeProducts: number;
  activeServices: number;
  totalActiveListings: number;
  activeStores?: number;
  publicThreads?: number;
}

export interface GuestHomeViewProps {
  stats?: GuestCatalogStats;
  categories: Array<{ id: string; name: string; slug: string }>;
  featuredProducts: ProductCardDTO[];
  bestSellers: ProductCardDTO[];
  catProducts: ProductCardDTO[];
  productTab: string;
  onSelectProductTab: (tab: string) => void;
  isHomePending: boolean;
  isHomeError: boolean;
  isCatPending: boolean;
  /** Galat saat memuat produk per kategori/diskon (opsional agar pemanggil lama tetap valid). */
  catProductsError?: boolean;
  onRetryCatProducts?: () => void;
  onRetryHome: () => void;
  services: ServiceCardDTO[];
  popularStores: CatalogStoreSummaryDTO[];
  previewThreads: TerasPostDTO[];
  isThreadsPending: boolean;
  isThreadsError: boolean;
  onRetryThreads: () => void;
  onOpenProduct: (slug: string) => void;
  onOpenService: (id: string) => void;
}

type PillarKey = "teras" | "products" | "services" | "ppob";

const PILLARS: Array<{
  key: PillarKey;
  index: string;
  label: string;
  description: string;
  actionLabel: string;
  href: string;
}> = [
  {
    key: "teras",
    index: "01",
    label: "Teras",
    description:
      "Ikuti utas kreator, temukan klip produk, dan berdiskusi langsung dengan komunitas sebelum membeli.",
    actionLabel: "Buka Teras Sosial",
    href: "/(buyer)/teras",
  },
  {
    key: "products",
    index: "02",
    label: "Produk",
    description:
      "Produk digital dengan pengiriman file atau lisensi otomatis, lengkap dengan struk instan di akun Anda.",
    actionLabel: "Jelajahi katalog produk",
    href: "/catalog?tab=products",
  },
  {
    key: "services",
    index: "03",
    label: "Jasa",
    description:
      "Pesan jasa dari seller dengan dana ditahan di rekber sampai hasil kerja Anda setujui.",
    actionLabel: "Lihat jasa ber-escrow",
    href: "/catalog?tab=services",
  },
  {
    key: "ppob",
    index: "04",
    label: "PPOB",
    description:
      "Isi pulsa, paket data, token listrik PLN, saldo e-wallet, dan voucher game langsung ke operator tanpa biaya admin.",
    actionLabel: "Buka TerasPPOB",
    href: "/terasppob",
  },
];

/**
 * Full Redesign Beranda Tamu (sebelum login) Teras Sosial:
 * - Pembuka editorial ringkas dengan satu titik fokus (judul + aksen tunggal ink-teal + CTA Daftar/Masuk 48px)
 * - Bukti katalog nyata (hanya tampil saat angka riil tersedia dari API)
 * - Omni-Search 48px + Dock interaktif 3 pilar (Teras, Produk, Jasa)
 * - Cuplikan live komunitas Teras Sosial (/v1/teras/feed publik)
 * - Etalase pilihan bervariasi: kartu sorotan lebar (#1) + grid 2-kolom berpasangan tanpa pengulangan rak diskon
 * - Daftar jasa ber-escrow edge-to-edge + rel toko aktif + kartu penutup gabung akun
 */
export function GuestHomeView({
  stats,
  categories,
  featuredProducts,
  bestSellers,
  catProducts,
  productTab,
  onSelectProductTab,
  isHomePending,
  isHomeError,
  isCatPending,
  catProductsError = false,
  onRetryCatProducts,
  onRetryHome,
  services,
  popularStores,
  previewThreads,
  isThreadsPending,
  isThreadsError,
  onRetryThreads,
  onOpenProduct,
  onOpenService,
}: GuestHomeViewProps) {
  const { colors } = useTheme();
  const [activePillar, setActivePillar] = useState<PillarKey>("teras");

  // Masuk sekali untuk hero: teks tidak pernah hilang (mulai 0.92, bukan 0) dan
  // gerakan dilewati bila Reduce Motion aktif.
  const heroOpacity = useRef(new Animated.Value(0.92)).current;
  const heroTranslateY = useRef(new Animated.Value(8)).current;

  useEffect(() => {
    let active = true;
    const settle = () => {
      heroOpacity.setValue(1);
      heroTranslateY.setValue(0);
    };
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((reduced) => {
        if (!active) return;
        if (reduced) {
          settle();
          return;
        }
        Animated.parallel([
          Animated.timing(heroOpacity, {
            toValue: 1,
            duration: 240,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(heroTranslateY, {
            toValue: 0,
            duration: 240,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]).start();
      })
      .catch(settle);
    return () => {
      active = false;
    };
  }, [heroOpacity, heroTranslateY]);

  const activeProductsCount = stats?.activeProducts ?? featuredProducts.length;
  const activeServicesCount = stats?.activeServices ?? services.length;
  const totalActiveListings = stats?.totalActiveListings ?? activeProductsCount + activeServicesCount;
  const activeStoresCount = stats?.activeStores ?? popularStores.length;
  const publicThreadsCount = stats?.publicThreads ?? previewThreads.length;

  const realProofSegments = useMemo(() => {
    const parts: string[] = [];
    if (totalActiveListings > 0) parts.push(`${formatCompactCount(totalActiveListings)} produk & jasa`);
    if (activeStoresCount > 0) parts.push(`${formatCompactCount(activeStoresCount)} toko aktif`);
    if (publicThreadsCount > 0) parts.push(`${formatCompactCount(publicThreadsCount)} utas`);
    return parts;
  }, [totalActiveListings, activeStoresCount, publicThreadsCount]);

  const displayedProducts = useMemo(() => {
    if (productTab === "newest") return featuredProducts.slice(0, 7);
    if (productTab === "popular") {
      return (bestSellers.length > 0 ? bestSellers : featuredProducts).slice(0, 7);
    }
    return catProducts.slice(0, 6);
  }, [bestSellers, catProducts, featuredProducts, productTab]);

  // Kartu sorotan lebar untuk memecah ritme grid yang seragam pada tab utama
  const { spotlightProduct, gridPairs } = useMemo(() => {
    const canSpotlight =
      (productTab === "newest" || productTab === "popular" || productTab === "discount") &&
      displayedProducts.length >= 3;

    let spotlight: ProductCardDTO | null = null;
    let rest = displayedProducts;

    if (canSpotlight) {
      if (productTab === "newest") {
        const promoIdx = displayedProducts.findIndex(
          (p) => p.discountPrice != null && p.discountPrice < p.price,
        );
        const pickIdx = promoIdx >= 0 ? promoIdx : 0;
        spotlight = displayedProducts[pickIdx] ?? null;
        rest = displayedProducts.filter((_, idx) => idx !== pickIdx);
      } else {
        spotlight = displayedProducts[0] ?? null;
        rest = displayedProducts.slice(1);
      }
    }

    const pairs: Array<[ProductCardDTO, ProductCardDTO | null]> = [];
    for (let i = 0; i < rest.length; i += 2) {
      pairs.push([rest[i]!, rest[i + 1] ?? null]);
    }
    return { spotlightProduct: spotlight, gridPairs: pairs };
  }, [displayedProducts, productTab]);

  // Nomor urut hanya bila server benar-benar mengirim daftar terlaris (bukan cadangan featured).
  const popularRanked = productTab === "popular" && bestSellers.length > 0;
  const gridRankStart = spotlightProduct ? 2 : 1;

  const currentPillar = PILLARS.find((p) => p.key === activePillar) ?? PILLARS[0]!;
  const heroStoreBadges = useMemo(() => popularStores.slice(0, 3), [popularStores]);
  const spotlightPricing = spotlightProduct
    ? priceDetails(spotlightProduct.price, spotlightProduct.discountPrice)
    : null;

  return (
    <View style={styles.root}>
      {/* 1. Pembuka Editorial Teras Sosial (satu fokus utama, tanpa badge dekoratif di atas H1) */}
      <Animated.View
        style={[
          styles.heroSection,
          {
            opacity: heroOpacity,
            transform: [{ translateY: heroTranslateY }],
          },
        ]}
      >
        <Text style={[styles.heroHeadline, { color: colors.foreground }]}>
          Satu ruang untuk konten,{" "}
          <Text style={{ color: colors.brandInk }}>jual beli digital,</Text> dan chat toko
        </Text>

        <Text style={[styles.heroSubtitle, { color: colors.mutedForeground }]}>
          Unggah karya di Teras Sosial, belanja produk digital dan jasa ber-escrow, lalu hubungi
          toko langsung.
        </Text>

        <View style={styles.heroCtaRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Daftar akun gratis"
            onPress={() => router.push("/(auth)/register")}
            style={({ pressed }) => [
              styles.heroPrimaryBtn,
              {
                backgroundColor: colors.brandInk,
                opacity: pressed ? 0.9 : 1,
                transform: [{ scale: pressed ? 0.985 : 1 }],
              },
            ]}
          >
            <Text style={[styles.heroPrimaryText, { color: colors.brandInkForeground }]}>
              Daftar gratis
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Masuk akun"
            onPress={() => router.push("/(auth)/login")}
            style={({ pressed }) => [
              styles.heroSecondaryBtn,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                opacity: pressed ? 0.86 : 1,
                transform: [{ scale: pressed ? 0.985 : 1 }],
              },
            ]}
          >
            <Text style={[styles.heroSecondaryText, { color: colors.foreground }]}>Masuk</Text>
          </Pressable>
        </View>

        {!isHomePending && !isHomeError && realProofSegments.length > 0 ? (
          <View style={styles.proofStrip}>
            {heroStoreBadges.length > 0 ? (
              <View style={styles.avatarStack}>
                {heroStoreBadges.map((st, idx) => (
                  <View
                    key={st.id}
                    style={[
                      styles.stackAvatar,
                      {
                        marginLeft: idx === 0 ? 0 : -8,
                        backgroundColor: colors.surface,
                        borderColor: colors.terasCanvas,
                      },
                    ]}
                  >
                    {st.logoUrl ? (
                      <Image
                        source={{ uri: st.logoUrl }}
                        style={styles.fillImg}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                      />
                    ) : (
                      <Text style={[styles.stackAvatarInit, { color: colors.foreground }]}>
                        {(st.name[0] ?? "T").toUpperCase()}
                      </Text>
                    )}
                  </View>
                ))}
              </View>
            ) : null}

            <Text
              style={[styles.proofText, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}
              numberOfLines={2}
            >
              {realProofSegments.join(" Â· ")}
            </Text>
          </View>
        ) : null}
      </Animated.View>

      {/* 2. Bilah Pencarian Cepat + Dock Interaktif 3 Pilar */}
      <View style={[styles.explorerBand, { borderBottomColor: colors.border }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Cari produk digital, jasa, atau utas"
          onPress={() => router.push("/modals/omni-search")}
          style={({ pressed }) => [
            styles.searchBar,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              opacity: pressed ? 0.85 : 1,
            },
          ]}
        >
          <Search size={18} color={colors.mutedForeground} strokeWidth={2} />
          <Text
            numberOfLines={1}
            style={[styles.searchPlaceholder, { color: colors.mutedForeground }]}
          >
            Cari produk digital, jasa, atau utas...
          </Text>
        </Pressable>

        <View
          style={[
            styles.pillarDock,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}
        >
          <View style={[styles.pillarTabs, { borderBottomColor: colors.border }]}>
            {PILLARS.map((pillar) => {
              const active = pillar.key === activePillar;
              return (
                <Pressable
                  key={pillar.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${pillar.label}: ${pillar.description}`}
                  onPress={() => {
                    if (!active) hapticTick();
                    setActivePillar(pillar.key);
                  }}
                  style={({ pressed }) => [
                    styles.pillarTab,
                    {
                      backgroundColor: active ? colors.card : "transparent",
                      borderTopColor: active ? colors.brandInk : "transparent",
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.pillarIndex,
                      TYPOGRAPHY.tabular,
                      { color: active ? colors.brandInk : colors.mutedForeground },
                    ]}
                  >
                    {pillar.index}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.pillarLabel,
                      {
                        color: active ? colors.foreground : colors.mutedForeground,
                        fontFamily: active ? FONTS.bodyBold : FONTS.bodyMedium,
                      },
                    ]}
                  >
                    {pillar.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.pillarBody}>
            <Text style={[styles.pillarDesc, { color: colors.foreground }]}>
              {currentPillar.description}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={currentPillar.actionLabel}
              onPress={() => router.push(currentPillar.href as never)}
              style={({ pressed }) => [
                styles.pillarActionRow,
                { opacity: pressed ? 0.72 : 1 },
              ]}
            >
              <View style={styles.pillarActionIconWrap}>
                {currentPillar.key === "teras" ? (
                  <TerasMark size={14} color={colors.brandInk} />
                ) : currentPillar.key === "products" ? (
                  <ShoppingBag size={14} color={colors.brandInk} strokeWidth={2.1} />
                ) : currentPillar.key === "ppob" ? (
                  <Smartphone size={14} color={colors.brandInk} strokeWidth={2.1} />
                ) : (
                  <ShieldCheck size={14} color={colors.brandInk} strokeWidth={2.1} />
                )}
              </View>
              <Text style={[styles.pillarActionText, { color: colors.brandInk }]}>
                {currentPillar.actionLabel}
              </Text>
              <ArrowRight size={14} color={colors.brandInk} strokeWidth={2.2} />
            </Pressable>
          </View>
        </View>
      </View>

      {/* 3. Cuplikan Live Komunitas Teras Sosial */}
      <View style={[styles.bandEdge, { borderBottomColor: colors.border }]}>
        <View style={[styles.sectionHead, { paddingHorizontal: SPACING.block }]}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
              Obrolan terbaru di Teras
            </Text>
            <Text style={[styles.sectionSub, { color: colors.mutedForeground }]}>
              Utas publik langsung dari kreator dan seller
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Buka semua utas di Teras Sosial"
            onPress={() => router.push("/(buyer)/teras")}
            style={styles.sectionLinkBtn}
          >
            <Text
              style={[styles.sectionLinkText, { color: colors.brandInk }]}
            >
              Buka Teras
            </Text>
            <ArrowRight size={13.5} color={colors.brandInk} strokeWidth={2.1} />
          </Pressable>
        </View>

        {isThreadsPending ? (
          <ThreadFeedSkeleton count={3} />
        ) : isThreadsError ? (
          <View style={{ paddingHorizontal: SPACING.block, paddingBottom: 14 }}>
            <ErrorState
              title="Utas Teras belum dapat dimuat"
              description="Periksa koneksi Anda lalu coba muat ulang cuplikan komunitas."
              onRetry={onRetryThreads}
            />
          </View>
        ) : previewThreads.length === 0 ? (
          <View style={{ paddingHorizontal: SPACING.block, paddingBottom: 16 }}>
            <EmptyState
              title="Belum ada utas publik"
              description="Masuk ke Teras Sosial untuk melihat diskusi terbaru atau mulai utas pertama Anda."
              actionLabel="Buka Teras Sosial"
              onAction={() => router.push("/(buyer)/teras")}
            />
          </View>
        ) : (
          <View style={styles.threadList}>
            {previewThreads.slice(0, 3).map((post, idx) => {
              const mediaThumb = post.media?.[0]?.url ?? post.videoPosterUrl ?? null;
              const bodyPreview = post.body.trim();
              return (
                <Pressable
                  key={post.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Buka utas oleh ${post.authorName}`}
                  onPress={() => router.push(`/thread/${post.id}` as never)}
                  style={({ pressed }) => [
                    styles.threadRow,
                    idx > 0 && {
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: colors.border,
                    },
                    pressed && { backgroundColor: colors.surface },
                  ]}
                >
                  <View
                    style={[
                      styles.threadAvatar,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    {post.authorAvatarUrl ? (
                      <Image
                        source={{ uri: post.authorAvatarUrl }}
                        style={styles.fillImg}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                      />
                    ) : (
                      <Text style={[styles.threadAvatarInit, { color: colors.foreground }]}>
                        {(post.authorName[0] ?? "T").toUpperCase()}
                      </Text>
                    )}
                  </View>

                  <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
                    <View style={styles.threadMetaHead}>
                      <View style={styles.threadAuthorWrap}>
                        <Text
                          style={[styles.threadAuthor, { color: colors.foreground }]}
                          numberOfLines={1}
                        >
                          {post.authorName}
                        </Text>
                        {post.isVerified ? (
                          <BadgeCheck size={13.5} color={colors.brandInk} />
                        ) : null}
                      </View>
                      <Text
                        style={[
                          styles.threadTime,
                          TYPOGRAPHY.tabular,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        {shortChatTime(post.createdAt)}
                      </Text>
                    </View>

                    <View style={styles.threadBodyWrap}>
                      <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
                        {bodyPreview.length > 0 ? (
                          <Text
                            style={[styles.threadBodyText, { color: colors.foreground }]}
                            numberOfLines={3}
                          >
                            {bodyPreview}
                          </Text>
                        ) : (
                          <Text
                            style={[styles.threadBodyText, { color: colors.mutedForeground }]}
                            numberOfLines={1}
                          >
                            Membagikan media di Teras Sosial
                          </Text>
                        )}

                        {post.attachedProduct ? (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Lihat produk ${post.attachedProduct.name}`}
                            hitSlop={4}
                            onPress={(e) => {
                              e.stopPropagation();
                              onOpenProduct(post.attachedProduct!.slug);
                            }}
                            style={[
                              styles.attachedChip,
                              {
                                backgroundColor: colors.brandInkSoft,
                                borderColor: colors.brandInkBorder,
                              },
                            ]}
                          >
                            <Package size={12} color={colors.brandInk} strokeWidth={2} />
                            <Text
                              style={[styles.attachedChipName, { color: colors.foreground }]}
                              numberOfLines={1}
                            >
                              {post.attachedProduct.name}
                            </Text>
                            <Text
                              style={[
                                styles.attachedChipPrice,
                                TYPOGRAPHY.tabular,
                                { color: colors.brandInk },
                              ]}
                            >
                              {formatIDR(
                                post.attachedProduct.discountPrice ?? post.attachedProduct.price,
                              )}
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>

                      {mediaThumb ? (
                        <View
                          style={[
                            styles.threadMediaThumb,
                            { backgroundColor: colors.surface, borderColor: colors.border },
                          ]}
                        >
                          <Image
                            source={{ uri: mediaThumb }}
                            style={styles.fillImg}
                            contentFit="cover"
                            cachePolicy="memory-disk"
                            transition={120}
                          />
                        </View>
                      ) : null}
                    </View>

                    <View style={styles.threadFooterRow}>
                      <View style={styles.threadStatItem}>
                        <Heart size={12.5} color={colors.mutedForeground} strokeWidth={1.9} />
                        <Text
                          style={[
                            styles.threadStatText,
                            TYPOGRAPHY.tabular,
                            { color: colors.mutedForeground },
                          ]}
                        >
                          {formatCompactCount(post.likesCount)}
                        </Text>
                      </View>
                      <View style={styles.threadStatItem}>
                        <MessageCircle
                          size={12.5}
                          color={colors.mutedForeground}
                          strokeWidth={1.9}
                        />
                        <Text
                          style={[
                            styles.threadStatText,
                            TYPOGRAPHY.tabular,
                            { color: colors.mutedForeground },
                          ]}
                        >
                          {formatCompactCount(post.repliesCount)} balasan
                        </Text>
                      </View>
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>

      {/* 4. Etalase Pilihan: Filter 44px + Kartu Sorotan Lebar + Grid 2-Kolom */}
      <View style={[styles.band, { borderBottomColor: colors.border }]}>
        <View style={styles.sectionHead}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
              Etalase produk digital
            </Text>
            {isHomePending ? (
              <Text style={[styles.sectionSub, { color: colors.mutedForeground }]}>
                Menyiapkan etalase terbaru...
              </Text>
            ) : !isHomeError && activeProductsCount > 0 ? (
              <Text
                style={[styles.sectionSub, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}
              >
                {activeProductsCount} produk aktif
              </Text>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Lihat semua katalog produk"
            onPress={() => router.push("/catalog?tab=products" as never)}
            style={styles.sectionLinkBtn}
          >
            <Text
              style={[styles.sectionLinkText, { color: colors.brandInk }]}
            >
              Katalog
            </Text>
            <ArrowRight size={13.5} color={colors.brandInk} strokeWidth={2.1} />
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
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  if (!active) hapticTick();
                  onSelectProductTab(tab.key);
                }}
                style={({ pressed }) => [
                  styles.filterChip,
                  {
                    backgroundColor: active ? colors.brandInk : colors.surface,
                    borderColor: active ? colors.brandInk : colors.border,
                    opacity: pressed ? 0.82 : 1,
                  },
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={[
                    styles.filterChipText,
                    { color: active ? colors.brandInkForeground : colors.foreground },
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
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  hapticTick();
                  onSelectProductTab(active ? "newest" : cat.slug);
                }}
                style={({ pressed }) => [
                  styles.filterChip,
                  {
                    backgroundColor: active ? colors.brandInk : colors.surface,
                    borderColor: active ? colors.brandInk : colors.border,
                    opacity: pressed ? 0.82 : 1,
                  },
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={[
                    styles.filterChipText,
                    { color: active ? colors.brandInkForeground : colors.foreground },
                  ]}
                >
                  {cat.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {isHomePending ||
        (productTab !== "newest" && productTab !== "popular" && isCatPending) ? (
          <ProductGridSkeleton count={4} />
        ) : isHomeError ? (
          <ErrorState
            title="Etalase belum dapat dimuat"
            description="Terjadi kendala saat mengambil produk. Coba muat ulang beberapa saat lagi."
            onRetry={onRetryHome}
          />
        ) : catProductsError && productTab !== "newest" && productTab !== "popular" ? (
          <ErrorState
            title="Produk filter ini belum dapat dimuat"
            description="Periksa koneksi Anda lalu coba lagi, atau kembali ke daftar terbaru."
            onRetry={onRetryCatProducts}
          />
        ) : displayedProducts.length === 0 ? (
          <EmptyState
            title="Belum ada produk di filter ini"
            description="Pilih kategori lain atau kembali ke daftar produk terbaru."
            actionLabel="Lihat terbaru"
            onAction={() => onSelectProductTab("newest")}
          />
        ) : (
          <View style={styles.catalogStack}>
            {/* Kartu Sorotan Lebar (#1) untuk variasi hierarki visual */}
            {spotlightProduct && spotlightPricing ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Sorotan produk ${spotlightProduct.name}`}
                onPress={() => onOpenProduct(spotlightProduct.slug)}
                style={({ pressed }) => [
                  styles.spotlightCard,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    transform: [{ scale: pressed ? 0.99 : 1 }],
                  },
                ]}
              >
                <View
                  style={[
                    styles.spotlightThumb,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  {spotlightProduct.thumbnailUrl ? (
                    <Image
                      source={{ uri: spotlightProduct.thumbnailUrl }}
                      style={styles.fillImg}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                      transition={120}
                    />
                  ) : (
                    <Package size={26} color={colors.mutedForeground} strokeWidth={1.75} />
                  )}
                </View>

                <View style={styles.spotlightBody}>
                  <View style={styles.spotlightTopRow}>
                    <Text
                      style={[
                        styles.spotlightTag,
                        { color: spotlightPricing.hasDiscount ? colors.destructiveText : colors.brandInk },
                      ]}
                    >
                      {spotlightPricing.hasDiscount
                        ? `Hemat ${spotlightPricing.discountPercent}%`
                        : popularRanked
                          ? "Terlaris #1"
                          : productTab === "popular"
                            ? "Paling diminati"
                            : "Sorotan terbaru"}
                    </Text>
                    {spotlightProduct.isOfficial ? (
                      <Text style={[styles.spotlightOfficial, { color: colors.brandInk }]}>Official</Text>
                    ) : null}
                  </View>

                  <Text
                    style={[styles.spotlightTitle, { color: colors.foreground }]}
                    numberOfLines={2}
                  >
                    {spotlightProduct.name}
                  </Text>

                  <View style={styles.spotlightPriceRow}>
                    <Text
                      style={[
                        styles.spotlightPrice,
                        TYPOGRAPHY.tabular,
                        { color: colors.foreground },
                      ]}
                    >
                      {formatIDR(spotlightPricing.effectivePrice)}
                    </Text>
                    {spotlightPricing.hasDiscount ? (
                      <Text
                        style={[
                          styles.spotlightOrigPrice,
                          TYPOGRAPHY.tabular,
                          { color: colors.mutedForeground },
                        ]}
                      >
                        {formatIDR(spotlightPricing.originalPrice)}
                      </Text>
                    ) : null}
                  </View>

                  <View style={styles.spotlightMetaRow}>
                    <Text
                      style={[styles.spotlightStore, { color: colors.mutedForeground }]}
                      numberOfLines={1}
                    >
                      {spotlightProduct.storeName || "Teras Sosial"}
                    </Text>
                    {spotlightProduct.ratingAvg > 0 ? (
                      <View style={styles.spotlightRating}>
                        <Star size={11} color={colors.warning} fill={colors.warning} />
                        <Text
                          style={[
                            styles.spotlightStore,
                            TYPOGRAPHY.tabular,
                            { color: colors.mutedForeground },
                          ]}
                        >
                          {spotlightProduct.ratingAvg.toFixed(1)}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              </Pressable>
            ) : null}

            {/* Grid 2-Kolom Berpasangan */}
            <View style={styles.gridRows}>
              {gridPairs.map(([left, right], pairIdx) => (
                <View key={left.id} style={styles.gridPair}>
                  <View style={styles.gridCol}>
                    <ProductCard
                      item={left}
                      rank={popularRanked ? pairIdx * 2 + gridRankStart : undefined}
                      onPress={() => onOpenProduct(left.slug)}
                    />
                  </View>
                  <View style={styles.gridCol}>
                    {right ? (
                      <ProductCard
                        item={right}
                        rank={popularRanked ? pairIdx * 2 + gridRankStart + 1 : undefined}
                        onPress={() => onOpenProduct(right.slug)}
                      />
                    ) : null}
                  </View>
                </View>
              ))}
            </View>
          </View>
        )}
      </View>

      {/* 5. Jasa Seller Ber-Escrow (Baris Daftar Terstruktur, kontras dari grid produk) */}
      {services.length > 0 ? (
        <View style={[styles.bandEdge, { borderBottomColor: colors.border }]}>
          <View style={[styles.sectionHead, { paddingHorizontal: SPACING.block }]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                Jasa ber-escrow
              </Text>
              <Text style={[styles.sectionSub, { color: colors.mutedForeground }]}>
                Dana aman di rekber sampai hasil kerja disetujui
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Lihat semua jasa ber-escrow"
              onPress={() => router.push("/catalog?tab=services" as never)}
              style={styles.sectionLinkBtn}
            >
              <Text
                style={[styles.sectionLinkText, { color: colors.brandInk }]}
              >
                Semua
              </Text>
              <ArrowRight size={13.5} color={colors.brandInk} strokeWidth={2.1} />
            </Pressable>
          </View>

          <View style={{ marginTop: 6 }}>
            {services.map((svc, idx) => (
              <Pressable
                key={svc.id}
                accessibilityRole="button"
                accessibilityLabel={`Buka jasa ${svc.name} dari ${svc.storeName}`}
                onPress={() => onOpenService(svc.id)}
                style={({ pressed }) => [
                  styles.svcRow,
                  idx > 0 && {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: colors.border,
                  },
                  pressed && { backgroundColor: colors.surface },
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

                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <Text
                    style={[styles.svcStore, { color: colors.mutedForeground }]}
                    numberOfLines={1}
                  >
                    {svc.storeName} Â· {svc.categoryName || "Jasa seller"}
                  </Text>
                  <Text style={[styles.svcTitle, { color: colors.foreground }]} numberOfLines={2}>
                    {svc.name}
                  </Text>
                  <View style={styles.svcMetaRow}>
                    <Clock size={11.5} color={colors.mutedForeground} />
                    <Text
                      style={[
                        styles.svcMetaText,
                        TYPOGRAPHY.tabular,
                        { color: colors.mutedForeground },
                      ]}
                    >
                      {svc.durationDays ?? 1} hari
                    </Text>
                    <Text style={{ color: colors.mutedForeground }}>Â·</Text>
                    <ShieldCheck size={11.5} color={colors.brandInk} />
                    <Text style={[styles.svcMetaText, { color: colors.brandInk }]}>Rekber</Text>
                  </View>
                </View>

                <View style={styles.svcRight}>
                  <Text
                    style={[styles.svcPrice, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                  >
                    {formatIDR(svc.price)}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Pesan jasa ${svc.name}`}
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
                    hitSlop={6}
                    style={({ pressed }) => [
                      styles.svcOrderBtn,
                      {
                        backgroundColor: colors.primary,
                        opacity: pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[styles.svcOrderText, { color: colors.primaryForeground }]}
                    >
                      Pesan
                    </Text>
                  </Pressable>
                </View>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {/* 6. Rel Toko & Kreator Aktif */}
      {popularStores.length > 0 ? (
        <View style={[styles.band, { borderBottomColor: colors.border }]}>
          <View style={styles.sectionHead}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                Toko & kreator aktif
              </Text>
              <Text style={[styles.sectionSub, { color: colors.mutedForeground }]}>
                Kunjungi profil toko dan katalog produknya
              </Text>
            </View>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.hShelf}
          >
            {popularStores.map((st) => (
              <Pressable
                key={st.id}
                accessibilityRole="button"
                accessibilityLabel={`Kunjungi toko ${st.name}`}
                onPress={() => router.push(`/store/${st.slug}` as never)}
                style={({ pressed }) => [
                  styles.storeCard,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    transform: [{ scale: pressed ? 0.985 : 1 }],
                  },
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
                  <Text
                    style={[styles.storeCardName, { color: colors.foreground }]}
                    numberOfLines={1}
                  >
                    {st.name}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.storeCardMeta,
                    TYPOGRAPHY.tabular,
                    { color: colors.mutedForeground },
                  ]}
                  numberOfLines={1}
                >
                  {st.productCount > 0 ? `${st.productCount} produk` : "Etalase toko"}
                </Text>
                <View
                  style={[
                    styles.storeVisitPill,
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[styles.storeVisitText, { color: colors.foreground }]}
                  >
                    Kunjungi
                  </Text>
                </View>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}

      {/* 7. Panel Penutup: Gabung Akun & Buka Toko (Kontras Tinggi di Light & Dark) */}
      <View style={styles.closingWrap}>
        <View
          style={[
            styles.closingCard,
            {
              backgroundColor: colors.vaultBg,
              borderColor: colors.vaultPillBg,
            },
          ]}
        >
          <Text style={[styles.closingTitle, { color: colors.vaultFg }]}>Gabung ke Teras Sosial</Text>
          <Text style={[styles.closingBody, { color: colors.vaultMuted }]}>
            Masuk dengan Google atau kode OTP lewat WhatsApp dan email. Simpan produk, chat toko,
            atau buka toko Anda sendiri.
          </Text>

          <View style={styles.closingActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Buat akun gratis"
              onPress={() => router.push("/(auth)/register")}
              style={({ pressed }) => [
                styles.closingPrimaryBtn,
                {
                  backgroundColor: colors.brandInk,
                  opacity: pressed ? 0.9 : 1,
                  transform: [{ scale: pressed ? 0.985 : 1 }],
                },
              ]}
            >
              <Text style={[styles.closingPrimaryText, { color: colors.brandInkForeground }]}>
                Daftar akun gratis
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Lihat bantuan dan panduan"
              onPress={() => router.push("/help")}
              style={({ pressed }) => [
                styles.closingSecondaryBtn,
                { backgroundColor: colors.vaultPillBg, borderColor: colors.vaultMuted },
                { opacity: pressed ? 0.8 : 1 },
              ]}
            >
              <Text style={[styles.closingSecondaryText, { color: colors.vaultFg }]}>Bantuan</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  heroSection: {
    paddingHorizontal: SPACING.block,
    paddingTop: 18,
    paddingBottom: 16,
    gap: 12,
  },
  heroHeadline: {
    fontFamily: FONTS.displayBold,
    fontSize: 25.5,
    lineHeight: 31.5,
    letterSpacing: -0.6,
  },
  heroSubtitle: {
    fontFamily: FONTS.body,
    fontSize: 14,
    lineHeight: 21,
  },
  heroCtaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
    marginTop: 2,
  },
  heroPrimaryBtn: {
    flex: 1.25,
    minWidth: 132,
    minHeight: 48,
    borderRadius: 12,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  heroPrimaryText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14.5,
  },
  heroSecondaryBtn: {
    flex: 1,
    minWidth: 104,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  heroSecondaryText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14.5,
  },
  proofStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingTop: 4,
  },
  avatarStack: {
    flexDirection: "row",
    alignItems: "center",
  },
  stackAvatar: {
    width: 24,
    height: 24,
    borderRadius: RADIUS.full,
    borderWidth: 2,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  stackAvatarInit: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10,
  },
  proofText: {
    flex: 1,
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
    lineHeight: 17,
  },
  explorerBand: {
    paddingHorizontal: SPACING.block,
    paddingBottom: 18,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchBar: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  searchPlaceholder: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 14,
  },
  pillarDock: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
  },
  pillarTabs: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pillarTab: {
    flex: 1,
    minHeight: 48,
    borderTopWidth: 2.5,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 8,
  },
  pillarIndex: {
    fontFamily: FONTS.monoSemi,
    fontSize: 11,
  },
  pillarLabel: {
    fontSize: 13,
    includeFontPadding: false,
  },
  pillarBody: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 6,
    gap: 4,
  },
  pillarDesc: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 20,
  },
  pillarActionRow: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    alignSelf: "flex-start",
  },
  pillarActionIconWrap: {
    width: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  pillarActionText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  band: {
    paddingHorizontal: SPACING.block,
    paddingVertical: 18,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  bandEdge: {
    paddingTop: 18,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  sectionTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 18,
    letterSpacing: -0.35,
  },
  sectionSub: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
    marginTop: 2,
  },
  sectionLinkBtn: {
    minHeight: 44,
    paddingLeft: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flexShrink: 0,
  },
  sectionLinkText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    includeFontPadding: false,
  },
  threadList: {
    marginTop: 6,
  },
  threadRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 11,
    paddingHorizontal: SPACING.block,
    paddingVertical: 14,
  },
  threadAvatar: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  threadAvatarInit: {
    fontFamily: FONTS.displayBold,
    fontSize: 14,
  },
  threadMetaHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  threadAuthorWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flex: 1,
    minWidth: 0,
  },
  threadAuthor: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
    flexShrink: 1,
  },
  threadTime: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    flexShrink: 0,
  },
  threadBodyWrap: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  threadBodyText: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 19.5,
  },
  threadMediaThumb: {
    width: 64,
    height: 64,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    flexShrink: 0,
  },
  attachedChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    borderRadius: 9,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignSelf: "flex-start",
    maxWidth: "100%",
  },
  attachedChipName: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
    flexShrink: 1,
  },
  attachedChipPrice: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
    flexShrink: 0,
  },
  threadFooterRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    marginTop: 2,
  },
  threadStatItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  threadStatText: {
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  filterPillsRow: {
    gap: 8,
    paddingRight: 4,
  },
  filterChip: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  filterChipText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    includeFontPadding: false,
  },
  catalogStack: {
    gap: 12,
  },
  spotlightCard: {
    flexDirection: "row",
    alignItems: "stretch",
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    overflow: "hidden",
  },
  spotlightThumb: {
    width: 112,
    minHeight: 112,
    borderRightWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  spotlightBody: {
    flex: 1,
    minWidth: 0,
    padding: 12,
    gap: 4,
    justifyContent: "center",
  },
  spotlightTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  spotlightOfficial: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
  },
  spotlightTag: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11.5,
  },
  spotlightTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14.5,
    lineHeight: 19.5,
  },
  spotlightPriceRow: {
    flexDirection: "row",
    alignItems: "baseline",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 2,
  },
  spotlightPrice: {
    fontFamily: FONTS.bodyBold,
    fontSize: 15.5,
  },
  spotlightOrigPrice: {
    fontFamily: FONTS.body,
    fontSize: 12,
    textDecorationLine: "line-through",
  },
  spotlightMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginTop: 2,
  },
  spotlightStore: {
    fontFamily: FONTS.body,
    fontSize: 12,
    flexShrink: 1,
  },
  spotlightRating: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    flexShrink: 0,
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
    paddingVertical: 14,
  },
  svcThumb: {
    width: 56,
    height: 56,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  fillImg: { width: "100%", height: "100%" },
  svcStore: {
    fontFamily: FONTS.body,
    fontSize: 12,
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
    marginTop: 2,
  },
  svcMetaText: {
    fontFamily: FONTS.bodyMedium,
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
  svcOrderBtn: {
    minHeight: 44,
    minWidth: 74,
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  svcOrderText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
    includeFontPadding: false,
  },
  hShelf: {
    gap: 10,
  },
  storeCard: {
    width: 152,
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
    fontSize: 13.5,
    flexShrink: 1,
  },
  storeCardMeta: {
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  storeVisitPill: {
    marginTop: 4,
    width: "100%",
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  storeVisitText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
    includeFontPadding: false,
  },
  closingWrap: {
    paddingHorizontal: SPACING.block,
    paddingTop: 20,
    paddingBottom: 12,
  },
  closingCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
    gap: 10,
  },
  closingTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.4,
  },
  closingBody: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 20,
  },
  closingActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
    marginTop: 6,
  },
  closingPrimaryBtn: {
    flex: 1.4,
    minWidth: 148,
    minHeight: 48,
    borderRadius: 12,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  closingPrimaryText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
  },
  closingSecondaryBtn: {
    flex: 0.9,
    minWidth: 96,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  closingSecondaryText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14,
  },
});
