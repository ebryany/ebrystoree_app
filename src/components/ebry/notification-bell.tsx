import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bell, CheckCheck, ChevronRight, Volume2, VolumeX } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useSession } from "@/hooks/use-session";
import { useNotificationSound } from "@/hooks/use-notification-sound";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { getMyRoles } from "@/lib/admin.functions";
import {
  listMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/orders.functions";
import {
  isPayoutStaff,
  notificationHref,
  notificationTone,
  relativeTime,
  type NotificationHref,
} from "@/components/ebry/notification-meta";
import { claimNotificationToast, formatUnreadBadge } from "@/lib/admin-seller-notifications";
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

/** Bubble notifikasi realtime dengan badge jumlah belum dibaca + suara lonceng. */
export function NotificationBell({ className }: { className?: string }) {
  const { user } = useSession();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [pulse, setPulse] = useState(false);
  const fetchItems = useServerFn(listMyNotifications);
  const markRead = useServerFn(markNotificationRead);
  const markAll = useServerFn(markAllNotificationsRead);
  const sound = useNotificationSound();
  const playRef = useRef(sound.play);
  playRef.current = sound.play;

  const { data } = useQuery({
    queryKey: ["my-notifications"],
    queryFn: () => fetchItems({}),
    enabled: Boolean(user),
  });
  // Role dipakai untuk tujuan tautan notifikasi payout (staff → antrean finance,
  // seller → keuangannya). Query key sama dengan site-header supaya cache gabung.
  const fetchRoles = useServerFn(getMyRoles);
  const { data: rolesData } = useQuery({
    queryKey: ["my-roles"],
    queryFn: () => fetchRoles({}),
    enabled: Boolean(user),
    staleTime: 5 * 60_000,
  });

  const items: any[] = (data as any)?.items ?? [];
  const unread = items.filter((n) => !n.read_at).length;
  const unreadBadge = formatUnreadBadge(unread);
  const staffRoles = isPayoutStaff((rolesData as any)?.roles);

  useRealtimeRefresh({
    channel: "notification-bell",
    tables: ["notifications"],
    filter: user ? `recipient_id=eq.${user.id}` : undefined,
    keys: [
      ["my-notifications"],
      ["customer-summary"],
      ["admin-sidebar-badges"],
      ["admin-overview"],
      ["admin-stores"],
    ],
    enabled: Boolean(user),
    onEvent: (payload) => {
      if (payload.eventType === "INSERT" && payload.new?.title) {
        setPulse(true);
        window.setTimeout(() => setPulse(false), 1600);
        // Lonceng dipasang lebih dari sekali (header desktop + mobile); hanya
        // instance pertama yang menerima id ini boleh berbunyi dan menampilkan kartu.
        if (!claimNotificationToast(payload.new.id)) return;
        playRef.current();
        const resolved = resolveToastHref(notificationHref(payload.new, staffRoles));
        pushNotificationToast({
          id: payload.new.id,
          title: payload.new.title,
          message: payload.new.message,
          type: payload.new.type,
          href: resolved,
        });
      }
    },
  });

  if (!user) return null;

  async function handleRead(id: string) {
    await markRead({ data: { id } });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["my-notifications"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-sidebar-badges"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-seller-notifications"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-seller-notifications-unread"] }),
    ]);
  }

  async function handleReadAll() {
    await markAll({});
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["my-notifications"] }),
      queryClient.invalidateQueries({ queryKey: ["customer-summary"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-sidebar-badges"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-seller-notifications"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-seller-notifications-unread"] }),
    ]);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={unread > 0 ? `Notifikasi, ${unread} belum dibaca` : "Notifikasi"}
          className={cn(
            "ios-press relative min-h-11 min-w-11 rounded-full text-muted-foreground hover:bg-surface hover:text-foreground",
            className,
          )}
        >
          <Bell
            className={cn(
              "size-[20px] transition-transform duration-200 motion-reduce:transition-none",
              pulse && "scale-110 text-foreground",
            )}
            strokeWidth={1.85}
            aria-hidden="true"
          />
          {unreadBadge ? (
            <span className="absolute right-1.5 top-2 grid h-[15px] min-w-[15px] place-items-center rounded-full bg-destructive px-1 text-[9px] font-bold leading-none tabular-nums text-destructive-foreground ring-2 ring-card">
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
        className="apple-notif-surface w-[min(24rem,calc(100vw-1.25rem))] overflow-hidden rounded-[24px] p-0"
      >
        <div className="flex items-center justify-between gap-2 px-4 pb-2.5 pt-3.5">
          <div className="flex min-w-0 items-baseline gap-2">
            <p className="font-display text-[15px] font-semibold tracking-[-0.02em] text-foreground">
              Notifikasi
            </p>
            <span className="text-xs tabular-nums text-muted-foreground">
              {unread > 0 ? `${unread} baru` : "Terbaca"}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={sound.toggle}
              aria-label={sound.enabled ? "Matikan suara notifikasi" : "Nyalakan suara notifikasi"}
              title={sound.enabled ? "Suara aktif" : "Suara senyap"}
              className="ios-press grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {sound.enabled ? (
                <Volume2 className="size-4" aria-hidden="true" />
              ) : (
                <VolumeX className="size-4" aria-hidden="true" />
              )}
            </button>
            {unread > 0 ? (
              <button
                type="button"
                onClick={handleReadAll}
                className="ios-press inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <CheckCheck className="size-3.5" aria-hidden="true" />
                <span>Baca semua</span>
              </button>
            ) : null}
          </div>
        </div>

        <ScrollArea className="max-h-[23rem]">
          {items.length === 0 ? (
            <div className="px-6 py-11 text-center">
              <Bell
                className="mx-auto size-5 text-muted-foreground/50"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <p className="mt-2.5 text-sm font-medium text-foreground">Belum ada notifikasi</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Kabar pesanan, saldo, dan Teras akan muncul di sini.
              </p>
            </div>
          ) : (
            <ul className="space-y-1.5 px-2.5 pb-2.5">
              {items.slice(0, 8).map((n) => {
                const tone = notificationTone(n.type);
                const isUnread = !n.read_at;
                const actionHref = notificationHref(n, staffRoles);

                const inner = (
                  <div className="flex items-start gap-2.5 px-3 py-2.5">
                    <span
                      className="mt-1.5 flex w-2 shrink-0 items-center justify-center"
                      aria-hidden="true"
                    >
                      <span
                        className={cn(
                          "size-2 rounded-full transition-opacity",
                          isUnread ? "bg-primary opacity-100" : "opacity-0",
                        )}
                      />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[11px] font-medium text-muted-foreground">
                          {tone.label}
                        </span>
                        <time
                          dateTime={n.created_at}
                          className="shrink-0 text-[11px] tabular-nums text-muted-foreground"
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
                      <p className="mt-0.5 line-clamp-2 text-pretty text-xs leading-relaxed text-muted-foreground">
                        {n.message}
                      </p>
                    </div>
                    {actionHref ? (
                      <ChevronRight
                        className="mt-3.5 size-3.5 shrink-0 text-muted-foreground/45 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
                        aria-hidden="true"
                      />
                    ) : null}
                  </div>
                );

                const itemClass = cn(
                  "group block w-full rounded-[16px] border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isUnread
                    ? "border-border/80 bg-card shadow-[0_1px_2px_oklch(0.18_0.03_205/5%)] hover:bg-surface/65"
                    : "border-transparent bg-transparent hover:bg-surface/65",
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
            onClick={() => setOpen(false)}
            className="ios-press flex min-h-9 w-full items-center justify-center rounded-xl text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Lihat semua notifikasi
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
