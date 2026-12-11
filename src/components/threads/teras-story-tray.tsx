import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BellOff, ImagePlus, Play, Plus } from "lucide-react";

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
import { TerasStoryComposer } from "./teras-story-composer";
import { TerasStoryViewer } from "./teras-story-viewer";
import { AuthorAvatar } from "./thread-card";

function StoryCardBackdrop({ group }: { group: StoryGroup }) {
  const latest = group.stories[group.stories.length - 1];
  if (!latest) return <div className="size-full bg-[#111518]" />;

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
        className="size-full object-cover transition-transform duration-300 group-hover/story:scale-[1.04]"
      />
    );
  }

  // Video tanpa poster fallback
  return (
    <div className="flex size-full flex-col items-center justify-center gap-1 bg-[#11171B] text-white/80">
      <span className="grid size-9 place-items-center rounded-full border border-white/20 bg-white/10">
        <Play className="size-4 fill-current" aria-hidden="true" />
      </span>
      <span className="text-[10px] font-medium text-white/65">Video</span>
    </div>
  );
}

/**
 * Tray Terpadu di puncak Beranda Teras:
 * - Mini switcher `[Story | Catatan 24j]` (default: Story; 1 klik menampilkan Catatan 24j).
 * - Kartu portrait bergaya Facebook Stories + cincin segmen jumlah slide bergaya WhatsApp Status
 *   + viewer fullscreen 9:16 bergaya Instagram Stories dengan ikon khas Ebrystore.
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

  function openComposerWith(mode: StoryMediaType) {
    setComposerMode(mode);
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
      className="border-b border-border/80 bg-card"
    >
      {/* Header switcher ringkas: [Story | Catatan 24j] */}
      <div className="flex items-center justify-between gap-2 px-4 pt-3 sm:px-5">
        <div
          role="tablist"
          aria-label="Mode sorotan 24 jam"
          className="inline-flex items-center gap-1 rounded-xl border border-border/75 bg-surface/70 p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={trayTab === "stories"}
            onClick={() => setTrayTab("stories")}
            className={cn(
              "ios-press inline-flex min-h-8 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              trayTab === "stories"
                ? "bg-card text-foreground shadow-[var(--elev-1)]"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <TerasStoryIcon
              className={cn(
                "size-3.5",
                trayTab === "stories" ? "text-primary" : "text-muted-foreground",
              )}
            />
            <span>Story</span>
            {activeAuthorCount > 0 ? (
              <span className="rounded-md bg-primary/12 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-primary">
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
              "ios-press inline-flex min-h-8 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              trayTab === "notes"
                ? "bg-card text-foreground shadow-[var(--elev-1)]"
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
            className="ios-press inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-primary transition-colors hover:bg-primary/8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span>Buat Story</span>
          </button>
        ) : null}
      </div>

      {/* Konten Tab Aktif */}
      {trayTab === "notes" ? (
        <div className="pt-1">{notesSlot}</div>
      ) : (
        <div className="flex items-stretch gap-2.5 overflow-x-auto overscroll-x-contain px-4 py-3 [scroll-snap-type:inline_proximity] [scrollbar-width:none] sm:px-5 [&::-webkit-scrollbar]:hidden">
          {/* Slot 1: Buat Story / Story Anda */}
          {me ? (
            myGroup ? (
              <div className="group/story relative h-[146px] w-[92px] shrink-0 snap-start overflow-hidden rounded-2xl border border-border/85 bg-[#111518] shadow-[var(--elev-1)] sm:h-[162px] sm:w-[104px]">
                <button
                  type="button"
                  onClick={() => openViewerAtGroup(myGroup.author.id)}
                  aria-label={`Tonton Story Anda (${myGroup.totalCount} slide)`}
                  className="relative block size-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <StoryCardBackdrop group={myGroup} />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />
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
                  <div className="pointer-events-none absolute inset-x-2 bottom-2">
                    <p className="truncate text-[11px] font-semibold text-white">Story Anda</p>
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
                  className="ios-press absolute right-2 top-2 z-10 grid size-7 place-items-center rounded-full border border-white/25 bg-black/55 text-white backdrop-blur-sm transition-colors hover:bg-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => openComposerWith("image")}
                aria-label="Buat Story Teras baru"
                className="group/story ios-press relative flex h-[146px] w-[92px] shrink-0 snap-start flex-col overflow-hidden rounded-2xl border border-border/85 bg-card text-center shadow-[var(--elev-1)] transition-colors hover:border-primary/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-[162px] sm:w-[104px]"
              >
                <div className="relative h-[62%] w-full overflow-hidden bg-surface">
                  {myAvatarPreview ? (
                    <img
                      src={myAvatarPreview}
                      alt=""
                      className="size-full object-cover transition-transform duration-300 group-hover/story:scale-[1.04]"
                    />
                  ) : (
                    <div className="flex size-full items-center justify-center bg-primary/10 font-display text-xl font-bold text-primary">
                      {(me.displayName || "A").slice(0, 1).toUpperCase()}
                    </div>
                  )}
                </div>
                <div className="relative flex flex-1 flex-col items-center justify-end bg-card px-2 pb-2.5">
                  <span className="absolute -top-4 left-1/2 grid size-8 -translate-x-1/2 place-items-center rounded-full border-[2.5px] border-card bg-primary text-primary-foreground shadow-xs">
                    <Plus className="size-4" aria-hidden="true" />
                  </span>
                  <span className="text-[11px] font-semibold leading-tight text-foreground">
                    Buat Story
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
                  className="h-[146px] w-[92px] shrink-0 animate-pulse rounded-2xl border border-border/60 bg-surface sm:h-[162px] sm:w-[104px]"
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
                "group/story ios-press relative h-[146px] w-[92px] shrink-0 snap-start overflow-hidden rounded-2xl border border-border/85 bg-[#111518] text-left shadow-[var(--elev-1)] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-[162px] sm:w-[104px]",
                group.isMuted && "opacity-55 hover:opacity-90",
              )}
            >
              <StoryCardBackdrop group={group} />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />

              {/* WhatsApp-style segmented slide-count ring di pojok kiri atas */}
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
                <span className="pointer-events-none absolute right-2 top-2 grid size-6 place-items-center rounded-full bg-black/55 text-white/80 backdrop-blur-sm">
                  <BellOff className="size-3" aria-hidden="true" />
                </span>
              ) : group.hasPromoHighlight ? (
                <span
                  title="Terdapat tautan produk atau promo"
                  className="pointer-events-none absolute right-2 top-2 grid size-6 place-items-center rounded-full border border-amber-300/40 bg-black/60 text-amber-300 backdrop-blur-sm"
                >
                  <TerasProductIcon className="size-3" />
                </span>
              ) : group.totalCount > 1 ? (
                <span className="pointer-events-none absolute right-2 top-2 rounded-full bg-black/55 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white backdrop-blur-sm">
                  {group.totalCount}
                </span>
              ) : null}

              {/* Nama kreator / toko di bawah */}
              <div className="pointer-events-none absolute inset-x-2 bottom-2">
                <p className="truncate text-[11px] font-semibold leading-tight text-white">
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

          {/* Kartu pendamping tenang ketika belum ada Story aktif atau migrasi belum diterapkan */}
          {!storiesQ.isPending && otherGroups.length === 0 && !myGroup ? (
            <div className="flex min-w-[230px] flex-1 snap-start flex-col justify-between rounded-2xl border border-border/80 bg-surface/55 p-3.5 sm:h-[162px]">
              <div>
                <p className="font-display text-[13px] font-bold tracking-[-0.015em] text-foreground">
                  {setupRequired ? "Story Teras siap diaktifkan" : "Jadilah Story pertama hari ini"}
                </p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                  {setupRequired
                    ? "Tabel Story sedang menunggu migrasi database aktif. Anda sudah bisa meninjau studio pembuat Story."
                    : "Bagikan foto, video singkat hingga 30 detik, atau kanvas teks lengkap dengan stiker produk dan polling."}
                </p>
              </div>
              {me ? (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openComposerWith("image")}
                    className="ios-press inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border/80 bg-card px-2.5 text-[11.5px] font-semibold text-foreground hover:border-primary/40 hover:text-primary"
                  >
                    <ImagePlus className="size-3.5 text-primary" aria-hidden="true" />
                    <span>Foto / Video</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openComposerWith("text")}
                    className="ios-press inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border/80 bg-card px-2.5 text-[11.5px] font-semibold text-foreground hover:border-primary/40 hover:text-primary"
                  >
                    <StoryCanvasTextIcon className="size-3.5 text-primary" />
                    <span>Kanvas Teks</span>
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
      />

      <TerasStoryViewer
        open={viewerOpen}
        groups={allViewerGroups}
        initialGroupIndex={viewerIndex}
        isAuthenticated={Boolean(me)}
        onClose={() => setViewerOpen(false)}
        onOpenComposer={() => openComposerWith("image")}
        onStorySeen={handleStorySeen}
      />
    </section>
  );
}
