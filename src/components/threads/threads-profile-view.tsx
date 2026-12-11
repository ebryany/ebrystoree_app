import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { motion, useReducedMotion } from "motion/react";
import {
  AtSign,
  BadgeCheck,
  Bookmark,
  Check,
  ChevronRight,
  Copy,
  ImagePlus,
  Loader2,
  MessageCircle,
  Package,
  Pencil,
  Plus,
  Settings,
  Share2,
  Store,
} from "lucide-react";
import { toast } from "sonner";

import { TopupBottomSheet } from "@/components/ebry/topup-sheet-dialog";
import { pushSocialToast } from "./social-toast";
import { TerasReelsIcon, TerasStoryRing } from "./teras-brand";
import { TerasStoryComposer } from "./teras-story-composer";
import { TerasStoryViewer } from "./teras-story-viewer";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { formatRupiah } from "@/lib/format";
import { listCreatorActiveStories } from "@/lib/social-stories.functions";
import type { StoryGroup } from "@/lib/social-stories.shared";
import {
  dispatchThreadsRepliesResync,
  dispatchThreadsReplyLive,
  doesRealtimeEventMatchPostIds,
  readThreadRealtimeSignal,
  THREADS_REALTIME_SIGNALS,
} from "@/lib/social-threads-realtime";
import { createProductInquiry, findMyStoreThread } from "@/lib/inquiries.functions";
import { getCustomerSummary, getMyCredit } from "@/lib/orders.functions";
import {
  deleteThreadPost,
  listThreadsFeed,
  reportThreadPost,
  toggleThreadBookmark,
  toggleThreadLike,
  toggleThreadRepost,
  toggleUserFollow,
} from "@/lib/social-threads.functions";
import type {
  AttachedCommerceItem,
  SocialAuthor,
  SocialMediaItem,
  ThreadPostItem,
  ThreadReportReason,
} from "@/lib/social-threads.shared";
import { cn, isRenderableImageUrl } from "@/lib/utils";
import { AuthorAvatar, ThreadCard, type ThreadCardActions } from "./thread-card";
import { ThreadComposerModal } from "./thread-composer";
import { ThreadCommerceCard } from "./thread-commerce-card";
import { ThreadImageLightbox } from "./thread-lightbox";
import { ThreadShareModal } from "./thread-share-card";
import { SocialCustomBadgeChips, SocialVerificationBadge } from "./social-verification-badge";
import { SocialVerificationRequestDialog } from "./social-verification-request-dialog";

type ProfileTab = "threads" | "replies" | "reels" | "catalog" | "bookmarks";

/**
 * Editorial Meta Threads Profile View shared between:
 * - `/dashboard/profil` (logged-in user's own profile with Edit Profil, Wallet/Orders summary, Bookmarks, Compose)
 * - `/u/$handle` (public creator Link-in-Bio + Storefront + Threads + Reels)
 */
export function ThreadsProfileView({
  creator,
  threads,
  replies,
  reels,
  products,
  services,
  isAuthenticated,
  onRefresh,
  fullWidth = false,
  topBar,
}: {
  creator: SocialAuthor;
  threads: ThreadPostItem[];
  replies: ThreadPostItem[];
  reels: ThreadPostItem[];
  products: AttachedCommerceItem[];
  services: AttachedCommerceItem[];
  isAuthenticated: boolean;
  onRefresh?: () => void;
  fullWidth?: boolean;
  topBar?: ReactNode;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const reducedMotion = useReducedMotion();

  const [tab, setTab] = useState<ProfileTab>("threads");
  const [isFollowed, setIsFollowed] = useState(creator.isFollowedByMe);
  const [followersCount, setFollowersCount] = useState(creator.followersCount);
  const [storyViewerOpen, setStoryViewerOpen] = useState(false);
  const [storyComposerOpen, setStoryComposerOpen] = useState(false);
  const [seenStoryIds, setSeenStoryIds] = useState<Set<string>>(() => new Set());
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [topupOpen, setTopupOpen] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [replyTarget, setReplyTarget] = useState<ThreadPostItem | null>(null);
  const [quoteTarget, setQuoteTarget] = useState<ThreadPostItem | null>(null);
  const [sharePost, setSharePost] = useState<ThreadPostItem | null>(null);
  const [lightbox, setLightbox] = useState<{ items: SocialMediaItem[]; index: number } | null>(
    null,
  );
  const [openingChat, setOpeningChat] = useState(false);
  const [copiedBio, setCopiedBio] = useState(false);

  useEffect(() => {
    setIsFollowed(creator.isFollowedByMe);
    setFollowersCount(creator.followersCount);
  }, [creator.isFollowedByMe, creator.followersCount]);

  const profilePostIdsRef = useRef<Set<string>>(new Set());
  const profileSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listFeedFn = useServerFn(listThreadsFeed);
  const bookmarksQ = useQuery({
    queryKey: ["threads-profile-bookmarks"],
    queryFn: () => listFeedFn({ data: { tab: "bookmarks" } }),
    enabled: creator.isSelf && isAuthenticated && tab === "bookmarks",
  });

  useEffect(() => {
    const ids = new Set<string>();
    for (const list of [threads, replies, reels, bookmarksQ.data?.items ?? []]) {
      for (const item of list) {
        ids.add(item.id);
        ids.add(item.targetPostId);
        if (item.quotedPost) ids.add(item.quotedPost.id);
      }
    }
    profilePostIdsRef.current = ids;
  }, [threads, replies, reels, bookmarksQ.data?.items]);

  useEffect(() => {
    return () => {
      if (profileSyncTimerRef.current) clearTimeout(profileSyncTimerRef.current);
    };
  }, []);

  const scheduleProfileRefresh = () => {
    if (profileSyncTimerRef.current) clearTimeout(profileSyncTimerRef.current);
    profileSyncTimerRef.current = setTimeout(() => {
      profileSyncTimerRef.current = null;
      if (creator.isSelf) {
        void queryClient.invalidateQueries({ queryKey: ["threads-profile-bookmarks"] });
      }
      onRefresh?.();
    }, 380);
  };

  useRealtimeRefresh({
    channel: `threads-profile-${creator.id}`,
    tables: ["social_posts", "social_profiles", "social_stories", THREADS_REALTIME_SIGNALS],
    keys: [],
    enabled: isAuthenticated,
    debounceMs: 350,
    resyncOnJoin: true,
    onResync: () => {
      scheduleProfileRefresh();
      dispatchThreadsRepliesResync();
      void queryClient.invalidateQueries({ queryKey: ["creator-stories", creator.id] });
    },
    onEvent: (payload) => {
      const table = payload.table ?? "social_posts";

      if (table === "social_stories") {
        const row = payload.new ?? payload.old;
        if (!row || row.author_id === creator.id) {
          void queryClient.invalidateQueries({ queryKey: ["creator-stories", creator.id] });
        }
        return;
      }

      if (table === "social_profiles" && payload.eventType === "UPDATE" && payload.new) {
        if (payload.new.user_id === creator.id) {
          if (typeof payload.new.followers_count === "number") {
            setFollowersCount(Math.max(0, payload.new.followers_count));
          }
          scheduleProfileRefresh();
        }
        return;
      }

      if (table === "social_posts") {
        const row = payload.new ?? payload.old;
        if (
          row &&
          (row.author_id === creator.id ||
            doesRealtimeEventMatchPostIds(table, row, profilePostIdsRef.current))
        ) {
          scheduleProfileRefresh();
          if (
            payload.eventType === "INSERT" &&
            typeof row.parent_id === "string" &&
            typeof row.id === "string"
          ) {
            dispatchThreadsReplyLive({
              parentId: row.parent_id,
              postId: row.id,
              rootId: typeof row.root_id === "string" ? row.root_id : null,
              authorId: typeof row.author_id === "string" ? row.author_id : null,
            });
          }
        }
        return;
      }

      if (table === THREADS_REALTIME_SIGNALS) {
        const signal = readThreadRealtimeSignal(payload.new);
        if (!signal) return;
        if (signal.kind === "deleted") {
          scheduleProfileRefresh();
          dispatchThreadsRepliesResync();
          return;
        }
        if (
          profilePostIdsRef.current.has(signal.postId) ||
          (signal.parentId && profilePostIdsRef.current.has(signal.parentId))
        ) {
          scheduleProfileRefresh();
        }
        if (signal.parentId) dispatchThreadsRepliesResync(signal.parentId);
      }
    },
  });

  const likeFn = useServerFn(toggleThreadLike);
  const repostFn = useServerFn(toggleThreadRepost);
  const bookmarkFn = useServerFn(toggleThreadBookmark);
  const followFn = useServerFn(toggleUserFollow);
  const deleteFn = useServerFn(deleteThreadPost);
  const reportFn = useServerFn(reportThreadPost);
  const findThreadFn = useServerFn(findMyStoreThread);
  const createInquiryFn = useServerFn(createProductInquiry);
  const fetchCredit = useServerFn(getMyCredit);
  const fetchSummary = useServerFn(getCustomerSummary);
  const fetchCreatorStories = useServerFn(listCreatorActiveStories);

  const creatorStoriesQ = useQuery({
    queryKey: ["creator-stories", creator.id],
    queryFn: () => fetchCreatorStories({ data: { authorId: creator.id } }),
    staleTime: 45_000,
  });

  const creatorStoryGroup: StoryGroup | null = (() => {
    const raw = creatorStoriesQ.data?.group ?? null;
    if (!raw) return null;
    const stories = raw.stories.map((s) =>
      seenStoryIds.has(s.id) ? { ...s, viewerSeen: true } : s,
    );
    return {
      ...raw,
      stories,
      unseenCount: stories.filter((s) => !s.viewerSeen).length,
    };
  })();

  const creditQ = useQuery({
    queryKey: ["my-credit"],
    queryFn: () => fetchCredit({}),
    enabled: creator.isSelf && isAuthenticated,
    staleTime: 60_000,
  });
  const summaryQ = useQuery({
    queryKey: ["customer-summary"],
    queryFn: () => fetchSummary({}),
    enabled: creator.isSelf && isAuthenticated,
    staleTime: 60_000,
  });

  async function handleFollowToggle() {
    if (!isAuthenticated) {
      void navigate({ to: "/auth" });
      return;
    }
    const next = !isFollowed;
    setIsFollowed(next);
    setFollowersCount((c) => Math.max(0, c + (next ? 1 : -1)));
    const res = await followFn({ data: { targetUserId: creator.id } });
    if (!res.ok) {
      setIsFollowed(!next);
      setFollowersCount(creator.followersCount);
      toast.error(res.error);
      return;
    }
    pushSocialToast({
      id: `follow:${creator.id}`,
      kind: res.following ? "follow" : "unfollow",
      message: res.following
        ? `Mengikuti @${creator.handle}`
        : `Berhenti mengikuti @${creator.handle}`,
      actorName: creator.displayName,
      actorHandle: creator.handle,
      actorAvatarUrl: creator.avatarUrl,
      action: {
        label: "Urungkan",
        onClick: () => {
          void handleFollowToggle();
        },
      },
    });
    onRefresh?.();
  }

  async function handleChatCreator() {
    if (!isAuthenticated) {
      void navigate({ to: "/auth" });
      return;
    }
    if (!creator.verifiedStore) {
      pushSocialToast({
        kind: "info",
        message: "Kreator ini belum membuka toko di Ebrystore",
      });
      return;
    }
    if (openingChat) return;
    setOpeningChat(true);
    try {
      const existing = await findThreadFn({ data: { storeId: creator.verifiedStore.id } });
      if (existing.id) {
        void navigate({ to: "/dashboard/chat/$id", params: { id: existing.id } });
        return;
      }
      const created = await createInquiryFn({
        data: {
          storeId: creator.verifiedStore.id,
          subject: `Halo @${creator.handle}`,
          body: `Halo ${creator.verifiedStore.name}, saya mengunjungi profil Teras Anda di Ebrystore dan ingin bertanya.`,
        },
      });
      if (!created.ok) {
        toast.error(created.error);
        return;
      }
      void navigate({ to: "/dashboard/chat/$id", params: { id: created.id } });
    } catch {
      toast.error("Gagal membuka percakapan.");
    } finally {
      setOpeningChat(false);
    }
  }

  function handleShareProfile() {
    const url = `${window.location.origin}/u/${creator.handle}`;
    void navigator.clipboard?.writeText(url);
    setCopiedBio(true);
    pushSocialToast({
      id: `copy-bio:${creator.handle}`,
      kind: "copy",
      message: `Tautan /u/${creator.handle} disalin`,
    });
    window.setTimeout(() => setCopiedBio(false), 1800);
  }

  const actions: ThreadCardActions = useMemo(
    () => ({
      onLike: (p) => {
        if (!isAuthenticated) {
          void navigate({ to: "/auth" });
          return;
        }
        void likeFn({ data: { postId: p.targetPostId } }).then(() => onRefresh?.());
      },
      onReply: (p) => {
        if (!isAuthenticated) {
          void navigate({ to: "/auth" });
          return;
        }
        setQuoteTarget(null);
        setReplyTarget(p);
        setComposeOpen(true);
      },
      onRepost: (p) => {
        if (!isAuthenticated) return;
        void repostFn({ data: { postId: p.targetPostId } }).then((res) => {
          if (res.ok) {
            pushSocialToast({
              id: `repost:${p.targetPostId}`,
              kind: res.reposted ? "repost" : "unrepost",
              message: res.reposted ? "Diposting ulang" : "Posting ulang dibatalkan",
            });
          }
          onRefresh?.();
        });
      },
      onQuote: (p) => {
        if (!isAuthenticated) return;
        setReplyTarget(null);
        setQuoteTarget(p);
        setComposeOpen(true);
      },
      onBookmark: (p) => {
        if (!isAuthenticated) return;
        void bookmarkFn({ data: { postId: p.targetPostId } }).then((res) => {
          if (res.ok) {
            pushSocialToast({
              id: `bookmark:${p.targetPostId}`,
              kind: res.bookmarked ? "bookmark" : "unbookmark",
              message: res.bookmarked ? "Utas disimpan" : "Dihapus dari tersimpan",
            });
          }
          void queryClient.invalidateQueries({ queryKey: ["threads-profile-bookmarks"] });
          onRefresh?.();
        });
      },
      onFollow: (uid) => {
        if (!isAuthenticated) return;
        void followFn({ data: { targetUserId: uid } }).then((res) => {
          if (res.ok) {
            pushSocialToast({
              id: `follow:${uid}`,
              kind: res.following ? "follow" : "unfollow",
              message: res.following ? "Mengikuti akun ini" : "Berhenti mengikuti",
            });
          }
          onRefresh?.();
        });
      },
      onDelete: (pid) => {
        if (!isAuthenticated) return;
        void deleteFn({ data: { postId: pid } }).then((res) => {
          if (res.ok) {
            pushSocialToast({ id: `delete:${pid}`, kind: "delete", message: "Utas dihapus" });
          }
          onRefresh?.();
        });
      },
      onReport: (pid: string, reason: ThreadReportReason) => {
        void reportFn({ data: { postId: pid, reason, details: "" } }).then((res) => {
          if (res.ok) {
            pushSocialToast({ id: `report:${pid}`, kind: "report", message: "Laporan diterima" });
          }
        });
      },
      onOpenLightbox: (items, index) => setLightbox({ items, index }),
      onShare: (p) => setSharePost(p),
      onReplyCreated: () => onRefresh?.(),
    }),
    [
      bookmarkFn,
      deleteFn,
      followFn,
      isAuthenticated,
      likeFn,
      navigate,
      onRefresh,
      queryClient,
      reportFn,
      repostFn,
    ],
  );

  const [failedBanner, setFailedBanner] = useState<string | null>(null);
  const banner =
    isRenderableImageUrl(creator.bannerUrl) && failedBanner !== creator.bannerUrl
      ? creator.bannerUrl
      : null;
  const catalogCount = products.length + services.length;

  const tabs: Array<{ id: ProfileTab; label: string }> = creator.isSelf
    ? [
        { id: "threads", label: "Kiriman" },
        { id: "replies", label: "Balasan" },
        { id: "reels", label: "Reels" },
        ...(catalogCount > 0 ? [{ id: "catalog" as const, label: "Etalase" }] : []),
        { id: "bookmarks", label: "Tersimpan" },
      ]
    : [
        { id: "threads", label: "Kiriman" },
        { id: "replies", label: "Balasan" },
        { id: "reels", label: "Reels" },
        { id: "catalog", label: `Etalase${catalogCount > 0 ? ` (${catalogCount})` : ""}` },
      ];

  // Selection by activation untuk tab profil (modern-web-guidance: tabs)
  const handleProfileTabKeyDown = useCallback((e: KeyboardEvent<HTMLElement>) => {
    const tabEls = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    if (!tabEls.length) return;
    const focusedIdx = tabEls.findIndex((el) => el === document.activeElement);
    const activeIdx = tabEls.findIndex((el) => el.getAttribute("aria-selected") === "true");
    const baseIdx = focusedIdx >= 0 ? focusedIdx : Math.max(0, activeIdx);
    let next = -1;
    if (e.key === "ArrowRight") next = (baseIdx + 1) % tabEls.length;
    else if (e.key === "ArrowLeft") next = (baseIdx - 1 + tabEls.length) % tabEls.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabEls.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const target = tabEls[next];
    target?.focus();
    target?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
      container: "nearest",
    } as ScrollIntoViewOptions);
  }, []);

  const isVerifiedTier = Boolean(creator.verificationTier && creator.verificationTier !== "none");
  const awaitingOrders = summaryQ.data?.awaitingPayment ?? 0;
  const activeOrders = summaryQ.data?.activeOrders ?? 0;
  const pendingOrderDisplay = awaitingOrders > 0 ? awaitingOrders : activeOrders;

  function openInlineProfileEditor() {
    void navigate({ to: "/dashboard/pengaturan", search: { edit: "profil" } });
  }

  const avatarNode = creator.isSelf ? (
    creatorStoryGroup ? (
      <div className={cn("relative shrink-0 rounded-full", banner && "z-10 ring-4 ring-card")}>
        <button
          type="button"
          onClick={() => setStoryViewerOpen(true)}
          aria-label={`Tonton Story aktif Anda (${creatorStoryGroup.totalCount} slide)`}
          className="ios-press block rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <TerasStoryRing
            segments={creatorStoryGroup.totalCount}
            unseenCount={creatorStoryGroup.totalCount}
            promo={creatorStoryGroup.hasPromoHighlight}
            size={88}
            strokeWidth={3}
          >
            <AuthorAvatar
              displayName={creator.displayName}
              avatarUrl={creator.avatarUrl}
              size="profile"
            />
          </TerasStoryRing>
        </button>
        <button
          type="button"
          aria-label="Edit foto profil"
          onClick={openInlineProfileEditor}
          className="ios-press absolute -bottom-0.5 -right-0.5 z-20 grid size-7 place-items-center rounded-full border-2 border-card bg-primary text-primary-foreground shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Pencil className="size-3.5" aria-hidden="true" />
        </button>
      </div>
    ) : (
      <button
        type="button"
        aria-label="Edit foto profil"
        className={cn(
          "ios-press relative shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          banner && "z-10 ring-4 ring-card",
        )}
        onClick={openInlineProfileEditor}
      >
        <AuthorAvatar
          authorId={creator.id}
          displayName={creator.displayName}
          avatarUrl={creator.avatarUrl}
          size="profile"
        />
        <span className="absolute -bottom-0.5 -right-0.5 grid size-6 place-items-center rounded-full border-2 border-card bg-primary text-primary-foreground shadow-xs sm:size-7">
          <Pencil className="size-3 sm:size-3.5" aria-hidden="true" />
        </span>
      </button>
    )
  ) : creatorStoryGroup ? (
    <button
      type="button"
      onClick={() => setStoryViewerOpen(true)}
      aria-label={`Tonton Story ${creator.displayName} (${creatorStoryGroup.totalCount} slide)`}
      className={cn(
        "ios-press relative shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        banner && "z-10 ring-4 ring-card",
      )}
    >
      <TerasStoryRing
        segments={creatorStoryGroup.totalCount}
        unseenCount={creatorStoryGroup.unseenCount}
        promo={creatorStoryGroup.hasPromoHighlight}
        size={88}
        strokeWidth={3}
      >
        <AuthorAvatar
          displayName={creator.displayName}
          avatarUrl={creator.avatarUrl}
          size="profile"
        />
      </TerasStoryRing>
    </button>
  ) : (
    <span
      className={cn(
        "relative shrink-0 rounded-full",
        banner && "z-10 ring-4 ring-card",
      )}
    >
      <AuthorAvatar
        authorId={creator.id}
        displayName={creator.displayName}
        avatarUrl={creator.avatarUrl}
        size="profile"
      />
    </span>
  );

  const identityLockup = (
    <div className="min-w-0 flex-1 pt-0.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <h1 className="break-words font-display text-[23px] font-bold leading-[1.18] tracking-[-0.03em] text-foreground [text-wrap:balance] sm:text-[26px]">
          {creator.displayName}
        </h1>
        {isVerifiedTier ? (
          creator.isSelf ? (
            <button
              type="button"
              onClick={() => setVerifyOpen(true)}
              aria-label="Status verifikasi akun"
              title="Lihat status verifikasi akun"
              className="ios-press inline-flex size-7 items-center justify-center rounded-full transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <SocialVerificationBadge
                tier={creator.verificationTier}
                label={creator.verificationLabel}
                size="lg"
              />
            </button>
          ) : (
            <SocialVerificationBadge
              tier={creator.verificationTier}
              label={creator.verificationLabel}
              size="lg"
            />
          )
        ) : creator.verifiedStore ? (
          <BadgeCheck
            className="size-5 shrink-0 text-primary"
            aria-label="Kreator dan toko terverifikasi"
          />
        ) : null}
      </div>

      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        <span className="max-w-full truncate text-[14px] font-medium text-muted-foreground">
          @{creator.handle}
        </span>
        <span className="inline-flex items-center rounded-md border border-border/75 bg-surface px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground">
          teras
        </span>
        {creator.isSelf && !isVerifiedTier ? (
          <button
            type="button"
            onClick={() => setVerifyOpen(true)}
            aria-label="Ajukan verifikasi akun"
            className="ios-press inline-flex items-center gap-1 rounded-md border border-border/80 bg-card px-2 py-0.5 text-[11px] font-semibold text-foreground/85 transition-colors hover:border-primary/40 hover:bg-surface hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <BadgeCheck className="size-3 shrink-0 text-primary" aria-hidden="true" />
            <span>Verifikasi</span>
          </button>
        ) : null}
      </div>

      {creator.verificationTier === "ebrystore_official" ||
      creator.verificationTier === "official_brand" ? (
        <div className="mt-2">
          <SocialVerificationBadge
            tier={creator.verificationTier}
            label={creator.verificationLabel}
            size="xs"
            showLabel
          />
        </div>
      ) : null}
      <SocialCustomBadgeChips badges={creator.customBadges} className="mt-2" />
    </div>
  );

  return (
    <div
      className={cn(
        "min-w-0 w-full",
        creator.isSelf || fullWidth ? "flex-1" : "mx-auto max-w-[720px]",
      )}
    >
      {/* Kolom profil SaaS selaras dengan Beranda & Notifikasi */}
      <div
        className={cn(
          "threads-stage-column teras-center-stage min-h-[calc(100dvh-5rem)] overflow-hidden md:min-h-[calc(100dvh-6rem)] md:rounded-2xl md:border md:border-border/80",
          !creator.isSelf && !fullWidth && "border-y border-border/80",
        )}
      >
        {topBar}
        {/* Banner opsional: hanya muncul bila user mengunggah banner (hilangkan kotak wash kosong) */}
        {banner ? (
          <div className="relative h-32 w-full overflow-hidden border-b border-border/55 bg-surface sm:h-44">
            <img
              src={banner}
              alt=""
              className="block size-full object-cover object-center"
              referrerPolicy="no-referrer"
              onError={() => setFailedBanner(banner)}
            />
            {creator.isSelf ? (
              <button
                type="button"
                onClick={openInlineProfileEditor}
                className="ios-press absolute right-3 top-3 inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-black/60 px-3 text-xs font-semibold text-white transition-colors hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <ImagePlus className="size-3.5" aria-hidden="true" />
                <span>Ganti banner</span>
              </button>
            ) : null}
          </div>
        ) : null}

        {/* Header Profil Editorial (Meta Threads signature split di desktop & mobile Android) */}
        <header className="px-4 pb-5 sm:px-6">
          {banner ? (
            <>
              <div className="-mt-10 flex items-end justify-between gap-4 sm:-mt-11">
                {avatarNode}
              </div>
              <div className="mt-3.5">{identityLockup}</div>
            </>
          ) : (
            <div className="flex items-start justify-between gap-4 pt-5 sm:pt-6">
              {identityLockup}
              {avatarNode}
            </div>
          )}

          {/* Bio */}
          {creator.bio ? (
            <p className="mt-3.5 whitespace-pre-line text-[15px] leading-[1.48] text-foreground/95 [text-wrap:pretty]">
              {creator.bio}
            </p>
          ) : creator.isSelf ? (
            <button
              type="button"
              onClick={openInlineProfileEditor}
              className="mt-3 inline-flex min-h-9 items-center rounded-lg text-left text-[14px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              + Tambahkan bio singkat profil Anda
            </button>
          ) : null}

          {/* Statistik kiriman, pengikut, & tautan toko */}
          <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] text-muted-foreground">
            <span className="tabular-nums">
              <strong className="font-semibold text-foreground">{threads.length}</strong> kiriman
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              <strong className="font-semibold text-foreground">{followersCount}</strong> pengikut
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              <strong className="font-semibold text-foreground">{creator.followingCount}</strong>{" "}
              mengikuti
            </span>
            {creator.verifiedStore ? (
              <>
                <span aria-hidden="true">·</span>
                <Link
                  to="/toko/$slug"
                  params={{ slug: creator.verifiedStore.slug }}
                  className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                >
                  <Store className="size-3.5" aria-hidden="true" />
                  <span>{creator.verifiedStore.name}</span>
                </Link>
              </>
            ) : null}
          </div>

          {/* Baris Aksi Utama (Edit profil + Bagikan profil + Pengaturan / Ikuti + Chat Toko + Bagikan) */}
          <div
            className={cn(
              "mt-4 grid gap-2",
              creator.isSelf || creator.verifiedStore
                ? "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
                : "grid-cols-2 gap-2.5",
            )}
          >
            {creator.isSelf ? (
              <>
                <button
                  type="button"
                  onClick={openInlineProfileEditor}
                  className="ios-press inline-flex min-h-10 items-center justify-center whitespace-nowrap rounded-xl border border-border/80 bg-surface/65 px-2.5 text-[13px] font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-3.5 sm:text-[13.5px]"
                >
                  Edit profil
                </button>
                <button
                  type="button"
                  onClick={handleShareProfile}
                  className="ios-press inline-flex min-h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-border/80 bg-surface/65 px-2.5 text-[13px] font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-3.5 sm:text-[13.5px]"
                >
                  {copiedBio ? (
                    <>
                      <Check className="size-4 text-primary" aria-hidden="true" />
                      <span>Tersalin</span>
                    </>
                  ) : (
                    <>
                      <Share2 className="size-4" aria-hidden="true" />
                      <span>Bagikan profil</span>
                    </>
                  )}
                </button>
                <Link
                  to="/dashboard/pengaturan"
                  aria-label="Pengaturan akun"
                  title="Pengaturan akun"
                  className="ios-press grid size-10 shrink-0 place-items-center rounded-xl border border-border/80 bg-surface/65 text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Settings className="size-[18px]" aria-hidden="true" />
                </Link>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void handleFollowToggle()}
                  className={cn(
                    "ios-press inline-flex min-h-10 items-center justify-center rounded-xl px-4 text-[13.5px] font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isFollowed
                      ? "border border-border/80 bg-surface/65 text-foreground hover:bg-surface"
                      : "bg-primary text-primary-foreground hover:opacity-92",
                  )}
                >
                  {isFollowed ? "Mengikuti" : "Ikuti"}
                </button>
                {creator.verifiedStore ? (
                  <>
                    <button
                      type="button"
                      disabled={openingChat}
                      onClick={() => void handleChatCreator()}
                      className="ios-press inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-border/80 bg-surface/65 px-4 text-[13.5px] font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                    >
                      {openingChat ? (
                        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <MessageCircle className="size-4 text-primary" aria-hidden="true" />
                      )}
                      <span>Chat Toko</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleShareProfile}
                      aria-label={`Salin tautan profil @${creator.handle}`}
                      title={`Salin tautan /u/${creator.handle}`}
                      className="ios-press grid size-10 shrink-0 place-items-center rounded-xl border border-border/80 bg-surface/65 text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {copiedBio ? (
                        <Check className="size-[18px] text-primary" aria-hidden="true" />
                      ) : (
                        <Share2 className="size-[18px]" aria-hidden="true" />
                      )}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={handleShareProfile}
                    className="ios-press inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-border/80 bg-surface/65 px-4 text-[13.5px] font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {copiedBio ? (
                      <>
                        <Check className="size-4 text-primary" aria-hidden="true" />
                        <span>Tersalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="size-4" aria-hidden="true" />
                        <span>Salin Bio</span>
                      </>
                    )}
                  </button>
                )}
              </>
            )}
          </div>

          {/* Strip 3-kolom ringkas untuk Android Mobile & Tablet (< xl, tanpa pil scroll terpotong) */}
          {creator.isSelf && isAuthenticated ? (
            <div className="mt-4 overflow-hidden rounded-xl border border-border/80 bg-surface/45 xl:hidden">
              <div className="grid grid-cols-3 divide-x divide-border/70">
                <button
                  type="button"
                  onClick={() => setTopupOpen(true)}
                  className="ios-press flex min-h-[56px] min-w-0 flex-col items-start justify-center px-3 py-2 text-left transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span className="flex w-full items-center justify-between text-[11px] font-medium text-muted-foreground">
                    <span>Saldo</span>
                    <span className="font-semibold text-primary">+ Top up</span>
                  </span>
                  <span className="mt-0.5 w-full truncate font-display text-[13.5px] font-bold tabular-nums text-foreground">
                    {formatRupiah(creditQ.data?.balance ?? 0)}
                  </span>
                </button>

                <Link
                  to="/dashboard/pesanan"
                  search={{ filter: awaitingOrders > 0 ? "unpaid" : "all" }}
                  className="ios-press flex min-h-[56px] min-w-0 flex-col items-start justify-center px-3 py-2 transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span className="text-[11px] font-medium text-muted-foreground">
                    {awaitingOrders > 0 ? "Tagihan" : "Pesanan"}
                  </span>
                  <span className="mt-0.5 font-display text-[14px] font-bold tabular-nums text-foreground">
                    {pendingOrderDisplay}
                  </span>
                </Link>

                <Link
                  to="/dashboard/produk-saya"
                  className="ios-press flex min-h-[56px] min-w-0 flex-col items-start justify-center px-3 py-2 transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span className="text-[11px] font-medium text-muted-foreground">Produk</span>
                  <span className="mt-0.5 font-display text-[14px] font-bold tabular-nums text-foreground">
                    {summaryQ.data?.entitlements ?? 0}
                  </span>
                </Link>
              </div>

              <div className="grid grid-cols-2 divide-x divide-border/70 border-t border-border/70 bg-card/70">
                <Link
                  to="/terasppob"
                  className="flex min-h-10 items-center justify-between gap-2 px-3 text-xs font-semibold text-primary transition-colors hover:bg-surface/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span className="truncate">TerasPPOB 24 Jam</span>
                  <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />
                </Link>
                <Link
                  to="/seller"
                  className="flex min-h-10 items-center justify-between gap-2 px-3 text-xs font-semibold text-foreground transition-colors hover:bg-surface/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <Store className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                    <span className="truncate">
                      {creator.verifiedStore ? "Kelola toko" : "Buka toko"}
                    </span>
                  </span>
                  <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Link>
              </div>
            </div>
          ) : null}
        </header>

        {/* Flush editorial profile tabs (single-row scroll-safe + spring ink-teal underline + arrow keys) */}
        <div className="border-y border-border/75 bg-card">
          <nav
            role="tablist"
            aria-label="Tab profil Teras"
            onKeyDown={handleProfileTabKeyDown}
            className="flex min-w-0 max-w-full flex-nowrap items-stretch overflow-x-auto overscroll-x-contain [scroll-snap-type:inline_proximity] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {tabs.map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  onClick={(ev) => {
                    setTab(t.id);
                    ev.currentTarget.scrollIntoView({
                      block: "nearest",
                      inline: "nearest",
                      container: "nearest",
                    } as ScrollIntoViewOptions);
                  }}
                  className={cn(
                    "teras-tab-btn teras-tab-btn--motion relative inline-flex min-h-12 flex-1 shrink-0 snap-start items-center justify-center whitespace-nowrap px-3 text-center text-[13.5px] tracking-[-0.01em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    active
                      ? "font-semibold text-foreground"
                      : "font-medium text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span>{t.label}</span>
                  {active ? (
                    <motion.span
                      layoutId="teras-profile-active-tab-line"
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 460, damping: 36 }
                      }
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-primary forced-colors:hidden"
                    />
                  ) : null}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Quick Compose bar di tab Kiriman pemilik (selaras komposer terbuka Beranda) */}
        {creator.isSelf && tab === "threads" ? (
          <div className="flex items-center gap-3 border-b border-border/75 bg-card px-4 py-3.5 sm:px-5">
            <AuthorAvatar
              authorId={creator.id}
              displayName={creator.displayName}
              avatarUrl={creator.avatarUrl}
              size="md"
            />
            <button
              type="button"
              onClick={() => {
                setReplyTarget(null);
                setQuoteTarget(null);
                setComposeOpen(true);
              }}
              className="flex min-h-10 flex-1 items-center rounded-lg px-1 text-left text-[14.5px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Apa yang baru? Bagikan karya atau produk...
            </button>
            <button
              type="button"
              onClick={() => {
                setReplyTarget(null);
                setQuoteTarget(null);
                setComposeOpen(true);
              }}
              className="ios-press inline-flex h-9 shrink-0 items-center rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-92 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Posting
            </button>
          </div>
        ) : null}

        {/* Tab Contents */}
        {tab === "catalog" ? (
          <div className="space-y-3 p-4 sm:p-5">
            {catalogCount === 0 ? (
              <div className="space-y-2.5 py-14 text-center">
                <span className="mx-auto grid size-11 place-items-center rounded-xl border border-border bg-surface text-primary">
                  <Package className="size-5" aria-hidden="true" />
                </span>
                <p className="font-display text-sm font-bold text-foreground">Belum ada katalog</p>
                <p className="mx-auto max-w-xs text-xs leading-relaxed text-muted-foreground">
                  Produk digital dan jasa dari @{creator.handle} akan tampil di sini.
                </p>
              </div>
            ) : (
              <>
                {products.map((p) => (
                  <ThreadCommerceCard key={p.id} item={p} readOnly={!isAuthenticated} />
                ))}
                {services.map((s) => (
                  <ThreadCommerceCard key={s.id} item={s} readOnly={!isAuthenticated} />
                ))}
              </>
            )}
          </div>
        ) : tab === "reels" ? (
          reels.length === 0 ? (
            <div className="space-y-2.5 px-6 py-14 text-center">
              <span className="mx-auto grid size-11 place-items-center rounded-xl border border-border bg-surface text-primary">
                <TerasReelsIcon className="size-5" />
              </span>
              <p className="font-display text-sm font-bold text-foreground">Belum ada video Reels</p>
              <p className="mx-auto max-w-xs text-xs leading-relaxed text-muted-foreground">
                Video demo produk atau jasa pendek akan muncul di tab ini.
              </p>
            </div>
          ) : (
            <div>
              {reels.map((post) => (
                <ThreadCard
                  key={post.id}
                  post={post}
                  actions={actions}
                  viewer={creator.isSelf ? creator : null}
                  readOnly={!isAuthenticated}
                />
              ))}
            </div>
          )
        ) : tab === "replies" ? (
          replies.length === 0 ? (
            <div className="space-y-2.5 px-6 py-14 text-center">
              <span className="mx-auto grid size-11 place-items-center rounded-xl border border-border bg-surface text-primary">
                <MessageCircle className="size-5" aria-hidden="true" />
              </span>
              <p className="font-display text-sm font-bold text-foreground">Belum ada balasan</p>
              <p className="mx-auto max-w-xs text-xs leading-relaxed text-muted-foreground">
                Balasan yang dikirim pada utas orang lain akan tampil di sini.
              </p>
            </div>
          ) : (
            <div>
              {replies.map((post) => (
                <ThreadCard
                  key={post.id}
                  post={post}
                  actions={actions}
                  viewer={creator.isSelf ? creator : null}
                  readOnly={!isAuthenticated}
                  allowInlineReplies={false}
                />
              ))}
            </div>
          )
        ) : tab === "bookmarks" ? (
          bookmarksQ.isPending ? (
            <div className="flex items-center justify-center py-14 text-xs text-muted-foreground">
              <Loader2 className="mr-2 size-4 animate-spin text-primary" aria-hidden="true" />
              Memuat utas tersimpan...
            </div>
          ) : (bookmarksQ.data?.items?.length ?? 0) === 0 ? (
            <div className="space-y-2.5 px-6 py-14 text-center">
              <span className="mx-auto grid size-11 place-items-center rounded-xl border border-border bg-surface text-primary">
                <Bookmark className="size-5" aria-hidden="true" />
              </span>
              <p className="font-display text-sm font-bold text-foreground">
                Belum ada utas tersimpan
              </p>
              <p className="mx-auto max-w-xs text-xs leading-relaxed text-muted-foreground">
                Simpan utas atau referensi produk menarik untuk dibaca lagi nanti.
              </p>
            </div>
          ) : (
            <div>
              {(bookmarksQ.data?.items ?? []).map((post) => (
                <ThreadCard key={post.id} post={post} actions={actions} viewer={creator} />
              ))}
            </div>
          )
        ) : threads.length === 0 ? (
          <div className="space-y-2.5 px-6 py-14 text-center">
            <span className="mx-auto grid size-11 place-items-center rounded-xl border border-border bg-surface text-primary">
              <AtSign className="size-5" aria-hidden="true" />
            </span>
            <p className="font-display text-sm font-bold text-foreground">Belum ada kiriman</p>
            <p className="mx-auto max-w-xs text-xs leading-relaxed text-muted-foreground">
              {creator.isSelf
                ? "Bagikan pemikiran, ulasan, atau tautkan produk digital pertama Anda."
                : `@${creator.handle} belum menerbitkan kiriman.`}
            </p>
            {creator.isSelf ? (
              <button
                type="button"
                onClick={() => setComposeOpen(true)}
                className="ios-press mt-2 inline-flex min-h-10 items-center gap-1.5 rounded-control bg-primary px-5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-92 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Plus className="size-4" aria-hidden="true" />
                <span>Tulis kiriman pertama</span>
              </button>
            ) : null}
          </div>
        ) : (
          <div>
            {threads.map((post) => (
              <ThreadCard
                key={post.id}
                post={post}
                actions={actions}
                viewer={creator.isSelf ? creator : null}
                readOnly={!isAuthenticated}
              />
            ))}
          </div>
        )}
      </div>

      {/* Verification Request Dialog (own profile) */}
      {creator.isSelf ? (
        <SocialVerificationRequestDialog open={verifyOpen} onOpenChange={setVerifyOpen} />
      ) : null}

      {/* Topup Bottom Sheet (own profile) */}
      {creator.isSelf ? (
        <TopupBottomSheet
          open={topupOpen}
          onOpenChange={setTopupOpen}
          balance={creditQ.data?.balance ?? 0}
          onPaid={() => {
            void queryClient.invalidateQueries({ queryKey: ["my-credit"] });
          }}
        />
      ) : null}

      {/* Composer Modal */}
      {isAuthenticated ? (
        <ThreadComposerModal
          open={composeOpen}
          onOpenChange={setComposeOpen}
          me={creator.isSelf ? creator : null}
          replyTo={replyTarget}
          quotePost={quoteTarget}
          onPublished={() => {
            void queryClient.invalidateQueries({ queryKey: ["threads-feed"] });
            onRefresh?.();
          }}
        />
      ) : null}

      <ThreadShareModal
        post={sharePost}
        viewerHandle={creator.isSelf ? creator.handle : null}
        onClose={() => setSharePost(null)}
      />

      {lightbox ? (
        <ThreadImageLightbox
          items={lightbox.items}
          index={lightbox.index}
          onIndexChange={(next) => setLightbox((cur) => (cur ? { ...cur, index: next } : null))}
          onClose={() => setLightbox(null)}
        />
      ) : null}

      {creatorStoryGroup ? (
        <TerasStoryViewer
          open={storyViewerOpen}
          groups={[creatorStoryGroup]}
          initialGroupIndex={0}
          isAuthenticated={isAuthenticated}
          onClose={() => setStoryViewerOpen(false)}
          onOpenComposer={
            creator.isSelf && isAuthenticated ? () => setStoryComposerOpen(true) : undefined
          }
          onStorySeen={(storyId) => {
            setSeenStoryIds((prev) => {
              if (prev.has(storyId)) return prev;
              const next = new Set(prev);
              next.add(storyId);
              return next;
            });
          }}
        />
      ) : null}

      {creator.isSelf && isAuthenticated ? (
        <TerasStoryComposer
          open={storyComposerOpen}
          onOpenChange={setStoryComposerOpen}
          me={creator}
        />
      ) : null}
    </div>
  );
}
