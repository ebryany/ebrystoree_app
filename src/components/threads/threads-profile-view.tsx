import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AtSign,
  BadgeCheck,
  Bookmark,
  Check,
  Copy,
  Film,
  ImagePlus,
  Loader2,
  MessageCircle,
  Package,
  Pencil,
  Plus,
  ReceiptText,
  Settings,
  Share2,
  Store,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TopupPanel } from "@/components/ebry/topup-panel";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { formatRupiah } from "@/lib/format";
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
import { ThreadsProfileEditor } from "./threads-profile-editor";

type ProfileTab = "threads" | "replies" | "reels" | "catalog" | "bookmarks";

/**
 * 100% authentic Meta Threads Profile View shared between:
 * - `/dashboard/profil` (logged-in user's own profile with Edit Profil, Wallet/Orders strip, Bookmarks, Compose)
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
}: {
  creator: SocialAuthor;
  threads: ThreadPostItem[];
  replies: ThreadPostItem[];
  reels: ThreadPostItem[];
  products: AttachedCommerceItem[];
  services: AttachedCommerceItem[];
  isAuthenticated: boolean;
  onRefresh?: () => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<ProfileTab>("threads");
  const [isFollowed, setIsFollowed] = useState(creator.isFollowedByMe);
  const [followersCount, setFollowersCount] = useState(creator.followersCount);
  const [editOpen, setEditOpen] = useState(false);
  const [topupOpen, setTopupOpen] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [replyTarget, setReplyTarget] = useState<ThreadPostItem | null>(null);
  const [quoteTarget, setQuoteTarget] = useState<ThreadPostItem | null>(null);
  const [sharePost, setSharePost] = useState<ThreadPostItem | null>(null);
  const [lightbox, setLightbox] = useState<{ items: SocialMediaItem[]; index: number } | null>(null);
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
    tables: ["social_posts", "social_profiles", THREADS_REALTIME_SIGNALS],
    keys: [],
    enabled: isAuthenticated,
    debounceMs: 350,
    resyncOnJoin: true,
    onResync: () => {
      scheduleProfileRefresh();
      dispatchThreadsRepliesResync();
    },
    onEvent: (payload) => {
      const table = payload.table ?? "social_posts";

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
            typeof row.parent_id === "string" && typeof row.id === "string"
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
    toast.success(res.following ? `Mengikuti @${creator.handle}` : `Berhenti mengikuti @${creator.handle}`);
    onRefresh?.();
  }

  async function handleChatCreator() {
    if (!isAuthenticated) {
      void navigate({ to: "/auth" });
      return;
    }
    if (!creator.verifiedStore) {
      toast.info("Kreator ini belum membuka toko di Ebrystore.");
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
          body: `Halo ${creator.verifiedStore.name}, saya mengunjungi profil Threads Anda di Ebrystore dan ingin bertanya.`,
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
    toast.success(`Link bio /u/${creator.handle} disalin!`);
    window.setTimeout(() => setCopiedBio(false), 1800);
  }

  const actions: ThreadCardActions = {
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
        if (res.ok) toast.success(res.reposted ? "Diposting ulang." : "Posting ulang dibatalkan.");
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
        if (res.ok) toast.success(res.bookmarked ? "Utas disimpan." : "Dihapus dari tersimpan.");
        void queryClient.invalidateQueries({ queryKey: ["threads-profile-bookmarks"] });
        onRefresh?.();
      });
    },
    onFollow: (uid) => {
      if (!isAuthenticated) return;
      void followFn({ data: { targetUserId: uid } }).then(() => onRefresh?.());
    },
    onDelete: (pid) => {
      if (!isAuthenticated) return;
      void deleteFn({ data: { postId: pid } }).then((res) => {
        if (res.ok) toast.success("Utas dihapus.");
        onRefresh?.();
      });
    },
    onReport: (pid: string, reason: ThreadReportReason) => {
      void reportFn({ data: { postId: pid, reason, details: "" } }).then((res) => {
        if (res.ok) toast.success("Laporan diterima.");
      });
    },
    onOpenLightbox: (items, index) => setLightbox({ items, index }),
    onShare: (p) => setSharePost(p),
    onReplyCreated: () => onRefresh?.(),
  };

  const [failedBanner, setFailedBanner] = useState<string | null>(null);
  const banner = isRenderableImageUrl(creator.bannerUrl) && failedBanner !== creator.bannerUrl ? creator.bannerUrl : null;
  const catalogCount = products.length + services.length;

  const tabs: Array<{ id: ProfileTab; label: string }> = creator.isSelf
    ? [
      { id: "threads", label: "Utas" },
      { id: "replies", label: "Balasan" },
      { id: "reels", label: "Reels" },
      ...(catalogCount > 0 ? [{ id: "catalog" as const, label: "Katalog" }] : []),
      { id: "bookmarks", label: "Tersimpan" },
    ]
    : [
      { id: "threads", label: "Utas" },
      { id: "replies", label: "Balasan" },
      { id: "reels", label: "Reels" },
      { id: "catalog", label: `Katalog${catalogCount > 0 ? ` (${catalogCount})` : ""}` },
    ];

  return (
    <div className="mx-auto w-full max-w-[640px]">
      {/* Elevated Meta Threads Profile Column (edge-to-edge on mobile, rounded-3xl on desktop) */}
      <div className="threads-stage-column -mx-4 overflow-hidden border-y sm:mx-0 sm:rounded-[28px] sm:border">
        {/* Authentic Meta Threads Profile Header */}
        <header className="px-5 pb-4 sm:px-6">
          {banner || creator.isSelf ? (
            <div className="relative -mx-5 aspect-[3/1] max-h-52 border-b border-border bg-surface-selected sm:-mx-6">
              {banner ? <img src={banner} alt="" className="size-full object-cover" referrerPolicy="no-referrer" onError={() => setFailedBanner(banner)} /> : null}
              {creator.isSelf ? (
                <button type="button" onClick={() => setEditOpen(true)} className="absolute right-3 top-3 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring">
                  <ImagePlus className="size-4" aria-hidden="true" /> {banner ? "Edit banner" : "Tambah banner"}
                </button>
              ) : null}
            </div>
          ) : null}
          <div className={cn("flex items-start justify-between gap-4", banner || creator.isSelf ? "pt-4" : "pt-6")}>
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="flex items-center gap-1.5">
                <h1 className="truncate font-display text-[23px] font-extrabold leading-tight tracking-tight text-foreground sm:text-[26px]">
                  {creator.displayName}
                </h1>
                {creator.verifiedStore ? (
                  <BadgeCheck
                    className="size-5 shrink-0 text-accent"
                    aria-label="Kreator dan toko terverifikasi"
                  />
                ) : null}
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="text-[14.5px] font-medium text-foreground/90">
                  {creator.handle}
                </span>
                <span className="rounded-full bg-foreground/[0.06] px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                  ebrystore.my.id
                </span>
              </div>
            </div>

            {creator.isSelf ? (
              <button type="button" aria-label="Edit foto profil" className="relative shrink-0 rounded-full focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setEditOpen(true)}>
                <AuthorAvatar authorId={creator.id} displayName={creator.displayName} avatarUrl={creator.avatarUrl} size="profile" />
                <span className="absolute bottom-0 right-0 grid size-7 place-items-center rounded-full border-2 border-card bg-primary text-primary-foreground"><Pencil className="size-3.5" aria-hidden="true" /></span>
              </button>
            ) : <AuthorAvatar authorId={creator.id} displayName={creator.displayName} avatarUrl={creator.avatarUrl} size="profile" />}
          </div>

          {/* Crisp Threads Bio */}
          {creator.bio ? (
            <p className="mt-3.5 whitespace-pre-line text-[15px] leading-[1.46] text-foreground">
              {creator.bio}
            </p>
          ) : creator.isSelf ? (
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              className="mt-3 text-sm text-muted-foreground hover:text-foreground"
            >
              + Tambahkan bio singkat agar kreator dan pembeli mengenal Anda
            </button>
          ) : null}

          {/* Followers & Store link row (exact Threads subtle grey metadata row) */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[14px] text-muted-foreground">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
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
                    className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
                  >
                    <Store className="size-3.5" aria-hidden="true" />
                    <span>{creator.verifiedStore.name}</span>
                  </Link>
                </>
              ) : null}
            </div>

            {creator.isSelf ? (
              <Link
                to="/dashboard/pengaturan"
                aria-label="Pengaturan akun"
                className="grid size-9 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
              >
                <Settings className="size-4" aria-hidden="true" />
              </Link>
            ) : null}
          </div>

          {/* Full-width Meta Threads 2-Button Action Row */}
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            {creator.isSelf ? (
              <>
                <button
                  type="button"
                  onClick={() => setEditOpen(true)}
                  className="inline-flex min-h-10 items-center justify-center rounded-xl border border-border bg-transparent px-4 text-sm font-semibold text-foreground transition-colors hover:bg-foreground/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Edit profil
                </button>
                <button
                  type="button"
                  onClick={handleShareProfile}
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-transparent px-4 text-sm font-semibold text-foreground transition-colors hover:bg-foreground/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {copiedBio ? (
                    <>
                      <Check className="size-4 text-accent" aria-hidden="true" />
                      <span>Tersalin</span>
                    </>
                  ) : (
                    <>
                      <Share2 className="size-4" aria-hidden="true" />
                      <span>Bagikan profil</span>
                    </>
                  )}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void handleFollowToggle()}
                  className={cn(
                    "inline-flex min-h-10 items-center justify-center rounded-xl px-4 text-sm font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isFollowed
                      ? "border border-border bg-transparent text-foreground hover:bg-foreground/[0.04]"
                      : "bg-foreground text-background hover:opacity-90",
                  )}
                >
                  {isFollowed ? "Mengikuti" : "Ikuti"}
                </button>
                {creator.verifiedStore ? (
                  <button
                    type="button"
                    disabled={openingChat}
                    onClick={() => void handleChatCreator()}
                    className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-transparent px-4 text-sm font-semibold text-foreground transition-colors hover:bg-foreground/[0.04] disabled:opacity-60"
                  >
                    {openingChat ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <MessageCircle className="size-4 text-accent" aria-hidden="true" />
                    )}
                    <span>Chat Toko</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleShareProfile}
                    className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-transparent px-4 text-sm font-semibold text-foreground transition-colors hover:bg-foreground/[0.04]"
                  >
                    <Copy className="size-4" aria-hidden="true" />
                    <span>Salin Bio</span>
                  </button>
                )}
              </>
            )}
          </div>

          {/* Sleek Single-Line Marketplace Utility Strip (ONLY on own profile, zero bulky boxes) */}
          {creator.isSelf && isAuthenticated ? (
            <div className="mt-4 flex items-center gap-2 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setTopupOpen(true)}
                className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full bg-foreground/[0.05] px-3 text-xs font-semibold text-foreground transition-colors hover:bg-foreground/[0.09]"
              >
                <Wallet className="size-3.5 text-accent" aria-hidden="true" />
                <span className="tabular-nums">{formatRupiah(creditQ.data?.balance ?? 0)}</span>
                <Plus className="size-3 text-muted-foreground" aria-hidden="true" />
              </button>
              <Link
                to="/dashboard/pesanan"
                search={{ filter: "all" }}
                className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full bg-foreground/[0.05] px-3 text-xs font-semibold text-foreground transition-colors hover:bg-foreground/[0.09]"
              >
                <ReceiptText className="size-3.5 text-muted-foreground" aria-hidden="true" />
                <span>{summaryQ.data?.activeOrders ?? 0} Pesanan</span>
              </Link>
              <Link
                to="/dashboard/produk-saya"
                className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full bg-foreground/[0.05] px-3 text-xs font-semibold text-foreground transition-colors hover:bg-foreground/[0.09]"
              >
                <Package className="size-3.5 text-muted-foreground" aria-hidden="true" />
                <span>{summaryQ.data?.entitlements ?? 0} Produk</span>
              </Link>
              <Link
                to="/seller"
                className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full bg-accent/12 px-3 text-xs font-semibold text-accent transition-colors hover:bg-accent/20"
              >
                <Store className="size-3.5" aria-hidden="true" />
                <span>{creator.verifiedStore ? "Kelola Toko" : "Buka Toko"}</span>
              </Link>
            </div>
          ) : null}
        </header>

        {/* Authentic Full-Width Equal Threads Profile Tabs */}
        <nav
          role="tablist"
          aria-label="Tab profil Threads"
          className="grid border-b border-border/80"
          style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
        >
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className={cn(
                  "threads-tab min-h-12 text-center text-[14px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t.label}
              </button>
            );
          })}
        </nav>

        {/* Quick Compose bar at top of own "Utas" tab (authentic Threads own-profile UX!) */}
        {creator.isSelf && tab === "threads" ? (
          <div className="flex items-center gap-3 border-b border-border/75 px-5 py-3.5">
            <AuthorAvatar authorId={creator.id} displayName={creator.displayName} avatarUrl={creator.avatarUrl} />
            <button
              type="button"
              onClick={() => {
                setReplyTarget(null);
                setQuoteTarget(null);
                setComposeOpen(true);
              }}
              className="flex min-h-10 flex-1 items-center text-left text-[15px] text-muted-foreground hover:text-foreground"
            >
              Apa yang baru?
            </button>
            <button
              type="button"
              onClick={() => {
                setReplyTarget(null);
                setQuoteTarget(null);
                setComposeOpen(true);
              }}
              className="min-h-9 rounded-xl border border-border px-4 text-xs font-semibold text-foreground hover:bg-foreground/[0.04]"
            >
              Posting
            </button>
          </div>
        ) : null}

        {/* Tab Contents */}
        {tab === "catalog" ? (
          <div className="space-y-2.5 p-5">
            {catalogCount === 0 ? (
              <div className="py-12 text-center">
                <Package className="mx-auto size-6 text-muted-foreground/60" aria-hidden="true" />
                <p className="mt-2.5 text-sm font-semibold text-foreground">Belum ada katalog</p>
                <p className="mt-1 text-xs text-muted-foreground">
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
            <div className="py-14 text-center">
              <Film className="mx-auto size-6 text-muted-foreground/60" aria-hidden="true" />
              <p className="mt-2.5 text-sm font-semibold text-foreground">Belum ada video Reels</p>
              <p className="mt-1 text-xs text-muted-foreground">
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
            <div className="py-14 text-center">
              <MessageCircle className="mx-auto size-6 text-muted-foreground/60" aria-hidden="true" />
              <p className="mt-2.5 text-sm font-semibold text-foreground">Belum ada balasan</p>
              <p className="mt-1 text-xs text-muted-foreground">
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
              <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
              Memuat utas tersimpan...
            </div>
          ) : (bookmarksQ.data?.items?.length ?? 0) === 0 ? (
            <div className="py-14 text-center">
              <Bookmark className="mx-auto size-6 text-muted-foreground/60" aria-hidden="true" />
              <p className="mt-2.5 text-sm font-semibold text-foreground">Belum ada utas tersimpan</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Simpan utas atau referensi produk menarik untuk dibaca lagi nanti.
              </p>
            </div>
          ) : (
            <div>
              {(bookmarksQ.data?.items ?? []).map((post) => (
                <ThreadCard
                  key={post.id}
                  post={post}
                  actions={actions}
                  viewer={creator}
                />
              ))}
            </div>
          )
        ) : threads.length === 0 ? (
          <div className="py-14 text-center">
            <AtSign className="mx-auto size-6 text-muted-foreground/60" aria-hidden="true" />
            <p className="mt-2.5 text-sm font-semibold text-foreground">Belum ada utas</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {creator.isSelf
                ? "Bagikan pemikiran, review, atau tautkan produk digital pertama Anda."
                : `@${creator.handle} belum menerbitkan utas.`}
            </p>
            {creator.isSelf ? (
              <button
                type="button"
                onClick={() => setComposeOpen(true)}
                className="mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-full bg-foreground px-5 text-xs font-bold text-background hover:opacity-90"
              >
                <Plus className="size-4" aria-hidden="true" />
                <span>Tulis Utas Pertama</span>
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

      {/* Edit Profile Modal (own profile) */}
      {creator.isSelf ? (
        <ThreadsProfileEditor
          open={editOpen}
          onOpenChange={setEditOpen}
          creator={creator}
        />
      ) : null}

      {/* Topup Dialog (own profile) */}
      {creator.isSelf ? (
        <Dialog open={topupOpen} onOpenChange={setTopupOpen}>
          <DialogContent className="max-w-md rounded-2xl">
            <DialogHeader>
              <DialogTitle className="font-display text-base">Isi Saldo Ebrystore</DialogTitle>
              <DialogDescription className="text-xs">
                Top up saldo instan untuk checkout produk digital dan jasa.
              </DialogDescription>
            </DialogHeader>
            <TopupPanel
              onPaid={() => {
                void queryClient.invalidateQueries({ queryKey: ["my-credit"] });
                setTopupOpen(false);
              }}
            />
          </DialogContent>
        </Dialog>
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
    </div>
  );
}
