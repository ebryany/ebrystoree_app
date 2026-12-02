import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bell, Check, CheckCheck, ChevronRight, Volume2, VolumeX } from "lucide-react";

import { AdminError } from "@/components/admin/admin-ui";
import { EmptyState } from "@/components/ebry/states";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { useNotificationSound } from "@/hooks/use-notification-sound";
import { getMyRoles } from "@/lib/admin.functions";
import {
  listMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/orders.functions";
import {
  dayGroupLabel,
  isPayoutStaff,
  NOTIFICATION_CATEGORIES,
  notificationCategory,
  notificationHref,
  notificationSegment,
  notificationTone,
  relativeTime,
  type NotificationCategory,
  type NotificationSegment,
} from "@/components/ebry/notification-meta";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/dashboard/notifikasi")({
  head: () => ({
    meta: [
      { title: "Notifikasi | Ebrystore" },
      {
        name: "description",
        content:
          "Pemberitahuan pesanan, pembayaran, saldo, dan komunitas Teras akun Ebrystore Anda.",
      },
      { property: "og:title", content: "Notifikasi | Ebrystore" },
      { property: "og:description", content: "Riwayat pemberitahuan akun Anda." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Notifikasi,
});

type Item = {
  id: string;
  type: string;
  title: string;
  message: string;
  related_type: string | null;
  related_id: string | null;
  read_at: string | null;
  created_at: string;
};

type CategoryFilter = "all" | NotificationCategory;

function Notifikasi() {
  const queryClient = useQueryClient();
  const fetchItems = useServerFn(listMyNotifications);
  const markRead = useServerFn(markNotificationRead);
  const markAll = useServerFn(markAllNotificationsRead);
  const fetchRoles = useServerFn(getMyRoles);
  const sound = useNotificationSound();
  const [segment, setSegment] = useState<NotificationSegment>("all");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [unreadOnly, setUnreadOnly] = useState(false);

  const { data, isPending, error } = useQuery({
    queryKey: ["my-notifications"],
    queryFn: () => fetchItems({}),
  });
  const { data: rolesData } = useQuery({
    queryKey: ["my-roles"],
    queryFn: () => fetchRoles({}),
    staleTime: 5 * 60_000,
  });
  const staff = isPayoutStaff((rolesData as { roles?: string[] } | undefined)?.roles);

  useRealtimeRefresh({
    channel: "my-notifications-page",
    tables: ["notifications"],
    keys: [["my-notifications"], ["customer-summary"]],
  });

  const items = useMemo(
    () => ((data as { items?: Item[] } | undefined)?.items ?? []) as Item[],
    [data],
  );
  const unread = items.filter((n) => !n.read_at).length;

  const segmentCounts = useMemo(() => {
    let transaksiTotal = 0;
    let transaksiUnread = 0;
    let komunitasTotal = 0;
    let komunitasUnread = 0;
    for (const n of items) {
      if (notificationSegment(n.type) === "transaksi") {
        transaksiTotal += 1;
        if (!n.read_at) transaksiUnread += 1;
      } else {
        komunitasTotal += 1;
        if (!n.read_at) komunitasUnread += 1;
      }
    }
    return {
      all: { total: items.length, unread },
      transaksi: { total: transaksiTotal, unread: transaksiUnread },
      komunitas: { total: komunitasTotal, unread: komunitasUnread },
    };
  }, [items, unread]);

  const segmentedItems = useMemo(
    () =>
      segment === "all" ? items : items.filter((n) => notificationSegment(n.type) === segment),
    [items, segment],
  );

  // Hitung total & belum dibaca per kategori pada segmen aktif.
  const counts = useMemo(() => {
    const map = new Map<CategoryFilter, { total: number; unread: number }>();
    const segUnread = segmentedItems.filter((n) => !n.read_at).length;
    map.set("all", { total: segmentedItems.length, unread: segUnread });
    for (const c of NOTIFICATION_CATEGORIES) map.set(c.key, { total: 0, unread: 0 });
    for (const n of segmentedItems) {
      const entry = map.get(notificationCategory(n.type))!;
      entry.total += 1;
      if (!n.read_at) entry.unread += 1;
    }
    return map;
  }, [segmentedItems]);

  const groups = useMemo(() => {
    const visible = segmentedItems.filter(
      (n) =>
        (category === "all" || notificationCategory(n.type) === category) &&
        (!unreadOnly || !n.read_at),
    );
    const map = new Map<string, Item[]>();
    for (const n of visible) {
      const key = dayGroupLabel(n.created_at);
      map.set(key, [...(map.get(key) ?? []), n]);
    }
    return [...map.entries()];
  }, [segmentedItems, category, unreadOnly]);

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["my-notifications"] });
    await queryClient.invalidateQueries({ queryKey: ["customer-summary"] });
  }
  async function handleRead(id: string) {
    const now = new Date().toISOString();
    queryClient.setQueryData(["my-notifications"], (prev: any) =>
      prev?.items
        ? {
            ...prev,
            items: prev.items.map((n: Item) =>
              n.id === id ? { ...n, read_at: n.read_at ?? now } : n,
            ),
          }
        : prev,
    );
    await markRead({ data: { id } });
    await refresh();
  }
  async function handleReadAll() {
    const now = new Date().toISOString();
    queryClient.setQueryData(["my-notifications"], (prev: any) =>
      prev?.items
        ? { ...prev, items: prev.items.map((n: Item) => ({ ...n, read_at: n.read_at ?? now })) }
        : prev,
    );
    await markAll({});
    await refresh();
  }

  const filters: Array<{ key: CategoryFilter; label: string }> = [
    { key: "all", label: "Semua kategori" },
    // Kategori kosong disembunyikan supaya baris filter tetap ringkas.
    ...NOTIFICATION_CATEGORIES.filter((c) => (counts.get(c.key)?.total ?? 0) > 0).map((c) => ({
      key: c.key,
      label: c.label,
    })),
  ];

  const visibleCount = groups.reduce((sum, [, list]) => sum + list.length, 0);

  return (
    <div className="max-w-[760px] space-y-5">
      {/* Header editorial SaaS + kontrol ala macOS Notification Center */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.025em] text-foreground sm:text-[26px]">
            Notifikasi
          </h1>
          <p className="mt-1 text-sm tabular-nums text-muted-foreground" aria-live="polite">
            {unread > 0
              ? `${unread} belum dibaca dari ${items.length} pemberitahuan`
              : items.length > 0
                ? "Semua pemberitahuan sudah terbaca"
                : "Belum ada pemberitahuan masuk"}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={sound.toggle}
            aria-label={sound.enabled ? "Matikan suara notifikasi" : "Nyalakan suara notifikasi"}
            aria-pressed={sound.enabled}
            className="ios-press inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border/80 bg-card px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-10"
          >
            {sound.enabled ? (
              <Volume2 className="size-4 text-foreground" aria-hidden="true" />
            ) : (
              <VolumeX className="size-4" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{sound.enabled ? "Suara aktif" : "Senyap"}</span>
          </button>

          <button
            type="button"
            onClick={handleReadAll}
            disabled={unread === 0}
            className={cn(
              "ios-press inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition-colors disabled:pointer-events-none disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-10",
              unread > 0
                ? "bg-foreground text-background hover:opacity-90 dark:bg-primary dark:text-primary-foreground"
                : "border border-border/80 bg-card text-muted-foreground",
            )}
          >
            <CheckCheck className="size-4" aria-hidden="true" />
            <span>Tandai semua dibaca</span>
          </button>
        </div>
      </header>

      {/* Bilah segmen utama + sakelar Semua / Belum dibaca bergaya Apple Segmented Control */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3 border-b border-border/80 pb-3 sm:flex-row sm:items-center sm:justify-between sm:pb-0">
          <div
            role="tablist"
            aria-label="Segmen notifikasi"
            onKeyDown={(e) => {
              const order: NotificationSegment[] = ["all", "transaksi", "komunitas"];
              const cur = order.indexOf(segment);
              if (cur < 0) return;
              let next = -1;
              if (e.key === "ArrowRight") next = (cur + 1) % order.length;
              else if (e.key === "ArrowLeft") next = (cur - 1 + order.length) % order.length;
              else if (e.key === "Home") next = 0;
              else if (e.key === "End") next = order.length - 1;
              if (next < 0) return;
              e.preventDefault();
              setSegment(order[next]);
              setCategory("all");
              const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
              const target = buttons[next];
              target?.focus();
              target?.scrollIntoView({
                block: "nearest",
                inline: "nearest",
                container: "nearest",
              } as ScrollIntoViewOptions);
            }}
            className="-mx-1 flex items-stretch gap-0.5 overflow-x-auto px-1 [scroll-snap-type:inline_proximity] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {(
              [
                { key: "all", label: "Semua", meta: segmentCounts.all },
                { key: "transaksi", label: "Transaksi & Produk", meta: segmentCounts.transaksi },
                { key: "komunitas", label: "Komunitas & Chat", meta: segmentCounts.komunitas },
              ] as const
            ).map((tab) => {
              const active = segment === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  onClick={(ev) => {
                    setSegment(tab.key);
                    setCategory("all");
                    ev.currentTarget.scrollIntoView({
                      block: "nearest",
                      inline: "nearest",
                      container: "nearest",
                    } as ScrollIntoViewOptions);
                  }}
                  className={cn(
                    "teras-tab-btn inline-flex min-h-11 shrink-0 snap-start items-center gap-2 whitespace-nowrap px-3 text-[13.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span>{tab.label}</span>
                  {tab.meta.unread > 0 ? (
                    <span
                      className={cn(
                        "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums leading-none",
                        active ? "bg-primary/14 text-primary" : "bg-surface text-muted-foreground",
                      )}
                    >
                      {tab.meta.unread > 99 ? "99+" : tab.meta.unread}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <div
            role="group"
            aria-label="Filter status baca"
            className="inline-flex w-full shrink-0 items-center rounded-xl bg-surface/90 p-1 sm:mb-2 sm:w-auto"
          >
            {(
              [
                { key: false, label: "Semua" },
                { key: true, label: "Belum dibaca" },
              ] as const
            ).map((opt) => {
              const active = unreadOnly === opt.key;
              return (
                <button
                  key={opt.label}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setUnreadOnly(opt.key)}
                  className={cn(
                    "ios-press min-h-9 flex-1 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8 sm:flex-initial",
                    active
                      ? "bg-card text-foreground shadow-[0_1px_3px_oklch(0.18_0.03_205/12%)] dark:bg-surface-selected"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Filter kategori ringkas satu baris (muncul hanya jika ada lebih dari 1 kategori aktif) */}
        {filters.length > 2 ? (
          <nav
            aria-label="Kategori notifikasi"
            className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scroll-snap-type:inline_proximity] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {filters.map((f) => {
              const active = category === f.key;
              const c = counts.get(f.key);
              return (
                <button
                  key={f.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCategory(f.key)}
                  className={cn(
                    "ios-press inline-flex min-h-9 shrink-0 snap-start items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "border-transparent bg-foreground text-background dark:bg-primary dark:text-primary-foreground"
                      : "border-border/80 bg-card text-muted-foreground hover:border-border hover:text-foreground",
                  )}
                >
                  <span>{f.label}</span>
                  {c && c.unread > 0 ? (
                    <span
                      className={cn(
                        "inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums leading-none",
                        active
                          ? "bg-background/20 text-background dark:bg-primary-foreground/20 dark:text-primary-foreground"
                          : "bg-primary/12 text-primary",
                      )}
                    >
                      {c.unread > 99 ? "99+" : c.unread}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        ) : null}
      </div>

      {/* Daftar notifikasi bergaya Apple Inset Grouped per hari */}
      <section aria-label="Daftar notifikasi" className="min-w-0 space-y-5">
        {isPending ? (
          <div
            aria-busy="true"
            className="overflow-hidden rounded-[20px] border border-border/80 bg-card divide-y divide-border/70"
          >
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-start gap-3 px-4 py-4 sm:px-5">
                <span className="size-10 shrink-0 animate-pulse rounded-[12px] bg-muted motion-reduce:animate-none" />
                <span className="flex-1 space-y-2 pt-0.5">
                  <span className="block h-3.5 w-1/3 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                  <span className="block h-3 w-3/4 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                </span>
              </div>
            ))}
          </div>
        ) : error || (data as { error?: string } | undefined)?.error ? (
          <AdminError message={(data as { error?: string } | undefined)?.error ?? undefined} />
        ) : groups.length === 0 ? (
          <div className="overflow-hidden rounded-[20px] border border-border/80 bg-card p-6">
            <EmptyState
              icon={Bell}
              className="border-0 p-2"
              title={unreadOnly ? "Tidak ada yang belum dibaca" : "Belum ada notifikasi"}
              description={
                unreadOnly
                  ? "Semua pemberitahuan di filter ini sudah Anda baca."
                  : "Kabar pesanan, pembayaran, saldo, dan interaksi Teras akan muncul di sini."
              }
            />
          </div>
        ) : (
          <>
            {groups.map(([label, list]) => (
              <div key={label} className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                    {label}
                  </h2>
                  <span className="text-[11px] tabular-nums text-muted-foreground/80">
                    {list.length}
                  </span>
                </div>
                <ul className="overflow-hidden rounded-[20px] border border-border/80 bg-card divide-y divide-border/70">
                  {list.map((n, index) => (
                    <NotificationRow
                      key={n.id}
                      item={n}
                      staff={staff}
                      defer={index >= 6}
                      onRead={() => handleRead(n.id)}
                    />
                  ))}
                </ul>
              </div>
            ))}
            <p className="px-1 text-right text-xs tabular-nums text-muted-foreground">
              Menampilkan {visibleCount} pemberitahuan
            </p>
          </>
        )}
      </section>
    </div>
  );
}

/** Sorot nominal rupiah secara halus dengan angka tabular. */
function renderHighlightMessage(message: string) {
  const parts = message.split(/(Rp\s?[\d.,]+)/g);
  return parts.map((part, index) =>
    /^Rp\s?[\d.,]+$/.test(part) ? (
      <span key={index} className="font-semibold tabular-nums text-foreground/90">
        {part}
      </span>
    ) : (
      <span key={index}>{part}</span>
    ),
  );
}

function NotificationRow({
  item: n,
  staff,
  defer = false,
  onRead,
}: {
  item: Item;
  staff: boolean;
  defer?: boolean;
  onRead: () => void;
}) {
  const tone = notificationTone(n.type);
  const Icon = tone.icon;
  const unread = !n.read_at;
  const href = notificationHref(n, staff);

  const body = (
    <>
      <span className="mt-4 flex w-2 shrink-0 items-center justify-center" aria-hidden="true">
        <span
          className={cn(
            "size-2 rounded-full transition-opacity",
            unread ? "bg-primary opacity-100" : "opacity-0",
          )}
        />
      </span>
      <span
        className={cn("mt-0.5 grid size-10 shrink-0 place-items-center rounded-[12px]", tone.wrap)}
      >
        <Icon className="size-[19px]" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <p
            className={cn(
              "line-clamp-1 text-[14px] leading-snug text-foreground",
              unread ? "font-semibold" : "font-medium text-foreground/85",
            )}
          >
            {unread ? <span className="sr-only">Belum dibaca: </span> : null}
            {n.title}
          </p>
          <time
            dateTime={n.created_at}
            title={new Date(n.created_at).toLocaleString("id-ID", {
              dateStyle: "medium",
              timeStyle: "short",
            })}
            className="shrink-0 text-[11.5px] tabular-nums text-muted-foreground"
          >
            {relativeTime(n.created_at)}
          </time>
        </div>
        <p className="mt-0.5 line-clamp-2 text-pretty text-[13px] leading-relaxed text-muted-foreground">
          {renderHighlightMessage(n.message)}
        </p>
        <p className="mt-1 text-[11.5px] font-medium text-muted-foreground/75">{tone.label}</p>
      </div>
      {href ? (
        <ChevronRight
          className="mt-3.5 size-4 shrink-0 text-muted-foreground/45 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
          aria-hidden="true"
        />
      ) : null}
    </>
  );

  const rowClass = cn(
    "group flex min-w-0 flex-1 items-start gap-3 px-3.5 py-3.5 text-left transition-colors hover:bg-surface/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-5 sm:py-4",
    unread && "bg-primary/[0.035]",
  );

  return (
    <li className={cn("relative flex items-stretch", defer && "cv-row")}>
      {href ? (
        <Link
          to={href.to as never}
          params={href.params as never}
          onClick={unread ? onRead : undefined}
          className={rowClass}
        >
          {body}
        </Link>
      ) : (
        <button type="button" onClick={unread ? onRead : undefined} className={rowClass}>
          {body}
        </button>
      )}
      {unread && href ? (
        <button
          type="button"
          onClick={onRead}
          aria-label={`Tandai "${n.title}" sudah dibaca`}
          title="Tandai dibaca"
          className="ios-press grid w-11 shrink-0 place-items-center border-l border-border/60 text-muted-foreground transition-colors hover:bg-surface hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <Check className="size-4" aria-hidden="true" />
        </button>
      ) : null}
    </li>
  );
}
