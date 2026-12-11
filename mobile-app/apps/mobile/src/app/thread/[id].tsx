import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FlashList } from "@shopify/flash-list";
import { Image } from "expo-image";
import { ArrowLeft, SendHorizontal, Share2 } from "lucide-react-native";
import { toSafeUiErrorMessage, type TerasPostDTO } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { hapticLight, hapticTick } from "../../services/haptics";
import {
  applyEngageToPost,
  patchPostInTerasCaches,
  removePostFromTerasCaches,
  restoreTerasCaches,
  snapshotTerasCaches,
  useScreenFocused,
  type TerasEngageAction,
} from "../../services/terasUtils";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { TerasPostCard } from "../../components/TerasPostCard";
import { ReelsViewerModal } from "../../components/ReelPlayer";
import { TerasPostMenuSheet, TerasShareSheet } from "../../components/TerasPostActionSheet";
import { TerasMediaLightbox, type TerasLightboxMedia } from "../../components/TerasMediaLightbox";
import { EmptyState, ErrorState, ThreadFeedSkeleton } from "../../components/States";
import {
  completeActionPill,
  failActionPill,
  startActionPill,
} from "../../components/FeedbackHost";

interface ThreadDetailResponse {
  post: TerasPostDTO;
  replies: TerasPostDTO[];
}

export default function ThreadDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const screenFocused = useScreenFocused();

  const [replyDraft, setReplyDraft] = useState("");
  const [menuPostId, setMenuPostId] = useState<string | null>(null);
  const [sharePostId, setSharePostId] = useState<string | null>(null);
  const [expandedReelId, setExpandedReelId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{
    post: TerasPostDTO;
    media: TerasLightboxMedia[];
    index: number;
  } | null>(null);

  const monoFg = colors.foreground;
  const monoMuted = colors.mutedForeground;
  const monoBorder = colors.border;

  const threadQ = useQuery({
    queryKey: ["teras-thread", id, userId],
    queryFn: async () =>
      (await apiRequest<ThreadDetailResponse>(`/v1/teras/posts/${id}`)).data,
    enabled: Boolean(id),
  });

  const engageMut = useMutation({
    mutationFn: async ({
      postId,
      action,
    }: {
      postId: string;
      action: TerasEngageAction;
    }) => {
      if (!userId) {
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
      await queryClient.cancelQueries({ queryKey: ["teras-thread", id, userId] });
      const snapshot = snapshotTerasCaches(queryClient);
      patchPostInTerasCaches(queryClient, postId, (p) => applyEngageToPost(p, action));
      return { snapshot };
    },
    onSuccess: (res, vars) => {
      if (!res) return;
      const active = Boolean(res.data?.active);
      if (vars.action === "bookmark") {
        completeActionPill(null, active ? "Tersimpan di markah" : "Dihapus dari markah");
      } else if (vars.action === "repost") {
        completeActionPill(null, active ? "Utas di-repost" : "Repost dibatalkan");
      }
    },
    onError: (err, _vars, ctx) => {
      restoreTerasCaches(queryClient, ctx?.snapshot);
      failActionPill(null, toSafeUiErrorMessage(err));
    },
  });

  const followMut = useMutation({
    mutationFn: async (authorId: string) => {
      if (!userId) {
        router.push("/(auth)/login");
        return null;
      }
      const pillId = startActionPill("Memperbarui ikuti...");
      try {
        const res = await apiRequest<{ following: boolean }>(`/v1/teras/users/${authorId}/follow`, {
          method: "POST",
        });
        return { ...res.data, pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res) => {
      if (!res) return;
      completeActionPill(res.pillId, res.following ? "Sekarang mengikuti" : "Berhenti mengikuti");
      void threadQ.refetch();
      void queryClient.invalidateQueries({ queryKey: ["teras-feed"] });
    },
  });

  const replyMut = useMutation({
    mutationFn: async () => {
      if (!userId) {
        router.push("/(auth)/login");
        return null;
      }
      const cleaned = replyDraft.trim();
      if (!cleaned) return null;
      const pillId = startActionPill("Mengirim balasan...");
      try {
        const data = (
          await apiRequest<{ id: string; body: string; created_at: string; post?: TerasPostDTO | null }>(
            "/v1/teras/posts",
            {
              method: "POST",
              body: { body: cleaned, parentId: id },
            },
          )
        ).data;
        return { data, pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res) => {
      if (!res) return;
      hapticLight();
      setReplyDraft("");
      completeActionPill(res.pillId, "Balasan terkirim");
      void threadQ.refetch();
      if (id) {
        patchPostInTerasCaches(queryClient, id, (p) => ({
          ...p,
          repliesCount: p.repliesCount + 1,
        }));
      }
      void queryClient.invalidateQueries({ queryKey: ["teras-inline-replies", id] });
    },
  });

  const deleteMut = useMutation({
    mutationFn: async (postId: string) => {
      const pillId = startActionPill("Menghapus utas...");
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
      completeActionPill(res.pillId, "Utas dihapus");
      if (res.postId === id) {
        if (router.canGoBack()) router.back();
        else router.replace("/(buyer)/teras");
      } else {
        void threadQ.refetch();
      }
    },
  });

  const post = threadQ.data?.post ?? null;
  const replies = useMemo(() => threadQ.data?.replies ?? [], [threadQ.data?.replies]);

  const allPosts = useMemo(
    () => (post ? [post, ...replies] : replies),
    [post, replies],
  );
  const reelsInThread = useMemo(
    () => allPosts.filter((p) => p.postKind === "reel" || Boolean(p.videoUrl)),
    [allPosts],
  );

  const menuPost = useMemo(
    () => (menuPostId ? (allPosts.find((p) => p.id === menuPostId) ?? null) : null),
    [allPosts, menuPostId],
  );
  const sharePost = useMemo(
    () => (sharePostId ? (allPosts.find((p) => p.id === sharePostId) ?? null) : null),
    [allPosts, sharePostId],
  );

  const handleBack = useCallback(() => {
    hapticTick();
    if (router.canGoBack()) router.back();
    else router.replace("/(buyer)/teras");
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

  const handleDelete = useCallback(
    (postId: string) => {
      deleteMut.mutate(postId);
    },
    [deleteMut],
  );

  const handleSelectTag = useCallback((tag: string) => {
    hapticTick();
    router.push(`/modals/omni-search?q=${encodeURIComponent(`#${tag}`)}` as never);
  }, []);

  const handleExpandReel = useCallback((item: TerasPostDTO) => {
    setExpandedReelId(item.id);
  }, []);

  const handleOpenMenu = useCallback((item: TerasPostDTO) => {
    setMenuPostId(item.id);
  }, []);

  const handleOpenShare = useCallback((item: TerasPostDTO) => {
    setSharePostId(item.id);
  }, []);

  const handleOpenMedia = useCallback((item: TerasPostDTO, index: number) => {
    if (!item.media || item.media.length === 0) return;
    setLightbox({
      post: item,
      media: item.media.map((m) => ({ url: m.url, alt: m.alt ?? undefined })),
      index,
    });
  }, []);

  const handleOpenThread = useCallback((postId: string) => {
    if (postId === id) return;
    router.push(`/thread/${postId}`);
  }, [id]);

  const keyExtractor = useCallback((item: TerasPostDTO) => item.id, []);

  const renderReplyItem = useCallback(
    ({ item }: { item: TerasPostDTO }) => (
      <TerasPostCard
        item={item}
        currentUserId={userId}
        currentUserName={bootstrap?.user.fullName}
        currentUserAvatarUrl={bootstrap?.user.avatarUrl}
        isVisible={screenFocused}
        onOpenThread={handleOpenThread}
        onEngage={handleEngage}
        onFollow={handleFollow}
        onDelete={handleDelete}
        onSelectTag={handleSelectTag}
        onExpandReel={handleExpandReel}
        onOpenMenu={handleOpenMenu}
        onOpenShare={handleOpenShare}
        onOpenMedia={handleOpenMedia}
      />
    ),
    [
      bootstrap?.user.avatarUrl,
      bootstrap?.user.fullName,
      handleDelete,
      handleEngage,
      handleExpandReel,
      handleFollow,
      handleOpenMedia,
      handleOpenMenu,
      handleOpenShare,
      handleOpenThread,
      handleSelectTag,
      screenFocused,
      userId,
    ],
  );

  const listHeader = useMemo(() => {
    if (!post) return null;
    return (
      <View>
        <TerasPostCard
          item={post}
          currentUserId={userId}
          currentUserName={bootstrap?.user.fullName}
          currentUserAvatarUrl={bootstrap?.user.avatarUrl}
          large
          isVisible={screenFocused}
          onEngage={handleEngage}
          onFollow={handleFollow}
          onDelete={handleDelete}
          onSelectTag={handleSelectTag}
          onExpandReel={handleExpandReel}
          onOpenMenu={handleOpenMenu}
          onOpenShare={handleOpenShare}
          onOpenMedia={handleOpenMedia}
        />

        <View style={[styles.repliesHeader, { borderBottomColor: monoBorder }]}>
          <Text
            style={[
              styles.repliesTitle,
              { color: monoMuted, fontSize: 11.5, letterSpacing: 0.7 },
            ]}
          >
            KOMENTAR ({replies.length})
          </Text>
          <Text style={[styles.repliesCount, { color: colors.brandInk, fontFamily: FONTS.bodySemi }]}>
            Terbaru
          </Text>
        </View>
      </View>
    );
  }, [
    bootstrap?.user.avatarUrl,
    bootstrap?.user.fullName,
    handleDelete,
    handleEngage,
    handleExpandReel,
    handleFollow,
    handleOpenMedia,
    handleOpenMenu,
    handleOpenShare,
    handleSelectTag,
    monoBorder,
    monoFg,
    monoMuted,
    post,
    replies.length,
    screenFocused,
    userId,
  ]);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1 }}
      >
        <View
          style={[
            styles.header,
            { borderBottomColor: monoBorder, backgroundColor: colors.terasCanvas },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Kembali"
            onPress={handleBack}
            style={styles.headerBtn}
          >
            <ArrowLeft size={21} color={monoFg} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: monoFg, fontSize: 13.5, letterSpacing: 0.8 }]}>
            DETAIL KIRIMAN
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Bagikan utas"
            disabled={!post}
            onPress={() => {
              if (!post) return;
              hapticTick();
              setSharePostId(post.id);
            }}
            style={[styles.headerBtn, !post && { opacity: 0.4 }]}
          >
            <Share2 size={18} color={monoFg} />
          </Pressable>
        </View>

        {threadQ.isPending ? (
          <View style={{ flex: 1 }}>
            <ThreadFeedSkeleton count={2} />
          </View>
        ) : threadQ.isError || !post ? (
          <View style={{ flex: 1, padding: SPACING.block }}>
            <ErrorState title="Utas tidak ditemukan" onRetry={() => void threadQ.refetch()} />
          </View>
        ) : (
          <FlashList
            data={replies}
            keyExtractor={keyExtractor}
            estimatedItemSize={190}
            renderItem={renderReplyItem}
            ListHeaderComponent={listHeader}
            contentContainerStyle={{ paddingBottom: 28 }}
            refreshControl={
              <RefreshControl
                refreshing={threadQ.isRefetching}
                onRefresh={() => void threadQ.refetch()}
                tintColor={monoFg}
              />
            }
            ListEmptyComponent={
              <View style={{ padding: SPACING.block }}>
                <EmptyState
                  title="Belum ada balasan"
                  description="Tulis balasan pertama di kolom bawah layar."
                />
              </View>
            }
          />
        )}

        {post ? (
          <View
            style={[
              styles.composerBar,
              { backgroundColor: colors.terasCanvas, borderTopColor: monoBorder },
            ]}
          >
            {userId ? (
              <>
                <View
                  style={[
                    styles.userMiniAvatar,
                    { backgroundColor: colors.terasComposeBg, borderColor: monoBorder },
                  ]}
                >
                  {bootstrap?.user.avatarUrl ? (
                    <Image
                      source={{ uri: bootstrap.user.avatarUrl }}
                      style={{ width: "100%", height: "100%" }}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <Text style={{ fontFamily: FONTS.bodyBold, fontSize: 12, color: monoFg }}>
                      {(bootstrap?.user.fullName?.[0] ?? "E").toUpperCase()}
                    </Text>
                  )}
                </View>
                <View
                  style={[
                    styles.inputPill,
                    { backgroundColor: colors.surface, borderColor: colors.borderStrong },
                  ]}
                >
                  <TextInput
                    value={replyDraft}
                    onChangeText={setReplyDraft}
                    placeholder={`Balas ${post.authorHandle ? `@${post.authorHandle}` : post.authorName}...`}
                    placeholderTextColor={monoMuted}
                    multiline
                    maxLength={1000}
                    style={[styles.input, { color: monoFg }]}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Kirim balasan"
                    hitSlop={6}
                    disabled={!replyDraft.trim() || replyMut.isPending}
                    onPress={() => replyMut.mutate()}
                    style={[
                      styles.sendBtn,
                      {
                        backgroundColor: colors.brandInk,
                        opacity: !replyDraft.trim() || replyMut.isPending ? 0.35 : 1,
                      },
                    ]}
                  >
                    {replyMut.isPending ? (
                      <ActivityIndicator size="small" color={colors.brandInkForeground} />
                    ) : (
                      <SendHorizontal
                        size={15}
                        color={colors.brandInkForeground}
                        strokeWidth={2.2}
                      />
                    )}
                  </Pressable>
                </View>
              </>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Masuk untuk membalas utas"
                onPress={() => router.push("/(auth)/login")}
                style={[styles.guestReplyBtn, { backgroundColor: colors.brandInk }]}
              >
                <Text
                  style={{
                    fontFamily: FONTS.bodySemi,
                    fontSize: 13.5,
                    color: colors.brandInkForeground,
                  }}
                >
                  Masuk untuk membalas utas
                </Text>
              </Pressable>
            )}
          </View>
        ) : null}
      </KeyboardAvoidingView>

      <TerasPostMenuSheet
        visible={Boolean(menuPost)}
        post={menuPost}
        currentUserId={userId}
        onClose={() => setMenuPostId(null)}
        onEngage={handleEngage}
        onFollow={handleFollow}
        onDelete={handleDelete}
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

      <ReelsViewerModal
        visible={Boolean(expandedReelId)}
        reels={reelsInThread}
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
  safe: { flex: 1 },
  header: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerBtn: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: RADIUS.full,
  },
  headerTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 16.5,
  },
  repliesHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  repliesTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14,
  },
  repliesCount: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
  },
  composerBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  userMiniAvatar: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  inputPill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 22,
    paddingLeft: 14,
    paddingRight: 5,
    paddingVertical: 4,
    minHeight: 44,
  },
  input: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 14,
    maxHeight: 96,
    paddingVertical: 4,
  },
  sendBtn: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  guestReplyBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
});
