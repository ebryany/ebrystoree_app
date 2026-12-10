import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type ViewToken,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Image } from "expo-image";
import { useVideoPlayer, VideoView } from "expo-video";
import {
  BadgeCheck,
  Bookmark,
  Briefcase,
  Eye,
  Film,
  Flag,
  Heart,
  Maximize2,
  MessageCircle,
  Package,
  Pause,
  Play,
  Plus,
  Repeat2,
  Share2,
  ShoppingBag,
  Volume2,
  VolumeX,
  X,
} from "lucide-react-native";
import {
  formatIDR,
  toSafeUiErrorMessage,
  type TerasPostDTO,
} from "@ebrystore/shared";
import { apiRequest } from "../services/api";
import { hapticMedium, hapticTick } from "../services/haptics";
import { useAppActive, useScreenFocused } from "../services/terasUtils";
import { FONTS, RADIUS, TYPOGRAPHY } from "../theme/tokens";
import { openQuickCheckout } from "./QuickCheckoutSheet";
import {
  appAlert,
  completeActionPill,
  failActionPill,
  startActionPill,
} from "./FeedbackHost";
import { TerasCommentsSheet } from "./TerasCommentsSheet";
import { TerasReportSheet, TerasShareSheet } from "./TerasPostActionSheet";

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")} jt`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")} rb`;
  return String(n);
}

export function promptReportSocialPost(postId: string, currentUserId: string | null) {
  if (!currentUserId) {
    router.push("/(auth)/login");
    return;
  }
  const reasons: Array<{ id: "scam" | "harassment" | "inappropriate" | "spam"; label: string }> = [
    { id: "scam", label: "Penipuan / Scam" },
    { id: "inappropriate", label: "Konten Tidak Pantas" },
    { id: "harassment", label: "Pelecehan / Ujaran Kebencian" },
    { id: "spam", label: "Spam / Promosi Mengganggu" },
  ];

  appAlert(
    "Laporkan ke Moderasi Teras",
    "Pilih alasan laporan. Laporan akan langsung masuk ke antrean moderasi Social Studio.",
    [
      ...reasons.map((r) => ({
        text: r.label,
        onPress: () => {
          const pillId = startActionPill("Mengirim laporan...");
          void apiRequest(`/v1/teras/posts/${postId}/report`, {
            method: "POST",
            body: { reason: r.id },
          })
            .then(() => {
              completeActionPill(pillId, "Laporan diterima moderasi");
            })
            .catch((err) => {
              failActionPill(pillId, toSafeUiErrorMessage(err));
            });
        },
      })),
      { text: "Batal", style: "cancel" },
    ],
  );
}

/**
 * Pemutar Klip Reels inline di dalam feed beranda/detail utas:
 * - Lazy-activated (hanya menginisialisasi ExoPlayer saat diketuk agar scroll feed tetap 100-120fps)
 * - Mendukung Play/Pause inline, Mute/Unmute, serta tombol ekspansi layar penuh.
 */
export const InlineReelPlayer = React.memo(function InlineReelPlayer({
  item,
  borderColor,
  onExpand,
  isVisible,
}: {
  item: TerasPostDTO;
  borderColor: string;
  onExpand?: (post: TerasPostDTO) => void;
  /** Kartu terlihat di layar. Kosong berarti tidak dikelola host (perilaku lama). */
  isVisible?: boolean;
}) {
  const [activated, setActivated] = useState(false);
  const [muted, setMuted] = useState(false);
  const [paused, setPaused] = useState(false);
  const focused = useScreenFocused();
  const appActive = useAppActive();

  // FlashList mendaur ulang kartu: kiriman baru harus mulai dari poster, bukan memutar video lama.
  const [seenId, setSeenId] = useState(item.id);
  if (seenId !== item.id) {
    setSeenId(item.id);
    setActivated(false);
    setPaused(false);
    setMuted(false);
  }

  // Lepas dekoder video saat kartu keluar dari layar agar feed tetap ringan.
  useEffect(() => {
    if (isVisible === false) {
      setActivated(false);
      setPaused(false);
    }
  }, [isVisible]);

  const effectivePaused = paused || !focused || !appActive;

  return (
    <View style={[styles.inlineWrap, { borderColor }]}>
      {activated && item.videoUrl ? (
        <ActiveInlineExoVideo
          uri={item.videoUrl}
          postId={item.id}
          posterUrl={item.videoPosterUrl ?? null}
          muted={muted}
          paused={effectivePaused}
          onTogglePause={() => setPaused((p) => !p)}
        />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Putar Klip Reels"
          onPress={(e) => {
            e.stopPropagation();
            if (item.videoUrl) {
              setActivated(true);
              setPaused(false);
            } else if (onExpand) {
              onExpand(item);
            }
          }}
          style={StyleSheet.absoluteFill}
        >
          {item.videoPosterUrl ? (
            <Image
              source={{ uri: item.videoPosterUrl }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              cachePolicy="memory-disk"
              recyclingKey={`reel-poster-${item.id}`}
            />
          ) : (
            <View style={[StyleSheet.absoluteFill, styles.emptyPosterBg]}>
              <Film size={32} color="rgba(255,255,255,0.45)" />
            </View>
          )}
          <View style={styles.centerPlayWrap}>
            <View style={styles.centerPlayCircle}>
              <Play size={22} color="#FFFFFF" fill="#FFFFFF" style={{ marginLeft: 2 }} />
            </View>
          </View>
        </Pressable>
      )}

      {/* Top overlay: badge Reels + views + durasi */}
      <View pointerEvents="box-none" style={styles.inlineTopBar}>
        <View style={styles.reelPill}>
          <Film size={12} color="#FFFFFF" />
          <Text style={styles.reelPillText}>
            Reels{item.videoDurationSec ? ` · ${item.videoDurationSec}d` : ""}
          </Text>
        </View>
        {(item.viewsCount ?? 0) > 0 ? (
          <View style={styles.reelPill}>
            <Eye size={12} color="#FFFFFF" />
            <Text style={[styles.reelPillText, TYPOGRAPHY.tabular]}>
              {formatCompactCount(item.viewsCount ?? 0)}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Bottom-right controls: mute + expand */}
      <View style={styles.inlineBottomRight}>
        {activated ? (
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            accessibilityLabel={muted ? "Aktifkan suara video" : "Bisukan video"}
            onPress={(e) => {
              e.stopPropagation();
              setMuted((m) => !m);
            }}
            style={styles.miniControlBtn}
          >
            {muted ? <VolumeX size={15} color="#FFFFFF" /> : <Volume2 size={15} color="#FFFFFF" />}
          </Pressable>
        ) : null}
        {onExpand && item.videoUrl ? (
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            accessibilityLabel="Buka Reels layar penuh"
            onPress={(e) => {
              e.stopPropagation();
              setPaused(true);
              onExpand(item);
            }}
            style={styles.miniControlBtn}
          >
            <Maximize2 size={14} color="#FFFFFF" />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
});

function ActiveInlineExoVideo({
  uri,
  postId,
  posterUrl,
  muted,
  paused,
  onTogglePause,
}: {
  uri: string;
  postId: string;
  posterUrl: string | null;
  muted: boolean;
  paused: boolean;
  onTogglePause: () => void;
}) {
  const [ready, setReady] = useState(false);
  const viewSentRef = useRef(false);

  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = muted;
    p.play();
  });

  useEffect(() => {
    player.muted = muted;
  }, [player, muted]);

  useEffect(() => {
    if (paused) player.pause();
    else player.play();
  }, [player, paused]);

  useEffect(() => {
    const sub = player.addListener("statusChange", ({ status }) => {
      if (status === "readyToPlay") {
        setReady(true);
        if (!viewSentRef.current) {
          viewSentRef.current = true;
          void apiRequest(`/v1/teras/reels/${postId}/view`, { method: "POST" }).catch(() => {});
        }
      }
    });
    return () => {
      sub.remove();
    };
  }, [player, postId]);

  return (
    <Pressable
      onPress={(e) => {
        e.stopPropagation();
        onTogglePause();
      }}
      style={StyleSheet.absoluteFill}
    >
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        nativeControls={false}
        surfaceType="textureView"
      />
      {!ready ? (
        <View style={[StyleSheet.absoluteFill, styles.loadingVeil]}>
          {posterUrl ? (
            <Image source={{ uri: posterUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
          ) : null}
          <ActivityIndicator color="#FFFFFF" />
        </View>
      ) : null}
      {paused && ready ? (
        <View style={styles.centerPlayWrap}>
          <View style={styles.centerPlayCircle}>
            <Play size={22} color="#FFFFFF" fill="#FFFFFF" style={{ marginLeft: 2 }} />
          </View>
        </View>
      ) : null}
    </Pressable>
  );
}

interface ReelSlideItemProps {
  item: TerasPostDTO;
  height: number;
  width: number;
  isActive: boolean;
  muted: boolean;
  currentUserId: string | null;
  onToggleMute: () => void;
  onEngage: (postId: string, action: "like" | "bookmark" | "repost") => void;
  onFollow?: (authorId: string) => void;
  onOpenComments: (postId: string) => void;
  onOpenShare: (postId: string) => void;
  onOpenReport: (postId: string) => void;
}

const FullScreenReelSlide = React.memo(function FullScreenReelSlide({
  item,
  height,
  width,
  isActive,
  muted,
  currentUserId,
  onToggleMute,
  onEngage,
  onFollow,
  onOpenComments,
  onOpenShare,
  onOpenReport,
}: ReelSlideItemProps) {
  const [userPaused, setUserPaused] = useState(false);
  const [fastSpeed, setFastSpeed] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const lastTapRef = useRef(0);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const viewRecordedRef = useRef(false);
  const heartAnim = useRef(new Animated.Value(0)).current;

  const player = useVideoPlayer(item.videoUrl ?? "", (p) => {
    p.loop = true;
    p.muted = muted;
  });

  useEffect(() => {
    player.muted = muted;
  }, [player, muted]);

  useEffect(() => {
    player.playbackRate = fastSpeed ? 2.0 : 1.0;
  }, [player, fastSpeed]);

  useEffect(() => {
    if (!item.videoUrl) return;
    if (isActive && !userPaused) {
      player.play();
      if (!viewRecordedRef.current) {
        viewRecordedRef.current = true;
        void apiRequest(`/v1/teras/reels/${item.id}/view`, { method: "POST" }).catch(() => {});
      }
    } else {
      player.pause();
      if (!isActive) setUserPaused(false);
    }
  }, [isActive, userPaused, player, item.id, item.videoUrl]);

  useEffect(() => {
    const sub = player.addListener("statusChange", ({ status }) => {
      setBuffering(status === "loading");
    });
    return () => {
      sub.remove();
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
    };
  }, [player]);

  const triggerHeartBurst = useCallback(() => {
    heartAnim.setValue(0);
    Animated.sequence([
      Animated.spring(heartAnim, {
        toValue: 1,
        friction: 5,
        tension: 120,
        useNativeDriver: true,
      }),
      Animated.timing(heartAnim, {
        toValue: 0,
        duration: 280,
        delay: 220,
        useNativeDriver: true,
      }),
    ]).start();
  }, [heartAnim]);

  const handleVideoTap = useCallback(() => {
    const now = Date.now();
    if (now - lastTapRef.current < 260) {
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      triggerHeartBurst();
      hapticMedium();
      if (!item.likedByMe) {
        onEngage(item.id, "like");
      }
      lastTapRef.current = 0;
      return;
    }
    lastTapRef.current = now;
    singleTapTimerRef.current = setTimeout(() => {
      setUserPaused((p) => !p);
      singleTapTimerRef.current = null;
    }, 260);
  }, [item.id, item.likedByMe, onEngage, triggerHeartBurst]);

  const isMine = Boolean(currentUserId && currentUserId === item.authorId);
  const canFollow = Boolean(!isMine && !item.followedByMe && onFollow);
  const attachedProd = item.attachedProduct;
  const attachedSvc = item.attachedService;

  return (
    <View style={[styles.slideRoot, { width, height }]}>
      <Pressable
        onPress={handleVideoTap}
        onLongPress={() => setFastSpeed(true)}
        onPressOut={() => {
          if (fastSpeed) setFastSpeed(false);
        }}
        delayLongPress={240}
        style={StyleSheet.absoluteFill}
      >
        {item.videoUrl ? (
          <VideoView
            player={player}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            nativeControls={false}
            surfaceType="textureView"
          />
        ) : null}

        {buffering && item.videoPosterUrl ? (
          <Image
            source={{ uri: item.videoPosterUrl }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="memory-disk"
          />
        ) : null}

        {buffering && isActive ? (
          <View pointerEvents="none" style={styles.centerPlayWrap}>
            <ActivityIndicator size="large" color="#FFFFFF" />
          </View>
        ) : null}

        {userPaused && !buffering ? (
          <View pointerEvents="none" style={styles.centerPlayWrap}>
            <View style={styles.centerPlayCircleLg}>
              <Play size={28} color="#FFFFFF" fill="#FFFFFF" style={{ marginLeft: 3 }} />
            </View>
          </View>
        ) : null}

        {/* Double-tap heart burst (100% native driver) */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.centerHeartBurst,
            {
              opacity: heartAnim,
              transform: [
                {
                  scale: heartAnim.interpolate({
                    inputRange: [0, 0.5, 1],
                    outputRange: [0.4, 1.22, 1],
                  }),
                },
              ],
            },
          ]}
        >
          <Heart size={82} color="#FF3040" fill="#FF3040" />
        </Animated.View>
      </Pressable>

      {/* Top right controls: speed badge + mute */}
      <View pointerEvents="box-none" style={styles.slideTopRight}>
        {fastSpeed ? (
          <View style={styles.speedPill}>
            <Text style={styles.speedPillText}>2× Cepat</Text>
          </View>
        ) : null}
        <Pressable
          accessibilityLabel={muted ? "Aktifkan suara" : "Bisukan suara"}
          onPress={onToggleMute}
          style={styles.roundGlassBtn}
        >
          {muted ? <VolumeX size={18} color="#FFFFFF" /> : <Volume2 size={18} color="#FFFFFF" />}
        </Pressable>
      </View>

      {/* Right vertical action rail ala Reels */}
      <View style={styles.rightRail}>
        <View style={styles.railAvatarWrap}>
          <Pressable
            onPress={() => {
              if (item.authorStoreSlug) router.push(`/store/${item.authorStoreSlug}`);
            }}
            style={styles.railAvatarRing}
          >
            {item.authorAvatarUrl ? (
              <Image
                source={{ uri: item.authorAvatarUrl }}
                style={styles.railAvatarImg}
                contentFit="cover"
                cachePolicy="memory-disk"
                recyclingKey={`reel-av-${item.authorId}`}
              />
            ) : (
              <Text style={styles.railAvatarInitial}>
                {item.authorName.slice(0, 1).toUpperCase()}
              </Text>
            )}
          </Pressable>
          {canFollow ? (
            <Pressable
              accessibilityRole="button"
              hitSlop={12}
              accessibilityLabel={`Ikuti ${item.authorName}`}
              onPress={() => onFollow?.(item.authorId)}
              style={styles.railFollowBadge}
            >
              <Plus size={12} color="#FFFFFF" strokeWidth={2.8} />
            </Pressable>
          ) : null}
        </View>

        <Pressable
          accessibilityLabel="Sukai Reels"
          onPress={() => {
            hapticTick();
            onEngage(item.id, "like");
          }}
          style={styles.railBtn}
        >
          <Heart
            size={28}
            color={item.likedByMe ? "#FF3040" : "#FFFFFF"}
            fill={item.likedByMe ? "#FF3040" : "none"}
            strokeWidth={2}
          />
          <Text style={[styles.railCount, TYPOGRAPHY.tabular]}>
            {formatCompactCount(item.likesCount)}
          </Text>
        </Pressable>

        <Pressable
          accessibilityLabel="Komentar"
          onPress={() => onOpenComments(item.id)}
          style={styles.railBtn}
        >
          <MessageCircle size={27} color="#FFFFFF" strokeWidth={2} />
          <Text style={[styles.railCount, TYPOGRAPHY.tabular]}>
            {formatCompactCount(item.repliesCount)}
          </Text>
        </Pressable>

        <Pressable
          accessibilityLabel="Repost"
          onPress={() => onEngage(item.id, "repost")}
          style={styles.railBtn}
        >
          <Repeat2
            size={26}
            color={item.repostedByMe ? "#4ADE80" : "#FFFFFF"}
            strokeWidth={2}
          />
          <Text style={[styles.railCount, TYPOGRAPHY.tabular]}>
            {formatCompactCount(item.repostsCount ?? 0)}
          </Text>
        </Pressable>

        <Pressable
          accessibilityLabel="Simpan"
          onPress={() => onEngage(item.id, "bookmark")}
          style={styles.railBtn}
        >
          <Bookmark
            size={25}
            color={item.bookmarkedByMe ? "#FACC15" : "#FFFFFF"}
            fill={item.bookmarkedByMe ? "#FACC15" : "none"}
            strokeWidth={2}
          />
        </Pressable>

        <Pressable accessibilityLabel="Bagikan" onPress={() => onOpenShare(item.id)} style={styles.railBtn}>
          <Share2 size={24} color="#FFFFFF" strokeWidth={2} />
        </Pressable>

        <Pressable
          accessibilityLabel="Laporkan ke Moderasi"
          onPress={() => onOpenReport(item.id)}
          style={styles.railBtn}
        >
          <Flag size={20} color="rgba(255,255,255,0.82)" strokeWidth={1.9} />
        </Pressable>
      </View>

      {/* Bottom scrim: author, caption, views, and shoppable card */}
      <View pointerEvents="box-none" style={styles.bottomOverlay}>
        <View style={styles.authorLine}>
          <Text style={styles.authorName} numberOfLines={1}>
            {item.authorName}
          </Text>
          {item.isVerified ? (
            <BadgeCheck
              size={15}
              color={item.verificationTier === "official_brand" ? "#FACC15" : "#38BDF8"}
              fill={item.verificationTier === "official_brand" ? "#FACC15" : "#38BDF8"}
            />
          ) : null}
          {item.authorHandle ? (
            <Text style={styles.authorHandle} numberOfLines={1}>
              @{item.authorHandle}
            </Text>
          ) : null}
        </View>

        {item.body ? (
          <Pressable onPress={() => setCaptionExpanded((v) => !v)}>
            <Text style={styles.captionText} numberOfLines={captionExpanded ? 6 : 2}>
              {item.body}
            </Text>
          </Pressable>
        ) : null}

        <View style={styles.metaRow}>
          <Eye size={13} color="rgba(255,255,255,0.75)" />
          <Text style={[styles.metaText, TYPOGRAPHY.tabular]}>
            {formatCompactCount(Math.max(item.viewsCount ?? 0, isActive ? 1 : 0))} tayangan
          </Text>
          {item.videoDurationSec ? (
            <Text style={[styles.metaText, TYPOGRAPHY.tabular]}>· {item.videoDurationSec}d</Text>
          ) : null}
          {userPaused ? (
            <View style={styles.pausedTag}>
              <Pause size={10} color="#FFFFFF" />
              <Text style={styles.pausedTagText}>Dijeda</Text>
            </View>
          ) : null}
        </View>

        {attachedProd ? (
          <Pressable
            onPress={() =>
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
              })
            }
            style={styles.shopPill}
          >
            <View style={styles.shopIconWrap}>
              <Package size={15} color="#0A0A0A" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.shopTitle} numberOfLines={1}>
                {attachedProd.name}
              </Text>
              <Text style={[styles.shopPrice, TYPOGRAPHY.tabular]}>
                {formatIDR(attachedProd.discountPrice ?? attachedProd.price)}
              </Text>
            </View>
            <View style={styles.shopCta}>
              <ShoppingBag size={12} color="#0A0A0A" />
              <Text style={styles.shopCtaText}>Beli</Text>
            </View>
          </Pressable>
        ) : attachedSvc ? (
          <Pressable
            onPress={() =>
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
              })
            }
            style={styles.shopPill}
          >
            <View style={styles.shopIconWrap}>
              <Briefcase size={15} color="#0A0A0A" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.shopTitle} numberOfLines={1}>
                {attachedSvc.name}
              </Text>
              <Text style={[styles.shopPrice, TYPOGRAPHY.tabular]}>
                {formatIDR(attachedSvc.price)}
              </Text>
            </View>
            <View style={styles.shopCta}>
              <Text style={styles.shopCtaText}>Pesan</Text>
            </View>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
});

export interface FullScreenReelFeedProps {
  reels: TerasPostDTO[];
  containerHeight: number;
  currentUserId: string | null;
  currentUserName?: string | null;
  currentUserAvatarUrl?: string | null;
  initialIndex?: number;
  refreshing?: boolean;
  onRefresh?: () => void;
  onEngage: (postId: string, action: "like" | "bookmark" | "repost") => void;
  onFollow?: (authorId: string) => void;
  /**
   * Opsional. Bila kosong, feed membuka sheet balasan sendiri (juga di dalam Modal),
   * tanpa menutup pemutar.
   */
  onOpenComments?: (postId: string) => void;
}

export function FullScreenReelFeed({
  reels,
  containerHeight,
  currentUserId,
  currentUserName,
  currentUserAvatarUrl,
  initialIndex = 0,
  refreshing = false,
  onRefresh,
  onEngage,
  onFollow,
  onOpenComments,
}: FullScreenReelFeedProps) {
  const { width } = useWindowDimensions();
  const [activeIndex, setActiveIndex] = useState(initialIndex);
  const [muted, setMuted] = useState(false);
  const [commentsId, setCommentsId] = useState<string | null>(null);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [shareId, setShareId] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [reportId, setReportId] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const focused = useScreenFocused();
  const appActive = useAppActive();
  const playbackAllowed = focused && appActive;

  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 70 }).current;
  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: Array<ViewToken> }) => {
      const first = viewableItems.find((v) => v.isViewable && v.index != null);
      if (first && typeof first.index === "number") {
        setActiveIndex(first.index);
      }
    },
  ).current;

  const slideHeight = Math.max(420, containerHeight);

  const handleToggleMute = useCallback(() => setMuted((m) => !m), []);

  const handleOpenComments = useCallback(
    (postId: string) => {
      if (onOpenComments) {
        onOpenComments(postId);
        return;
      }
      setCommentsId(postId);
      setCommentsOpen(true);
    },
    [onOpenComments],
  );
  const handleOpenShare = useCallback((postId: string) => {
    setShareId(postId);
    setShareOpen(true);
  }, []);
  const handleOpenReport = useCallback((postId: string) => {
    setReportId(postId);
    setReportOpen(true);
  }, []);
  const closeComments = useCallback(() => setCommentsOpen(false), []);
  const closeShare = useCallback(() => setShareOpen(false), []);
  const closeReport = useCallback(() => setReportOpen(false), []);

  const renderSlide = useCallback(
    ({ item, index }: { item: TerasPostDTO; index: number }) => (
      <FullScreenReelSlide
        item={item}
        width={width}
        height={slideHeight}
        isActive={index === activeIndex && playbackAllowed}
        muted={muted}
        currentUserId={currentUserId}
        onToggleMute={handleToggleMute}
        onEngage={onEngage}
        onFollow={onFollow}
        onOpenComments={handleOpenComments}
        onOpenShare={handleOpenShare}
        onOpenReport={handleOpenReport}
      />
    ),
    [
      width,
      slideHeight,
      activeIndex,
      playbackAllowed,
      muted,
      currentUserId,
      handleToggleMute,
      onEngage,
      onFollow,
      handleOpenComments,
      handleOpenShare,
      handleOpenReport,
    ],
  );

  const commentsPost = commentsId ? (reels.find((r) => r.id === commentsId) ?? null) : null;
  const sharePost = shareId ? (reels.find((r) => r.id === shareId) ?? null) : null;

  return (
    <>
      <FlatList
        data={reels}
        keyExtractor={(item) => item.id}
        renderItem={renderSlide}
        extraData={activeIndex}
        pagingEnabled
        decelerationRate="fast"
        showsVerticalScrollIndicator={false}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewabilityConfig}
        initialScrollIndex={initialIndex > 0 && initialIndex < reels.length ? initialIndex : undefined}
        getItemLayout={(_, index) => ({
          length: slideHeight,
          offset: slideHeight * index,
          index,
        })}
        windowSize={3}
        initialNumToRender={1}
        maxToRenderPerBatch={2}
        removeClippedSubviews={Platform.OS === "android"}
        refreshing={refreshing}
        onRefresh={onRefresh}
        style={styles.feedList}
      />
      <TerasCommentsSheet
        visible={commentsOpen}
        post={commentsPost}
        currentUserId={currentUserId}
        currentUserName={currentUserName}
        currentUserAvatarUrl={currentUserAvatarUrl}
        onClose={closeComments}
      />
      <TerasShareSheet
        visible={shareOpen}
        post={sharePost}
        onClose={closeShare}
        onEngage={currentUserId ? onEngage : undefined}
      />
      <TerasReportSheet
        visible={reportOpen}
        postId={reportId}
        currentUserId={currentUserId}
        onClose={closeReport}
      />
    </>
  );
}

/** Modal layar penuh untuk membuka Klip Reels yang diketuk dari feed Untuk Anda / Profil. */
export function ReelsViewerModal({
  visible,
  reels,
  initialPostId,
  currentUserId,
  currentUserName,
  currentUserAvatarUrl,
  onClose,
  onEngage,
  onFollow,
}: {
  visible: boolean;
  reels: TerasPostDTO[];
  initialPostId: string | null;
  currentUserId: string | null;
  currentUserName?: string | null;
  currentUserAvatarUrl?: string | null;
  onClose: () => void;
  onEngage: (postId: string, action: "like" | "bookmark" | "repost") => void;
  onFollow?: (authorId: string) => void;
}) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const initialIdx = initialPostId
    ? Math.max(0, reels.findIndex((r) => r.id === initialPostId))
    : 0;

  if (!visible || reels.length === 0) return null;

  return (
    <Modal visible={visible} animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.modalRoot}>
        <FullScreenReelFeed
          reels={reels}
          containerHeight={height}
          initialIndex={initialIdx}
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          currentUserAvatarUrl={currentUserAvatarUrl}
          onEngage={onEngage}
          onFollow={onFollow}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tutup pemutar Reels"
          onPress={() => {
            hapticTick();
            onClose();
          }}
          style={[styles.modalCloseBtn, { top: insets.top + 8 }]}
        >
          <X size={22} color="#FFFFFF" />
        </Pressable>
      </View>
    </Modal>
  );
}


const styles = StyleSheet.create({
  inlineWrap: {
    width: "100%",
    aspectRatio: 9 / 12,
    maxHeight: 420,
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: "#0D0E10",
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 8,
  },
  emptyPosterBg: {
    backgroundColor: "#141519",
    alignItems: "center",
    justifyContent: "center",
  },
  loadingVeil: {
    backgroundColor: "rgba(0,0,0,0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  centerPlayWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  centerPlayCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "rgba(0,0,0,0.58)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    alignItems: "center",
    justifyContent: "center",
  },
  centerPlayCircleLg: {
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: "rgba(0,0,0,0.52)",
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.32)",
    alignItems: "center",
    justifyContent: "center",
  },
  inlineTopBar: {
    position: "absolute",
    top: 10,
    left: 10,
    right: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  reelPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(0,0,0,0.58)",
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
  },
  reelPillText: {
    color: "#FFFFFF",
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
  },
  inlineBottomRight: {
    position: "absolute",
    bottom: 10,
    right: 10,
    flexDirection: "row",
    gap: 8,
  },
  miniControlBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(0,0,0,0.62)",
    alignItems: "center",
    justifyContent: "center",
  },
  slideRoot: {
    backgroundColor: "#000000",
    overflow: "hidden",
  },
  centerHeartBurst: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  slideTopRight: {
    position: "absolute",
    top: 14,
    right: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  speedPill: {
    backgroundColor: "rgba(0,0,0,0.68)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
  },
  speedPillText: {
    color: "#FFFFFF",
    fontFamily: FONTS.bodyBold,
    fontSize: 11,
  },
  roundGlassBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(0,0,0,0.48)",
    alignItems: "center",
    justifyContent: "center",
  },
  rightRail: {
    position: "absolute",
    right: 12,
    bottom: 24,
    alignItems: "center",
    gap: 16,
  },
  railAvatarWrap: {
    alignItems: "center",
    marginBottom: 4,
  },
  railAvatarRing: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: "#FFFFFF",
    backgroundColor: "#26262A",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  railAvatarImg: { width: "100%", height: "100%" },
  railAvatarInitial: { color: "#FFFFFF", fontFamily: FONTS.bodyBold, fontSize: 16 },
  railFollowBadge: {
    position: "absolute",
    bottom: -7,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "#FF3040",
    borderWidth: 1.5,
    borderColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  railBtn: {
    alignItems: "center",
    gap: 3,
    minWidth: 44,
  },
  railCount: {
    color: "#FFFFFF",
    fontFamily: FONTS.bodySemi,
    fontSize: 11,
    textShadowColor: "rgba(0,0,0,0.65)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  bottomOverlay: {
    position: "absolute",
    left: 14,
    right: 76,
    bottom: 20,
    gap: 7,
  },
  authorLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  authorName: {
    color: "#FFFFFF",
    fontFamily: FONTS.bodyBold,
    fontSize: 15,
    textShadowColor: "rgba(0,0,0,0.7)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  authorHandle: {
    color: "rgba(255,255,255,0.78)",
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  captionText: {
    color: "#FFFFFF",
    fontFamily: FONTS.body,
    fontSize: 13.5,
    lineHeight: 19,
    textShadowColor: "rgba(0,0,0,0.7)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  metaText: {
    color: "rgba(255,255,255,0.78)",
    fontFamily: FONTS.bodyMedium,
    fontSize: 11.5,
  },
  pausedTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "rgba(0,0,0,0.58)",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADIUS.full,
    marginLeft: 4,
  },
  pausedTagText: {
    color: "#FFFFFF",
    fontFamily: FONTS.bodySemi,
    fontSize: 10,
  },
  shopPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    backgroundColor: "rgba(255,255,255,0.95)",
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 2,
  },
  shopIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: "#EFEFF2",
    alignItems: "center",
    justifyContent: "center",
  },
  shopTitle: {
    color: "#0A0A0A",
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
  },
  shopPrice: {
    color: "#0A0A0A",
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
  },
  shopCta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#F2F2F4",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
  },
  shopCtaText: {
    color: "#0A0A0A",
    fontFamily: FONTS.bodyBold,
    fontSize: 11.5,
  },
  feedList: {
    flex: 1,
    backgroundColor: "#000000",
  },
  modalRoot: {
    flex: 1,
    backgroundColor: "#000000",
  },
  modalCloseBtn: {
    position: "absolute",
    left: 14,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(0,0,0,0.58)",
    alignItems: "center",
    justifyContent: "center",
  },
});
