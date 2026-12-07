import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { ArrowLeft, SendHorizontal, Share2 } from "lucide-react-native";
import { toSafeUiErrorMessage, type TerasPostDTO } from "@ebrystore/shared";
import { apiRequest } from "../../services/api";
import { useTheme } from "../../theme/ThemeProvider";
import { useSessionStore } from "../../store/sessionStore";
import { FONTS, RADIUS, SPACING, TYPOGRAPHY } from "../../theme/tokens";
import { TerasPostCard } from "../../components/TerasPostCard";
import { EmptyState, ErrorState, ThreadFeedSkeleton } from "../../components/States";
import {
  appAlert,
  completeActionPill,
  failActionPill,
  showToast,
  startActionPill,
} from "../../components/FeedbackHost";

interface ThreadDetailResponse {
  post: TerasPostDTO;
  replies: TerasPostDTO[];
}

/**
 * Halaman Detail Utas Teras bergaya Meta Threads:
 * - Header bersih: Back | Utas | Bagikan
 * - Utas utama berskala hero + daftar balasan berurutan
 * - Footer balas cepat ber-avatar user + pill input + tombol kirim monokrom.
 */
export default function ThreadDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const userId = useSessionStore((s) => s.userId);
  const bootstrap = useSessionStore((s) => s.bootstrap);
  const [replyDraft, setReplyDraft] = useState("");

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
      action: "like" | "bookmark" | "repost";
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
    onSuccess: (res, vars) => {
      if (res) {
        const active = Boolean(res.data?.active);
        if (vars.action === "bookmark") {
          completeActionPill(null, active ? "Tersimpan di markah" : "Dihapus dari markah");
        } else if (vars.action === "repost") {
          completeActionPill(null, active ? "Utas di-repost" : "Repost dibatalkan");
        }
      }
      void threadQ.refetch();
      void queryClient.invalidateQueries({ queryKey: ["teras-feed"] });
    },
    onError: (err) => failActionPill(null, toSafeUiErrorMessage(err)),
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
      setReplyDraft("");
      completeActionPill(res.pillId, "Balasan terkirim");
      void threadQ.refetch();
      void queryClient.invalidateQueries({ queryKey: ["teras-feed"] });
      void queryClient.invalidateQueries({ queryKey: ["teras-inline-replies", id] });
    },
  });

  const deleteMut = useMutation({
    mutationFn: async (postId: string) => {
      const pillId = startActionPill("Menghapus utas...");
      try {
        await apiRequest(`/v1/teras/posts/${postId}`, { method: "DELETE" });
        return { pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (res, deletedId) => {
      completeActionPill(res.pillId, "Utas dihapus");
      void queryClient.invalidateQueries({ queryKey: ["teras-feed"] });
      if (deletedId === id) router.back();
      else void threadQ.refetch();
    },
  });

  const post = threadQ.data?.post ?? null;
  const replies = threadQ.data?.replies ?? [];

  const handleShareThread = useCallback(async () => {
    if (!post) return;
    const url = `https://app.ebrystore.my.id/dashboard/thread/${post.id}`;
    try {
      await Share.share({
        message: `${post.authorName} di Teras: "${post.body.slice(0, 120)}" ${url}`,
        url,
      });
    } catch {
      // Pengguna membatalkan
    }
  }, [post]);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.terasCanvas }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <View
          style={[
            styles.header,
            { borderBottomColor: monoBorder, backgroundColor: colors.terasCanvas },
          ]}
        >
          <Pressable
            accessibilityLabel="Kembali"
            onPress={() => router.back()}
            style={styles.headerBtn}
          >
            <ArrowLeft size={21} color={monoFg} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: monoFg }]}>Utas</Text>
          <Pressable
            accessibilityLabel="Bagikan utas"
            onPress={() => void handleShareThread()}
            style={styles.headerBtn}
          >
            <Share2 size={18} color={monoFg} />
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={{ paddingBottom: 28 }}
          refreshControl={
            <RefreshControl
              refreshing={threadQ.isRefetching}
              onRefresh={() => void threadQ.refetch()}
              tintColor={monoFg}
            />
          }
        >
          {threadQ.isPending ? (
            <ThreadFeedSkeleton count={2} />
          ) : threadQ.isError || !post ? (
            <View style={{ padding: SPACING.block }}>
              <ErrorState title="Utas tidak ditemukan" onRetry={() => void threadQ.refetch()} />
            </View>
          ) : (
            <>
              <TerasPostCard
                item={post}
                currentUserId={userId}
                large
                onEngage={(postId, action) => engageMut.mutate({ postId, action })}
                onFollow={(authorId) => followMut.mutate(authorId)}
                onDelete={(postId) =>
                  appAlert("Hapus utas?", "Utas ini akan dihapus permanen.", [
                    { text: "Batal", style: "cancel" },
                    {
                      text: "Hapus",
                      style: "destructive",
                      onPress: () => deleteMut.mutate(postId),
                    },
                  ])
                }
              />

              <View style={[styles.repliesHeader, { borderBottomColor: monoBorder }]}>
                <Text style={[styles.repliesTitle, { color: monoFg }]}>Balasan</Text>
                <Text style={[styles.repliesCount, TYPOGRAPHY.tabular, { color: monoMuted }]}>
                  {replies.length} balasan
                </Text>
              </View>

              {replies.length === 0 ? (
                <View style={{ padding: SPACING.block }}>
                  <EmptyState
                    title="Belum ada balasan"
                    description="Tulis balasan pertama di kolom bawah layar."
                  />
                </View>
              ) : (
                replies.map((rep) => (
                  <TerasPostCard
                    key={rep.id}
                    item={rep}
                    currentUserId={userId}
                    onEngage={(postId, action) => engageMut.mutate({ postId, action })}
                    onFollow={(authorId) => followMut.mutate(authorId)}
                    onDelete={(postId) =>
                      appAlert("Hapus balasan?", "Balasan ini akan dihapus permanen.", [
                        { text: "Batal", style: "cancel" },
                        {
                          text: "Hapus",
                          style: "destructive",
                          onPress: () => deleteMut.mutate(postId),
                        },
                      ])
                    }
                  />
                ))
              )}
            </>
          )}
        </ScrollView>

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
                    { backgroundColor: colors.surface, borderColor: monoBorder },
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
                    disabled={!replyDraft.trim() || replyMut.isPending}
                    onPress={() => replyMut.mutate()}
                    style={[
                      styles.sendBtn,
                      {
                        backgroundColor: colors.primary,
                        opacity: !replyDraft.trim() || replyMut.isPending ? 0.35 : 1,
                      },
                    ]}
                  >
                    {replyMut.isPending ? (
                      <ActivityIndicator size="small" color={colors.primaryForeground} />
                    ) : (
                      <SendHorizontal size={15} color={colors.primaryForeground} strokeWidth={2.2} />
                    )}
                  </Pressable>
                </View>
              </>
            ) : (
              <Pressable
                onPress={() => router.push("/(auth)/login")}
                style={[styles.guestReplyBtn, { backgroundColor: colors.primary }]}
              >
                <Text style={{ fontFamily: FONTS.bodySemi, fontSize: 13.5, color: colors.primaryForeground }}>
                  Masuk untuk membalas utas
                </Text>
              </Pressable>
            )}
          </View>
        ) : null}
      </KeyboardAvoidingView>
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
    width: 40,
    height: 40,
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
    width: 32,
    height: 32,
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
    minHeight: 42,
  },
  input: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 14,
    maxHeight: 96,
    paddingVertical: 4,
  },
  sendBtn: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  guestReplyBtn: {
    flex: 1,
    height: 42,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
});
