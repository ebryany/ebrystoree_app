import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type TouchEvent,
} from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowUp, Hash, Loader2, Plus, RefreshCw, Search, ShoppingBag, X } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  realtimeStatusKey,
  useRealtimeRefresh,
  type RealtimeConnectionStatus,
} from "@/hooks/use-realtime-refresh";
import { useSession } from "@/hooks/use-session";
import { getProductDetail } from "@/lib/orders.functions";
import { getProductSlugById } from "@/lib/social.functions";
import {
  dispatchThreadsPostDeleted,
  dispatchThreadsRepliesResync,
  dispatchThreadsReplyLive,
  patchThreadAuthorFromProfileRow,
  patchThreadPostFromRealtimeRow,
  readThreadRealtimeSignal,
  THREADS_REALTIME_SIGNALS,
} from "@/lib/social-threads-realtime";
import {
  deleteThreadPost,
  getSocialBootstrap,
  listThreadsFeed,
  reportThreadPost,
  toggleThreadBookmark,
  toggleThreadLike,
  toggleThreadReaction,
  toggleThreadRepost,
  toggleUserFollow,
} from "@/lib/social-threads.functions";
import {
  applyOptimisticReaction,
  type AttachedCommerceItem,
  type SocialMediaItem,
  type TerasNoteItem,
  type ThreadFeedTab,
  type ThreadPostItem,
  type ThreadPostKind,
  type ThreadReactionKey,
  type ThreadReportReason,
} from "@/lib/social-threads.shared";
import { cn } from "@/lib/utils";
import { TerasActiveStrip } from "./teras-active-strip";
import { TerasMark } from "./teras-brand";
import { TerasStarterPacksPanel } from "./teras-community-widgets";
import { TerasEtalaseShelf } from "./teras-etalase-shelf";
import { TerasNotesStrip } from "./teras-notes-strip";
import { ThreadCard, type ThreadCardActions } from "./thread-card";
import { InlineThreadPrompt, ThreadComposerModal } from "./thread-composer";
import { ThreadImageLightbox } from "./thread-lightbox";
import { ThreadShareModal } from "./thread-share-card";
import { pushSocialToast } from "./social-toast";
import { ThreadsReelsFeed } from "./threads-reels";
import { ThreadsRightRail } from "./threads-right-rail";

const PRIMARY_TABS: Array<{ id: ThreadFeedTab; label: string }> = [
  { id: "for_you", label: "Untuk Anda" },
  { id: "following", label: "Mengikuti" },
  { id: "reels", label: "Reels" },
  { id: "commerce", label: "Etalase" },
  { id: "bounty", label: "Dicari" },
];

/**
 * Teras social-commerce web & mobile feed on `/dashboard`:
 * - Desktop: Centered ink-teal switcher above the feed column + right utility rail + compose button.
 * - Mobile: Edge-to-edge feed with scroll-aware compact header, wallet utility strip, and 4 tabs.
 */
export function ThreadsFeedView() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const locationSearch = useRouterState({
    select: (s) => s.location.search as { reviewProductId?: string; tab?: ThreadFeedTab },
  });
  const { user } = useSession();
  const reducedMotion = useReducedMotion();
  const [tab, setTab] = useState<ThreadFeedTab>(locationSearch.tab ?? "for_you");
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [authorFilter, setAuthorFilter] = useState<string | null>(null);
  const [liveNewCount, setLiveNewCount] = useState(0);
  const [pullDistance, setPullDistance] = useState(0);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const pullStartYRef = useRef<number | null>(null);
  const pullStartXRef = useRef<number | null>(null);

  // Composer states
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeMode, setComposeMode] = useState<ThreadPostKind>("thread");
  const [composeWithCommerce, setComposeWithCommerce] = useState(false);
  const [composePrefillCommerce, setComposePrefillCommerce] = useState<AttachedCommerceItem | null>(
    null,
  );
  const [composePrefillBody, setComposePrefillBody] = useState("");
  const [replyTarget, setReplyTarget] = useState<ThreadPostItem | null>(null);
  const [quoteTarget, setQuoteTarget] = useState<ThreadPostItem | null>(null);

  // Overlays
  const [sharePost, setSharePost] = useState<ThreadPostItem | null>(null);
  const [reelCommentsPost, setReelCommentsPost] = useState<ThreadPostItem | null>(null);
  const [lightbox, setLightbox] = useState<{ items: SocialMediaItem[]; index: number } | null>(
    null,
  );

  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const stickyHeaderRef = useRef<HTMLDivElement | null>(null);

  // Mobile (<768px) scroll-reactive header collapse: reclaim +56px saat scroll turun, tampil instan saat scroll naik
  useEffect(() => {
    if (typeof window === "undefined") return;
    const root = document.documentElement;
    const mq = window.matchMedia("(max-width: 767px)");
    let lastY = window.scrollY;
    let hidden = false;

    const setHidden = (next: boolean) => {
      if (hidden === next) return;
      hidden = next;
      if (next) {
        root.dataset.terasHeaderHidden = "true";
      } else {
        delete root.dataset.terasHeaderHidden;
      }
    };

    const onScroll = () => {
      if (!mq.matches) {
        setHidden(false);
        return;
      }
      const y = window.scrollY;
      const delta = y - lastY;
      if (y <= 40) {
        setHidden(false);
      } else if (delta > 8 && y > 72) {
        setHidden(true);
      } else if (delta < -6) {
        setHidden(false);
      }
      lastY = y;
    };

    const onMediaChange = () => {
      if (!mq.matches) setHidden(false);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    mq.addEventListener("change", onMediaChange);
    return () => {
      window.removeEventListener("scroll", onScroll);
      mq.removeEventListener("change", onMediaChange);
      delete root.dataset.terasHeaderHidden;
    };
  }, []);

  // Fallback state-aware sticky header via IntersectionObserver untuk browser tanpa CSS scroll-state
  useEffect(() => {
    const el = stickyHeaderRef.current;
    if (!el || typeof window === "undefined") return;
    if (typeof CSS !== "undefined" && CSS.supports("container-type", "scroll-state")) return;
    const topOffset = Number.parseFloat(getComputedStyle(el).top) || 56;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        el.classList.toggle("is-stuck", entry.intersectionRatio < 1);
      },
      { threshold: [1], rootMargin: `-${topOffset + 1}px 0px 0px 0px` },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const bootstrapFn = useServerFn(getSocialBootstrap);
  const listFeedFn = useServerFn(listThreadsFeed);
  const likeFn = useServerFn(toggleThreadLike);
  const reactFn = useServerFn(toggleThreadReaction);
  const repostFn = useServerFn(toggleThreadRepost);
  const bookmarkFn = useServerFn(toggleThreadBookmark);
  const followFn = useServerFn(toggleUserFollow);
  const deleteFn = useServerFn(deleteThreadPost);
  const reportFn = useServerFn(reportThreadPost);
  const slugByIdFn = useServerFn(getProductSlugById);
  const productDetailFn = useServerFn(getProductDetail);
  const handledReviewProductRef = useRef<string | null>(null);

  // Sync optional `?tab=` search param
  useEffect(() => {
    if (locationSearch.tab && locationSearch.tab !== tab) {
      setTab(locationSearch.tab);
    }
  }, [locationSearch.tab]);

  // Review flywheel: pre-attach purchased product when arriving from `?reviewProductId=<uuid>`
  useEffect(() => {
    const pid = locationSearch.reviewProductId;
    if (!pid || handledReviewProductRef.current === pid) return;
    handledReviewProductRef.current = pid;
    let active = true;
    void (async () => {
      try {
        const slugRes = await slugByIdFn({ data: { productId: pid } });
        if (!active || !slugRes?.slug) return;
        const detailRes = await productDetailFn({ data: { slug: slugRes.slug } });
        const p = detailRes?.product;
        if (!active || !p) return;
        setReplyTarget(null);
        setQuoteTarget(null);
        setComposeMode("thread");
        setComposeWithCommerce(false);
        setComposePrefillCommerce({
          kind: "product",
          id: p.id,
          slug: p.slug,
          name: p.name,
          price: Number(p.price),
          discountPrice: p.discount_price != null ? Number(p.discount_price) : null,
          thumbnailUrl: p.thumbnail_url ?? null,
          storeId: p.store_id ?? null,
          storeName: (p.stores as { name?: string } | null)?.name ?? "Ebrystore",
          storeSlug: (p.stores as { slug?: string } | null)?.slug ?? null,
        });
        setComposePrefillBody(`Baru saja mencoba ${p.name}: `);
        setComposeOpen(true);
        void navigate({ to: "/dashboard", search: {}, replace: true });
      } catch {
        // Ignore silent handoff errors; user stays on Teras cleanly
      }
    })();
    return () => {
      active = false;
    };
  }, [locationSearch.reviewProductId, navigate, productDetailFn, slugByIdFn]);

  const bootstrapQ = useQuery({
    queryKey: ["social-bootstrap"],
    queryFn: () => bootstrapFn({}),
    staleTime: 60_000,
  });

  const normalizedSearch = searchTerm.trim();
  const feedQueryKey = useMemo(
    () => ["threads-feed", tab, activeTag ?? "", normalizedSearch, authorFilter ?? ""],
    [tab, activeTag, normalizedSearch, authorFilter],
  );

  const feedQ = useInfiniteQuery({
    queryKey: feedQueryKey,
    initialPageParam: undefined as { createdAt: string; id: string } | undefined,
    queryFn: ({ pageParam }) =>
      listFeedFn({
        data: {
          tab,
          tag: activeTag ?? undefined,
          q: normalizedSearch || undefined,
          authorId: authorFilter ?? undefined,
          cursorCreatedAt: pageParam?.createdAt,
          cursorId: pageParam?.id,
        },
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });

  // Tap ulang tab Beranda -> smooth-scroll ke atas & segarkan linimasa + Teras Notes
  useEffect(() => {
    const onScrollTop = () => {
      setLiveNewCount(0);
      window.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
      void feedQ.refetch();
      void queryClient.invalidateQueries({ queryKey: ["teras-notes"] });
    };
    window.addEventListener("ebry:teras-scroll-top", onScrollTop);
    return () => window.removeEventListener("ebry:teras-scroll-top", onScrollTop);
  }, [feedQ, queryClient, reducedMotion]);

  // Listen for global compose trigger dispatched by the desktop rail / mobile dock `+` button
  useEffect(() => {
    const onOpenEvent = () => {
      setReplyTarget(null);
      setQuoteTarget(null);
      setComposePrefillCommerce(null);
      setComposePrefillBody("");
      setComposeMode(tab === "reels" ? "reel" : "thread");
      setComposeWithCommerce(false);
      setComposeOpen(true);
    };
    window.addEventListener("ebry:threads-compose", onOpenEvent);
    return () => window.removeEventListener("ebry:threads-compose", onOpenEvent);
  }, [tab]);

  const realtimeStatusQ = useQuery<RealtimeConnectionStatus | undefined>({
    queryKey: realtimeStatusKey("social-threads-live"),
    queryFn: () => undefined,
    enabled: false,
  });

  const pollSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const visiblePostIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    return () => {
      if (pollSyncTimerRef.current) clearTimeout(pollSyncTimerRef.current);
    };
  }, []);

  const scheduleFeedResync = useCallback(() => {
    if (pollSyncTimerRef.current) clearTimeout(pollSyncTimerRef.current);
    pollSyncTimerRef.current = setTimeout(() => {
      pollSyncTimerRef.current = null;
      void queryClient.invalidateQueries({ queryKey: feedQueryKey });
    }, 350);
  }, [feedQueryKey, queryClient]);

  const patchFeedItems = useCallback(
    (updater: (item: ThreadPostItem) => ThreadPostItem | null) => {
      queryClient.setQueryData(feedQueryKey, (old: any) => {
        if (!old?.pages) return old;
        return {
          ...old,
          pages: old.pages.map((page: any) => ({
            ...page,
            items: (page.items as ThreadPostItem[])
              .map(updater)
              .filter((x): x is ThreadPostItem => Boolean(x)),
          })),
        };
      });
    },
    [feedQueryKey, queryClient],
  );

  useRealtimeRefresh({
    channel: "social-threads-live",
    tables: ["social_posts", "social_profiles", "social_notes", THREADS_REALTIME_SIGNALS],
    keys: [],
    enabled: Boolean(user?.id),
    debounceMs: 300,
    resyncOnJoin: true,
    onResync: () => {
      scheduleFeedResync();
      dispatchThreadsRepliesResync();
      void queryClient.invalidateQueries({ queryKey: ["social-bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["teras-notes"] });
    },
    onEvent: (payload) => {
      const table = payload.table ?? "social_posts";
      const myId = bootstrapQ.data?.me?.id ?? user?.id;

      if (table === "social_notes") {
        void queryClient.invalidateQueries({ queryKey: ["teras-notes"] });
        return;
      }

      if (table === "social_posts") {
        if (payload.eventType === "INSERT" && payload.new) {
          const row = payload.new;
          if (!row.parent_id) {
            if (!myId || row.author_id !== myId) {
              if (visiblePostIdsRef.current.size === 0) {
                scheduleFeedResync();
              } else {
                setLiveNewCount((c) => c + 1);
              }
            }
            return;
          }
          // Live reply from any user -> emit to expanded inline rails & bump parent counter
          const parentId = typeof row.parent_id === "string" ? row.parent_id : "";
          const postId = typeof row.id === "string" ? row.id : "";
          if (parentId && postId) {
            dispatchThreadsReplyLive({
              parentId,
              rootId: typeof row.root_id === "string" ? row.root_id : null,
              postId,
              authorId: typeof row.author_id === "string" ? row.author_id : null,
            });
          }
          return;
        }

        if (payload.eventType === "UPDATE" && payload.new) {
          const row = payload.new;
          patchFeedItems((it) => patchThreadPostFromRealtimeRow(it, row));
          if (row.deleted_at && typeof row.id === "string") {
            dispatchThreadsPostDeleted({
              postId: row.id,
              parentId: typeof row.parent_id === "string" ? row.parent_id : null,
            });
          }
        }
        return;
      }

      if (table === "social_profiles" && payload.eventType === "UPDATE" && payload.new) {
        const row = payload.new;
        patchFeedItems((it) => patchThreadAuthorFromProfileRow(it, row));
        if (myId && row.user_id === myId) {
          void queryClient.invalidateQueries({ queryKey: ["social-bootstrap"] });
        }
        return;
      }

      if (table === THREADS_REALTIME_SIGNALS) {
        const signal = readThreadRealtimeSignal(payload.new);
        if (!signal) return;
        if (signal.kind === "deleted") {
          scheduleFeedResync();
          dispatchThreadsRepliesResync();
        } else {
          if (visiblePostIdsRef.current.has(signal.postId)) scheduleFeedResync();
          if (signal.parentId) dispatchThreadsRepliesResync(signal.parentId);
        }
      }
    },
  });

  const { hasNextPage, isFetchingNextPage, fetchNextPage } = feedQ;
  useEffect(() => {
    const el = loadMoreSentinelRef.current;
    if (!el || !hasNextPage || isFetchingNextPage) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void fetchNextPage();
        }
      },
      { rootMargin: "320px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const items = useMemo(() => {
    const pages = feedQ.data?.pages ?? [];
    const seen = new Set<string>();
    const flat: ThreadPostItem[] = [];
    for (const p of pages) {
      for (const item of p.items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        flat.push(item);
      }
    }
    return flat;
  }, [feedQ.data?.pages]);

  useEffect(() => {
    const ids = new Set<string>();
    for (const item of items) {
      ids.add(item.id);
      ids.add(item.targetPostId);
      if (item.quotedPost) {
        ids.add(item.quotedPost.id);
      }
    }
    visiblePostIdsRef.current = ids;
  }, [items]);

  const activeReelCommentsPost = useMemo(() => {
    if (!reelCommentsPost) return null;
    return items.find((it) => it.id === reelCommentsPost.id) ?? null;
  }, [items, reelCommentsPost]);

  const setupRequired =
    Boolean(bootstrapQ.data?.setupRequired) ||
    Boolean(feedQ.data?.pages.some((p) => p.setupRequired));

  const handleLike = useCallback(
    async (post: ThreadPostItem) => {
      const targetId = post.targetPostId;
      const nextLiked = !post.viewerLiked;
      const delta = nextLiked ? 1 : -1;
      patchFeedItems((it) =>
        it.targetPostId === targetId
          ? { ...it, viewerLiked: nextLiked, likesCount: Math.max(0, it.likesCount + delta) }
          : it,
      );
      const res = await likeFn({ data: { postId: targetId } });
      if (!res.ok) {
        toast.error(res.error);
        void queryClient.invalidateQueries({ queryKey: feedQueryKey });
      }
    },
    [feedQueryKey, likeFn, patchFeedItems, queryClient],
  );

  const handleReact = useCallback(
    async (post: ThreadPostItem, reaction: ThreadReactionKey) => {
      const targetId = post.targetPostId;
      patchFeedItems((it) =>
        it.targetPostId === targetId
          ? { ...it, reactions: applyOptimisticReaction(it.reactions, reaction) }
          : it,
      );
      const res = await reactFn({ data: { postId: targetId, reaction } });
      if (!res.ok) {
        toast.error(res.error);
        void queryClient.invalidateQueries({ queryKey: feedQueryKey });
        return;
      }
      patchFeedItems((it) =>
        it.targetPostId === targetId ? { ...it, reactions: res.reactions } : it,
      );
    },
    [feedQueryKey, patchFeedItems, queryClient, reactFn],
  );

  const handleRepost = useCallback(
    async (post: ThreadPostItem) => {
      const targetId = post.targetPostId;
      const nextReposted = !post.viewerReposted;
      const delta = nextReposted ? 1 : -1;
      patchFeedItems((it) =>
        it.targetPostId === targetId
          ? {
            ...it,
            viewerReposted: nextReposted,
            repostsCount: Math.max(0, it.repostsCount + delta),
          }
          : it,
      );
      const res = await repostFn({ data: { postId: targetId } });
      if (!res.ok) {
        toast.error(res.error);
        void queryClient.invalidateQueries({ queryKey: feedQueryKey });
        return;
      }
      pushSocialToast({
        id: `repost:${targetId}`,
        kind: res.reposted ? "repost" : "unrepost",
        message: res.reposted ? "Diposting ulang ke linimasa" : "Posting ulang dibatalkan",
      });
    },
    [feedQueryKey, patchFeedItems, queryClient, repostFn],
  );

  const handleBookmark = useCallback(
    async (post: ThreadPostItem) => {
      const targetId = post.targetPostId;
      const nextSaved = !post.viewerBookmarked;
      patchFeedItems((it) => {
        if (it.targetPostId !== targetId) return it;
        if (tab === "bookmarks" && !nextSaved) return null;
        return { ...it, viewerBookmarked: nextSaved };
      });
      const res = await bookmarkFn({ data: { postId: targetId } });
      if (!res.ok) {
        toast.error(res.error);
        void queryClient.invalidateQueries({ queryKey: feedQueryKey });
        return;
      }
      pushSocialToast({
        id: `bookmark:${targetId}`,
        kind: res.bookmarked ? "bookmark" : "unbookmark",
        message: res.bookmarked ? "Utas disimpan" : "Dihapus dari tersimpan",
      });
    },
    [bookmarkFn, feedQueryKey, patchFeedItems, queryClient, tab],
  );

  const handleFollow = useCallback(
    async (targetUserId: string) => {
      const matchedPost = items.find((it) => it.author.id === targetUserId);
      const matchedSuggestion = (bootstrapQ.data?.suggestedCreators ?? []).find(
        (c) => c.id === targetUserId,
      );
      const actorHandle = matchedPost?.author.handle ?? matchedSuggestion?.handle ?? null;
      const actorName = matchedPost?.author.displayName ?? matchedSuggestion?.displayName ?? null;
      const actorAvatarUrl = matchedPost?.author.avatarUrl ?? matchedSuggestion?.avatarUrl ?? null;

      patchFeedItems((it) =>
        it.author.id === targetUserId
          ? { ...it, author: { ...it.author, isFollowedByMe: !it.author.isFollowedByMe } }
          : it,
      );
      const res = await followFn({ data: { targetUserId } });
      if (!res.ok) {
        toast.error(res.error);
        void queryClient.invalidateQueries({ queryKey: feedQueryKey });
        return;
      }
      void queryClient.invalidateQueries({ queryKey: feedQueryKey });
      void queryClient.invalidateQueries({ queryKey: ["social-bootstrap"] });
      const who = actorHandle ? `@${actorHandle}` : actorName;
      pushSocialToast({
        id: `follow:${targetUserId}`,
        kind: res.following ? "follow" : "unfollow",
        message: res.following
          ? who
            ? `Mengikuti ${who}`
            : "Mengikuti akun ini"
          : who
            ? `Berhenti mengikuti ${who}`
            : "Berhenti mengikuti",
        actorName,
        actorHandle,
        actorAvatarUrl,
        action: {
          label: "Urungkan",
          onClick: () => {
            void followFn({ data: { targetUserId } }).then((undoRes) => {
              if (!undoRes.ok) {
                toast.error(undoRes.error);
                return;
              }
              void queryClient.invalidateQueries({ queryKey: feedQueryKey });
              void queryClient.invalidateQueries({ queryKey: ["social-bootstrap"] });
            });
          },
        },
      });
    },
    [bootstrapQ.data?.suggestedCreators, feedQueryKey, followFn, items, patchFeedItems, queryClient],
  );

  const handleDelete = useCallback(
    async (postId: string) => {
      patchFeedItems((it) => (it.id === postId ? null : it));
      const res = await deleteFn({ data: { postId } });
      if (!res.ok) {
        toast.error(res.error);
        void queryClient.invalidateQueries({ queryKey: feedQueryKey });
        return;
      }
      pushSocialToast({
        id: `delete:${postId}`,
        kind: "delete",
        message: "Utas dihapus",
      });
      void queryClient.invalidateQueries({ queryKey: ["threads-feed"] });
    },
    [deleteFn, feedQueryKey, patchFeedItems, queryClient],
  );

  const handleReport = useCallback(
    async (postId: string, reason: ThreadReportReason) => {
      const res = await reportFn({ data: { postId, reason, details: "" } });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      pushSocialToast({
        id: `report:${postId}`,
        kind: "report",
        message: "Laporan diterima tim moderasi",
      });
    },
    [reportFn],
  );

  const openNewComposer = useCallback((mode: ThreadPostKind, withCommerce = false) => {
    setReplyTarget(null);
    setQuoteTarget(null);
    setComposePrefillCommerce(null);
    setComposePrefillBody("");
    setComposeMode(mode);
    setComposeWithCommerce(withCommerce);
    setComposeOpen(true);
  }, []);

  // Selection by activation (modern-web-guidance: tabs): panah memindahkan fokus tanpa
  // menembak fetch feed untuk setiap tab yang dilewati; Enter/Space/klik baru mengaktifkan.
  const handleTabKeyDown = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      const tabsEl = Array.from(
        e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
      );
      if (!tabsEl.length) return;
      const focusedIdx = tabsEl.findIndex((el) => el === document.activeElement);
      const baseIdx = focusedIdx >= 0 ? focusedIdx : PRIMARY_TABS.findIndex((t) => t.id === tab);
      if (baseIdx < 0) return;
      let next = -1;
      if (e.key === "ArrowRight") next = (baseIdx + 1) % tabsEl.length;
      else if (e.key === "ArrowLeft") next = (baseIdx - 1 + tabsEl.length) % tabsEl.length;
      else if (e.key === "Home") next = 0;
      else if (e.key === "End") next = tabsEl.length - 1;
      if (next < 0) return;
      e.preventDefault();
      const target = tabsEl[next];
      target?.focus();
      target?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
        container: "nearest",
      } as ScrollIntoViewOptions);
    },
    [tab],
  );

  const cardActions: ThreadCardActions = useMemo(
    () => ({
      onLike: (p) => void handleLike(p),
      onReact: (p, r) => void handleReact(p, r),
      onReply: (p) => {
        setQuoteTarget(null);
        setReplyTarget(p);
        setComposeMode("thread");
        setComposeWithCommerce(false);
        setComposeOpen(true);
      },
      onPitchOffer: (p) => {
        setQuoteTarget(null);
        setReplyTarget(p);
        setComposeMode("thread");
        setComposeWithCommerce(true);
        setComposePrefillBody(`Halo @${p.author.handle}, saya punya penawaran yang cocok: `);
        setComposeOpen(true);
      },
      onRepost: (p) => void handleRepost(p),
      onQuote: (p) => {
        setReplyTarget(null);
        setQuoteTarget(p);
        setComposeMode("thread");
        setComposeWithCommerce(false);
        setComposeOpen(true);
      },
      onBookmark: (p) => void handleBookmark(p),
      onFollow: (uid) => void handleFollow(uid),
      onDelete: (pid) => void handleDelete(pid),
      onReport: (pid, r) => void handleReport(pid, r),
      onTagClick: (t) => {
        setActiveTag(t);
        setAuthorFilter(null);
      },
      onAuthorClick: (uid) => {
        setAuthorFilter(uid);
        setActiveTag(null);
      },
      onOpenLightbox: (mediaItems, idx) => setLightbox({ items: mediaItems, index: idx }),
      onShare: (p) => setSharePost(p),
      onReplyCreated: scheduleFeedResync,
    }),
    [
      handleBookmark,
      handleDelete,
      handleFollow,
      handleLike,
      handleReact,
      handleReport,
      handleRepost,
      scheduleFeedResync,
    ],
  );

  const me = useMemo(() => {
    const base = bootstrapQ.data?.me ?? null;
    if (!base) return null;
    const sessionAvatar =
      (user?.user_metadata?.avatar_url as string | undefined) ||
      (user?.user_metadata?.picture as string | undefined) ||
      null;
    return base.avatarUrl || !sessionAvatar ? base : { ...base, avatarUrl: sessionAvatar };
  }, [bootstrapQ.data?.me, user]);

  const trendingTags = bootstrapQ.data?.trendingTags ?? [];

  function handleTouchStart(e: TouchEvent<HTMLDivElement>) {
    if (pullRefreshing || window.scrollY > 2 || e.touches.length !== 1) return;
    const t = e.touches[0];
    if (!t) return;
    pullStartYRef.current = t.clientY;
    pullStartXRef.current = t.clientX;
  }

  function handleTouchMove(e: TouchEvent<HTMLDivElement>) {
    if (pullStartYRef.current === null || pullStartXRef.current === null || pullRefreshing) return;
    if (window.scrollY > 2) {
      pullStartYRef.current = null;
      setPullDistance(0);
      return;
    }
    const t = e.touches[0];
    if (!t) return;
    const dy = t.clientY - pullStartYRef.current;
    const dx = Math.abs(t.clientX - pullStartXRef.current);
    if (dx > Math.abs(dy) && dy < 16) {
      pullStartYRef.current = null;
      setPullDistance(0);
      return;
    }
    if (dy > 8) {
      const damped = Math.min(72, Math.round((dy - 8) * 0.48));
      setPullDistance(damped);
    } else {
      setPullDistance(0);
    }
  }

  function handleTouchEnd() {
    if (pullStartYRef.current === null) return;
    pullStartYRef.current = null;
    pullStartXRef.current = null;
    if (pullDistance >= 52 && !pullRefreshing) {
      setPullRefreshing(true);
      setPullDistance(44);
      setLiveNewCount(0);
      void Promise.all([
        feedQ.refetch(),
        bootstrapQ.refetch(),
        queryClient.invalidateQueries({ queryKey: ["teras-notes"] }),
      ]).finally(() => {
        setPullRefreshing(false);
        setPullDistance(0);
      });
    } else {
      setPullDistance(0);
    }
  }

  return (
    <div className="flex w-full min-w-0 items-start justify-center gap-6 lg:justify-start">
      {/* Kolom Tengah Utama Teras: Desktop modular 3-kolom (Ref 1-3) & Mobile app-grade baru */}
      <div
        className="w-full min-w-0 flex-1 max-w-[680px]"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
      >
        {/* Indikator Pull-to-Refresh native-feel (mobile) */}
        {pullDistance > 6 || pullRefreshing ? (
          <div
            aria-live="polite"
            style={{ height: `${Math.max(pullDistance, pullRefreshing ? 44 : 0)}px` }}
            className="flex items-center justify-center overflow-hidden transition-[height] duration-150 motion-reduce:transition-none md:hidden"
          >
            <span className="teras-ios-glass-card inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-[11.5px] font-semibold text-foreground">
              <RefreshCw
                className={cn(
                  "size-3.5 text-muted-foreground transition-transform",
                  pullRefreshing && "animate-spin text-foreground",
                  !pullRefreshing && pullDistance >= 52 && "rotate-180 text-foreground",
                )}
                aria-hidden="true"
              />
              <span>
                {pullRefreshing
                  ? "Menyegarkan Teras..."
                  : pullDistance >= 52
                    ? "Lepaskan untuk segarkan"
                    : "Tarik untuk segarkan"}
              </span>
            </span>
          </div>
        ) : null}

        <div className="threads-stage-column min-h-[calc(100dvh-5rem)] min-w-0 max-w-full !bg-transparent">
          {/* Mobile (< md): Sticky modern pill category bar + toggle pencarian */}
          <div ref={stickyHeaderRef} className="teras-sticky-shell md:hidden">
            <header className="teras-sticky-surface flex h-13 items-center justify-between gap-1.5 px-2.5">
              <nav
                role="tablist"
                aria-label="Kategori linimasa Teras mobile"
                onKeyDown={handleTabKeyDown}
                className="flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 py-1.5 overflow-x-auto overscroll-x-contain [scroll-snap-type:inline_proximity] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {PRIMARY_TABS.map((t) => {
                  const selected = tab === t.id && !activeTag && !authorFilter;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      tabIndex={selected ? 0 : -1}
                      onClick={(ev) => {
                        setTab(t.id);
                        setActiveTag(null);
                        setAuthorFilter(null);
                        ev.currentTarget.scrollIntoView({
                          block: "nearest",
                          inline: "nearest",
                          container: "nearest",
                        } as ScrollIntoViewOptions);
                      }}
                      className={cn(
                        "teras-tab-btn teras-tab-btn--motion teras-tab-pill ios-press relative inline-flex min-h-9 shrink-0 snap-start items-center justify-center whitespace-nowrap rounded-full px-3.5 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        selected
                          ? "font-semibold text-primary-foreground"
                          : "bg-surface/85 font-medium text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {selected ? (
                        <motion.span
                          layoutId="teras-active-tab-line"
                          transition={
                            reducedMotion
                              ? { duration: 0 }
                              : { type: "spring", stiffness: 460, damping: 36 }
                          }
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 rounded-full bg-primary shadow-xs forced-colors:hidden"
                        />
                      ) : null}
                      <span className="relative z-10">{t.label}</span>
                    </button>
                  );
                })}
              </nav>

              <button
                type="button"
                onClick={() => setSearchOpen((v) => !v)}
                aria-label="Filter pencarian kiriman"
                aria-expanded={searchOpen}
                className={cn(
                  "ios-press grid size-9 shrink-0 place-items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  searchOpen
                    ? "bg-primary text-primary-foreground"
                    : "bg-surface/85 text-muted-foreground hover:text-foreground",
                )}
              >
                <Search className="size-4" aria-hidden="true" />
              </button>
            </header>

            {searchOpen ? (
              <div className="border-b border-border/65 bg-card/95 px-3 py-2.5 backdrop-blur-md">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    autoFocus
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Cari utas, produk digital, atau #topik..."
                    aria-label="Kata kunci pencarian utas"
                    className="h-10 w-full rounded-full border border-border/80 bg-surface/80 pl-10 pr-10 text-base text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/35"
                  />
                  {searchTerm ? (
                    <button
                      type="button"
                      onClick={() => setSearchTerm("")}
                      aria-label="Bersihkan pencarian"
                      className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:bg-card hover:text-foreground"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>

          {/* Floating realtime new-posts trigger (tidak menggeser layout) */}
          {liveNewCount > 0 ? (
            <div className="teras-new-pill-anchor pointer-events-none sticky top-[108px] z-20 flex h-0 justify-center overflow-visible lg:top-[84px]">
              <button
                type="button"
                onClick={() => {
                  setLiveNewCount(0);
                  void feedQ.refetch();
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="ios-press pointer-events-auto mt-2.5 inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-[0_10px_26px_-8px_oklch(0.24_0.06_205/55%)] hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ArrowUp className="size-3.5" aria-hidden="true" />
                <span>{liveNewCount} utas baru</span>
              </button>
            </div>
          ) : null}

          <div className="space-y-3 px-2.5 pt-3 md:space-y-4 md:px-0 md:pt-0">
            {/* Desktop (md+): Baris Pencarian Kapsul + Tombol "+ Buat Kiriman" (Referensi 1) */}
            <div className="hidden items-center gap-3 md:flex">
              <div className="relative min-w-0 flex-1">
                <Search
                  className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Cari utas, produk digital, kreator, atau #topik..."
                  aria-label="Cari kiriman di Teras"
                  className="h-11 w-full rounded-full border border-border/75 bg-card pl-11 pr-10 text-[13.5px] text-foreground shadow-[var(--elev-1)] outline-none placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/35"
                />
                {searchTerm ? (
                  <button
                    type="button"
                    onClick={() => setSearchTerm("")}
                    aria-label="Bersihkan pencarian"
                    className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:bg-surface hover:text-foreground"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              <button
                type="button"
                onClick={() => {
                  setLiveNewCount(0);
                  void feedQ.refetch();
                  void bootstrapQ.refetch();
                  void queryClient.invalidateQueries({ queryKey: ["teras-notes"] });
                }}
                aria-label="Segarkan linimasa Teras"
                title="Segarkan linimasa"
                className="ios-press grid size-11 shrink-0 place-items-center rounded-full border border-border/75 bg-card text-muted-foreground shadow-[var(--elev-1)] transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <RefreshCw
                  className={cn("size-4", feedQ.isFetching && "animate-spin")}
                  aria-hidden="true"
                />
              </button>

              <button
                type="button"
                onClick={() => openNewComposer(tab === "reels" ? "reel" : "thread", false)}
                className="ios-press inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-primary px-5 text-[13.5px] font-semibold text-primary-foreground shadow-[var(--elev-1)] transition-opacity hover:opacity-92 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <Plus className="size-4" strokeWidth={2.4} aria-hidden="true" />
                <span>Buat Kiriman</span>
              </button>
            </div>

            {/* 1. Teras Notes 24 Jam / Stories Ring Strip (Referensi 1 & 2) */}
            {!setupRequired &&
            tab !== "reels" &&
            !activeTag &&
            !authorFilter &&
            !normalizedSearch ? (
              <TerasNotesStrip
                me={me}
                onFollowCreator={(uid) => void handleFollow(uid)}
                onReplyToNote={(note: TerasNoteItem) => {
                  setReplyTarget(null);
                  setQuoteTarget(null);
                  setComposeMode("thread");
                  setComposeWithCommerce(false);
                  setComposePrefillBody(`@${note.author.handle} `);
                  setComposeOpen(true);
                }}
              />
            ) : null}

            {/* 2. Kartu Komposer Cepat Inline (Referensi 2 & 3, tampil di Desktop & Mobile) */}
            {!setupRequired && tab !== "reels" ? (
              <InlineThreadPrompt
                me={me}
                onOpenCompose={() => openNewComposer("thread", false)}
                onOpenReel={() => openNewComposer("reel", false)}
                onOpenWithCommerce={() => openNewComposer("thread", true)}
              />
            ) : null}

            {/* 3. Desktop Feed Section Header + Segmented Pill Switcher (Referensi 1) */}
            <div className="hidden items-center justify-between gap-3 pt-1 md:flex">
              <div className="flex items-center gap-2.5">
                <h1 className="font-display text-[17px] font-bold tracking-[-0.02em] text-foreground">
                  Linimasa
                </h1>
                {realtimeStatusQ.data === "reconnecting" ? (
                  <span
                    role="status"
                    title="Menyambungkan pembaruan otomatis"
                    className="rounded-full border border-border bg-card px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground"
                  >
                    Menyambung
                  </span>
                ) : null}
              </div>

              <nav
                role="tablist"
                aria-label="Kategori linimasa Teras"
                onKeyDown={handleTabKeyDown}
                className="flex min-w-0 items-center gap-1 overflow-x-auto overscroll-x-contain rounded-full border border-border/75 bg-card p-1 shadow-[var(--elev-1)] [scroll-snap-type:inline_proximity] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {PRIMARY_TABS.map((t) => {
                  const selected = tab === t.id && !activeTag && !authorFilter;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      tabIndex={selected ? 0 : -1}
                      onClick={(ev) => {
                        setTab(t.id);
                        setActiveTag(null);
                        setAuthorFilter(null);
                        ev.currentTarget.scrollIntoView({
                          block: "nearest",
                          inline: "nearest",
                          container: "nearest",
                        } as ScrollIntoViewOptions);
                      }}
                      className={cn(
                        "teras-tab-btn teras-tab-btn--motion teras-tab-pill ios-press relative inline-flex h-8 shrink-0 snap-start items-center justify-center whitespace-nowrap rounded-full px-3.5 text-[12.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        selected
                          ? "font-semibold text-primary-foreground"
                          : "font-medium text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {selected ? (
                        <motion.span
                          layoutId="teras-desktop-tab-pill"
                          transition={
                            reducedMotion
                              ? { duration: 0 }
                              : { type: "spring", stiffness: 460, damping: 36 }
                          }
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 rounded-full bg-primary shadow-xs forced-colors:hidden"
                        />
                      ) : null}
                      <span className="relative z-10">{t.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* Active #hashtag or creator filter chip */}
            {activeTag || authorFilter ? (
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-border/75 bg-card px-4 py-2.5 text-xs shadow-[var(--elev-1)]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                  {activeTag ? (
                    <>
                      <Hash className="size-3.5 text-primary" aria-hidden="true" />
                      <span>Topik #{activeTag}</span>
                    </>
                  ) : (
                    <span>Utas kreator terpilih</span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTag(null);
                    setAuthorFilter(null);
                  }}
                  className="ios-press inline-flex min-h-8 items-center gap-1 rounded-full border border-border bg-surface px-3 text-xs font-semibold text-foreground hover:bg-surface-selected focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="size-3" aria-hidden="true" />
                  <span>Reset</span>
                </button>
              </div>
            ) : null}

            {/* Strip Topik Aktif (Trending) khusus mobile & tablet (< xl) */}
            {!setupRequired && tab !== "reels" && trendingTags.length > 0 ? (
              <div
                aria-label="Topik aktif Teras"
                className="flex min-w-0 max-w-full items-center gap-1.5 overflow-x-auto overscroll-x-contain py-0.5 [scroll-snap-type:inline_proximity] [scrollbar-width:none] xl:hidden [&::-webkit-scrollbar]:hidden"
              >
                <span className="shrink-0 pr-1 text-[11px] font-semibold text-muted-foreground">
                  Topik aktif
                </span>
                {trendingTags.map((item) => {
                  const isSelected = activeTag === item.tag;
                  return (
                    <button
                      key={item.tag}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => {
                        setActiveTag(isSelected ? null : item.tag);
                        setAuthorFilter(null);
                      }}
                      className={cn(
                        "ios-press inline-flex min-h-8 shrink-0 snap-start items-center gap-1 rounded-full border px-3 text-[11.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        isSelected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border/75 bg-card text-foreground/85 hover:bg-surface",
                      )}
                    >
                      <Hash className="size-3 opacity-75" aria-hidden="true" />
                      <span>{item.tag}</span>
                      <span className="text-[10.5px] tabular-nums opacity-70">{item.count}</span>
                    </button>
                  );
                })}
              </div>
            ) : null}

            {/* Hybrid Etalase Ready-to-Buy Digital Product Shelf */}
            {!setupRequired &&
            tab === "commerce" &&
            !activeTag &&
            !authorFilter &&
            !normalizedSearch ? (
              <div className="overflow-hidden rounded-2xl border border-border/75 bg-card shadow-[var(--elev-1)]">
                <TerasEtalaseShelf />
              </div>
            ) : null}

            {/* Main Feed Content (termasuk Error State eksplisit R-27) */}
            {setupRequired ? (
              <div className="space-y-3 rounded-2xl border border-border/75 bg-card px-6 py-14 text-center shadow-[var(--elev-1)]">
                <span className="mx-auto grid size-12 place-items-center rounded-xl bg-surface-selected text-primary">
                  <TerasMark className="size-5" />
                </span>
                <h2 className="font-display text-sm font-bold text-foreground">
                  Teras sedang disiapkan
                </h2>
                <p className="mx-auto max-w-sm text-xs leading-relaxed text-muted-foreground">
                  Fitur komunitas sedang dalam pemeliharaan singkat. Silakan muat ulang halaman
                  beberapa saat lagi.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    void bootstrapQ.refetch();
                    void feedQ.refetch();
                  }}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-xs font-semibold text-foreground hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  <span>Muat ulang</span>
                </button>
              </div>
            ) : feedQ.isError ? (
              <div
                role="alert"
                className="space-y-3 rounded-2xl border border-border/75 bg-card px-6 py-12 text-center shadow-[var(--elev-1)]"
              >
                <h2 className="font-display text-sm font-bold text-foreground">
                  Linimasa Teras gagal dimuat
                </h2>
                <p className="mx-auto max-w-sm text-xs leading-relaxed text-muted-foreground">
                  Koneksi ke server terganggu atau sesi perlu diperbarui. Coba muat ulang linimasa.
                </p>
                <button
                  type="button"
                  onClick={() => void feedQ.refetch()}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  <span>Coba lagi</span>
                </button>
              </div>
            ) : feedQ.isPending ? (
              <div aria-label="Memuat kiriman Teras" className="space-y-3">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="grid grid-cols-[42px_minmax(0,1fr)] gap-3 rounded-2xl border border-border/75 bg-card p-4 shadow-[var(--elev-1)]"
                  >
                    <div className="size-10 animate-pulse rounded-full bg-muted motion-reduce:animate-none" />
                    <div className="space-y-2.5">
                      <div className="h-3.5 w-32 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                      <div className="h-3.5 w-full animate-pulse rounded bg-muted motion-reduce:animate-none" />
                      <div className="h-3.5 w-2/3 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                    </div>
                  </div>
                ))}
              </div>
            ) : tab === "reels" ? (
              <div className="overflow-hidden rounded-2xl border border-border/75 bg-card shadow-[var(--elev-1)]">
                <ThreadsReelsFeed
                  items={items}
                  actions={cardActions}
                  onCreateReel={() => openNewComposer("reel", false)}
                  onOpenReplies={(p) => setReelCommentsPost(p)}
                  onOpenShare={(p) => setSharePost(p)}
                />
                <div ref={loadMoreSentinelRef} className="p-3 text-center">
                  {isFetchingNextPage ? (
                    <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      Memuat Reels lainnya...
                    </span>
                  ) : null}
                </div>
              </div>
            ) : items.length === 0 ? (
              <div className="space-y-3 rounded-2xl border border-border/75 bg-card px-6 py-12 text-center shadow-[var(--elev-1)]">
                <span className="mx-auto grid size-12 place-items-center rounded-xl bg-surface-selected text-primary">
                  {tab === "commerce" ? (
                    <ShoppingBag className="size-5" aria-hidden="true" />
                  ) : (
                    <TerasMark className="size-5" />
                  )}
                </span>
                <h2 className="font-display text-sm font-bold text-foreground">
                  {normalizedSearch
                    ? `Tidak ada kiriman untuk "${normalizedSearch}"`
                    : tab === "following"
                      ? "Belum ada kiriman dari akun yang diikuti"
                      : tab === "commerce"
                        ? "Belum ada ulasan atau showcase produk di Teras"
                        : tab === "bounty"
                          ? "Belum ada permintaan Cari Produk atau Jasa"
                          : "Belum ada kiriman di Teras"}
                </h2>
                <p className="mx-auto max-w-sm text-xs leading-relaxed text-muted-foreground">
                  {normalizedSearch
                    ? "Coba kata kunci lain atau bersihkan filter pencarian."
                    : tab === "following"
                      ? "Ikuti kreator dan toko pilihan agar pembaruan mereka tampil di sini."
                      : tab === "bounty"
                        ? "Tuliskan kebutuhan produk atau jasa beserta anggaran Anda agar penjual terverifikasi dapat menawarkan solusi terbaik."
                        : "Bagikan catatan, ulasan produk digital, video Reels, atau polling komunitas."}
                </p>
                {normalizedSearch ? (
                  <button
                    type="button"
                    onClick={() => setSearchTerm("")}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-xs font-semibold text-foreground hover:bg-surface"
                  >
                    Bersihkan pencarian
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => openNewComposer("thread", tab === "commerce")}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-primary px-5 text-xs font-semibold text-primary-foreground hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Plus className="size-4" aria-hidden="true" />
                    <span>{tab === "commerce" ? "Bagikan produk" : "Tulis kiriman"}</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-3 sm:space-y-3.5">
                {tab === "commerce" ? (
                  <div className="flex items-center justify-between px-1 pt-0.5">
                    <p className="font-display text-xs font-bold text-foreground">
                      Ulasan &amp; showcase komunitas
                    </p>
                  </div>
                ) : null}
                {items.map((post, idx) => {
                  const showInlineSuggestions =
                    !setupRequired &&
                    tab === "for_you" &&
                    !activeTag &&
                    !authorFilter &&
                    !normalizedSearch &&
                    items.length >= 2 &&
                    idx === (items.length >= 3 ? 2 : items.length - 1);
                  return (
                    <div
                      key={post.id}
                      className={cn(
                        "space-y-3 sm:space-y-3.5",
                        idx >= 4 && "teras-feed-item-deferred",
                      )}
                    >
                      <ThreadCard post={post} actions={cardActions} viewer={me} variant="card" />
                      {showInlineSuggestions ? (
                        <>
                          <TerasActiveStrip
                            creators={bootstrapQ.data?.suggestedCreators ?? []}
                            onFollow={(uid) => void handleFollow(uid)}
                          />
                          <TerasStarterPacksPanel compact />
                        </>
                      ) : null}
                    </div>
                  );
                })}

                <div ref={loadMoreSentinelRef} className="p-4 text-center">
                  {isFetchingNextPage ? (
                    <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      Memuat kiriman lainnya...
                    </span>
                  ) : hasNextPage ? (
                    <button
                      type="button"
                      onClick={() => void fetchNextPage()}
                      className="min-h-10 rounded-full border border-border bg-card px-5 text-xs font-semibold text-foreground shadow-[var(--elev-1)] hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Muat lebih banyak
                    </button>
                  ) : (
                    <p className="text-xs text-muted-foreground">Anda sudah sampai akhir linimasa.</p>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Panel kanan 3-kolom Desktop (xl+) */}
      <ThreadsRightRail
        me={me}
        trendingTags={bootstrapQ.data?.trendingTags ?? []}
        suggestedCreators={bootstrapQ.data?.suggestedCreators ?? []}
        activeTag={activeTag}
        onSelectTag={(t) => {
          setActiveTag(t);
          setAuthorFilter(null);
        }}
        onFollowCreator={(uid) => void handleFollow(uid)}
      />

      {/* Full Composer Modal */}
      <ThreadComposerModal
        open={composeOpen}
        onOpenChange={(next) => {
          setComposeOpen(next);
          if (!next) {
            setComposePrefillCommerce(null);
            setComposePrefillBody("");
          }
        }}
        me={me}
        replyTo={replyTarget}
        quotePost={quoteTarget}
        initialMode={composeMode}
        initialOpenCommerce={composeWithCommerce}
        initialCommerceItem={composePrefillCommerce}
        initialBody={composePrefillBody}
        onPublished={() => {
          void queryClient.invalidateQueries({ queryKey: ["threads-feed"] });
          void queryClient.invalidateQueries({ queryKey: ["social-bootstrap"] });
        }}
      />

      {/* Reels Comments Frosted Glass Bottom Sheet (mobile bottom sheet, desktop compact card) */}
      <Dialog
        open={Boolean(reelCommentsPost)}
        onOpenChange={(v) => !v && setReelCommentsPost(null)}
      >
        <DialogContent className="bottom-0 left-0 right-0 top-auto flex max-h-[78dvh] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-t-[24px] rounded-b-none border-x-0 border-b-0 border-t border-border/60 bg-background/95 p-0 backdrop-blur-xl sm:bottom-auto sm:left-1/2 sm:right-auto sm:top-1/2 sm:max-h-[82dvh] sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[24px] sm:border">
          <div className="flex justify-center pt-2 sm:hidden" aria-hidden="true">
            <span className="h-1 w-9 rounded-full bg-foreground/20" />
          </div>
          <DialogHeader className="border-b border-border/60 px-5 py-3.5 text-left">
            <DialogTitle className="font-display text-base">Balasan &amp; Diskusi Reels</DialogTitle>
            <DialogDescription className="text-xs">
              Tulis balasan langsung atau ketik kata kunci Auto-DM jika tersedia.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]">
            {activeReelCommentsPost ? (
              <ThreadCard
                post={activeReelCommentsPost}
                actions={cardActions}
                viewer={me}
                allowInlineReplies
              />
            ) : null}
          </div>
        </DialogContent>
      </Dialog>

      {/* Viral Share Card PNG Modal */}
      <ThreadShareModal
        post={sharePost}
        viewerHandle={me?.handle}
        onClose={() => setSharePost(null)}
      />

      {/* Native <dialog> Lightbox */}
      {lightbox ? (
        <ThreadImageLightbox
          items={lightbox.items}
          index={lightbox.index}
          onIndexChange={(next) => setLightbox((cur) => (cur ? { ...cur, index: next } : null))}
          onClose={() => setLightbox(null)}
        />
      ) : null}
    </div>
  );
}
