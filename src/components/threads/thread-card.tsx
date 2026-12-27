import { memo, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  MetaArrowUpRightIcon,
  MetaBookmarkIcon,
  MetaChartBarIcon,
  MetaChatIcon,
  MetaChatsCircleIcon,
  MetaCheckIcon,
  MetaCoinsIcon,
  MetaDotsThreeIcon,
  MetaFlagIcon,
  MetaGiftIcon,
  MetaHeartIcon,
  MetaLockIcon,
  MetaLockOpenIcon,
  MetaPinIcon,
  MetaPlusIcon,
  MetaQuotesIcon,
  MetaRepostIcon,
  MetaSealCheckIcon,
  MetaShareIcon,
  MetaShieldIcon,
  MetaSpinnerIcon,
  MetaStoreIcon,
  MetaTrashIcon,
  MetaUserCheckIcon,
  MetaUserPlusIcon,
} from "@/components/icons/meta-icons";
import { pushSocialToast } from "./social-toast";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  createThreadChain,
  getThreadReplies,
  giveThreadHype,
  toggleThreadReaction,
  voteThreadPoll,
} from "@/lib/social-threads.functions";
import { formatRupiah } from "@/lib/format";
import {
  THREADS_POST_DELETED_EVENT,
  THREADS_REPLIES_RESYNC_EVENT,
  THREADS_REPLY_LIVE_EVENT,
  type ThreadsPostDeletedDetail,
  type ThreadsReplyLiveDetail,
} from "@/lib/social-threads-realtime";
import {
  TERAS_WEEKLY_HYPE_QUOTA,
  applyOptimisticReaction,
  buildPublicThreadUrl,
  formatCompactCount,
  formatRelativeThreadTime,
  tokenizeThreadBody,
  type HydratedPhotoHotspot,
  type SocialAuthor,
  type SocialMediaItem,
  type ThreadHypeSummary,
  type ThreadPollData,
  type ThreadPostItem,
  type ThreadReactionKey,
  type ThreadReactionSummary,
  type ThreadReportReason,
  type ThreadTipSummary,
} from "@/lib/social-threads.shared";
import { cn, isRenderableImageUrl, optimizedMediaUrl, safeExternalHref } from "@/lib/utils";
import {
  ThreadBountyCard,
  ThreadPhotoHotspotsOverlay,
  ThreadTipInlinePanel,
} from "./teras-commerce-widgets";
import { ThreadHypeButton } from "./teras-community-widgets";
import {
  ThreadBeforeAfterCard,
  ThreadScratchVoucherCard,
  ThreadSpoilerCard,
  ThreadSpoilerMediaGate,
} from "./teras-interactive-cards";
import {
  ThreadReactionSummaryPills,
  ThreadReactionWheelTrigger,
} from "./teras-reaction-wheel";
import { ThreadCommerceCard } from "./thread-commerce-card";
import { InlineReelPreview } from "./threads-reels";
import { threadsOnlineRing, useThreadsOnlineAvatar } from "./threads-online";
import { SocialVerificationBadge } from "./social-verification-badge";

export function AuthorAvatar({
  authorId,
  displayName,
  avatarUrl,
  size = "md",
  showFollowBadge = false,
  onFollowClick,
}: {
  authorId?: string;
  displayName: string;
  avatarUrl: string | null;
  size?: "sm" | "md" | "lg" | "rail" | "profile";
  showFollowBadge?: boolean;
  onFollowClick?: () => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const { ref, online } = useThreadsOnlineAvatar(authorId);
  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);
  const initial = (displayName.trim()[0] ?? "E").toUpperCase();
  const safeImg = !imgFailed && isRenderableImageUrl(avatarUrl) ? avatarUrl : null;
  const dims =
    size === "profile"
      ? "size-[76px] text-2xl sm:size-[84px]"
      : size === "rail"
        ? "size-12 text-base"
        : size === "sm"
          ? "size-7 text-xs"
          : size === "lg"
            ? "size-11 text-base"
            : "size-9 text-xs sm:size-10 sm:text-sm";

  return (
    <span
      ref={ref}
      className={cn("relative block shrink-0 rounded-full", dims, online && threadsOnlineRing)}
      data-online={online || undefined}
    >
      {online ? <span className="sr-only">Online</span> : null}
      <span className="grid size-full place-items-center overflow-hidden rounded-full border border-black/[0.06] bg-zinc-100 font-display font-semibold text-zinc-700 dark:border-white/[0.08] dark:bg-zinc-800 dark:text-zinc-200">
        {safeImg ? (
          <img
            src={optimizedMediaUrl(safeImg, size === "profile" ? 240 : 96)}
            alt={displayName}
            width={44}
            height={44}
            loading={size === "profile" ? undefined : "lazy"}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="block size-full object-cover object-center"
          />
        ) : (
          initial
        )}
      </span>
      {showFollowBadge && onFollowClick ? (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onFollowClick();
          }}
          aria-label={`Ikuti ${displayName}`}
          className="absolute -bottom-0.5 -right-0.5 grid size-[17px] place-items-center rounded-full border-[1.5px] border-white bg-foreground text-background transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-[#0a0a0a]"
        >
          <MetaPlusIcon className="size-2.5" aria-hidden="true" />
        </button>
      ) : null}
    </span>
  );
}

function ThreadBodyText({
  body,
  large = false,
  onTagClick,
}: {
  body: string;
  large?: boolean;
  onTagClick?: (tag: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const tokens = tokenizeThreadBody(body);
  if (!tokens.length) return null;

  const isLong = !large && (body.length > 260 || body.split("\n").length > 5);

  return (
    <div>
      <p
        className={cn(
          "whitespace-pre-line break-words text-foreground [text-wrap:pretty]",
          large ? "text-[16px] leading-[1.48]" : "text-[15px] leading-[1.42]",
          isLong && !expanded && "line-clamp-5",
        )}
      >
        {tokens.map((tok, idx) => {
          if (tok.kind === "hashtag") {
            return (
              <button
                key={idx}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onTagClick?.(tok.tag);
                }}
                className="rounded-xs font-medium text-accent underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {tok.value}
              </button>
            );
          }
          if (tok.kind === "mention") {
            return (
              <Link
                key={idx}
                to="/u/$handle"
                params={{ handle: tok.handle }}
                onClick={(e) => e.stopPropagation()}
                className="font-medium text-accent hover:underline"
              >
                {tok.value}
              </Link>
            );
          }
          if (tok.kind === "url") {
            const safeHref = safeExternalHref(tok.href);
            if (!safeHref) return <span key={idx}>{tok.value}</span>;
            return (
              <a
                key={idx}
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="break-all text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
              >
                {tok.value}
              </a>
            );
          }
          return <span key={idx}>{tok.value}</span>;
        })}
      </p>
      {isLong ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={(e) => {
            e.stopPropagation();
            setExpanded((prev) => !prev);
          }}
          className="mt-1 inline-flex min-h-8 items-center text-xs font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {expanded ? "Ringkas" : "Lihat selengkapnya"}
        </button>
      ) : null}
    </div>
  );
}

function ThreadMediaStrip({
  media,
  hotspots = [],
  readOnly = false,
  onOpenLightbox,
}: {
  media: SocialMediaItem[];
  hotspots?: HydratedPhotoHotspot[];
  readOnly?: boolean;
  onOpenLightbox?: (items: SocialMediaItem[], index: number) => void;
}) {
  if (!media.length) return null;

  if (media.length === 1) {
    const first = media[0];
    return (
      <div className="relative mt-2.5 overflow-hidden rounded-2xl border border-border/70 bg-surface">
        <button
          type="button"
          onClick={() => onOpenLightbox?.(media, 0)}
          className="block w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <img
            src={optimizedMediaUrl(first.url, 800)}
            alt={first.alt || "Foto utas"}
            loading="lazy"
            decoding="async"
            className="max-h-[460px] w-full object-cover transition-transform duration-200 hover:scale-[1.01] motion-reduce:transition-none"
          />
        </button>
        {hotspots.length > 0 ? (
          <ThreadPhotoHotspotsOverlay hotspots={hotspots} readOnly={readOnly} />
        ) : null}
      </div>
    );
  }

  if (media.length === 2) {
    return (
      <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:gap-2">
        {media.map((item, idx) => (
          <div
            key={`${item.url}-${idx}`}
            className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-border/70 bg-surface"
          >
            <button
              type="button"
              onClick={() => onOpenLightbox?.(media, idx)}
              className="block size-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <img
                src={optimizedMediaUrl(item.url, 640)}
                alt={item.alt || `Foto ${idx + 1}`}
                loading="lazy"
                decoding="async"
                className="size-full object-cover transition-transform duration-200 hover:scale-[1.02] motion-reduce:transition-none"
              />
            </button>
            {idx === 0 && hotspots.length > 0 ? (
              <ThreadPhotoHotspotsOverlay hotspots={hotspots} readOnly={readOnly} />
            ) : null}
          </div>
        ))}
      </div>
    );
  }

  if (media.length === 3) {
    return (
      <div className="mt-2.5 grid h-[248px] grid-cols-[1.35fr_1fr] grid-rows-2 gap-1.5 sm:h-[312px] sm:gap-2">
        {media.map((item, idx) => (
          <div
            key={`${item.url}-${idx}`}
            className={cn(
              "relative overflow-hidden rounded-2xl border border-border/70 bg-surface",
              idx === 0 && "row-span-2",
            )}
          >
            <button
              type="button"
              onClick={() => onOpenLightbox?.(media, idx)}
              className="block size-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <img
                src={optimizedMediaUrl(item.url, idx === 0 ? 800 : 480)}
                alt={item.alt || `Foto ${idx + 1}`}
                loading="lazy"
                decoding="async"
                className="size-full object-cover transition-transform duration-200 hover:scale-[1.02] motion-reduce:transition-none"
              />
            </button>
            {idx === 0 && hotspots.length > 0 ? (
              <ThreadPhotoHotspotsOverlay hotspots={hotspots} readOnly={readOnly} />
            ) : null}
          </div>
        ))}
      </div>
    );
  }

  const visible = media.slice(0, 4);
  const extraCount = media.length - 4;

  return (
    <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:gap-2">
      {visible.map((item, idx) => {
        const showOverflowBadge = idx === 3 && extraCount > 0;
        return (
          <div
            key={`${item.url}-${idx}`}
            className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-border/70 bg-surface"
          >
            <button
              type="button"
              onClick={() => onOpenLightbox?.(media, idx)}
              className="block size-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <img
                src={optimizedMediaUrl(item.url, 640)}
                alt={item.alt || `Foto ${idx + 1}`}
                loading="lazy"
                decoding="async"
                className="size-full object-cover transition-transform duration-200 hover:scale-[1.02] motion-reduce:transition-none"
              />
              {showOverflowBadge ? (
                <span className="absolute inset-0 grid place-items-center bg-black/55 font-display text-lg font-bold text-white">
                  +{extraCount}
                </span>
              ) : null}
            </button>
            {idx === 0 && hotspots.length > 0 ? (
              <ThreadPhotoHotspotsOverlay hotspots={hotspots} readOnly={readOnly} />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/** Interactive Poll card with optimistic vote percentages. */
function ThreadPollWidget({
  postId,
  initialPoll,
  readOnly = false,
}: {
  postId: string;
  initialPoll: ThreadPollData;
  readOnly?: boolean;
}) {
  const [poll, setPoll] = useState<ThreadPollData>(initialPoll);
  const [voting, setVoting] = useState(false);
  const voteFn = useServerFn(voteThreadPoll);

  useEffect(() => {
    setPoll(initialPoll);
  }, [initialPoll]);

  const showResults = poll.viewerOption !== null || poll.expired || readOnly;

  async function handleVote(optionIndex: number) {
    if (readOnly || poll.expired || voting) return;
    setVoting(true);
    const prev = poll;
    // Optimistic update
    const nextOptions = poll.options.map((opt) => {
      let votes = opt.votes;
      if (poll.viewerOption === opt.index) votes = Math.max(0, votes - 1);
      if (optionIndex === opt.index) votes += 1;
      return { ...opt, votes };
    });
    const nextTotal = nextOptions.reduce((s, o) => s + o.votes, 0);
    setPoll({ ...poll, options: nextOptions, totalVotes: nextTotal, viewerOption: optionIndex });

    try {
      const res = await voteFn({ data: { postId, optionIndex } });
      if (!res.ok) {
        setPoll(prev);
        toast.error(res.error);
        return;
      }
      setPoll((cur) => ({
        ...cur,
        viewerOption: res.viewerOption,
        totalVotes: res.totalVotes,
        options: cur.options.map((o) => {
          const hit = res.counts.find((c) => c.index === o.index);
          return hit ? { ...o, votes: hit.votes } : o;
        }),
      }));
    } catch {
      setPoll(prev);
      toast.error("Gagal menyimpan pilihan polling.");
    } finally {
      setVoting(false);
    }
  }

  return (
    <div className="mt-2.5 space-y-1.5 rounded-2xl border border-border/85 bg-surface/50 p-3">
      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <MetaChartBarIcon active className="size-3.5 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
          <span>Polling Komunitas</span>
        </span>
        <span className="tabular-nums">
          {poll.totalVotes} suara {poll.expired ? "· Selesai" : ""}
        </span>
      </div>

      <div className="space-y-1.5">
        {poll.options.map((opt) => {
          const pct = poll.totalVotes > 0 ? Math.round((opt.votes / poll.totalVotes) * 100) : 0;
          const chosen = poll.viewerOption === opt.index;
          return (
            <button
              key={opt.index}
              type="button"
              disabled={readOnly || poll.expired || voting}
              onClick={() => void handleVote(opt.index)}
              className={cn(
                "relative flex min-h-10 w-full items-center justify-between gap-2 overflow-hidden rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                chosen
                  ? "border-accent bg-accent/10 text-foreground"
                  : "border-border bg-card text-foreground hover:bg-surface",
              )}
            >
              {showResults ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "pointer-events-none absolute inset-y-0 left-0 transition-all duration-300",
                    chosen ? "bg-accent/20" : "bg-muted/70",
                  )}
                  style={{ width: `${pct}%` }}
                />
              ) : null}
              <span className="relative z-[1] flex min-w-0 items-center gap-1.5">
                {chosen ? (
                  <MetaCheckIcon className="size-3.5 shrink-0 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
                ) : null}
                <span className="truncate">{opt.label}</span>
              </span>
              {showResults ? (
                <span className="relative z-[1] shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                  {pct}%
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Interactive Freebie Lead Magnet Lock card (server unlocks URL once viewer follows creator). */
function ThreadFreebieCard({
  post,
  onFollowUnlock,
  readOnly = false,
}: {
  post: ThreadPostItem;
  onFollowUnlock: () => void;
  readOnly?: boolean;
}) {
  if (!post.freebie) return null;
  const { title, unlocked, url } = post.freebie;

  return (
    <div className="mt-2.5 flex items-center justify-between gap-3 rounded-2xl border border-border/80 bg-surface/65 px-3.5 py-3">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-border/80 bg-card text-primary">
          {unlocked ? (
            <MetaLockOpenIcon active className="size-4" aria-hidden="true" />
          ) : (
            <MetaGiftIcon active className="size-4" aria-hidden="true" />
          )}
        </span>
        <div className="min-w-0">
          <p className="text-[11px] font-semibold text-[#3B6300] dark:text-[#C6F432]">
            {unlocked ? "File gratis terbuka" : "Bonus gratis kreator"}
          </p>
          <p className="truncate text-xs font-semibold text-foreground">{title}</p>
        </div>
      </div>

      {unlocked && safeExternalHref(url) ? (
        <a
          href={safeExternalHref(url)!}
          target="_blank"
          rel="noopener noreferrer"
          className="ios-press inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#C6F432] px-3.5 text-xs font-semibold text-[#08090A] hover:bg-[#B8E622] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>Buka</span>
          <MetaArrowUpRightIcon className="size-3.5" aria-hidden="true" />
        </a>
      ) : unlocked ? (
        <span className="text-xs font-medium text-muted-foreground">Tautan tidak valid</span>
      ) : readOnly ? (
        <Link
          to="/auth"
          className="ios-press inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#C6F432] px-3.5 text-xs font-semibold text-[#08090A] hover:bg-[#B8E622] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <MetaLockIcon active className="size-3" aria-hidden="true" />
          <span>Masuk untuk buka</span>
        </Link>
      ) : (
        <button
          type="button"
          onClick={onFollowUnlock}
          className="ios-press inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#C6F432] px-3.5 text-xs font-semibold text-[#08090A] hover:bg-[#B8E622] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <MetaLockIcon active className="size-3" aria-hidden="true" />
          <span>Ikuti &amp; buka</span>
        </button>
      )}
    </div>
  );
}

export type ThreadCardActions = {
  onLike: (post: ThreadPostItem) => void;
  onReact?: (post: ThreadPostItem, reaction: ThreadReactionKey) => void;
  onReply: (post: ThreadPostItem) => void;
  onPitchOffer?: (post: ThreadPostItem) => void;
  onRepost: (post: ThreadPostItem) => void;
  onQuote: (post: ThreadPostItem) => void;
  onBookmark: (post: ThreadPostItem) => void;
  onFollow: (authorId: string) => void;
  onDelete: (postId: string) => void;
  onReport?: (postId: string, reason: ThreadReportReason) => void;
  onTagClick?: (tag: string) => void;
  onAuthorClick?: (authorId: string) => void;
  onOpenLightbox?: (items: SocialMediaItem[], index: number) => void;
  onShare?: (post: ThreadPostItem) => void;
  onReplyCreated?: (parentPostId: string) => void;
};

/**
 * 100% authentic Meta Threads post card with:
 * - Inline expandable replies connected with continuous vertical Threads rail lines
 * - Inline quick-reply bar inside the rail + Auto-DM keyword trigger with 1-click "Buka Chat"
 * - Verified Buyer badge, Interactive Polls, Freebie Lead-Magnet Lock, Inline Reels, and Share Card
 */
export const ThreadCard = memo(function ThreadCard({
  post,
  actions,
  viewer,
  focal = false,
  connectTop = false,
  connectBottom = false,
  readOnly = false,
  allowInlineReplies = true,
  variant = "flat",
}: {
  post: ThreadPostItem;
  actions: ThreadCardActions;
  viewer?: SocialAuthor | null;
  focal?: boolean;
  connectTop?: boolean;
  connectBottom?: boolean;
  /** Public unauthenticated preview mode (`/t/$id` or `/u/$handle`). */
  readOnly?: boolean;
  allowInlineReplies?: boolean;
  /** Mode kartu elevated modular di linimasa utama vs flat pada daftar berantai / detail utas. */
  variant?: "card" | "flat";
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  // Inline expandable thread-line replies state
  const [repliesExpanded, setRepliesExpanded] = useState(false);
  const [loadingReplies, setLoadingReplies] = useState(false);
  const [inlineReplies, setInlineReplies] = useState<ThreadPostItem[]>([]);
  const [inlineDraft, setInlineDraft] = useState("");
  const [sendingInline, setSendingInline] = useState(false);

  const fetchRepliesFn = useServerFn(getThreadReplies);
  const createReplyFn = useServerFn(createThreadChain);
  const toggleReactionFn = useServerFn(toggleThreadReaction);
  const giveHypeFn = useServerFn(giveThreadHype);
  const repliesRequest = useRef(0);

  // Multi-emoji reaction state + long-press trigger on Like button
  const [reactionWheelOpen, setReactionWheelOpen] = useState(false);
  const [localReactions, setLocalReactions] = useState<ThreadReactionSummary | undefined>(
    post.reactions,
  );
  const [tipPanelOpen, setTipPanelOpen] = useState(false);
  const [localTips, setLocalTips] = useState<ThreadTipSummary | undefined>(post.tips);
  const [localHype, setLocalHype] = useState<ThreadHypeSummary | undefined>(post.hype);
  const [hyping, setHyping] = useState(false);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFiredRef = useRef(false);

  useEffect(() => {
    setLocalReactions(post.reactions);
  }, [post.reactions]);

  useEffect(() => {
    setLocalTips(post.tips);
  }, [post.tips]);

  useEffect(() => {
    setLocalHype(post.hype);
  }, [post.hype]);

  const handleGiveHype = useCallback(async () => {
    if (readOnly) {
      void navigate({ to: "/auth" });
      return;
    }
    if (hyping || localHype?.viewerHyped || post.author.isSelf) return;
    setHyping(true);
    const prev = localHype;
    setLocalHype({ count: (prev?.count ?? 0) + 1, viewerHyped: true });
    try {
      const res = await giveHypeFn({ data: { postId: post.targetPostId } });
      if (!res.ok) {
        setLocalHype(prev);
        toast.error(res.error);
        return;
      }
      setLocalHype(res.hype);
      void queryClient.invalidateQueries({ queryKey: ["teras-weekly-hype"] });
      pushSocialToast({
        id: `hype:${post.targetPostId}`,
        kind: "info",
        message: `Hype terkirim · sisa ${res.weeklyRemaining}/${TERAS_WEEKLY_HYPE_QUOTA} minggu ini`,
      });
    } catch {
      setLocalHype(prev);
      toast.error("Gagal mengirim Hype.");
    } finally {
      setHyping(false);
    }
  }, [giveHypeFn, hyping, localHype, navigate, post.author.isSelf, post.targetPostId, queryClient, readOnly]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    };
  }, []);

  const handleCardReact = useCallback(
    (key: ThreadReactionKey) => {
      if (readOnly) {
        void navigate({ to: "/auth" });
        return;
      }
      if (actions.onReact) {
        actions.onReact(post, key);
        return;
      }
      const prev = localReactions;
      setLocalReactions((cur) => applyOptimisticReaction(cur, key));
      void toggleReactionFn({ data: { postId: post.targetPostId, reaction: key } }).then((res) => {
        if (!res.ok) {
          setLocalReactions(prev);
          toast.error(res.error);
          return;
        }
        setLocalReactions(res.reactions);
      });
    },
    [actions, localReactions, navigate, post, readOnly, toggleReactionFn],
  );

  const loadInlineReplies = useCallback(
    async (opts?: { silent?: boolean }) => {
      const request = ++repliesRequest.current;
      if (!opts?.silent) setLoadingReplies(true);
      try {
        const res = await fetchRepliesFn({ data: { postId: post.targetPostId, limit: 12 } });
        if (request === repliesRequest.current) setInlineReplies(res.items);
      } catch {
        if (!opts?.silent) toast.error("Balasan gagal dimuat.");
      } finally {
        if (!opts?.silent) setLoadingReplies(false);
      }
    },
    [fetchRepliesFn, post.targetPostId],
  );

  useEffect(() => {
    if (!repliesExpanded || readOnly) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void loadInlineReplies({ silent: true });
      }, 220);
    };
    const onLiveReply = (ev: Event) => {
      const detail = (ev as CustomEvent<ThreadsReplyLiveDetail>).detail;
      if (detail?.parentId === post.targetPostId) schedule();
    };
    const onResync = (ev: Event) => {
      const parentId = (ev as CustomEvent<string | null>).detail;
      if (parentId === null || parentId === post.targetPostId) schedule();
    };
    const onLiveDelete = (ev: Event) => {
      const detail = (ev as CustomEvent<ThreadsPostDeletedDetail>).detail;
      if (!detail?.postId || detail.parentId !== post.targetPostId) return;
      repliesRequest.current += 1;
      setInlineReplies((prev) =>
        prev.filter((r) => r.id !== detail.postId && r.targetPostId !== detail.postId),
      );
      schedule();
    };
    window.addEventListener(THREADS_REPLY_LIVE_EVENT, onLiveReply);
    window.addEventListener(THREADS_POST_DELETED_EVENT, onLiveDelete);
    window.addEventListener(THREADS_REPLIES_RESYNC_EVENT, onResync);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener(THREADS_REPLY_LIVE_EVENT, onLiveReply);
      window.removeEventListener(THREADS_POST_DELETED_EVENT, onLiveDelete);
      window.removeEventListener(THREADS_REPLIES_RESYNC_EVENT, onResync);
    };
  }, [loadInlineReplies, post.targetPostId, readOnly, repliesExpanded]);

  const toggleInlineReplies = useCallback(() => {
    if (!allowInlineReplies || focal) return;
    if (repliesExpanded) {
      setRepliesExpanded(false);
      return;
    }
    setRepliesExpanded(true);
    void loadInlineReplies();
  }, [allowInlineReplies, focal, loadInlineReplies, repliesExpanded]);

  async function submitInlineReply(e: FormEvent) {
    e.preventDefault();
    const text = inlineDraft.trim();
    if (!text || sendingInline || readOnly) return;
    setSendingInline(true);
    try {
      const res = await createReplyFn({
        data: {
          segments: [{ body: text, media: [], postKind: "thread" }],
          parentId: post.targetPostId,
          replyPolicy: "everyone",
        },
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setInlineDraft("");
      if (res.firstPost) {
        const reply = res.firstPost;
        setInlineReplies((prev) =>
          prev.some(({ id }) => id === reply.id) ? prev : [...prev, reply].slice(-12),
        );
      }
      void loadInlineReplies({ silent: true });
      actions.onReplyCreated?.(post.targetPostId);

      if (res.autoDmTriggered) {
        const { inquiryId, keyword, storeName } = res.autoDmTriggered;
        pushSocialToast({
          id: `autodm:${inquiryId}`,
          kind: "reply",
          message: `Auto-DM "${keyword}" dari ${storeName} terkirim`,
          duration: 6000,
          action: {
            label: "Buka Chat",
            to: "/dashboard/chat/$id",
            params: { id: inquiryId },
          },
        });
      } else {
        pushSocialToast({
          id: `reply:${post.targetPostId}`,
          kind: "reply",
          message: "Balasan terkirim",
        });
      }
    } catch {
      toast.error("Gagal mengirim balasan.");
    } finally {
      setSendingInline(false);
    }
  }

  function handleAutoDmShortcut() {
    if (!post.autoDm) return;
    if (readOnly) {
      void navigate({ to: "/auth" });
      return;
    }
    setInlineDraft(post.autoDm.keyword);
    if (!repliesExpanded && allowInlineReplies && !focal) {
      setRepliesExpanded(true);
      void loadInlineReplies();
    } else if (focal) {
      actions.onReply(post);
    }
  }

  function handleShareClick() {
    if (actions.onShare) {
      actions.onShare(post);
      return;
    }
    const url = buildPublicThreadUrl(window.location.origin, post.targetPostId, viewer?.handle);
    void navigator.clipboard?.writeText(url);
    pushSocialToast({
      id: `copy-thread:${post.targetPostId}`,
      kind: "copy",
      message: "Tautan utas disalin",
    });
  }

  const showReplyRail =
    repliesExpanded ||
    (!focal && (connectBottom || post.replyPreviewAuthors.length > 0 || post.repliesCount > 0));
  const totalReposts = post.repostsCount + post.quotesCount;
  const effectiveRepliesCount = Math.max(post.repliesCount, inlineReplies.length);
  const hasVerificationTier = Boolean(
    post.author.verificationTier && post.author.verificationTier !== "none",
  );

  const isCard = variant === "card" && !connectTop && !connectBottom;
  const showFullIdentity = isCard || (!connectTop && !focal);

  return (
    <article
      aria-label={`Utas dari ${post.author.displayName}`}
      className={cn(
        "relative min-w-0 max-w-full overflow-x-clip transition-colors",
        isCard
          ? "rounded-xl border border-border/80 bg-card p-4 sm:p-5"
          : cn(
              "px-4 py-4 sm:px-6 sm:py-5",
              !connectBottom && "border-b border-border/75",
              !focal && "hover:bg-surface/35",
            ),
        focal && "bg-card",
      )}
    >
      {/* Pinned / Official Notice header */}
      {post.isPinned ? (
        <div className="mb-1.5 flex items-center gap-1.5 pl-6 text-xs font-medium text-muted-foreground">
          <MetaPinIcon active className="size-3.5 shrink-0" aria-hidden="true" />
          <span>
            {post.isOfficialNotice ? "Pengumuman Resmi Ebrystore" : "Disematkan di Teras"}
          </span>
        </div>
      ) : null}

      {/* Pure repost header */}
      {post.repostedBy ? (
        <div className="mb-1.5 flex items-center gap-1.5 pl-6 text-xs font-medium text-muted-foreground">
          <MetaRepostIcon className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{post.repostedBy.displayName} memposting ulang</span>
        </div>
      ) : null}

      {/* Main post row */}
      <div className="grid grid-cols-[36px_minmax(0,1fr)] gap-2.5 sm:grid-cols-[40px_minmax(0,1fr)] sm:gap-3">
        {/* Left avatar & vertical thread rail column */}
        <div className="flex flex-col items-center">
          {connectTop ? (
            <span
              className="-mt-3 mb-1.5 h-3 w-[1.5px] rounded-full bg-border/70"
              aria-hidden="true"
            />
          ) : null}

          <AuthorAvatar
            authorId={post.author.id}
            displayName={post.author.displayName}
            avatarUrl={post.author.avatarUrl}
            size={focal ? "lg" : "md"}
            showFollowBadge={!showFullIdentity && !readOnly && !post.author.isSelf && !post.author.isFollowedByMe}
            onFollowClick={() => actions.onFollow(post.author.id)}
          />

          {showReplyRail ? (
            <span
              className="mt-1.5 min-h-4 w-[1.5px] flex-1 rounded-full bg-border/70"
              aria-hidden="true"
            />
          ) : null}

          {/* Collapsed replier avatars at foot of rail */}
          {!repliesExpanded && !focal && !connectBottom && post.replyPreviewAuthors.length > 0 ? (
            <button
              type="button"
              onClick={toggleInlineReplies}
              aria-label="Lihat balasan langsung di sini"
              className="mt-1 flex -space-x-1.5 rounded-full transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {post.replyPreviewAuthors.slice(0, 2).map((ra) => (
                <span
                  key={ra.id}
                  className="grid size-4 place-items-center overflow-hidden rounded-full border border-white bg-zinc-100 text-[9px] font-bold text-zinc-700 dark:border-[#0a0a0a] dark:bg-zinc-800 dark:text-zinc-200"
                >
                  {isRenderableImageUrl(ra.avatarUrl) ? (
                    <img
                      src={optimizedMediaUrl(ra.avatarUrl!, 96)}
                      alt=""
                      className="size-full object-cover"
                    />
                  ) : (
                    (ra.displayName[0] ?? "U").toUpperCase()
                  )}
                </span>
              ))}
            </button>
          ) : null}
        </div>

        {/* Right content column */}
        <div className="min-w-0">
          {/* Header row: nama + handle + badge + timestamp rapat di kiri, tombol Ikuti & opsi di kanan */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <Link
                  to="/u/$handle"
                  params={{ handle: post.author.handle }}
                  className="truncate rounded-xs font-display text-[14px] font-bold leading-snug tracking-[-0.012em] text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {showFullIdentity ? post.author.displayName : post.author.handle}
                </Link>

                {hasVerificationTier ? (
                  <SocialVerificationBadge
                    tier={post.author.verificationTier}
                    label={post.author.verificationLabel}
                    size="xs"
                  />
                ) : post.author.verifiedStore ? (
                  <MetaSealCheckIcon
                    className="size-3.5 shrink-0 text-primary"
                    aria-label="Toko terverifikasi"
                  />
                ) : null}

                {showFullIdentity ? (
                  <span className="truncate text-[12.5px] font-medium text-muted-foreground">
                    @{post.author.handle}
                  </span>
                ) : null}

                <span aria-hidden="true" className="text-muted-foreground/55">
                  ·
                </span>

                <Link
                  to={readOnly ? "/t/$id" : "/dashboard/thread/$id"}
                  params={{ id: post.targetPostId }}
                  className="shrink-0 rounded-xs text-[12.5px] font-normal leading-snug tabular-nums text-muted-foreground hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  title={new Date(post.createdAt).toLocaleString("id-ID", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                >
                  {formatRelativeThreadTime(post.createdAt)}
                </Link>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {showFullIdentity && !readOnly && !post.author.isSelf && !post.author.isFollowedByMe ? (
                <button
                  type="button"
                  onClick={() => actions.onFollow(post.author.id)}
                  className="ios-press inline-flex h-7 items-center rounded-full px-2.5 text-[12px] font-semibold text-primary transition-colors hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  Ikuti
                </button>
              ) : null}

              {!readOnly ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label="Opsi utas"
                      className="-my-1 -mr-1 grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground/80 transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <MetaDotsThreeIcon className="size-[18px]" aria-hidden="true" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    className="w-52 rounded-xl border border-border bg-card p-1.5 shadow-[0_14px_36px_-14px_rgba(10,10,11,0.2)] dark:shadow-[0_16px_42px_-14px_rgba(0,0,0,0.72)]"
                  >
                    <DropdownMenuItem
                      className="min-h-10 gap-2.5 rounded-lg"
                      onSelect={() => actions.onBookmark(post)}
                    >
                      <MetaBookmarkIcon active={post.viewerBookmarked} className="size-4" aria-hidden="true" />
                      {post.viewerBookmarked ? "Hapus dari tersimpan" : "Simpan utas"}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="min-h-10 gap-2.5 rounded-lg"
                      onSelect={handleShareClick}
                    >
                      <MetaShareIcon className="size-4" aria-hidden="true" /> Bagikan / Kartu PNG
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild className="min-h-10 gap-2.5 rounded-lg">
                      <Link to="/u/$handle" params={{ handle: post.author.handle }}>
                        <MetaUserCheckIcon className="size-4" aria-hidden="true" /> Profil @{post.author.handle}
                      </Link>
                    </DropdownMenuItem>
                    {post.author.verifiedStore ? (
                      <DropdownMenuItem asChild className="min-h-10 gap-2.5 rounded-lg">
                        <Link to="/toko/$slug" params={{ slug: post.author.verifiedStore.slug }}>
                          <MetaStoreIcon className="size-4" aria-hidden="true" /> Kunjungi toko
                        </Link>
                      </DropdownMenuItem>
                    ) : null}
                    {!post.author.isSelf ? (
                      <DropdownMenuItem
                        className="min-h-10 gap-2.5 rounded-lg"
                        onSelect={() => actions.onFollow(post.author.id)}
                      >
                        {post.author.isFollowedByMe ? (
                          <>
                            <MetaUserCheckIcon active className="size-4" aria-hidden="true" /> Berhenti mengikuti
                          </>
                        ) : (
                          <>
                            <MetaUserPlusIcon className="size-4" aria-hidden="true" /> Ikuti @{post.author.handle}
                          </>
                        )}
                      </DropdownMenuItem>
                    ) : null}
                    <DropdownMenuSeparator />
                    {post.author.isSelf ? (
                      <DropdownMenuItem
                        className="min-h-10 gap-2.5 rounded-lg text-destructive focus:text-destructive"
                        onSelect={() => setConfirmDeleteOpen(true)}
                      >
                        <MetaTrashIcon className="size-4" aria-hidden="true" /> Hapus utas
                      </DropdownMenuItem>
                    ) : actions.onReport ? (
                      <DropdownMenuItem
                        className="min-h-10 gap-2.5 rounded-lg text-destructive focus:text-destructive"
                        onSelect={() => actions.onReport?.(post.targetPostId, "spam")}
                      >
                        <MetaFlagIcon className="size-4" aria-hidden="true" /> Laporkan utas
                      </DropdownMenuItem>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>
          </div>

          {/* Baris 2 opsional: mikro byline toko terverifikasi atau pembeli terverifikasi */}
          {post.author.verifiedStore || post.isVerifiedBuyer ? (
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] leading-tight text-muted-foreground/85">
              {post.author.verifiedStore ? (
                <Link
                  to="/toko/$slug"
                  params={{ slug: post.author.verifiedStore.slug }}
                  title={`Toko terverifikasi: ${post.author.verifiedStore.name}`}
                  className="inline-flex min-w-0 max-w-[220px] items-center gap-1 rounded-xs font-medium text-muted-foreground/85 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <MetaStoreIcon className="size-3 shrink-0 text-muted-foreground/75" aria-hidden="true" />
                  <span className="truncate">{post.author.verifiedStore.name}</span>
                </Link>
              ) : null}
              {post.isVerifiedBuyer ? (
                <span className="inline-flex shrink-0 items-center gap-1 font-medium text-[#3B6300] dark:text-[#C6F432]">
                  <MetaShieldIcon active className="size-3 shrink-0" aria-hidden="true" />
                  <span>Pembeli Terverifikasi</span>
                </span>
              ) : null}
            </div>
          ) : null}

          {/* Post body */}
          {post.body ? (
            <div className="mt-0.5">
              <ThreadBodyText body={post.body} large={focal} onTagClick={actions.onTagClick} />
            </div>
          ) : null}

          {/* Auto-DM Keyword trigger bergaya kapsul iOS */}
          {post.autoDm ? (
            <button
              type="button"
              onClick={handleAutoDmShortcut}
              className="ios-press mt-2.5 inline-flex flex-wrap items-center gap-2 rounded-2xl border border-border/80 bg-surface/75 px-3.5 py-2.5 text-left text-xs text-foreground transition-colors hover:border-primary/45 hover:bg-surface-selected/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <MetaChatsCircleIcon active className="size-3.5 shrink-0 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
              <span>
                Balas{" "}
                <strong className="font-mono font-semibold uppercase text-[#3B6300] dark:text-[#C6F432]">
                  {post.autoDm.keyword}
                </strong>{" "}
                untuk terima tautan otomatis di Chat
              </span>
              {post.autoDm.triggeredCount > 0 ? (
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  · {post.autoDm.triggeredCount} terkirim
                </span>
              ) : null}
            </button>
          ) : null}

          {/* Request / Bounty Board card ("Cari Produk/Jasa") */}
          {post.interactive?.bounty ? (
            <ThreadBountyCard
              bounty={post.interactive.bounty}
              isSelf={post.author.isSelf}
              readOnly={readOnly}
              onPitchOffer={() => {
                if (actions.onPitchOffer) actions.onPitchOffer(post);
                else actions.onReply(post);
              }}
            />
          ) : null}

          {/* Spoiler hidden text card */}
          {post.interactive?.spoiler?.text ? (
            <ThreadSpoilerCard spoiler={post.interactive.spoiler} />
          ) : null}

          {/* Scratch-to-Reveal Voucher / Promo Card */}
          {post.interactive?.scratchVoucher ? (
            <ThreadScratchVoucherCard voucher={post.interactive.scratchVoucher} />
          ) : null}

          {/* Before / After Interactive Slider */}
          {post.interactive?.beforeAfter ? (
            <ThreadBeforeAfterCard beforeAfter={post.interactive.beforeAfter} />
          ) : null}

          {/* Video Reel inline player */}
          {post.postKind === "reel" && post.videoUrl ? <InlineReelPreview post={post} /> : null}

          {/* Photo gallery (dengan opsi buram spoiler & titik Photo Hotspot produk) */}
          <ThreadSpoilerMediaGate
            enabled={Boolean(post.interactive?.spoiler?.blurMedia && post.media.length > 0)}
            label={post.interactive?.spoiler?.label}
          >
            <ThreadMediaStrip
              media={post.media}
              hotspots={post.hydratedHotspots}
              readOnly={readOnly}
              onOpenLightbox={actions.onOpenLightbox}
            />
          </ThreadSpoilerMediaGate>

          {/* Interactive Poll */}
          {post.poll ? (
            <ThreadPollWidget
              postId={post.targetPostId}
              initialPoll={post.poll}
              readOnly={readOnly}
            />
          ) : null}

          {/* Freebie / Lead Magnet Lock Card */}
          <ThreadFreebieCard
            post={post}
            readOnly={readOnly}
            onFollowUnlock={() => actions.onFollow(post.author.id)}
          />

          {/* Embedded Ebrystore Product or Service card */}
          {post.attachedCommerce ? (
            <div className="mt-2.5">
              <ThreadCommerceCard item={post.attachedCommerce} readOnly={readOnly} />
            </div>
          ) : null}

          {/* Quoted Thread Post */}
          {post.quotedPost ? (
            <div className="mt-2.5 overflow-hidden rounded-2xl border border-border/90 bg-surface/50 p-3">
              {post.quotedPost.deleted ? (
                <p className="text-xs italic text-muted-foreground">
                  Utas yang dikutip sudah dihapus.
                </p>
              ) : (
                <Link
                  to={readOnly ? "/t/$id" : "/dashboard/thread/$id"}
                  params={{ id: post.quotedPost.id }}
                  className="block space-y-1.5 focus-visible:outline-none"
                >
                  <div className="flex items-center gap-2">
                    <AuthorAvatar
                      displayName={post.quotedPost.author.displayName}
                      avatarUrl={post.quotedPost.author.avatarUrl}
                      size="sm"
                    />
                    <span className="truncate text-xs font-bold text-foreground">
                      {post.quotedPost.author.handle}
                    </span>
                    <span className="shrink-0 text-[11px] text-muted-foreground">
                      {formatRelativeThreadTime(post.quotedPost.createdAt)}
                    </span>
                  </div>
                  {post.quotedPost.body ? (
                    <p className="line-clamp-4 whitespace-pre-line break-words text-sm text-foreground/95">
                      {post.quotedPost.body}
                    </p>
                  ) : null}
                  {post.quotedPost.media.length > 0 ? (
                    <div className="flex gap-1.5 overflow-hidden pt-1">
                      {post.quotedPost.media.slice(0, 2).map((m, i) => (
                        <img
                          key={i}
                          src={optimizedMediaUrl(m.url, 360)}
                          alt={m.alt || "Foto kutipan"}
                          loading="lazy"
                          className="h-24 w-28 rounded-xl border border-border/70 object-cover"
                        />
                      ))}
                    </div>
                  ) : null}
                </Link>
              )}
            </div>
          ) : null}

          {/* Focal detail full timestamp */}
          {focal ? (
            <p className="mt-3 border-b border-border/70 pb-3 text-xs text-muted-foreground">
              {new Date(post.createdAt).toLocaleString("id-ID", {
                dateStyle: "long",
                timeStyle: "short",
              })}
              {post.replyPolicy === "followers"
                ? " · Hanya pengikut yang bisa membalas"
                : post.replyPolicy === "mentioned"
                  ? " · Hanya akun disebut yang bisa membalas"
                  : ""}
            </p>
          ) : null}

          {/* Action bar kompak ala Meta Threads + Multi-Emoji Reaction Wheel */}
          <div className="-ml-1 mt-1.5 flex max-w-[calc(100%+0.25rem)] flex-wrap items-center gap-x-0.5 gap-y-1 sm:-ml-2 sm:max-w-[calc(100%+0.5rem)] sm:gap-1">
            <button
              type="button"
              onPointerDown={() => {
                if (readOnly) return;
                longPressFiredRef.current = false;
                if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
                longPressTimerRef.current = setTimeout(() => {
                  longPressFiredRef.current = true;
                  setReactionWheelOpen(true);
                }, 380);
              }}
              onPointerUp={() => {
                if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
              }}
              onPointerLeave={() => {
                if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
              }}
              onPointerCancel={() => {
                if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
              }}
              onClick={() => {
                if (longPressFiredRef.current) {
                  longPressFiredRef.current = false;
                  return;
                }
                if (readOnly) void navigate({ to: "/auth" });
                else actions.onLike(post);
              }}
              aria-label={post.viewerLiked ? "Batal suka" : "Sukai utas (tahan untuk reaksi lain)"}
              aria-pressed={post.viewerLiked}
              className={cn(
                "ios-press inline-flex h-8 min-w-7 items-center justify-center gap-0.5 rounded-full px-1 text-[12px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9 sm:min-w-9 sm:gap-1 sm:px-2 sm:text-[13px]",
                post.viewerLiked
                  ? "text-rose-600 dark:text-rose-500"
                  : "text-foreground/75 hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-500",
              )}
            >
              <MetaHeartIcon
                active={post.viewerLiked}
                className={cn(
                  "size-[18px] shrink-0 transition-transform sm:size-[20px]",
                  post.viewerLiked && "threads-heart-pop",
                )}
                aria-hidden="true"
              />
              {post.likesCount > 0 ? (
                <span className="tabular-nums">{formatCompactCount(post.likesCount)}</span>
              ) : null}
            </button>

            <ThreadReactionWheelTrigger
              summary={localReactions}
              disabled={false}
              externalOpen={reactionWheelOpen}
              onExternalOpenChange={setReactionWheelOpen}
              onReact={handleCardReact}
            />

            <button
              type="button"
              onClick={() => {
                if (allowInlineReplies && !focal) {
                  toggleInlineReplies();
                } else if (readOnly) {
                  void navigate({ to: "/auth" });
                } else {
                  actions.onReply(post);
                }
              }}
              aria-label="Balas atau buka balasan utas"
              aria-expanded={allowInlineReplies && !focal ? repliesExpanded : undefined}
              className={cn(
                "ios-press inline-flex h-8 min-w-7 items-center justify-center gap-0.5 rounded-full px-1 text-[12px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9 sm:min-w-9 sm:gap-1 sm:px-2 sm:text-[13px]",
                repliesExpanded
                  ? "text-foreground font-medium"
                  : "text-foreground/75 hover:bg-foreground/[0.06] hover:text-foreground",
              )}
            >
              <MetaChatIcon
                active={repliesExpanded}
                className="size-[18px] shrink-0 sm:size-[20px]"
                aria-hidden="true"
              />
              {effectiveRepliesCount > 0 ? (
                <span className="tabular-nums">{formatCompactCount(effectiveRepliesCount)}</span>
              ) : null}
            </button>

            {!readOnly ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Posting ulang atau kutip utas"
                    aria-pressed={post.viewerReposted}
                    className={cn(
                      "ios-press inline-flex h-8 min-w-7 items-center justify-center gap-0.5 rounded-full px-1 text-[12px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9 sm:min-w-9 sm:gap-1 sm:px-2 sm:text-[13px]",
                      post.viewerReposted
                        ? "text-foreground font-medium"
                        : "text-foreground/75 hover:bg-foreground/[0.06] hover:text-foreground",
                    )}
                  >
                    <MetaRepostIcon
                      active={post.viewerReposted}
                      className="size-[18px] shrink-0 sm:size-[20px]"
                      aria-hidden="true"
                    />
                    {totalReposts > 0 ? (
                      <span className="tabular-nums">{formatCompactCount(totalReposts)}</span>
                    ) : null}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-48 rounded-2xl p-1.5">
                  <DropdownMenuItem
                    className="min-h-10 gap-2.5 rounded-xl"
                    onSelect={() => actions.onRepost(post)}
                  >
                    <MetaRepostIcon active={post.viewerReposted} className="size-4" aria-hidden="true" />
                    {post.viewerReposted ? "Batalkan posting ulang" : "Posting ulang"}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="min-h-10 gap-2.5 rounded-xl"
                    onSelect={() => actions.onQuote(post)}
                  >
                    <MetaQuotesIcon className="size-4" aria-hidden="true" /> Kutip utas
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}

            <button
              type="button"
              onClick={handleShareClick}
              aria-label="Bagikan tautan dan kartu utas"
              className="ios-press inline-flex h-8 min-w-7 items-center justify-center gap-0.5 rounded-full px-1 text-[12px] text-foreground/75 transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9 sm:min-w-9 sm:gap-1 sm:px-2 sm:text-[13px]"
            >
              <MetaShareIcon
                className="size-[17.5px] shrink-0 sm:size-[19px]"
                aria-hidden="true"
              />
            </button>

            <div className="ml-auto flex items-center gap-1.5">
              {!readOnly && !post.author.isSelf ? (
                <>
                  <ThreadHypeButton
                    hype={localHype}
                    disabled={hyping}
                    onHype={() => void handleGiveHype()}
                  />
                  <button
                    type="button"
                    onClick={() => setTipPanelOpen((v) => !v)}
                    aria-expanded={tipPanelOpen}
                    aria-label={`Traktir saldo untuk @${post.author.handle}`}
                    title="Traktir Saldo Ebrystore"
                    className={cn(
                      "ios-press inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-full border px-2 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8 sm:px-2.5 sm:text-[12px]",
                      tipPanelOpen || localTips?.viewerTipped
                        ? "border-[#3B6300]/25 bg-[#EDF8C8] text-[#3B6300] dark:border-[#C6F432]/35 dark:bg-[#C6F432]/15 dark:text-[#C6F432]"
                        : "border-border bg-card text-foreground/80 hover:border-foreground/30 hover:bg-surface hover:text-foreground",
                    )}
                  >
                    <MetaCoinsIcon
                      active={tipPanelOpen || Boolean(localTips?.viewerTipped)}
                      className="size-[15px] shrink-0 sm:size-[16px]"
                      aria-hidden="true"
                    />
                    <span className="hidden sm:inline">Traktir</span>
                  </button>
                </>
              ) : null}

              <button
                type="button"
                onClick={() =>
                  readOnly ? void navigate({ to: "/auth" }) : actions.onBookmark(post)
                }
                aria-label={post.viewerBookmarked ? "Hapus dari tersimpan" : "Simpan utas"}
                aria-pressed={post.viewerBookmarked}
                className={cn(
                  "ios-press inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  post.viewerBookmarked
                    ? "border-[#0A0A0B] bg-[#0A0A0B] text-[#C6F432] dark:border-[#C6F432]/35 dark:bg-[#C6F432]/15 dark:text-[#C6F432]"
                    : "border-border bg-card text-foreground/75 hover:border-foreground/30 hover:bg-surface hover:text-foreground",
                )}
              >
                <MetaBookmarkIcon
                  active={post.viewerBookmarked}
                  className="size-[15px] shrink-0 sm:size-[16px]"
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>

          {localTips && localTips.totalAmount > 0 ? (
            <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-full border border-border/65 bg-foreground/[0.03] px-2.5 py-0.5 text-[11px] font-medium text-foreground/85 dark:bg-white/[0.04]">
              <MetaCoinsIcon active className="size-3 text-primary" aria-hidden="true" />
              <span className="tabular-nums">
                {formatRupiah(localTips.totalAmount)} traktir ({localTips.count})
              </span>
            </div>
          ) : null}

          {!readOnly && !post.author.isSelf ? (
            <ThreadTipInlinePanel
              postId={post.targetPostId}
              authorHandle={post.author.handle}
              open={tipPanelOpen}
              onClose={() => setTipPanelOpen(false)}
              onTipped={(nextTips) => setLocalTips(nextTips)}
            />
          ) : null}

          <ThreadReactionSummaryPills
            summary={localReactions}
            readOnly={readOnly}
            onReact={handleCardReact}
          />

          {/* Pemicu ekspansi balasan rapat sejajar avatar penjawab */}
          {!focal && effectiveRepliesCount > 0 && allowInlineReplies ? (
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground/85">
              <button
                type="button"
                onClick={toggleInlineReplies}
                aria-expanded={repliesExpanded}
                className="inline-flex min-h-6 items-center rounded-xs font-normal text-muted-foreground/85 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="tabular-nums">
                  {repliesExpanded ? "Sembunyikan balasan" : `${effectiveRepliesCount} balasan`}
                </span>
              </button>

              {repliesExpanded ? (
                <>
                  <span aria-hidden="true">·</span>
                  <Link
                    to={readOnly ? "/t/$id" : "/dashboard/thread/$id"}
                    params={{ id: post.targetPostId }}
                    className="font-semibold text-foreground hover:underline"
                  >
                    Buka utas penuh
                  </Link>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {/* Inline Expanded Replies WITH Connected Vertical Thread Lines */}
      {repliesExpanded && allowInlineReplies && !focal ? (
        <div className="mt-1 space-y-0" aria-label="Balasan utas terhubung">
          {loadingReplies ? (
            <div className="grid grid-cols-[42px_minmax(0,1fr)] gap-3 pt-2">
              <div className="flex flex-col items-center">
                <span className="h-6 w-[2px] rounded-full bg-border" aria-hidden="true" />
              </div>
              <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
                <MetaSpinnerIcon className="size-3.5 animate-spin" aria-hidden="true" />
                <span>Memuat balasan...</span>
              </div>
            </div>
          ) : (
            <>
              {inlineReplies.map((reply, rIdx) => {
                const isLastReply = rIdx === inlineReplies.length - 1;
                const keepRailDown = !isLastReply || !readOnly;
                return (
                  <div key={reply.id} className="grid grid-cols-[42px_minmax(0,1fr)] gap-3 pt-1">
                    {/* Continuous vertical thread connector line linking parent -> each reply */}
                    <div className="flex flex-col items-center">
                      <span
                        className="-mt-1 mb-1 h-2.5 w-[2px] rounded-full bg-border"
                        aria-hidden="true"
                      />
                      <AuthorAvatar
                        displayName={reply.author.displayName}
                        avatarUrl={reply.author.avatarUrl}
                        size="sm"
                      />
                      {keepRailDown ? (
                        <span
                          className="mt-1.5 min-h-4 w-[2px] flex-1 rounded-full bg-border/85"
                          aria-hidden="true"
                        />
                      ) : null}
                    </div>

                    <div className="min-w-0 pb-2.5 pt-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link
                          to="/u/$handle"
                          params={{ handle: reply.author.handle }}
                          className="text-xs font-bold text-foreground hover:underline"
                        >
                          {reply.author.handle}
                        </Link>
                        <SocialVerificationBadge
                          tier={reply.author.verificationTier}
                          label={reply.author.verificationLabel}
                          size="xs"
                        />
                        {reply.author.verifiedStore &&
                          (!reply.author.verificationTier ||
                            reply.author.verificationTier === "none") ? (
                          <MetaSealCheckIcon
                            className="size-3.5 text-accent"
                            aria-label="Toko terverifikasi"
                          />
                        ) : null}
                        {reply.isVerifiedBuyer ? (
                          <span className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-[#3B6300] dark:text-[#C6F432]">
                            <MetaShieldIcon active className="size-3" aria-hidden="true" />
                            Pembeli
                          </span>
                        ) : null}
                        <span className="text-[11px] text-muted-foreground">
                          {formatRelativeThreadTime(reply.createdAt)}
                        </span>
                      </div>

                      {reply.body ? (
                        <p className="mt-0.5 whitespace-pre-line break-words text-[13.5px] leading-relaxed text-foreground/95">
                          {reply.body}
                        </p>
                      ) : null}

                      {reply.attachedCommerce ? (
                        <div className="mt-1.5">
                          <ThreadCommerceCard
                            item={reply.attachedCommerce}
                            compact
                            readOnly={readOnly}
                          />
                        </div>
                      ) : null}

                      {!readOnly ? (
                        <div className="mt-1 flex items-center gap-3 text-[11px] text-muted-foreground">
                          <button
                            type="button"
                            onClick={() => {
                              setInlineReplies((prev) =>
                                prev.map((r) =>
                                  r.id === reply.id
                                    ? {
                                      ...r,
                                      viewerLiked: !r.viewerLiked,
                                      likesCount: Math.max(
                                        0,
                                        r.likesCount + (r.viewerLiked ? -1 : 1),
                                      ),
                                    }
                                    : r,
                                ),
                              );
                              actions.onLike(reply);
                            }}
                            className={cn(
                              "inline-flex items-center gap-1 font-medium hover:text-foreground",
                              reply.viewerLiked && "text-rose-600 dark:text-rose-400",
                            )}
                          >
                            <MetaHeartIcon
                              active={reply.viewerLiked}
                              className="size-3.5"
                              aria-hidden="true"
                            />
                            {reply.likesCount > 0 ? (
                              <span className="tabular-nums">{reply.likesCount}</span>
                            ) : (
                              <span>Suka</span>
                            )}
                          </button>
                          <Link
                            to="/dashboard/thread/$id"
                            params={{ id: reply.targetPostId }}
                            className="hover:text-foreground hover:underline"
                          >
                            Balas
                          </Link>
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })}

              {/* Inline quick-reply input at the bottom of the connected rail */}
              {!readOnly ? (
                <form
                  onSubmit={(e) => void submitInlineReply(e)}
                  className="grid grid-cols-[42px_minmax(0,1fr)] items-center gap-3 pt-1"
                >
                  <div className="flex flex-col items-center">
                    <span
                      className="-mt-1 mb-1 h-2 w-[2px] rounded-full bg-border"
                      aria-hidden="true"
                    />
                    <AuthorAvatar
                      displayName={viewer?.displayName ?? "Anda"}
                      avatarUrl={viewer?.avatarUrl ?? null}
                      size="sm"
                    />
                  </div>
                  <div className="flex min-w-0 items-center gap-1.5 rounded-full border border-border/80 bg-surface/85 py-1 pl-4 pr-1 focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/35">
                    <input
                      type="text"
                      value={inlineDraft}
                      maxLength={500}
                      onChange={(e) => setInlineDraft(e.target.value)}
                      placeholder={
                        post.autoDm
                          ? `Ketik "${post.autoDm.keyword}" untuk Auto-DM atau tulis balasan...`
                          : `Balas @${post.author.handle}...`
                      }
                      aria-label={`Tulis balasan cepat untuk @${post.author.handle}`}
                      className="h-8 min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
                    />
                    <button
                      type="submit"
                      disabled={!inlineDraft.trim() || sendingInline}
                      className="ios-press inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-primary px-3.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-95 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {sendingInline ? (
                        <MetaSpinnerIcon className="size-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <span>Kirim</span>
                      )}
                    </button>
                  </div>
                </form>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {/* Konfirmasi hapus utas aksesibel (autoFocus pada tombol aman Batal) */}
      <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <AlertDialogContent className="max-w-[380px] rounded-2xl border border-border/80 bg-card p-5 shadow-[var(--elev-3)]">
          <AlertDialogHeader className="space-y-2 text-left">
            <span className="grid size-10 place-items-center rounded-xl border border-destructive/20 bg-destructive/10 text-destructive">
              <MetaTrashIcon active className="size-4" aria-hidden="true" />
            </span>
            <AlertDialogTitle className="font-display text-[16px] font-bold tracking-[-0.02em] text-foreground">
              Hapus utas ini?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs leading-relaxed text-muted-foreground">
              Utas beserta seluruh lampirannya akan dihapus permanen dari linimasa Teras.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-2 grid grid-cols-2 gap-2 sm:space-x-0">
            <AlertDialogCancel
              autoFocus
              className="mt-0 min-h-10 rounded-xl border-border/80 bg-surface/65 text-xs font-semibold text-foreground hover:bg-surface"
            >
              Batal
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => actions.onDelete(post.id)}
              className="min-h-10 rounded-xl bg-destructive text-xs font-semibold text-destructive-foreground hover:bg-destructive/90"
            >
              Hapus utas
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
});
