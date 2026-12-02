import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowUpRight,
  Bell,
  Check,
  CheckCheck,
  ChevronRight,
  Volume2,
  VolumeX,
} from "lucide-react";

import { AdminError } from "@/components/admin/admin-ui";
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
  notificationHref,
  notificationSegment,
  notificationTone,
  relativeTime,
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

/** Label aksi kontekstual pada panel detail notifikasi. */
function detailActionLabel(item: Item, staff: boolean): string {
  switch (item.related_type) {
    case "order":
      return "Buka pesanan";
    case "social_post":
      return "Buka utas Teras";
    case "product_inquiry":
      return "Buka percakapan";
    case "credit_ledger":
      return "Lihat saldo Ebrystore";
    case "payout":
      return staff ? "Tinjau penarikan" : "Buka keuangan toko";
    case "payment":
      return "Tinjau pembayaran";
    case "refund":
      return "Tinjau refund";
    case "store":
      return staff ? "Tinjau toko seller" : "Buka dashboard toko";
    case "product":
      return "Lihat produk";
    default:
      return "Buka halaman terkait";
  }
}

/** Sorot nominal rupiah secara bersih dengan angka tabular. */
function renderHighlightMessage(message: string) {
  const parts = message.split(/(Rp\s?[\d.,]+)/g);
  return parts.map((part, index) =>
    /^Rp\s?[\d.,]+$/.test(part) ? (
      <span key={index} className="font-semibold tabular-nums text-foreground">
        {part}
      </span>
    ) : (
      <span key={index}>{part}</span>
    ),
  );
}

/** Cap waktu ringkas bergaya Apple Mail (Baru, 12m, 3j, 2h, atau tanggal). */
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

function Notifikasi() {
  const queryClient = useQueryClient();
  const fetchItems = useServerFn(listMyNotifications);
  const markRead = useServerFn(markNotificationRead);
  const markAll = useServerFn(markAllNotificationsRead);
  const fetchRoles = useServerFn(getMyRoles);
  const sound = useNotificationSound();

  const [segment, setSegment] = useState<NotificationSegment>("all");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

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
    let transaksiUnread = 0;
    let komunitasUnread = 0;
    for (const n of items) {
      if (n.read_at) continue;
      if (notificationSegment(n.type) === "transaksi") transaksiUnread += 1;
      else komunitasUnread += 1;
    }
    return {
      all: unread,
      transaksi: transaksiUnread,
      komunitas: komunitasUnread,
    };
  }, [items, unread]);

  const visibleItems = useMemo(
    () =>
      items.filter(
        (n) =>
          (segment === "all" || notificationSegment(n.type) === segment) &&
          (!unreadOnly || !n.read_at),
      ),
    [items, segment, unreadOnly],
  );

  const groups = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const n of visibleItems) {
      const key = dayGroupLabel(n.created_at);
      map.set(key, [...(map.get(key) ?? []), n]);
    }
    return [...map.entries()];
  }, [visibleItems]);

  const activeItem = useMemo(() => {
    if (visibleItems.length === 0) return null;
    if (selectedId) {
      const found = visibleItems.find((n) => n.id === selectedId);
      if (found) return found;
    }
    return visibleItems[0];
  }, [visibleItems, selectedId]);

  useEffect(() => {
    if (activeItem && activeItem.id !== selectedId) {
      setSelectedId(activeItem.id);
    }
  }, [activeItem, selectedId]);

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["my-notifications"] });
    await queryClient.invalidateQueries({ queryKey: ["customer-summary"] });
  }

  async function handleRead(id: string) {
    const now = new Date().toISOString();
    queryClient.setQueryData(["my-notifications"], (prev: { items?: Item[] } | undefined) =>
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
    queryClient.setQueryData(["my-notifications"], (prev: { items?: Item[] } | undefined) =>
      prev?.items
        ? {
            ...prev,
            items: prev.items.map((n: Item) => ({ ...n, read_at: n.read_at ?? now })),
          }
        : prev,
    );
    await markAll({});
    await refresh();
  }

  const segments = [
    { key: "all" as const, label: "Semua", unread: segmentCounts.all },
    { key: "transaksi" as const, label: "Transaksi & Produk", unread: segmentCounts.transaksi },
    { key: "komunitas" as const, label: "Komunitas & Chat", unread: segmentCounts.komunitas },
  ];

  const handleSegmentKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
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
    const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    const target = buttons[next];
    target?.focus();
    target?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
      container: "nearest",
    } as ScrollIntoViewOptions);
  };

  const activeTone = activeItem ? notificationTone(activeItem.type) : null;
  const ActiveIcon = activeTone?.icon ?? Bell;
  const activeHref = activeItem ? notificationHref(activeItem, staff) : null;

  return (
    <div className="min-w-0">
      {/* Desktop (lg+): Apple Mail / macOS Split-View Notification Center */}
      <div className="hidden overflow-hidden rounded-[22px] border border-border/80 bg-card lg:grid lg:min-h-[calc(100dvh-7.5rem)] lg:grid-cols-[minmax(360px,1.02fr)_minmax(340px,0.98fr)]">
        {/* Panel kiri: stream kotak masuk */}
        <section aria-label="Daftar notifikasi" className="flex min-w-0 flex-col">
          <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border/75 px-5">
            <div className="flex min-w-0 items-baseline gap-2.5">
              <h1 className="font-display text-[17px] font-semibold tracking-[-0.02em] text-foreground">
                Notifikasi
              </h1>
              <span className="text-xs tabular-nums text-muted-foreground" aria-live="polite">
                {unread > 0 ? `${unread} baru` : `${items.length}`}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                aria-pressed={unreadOnly}
                onClick={() => setUnreadOnly((v) => !v)}
                className={cn(
                  "ios-press inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  unreadOnly
                    ? "bg-foreground text-background dark:bg-primary dark:text-primary-foreground"
                    : "text-muted-foreground hover:bg-surface hover:text-foreground",
                )}
              >
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    unreadOnly
                      ? "bg-current"
                      : unread > 0
                        ? "bg-primary"
                        : "bg-muted-foreground/40",
                  )}
                  aria-hidden="true"
                />
                <span>Belum dibaca</span>
              </button>

              <button
                type="button"
                onClick={sound.toggle}
                aria-label={
                  sound.enabled ? "Matikan suara notifikasi" : "Nyalakan suara notifikasi"
                }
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
                  aria-label="Tandai semua notifikasi sudah dibaca"
                  title="Tandai semua dibaca"
                  className="ios-press grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <CheckCheck className="size-4" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </header>

          {/* Segmen flush satu baris */}
          <div
            role="tablist"
            aria-label="Segmen notifikasi"
            onKeyDown={handleSegmentKeyDown}
            className="flex shrink-0 items-stretch gap-1 border-b border-border/75 px-3"
          >
            {segments.map((tab) => {
              const active = segment === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => setSegment(tab.key)}
                  className={cn(
                    "teras-tab-btn inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span>{tab.label}</span>
                  {tab.unread > 0 ? (
                    <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                      {tab.unread > 99 ? "99+" : tab.unread}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* Daftar baris inset ala macOS Mail */}
          <div className="flex-1 overflow-y-auto py-2">
            {isPending ? (
              <div aria-busy="true" className="space-y-1 px-3 py-1">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="space-y-2 rounded-xl px-3 py-3">
                    <div className="flex justify-between gap-4">
                      <span className="h-3.5 w-2/5 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                      <span className="h-3 w-8 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                    </div>
                    <span className="block h-3 w-4/5 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                  </div>
                ))}
              </div>
            ) : error || (data as { error?: string } | undefined)?.error ? (
              <div className="p-4">
                <AdminError
                  message={(data as { error?: string } | undefined)?.error ?? undefined}
                />
              </div>
            ) : groups.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center px-6 py-16 text-center">
                <p className="text-sm font-semibold text-foreground">
                  {unreadOnly ? "Semua sudah terbaca" : "Kotak notifikasi kosong"}
                </p>
                <p className="mt-1 max-w-[260px] text-xs leading-relaxed text-muted-foreground">
                  {unreadOnly
                    ? "Tidak ada pemberitahuan yang belum dibaca pada segmen ini."
                    : "Pembaruan pesanan, pembayaran, saldo, dan Teras akan tampil di sini."}
                </p>
                {unreadOnly ? (
                  <button
                    type="button"
                    onClick={() => setUnreadOnly(false)}
                    className="mt-3 text-xs font-semibold text-primary hover:underline"
                  >
                    Tampilkan semua notifikasi
                  </button>
                ) : null}
              </div>
            ) : (
              groups.map(([label, list]) => (
                <div key={label} className="mb-3 last:mb-0">
                  <h2 className="px-5 pb-1 pt-2 text-[11px] font-medium text-muted-foreground/85">
                    {label}
                  </h2>
                  <ul className="space-y-0.5 px-2">
                    {list.map((n, index) => {
                      const isUnread = !n.read_at;
                      const isSelected = activeItem?.id === n.id;
                      const tone = notificationTone(n.type);
                      return (
                        <li key={n.id} className={cn(index >= 8 && "cv-row")}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedId(n.id);
                              if (isUnread) void handleRead(n.id);
                            }}
                            className={cn(
                              "group flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              isSelected
                                ? "bg-primary/[0.08] dark:bg-primary/[0.15]"
                                : "hover:bg-surface/75",
                            )}
                          >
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
                                <p
                                  className={cn(
                                    "truncate text-[13.5px] leading-snug tracking-[-0.01em]",
                                    isUnread
                                      ? "font-semibold text-foreground"
                                      : "font-medium text-foreground/80",
                                  )}
                                >
                                  {isUnread ? (
                                    <span className="sr-only">Belum dibaca: </span>
                                  ) : null}
                                  {n.title}
                                </p>
                                <time
                                  dateTime={n.created_at}
                                  className="shrink-0 text-[11px] tabular-nums text-muted-foreground"
                                >
                                  {compactTime(n.created_at)}
                                </time>
                              </div>
                              <p className="mt-0.5 line-clamp-2 text-[12.5px] leading-[1.45] text-muted-foreground">
                                {n.message}
                              </p>
                              <p className="mt-1 text-[11px] text-muted-foreground/70">
                                {tone.label}
                              </p>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Panel kanan: pembaca detail ala macOS Mail */}
        <aside
          aria-label="Detail notifikasi terpilih"
          className="flex min-w-0 flex-col justify-between border-l border-border/75 bg-surface/30"
        >
          {activeItem && activeTone ? (
            <>
              <div className="space-y-6 p-7">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-[12px] border border-border/80 bg-card text-foreground shadow-[0_1px_2px_oklch(0.18_0.03_205/5%)]">
                      <ActiveIcon className="size-[18px]" strokeWidth={1.8} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-foreground">{activeTone.label}</p>
                      <time
                        dateTime={activeItem.created_at}
                        className="mt-0.5 block text-xs tabular-nums text-muted-foreground"
                      >
                        {new Date(activeItem.created_at).toLocaleString("id-ID", {
                          weekday: "short",
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </time>
                    </div>
                  </div>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {relativeTime(activeItem.created_at)}
                  </span>
                </div>

                <div className="space-y-3 border-t border-border/70 pt-6">
                  <h2 className="text-balance font-display text-[21px] font-semibold leading-snug tracking-[-0.025em] text-foreground">
                    {activeItem.title}
                  </h2>
                  <p className="whitespace-pre-line text-pretty text-[14.5px] leading-[1.65] text-foreground/80">
                    {renderHighlightMessage(activeItem.message)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-2">
                  {activeHref ? (
                    <Link
                      to={activeHref.to as never}
                      params={activeHref.params as never}
                      onClick={() => {
                        if (!activeItem.read_at) void handleRead(activeItem.id);
                      }}
                      className="ios-press inline-flex h-10 items-center gap-1.5 rounded-full bg-foreground px-4 text-[13px] font-semibold text-background transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-primary dark:text-primary-foreground"
                    >
                      <span>{detailActionLabel(activeItem, staff)}</span>
                      <ArrowUpRight className="size-3.5" aria-hidden="true" />
                    </Link>
                  ) : null}

                  {!activeItem.read_at ? (
                    <button
                      type="button"
                      onClick={() => void handleRead(activeItem.id)}
                      className="ios-press inline-flex h-10 items-center gap-1.5 rounded-full border border-border/80 bg-card px-4 text-[13px] font-medium text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Check className="size-3.5" aria-hidden="true" />
                      <span>Tandai dibaca</span>
                    </button>
                  ) : (
                    <span className="inline-flex h-10 items-center gap-1.5 px-1 text-xs text-muted-foreground">
                      <Check className="size-3.5 text-muted-foreground/70" aria-hidden="true" />
                      <span>Sudah dibaca</span>
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-border/70 px-7 py-3.5 text-xs text-muted-foreground">
                <span>
                  Suara notifikasi:{" "}
                  <strong className="font-medium text-foreground">
                    {sound.enabled ? "Aktif" : "Senyap"}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={sound.toggle}
                  className="font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {sound.enabled ? "Senyapkan" : "Aktifkan"}
                </button>
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <Bell
                className="size-6 text-muted-foreground/45"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <p className="mt-3 text-sm font-medium text-foreground">Pilih pemberitahuan</p>
              <p className="mt-1 max-w-[240px] text-xs leading-relaxed text-muted-foreground">
                Klik salah satu pemberitahuan di sebelah kiri untuk membaca isi lengkapnya.
              </p>
            </div>
          )}
        </aside>
      </div>

      {/* Mobile & Tablet (< lg): iOS 26 Stacked Notification Center */}
      <div className="space-y-4 lg:hidden">
        <header className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-[26px] font-bold tracking-[-0.03em] text-foreground">
              Notifikasi
            </h1>
            <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
              {unread > 0 ? `${unread} belum dibaca` : "Semua sudah terbaca"}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={sound.toggle}
              aria-label={sound.enabled ? "Matikan suara notifikasi" : "Nyalakan suara notifikasi"}
              className="ios-press grid size-11 place-items-center rounded-full border border-border/80 bg-card text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {sound.enabled ? (
                <Volume2 className="size-4 text-foreground" aria-hidden="true" />
              ) : (
                <VolumeX className="size-4" aria-hidden="true" />
              )}
            </button>
            {unread > 0 ? (
              <button
                type="button"
                onClick={handleReadAll}
                className="ios-press inline-flex min-h-11 items-center gap-1.5 rounded-full bg-foreground px-3.5 text-xs font-semibold text-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-primary dark:text-primary-foreground"
              >
                <CheckCheck className="size-3.5" aria-hidden="true" />
                <span>Baca semua</span>
              </button>
            ) : null}
          </div>
        </header>

        <div className="space-y-2.5">
          <div
            role="tablist"
            aria-label="Segmen notifikasi mobile"
            onKeyDown={handleSegmentKeyDown}
            className="flex items-stretch border-b border-border/80"
          >
            {segments.map((tab) => {
              const active = segment === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => setSegment(tab.key)}
                  className={cn(
                    "teras-tab-btn inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 whitespace-nowrap px-2 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    active ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  <span>{tab.label}</span>
                  {tab.unread > 0 ? (
                    <span className="text-[11px] font-medium tabular-nums text-primary">
                      {tab.unread > 99 ? "99+" : tab.unread}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {unread > 0 || unreadOnly ? (
            <div className="flex items-center justify-between">
              <button
                type="button"
                aria-pressed={unreadOnly}
                onClick={() => setUnreadOnly((v) => !v)}
                className={cn(
                  "ios-press inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  unreadOnly
                    ? "border-transparent bg-foreground text-background dark:bg-primary dark:text-primary-foreground"
                    : "border-border/80 bg-card text-muted-foreground",
                )}
              >
                <span
                  className={cn("size-1.5 rounded-full", unreadOnly ? "bg-current" : "bg-primary")}
                  aria-hidden="true"
                />
                <span>Hanya belum dibaca</span>
              </button>
              <span className="text-[11.5px] tabular-nums text-muted-foreground">
                {visibleItems.length} item
              </span>
            </div>
          ) : null}
        </div>

        <section aria-label="Daftar notifikasi mobile" className="space-y-5">
          {isPending ? (
            <div aria-busy="true" className="space-y-2">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="space-y-2 rounded-[20px] border border-border/75 bg-card p-4"
                >
                  <span className="block h-3.5 w-2/5 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                  <span className="block h-3 w-4/5 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                </div>
              ))}
            </div>
          ) : error || (data as { error?: string } | undefined)?.error ? (
            <AdminError message={(data as { error?: string } | undefined)?.error ?? undefined} />
          ) : groups.length === 0 ? (
            <div className="rounded-[20px] border border-border/75 bg-card px-5 py-10 text-center">
              <p className="text-sm font-semibold text-foreground">
                {unreadOnly ? "Semua sudah terbaca" : "Belum ada notifikasi"}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {unreadOnly
                  ? "Tidak ada pemberitahuan baru pada segmen ini."
                  : "Kabar pesanan, pembayaran, saldo, dan Teras akan muncul di sini."}
              </p>
              {unreadOnly ? (
                <button
                  type="button"
                  onClick={() => setUnreadOnly(false)}
                  className="mt-3 min-h-10 text-xs font-semibold text-primary"
                >
                  Lihat semua notifikasi
                </button>
              ) : null}
            </div>
          ) : (
            groups.map(([label, list]) => (
              <div key={label} className="space-y-2">
                <h2 className="px-1 text-xs font-medium text-muted-foreground">{label}</h2>
                <ul className="space-y-2">
                  {list.map((n, index) => {
                    const isUnread = !n.read_at;
                    const tone = notificationTone(n.type);
                    const href = notificationHref(n, staff);
                    const cardContent = (
                      <div className="flex items-start gap-2.5">
                        <span
                          className="mt-1.5 flex w-2 shrink-0 items-center justify-center"
                          aria-hidden="true"
                        >
                          <span
                            className={cn(
                              "size-2 rounded-full",
                              isUnread ? "bg-primary" : "opacity-0",
                            )}
                          />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-[11px] font-medium text-muted-foreground">
                              {tone.label}
                            </span>
                            <time
                              dateTime={n.created_at}
                              className="shrink-0 text-[11px] tabular-nums text-muted-foreground"
                            >
                              {compactTime(n.created_at)}
                            </time>
                          </div>
                          <p
                            className={cn(
                              "mt-0.5 text-[14px] leading-snug tracking-[-0.01em] text-foreground",
                              isUnread ? "font-semibold" : "font-medium text-foreground/85",
                            )}
                          >
                            {isUnread ? <span className="sr-only">Belum dibaca: </span> : null}
                            {n.title}
                          </p>
                          <p className="mt-0.5 line-clamp-2 text-pretty text-[13px] leading-relaxed text-muted-foreground">
                            {renderHighlightMessage(n.message)}
                          </p>
                        </div>
                        {href ? (
                          <ChevronRight
                            className="mt-4 size-4 shrink-0 text-muted-foreground/45"
                            aria-hidden="true"
                          />
                        ) : null}
                      </div>
                    );

                    const cardClass = cn(
                      "ios-press block w-full rounded-[20px] border px-3.5 py-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isUnread
                        ? "border-border bg-card shadow-[0_1px_3px_oklch(0.18_0.03_205/5%)]"
                        : "border-border/65 bg-card/80",
                    );

                    return (
                      <li key={n.id} className={cn(index >= 6 && "cv-row")}>
                        {href ? (
                          <Link
                            to={href.to as never}
                            params={href.params as never}
                            onClick={isUnread ? () => void handleRead(n.id) : undefined}
                            className={cardClass}
                          >
                            {cardContent}
                          </Link>
                        ) : (
                          <button
                            type="button"
                            onClick={isUnread ? () => void handleRead(n.id) : undefined}
                            className={cardClass}
                          >
                            {cardContent}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
        </section>
      </div>
    </div>
  );
}
