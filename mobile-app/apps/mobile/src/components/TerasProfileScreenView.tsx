import React, { useCallback, useId, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Dimensions,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { router } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { FlashList } from "@shopify/flash-list";
import { Image } from "expo-image";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  BadgeCheck,
  Camera,
  CheckCircle2,
  ChevronRight,
  Clock3,
  CreditCard,
  Download,
  MessageCircle,
  Pencil,
  Play,
  Plus,
  Settings,
  Share2,
  Smartphone,
  Store,
  Trash2,
  Wallet,
} from "lucide-react-native";
import {
  formatIDR,
  toSafeUiErrorMessage,
  type ProductCardDTO,
  type ServiceCardDTO,
  type StoryGroupDTO,
  type TerasPostDTO,
  type TerasProfileDTO,
} from "@ebrystore/shared";

import { apiRequest } from "../services/api";
import { hapticLight, hapticTick } from "../services/haptics";
import { useSessionStore } from "../store/sessionStore";
import { useTheme } from "../theme/ThemeProvider";
import { iosGlassStyle } from "../theme/glass";
import { FONTS, TYPOGRAPHY } from "../theme/tokens";
import { TerasPostCard } from "./TerasPostCard";
import { TerasStoryRingSvg } from "./TerasStoryRingSvg";
import { TerasStoryViewerModal } from "./TerasStoryViewerModal";
import { ProductCard } from "./ProductCard";
import { ServiceCard } from "./ServiceCard";
import { EmptyState, ErrorState, ThreadFeedSkeleton } from "./States";
import {
  completeActionPill,
  failActionPill,
  showToast,
  startActionPill,
} from "./FeedbackHost";
import { SocialActionSheet } from "./SocialBottomSheet";
import { pickImageAsBase64 } from "../utils/pickImageBase64";

type ProfileTabKey = "threads" | "gallery" | "etalase" | "saved";

const SCREEN_W = Dimensions.get("window").width;
const GALLERY_GAP = 6;
const GALLERY_TILE = Math.floor((Math.min(SCREEN_W, 430) - 32 - GALLERY_GAP * 2) / 3);

interface GalleryItem {
  id: string;
  postId: string;
  uri: string;
  isVideo: boolean;
}

/**
 * Layar Profil Teras Modern Light Mode (persis referensi Row 1 Screen 3/5 & Row 3 Screen 1/2):
 * - Cover Banner penuh di atas + Avatar bulat tumpang-tindih tengah ber-Story Ring aktif
 * - Baris 3-kolom: Pengikut | Mengikuti | Pil Hitam Obsidian (`Edit Profil` / `Ikuti`)
 * - 4 Tab Pil Obsidian: `Kiriman` | `Galeri` (grid 3-kolom!) | `Etalase` | `Tersimpan`/`Balasan`
 * - 100% tervirtualisasi via `FlashList` untuk kelancaran 60/120fps.
 */
export function TerasProfileScreenView({
  profileData,
  loading,
  error,
  refreshing,
  showBack = false,
  embedded = false,
  initialTab = "threads",
  onRefresh,
  onRefetchAll,
}: {
  profileData?: TerasProfileDTO | null;
  loading: boolean;
  error?: unknown;
  refreshing: boolean;
  showBack?: boolean;
  embedded?: boolean;
  initialTab?: ProfileTabKey;
  onRefresh: () => void;
  onRefetchAll: () => void;
}) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);

  const [tab, setTab] = useState<ProfileTabKey>(initialTab);
  const [storyOpen, setStoryOpen] = useState(false);
  const [coverSheetOpen, setCoverSheetOpen] = useState(false);
  const [seenStoryIds, setSeenStoryIds] = useState<Set<string>>(() => new Set());
  const [openingChat, setOpeningChat] = useState(false);
  const [containerW, setContainerW] = useState(Math.min(SCREEN_W, 430));
  const [optimisticBannerUrl, setOptimisticBannerUrl] = useState<string | null | undefined>(
    undefined,
  );
  const [optimisticFollow, setOptimisticFollow] = useState<{
    userId: string;
    following: boolean;
    followersCount: number;
  } | null>(null);
  const coverGradId = `profCov_${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const galleryTileSize = useMemo(
    () => Math.max(88, Math.floor((containerW - 32 - GALLERY_GAP * 2) / 3)),
    [containerW],
  );

  const prof = profileData?.profile;
  const isMe = Boolean(prof?.isMe);

  const storiesQ = useQuery({
    queryKey: ["creator-stories", prof?.userId ?? ""],
    queryFn: async () =>
      (
        await apiRequest<{ group: StoryGroupDTO | null }>(
          `/v1/stories/creator/${prof!.userId}`,
          { auth: Boolean(userId) },
        )
      ).data,
    enabled: Boolean(prof?.userId),
    staleTime: 45_000,
  });

  const storyGroup: StoryGroupDTO | null = useMemo(() => {
    const raw = storiesQ.data?.group ?? null;
    if (!raw) return null;
    const stories = raw.stories.map((s) =>
      seenStoryIds.has(s.id) ? { ...s, viewerSeen: true } : s,
    );
    return { ...raw, stories, unseenCount: stories.filter((s) => !s.viewerSeen).length };
  }, [storiesQ.data?.group, seenStoryIds]);

  const engageMut = useMutation({
    mutationFn: ({ postId, action }: { postId: string; action: "like" | "bookmark" | "repost" }) =>
      apiRequest<{ active: boolean }>(`/v1/teras/posts/${postId}/engage`, {
        method: "POST",
        body: { action },
      }),
    onSuccess: () => onRefetchAll(),
    onError: (err) => showToast({ title: toSafeUiErrorMessage(err), kind: "error" }),
  });

  const deleteMut = useMutation({
    mutationFn: (postId: string) => apiRequest(`/v1/teras/posts/${postId}`, { method: "DELETE" }),
    onSuccess: () => {
      onRefetchAll();
      void queryClient.invalidateQueries({ queryKey: ["teras-feed"] });
    },
    onError: (err) => showToast({ title: toSafeUiErrorMessage(err), kind: "error" }),
  });

  const followMut = useMutation({
    mutationFn: (targetId: string) =>
      apiRequest<{ following: boolean }>(`/v1/teras/users/${targetId}/follow`, { method: "POST" }),
    onMutate: (targetId) => {
      const baseFollowing =
        optimisticFollow && optimisticFollow.userId === targetId
          ? optimisticFollow.following
          : Boolean(prof?.followedByMe);
      const baseFollowers =
        optimisticFollow && optimisticFollow.userId === targetId
          ? optimisticFollow.followersCount
          : Number(prof?.followersCount ?? 0);
      const nextFollowing = !baseFollowing;
      const prevSnapshot = optimisticFollow;
      setOptimisticFollow({
        userId: targetId,
        following: nextFollowing,
        followersCount: Math.max(0, baseFollowers + (nextFollowing ? 1 : -1)),
      });
      return { prevSnapshot, targetId };
    },
    onSuccess: (res, targetId) => {
      const confirmed = Boolean(res.data?.following);
      setOptimisticFollow((curr) =>
        curr && curr.userId === targetId
          ? { ...curr, following: confirmed }
          : curr,
      );
      onRefetchAll();
      void queryClient.invalidateQueries({ queryKey: ["teras-feed"] });
      void queryClient.invalidateQueries({ queryKey: ["teras-creators-tab"] });
    },
    onError: (err, _targetId, ctx) => {
      setOptimisticFollow(ctx?.prevSnapshot ?? null);
      showToast({ title: toSafeUiErrorMessage(err), kind: "error" });
    },
  });

  const bannerMut = useMutation({
    mutationFn: async () => {
      const picked = await pickImageAsBase64(2 * 1024 * 1024);
      if (!picked) return null;
      const pillId = startActionPill("Mengunggah gambar sampul...");
      try {
        const res = (
          await apiRequest<{ path: string; bannerUrl: string | null }>("/v1/me/banner", {
            method: "POST",
            body: { base64: picked.base64 },
          })
        ).data;
        return { res, localUri: picked.uri, pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (out) => {
      if (!out) return;
      hapticLight();
      setOptimisticBannerUrl(out.res.bannerUrl ?? out.localUri);
      completeActionPill(out.pillId, "Sampul profil diperbarui");
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["teras-profile"] });
      onRefetchAll();
    },
    onError: (err) => showToast({ title: toSafeUiErrorMessage(err), kind: "error" }),
  });

  const removeBannerMut = useMutation({
    mutationFn: async () => {
      const pillId = startActionPill("Menghapus gambar sampul...");
      try {
        await apiRequest("/v1/me/banner", { method: "DELETE" });
        return { pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: ({ pillId }) => {
      hapticLight();
      setOptimisticBannerUrl(null);
      completeActionPill(pillId, "Gambar sampul dihapus");
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["teras-profile"] });
      onRefetchAll();
    },
    onError: (err) => showToast({ title: toSafeUiErrorMessage(err), kind: "error" }),
  });

  const effectiveBannerUrl = useMemo(() => {
    if (isMe && optimisticBannerUrl !== undefined) return optimisticBannerUrl;
    if (prof?.bannerUrl) return prof.bannerUrl;
    if (isMe && bootstrap?.user.bannerUrl) return bootstrap.user.bannerUrl;
    return null;
  }, [isMe, optimisticBannerUrl, prof?.bannerUrl, bootstrap?.user.bannerUrl]);

  const handlePressCoverAction = useCallback(() => {
    if (!isMe || bannerMut.isPending || removeBannerMut.isPending) return;
    hapticTick();
    if (!effectiveBannerUrl) {
      bannerMut.mutate();
      return;
    }
    setCoverSheetOpen(true);
  }, [isMe, bannerMut, removeBannerMut.isPending, effectiveBannerUrl]);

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

  const handleDelete = useCallback(
    (postId: string) => {
      deleteMut.mutate(postId);
    },
    [deleteMut],
  );

  async function handleStartStoreChat() {
    if (!prof?.storeSlug) return;
    if (!userId) {
      router.push("/(auth)/login");
      return;
    }
    if (openingChat) return;
    setOpeningChat(true);
    try {
      const storeDetail = (
        await apiRequest<{ store: { id: string; name: string } }>(
          `/v1/catalog/stores/${prof.storeSlug}`,
          { auth: false },
        )
      ).data;
      const started = (
        await apiRequest<{ inquiryId: string }>("/v1/chats/start", {
          method: "POST",
          body: {
            storeId: storeDetail.store.id,
            subject: `Halo @${prof.handle || prof.displayName}`.slice(0, 140),
            body: `Halo ${storeDetail.store.name}, saya melihat profil Teras Anda dan ingin bertanya.`,
          },
        })
      ).data;
      router.push(`/chat/${started.inquiryId}` as never);
    } catch (err) {
      showToast({ title: toSafeUiErrorMessage(err, "Gagal membuka chat toko."), kind: "error" });
    } finally {
      setOpeningChat(false);
    }
  }

  function handleShareProfile() {
    if (!prof) return;
    hapticTick();
    const url = `https://app.ebrystore.my.id/u/${prof.handle || prof.userId}`;
    void Clipboard.setStringAsync(url);
    showToast({ title: "Tautan profil disalin", kind: "success" });
  }

  // Kumpulkan seluruh media dari kiriman & reels untuk tab Galeri 3-kolom (Referensi Row 3 Screen 2)
  const galleryItems: GalleryItem[] = useMemo(() => {
    if (!profileData) return [];
    const seen = new Set<string>();
    const out: GalleryItem[] = [];
    const combined = [...(profileData.threads ?? []), ...(profileData.reels ?? [])];
    for (const post of combined) {
      if (post.videoPosterUrl && !seen.has(post.videoPosterUrl)) {
        seen.add(post.videoPosterUrl);
        out.push({ id: `${post.id}-v`, postId: post.id, uri: post.videoPosterUrl, isVideo: true });
      }
      for (const m of post.media ?? []) {
        if (m.url && !seen.has(m.url)) {
          seen.add(m.url);
          out.push({ id: `${post.id}-${out.length}`, postId: post.id, uri: m.url, isVideo: false });
        }
      }
    }
    return out;
  }, [profileData]);

  const galleryRows = useMemo(() => {
    const rows: GalleryItem[][] = [];
    for (let i = 0; i < galleryItems.length; i += 3) {
      rows.push(galleryItems.slice(i, i + 3));
    }
    return rows;
  }, [galleryItems]);

  const activePosts: TerasPostDTO[] = useMemo(() => {
    if (!profileData) return [];
    if (tab === "threads") return profileData.threads ?? [];
    if (tab === "saved") return isMe ? (profileData.bookmarks ?? []) : (profileData.replies ?? []);
    return [];
  }, [isMe, profileData, tab]);

  const etalaseItems: Array<{ kind: "product"; item: ProductCardDTO } | { kind: "service"; item: ServiceCardDTO }> =
    useMemo(() => {
      if (!profileData || tab !== "etalase") return [];
      return [
        ...(profileData.products ?? []).map((item) => ({ kind: "product" as const, item })),
        ...(profileData.services ?? []).map((item) => ({ kind: "service" as const, item })),
      ];
    }, [profileData, tab]);

  const listData: any[] = useMemo(() => {
    if (tab === "gallery") return galleryRows;
    if (tab === "etalase") return etalaseItems;
    return activePosts;
  }, [activePosts, etalaseItems, galleryRows, tab]);

  const tabsList: Array<{ id: ProfileTabKey; label: string }> = useMemo(
    () => [
      { id: "threads", label: "Kiriman" },
      { id: "gallery", label: "Galeri" },
      { id: "etalase", label: "Etalase" },
      { id: "saved", label: isMe ? "Disimpan" : "Balasan" },
    ],
    [isMe],
  );

  const hasActiveStore = Boolean(bootstrap?.store?.status === "active");
  const balance = bootstrap?.wallet.creditBalance ?? 0;
  const pendingOrders = bootstrap?.badges.pendingBuyerOrders ?? 0;
  const entitlementsCount = bootstrap?.summary?.entitlements ?? 0;
  const bandBg = isDark ? "#0D0F14" : "#F3F4F6";
  const secondaryBtnBg = isDark ? "#1C1F26" : "#F3F4F6";
  const utilitySurfaceBg = isDark ? "#14171E" : "#F8F9FB";
  const accentTeal = isDark ? "#2DD4BF" : "#0E7C71";
  const coverGlassBtn = useMemo(() => iosGlassStyle(true, "floatingDark"), []);

  const headerElement = useMemo(() => {
    if (!prof) return null;
    const displayName = prof.displayName || "Pengguna Ebrystore";
    const topSafePad = embedded ? 0 : insets.top;
    return (
      <View style={{ backgroundColor: colors.terasCanvas }}>
        {/* Cover Banner Profil + Foto Sampul Kustom */}
        <View
          style={[
            styles.coverWrap,
            {
              height: 132 + topSafePad,
              backgroundColor: isDark ? "#181B22" : "#EAEEF3",
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderBottomColor: colors.border,
            },
          ]}
        >
          {effectiveBannerUrl ? (
            <Image
              source={{ uri: effectiveBannerUrl }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              cachePolicy="memory-disk"
            />
          ) : (
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Svg width="100%" height="100%" viewBox="0 0 400 180" preserveAspectRatio="xMidYMid slice">
                <Defs>
                  <LinearGradient id={coverGradId} x1="0%" y1="0%" x2="100%" y2="100%">
                    <Stop offset="0%" stopColor={isDark ? "#1B1E26" : "#EFF2F6"} />
                    <Stop offset="100%" stopColor={isDark ? "#12151C" : "#E3E8EF"} />
                  </LinearGradient>
                </Defs>
                <Rect x="0" y="0" width="400" height="180" fill={`url(#${coverGradId})`} />
              </Svg>
            </View>
          )}

          {/* Top Floating Actions over Cover */}
          <View style={[styles.coverTopRow, { paddingTop: Math.max(topSafePad + 8, 10) }]}>
            {showBack && !embedded ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Kembali"
                onPress={() => router.back()}
                style={({ pressed }) => [
                  styles.coverCircleBtn,
                  coverGlassBtn,
                  pressed && { opacity: 0.78, transform: [{ scale: 0.94 }] },
                ]}
              >
                <ArrowLeft size={18} color="#FFFFFF" />
              </Pressable>
            ) : (
              <View style={{ width: 34 }} />
            )}

            <View style={{ flexDirection: "row", gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Bagikan profil"
                onPress={handleShareProfile}
                style={({ pressed }) => [
                  styles.coverCircleBtn,
                  coverGlassBtn,
                  pressed && { opacity: 0.78, transform: [{ scale: 0.94 }] },
                ]}
              >
                <Share2 size={15.5} color="#FFFFFF" />
              </Pressable>
              {isMe ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Pengaturan akun"
                  onPress={() => {
                    hapticTick();
                    router.push("/settings");
                  }}
                  style={({ pressed }) => [
                    styles.coverCircleBtn,
                    coverGlassBtn,
                    pressed && { opacity: 0.78, transform: [{ scale: 0.94 }] },
                  ]}
                >
                  <Settings size={15.5} color="#FFFFFF" />
                </Pressable>
              ) : null}
            </View>
          </View>

          {isMe ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={effectiveBannerUrl ? "Ubah gambar sampul" : "Tambah gambar sampul"}
              disabled={bannerMut.isPending || removeBannerMut.isPending}
              onPress={handlePressCoverAction}
              style={({ pressed }) => [
                styles.coverEditPill,
                coverGlassBtn,
                pressed && { opacity: 0.78, transform: [{ scale: 0.96 }] },
              ]}
            >
              {bannerMut.isPending || removeBannerMut.isPending ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Camera size={12.5} color="#FFFFFF" strokeWidth={2.2} />
              )}
              <Text style={styles.coverEditPillText}>
                {bannerMut.isPending
                  ? "Mengunggah..."
                  : effectiveBannerUrl
                    ? "Ubah sampul"
                    : "Tambah sampul"}
              </Text>
            </Pressable>
          ) : null}
        </View>

        {/* Identitas Profil Rapi: Avatar + Statistik sejajar + Nama/Bio + 2 CTA seimbang */}
        <View style={styles.fbIdentityBlock}>
          <View style={styles.avatarRowHeader}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={storyGroup ? "Tonton Story aktif" : displayName}
              disabled={!storyGroup && !isMe}
              onPress={() => {
                if (storyGroup) {
                  hapticTick();
                  setStoryOpen(true);
                } else if (isMe) {
                  hapticTick();
                  router.push("/settings?edit=profil" as never);
                }
              }}
              style={[
                styles.fbAvatarOuter,
                { backgroundColor: colors.terasCanvas },
              ]}
            >
              {storyGroup ? (
                <TerasStoryRingSvg
                  segments={storyGroup.totalCount}
                  unseenCount={isMe ? storyGroup.totalCount : storyGroup.unseenCount}
                  promo={storyGroup.hasPromoHighlight}
                  size={88}
                  strokeWidth={2.8}
                >
                  <View style={[styles.avatarInner, { backgroundColor: colors.terasComposeBg }]}>
                    {prof.avatarUrl ? (
                      <Image
                        source={{ uri: prof.avatarUrl }}
                        style={StyleSheet.absoluteFill}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                      />
                    ) : (
                      <Text style={[styles.avatarInit, { color: colors.foreground }]}>
                        {displayName.slice(0, 1).toUpperCase()}
                      </Text>
                    )}
                  </View>
                </TerasStoryRingSvg>
              ) : (
                <View
                  style={[
                    styles.avatarInner,
                    {
                      width: 82,
                      height: 82,
                      borderRadius: 41,
                      backgroundColor: colors.terasComposeBg,
                      borderWidth: 1,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  {prof.avatarUrl ? (
                    <Image
                      source={{ uri: prof.avatarUrl }}
                      style={StyleSheet.absoluteFill}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <Text style={[styles.avatarInit, { color: colors.foreground }]}>
                      {displayName.slice(0, 1).toUpperCase()}
                    </Text>
                  )}
                </View>
              )}

              {isMe ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Ubah foto profil"
                  onPress={() => {
                    hapticTick();
                    router.push("/settings?edit=profil" as never);
                  }}
                  style={[
                    styles.avatarCamBadge,
                    {
                      backgroundColor: colors.primary,
                      borderColor: colors.terasCanvas,
                    },
                  ]}
                >
                  <Camera size={11.5} color={colors.primaryForeground} strokeWidth={2.3} />
                </Pressable>
              ) : null}
            </Pressable>

            {/* Statistik Profil Sejajar Rapi di Kanan Avatar */}
            <View style={styles.profileStatPills}>
              <View style={styles.profileStatBox}>
                <Text style={[styles.profileStatNum, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                  {optimisticFollow && optimisticFollow.userId === prof.userId
                    ? optimisticFollow.followersCount
                    : prof.followersCount}
                </Text>
                <Text style={[styles.profileStatLbl, { color: colors.mutedForeground }]}>Pengikut</Text>
              </View>
              <View style={[styles.profileStatSep, { backgroundColor: colors.border }]} />
              <View style={styles.profileStatBox}>
                <Text style={[styles.profileStatNum, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                  {prof.followingCount}
                </Text>
                <Text style={[styles.profileStatLbl, { color: colors.mutedForeground }]}>Mengikuti</Text>
              </View>
              <View style={[styles.profileStatSep, { backgroundColor: colors.border }]} />
              <View style={styles.profileStatBox}>
                <Text style={[styles.profileStatNum, TYPOGRAPHY.tabular, { color: colors.foreground }]}>
                  {(profileData?.threads ?? []).length}
                </Text>
                <Text style={[styles.profileStatLbl, { color: colors.mutedForeground }]}>Kiriman</Text>
              </View>
            </View>
          </View>

          <View style={styles.fbNameRow}>
            <Text style={[styles.displayName, { color: colors.foreground }]} numberOfLines={1}>
              {displayName}
            </Text>
            {prof.isVerified ? <BadgeCheck size={17} color={accentTeal} /> : null}
          </View>

          <Text style={[styles.handleText, { color: colors.mutedForeground }]}>
            @{prof.handle || "teras"}
            {prof.storeName ? ` · ${prof.storeName}` : ""}
          </Text>

          {prof.bio?.trim() ? (
            <Text style={[styles.fbBioText, { color: colors.foreground }]}>{prof.bio.trim()}</Text>
          ) : isMe ? (
            <Pressable
              onPress={() => {
                hapticTick();
                router.push("/settings?edit=profil" as never);
              }}
              style={{ marginTop: 6, alignSelf: "flex-start" }}
            >
              <Text style={[styles.addBioPrompt, { color: colors.mutedForeground }]}>
                + Tambahkan bio singkat profil Teras kamu
              </Text>
            </Pressable>
          ) : null}

          {/* Baris Aksi Utama Seimbang */}
          {isMe ? (
            <View style={styles.fbCtaRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Tambahkan ke cerita"
                onPress={() => {
                  hapticLight();
                  router.push("/modals/compose-thread?mode=story" as never);
                }}
                style={({ pressed }) => [
                  styles.fbPrimaryBtn,
                  {
                    backgroundColor: colors.primary,
                    opacity: pressed ? 0.86 : 1,
                    transform: [{ scale: pressed ? 0.985 : 1 }],
                  },
                ]}
              >
                <Plus size={15.5} color={colors.primaryForeground} strokeWidth={2.5} />
                <Text style={[styles.fbBtnText, { color: colors.primaryForeground }]} numberOfLines={1}>
                  Tambahkan ke cerita
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Edit profil"
                onPress={() => {
                  hapticTick();
                  router.push("/settings?edit=profil" as never);
                }}
                style={({ pressed }) => [
                  styles.fbSecondaryBtn,
                  {
                    backgroundColor: secondaryBtnBg,
                    borderColor: colors.border,
                    opacity: pressed ? 0.8 : 1,
                    transform: [{ scale: pressed ? 0.985 : 1 }],
                  },
                ]}
              >
                <Pencil size={13.5} color={colors.foreground} />
                <Text style={[styles.fbBtnText, { color: colors.foreground }]} numberOfLines={1}>
                  Edit profil
                </Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.fbCtaRow}>
              <Pressable
                disabled={followMut.isPending}
                onPress={() => {
                  hapticLight();
                  if (!userId) {
                    router.push("/(auth)/login");
                    return;
                  }
                  followMut.mutate(prof.userId);
                }}
                style={({ pressed }) => {
                  const isFollowed =
                    optimisticFollow && optimisticFollow.userId === prof.userId
                      ? optimisticFollow.following
                      : Boolean(prof.followedByMe);
                  return [
                    styles.fbPrimaryBtn,
                    {
                      backgroundColor: isFollowed ? secondaryBtnBg : colors.primary,
                      borderWidth: isFollowed ? StyleSheet.hairlineWidth : 0,
                      borderColor: colors.border,
                      opacity: pressed ? 0.82 : 1,
                    },
                  ];
                }}
              >
                <Text
                  style={[
                    styles.fbBtnText,
                    {
                      color: (
                        optimisticFollow && optimisticFollow.userId === prof.userId
                          ? optimisticFollow.following
                          : Boolean(prof.followedByMe)
                      )
                        ? colors.foreground
                        : colors.primaryForeground,
                    },
                  ]}
                >
                  {(
                    optimisticFollow && optimisticFollow.userId === prof.userId
                      ? optimisticFollow.following
                      : Boolean(prof.followedByMe)
                  )
                    ? "Mengikuti"
                    : "Ikuti"}
                </Text>
              </Pressable>

              {prof.storeSlug ? (
                <Pressable
                  disabled={openingChat}
                  onPress={() => void handleStartStoreChat()}
                  style={({ pressed }) => [
                    styles.fbSecondaryBtn,
                    {
                      backgroundColor: secondaryBtnBg,
                      borderColor: colors.border,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                >
                  <MessageCircle size={14.5} color={colors.foreground} />
                  <Text style={[styles.fbBtnText, { color: colors.foreground }]}>
                    {openingChat ? "Membuka..." : "Chat"}
                  </Text>
                </Pressable>
              ) : null}

              {prof.storeSlug ? (
                <Pressable
                  onPress={() => router.push(`/store/${prof.storeSlug}`)}
                  style={({ pressed }) => [
                    styles.fbIconSquareBtn,
                    {
                      backgroundColor: secondaryBtnBg,
                      borderColor: colors.border,
                      opacity: pressed ? 0.8 : 1,
                    },
                  ]}
                  accessibilityLabel="Lihat toko"
                >
                  <Store size={16.5} color={colors.foreground} />
                </Pressable>
              ) : null}
            </View>
          )}
        </View>

        {/* Commerce Hub Rapi: Pesanan Saya (4 Ikon Rata) + 1 Bar Terpadu Dompet / TerasPPOB / Buka Toko */}
        {isMe ? (
          <>
            <View style={[styles.sectionBand, { backgroundColor: bandBg }]} />

            <View style={[styles.shopeeHub, { backgroundColor: colors.terasCanvas }]}>
              <Pressable
                onPress={() => {
                  hapticTick();
                  router.push("/(buyer)/orders" as never);
                }}
                style={styles.shopeeHubHead}
              >
                <Text style={[styles.shopeeHubTitle, { color: colors.foreground }]}>
                  Pesanan Saya
                </Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
                  <Text style={[styles.shopeeHubLink, { color: colors.mutedForeground }]}>
                    Lihat Riwayat
                  </Text>
                  <ChevronRight size={14} color={colors.mutedForeground} />
                </View>
              </Pressable>

              <View style={styles.shopeeOrderGrid}>
                <ShopeeStatusTile
                  icon={<CreditCard size={18} color={colors.foreground} strokeWidth={1.85} />}
                  label="Belum Bayar"
                  badge={pendingOrders}
                  onPress={() => router.push("/(buyer)/orders?status=pending" as never)}
                />
                <ShopeeStatusTile
                  icon={<Clock3 size={18} color={colors.foreground} strokeWidth={1.85} />}
                  label="Diproses"
                  onPress={() => router.push("/(buyer)/orders?status=processing" as never)}
                />
                <ShopeeStatusTile
                  icon={<Download size={18} color={colors.foreground} strokeWidth={1.85} />}
                  label="Produk Siap"
                  badge={entitlementsCount}
                  onPress={() => router.push("/(buyer)/orders?tab=entitlements" as never)}
                />
                <ShopeeStatusTile
                  icon={<CheckCircle2 size={18} color={colors.foreground} strokeWidth={1.85} />}
                  label="Selesai"
                  onPress={() => router.push("/(buyer)/orders?status=completed" as never)}
                />
              </View>

              {/* Akses Cepat Sejajar: Baris 2-Kolom (Dompet & TerasPPOB) + Baris Penuh Buka Toko / Toko Saya */}
              <View style={styles.quickServicesStack}>
                <View style={styles.quickServicesRow}>
                  <Pressable
                    onPress={() => {
                      hapticTick();
                      router.push("/wallet" as never);
                    }}
                    style={({ pressed }) => [
                      styles.quickHalfCard,
                      {
                        backgroundColor: utilitySurfaceBg,
                        borderColor: colors.border,
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.quickCardIcon,
                        {
                          backgroundColor: colors.terasCanvas,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <Wallet size={16} color={colors.foreground} strokeWidth={2} />
                    </View>
                    <View style={styles.quickCardBody}>
                      <Text
                        style={[
                          styles.quickCardTitle,
                          TYPOGRAPHY.tabular,
                          { color: colors.foreground },
                        ]}
                        numberOfLines={1}
                      >
                        {formatIDR(balance)}
                      </Text>
                      <Text
                        style={[styles.quickCardSub, { color: colors.mutedForeground }]}
                        numberOfLines={1}
                      >
                        Saldo Ebrystore
                      </Text>
                    </View>
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      hapticTick();
                      router.push("/terasppob" as never);
                    }}
                    style={({ pressed }) => [
                      styles.quickHalfCard,
                      {
                        backgroundColor: utilitySurfaceBg,
                        borderColor: colors.border,
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.quickCardIcon,
                        {
                          backgroundColor: colors.terasCanvas,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <Smartphone size={16} color={colors.foreground} strokeWidth={2} />
                    </View>
                    <View style={styles.quickCardBody}>
                      <Text
                        style={[styles.quickCardTitle, { color: colors.foreground }]}
                        numberOfLines={1}
                      >
                        TerasPPOB
                      </Text>
                      <Text
                        style={[styles.quickCardSub, { color: colors.mutedForeground }]}
                        numberOfLines={1}
                      >
                        Pulsa, Data &amp; PLN
                      </Text>
                    </View>
                  </Pressable>
                </View>

                <Pressable
                  onPress={() => {
                    hapticTick();
                    router.push((hasActiveStore ? "/(seller)" : "/onboarding-store") as never);
                  }}
                  style={({ pressed }) => [
                    styles.sellerFullStrip,
                    {
                      backgroundColor: utilitySurfaceBg,
                      borderColor: colors.border,
                      opacity: pressed ? 0.78 : 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.quickCardIcon,
                      {
                        backgroundColor: isDark
                          ? "rgba(45, 212, 191, 0.14)"
                          : "rgba(14, 124, 113, 0.10)",
                        borderColor: isDark
                          ? "rgba(45, 212, 191, 0.24)"
                          : "rgba(14, 124, 113, 0.20)",
                      },
                    ]}
                  >
                    <Store size={16} color={accentTeal} strokeWidth={2.1} />
                  </View>
                  <View style={styles.quickCardBody}>
                    <Text
                      style={[styles.quickCardTitle, { color: colors.foreground }]}
                      numberOfLines={1}
                    >
                      {hasActiveStore ? "Dashboard Toko Saya" : "Buka Toko di Ebrystore"}
                    </Text>
                    <Text
                      style={[styles.quickCardSub, { color: colors.mutedForeground }]}
                      numberOfLines={1}
                    >
                      {hasActiveStore
                        ? "Kelola produk, jasa & saldo toko"
                        : "Jual produk digital & jasa gratis"}
                    </Text>
                  </View>
                  <View style={styles.sellerStripRight}>
                    <Text style={[styles.sellerStripAction, { color: accentTeal }]}>
                      {hasActiveStore ? "Kelola" : "Mulai"}
                    </Text>
                    <ChevronRight size={14} color={accentTeal} />
                  </View>
                </Pressable>
              </View>
            </View>
          </>
        ) : null}

        <View style={[styles.sectionBand, { backgroundColor: bandBg }]} />

        {/* Tab Profil Garis Bawah Rapi (`Kiriman | Galeri | Etalase | Disimpan`) */}
        <View style={[styles.underlineTabRow, { borderBottomColor: colors.border }]}>
          {tabsList.map((t) => {
            const active = tab === t.id;
            return (
              <Pressable
                key={t.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  hapticTick();
                  setTab(t.id);
                }}
                style={styles.underlineTab}
              >
                <Text
                  style={[
                    styles.underlineTabText,
                    {
                      color: active ? colors.foreground : colors.mutedForeground,
                      fontFamily: active ? FONTS.bodyBold : FONTS.bodyMedium,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {t.label}
                </Text>
                {active ? (
                  <View
                    style={[styles.underlineIndicator, { backgroundColor: colors.foreground }]}
                  />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  }, [
    accentTeal,
    balance,
    bandBg,
    bannerMut.isPending,
    colors,
    coverGlassBtn,
    coverGradId,
    effectiveBannerUrl,
    embedded,
    entitlementsCount,
    followMut,
    handlePressCoverAction,
    hasActiveStore,
    insets.top,
    isDark,
    isMe,
    openingChat,
    optimisticFollow,
    pendingOrders,
    prof,
    profileData?.threads,
    removeBannerMut.isPending,
    secondaryBtnBg,
    showBack,
    storyGroup,
    tab,
    tabsList,
    userId,
    utilitySurfaceBg,
  ]);

  const renderItem = useCallback(
    ({ item }: { item: any }) => {
      if (tab === "gallery") {
        const row = item as GalleryItem[];
        return (
          <View style={styles.galleryRow}>
            {row.map((tile) => (
              <Pressable
                key={tile.id}
                onPress={() => router.push(`/thread/${tile.postId}`)}
                style={[
                  styles.galleryTile,
                  {
                    width: galleryTileSize,
                    height: galleryTileSize,
                    backgroundColor: colors.surface,
                  },
                ]}
              >
                <Image
                  source={{ uri: tile.uri }}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                  recyclingKey={tile.uri}
                  transition={140}
                />
                {tile.isVideo ? (
                  <View style={styles.galleryVideoTag}>
                    <Play size={11} color="#FFFFFF" fill="#FFFFFF" />
                  </View>
                ) : null}
              </Pressable>
            ))}
          </View>
        );
      }

      if (tab === "etalase") {
        return (
          <View style={styles.etalaseWrap}>
            {item.kind === "product" ? (
              <ProductCard
                item={item.item as ProductCardDTO}
                onPress={() => router.push(`/product/${(item.item as ProductCardDTO).slug}`)}
              />
            ) : (
              <ServiceCard
                item={item.item as ServiceCardDTO}
                onPress={() => router.push(`/service/${(item.item as ServiceCardDTO).id}`)}
              />
            )}
          </View>
        );
      }

      const post = item as TerasPostDTO;
      return (
        <TerasPostCard
          item={post}
          currentUserId={userId}
          currentUserName={bootstrap?.user.fullName}
          currentUserAvatarUrl={bootstrap?.user.avatarUrl}
          onOpenThread={handleOpenThread}
          onEngage={handleEngage}
          onDelete={handleDelete}
        />
      );
    },
    [
      bootstrap?.user.avatarUrl,
      bootstrap?.user.fullName,
      colors.surface,
      galleryTileSize,
      handleDelete,
      handleEngage,
      handleOpenThread,
      tab,
      userId,
    ],
  );

  if (loading && !profileData) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.terasCanvas, paddingTop: insets.top + 16 }}>
        <ThreadFeedSkeleton />
      </View>
    );
  }

  if (error || !prof) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.terasCanvas, padding: 20, justifyContent: "center" }}>
        <ErrorState
          title="Profil tidak ditemukan"
          description={error ? toSafeUiErrorMessage(error) : "Kreator ini belum memiliki profil publik."}
          onRetry={onRefresh}
        />
      </View>
    );
  }

  return (
    <View
      style={{ flex: 1, backgroundColor: colors.terasCanvas }}
      onLayout={(e) => {
        const w = Math.round(e.nativeEvent.layout.width);
        if (w > 200 && Math.abs(w - containerW) > 4) setContainerW(w);
      }}
    >
      <FlashList
        data={listData}
        estimatedItemSize={tab === "gallery" ? GALLERY_TILE + 8 : 220}
        keyExtractor={(it: any, idx) =>
          tab === "gallery"
            ? `row-${idx}`
            : tab === "etalase"
              ? `${it.kind}-${it.item.id}`
              : it.id
        }
        ListHeaderComponent={headerElement}
        renderItem={renderItem}
        contentContainerStyle={{ paddingBottom: 32 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              onRefresh();
              void storiesQ.refetch();
            }}
            tintColor={colors.foreground}
          />
        }
        ListEmptyComponent={
          <View style={{ padding: 24 }}>
            <EmptyState
              title={
                tab === "gallery"
                  ? "Belum ada foto atau video"
                  : tab === "etalase"
                    ? "Belum ada produk atau jasa"
                    : tab === "saved"
                      ? isMe
                        ? "Belum ada kiriman tersimpan"
                        : "Belum ada balasan"
                      : "Belum ada kiriman"
              }
              description={
                isMe && tab === "threads"
                  ? "Bagikan kiriman atau Story pertama kamu di Teras Sosial."
                  : "Konten yang diterbitkan akan muncul otomatis di tab ini."
              }
              actionLabel={isMe && tab === "threads" ? "Buat Kiriman" : undefined}
              onAction={
                isMe && tab === "threads"
                  ? () => router.push("/modals/compose-thread")
                  : undefined
              }
            />
          </View>
        }
      />

      {storyGroup ? (
        <TerasStoryViewerModal
          visible={storyOpen}
          groups={[storyGroup]}
          initialGroupIndex={0}
          isAuthenticated={Boolean(userId)}
          onClose={() => setStoryOpen(false)}
          onOpenComposer={
            isMe ? () => router.push("/modals/compose-thread?mode=story" as never) : undefined
          }
          onStorySeen={(sid) => {
            setSeenStoryIds((prev) => {
              if (prev.has(sid)) return prev;
              const next = new Set(prev);
              next.add(sid);
              return next;
            });
          }}
        />
      ) : null}

      <SocialActionSheet
        visible={coverSheetOpen}
        onClose={() => setCoverSheetOpen(false)}
        headerTitle="Gambar Sampul Profil"
        headerSubtitle="Pilih tindakan untuk sampul profil Teras kamu"
        groups={[
          [
            {
              id: "pick-cover",
              label: "Pilih gambar baru",
              icon: <Camera size={18} color={colors.foreground} />,
              onPress: () => {
                setCoverSheetOpen(false);
                bannerMut.mutate();
              },
            },
            {
              id: "remove-cover",
              label: "Hapus sampul",
              destructive: true,
              icon: <Trash2 size={18} color={colors.destructiveText} />,
              onPress: () => {
                setCoverSheetOpen(false);
                removeBannerMut.mutate();
              },
            },
          ],
        ]}
      />
    </View>
  );
}

function ShopeeStatusTile({
  icon,
  label,
  badge = 0,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  badge?: number;
  onPress: () => void;
}) {
  const { colors, isDark } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        hapticTick();
        onPress();
      }}
      style={({ pressed }) => [
        styles.statusTile,
        pressed && { opacity: 0.76, transform: [{ scale: 0.96 }] },
      ]}
    >
      <View
        style={[
          styles.statusIconWrap,
          {
            backgroundColor: isDark ? "rgba(255,255,255,0.07)" : "#F4F5F8",
            borderColor: isDark ? "rgba(255,255,255,0.09)" : "rgba(17,20,24,0.06)",
          },
        ]}
      >
        {icon}
        {badge > 0 ? (
          <View style={[styles.statusBadge, { backgroundColor: colors.primary }]}>
            <Text
              style={[
                styles.statusBadgeText,
                TYPOGRAPHY.tabular,
                { color: colors.primaryForeground },
              ]}
            >
              {badge > 9 ? "9+" : badge}
            </Text>
          </View>
        ) : null}
      </View>
      <Text style={[styles.statusLabel, { color: colors.foreground }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  coverWrap: {
    width: "100%",
    overflow: "hidden",
  },
  coverTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
  },
  coverCircleBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(17,20,24,0.44)",
    alignItems: "center",
    justifyContent: "center",
  },
  coverEditPill: {
    position: "absolute",
    right: 14,
    bottom: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    height: 28,
    borderRadius: 14,
    backgroundColor: "rgba(17,20,24,0.56)",
  },
  coverEditPillText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
    color: "#FFFFFF",
  },
  fbIdentityBlock: {
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  avatarRowHeader: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 14,
  },
  fbAvatarOuter: {
    marginTop: -44,
    width: 90,
    height: 90,
    borderRadius: 45,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  avatarInner: {
    width: 78,
    height: 78,
    borderRadius: 39,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInit: {
    fontFamily: FONTS.displayBold,
    fontSize: 26,
  },
  avatarCamBadge: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  profileStatPills: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingBottom: 6,
  },
  profileStatBox: {
    alignItems: "center",
    gap: 2,
  },
  profileStatNum: {
    fontFamily: FONTS.displayBold,
    fontSize: 16,
  },
  profileStatLbl: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  profileStatSep: {
    width: StyleSheet.hairlineWidth,
    height: 20,
  },
  addBioPrompt: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
  },
  fbNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 10,
  },
  displayName: {
    fontFamily: FONTS.displayBold,
    fontSize: 19.5,
    letterSpacing: -0.35,
  },
  handleText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
    marginTop: 2,
  },
  fbBioText: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 20,
    marginTop: 7,
  },
  fbCtaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 14,
  },
  fbPrimaryBtn: {
    flex: 1.2,
    height: 40,
    borderRadius: 11,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 14,
  },
  fbSecondaryBtn: {
    flex: 1,
    height: 40,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 12,
  },
  fbIconSquareBtn: {
    width: 40,
    height: 40,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  fbBtnText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
  },
  sectionBand: {
    height: 6,
    width: "100%",
  },
  shopeeHub: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  shopeeHubHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  shopeeHubTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 14.5,
  },
  shopeeHubLink: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
  },
  shopeeOrderGrid: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  statusTile: {
    flex: 1,
    alignItems: "center",
    gap: 6,
    paddingVertical: 2,
  },
  statusIconWrap: {
    position: "relative",
    width: 42,
    height: 42,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  statusBadge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  statusBadgeText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10,
  },
  statusLabel: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11.5,
    textAlign: "center",
  },
  quickServicesStack: {
    gap: 8,
    marginTop: 2,
  },
  quickServicesRow: {
    flexDirection: "row",
    gap: 8,
  },
  quickHalfCard: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 11,
    paddingVertical: 11,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
  },
  sellerFullStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 11,
    paddingVertical: 11,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
  },
  quickCardIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  quickCardBody: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  quickCardTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13,
  },
  quickCardSub: {
    fontFamily: FONTS.body,
    fontSize: 11,
  },
  sellerStripRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  sellerStripAction: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
  },
  underlineTabRow: {
    flexDirection: "row",
    alignItems: "stretch",
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 6,
  },
  underlineTab: {
    flex: 1,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  underlineTabText: {
    fontSize: 13,
  },
  underlineIndicator: {
    position: "absolute",
    bottom: 0,
    left: 16,
    right: 16,
    height: 2.5,
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
  },
  galleryRow: {
    flexDirection: "row",
    gap: GALLERY_GAP,
    paddingHorizontal: 16,
    paddingTop: GALLERY_GAP,
  },
  galleryTile: {
    width: GALLERY_TILE,
    height: GALLERY_TILE,
    borderRadius: 12,
    overflow: "hidden",
  },
  galleryVideoTag: {
    position: "absolute",
    right: 6,
    top: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
  },
  etalaseWrap: {
    paddingHorizontal: 16,
    paddingTop: 12,
  },
});
