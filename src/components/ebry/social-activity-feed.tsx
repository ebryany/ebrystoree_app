import { useMemo, useState, type KeyboardEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  MetaAtSignIcon,
  MetaChatIcon,
  MetaChecksIcon,
  MetaHeartIcon,
  MetaRepostIcon,
  MetaUserCheckIcon,
  MetaUserPlusIcon,
} from "@/components/icons/meta-icons";
import { toast } from "sonner";

import { pushSocialToast } from "@/components/threads/social-toast";
import { SocialVerificationBadge } from "@/components/threads/social-verification-badge";
import {
  dayGroupLabel,
  notificationHref,
  socialNotificationKind,
  type SocialNotificationFilter,
} from "@/components/ebry/notification-meta";
import type { EnrichedNotificationDTO } from "@/lib/notifications.functions";
import { toggleUserFollow } from "@/lib/social-threads.functions";
import type { SocialVerificationTier } from "@/lib/social-threads.shared";
import { cn } from "@/lib/utils";

const SOCIAL_TABS: Array<{ key: SocialNotificationFilter; label: string }> = [
  { key: "all", label: "Semua" },
  { key: "reply", label: "Balasan" },
  { key: "like", label: "Suka" },
  { key: "follow", label: "Pengikut" },
  { key: "repost_mention", label: "Repost & Sebutan" },
];

function compactTime(iso: string): string {
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "Baru";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}j`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}h`;
  return new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "short" });
}

function actorInitials(name: string): string {
  const parts = name.replace(/^@/, "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "T";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function actionVerb(action: NonNullable<EnrichedNotificationDTO["social"]>["action"]): string {
  switch (action) {
    case "like":
      return "menyukai utas Anda";
    case "reply":
      return "membalas utas Anda";
    case "quote":
      return "mengutip utas Anda";
    case "follow":
      return "mulai mengikuti Anda";
    case "repost":
      return "memposting ulang utas Anda";
    case "mention":
      return "menyebut Anda dalam utas";
    default:
      return "berinteraksi di Teras";
  }
}

function SocialActionBadge({
  action,
}: {
  action: NonNullable<EnrichedNotificationDTO["social"]>["action"];
}) {
  if (action === "like") {
    return (
      <span className="grid size-[19px] place-items-center rounded-full bg-rose-500 text-white ring-2 ring-card">
        <MetaHeartIcon active className="size-2.5" aria-hidden="true" />
      </span>
    );
  }
  if (action === "follow") {
    return (
      <span className="grid size-[19px] place-items-center rounded-full bg-[#0A0A0B] text-[#FBFBFA] ring-2 ring-card dark:bg-[#C6F432] dark:text-[#08090A]">
        <MetaUserPlusIcon active className="size-2.5" aria-hidden="true" />
      </span>
    );
  }
  if (action === "repost") {
    return (
      <span className="grid size-[19px] place-items-center rounded-full bg-[#3B6300] text-white ring-2 ring-card dark:bg-[#C6F432] dark:text-[#08090A]">
        <MetaRepostIcon active className="size-2.5" aria-hidden="true" />
      </span>
    );
  }
  if (action === "mention") {
    return (
      <span className="grid size-[19px] place-items-center rounded-full bg-[#0A0A0B] text-[#C6F432] ring-2 ring-card dark:bg-[#EDEDEF] dark:text-[#08090A]">
        <MetaAtSignIcon active className="size-2.5" aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className="grid size-[19px] place-items-center rounded-full bg-[#0A0A0B] text-[#FBFBFA] ring-2 ring-card dark:bg-[#C6F432] dark:text-[#08090A]">
      <MetaChatIcon active className="size-2.5" aria-hidden="true" />
    </span>
  );
}

/**
 * Feed Aktivitas Sosial Media Teras native (tanpa layout kotak surat kaku):
 * - Filter satu baris geser horizontal (`Semua`, `Balasan`, `Suka`, `Pengikut`, `Repost & Sebutan`).
 * - Avatar kreator nyata + lencana aksi mini, lencana verifikasi, kutipan utas, thumbnail media,
 *   dan tombol `Ikuti balik` / `Mengikuti` yang terhubung langsung ke `toggleUserFollow`.
 */
export function SocialActivityFeed({
  items,
  isPending,
  onMarkRead,
  onMarkAllSocialRead,
}: {
  items: EnrichedNotificationDTO[];
  isPending: boolean;
  onMarkRead: (id: string) => void;
  onMarkAllSocialRead: () => void;
}) {
  const queryClient = useQueryClient();
  const runFollow = useServerFn(toggleUserFollow);
  const [filter, setFilter] = useState<SocialNotificationFilter>("all");
  const [followOverrides, setFollowOverrides] = useState<Record<string, boolean>>({});

  const followMut = useMutation({
    mutationFn: (targetUserId: string) => runFollow({ data: { targetUserId } }),
    onMutate: (targetUserId) => {
      const currentItem = items.find((i) => i.social?.actorId === targetUserId);
      const current = followOverrides[targetUserId] ?? currentItem?.social?.isFollowing ?? false;
      setFollowOverrides((prev) => ({ ...prev, [targetUserId]: !current }));
      return { targetUserId, previous: current };
    },
    onSuccess: (res, targetUserId, ctx) => {
      if (!res.ok) {
        if (ctx) {
          setFollowOverrides((prev) => ({ ...prev, [targetUserId]: ctx.previous }));
        }
        toast.error(res.error);
        return;
      }
      setFollowOverrides((prev) => ({ ...prev, [targetUserId]: res.following }));
      const matched = items.find((i) => i.social?.actorId === targetUserId)?.social;
      const who = matched?.handle ? `@${matched.handle}` : matched?.displayName;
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
        actorName: matched?.displayName,
        actorHandle: matched?.handle,
        actorAvatarUrl: matched?.avatarUrl,
      });
      void queryClient.invalidateQueries({ queryKey: ["my-notifications-enriched"] });
    },
    onError: (_err, targetUserId, ctx) => {
      if (ctx) {
        setFollowOverrides((prev) => ({ ...prev, [targetUserId]: ctx.previous }));
      }
      toast.error("Gagal memperbarui status ikuti.");
    },
  });

  const unreadSocial = useMemo(() => items.filter((i) => !i.read_at).length, [items]);

  const tabCounts = useMemo(() => {
    const counts: Record<SocialNotificationFilter, number> = {
      all: unreadSocial,
      reply: 0,
      like: 0,
      follow: 0,
      repost_mention: 0,
    };
    for (const item of items) {
      if (item.read_at) continue;
      const kind = socialNotificationKind(item.type);
      if (kind !== "other") counts[kind] += 1;
    }
    return counts;
  }, [items, unreadSocial]);

  const filtered = useMemo(() => {
    if (filter === "all") return items;
    return items.filter((item) => socialNotificationKind(item.type) === filter);
  }, [items, filter]);

  const groups = useMemo(() => {
    const map = new Map<string, EnrichedNotificationDTO[]>();
    for (const n of filtered) {
      const label = dayGroupLabel(n.created_at);
      map.set(label, [...(map.get(label) ?? []), n]);
    }
    return [...map.entries()];
  }, [filtered]);

  function handleTabKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const keys = SOCIAL_TABS.map((t) => t.key);
    const cur = keys.indexOf(filter);
    if (cur < 0) return;
    let next = -1;
    if (e.key === "ArrowRight") next = (cur + 1) % keys.length;
    else if (e.key === "ArrowLeft") next = (cur - 1 + keys.length) % keys.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = keys.length - 1;
    if (next < 0) return;
    e.preventDefault();
    setFilter(keys[next]);
    const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    const target = buttons[next];
    target?.focus();
    target?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
      container: "nearest",
    } as ScrollIntoViewOptions);
  }

  return (
    <div className="w-full overflow-hidden rounded-xl border border-border bg-card">
      {/* Header Aktivitas Teras */}
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="font-display text-[16px] font-semibold tracking-[-0.02em] text-foreground">
            Aktivitas Teras
          </h2>
          <p className="text-xs text-muted-foreground">
            {unreadSocial > 0
              ? `${unreadSocial} interaksi sosial baru`
              : "Suka, balasan, pengikut, repost, dan sebutan terbaru"}
          </p>
        </div>
        {unreadSocial > 0 ? (
          <button
            type="button"
            onClick={onMarkAllSocialRead}
            className="ios-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-border px-3 text-xs font-medium text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <MetaChecksIcon className="size-3.5" aria-hidden="true" />
            <span>Tandai dibaca</span>
          </button>
        ) : null}
      </div>

      {/* Sub-tab satu baris horizontal (modern-web-guidance: tabs) */}
      <div
        role="tablist"
        aria-label="Filter aktivitas sosial Teras"
        onKeyDown={handleTabKeyDown}
        className="flex items-stretch gap-1 overflow-x-auto border-b border-border/75 px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {SOCIAL_TABS.map((t) => {
          const active = filter === t.key;
          const badge = tabCounts[t.key];
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onClick={(ev) => {
                setFilter(t.key);
                ev.currentTarget.scrollIntoView({
                  block: "nearest",
                  inline: "nearest",
                  container: "nearest",
                } as ScrollIntoViewOptions);
              }}
              className={cn(
                "ebry-saas-tab inline-flex h-11 flex-none items-center gap-1.5 whitespace-nowrap px-3 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <span>{t.label}</span>
              {badge > 0 ? (
                <span className="rounded-full bg-[#EDF8C8] px-1.5 py-0.5 text-[10.5px] font-bold tabular-nums text-[#3B6300] dark:bg-[#C6F432]/15 dark:text-[#C6F432]">
                  {badge > 99 ? "99+" : badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Stream Aktivitas */}
      <div role="tabpanel" aria-label="Daftar aktivitas sosial" className="divide-y divide-border/60">
        {isPending ? (
          <div aria-busy="true" className="space-y-4 p-5">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-3">
                <span className="size-11 shrink-0 animate-pulse rounded-full bg-muted motion-reduce:animate-none" />
                <div className="flex-1 space-y-2">
                  <span className="block h-3.5 w-3/5 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                  <span className="block h-3 w-2/5 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                </div>
              </div>
            ))}
          </div>
        ) : groups.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-semibold text-foreground">
              {filter === "all"
                ? "Belum ada interaksi di Teras"
                : `Belum ada aktivitas pada tab ${SOCIAL_TABS.find((t) => t.key === filter)?.label ?? ""}`}
            </p>
            <p className="mx-auto mt-1.5 max-w-xs text-xs leading-relaxed text-muted-foreground">
              Ketika kreator lain menyukai, membalas, menyebut, atau mengikuti profil Teras Anda,
              semuanya akan tampil rapi di sini terpisah dari notifikasi pesanan.
            </p>
            <Link
              to="/dashboard"
              className="ios-press mt-4 inline-flex min-h-10 items-center justify-center rounded-full bg-[#C6F432] px-4 text-xs font-semibold text-[#08090A] transition-colors hover:bg-[#B8E622]"
            >
              Buka Beranda Teras
            </Link>
          </div>
        ) : (
          groups.map(([dayLabel, list]) => (
            <section key={dayLabel} aria-label={dayLabel} className="py-2">
              <h3 className="px-5 pb-1.5 pt-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                {dayLabel}
              </h3>
              <ul>
                {list.map((item) => {
                  const social = item.social;
                  const isUnread = !item.read_at;
                  const actorName = social?.displayName || "Kreator Teras";
                  const actorHandle = social?.handle;
                  const actorId = social?.actorId;
                  const isFollowing = actorId
                    ? (followOverrides[actorId] ?? social?.isFollowing ?? false)
                    : false;
                  const href = notificationHref(
                    {
                      ...item,
                      metadata: actorHandle ? { actor_handle: actorHandle } : undefined,
                    },
                    false,
                  );

                  const verifiedTier = (social?.verificationTier ??
                    null) as SocialVerificationTier | null;

                  return (
                    <li
                      key={item.id}
                      className={cn(
                        "flex items-start gap-3 px-5 py-3.5 transition-colors hover:bg-surface/65",
                        isUnread && "bg-primary/[0.035] dark:bg-primary/[0.07]",
                      )}
                    >
                      {/* Avatar Kreator + Lencana Aksi Mini */}
                      <div className="relative shrink-0">
                        {actorHandle ? (
                          <Link
                            to={"/u/$handle" as never}
                            params={{ handle: actorHandle } as never}
                            onClick={() => {
                              if (isUnread) onMarkRead(item.id);
                            }}
                            className="block rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            aria-label={`Buka profil ${actorName}`}
                          >
                            {social?.avatarUrl ? (
                              <img
                                src={social.avatarUrl}
                                alt=""
                                className="size-11 rounded-full border border-border/70 object-cover"
                              />
                            ) : (
                              <span className="grid size-11 place-items-center rounded-full border border-border/70 bg-muted font-display text-xs font-bold text-foreground">
                                {actorInitials(actorName)}
                              </span>
                            )}
                          </Link>
                        ) : (
                          <span className="grid size-11 place-items-center rounded-full border border-border/70 bg-muted font-display text-xs font-bold text-foreground">
                            {actorInitials(actorName)}
                          </span>
                        )}
                        <span className="pointer-events-none absolute -bottom-0.5 -right-0.5">
                          <SocialActionBadge action={social?.action ?? "info"} />
                        </span>
                      </div>

                      {/* Isi Interaksi Sosial */}
                      <div className="min-w-0 flex-1">
                        {href ? (
                          <Link
                            to={href.to as never}
                            params={href.params as never}
                            onClick={() => {
                              if (isUnread) onMarkRead(item.id);
                            }}
                            className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <p className="text-[13.5px] leading-snug text-foreground">
                              <span className="font-semibold">{actorName}</span>
                              {verifiedTier && verifiedTier !== "none" ? (
                                <SocialVerificationBadge
                                  tier={verifiedTier}
                                  size="xs"
                                  className="ml-1 inline-flex align-text-bottom"
                                />
                              ) : null}{" "}
                              <span className="text-foreground/80">
                                {social ? actionVerb(social.action) : item.title}
                              </span>
                              <time
                                dateTime={item.created_at}
                                className="ml-1.5 text-xs tabular-nums text-muted-foreground"
                              >
                                {compactTime(item.created_at)}
                              </time>
                            </p>

                            {social?.action === "reply" ||
                            social?.action === "quote" ||
                            social?.action === "mention" ? (
                              <p className="mt-1.5 line-clamp-2 border-l-2 border-border pl-2.5 text-[12.5px] leading-relaxed text-muted-foreground">
                                {item.message}
                              </p>
                            ) : social?.postExcerpt ? (
                              <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">
                                &ldquo;{social.postExcerpt}&rdquo;
                              </p>
                            ) : actorHandle ? (
                              <p className="mt-0.5 text-xs text-muted-foreground">@{actorHandle}</p>
                            ) : null}
                          </Link>
                        ) : (
                          <div>
                            <p className="text-[13.5px] font-semibold text-foreground">{item.title}</p>
                            <p className="mt-0.5 text-xs text-muted-foreground">{item.message}</p>
                          </div>
                        )}
                      </div>

                      {/* Aksi Kontekstual Kanan: Ikuti Balik atau Thumbnail Media */}
                      <div className="flex shrink-0 items-center gap-2 self-center">
                        {social?.action === "follow" && actorId ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (isUnread) onMarkRead(item.id);
                              followMut.mutate(actorId);
                            }}
                            disabled={followMut.isPending && followMut.variables === actorId}
                            className={cn(
                              "ios-press inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              isFollowing
                                ? "border border-border bg-card text-foreground hover:bg-surface"
                                : "bg-[#C6F432] text-[#08090A] hover:bg-[#B8E622]",
                            )}
                          >
                            {isFollowing ? (
                              <>
                                <MetaUserCheckIcon active className="size-3.5" aria-hidden="true" />
                                <span>Mengikuti</span>
                              </>
                            ) : (
                              <span>Ikuti balik</span>
                            )}
                          </button>
                        ) : social?.postThumbUrl && href ? (
                          <Link
                            to={href.to as never}
                            params={href.params as never}
                            onClick={() => {
                              if (isUnread) onMarkRead(item.id);
                            }}
                            className="block overflow-hidden rounded-lg border border-border/75"
                          >
                            <img
                              src={social.postThumbUrl}
                              alt=""
                              className="size-11 object-cover"
                            />
                          </Link>
                        ) : null}

                        {isUnread ? (
                          <span
                            className="size-2 shrink-0 rounded-full bg-[#3B6300] dark:bg-[#C6F432]"
                            aria-label="Belum dibaca"
                          />
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
