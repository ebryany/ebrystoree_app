import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  KeyboardAvoidingView,
  Linking,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import { Image } from "expo-image";
import * as Clipboard from "expo-clipboard";
import { useVideoPlayer, VideoView } from "expo-video";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BadgeCheck,
  BellOff,
  BellRing,
  Check,
  Copy,
  ExternalLink,
  Eye,
  Flag,
  MessageCircle,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  SendHorizontal,
  ShoppingBag,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react-native";
import {
  STORY_REACTIONS,
  formatIDR,
  formatStoryRemainingTime,
  getStoryCanvasPreset,
  safeExternalHref,
  shortChatTime,
  toSafeUiErrorMessage,
  type StoryGroupDTO,
  type StoryItemDTO,
  type StoryPollStateDTO,
  type StoryReactionKeyDTO,
  type StoryViewersResponseDTO,
} from "@ebrystore/shared";

import { apiRequest } from "../services/api";
import { hapticLight, hapticSuccess, hapticTick } from "../services/haptics";
import { FONTS, RADIUS, TYPOGRAPHY } from "../theme/tokens";
import { openQuickCheckout } from "./QuickCheckoutSheet";
import { showToast } from "./FeedbackHost";

const { width: SCREEN_W } = Dimensions.get("window");

const REACTION_EMOJI: Record<StoryReactionKeyDTO, string> = Object.fromEntries(
  STORY_REACTIONS.map((r) => [r.key, r.emoji]),
) as Record<StoryReactionKeyDTO, string>;

function StoryVideoSlide({
  uri,
  paused,
  muted,
  onEnded,
}: {
  uri: string;
  paused: boolean;
  muted: boolean;
  onEnded: () => void;
}) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = false;
    p.muted = muted;
    if (!paused) p.play();
  });

  useEffect(() => {
    player.muted = muted;
  }, [player, muted]);

  useEffect(() => {
    if (paused) player.pause();
    else player.play();
  }, [player, paused]);

  useEffect(() => {
    const sub = player.addListener("playToEnd", () => {
      onEnded();
    });
    return () => sub.remove();
  }, [player, onEnded]);

  return (
    <VideoView
      player={player}
      style={[StyleSheet.absoluteFill, { width: "100%", height: "100%" }]}
      contentFit="contain"
      nativeControls={false}
      allowsFullscreen={false}
    />
  );
}

export function TerasStoryViewerModal({
  visible,
  groups,
  initialGroupIndex,
  isAuthenticated,
  onClose,
  onOpenComposer,
  onStorySeen,
}: {
  visible: boolean;
  groups: StoryGroupDTO[];
  initialGroupIndex: number;
  isAuthenticated: boolean;
  onClose: () => void;
  onOpenComposer?: () => void;
  onStorySeen?: (storyId: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();

  const [groupIdx, setGroupIdx] = useState(0);
  const [slideIdx, setSlideIdx] = useState(0);
  const [userPaused, setUserPaused] = useState(false);
  const [holdPaused, setHoldPaused] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [viewersOpen, setViewersOpen] = useState(false);

  const [replyText, setReplyText] = useState("");
  const [sendingReply, setSendingReply] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [reactionOverrides, setReactionOverrides] = useState<
    Record<string, StoryReactionKeyDTO | null>
  >({});
  const [pollOverrides, setPollOverrides] = useState<Record<string, StoryPollStateDTO>>({});
  const [mutedAuthorOverrides, setMutedAuthorOverrides] = useState<Record<string, boolean>>({});
  const [stageWidth, setStageWidth] = useState(SCREEN_W);

  const viewedRef = useRef<Set<string>>(new Set());
  const progressAnim = useRef(new Animated.Value(0)).current;
  const progressValRef = useRef(0);

  useEffect(() => {
    const id = progressAnim.addListener(({ value }) => {
      progressValRef.current = value;
    });
    return () => progressAnim.removeListener(id);
  }, [progressAnim]);

  useEffect(() => {
    if (!visible || groups.length === 0) return;
    const safeG = Math.min(Math.max(0, initialGroupIndex), groups.length - 1);
    const target = groups[safeG];
    const firstUnseen = target ? target.stories.findIndex((s) => !s.viewerSeen) : -1;
    setGroupIdx(safeG);
    setSlideIdx(firstUnseen >= 0 ? firstUnseen : 0);
    setUserPaused(false);
    setHoldPaused(false);
    setInputFocused(false);
    setMenuOpen(false);
    setViewersOpen(false);
    setReplyText("");
    progressAnim.setValue(0);
    progressValRef.current = 0;
  }, [visible, initialGroupIndex, groups.length, progressAnim]);

  const activeGroup: StoryGroupDTO | null = groups[groupIdx] ?? null;
  const activeStory: StoryItemDTO | null = activeGroup?.stories[slideIdx] ?? null;
  const isOwner = Boolean(activeGroup?.author.isSelf);
  const isPaused = userPaused || holdPaused || inputFocused || menuOpen || viewersOpen;

  const goNextSlide = useCallback(() => {
    progressAnim.setValue(0);
    progressValRef.current = 0;
    setMenuOpen(false);
    setViewersOpen(false);
    if (!activeGroup) {
      onClose();
      return;
    }
    if (slideIdx + 1 < activeGroup.stories.length) {
      setSlideIdx((s) => s + 1);
      return;
    }
    if (groupIdx + 1 < groups.length) {
      const nextG = groups[groupIdx + 1]!;
      const nextUnseen = nextG.stories.findIndex((s) => !s.viewerSeen);
      setGroupIdx((g) => g + 1);
      setSlideIdx(nextUnseen >= 0 ? nextUnseen : 0);
      return;
    }
    onClose();
  }, [activeGroup, groupIdx, groups, onClose, progressAnim, slideIdx]);

  const goNextGroup = useCallback(() => {
    progressAnim.setValue(0);
    progressValRef.current = 0;
    setMenuOpen(false);
    setViewersOpen(false);
    if (groupIdx + 1 < groups.length) {
      const nextG = groups[groupIdx + 1]!;
      const nextUnseen = nextG.stories.findIndex((s) => !s.viewerSeen);
      setGroupIdx((g) => g + 1);
      setSlideIdx(nextUnseen >= 0 ? nextUnseen : 0);
      return;
    }
    onClose();
  }, [groupIdx, groups, onClose, progressAnim]);

  const goPrevGroup = useCallback(() => {
    progressAnim.setValue(0);
    progressValRef.current = 0;
    setMenuOpen(false);
    setViewersOpen(false);
    if (groupIdx > 0) {
      setGroupIdx((g) => g - 1);
      setSlideIdx(0);
    } else {
      setSlideIdx(0);
    }
  }, [groupIdx, progressAnim]);

  const swipeHandlersRef = useRef({ goNextGroup, goPrevGroup, onClose });
  swipeHandlersRef.current = { goNextGroup, goPrevGroup, onClose };

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) =>
        (Math.abs(g.dx) > 22 && Math.abs(g.dx) > Math.abs(g.dy) * 1.15) ||
        (g.dy > 28 && g.dy > Math.abs(g.dx) * 1.25),
      onPanResponderGrant: () => setHoldPaused(true),
      onPanResponderRelease: (_e, g) => {
        setHoldPaused(false);
        if (g.dy > 85 && g.dy > Math.abs(g.dx)) {
          hapticTick();
          swipeHandlersRef.current.onClose();
        } else if (g.dx < -48) {
          hapticTick();
          swipeHandlersRef.current.goNextGroup();
        } else if (g.dx > 48) {
          hapticTick();
          swipeHandlersRef.current.goPrevGroup();
        }
      },
      onPanResponderTerminate: () => setHoldPaused(false),
    }),
  ).current;

  const goPrevSlide = useCallback(() => {
    progressAnim.setValue(0);
    progressValRef.current = 0;
    setMenuOpen(false);
    setViewersOpen(false);
    if (slideIdx > 0) {
      setSlideIdx((s) => s - 1);
      return;
    }
    if (groupIdx > 0) {
      const prevG = groups[groupIdx - 1]!;
      setGroupIdx((g) => g - 1);
      setSlideIdx(Math.max(0, prevG.stories.length - 1));
    }
  }, [groupIdx, groups, progressAnim, slideIdx]);

  // Reset progress when slide changes
  useEffect(() => {
    progressAnim.setValue(0);
    progressValRef.current = 0;
  }, [activeStory?.id, progressAnim]);

  // Native-driver smooth progress bar animation
  useEffect(() => {
    if (!visible || !activeStory) return;
    if (isPaused) {
      progressAnim.stopAnimation();
      return;
    }
    const totalMs = Math.max(3000, (activeStory.durationSec || 5) * 1000);
    const remainingMs = Math.max(120, Math.round((1 - progressValRef.current) * totalMs));
    const anim = Animated.timing(progressAnim, {
      toValue: 1,
      duration: remainingMs,
      useNativeDriver: true,
    });
    anim.start(({ finished }) => {
      if (finished && activeStory.storyType !== "video") {
        goNextSlide();
      }
    });
    return () => anim.stop();
  }, [visible, activeStory?.id, activeStory?.durationSec, activeStory?.storyType, isPaused, goNextSlide, progressAnim]);

  // Mark viewed once per unseen slide
  useEffect(() => {
    if (!visible || !activeStory || !isAuthenticated) return;
    if (activeStory.viewerSeen || viewedRef.current.has(activeStory.id)) return;
    viewedRef.current.add(activeStory.id);
    onStorySeen?.(activeStory.id);
    void apiRequest(`/v1/stories/${activeStory.id}/view`, { method: "POST" }).catch(() => {});
  }, [visible, activeStory, isAuthenticated, onStorySeen]);

  const viewersQ = useQuery({
    queryKey: ["mobile-story-viewers", activeStory?.id ?? ""],
    queryFn: async () =>
      (await apiRequest<StoryViewersResponseDTO>(`/v1/stories/${activeStory!.id}/viewers`)).data,
    enabled: visible && viewersOpen && isOwner && Boolean(activeStory?.id),
    staleTime: 10_000,
  });

  const currentReaction: StoryReactionKeyDTO | null = useMemo(() => {
    if (!activeStory) return null;
    if (activeStory.id in reactionOverrides) return reactionOverrides[activeStory.id] ?? null;
    return activeStory.viewerReaction;
  }, [activeStory, reactionOverrides]);

  const currentPoll: StoryPollStateDTO | null = useMemo(() => {
    if (!activeStory) return null;
    if (activeStory.id in pollOverrides) return pollOverrides[activeStory.id] ?? null;
    return activeStory.pollState;
  }, [activeStory, pollOverrides]);

  const isAuthorMuted = activeGroup
    ? (mutedAuthorOverrides[activeGroup.author.id] ?? activeGroup.isMuted)
    : false;

  async function handleReact(key: StoryReactionKeyDTO) {
    if (!activeStory) return;
    if (!isAuthenticated) {
      onClose();
      router.push("/(auth)/login");
      return;
    }
    hapticLight();
    const prev = currentReaction;
    const optimistic = prev === key ? null : key;
    setReactionOverrides((m) => ({ ...m, [activeStory.id]: optimistic }));
    try {
      const res = (
        await apiRequest<{ viewerReaction: StoryReactionKeyDTO | null }>(
          `/v1/stories/${activeStory.id}/react`,
          { method: "POST", body: { reaction: key } },
        )
      ).data;
      setReactionOverrides((m) => ({ ...m, [activeStory.id]: res.viewerReaction }));
      if (res.viewerReaction) {
        showToast({ title: `Reaksi ${REACTION_EMOJI[res.viewerReaction]} terkirim`, kind: "success" });
      }
    } catch (err) {
      setReactionOverrides((m) => ({ ...m, [activeStory.id]: prev }));
      showToast({ title: toSafeUiErrorMessage(err), kind: "error" });
    }
  }

  async function handleVotePoll(optionIndex: number) {
    if (!activeStory) return;
    if (!isAuthenticated) {
      onClose();
      router.push("/(auth)/login");
      return;
    }
    hapticTick();
    const prevState = pollOverrides[activeStory.id] ?? activeStory.pollState ?? null;
    if (prevState && Array.isArray(prevState.options)) {
      const options = prevState.options.map((opt) => ({ ...opt }));
      const prevIdx = prevState.viewerVoteIndex;
      if (typeof prevIdx === "number" && prevIdx >= 0 && prevIdx < options.length) {
        options[prevIdx]!.votes = Math.max(0, options[prevIdx]!.votes - 1);
      }
      if (optionIndex >= 0 && optionIndex < options.length) {
        options[optionIndex]!.votes += 1;
      }
      const totalVotes = options.reduce((sum, opt) => sum + opt.votes, 0);
      setPollOverrides((m) => ({
        ...m,
        [activeStory.id]: {
          ...prevState,
          options,
          totalVotes,
          viewerVoteIndex: optionIndex,
        },
      }));
    }
    try {
      const res = (
        await apiRequest<{ pollState: StoryPollStateDTO }>(
          `/v1/stories/${activeStory.id}/poll-vote`,
          { method: "POST", body: { optionIndex } },
        )
      ).data;
      setPollOverrides((m) => ({ ...m, [activeStory.id]: res.pollState }));
      void queryClient.invalidateQueries({ queryKey: ["teras-stories"] });
    } catch (err) {
      if (prevState) {
        setPollOverrides((m) => ({ ...m, [activeStory.id]: prevState }));
      }
      showToast({ title: toSafeUiErrorMessage(err), kind: "error" });
    }
  }

  async function handleSendReply() {
    if (!activeStory || !activeGroup || sendingReply) return;
    const trimmed = replyText.trim();
    if (!trimmed) return;
    if (!isAuthenticated) {
      onClose();
      router.push("/(auth)/login");
      return;
    }
    setSendingReply(true);
    try {
      const res = (
        await apiRequest<{
          routedToChat: boolean;
          inquiryId: string | null;
          storeName: string | null;
        }>(`/v1/stories/${activeStory.id}/reply`, {
          method: "POST",
          body: { body: trimmed },
        })
      ).data;
      setReplyText("");
      setInputFocused(false);
      hapticSuccess();
      if (res.routedToChat && res.inquiryId) {
        showToast({
          title: `Terkirim ke Chat ${res.storeName ?? activeGroup.author.displayName}`,
          kind: "success",
        });
      } else {
        showToast({
          title: `Tanggapan terkirim ke @${activeGroup.author.handle}`,
          kind: "success",
        });
      }
    } catch (err) {
      showToast({ title: toSafeUiErrorMessage(err), kind: "error" });
    } finally {
      setSendingReply(false);
    }
  }

  async function handleDeleteCurrent() {
    if (!activeStory || deleting) return;
    setDeleting(true);
    try {
      await apiRequest(`/v1/stories/${activeStory.id}`, { method: "DELETE" });
      setMenuOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["teras-stories"] });
      void queryClient.invalidateQueries({ queryKey: ["creator-stories"] });
      showToast({ title: "Story dihapus", kind: "info" });
      onClose();
    } catch (err) {
      showToast({ title: toSafeUiErrorMessage(err), kind: "error" });
    } finally {
      setDeleting(false);
    }
  }

  async function handleToggleMuteAuthor() {
    if (!activeGroup || isOwner) return;
    setMenuOpen(false);
    try {
      const res = (
        await apiRequest<{ muted: boolean }>(
          `/v1/stories/authors/${activeGroup.author.id}/mute`,
          { method: "POST" },
        )
      ).data;
      setMutedAuthorOverrides((m) => ({ ...m, [activeGroup.author.id]: res.muted }));
      void queryClient.invalidateQueries({ queryKey: ["teras-stories"] });
      showToast({
        title: res.muted
          ? `Story @${activeGroup.author.handle} dibisukan`
          : `Story @${activeGroup.author.handle} dibunyikan`,
        kind: "info",
      });
    } catch (err) {
      showToast({ title: toSafeUiErrorMessage(err), kind: "error" });
    }
  }

  async function handleReportCurrent() {
    if (!activeStory) return;
    setMenuOpen(false);
    try {
      await apiRequest(`/v1/stories/${activeStory.id}/report`, {
        method: "POST",
        body: { reason: "inappropriate" },
      });
      showToast({ title: "Laporan Story diterima", kind: "info" });
    } catch (err) {
      showToast({ title: toSafeUiErrorMessage(err), kind: "error" });
    }
  }

  function handleOpenCommerce() {
    if (!activeStory) return;
    const prod = activeStory.attachedProduct;
    const svc = activeStory.attachedService;
    onClose();
    if (prod) {
      openQuickCheckout({
        kind: "product",
        id: prod.id,
        slug: prod.slug,
        name: prod.name,
        price: prod.price,
        discountPrice: prod.discountPrice,
        thumbnailUrl: prod.thumbnailUrl,
        storeName: prod.storeName,
        storeSlug: prod.storeSlug,
      });
    } else if (svc) {
      openQuickCheckout({
        kind: "service",
        id: svc.id,
        name: svc.name,
        price: svc.price,
        durationDays: svc.durationDays,
        revisionLimit: svc.revisionLimit,
        thumbnailUrl: svc.thumbnailUrl,
        storeName: svc.storeName,
        storeSlug: svc.storeSlug,
      });
    }
  }

  if (!visible || !activeGroup || !activeStory) return null;

  const preset = getStoryCanvasPreset(activeStory.textStyle?.preset);
  const voucherStickers = activeStory.stickers.filter((s) => s.type === "voucher");
  const linkStickers = activeStory.stickers.filter((s) => s.type === "link");
  const attachedItem = activeStory.attachedProduct ?? activeStory.attachedService;

  return (
    <Modal
      visible={visible}
      animationType="fade"
      statusBarTranslucent
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        onLayout={(e) => {
          const w = Math.round(e.nativeEvent.layout.width);
          if (w > 0 && w !== stageWidth) setStageWidth(w);
        }}
        {...panResponder.panHandlers}
        style={[
          styles.root,
          { backgroundColor: activeStory.storyType === "text" ? preset.bgHex : "#050708" },
        ]}
      >
        {/* Stage media */}
        <Pressable
          onPress={(e) => {
            if (menuOpen) {
              setMenuOpen(false);
              return;
            }
            const x = e.nativeEvent.locationX;
            if (x < stageWidth * 0.3) goPrevSlide();
            else goNextSlide();
          }}
          onLongPress={() => setHoldPaused(true)}
          onPressOut={() => {
            if (holdPaused) setHoldPaused(false);
          }}
          delayLongPress={180}
          style={StyleSheet.absoluteFill}
        >
          {activeStory.storyType === "text" ? (
            <View
              style={[
                styles.textStage,
                { alignItems: activeStory.textStyle?.align === "left" ? "flex-start" : "center" },
              ]}
            >
              <Text
                style={[
                  styles.textStageBody,
                  {
                    color: preset.textHex,
                    textAlign: activeStory.textStyle?.align === "left" ? "left" : "center",
                    fontFamily:
                      activeStory.textStyle?.font === "mono"
                        ? FONTS.monoSemi
                        : activeStory.textStyle?.font === "sans"
                          ? FONTS.bodySemi
                          : FONTS.displayBold,
                    fontSize: activeStory.textStyle?.font === "mono" ? 20 : 25,
                  },
                ]}
              >
                {activeStory.caption}
              </Text>
            </View>
          ) : activeStory.storyType === "video" && activeStory.mediaUrl ? (
            <StoryVideoSlide
              key={activeStory.id}
              uri={activeStory.mediaUrl}
              paused={isPaused}
              muted={muted}
              onEnded={goNextSlide}
            />
          ) : activeStory.mediaUrl ? (
            <Image
              key={activeStory.id}
              source={{ uri: activeStory.mediaUrl }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={120}
            />
          ) : (
            <View style={styles.emptyMedia}>
              <Text style={styles.emptyMediaText}>Media Story tidak tersedia.</Text>
            </View>
          )}
        </Pressable>

        {/* Top Header Overlay */}
        <View
          pointerEvents="box-none"
          style={[styles.topOverlay, { paddingTop: Math.max(insets.top + 8, 18) }]}
        >
          {/* Segmented Progress Bars */}
          <View style={styles.progressRow}>
            {activeGroup.stories.map((st, idx) => (
              <View key={st.id} style={styles.progressTrack}>
                {idx < slideIdx ? (
                  <View style={[styles.progressFill, { width: "100%" }]} />
                ) : idx === slideIdx ? (
                  <Animated.View
                    style={[
                      styles.progressFill,
                      {
                        width: "100%",
                        transform: [{ scaleX: progressAnim }],
                        transformOrigin: "left",
                      } as any,
                    ]}
                  />
                ) : null}
              </View>
            ))}
          </View>

          {/* Author & Controls */}
          <View style={styles.headerRow}>
            <Pressable
              onPress={() => {
                onClose();
                if (isOwner) router.navigate("/(buyer)/account");
                else router.push(`/user/${encodeURIComponent(activeGroup.author.handle)}` as never);
              }}
              style={styles.authorBtn}
            >
              <View style={styles.authorAvatar}>
                {activeGroup.author.avatarUrl ? (
                  <Image
                    source={{ uri: activeGroup.author.avatarUrl }}
                    style={styles.authorAvatarImg}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                ) : (
                  <Text style={styles.authorInit}>
                    {(activeGroup.author.displayName[0] ?? "E").toUpperCase()}
                  </Text>
                )}
              </View>
              <View style={{ flex: 1 }}>
                <View style={styles.authorNameRow}>
                  <Text style={styles.authorName} numberOfLines={1}>
                    {activeGroup.author.displayName}
                  </Text>
                  {activeGroup.author.isVerified ? (
                    <BadgeCheck size={14} color="#4CD4C0" />
                  ) : null}
                </View>
                <Text style={styles.authorMeta} numberOfLines={1}>
                  {shortChatTime(activeStory.createdAt)} ·{" "}
                  {formatStoryRemainingTime(activeStory.expiresAt)}
                </Text>
              </View>
            </Pressable>

            <View style={styles.headerActions}>
              <Pressable
                accessibilityLabel={userPaused ? "Lanjutkan Story" : "Jeda Story"}
                onPress={() => setUserPaused((p) => !p)}
                style={styles.iconCircle}
              >
                {userPaused ? (
                  <Play size={15} color="#FFFFFF" fill="#FFFFFF" />
                ) : (
                  <Pause size={15} color="#FFFFFF" />
                )}
              </Pressable>

              {activeStory.storyType === "video" ? (
                <Pressable
                  accessibilityLabel={muted ? "Aktifkan suara" : "Bisukan suara"}
                  onPress={() => setMuted((m) => !m)}
                  style={styles.iconCircle}
                >
                  {muted ? (
                    <VolumeX size={16} color="#FFFFFF" />
                  ) : (
                    <Volume2 size={16} color="#FFFFFF" />
                  )}
                </Pressable>
              ) : null}

              <Pressable
                accessibilityLabel="Opsi lainnya"
                onPress={() => setMenuOpen((o) => !o)}
                style={styles.iconCircle}
              >
                <MoreHorizontal size={16} color="#FFFFFF" />
              </Pressable>

              <Pressable
                accessibilityLabel="Tutup Story"
                onPress={onClose}
                style={styles.iconCircle}
              >
                <X size={17} color="#FFFFFF" />
              </Pressable>
            </View>
          </View>

          {menuOpen ? (
            <View style={styles.menuPopover}>
              {isOwner ? (
                <Pressable
                  disabled={deleting}
                  onPress={() => void handleDeleteCurrent()}
                  style={styles.menuItem}
                >
                  <Trash2 size={15} color="#FDA4AF" />
                  <Text style={[styles.menuText, { color: "#FDA4AF" }]}>
                    {deleting ? "Menghapus..." : "Hapus Story ini"}
                  </Text>
                </Pressable>
              ) : (
                <>
                  <Pressable onPress={() => void handleToggleMuteAuthor()} style={styles.menuItem}>
                    {isAuthorMuted ? (
                      <BellRing size={15} color="#FFFFFF" />
                    ) : (
                      <BellOff size={15} color="#FFFFFF" />
                    )}
                    <Text style={styles.menuText}>
                      {isAuthorMuted ? "Bunyikan Story" : "Bisukan Story"}
                    </Text>
                  </Pressable>
                  <Pressable onPress={() => void handleReportCurrent()} style={styles.menuItem}>
                    <Flag size={15} color="#FDA4AF" />
                    <Text style={[styles.menuText, { color: "#FDA4AF" }]}>Laporkan Story</Text>
                  </Pressable>
                </>
              )}
            </View>
          ) : null}
        </View>

        {/* Bottom Stickers + Caption + Reply / Viewers */}
        <View
          pointerEvents="box-none"
          style={[styles.bottomOverlay, { paddingBottom: Math.max(insets.bottom + 10, 18) }]}
        >
          {/* Shoppable Commerce Sticker */}
          {attachedItem ? (
            <Pressable onPress={handleOpenCommerce} style={styles.commerceCard}>
              <View style={styles.commerceThumb}>
                {attachedItem.thumbnailUrl ? (
                  <Image
                    source={{ uri: attachedItem.thumbnailUrl }}
                    style={StyleSheet.absoluteFill}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                ) : (
                  <ShoppingBag size={18} color="#4CD4C0" />
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.commerceTitle} numberOfLines={1}>
                  {attachedItem.name}
                </Text>
                <Text style={[styles.commercePrice, TYPOGRAPHY.tabular]}>
                  {formatIDR(
                    "discountPrice" in attachedItem && attachedItem.discountPrice != null
                      ? attachedItem.discountPrice
                      : attachedItem.price,
                  )}
                </Text>
              </View>
              <View style={styles.commerceBtn}>
                <Text style={styles.commerceBtnText}>
                  {activeStory.attachedProduct ? "Beli cepat" : "Pesan"}
                </Text>
              </View>
            </Pressable>
          ) : null}

          {/* Poll Sticker */}
          {currentPoll ? (
            <View style={styles.pollCard}>
              <Text style={styles.pollQuestion}>{currentPoll.question}</Text>
              <View style={{ gap: 6, marginTop: 8 }}>
                {currentPoll.options.map((opt, idx) => {
                  const showResults = currentPoll.viewerVoteIndex !== null || isOwner;
                  const pct =
                    currentPoll.totalVotes > 0
                      ? Math.round((opt.votes / currentPoll.totalVotes) * 100)
                      : 0;
                  const picked = currentPoll.viewerVoteIndex === idx;
                  return (
                    <Pressable
                      key={idx}
                      onPress={() => void handleVotePoll(idx)}
                      style={[
                        styles.pollOption,
                        picked && { borderColor: "#4CD4C0", backgroundColor: "rgba(14,124,113,0.32)" },
                      ]}
                    >
                      {showResults ? (
                        <View style={[styles.pollBar, { width: `${pct}%` }]} />
                      ) : null}
                      <Text style={styles.pollOptLabel} numberOfLines={1}>
                        {opt.label}
                      </Text>
                      {showResults ? (
                        <Text style={[styles.pollPct, TYPOGRAPHY.tabular]}>{pct}%</Text>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
              <Text style={[styles.pollCount, TYPOGRAPHY.tabular]}>
                {currentPoll.totalVotes} suara
              </Text>
            </View>
          ) : null}

          {/* Voucher Stickers */}
          {voucherStickers.map((st, idx) =>
            st.type === "voucher" ? (
              <View key={`v-${idx}`} style={styles.voucherCard}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.voucherTitle}>{st.title}</Text>
                  <Text style={styles.voucherCode}>{st.code}</Text>
                </View>
                <Pressable
                  onPress={() => {
                    void Clipboard.setStringAsync(st.code);
                    setCopiedCode(st.code);
                    showToast({ title: `Kode ${st.code} disalin`, kind: "success" });
                    setTimeout(() => setCopiedCode(null), 1600);
                  }}
                  style={styles.voucherCopyBtn}
                >
                  {copiedCode === st.code ? (
                    <Check size={14} color="#FDE68A" />
                  ) : (
                    <Copy size={14} color="#FDE68A" />
                  )}
                  <Text style={styles.voucherCopyText}>
                    {copiedCode === st.code ? "Disalin" : "Salin"}
                  </Text>
                </Pressable>
              </View>
            ) : null,
          )}

          {/* Safe External Link Stickers */}
          {linkStickers.map((st, idx) => {
            if (st.type !== "link") return null;
            const href = safeExternalHref(st.url);
            if (!href) return null;
            return (
              <Pressable
                key={`l-${idx}`}
                onPress={() => void Linking.openURL(href)}
                style={styles.linkPill}
              >
                <ExternalLink size={13} color="#4CD4C0" />
                <Text style={styles.linkText} numberOfLines={1}>
                  {st.label}
                </Text>
              </Pressable>
            );
          })}

          {/* Caption for Photo / Video */}
          {activeStory.storyType !== "text" && activeStory.caption ? (
            <View style={styles.captionBox}>
              <Text style={styles.captionText}>{activeStory.caption}</Text>
            </View>
          ) : null}

          {/* Footer Bar */}
          {isOwner ? (
            <View style={styles.ownerFooter}>
              <Pressable onPress={() => setViewersOpen(true)} style={styles.viewersBtn}>
                <Eye size={15} color="#FFFFFF" />
                <Text style={[styles.viewersBtnText, TYPOGRAPHY.tabular]}>
                  Dilihat {activeStory.viewsCount}
                </Text>
                {activeStory.repliesCount > 0 ? (
                  <View style={styles.replyBadge}>
                    <Text style={styles.replyBadgeText}>{activeStory.repliesCount} balasan</Text>
                  </View>
                ) : null}
              </Pressable>
              {onOpenComposer ? (
                <Pressable
                  onPress={() => {
                    onClose();
                    onOpenComposer();
                  }}
                  style={styles.addSlideBtn}
                >
                  <Plus size={14} color="#111418" />
                  <Text style={styles.addSlideText}>Tambah</Text>
                </Pressable>
              ) : null}
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              {/* 6 Quick Emoji Reactions */}
              <View style={styles.reactRow}>
                {STORY_REACTIONS.map((r) => {
                  const active = currentReaction === r.key;
                  return (
                    <Pressable
                      key={r.key}
                      accessibilityLabel={`Reaksi ${r.label}`}
                      onPress={() => void handleReact(r.key)}
                      style={[styles.reactPill, active && styles.reactPillActive]}
                    >
                      <Text style={styles.reactEmoji}>{r.emoji}</Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Floating Translucent Reply Input (Referensi Row 2 Screen 2 + WhatsApp Dual-Smart) */}
              <View style={styles.replyRow}>
                <TextInput
                  value={replyText}
                  onFocus={() => setInputFocused(true)}
                  onBlur={() => setInputFocused(false)}
                  onChangeText={setReplyText}
                  maxLength={500}
                  placeholder={
                    activeGroup.author.storeName
                      ? `Balas ke Chat ${activeGroup.author.storeName}...`
                      : `Kirim tanggapan ke @${activeGroup.author.handle}...`
                  }
                  placeholderTextColor="rgba(255,255,255,0.68)"
                  returnKeyType="send"
                  onSubmitEditing={() => void handleSendReply()}
                  style={styles.replyInput}
                />
                <Pressable
                  disabled={sendingReply || !replyText.trim()}
                  onPress={() => void handleSendReply()}
                  style={[
                    styles.sendCircle,
                    (!replyText.trim() || sendingReply) && { opacity: 0.45 },
                  ]}
                >
                  {sendingReply ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <SendHorizontal size={17} color="#FFFFFF" />
                  )}
                </Pressable>
              </View>
            </View>
          )}
        </View>

        {/* Owner Viewers & Replies Sheet */}
        {viewersOpen && isOwner ? (
          <View style={[StyleSheet.absoluteFill, { justifyContent: "flex-end", zIndex: 30 }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Tutup panel penonton"
              onPress={() => setViewersOpen(false)}
              style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.45)" }]}
            />
            <View style={[styles.viewersSheet, { paddingBottom: Math.max(insets.bottom + 12, 20) }]}>
              <View
                style={{
                  alignSelf: "center",
                  width: 38,
                  height: 4,
                  borderRadius: 2,
                  backgroundColor: "rgba(255,255,255,0.28)",
                  marginTop: 8,
                  marginBottom: 2,
                }}
              />
              <View style={styles.viewersHeader}>
              <View>
                <Text style={styles.viewersTitle}>Penonton & Balasan</Text>
                <Text style={[styles.viewersSub, TYPOGRAPHY.tabular]}>
                  {activeStory.viewsCount} dilihat · {activeStory.reactionsCount} reaksi
                </Text>
              </View>
              <Pressable onPress={() => setViewersOpen(false)} style={styles.iconCircle}>
                <X size={16} color="#FFFFFF" />
              </Pressable>
            </View>
            <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={{ padding: 16, gap: 14 }}>
              {viewersQ.isPending ? (
                <ActivityIndicator color="#4CD4C0" style={{ paddingVertical: 28 }} />
              ) : (
                <>
                  {(viewersQ.data?.replies?.length ?? 0) > 0 ? (
                    <View style={{ gap: 8 }}>
                      <Text style={styles.sheetSectionLabel}>BALASAN MASUK</Text>
                      {viewersQ.data!.replies.map((rep) => (
                        <View key={rep.id} style={styles.replyCard}>
                          <View style={styles.replyCardTop}>
                            <Text style={styles.replySender}>{rep.sender.displayName}</Text>
                            <Text style={styles.replyTime}>{shortChatTime(rep.createdAt)}</Text>
                          </View>
                          <Text style={styles.replyBody}>{rep.body}</Text>
                          {rep.inquiryId ? (
                            <Pressable
                              onPress={() => {
                                onClose();
                                router.push(`/chat/${rep.inquiryId}` as never);
                              }}
                              style={styles.replyChatLink}
                            >
                              <MessageCircle size={13} color="#4CD4C0" />
                              <Text style={styles.replyChatText}>Lanjutkan di Chat Toko</Text>
                            </Pressable>
                          ) : null}
                        </View>
                      ))}
                    </View>
                  ) : null}

                  <View style={{ gap: 8 }}>
                    <Text style={styles.sheetSectionLabel}>
                      PENONTON ({viewersQ.data?.viewers?.length ?? 0})
                    </Text>
                    {(viewersQ.data?.viewers?.length ?? 0) === 0 ? (
                      <Text style={styles.emptyViewersText}>Belum ada penonton untuk Story ini.</Text>
                    ) : (
                      viewersQ.data!.viewers.map((v) => (
                        <Pressable
                          key={v.viewer.id}
                          onPress={() => {
                            onClose();
                            router.push(`/user/${encodeURIComponent(v.viewer.handle)}` as never);
                          }}
                          style={styles.viewerRow}
                        >
                          <View style={styles.viewerAvatar}>
                            {v.viewer.avatarUrl ? (
                              <Image
                                source={{ uri: v.viewer.avatarUrl }}
                                style={StyleSheet.absoluteFill}
                                contentFit="cover"
                                cachePolicy="memory-disk"
                              />
                            ) : (
                              <Text style={styles.authorInit}>
                                {(v.viewer.displayName[0] ?? "E").toUpperCase()}
                              </Text>
                            )}
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.viewerName}>{v.viewer.displayName}</Text>
                            <Text style={styles.viewerMeta}>
                              @{v.viewer.handle} · {shortChatTime(v.viewedAt)}
                            </Text>
                          </View>
                          {v.reaction ? (
                            <Text style={{ fontSize: 18 }}>{REACTION_EMOJI[v.reaction]}</Text>
                          ) : null}
                        </Pressable>
                      ))
                    )}
                  </View>
                </>
              )}
            </ScrollView>
            </View>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  textStage: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 28,
    paddingVertical: 110,
  },
  textStageBody: {
    lineHeight: 34,
    letterSpacing: -0.4,
  },
  emptyMedia: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyMediaText: {
    fontFamily: FONTS.bodyMedium,
    fontSize: 14,
    color: "rgba(255,255,255,0.7)",
  },
  topOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 14,
    paddingBottom: 20,
    backgroundColor: "rgba(0,0,0,0.28)",
  },
  progressRow: {
    flexDirection: "row",
    gap: 4,
    marginBottom: 12,
  },
  progressTrack: {
    flex: 1,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.3)",
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    backgroundColor: "#FFFFFF",
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  authorBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  authorAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(255,255,255,0.18)",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.3)",
  },
  authorAvatarImg: { width: 36, height: 36 },
  authorInit: {
    fontFamily: FONTS.displayBold,
    fontSize: 14,
    color: "#FFFFFF",
  },
  authorNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  authorName: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
    color: "#FFFFFF",
  },
  authorMeta: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: "rgba(255,255,255,0.78)",
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  iconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(0,0,0,0.42)",
    alignItems: "center",
    justifyContent: "center",
  },
  menuPopover: {
    position: "absolute",
    right: 14,
    top: 96,
    width: 196,
    borderRadius: 14,
    backgroundColor: "rgba(17,21,24,0.96)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    padding: 6,
    zIndex: 50,
  },
  menuItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 10,
  },
  menuText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    color: "#FFFFFF",
  },
  bottomOverlay: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 14,
    paddingTop: 22,
    gap: 10,
    backgroundColor: "rgba(0,0,0,0.38)",
  },
  commerceCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 16,
    backgroundColor: "rgba(10,14,17,0.84)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    padding: 10,
  },
  commerceThumb: {
    width: 44,
    height: 44,
    borderRadius: 11,
    backgroundColor: "rgba(255,255,255,0.1)",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  commerceTitle: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    color: "#FFFFFF",
  },
  commercePrice: {
    fontFamily: FONTS.displayBold,
    fontSize: 13,
    color: "#4CD4C0",
    marginTop: 2,
  },
  commerceBtn: {
    backgroundColor: "#0E7C71",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  commerceBtnText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
    color: "#FFFFFF",
  },
  pollCard: {
    borderRadius: 16,
    backgroundColor: "rgba(10,14,17,0.84)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    padding: 12,
  },
  pollQuestion: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13.5,
    color: "#FFFFFF",
  },
  pollOption: {
    position: "relative",
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    backgroundColor: "rgba(255,255,255,0.1)",
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  pollBar: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: "rgba(76,212,192,0.28)",
  },
  pollOptLabel: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
    color: "#FFFFFF",
    flex: 1,
  },
  pollPct: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
    color: "#FFFFFF",
    marginLeft: 8,
  },
  pollCount: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: "rgba(255,255,255,0.65)",
    marginTop: 6,
  },
  voucherCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 16,
    backgroundColor: "rgba(10,14,17,0.86)",
    borderWidth: 1,
    borderColor: "rgba(244,185,60,0.45)",
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  voucherTitle: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10.5,
    color: "#FDE68A",
    textTransform: "uppercase",
  },
  voucherCode: {
    fontFamily: FONTS.monoSemi,
    fontSize: 15,
    color: "#FFFFFF",
    letterSpacing: 1,
    marginTop: 2,
  },
  voucherCopyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "rgba(244,185,60,0.45)",
    backgroundColor: "rgba(244,185,60,0.18)",
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  voucherCopyText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 12,
    color: "#FDE68A",
  },
  linkPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: RADIUS.full,
    backgroundColor: "rgba(10,14,17,0.84)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  linkText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12.5,
    color: "#FFFFFF",
  },
  captionBox: {
    borderRadius: 12,
    backgroundColor: "rgba(0,0,0,0.52)",
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  captionText: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 19,
    color: "#FFFFFF",
  },
  ownerFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 2,
  },
  viewersBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.24)",
    backgroundColor: "rgba(255,255,255,0.14)",
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  viewersBtnText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13,
    color: "#FFFFFF",
  },
  replyBadge: {
    backgroundColor: "#0E7C71",
    borderRadius: RADIUS.full,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  replyBadgeText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10.5,
    color: "#FFFFFF",
  },
  addSlideBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: RADIUS.full,
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  addSlideText: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13,
    color: "#111418",
  },
  reactRow: {
    flexDirection: "row",
    gap: 6,
  },
  reactPill: {
    flex: 1,
    height: 36,
    borderRadius: RADIUS.full,
    backgroundColor: "rgba(255,255,255,0.14)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  reactPillActive: {
    backgroundColor: "rgba(14,124,113,0.45)",
    borderColor: "#4CD4C0",
  },
  reactEmoji: { fontSize: 16 },
  replyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  replyInput: {
    flex: 1,
    height: 44,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.3)",
    backgroundColor: "rgba(0,0,0,0.48)",
    paddingHorizontal: 16,
    fontFamily: FONTS.body,
    fontSize: 13.5,
    color: "#FFFFFF",
  },
  sendCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#0E7C71",
    alignItems: "center",
    justifyContent: "center",
  },
  viewersSheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "#111518",
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
  },
  viewersHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255,255,255,0.12)",
  },
  viewersTitle: {
    fontFamily: FONTS.displayBold,
    fontSize: 15.5,
    color: "#FFFFFF",
  },
  viewersSub: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: "rgba(255,255,255,0.65)",
    marginTop: 2,
  },
  sheetSectionLabel: {
    fontFamily: FONTS.bodyBold,
    fontSize: 10.5,
    letterSpacing: 0.7,
    color: "rgba(255,255,255,0.55)",
  },
  replyCard: {
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.06)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    padding: 10,
    gap: 4,
  },
  replyCardTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  replySender: {
    fontFamily: FONTS.bodyBold,
    fontSize: 13,
    color: "#FFFFFF",
  },
  replyTime: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: "rgba(255,255,255,0.55)",
  },
  replyBody: {
    fontFamily: FONTS.body,
    fontSize: 13,
    lineHeight: 18,
    color: "rgba(255,255,255,0.88)",
  },
  replyChatLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 4,
  },
  replyChatText: {
    fontFamily: FONTS.bodySemi,
    fontSize: 12,
    color: "#4CD4C0",
  },
  emptyViewersText: {
    fontFamily: FONTS.body,
    fontSize: 13,
    color: "rgba(255,255,255,0.6)",
    textAlign: "center",
    paddingVertical: 14,
  },
  viewerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 6,
  },
  viewerAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(255,255,255,0.14)",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  viewerName: {
    fontFamily: FONTS.bodySemi,
    fontSize: 13.5,
    color: "#FFFFFF",
  },
  viewerMeta: {
    fontFamily: FONTS.body,
    fontSize: 11.5,
    color: "rgba(255,255,255,0.6)",
  },
});
