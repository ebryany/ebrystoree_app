import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
  type ViewToken,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { FlashList } from "@shopify/flash-list";
import { Hash, ImagePlus, X } from "lucide-react-native";
import {
  toSafeUiErrorMessage,
  type TerasNoteDTO,
  type TerasPostDTO,
} from "@ebrystore/shared";

import { apiRequest } from "../../services/api";
import { hapticTick } from "../../services/haptics";
import {
  applyEngageToPost,
  patchPostInTerasCaches,
  removePostFromTerasCaches,
  restoreTerasCaches,
  snapshotTerasCaches,
  useScreenFocused,
  type TerasEngageAction,
  type TerasFeedPage,
} from "../../services/terasUtils";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import { FONTS, RADIUS } from "../../theme/tokens";
import {
  EmptyState,
  ErrorState,
  ReelFullScreenSkeleton,
  ThreadFeedSkeleton,
} from "../../components/States";
import { AppUpdateBanner } from "../../components/AppUpdateBanner";
import { FACEBOOK_TABS, FacebookTopShell } from "../../components/FacebookTopShell";
import { TerasPostCard } from "../../components/TerasPostCard";
import { TerasStoryStripMobile } from "../../components/TerasStoryStripMobile";
import { CreatorsTabPane } from "../../components/CreatorsTabPane";
import { MarketplaceTabPane } from "../../components/MarketplaceTabPane";
import { SwipePager } from "../../components/SwipePager";
import { setActiveVisiblePostId } from "../../lib/feed-visibility";
import { FullScreenReelFeed, ReelsViewerModal } from "../../components/ReelPlayer";
import { TerasCommentsSheet } from "../../components/TerasCommentsSheet";
import { TerasPostMenuSheet, TerasShareSheet } from "../../components/TerasPostActionSheet";
import { TerasMediaLightbox, type TerasLightboxMedia } from "../../components/TerasMediaLightbox";
import { TerasNoteSheet } from "../../components/TerasNoteSheet";
import {
  completeActionPill,
  failActionPill,
  showToast,
  startActionPill,
} from "../../components/FeedbackHost";
import { NotificationsScreenContent } from "../notifications";
import { OwnProfilePane } from "./account";

type SocialFeedKind = "for_you" | "reels";

type NoteSheetState =
  | { open: false }
  | { open: true; mode: "view"; note: TerasNoteDTO }
  | { open: true; mode: "edit" };

interface FeedPaneProps {
  tabKey: SocialFeedKind;
  isActive: boolean;
  userId: string | null;
  userFullName?: string | null;
  userAvatarUrl?: string | null;
  activeTag: string | null;
  screenFocused: boolean;
  headerElement?: React.ReactElement | null;
  listRef?: React.RefObject<FlashList<TerasPostDTO> | null>;
  onPostsLoaded?: (posts: TerasPostDTO[]) => void;
  onRefreshExtras?: () => void;
  onOpenThread: (postId: string) => void;
  onEngage: (postId: string, action: TerasEngageAction) => void;
  onFollow: (authorId: string) => void;
  onSelectTag: (tag: string) => void;
  onDeletePost: (postId: string) => void;
  onExpandReel: (post: TerasPostDTO) => void;
  onOpenComments: (post: TerasPostDTO) => void;
  onOpenMenu: (post: TerasPostDTO) => void;
  onOpenShare: (post: TerasPostDTO) => void;
  onOpenMedia: (post: TerasPostDTO, index: number) => void;
}

const SocialFeedPane = React.memo(function SocialFeedPane({
  tabKey,
  isActive,
  userId,
  userFullName,
  userAvatarUrl,
  activeTag,
  screenFocused,
  headerElement,
  listRef,
  onPostsLoaded,
  onRefreshExtras,
  onOpenThread,
  onEngage,
  onFollow,
  onSelectTag,
  onDeletePost,
  onExpandReel,
  onOpenComments,
  onOpenMenu,
  onOpenShare,
  onOpenMedia,
}: FeedPaneProps) {
  const { colors } = useTheme();
  const [reelsBoxHeight, setReelsBoxHeight] = useState(560);

  const effectiveTag = tabKey === "for_you" ? activeTag : null;

  const feedQ = useInfiniteQuery({
    queryKey: ["teras-feed", tabKey, effectiveTag ?? "", "", userId] as const,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }): Promise<TerasFeedPage> => {
      const params = new URLSearchParams({ tab: tabKey });
      if (effectiveTag) params.set("tag", effectiveTag);
      if (pageParam) params.set("cursor", pageParam);
      const res = await apiRequest<TerasPostDTO[]>(`/v1/teras/feed?${params.toString()}`, {
        auth: Boolean(userId),
      });
      const nextCursor =
        typeof res.meta?.nextCursor === "string" && res.meta.nextCursor
          ? res.meta.nextCursor
          : null;
      return {
        items: Array.isArray(res.data) ? res.data : [],
        nextCursor,
      };
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: (prev) => prev,
  });

  const posts = useMemo(() => {
    const seen = new Set<string>();
    const merged: TerasPostDTO[] = [];
    for (const page of feedQ.data?.pages ?? []) {
      for (const item of page.items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        merged.push(item);
      }
    }
    return merged;
  }, [feedQ.data]);

  useEffect(() => {
    if (isActive) onPostsLoaded?.(posts);
  }, [isActive, onPostsLoaded, posts]);

  const reelsInFeed = useMemo(
    () => posts.filter((p) => p.postKind === "reel" || Boolean(p.videoUrl)),
    [posts],
  );

  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 55 }).current;
  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: Array<ViewToken> }) => {
      const first = viewableItems.find((v) => v.isViewable && v.item);
      setActiveVisiblePostId(first ? (first.item as TerasPostDTO).id : null);
    },
  ).current;

  const keyExtractor = useCallback((item: TerasPostDTO) => item.id, []);
  const getItemType = useCallback((item: TerasPostDTO) => {
    if (item.postKind === "reel" || item.videoUrl) return "reel";
    if (item.attachedProduct || item.attachedService) return "commerce";
    if ((item.media?.length ?? 0) > 0) return "media";
    return "text";
  }, []);

  const renderItem = useCallback(
    ({ item }: { item: TerasPostDTO }) => (
      <TerasPostCard
        item={item}
        currentUserId={userId}
        currentUserName={userFullName}
        currentUserAvatarUrl={userAvatarUrl}
        isVisible={screenFocused && isActive ? undefined : false}
        onOpenThread={onOpenThread}
        onEngage={onEngage}
        onFollow={onFollow}
        onSelectTag={onSelectTag}
        onDelete={onDeletePost}
        onExpandReel={onExpandReel}
        onOpenComments={onOpenComments}
        onOpenMenu={onOpenMenu}
        onOpenShare={onOpenShare}
        onOpenMedia={onOpenMedia}
      />
    ),
    [
      isActive,
      onDeletePost,
      onEngage,
      onExpandReel,
      onFollow,
      onOpenComments,
      onOpenMedia,
      onOpenMenu,
      onOpenShare,
      onOpenThread,
      onSelectTag,
      screenFocused,
      userAvatarUrl,
      userFullName,
      userId,
    ],
  );

  const handleEndReached = useCallback(() => {
    if (feedQ.hasNextPage && !feedQ.isFetchingNextPage) {
      void feedQ.fetchNextPage();
    }
  }, [feedQ]);

  if (tabKey === "reels") {
    return (
      <View
        style={{ flex: 1, backgroundColor: "#000000" }}
        onLayout={(e) => {
          const h = Math.round(e.nativeEvent.layout.height);
          if (h > 200 && Math.abs(h - reelsBoxHeight) > 8) setReelsBoxHeight(h);
        }}
      >
        {feedQ.isPending && reelsInFeed.length === 0 ? (
          <ReelFullScreenSkeleton height={reelsBoxHeight} />
        ) : reelsInFeed.length > 0 ? (
          <FullScreenReelFeed
            reels={reelsInFeed}
            containerHeight={reelsBoxHeight}
            isTabActive={isActive}
            currentUserId={userId}
            currentUserName={userFullName}
            currentUserAvatarUrl={userAvatarUrl}
            refreshing={feedQ.isRefetching && !feedQ.isFetchingNextPage}
            onRefresh={() => void feedQ.refetch()}
            onEngage={onEngage}
            onFollow={onFollow}
          />
        ) : (
          <View
            style={{
              flex: 1,
              justifyContent: "center",
              padding: 24,
              backgroundColor: colors.terasCanvas,
            }}
          >
            <EmptyState
              title="Belum ada Reels"
              description="Unggah video vertikal pendek untuk membagikan momen atau karya Anda."
              actionLabel="Unggah Reels"
              onAction={() => router.push("/modals/compose-thread?mode=reel" as never)}
            />
          </View>
        )}
      </View>
    );
  }

  return (
    <FlashList
      ref={listRef}
      data={posts}
      estimatedItemSize={280}
      drawDistance={800}
      keyExtractor={keyExtractor}
      getItemType={getItemType}
      onViewableItemsChanged={onViewableItemsChanged}
      viewabilityConfig={viewabilityConfig}
      onEndReached={handleEndReached}
      onEndReachedThreshold={0.5}
      contentContainerStyle={{ paddingBottom: 32 }}
      refreshControl={
        <RefreshControl
          refreshing={feedQ.isRefetching && !feedQ.isFetchingNextPage}
          onRefresh={() => {
            void feedQ.refetch();
            onRefreshExtras?.();
          }}
          tintColor={colors.brandInk}
          colors={[colors.brandInk]}
        />
      }
      ListHeaderComponent={headerElement ?? undefined}
      renderItem={renderItem}
      ListFooterComponent={
        feedQ.isFetchingNextPage ? (
          <View style={styles.footerLoader}>
            <ActivityIndicator size="small" color={colors.brandInk} />
            <Text style={[styles.footerText, { color: colors.mutedForeground }]}>
              Memuat kiriman...
            </Text>
          </View>
        ) : null
      }
      ListEmptyComponent={
        feedQ.isPending ? (
          <ThreadFeedSkeleton count={4} />
        ) : (
          <View style={styles.emptyWrap}>
            {feedQ.isError ? (
              <ErrorState title="Linimasa belum termuat" onRetry={() => void feedQ.refetch()} />
            ) : (
              <EmptyState
                title="Belum ada kiriman"
                description="Ketuk kotak status di atas untuk membagikan kiriman atau Story pertama Anda."
                actionLabel="Buat kiriman"
                onAction={() =>
                  router.push((userId ? "/modals/compose-thread" : "/(auth)/login") as never)
                }
              />
            )}
          </View>
        )
      }
    />
  );
});

const TAB_PARAM_INDEX: Record<string, number> = {
  feed: 0,
  kabar: 0,
  reels: 1,
  friends: 2,
  creators: 2,
  kreator: 2,
  marketplace: 3,
  market: 3,
  shop: 3,
  notifications: 4,
  notifikasi: 4,
  profile: 5,
  profil: 5,
};

/**
 * Super-App Shell Teras x Ebrystore (Kombinasi Facebook Social + Shopee Marketplace):
 * - Shell Atas Persis Facebook (`[☰] T Teras` | `[+] [🔍] [💬]` + 6 Ikon Tab Swipeable)
 * - Geser 60/120fps antar 6 Halaman:
 *   0: Kabar (Quick Compose Bar + Tall Facebook Story Cards + Feed)
 *   1: Reels (Video Vertikal Layar Penuh)
 *   2: Kreator (Facebook Friends / Kreator Sugesti & Mengikuti)
 *   3: Marketplace (Shopee 2-Kolom Produk Digital + Jasa + Toko + TerasPPOB)
 *   4: Notifikasi (Facebook Activity List dengan badge ikon tersemat)
 *   5: Profil (Facebook Profile + Shopee Pesanan Saya & Dompet Saya Strip)
 */
export default function TerasScreen() {
  const { colors, isDark } = useTheme();
  const params = useLocalSearchParams<{ tab?: string }>();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const queryClient = useQueryClient();
  const screenFocused = useScreenFocused();
  const feedListRef = useRef<FlashList<TerasPostDTO>>(null);

  const initialTabIdx = params.tab ? (TAB_PARAM_INDEX[params.tab.toLowerCase()] ?? 0) : 0;
  const [tabIndex, setTabIndex] = useState(initialTabIdx);
  const swipeProgress = useRef(new Animated.Value(initialTabIdx)).current;

  useEffect(() => {
    if (!params.tab) return;
    const target = TAB_PARAM_INDEX[params.tab.toLowerCase()];
    if (typeof target === "number") {
      setTabIndex(target);
    }
    // Kosongkan param ?tab setelah dikonsumsi supaya swipe & klik tab lain tidak terkunci di tab awal
    try {
      router.setParams({ tab: undefined as unknown as string });
    } catch {
      // Abaikan bila route belum siap menerima setParams
    }
  }, [params.tab]);

  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [activePosts, setActivePosts] = useState<TerasPostDTO[]>([]);
  const [expandedReelId, setExpandedReelId] = useState<string | null>(null);

  const [commentsPostId, setCommentsPostId] = useState<string | null>(null);
  const [menuPostId, setMenuPostId] = useState<string | null>(null);
  const [sharePostId, setSharePostId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{
    post: TerasPostDTO;
    media: TerasLightboxMedia[];
    index: number;
  } | null>(null);
  const [noteSheet, setNoteSheet] = useState<NoteSheetState>({ open: false });

  const notesQ = useQuery({
    queryKey: ["teras-notes", userId],
    queryFn: async () =>
      (await apiRequest<TerasNoteDTO[]>("/v1/teras/notes", { auth: Boolean(userId) })).data,
    staleTime: 30_000,
  });

  const notes = notesQ.data ?? [];
  const myNote = useMemo(() => notes.find((n) => n.isMine) ?? null, [notes]);
  const communityNotes = useMemo(() => notes.filter((n) => !n.isMine), [notes]);

  const engageMut = useMutation({
    mutationFn: async ({
      postId,
      action,
    }: {
      postId: string;
      action: TerasEngageAction;
    }) => {
      if (!userId) {
        showToast({
          title: "Masuk diperlukan",
          message: "Masuk ke akun Anda untuk menyukai atau menyimpan kiriman.",
          kind: "info",
        });
        router.push("/(auth)/login");
        return null;
      }
      return apiRequest<{ active: boolean }>(`/v1/teras/posts/${postId}/engage`, {
        method: "POST",
        body: { action },
      });
    },
    onMutate: async ({ postId, action }) => {
      if (!userId) return undefined;
      await queryClient.cancelQueries({ queryKey: ["teras-feed"] });
      const snapshot = snapshotTerasCaches(queryClient);
      patchPostInTerasCaches(queryClient, postId, (p) => applyEngageToPost(p, action));
      return { snapshot };
    },
    onSuccess: (res, vars) => {
      if (!res) return;
      const active = Boolean(res.data?.active);
      if (vars.action === "bookmark") {
        completeActionPill(null, active ? "Tersimpan" : "Dihapus dari simpanan");
      } else if (vars.action === "repost") {
        completeActionPill(null, active ? "Di-repost" : "Repost dibatalkan");
      }
    },
    onError: (err, _vars, ctx) => {
      restoreTerasCaches(queryClient, ctx?.snapshot);
      failActionPill(null, toSafeUiErrorMessage(err));
    },
  });

  const followMut = useMutation({
    mutationFn: async (targetId: string) => {
      if (!userId) {
        router.push("/(auth)/login");
        return null;
      }
      const pillId = startActionPill("Memperbarui ikuti...");
      try {
        const res = await apiRequest<{ following: boolean }>(
          `/v1/teras/users/${targetId}/follow`,
          { method: "POST" },
        );
        return { ...res.data, pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res) => {
      if (!res) return;
      completeActionPill(
        res.pillId,
        res.following ? "Sekarang mengikuti" : "Berhenti mengikuti",
      );
      void queryClient.invalidateQueries({ queryKey: ["teras-feed"] });
      void queryClient.invalidateQueries({ queryKey: ["teras-creators-tab"] });
    },
  });

  const saveNoteMut = useMutation({
    mutationFn: async ({ body, mood }: { body: string; mood: string | null }) => {
      if (!userId) {
        router.push("/(auth)/login");
        return null;
      }
      const pillId = startActionPill("Menyimpan catatan...");
      try {
        await apiRequest("/v1/teras/notes", {
          method: "POST",
          body: { body: body.trim(), mood },
        });
        return { pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res) => {
      if (!res) return;
      setNoteSheet({ open: false });
      completeActionPill(res.pillId, "Catatan aktif 24 jam");
      void notesQ.refetch();
    },
  });

  const deleteNoteMut = useMutation({
    mutationFn: async () => {
      const pillId = startActionPill("Menghapus catatan...");
      try {
        await apiRequest("/v1/teras/notes", { method: "DELETE" });
        return { pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res) => {
      setNoteSheet({ open: false });
      completeActionPill(res.pillId, "Catatan dihapus");
      void notesQ.refetch();
    },
  });

  const deletePostMut = useMutation({
    mutationFn: async (postId: string) => {
      const pillId = startActionPill("Menghapus kiriman...");
      try {
        await apiRequest(`/v1/teras/posts/${postId}`, { method: "DELETE" });
        return { pillId, postId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res) => {
      removePostFromTerasCaches(queryClient, res.postId);
      completeActionPill(res.pillId, "Kiriman dihapus");
    },
  });

  const handleOpenThread = useCallback((postId: string) => {
    router.push(`/thread/${postId}`);
  }, []);

  const handleEngage = useCallback(
    (postId: string, action: TerasEngageAction) => {
      engageMut.mutate({ postId, action });
    },
    [engageMut],
  );

  const handleFollow = useCallback(
    (authorId: string) => {
      followMut.mutate(authorId);
    },
    [followMut],
  );

  const handleSelectTag = useCallback((t: string) => {
    hapticTick();
    setActiveTag(t);
    setTabIndex(0);
  }, []);

  const handleDeletePost = useCallback(
    (postId: string) => {
      deletePostMut.mutate(postId);
    },
    [deletePostMut],
  );

  const handlePressMyNote = useCallback(() => {
    hapticTick();
    if (!userId) {
      router.push("/(auth)/login");
      return;
    }
    if (myNote) setNoteSheet({ open: true, mode: "view", note: myNote });
    else setNoteSheet({ open: true, mode: "edit" });
  }, [myNote, userId]);

  const handlePressCommunityNote = useCallback((note: TerasNoteDTO) => {
    hapticTick();
    setNoteSheet({ open: true, mode: "view", note });
  }, []);

  const handleBrandPress = useCallback(() => {
    setTabIndex(0);
    feedListRef.current?.scrollToOffset({ offset: 0, animated: true });
    void queryClient.invalidateQueries({ queryKey: ["teras-feed", "for_you"] });
    void queryClient.invalidateQueries({ queryKey: ["teras-stories"] });
  }, [queryClient]);

  const handleRefreshExtras = useCallback(() => {
    void notesQ.refetch();
    void queryClient.invalidateQueries({ queryKey: ["teras-stories"] });
  }, [notesQ, queryClient]);

  const handleExpandReel = useCallback((post: TerasPostDTO) => {
    setExpandedReelId(post.id);
  }, []);

  const handleOpenComments = useCallback((post: TerasPostDTO) => {
    setCommentsPostId(post.id);
  }, []);

  const handleOpenMenu = useCallback((post: TerasPostDTO) => {
    setMenuPostId(post.id);
  }, []);

  const handleOpenShare = useCallback((post: TerasPostDTO) => {
    setSharePostId(post.id);
  }, []);

  const handleOpenMedia = useCallback((post: TerasPostDTO, index: number) => {
    if (!post.media || post.media.length === 0) return;
    setLightbox({
      post,
      media: post.media.map((m) => ({ url: m.url, alt: m.alt ?? undefined })),
      index,
    });
  }, []);

  const bandBg = isDark ? "#000000" : "#F0F2F5";
  const userAvatar = bootstrap?.user.avatarUrl ?? null;
  const userInitial = ((bootstrap?.user.fullName ?? "T").trim()[0] ?? "T").toUpperCase();

  // Header Kabar ala Facebook (`#22` / `#44`): Bilah "Apa yang Anda pikirkan?" + Kartu Story Vertikal
  const kabarHeader = useMemo(
    () => (
      <View style={{ backgroundColor: colors.terasCanvas }}>
        <View style={[styles.composeRow, { backgroundColor: colors.terasCanvas }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Buka profil saya"
            onPress={() => {
              hapticTick();
              setTabIndex(5);
            }}
            style={[
              styles.composeAvatar,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            {userAvatar ? (
              <Image
                source={{ uri: userAvatar }}
                style={styles.fillImg}
                contentFit="cover"
                cachePolicy="memory-disk"
              />
            ) : (
              <Text style={[styles.composeInit, { color: colors.foreground }]}>{userInitial}</Text>
            )}
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tulis kiriman baru"
            onPress={() => {
              hapticTick();
              router.push((userId ? "/modals/compose-thread" : "/(auth)/login") as never);
            }}
            style={({ pressed }) => [
              styles.composePill,
              {
                borderColor: colors.borderStrong,
                backgroundColor: pressed ? colors.surface : colors.terasCanvas,
              },
            ]}
          >
            <Text style={[styles.composePlaceholder, { color: colors.mutedForeground }]} numberOfLines={1}>
              Apa yang Anda pikirkan?
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Unggah foto atau cerita"
            onPress={() => {
              hapticTick();
              router.push(
                (userId ? "/modals/compose-thread?mode=story" : "/(auth)/login") as never,
              );
            }}
            style={({ pressed }) => [styles.composePhotoBtn, pressed && { opacity: 0.65 }]}
          >
            <ImagePlus size={22} color={colors.brandInk} strokeWidth={2} />
          </Pressable>
        </View>

        <View style={[styles.sectionBand, { backgroundColor: bandBg }]} />

        <TerasStoryStripMobile
          communityNotes={communityNotes}
          myNote={myNote}
          onOpenMyNote={handlePressMyNote}
          onOpenCommunityNote={handlePressCommunityNote}
        />

        <View style={[styles.sectionBand, { backgroundColor: bandBg }]} />
      </View>
    ),
    [
      bandBg,
      colors,
      communityNotes,
      handlePressCommunityNote,
      handlePressMyNote,
      myNote,
      userAvatar,
      userId,
      userInitial,
    ],
  );

  const commentsPost = useMemo(
    () => (commentsPostId ? (activePosts.find((p) => p.id === commentsPostId) ?? null) : null),
    [commentsPostId, activePosts],
  );
  const menuPost = useMemo(
    () => (menuPostId ? (activePosts.find((p) => p.id === menuPostId) ?? null) : null),
    [menuPostId, activePosts],
  );
  const sharePost = useMemo(
    () => (sharePostId ? (activePosts.find((p) => p.id === sharePostId) ?? null) : null),
    [sharePostId, activePosts],
  );
  const reelsInActivePosts = useMemo(
    () => activePosts.filter((p) => p.postKind === "reel" || Boolean(p.videoUrl)),
    [activePosts],
  );

  const handleSelectTabIndex = useCallback((idx: number) => {
    setTabIndex(idx);
  }, []);

  const renderSwipePage = useCallback(
    (pageIdx: number, _pageW: number, isActive: boolean) => {
      if (pageIdx === 0) {
        return (
          <SocialFeedPane
            tabKey="for_you"
            isActive={isActive}
            userId={userId}
            userFullName={bootstrap?.user.fullName}
            userAvatarUrl={bootstrap?.user.avatarUrl}
            activeTag={activeTag}
            screenFocused={screenFocused}
            headerElement={kabarHeader}
            listRef={feedListRef}
            onPostsLoaded={setActivePosts}
            onRefreshExtras={handleRefreshExtras}
            onOpenThread={handleOpenThread}
            onEngage={handleEngage}
            onFollow={handleFollow}
            onSelectTag={handleSelectTag}
            onDeletePost={handleDeletePost}
            onExpandReel={handleExpandReel}
            onOpenComments={handleOpenComments}
            onOpenMenu={handleOpenMenu}
            onOpenShare={handleOpenShare}
            onOpenMedia={handleOpenMedia}
          />
        );
      }

      if (pageIdx === 1) {
        return (
          <SocialFeedPane
            tabKey="reels"
            isActive={isActive}
            userId={userId}
            userFullName={bootstrap?.user.fullName}
            userAvatarUrl={bootstrap?.user.avatarUrl}
            activeTag={null}
            screenFocused={screenFocused}
            onPostsLoaded={setActivePosts}
            onOpenThread={handleOpenThread}
            onEngage={handleEngage}
            onFollow={handleFollow}
            onSelectTag={handleSelectTag}
            onDeletePost={handleDeletePost}
            onExpandReel={handleExpandReel}
            onOpenComments={handleOpenComments}
            onOpenMenu={handleOpenMenu}
            onOpenShare={handleOpenShare}
            onOpenMedia={handleOpenMedia}
          />
        );
      }

      if (pageIdx === 2) {
        return <CreatorsTabPane isActive={isActive} />;
      }

      if (pageIdx === 3) {
        return <MarketplaceTabPane isActive={isActive} />;
      }

      if (pageIdx === 4) {
        return <NotificationsScreenContent embedded />;
      }

      return <OwnProfilePane embedded />;
    },
    [
      activeTag,
      bootstrap?.user.avatarUrl,
      bootstrap?.user.fullName,
      handleDeletePost,
      handleEngage,
      handleExpandReel,
      handleFollow,
      handleOpenComments,
      handleOpenMedia,
      handleOpenMenu,
      handleOpenShare,
      handleOpenThread,
      handleRefreshExtras,
      handleSelectTag,
      kabarHeader,
      screenFocused,
      userId,
    ],
  );

  return (
    <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <FacebookTopShell
        activeIndex={tabIndex}
        progress={swipeProgress}
        onSelectTab={handleSelectTabIndex}
        onBrandPress={handleBrandPress}
      />
      <AppUpdateBanner />

      {activeTag && tabIndex === 0 ? (
        <View
          style={[
            styles.activeTagBar,
            { borderBottomColor: colors.border, backgroundColor: colors.surface },
          ]}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Hash size={13} color={colors.brandInk} />
            <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 13, color: colors.brandInk }}>
              #{activeTag}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Hapus filter tagar"
            hitSlop={8}
            onPress={() => setActiveTag(null)}
            style={{ padding: 4 }}
          >
            <X size={15} color={colors.mutedForeground} />
          </Pressable>
        </View>
      ) : null}

      {/* SwipePager 6-Halaman 60/120fps: Kabar ⇄ Reels ⇄ Kreator ⇄ Marketplace ⇄ Notifikasi ⇄ Profil */}
      <SwipePager
        pageCount={FACEBOOK_TABS.length}
        index={tabIndex}
        onIndexChange={(next) => {
          hapticTick();
          setTabIndex(next);
        }}
        progress={swipeProgress}
        renderPage={renderSwipePage}
      />

      {/* Native Social Sheets & Viewers */}
      <TerasCommentsSheet
        visible={Boolean(commentsPost)}
        post={commentsPost}
        currentUserId={userId}
        currentUserName={bootstrap?.user.fullName}
        currentUserAvatarUrl={bootstrap?.user.avatarUrl}
        onClose={() => setCommentsPostId(null)}
      />

      <TerasPostMenuSheet
        visible={Boolean(menuPost)}
        post={menuPost}
        currentUserId={userId}
        onClose={() => setMenuPostId(null)}
        onEngage={handleEngage}
        onFollow={handleFollow}
        onDelete={handleDeletePost}
      />

      <TerasShareSheet
        visible={Boolean(sharePost)}
        post={sharePost}
        onClose={() => setSharePostId(null)}
        onEngage={userId ? handleEngage : undefined}
      />

      <TerasMediaLightbox
        visible={Boolean(lightbox)}
        media={lightbox?.media ?? []}
        initialIndex={lightbox?.index ?? 0}
        onClose={() => setLightbox(null)}
        onShare={() => {
          if (lightbox?.post) {
            const p = lightbox.post;
            setLightbox(null);
            setSharePostId(p.id);
          }
        }}
      />

      <TerasNoteSheet
        visible={noteSheet.open}
        mode={noteSheet.open ? noteSheet.mode : "view"}
        note={noteSheet.open && noteSheet.mode === "view" ? noteSheet.note : null}
        myNote={myNote}
        storeSlug={null}
        saving={saveNoteMut.isPending}
        deleting={deleteNoteMut.isPending}
        onClose={() => setNoteSheet({ open: false })}
        onEdit={() => setNoteSheet({ open: true, mode: "edit" })}
        onSave={(body, mood) => saveNoteMut.mutate({ body, mood })}
        onDelete={() => deleteNoteMut.mutate()}
      />

      <ReelsViewerModal
        visible={Boolean(expandedReelId)}
        reels={reelsInActivePosts}
        initialPostId={expandedReelId}
        currentUserId={userId}
        currentUserName={bootstrap?.user.fullName}
        currentUserAvatarUrl={bootstrap?.user.avatarUrl}
        onClose={() => setExpandedReelId(null)}
        onEngage={handleEngage}
        onFollow={handleFollow}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  composeRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 10,
  },
  composeAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  fillImg: {
    width: "100%",
    height: "100%",
  },
  composeInit: {
    fontFamily: FONTS.displayBold,
    fontSize: 15,
  },
  composePill: {
    flex: 1,
    height: 38,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    paddingHorizontal: 15,
    justifyContent: "center",
  },
  composePlaceholder: {
    fontFamily: FONTS.body,
    fontSize: 14,
  },
  composePhotoBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionBand: {
    height: 6,
    width: "100%",
  },
  activeTagBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  footerLoader: {
    paddingVertical: 18,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  footerText: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
  },
  emptyWrap: {
    padding: 24,
  },
});
