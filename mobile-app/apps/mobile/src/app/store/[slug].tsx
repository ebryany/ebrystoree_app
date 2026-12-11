import React, { useMemo, useState } from "react";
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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import {
  ArrowLeft,
  Calendar,
  Check,
  ChevronDown,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  ShoppingBag,
  Star,
  X,
} from "lucide-react-native";
import {
  priceDetails,
  toSafeUiErrorMessage,
  type ProductCardDTO,
  type ServiceCardDTO,
} from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { PublicBottomNav } from "../../components/PublicBottomNav";
import { ProductCard } from "../../components/ProductCard";
import { ServiceCard } from "../../components/ServiceCard";
import { EmptyState, ErrorState, StoreDetailSkeleton } from "../../components/States";
import {
  appAlert,
  completeActionPill,
  failActionPill,
  startActionPill,
} from "../../components/FeedbackHost";

type StoreTab = "home" | "produk" | "jasa";
type SortKey = "newest" | "popular" | "price_asc" | "price_desc";

const SORT_OPTIONS: Array<{ key: SortKey; label: string }> = [
  { key: "newest", label: "Terbaru" },
  { key: "popular", label: "Terlaris" },
  { key: "price_asc", label: "Harga terendah" },
  { key: "price_desc", label: "Harga tertinggi" },
];

interface StoreProfileResponse {
  store: {
    id: string;
    ownerId?: string | null;
    name: string;
    slug: string;
    description: string;
    logoUrl: string | null;
    bannerUrl?: string | null;
    createdAt?: string | null;
    rating: {
      average_rating?: number;
      avg_rating?: number;
      average?: number;
      review_count?: number;
      total_reviews?: number;
      total?: number;
    } | null;
    soldCount?: number;
    followersCount?: number;
    followedByMe?: boolean;
    isOwner?: boolean;
  };
  products: ProductCardDTO[];
  services: ServiceCardDTO[];
}

function formatJoinedLabel(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  try {
    return new Intl.DateTimeFormat("id-ID", {
      month: "long",
      year: "numeric",
    }).format(d);
  } catch {
    return iso.slice(0, 7);
  }
}

/**
 * Porting 1:1 Halaman Etalase Toko Publik (`src/routes/toko.$slug.tsx`, Screenshot 5, 6, 7):
 * - `SiteHeader` + Banner melengkung + Avatar lingkaran 80px overlap (`-mt-10`)
 * - Nama toko + `Toko ini bergabung <Bulan Tahun>`
 * - 2 Tombol Lebar Penuh (`+ Ikuti` primary solid | `Chat` outline card)
 * - Deskripsi toko + Grid metrik hairline 2x2 (`★ Rating / ulasan`, `Terjual`, `Produk & jasa`, `Pengikut`)
 * - 3 Tab garis bawah (`Beranda` | `Produk N` | `Jasa N`) + pencarian kapsul `Cari di toko ini` + pil urutan (`Terbaru`, `Terlaris`, `Harga terendah`, `Harga tertinggi`)
 * - Seksi `Jasa dari toko ini` (`ServiceCard`) + garis pemisah + `Produk terbaru` (`ProductCard` `hideSeller`)
 * - `SiteFooter` + `PublicBottomNav` di bawah.
 */
export default function StoreProfileScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const userId = useSessionStore((s) => s.userId);

  const [tab, setTab] = useState<StoreTab>("home");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("newest");
  const [descOpen, setDescOpen] = useState(false);

  const storeQ = useQuery({
    queryKey: ["store-profile", slug, userId],
    queryFn: async () =>
      (
        await apiRequest<StoreProfileResponse>(
          `/v1/catalog/stores/${encodeURIComponent(slug ?? "")}`,
        )
      ).data,
    enabled: Boolean(slug),
  });

  const followMut = useMutation({
    mutationFn: async () => {
      if (!userId) {
        router.push("/(auth)/login");
        return null;
      }
      const st = storeQ.data?.store;
      if (!st) return null;
      const pillId = startActionPill("Memperbarui ikuti toko...");
      try {
        const res = await apiRequest<{ following: boolean; followers: number }>(
          `/v1/catalog/stores/${st.id}/follow`,
          { method: "POST" },
        );
        return { ...res.data, storeName: st.name, pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res) => {
      if (!res) return;
      completeActionPill(
        res.pillId,
        res.following ? `Mengikuti ${res.storeName}` : `Berhenti mengikuti ${res.storeName}`,
      );
      void queryClient.invalidateQueries({ queryKey: ["store-profile", slug] });
    },
  });

  const chatMut = useMutation({
    mutationFn: async () => {
      if (!userId) {
        router.push("/(auth)/login");
        return null;
      }
      const st = storeQ.data?.store;
      if (!st) throw new Error("Toko tidak ditemukan.");
      return (
        await apiRequest<{ inquiryId: string }>("/v1/chats/start", {
          method: "POST",
          body: {
            storeId: st.id,
            subject: `Tanya toko ${st.name}`.slice(0, 150),
            initialMessage: `Halo ${st.name}, saya melihat etalase toko Anda di Ebrystore.`,
          },
        })
      ).data;
    },
    onSuccess: (res) => {
      if (res?.inquiryId) router.push(`/chat/${res.inquiryId}?mode=customer`);
    },
    onError: (err) => appAlert("Gagal membuka chat", toSafeUiErrorMessage(err)),
  });

  const store = storeQ.data?.store ?? null;
  const products = storeQ.data?.products ?? [];
  const services = storeQ.data?.services ?? [];
  const term = query.trim().toLowerCase();

  const visibleProducts = useMemo(() => {
    const filtered = term
      ? products.filter((p) => p.name.toLowerCase().includes(term))
      : products;
    const sorted = [...filtered];
    if (sort === "price_asc") {
      sorted.sort(
        (a, b) =>
          priceDetails(a.price, a.discountPrice).effectivePrice -
          priceDetails(b.price, b.discountPrice).effectivePrice,
      );
    } else if (sort === "price_desc") {
      sorted.sort(
        (a, b) =>
          priceDetails(b.price, b.discountPrice).effectivePrice -
          priceDetails(a.price, a.discountPrice).effectivePrice,
      );
    } else if (sort === "popular") {
      sorted.sort((a, b) => b.soldCount - a.soldCount);
    }
    return tab === "home" && !term ? sorted.slice(0, 12) : sorted;
  }, [products, sort, tab, term]);

  const visibleServices = useMemo(() => {
    if (!term) return services;
    return services.filter((s) => s.name.toLowerCase().includes(term));
  }, [services, term]);

  const avgRating = Number(
    store?.rating?.average_rating ?? store?.rating?.avg_rating ?? store?.rating?.average ?? 0,
  );
  const reviewCount = Number(
    store?.rating?.review_count ?? store?.rating?.total_reviews ?? store?.rating?.total ?? 0,
  );
  const soldCount =
    store?.soldCount ?? products.reduce((sum, p) => sum + Number(p.soldCount ?? 0), 0);
  const followersCount = store?.followersCount ?? 0;
  const joined = formatJoinedLabel(store?.createdAt);
  const description = (store?.description ?? "").trim();
  const isLongDesc = description.length > 140 || description.split("\n").length > 2;

  const tabs: Array<{ key: StoreTab; label: string; count?: number }> = [
    { key: "home", label: "Beranda" },
    { key: "produk", label: "Produk", count: products.length },
    ...(services.length > 0 ? [{ key: "jasa" as const, label: "Jasa", count: services.length }] : []),
  ];

  const showServices = tab !== "produk";
  const showProducts = tab !== "jasa";

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <View
        style={{
          height: 52,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 10,
          backgroundColor: colors.terasCanvas,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: colors.border,
        }}
      >
        <Pressable
          accessibilityLabel="Kembali"
          onPress={() => router.back()}
          style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}
        >
          <ArrowLeft size={21} color={colors.foreground} />
        </Pressable>
        <Text
          style={{
            flex: 1,
            textAlign: "center",
            fontFamily: FONTS.bodyBold,
            fontSize: 15.5,
            color: colors.foreground,
          }}
          numberOfLines={1}
        >
          {store ? `@${store.slug}` : "Etalase Toko"}
        </Text>
        <Pressable
          accessibilityLabel="Keranjang"
          onPress={() => router.push("/cart")}
          style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}
        >
          <ShoppingBag size={20} color={colors.foreground} strokeWidth={1.9} />
        </Pressable>
      </View>

      <ScrollView
        style={{ flex: 1, backgroundColor: colors.terasCanvas }}
        contentContainerStyle={{ paddingBottom: 108 }}
        refreshControl={
          <RefreshControl
            refreshing={storeQ.isRefetching}
            onRefresh={() => void storeQ.refetch()}
            tintColor={colors.foreground}
          />
        }
      >
        {storeQ.isPending ? (
          <StoreDetailSkeleton />
        ) : storeQ.isError || !store ? (
          <View style={{ padding: SPACING.block }}>
            <ErrorState title="Toko tidak ditemukan" onRetry={() => void storeQ.refetch()} />
          </View>
        ) : (
          <>
            <View style={styles.container}>
              {/* Banner + Avatar Overlap */}
              <View
                style={[
                  styles.bannerBox,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                {store.bannerUrl ? (
                  <Image
                    source={{ uri: store.bannerUrl }}
                    style={{ width: "100%", height: "100%" }}
                    contentFit="cover"
                  />
                ) : null}
              </View>

              <View style={styles.identitySection}>
                <View
                  style={[
                    styles.avatarOuter,
                    {
                      backgroundColor: colors.surfaceSelected,
                      borderColor: colors.background,
                    },
                  ]}
                >
                  {store.logoUrl ? (
                    <Image
                      source={{ uri: store.logoUrl }}
                      style={{ width: "100%", height: "100%" }}
                      contentFit="cover"
                    />
                  ) : (
                    <Text style={[styles.avatarInit, { color: colors.primary }]}>
                      {(store.name[0] ?? "T").toUpperCase()}
                    </Text>
                  )}
                </View>

                <Text style={[styles.storeName, { color: colors.foreground }]}>{store.name}</Text>

                {joined ? (
                  <View style={styles.joinedRow}>
                    <Calendar size={13.5} color={colors.mutedForeground} />
                    <Text style={[styles.joinedText, { color: colors.mutedForeground }]}>
                      Toko ini bergabung {joined}
                    </Text>
                  </View>
                ) : null}

                {/* 2 Tombol Lebar Penuh (`+ Ikuti` | `Chat`) */}
                <View style={styles.actionButtonsRow}>
                  {store.isOwner ? (
                    <>
                      <Pressable
                        onPress={() => router.push("/modals/seller-store-form")}
                        style={[
                          styles.followBtn,
                          { backgroundColor: colors.primary },
                        ]}
                      >
                        <Pencil size={15} color={colors.primaryForeground} />
                        <Text
                          style={{
                            fontFamily: FONTS.bodySemi,
                            fontSize: 13.5,
                            color: colors.primaryForeground,
                          }}
                        >
                          Edit profil toko
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => router.push("/(seller)")}
                        style={[
                          styles.chatBtn,
                          { flex: 1, backgroundColor: colors.card, borderColor: colors.border },
                        ]}
                      >
                        <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 13.5, color: colors.foreground }}>
                          Dashboard Seller
                        </Text>
                      </Pressable>
                    </>
                  ) : (
                    <>
                      <Pressable
                        disabled={followMut.isPending}
                        onPress={() => followMut.mutate()}
                        style={[
                          styles.followBtn,
                          store.followedByMe
                            ? {
                                backgroundColor: colors.card,
                                borderWidth: 1,
                                borderColor: colors.border,
                              }
                            : { backgroundColor: colors.primary },
                        ]}
                      >
                        {store.followedByMe ? (
                          <Check size={15} color={colors.foreground} />
                        ) : (
                          <Plus size={15} color={colors.primaryForeground} strokeWidth={2.3} />
                        )}
                        <Text
                          style={{
                            fontFamily: FONTS.bodySemi,
                            fontSize: 13.5,
                            color: store.followedByMe
                              ? colors.foreground
                              : colors.primaryForeground,
                          }}
                        >
                          {store.followedByMe ? "Mengikuti" : "Ikuti"}
                        </Text>
                      </Pressable>

                      <Pressable
                        disabled={chatMut.isPending}
                        onPress={() => chatMut.mutate()}
                        style={[
                          styles.chatBtn,
                          { backgroundColor: colors.card, borderColor: colors.border },
                        ]}
                      >
                        <MessageCircle size={15} color={colors.foreground} />
                        <Text
                          style={{
                            fontFamily: FONTS.bodySemi,
                            fontSize: 13.5,
                            color: colors.foreground,
                          }}
                        >
                          Chat
                        </Text>
                      </Pressable>
                    </>
                  )}
                </View>

                {description ? (
                  <View style={{ marginTop: 4 }}>
                    <Text
                      style={[styles.descText, { color: colors.mutedForeground }]}
                      numberOfLines={isLongDesc && !descOpen ? 2 : undefined}
                    >
                      {description}
                    </Text>
                    {isLongDesc ? (
                      <Pressable
                        onPress={() => setDescOpen((v) => !v)}
                        style={styles.readMoreBtn}
                      >
                        <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12, color: colors.primary }}>
                          {descOpen ? "Ringkas" : "Selengkapnya"}
                        </Text>
                        <ChevronDown size={13} color={colors.primary} />
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}

                {/* Strip Statistik Hairline 2x2 */}
                <View
                  style={[
                    styles.statsGrid,
                    { borderTopColor: colors.border, borderBottomColor: colors.border },
                  ]}
                >
                  <View style={[styles.statCell, { borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth }]}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                      <Star size={15} color={colors.warning} fill={colors.warning} />
                      <Text style={[styles.statValue, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                        {reviewCount > 0 ? avgRating.toFixed(1) : "-"}
                      </Text>
                    </View>
                    <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
                      {reviewCount > 0 ? `${reviewCount} ulasan` : "Belum ada ulasan"}
                    </Text>
                  </View>

                  <View style={[styles.statCell, { borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth }]}>
                    <Text style={[styles.statValue, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                      {soldCount}
                    </Text>
                    <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
                      Terjual
                    </Text>
                  </View>

                  <View style={styles.statCell}>
                    <Text style={[styles.statValue, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                      {products.length + services.length}
                    </Text>
                    <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
                      {services.length > 0 ? "Produk & jasa" : "Produk"}
                    </Text>
                  </View>

                  <View style={styles.statCell}>
                    <Text style={[styles.statValue, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                      {followersCount}
                    </Text>
                    <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
                      Pengikut
                    </Text>
                  </View>
                </View>
              </View>

              {/* 3 Tab Toko (`Beranda` | `Produk N` | `Jasa N`) */}
              <View style={[styles.tabsRow, { borderBottomColor: colors.border }]}>
                {tabs.map((t) => {
                  const active = tab === t.key;
                  return (
                    <Pressable
                      key={t.key}
                      onPress={() => setTab(t.key)}
                      style={[
                        styles.tabItem,
                        { borderBottomColor: active ? colors.primary : "transparent" },
                      ]}
                    >
                      <Text
                        style={{
                          fontFamily: active ? FONTS.bodySemi : FONTS.bodyMedium,
                          fontSize: 13.5,
                          color: active ? colors.foreground : colors.mutedForeground,
                        }}
                      >
                        {t.label}
                        {t.count != null ? (
                          <Text style={[TYPOGRAPHY.tabular, { color: colors.mutedForeground }]}>
                            {"  "}
                            {t.count}
                          </Text>
                        ) : null}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Pencarian Kapsul `Cari di toko ini` + Pil Urutan */}
              <View style={styles.controlsBlock}>
                <View
                  style={[
                    styles.searchPill,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <Search size={16} color={colors.mutedForeground} />
                  <TextInput
                    value={query}
                    onChangeText={setQuery}
                    placeholder="Cari di toko ini"
                    placeholderTextColor={colors.mutedForeground}
                    style={[styles.searchInput, { color: colors.foreground }]}
                  />
                  {query ? (
                    <Pressable onPress={() => setQuery("")} style={{ padding: 4 }}>
                      <X size={15} color={colors.mutedForeground} />
                    </Pressable>
                  ) : null}
                </View>

                {tab !== "jasa" ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.sortRow}
                  >
                    {SORT_OPTIONS.map((opt) => {
                      const active = sort === opt.key;
                      return (
                        <Pressable
                          key={opt.key}
                          onPress={() => setSort(opt.key)}
                          style={[
                            styles.sortChip,
                            {
                              backgroundColor: active ? colors.primary : colors.card,
                              borderColor: active ? colors.primary : colors.border,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              fontFamily: active ? FONTS.bodySemi : FONTS.bodyMedium,
                              fontSize: 12.5,
                              color: active ? colors.primaryForeground : colors.foreground,
                            }}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                ) : null}
              </View>

              {/* Seksi Jasa dari Toko Ini */}
              {showServices && visibleServices.length > 0 ? (
                <View style={styles.listingSection}>
                  <View style={styles.sectionHeadRow}>
                    <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                      Jasa dari toko ini
                    </Text>
                    <Pressable onPress={() => router.push("/catalog?tab=services" as never)}>
                      <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12, color: colors.primary }}>
                        Katalog jasa
                      </Text>
                    </Pressable>
                  </View>

                  <View style={styles.gridRows}>
                    {Array.from({ length: Math.ceil(visibleServices.length / 2) }).map((_, rIdx) => {
                      const left = visibleServices[rIdx * 2]!;
                      const right = visibleServices[rIdx * 2 + 1] ?? null;
                      return (
                        <View key={left.id} style={styles.gridPair}>
                          <View style={styles.gridColFlex}>
                            <ServiceCard
                              item={left}
                              onPress={() => router.push(`/service/${left.id}`)}
                            />
                          </View>
                          <View style={styles.gridColFlex}>
                            {right ? (
                              <ServiceCard
                                item={right}
                                onPress={() => router.push(`/service/${right.id}`)}
                              />
                            ) : null}
                          </View>
                        </View>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              {showServices &&
              visibleServices.length > 0 &&
              showProducts &&
              visibleProducts.length > 0 ? (
                <View style={[styles.sectionDivider, { backgroundColor: colors.border }]} />
              ) : null}

              {/* Seksi Produk Terbaru / Produk Digital */}
              {showProducts ? (
                <View style={styles.listingSection}>
                  <View style={styles.sectionHeadRow}>
                    <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                      {tab === "home" ? "Produk terbaru" : "Produk digital"}
                    </Text>
                  </View>

                  {visibleProducts.length === 0 ? (
                    <EmptyState
                      title={
                        term
                          ? "Tidak ada produk yang cocok"
                          : "Toko ini belum mempublikasikan produk digital"
                      }
                      description={
                        term ? "Coba kata kunci lain di pencarian toko ini." : undefined
                      }
                    />
                  ) : (
                    <View style={styles.gridRows}>
                      {Array.from({ length: Math.ceil(visibleProducts.length / 2) }).map((_, rIdx) => {
                        const left = visibleProducts[rIdx * 2]!;
                        const right = visibleProducts[rIdx * 2 + 1] ?? null;
                        return (
                          <View key={left.id} style={styles.gridPair}>
                            <View style={styles.gridColFlex}>
                              <ProductCard
                                item={left}
                                hideSeller
                                onPress={() => router.push(`/product/${left.slug}`)}
                              />
                            </View>
                            <View style={styles.gridColFlex}>
                              {right ? (
                                <ProductCard
                                  item={right}
                                  hideSeller
                                  onPress={() => router.push(`/product/${right.slug}`)}
                                />
                              ) : null}
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  )}
                </View>
              ) : null}

              {tab === "jasa" && visibleServices.length === 0 ? (
                <View style={styles.listingSection}>
                  <EmptyState title="Tidak ada jasa yang cocok" />
                </View>
              ) : null}
            </View>
          </>
        )}
      </ScrollView>

      <PublicBottomNav active="none" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: {
    paddingHorizontal: SPACING.block,
    paddingTop: 14,
    paddingBottom: 24,
  },
  bannerBox: {
    height: 108,
    borderRadius: RADIUS.modal,
    borderWidth: 1,
    overflow: "hidden",
  },
  identitySection: {
    paddingHorizontal: 2,
    gap: 8,
  },
  avatarOuter: {
    width: 78,
    height: 78,
    borderRadius: RADIUS.full,
    borderWidth: 4,
    marginTop: -38,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInit: {
    fontFamily: FONTS.displayBold,
    fontSize: 28,
  },
  storeName: {
    fontFamily: FONTS.displayBold,
    fontSize: 24,
    letterSpacing: -0.6,
  },
  joinedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  joinedText: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
  },
  actionButtonsRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 4,
  },
  followBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: RADIUS.panel,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  chatBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  descText: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 20,
  },
  readMoreBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 6,
  },
  statsGrid: {
    marginTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    flexWrap: "wrap",
  },
  statCell: {
    width: "50%",
    paddingVertical: 12,
    paddingHorizontal: 8,
    gap: 3,
  },
  statValue: {
    fontFamily: FONTS.displayBold,
    fontSize: 18,
  },
  statLabel: {
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  tabsRow: {
    marginTop: 14,
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabItem: {
    flex: 1,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: 2,
  },
  controlsBlock: {
    paddingVertical: 14,
    gap: 10,
  },
  searchPill: {
    height: 42,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13.5,
  },
  sortRow: {
    gap: 8,
  },
  sortChip: {
    minHeight: 34,
    paddingHorizontal: 14,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  listingSection: {
    paddingTop: 10,
    gap: 12,
  },
  sectionHeadRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 18,
    letterSpacing: -0.3,
  },
  sectionDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 20,
  },
  gridRows: {
    gap: 11,
  },
  gridPair: {
    flexDirection: "row",
    gap: 11,
  },
  gridColFlex: {
    flex: 1,
  },
});
