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
              "size-[19px] transition-transform duration-200 motion-reduce:transition-none",
              pulse && "scale-110 text-foreground",
            )}
            strokeWidth={1.9}
            aria-hidden="true"
          />
          {unreadBadge ? (
            <span className="absolute right-1.5 top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-none tabular-nums text-destructive-foreground ring-2 ring-card">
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
        className="apple-notif-surface w-[min(24.5rem,calc(100vw-1.25rem))] overflow-hidden rounded-[22px] p-0"
      >
        <div className="flex items-center justify-between gap-2 border-b border-border/80 px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="font-display text-[15px] font-semibold tracking-[-0.015em] text-foreground">
                Notifikasi
              </p>
              {unread > 0 ? (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary/12 px-1.5 text-[11px] font-semibold tabular-nums text-primary">
                  {unread > 99 ? "99+" : unread}
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 text-[11.5px] text-muted-foreground">
              {unread > 0 ? `${unread} belum dibaca` : "Semua sudah terbaca"}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={sound.toggle}
              aria-label={sound.enabled ? "Matikan suara notifikasi" : "Nyalakan suara notifikasi"}
              title={sound.enabled ? "Suara aktif" : "Suara senyap"}
              className="ios-press grid size-9 place-items-center rounded-xl text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                className="ios-press inline-flex h-9 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <CheckCheck className="size-3.5" aria-hidden="true" />
                <span>Tandai semua</span>
              </button>
            ) : null}
          </div>
        </div>

        <ScrollArea className="max-h-[22rem]">
          {items.length === 0 ? (
            <div className="px-5 py-11 text-center">
              <div className="mx-auto grid size-11 place-items-center rounded-[14px] bg-surface text-muted-foreground ring-1 ring-inset ring-border/70">
                <Bell className="size-5" aria-hidden="true" />
              </div>
              <p className="mt-3 text-sm font-semibold text-foreground">Belum ada notifikasi</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Kabar pesanan, saldo, dan interaksi Teras akan muncul di sini.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-border/70">
              {items.slice(0, 8).map((n) => {
                const tone = notificationTone(n.type);
                const Icon = tone.icon;
                const isUnread = !n.read_at;
                const actionHref = notificationHref(n, staffRoles);

                const inner = (
                  <div className="flex items-start gap-2.5 px-3.5 py-3">
                    <span
                      className="mt-3.5 flex w-2 shrink-0 items-center justify-center"
                      aria-hidden="true"
                    >
                      <span
                        className={cn(
                          "size-2 rounded-full transition-opacity",
                          isUnread ? "bg-primary opacity-100" : "opacity-0",
                        )}
                      />
                    </span>
                    <span
                      className={cn(
                        "mt-0.5 grid size-9 shrink-0 place-items-center rounded-[11px]",
                        tone.wrap,
                      )}
                    >
                      <Icon className="size-[17px]" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p
                          className={cn(
                            "line-clamp-1 text-[13px] leading-snug text-foreground",
                            isUnread ? "font-semibold" : "font-medium text-foreground/85",
                          )}
                        >
                          {isUnread ? <span className="sr-only">Belum dibaca: </span> : null}
                          {n.title}
                        </p>
                        <time
                          dateTime={n.created_at}
                          className="shrink-0 text-[11px] tabular-nums text-muted-foreground"
                        >
                          {relativeTime(n.created_at)}
                        </time>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-pretty text-xs leading-relaxed text-muted-foreground">
                        {n.message}
                      </p>
                      <p className="mt-1 text-[11px] font-medium text-muted-foreground/80">
                        {tone.label}
                      </p>
                    </div>
                    {actionHref ? (
                      <ChevronRight
                        className="mt-3 size-3.5 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
                        aria-hidden="true"
                      />
                    ) : null}
                  </div>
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
                        className={cn(
                          "group block w-full text-left transition-colors hover:bg-surface/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                          isUnread && "bg-primary/[0.035]",
                        )}
                      >
                        {inner}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (isUnread) void handleRead(n.id);
                        }}
                        className={cn(
                          "group block w-full text-left transition-colors hover:bg-surface/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                          isUnread && "bg-primary/[0.035]",
                        )}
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

        <div className="border-t border-border/80 bg-surface/35 p-1.5">
          <Link
            to="/dashboard/notifikasi"
            onClick={() => setOpen(false)}
            className="ios-press flex min-h-10 w-full items-center justify-center rounded-xl text-xs font-semibold text-foreground transition-colors hover:bg-card hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Lihat semua notifikasi
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
