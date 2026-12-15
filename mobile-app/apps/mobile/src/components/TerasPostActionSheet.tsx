import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { Image } from "expo-image";
import { useMutation } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Bookmark,
  BookmarkMinus,
  Check,
  Flag,
  Link2,
  Pencil,
  Repeat2,
  Share2,
  Trash2,
  UserMinus,
  UserPlus,
} from "lucide-react-native";
import { safeExternalHref, toSafeUiErrorMessage, type TerasPostDTO } from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { hapticError, hapticLight, hapticSuccess, hapticTick } from "../services/haptics";
import { terasThreadUrl, type TerasEngageAction } from "../services/terasUtils";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS } from "../theme/tokens";
import { confirmDialog, flashCheckPill, showToast } from "./FeedbackHost";
import {
  SocialActionSheet,
  SocialBottomSheet,
  type SocialActionItem,
} from "./SocialBottomSheet";

export type TerasReportReason = "spam" | "scam" | "harassment" | "inappropriate" | "other";

const REPORT_REASONS: Array<{ id: TerasReportReason; label: string; hint: string }> = [
  { id: "spam", label: "Spam atau promosi berlebihan", hint: "Pesan berulang, tautan tidak relevan" },
  { id: "scam", label: "Penipuan", hint: "Meminta transfer di luar platform, akun palsu" },
  { id: "harassment", label: "Pelecehan atau ujaran kebencian", hint: "Menyerang atau mengancam orang lain" },
  { id: "inappropriate", label: "Konten tidak pantas", hint: "Vulgar, kekerasan, atau melanggar aturan" },
  { id: "other", label: "Alasan lain", hint: "Jelaskan singkat di kolom keterangan" },
];

const DETAILS_MAX = 400;

function authorLabel(post: Pick<TerasPostDTO, "authorHandle" | "authorName">): string {
  return post.authorHandle ? `@${post.authorHandle}` : post.authorName;
}

/* ------------------------------------------------------------------ */
/* Laporkan                                                            */
/* ------------------------------------------------------------------ */

export function TerasReportSheet({
  visible,
  postId,
  currentUserId,
  subjectLabel,
  onClose,
}: {
  visible: boolean;
  postId: string | null;
  currentUserId: string | null;
  /** Nama singkat yang dilaporkan, mis. "@rina". Opsional. */
  subjectLabel?: string;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const [reason, setReason] = useState<TerasReportReason | null>(null);
  const [details, setDetails] = useState("");

  useEffect(() => {
    if (visible) {
      setReason(null);
      setDetails("");
    }
  }, [visible, postId]);

  useEffect(() => {
    if (visible && !currentUserId) {
      onClose();
      router.push("/(auth)/login");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, currentUserId]);

  const reportMut = useMutation({
    mutationFn: async () => {
      if (!postId || !reason) throw new Error("Pilih alasan laporan terlebih dahulu.");
      const clean = details.trim();
      await apiRequest(`/v1/teras/posts/${postId}/report`, {
        method: "POST",
        body: clean ? { reason, details: clean } : { reason },
      });
    },
    onSuccess: () => {
      hapticSuccess();
      showToast({
        title: "Laporan terkirim",
        message: "Moderator akan meninjau kiriman ini. Terima kasih sudah membantu menjaga Teras.",
        kind: "success",
      });
      onClose();
    },
    onError: (err) => {
      hapticError();
      showToast({
        title: "Laporan belum terkirim",
        message: toSafeUiErrorMessage(err),
        kind: "error",
      });
    },
  });

  const canSubmit = Boolean(reason) && !reportMut.isPending;

  return (
    <SocialBottomSheet
      visible={visible && Boolean(currentUserId)}
      onClose={onClose}
      title="Laporkan kiriman"
      subtitle={subjectLabel}
      keyboardAware
      maxHeightRatio={0.88}
    >
      <View style={styles.reportBody}>
        <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>
          Pilih alasan yang paling sesuai. Laporan Anda dikirim ke antrean moderasi Teras dan tidak
          terlihat oleh penulis.
        </Text>

        <View style={[styles.tray, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {REPORT_REASONS.map((r, idx) => {
            const active = reason === r.id;
            return (
              <Pressable
                key={r.id}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                accessibilityLabel={r.label}
                onPress={() => {
                  hapticTick();
                  setReason(r.id);
                }}
                style={({ pressed }) => [
                  styles.reasonRow,
                  idx > 0 && {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: colors.border,
                  },
                  pressed && { backgroundColor: colors.surfaceSelected },
                ]}
              >
                <View style={styles.rowText}>
                  <Text style={[styles.rowLabel, { color: colors.foreground }]}>{r.label}</Text>
                  <Text style={[styles.rowSub, { color: colors.mutedForeground }]}>{r.hint}</Text>
                </View>
                <View
                  style={[
                    styles.radio,
                    {
                      borderColor: active ? colors.brandInk : colors.borderStrong,
                      backgroundColor: active ? colors.brandInk : "transparent",
                    },
                  ]}
                >
                  {active ? (
                    <Check size={13} color={colors.brandInkForeground} strokeWidth={3} />
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>

        <View>
          <TextInput
            value={details}
            onChangeText={(t) => setDetails(t.slice(0, DETAILS_MAX))}
            maxLength={DETAILS_MAX}
            multiline
            placeholder="Keterangan tambahan (opsional)"
            placeholderTextColor={colors.mutedForeground}
            accessibilityLabel="Keterangan tambahan laporan"
            textAlignVertical="top"
            style={[
              styles.detailsInput,
              {
                color: colors.foreground,
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
            ]}
          />
          <Text
            style={[
              styles.counter,
              { color: details.length >= DETAILS_MAX ? colors.destructiveText : colors.mutedForeground },
            ]}
          >
            {details.length}/{DETAILS_MAX}
          </Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Kirim laporan"
          accessibilityState={{ disabled: !canSubmit }}
          disabled={!canSubmit}
          onPress={() => {
            hapticLight();
            reportMut.mutate();
          }}
          style={({ pressed }) => [
            styles.primaryBtn,
            {
              backgroundColor: colors.brandInk,
              opacity: canSubmit ? (pressed ? 0.86 : 1) : 0.4,
            },
          ]}
        >
          {reportMut.isPending ? (
            <ActivityIndicator size="small" color={colors.brandInkForeground} />
          ) : (
            <Text style={[styles.primaryBtnText, { color: colors.brandInkForeground }]}>
              Kirim laporan
            </Text>
          )}
        </Pressable>
      </View>
    </SocialBottomSheet>
  );
}

/* ------------------------------------------------------------------ */
/* Bagikan                                                             */
/* ------------------------------------------------------------------ */

export function TerasShareSheet({
  visible,
  post,
  onClose,
  onEngage,
}: {
  visible: boolean;
  post: TerasPostDTO | null;
  onClose: () => void;
  /** Bila diberikan, aksi "Repost ke Teras" tersedia. */
  onEngage?: (postId: string, action: TerasEngageAction) => void;
}) {
  const { colors } = useTheme();

  const copyLink = useCallback(async () => {
    if (!post) return;
    onClose();
    try {
      await Clipboard.setStringAsync(terasThreadUrl(post.id));
      flashCheckPill("Tautan disalin");
    } catch {
      showToast({ title: "Tautan belum tersalin", kind: "error" });
    }
  }, [onClose, post]);

  const nativeShare = useCallback(async () => {
    if (!post) return;
    onClose();
    const url = terasThreadUrl(post.id);
    try {
      await Share.share({
        message: `${authorLabel(post)} di Teras Sosial: "${post.body.slice(0, 120)}" ${url}`,
        url,
      });
    } catch {
      // Pengguna menutup dialog bagikan sistem
    }
  }, [onClose, post]);

  const openBrowser = useCallback(async () => {
    if (!post) return;
    const href = safeExternalHref(terasThreadUrl(post.id));
    onClose();
    if (!href) {
      showToast({ title: "Tautan tidak dapat dibuka", kind: "error" });
      return;
    }
    try {
      await Linking.openURL(href);
    } catch {
      showToast({ title: "Peramban tidak dapat dibuka", kind: "error" });
    }
  }, [onClose, post]);

  const items: SocialActionItem[] = [];
  if (post) {
    items.push({
      id: "copy",
      label: "Salin tautan",
      icon: <Link2 size={20} color={colors.foreground} />,
      onPress: () => void copyLink(),
    });
    if (onEngage) {
      items.push({
        id: "repost",
        label: post.repostedByMe ? "Batalkan repost" : "Repost ke Teras",
        subtitle: post.repostedByMe ? undefined : "Tampil di linimasa pengikut Anda",
        icon: <Repeat2 size={20} color={colors.foreground} />,
        onPress: () => {
          onClose();
          onEngage(post.id, "repost");
        },
      });
    }
    items.push(
      {
        id: "native",
        label: "Bagikan...",
        subtitle: "Kirim lewat aplikasi lain",
        icon: <Share2 size={20} color={colors.foreground} />,
        onPress: () => void nativeShare(),
      },
      {
        id: "browser",
        label: "Buka di browser",
        icon: <ArrowUpRight size={20} color={colors.foreground} />,
        onPress: () => void openBrowser(),
      },
    );
  }

  return (
    <SocialBottomSheet visible={visible && Boolean(post)} onClose={onClose} title="Bagikan utas">
      {post ? (
        <View style={styles.reportBody}>
          <View
            style={[styles.previewCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <View style={styles.previewHead}>
              <View
                style={[
                  styles.previewAvatar,
                  { backgroundColor: colors.terasComposeBg, borderColor: colors.border },
                ]}
              >
                {post.authorAvatarUrl ? (
                  <Image
                    source={{ uri: post.authorAvatarUrl }}
                    style={styles.fill}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                ) : (
                  <Text style={[styles.previewInit, { color: colors.foreground }]}>
                    {(post.authorName.trim()[0] ?? "E").toUpperCase()}
                  </Text>
                )}
              </View>
              <Text style={[styles.previewName, { color: colors.foreground }]} numberOfLines={1}>
                {authorLabel(post)}
              </Text>
            </View>
            {post.body.trim() ? (
              <Text style={[styles.previewBody, { color: colors.foreground }]} numberOfLines={3}>
                {post.body}
              </Text>
            ) : (
              <Text style={[styles.previewBody, { color: colors.mutedForeground }]}>
                Kiriman ini berisi media.
              </Text>
            )}
          </View>

          <View style={[styles.tray, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {items.map((item, idx) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                onPress={() => {
                  hapticTick();
                  item.onPress();
                }}
                style={({ pressed }) => [
                  styles.actionRow,
                  idx > 0 && {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: colors.border,
                  },
                  pressed && { backgroundColor: colors.surfaceSelected },
                ]}
              >
                <View style={styles.rowText}>
                  <Text style={[styles.rowLabel, { color: colors.foreground }]}>{item.label}</Text>
                  {item.subtitle ? (
                    <Text style={[styles.rowSub, { color: colors.mutedForeground }]}>
                      {item.subtitle}
                    </Text>
                  ) : null}
                </View>
                {item.icon}
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
    </SocialBottomSheet>
  );
}

/* ------------------------------------------------------------------ */
/* Menu titik tiga                                                     */
/* ------------------------------------------------------------------ */

type SubSheet = { kind: "share" | "report"; post: TerasPostDTO } | null;

export function TerasPostMenuSheet({
  visible,
  post,
  currentUserId,
  onClose,
  onEngage,
  onFollow,
  onDelete,
}: {
  visible: boolean;
  post: TerasPostDTO | null;
  currentUserId: string | null;
  onClose: () => void;
  onEngage?: (postId: string, action: TerasEngageAction) => void;
  onFollow?: (authorId: string) => void;
  /** Dipanggil setelah pengguna mengonfirmasi penghapusan di menu ini. */
  onDelete?: (postId: string) => void;
}) {
  const { colors } = useTheme();
  const [sub, setSub] = useState<SubSheet>(null);
  const closeSub = useCallback(() => setSub(null), []);

  const isMine = Boolean(post && currentUserId && currentUserId === post.authorId);

  const group1: SocialActionItem[] = [];
  const group2: SocialActionItem[] = [];

  if (post) {
    const ic = colors.foreground;
    group1.push({
      id: "copy",
      label: "Salin tautan",
      icon: <Link2 size={20} color={ic} />,
      onPress: () => {
        onClose();
        void Clipboard.setStringAsync(terasThreadUrl(post.id))
          .then(() => flashCheckPill("Tautan disalin"))
          .catch(() => showToast({ title: "Tautan belum tersalin", kind: "error" }));
      },
    });
    group1.push({
      id: "share",
      label: "Bagikan",
      icon: <Share2 size={20} color={ic} />,
      onPress: () => {
        onClose();
        setSub({ kind: "share", post });
      },
    });
    if (onEngage) {
      group1.push({
        id: "bookmark",
        label: post.bookmarkedByMe ? "Hapus dari simpanan" : "Simpan",
        icon: post.bookmarkedByMe ? (
          <BookmarkMinus size={20} color={ic} />
        ) : (
          <Bookmark size={20} color={ic} />
        ),
        onPress: () => {
          onClose();
          onEngage(post.id, "bookmark");
        },
      });
    }
    group1.push({
      id: "open",
      label: "Buka halaman utas",
      icon: <ArrowUpRight size={20} color={ic} />,
      onPress: () => {
        onClose();
        router.push(`/thread/${post.id}`);
      },
    });

    if (isMine) {
      group2.push({
        id: "edit",
        label: "Edit utas",
        icon: <Pencil size={20} color={ic} />,
        onPress: () => {
          onClose();
          router.push(
            `/modals/compose-thread?editId=${post.id}&prefill=${encodeURIComponent(post.body)}`,
          );
        },
      });
      if (onDelete) {
        group2.push({
          id: "delete",
          label: "Hapus utas",
          destructive: true,
          icon: <Trash2 size={20} color={colors.destructiveText} />,
          onPress: () => {
            onClose();
            setTimeout(() => {
              confirmDialog({
                title: "Hapus utas ini?",
                message: "Utas akan hilang dari Teras dan tidak bisa dikembalikan.",
                confirmLabel: "Hapus",
                destructive: true,
                onConfirm: () => onDelete(post.id),
              });
            }, 220);
          },
        });
      }
    } else {
      if (onFollow) {
        const following = Boolean(post.followedByMe);
        group2.push({
          id: "follow",
          label: following
            ? `Berhenti mengikuti ${authorLabel(post)}`
            : `Ikuti ${authorLabel(post)}`,
          icon: following ? <UserMinus size={20} color={ic} /> : <UserPlus size={20} color={ic} />,
          onPress: () => {
            onClose();
            onFollow(post.authorId);
          },
        });
      }
      group2.push({
        id: "report",
        label: "Laporkan",
        subtitle: "Spam, penipuan, atau konten tidak pantas",
        destructive: true,
        icon: <Flag size={20} color={colors.destructiveText} />,
        onPress: () => {
          onClose();
          setSub({ kind: "report", post });
        },
      });
    }
  }

  return (
    <>
      <SocialActionSheet
        visible={visible && Boolean(post)}
        onClose={onClose}
        headerTitle={post ? authorLabel(post) : undefined}
        headerSubtitle="Opsi utas"
        groups={[group1, group2]}
      />
      <TerasShareSheet
        visible={sub?.kind === "share"}
        post={sub?.kind === "share" ? sub.post : null}
        onClose={closeSub}
        onEngage={onEngage}
      />
      <TerasReportSheet
        visible={sub?.kind === "report"}
        postId={sub?.kind === "report" ? sub.post.id : null}
        currentUserId={currentUserId}
        subjectLabel={sub?.kind === "report" ? authorLabel(sub.post) : undefined}
        onClose={closeSub}
      />
    </>
  );
}

const styles = StyleSheet.create({
  reportBody: { padding: 14, gap: 12 },
  sectionHint: { fontFamily: FONTS.body, fontSize: 13, lineHeight: 19 },
  tray: { borderRadius: RADIUS.panel, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  reasonRow: {
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  actionRow: {
    minHeight: 52,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  rowText: { flex: 1, minWidth: 0 },
  rowLabel: { fontFamily: FONTS.bodySemi, fontSize: 15 },
  rowSub: { fontFamily: FONTS.body, fontSize: 12, marginTop: 2 },
  radio: {
    width: 22,
    height: 22,
    borderRadius: RADIUS.full,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  detailsInput: {
    minHeight: 92,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: FONTS.body,
    fontSize: 14,
    lineHeight: 20,
  },
  counter: {
    fontFamily: FONTS.body,
    fontSize: 12,
    textAlign: "right",
    marginTop: 4,
    fontVariant: ["tabular-nums"],
  },
  primaryBtn: {
    minHeight: 48,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: { fontFamily: FONTS.bodySemi, fontSize: 15 },
  previewCard: {
    borderRadius: RADIUS.panel,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 8,
  },
  previewHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  previewAvatar: {
    width: 28,
    height: 28,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  previewInit: { fontFamily: FONTS.bodyBold, fontSize: 12 },
  previewName: { flex: 1, fontFamily: FONTS.bodySemi, fontSize: 14 },
  previewBody: { fontFamily: FONTS.body, fontSize: 14, lineHeight: 20 },
  fill: { width: "100%", height: "100%" },
});
