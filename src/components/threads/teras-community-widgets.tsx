import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowBigUp, Check, ChevronRight, Flame, Loader2, Users } from "lucide-react";
import { toast } from "sonner";

import {
  followStarterPack,
  getMyWeeklyHypeState,
  listTerasStarterPacks,
} from "@/lib/social-threads.functions";
import {
  TERAS_WEEKLY_HYPE_QUOTA,
  formatCompactCount,
  type ThreadHypeSummary,
} from "@/lib/social-threads.shared";
import { cn, isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";
import { pushSocialToast } from "./social-toast";

/**
 * 1. Tombol Hype Mingguan pada kartu utas (kuota terbatas 3x/minggu untuk mengangkat kreator baru).
 */
export function ThreadHypeButton({
  hype,
  disabled = false,
  onHype,
}: {
  hype?: ThreadHypeSummary;
  disabled?: boolean;
  onHype: () => void;
}) {
  const count = hype?.count ?? 0;
  const hyped = Boolean(hype?.viewerHyped);

  return (
    <button
      type="button"
      disabled={disabled || hyped}
      onClick={onHype}
      aria-pressed={hyped}
      aria-label={
        hyped
          ? `Anda sudah memberi Hype (${count})`
          : "Dorong utas ini dengan Hype mingguan"
      }
      title={hyped ? "Sudah diberi Hype" : "Dorong utas (maks 3x Hype per minggu)"}
      className={cn(
        "ios-press inline-flex h-8 min-w-7 items-center justify-center gap-0.5 rounded-full px-1 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default sm:h-9 sm:min-w-9 sm:gap-1 sm:px-2 sm:text-[12.5px]",
        hyped
          ? "bg-foreground/[0.08] font-semibold text-foreground dark:bg-white/[0.12]"
          : "text-foreground/75 hover:bg-foreground/[0.06] hover:text-foreground",
      )}
    >
      <ArrowBigUp
        className={cn("size-[17.5px] shrink-0 sm:size-[19px]", hyped && "fill-current")}
        strokeWidth={1.8}
        aria-hidden="true"
      />
      {count > 0 ? (
        <span className="tabular-nums">{formatCompactCount(count)}</span>
      ) : (
        <span className="hidden sm:inline">Hype</span>
      )}
    </button>
  );
}

/**
 * 2. Sorotan Hype Mingguan (Leaderboard utas yang paling banyak didorong komunitas minggu ini).
 */
export function TerasWeeklyHypeSpotlight() {
  const fetchHypeState = useServerFn(getMyWeeklyHypeState);
  const hypeQ = useQuery({
    queryKey: ["teras-weekly-hype"],
    queryFn: () => fetchHypeState(),
    staleTime: 45_000,
  });

  const data = hypeQ.data;
  if (!data || data.topPosts.length === 0) return null;

  return (
    <section
      aria-labelledby="teras-hype-spotlight-heading"
      className="overflow-hidden rounded-2xl border border-border/75 bg-card shadow-[var(--elev-1)]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/50 px-4 py-3">
        <h2
          id="teras-hype-spotlight-heading"
          className="inline-flex items-center gap-1.5 font-display text-[13px] font-semibold tracking-[-0.01em] text-foreground"
        >
          <Flame className="size-3.5 text-foreground/80" aria-hidden="true" />
          <span>Sorotan Hype minggu ini</span>
        </h2>
        <span className="rounded-full bg-foreground/[0.06] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-muted-foreground dark:bg-white/[0.08]">
          Sisa {data.remaining}/{TERAS_WEEKLY_HYPE_QUOTA}
        </span>
      </div>

      <ul className="divide-y divide-border/45">
        {data.topPosts.map((item, idx) => (
          <li key={item.postId}>
            <Link
              to="/dashboard/thread/$id"
              params={{ id: item.postId }}
              className="group flex items-start gap-2.5 px-4 py-3 transition-colors hover:bg-foreground/[0.03] dark:hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md bg-foreground/[0.06] text-[11px] font-bold tabular-nums text-foreground dark:bg-white/[0.08]">
                {idx + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-xs font-medium leading-snug text-foreground group-hover:underline">
                  {item.excerpt}
                </p>
                <p className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span className="truncate">@{item.authorHandle}</span>
                  <span aria-hidden="true">·</span>
                  <span className="shrink-0 font-semibold tabular-nums text-foreground/80">
                    {item.hypeCount} Hype
                  </span>
                </p>
              </div>
              <ChevronRight
                className="mt-1 size-3.5 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * 3. Starter Packs 1-Klik (ala Bluesky): kurasi paket kreator/toko aktif yang bisa diikuti sekaligus.
 */
export function TerasStarterPacksPanel({ compact = false }: { compact?: boolean }) {
  const queryClient = useQueryClient();
  const fetchPacks = useServerFn(listTerasStarterPacks);
  const followPackFn = useServerFn(followStarterPack);

  const packsQ = useQuery({
    queryKey: ["teras-starter-packs"],
    queryFn: () => fetchPacks(),
    staleTime: 120_000,
  });

  const [followingId, setFollowingId] = useState<string | null>(null);
  const [followedPackIds, setFollowedPackIds] = useState<Record<string, boolean>>({});

  const packs = packsQ.data?.packs ?? [];
  if (packs.length === 0) return null;

  async function handleFollowAll(packId: string, title: string, memberIds: string[]) {
    if (followingId) return;
    setFollowingId(packId);
    try {
      const res = await followPackFn({ data: { userIds: memberIds } });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setFollowedPackIds((prev) => ({ ...prev, [packId]: true }));
      void queryClient.invalidateQueries({ queryKey: ["teras-starter-packs"] });
      void queryClient.invalidateQueries({ queryKey: ["social-bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["threads-feed"] });
      pushSocialToast({
        id: `starter-pack:${packId}`,
        kind: "follow",
        message:
          res.followedCount > 0
            ? `Mengikuti ${res.followedCount} akun dari ${title}`
            : `Semua akun di ${title} sudah diikuti`,
      });
    } catch {
      toast.error("Gagal mengikuti paket kreator.");
    } finally {
      setFollowingId(null);
    }
  }

  return (
    <section
      aria-labelledby={compact ? "teras-starter-packs-mobile" : "teras-starter-packs-desktop"}
      className={cn(
        compact
          ? "min-w-0 max-w-full overflow-hidden rounded-2xl border border-border/75 bg-card py-3.5 shadow-[var(--elev-1)] xl:hidden"
          : "overflow-hidden rounded-2xl border border-border/75 bg-card shadow-[var(--elev-1)]",
      )}
    >
      <div
        className={cn(
          "flex items-center justify-between gap-2",
          compact ? "mb-2.5 px-4 sm:px-5" : "border-b border-border/50 px-4 py-3",
        )}
      >
        <h2
          id={compact ? "teras-starter-packs-mobile" : "teras-starter-packs-desktop"}
          className="inline-flex items-center gap-1.5 font-display text-[13px] font-semibold tracking-[-0.01em] text-foreground"
        >
          <Users className="size-3.5 text-muted-foreground" aria-hidden="true" />
          <span>Starter Packs Teras</span>
        </h2>
        <span className="text-[11px] font-medium text-muted-foreground">Ikuti 1-klik</span>
      </div>

      <div
        className={cn(
          compact
            ? "flex min-w-0 max-w-full gap-2.5 overflow-x-auto overscroll-x-contain px-4 sm:px-5 [scroll-snap-type:inline_proximity] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            : "divide-y divide-border/45",
        )}
      >
        {packs.map((pack) => {
          const allFollowed =
            Boolean(followedPackIds[pack.id]) || pack.members.every((m) => m.isFollowedByMe);
          const busy = followingId === pack.id;
          return (
            <div
              key={pack.id}
              className={cn(
                compact
                  ? "flex w-[256px] shrink-0 snap-start flex-col justify-between gap-2.5 rounded-2xl border border-border/70 bg-surface/55 p-3.5"
                  : "space-y-2.5 px-4 py-3.5",
              )}
            >
              <div>
                <p className="text-[13px] font-semibold leading-snug text-foreground">
                  {pack.title}
                </p>
                <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-muted-foreground">
                  {pack.description}
                </p>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <div className="flex -space-x-2">
                    {pack.members.slice(0, 4).map((m) => (
                      <span
                        key={m.id}
                        title={`@${m.handle}`}
                        className="grid size-6 place-items-center overflow-hidden rounded-full border-2 border-background bg-surface text-[10px] font-bold text-foreground"
                      >
                        {isRenderableImageUrl(m.avatarUrl) ? (
                          <img
                            src={optimizedMediaUrl(m.avatarUrl!, 96)}
                            alt=""
                            className="size-full object-cover"
                          />
                        ) : (
                          (m.displayName[0] ?? "E").toUpperCase()
                        )}
                      </span>
                    ))}
                  </div>
                  <span className="truncate text-[11px] tabular-nums text-muted-foreground">
                    {pack.members.length} akun
                  </span>
                </div>

                <button
                  type="button"
                  disabled={busy || allFollowed}
                  onClick={() =>
                    void handleFollowAll(
                      pack.id,
                      pack.title,
                      pack.members.map((m) => m.id),
                    )
                  }
                  className={cn(
                    "ios-press inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-[11.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-65",
                    allFollowed
                      ? "border border-border/80 bg-transparent text-muted-foreground"
                      : "bg-primary text-primary-foreground hover:opacity-92",
                  )}
                >
                  {busy ? (
                    <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                  ) : allFollowed ? (
                    <Check className="size-3" aria-hidden="true" />
                  ) : null}
                  <span>{allFollowed ? "Diikuti" : "Ikuti semua"}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
