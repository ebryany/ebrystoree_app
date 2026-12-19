import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  BellOff,
  BellRing,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  Flag,
  Link2,
  Loader2,
  MessageCircle,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Send,
  ShoppingBag,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "@/components/icons/lucide-compat";

import { openMiniChat } from "@/components/chat/mini-chat-dock";
import { openQuickCheckout } from "@/components/ebry/quick-checkout-sheet";
import { addToCart } from "@/lib/cart-store";
import { formatRupiah } from "@/lib/format";
import {
  deleteSocialStory,
  listMyStoryViewers,
  markStoryViewed,
  reactToStory,
  replyToStory,
  reportSocialStory,
  toggleMuteStoryAuthor,
  voteStoryPoll,
} from "@/lib/social-stories.functions";
import {
  STORY_REACTIONS,
  formatStoryRemainingTime,
  getStoryCanvasPreset,
  type StoryGroup,
  type StoryItem,
  type StoryPollState,
  type StoryReactionKey,
} from "@/lib/social-stories.shared";
import { formatRelativeThreadTime } from "@/lib/social-threads.shared";
import { cn, isRenderableImageUrl, optimizedMediaUrl, safeExternalHref } from "@/lib/utils";
import { pushSocialToast } from "./social-toast";
import { SocialVerificationBadge } from "./social-verification-badge";
import { AuthorAvatar } from "./thread-card";

const REACTION_EMOJI: Record<StoryReactionKey, string> = Object.fromEntries(
  STORY_REACTIONS.map((r) => [r.key, r.emoji]),
) as Record<StoryReactionKey, string>;

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

export function TerasStoryViewer({
  open,
  groups,
  initialGroupIndex,
  isAuthenticated = true,
  onClose,
  onOpenComposer,
  onStorySeen,
}: {
  open: boolean;
  groups: StoryGroup[];
  initialGroupIndex: number;
  isAuthenticated?: boolean;
  onClose: () => void;
  onOpenComposer?: () => void;
  onStorySeen?: (storyId: string) => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const labelId = useId();
  const reducedMotion = usePrefersReducedMotion();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const viewedSetRef = useRef<Set<string>>(new Set());
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerDownRef = useRef<{ x: number; y: number; time: number; held: boolean } | null>(null);

  const markViewedFn = useServerFn(markStoryViewed);
  const reactFn = useServerFn(reactToStory);
  const votePollFn = useServerFn(voteStoryPoll);
  const replyFn = useServerFn(replyToStory);
  const deleteFn = useServerFn(deleteSocialStory);
  const muteFn = useServerFn(toggleMuteStoryAuthor);
  const reportFn = useServerFn(reportSocialStory);
  const viewersFn = useServerFn(listMyStoryViewers);

  const [groupIdx, setGroupIdx] = useState(0);
  const [slideIdx, setSlideIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [userPaused, setUserPaused] = useState(false);
  const [holdPaused, setHoldPaused] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const [muted, setMuted] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [viewersOpen, setViewersOpen] = useState(false);

  // Optimistic local overrides per story ID
  const [reactionOverrides, setReactionOverrides] = useState<
    Record<string, StoryReactionKey | null>
  >({});
  const [pollOverrides, setPollOverrides] = useState<Record<string, StoryPollState>>({});
  const [mutedAuthorOverrides, setMutedAuthorOverrides] = useState<Record<string, boolean>>({});
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const [replyText, setReplyText] = useState("");
  const [sendingReply, setSendingReply] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Inisialisasi posisi awal setiap kali viewer dibuka
  useEffect(() => {
    if (!open || groups.length === 0) return;
    const safeGroup = Math.min(Math.max(0, initialGroupIndex), groups.length - 1);
    const targetGroup = groups[safeGroup];
    const firstUnseenIdx = targetGroup
      ? targetGroup.stories.findIndex((s) => !s.viewerSeen)
      : -1;
    setGroupIdx(safeGroup);
    setSlideIdx(firstUnseenIdx >= 0 ? firstUnseenIdx : 0);
    setProgress(0);
    setUserPaused(reducedMotion);
    setHoldPaused(false);
    setInputFocused(false);
    setMenuOpen(false);
    setViewersOpen(false);
    setReplyText("");
  }, [open, initialGroupIndex, groups.length, reducedMotion]);

  // Sinkronisasi native <dialog>
  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && groups.length > 0) {
      if (!el.open) {
        el.returnValue = "";
        el.showModal();
      }
    } else if (el.open) {
      el.close();
    }
  }, [open, groups.length]);

  const activeGroup: StoryGroup | null = groups[groupIdx] ?? null;
  const activeStory: StoryItem | null = activeGroup?.stories[slideIdx] ?? null;
  const isOwner = Boolean(activeGroup?.author.isSelf);
  const isPaused = userPaused || holdPaused || inputFocused || menuOpen || viewersOpen;

  const goNextSlide = useCallback(() => {
    if (!activeGroup) {
      onClose();
      return;
    }
    if (slideIdx + 1 < activeGroup.stories.length) {
      setSlideIdx((s) => s + 1);
      setProgress(0);
      setMenuOpen(false);
      setViewersOpen(false);
      return;
    }
    if (groupIdx + 1 < groups.length) {
      const nextGroup = groups[groupIdx + 1];
      const nextUnseen = nextGroup.stories.findIndex((s) => !s.viewerSeen);
      setGroupIdx((g) => g + 1);
      setSlideIdx(nextUnseen >= 0 ? nextUnseen : 0);
      setProgress(0);
      setMenuOpen(false);
      setViewersOpen(false);
      return;
    }
    onClose();
  }, [activeGroup, groupIdx, groups, onClose, slideIdx]);

  const goPrevSlide = useCallback(() => {
    if (slideIdx > 0) {
      setSlideIdx((s) => s - 1);
      setProgress(0);
      setMenuOpen(false);
      setViewersOpen(false);
      return;
    }
    if (groupIdx > 0) {
      const prevGroup = groups[groupIdx - 1];
      setGroupIdx((g) => g - 1);
      setSlideIdx(Math.max(0, prevGroup.stories.length - 1));
      setProgress(0);
      setMenuOpen(false);
      setViewersOpen(false);
      return;
    }
    setProgress(0);
  }, [groupIdx, groups, slideIdx]);

  const goNextGroup = useCallback(() => {
    if (groupIdx + 1 < groups.length) {
      const nextGroup = groups[groupIdx + 1];
      const nextUnseen = nextGroup.stories.findIndex((s) => !s.viewerSeen);
      setGroupIdx((g) => g + 1);
      setSlideIdx(nextUnseen >= 0 ? nextUnseen : 0);
      setProgress(0);
      setMenuOpen(false);
      setViewersOpen(false);
    } else {
      onClose();
    }
  }, [groupIdx, groups, onClose]);

  const goPrevGroup = useCallback(() => {
    if (groupIdx > 0) {
      const prevGroup = groups[groupIdx - 1];
      setGroupIdx((g) => g - 1);
      setSlideIdx(0);
      setProgress(0);
      setMenuOpen(false);
      setViewersOpen(false);
    }
  }, [groupIdx, groups]);

  // Catat view idempoten saat slide aktif berubah
  useEffect(() => {
    if (!open || !activeStory || !isAuthenticated) return;
    if (activeStory.viewerSeen || viewedSetRef.current.has(activeStory.id)) return;
    viewedSetRef.current.add(activeStory.id);
    onStorySeen?.(activeStory.id);
    void markViewedFn({ data: { storyId: activeStory.id } });
  }, [open, activeStory, isAuthenticated, markViewedFn, onStorySeen]);

  // Auto-advance timer untuk Foto & Kanvas Teks
  useEffect(() => {
    if (!open || !activeStory || activeStory.storyType === "video") return;
    if (isPaused) return;

    const totalMs = Math.max(3000, (activeStory.durationSec || 5) * 1000);
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      if (document.visibilityState === "hidden") {
        lastTs = now;
        rafId = requestAnimationFrame(tick);
        return;
      }
      const delta = now - lastTs;
      lastTs = now;
      setProgress((prev) => {
        const next = prev + delta / totalMs;
        if (next >= 1) {
          queueMicrotask(() => goNextSlide());
          return 1;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [open, activeStory, isPaused, goNextSlide]);

  // Sinkronisasi playback video
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !open || activeStory?.storyType !== "video") return;
    v.muted = muted;
    if (isPaused) {
      v.pause();
    } else {
      void v.play().catch(() => {
        /* browser autoplay fallback */
      });
    }
  }, [open, activeStory?.id, activeStory?.storyType, isPaused, muted]);

  // Pintasan keyboard (ArrowLeft, ArrowRight, Space)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        Boolean(target?.isContentEditable);
      if (isTyping) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        goNextSlide();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        goPrevSlide();
      } else if (e.key === " ") {
        e.preventDefault();
        setUserPaused((p) => !p);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, goNextSlide, goPrevSlide]);

  const viewersQ = useQuery({
    queryKey: ["story-viewers", activeStory?.id ?? ""],
    queryFn: () => viewersFn({ data: { storyId: activeStory!.id } }),
    enabled: open && viewersOpen && isOwner && Boolean(activeStory?.id),
    staleTime: 10_000,
  });

  const currentReaction: StoryReactionKey | null = useMemo(() => {
    if (!activeStory) return null;
    if (activeStory.id in reactionOverrides) return reactionOverrides[activeStory.id];
    return activeStory.viewerReaction;
  }, [activeStory, reactionOverrides]);

  const currentPoll: StoryPollState | null = useMemo(() => {
    if (!activeStory) return null;
    if (activeStory.id in pollOverrides) return pollOverrides[activeStory.id];
    return activeStory.pollState;
  }, [activeStory, pollOverrides]);

  const isAuthorMuted = activeGroup
    ? (mutedAuthorOverrides[activeGroup.author.id] ?? activeGroup.isMuted)
    : false;

  async function handleReact(key: StoryReactionKey) {
    if (!activeStory) return;
    if (!isAuthenticated) {
      onClose();
      void navigate({ to: "/auth" });
      return;
    }
    const prev = currentReaction;
    const optimistic = prev === key ? null : key;
    setReactionOverrides((m) => ({ ...m, [activeStory.id]: optimistic }));
    const res = await reactFn({ data: { storyId: activeStory.id, reaction: key } });
    if (!res.ok) {
      setReactionOverrides((m) => ({ ...m, [activeStory.id]: prev }));
      pushSocialToast({ kind: "info", message: res.error });
      return;
    }
    setReactionOverrides((m) => ({ ...m, [activeStory.id]: res.viewerReaction }));
    if (res.viewerReaction) {
      pushSocialToast({
        kind: "info",
        message: `Reaksi ${REACTION_EMOJI[res.viewerReaction]} terkirim`,
      });
    }
  }

  async function handleVotePoll(optionIndex: number) {
    if (!activeStory) return;
    if (!isAuthenticated) {
      onClose();
      void navigate({ to: "/auth" });
      return;
    }
    const res = await votePollFn({ data: { storyId: activeStory.id, optionIndex } });
    if (!res.ok) {
      pushSocialToast({ kind: "info", message: res.error });
      return;
    }
    setPollOverrides((m) => ({ ...m, [activeStory.id]: res.pollState }));
    void queryClient.invalidateQueries({ queryKey: ["teras-stories"] });
  }

  async function handleSendReply(e: FormEvent) {
    e.preventDefault();
    if (!activeStory || !activeGroup || sendingReply) return;
    const body = replyText.trim();
    if (!body) return;
    if (!isAuthenticated) {
      onClose();
      void navigate({ to: "/auth" });
      return;
    }
    setSendingReply(true);
    try {
      const res = await replyFn({ data: { storyId: activeStory.id, body } });
      if (!res.ok) {
        pushSocialToast({ kind: "info", message: res.error });
        return;
      }
      setReplyText("");
      setInputFocused(false);
      pushSocialToast({
        kind: "reply",
        message: res.routedToChat
          ? `Terkirim ke Chat Toko ${res.storeName ?? activeGroup.author.displayName}`
          : `Tanggapan terkirim ke @${activeGroup.author.handle}`,
        actorName: activeGroup.author.displayName,
        actorHandle: activeGroup.author.handle,
        actorAvatarUrl: activeGroup.author.avatarUrl,
        action:
          res.routedToChat && res.inquiryId
            ? {
                label: "Buka Chat",
                onClick: () => {
                  onClose();
                  if (
                    !openMiniChat({
                      inquiryId: res.inquiryId!,
                      title: res.storeName ?? activeGroup.author.displayName,
                    })
                  ) {
                    void navigate({ to: "/dashboard/chat/$id", params: { id: res.inquiryId! } });
                  }
                },
              }
            : undefined,
      });
    } finally {
      setSendingReply(false);
    }
  }

  async function handleDeleteCurrent() {
    if (!activeStory || deleting) return;
    setDeleting(true);
    try {
      const res = await deleteFn({ data: { storyId: activeStory.id } });
      if (!res.ok) {
        pushSocialToast({ kind: "info", message: res.error });
        return;
      }
      setMenuOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["teras-stories"] });
      if (activeGroup?.author.id) {
        void queryClient.invalidateQueries({
          queryKey: ["creator-stories", activeGroup.author.id],
        });
      }
      pushSocialToast({ kind: "delete", message: "Story dihapus" });
      onClose();
    } finally {
      setDeleting(false);
    }
  }

  async function handleToggleMuteAuthor() {
    if (!activeGroup || isOwner) return;
    const res = await muteFn({ data: { targetUserId: activeGroup.author.id } });
    setMenuOpen(false);
    if (!res.ok) {
      pushSocialToast({ kind: "info", message: res.error });
      return;
    }
    setMutedAuthorOverrides((m) => ({ ...m, [activeGroup.author.id]: res.muted }));
    void queryClient.invalidateQueries({ queryKey: ["teras-stories"] });
    pushSocialToast({
      kind: "info",
      message: res.muted
        ? `Story @${activeGroup.author.handle} dibisukan`
        : `Story @${activeGroup.author.handle} dibunyikan kembali`,
    });
  }

  async function handleReportCurrent() {
    if (!activeStory) return;
    const res = await reportFn({
      data: { storyId: activeStory.id, reason: "inappropriate" },
    });
    setMenuOpen(false);
    if (!res.ok) {
      pushSocialToast({ kind: "info", message: res.error });
      return;
    }
    pushSocialToast({ kind: "report", message: "Laporan Story diterima untuk ditinjau" });
  }

  function handleOpenCommerce() {
    if (!activeStory?.attachedCommerce) return;
    const item = activeStory.attachedCommerce;
    onClose();
    if (isAuthenticated) {
      const opened = openQuickCheckout(
        item.kind === "product"
          ? {
              kind: "product",
              id: item.id,
              slug: item.slug,
              name: item.name,
              price: item.price,
              discountPrice: item.discountPrice,
              thumbnailUrl: item.thumbnailUrl,
              storeId: item.storeId,
              storeName: item.storeName,
            }
          : {
              kind: "service",
              id: item.id,
              name: item.name,
              price: item.price,
              durationDays: item.durationDays,
              revisionLimit: item.revisionLimit,
              storeId: item.storeId,
              storeName: item.storeName,
            },
      );
      if (opened) return;
    }
    if (item.kind === "product") {
      addToCart({
        productId: item.id,
        slug: item.slug,
        name: item.name,
        thumbnailUrl: item.thumbnailUrl,
        storeId: item.storeId,
        storeName: item.storeName,
        priceHint: item.discountPrice ?? item.price,
      });
      void navigate({ to: "/keranjang" });
    } else {
      void navigate({ to: "/jasa/$id", params: { id: item.id } });
    }
  }

  function handleStagePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest("button, a, input, form, [data-story-interactive]")) {
      return;
    }
    pointerDownRef.current = { x: e.clientX, y: e.clientY, time: Date.now(), held: false };
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    holdTimerRef.current = setTimeout(() => {
      if (pointerDownRef.current) {
        pointerDownRef.current.held = true;
        setHoldPaused(true);
      }
    }, 180);
  }

  function handleStagePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    const start = pointerDownRef.current;
    pointerDownRef.current = null;
    if (!start) return;
    if (start.held) {
      setHoldPaused(false);
      return;
    }

    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (dy > 85 && Math.abs(dy) > Math.abs(dx) * 1.4) {
      onClose();
      return;
    }
    if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      if (dx < 0) goNextGroup();
      else goPrevGroup();
      return;
    }

    if (Math.hypot(dx, dy) < 12) {
      const rect = e.currentTarget.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / rect.width;
      if (relX < 0.3) goPrevSlide();
      else goNextSlide();
    }
  }

  function handleStagePointerCancel() {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    pointerDownRef.current = null;
    setHoldPaused(false);
  }

  const textPreset = getStoryCanvasPreset(activeStory?.textStyle?.preset);
  const voucherStickers = (activeStory?.stickers ?? []).filter((s) => s.type === "voucher");
  const linkStickers = (activeStory?.stickers ?? []).filter((s) => s.type === "link");

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={labelId}
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={() => onClose()}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="fixed inset-0 m-0 h-[100dvh] max-h-none w-screen max-w-none overflow-hidden border-0 bg-[#050708]/95 p-0 text-white backdrop:bg-black/90 open:flex open:items-center open:justify-center"
    >
      <h2 id={labelId} className="sr-only">
        {activeGroup ? `Story ${activeGroup.author.displayName}` : "Penampil Story Teras"}
      </h2>

      {activeGroup && activeStory ? (
        <div className="relative flex size-full items-center justify-center sm:px-14 sm:py-6">
          {/* Desktop prev group arrow */}
          {groupIdx > 0 ? (
            <button
              type="button"
              onClick={goPrevGroup}
              aria-label="Story kreator sebelumnya"
              className="ios-press absolute left-5 top-1/2 z-30 hidden size-10 -translate-y-1/2 place-items-center rounded-full border border-white/15 bg-white/10 text-white backdrop-blur-md transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:grid"
            >
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
          ) : null}

          {/* 9:16 Obsidian Stage */}
          <div
            onPointerDown={handleStagePointerDown}
            onPointerUp={handleStagePointerUp}
            onPointerCancel={handleStagePointerCancel}
            className={cn(
              "relative flex h-full w-full flex-col overflow-hidden select-none sm:h-[min(88dvh,780px)] sm:w-auto sm:aspect-[9/16] sm:rounded-2xl sm:border sm:border-white/15 sm:shadow-2xl",
              activeStory.storyType === "text" ? textPreset.bgClass : "bg-[#0B0E11]",
            )}
          >
            {/* Media / Kanvas Teks */}
            {activeStory.storyType === "text" ? (
              <div
                className={cn(
                  "flex size-full flex-col justify-center px-7 py-24",
                  activeStory.textStyle?.align === "left"
                    ? "items-start text-left"
                    : "items-center text-center",
                )}
              >
                <p
                  className={cn(
                    "whitespace-pre-wrap break-words text-[24px] leading-[1.35] sm:text-[26px]",
                    textPreset.textClass,
                    activeStory.textStyle?.font === "display" &&
                      "font-display font-bold tracking-[-0.02em]",
                    activeStory.textStyle?.font === "sans" && "font-sans font-semibold",
                    activeStory.textStyle?.font === "mono" && "font-mono text-[19px] font-medium",
                  )}
                >
                  {activeStory.caption}
                </p>
              </div>
            ) : activeStory.storyType === "video" && activeStory.mediaUrl ? (
              <video
                key={activeStory.id}
                ref={videoRef}
                src={activeStory.mediaUrl}
                poster={activeStory.posterUrl ?? undefined}
                width={1080}
                height={1920}
                playsInline
                muted={muted}
                autoPlay={!isPaused}
                preload="metadata"
                onTimeUpdate={(e) => {
                  const v = e.currentTarget;
                  if (v.duration && Number.isFinite(v.duration)) {
                    setProgress(Math.min(1, v.currentTime / v.duration));
                  }
                }}
                onEnded={goNextSlide}
                className="size-full object-cover"
              />
            ) : activeStory.mediaUrl ? (
              <img
                key={activeStory.id}
                src={activeStory.mediaUrl}
                alt={activeStory.caption || `Story ${activeGroup.author.displayName}`}
                className="size-full object-cover"
              />
            ) : (
              <div className="flex size-full items-center justify-center text-sm text-white/70">
                Media Story tidak tersedia.
              </div>
            )}

            {/* Top Gradient Scrim + Progress + Header */}
            <div className="pointer-events-none absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/75 via-black/35 to-transparent px-3 pb-10 pt-[max(0.75rem,env(safe-area-inset-top,0px))]">
              {/* Segmented progress bars */}
              <div className="mb-2.5 flex gap-1" aria-hidden="true">
                {activeGroup.stories.map((st, idx) => {
                  const fill = idx < slideIdx ? 1 : idx === slideIdx ? progress : 0;
                  return (
                    <span
                      key={st.id}
                      className="h-[2.5px] flex-1 overflow-hidden rounded-full bg-white/30"
                    >
                      <span
                        className="block h-full origin-left bg-white transition-none"
                        style={{ transform: `scaleX(${fill})` }}
                      />
                    </span>
                  );
                })}
              </div>

              {/* Header row */}
              <div className="pointer-events-auto flex items-center justify-between gap-2">
                <Link
                  to="/u/$handle"
                  params={{ handle: activeGroup.author.handle }}
                  onClick={() => onClose()}
                  className="flex min-w-0 items-center gap-2 rounded-full pr-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <AuthorAvatar
                    displayName={activeGroup.author.displayName}
                    avatarUrl={activeGroup.author.avatarUrl}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <span className="truncate text-[13px] font-semibold text-white">
                        {activeGroup.author.displayName}
                      </span>
                      <SocialVerificationBadge
                        tier={activeGroup.author.verificationTier}
                        label={activeGroup.author.verificationLabel}
                        size="xs"
                        inverted
                      />
                    </div>
                    <p className="truncate text-[11px] text-white/75">
                      {formatRelativeThreadTime(activeStory.createdAt)} ·{" "}
                      {formatStoryRemainingTime(activeStory.expiresAt)}
                    </p>
                  </div>
                </Link>

                <div className="flex shrink-0 items-center gap-1">
                  {/* WCAG 2.2.2 Explicit Pause/Play */}
                  <button
                    type="button"
                    onClick={() => setUserPaused((p) => !p)}
                    aria-label={userPaused ? "Lanjutkan Story" : "Jeda Story"}
                    className="grid size-8 place-items-center rounded-full bg-black/35 text-white backdrop-blur-sm transition-colors hover:bg-black/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    {userPaused ? (
                      <Play className="size-3.5 fill-current" aria-hidden="true" />
                    ) : (
                      <Pause className="size-3.5" aria-hidden="true" />
                    )}
                  </button>

                  {activeStory.storyType === "video" ? (
                    <button
                      type="button"
                      onClick={() => setMuted((m) => !m)}
                      aria-label={muted ? "Aktifkan suara video" : "Bisukan suara video"}
                      className="grid size-8 place-items-center rounded-full bg-black/35 text-white backdrop-blur-sm transition-colors hover:bg-black/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    >
                      {muted ? (
                        <VolumeX className="size-3.5" aria-hidden="true" />
                      ) : (
                        <Volume2 className="size-3.5" aria-hidden="true" />
                      )}
                    </button>
                  ) : null}

                  {/* Inline menu inside native <dialog> Top Layer */}
                  <div className="relative" data-story-interactive="true">
                    <button
                      type="button"
                      aria-label="Opsi lainnya"
                      aria-expanded={menuOpen}
                      onClick={() => setMenuOpen((o) => !o)}
                      className="grid size-8 place-items-center rounded-full bg-black/35 text-white backdrop-blur-sm transition-colors hover:bg-black/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    >
                      <MoreHorizontal className="size-4" aria-hidden="true" />
                    </button>

                    {menuOpen ? (
                      <div className="absolute right-0 top-10 z-40 w-48 overflow-hidden rounded-xl border border-white/15 bg-[#12171A]/95 p-1 text-xs text-white shadow-xl backdrop-blur-md">
                        {isOwner ? (
                          <button
                            type="button"
                            disabled={deleting}
                            onClick={() => void handleDeleteCurrent()}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-semibold text-rose-300 hover:bg-white/10"
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                            <span>{deleting ? "Menghapus..." : "Hapus Story ini"}</span>
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleToggleMuteAuthor()}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium hover:bg-white/10"
                            >
                              {isAuthorMuted ? (
                                <>
                                  <BellRing className="size-3.5" aria-hidden="true" />
                                  <span>Bunyikan Story</span>
                                </>
                              ) : (
                                <>
                                  <BellOff className="size-3.5" aria-hidden="true" />
                                  <span>Bisukan Story</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const url = `${window.location.origin}/u/${activeGroup.author.handle}`;
                                void navigator.clipboard?.writeText(url);
                                setMenuOpen(false);
                                pushSocialToast({ kind: "copy", message: "Tautan profil disalin" });
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium hover:bg-white/10"
                            >
                              <Link2 className="size-3.5" aria-hidden="true" />
                              <span>Salin tautan profil</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleReportCurrent()}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-rose-300 hover:bg-white/10"
                            >
                              <Flag className="size-3.5" aria-hidden="true" />
                              <span>Laporkan Story</span>
                            </button>
                          </>
                        )}
                      </div>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    onClick={() => onClose()}
                    aria-label="Tutup Story"
                    className="grid size-8 place-items-center rounded-full bg-black/35 text-white backdrop-blur-sm transition-colors hover:bg-black/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>

            {/* Bottom Interactive Stack: Stickers + Caption + Reply/Viewers Bar */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col gap-2.5 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3.5 pb-[max(0.9rem,env(safe-area-inset-bottom,0px))] pt-14">
              {/* Shoppable Commerce Sticker */}
              {activeStory.attachedCommerce ? (
                <div
                  data-story-interactive="true"
                  className="pointer-events-auto flex items-center gap-2.5 rounded-2xl border border-white/20 bg-black/70 p-2.5 backdrop-blur-md"
                >
                  <div className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl border border-white/15 bg-white/10">
                    {activeStory.attachedCommerce.kind === "product" &&
                    isRenderableImageUrl(activeStory.attachedCommerce.thumbnailUrl) ? (
                      <img
                        src={optimizedMediaUrl(activeStory.attachedCommerce.thumbnailUrl!, 96)}
                        alt={activeStory.attachedCommerce.name}
                        className="size-full object-cover"
                      />
                    ) : (
                      <ShoppingBag className="size-4 text-emerald-300" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-white">
                      {activeStory.attachedCommerce.name}
                    </p>
                    <p className="text-[11.5px] font-bold tabular-nums text-emerald-300">
                      {formatRupiah(
                        activeStory.attachedCommerce.kind === "product"
                          ? (activeStory.attachedCommerce.discountPrice ??
                              activeStory.attachedCommerce.price)
                          : activeStory.attachedCommerce.price,
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleOpenCommerce}
                    className="ios-press shrink-0 rounded-xl bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    {activeStory.attachedCommerce.kind === "product" ? "Beli cepat" : "Pesan"}
                  </button>
                </div>
              ) : null}

              {/* Interactive Poll Sticker */}
              {currentPoll ? (
                <div
                  data-story-interactive="true"
                  className="pointer-events-auto rounded-2xl border border-white/20 bg-black/70 p-3 backdrop-blur-md"
                >
                  <p className="text-xs font-semibold leading-snug text-white">
                    {currentPoll.question}
                  </p>
                  <div className="mt-2 space-y-1.5">
                    {currentPoll.options.map((opt, idx) => {
                      const showResults = currentPoll.viewerVoteIndex !== null || isOwner;
                      const pct =
                        currentPoll.totalVotes > 0
                          ? Math.round((opt.votes / currentPoll.totalVotes) * 100)
                          : 0;
                      const picked = currentPoll.viewerVoteIndex === idx;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => void handleVotePoll(idx)}
                          className={cn(
                            "relative flex w-full items-center justify-between overflow-hidden rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white",
                            picked
                              ? "border-emerald-400/70 bg-emerald-500/20 text-white"
                              : "border-white/15 bg-white/10 text-white hover:bg-white/15",
                          )}
                        >
                          {showResults ? (
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-y-0 left-0 bg-emerald-400/25 transition-[width]"
                              style={{ width: `${pct}%` }}
                            />
                          ) : null}
                          <span className="relative z-10 truncate pr-2">{opt.label}</span>
                          {showResults ? (
                            <span className="relative z-10 shrink-0 text-[11px] tabular-nums text-white/90">
                              {pct}%
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-1.5 text-[10.5px] tabular-nums text-white/65">
                    {currentPoll.totalVotes} suara
                  </p>
                </div>
              ) : null}

              {/* Voucher Stickers */}
              {voucherStickers.map((st, idx) =>
                st.type === "voucher" ? (
                  <div
                    key={`v-${idx}`}
                    data-story-interactive="true"
                    className="pointer-events-auto flex items-center justify-between gap-2 rounded-2xl border border-amber-300/40 bg-black/75 px-3 py-2.5 backdrop-blur-md"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[10.5px] font-semibold uppercase tracking-wide text-amber-300">
                        {st.title}
                      </p>
                      <p className="font-mono text-sm font-bold tracking-wider text-white">
                        {st.code}
                      </p>
                      {st.hint ? (
                        <p className="truncate text-[10.5px] text-white/70">{st.hint}</p>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(st.code);
                        setCopiedCode(st.code);
                        pushSocialToast({ kind: "copy", message: `Kode ${st.code} disalin` });
                        window.setTimeout(() => setCopiedCode(null), 1800);
                      }}
                      className="ios-press inline-flex shrink-0 items-center gap-1 rounded-xl border border-amber-300/40 bg-amber-400/20 px-2.5 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-400/30"
                    >
                      {copiedCode === st.code ? (
                        <>
                          <Check className="size-3.5" aria-hidden="true" />
                          <span>Disalin</span>
                        </>
                      ) : (
                        <>
                          <Copy className="size-3.5" aria-hidden="true" />
                          <span>Salin</span>
                        </>
                      )}
                    </button>
                  </div>
                ) : null,
              )}

              {/* Link Stickers (safeExternalHref enforced) */}
              {linkStickers.map((st, idx) => {
                if (st.type !== "link") return null;
                const href = safeExternalHref(st.url);
                if (!href) return null;
                return (
                  <a
                    key={`l-${idx}`}
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-story-interactive="true"
                    className="pointer-events-auto inline-flex max-w-full items-center gap-1.5 self-start rounded-full border border-white/25 bg-black/70 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-md hover:bg-black/85"
                  >
                    <ExternalLink className="size-3.5 shrink-0 text-emerald-300" aria-hidden="true" />
                    <span className="truncate">{st.label}</span>
                  </a>
                );
              })}

              {/* Caption untuk Foto/Video */}
              {activeStory.storyType !== "text" && activeStory.caption ? (
                <p className="pointer-events-auto rounded-xl bg-black/55 px-3 py-2 text-xs leading-relaxed text-white backdrop-blur-sm">
                  {activeStory.caption}
                </p>
              ) : null}

              {/* Footer Action Bar */}
              {isOwner ? (
                <div
                  data-story-interactive="true"
                  className="pointer-events-auto flex items-center justify-between gap-2 pt-1"
                >
                  <button
                    type="button"
                    onClick={() => setViewersOpen(true)}
                    className="ios-press inline-flex min-h-10 items-center gap-2 rounded-full border border-white/20 bg-white/12 px-4 text-xs font-semibold text-white backdrop-blur-md hover:bg-white/20"
                  >
                    <Eye className="size-4" aria-hidden="true" />
                    <span className="tabular-nums">Dilihat {activeStory.viewsCount}</span>
                    {activeStory.repliesCount > 0 ? (
                      <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold text-primary-foreground">
                        {activeStory.repliesCount} balasan
                      </span>
                    ) : null}
                  </button>
                  {onOpenComposer ? (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenComposer();
                      }}
                      className="ios-press inline-flex min-h-10 items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-semibold text-[#0F191C] hover:opacity-95"
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                      <span>Tambah</span>
                    </button>
                  ) : null}
                </div>
              ) : (
                <div data-story-interactive="true" className="pointer-events-auto space-y-2 pt-1">
                  {/* 6 Quick Reactions */}
                  <div className="flex items-center justify-between gap-1">
                    {STORY_REACTIONS.map((r) => {
                      const active = currentReaction === r.key;
                      return (
                        <button
                          key={r.key}
                          type="button"
                          aria-label={`Reaksi ${r.label}`}
                          aria-pressed={active}
                          onClick={() => void handleReact(r.key)}
                          className={cn(
                            "ios-press grid h-9 flex-1 place-items-center rounded-full border text-base transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white",
                            active
                              ? "border-emerald-300/80 bg-emerald-500/30"
                              : "border-white/15 bg-white/10 hover:bg-white/20",
                          )}
                        >
                          <span aria-hidden="true">{r.emoji}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* WhatsApp-style Reply Input */}
                  <form onSubmit={(e) => void handleSendReply(e)} className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={500}
                      value={replyText}
                      onFocus={() => setInputFocused(true)}
                      onBlur={() => setInputFocused(false)}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder={
                        activeGroup.author.verifiedStore
                          ? `Balas ke Chat ${activeGroup.author.verifiedStore.name}...`
                          : `Kirim tanggapan ke @${activeGroup.author.handle}...`
                      }
                      aria-label="Kirim balasan Story"
                      className="h-10 min-w-0 flex-1 rounded-full border border-white/25 bg-black/55 px-4 text-xs text-white outline-none placeholder:text-white/65 backdrop-blur-md focus-visible:border-white"
                    />
                    <button
                      type="submit"
                      disabled={sendingReply || !replyText.trim()}
                      aria-label="Kirim balasan"
                      className="ios-press grid size-10 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition-opacity hover:opacity-95 disabled:opacity-45"
                    >
                      {sendingReply ? (
                        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Send className="size-4" aria-hidden="true" />
                      )}
                    </button>
                  </form>
                </div>
              )}
            </div>

            {/* Inline Viewers & Replies Sheet (Owner Only) */}
            {viewersOpen && isOwner ? (
              <div
                data-story-interactive="true"
                className="absolute inset-x-0 bottom-0 z-40 flex max-h-[72%] flex-col rounded-t-2xl border-t border-white/15 bg-[#101518]/96 text-white backdrop-blur-lg"
              >
                <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                  <div>
                    <h3 className="font-display text-sm font-bold">Penonton & Balasan</h3>
                    <p className="text-[11px] tabular-nums text-white/65">
                      {activeStory.viewsCount} dilihat · {activeStory.reactionsCount} reaksi
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setViewersOpen(false)}
                    aria-label="Tutup daftar penonton"
                    className="grid size-8 place-items-center rounded-full bg-white/10 hover:bg-white/20"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
                  {viewersQ.isPending ? (
                    <div className="flex items-center justify-center py-8 text-xs text-white/70">
                      <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                      Memuat daftar penonton...
                    </div>
                  ) : (
                    <>
                      {(viewersQ.data?.replies?.length ?? 0) > 0 ? (
                        <div className="space-y-2">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-white/60">
                            Balasan Masuk
                          </p>
                          {viewersQ.data!.replies.map((rep) => (
                            <div
                              key={rep.id}
                              className="rounded-xl border border-white/10 bg-white/5 p-2.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-xs font-semibold">
                                  {rep.sender.displayName}
                                </span>
                                <span className="shrink-0 text-[10.5px] text-white/55">
                                  {formatRelativeThreadTime(rep.createdAt)}
                                </span>
                              </div>
                              <p className="mt-1 text-xs leading-relaxed text-white/85">
                                {rep.body}
                              </p>
                              {rep.inquiryId ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onClose();
                                    void navigate({
                                      to: "/seller/chat/$id",
                                      params: { id: rep.inquiryId! },
                                    });
                                  }}
                                  className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300 hover:underline"
                                >
                                  <MessageCircle className="size-3" aria-hidden="true" />
                                  <span>Lanjutkan di Chat Toko</span>
                                </button>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      ) : null}

                      <div className="space-y-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-white/60">
                          Penonton ({viewersQ.data?.viewers?.length ?? 0})
                        </p>
                        {(viewersQ.data?.viewers?.length ?? 0) === 0 ? (
                          <p className="py-4 text-center text-xs text-white/60">
                            Belum ada penonton untuk Story ini.
                          </p>
                        ) : (
                          viewersQ.data!.viewers.map((v) => (
                            <Link
                              key={v.viewer.id}
                              to="/u/$handle"
                              params={{ handle: v.viewer.handle }}
                              onClick={() => onClose()}
                              className="flex items-center justify-between gap-2.5 rounded-xl px-2 py-1.5 hover:bg-white/10"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <AuthorAvatar
                                  displayName={v.viewer.displayName}
                                  avatarUrl={v.viewer.avatarUrl}
                                  size="sm"
                                />
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-semibold text-white">
                                    {v.viewer.displayName}
                                  </p>
                                  <p className="truncate text-[11px] text-white/60">
                                    @{v.viewer.handle} · {formatRelativeThreadTime(v.viewedAt)}
                                  </p>
                                </div>
                              </div>
                              {v.reaction ? (
                                <span className="text-base" aria-label={`Reaksi ${v.reaction}`}>
                                  {REACTION_EMOJI[v.reaction]}
                                </span>
                              ) : null}
                            </Link>
                          ))
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            ) : null}
          </div>

          {/* Desktop next group arrow */}
          {groupIdx + 1 < groups.length ? (
            <button
              type="button"
              onClick={goNextGroup}
              aria-label="Story kreator berikutnya"
              className="ios-press absolute right-5 top-1/2 z-30 hidden size-10 -translate-y-1/2 place-items-center rounded-full border border-white/15 bg-white/10 text-white backdrop-blur-md transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:grid"
            >
              <ChevronRight className="size-5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}
    </dialog>
  );
}
