import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import {
  BadgeCheck,
  Bookmark,
  Briefcase,
  Heart,
  MessageCircle,
  MoreVertical,
  Package,
  Pin,
  Plus,
  Repeat2,
  SendHorizontal,
  Share2,
  ShoppingBag,
  Store,
} from "lucide-react-native";
import {
  formatIDR,
  shortChatTime,
  toSafeUiErrorMessage,
  type TerasPostDTO,
} from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { hapticMedium, hapticTick } from "../services/haptics";
import { terasThreadUrl } from "../services/terasUtils";
import { useIsPostVisible } from "../lib/feed-visibility";
import { useTheme } from "../theme/ThemeProvider";
import { FONTS, RADIUS, TYPOGRAPHY } from "../theme/tokens";
import { openQuickCheckout } from "./QuickCheckoutSheet";
import { InlineReelPlayer, promptReportSocialPost } from "./ReelPlayer";
import { SwipeMediaCarousel } from "./SwipeMediaCarousel";
import {
  appAlert,
  completeActionPill,
  failActionPill,
  showToast,
  startActionPill,
} from "./FeedbackHost";

export interface TerasPostCardProps {
  item: TerasPostDTO;
  currentUserId: string | null;
  currentUserName?: string | null;
  currentUserAvatarUrl?: string | null;
  large?: boolean;
  /** Aktifkan balasan langsung + garis penghubung vertikal di beranda Teras */
  enableInlineReplies?: boolean;
  onOpenThread?: (postId: string) => void;
  onEngage: (postId: string, action: "like" | "bookmark" | "repost") => void;
  onFollow?: (authorId: string) => void;
  onDelete?: (postId: string) => void;
  onSelectTag?: (tag: string) => void;
  onExpandReel?: (post: TerasPostDTO) => void;
  /** Bila diberikan, tombol balas membuka sheet balasan (menggantikan balasan inline). */
  onOpenComments?: (post: TerasPostDTO) => void;
  /** Bila diberikan, tombol titik tiga membuka menu sheet (menggantikan dialog lama). */
  onOpenMenu?: (post: TerasPostDTO) => void;
  /** Bila diberikan, tombol bagikan membuka share sheet. */
  onOpenShare?: (post: TerasPostDTO) => void;
  /** Bila diberikan, ketukan tunggal pada foto membuka lightbox pada indeks itu. */
  onOpenMedia?: (post: TerasPostDTO, index: number) => void;
  /** Apakah kartu sedang terlihat di layar. Dipakai untuk menjeda video; kosong berarti tidak diatur. */
  isVisible?: boolean;
}

const ACTION_HIT_SLOP = { top: 12, bottom: 12, left: 6, right: 8 } as const;
const DOUBLE_TAP_MS = 280;
const SINGLE_TAP_DELAY_MS = 240;

function useBounce() {
  const scale = useRef(new Animated.Value(1)).current;
  const run = useCallback(() => {
    scale.setValue(1);
    Animated.sequence([
      Animated.spring(scale, { toValue: 1.28, speed: 40, bounciness: 14, useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, speed: 24, bounciness: 8, useNativeDriver: true }),
    ]).start();
  }, [scale]);
  return { scale, run };
}

function VisibleInlineReel({
  item,
  borderColor,
  onExpand,
  explicitVisible,
}: {
  item: TerasPostDTO;
  borderColor: string;
  onExpand?: (post: TerasPostDTO) => void;
  explicitVisible?: boolean;
}) {
  const storeVisible = useIsPostVisible(item.id);
  const resolvedVisible = explicitVisible !== undefined ? explicitVisible : storeVisible;
  return (
    <InlineReelPlayer
      item={item}
      borderColor={borderColor}
      onExpand={onExpand}
      isVisible={resolvedVisible}
    />
  );
}

/**
 * Kartu kiriman Teras bergaya Light Mode editorial modern (60/120fps):
 * - Mendukung garis penghubung vertikal ke bawah saat ada balasan atau saat drawer balasan inline dibuka.
 * - Pengguna dapat langsung membalas komentar di beranda Teras tanpa pindah halaman.
 * - Mendukung teks panjang lipat/buka, tagar interaktif, galeri foto, klip Reels, Bounty, dan lampiran Produk/Jasa.
 */
export const TerasPostCard = React.memo(function TerasPostCard({
  item,
  currentUserId,
  currentUserName,
  currentUserAvatarUrl,
  large = false,
  enableInlineReplies = false,
  onOpenThread,
  onEngage,
  onFollow,
  onDelete,
  onSelectTag,
  onExpandReel,
  onOpenComments,
  onOpenMenu,
  onOpenShare,
  onOpenMedia,
  isVisible,
}: TerasPostCardProps) {
  const { colors, isDark } = useTheme();
  const queryClient = useQueryClient();

  const [expanded, setExpanded] = useState(false);
  const [inlineOpen, setInlineOpen] = useState(false);
  const [replyDraft, setReplyDraft] = useState("");

  // FlashList mendaur ulang komponen: saat kartu dipakai untuk kiriman lain, reset state lokal
  // pada render yang sama agar tidak sempat menampilkan state kiriman sebelumnya.
  const [seenId, setSeenId] = useState(item.id);
  if (seenId !== item.id) {
    setSeenId(item.id);
    setExpanded(false);
    setInlineOpen(false);
    setReplyDraft("");
  }

  const likeBounce = useBounce();
  const repostBounce = useBounce();
  const saveBounce = useBounce();
  const heartBurst = useRef(new Animated.Value(0)).current;
  const lastMediaTapRef = useRef(0);
  const mediaTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (mediaTapTimerRef.current) clearTimeout(mediaTapTimerRef.current);
    },
    [],
  );

  // Balasan inline hanya dipakai bila host tidak menyediakan sheet balasan (mis. halaman akun).
  const inlineEnabled = enableInlineReplies && !onOpenComments;

  const monoFg = colors.foreground;
  const monoMuted = colors.mutedForeground;
  const monoBorder = colors.border;
  const surfaceBg = colors.surface;
  const railColor = colors.threadRail;

  const isMine = Boolean(currentUserId && currentUserId === item.authorId);
  const canQuickFollow = Boolean(!isMine && !item.followedByMe && onFollow);
  const isLong = !large && (item.body.length > 260 || item.body.split("\n").length > 5);
  const displayBody = isLong && !expanded ? `${item.body.slice(0, 250).trimEnd()}...` : item.body;

  const mediaList = item.media ?? [];
  const tags = useMemo(() => {
    if (item.hashtags && item.hashtags.length > 0) return item.hashtags;
    const found: string[] = [];
    const re = /(?:^|\s)#([a-z0-9_]{2,36})/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(item.body)) !== null) {
      if (m[1]) found.push(m[1].toLowerCase());
    }
    return Array.from(new Set(found)).slice(0, 6);
  }, [item.body, item.hashtags]);

  // Muat daftar balasan inline secara lazy hanya saat pengguna membuka komentar di beranda
  const inlineRepliesQ = useQuery({
    queryKey: ["teras-inline-replies", item.id],
    queryFn: async () =>
      (await apiRequest<TerasPostDTO[]>(`/v1/teras/posts/${item.id}/replies?limit=20`)).data,
    enabled: inlineEnabled && inlineOpen,
    staleTime: 15_000,
  });

  const inlineReplyMut = useMutation({
    mutationFn: async (text: string) => {
      if (!currentUserId) {
        showToast({
          title: "Masuk untuk membalas",
          message: "Silakan masuk ke akun Teras Sosial untuk ikut berdiskusi.",
          kind: "info",
        });
        router.push("/(auth)/login");
        return null;
      }
      const pillId = startActionPill("Mengirim balasan...");
      try {
        const data = (
          await apiRequest<{ id: string; body: string; created_at: string; post?: TerasPostDTO | null }>(
            "/v1/teras/posts",
            {
              method: "POST",
              body: {
                body: text,
                parentId: item.id,
              },
            },
          )
        ).data;
        return { data, pillId };
      } catch (err) {
        failActionPill(pillId, toSafeUiErrorMessage(err));
        throw err;
      }
    },
    onSuccess: (wrapped) => {
      if (!wrapped) return;
      const res = wrapped.data;
      setReplyDraft("");
      completeActionPill(wrapped.pillId, "Balasan terkirim");
      const createdPost: TerasPostDTO = res.post ?? {
        id: res.id,
        parentId: item.id,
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

      // Perbarui daftar balasan inline secara instan tanpa jeda
      queryClient.setQueryData<TerasPostDTO[]>(["teras-inline-replies", item.id], (prev) => {
        const list = Array.isArray(prev) ? prev : [];
        if (list.some((r) => r.id === createdPost.id)) return list;
        return [...list, createdPost];
      });

      // Perbarui repliesCount + preview avatar di seluruh cache feed Teras
      queryClient.setQueriesData<TerasPostDTO[]>({ queryKey: ["teras-feed"] }, (old) => {
        if (!Array.isArray(old)) return old;
        return old.map((p) => {
          if (p.id !== item.id) return p;
          const existingPreviews = p.replyPreviewAuthors ?? [];
          const alreadyListed = existingPreviews.some((a) => a.id === createdPost.authorId);
          const nextPreviews = alreadyListed
            ? existingPreviews
            : [
                {
                  id: createdPost.authorId,
                  name: createdPost.authorName,
                  avatarUrl: createdPost.authorAvatarUrl,
                },
                ...existingPreviews,
              ].slice(0, 2);
          return {
            ...p,
            repliesCount: p.repliesCount + 1,
            replyPreviewAuthors: nextPreviews,
          };
        });
      });

      void queryClient.invalidateQueries({ queryKey: ["teras-thread", item.id] });
    },
    onError: (err) => {
      showToast({
        title: "Gagal mengirim balasan",
        message: toSafeUiErrorMessage(err),
        kind: "error",
      });
    },
  });

  const handleShare = useCallback(async () => {
    const url = terasThreadUrl(item.id);
    try {
      await Share.share({
        message: `${item.authorName} di Teras Sosial: "${item.body.slice(0, 120)}" ${url}`,
        url,
      });
    } catch {
      // Pengguna membatalkan dialog bagikan native
    }
  }, [item.authorName, item.body, item.id]);

  const handleToggleInlineReplies = useCallback(() => {
    hapticTick();
    if (onOpenComments) {
      onOpenComments(item);
      return;
    }
    if (inlineEnabled) {
      setInlineOpen((prev) => !prev);
      return;
    }
    if (onOpenThread) onOpenThread(item.id);
    else router.push(`/thread/${item.id}`);
  }, [inlineEnabled, item, onOpenComments, onOpenThread]);

  const handleShareTap = useCallback(() => {
    hapticTick();
    if (onOpenShare) onOpenShare(item);
    else void handleShare();
  }, [handleShare, item, onOpenShare]);

  const triggerHeartBurst = useCallback(() => {
    heartBurst.setValue(0);
    Animated.sequence([
      Animated.spring(heartBurst, { toValue: 1, friction: 5, tension: 130, useNativeDriver: true }),
      Animated.timing(heartBurst, { toValue: 0, duration: 240, delay: 200, useNativeDriver: true }),
    ]).start();
  }, [heartBurst]);

  const handleMediaTap = useCallback(
    (index: number) => {
      const now = Date.now();
      if (now - lastMediaTapRef.current < DOUBLE_TAP_MS) {
        lastMediaTapRef.current = 0;
        if (mediaTapTimerRef.current) {
          clearTimeout(mediaTapTimerRef.current);
          mediaTapTimerRef.current = null;
        }
        hapticMedium();
        triggerHeartBurst();
        if (!item.likedByMe) onEngage(item.id, "like");
        return;
      }
      lastMediaTapRef.current = now;
      mediaTapTimerRef.current = setTimeout(() => {
        mediaTapTimerRef.current = null;
        lastMediaTapRef.current = 0;
        if (onOpenMedia) onOpenMedia(item, index);
        else if (onOpenThread) onOpenThread(item.id);
      }, SINGLE_TAP_DELAY_MS);
    },
    [item, onEngage, onOpenMedia, onOpenThread, triggerHeartBurst],
  );

  const handleOpenPostMenu = useCallback(() => {
    hapticTick();
    if (onOpenMenu) {
      onOpenMenu(item);
      return;
    }
    const url = terasThreadUrl(item.id);
    const buttons: Array<{
      text: string;
      style?: "default" | "cancel" | "destructive";
      onPress?: () => void;
    }> = [
      {
        text: "Salin tautan utas",
        onPress: () => {
          void Clipboard.setStringAsync(url);
          showToast({ title: "Tautan utas disalin", kind: "success" });
        },
      },
      {
        text: "Bagikan",
        onPress: () => void handleShare(),
      },
    ];
    if (isMine) {
      buttons.unshift({
        text: "Edit utas",
        onPress: () =>
          router.push(
            `/modals/compose-thread?editId=${item.id}&prefill=${encodeURIComponent(item.body)}`,
          ),
      });
      if (onDelete) {
        buttons.push({
          text: "Hapus utas",
          style: "destructive",
          onPress: () => onDelete(item.id),
        });
      }
    } else {
      buttons.push({
        text: "Laporkan ke Moderasi",
        style: "destructive",
        onPress: () => promptReportSocialPost(item.id, currentUserId),
      });
    }
    buttons.push({ text: "Tutup", style: "cancel" });
    appAlert(item.authorHandle ? `@${item.authorHandle}` : item.authorName, "Opsi utas Teras", buttons);
  }, [currentUserId, handleShare, isMine, item, onDelete, onOpenMenu]);

  const handleSubmitInlineReply = useCallback(() => {
    const clean = replyDraft.trim();
    if (!clean || inlineReplyMut.isPending) return;
    inlineReplyMut.mutate(clean);
  }, [inlineReplyMut, replyDraft]);

  const attachedProd = item.attachedProduct;
  const attachedSvc = item.attachedService ?? null;
  const inlineReplies = inlineRepliesQ.data ?? [];
  const effectiveRepliesCount = Math.max(item.repliesCount, inlineReplies.length);
  const showParentRail = enableInlineReplies && (inlineOpen || effectiveRepliesCount > 0);
  const previewAuthors = item.replyPreviewAuthors ?? [];
  const targetHandleLabel = item.authorHandle ? `@${item.authorHandle}` : item.authorName;
  const bandDividerColor = isDark ? "#000000" : "#F0F2F5";
  const hasCounts =
    item.likesCount > 0 || effectiveRepliesCount > 0 || (item.repostsCount ?? 0) > 0;

  return (
    <View style={[styles.cardShell, { borderBottomColor: bandDividerColor, backgroundColor: colors.terasCanvas }]}>
      {/* Kartu Editorial Full-Width (persis referensi Light Mode Row 1 Screen 1) */}
      <Pressable
        disabled={!onOpenThread && !enableInlineReplies}
        onPress={() => {
          if (onOpenThread) onOpenThread(item.id);
        }}
        style={styles.editorialWrap}
      >
        {/* Lencana Pengumuman / Disematkan */}
        {item.isPinned ? (
          <View style={styles.pinnedRow}>
            <Pin size={11} color={item.isOfficialNotice ? colors.brandInk : monoMuted} />
            <Text
              style={{
                fontFamily: FONTS.bodySemi,
                fontSize: 11,
                color: item.isOfficialNotice ? colors.brandInk : monoMuted,
              }}
            >
              {item.isOfficialNotice ? "Pengumuman Resmi Ebrystore" : "Disematkan"}
            </Text>
          </View>
        ) : null}

        {/* Baris 1: Header Penulis Full-Width (Avatar 38px + Nama & Waktu + Ikuti + Menu) */}
        <View style={styles.editorialHead}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Lihat profil ${item.authorName}`}
            onPress={(e) => {
              e.stopPropagation();
              hapticTick();
              if (isMine) {
                router.navigate("/(buyer)/account");
              } else {
                const target = item.authorHandle?.trim() || item.authorId;
                router.push(`/user/${encodeURIComponent(target)}` as never);
              }
            }}
            style={[
              styles.avatar,
              { backgroundColor: colors.terasComposeBg, borderColor: monoBorder },
            ]}
          >
            {item.authorAvatarUrl ? (
              <Image
                source={{ uri: item.authorAvatarUrl }}
                style={styles.avatarImg}
                contentFit="cover"
                cachePolicy="memory-disk"
                recyclingKey={`av-${item.authorId}`}
                transition={0}
              />
            ) : (
              <Text style={[styles.avatarInit, { color: monoFg }]}>
                {(item.authorName.trim()[0] ?? "E").toUpperCase()}
              </Text>
            )}
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Buka profil ${item.authorName}`}
            onPress={(e) => {
              e.stopPropagation();
              hapticTick();
              if (isMine) {
                router.navigate("/(buyer)/account");
              } else {
                const target = item.authorHandle?.trim() || item.authorId;
                router.push(`/user/${encodeURIComponent(target)}` as never);
              }
            }}
            style={styles.editorialAuthorMeta}
          >
            <View style={styles.authorRow}>
              <Text style={[styles.authorName, { color: monoFg }]} numberOfLines={1}>
                {item.authorName || item.authorHandle}
              </Text>
              {item.isVerified ? <BadgeCheck size={14} color={colors.brandInk} /> : null}
            </View>
            <Text style={[styles.timeText, TYPOGRAPHY.tabular, { color: monoMuted }]} numberOfLines={1}>
              {shortChatTime(item.createdAt)}
              {item.authorHandle ? ` · @${item.authorHandle}` : ""}
            </Text>
          </Pressable>

          <View style={styles.headRight}>
            {canQuickFollow ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Ikuti ${item.authorName}`}
                hitSlop={8}
                onPress={(e) => {
                  e.stopPropagation();
                  hapticTick();
                  onFollow?.(item.authorId);
                }}
                style={({ pressed }) => ({
                  paddingHorizontal: 6,
                  paddingVertical: 4,
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <Text style={[styles.inlineFollowText, { color: colors.brandInk }]}>Ikuti</Text>
              </Pressable>
            ) : null}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Opsi utas"
              hitSlop={8}
              onPress={(e) => {
                e.stopPropagation();
                handleOpenPostMenu();
              }}
              style={styles.menuBtn}
            >
              <MoreVertical size={17} color={monoMuted} />
            </Pressable>
          </View>
        </View>

        {/* Baris 2: Isi Teks Utas Full-Width dengan Tagar Inline (tanpa chip kotak) */}
        {item.body.trim().length > 0 ? (
          <View>
            <Text
              style={[
                styles.postBody,
                large && { fontSize: 16.5, lineHeight: 24 },
                { color: monoFg },
              ]}
            >
              {displayBody.split(/(#[a-z0-9_]{2,36})/gi).map((part, idx) =>
                part.startsWith("#") && onSelectTag ? (
                  <Text
                    key={`${part}-${idx}`}
                    onPress={(e) => {
                      e.stopPropagation();
                      onSelectTag(part.slice(1).toLowerCase());
                    }}
                    style={{ color: colors.brandInk, fontFamily: FONTS.bodyMedium }}
                  >
                    {part}
                  </Text>
                ) : (
                  <React.Fragment key={idx}>{part}</React.Fragment>
                ),
              )}
            </Text>
            {isLong ? (
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  setExpanded((v) => !v);
                }}
                style={styles.expandBtn}
              >
                <Text style={[styles.expandText, { color: colors.brandInk }]}>
                  {expanded ? "Ringkas" : "Selengkapnya"}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {/* Pemutar Klip Reels Native */}
        {item.postKind === "reel" || item.videoUrl ? (
          <VisibleInlineReel
            item={item}
            borderColor={monoBorder}
            onExpand={onExpandReel}
            explicitVisible={isVisible}
          />
        ) : null}

        {/* Carousel Foto Swipeable dengan Peek Kartu Berikutnya (persis Row 1 Screen 1) */}
        {mediaList.length > 0 ? (
          <SwipeMediaCarousel
            media={mediaList}
            heartBurst={heartBurst}
            onTapItem={handleMediaTap}
          />
        ) : null}

          {/* Kartu Bounty / Dicari */}
          {item.bounty ? (
            <View
              style={[
                styles.bountyCard,
                { backgroundColor: surfaceBg, borderColor: monoBorder },
              ]}
            >
              <View style={styles.bountyTop}>
                <Text style={[styles.bountyEyebrow, { color: monoFg }]}>
                  DICARI · {item.bounty.category.toUpperCase()}
                </Text>
                {item.bounty.deadlineDays ? (
                  <Text
                    style={[styles.bountyDeadline, TYPOGRAPHY.tabular, { color: monoMuted }]}
                  >
                    Target {item.bounty.deadlineDays} hari
                  </Text>
                ) : null}
              </View>
              <Text style={[styles.bountyTitle, { color: monoFg }]}>{item.bounty.title}</Text>
              <Text style={[styles.bountyBudget, TYPOGRAPHY.tabular, { color: monoFg }]}>
                Anggaran {formatIDR(item.bounty.budgetMin)} - {formatIDR(item.bounty.budgetMax)}
              </Text>
            </View>
          ) : null}

          {/* Kartu Lampiran Produk Digital */}
          {attachedProd ? (
            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                router.push(`/product/${attachedProd.slug}`);
              }}
              style={[
                styles.commerceCard,
                { backgroundColor: surfaceBg, borderColor: monoBorder },
              ]}
            >
              <View
                style={[
                  styles.commerceThumb,
                  { backgroundColor: colors.card, borderColor: monoBorder },
                ]}
              >
                {attachedProd.thumbnailUrl ? (
                  <Image
                    source={{ uri: attachedProd.thumbnailUrl }}
                    style={styles.avatarImg}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                ) : (
                  <Package size={19} color={monoMuted} />
                )}
              </View>

              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[styles.commerceKind, { color: monoMuted }]} numberOfLines={1}>
                  Produk digital · {attachedProd.storeName}
                </Text>
                <Text style={[styles.commerceTitle, { color: monoFg }]} numberOfLines={1}>
                  {attachedProd.name}
                </Text>
                <View style={styles.commercePriceRow}>
                  <Text style={[styles.commercePrice, TYPOGRAPHY.tabular, { color: monoFg }]}>
                    {formatIDR(attachedProd.discountPrice ?? attachedProd.price)}
                  </Text>
                  {attachedProd.discountPrice != null &&
                  attachedProd.discountPrice < attachedProd.price ? (
                    <Text
                      style={[styles.commerceOrig, TYPOGRAPHY.tabular, { color: monoMuted }]}
                    >
                      {formatIDR(attachedProd.price)}
                    </Text>
                  ) : null}
                </View>
              </View>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Beli cepat ${attachedProd.name}`}
                onPress={(e) => {
                  e.stopPropagation();
                  openQuickCheckout({
                    kind: "product",
                    id: attachedProd.id,
                    slug: attachedProd.slug,
                    name: attachedProd.name,
                    price: attachedProd.price,
                    discountPrice: attachedProd.discountPrice,
                    thumbnailUrl: attachedProd.thumbnailUrl,
                    storeName: attachedProd.storeName,
                    storeSlug: attachedProd.storeSlug,
                  });
                }}
                style={[styles.commerceBuyBtn, { backgroundColor: colors.brandInk }]}
              >
                <ShoppingBag size={13} color={colors.brandInkForeground} />
                <Text style={[styles.commerceBuyText, { color: colors.brandInkForeground }]}>
                  Beli
                </Text>
              </Pressable>
            </Pressable>
          ) : null}

          {/* Kartu Lampiran Jasa Seller */}
          {attachedSvc ? (
            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                router.push(`/service/${attachedSvc.id}`);
              }}
              style={[
                styles.commerceCard,
                { backgroundColor: surfaceBg, borderColor: monoBorder },
              ]}
            >
              <View
                style={[
                  styles.commerceThumb,
                  { backgroundColor: colors.card, borderColor: monoBorder },
                ]}
              >
                {attachedSvc.thumbnailUrl ? (
                  <Image
                    source={{ uri: attachedSvc.thumbnailUrl }}
                    style={styles.avatarImg}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                ) : (
                  <Briefcase size={19} color={monoMuted} />
                )}
              </View>

              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[styles.commerceKind, { color: monoMuted }]} numberOfLines={1}>
                  Jasa seller · {attachedSvc.storeName}
                </Text>
                <Text style={[styles.commerceTitle, { color: monoFg }]} numberOfLines={1}>
                  {attachedSvc.name}
                </Text>
                <Text style={[styles.commercePrice, TYPOGRAPHY.tabular, { color: monoFg }]}>
                  {formatIDR(attachedSvc.price)}
                  {attachedSvc.durationDays ? ` · ${attachedSvc.durationDays} hari` : ""}
                </Text>
              </View>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Pesan jasa ${attachedSvc.name}`}
                onPress={(e) => {
                  e.stopPropagation();
                  openQuickCheckout({
                    kind: "service",
                    id: attachedSvc.id,
                    name: attachedSvc.name,
                    price: attachedSvc.price,
                    durationDays: attachedSvc.durationDays,
                    revisionLimit: attachedSvc.revisionLimit,
                    thumbnailUrl: attachedSvc.thumbnailUrl,
                    storeName: attachedSvc.storeName,
                    storeSlug: attachedSvc.storeSlug,
                  });
                }}
                style={[styles.commerceBuyBtn, { backgroundColor: colors.brandInk }]}
              >
                <Text style={[styles.commerceBuyText, { color: colors.brandInkForeground }]}>
                  Pesan
                </Text>
              </Pressable>
            </Pressable>
          ) : null}

        {/* Ringkasan Interaksi ala Facebook (`#22` / `#44`) */}
        {hasCounts ? (
          <View style={styles.fbStatsRow}>
            {item.likesCount > 0 ? (
              <View style={styles.fbLikesPill}>
                <View style={[styles.fbLikeBadge, { backgroundColor: colors.destructive }]}>
                  <Heart size={9.5} color="#FFFFFF" fill="#FFFFFF" />
                </View>
                <Text style={[styles.fbStatsText, TYPOGRAPHY.tabular, { color: monoMuted }]}>
                  {item.likesCount}
                </Text>
              </View>
            ) : (
              <View />
            )}

            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                handleToggleInlineReplies();
              }}
              style={styles.fbStatsRight}
            >
              {effectiveRepliesCount > 0 ? (
                <Text style={[styles.fbStatsText, TYPOGRAPHY.tabular, { color: monoMuted }]}>
                  {effectiveRepliesCount} komentar
                </Text>
              ) : null}
              {(item.repostsCount ?? 0) > 0 ? (
                <Text style={[styles.fbStatsText, TYPOGRAPHY.tabular, { color: monoMuted }]}>
                  {item.repostsCount} repost
                </Text>
              ) : null}
            </Pressable>
          </View>
        ) : null}

        {/* Baris Aksi Berlabel ala Facebook (`Suka · Komentar · Bagikan`) + Repost & Simpan */}
        <View style={[styles.fbActionBar, { borderTopColor: monoBorder }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={item.likedByMe ? "Batal sukai kiriman" : "Sukai kiriman"}
            accessibilityState={{ selected: item.likedByMe }}
            hitSlop={ACTION_HIT_SLOP}
            onPress={(e) => {
              e.stopPropagation();
              hapticTick();
              if (!item.likedByMe) likeBounce.run();
              onEngage(item.id, "like");
            }}
            style={({ pressed }) => [styles.fbActBtn, pressed && { opacity: 0.65 }]}
          >
            <Animated.View style={{ transform: [{ scale: likeBounce.scale }] }}>
              <Heart
                size={18}
                strokeWidth={1.9}
                color={item.likedByMe ? colors.destructive : monoMuted}
                fill={item.likedByMe ? colors.destructive : "none"}
              />
            </Animated.View>
            <Text
              style={[
                styles.fbActLabel,
                { color: item.likedByMe ? colors.destructiveText : monoMuted },
              ]}
            >
              Suka
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              onOpenComments
                ? `Buka komentar, ${effectiveRepliesCount} komentar`
                : "Balas komentar langsung"
            }
            hitSlop={ACTION_HIT_SLOP}
            onPress={(e) => {
              e.stopPropagation();
              handleToggleInlineReplies();
            }}
            style={({ pressed }) => [styles.fbActBtn, pressed && { opacity: 0.65 }]}
          >
            <MessageCircle
              size={18}
              strokeWidth={inlineOpen ? 2.2 : 1.9}
              color={inlineOpen ? monoFg : monoMuted}
            />
            <Text style={[styles.fbActLabel, { color: inlineOpen ? monoFg : monoMuted }]}>
              Komentar
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Bagikan tautan kiriman"
            hitSlop={ACTION_HIT_SLOP}
            onPress={(e) => {
              e.stopPropagation();
              handleShareTap();
            }}
            style={({ pressed }) => [styles.fbActBtn, pressed && { opacity: 0.65 }]}
          >
            <Share2 size={17} strokeWidth={1.9} color={monoMuted} />
            <Text style={[styles.fbActLabel, { color: monoMuted }]}>Bagikan</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={item.repostedByMe ? "Batalkan repost" : "Repost ke pengikut"}
            accessibilityState={{ selected: Boolean(item.repostedByMe) }}
            hitSlop={ACTION_HIT_SLOP}
            onPress={(e) => {
              e.stopPropagation();
              hapticTick();
              if (!item.repostedByMe) repostBounce.run();
              onEngage(item.id, "repost");
            }}
            style={({ pressed }) => [styles.fbIconActBtn, pressed && { opacity: 0.65 }]}
          >
            <Animated.View style={{ transform: [{ scale: repostBounce.scale }] }}>
              <Repeat2
                size={18}
                strokeWidth={1.9}
                color={item.repostedByMe ? colors.brandInk : monoMuted}
              />
            </Animated.View>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={item.bookmarkedByMe ? "Hapus dari simpanan" : "Simpan kiriman"}
            accessibilityState={{ selected: item.bookmarkedByMe }}
            hitSlop={ACTION_HIT_SLOP}
            onPress={(e) => {
              e.stopPropagation();
              hapticTick();
              if (!item.bookmarkedByMe) saveBounce.run();
              onEngage(item.id, "bookmark");
            }}
            style={({ pressed }) => [styles.fbIconActBtn, pressed && { opacity: 0.65 }]}
          >
            <Animated.View style={{ transform: [{ scale: saveBounce.scale }] }}>
              <Bookmark
                size={17.5}
                strokeWidth={1.9}
                color={item.bookmarkedByMe ? colors.brandInk : monoMuted}
                fill={item.bookmarkedByMe ? colors.brandInk : "none"}
              />
            </Animated.View>
          </Pressable>
        </View>
      </Pressable>

      {/* Ringkasan Balasan Terlipat dengan Mini-Avatar di Ujung Garis Vertikal (seperti Threads) */}
      {enableInlineReplies && !inlineOpen && effectiveRepliesCount > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Lihat ${effectiveRepliesCount} balasan`}
          onPress={handleToggleInlineReplies}
          style={styles.collapsedRepliesRow}
        >
          <View style={styles.miniAvatarsCol}>
            {previewAuthors.length > 0 ? (
              <View style={styles.miniAvatarStack}>
                {previewAuthors.slice(0, 2).map((author, idx) => (
                  <View
                    key={author.id}
                    style={[
                      styles.miniAvatarCircle,
                      {
                        backgroundColor: colors.terasComposeBg,
                        borderColor: colors.terasCanvas,
                        marginLeft: idx > 0 ? -7 : 0,
                        zIndex: 2 - idx,
                      },
                    ]}
                  >
                    {author.avatarUrl ? (
                      <Image
                        source={{ uri: author.avatarUrl }}
                        style={styles.avatarImg}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                      />
                    ) : (
                      <Text style={[styles.miniAvatarInit, { color: monoFg }]}>
                        {(author.name.trim()[0] ?? "U").toUpperCase()}
                      </Text>
                    )}
                  </View>
                ))}
              </View>
            ) : (
              <View
                style={[
                  styles.miniAvatarCircle,
                  { backgroundColor: colors.terasComposeBg, borderColor: colors.terasCanvas },
                ]}
              >
                <MessageCircle size={10} color={monoMuted} />
              </View>
            )}
          </View>
          <Text style={[styles.collapsedRepliesText, TYPOGRAPHY.tabular, { color: monoMuted }]}>
            {effectiveRepliesCount} balasan · Balas
          </Text>
        </Pressable>
      ) : null}

      {/* Bagian Balasan Inline Terbuka + Garis Vertikal Bersambung + Input Balas Cepat */}
      {inlineEnabled && inlineOpen ? (
        <View style={styles.inlineTreeWrap}>
          {inlineRepliesQ.isPending ? (
            <View style={styles.inlineLoadingRow}>
              <View style={styles.railCol}>
                <View style={[styles.verticalRailShort, { backgroundColor: railColor }]} />
              </View>
              <View style={styles.inlineLoadingContent}>
                <ActivityIndicator size="small" color={monoMuted} />
                <Text style={[styles.inlineMetaText, { color: monoMuted }]}>
                  Memuat balasan...
                </Text>
              </View>
            </View>
          ) : null}

          {inlineReplies.map((reply) => (
            <View key={reply.id} style={styles.inlineReplyRow}>
              <View style={styles.railCol}>
                <View
                  style={[
                    styles.replyAvatar,
                    { backgroundColor: colors.terasComposeBg, borderColor: monoBorder },
                  ]}
                >
                  {reply.authorAvatarUrl ? (
                    <Image
                      source={{ uri: reply.authorAvatarUrl }}
                      style={styles.avatarImg}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                      transition={120}
                    />
                  ) : (
                    <Text style={[styles.replyAvatarInit, { color: monoFg }]}>
                      {(reply.authorName.trim()[0] ?? "U").toUpperCase()}
                    </Text>
                  )}
                </View>
                <View style={[styles.verticalRail, { backgroundColor: railColor }]} />
              </View>

              <View style={styles.inlineReplyBodyCol}>
                <View style={styles.replyHeadRow}>
                  <Text style={[styles.replyAuthor, { color: monoFg }]} numberOfLines={1}>
                    {reply.authorHandle || reply.authorName}
                  </Text>
                  {reply.isVerified ? <BadgeCheck size={12.5} color={colors.info} /> : null}
                  <Text style={[styles.replyTime, TYPOGRAPHY.tabular, { color: monoMuted }]}>
                    {shortChatTime(reply.createdAt)}
                  </Text>
                </View>
                <Text style={[styles.replyText, { color: monoFg }]}>{reply.body}</Text>
              </View>
            </View>
          ))}

          {/* Baris Input Balas Langsung di Ujung Garis Vertikal */}
          <View style={styles.inlineComposerRow}>
            <View style={styles.railCol}>
              <View
                style={[
                  styles.composerAvatar,
                  { backgroundColor: colors.terasComposeBg, borderColor: monoBorder },
                ]}
              >
                {currentUserAvatarUrl ? (
                  <Image
                    source={{ uri: currentUserAvatarUrl }}
                    style={styles.avatarImg}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                ) : (
                  <Text style={[styles.composerAvatarInit, { color: monoFg }]}>
                    {((currentUserName ?? "E").trim()[0] ?? "E").toUpperCase()}
                  </Text>
                )}
              </View>
            </View>

            <View style={styles.inlineComposerRight}>
              <View
                style={[
                  styles.inlineInputBox,
                  {
                    backgroundColor: surfaceBg,
                    borderColor: monoBorder,
                  },
                ]}
              >
                <TextInput
                  value={replyDraft}
                  onChangeText={setReplyDraft}
                  maxLength={500}
                  multiline
                  returnKeyType="send"
                  blurOnSubmit={false}
                  onSubmitEditing={handleSubmitInlineReply}
                  placeholder={`Balas ${targetHandleLabel}...`}
                  placeholderTextColor={monoMuted}
                  style={[styles.inlineInput, { color: monoFg }]}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Kirim balasan"
                  disabled={!replyDraft.trim() || inlineReplyMut.isPending}
                  onPress={handleSubmitInlineReply}
                  style={[
                    styles.inlineSendBtn,
                    {
                      backgroundColor: colors.brandInk,
                      opacity: !replyDraft.trim() || inlineReplyMut.isPending ? 0.35 : 1,
                    },
                  ]}
                >
                  {inlineReplyMut.isPending ? (
                    <ActivityIndicator size="small" color={colors.brandInkForeground} />
                  ) : (
                    <SendHorizontal size={14} color={colors.brandInkForeground} strokeWidth={2.2} />
                  )}
                </Pressable>
              </View>

              <View style={styles.inlineFootActions}>
                <Pressable onPress={() => setInlineOpen(false)} hitSlop={6}>
                  <Text style={[styles.inlineFootLink, { color: monoMuted }]}>Tutup balasan</Text>
                </Pressable>
                {onOpenThread ? (
                  <Pressable onPress={() => onOpenThread(item.id)} hitSlop={6}>
                    <Text style={[styles.inlineFootLink, { color: monoFg }]}>
                      Buka halaman utas
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  cardShell: {
    borderBottomWidth: 6,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 6,
  },
  postRow: {
    flexDirection: "row",
    gap: 12,
  },
  railCol: {
    width: 40,
    alignItems: "center",
  },
  avatarWrap: {
    width: 40,
    height: 40,
  },
  editorialWrap: {
    gap: 8,
  },
  pinnedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginBottom: 2,
  },
  editorialHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  editorialAuthorMeta: {
    flex: 1,
    gap: 1,
  },
  inlineFollowChip: {
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  inlineFollowText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 11.5,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  avatarImg: {
    width: "100%",
    height: "100%",
  },
  avatarInit: {
    fontFamily: FONTS.displayBold,
    fontSize: 15,
  },
  followBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: RADIUS.full,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  verticalRail: {
    width: 2,
    flex: 1,
    minHeight: 16,
    marginTop: 6,
    marginBottom: 2,
    borderRadius: 1,
  },
  verticalRailShort: {
    width: 2,
    height: 24,
    borderRadius: 1,
  },
  postCol: {
    flex: 1,
    gap: 6,
    paddingBottom: 2,
  },
  postHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  authorRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  authorName: {
    fontFamily: FONTS.bodySemi,
    fontSize: 14.5,
    flexShrink: 1,
  },
  headRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  timeText: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
  },
  menuBtn: {
    width: 44,
    height: 44,
    marginVertical: -12,
    marginRight: -12,
    alignItems: "center",
    justifyContent: "center",
  },
  mediaHost: {
    position: "relative",
  },
  heartBurst: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  authorStoreChip: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.full,
    paddingHorizontal: 8.5,
    paddingVertical: 2.5,
  },
  authorStoreText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11,
  },
  postBody: {
    fontFamily: FONTS.body,
    fontSize: 15,
    lineHeight: 22.5,
  },
  expandBtn: {
    marginTop: 3,
    alignSelf: "flex-start",
  },
  expandText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  tagWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  tagChip: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.full,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  tagText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11.5,
  },
  singleMediaWrap: {
    width: "100%",
    aspectRatio: 1.25,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  singleMediaImg: {
    width: "100%",
    height: "100%",
  },
  multiMediaRow: {
    gap: 8,
  },
  multiMediaBox: {
    width: 190,
    height: 190,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  multiMediaImg: {
    width: "100%",
    height: "100%",
  },
  bountyCard: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    gap: 4,
  },
  bountyTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  bountyEyebrow: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10.5,
    letterSpacing: 0.4,
  },
  bountyDeadline: {
    fontFamily: FONTS.body,
    fontSize: 11,
  },
  bountyTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 15,
  },
  bountyBudget: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
  },
  commerceCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    padding: 10,
  },
  commerceThumb: {
    width: 48,
    height: 48,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  commerceKind: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11,
  },
  commerceTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
  },
  commercePriceRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
  },
  commercePrice: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13,
  },
  commerceOrig: {
    fontFamily: FONTS.body,
    fontSize: 11,
    textDecorationLine: "line-through",
  },
  commerceBuyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: RADIUS.full,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  commerceBuyText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  fbStatsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 4,
    paddingBottom: 2,
  },
  fbLikesPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  fbLikeBadge: {
    width: 17,
    height: 17,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  fbStatsRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  fbStatsText: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
  },
  fbActionBar: {
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 4,
    paddingTop: 6,
    paddingBottom: 4,
    gap: 2,
  },
  fbActBtn: {
    flex: 1,
    height: 34,
    borderRadius: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  fbActLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
  },
  fbIconActBtn: {
    width: 36,
    height: 34,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  postActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 4,
  },
  postActionsLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 18,
  },
  actBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4.5,
    paddingVertical: 4,
    paddingRight: 2,
  },
  actCount: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
  },
  collapsedRepliesRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingTop: 6,
  },
  miniAvatarsCol: {
    width: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  miniAvatarStack: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  miniAvatarCircle: {
    width: 20,
    height: 20,
    borderRadius: RADIUS.full,
    borderWidth: 1.5,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  miniAvatarInit: {
    fontFamily: FONTS.bodyBold,
    fontSize: 9,
  },
  collapsedRepliesText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 12.5,
  },
  inlineTreeWrap: {
    paddingTop: 4,
  },
  inlineLoadingRow: {
    flexDirection: "row",
    gap: 12,
    alignItems: "center",
    paddingVertical: 4,
  },
  inlineLoadingContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  inlineMetaText: {
    fontFamily: FONTS.body,
    fontSize: 12.5,
  },
  inlineReplyRow: {
    flexDirection: "row",
    gap: 12,
    paddingTop: 6,
  },
  replyAvatar: {
    width: 30,
    height: 30,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  replyAvatarInit: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11.5,
  },
  inlineReplyBodyCol: {
    flex: 1,
    gap: 3,
    paddingBottom: 10,
  },
  replyHeadRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  replyAuthor: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
    flexShrink: 1,
  },
  replyTime: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
  },
  replyText: {
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 19.5,
  },
  inlineComposerRow: {
    flexDirection: "row",
    gap: 12,
    paddingTop: 6,
    alignItems: "flex-start",
  },
  composerAvatar: {
    width: 28,
    height: 28,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 5,
  },
  composerAvatarInit: {
    fontFamily: FONTS.bodyBold,
    fontSize: 11,
  },
  inlineComposerRight: {
    flex: 1,
    gap: 6,
  },
  inlineInputBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 20,
    paddingLeft: 13,
    paddingRight: 5,
    paddingVertical: 4,
    minHeight: 40,
  },
  inlineInput: {
    flex: 1,
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 18,
    maxHeight: 88,
    paddingVertical: 4,
  },
  inlineSendBtn: {
    width: 30,
    height: 30,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  inlineFootActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
  },
  inlineFootLink: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 11.5,
  },
});
