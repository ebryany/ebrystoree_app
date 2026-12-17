import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  MetaArrowLeftIcon as ArrowLeft,
  MetaMaximizeIcon as Maximize2,
  MetaSendIcon as Send,
  MetaSpinnerIcon as Loader2,
} from "@/components/icons/meta-icons";
import { toast } from "sonner";

import { pushSocialToast } from "@/components/threads/social-toast";
import { AuthorAvatar, ThreadCard, type ThreadCardActions } from "@/components/threads/thread-card";
import { ThreadComposerModal } from "@/components/threads/thread-composer";
import { ThreadImageLightbox } from "@/components/threads/thread-lightbox";
import { ThreadShareModal } from "@/components/threads/thread-share-card";
import { ThreadsRightRail } from "@/components/threads/threads-right-rail";
import {
  realtimeStatusKey,
  useRealtimeRefresh,
  type RealtimeConnectionStatus,
} from "@/hooks/use-realtime-refresh";
import {
  doesRealtimeEventMatchPostIds,
  dispatchThreadsRepliesResync,
  dispatchThreadsReplyLive,
  patchThreadAuthorFromProfileRow,
  patchThreadPostFromRealtimeRow,
  readThreadRealtimeSignal,
  THREADS_REALTIME_SIGNALS,
} from "@/lib/social-threads-realtime";
import {
  createThreadChain,
  deleteThreadPost,
  getSocialBootstrap,
  getThreadDetail,
  reportThreadPost,
  toggleThreadBookmark,
  toggleThreadLike,
  toggleThreadReaction,
  toggleThreadRepost,
  toggleUserFollow,
} from "@/lib/social-threads.functions";
import {
  THREAD_MAX_CHARS,
  applyOptimisticReaction,
  type SocialMediaItem,
  type ThreadPostItem,
  type ThreadReactionKey,
  type ThreadReportReason,
} from "@/lib/social-threads.shared";

export const Route = createFileRoute("/_authenticated/dashboard/thread/$id")({
  head: () => ({
    meta: [
      { title: "Detail Kiriman | Teras Ebrystore" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ThreadDetailPage,
});

function ThreadDetailPage() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [composeOpen, setComposeOpen] = useState(false);
  const [replyTarget, setReplyTarget] = useState<ThreadPostItem | null>(null);
  const [quoteTarget, setQuoteTarget] = useState<ThreadPostItem | null>(null);
  const [sharePost, setSharePost] = useState<ThreadPostItem | null>(null);
  const [lightbox, setLightbox] = useState<{ items: SocialMediaItem[]; index: number } | null>(null);
  const [inlineReplyDraft, setInlineReplyDraft] = useState("");
  const [sendingInlineReply, setSendingInlineReply] = useState(false);

  const detailFn = useServerFn(getThreadDetail);
  const bootstrapFn = useServerFn(getSocialBootstrap);
  const createReplyFn = useServerFn(createThreadChain);
  const likeFn = useServerFn(toggleThreadLike);
  const reactFn = useServerFn(toggleThreadReaction);
  const repostFn = useServerFn(toggleThreadRepost);
  const bookmarkFn = useServerFn(toggleThreadBookmark);
  const followFn = useServerFn(toggleUserFollow);
  const deleteFn = useServerFn(deleteThreadPost);
  const reportFn = useServerFn(reportThreadPost);

  const detailKey = useMemo(() => ["thread-detail", id], [id]);

  const detailQ = useQuery({
    queryKey: detailKey,
    queryFn: () => detailFn({ data: { id } }),
  });

  const bootstrapQ = useQuery({
    queryKey: ["social-bootstrap"],
    queryFn: () => bootstrapFn({}),
    staleTime: 60_000,
  });

  const detailChannel = `thread-detail-${id}`;
  const realtimeStatusQ = useQuery<RealtimeConnectionStatus | undefined>({
    queryKey: realtimeStatusKey(detailChannel),
    queryFn: () => undefined,
    enabled: false,
  });

  const resyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const relevantIdsRef = useRef<Set<string>>(new Set([id]));

  useEffect(() => {
    const ids = new Set<string>([id]);
    const data = detailQ.data;
    if (data?.post) {
      ids.add(data.post.id);
      ids.add(data.post.targetPostId);
      if (data.post.rootId) ids.add(data.post.rootId);
      if (data.post.quotedPost) ids.add(data.post.quotedPost.id);
    }
    for (const a of data?.ancestors ?? []) {
      ids.add(a.id);
      ids.add(a.targetPostId);
      if (a.quotedPost) ids.add(a.quotedPost.id);
    }
    for (const r of data?.replies ?? []) {
      ids.add(r.id);
      ids.add(r.targetPostId);
      if (r.quotedPost) ids.add(r.quotedPost.id);
    }
    relevantIdsRef.current = ids;
  }, [detailQ.data, id]);

  useEffect(() => {
    return () => {
      if (resyncTimerRef.current) clearTimeout(resyncTimerRef.current);
    };
  }, []);

  const scheduleDetailResync = useCallback(() => {
    if (resyncTimerRef.current) clearTimeout(resyncTimerRef.current);
    resyncTimerRef.current = setTimeout(() => {
      resyncTimerRef.current = null;
      void queryClient.invalidateQueries({ queryKey: detailKey });
    }, 260);
  }, [detailKey, queryClient]);

  useRealtimeRefresh({
    channel: detailChannel,
    tables: ["social_posts", "social_profiles", THREADS_REALTIME_SIGNALS],
    keys: [],
    debounceMs: 250,
    resyncOnJoin: true,
    onResync: () => {
      scheduleDetailResync();
      dispatchThreadsRepliesResync();
    },
    onEvent: (payload) => {
      const table = payload.table ?? "social_posts";
      if (table === "social_posts") {
        if (payload.eventType === "INSERT" && payload.new) {
          const row = payload.new;
          if (doesRealtimeEventMatchPostIds(table, row, relevantIdsRef.current)) {
            scheduleDetailResync();
            if (typeof row.parent_id === "string" && typeof row.id === "string") {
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
        if (payload.eventType === "UPDATE" && payload.new) {
          const row = payload.new;
          if (!doesRealtimeEventMatchPostIds(table, row, relevantIdsRef.current)) return;
          queryClient.setQueryData(detailKey, (old: any) => {
            if (!old) return old;
            const nextPost = old.post ? patchThreadPostFromRealtimeRow(old.post, row) : null;
            const nextAncestors = (old.ancestors ?? [])
              .map((a: ThreadPostItem) => patchThreadPostFromRealtimeRow(a, row))
              .filter(Boolean);
            const nextReplies = (old.replies ?? [])
              .map((r: ThreadPostItem) => patchThreadPostFromRealtimeRow(r, row))
              .filter(Boolean);
            return { ...old, post: nextPost, ancestors: nextAncestors, replies: nextReplies };
          });
        }
        return;
      }

      if (table === THREADS_REALTIME_SIGNALS) {
        const signal = readThreadRealtimeSignal(payload.new);
        if (!signal) return;
        if (signal.kind === "deleted") {
          scheduleDetailResync();
          dispatchThreadsRepliesResync();
          return;
        }
        if (
          relevantIdsRef.current.has(signal.postId) ||
          (signal.parentId && relevantIdsRef.current.has(signal.parentId))
        ) {
          scheduleDetailResync();
        }
        if (signal.parentId) dispatchThreadsRepliesResync(signal.parentId);
        return;
      }

      if (table === "social_profiles" && payload.eventType === "UPDATE" && payload.new) {
        const row = payload.new;
        queryClient.setQueryData(detailKey, (old: any) => {
          if (!old) return old;
          return {
            ...old,
            post: old.post ? patchThreadAuthorFromProfileRow(old.post, row) : null,
            ancestors: (old.ancestors ?? []).map((a: ThreadPostItem) =>
              patchThreadAuthorFromProfileRow(a, row),
            ),
            replies: (old.replies ?? []).map((r: ThreadPostItem) =>
              patchThreadAuthorFromProfileRow(r, row),
            ),
          };
        });
      }
    },
  });

  const invalidateAll = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: detailKey });
    void queryClient.invalidateQueries({ queryKey: ["threads-feed"] });
  }, [detailKey, queryClient]);

  const patchDetailPosts = useCallback(
    (updater: (item: ThreadPostItem) => ThreadPostItem) => {
      queryClient.setQueryData(detailKey, (old: any) => {
        if (!old) return old;
        return {
          ...old,
          post: old.post ? updater(old.post) : null,
          ancestors: (old.ancestors ?? []).map(updater),
          replies: (old.replies ?? []).map(updater),
        };
      });
    },
    [detailKey, queryClient],
  );

  const actions: ThreadCardActions = useMemo(
    () => ({
      onLike: (p) => {
        const nextLiked = !p.viewerLiked;
        const delta = nextLiked ? 1 : -1;
        patchDetailPosts((item) =>
          item.targetPostId === p.targetPostId
            ? { ...item, viewerLiked: nextLiked, likesCount: Math.max(0, item.likesCount + delta) }
            : item,
        );
        void likeFn({ data: { postId: p.targetPostId } }).then((res) => {
          if (!res.ok) {
            toast.error(res.error);
            invalidateAll();
          }
        });
      },
      onReact: (p, reaction: ThreadReactionKey) => {
        patchDetailPosts((item) =>
          item.targetPostId === p.targetPostId
            ? { ...item, reactions: applyOptimisticReaction(item.reactions, reaction) }
            : item,
        );
        void reactFn({ data: { postId: p.targetPostId, reaction } }).then((res) => {
          if (!res.ok) {
            toast.error(res.error);
            invalidateAll();
            return;
          }
          patchDetailPosts((item) =>
            item.targetPostId === p.targetPostId ? { ...item, reactions: res.reactions } : item,
          );
        });
      },
      onReply: (p) => {
        setQuoteTarget(null);
        setReplyTarget(p);
        setComposeOpen(true);
      },
      onRepost: (p) => {
        const nextReposted = !p.viewerReposted;
        const delta = nextReposted ? 1 : -1;
        patchDetailPosts((item) =>
          item.targetPostId === p.targetPostId
            ? {
              ...item,
              viewerReposted: nextReposted,
              repostsCount: Math.max(0, item.repostsCount + delta),
            }
            : item,
        );
        void repostFn({ data: { postId: p.targetPostId } }).then((res) => {
          if (!res.ok) {
            toast.error(res.error);
            invalidateAll();
            return;
          }
          pushSocialToast({
            id: `repost:${p.targetPostId}`,
            kind: res.reposted ? "repost" : "unrepost",
            message: res.reposted ? "Diposting ulang" : "Posting ulang dibatalkan",
          });
        });
      },
      onQuote: (p) => {
        setReplyTarget(null);
        setQuoteTarget(p);
        setComposeOpen(true);
      },
      onBookmark: (p) => {
        const nextSaved = !p.viewerBookmarked;
        patchDetailPosts((item) =>
          item.targetPostId === p.targetPostId ? { ...item, viewerBookmarked: nextSaved } : item,
        );
        void bookmarkFn({ data: { postId: p.targetPostId } }).then((res) => {
          if (!res.ok) {
            toast.error(res.error);
            invalidateAll();
            return;
          }
          pushSocialToast({
            id: `bookmark:${p.targetPostId}`,
            kind: res.bookmarked ? "bookmark" : "unbookmark",
            message: res.bookmarked ? "Utas disimpan" : "Dihapus dari tersimpan",
          });
        });
      },
      onFollow: (uid) => {
        const cached = queryClient.getQueryData<{
          post?: ThreadPostItem | null;
          ancestors?: ThreadPostItem[];
          replies?: ThreadPostItem[];
        }>(detailKey);
        const allPosts = [
          ...(cached?.post ? [cached.post] : []),
          ...(cached?.ancestors ?? []),
          ...(cached?.replies ?? []),
        ];
        const actor = allPosts.find((item) => item.author.id === uid)?.author;
        void followFn({ data: { targetUserId: uid } }).then((res) => {
          if (!res.ok) toast.error(res.error);
          else {
            const who = actor?.handle ? `@${actor.handle}` : actor?.displayName;
            pushSocialToast({
              id: `follow:${uid}`,
              kind: res.following ? "follow" : "unfollow",
              message: res.following
                ? who
                  ? `Mengikuti ${who}`
                  : "Mengikuti akun ini"
                : who
                  ? `Berhenti mengikuti ${who}`
                  : "Berhenti mengikuti",
              actorName: actor?.displayName,
              actorHandle: actor?.handle,
              actorAvatarUrl: actor?.avatarUrl,
              action: {
                label: "Urungkan",
                onClick: () => {
                  void followFn({ data: { targetUserId: uid } }).then(() => {
                    invalidateAll();
                    void queryClient.invalidateQueries({ queryKey: ["social-bootstrap"] });
                  });
                },
              },
            });
          }
          invalidateAll();
          void queryClient.invalidateQueries({ queryKey: ["social-bootstrap"] });
        });
      },
      onDelete: (pid) => {
        void deleteFn({ data: { postId: pid } }).then((res) => {
          if (!res.ok) {
            toast.error(res.error);
            return;
          }
          pushSocialToast({ id: `delete:${pid}`, kind: "delete", message: "Utas dihapus" });
          void queryClient.invalidateQueries({ queryKey: ["threads-feed"] });
          if (pid === id) {
            void navigate({ to: "/dashboard" });
          } else {
            invalidateAll();
          }
        });
      },
      onReport: (pid: string, reason: ThreadReportReason) => {
        void reportFn({ data: { postId: pid, reason, details: "" } }).then((res) => {
          if (!res.ok) toast.error(res.error);
          else pushSocialToast({ id: `report:${pid}`, kind: "report", message: "Laporan diterima" });
        });
      },
      onOpenLightbox: (items, index) => setLightbox({ items, index }),
      onShare: (p) => setSharePost(p),
    }),
    [
      bookmarkFn,
      deleteFn,
      detailKey,
      followFn,
      id,
      invalidateAll,
      likeFn,
      navigate,
      patchDetailPosts,
      queryClient,
      reactFn,
      reportFn,
      repostFn,
    ],
  );

  const me = bootstrapQ.data?.me ?? null;
  const post = detailQ.data?.post ?? null;
  const ancestors = detailQ.data?.ancestors ?? [];
  const replies = detailQ.data?.replies ?? [];

  async function handleInlineReplySubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const cleaned = inlineReplyDraft.trim();
    if (!post || !cleaned || sendingInlineReply) return;
    setSendingInlineReply(true);
    try {
      const res = await createReplyFn({
        data: {
          segments: [{ body: cleaned, media: [], postKind: "thread" }],
          parentId: post.targetPostId,
          quotePostId: null,
          replyPolicy: "everyone",
        },
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setInlineReplyDraft("");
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
          id: `inline-reply:${res.firstPost?.id ?? Date.now()}`,
          kind: "reply",
          message: "Balasan dikirim",
        });
      }
      invalidateAll();
    } catch {
      toast.error("Balasan gagal dikirim. Coba lagi.");
    } finally {
      setSendingInlineReply(false);
    }
  }

  return (
    <div className="flex w-full min-w-0 items-start gap-6">
      <div className="w-full min-w-0 flex-1">
        <div className="threads-stage-column min-h-[calc(100dvh-5rem)] min-w-0 max-w-full teras-center-stage md:min-h-[calc(100dvh-6rem)] md:rounded-xl md:border md:border-border">
          <header className="teras-ios-glass-bar sticky top-[56px] z-20 flex items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5 md:rounded-t-xl lg:top-[64px]">
            <div className="flex items-center gap-3">
              <Link
                to="/dashboard"
                aria-label="Kembali ke Teras"
                className="ios-press grid size-9 place-items-center rounded-full border border-border bg-card text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
              </Link>
              <h1 className="font-display text-base font-bold tracking-[-0.02em] text-foreground">
                Kiriman Teras
              </h1>
            </div>
            {realtimeStatusQ.data === "subscribed" ? (
              <span
                title="Pembaruan langsung aktif"
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-0.5 text-[10.5px] font-semibold text-foreground/85"
              >
                <span className="size-1.5 rounded-full bg-[#3B6300] dark:bg-[#C6F432]" aria-hidden="true" />
                Live
              </span>
            ) : null}
          </header>

          {detailQ.isPending ? (
            <div aria-label="Memuat detail utas" className="divide-y divide-border/70">
              <div className="space-y-3.5 px-4 py-5 sm:px-5">
                <div className="flex items-center gap-3">
                  <div className="size-10 animate-pulse rounded-full bg-muted motion-reduce:animate-none" />
                  <div className="space-y-1.5">
                    <div className="h-3.5 w-32 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                    <div className="h-3 w-20 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                  </div>
                </div>
                <div className="space-y-2 pt-1">
                  <div className="h-4 w-full animate-pulse rounded bg-muted motion-reduce:animate-none" />
                  <div className="h-4 w-5/6 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                  <div className="h-4 w-2/3 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                </div>
              </div>
              {[0, 1].map((idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-[40px_minmax(0,1fr)] gap-3 px-4 py-4 sm:px-5"
                >
                  <div className="size-9 animate-pulse rounded-full bg-muted motion-reduce:animate-none" />
                  <div className="space-y-2">
                    <div className="h-3 w-28 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                    <div className="h-3.5 w-4/5 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                  </div>
                </div>
              ))}
            </div>
          ) : !post ? (
            <div className="space-y-3 p-8 text-center">
              <p className="font-display text-sm font-bold text-foreground">Utas tidak ditemukan</p>
              <p className="text-xs text-muted-foreground">
                Utas mungkin telah dihapus oleh penulisnya.
              </p>
              <Link
                to="/dashboard"
                className="inline-flex min-h-10 items-center rounded-full bg-[#C6F432] px-4 text-xs font-semibold text-[#08090A] transition-colors hover:bg-[#B8E622]"
              >
                Kembali ke Linimasa
              </Link>
            </div>
          ) : (
            <div>
              {/* Ancestor thread chain */}
              {ancestors.map((anc, idx) => (
                <ThreadCard
                  key={anc.id}
                  post={anc}
                  actions={actions}
                  connectTop={idx > 0}
                  connectBottom
                />
              ))}

              {/* Focal thread post */}
              <ThreadCard
                post={post}
                actions={actions}
                focal
                connectTop={ancestors.length > 0}
              />

              {/* Komposer Balasan Inline Nyata (selaras komposer terbuka Beranda) */}
              <form
                onSubmit={(e) => void handleInlineReplySubmit(e)}
                aria-label={`Balas @${post.author.handle}`}
                aria-busy={sendingInlineReply}
                className="border-b border-border/75 bg-surface/40 px-4 py-3.5 sm:px-5"
              >
                <div className="flex items-start gap-3">
                  <div className="pt-0.5">
                    <AuthorAvatar
                      displayName={me?.displayName ?? "Anda"}
                      avatarUrl={me?.avatarUrl ?? null}
                      size="sm"
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-2">
                    <textarea
                      rows={1}
                      maxLength={THREAD_MAX_CHARS}
                      value={inlineReplyDraft}
                      onChange={(e) => setInlineReplyDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                          e.preventDefault();
                          if (inlineReplyDraft.trim() && !sendingInlineReply) {
                            e.currentTarget.form?.requestSubmit();
                          }
                        }
                      }}
                      placeholder={
                        post.autoDm
                          ? `Ketik "${post.autoDm.keyword}" atau balas @${post.author.handle}...`
                          : `Tulis balasan untuk @${post.author.handle}...`
                      }
                      aria-label={`Tulis balasan untuk @${post.author.handle}`}
                      className="threads-textarea w-full resize-none rounded-xl border border-border/80 bg-card px-3.5 py-2.5 text-base leading-snug text-foreground outline-none placeholder:text-muted-foreground/75 focus:border-primary focus-visible:ring-2 focus-visible:ring-ring sm:text-[14.5px]"
                    />

                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setQuoteTarget(null);
                          setReplyTarget(post);
                          setComposeOpen(true);
                        }}
                        className="ios-press inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Maximize2 className="size-3.5 text-primary" aria-hidden="true" />
                        <span>Lampirkan foto / produk</span>
                      </button>

                      <div className="flex items-center gap-2">
                        {inlineReplyDraft.length > 0 ? (
                          <span className="text-[11px] tabular-nums text-muted-foreground">
                            {inlineReplyDraft.length}/{THREAD_MAX_CHARS}
                          </span>
                        ) : null}
                        <button
                          type="submit"
                          disabled={sendingInlineReply || inlineReplyDraft.trim().length === 0}
                          className="ios-press inline-flex h-9 items-center gap-1.5 rounded-full bg-[#C6F432] px-4 text-xs font-semibold text-[#08090A] transition-colors hover:bg-[#B8E622] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {sendingInlineReply ? (
                            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Send active className="size-3.5" aria-hidden="true" />
                          )}
                          <span>Balas</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </form>

              {/* Chronological replies */}
              <section aria-label="Balasan utas">
                <div className="border-b border-border/75 px-4 py-2.5 text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground sm:px-5">
                  Balasan ({replies.length})
                </div>
                {replies.length === 0 ? (
                  <p className="px-5 py-10 text-center text-xs text-muted-foreground">
                    Belum ada balasan. Jadilah yang pertama menanggapi utas ini.
                  </p>
                ) : (
                  replies.map((reply: ThreadPostItem, rIdx: number) => (
                    <ThreadCard
                      key={reply.id}
                      post={reply}
                      actions={actions}
                      viewer={me}
                      connectTop={rIdx > 0}
                      connectBottom={rIdx < replies.length - 1}
                    />
                  ))
                )}
              </section>
            </div>
          )}
        </div>
      </div>

      <ThreadsRightRail
        me={me}
        trendingTags={bootstrapQ.data?.trendingTags ?? []}
        suggestedCreators={bootstrapQ.data?.suggestedCreators ?? []}
        activeTag={null}
        onSelectTag={() => {
          void navigate({ to: "/dashboard" });
        }}
        onFollowCreator={(uid) => actions.onFollow(uid)}
      />

      <ThreadComposerModal
        open={composeOpen}
        onOpenChange={setComposeOpen}
        me={me}
        replyTo={replyTarget}
        quotePost={quoteTarget}
        onPublished={() => invalidateAll()}
      />

      <ThreadShareModal
        post={sharePost}
        viewerHandle={me?.handle}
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
