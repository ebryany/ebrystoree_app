import React, { useCallback, useEffect, useMemo, useState } from "react";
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
import { router } from "expo-router";
import { FlashList } from "@shopify/flash-list";
import { Image } from "expo-image";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Search, Store, X, Zap } from "lucide-react-native";
import {
  formatIDR,
  toSafeUiErrorMessage,
  type ProductCardDTO,
  type ServiceCardDTO,
  type SuggestedCreatorDTO,
  type TerasPostDTO,
} from "@ebrystore/shared";

import { apiRequest } from "../../services/api";
import { hapticTick } from "../../services/haptics";
import { useSessionStore } from "../../store/sessionStore";
import { useTheme } from "../../theme/ThemeProvider";
import { FONTS, RADIUS, TYPOGRAPHY } from "../../theme/tokens";
import { TerasPostCard } from "../../components/TerasPostCard";
import { ProductCard } from "../../components/ProductCard";
import { ServiceCard } from "../../components/ServiceCard";
import { EmptyState, ThreadFeedSkeleton } from "../../components/States";
import { showToast } from "../../components/FeedbackHost";

type ExploreFilter = "all" | "creators" | "photos" | "products" | "services";

const FILTER_PILLS: Array<{ id: ExploreFilter; label: string }> = [
  { id: "all", label: "Semua" },
  { id: "creators", label: "Kreator" },
  { id: "photos", label: "Foto" },
  { id: "products", label: "Produk" },
  { id: "services", label: "Jasa" },
];

/**
 * Layar Jelajah & Pencarian Populer (`/(buyer)/explore`, persis referensi Row 2 Screen 4):
 * - Bilah pencarian pil bulat di puncak
 * - Filter pil horizontal (`Semua` hitam aktif, `Kreator`, `Foto`, `Produk`, `Jasa`)
 * - Feed kiriman populer, kreator unggulan, serta katalog produk/jasa tervirtualisasi via `FlashList`.
 */
export default function ExploreScreen() {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);

  const [filter, setFilter] = useState<ExploreFilter>("all");
  const [queryText, setQueryText] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(queryText.trim()), 260);
    return () => clearTimeout(t);
  }, [queryText]);

  const feedQ = useQuery({
    queryKey: ["explore-feed", debouncedQ, userId],
    queryFn: async () => {
      const qs = debouncedQ ? `?tab=for_you&q=${encodeURIComponent(debouncedQ)}` : "?tab=for_you";
      return (await apiRequest<TerasPostDTO[]>(`/v1/teras/feed${qs}`, { auth: Boolean(userId) })).data;
    },
    staleTime: 25_000,
  });

  const creatorsQ = useQuery({
    queryKey: ["explore-creators", userId],
    queryFn: async () =>
      (await apiRequest<SuggestedCreatorDTO[]>("/v1/teras/creators", { auth: Boolean(userId) })).data,
    staleTime: 60_000,
  });

  const productsQ = useQuery({
    queryKey: ["explore-products", debouncedQ],
    queryFn: async () => {
      const qs = debouncedQ ? `?q=${encodeURIComponent(debouncedQ)}&limit=20` : "?limit=20";
      return (await apiRequest<ProductCardDTO[]>(`/v1/catalog/products${qs}`, { auth: false })).data;
    },
    enabled: filter === "products",
    staleTime: 30_000,
  });

  const servicesQ = useQuery({
    queryKey: ["explore-services", debouncedQ],
    queryFn: async () => {
      const qs = debouncedQ ? `?q=${encodeURIComponent(debouncedQ)}` : "";
      return (await apiRequest<ServiceCardDTO[]>(`/v1/catalog/services${qs}`, { auth: false })).data;
    },
    enabled: filter === "services",
    staleTime: 30_000,
  });

  const engageMut = useMutation({
    mutationFn: ({ postId, action }: { postId: string; action: "like" | "bookmark" | "repost" }) =>
      apiRequest<{ active: boolean }>(`/v1/teras/posts/${postId}/engage`, {
        method: "POST",
        body: { action },
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["explore-feed"] }),
    onError: (err) => showToast({ title: toSafeUiErrorMessage(err), kind: "error" }),
  });

  const followMut = useMutation({
    mutationFn: (targetId: string) =>
      apiRequest<{ following: boolean }>(`/v1/teras/users/${targetId}/follow`, { method: "POST" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["explore-creators"] });
      void queryClient.invalidateQueries({ queryKey: ["teras-feed"] });
    },
    onError: (err) => showToast({ title: toSafeUiErrorMessage(err), kind: "error" }),
  });

  const handleOpenThread = useCallback((postId: string) => {
    router.push(`/thread/${postId}`);
  }, []);

  const handleEngage = useCallback(
    (postId: string, action: "like" | "bookmark" | "repost") => {
      if (!userId) {
        router.push("/(auth)/login");
        return;
      }
      engageMut.mutate({ postId, action });
    },
    [engageMut, userId],
  );

  const filteredCreators = useMemo(() => {
    const all = creatorsQ.data ?? [];
    if (!debouncedQ) return all;
    const lower = debouncedQ.toLowerCase();
    return all.filter(
      (c) =>
        c.displayName.toLowerCase().includes(lower) ||
        c.handle.toLowerCase().includes(lower) ||
        (c.storeName ?? "").toLowerCase().includes(lower),
    );
  }, [creatorsQ.data, debouncedQ]);

  const filteredPosts = useMemo(() => {
    const all = feedQ.data ?? [];
    if (filter === "photos") {
      return all.filter((p) => (p.media?.length ?? 0) > 0 || Boolean(p.videoUrl));
    }
    return all;
  }, [feedQ.data, filter]);

  const listData: any[] = useMemo(() => {
    if (filter === "creators") return filteredCreators;
    if (filter === "products") return productsQ.data ?? [];
    if (filter === "services") return servicesQ.data ?? [];
    return filteredPosts;
  }, [filter, filteredCreators, filteredPosts, productsQ.data, servicesQ.data]);

  const isLoading =
    (filter === "products" && productsQ.isPending) ||
    (filter === "services" && servicesQ.isPending) ||
    (filter === "creators" && creatorsQ.isPending) ||
    ((filter === "all" || filter === "photos") && feedQ.isPending);

  const renderItem = useCallback(
    ({ item }: { item: any }) => {
      if (filter === "creators") {
        const c = item as SuggestedCreatorDTO;
        return (
          <View style={[styles.creatorRow, { borderBottomColor: colors.border }]}>
            <Pressable
              onPress={() => router.push(`/user/${encodeURIComponent(c.handle || c.id)}` as never)}
              style={styles.creatorInfo}
            >
              <View style={[styles.creatorAvatar, { backgroundColor: colors.terasComposeBg }]}>
                {c.avatarUrl ? (
                  <Image
                    source={{ uri: c.avatarUrl }}
                    style={StyleSheet.absoluteFill}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    recyclingKey={`exp-c-${c.id}`}
                  />
                ) : (
                  <Text style={[styles.avatarInit, { color: colors.foreground }]}>
                    {(c.displayName[0] ?? "E").toUpperCase()}
                  </Text>
                )}
              </View>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <Text style={[styles.creatorName, { color: colors.foreground }]} numberOfLines={1}>
                    {c.displayName}
                  </Text>
                  {c.isVerified ? <BadgeCheck size={14} color={colors.brandInk} /> : null}
                </View>
                <Text style={[styles.creatorSub, { color: colors.mutedForeground }]} numberOfLines={1}>
                  @{c.handle}
                  {c.storeName ? ` · ${c.storeName}` : ""}
                </Text>
              </View>
            </Pressable>
            <Pressable
              onPress={() => {
                hapticTick();
                if (!userId) {
                  router.push("/(auth)/login");
                  return;
                }
                followMut.mutate(c.id);
              }}
              style={[
                styles.followBtn,
                c.followedByMe
                  ? { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderStrong }
                  : { backgroundColor: colors.primary },
              ]}
            >
              <Text
                style={{
                  fontFamily: FONTS.bodySemi,
                  fontSize: 12.5,
                  color: c.followedByMe ? colors.foreground : colors.primaryForeground,
                }}
              >
                {c.followedByMe ? "Mengikuti" : "Ikuti"}
              </Text>
            </Pressable>
          </View>
        );
      }

      if (filter === "products") {
        const prod = item as ProductCardDTO;
        return (
          <View style={styles.catalogWrap}>
            <ProductCard item={prod} onPress={() => router.push(`/product/${prod.slug}`)} />
          </View>
        );
      }

      if (filter === "services") {
        const svc = item as ServiceCardDTO;
        return (
          <View style={styles.catalogWrap}>
            <ServiceCard item={svc} onPress={() => router.push(`/service/${svc.id}`)} />
          </View>
        );
      }

      return (
        <TerasPostCard
          item={item as TerasPostDTO}
          currentUserId={userId}
          currentUserName={bootstrap?.user.fullName}
          currentUserAvatarUrl={bootstrap?.user.avatarUrl}
          onOpenThread={handleOpenThread}
          onEngage={handleEngage}
        />
      );
    },
    [
      bootstrap?.user.avatarUrl,
      bootstrap?.user.fullName,
      colors,
      filter,
      followMut,
      handleEngage,
      handleOpenThread,
      userId,
    ],
  );

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colors.terasCanvas }}>
      {/* Search Pill + Popular Filter Row (Referensi Row 2 Screen 4) */}
      <View style={[styles.topWrap, { borderBottomColor: colors.border }]}>
        <View
          style={[
            styles.searchPill,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Search size={17} color={colors.mutedForeground} />
          <TextInput
            value={queryText}
            onChangeText={setQueryText}
            placeholder="Cari kreator, produk, jasa, atau utas..."
            placeholderTextColor={colors.mutedForeground}
            returnKeyType="search"
            style={[styles.searchInput, { color: colors.foreground }]}
          />
          {queryText.length > 0 ? (
            <Pressable hitSlop={8} onPress={() => setQueryText("")}>
              <X size={16} color={colors.mutedForeground} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.sectionHeaderRow}>
          <Text style={[styles.popularTitle, { color: colors.foreground }]}>
            {debouncedQ ? `Hasil "${debouncedQ}"` : "Populer"}
          </Text>
          <Pressable
            onPress={() => router.push("/catalog" as never)}
            style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
          >
            <Store size={13} color={colors.brandInk} />
            <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.brandInk }}>
              Katalog Lengkap
            </Text>
          </Pressable>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {FILTER_PILLS.map((p) => {
            const active = filter === p.id;
            return (
              <Pressable
                key={p.id}
                onPress={() => {
                  hapticTick();
                  setFilter(p.id);
                }}
                style={[
                  styles.filterPill,
                  active
                    ? { backgroundColor: colors.primary }
                    : {
                        backgroundColor: colors.surface,
                        borderWidth: 1,
                        borderColor: colors.border,
                      },
                ]}
              >
                <Text
                  style={[
                    styles.filterLabel,
                    { color: active ? colors.primaryForeground : colors.mutedForeground },
                  ]}
                >
                  {p.label}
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
            style={[
              styles.filterPill,
              {
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                backgroundColor: colors.brandInkSoft,
                borderWidth: 1,
                borderColor: colors.brandInkBorder,
              },
            ]}
          >
            <Zap size={12.5} color={colors.brandInk} strokeWidth={2.2} />
            <Text style={[styles.filterLabel, { color: colors.brandInk }]}>TerasPPOB</Text>
          </Pressable>
        </ScrollView>
      </View>

      {isLoading ? (
        <ThreadFeedSkeleton />
      ) : (
        <FlashList
          data={listData}
          estimatedItemSize={filter === "creators" ? 72 : 220}
          keyExtractor={(it: any) => String(it.id)}
          renderItem={renderItem}
          contentContainerStyle={{ paddingBottom: 28 }}
          refreshControl={
            <RefreshControl
              refreshing={feedQ.isRefetching || creatorsQ.isRefetching}
              onRefresh={() => {
                void feedQ.refetch();
                void creatorsQ.refetch();
                if (filter === "products") void productsQ.refetch();
                if (filter === "services") void servicesQ.refetch();
              }}
              tintColor={colors.foreground}
            />
          }
          ListEmptyComponent={
            <View style={{ padding: 24 }}>
              <EmptyState
                title="Belum ada hasil yang cocok"
                description="Coba kata kunci lain atau pilih kategori berbeda di atas."
              />
            </View>
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  topWrap: {
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  searchPill: {
    marginHorizontal: 16,
    height: 44,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 14,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
  },
  popularTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 17,
    letterSpacing: -0.3,
  },
  filterRow: {
    paddingHorizontal: 16,
    gap: 8,
  },
  filterPill: {
    height: 34,
    borderRadius: RADIUS.full,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  filterLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  creatorRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  creatorInfo: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  creatorAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInit: {
    fontFamily: FONTS.displayBold,
    fontSize: 16,
  },
  creatorName: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14,
  },
  creatorSub: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
    marginTop: 1,
  },
  followBtn: {
    height: 34,
    borderRadius: RADIUS.full,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  catalogWrap: {
    paddingHorizontal: 16,
    paddingTop: 12,
  },
});
