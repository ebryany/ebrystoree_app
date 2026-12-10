import React, { useEffect, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import {
  ArrowUpRight,
  BadgeCheck,
  ReceiptText,
  Settings,
  Store,
} from "lucide-react-native";
import {
  toSafeUiErrorMessage,
  type ProductCardDTO,
  type ServiceCardDTO,
  type TerasPostDTO,
  type TerasProfileDTO,
} from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { TerasHeaderAndDrawer } from "../../components/TerasHeaderAndDrawer";
import { TerasUtilityStrip } from "../../components/TerasUtilityStrip";
import { TerasPostCard } from "../../components/TerasPostCard";
import { ProductCard } from "../../components/ProductCard";
import { ServiceCard } from "../../components/ServiceCard";
import {
  EmptyState,
  ErrorState,
  ProductGridSkeleton,
  ThreadFeedSkeleton,
} from "../../components/States";
import { AuthScreenContent } from "../(auth)/login";
import { appAlert } from "../../components/FeedbackHost";

type ProfileTabKey = "threads" | "replies" | "reels" | "etalase" | "bookmarks";

const PROFILE_TABS: Array<{ id: ProfileTabKey; label: string }> = [
  { id: "threads", label: "Utas" },
  { id: "replies", label: "Balasan" },
  { id: "reels", label: "Reels" },
  { id: "etalase", label: "Etalase" },
  { id: "bookmarks", label: "Tersimpan" },
];

/**
 * Porting 1:1 dari `ThreadsProfileView` (`src/components/threads/threads-profile-view.tsx`):
 * - Header sosial 3 kolom (`TerasHeaderAndDrawer`)
 * - Nama besar di kiri + Avatar 72px di kanan + `@handle` + Bio + `X pengikut · Y mengikuti`
 * - Baris 2 tombol: `Edit profil` & `Bagikan profil`
 * - `TerasUtilityStrip` + pintasan Pesanan & Dashboard Toko
 * - 5 Tab Profil: `Utas`, `Balasan`, `Reels`, `Etalase`, `Tersimpan`.
 */
export default function ThreadsProfileScreen() {
  const { colors, isDark } = useTheme();
  const params = useLocalSearchParams<{ tab?: string }>();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<ProfileTabKey>(
    params.tab === "bookmarks" ? "bookmarks" : "threads",
  );

  useEffect(() => {
    if (params.tab === "bookmarks") setTab("bookmarks");
  }, [params.tab]);

  const profileQ = useQuery({
    queryKey: ["teras-profile", userId],
    queryFn: async () => (await apiRequest<TerasProfileDTO>("/v1/teras/profile")).data,
    enabled: Boolean(userId),
  });

  const engageMut = useMutation({
    mutationFn: ({
      postId,
      action,
    }: {
      postId: string;
      action: "like" | "bookmark" | "repost";
    }) =>
      apiRequest<{ active: boolean }>(`/v1/teras/posts/${postId}/engage`, {
        method: "POST",
        body: { action },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["teras-profile"] });
      void queryClient.invalidateQueries({ queryKey: ["teras-feed"] });
    },
    onError: (err) => appAlert("Gagal memproses", toSafeUiErrorMessage(err)),
  });

  const deletePostMut = useMutation({
    mutationFn: (postId: string) =>
      apiRequest(`/v1/teras/posts/${postId}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["teras-profile"] });
      void queryClient.invalidateQueries({ queryKey: ["teras-feed"] });
    },
    onError: (err) => appAlert("Gagal menghapus utas", toSafeUiErrorMessage(err)),
  });

  if (!userId) {
    return <AuthScreenContent initialMode="masuk" />;
  }

  const monoFg = colors.foreground;
  const monoMuted = colors.mutedForeground;
  const monoBorder = colors.border;
  const surfaceBg = colors.surface;

  const prof = profileQ.data?.profile;
  const displayName = prof?.displayName ?? bootstrap?.user.fullName ?? "Pengguna";
  const handle =
    prof?.handle ?? bootstrap?.user.handle ?? bootstrap?.user.email?.split("@")[0] ?? "pengguna";
  const avatarUrl = prof?.avatarUrl ?? bootstrap?.user.avatarUrl;
  const bio = prof?.bio ?? bootstrap?.social?.bio ?? "";
  const followersCount = prof?.followersCount ?? bootstrap?.social?.followersCount ?? 0;
  const followingCount = prof?.followingCount ?? bootstrap?.social?.followingCount ?? 0;
  const hasActiveStore = bootstrap?.store?.status === "active";
  const storeStatus = bootstrap?.store?.status ?? null;
  const storeLinkLabel = hasActiveStore
    ? `Dashboard ${bootstrap?.store?.name ?? "Toko"}`
    : storeStatus === "pending"
      ? "Toko: Menunggu verifikasi"
      : storeStatus === "rejected"
        ? "Perbaiki pengajuan toko"
        : storeStatus === "suspended"
          ? "Toko ditangguhkan"
          : "Buka Toko Seller";

  const activePosts: TerasPostDTO[] =
    tab === "threads"
      ? (profileQ.data?.threads ?? [])
      : tab === "replies"
        ? (profileQ.data?.replies ?? [])
        : tab === "reels"
          ? (profileQ.data?.reels ?? [])
          : tab === "bookmarks"
            ? (profileQ.data?.bookmarks ?? [])
            : [];

  const etalaseProducts: ProductCardDTO[] = profileQ.data?.products ?? [];
  const etalaseServices: ServiceCardDTO[] = profileQ.data?.services ?? [];

  async function handleShareProfile() {
    const url = prof?.storeSlug
      ? `https://app.ebrystore.my.id/toko/${prof.storeSlug}`
      : `https://app.ebrystore.my.id/dashboard/profil`;
    await Clipboard.setStringAsync(url);
    appAlert("Tautan disalin", `Link profil (${url}) berhasil disalin ke clipboard.`);
  }

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <TerasHeaderAndDrawer />

      <ScrollView
        refreshControl={
          <RefreshControl
            refreshing={profileQ.isRefetching}
            onRefresh={() => void profileQ.refetch()}
            tintColor={monoFg}
          />
        }
        contentContainerStyle={{ paddingBottom: 32 }}
      >
        {/* Header Identitas Profil gaya Meta Threads */}
        <View style={styles.profileHeader}>
          <View style={styles.identityTop}>
            <View style={{ flex: 1, gap: 4 }}>
              <View style={styles.nameRow}>
                <Text style={[styles.displayName, { color: monoFg }]} numberOfLines={2}>
                  {displayName}
                </Text>
                {prof?.isVerified || hasActiveStore ? (
                  <BadgeCheck size={17} color={colors.info} />
                ) : null}
              </View>

              <View style={styles.handleRow}>
                <Text style={[styles.handleText, { color: monoFg }]}>@{handle}</Text>
                {prof?.storeSlug ? (
                  <Pressable
                    onPress={() => router.push(`/store/${prof.storeSlug}`)}
                    style={[styles.storeChip, { backgroundColor: surfaceBg, borderColor: monoBorder }]}
                  >
                    <Store size={11} color={colors.primary} />
                    <Text style={{ fontFamily: FONTS.bodyMedium, fontSize: 11, color: monoMuted }}>
                      {prof.storeName ?? "Toko aktif"}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </View>

            <View style={styles.avatarCol}>
              <View style={[styles.avatar, { backgroundColor: surfaceBg, borderColor: monoBorder }]}>
                {avatarUrl ? (
                  <Image
                    source={{ uri: avatarUrl }}
                    style={{ width: "100%", height: "100%" }}
                    contentFit="cover"
                  />
                ) : (
                  <Text style={[styles.avatarInit, { color: monoFg }]}>
                    {(displayName[0] ?? "T").toUpperCase()}
                  </Text>
                )}
              </View>
            </View>
          </View>

          {bio ? (
            <Text style={[styles.bioText, { color: monoFg }]}>{bio}</Text>
          ) : (
            <Text style={[styles.bioPlaceholder, { color: monoMuted }]}>
              Belum ada bio. Tambahkan deskripsi singkat profil Anda.
            </Text>
          )}

          <View style={styles.metaBar}>
            <View style={styles.followRow}>
              <Text style={[styles.followText, TYPOGRAPHY.tabular, { color: monoMuted }]}>
                <Text style={{ fontFamily: FONTS.bodySemi, color: monoFg }}>{followersCount}</Text>{" "}
                pengikut
              </Text>
              <Text style={{ color: monoMuted }}>·</Text>
              <Text style={[styles.followText, TYPOGRAPHY.tabular, { color: monoMuted }]}>
                <Text style={{ fontFamily: FONTS.bodySemi, color: monoFg }}>{followingCount}</Text>{" "}
                mengikuti
              </Text>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Pengaturan akun"
              onPress={() => router.push("/settings" as never)}
              style={[styles.gearBtn, { backgroundColor: surfaceBg, borderColor: monoBorder }]}
            >
              <Settings size={15} color={monoFg} />
            </Pressable>
          </View>

          {/* Baris 2 Tombol: Edit profil & Bagikan profil */}
          <View style={styles.actionsGrid}>
            <Pressable
              onPress={() => router.push("/settings?edit=profil" as never)}
              style={[styles.outlineActionBtn, { borderColor: monoBorder }]}
            >
              <Text style={[styles.outlineActionText, { color: monoFg }]}>Edit profil</Text>
            </Pressable>

            <Pressable
              onPress={() => void handleShareProfile()}
              style={[styles.outlineActionBtn, { borderColor: monoBorder }]}
            >
              <Text style={[styles.outlineActionText, { color: monoFg }]}>Bagikan profil</Text>
            </Pressable>
          </View>

          {/* Baris Utilitas Commerce Ringkas (Dompet + Pesanan + Dashboard Seller) */}
          <View style={[styles.commerceBox, { backgroundColor: surfaceBg, borderColor: monoBorder }]}>
            <TerasUtilityStrip compact />
            <View style={[styles.commerceSubRow, { borderTopColor: monoBorder }]}>
              <Pressable
                onPress={() => router.push("/(buyer)/orders")}
                style={styles.commerceLink}
              >
                <ReceiptText size={14} color={monoFg} />
                <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: monoFg }}>
                  Pesanan saya
                </Text>
              </Pressable>

              <Pressable
                onPress={() =>
                  router.push(hasActiveStore ? "/(seller)" : "/onboarding-store")
                }
                style={styles.commerceLink}
              >
                <Store size={14} color={colors.primary} />
                <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 12.5, color: colors.primary }}>
                  {storeLinkLabel}
                </Text>
                <ArrowUpRight size={13} color={colors.primary} />
              </Pressable>
            </View>
          </View>
        </View>

        {/* 5 Tab Profil Teras (`Utas`, `Balasan`, `Reels`, `Etalase`, `Tersimpan`) */}
        <View style={[styles.tabsBar, { borderBottomColor: monoBorder }]}>
          {PROFILE_TABS.map((t) => {
            const active = tab === t.id;
            return (
              <Pressable
                key={t.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => setTab(t.id)}
                style={[
                  styles.tabItem,
                  { borderBottomColor: active ? monoFg : "transparent" },
                ]}
              >
                <Text
                  allowFontScaling={false}
                  numberOfLines={1}
                  style={{
                    fontFamily: active ? FONTS.bodySemi : FONTS.bodyMedium,
                    fontSize: 12.5,
                    color: active ? monoFg : monoMuted,
                    includeFontPadding: false,
                  }}
                >
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Konten Tab */}
        {profileQ.isPending ? (
          tab === "etalase" ? (
            <View style={{ padding: SPACING.block }}>
              <ProductGridSkeleton count={4} />
            </View>
          ) : (
            <ThreadFeedSkeleton count={3} />
          )
        ) : profileQ.isError ? (
          <View style={{ padding: 16 }}>
            <ErrorState
              title="Profil belum dapat dimuat"
              onRetry={() => void profileQ.refetch()}
            />
          </View>
        ) : tab === "etalase" ? (
          etalaseProducts.length === 0 && etalaseServices.length === 0 ? (
            <View style={{ padding: 20 }}>
              <EmptyState
                title={hasActiveStore ? "Etalase toko masih kosong" : "Belum membuka etalase toko"}
                description={
                  hasActiveStore
                    ? "Tambahkan produk digital atau layanan jasa agar tampil di tab Etalase profil Anda."
                    : storeStatus
                      ? "Etalase tampil di profil setelah toko Anda aktif. Cek status pengajuan toko untuk langkah berikutnya."
                      : "Buka toko gratis untuk menjual produk digital dan jasa ber-escrow langsung dari profil Teras Sosial."
                }
                actionLabel={hasActiveStore ? "Kelola Katalog Toko" : storeLinkLabel}
                onAction={() =>
                  router.push(hasActiveStore ? "/(seller)/catalog" : "/onboarding-store")
                }
              />
            </View>
          ) : (
            <View style={styles.etalaseWrap}>
              {etalaseProducts.length > 0 ? (
                <View style={styles.gridRows}>
                  {Array.from({ length: Math.ceil(etalaseProducts.length / 2) }).map((_, rIdx) => {
                    const left = etalaseProducts[rIdx * 2]!;
                    const right = etalaseProducts[rIdx * 2 + 1] ?? null;
                    return (
                      <View key={left.id} style={styles.gridPair}>
                        <View style={styles.gridColFlex}>
                          <ProductCard
                            item={left}
                            onPress={() => router.push(`/product/${left.slug}`)}
                          />
                        </View>
                        <View style={styles.gridColFlex}>
                          {right ? (
                            <ProductCard
                              item={right}
                              onPress={() => router.push(`/product/${right.slug}`)}
                            />
                          ) : null}
                        </View>
                      </View>
                    );
                  })}
                </View>
              ) : null}
              {etalaseServices.length > 0 ? (
                <View style={styles.gridRows}>
                  {Array.from({ length: Math.ceil(etalaseServices.length / 2) }).map((_, rIdx) => {
                    const left = etalaseServices[rIdx * 2]!;
                    const right = etalaseServices[rIdx * 2 + 1] ?? null;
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
              ) : null}
            </View>
          )
        ) : activePosts.length === 0 ? (
          <View style={{ padding: 20 }}>
            <EmptyState
              title={
                tab === "bookmarks"
                  ? "Belum ada utas tersimpan"
                  : tab === "replies"
                    ? "Belum ada balasan"
                    : tab === "reels"
                      ? "Belum ada klip Reels"
                      : "Belum ada utas"
              }
              description={
                tab === "bookmarks"
                  ? "Simpan utas atau katalog favorit di Teras agar mudah ditemukan kembali di sini."
                  : "Mulai bagikan pemikiran, karya, atau produk digital Anda ke komunitas Teras."
              }
              actionLabel={tab === "bookmarks" ? "Jelajahi Teras" : "Tulis utas baru"}
              onAction={() =>
                router.push(
                  tab === "bookmarks" ? "/(buyer)/teras" : "/modals/compose-thread",
                )
              }
            />
          </View>
        ) : (
          <View>
            {activePosts.map((post) => (
              <TerasPostCard
                key={post.id}
                item={post}
                currentUserId={userId}
                currentUserName={bootstrap?.user.fullName}
                currentUserAvatarUrl={bootstrap?.user.avatarUrl}
                enableInlineReplies
                onOpenThread={(id) => router.push(`/thread/${id}`)}
                onEngage={(postId, action) => engageMut.mutate({ postId, action })}
                onFollow={() => {}}
                onSelectTag={() => router.push("/(buyer)/teras")}
                onDelete={(postId) =>
                  appAlert("Hapus kiriman?", "Kiriman ini akan dihapus dari Teras.", [
                    { text: "Batal", style: "cancel" },
                    {
                      text: "Hapus",
                      style: "destructive",
                      onPress: () => deletePostMut.mutate(postId),
                    },
                  ])
                }
              />
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  profileHeader: {
    paddingHorizontal: SPACING.block,
    paddingTop: 14,
    paddingBottom: 14,
    gap: 12,
  },
  identityTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 14,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  displayName: {
    fontFamily: FONTS.displayBold,
    fontSize: 23,
    letterSpacing: -0.6,
  },
  handleRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  handleText: {
    fontFamily: FONTS.body,
    fontSize: 14,
  },
  storeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  avatarCol: {
    alignItems: "center",
  },
  avatar: {
    width: 70,
    height: 70,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInit: {
    fontFamily: FONTS.displayBold,
    fontSize: 26,
  },
  bioText: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 20,
  },
  bioPlaceholder: {
    fontFamily: FONTS.body,
    fontSize: 13,
  },
  metaBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  followRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  followText: {
    fontFamily: FONTS.body,
    fontSize: 13,
  },
  gearBtn: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  actionsGrid: {
    flexDirection: "row",
    gap: 8,
  },
  outlineActionBtn: {
    flex: 1,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  outlineActionText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  commerceBox: {
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    padding: 10,
    gap: 8,
  },
  commerceSubRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  commerceLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  tabsBar: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabItem: {
    flex: 1,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: 2,
  },
  etalaseWrap: {
    paddingTop: 14,
    paddingHorizontal: SPACING.block,
    gap: 12,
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
