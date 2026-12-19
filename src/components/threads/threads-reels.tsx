import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  BadgeCheck,
  Bookmark,
  Heart,
  MessageCircle,
  Pause,
  Play,
  Plus,
  Repeat2,
  Send,
  Store,
  Volume2,
  VolumeX,
} from "@/components/icons/lucide-compat";

import { formatRupiah } from "@/lib/format";
import { recordReelView } from "@/lib/social-threads.functions";
import {
  formatCompactCount,
  formatVideoDuration,
  type ThreadPostItem,
} from "@/lib/social-threads.shared";
import { cn } from "@/lib/utils";
import { AuthorAvatar, type ThreadCardActions } from "./thread-card";
import { TerasReelsIcon } from "./teras-brand";
import { ThreadCommerceCard } from "./thread-commerce-card";
import { SocialVerificationBadge } from "./social-verification-badge";

/**
 * Single vertical 9:16 Reels item with viewport-driven playback (`IntersectionObserver`),
 * off-screen pause (`visibilitychange`), muted autoplay with 1-tap unmute,
 * external desktop action rail (`sm+`) / clean overlay rail (`< sm`), and shoppable product overlay.
 */
function ReelPlayerCard({
  post,
  actions,
  muted,
  onToggleMute,
  onOpenReplies,
  onOpenShare,
}: {
  post: ThreadPostItem;
  actions: ThreadCardActions;
  muted: boolean;
  onToggleMute: () => void;
  onOpenReplies: (post: ThreadPostItem) => void;
  onOpenShare: (post: ThreadPostItem) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const viewRecordedRef = useRef(false);

  const [playing, setPlaying] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [speed2x, setSpeed2x] = useState(false);
  const [heartBurst, setHeartBurst] = useState(false);
  const lastTapRef = useRef(0);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hold2xTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hold2xActiveRef = useRef(false);
  const scrubbingRef = useRef(false);

  const recordViewFn = useServerFn(recordReelView);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
      if (hold2xTimerRef.current) clearTimeout(hold2xTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted;
  }, [muted]);

  // Pause off-screen & pause when tab hidden (modern-web-guidance: efficient-background-processing)
  useEffect(() => {
    const el = containerRef.current;
    const video = videoRef.current;
    if (!el || !video) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const playSafe = () => {
      if (prefersReduced || userPaused) return;
      void video
        .play()
        .then(() => {
          setPlaying(true);
          if (!viewRecordedRef.current) {
            viewRecordedRef.current = true;
            void recordViewFn({ data: { postId: post.targetPostId } });
          }
        })
        .catch(() => setPlaying(false));
    };

    const pauseSafe = () => {
      video.pause();
      setPlaying(false);
    };

    const obs = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (
          entry.isIntersecting &&
          entry.intersectionRatio >= 0.65 &&
          document.visibilityState === "visible"
        ) {
          playSafe();
        } else {
          pauseSafe();
        }
      },
      { threshold: [0.25, 0.65, 0.9] },
    );

    const onVisibility = () => {
      if (document.visibilityState !== "visible") pauseSafe();
    };

    obs.observe(el);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      obs.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      video.pause();
    };
  }, [post.targetPostId, recordViewFn, userPaused]);

  function togglePlayTap() {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      setUserPaused(false);
      void video
        .play()
        .then(() => setPlaying(true))
        .catch(() => { });
    } else {
      setUserPaused(true);
      video.pause();
      setPlaying(false);
    }
  }

  function handleVideoPointerDown() {
    hold2xActiveRef.current = false;
    if (hold2xTimerRef.current) clearTimeout(hold2xTimerRef.current);
    hold2xTimerRef.current = setTimeout(() => {
      const v = videoRef.current;
      if (!v || v.paused) return;
      hold2xActiveRef.current = true;
      v.playbackRate = 2;
      setSpeed2x(true);
    }, 260);
  }

  function releaseHold2x() {
    if (hold2xTimerRef.current) {
      clearTimeout(hold2xTimerRef.current);
      hold2xTimerRef.current = null;
    }
    if (hold2xActiveRef.current) {
      if (videoRef.current) videoRef.current.playbackRate = 1;
      setSpeed2x(false);
    }
  }

  function handleVideoClick() {
    if (hold2xActiveRef.current) {
      hold2xActiveRef.current = false;
      return;
    }
    const now = Date.now();
    if (now - lastTapRef.current < 260) {
      lastTapRef.current = 0;
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      // Double-tap to Like
      if (!post.viewerLiked) actions.onLike(post);
      setHeartBurst(true);
      window.setTimeout(() => setHeartBurst(false), 550);
      return;
    }
    lastTapRef.current = now;
    if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
    singleTapTimerRef.current = setTimeout(() => {
      singleTapTimerRef.current = null;
      togglePlayTap();
    }, 230);
  }

  function seekFromPointer(clientX: number, target: HTMLElement) {
    const video = videoRef.current;
    if (!video || !video.duration) return;
    const rect = target.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    video.currentTime = ratio * video.duration;
    setProgress(ratio * 100);
  }

  return (
    <article
      ref={containerRef}
      aria-label={`Reels dari @${post.author.handle}`}
      className="reels-card mx-auto flex w-full max-w-[468px] snap-start items-end justify-center gap-3.5"
    >
      {/* Frame video 9:16 murni tanpa chrome berlebih */}
      <div className="relative flex h-[76dvh] max-h-[720px] min-h-[490px] w-full max-w-[392px] flex-col overflow-hidden bg-zinc-950 sm:aspect-[9/16] sm:h-[74dvh] sm:rounded-2xl sm:border sm:border-border/50">
        <video
          ref={videoRef}
          src={post.videoUrl ?? undefined}
          poster={post.videoPosterUrl ?? undefined}
          playsInline
          loop
          muted={muted}
          preload="metadata"
          onPointerDown={handleVideoPointerDown}
          onPointerUp={releaseHold2x}
          onPointerLeave={releaseHold2x}
          onPointerCancel={releaseHold2x}
          onClick={handleVideoClick}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            if (v.duration > 0 && !scrubbingRef.current) {
              setProgress((v.currentTime / v.duration) * 100);
            }
          }}
          className="size-full cursor-pointer select-none object-cover"
        />

        {/* Top scrim ringan + durasi, indikator 2x kecepatan, & mute */}
        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/55 via-black/20 to-transparent px-3.5 pb-6 pt-3">
          <div className="flex items-center gap-1.5">
            {post.videoDurationSec ? (
              <span className="inline-flex items-center rounded-md bg-black/45 px-2 py-0.5 text-[11px] font-medium tabular-nums text-white/95">
                {formatVideoDuration(post.videoDurationSec)}
              </span>
            ) : null}
            {speed2x ? (
              <span
                role="status"
                className="inline-flex items-center rounded-full border border-white/20 bg-black/65 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-md"
              >
                2x kecepatan
              </span>
            ) : null}
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleMute();
            }}
            aria-label={muted ? "Aktifkan suara Reels" : "Bisukan suara Reels"}
            className="pointer-events-auto grid size-10 place-items-center rounded-full bg-black/45 text-white transition-colors hover:bg-black/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            {muted ? (
              <VolumeX className="size-4" aria-hidden="true" />
            ) : (
              <Volume2 className="size-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Double-tap heart burst feedback */}
        {heartBurst ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1/2 z-20 grid size-20 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-black/35 text-rose-500 backdrop-blur-xs threads-heart-pop motion-reduce:animate-none"
          >
            <Heart className="size-10 fill-current" />
          </span>
        ) : null}

        {/* Center play button saat jeda */}
        {!playing ? (
          <button
            type="button"
            onClick={togglePlayTap}
            aria-label="Putar video Reels"
            className="absolute left-1/2 top-1/2 grid size-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-white transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <Play className="ml-0.5 size-6 fill-current" aria-hidden="true" />
          </button>
        ) : (
          <span className="sr-only" aria-live="polite">
            Video diputar
          </span>
        )}

        {/* Mobile-only right-side action rail (< sm): ikon putih bersih tanpa bola gelap berat */}
        <div className="absolute bottom-20 right-2.5 z-10 flex flex-col items-center gap-3 sm:hidden">
          <AuthorAvatar
            authorId={post.author.id}
            displayName={post.author.displayName}
            avatarUrl={post.author.avatarUrl}
            size="md"
            showFollowBadge={!post.author.isSelf && !post.author.isFollowedByMe}
            onFollowClick={() => actions.onFollow(post.author.id)}
          />

          <button
            type="button"
            onClick={() => actions.onLike(post)}
            aria-label={post.viewerLiked ? "Batal suka" : "Sukai Reels"}
            aria-pressed={post.viewerLiked}
            className="flex min-h-11 min-w-11 flex-col items-center justify-center gap-0.5 rounded-lg text-white drop-shadow-[0_1px_3px_rgb(0_0_0/75%)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <Heart
              className={cn("size-6", post.viewerLiked && "fill-rose-500 text-rose-500")}
              strokeWidth={1.9}
              aria-hidden="true"
            />
            <span className="text-[11px] font-semibold tabular-nums">
              {formatCompactCount(post.likesCount) || "Suka"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onOpenReplies(post)}
            aria-label="Buka balasan Reels"
            className="flex min-h-11 min-w-11 flex-col items-center justify-center gap-0.5 rounded-lg text-white drop-shadow-[0_1px_3px_rgb(0_0_0/75%)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <MessageCircle className="size-6" strokeWidth={1.9} aria-hidden="true" />
            <span className="text-[11px] font-semibold tabular-nums">
              {formatCompactCount(post.repliesCount) || "Balas"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => actions.onRepost(post)}
            aria-label="Posting ulang Reels"
            className={cn(
              "flex min-h-11 min-w-11 flex-col items-center justify-center gap-0.5 rounded-lg text-white drop-shadow-[0_1px_3px_rgb(0_0_0/75%)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white",
              post.viewerReposted && "text-primary",
            )}
          >
            <Repeat2 className="size-6" strokeWidth={1.9} aria-hidden="true" />
            <span className="text-[11px] font-semibold tabular-nums">
              {formatCompactCount(post.repostsCount + post.quotesCount) || "Ulang"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => actions.onBookmark(post)}
            aria-label={post.viewerBookmarked ? "Hapus simpanan" : "Simpan Reels"}
            className="grid size-11 place-items-center rounded-lg text-white drop-shadow-[0_1px_3px_rgb(0_0_0/75%)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <Bookmark
              className={cn("size-[22px]", post.viewerBookmarked && "fill-current")}
              strokeWidth={1.9}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            onClick={() => onOpenShare(post)}
            aria-label="Bagikan Reels"
            className="grid size-11 place-items-center rounded-lg text-white drop-shadow-[0_1px_3px_rgb(0_0_0/75%)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <Send className="size-5" strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>

        {/* Bottom metadata scrim sinematik */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-4 pb-4 pt-16 pr-16 text-white sm:pr-4">
          <div className="pointer-events-auto space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Link
                to="/u/$handle"
                params={{ handle: post.author.handle }}
                className="text-[14px] font-semibold tracking-[-0.01em] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white rounded-xs"
              >
                @{post.author.handle}
              </Link>
              <SocialVerificationBadge
                tier={post.author.verificationTier}
                label={post.author.verificationLabel}
                size="xs"
                inverted
              />
              {post.author.verifiedStore ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-white/15 px-1.5 py-0.5 text-[11px] font-medium text-white/95">
                  {post.author.verificationTier && post.author.verificationTier !== "none" ? (
                    <Store className="size-3" aria-hidden="true" />
                  ) : (
                    <BadgeCheck className="size-3" aria-hidden="true" />
                  )}
                  <span>{post.author.verifiedStore.name}</span>
                </span>
              ) : null}
              {post.viewsCount > 0 ? (
                <span className="text-[11px] tabular-nums text-white/80">
                  · {formatCompactCount(post.viewsCount)} tayangan
                </span>
              ) : null}
            </div>

            {post.body ? (
              <p className="line-clamp-3 text-[13px] leading-[1.45] text-white/95 [text-wrap:pretty]">
                {post.body}
              </p>
            ) : null}

            {post.autoDm ? (
              <button
                type="button"
                onClick={() => onOpenReplies(post)}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 text-[11.5px] font-semibold text-zinc-950 transition-opacity hover:opacity-92 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <MessageCircle className="size-3.5" aria-hidden="true" />
                <span>Balas &ldquo;{post.autoDm.keyword}&rdquo; untuk Auto-DM</span>
              </button>
            ) : null}

            {post.attachedCommerce ? (
              <div className="pt-1 text-foreground">
                <ThreadCommerceCard item={post.attachedCommerce} compact />
              </div>
            ) : null}
          </div>
        </div>

        {/* Scrubber durasi interaktif monokrom halus (klik / geser / keyboard) */}
        <div
          role="slider"
          tabIndex={0}
          aria-label="Durasi video Reels"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress)}
          onPointerDown={(e) => {
            e.stopPropagation();
            scrubbingRef.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            seekFromPointer(e.clientX, e.currentTarget);
          }}
          onPointerMove={(e) => {
            if (!scrubbingRef.current) return;
            seekFromPointer(e.clientX, e.currentTarget);
          }}
          onPointerUp={() => {
            scrubbingRef.current = false;
          }}
          onPointerCancel={() => {
            scrubbingRef.current = false;
          }}
          onKeyDown={(e) => {
            const v = videoRef.current;
            if (!v || !v.duration) return;
            if (e.key === "ArrowLeft") {
              e.preventDefault();
              v.currentTime = Math.max(0, v.currentTime - 5);
            } else if (e.key === "ArrowRight") {
              e.preventDefault();
              v.currentTime = Math.min(v.duration, v.currentTime + 5);
            }
          }}
          className="group/scrub absolute inset-x-0 bottom-0 z-20 flex h-4 cursor-pointer touch-none items-end bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <div className="h-[3px] w-full bg-white/25 transition-[height] group-hover/scrub:h-[5px]">
            <div
              className="h-full bg-white/95"
              style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
            />
          </div>
        </div>

        {playing ? (
          <button
            type="button"
            onClick={togglePlayTap}
            aria-label="Jeda video Reels"
            className="sr-only"
          >
            <Pause className="size-4" />
          </button>
        ) : null}
      </div>

      {/* Desktop-only external vertical action rail (sm+) ala Instagram Web Reels / Shorts */}
      <div className="hidden shrink-0 flex-col items-center gap-3 pb-2 sm:flex">
        <div className="mb-1">
          <AuthorAvatar
            authorId={post.author.id}
            displayName={post.author.displayName}
            avatarUrl={post.author.avatarUrl}
            size="md"
            showFollowBadge={!post.author.isSelf && !post.author.isFollowedByMe}
            onFollowClick={() => actions.onFollow(post.author.id)}
          />
        </div>

        <button
          type="button"
          onClick={() => actions.onLike(post)}
          aria-label={post.viewerLiked ? "Batal suka" : "Sukai Reels"}
          aria-pressed={post.viewerLiked}
          className="ios-press group flex flex-col items-center gap-1 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl"
        >
          <span
            className={cn(
              "grid size-11 place-items-center rounded-full border border-border/65 bg-card transition-colors group-hover:bg-foreground/[0.06] dark:group-hover:bg-white/[0.08]",
              post.viewerLiked && "border-rose-500/35 bg-rose-500/10 text-rose-500",
            )}
          >
            <Heart
              className={cn("size-[21px]", post.viewerLiked && "fill-current")}
              strokeWidth={1.9}
              aria-hidden="true"
            />
          </span>
          <span className="text-[11px] font-semibold tabular-nums text-muted-foreground">
            {formatCompactCount(post.likesCount) || "Suka"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onOpenReplies(post)}
          aria-label="Buka balasan Reels"
          className="ios-press group flex flex-col items-center gap-1 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl"
        >
          <span className="grid size-11 place-items-center rounded-full border border-border/65 bg-card transition-colors group-hover:bg-foreground/[0.06] dark:group-hover:bg-white/[0.08]">
            <MessageCircle className="size-[21px]" strokeWidth={1.9} aria-hidden="true" />
          </span>
          <span className="text-[11px] font-semibold tabular-nums text-muted-foreground">
            {formatCompactCount(post.repliesCount) || "Balas"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => actions.onRepost(post)}
          aria-label="Posting ulang Reels"
          className={cn(
            "ios-press group flex flex-col items-center gap-1 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl",
            post.viewerReposted && "text-primary",
          )}
        >
          <span
            className={cn(
              "grid size-11 place-items-center rounded-full border border-border/65 bg-card transition-colors group-hover:bg-foreground/[0.06] dark:group-hover:bg-white/[0.08]",
              post.viewerReposted && "border-primary/35 bg-primary/10 text-primary",
            )}
          >
            <Repeat2 className="size-[21px]" strokeWidth={1.9} aria-hidden="true" />
          </span>
          <span className="text-[11px] font-semibold tabular-nums text-muted-foreground">
            {formatCompactCount(post.repostsCount + post.quotesCount) || "Ulang"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => actions.onBookmark(post)}
          aria-label={post.viewerBookmarked ? "Hapus simpanan" : "Simpan Reels"}
          className="ios-press grid size-11 place-items-center rounded-full border border-border/65 bg-card text-foreground transition-colors hover:bg-foreground/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-white/[0.08]"
        >
          <Bookmark
            className={cn("size-[19px]", post.viewerBookmarked && "fill-current")}
            strokeWidth={1.9}
            aria-hidden="true"
          />
        </button>

        <button
          type="button"
          onClick={() => onOpenShare(post)}
          aria-label="Bagikan Reels"
          className="ios-press grid size-11 place-items-center rounded-full border border-border/65 bg-card text-foreground transition-colors hover:bg-foreground/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-white/[0.08]"
        >
          <Send className="size-[18px]" strokeWidth={1.9} aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}

/**
 * Vertical Snap-Scroll Reels feed rendered inside the `Reels` tab of Teras Ebrystore.
 */
export function ThreadsReelsFeed({
  items,
  actions,
  onCreateReel,
  onOpenReplies,
  onOpenShare,
}: {
  items: ThreadPostItem[];
  actions: ThreadCardActions;
  onCreateReel: () => void;
  onOpenReplies: (post: ThreadPostItem) => void;
  onOpenShare: (post: ThreadPostItem) => void;
}) {
  const [muted, setMuted] = useState(true);

  if (items.length === 0) {
    return (
      <div className="px-6 py-16 text-center">
        <span className="mx-auto grid size-12 place-items-center rounded-full border border-border/70 bg-foreground/[0.03] text-foreground dark:bg-white/[0.05]">
          <TerasReelsIcon className="size-5" />
        </span>
        <h2 className="mt-4 font-display text-[15px] font-semibold tracking-tight text-foreground">
          Belum ada Video Reels
        </h2>
        <p className="mx-auto mt-1.5 max-w-xs text-xs leading-relaxed text-muted-foreground [text-wrap:pretty]">
          Unggah video vertikal singkat (MP4/WebM maks 30 MB) untuk demo produk digital atau karya
          terbaru Anda.
        </p>
        <button
          type="button"
          onClick={onCreateReel}
          className="ios-press mt-5 inline-flex min-h-10 items-center gap-1.5 rounded-control bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-92 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus className="size-4" aria-hidden="true" />
          <span>Unggah Reels pertama</span>
        </button>
      </div>
    );
  }

  return (
    <div>
      {/* Bar kontrol minimalis tanpa banner kotak */}
      <div className="flex items-center justify-between gap-3 border-b border-border/75 bg-card px-4 py-2.5 sm:px-5">
        <p className="text-xs font-medium text-muted-foreground tabular-nums">
          <span className="font-semibold text-foreground">Reels</span> · {items.length} video
        </p>
        <button
          type="button"
          onClick={onCreateReel}
          className="ios-press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-92 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          <span>Buat Reels</span>
        </button>
      </div>

      <div className="space-y-6 py-4 snap-y snap-proximity sm:px-5 sm:py-5">
        {items.map((post) => (
          <ReelPlayerCard
            key={post.id}
            post={post}
            actions={actions}
            muted={muted}
            onToggleMute={() => setMuted((m) => !m)}
            onOpenReplies={onOpenReplies}
            onOpenShare={onOpenShare}
          />
        ))}
      </div>
    </div>
  );
}

/** Compact inline Reels player when a video post appears inside the main Teras feed. */
export function InlineReelPreview({ post }: { post: ThreadPostItem }) {
  const [muted, setMuted] = useState(true);
  if (!post.videoUrl) return null;

  return (
    <div className="relative mt-2.5 max-w-[340px] overflow-hidden rounded-2xl border border-border/65 bg-zinc-950">
      <video
        src={post.videoUrl}
        poster={post.videoPosterUrl ?? undefined}
        controls
        playsInline
        muted={muted}
        preload="metadata"
        className="max-h-[460px] w-full object-cover"
      />
      <div className="pointer-events-none absolute left-2.5 top-2.5 flex items-center gap-1.5 rounded-md bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white">
        <TerasReelsIcon className="size-3.5" />
        <span>Reels</span>
        {post.videoDurationSec ? (
          <span className="tabular-nums opacity-85">
            · {formatVideoDuration(post.videoDurationSec)}
          </span>
        ) : null}
      </div>
      <button
        type="button"
        onClick={() => setMuted((m) => !m)}
        aria-label={muted ? "Aktifkan suara" : "Bisukan suara"}
        className="absolute right-2.5 top-2.5 grid size-8 place-items-center rounded-full bg-black/60 text-white transition-colors hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        {muted ? (
          <VolumeX className="size-3.5" aria-hidden="true" />
        ) : (
          <Volume2 className="size-3.5" aria-hidden="true" />
        )}
      </button>
      {post.attachedCommerce ? (
        <div className="pointer-events-none absolute bottom-12 left-2.5 rounded-md bg-black/70 px-2.5 py-1 text-[11px] font-semibold tabular-nums text-white">
          {formatRupiah(
            post.attachedCommerce.kind === "product"
              ? (post.attachedCommerce.discountPrice ?? post.attachedCommerce.price)
              : post.attachedCommerce.price,
          )}
        </div>
      ) : null}
    </div>
  );
}
