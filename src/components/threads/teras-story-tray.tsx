import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  MetaBellSlashIcon,
  MetaImagePlusIcon,
  MetaPlayIcon,
  MetaPlusIcon,
} from "@/components/icons/meta-icons";

import { listActiveTerasStories } from "@/lib/social-stories.functions";
import {
  getStoryCanvasPreset,
  type StoryGroup,
  type StoryMediaType,
} from "@/lib/social-stories.shared";
import type { SocialAuthor } from "@/lib/social-threads.shared";
import { cn, isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";
import {
  StoryCanvasTextIcon,
  TerasProductIcon,
  TerasStoryIcon,
  TerasStoryRing,
} from "./teras-brand";
import {
  TerasStoryComposer,
  type StoryComposerStickerPanel,
} from "./teras-story-composer";
import { TerasStoryViewer } from "./teras-story-viewer";
import { AuthorAvatar } from "./thread-card";

function StoryCardBackdrop({ group }: { group: StoryGroup }) {
  const latest = group.stories[group.stories.length - 1];
  if (!latest) return <div className="size-full bg-[#08090A]" />;

  if (latest.storyType === "text") {
    const preset = getStoryCanvasPreset(latest.textStyle?.preset);
    return (
      <div
        className={cn(
          "flex size-full items-center justify-center px-2.5 pb-7 pt-10 text-center",
          preset.bgClass,
        )}
      >
        <p
          className={cn(
            "line-clamp-4 break-words text-[10.5px] leading-[1.35]",
            preset.textClass,
            latest.textStyle?.font === "display" && "font-display font-bold",
            latest.textStyle?.font === "sans" && "font-sans font-semibold",
            latest.textStyle?.font === "mono" && "font-mono text-[9.5px]",
          )}
        >
          {latest.caption}
        </p>
      </div>
    );
  }

  const previewImg = latest.posterUrl || (latest.storyType === "image" ? latest.mediaUrl : null);
  if (previewImg) {
    return (
      <img
        src={previewImg}
        alt={`Pratinjau Story ${group.author.displayName}`}
        loading="lazy"
        decoding="async"
        className="size-full object-cover transition-transform duration-300 group-hover/story:scale-[1.04]"
      />
    );
  }

  // Video tanpa poster fallback
  return (
    <div className="flex size-full flex-col items-center justify-center gap-1 bg-[#08090A] text-white/85">
      <span className="grid size-9 place-items-center rounded-full border border-white/20 bg-white/10">
        <MetaPlayIcon active className="size-4" aria-hidden="true" />
      </span>
      <span className="text-[10px] font-medium text-white/70">Video</span>
    </div>
  );
}

/**
 * Tray Terpadu di puncak Beranda Teras:
 * - Mini switcher `[Story | Catatan 24j]` dengan ikon Ebry Precision Duotone.
 * - Kartu portrait full-bleed bergaya Precision Editorial + cincin segmen jumlah slide
 *   + quick-launch studio berbasis `@container` saat belum ada Story aktif.
 */
export function TerasStoryTray({
  me,
  notesSlot,
}: {
  me: SocialAuthor | null;
  notesSlot: ReactNode;
}) {
  const fetchStories = useServerFn(listActiveTerasStories);
  const storiesQ = useQuery({
    queryKey: ["teras-stories"],
    queryFn: () => fetchStories(),
    enabled: Boolean(me),
    staleTime: 30_000,
  });

  const [trayTab, setTrayTab] = useState<"stories" | "notes">("stories");
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerMode, setComposerMode] = useState<StoryMediaType>("image");
  const [composerStickerPanel, setComposerStickerPanel] =
    useState<StoryComposerStickerPanel>("none");
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerIndex, setViewerIndex] = useState(0);
  const [seenIds, setSeenIds] = useState<Set<string>>(() => new Set());

  const setupRequired = Boolean(storiesQ.data?.setupRequired);

  // Terapkan status telah dilihat secara optimistik agar cincin langsung sinkron
  const { myGroup, otherGroups, allViewerGroups } = useMemo(() => {
    const patchGroup = (g: StoryGroup | null): StoryGroup | null => {
      if (!g) return null;
      const stories = g.stories.map((s) =>
        seenIds.has(s.id) ? { ...s, viewerSeen: true } : s,
      );
      const unseenCount = stories.filter((s) => !s.viewerSeen).length;
      return { ...g, stories, unseenCount };
    };
    const mine = patchGroup(storiesQ.data?.myGroup ?? null);
    const others = (storiesQ.data?.groups ?? [])
      .map((g) => patchGroup(g)!)
      .filter(Boolean);
    const merged: StoryGroup[] = [...(mine ? [mine] : []), ...others];
    return { myGroup: mine, otherGroups: others, allViewerGroups: merged };
  }, [storiesQ.data, seenIds]);

  const activeAuthorCount = (myGroup ? 1 : 0) + otherGroups.length;

  function openComposerWith(
    mode: StoryMediaType,
    stickerPanel: StoryComposerStickerPanel = "none",
  ) {
    setComposerMode(mode);
    setComposerStickerPanel(stickerPanel);
    setComposerOpen(true);
  }

  function openViewerAtGroup(groupId: string) {
    const idx = allViewerGroups.findIndex((g) => g.author.id === groupId);
    if (idx < 0) return;
    setViewerIndex(idx);
    setViewerOpen(true);
  }

  function handleStorySeen(storyId: string) {
    setSeenIds((prev) => {
      if (prev.has(storyId)) return prev;
      const next = new Set(prev);
      next.add(storyId);
      return next;
    });
  }

  const myAvatarPreview =
    me?.avatarUrl && isRenderableImageUrl(me.avatarUrl)
      ? optimizedMediaUrl(me.avatarUrl, 240)
      : null;

  return (
    <section
      aria-label="Story dan Catatan 24 Jam Teras"
      className="border-b border-border bg-card"
    >
      {/* Header switcher arsitektural: [Story | Catatan 24j] */}
      <div className="flex items-center justify-between gap-2 px-4 pt-3.5 sm:px-5">
        <div
          role="tablist"
          aria-label="Mode sorotan 24 jam"
          className="inline-flex items-center gap-0.5 rounded-full border border-border/80 bg-surface p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={trayTab === "stories"}
            onClick={() => setTrayTab("stories")}
            className={cn(
              "ios-press inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              trayTab === "stories"
                ? "bg-[#0A0A0B] text-[#FBFBFA] dark:bg-[#C6F432] dark:text-[#08090A]"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <TerasStoryIcon
              active={trayTab === "stories"}
              className={cn(
                "size-3.5",
                trayTab === "stories"
                  ? "text-[#C6F432] dark:text-[#08090A]"
                  : "text-muted-foreground",
              )}
            />
            <span>Story</span>
            {activeAuthorCount > 0 ? (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums leading-none",
                  trayTab === "stories"
                    ? "bg-[#C6F432] text-[#08090A] dark:bg-[#08090A]/15 dark:text-[#08090A]"
                    : "bg-foreground/10 text-foreground",
                )}
              >
                {activeAuthorCount}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={trayTab === "notes"}
            onClick={() => setTrayTab("notes")}
            className={cn(
              "ios-press inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              trayTab === "notes"
                ? "bg-[#0A0A0B] text-[#FBFBFA] dark:bg-[#C6F432] dark:text-[#08090A]"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <span>Catatan 24j</span>
          </button>
        </div>

        {trayTab === "stories" && me ? (
          <button
            type="button"
            onClick={() => openComposerWith("image")}
            className="ios-press inline-flex min-h-8 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:border-foreground/30 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <MetaPlusIcon
              className="size-3.5 text-[#3B6300] dark:text-[#C6F432]"
              aria-hidden="true"
            />
            <span>Buat Story</span>
          </button>
        ) : null}
      </div>

      {/* Konten Tab Aktif */}
      {trayTab === "notes" ? (
        <div className="pt-1">{notesSlot}</div>
      ) : (
        <div className="flex items-stretch gap-3 overflow-x-auto overscroll-x-contain px-4 py-3.5 [scroll-snap-type:inline_proximity] [scrollbar-width:none] sm:px-5 [&::-webkit-scrollbar]:hidden">
          {/* Slot 1: Buat Story / Story Anda */}
          {me ? (
            myGroup ? (
              <div className="group/story relative h-[158px] w-[104px] shrink-0 snap-start overflow-hidden rounded-2xl border border-border bg-[#08090A] sm:h-[172px] sm:w-[114px]">
                <button
                  type="button"
                  onClick={() => openViewerAtGroup(myGroup.author.id)}
                  aria-label={`Tonton Story Anda (${myGroup.totalCount} slide)`}
                  className="relative block size-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <StoryCardBackdrop group={myGroup} />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#08090A]/90 via-[#08090A]/45 to-transparent" />
                  <div className="pointer-events-none absolute left-2 top-2">
                    <TerasStoryRing
                      segments={myGroup.totalCount}
                      unseenCount={myGroup.totalCount}
                      promo={myGroup.hasPromoHighlight}
                      size={36}
                    >
                      <AuthorAvatar
                        displayName={me.displayName}
                        avatarUrl={me.avatarUrl}
                        size="sm"
                      />
                    </TerasStoryRing>
                  </div>
                  <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5">
                    <p className="truncate text-[11.5px] font-semibold text-white">Story Anda</p>
                    <p className="truncate text-[10px] tabular-nums text-white/75">
                      {myGroup.totalCount} slide
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => openComposerWith("image")}
                  aria-label="Tambah slide Story baru"
                  title="Tambah slide Story baru"
                  className="ios-press absolute right-2 top-2 z-10 grid size-7 place-items-center rounded-full bg-[#C6F432] text-[#08090A] shadow-xs transition-colors hover:bg-[#B8E622] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <MetaPlusIcon className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => openComposerWith("image")}
                aria-label="Buat Story Teras baru"
                className="group/story ios-press relative h-[158px] w-[104px] shrink-0 snap-start overflow-hidden rounded-2xl border border-border/90 bg-[#08090A] text-left transition-colors hover:border-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-[172px] sm:w-[114px]"
              >
                {myAvatarPreview ? (
                  <img
                    src={myAvatarPreview}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="size-full object-cover transition-transform duration-300 group-hover/story:scale-[1.04]"
                  />
                ) : (
                  <div className="relative flex size-full items-center justify-center bg-[#111316]">
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 opacity-20 [background-image:linear-gradient(to_right,rgba(255,255,255,0.12)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.12)_1px,transparent_1px)] [background-size:18px_18px]"
                    />
                    <span className="relative font-display text-2xl font-bold tracking-tight text-[#C6F432]">
                      {(me.displayName || "A").slice(0, 1).toUpperCase()}
                    </span>
                  </div>
                )}

                {/* Scrim gelap khusus keterbacaan teks putih WCAG AA di atas foto/kanvas */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#08090A]/92 via-[#08090A]/55 to-transparent"
                />

                {/* Lencana + Electric Lime di kanan atas */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute right-2 top-2 grid size-7 place-items-center rounded-full bg-[#C6F432] text-[#08090A] shadow-xs transition-transform duration-200 group-hover/story:scale-105"
                >
                  <MetaPlusIcon className="size-3.5" />
                </span>

                <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5">
                  <span className="block text-[12px] font-semibold leading-tight text-[#FBFBFA]">
                    Buat Story
                  </span>
                  <span className="mt-0.5 block text-[10px] font-medium text-white/75">
                    Aktif 24 jam
                  </span>
                </div>
              </button>
            )
          ) : null}

          {/* Loading skeletons */}
          {storiesQ.isPending ? (
            <>
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  aria-hidden="true"
                  className="h-[158px] w-[104px] shrink-0 animate-pulse rounded-2xl border border-border/60 bg-surface motion-reduce:animate-none sm:h-[172px] sm:w-[114px]"
                />
              ))}
            </>
          ) : null}

          {/* Kartu Portrait Komunitas & Toko Diikuti */}
          {otherGroups.map((group) => (
            <button
              key={group.author.id}
              type="button"
              onClick={() => openViewerAtGroup(group.author.id)}
              aria-label={`Tonton Story ${group.author.displayName} (${group.totalCount} slide)`}
              className={cn(
                "group/story ios-press relative h-[158px] w-[104px] shrink-0 snap-start overflow-hidden rounded-2xl border border-border bg-[#08090A] text-left transition-all hover:border-foreground/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-[172px] sm:w-[114px]",
                group.isMuted && "opacity-55 hover:opacity-90",
              )}
            >
              <StoryCardBackdrop group={group} />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#08090A]/90 via-[#08090A]/45 to-transparent" />

              {/* Segmented slide-count ring di pojok kiri atas */}
              <div className="pointer-events-none absolute left-2 top-2">
                <TerasStoryRing
                  segments={group.totalCount}
                  unseenCount={group.unseenCount}
                  promo={group.hasPromoHighlight}
                  size={36}
                >
                  <AuthorAvatar
                    displayName={group.author.displayName}
                    avatarUrl={group.author.avatarUrl}
                    size="sm"
                  />
                </TerasStoryRing>
              </div>

              {/* Badge promo produk atau jumlah slide di pojok kanan atas */}
              {group.isMuted ? (
                <span className="pointer-events-none absolute right-2 top-2 grid size-6 place-items-center rounded-full bg-black/70 text-white/80">
                  <MetaBellSlashIcon className="size-3" aria-hidden="true" />
                </span>
              ) : group.hasPromoHighlight ? (
                <span
                  title="Terdapat tautan produk atau promo"
                  className="pointer-events-none absolute right-2 top-2 grid size-6 place-items-center rounded-full border border-[#C6F432]/40 bg-[#08090A]/85 text-[#C6F432]"
                >
                  <TerasProductIcon active className="size-3" />
                </span>
              ) : group.totalCount > 1 ? (
                <span className="pointer-events-none absolute right-2 top-2 rounded-full bg-black/70 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white">
                  {group.totalCount}
                </span>
              ) : null}

              {/* Nama kreator / toko di bawah */}
              <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5">
                <p className="truncate text-[11.5px] font-semibold leading-tight text-white">
                  {group.author.displayName}
                </p>
                {group.author.verifiedStore ? (
                  <p className="truncate text-[9.5px] text-white/75">
                    {group.author.verifiedStore.name}
                  </p>
                ) : (
                  <p className="truncate text-[9.5px] text-white/70">@{group.author.handle}</p>
                )}
              </div>
            </button>
          ))}

          {/* Quick-Launch Studio Surface berbasis @container ketika belum ada Story aktif */}
          {!storiesQ.isPending && otherGroups.length === 0 && !myGroup ? (
            <div className="@container/story-empty flex min-w-[250px] flex-1 snap-start flex-col justify-between rounded-2xl border border-border/90 bg-surface/75 p-4 sm:min-h-[172px]">
              <div>
                <div className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-muted-foreground">
                  <TerasStoryIcon
                    active
                    className="size-3.5 text-[#3B6300] dark:text-[#C6F432]"
                  />
                  <span>Sorotan 24 Jam</span>
                </div>
                <p className="mt-1.5 font-display text-[15px] font-bold tracking-[-0.025em] text-foreground">
                  {setupRequired
                    ? "Story Teras siap diaktifkan"
                    : "Mulai sorotan 24 jam di Teras"}
                </p>
                <p className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-muted-foreground">
                  {setupRequired
                    ? "Tabel Story sedang menunggu migrasi database aktif. Anda sudah bisa meninjau studio pembuat Story."
                    : "Bagikan foto, video hingga 30 detik, kanvas teks, atau sematkan stiker produk langsung ke etalase Anda."}
                </p>
              </div>
              {me ? (
                <div className="mt-3.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openComposerWith("image", "none")}
                    className="ios-press inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[#0A0A0B] px-3 text-[11.5px] font-semibold text-[#FBFBFA] transition-colors hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-[#C6F432] dark:text-[#08090A] dark:hover:bg-[#B8E622]"
                  >
                    <MetaImagePlusIcon active className="size-3.5" aria-hidden="true" />
                    <span>Foto / Video</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openComposerWith("text", "none")}
                    className="ios-press inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-[11.5px] font-semibold text-foreground transition-colors hover:border-foreground/30 hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <StoryCanvasTextIcon
                      active
                      className="size-3.5 text-[#3B6300] dark:text-[#C6F432]"
                    />
                    <span>Kanvas Teks</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openComposerWith("image", "commerce")}
                    className="ios-press inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-[11.5px] font-semibold text-foreground transition-colors hover:border-foreground/30 hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <TerasProductIcon
                      active
                      className="size-3.5 text-[#3B6300] dark:text-[#C6F432]"
                    />
                    <span>Story Produk</span>
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      )}

      {/* Composer & Fullscreen Viewer (keduanya native <dialog>) */}
      <TerasStoryComposer
        open={composerOpen}
        onOpenChange={setComposerOpen}
        me={me}
        initialMode={composerMode}
        initialStickerPanel={composerStickerPanel}
      />

      <TerasStoryViewer
        open={viewerOpen}
        groups={allViewerGroups}
        initialGroupIndex={viewerIndex}
        isAuthenticated={Boolean(me)}
        onClose={() => setViewerOpen(false)}
        onOpenComposer={() => openComposerWith("image", "none")}
        onStorySeen={handleStorySeen}
      />
    </section>
  );
}
