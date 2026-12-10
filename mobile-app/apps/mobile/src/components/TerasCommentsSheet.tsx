import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Image } from "expo-image";
import { FlashList } from "@shopify/flash-list";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Flag, Heart, SendHorizontal, Trash2 } from "lucide-react-native";
import { toSafeUiErrorMessage, type TerasPostDTO } from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { hapticError, hapticLight, hapticTick } from "../services/haptics";
import {
  applyEngageToPost,
  formatRelativeId,
  patchPostInTerasCaches,
  removePostFromTerasCaches,
  restoreTerasCaches,
  snapshotTerasCaches,
} from "../services/terasUtils";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS } from "../theme/tokens";
import { confirmDialog, showToast } from "./FeedbackHost";
import { SocialBottomSheet } from "./SocialBottomSheet";
import { TerasReportSheet } from "./TerasPostActionSheet";

interface CreatedReplyResponse {
  id: string;
  body: string;
  created_at: string;
  post?: TerasPostDTO | null;
}

export interface TerasCommentsSheetProps {
  visible: boolean;
  /** Kiriman induk. Boleh null saat sheet tertutup. */
  post: TerasPostDTO | null;
  currentUserId: string | null;
  currentUserName?: string | null;
  currentUserAvatarUrl?: string | null;
  onClose: () => void;
  /** Sembunyikan tautan "Buka utas penuh" (dipakai di halaman utas itu sendiri). */
  hideOpenThread?: boolean;
}

const COMPOSER_RESERVE = 70;
const MAX_REPLY = 500;

function Avatar({
  uri,
  name,
  size,
  bg,
  border,
  fg,
}: {
  uri: string | null;
  name: string;
  size: number;
  bg: string;
  border: string;
  fg: string;
}) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: RADIUS.full,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: border,
        backgroundColor: bg,
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {uri ? (
        <Image
          source={{ uri }}
          style={{ width: "100%", height: "100%" }}
          contentFit="cover"
          cachePolicy="memory-disk"
          recyclingKey={`cm-${uri}`}
        />
      ) : (
        <Text style={{ fontFamily: FONTS.bodyBold, fontSize: size * 0.4, color: fg }}>
          {(name.trim()[0] ?? "E").toUpperCase()}
        </Text>
      )}
    </View>
  );
}

const ReplyRow = React.memo(function ReplyRow({
  reply,
  mine,
  onLike,
  onDelete,
  onReport,
}: {
  reply: TerasPostDTO;
  mine: boolean;
  onLike: (r: TerasPostDTO) => void;
  onDelete: (r: TerasPostDTO) => void;
  onReport: (r: TerasPostDTO) => void;
}) {
  const { colors } = useTheme();
  const pending = reply.id.startsWith("tmp-");
  return (
    <View style={[styles.replyRow, pending && { opacity: 0.6 }]}>
      <Avatar
        uri={reply.authorAvatarUrl}
        name={reply.authorName}
        size={34}
        bg={colors.terasComposeBg}
        border={colors.border}
        fg={colors.foreground}
      />
      <View style={styles.replyMain}>
        <View style={styles.replyHead}>
          <Text style={[styles.replyAuthor, { color: colors.foreground }]} numberOfLines={1}>
            {reply.authorHandle || reply.authorName}
          </Text>
          {reply.isVerified ? (
            <BadgeCheck size={13} color={colors.info} accessibilityLabel="Akun terverifikasi" />
          ) : null}
          <Text style={[styles.replyTime, { color: colors.mutedForeground }]}>
            {pending ? "mengirim..." : formatRelativeId(reply.createdAt)}
          </Text>
        </View>
        <Text style={[styles.replyBody, { color: colors.foreground }]}>{reply.body}</Text>
        {!pending ? (
          <View style={styles.replyActions}>
            {mine ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Hapus balasan"
                hitSlop={{ top: 12, bottom: 12, left: 8, right: 12 }}
                onPress={() => onDelete(reply)}
                style={styles.textAction}
              >
                <Trash2 size={13} color={colors.mutedForeground} />
                <Text style={[styles.textActionLabel, { color: colors.mutedForeground }]}>Hapus</Text>
              </Pressable>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Laporkan balasan"
                hitSlop={{ top: 12, bottom: 12, left: 8, right: 12 }}
                onPress={() => onReport(reply)}
                style={styles.textAction}
              >
                <Flag size={13} color={colors.mutedForeground} />
                <Text style={[styles.textActionLabel, { color: colors.mutedForeground }]}>
                  Laporkan
                </Text>
              </Pressable>
            )}
          </View>
        ) : null}
      </View>
      {!pending ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={reply.likedByMe ? "Batal sukai balasan" : "Sukai balasan"}
          accessibilityState={{ selected: reply.likedByMe }}
          onPress={() => onLike(reply)}
          style={styles.likeBtn}
        >
          <Heart
            size={17}
            strokeWidth={1.9}
            color={reply.likedByMe ? colors.destructive : colors.mutedForeground}
            fill={reply.likedByMe ? colors.destructive : "none"}
          />
          {reply.likesCount > 0 ? (
            <Text
              style={[
                styles.likeCount,
                { color: reply.likedByMe ? colors.destructiveText : colors.mutedForeground },
              ]}
            >
              {reply.likesCount}
            </Text>
          ) : null}
        </Pressable>
      ) : null}
    </View>
  );
});

function ReplySkeleton() {
  const { colors } = useTheme();
  return (
    <View style={styles.skeletonWrap} accessibilityLabel="Memuat balasan">
      {[0, 1, 2].map((i) => (
        <View key={i} style={styles.replyRow}>
          <View style={[styles.skelAvatar, { backgroundColor: colors.surface }]} />
          <View style={{ flex: 1, gap: 7 }}>
            <View style={[styles.skelLine, { width: "34%", backgroundColor: colors.surface }]} />
            <View style={[styles.skelLine, { width: "92%", backgroundColor: colors.surface }]} />
            <View style={[styles.skelLine, { width: "58%", backgroundColor: colors.surface }]} />
          </View>
        </View>
      ))}
    </View>
  );
}

export function TerasCommentsSheet({
  visible,
  post,
  currentUserId,
  currentUserName,
  currentUserAvatarUrl,
  onClose,
  hideOpenThread = false,
}: TerasCommentsSheetProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");
  const [reportTarget, setReportTarget] = useState<TerasPostDTO | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const inputRef = useRef<TextInput>(null);
  const postId = post?.id ?? null;

  const repliesQ = useQuery({
    queryKey: ["teras-inline-replies", postId],
    queryFn: async () =>
      (await apiRequest<TerasPostDTO[]>(`/v1/teras/posts/${postId}/replies?limit=30`)).data,
    enabled: visible && Boolean(postId),
    staleTime: 15_000,
  });

  const replies = repliesQ.data ?? [];
  const listHeight = Math.max(
    220,
    Math.round(winH * 0.85) - 44 - 58 - Math.max(insets.bottom, 12) - COMPOSER_RESERVE,
  );

  const goLogin = useCallback(() => {
    showToast({
      title: "Masuk untuk membalas",
      message: "Masuk ke akun Teras Sosial untuk ikut berdiskusi.",
      kind: "info",
    });
    onClose();
    router.push("/(auth)/login");
  }, [onClose]);

  const replyMut = useMutation({
    mutationFn: async ({ text }: { text: string; tempId: string }) => {
      if (!postId) throw new Error("Kiriman tidak ditemukan.");
      return (
        await apiRequest<CreatedReplyResponse>("/v1/teras/posts", {
          method: "POST",
          body: { body: text, parentId: postId },
        })
      ).data;
    },
    onMutate: async ({ text, tempId }) => {
      if (!postId) return undefined;
      await queryClient.cancelQueries({ queryKey: ["teras-inline-replies", postId] });
      const snapshot = snapshotTerasCaches(queryClient);
      const temp: TerasPostDTO = {
        id: tempId,
        parentId: postId,
        authorId: currentUserId ?? "",
        authorName: currentUserName || "Anda",
        authorHandle: null,
        authorAvatarUrl: currentUserAvatarUrl ?? null,
        isVerified: false,
        body: text,
        likesCount: 0,
        repliesCount: 0,
        repostsCount: 0,
        likedByMe: false,
        bookmarkedByMe: false,
        createdAt: new Date().toISOString(),
        attachedProduct: null,
      };
      queryClient.setQueryData<TerasPostDTO[]>(["teras-inline-replies", postId], (prev) => [
        ...(prev ?? []),
        temp,
      ]);
      patchPostInTerasCaches(queryClient, postId, (p) => ({
        ...p,
        repliesCount: p.repliesCount + 1,
      }));
      return { snapshot, text };
    },
    onSuccess: (res, vars) => {
      if (!postId) return;
      const created: TerasPostDTO = res.post ?? {
        id: res.id,
        parentId: postId,
        authorId: currentUserId ?? "",
        authorName: currentUserName || "Anda",
        authorHandle: null,
        authorAvatarUrl: currentUserAvatarUrl ?? null,
        isVerified: false,
        body: res.body,
        likesCount: 0,
        repliesCount: 0,
        repostsCount: 0,
        likedByMe: false,
        bookmarkedByMe: false,
        createdAt: res.created_at,
        attachedProduct: null,
      };
      queryClient.setQueryData<TerasPostDTO[]>(["teras-inline-replies", postId], (prev) =>
        (prev ?? []).map((r) => (r.id === vars.tempId ? created : r)),
      );
      void queryClient.invalidateQueries({ queryKey: ["teras-thread", postId] });
    },
    onError: (err, vars, ctx) => {
      restoreTerasCaches(queryClient, ctx?.snapshot);
      setDraft((cur) => (cur.trim() ? cur : vars.text));
      hapticError();
      showToast({
        title: "Balasan belum terkirim",
        message: toSafeUiErrorMessage(err),
        kind: "error",
      });
    },
  });

  const handleSend = useCallback(() => {
    const clean = draft.trim();
    if (!clean || replyMut.isPending) return;
    if (!currentUserId) {
      goLogin();
      return;
    }
    hapticLight();
    setDraft("");
    replyMut.mutate({ text: clean, tempId: `tmp-${Date.now()}` });
  }, [currentUserId, draft, goLogin, replyMut]);

  const likeMut = useMutation({
    mutationFn: async (replyId: string) =>
      apiRequest<{ active: boolean }>(`/v1/teras/posts/${replyId}/engage`, {
        method: "POST",
        body: { action: "like" },
      }),
    onMutate: async (replyId) => {
      const snapshot = snapshotTerasCaches(queryClient);
      patchPostInTerasCaches(queryClient, replyId, (p) => applyEngageToPost(p, "like"));
      return { snapshot };
    },
    onError: (err, _id, ctx) => {
      restoreTerasCaches(queryClient, ctx?.snapshot);
      hapticError();
      showToast({
        title: "Suka belum tersimpan",
        message: toSafeUiErrorMessage(err),
        kind: "error",
      });
    },
  });

  const deleteMut = useMutation({
    mutationFn: async (replyId: string) => {
      await apiRequest(`/v1/teras/posts/${replyId}`, { method: "DELETE" });
      return replyId;
    },
    onSuccess: (replyId) => {
      removePostFromTerasCaches(queryClient, replyId);
      if (postId) {
        patchPostInTerasCaches(queryClient, postId, (p) => ({
          ...p,
          repliesCount: Math.max(0, p.repliesCount - 1),
        }));
        void queryClient.invalidateQueries({ queryKey: ["teras-thread", postId] });
      }
      showToast({ title: "Balasan dihapus", kind: "success" });
    },
    onError: (err) => {
      hapticError();
      showToast({
        title: "Balasan belum terhapus",
        message: toSafeUiErrorMessage(err),
        kind: "error",
      });
    },
  });

  const handleLike = useCallback(
    (r: TerasPostDTO) => {
      if (!currentUserId) {
        goLogin();
        return;
      }
      hapticTick();
      likeMut.mutate(r.id);
    },
    [currentUserId, goLogin, likeMut],
  );

  const handleDelete = useCallback(
    (r: TerasPostDTO) => {
      confirmDialog({
        title: "Hapus balasan ini?",
        message: "Balasan akan hilang dari utas dan tidak bisa dikembalikan.",
        confirmLabel: "Hapus",
        destructive: true,
        onConfirm: () => deleteMut.mutate(r.id),
      });
    },
    [deleteMut],
  );

  const handleReport = useCallback((r: TerasPostDTO) => {
    setReportTarget(r);
    setReportOpen(true);
  }, []);

  const closeReport = useCallback(() => setReportOpen(false), []);

  const openFullThread = useCallback(() => {
    if (!postId) return;
    onClose();
    router.push(`/thread/${postId}`);
  }, [onClose, postId]);

  const renderItem = useCallback(
    ({ item }: { item: TerasPostDTO }) => (
      <ReplyRow
        reply={item}
        mine={Boolean(currentUserId && item.authorId === currentUserId)}
        onLike={handleLike}
        onDelete={handleDelete}
        onReport={handleReport}
      />
    ),
    [currentUserId, handleDelete, handleLike, handleReport],
  );

  const header = useMemo(() => {
    if (!post) return null;
    return (
      <View style={[styles.parentBox, { borderBottomColor: colors.border }]}>
        <Text style={[styles.parentAuthor, { color: colors.foreground }]} numberOfLines={1}>
          {post.authorHandle ? `@${post.authorHandle}` : post.authorName}
        </Text>
        {post.body.trim() ? (
          <Text style={[styles.parentBody, { color: colors.foreground }]} numberOfLines={3}>
            {post.body}
          </Text>
        ) : null}
        {!hideOpenThread ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Buka utas penuh"
            onPress={openFullThread}
            hitSlop={{ top: 10, bottom: 10, left: 0, right: 20 }}
            style={styles.openThread}
          >
            <Text style={[styles.openThreadText, { color: colors.brandInk }]}>Buka utas penuh</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }, [colors.border, colors.brandInk, colors.foreground, hideOpenThread, openFullThread, post]);

  const canSend = draft.trim().length > 0 && !replyMut.isPending;
  const handleLabel = post?.authorHandle ? `@${post.authorHandle}` : (post?.authorName ?? "");

  return (
    <>
      <SocialBottomSheet
        visible={visible && Boolean(post)}
        onClose={onClose}
        title="Balasan"
        subtitle={post && post.repliesCount > 0 ? `${post.repliesCount} balasan` : undefined}
        keyboardAware
        maxHeightRatio={0.85}
        scrollable={false}
      >
        <View style={[styles.listBox, { height: listHeight }]}>
          {repliesQ.isPending ? (
            <>
              {header}
              <ReplySkeleton />
            </>
          ) : (
            <FlashList
              data={replies}
              keyExtractor={(r) => r.id}
              renderItem={renderItem}
              estimatedItemSize={84}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              ListHeaderComponent={header}
              ListEmptyComponent={
                repliesQ.isError ? (
                  <View style={styles.stateBox}>
                    <Text style={[styles.stateTitle, { color: colors.foreground }]}>
                      Balasan belum termuat
                    </Text>
                    <Text style={[styles.stateText, { color: colors.mutedForeground }]}>
                      {toSafeUiErrorMessage(repliesQ.error)}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void repliesQ.refetch()}
                      style={({ pressed }) => [
                        styles.retryBtn,
                        { borderColor: colors.borderStrong, opacity: pressed ? 0.7 : 1 },
                      ]}
                    >
                      <Text style={[styles.retryText, { color: colors.foreground }]}>Coba lagi</Text>
                    </Pressable>
                  </View>
                ) : (
                  <View style={styles.stateBox}>
                    <Text style={[styles.stateTitle, { color: colors.foreground }]}>
                      Belum ada balasan
                    </Text>
                    <Text style={[styles.stateText, { color: colors.mutedForeground }]}>
                      Jadilah yang pertama menanggapi {handleLabel || "utas ini"}.
                    </Text>
                  </View>
                )
              }
              extraData={currentUserId}
            />
          )}
        </View>

        <View style={[styles.composer, { borderTopColor: colors.border, backgroundColor: colors.card }]}>
          <Avatar
            uri={currentUserAvatarUrl ?? null}
            name={currentUserName ?? "E"}
            size={32}
            bg={colors.terasComposeBg}
            border={colors.border}
            fg={colors.foreground}
          />
          <View style={[styles.inputPill, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {currentUserId ? (
              <TextInput
                ref={inputRef}
                value={draft}
                onChangeText={setDraft}
                maxLength={MAX_REPLY}
                multiline
                placeholder={`Balas ${handleLabel}...`}
                placeholderTextColor={colors.mutedForeground}
                accessibilityLabel="Tulis balasan"
                style={[styles.input, { color: colors.foreground }]}
              />
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Masuk untuk membalas"
                onPress={goLogin}
                style={styles.guestInput}
              >
                <Text style={[styles.input, { color: colors.mutedForeground }]}>
                  Masuk untuk membalas
                </Text>
              </Pressable>
            )}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Kirim balasan"
            accessibilityState={{ disabled: !canSend }}
            disabled={!canSend}
            onPress={handleSend}
            style={({ pressed }) => [
              styles.sendBtn,
              {
                backgroundColor: colors.brandInk,
                opacity: canSend ? (pressed ? 0.85 : 1) : 0.38,
              },
            ]}
          >
            {replyMut.isPending ? (
              <ActivityIndicator size="small" color={colors.brandInkForeground} />
            ) : (
              <SendHorizontal size={18} color={colors.brandInkForeground} strokeWidth={2.2} />
            )}
          </Pressable>
        </View>
      </SocialBottomSheet>

      <TerasReportSheet
        visible={reportOpen}
        postId={reportTarget?.id ?? null}
        currentUserId={currentUserId}
        subjectLabel={
          reportTarget
            ? reportTarget.authorHandle
              ? `@${reportTarget.authorHandle}`
              : reportTarget.authorName
            : undefined
        }
        onClose={closeReport}
      />
    </>
  );
}

const styles = StyleSheet.create({
  listBox: { flexShrink: 1 },
  parentBox: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    gap: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  parentAuthor: { fontFamily: FONTS.bodySemi, fontSize: 13.5 },
  parentBody: { fontFamily: FONTS.body, fontSize: 14, lineHeight: 20 },
  openThread: { alignSelf: "flex-start", minHeight: 24, justifyContent: "center" },
  openThreadText: { fontFamily: FONTS.bodySemi, fontSize: 13 },
  replyRow: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  replyMain: { flex: 1, minWidth: 0, gap: 3 },
  replyHead: { flexDirection: "row", alignItems: "center", gap: 5 },
  replyAuthor: { fontFamily: FONTS.bodySemi, fontSize: 13.5, flexShrink: 1 },
  replyTime: { fontFamily: FONTS.body, fontSize: 12 },
  replyBody: { fontFamily: FONTS.body, fontSize: 14, lineHeight: 20 },
  replyActions: { flexDirection: "row", gap: 16, marginTop: 2 },
  textAction: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 24 },
  textActionLabel: { fontFamily: FONTS.bodyMedium, fontSize: 12 },
  likeBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  likeCount: { fontFamily: FONTS.bodyMedium, fontSize: 11.5, fontVariant: ["tabular-nums"] },
  skeletonWrap: { paddingTop: 4 },
  skelAvatar: { width: 34, height: 34, borderRadius: RADIUS.full },
  skelLine: { height: 10, borderRadius: 5 },
  stateBox: { paddingHorizontal: 24, paddingVertical: 36, alignItems: "center", gap: 8 },
  stateTitle: { fontFamily: FONTS.bodySemi, fontSize: 15 },
  stateText: { fontFamily: FONTS.body, fontSize: 13, lineHeight: 19, textAlign: "center" },
  retryBtn: {
    minHeight: 44,
    paddingHorizontal: 20,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 6,
  },
  retryText: { fontFamily: FONTS.bodySemi, fontSize: 13.5 },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  inputPill: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 22,
    paddingHorizontal: 14,
    justifyContent: "center",
  },
  input: {
    fontFamily: FONTS.body,
    fontSize: 14,
    lineHeight: 19,
    maxHeight: 92,
    paddingVertical: 6,
  },
  guestInput: { minHeight: 44, justifyContent: "center" },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
});
