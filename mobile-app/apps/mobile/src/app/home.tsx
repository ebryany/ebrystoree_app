import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import {
  ArrowRight,
  Briefcase,
  ChevronRight,
  Clock,
  Gamepad2,
  Heart,
  MessageCircle,
  Package,
  Search,
  ShieldCheck,
  Smartphone,
  Store,
  Tag,
  Wallet,
  Wifi,
  Zap,
} from "lucide-react-native";
import {
  formatCompactCount,
  formatIDR,
  shortChatTime,
  type CatalogStoreSummaryDTO,
  type ProductCardDTO,
  type ServiceCardDTO,
  type TerasPostDTO,
} from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { hapticLight, hapticTick } from "../services/haptics";
import { useTheme } from "../theme/ThemeProvider";
import { useSessionStore } from "../store/sessionStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import { TerasHeaderAndDrawer } from "../components/TerasHeaderAndDrawer";
import { PublicBottomNav } from "../components/PublicBottomNav";
import { ProductCard } from "../components/ProductCard";
import { GuestHomeView } from "../components/GuestHomeView";
import {
  EmptyState,
  ErrorState,
  ListRowSkeleton,
  ProductGridSkeleton,
  ThreadFeedSkeleton,
} from "../components/States";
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

const CONTENT_MAX_WIDTH = 860;
const HIT = { top: 4, bottom: 4, left: 4, right: 4 } as const;

const BASE_TABS = [
  { key: "newest", label: "Terbaru" },
  { key: "popular", label: "Terlaris" },
  { key: "discount", label: "Diskon" },
] as const;

const PPOB_SHORTCUTS = [
  { key: "pulsa", label: "Pulsa", icon: Smartphone },
  { key: "data", label: "Paket Data", icon: Wifi },
  { key: "pln", label: "Token PLN", icon: Zap },
  { key: "ewallet", label: "E-Wallet", icon: Wallet },
  { key: "games", label: "Game", icon: Gamepad2 },
] as const;

function go(path: string): void {
  router.push(path as never);
}

function badgeText(n: number): string {
  return n > 99 ? "99+" : String(n);
}

/** Pita penuh lebar dengan isi terpusat (maks 860) agar tablet tidak melebar. */
function Band({
  children,
  background,
  bordered = true,
}: {
  children: React.ReactNode;
  background?: string;
  bordered?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.band,
        background ? { backgroundColor: background } : null,
        bordered ? { borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth } : null,
      ]}
    >
      <View style={styles.inner}>{children}</View>
    </View>
  );
}

function SectionHead({
  title,
  sub,
  linkLabel,
  linkA11y,
  onLink,
  icon,
}: {
  title: string;
  sub?: string | null;
  linkLabel?: string;
  linkA11y?: string;
  onLink?: () => void;
  icon?: React.ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.sectionHead}>
      <View style={styles.sectionHeadText}>
        <View style={styles.sectionTitleRow}>
          {icon}
          <Text
            accessibilityRole="header"
            style={[styles.sectionTitle, { color: colors.foreground }]}
          >
            {title}
          </Text>
        </View>
        {sub ? (
          <Text style={[styles.sectionSub, { color: colors.mutedForeground }]}>{sub}</Text>
        ) : null}
      </View>
      {linkLabel && onLink ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={linkA11y ?? linkLabel}
          onPress={onLink}
          style={({ pressed }) => [styles.sectionLink, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Text style={[styles.sectionLinkText, { color: colors.brandInk }]}>{linkLabel}</Text>
          <ArrowRight size={14} color={colors.brandInk} strokeWidth={2.2} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Pembungkus kartu produk agar handler tekan stabil per item (ProductCard memo tidak render ulang sia-sia). */
const ProductCell = React.memo(function ProductCell({
  item,
  rank,
  onOpen,
}: {
  item: ProductCardDTO;
  rank?: number;
  onOpen: (slug: string) => void;
}) {
  const slug = item.slug;
  const handlePress = useCallback(() => onOpen(slug), [onOpen, slug]);
  return <ProductCard item={item} rank={rank} onPress={handlePress} />;
});

const ThreadPreviewCard = React.memo(function ThreadPreviewCard({
  post,
  onOpen,
}: {
  post: TerasPostDTO;
  onOpen: (id: string) => void;
}) {
  const { colors } = useTheme();
  const id = post.id;
  const handlePress = useCallback(() => onOpen(id), [onOpen, id]);
  const body = post.body.trim();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Buka utas oleh ${post.authorName}`}
      onPress={handlePress}
      style={({ pressed }) => [
        styles.threadCard,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          transform: [{ scale: pressed ? 0.985 : 1 }],
        },
      ]}
    >
      <View style={styles.threadHead}>
        <View style={[styles.threadAvatar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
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
        <View style={styles.threadHeadText}>
          <Text style={[styles.threadAuthor, { color: colors.foreground }]} numberOfLines={1}>
            {post.authorName}
          </Text>
          <Text style={[styles.threadHandle, { color: colors.mutedForeground }]} numberOfLines={1}>
            {post.authorHandle ? `@${post.authorHandle}` : "Teras Sosial"}
            {" · "}
            {shortChatTime(post.createdAt)}
          </Text>
        </View>
      </View>
      <Text
        style={[styles.threadBody, { color: body ? colors.foreground : colors.mutedForeground }]}
        numberOfLines={2}
      >
        {body || "Membagikan media di Teras Sosial"}
      </Text>
      <View style={styles.threadStats}>
        <View style={styles.threadStat}>
          <Heart size={14} color={colors.mutedForeground} strokeWidth={1.9} />
          <Text style={[styles.threadStatText, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
            {formatCompactCount(post.likesCount)}
          </Text>
        </View>
        <View style={styles.threadStat}>
          <MessageCircle size={14} color={colors.mutedForeground} strokeWidth={1.9} />
          <Text style={[styles.threadStatText, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
            {formatCompactCount(post.repliesCount)}
          </Text>
        </View>
      </View>
    </Pressable>
  );
});

function FilterChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`Filter ${label}`}
      onPress={onPress}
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
        {label}
      </Text>
    </Pressable>
  );
}

function CountBadge({ count }: { count: number }) {
  const { colors } = useTheme();
  if (count <= 0) return null;
  return (
    <View style={[styles.countBadge, { backgroundColor: colors.destructive }]}>
      <Text style={[styles.countBadgeText, TYPOGRAPHY.tabular, { color: colors.destructiveForeground }]}>
        {badgeText(count)}
      </Text>
    </View>
  );
}

export default function PublicHomeScreen() {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const scrollRef = useRef<ScrollView>(null);
  const scrolledRef = useRef(false);

  const [scrolled, setScrolled] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [productTab, setProductTab] = useState<string>("newest");

  const numCols = width >= 720 ? 3 : 2;
  const railCardWidth = Math.min(184, Math.max(152, Math.round(width * 0.44)));
  const isCatTab = productTab !== "newest" && productTab !== "popular";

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
    enabled: isCatTab,
  });

  const guestThreadsQ = useQuery({
    queryKey: ["teras-feed", "guest-home-preview"],
    queryFn: async () =>
      (await apiRequest<TerasPostDTO[]>("/v1/teras/feed?tab=for_you&limit=3", { auth: false }))
        .data,
    enabled: !userId,
    staleTime: 30_000,
  });

  const loggedInThreadsQ = useQuery({
    queryKey: ["teras-feed", "home-spotlight", userId],
    queryFn: async () =>
      (await apiRequest<TerasPostDTO[]>("/v1/teras/feed?tab=for_you&limit=2")).data,
    enabled: Boolean(userId),
    staleTime: 45_000,
  });

  const { refetch: refetchHome } = homeQ;
  const { refetch: refetchCat } = catProductsQ;
  const { refetch: refetchGuestThreads } = guestThreadsQ;
  const { refetch: refetchLoggedInThreads } = loggedInThreadsQ;

  const home = homeQ.data;
  const stats = home?.stats;
  const activeProductsCount = stats?.activeProducts ?? home?.featuredProducts.length ?? 0;
  const activeServicesCount = stats?.activeServices ?? home?.featuredServices.length ?? 0;
  const totalActiveListings = stats?.totalActiveListings ?? activeProductsCount + activeServicesCount;

  const featuredProducts = home?.featuredProducts;
  const bestSellers = home?.bestSellers;

  const promoDeals = useMemo(
    () =>
      (featuredProducts ?? [])
        .filter((p) => p.discountPrice != null && p.discountPrice < p.price)
        .slice(0, 6),
    [featuredProducts],
  );

  const popularRanked = (bestSellers?.length ?? 0) > 0;

  const displayedProducts = useMemo(() => {
    if (productTab === "newest") return (featuredProducts ?? []).slice(0, 8);
    if (productTab === "popular") {
      const list = bestSellers && bestSellers.length > 0 ? bestSellers : (featuredProducts ?? []);
      return list.slice(0, 8);
    }
    return (catProductsQ.data ?? []).slice(0, 8);
  }, [bestSellers, catProductsQ.data, featuredProducts, productTab]);

  const productRows = useMemo(() => {
    const rows: ProductCardDTO[][] = [];
    for (let i = 0; i < displayedProducts.length; i += numCols) {
      rows.push(displayedProducts.slice(i, i + numCols));
    }
    return rows;
  }, [displayedProducts, numCols]);

  const services = useMemo(() => (home?.featuredServices ?? []).slice(0, 4), [home?.featuredServices]);
  const popularStores = useMemo(() => (home?.popularStores ?? []).slice(0, 8), [home?.popularStores]);
  const categories = useMemo(() => home?.categories ?? [], [home?.categories]);

  const storeStatus = bootstrap?.store?.status ?? null;
  const creditBalance = bootstrap?.wallet.creditBalance ?? 0;
  const pendingBuyerOrders = bootstrap?.badges.pendingBuyerOrders ?? 0;
  const unreadBuyerChats = bootstrap?.badges.unreadBuyerChats ?? 0;

  const catalogLoading = isCatTab ? catProductsQ.isPending : homeQ.isPending;
  const catalogErrored = isCatTab
    ? catProductsQ.isError && catProductsQ.data === undefined
    : homeQ.isError && home === undefined;

  const handleOpenProduct = useCallback((slug: string) => {
    router.push(`/product/${slug}`);
  }, []);

  const handleOpenService = useCallback((id: string) => {
    router.push(`/service/${id}`);
  }, []);

  const handleOpenThread = useCallback((id: string) => {
    router.push(`/thread/${id}` as never);
  }, []);

  const handleRetryHome = useCallback(() => {
    void refetchHome();
  }, [refetchHome]);

  const handleRetryCat = useCallback(() => {
    void refetchCat();
  }, [refetchCat]);

  const handleRetryGuestThreads = useCallback(() => {
    void refetchGuestThreads();
  }, [refetchGuestThreads]);

  const handleRetryLoggedInThreads = useCallback(() => {
    void refetchLoggedInThreads();
  }, [refetchLoggedInThreads]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const jobs: Array<Promise<unknown>> = [refetchHome()];
      if (isCatTab) jobs.push(refetchCat());
      jobs.push(userId ? refetchLoggedInThreads() : refetchGuestThreads());
      await Promise.allSettled(jobs);
    } finally {
      setRefreshing(false);
    }
  }, [isCatTab, refetchCat, refetchGuestThreads, refetchHome, refetchLoggedInThreads, userId]);

  const handleBrandPress = useCallback(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: true });
    void handleRefresh();
  }, [handleRefresh]);

  const handleScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = e.nativeEvent.contentOffset.y > 6;
    if (next !== scrolledRef.current) {
      scrolledRef.current = next;
      setScrolled(next);
    }
  }, []);

  const handleSelectTab = useCallback((key: string) => {
    hapticTick();
    setProductTab(key);
  }, []);

  const handleOrderService = useCallback((svc: ServiceCardDTO) => {
    hapticLight();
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
  }, []);

  const handleTopup = useCallback(() => {
    hapticLight();
    openTopupSheet();
  }, []);

  const storeCard = useMemo(() => {
    const name = bootstrap?.store?.name;
    switch (storeStatus) {
      case "active":
        return {
          title: "Dashboard Toko",
          sub: name ? `Pesanan, stok, dan saldo ${name}` : "Pesanan, stok, dan saldo toko Anda",
          href: "/(seller)",
          tone: "brand" as const,
        };
      case "pending":
        return {
          title: "Pengajuan toko ditinjau",
          sub: "Admin sedang memeriksa data toko Anda. Lihat status terbarunya.",
          href: "/onboarding-store",
          tone: "warning" as const,
        };
      case "rejected":
        return {
          title: "Perbaiki pengajuan toko",
          sub: "Baca catatan admin, ubah datanya, lalu ajukan ulang.",
          href: "/onboarding-store",
          tone: "danger" as const,
        };
      case "suspended":
        return {
          title: "Toko ditangguhkan",
          sub: "Lihat alasan penangguhan dan cara menghubungi bantuan.",
          href: "/onboarding-store",
          tone: "danger" as const,
        };
      default:
        return {
          title: "Buka Toko di Teras Sosial",
          sub: "Jual produk digital dan jasa dengan pembayaran QRIS dan rekber.",
          href: "/onboarding-store",
          tone: "neutral" as const,
        };
    }
  }, [bootstrap?.store?.name, storeStatus]);

  const storeTone =
    storeCard.tone === "brand"
      ? { bg: colors.brandInkSoft, border: colors.brandInkBorder, fg: colors.brandInk }
      : storeCard.tone === "warning"
        ? { bg: colors.warningSoft, border: colors.border, fg: colors.warningText }
        : storeCard.tone === "danger"
          ? { bg: colors.destructiveSoft, border: colors.border, fg: colors.destructiveText }
          : { bg: colors.surface, border: colors.border, fg: colors.foreground };

  const threadPosts = loggedInThreadsQ.data ?? [];

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <TerasHeaderAndDrawer scrolled={scrolled} onBrandPress={handleBrandPress} />
      <AppUpdateBanner />

      {userId ? (
        <View
          accessibilityRole="tablist"
          style={[
            styles.modeTabsRow,
            { backgroundColor: colors.terasCanvas, borderBottomColor: colors.border },
          ]}
        >
          <View
            accessibilityRole="tab"
            accessibilityState={{ selected: true }}
            style={[styles.modeTab, { borderBottomColor: colors.brandInk }]}
          >
            <Text numberOfLines={1} style={[styles.modeTabText, { color: colors.foreground }]}>
              Beranda
            </Text>
          </View>
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: false }}
            accessibilityLabel="Buka Teras Sosial"
            onPress={() => {
              hapticTick();
              router.push("/(buyer)/teras");
            }}
            style={({ pressed }) => [
              styles.modeTab,
              { borderBottomColor: "transparent", opacity: pressed ? 0.6 : 1 },
            ]}
          >
            <Text numberOfLines={1} style={[styles.modeTabTextMuted, { color: colors.mutedForeground }]}>
              Teras Sosial
            </Text>
          </Pressable>
        </View>
      ) : null}

      <ScrollView
        ref={scrollRef}
        style={{ flex: 1, backgroundColor: colors.terasCanvas }}
        contentContainerStyle={styles.scrollContent}
        onScroll={handleScroll}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void handleRefresh()}
            tintColor={colors.brandInk}
            colors={[colors.brandInk]}
          />
        }
      >
        {!userId ? (
          <GuestHomeView
            stats={stats}
            categories={categories}
            featuredProducts={featuredProducts ?? []}
            bestSellers={bestSellers ?? []}
            catProducts={catProductsQ.data ?? []}
            productTab={productTab}
            onSelectProductTab={handleSelectTab}
            isHomePending={homeQ.isPending}
            isHomeError={homeQ.isError}
            isCatPending={catProductsQ.isPending}
            catProductsError={isCatTab && catProductsQ.isError && catProductsQ.data === undefined}
            onRetryCatProducts={handleRetryCat}
            onRetryHome={handleRetryHome}
            services={services}
            popularStores={popularStores}
            previewThreads={guestThreadsQ.data ?? []}
            isThreadsPending={guestThreadsQ.isPending}
            isThreadsError={guestThreadsQ.isError}
            onRetryThreads={handleRetryGuestThreads}
            onOpenProduct={handleOpenProduct}
            onOpenService={handleOpenService}
          />
        ) : (
          <>
            {/* 1. Pencarian + kartu komersial pribadi (saldo, pesanan, chat) */}
            <Band>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cari produk digital, jasa, toko, atau utas"
                onPress={() => router.push("/modals/omni-search")}
                style={({ pressed }) => [
                  styles.searchBar,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.borderStrong,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <Search size={18} color={colors.mutedForeground} strokeWidth={2} />
                <Text numberOfLines={1} style={[styles.searchPlaceholder, { color: colors.mutedForeground }]}>
                  Cari produk digital, jasa, toko, atau utas...
                </Text>
              </Pressable>

              <View
                style={[
                  styles.personalCard,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <View style={styles.walletSide}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      bootstrap
                        ? `Saldo Ebrystore ${formatIDR(creditBalance)}. Buka dompet`
                        : "Saldo Ebrystore sedang dimuat. Buka dompet"
                    }
                    onPress={() => router.push("/wallet")}
                    style={({ pressed }) => [styles.walletInfo, { opacity: pressed ? 0.7 : 1 }]}
                  >
                    <View style={styles.walletLabelRow}>
                      <Wallet size={14} color={colors.mutedForeground} strokeWidth={1.9} />
                      <Text style={[styles.walletLabel, { color: colors.mutedForeground }]}>
                        Saldo Ebrystore
                      </Text>
                    </View>
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      style={[styles.walletAmount, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                    >
                      {bootstrap ? formatIDR(creditBalance) : "Memuat..."}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Top up saldo"
                    hitSlop={HIT}
                    onPress={handleTopup}
                    style={({ pressed }) => [
                      styles.topupPill,
                      {
                        backgroundColor: colors.brandInk,
                        opacity: pressed ? 0.88 : 1,
                        transform: [{ scale: pressed ? 0.97 : 1 }],
                      },
                    ]}
                  >
                    <Text style={[styles.topupPillText, { color: colors.brandInkForeground }]}>
                      Top Up
                    </Text>
                  </Pressable>
                </View>

                <View style={[styles.quickSide, { borderLeftColor: colors.border }]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      pendingBuyerOrders > 0
                        ? `Pesanan, ${pendingBuyerOrders} menunggu`
                        : "Pesanan"
                    }
                    onPress={() => {
                      hapticTick();
                      router.push("/(buyer)/orders");
                    }}
                    style={({ pressed }) => [
                      styles.quickChip,
                      { backgroundColor: colors.surface, opacity: pressed ? 0.75 : 1 },
                    ]}
                  >
                    <Package size={16} color={colors.foreground} strokeWidth={1.9} />
                    <Text style={[styles.quickChipText, { color: colors.foreground }]}>Pesanan</Text>
                    <CountBadge count={pendingBuyerOrders} />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      unreadBuyerChats > 0 ? `Chat, ${unreadBuyerChats} belum dibaca` : "Chat"
                    }
                    onPress={() => {
                      hapticTick();
                      router.push("/(buyer)/chat");
                    }}
                    style={({ pressed }) => [
                      styles.quickChip,
                      { backgroundColor: colors.surface, opacity: pressed ? 0.75 : 1 },
                    ]}
                  >
                    <MessageCircle size={16} color={colors.foreground} strokeWidth={1.9} />
                    <Text style={[styles.quickChipText, { color: colors.foreground }]}>Chat</Text>
                    <CountBadge count={unreadBuyerChats} />
                  </Pressable>
                </View>
              </View>

              {/* Pintasan TerasPPOB (Pulsa, Paket Data, Token PLN, E-Wallet, Game) */}
              <View
                style={[
                  styles.ppobStrip,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <View style={styles.ppobStripHead}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.ppobStripTitle, { color: colors.foreground }]}>
                      TerasPPOB
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[styles.ppobStripSub, { color: colors.mutedForeground }]}
                    >
                      Pulsa, data, token PLN & e-wallet instan tanpa biaya admin
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Buka semua layanan TerasPPOB"
                    hitSlop={HIT}
                    onPress={() => {
                      hapticTick();
                      go("/terasppob");
                    }}
                    style={({ pressed }) => [styles.ppobAllLink, { opacity: pressed ? 0.65 : 1 }]}
                  >
                    <Text style={[styles.sectionLinkText, { color: colors.brandInk }]}>Semua</Text>
                    <ArrowRight size={13} color={colors.brandInk} strokeWidth={2.2} />
                  </Pressable>
                </View>

                <View style={styles.ppobGrid}>
                  {PPOB_SHORTCUTS.map((item) => {
                    const Icon = item.icon;
                    return (
                      <Pressable
                        key={item.key}
                        accessibilityRole="button"
                        accessibilityLabel={`Buka TerasPPOB ${item.label}`}
                        onPress={() => {
                          hapticTick();
                          go(`/terasppob?group=${item.key}`);
                        }}
                        style={({ pressed }) => [
                          styles.ppobTile,
                          {
                            opacity: pressed ? 0.72 : 1,
                            transform: [{ scale: pressed ? 0.96 : 1 }],
                          },
                        ]}
                      >
                        <View
                          style={[
                            styles.ppobIconBox,
                            {
                              backgroundColor: colors.brandInkSoft,
                              borderColor: colors.brandInkBorder,
                            },
                          ]}
                        >
                          <Icon size={18} color={colors.brandInk} strokeWidth={2} />
                        </View>
                        <Text
                          numberOfLines={1}
                          style={[styles.ppobTileLabel, { color: colors.foreground }]}
                        >
                          {item.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </Band>

            {/* 2. Rail promo pilihan */}
            {promoDeals.length > 0 ? (
              <Band background={colors.brandInkSoft}>
                <SectionHead
                  title="Promo pilihan"
                  sub="Produk yang harganya sedang turun"
                  icon={<Tag size={16} color={colors.brandInk} strokeWidth={2.1} />}
                  linkLabel="Semua"
                  linkA11y="Lihat semua produk diskon"
                  onLink={() => go("/catalog?tab=products&discount=1")}
                />
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.rail}
                  contentContainerStyle={styles.railContent}
                >
                  {promoDeals.map((item) => (
                    <View key={item.id} style={{ width: railCardWidth }}>
                      <ProductCell item={item} onOpen={handleOpenProduct} />
                    </View>
                  ))}
                </ScrollView>
              </Band>
            ) : null}

            {/* 3. Katalog digital pilihan */}
            <Band>
              <SectionHead
                title="Katalog digital pilihan"
                sub={
                  homeQ.isPending
                    ? "Menyiapkan etalase terbaru..."
                    : !homeQ.isError && totalActiveListings > 0
                      ? `${totalActiveListings} produk dan jasa aktif`
                      : null
                }
                linkLabel="Katalog"
                linkA11y="Buka katalog produk"
                onLink={() => go("/catalog?tab=products")}
              />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.rail}
                contentContainerStyle={styles.chipRow}
              >
                {BASE_TABS.map((tab) => (
                  <FilterChip
                    key={tab.key}
                    label={tab.label}
                    active={productTab === tab.key}
                    onPress={() => handleSelectTab(tab.key)}
                  />
                ))}
                {categories.map((cat) => (
                  <FilterChip
                    key={cat.id}
                    label={cat.name}
                    active={productTab === cat.slug}
                    onPress={() => handleSelectTab(productTab === cat.slug ? "newest" : cat.slug)}
                  />
                ))}
              </ScrollView>

              {catalogLoading ? (
                <ProductGridSkeleton count={4} />
              ) : catalogErrored ? (
                <ErrorState
                  title={isCatTab ? "Produk filter ini belum dapat dimuat" : "Etalase belum dapat dimuat"}
                  onRetry={isCatTab ? handleRetryCat : handleRetryHome}
                />
              ) : productRows.length === 0 ? (
                <EmptyState
                  title="Belum ada produk di filter ini"
                  description="Coba filter lain atau lihat semua produk terbaru."
                  actionLabel="Lihat terbaru"
                  onAction={() => handleSelectTab("newest")}
                />
              ) : (
                <View style={styles.gridRows}>
                  {productRows.map((row, rowIdx) => (
                    <View key={row[0]!.id} style={styles.gridRow}>
                      {Array.from({ length: numCols }).map((_, colIdx) => {
                        const item = row[colIdx];
                        return (
                          <View key={item?.id ?? `empty-${colIdx}`} style={styles.gridCol}>
                            {item ? (
                              <ProductCell
                                item={item}
                                rank={
                                  productTab === "popular" && popularRanked
                                    ? rowIdx * numCols + colIdx + 1
                                    : undefined
                                }
                                onOpen={handleOpenProduct}
                              />
                            ) : null}
                          </View>
                        );
                      })}
                    </View>
                  ))}
                </View>
              )}
            </Band>

            {/* 4. Jasa terkelola rekber */}
            <Band background={colors.surface}>
              <SectionHead
                title="Jasa terkelola rekber"
                sub="Dana ditahan di rekber sampai hasil kerja Anda setujui"
                linkLabel="Semua"
                linkA11y="Lihat semua jasa"
                onLink={() => go("/catalog?tab=services")}
              />
              {homeQ.isPending ? (
                <ListRowSkeleton rows={2} />
              ) : homeQ.isError && home === undefined ? (
                <ErrorState title="Jasa belum dapat dimuat" onRetry={handleRetryHome} />
              ) : services.length === 0 ? (
                <EmptyState
                  title="Belum ada jasa tayang"
                  description="Jasa dari seller akan muncul di sini setelah dipublikasikan."
                />
              ) : (
                <View style={styles.svcList}>
                  {services.map((svc) => (
                    <Pressable
                      key={svc.id}
                      accessibilityRole="button"
                      accessibilityLabel={`Buka jasa ${svc.name} dari ${svc.storeName}`}
                      onPress={() => handleOpenService(svc.id)}
                      style={({ pressed }) => [
                        styles.svcCard,
                        {
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                          transform: [{ scale: pressed ? 0.99 : 1 }],
                        },
                      ]}
                    >
                      <View style={styles.svcTop}>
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
                        <View style={styles.svcInfo}>
                          <Text style={[styles.svcStore, { color: colors.mutedForeground }]} numberOfLines={1}>
                            {svc.storeName}
                            {svc.categoryName ? ` · ${svc.categoryName}` : ""}
                          </Text>
                          <Text style={[styles.svcTitle, { color: colors.foreground }]} numberOfLines={2}>
                            {svc.name}
                          </Text>
                          <View style={styles.svcMeta}>
                            <Clock size={12} color={colors.mutedForeground} />
                            <Text style={[styles.svcMetaText, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                              {svc.durationDays ?? 1} hari
                            </Text>
                            <ShieldCheck size={12} color={colors.brandInk} />
                            <Text style={[styles.svcMetaText, { color: colors.brandInk }]}>Rekber</Text>
                          </View>
                        </View>
                      </View>
                      <View style={[styles.svcBottom, { borderTopColor: colors.border }]}>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={[styles.svcFrom, { color: colors.mutedForeground }]}>Mulai dari</Text>
                          <Text
                            numberOfLines={1}
                            style={[styles.svcPrice, TYPOGRAPHY.tabular, { color: colors.foreground }]}
                          >
                            {formatIDR(svc.price)}
                          </Text>
                        </View>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Pesan jasa ${svc.name}`}
                          onPress={(e) => {
                            e.stopPropagation();
                            handleOrderService(svc);
                          }}
                          style={({ pressed }) => [
                            styles.svcOrderBtn,
                            {
                              backgroundColor: colors.brandInk,
                              opacity: pressed ? 0.88 : 1,
                              transform: [{ scale: pressed ? 0.97 : 1 }],
                            },
                          ]}
                        >
                          <Text style={[styles.svcOrderText, { color: colors.brandInkForeground }]}>
                            Pesan
                          </Text>
                        </Pressable>
                      </View>
                    </Pressable>
                  ))}
                </View>
              )}
            </Band>

            {/* 5. Hangat di Teras Sosial */}
            <Band>
              <SectionHead
                title="Hangat di Teras Sosial"
                sub="Utas terbaru untuk Anda"
                linkLabel="Buka Teras"
                linkA11y="Buka Teras Sosial"
                onLink={() => router.push("/(buyer)/teras")}
              />
              {loggedInThreadsQ.isPending ? (
                <ThreadFeedSkeleton count={2} />
              ) : loggedInThreadsQ.isError ? (
                <ErrorState
                  title="Utas Teras belum dapat dimuat"
                  description="Periksa koneksi Anda lalu coba lagi."
                  onRetry={handleRetryLoggedInThreads}
                />
              ) : threadPosts.length === 0 ? (
                <EmptyState
                  title="Belum ada utas untuk ditampilkan"
                  description="Buka Teras Sosial untuk melihat diskusi terbaru atau mulai utas pertama Anda."
                  actionLabel="Buka Teras Sosial"
                  onAction={() => router.push("/(buyer)/teras")}
                />
              ) : (
                <View style={[styles.threadList, numCols === 3 && styles.threadListWide]}>
                  {threadPosts.slice(0, 2).map((post) => (
                    <View key={post.id} style={styles.threadCell}>
                      <ThreadPreviewCard post={post} onOpen={handleOpenThread} />
                    </View>
                  ))}
                </View>
              )}
            </Band>

            {/* 6. Toko populer */}
            <Band>
              <SectionHead title="Toko populer" sub="Kunjungi etalase toko di Ebrystore" />
              {homeQ.isPending ? (
                <ListRowSkeleton rows={2} />
              ) : homeQ.isError && home === undefined ? (
                <ErrorState title="Toko belum dapat dimuat" onRetry={handleRetryHome} />
              ) : popularStores.length === 0 ? (
                <EmptyState
                  title="Belum ada toko populer"
                  description="Toko aktif akan muncul di sini."
                />
              ) : (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.rail}
                  contentContainerStyle={styles.railContent}
                >
                  {popularStores.map((st) => (
                    <Pressable
                      key={st.id}
                      accessibilityRole="button"
                      accessibilityLabel={`Kunjungi toko ${st.name}`}
                      onPress={() => router.push(`/store/${st.slug}`)}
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
                          { backgroundColor: colors.brandInkSoft, borderColor: colors.brandInkBorder },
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
                          <Text style={[styles.storeInit, { color: colors.brandInk }]}>
                            {(st.name[0] ?? "T").toUpperCase()}
                          </Text>
                        )}
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={[styles.storeName, { color: colors.foreground }]} numberOfLines={1}>
                          {st.name}
                        </Text>
                        <Text
                          style={[styles.storeMeta, TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}
                          numberOfLines={1}
                        >
                          {st.productCount > 0 ? `${st.productCount} produk` : "Etalase toko"}
                        </Text>
                      </View>
                      <ChevronRight size={16} color={colors.mutedForeground} />
                    </Pressable>
                  ))}
                </ScrollView>
              )}
            </Band>

            {/* 7. Status toko kontekstual */}
            <Band bordered={false}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${storeCard.title}. ${storeCard.sub}`}
                onPress={() => {
                  hapticTick();
                  go(storeCard.href);
                }}
                style={({ pressed }) => [
                  styles.statusCard,
                  {
                    backgroundColor: storeTone.bg,
                    borderColor: storeTone.border,
                    transform: [{ scale: pressed ? 0.99 : 1 }],
                  },
                ]}
              >
                <View style={[styles.statusIcon, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Store size={20} color={storeTone.fg} strokeWidth={1.9} />
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text style={[styles.statusTitle, { color: storeTone.fg }]}>{storeCard.title}</Text>
                  <Text style={[styles.statusSub, { color: colors.foreground }]}>{storeCard.sub}</Text>
                </View>
                <ChevronRight size={18} color={storeTone.fg} />
              </Pressable>
            </Band>
          </>
        )}
      </ScrollView>

      <PublicBottomNav active="home" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scrollContent: { paddingBottom: 24 },
  modeTabsRow: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modeTab: {
    flex: 1,
    minHeight: 44,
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
  band: {
    width: "100%",
  },
  inner: {
    width: "100%",
    maxWidth: CONTENT_MAX_WIDTH,
    alignSelf: "center",
    paddingHorizontal: SPACING.block,
    paddingVertical: 16,
    gap: 12,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  sectionHeadText: { flex: 1, minWidth: 0 },
  sectionTitleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  sectionTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 18,
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  sectionSub: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
    marginTop: 2,
  },
  sectionLink: {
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
  rail: {
    marginHorizontal: -SPACING.block,
    flexGrow: 0,
  },
  railContent: {
    paddingHorizontal: SPACING.block,
    gap: 10,
  },
  chipRow: {
    paddingHorizontal: SPACING.block,
    gap: 8,
  },
  searchBar: {
    minHeight: 46,
    borderRadius: RADIUS.panel,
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
  personalCard: {
    flexDirection: "row",
    borderRadius: RADIUS.panel,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  walletSide: {
    flex: 1.15,
    minWidth: 0,
    padding: 14,
    gap: 10,
    justifyContent: "space-between",
  },
  walletInfo: {
    minHeight: 44,
    justifyContent: "center",
    gap: 3,
  },
  walletLabelRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  walletLabel: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12,
  },
  walletAmount: {
    fontFamily: FONTS.displayBold,
    fontSize: 21,
    letterSpacing: -0.4,
  },
  topupPill: {
    alignSelf: "flex-start",
    height: 36,
    paddingHorizontal: 18,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  topupPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    includeFontPadding: false,
  },
  quickSide: {
    width: 136,
    padding: 10,
    gap: 8,
    justifyContent: "center",
    borderLeftWidth: StyleSheet.hairlineWidth,
  },
  quickChip: {
    minHeight: 44,
    borderRadius: RADIUS.control,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  quickChipText: {
    flex: 1,
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    includeFontPadding: false,
  },
  countBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: RADIUS.full,
    paddingHorizontal: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  countBadgeText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11,
    includeFontPadding: false,
  },
  filterChip: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  filterChipText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    includeFontPadding: false,
  },
  gridRows: { gap: 11 },
  gridRow: { flexDirection: "row", gap: 11 },
  gridCol: { flex: 1, minWidth: 0 },
  svcList: { gap: 10 },
  svcCard: {
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    overflow: "hidden",
  },
  svcTop: {
    flexDirection: "row",
    gap: 12,
    padding: 12,
  },
  svcThumb: {
    width: 60,
    height: 60,
    borderRadius: RADIUS.card,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  svcInfo: { flex: 1, minWidth: 0, gap: 3 },
  svcStore: { fontFamily: FONTS.body, fontSize: 12 },
  svcTitle: { fontFamily: FONTS.bodySemi, fontSize: 14.5, lineHeight: 19 },
  svcMeta: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 1 },
  svcMetaText: { fontFamily: FONTS.bodyMedium, fontSize: 12 },
  svcBottom: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  svcFrom: { fontFamily: FONTS.body, fontSize: 11.5 },
  svcPrice: { fontFamily: FONTS.bodyBold, fontSize: 16 },
  svcOrderBtn: {
    minHeight: 44,
    minWidth: 88,
    paddingHorizontal: 18,
    borderRadius: RADIUS.control,
    alignItems: "center",
    justifyContent: "center",
  },
  svcOrderText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
    includeFontPadding: false,
  },
  threadList: { gap: 10 },
  threadListWide: { flexDirection: "row" },
  threadCell: { flex: 1, minWidth: 0 },
  threadCard: {
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  threadHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  threadAvatar: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  threadAvatarInit: { fontFamily: FONTS.displayBold, fontSize: 15 },
  threadHeadText: { flex: 1, minWidth: 0 },
  threadAuthor: { fontFamily: FONTS.bodySemi, fontSize: 14 },
  threadHandle: { fontFamily: FONTS.body, fontSize: 12 },
  threadBody: { fontFamily: FONTS.body, fontSize: 14, lineHeight: 20 },
  threadStats: { flexDirection: "row", alignItems: "center", gap: 18 },
  threadStat: { flexDirection: "row", alignItems: "center", gap: 5 },
  threadStatText: { fontFamily: FONTS.bodyMedium, fontSize: 12 },
  fillImg: { width: "100%", height: "100%" },
  storeCard: {
    width: 232,
    minHeight: 64,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    padding: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  storeAvatar: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  storeInit: { fontFamily: FONTS.displayBold, fontSize: 18 },
  storeName: { fontFamily: FONTS.bodySemi, fontSize: 14 },
  storeMeta: { fontFamily: FONTS.body, fontSize: 12, marginTop: 1 },
  statusCard: {
    minHeight: 72,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  statusIcon: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.control,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  statusTitle: { fontFamily: FONTS.bodyBold, fontSize: 14.5 },
  statusSub: { fontFamily: FONTS.body, fontSize: 12.5, lineHeight: 17 },
  ppobStrip: {
    borderRadius: RADIUS.panel,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 10,
  },
  ppobStripHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  ppobStripTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 15,
    letterSpacing: -0.2,
  },
  ppobStripSub: {
    fontFamily: FONTS.body,
    fontSize: 12,
    marginTop: 1,
  },
  ppobAllLink: {
    minHeight: 36,
    paddingLeft: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    flexShrink: 0,
  },
  ppobGrid: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 6,
  },
  ppobTile: {
    flex: 1,
    minHeight: 62,
    alignItems: "center",
    gap: 6,
  },
  ppobIconBox: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.card,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  ppobTileLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
    textAlign: "center",
  },
});
