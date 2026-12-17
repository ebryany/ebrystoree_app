import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  MetaAtSignIcon,
  MetaBellIcon,
  MetaChatIcon,
  MetaChecksIcon,
  MetaChevronRightIcon,
  MetaHeartIcon,
  MetaPackageIcon,
  MetaRepostIcon,
  MetaUserPlusIcon,
  MetaVolumeOffIcon,
  MetaVolumeOnIcon,
} from "@/components/icons/meta-icons";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useSession } from "@/hooks/use-session";
import { useNotificationSound } from "@/hooks/use-notification-sound";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { getMyRoles } from "@/lib/admin.functions";
import { formatRupiah } from "@/lib/format";
import {
  listMyEnrichedNotifications,
  markNotificationDomainRead,
  type EnrichedNotificationDTO,
} from "@/lib/notifications.functions";
import { markNotificationRead } from "@/lib/orders.functions";
import {
  isPayoutStaff,
  notificationDomain,
  notificationHref,
  notificationTone,
  relativeTime,
  type NotificationDomain,
  type NotificationHref,
} from "@/components/ebry/notification-meta";
import { claimNotificationToast, formatUnreadBadge } from "@/lib/admin-seller-notifications";
import { isSelfInitiatedOrderCreatedNotification } from "@/lib/order-notification-dedup";
import { isAdminBroadcastType } from "@/components/ebry/announcement-popup";
import { pushNotificationToast } from "@/components/ebry/notification-toast";
import { cn } from "@/lib/utils";

function resolveToastHref(target: NotificationHref | null): string {
  if (!target) return "/dashboard/notifikasi";
  if (target.params) {
    let path = target.to;
    for (const [k, v] of Object.entries(target.params)) {
      path = path.replace(`$${k}`, encodeURIComponent(v));
    }
    return path;
  }
  return target.to;
}

function actorInitials(name: string): string {
  const parts = name.replace(/^@/, "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "T";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function MiniSocialBadge({
  action,
}: {
  action: NonNullable<EnrichedNotificationDTO["social"]>["action"];
}) {
  if (action === "like") {
    return (
      <span className="grid size-4 place-items-center rounded-full bg-rose-500 text-white ring-2 ring-card">
        <MetaHeartIcon active className="size-2.5" aria-hidden="true" />
      </span>
    );
  }
  if (action === "follow") {
    return (
      <span className="grid size-4 place-items-center rounded-full bg-[#0A0A0B] text-[#FBFBFA] ring-2 ring-card dark:bg-[#C6F432] dark:text-[#08090A]">
        <MetaUserPlusIcon active className="size-2.5" aria-hidden="true" />
      </span>
    );
  }
  if (action === "repost") {
    return (
      <span className="grid size-4 place-items-center rounded-full bg-[#3B6300] text-white ring-2 ring-card dark:bg-[#C6F432] dark:text-[#08090A]">
        <MetaRepostIcon active className="size-2.5" aria-hidden="true" />
      </span>
    );
  }
  if (action === "mention") {
    return (
      <span className="grid size-4 place-items-center rounded-full bg-[#0A0A0B] text-[#C6F432] ring-2 ring-card dark:bg-[#EDEDEF] dark:text-[#08090A]">
        <MetaAtSignIcon active className="size-2.5" aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className="grid size-4 place-items-center rounded-full bg-[#0A0A0B] text-[#FBFBFA] ring-2 ring-card dark:bg-[#C6F432] dark:text-[#08090A]">
      <MetaChatIcon active className="size-2.5" aria-hidden="true" />
    </span>
  );
}

/** Bubble notifikasi realtime terpisah antara tab Pesanan marketplace dan aktivitas sosial Teras. */
export function NotificationBell({ className }: { className?: string }) {
  const { user } = useSession();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [pulse, setPulse] = useState(false);
  const [activeTab, setActiveTab] = useState<NotificationDomain>("pesanan");

  const fetchItems = useServerFn(listMyEnrichedNotifications);
  const markRead = useServerFn(markNotificationRead);
  const markDomainRead = useServerFn(markNotificationDomainRead);
  const sound = useNotificationSound();
  const playRef = useRef(sound.play);
  playRef.current = sound.play;

  const { data } = useQuery({
    queryKey: ["my-notifications-enriched"],
    queryFn: () => fetchItems({}),
    enabled: Boolean(user),
  });
  // Role dipakai untuk tujuan tautan notifikasi payout (staff ke antrean finance,
  // seller ke keuangannya). Query key sama dengan site-header supaya cache gabung.
  const fetchRoles = useServerFn(getMyRoles);
  const { data: rolesData } = useQuery({
    queryKey: ["my-roles"],
    queryFn: () => fetchRoles({}),
    enabled: Boolean(user),
    staleTime: 5 * 60_000,
  });

  const allItems = useMemo(() => data?.items ?? [], [data]);
  const orderItems = useMemo(() => allItems.filter((n) => n.domain === "pesanan"), [allItems]);
  const socialItems = useMemo(() => allItems.filter((n) => n.domain === "sosial"), [allItems]);

  const unreadOrders = useMemo(
    () => orderItems.filter((n) => !n.read_at).length,
    [orderItems],
  );
  const unreadSocial = useMemo(
    () => socialItems.filter((n) => !n.read_at).length,
    [socialItems],
  );
  const totalUnread = unreadOrders + unreadSocial;
  const unreadBadge = formatUnreadBadge(totalUnread);
  const staffRoles = isPayoutStaff((rolesData as { roles?: string[] } | undefined)?.roles);

  const visibleItems = activeTab === "pesanan" ? orderItems : socialItems;
  const activeUnread = activeTab === "pesanan" ? unreadOrders : unreadSocial;

  useRealtimeRefresh({
    channel: "notification-bell",
    tables: ["notifications"],
    filter: user ? `recipient_id=eq.${user.id}` : undefined,
    keys: [
      ["my-notifications-enriched"],
      ["my-notifications"],
      ["customer-summary"],
      ["admin-sidebar-badges"],
      ["admin-overview"],
      ["admin-stores"],
      ["seller-monitoring", "actions", 1],
      ["my-service-orders"],
      ["seller-inquiries", "all"],
    ],
    enabled: Boolean(user),
    onEvent: (payload) => {
      const isNewChatUpdate =
        payload.eventType === "UPDATE" &&
        payload.new?.related_type === "product_inquiry" &&
        !payload.new?.read_at &&
        payload.new?.message &&
        payload.new?.message !== payload.old?.message;
      if ((payload.eventType === "INSERT" || isNewChatUpdate) && payload.new?.title) {
        // Lewati popup & suara untuk `order.created` yang dipicu klik checkout pengguna sendiri.
        if (isSelfInitiatedOrderCreatedNotification(payload.new.type)) return;
        setPulse(true);
        window.setTimeout(() => setPulse(false), 1600);
        // Lonceng dipasang lebih dari sekali (header desktop + mobile); hanya
        // instance pertama yang menerima id ini boleh berbunyi dan menampilkan kartu.
        const toastClaimKey = isNewChatUpdate
          ? `${payload.new.id}:${payload.new.created_at ?? Date.now()}`
          : payload.new.id;
        if (!claimNotificationToast(toastClaimKey)) return;
        playRef.current();
        const domain = notificationDomain(payload.new.type, payload.new.related_type);
        const resolved = resolveToastHref(notificationHref(payload.new, staffRoles));
        const isBroadcast = isAdminBroadcastType(payload.new.type);
        pushNotificationToast({
          id: payload.new.id,
          title: payload.new.title,
          message: payload.new.message,
          type: payload.new.type,
          relatedType: payload.new.related_type,
          relatedId: payload.new.related_id,
          href: resolved,
          actionLabel: isBroadcast
            ? "Baca selengkapnya"
            : domain === "pesanan"
              ? "Lihat struk"
              : "Buka Teras",
        });
      }
    },
  });

  if (!user) return null;

  async function invalidateAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["my-notifications-enriched"] }),
      queryClient.invalidateQueries({ queryKey: ["my-notifications"] }),
      queryClient.invalidateQueries({ queryKey: ["customer-summary"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-sidebar-badges"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-seller-notifications"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-seller-notifications-unread"] }),
    ]);
  }

  async function handleRead(id: string) {
    const nowIso = new Date().toISOString();
    const prev = queryClient.getQueryData(["my-notifications-enriched"]);
    queryClient.setQueryData(["my-notifications-enriched"], (old: any) =>
      old?.items
        ? {
            ...old,
            items: old.items.map((n: any) => (n.id === id && !n.read_at ? { ...n, read_at: nowIso } : n)),
          }
        : old,
    );
    try {
      await markRead({ data: { id } });
      await Promise.all([
        invalidateAll(),
        queryClient.invalidateQueries({ queryKey: ["admin-sidebar-badges"] }),
      ]);
    } catch {
      queryClient.setQueryData(["my-notifications-enriched"], prev);
    }
  }

  async function handleReadActiveDomain() {
    const nowIso = new Date().toISOString();
    const prev = queryClient.getQueryData(["my-notifications-enriched"]);
    queryClient.setQueryData(["my-notifications-enriched"], (old: any) =>
      old?.items
        ? {
            ...old,
            items: old.items.map((n: any) =>
              n.domain === activeTab && !n.read_at ? { ...n, read_at: nowIso } : n,
            ),
          }
        : old,
    );
    try {
      await markDomainRead({ data: { domain: activeTab } });
      await Promise.all([
        invalidateAll(),
        queryClient.invalidateQueries({ queryKey: ["admin-sidebar-badges"] }),
      ]);
    } catch {
      queryClient.setQueryData(["my-notifications-enriched"], prev);
    }
  }

  function handleTabKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const order: NotificationDomain[] = ["pesanan", "sosial"];
    const cur = order.indexOf(activeTab);
    if (cur < 0) return;
    let next = -1;
    if (e.key === "ArrowRight") next = (cur + 1) % order.length;
    else if (e.key === "ArrowLeft") next = (cur - 1 + order.length) % order.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = order.length - 1;
    if (next < 0) return;
    e.preventDefault();
    setActiveTab(order[next]);
    const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    buttons[next]?.focus();
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={totalUnread > 0 ? `Notifikasi, ${totalUnread} belum dibaca` : "Notifikasi"}
          className={cn(
            "ios-press relative min-h-11 min-w-11 rounded-full text-muted-foreground hover:bg-surface hover:text-foreground",
            className,
          )}
        >
          <MetaBellIcon
            active={open || totalUnread > 0}
            className={cn(
              "size-[20px] transition-transform duration-200 motion-reduce:transition-none",
              pulse && "scale-110 text-foreground",
            )}
            aria-hidden="true"
          />
          {unreadBadge ? (
            <span className="absolute right-1.5 top-2 grid h-[15px] min-w-[15px] place-items-center rounded-full bg-[#0A0A0B] px-1 text-[9px] font-bold leading-none tabular-nums text-[#FBFBFA] ring-2 ring-card dark:bg-[#C6F432] dark:text-[#08090A]">
              {unreadBadge}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        alignOffset={0}
        sideOffset={8}
        collisionPadding={12}
        className="apple-notif-surface w-[min(24.5rem,calc(100vw-1.25rem))] overflow-hidden rounded-2xl p-0"
      >
        <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-3.5">
          <div className="flex min-w-0 items-baseline gap-2">
            <p className="font-display text-[15px] font-semibold tracking-[-0.02em] text-[#0A0A0B] dark:text-[#EDEDEF]">
              Notifikasi
            </p>
            <span className="text-xs tabular-nums text-[#5B5E66] dark:text-[#8A8F98]">
              {activeUnread > 0 ? `${activeUnread} baru` : "Terbaca"}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={sound.toggle}
              aria-label={sound.enabled ? "Matikan suara notifikasi" : "Nyalakan suara notifikasi"}
              title={sound.enabled ? "Suara aktif" : "Suara senyap"}
              className="ios-press grid size-8 place-items-center rounded-lg text-[#5B5E66] transition-colors hover:bg-black/[0.04] hover:text-[#0A0A0B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-[#8A8F98] dark:hover:bg-white/[0.06] dark:hover:text-[#EDEDEF]"
            >
              {sound.enabled ? (
                <MetaVolumeOnIcon className="size-4" aria-hidden="true" />
              ) : (
                <MetaVolumeOffIcon className="size-4" aria-hidden="true" />
              )}
            </button>
            {activeUnread > 0 ? (
              <button
                type="button"
                onClick={() => void handleReadActiveDomain()}
                className="ios-press inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-[#5B5E66] transition-colors hover:bg-black/[0.04] hover:text-[#0A0A0B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-[#8A8F98] dark:hover:bg-white/[0.06] dark:hover:text-[#EDEDEF]"
              >
                <MetaChecksIcon className="size-3.5" aria-hidden="true" />
                <span>Baca semua</span>
              </button>
            ) : null}
          </div>
        </div>

        {/* Tab Pemisah Pesanan vs Sosial Media Teras */}
        <div
          role="tablist"
          aria-label="Pilih kategori notifikasi"
          onKeyDown={handleTabKeyDown}
          className="grid grid-cols-2 border-b border-black/[0.08] px-3 dark:border-white/[0.08]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "pesanan"}
            tabIndex={activeTab === "pesanan" ? 0 : -1}
            onClick={() => setActiveTab("pesanan")}
            className={cn(
              "ebry-saas-tab inline-flex h-10 items-center justify-center gap-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              activeTab === "pesanan"
                ? "text-[#0A0A0B] dark:text-[#EDEDEF]"
                : "text-[#5B5E66] hover:text-[#0A0A0B] dark:text-[#8A8F98] dark:hover:text-[#EDEDEF]",
            )}
          >
            <MetaPackageIcon active={activeTab === "pesanan"} className="size-3.5 shrink-0" aria-hidden="true" />
            <span>Pesanan</span>
            {unreadOrders > 0 ? (
              <span className="rounded-full bg-[#0A0A0B] px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums text-[#FBFBFA] dark:bg-[#C6F432] dark:text-[#08090A]">
                {unreadOrders > 99 ? "99+" : unreadOrders}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "sosial"}
            tabIndex={activeTab === "sosial" ? 0 : -1}
            onClick={() => setActiveTab("sosial")}
            className={cn(
              "ebry-saas-tab inline-flex h-10 items-center justify-center gap-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              activeTab === "sosial"
                ? "text-[#0A0A0B] dark:text-[#EDEDEF]"
                : "text-[#5B5E66] hover:text-[#0A0A0B] dark:text-[#8A8F98] dark:hover:text-[#EDEDEF]",
            )}
          >
            <MetaHeartIcon active={activeTab === "sosial"} className="size-3.5 shrink-0" aria-hidden="true" />
            <span>Teras</span>
            {unreadSocial > 0 ? (
              <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums text-white">
                {unreadSocial > 99 ? "99+" : unreadSocial}
              </span>
            ) : null}
          </button>
        </div>

        <ScrollArea className="max-h-[22rem]">
          {visibleItems.length === 0 ? (
            <div className="px-6 py-11 text-center">
              {activeTab === "pesanan" ? (
                <MetaPackageIcon
                  className="mx-auto size-5 text-[#5B5E66]/60 dark:text-[#8A8F98]/60"
                  aria-hidden="true"
                />
              ) : (
                <MetaHeartIcon
                  className="mx-auto size-5 text-[#5B5E66]/60 dark:text-[#8A8F98]/60"
                  aria-hidden="true"
                />
              )}
              <p className="mt-2.5 text-sm font-medium text-foreground">
                {activeTab === "pesanan"
                  ? "Belum ada notifikasi pesanan"
                  : "Belum ada aktivitas Teras"}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {activeTab === "pesanan"
                  ? "Struk pembayaran, progres pesanan, dan mutasi saldo akan tampil di sini."
                  : "Suka, balasan, pengikut, repost, dan sebutan di Teras akan tampil di sini."}
              </p>
            </div>
          ) : (
            <ul className="space-y-1.5 px-2.5 py-2.5">
              {visibleItems.slice(0, 8).map((n) => {
                const isUnread = !n.read_at;
                const actionHref = notificationHref(
                  {
                    ...n,
                    metadata: n.social?.handle ? { actor_handle: n.social.handle } : undefined,
                  },
                  staffRoles,
                );

                const inner =
                  activeTab === "sosial" && n.social ? (
                    <div className="flex items-start gap-2.5 px-3 py-2.5">
                      <div className="relative shrink-0">
                        {n.social.avatarUrl ? (
                          <img
                            src={n.social.avatarUrl}
                            alt=""
                            className="size-9 rounded-full border border-border/75 object-cover"
                          />
                        ) : (
                          <span className="grid size-9 place-items-center rounded-full border border-border/75 bg-muted font-display text-[11px] font-bold text-foreground">
                            {actorInitials(n.social.displayName)}
                          </span>
                        )}
                        <span className="pointer-events-none absolute -bottom-0.5 -right-0.5">
                          <MiniSocialBadge action={n.social.action} />
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-[12.5px] leading-snug text-foreground">
                          <span className="font-semibold">{n.social.displayName}</span>{" "}
                          <span className="text-foreground/80">
                            {n.title.replace(n.social.displayName, "").trim() || n.title}
                          </span>
                        </p>
                        {n.message ? (
                          <p className="mt-0.5 line-clamp-1 text-[11.5px] text-muted-foreground">
                            {n.message}
                          </p>
                        ) : null}
                        <time
                          dateTime={n.created_at}
                          className="mt-1 block text-[10.5px] tabular-nums text-muted-foreground"
                        >
                          {relativeTime(n.created_at)}
                        </time>
                      </div>
                      {isUnread ? (
                        <span className="mt-2 size-2 shrink-0 rounded-full bg-rose-500" aria-hidden="true" />
                      ) : null}
                    </div>
                  ) : (
                    (() => {
                      const tone = notificationTone(n.type);
                      const ToneIcon = tone.icon;
                      return (
                        <div className="flex items-start gap-2.5 px-3 py-2.5">
                          <span
                            className={cn(
                              "mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl",
                              tone.wrap,
                            )}
                            aria-hidden="true"
                          >
                            <ToneIcon className="size-4" aria-hidden="true" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                                {isUnread ? (
                                  <span
                                    className="size-1.5 shrink-0 rounded-full bg-[#3B6300] dark:bg-[#C6F432]"
                                    aria-hidden="true"
                                  />
                                ) : null}
                                <span className="truncate">
                                  {n.orderReceipt?.orderNumber ?? tone.label}
                                </span>
                              </span>
                              <time
                                dateTime={n.created_at}
                                className="shrink-0 text-[10.5px] tabular-nums text-muted-foreground"
                              >
                                {relativeTime(n.created_at)}
                              </time>
                            </div>
                            <p
                              className={cn(
                                "mt-0.5 line-clamp-1 text-[13px] leading-snug tracking-[-0.01em] text-foreground",
                                isUnread ? "font-semibold" : "font-medium text-foreground/80",
                              )}
                            >
                              {isUnread ? <span className="sr-only">Belum dibaca: </span> : null}
                              {n.title}
                            </p>
                            <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                              {n.orderReceipt ? (
                                <span className="font-semibold tabular-nums text-foreground">
                                  {formatRupiah(n.orderReceipt.total)}
                                </span>
                              ) : (
                                n.message
                              )}
                            </p>
                          </div>
                          {actionHref ? (
                            <MetaChevronRightIcon
                              className="mt-3 size-3.5 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
                              aria-hidden="true"
                            />
                          ) : null}
                        </div>
                      );
                    })()
                  );

                const itemClass = cn(
                  "group block w-full rounded-xl border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isUnread
                    ? "border-black/[0.09] bg-[#F4F4F2]/75 hover:bg-[#F4F4F2] dark:border-white/[0.09] dark:bg-[#141518] dark:hover:bg-[#18191C]"
                    : "border-transparent bg-transparent hover:bg-black/[0.03] dark:hover:bg-white/[0.04]",
                );

                return (
                  <li key={n.id}>
                    {actionHref ? (
                      <Link
                        to={actionHref.to as never}
                        params={actionHref.params as never}
                        onClick={() => {
                          if (isUnread) void handleRead(n.id);
                          setOpen(false);
                        }}
                        className={itemClass}
                      >
                        {inner}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (isUnread) void handleRead(n.id);
                        }}
                        className={itemClass}
                      >
                        {inner}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </ScrollArea>

        <div className="border-t border-border/75 p-2">
          <Link
            to="/dashboard/notifikasi"
            search={{ tab: activeTab }}
            onClick={() => setOpen(false)}
            className="ios-press flex min-h-9 w-full items-center justify-center rounded-xl text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {activeTab === "pesanan" ? "Lihat semua struk & pesanan" : "Lihat semua aktivitas Teras"}
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
