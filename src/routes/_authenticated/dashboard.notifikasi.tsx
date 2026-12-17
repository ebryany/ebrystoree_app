import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  MetaChecksIcon,
  MetaChevronRightIcon,
  MetaHeartIcon,
  MetaPackageIcon,
  MetaReceiptIcon,
  MetaVolumeOffIcon,
  MetaVolumeOnIcon,
} from "@/components/icons/meta-icons";

import { AdminError } from "@/components/admin/admin-ui";
import { WebPushQuickBanner } from "@/components/ebry/web-push-panel";
import { OrderReceiptNotificationCard } from "@/components/ebry/order-receipt-notification-card";
import { SocialActivityFeed } from "@/components/ebry/social-activity-feed";
import {
  dayGroupLabel,
  isPayoutStaff,
  notificationCategory,
  notificationDomain,
  notificationTone,
  type NotificationDomain,
  type OrderNotificationFilter,
} from "@/components/ebry/notification-meta";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useNotificationSound } from "@/hooks/use-notification-sound";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { useSession } from "@/hooks/use-session";
import { getMyRoles } from "@/lib/admin.functions";
import { formatRupiah } from "@/lib/format";
import {
  listMyEnrichedNotifications,
  markNotificationDomainRead,
  type EnrichedNotificationDTO,
} from "@/lib/notifications.functions";
import { markNotificationRead } from "@/lib/orders.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/dashboard/notifikasi")({
  validateSearch: (search: Record<string, unknown>): { tab?: NotificationDomain } => ({
    tab:
      search.tab === "sosial"
        ? "sosial"
        : search.tab === "pesanan"
          ? "pesanan"
          : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Notifikasi | Ebrystore" },
      {
        name: "description",
        content:
          "Pusat notifikasi terpisah antara struk pesanan marketplace dan aktivitas sosial media Teras Ebrystore.",
      },
      { property: "og:title", content: "Notifikasi | Ebrystore" },
      {
        property: "og:description",
        content: "Struk pesanan marketplace dan aktivitas sosial Teras akun Anda.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Notifikasi,
});

const ORDER_FILTERS: Array<{ key: OrderNotificationFilter; label: string }> = [
  { key: "all", label: "Semua" },
  { key: "pesanan", label: "Pesanan" },
  { key: "pembayaran", label: "Pembayaran" },
  { key: "saldo", label: "Saldo" },
  { key: "toko", label: "Toko" },
];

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

/** Cap waktu ringkas (Baru, 12m, 3j, 2h, atau tanggal). */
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

function orderFilterMatches(item: EnrichedNotificationDTO, filter: OrderNotificationFilter): boolean {
  if (filter === "all") return true;
  const cat = notificationCategory(item.type);
  if (filter === "toko") return cat === "toko" || cat === "chat";
  return cat === filter;
}

function orderStatusPill(status: string): { label: string; toneClass: string } {
  const s = status.toLowerCase();
  if (s === "completed") {
    return {
      label: "Selesai",
      toneClass: "border border-[#3B6300]/20 bg-[#EDF8C8] text-[#3B6300] dark:border-[#C6F432]/25 dark:bg-[#C6F432]/14 dark:text-[#C6F432]",
    };
  }
  if (s === "paid") {
    return {
      label: "Berhasil",
      toneClass: "border border-[#3B6300]/20 bg-[#EDF8C8] text-[#3B6300] dark:border-[#C6F432]/25 dark:bg-[#C6F432]/14 dark:text-[#C6F432]",
    };
  }
  if (s === "in_progress" || s === "academic_review" || s === "waiting_assignment") {
    return {
      label: "Diproses",
      toneClass: "border border-border bg-surface text-foreground",
    };
  }
  if (s === "pending_payment" || s === "awaiting_verification") {
    return {
      label: "Menunggu",
      toneClass: "border border-warning/30 bg-warning/15 text-warning-foreground dark:text-warning",
    };
  }
  if (s === "refund_requested" || s === "refund_processing" || s === "refunded") {
    return {
      label: s === "refunded" ? "Direfund" : "Refund",
      toneClass: "border border-destructive/20 bg-destructive/10 text-destructive",
    };
  }
  if (s === "cancelled" || s === "expired") {
    return {
      label: s === "expired" ? "Kedaluwarsa" : "Batal",
      toneClass: "border border-destructive/20 bg-destructive/10 text-destructive",
    };
  }
  return {
    label: "Aktif",
    toneClass: "border border-border bg-surface text-muted-foreground",
  };
}

function Notifikasi() {
  const { user } = useSession();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const activeDomain: NotificationDomain = search.tab === "sosial" ? "sosial" : "pesanan";

  const queryClient = useQueryClient();
  const fetchItems = useServerFn(listMyEnrichedNotifications);
  const markRead = useServerFn(markNotificationRead);
  const markDomainRead = useServerFn(markNotificationDomainRead);
  const fetchRoles = useServerFn(getMyRoles);
  const sound = useNotificationSound();

  const [orderFilter, setOrderFilter] = useState<OrderNotificationFilter>("all");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  const { data, isPending, error } = useQuery({
    queryKey: ["my-notifications-enriched"],
    queryFn: () => fetchItems({}),
    enabled: Boolean(user),
  });
  const { data: rolesData } = useQuery({
    queryKey: ["my-roles"],
    queryFn: () => fetchRoles({}),
    staleTime: 5 * 60_000,
    enabled: Boolean(user),
  });
  const staff = isPayoutStaff((rolesData as { roles?: string[] } | undefined)?.roles);

  useRealtimeRefresh({
    channel: "my-notifications-page",
    tables: ["notifications"],
    filter: user ? `recipient_id=eq.${user.id}` : undefined,
    keys: [["my-notifications-enriched"], ["my-notifications"], ["customer-summary"]],
    enabled: Boolean(user),
  });

  const allItems = useMemo(() => data?.items ?? [], [data]);

  const orderItems = useMemo(
    () => allItems.filter((item) => item.domain === "pesanan"),
    [allItems],
  );
  const socialItems = useMemo(
    () => allItems.filter((item) => item.domain === "sosial"),
    [allItems],
  );

  const unreadOrders = useMemo(
    () => orderItems.filter((item) => !item.read_at).length,
    [orderItems],
  );
  const unreadSocial = useMemo(
    () => socialItems.filter((item) => !item.read_at).length,
    [socialItems],
  );

  const visibleOrderItems = useMemo(
    () =>
      orderItems.filter(
        (item) => orderFilterMatches(item, orderFilter) && (!unreadOnly || !item.read_at),
      ),
    [orderItems, orderFilter, unreadOnly],
  );

  const orderGroups = useMemo(() => {
    const map = new Map<string, EnrichedNotificationDTO[]>();
    for (const item of visibleOrderItems) {
      const label = dayGroupLabel(item.created_at);
      map.set(label, [...(map.get(label) ?? []), item]);
    }
    return [...map.entries()];
  }, [visibleOrderItems]);

  const activeOrderItem = useMemo(() => {
    if (visibleOrderItems.length === 0) return null;
    if (selectedOrderId) {
      const found = visibleOrderItems.find((n) => n.id === selectedOrderId);
      if (found) return found;
    }
    return visibleOrderItems[0];
  }, [visibleOrderItems, selectedOrderId]);

  useEffect(() => {
    if (activeOrderItem && activeOrderItem.id !== selectedOrderId) {
      setSelectedOrderId(activeOrderItem.id);
    }
  }, [activeOrderItem, selectedOrderId]);

  function setActiveDomain(next: NotificationDomain) {
    if (next === activeDomain) return;
    setMobileSheetOpen(false);
    void navigate({
      to: "/dashboard/notifikasi",
      search: { tab: next },
      replace: true,
    });
  }

  async function refreshQueries() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["my-notifications-enriched"] }),
      queryClient.invalidateQueries({ queryKey: ["my-notifications"] }),
      queryClient.invalidateQueries({ queryKey: ["customer-summary"] }),
    ]);
  }

  async function handleRead(id: string) {
    const now = new Date().toISOString();
    queryClient.setQueryData(
      ["my-notifications-enriched"],
      (prev: { items: EnrichedNotificationDTO[]; error: string | null } | undefined) =>
        prev
          ? {
            ...prev,
            items: prev.items.map((n) => (n.id === id ? { ...n, read_at: n.read_at ?? now } : n)),
          }
          : prev,
    );
    queryClient.setQueryData(
      ["my-notifications"],
      (prev: { items?: Array<{ id: string; read_at: string | null }> } | undefined) =>
        prev?.items
          ? {
            ...prev,
            items: prev.items.map((n) => (n.id === id ? { ...n, read_at: n.read_at ?? now } : n)),
          }
          : prev,
    );
    await markRead({ data: { id } });
    await refreshQueries();
  }

  async function handleReadDomain(domain: NotificationDomain) {
    const now = new Date().toISOString();
    queryClient.setQueryData(
      ["my-notifications-enriched"],
      (prev: { items: EnrichedNotificationDTO[]; error: string | null } | undefined) =>
        prev
          ? {
            ...prev,
            items: prev.items.map((n) =>
              n.domain === domain ? { ...n, read_at: n.read_at ?? now } : n,
            ),
          }
          : prev,
    );
    queryClient.setQueryData(
      ["my-notifications"],
      (
        prev:
          | {
            items?: Array<{
              id: string;
              type?: string;
              related_type?: string | null;
              read_at: string | null;
            }>;
          }
          | undefined,
      ) =>
        prev?.items
          ? {
            ...prev,
            items: prev.items.map((n) =>
              notificationDomain(n.type, n.related_type) === domain
                ? { ...n, read_at: n.read_at ?? now }
                : n,
            ),
          }
          : prev,
    );
    await markDomainRead({ data: { domain } });
    await refreshQueries();
  }

  function handleDomainKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const order: NotificationDomain[] = ["pesanan", "sosial"];
    const cur = order.indexOf(activeDomain);
    if (cur < 0) return;
    let next = -1;
    if (e.key === "ArrowRight") next = (cur + 1) % order.length;
    else if (e.key === "ArrowLeft") next = (cur - 1 + order.length) % order.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = order.length - 1;
    if (next < 0) return;
    e.preventDefault();
    setActiveDomain(order[next]);
    const tabs = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    tabs[next]?.focus();
  }

  function handleOrderFilterKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const keys = ORDER_FILTERS.map((f) => f.key);
    const cur = keys.indexOf(orderFilter);
    if (cur < 0) return;
    let next = -1;
    if (e.key === "ArrowRight") next = (cur + 1) % keys.length;
    else if (e.key === "ArrowLeft") next = (cur - 1 + keys.length) % keys.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = keys.length - 1;
    if (next < 0) return;
    e.preventDefault();
    setOrderFilter(keys[next]);
    const tabs = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    const target = tabs[next];
    target?.focus();
    target?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
      container: "nearest",
    } as ScrollIntoViewOptions);
  }

  const activeUnread = activeDomain === "pesanan" ? unreadOrders : unreadSocial;

  return (
    <div className="min-w-0 space-y-4">
      {/* Header Domain Switcher: Memisahkan Pesanan Marketplace vs Sosial Media Teras */}
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-3 pt-4 sm:px-5">
          <div className="min-w-0">
            <h1 className="font-display text-[19px] font-bold tracking-[-0.025em] text-foreground sm:text-[21px]">
              Notifikasi
            </h1>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Pesanan dan transaksi marketplace terpisah dari aktivitas sosial media Teras.
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={sound.toggle}
              aria-label={sound.enabled ? "Matikan suara notifikasi" : "Nyalakan suara notifikasi"}
              title={sound.enabled ? "Suara aktif" : "Suara senyap"}
              className="ios-press inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {sound.enabled ? (
                <MetaVolumeOnIcon className="size-3.5 text-foreground" aria-hidden="true" />
              ) : (
                <MetaVolumeOffIcon className="size-3.5" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">{sound.enabled ? "Suara aktif" : "Senyap"}</span>
            </button>

            {activeUnread > 0 ? (
              <button
                type="button"
                onClick={() => void handleReadDomain(activeDomain)}
                className="ios-press inline-flex h-9 items-center gap-1.5 rounded-full bg-[#C6F432] px-3.5 text-xs font-semibold text-[#08090A] transition-colors hover:bg-[#B8E622] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <MetaChecksIcon className="size-3.5" weight="bold" aria-hidden="true" />
                <span>
                  {activeDomain === "pesanan" ? "Baca semua pesanan" : "Baca semua Teras"}
                </span>
              </button>
            ) : null}
          </div>
        </div>

        {/* Tab Utama 2 Domain (modern-web-guidance: tabs dengan ::after border-block-end) */}
        <div
          role="tablist"
          aria-label="Domain notifikasi"
          onKeyDown={handleDomainKeyDown}
          className="flex items-stretch border-t border-border px-3 sm:px-5"
        >
          <button
            type="button"
            role="tab"
            id="notif-domain-tab-pesanan"
            aria-controls="notif-domain-panel-pesanan"
            aria-selected={activeDomain === "pesanan"}
            tabIndex={activeDomain === "pesanan" ? 0 : -1}
            onClick={() => setActiveDomain("pesanan")}
            className={cn(
              "ebry-saas-tab inline-flex min-h-12 flex-1 items-center justify-center gap-2 whitespace-nowrap px-3 text-[13.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:flex-none sm:justify-start sm:px-4",
              activeDomain === "pesanan"
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <MetaPackageIcon active={activeDomain === "pesanan"} className="size-4 shrink-0" aria-hidden="true" />
            <span>Pesanan &amp; Transaksi</span>
            {unreadOrders > 0 ? (
              <span className="rounded-full bg-[#0A0A0B] px-1.5 py-0.5 text-[10.5px] font-bold leading-none tabular-nums text-[#FBFBFA] dark:bg-[#C6F432] dark:text-[#08090A]">
                {unreadOrders > 99 ? "99+" : unreadOrders}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            role="tab"
            id="notif-domain-tab-sosial"
            aria-controls="notif-domain-panel-sosial"
            aria-selected={activeDomain === "sosial"}
            tabIndex={activeDomain === "sosial" ? 0 : -1}
            onClick={() => setActiveDomain("sosial")}
            className={cn(
              "ebry-saas-tab inline-flex min-h-12 flex-1 items-center justify-center gap-2 whitespace-nowrap px-3 text-[13.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:flex-none sm:justify-start sm:px-4",
              activeDomain === "sosial"
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <MetaHeartIcon active={activeDomain === "sosial"} className="size-4 shrink-0" aria-hidden="true" />
            <span>Aktivitas Teras</span>
            {unreadSocial > 0 ? (
              <span className="rounded-full bg-[#EDF8C8] px-1.5 py-0.5 text-[10.5px] font-bold leading-none tabular-nums text-[#3B6300] dark:bg-[#C6F432]/15 dark:text-[#C6F432]">
                {unreadSocial > 99 ? "99+" : unreadSocial}
              </span>
            ) : null}
          </button>
        </div>
      </div>

      <WebPushQuickBanner />

      {error || data?.error ? (
        <AdminError message={data?.error ?? undefined} />
      ) : activeDomain === "sosial" ? (
        <div
          id="notif-domain-panel-sosial"
          role="tabpanel"
          aria-labelledby="notif-domain-tab-sosial"
        >
          <SocialActivityFeed
            items={socialItems}
            isPending={isPending}
            onMarkRead={(id) => void handleRead(id)}
            onMarkAllSocialRead={() => void handleReadDomain("sosial")}
          />
        </div>
      ) : (
        <div
          id="notif-domain-panel-pesanan"
          role="tabpanel"
          aria-labelledby="notif-domain-tab-pesanan"
        >
          {/* Desktop (lg+): Inbox Marketplace kiri + Struk Tiket Marketplace kanan */}
          <div className="hidden overflow-hidden rounded-xl border border-border bg-card lg:grid lg:min-h-[calc(100dvh-13.5rem)] lg:grid-cols-[minmax(350px,0.96fr)_minmax(390px,1.04fr)]">
            <section aria-label="Daftar notifikasi pesanan dan transaksi" className="flex min-w-0 flex-col">
              {/* Sub-filter transaksi */}
              <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
                <div
                  role="tablist"
                  aria-label="Filter transaksi"
                  onKeyDown={handleOrderFilterKeyDown}
                  className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                >
                  {ORDER_FILTERS.map((f) => {
                    const active = orderFilter === f.key;
                    return (
                      <button
                        key={f.key}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        tabIndex={active ? 0 : -1}
                        onClick={() => setOrderFilter(f.key)}
                        className={cn(
                          "ebry-saas-tab inline-flex h-9 shrink-0 items-center whitespace-nowrap px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                          active
                            ? "text-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  aria-pressed={unreadOnly}
                  onClick={() => setUnreadOnly((v) => !v)}
                  className={cn(
                    "ios-press inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    unreadOnly
                      ? "border-transparent bg-primary text-primary-foreground"
                      : "border-border/80 bg-surface/65 text-muted-foreground hover:bg-surface hover:text-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "size-1.5 rounded-full",
                      unreadOnly
                        ? "bg-current"
                        : unreadOrders > 0
                          ? "bg-primary"
                          : "bg-muted-foreground/40",
                    )}
                    aria-hidden="true"
                  />
                  <span>Baru</span>
                </button>
              </div>

              <div className="flex-1 overflow-y-auto py-2">
                {isPending ? (
                  <div aria-busy="true" className="space-y-2 px-3 py-1">
                    {[0, 1, 2, 3, 4].map((i) => (
                      <div key={i} className="space-y-2 rounded-xl border border-border/50 p-3">
                        <div className="flex justify-between gap-4">
                          <span className="h-3.5 w-2/5 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                          <span className="h-3 w-10 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                        </div>
                        <span className="block h-3 w-4/5 animate-pulse rounded bg-muted motion-reduce:animate-none" />
                      </div>
                    ))}
                  </div>
                ) : orderGroups.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center px-6 py-16 text-center">
                    <MetaReceiptIcon
                      className="size-7 text-muted-foreground/50"
                      aria-hidden="true"
                    />
                    <p className="mt-3 text-sm font-semibold text-foreground">
                      {unreadOnly ? "Semua notifikasi transaksi terbaca" : "Belum ada notifikasi pesanan"}
                    </p>
                    <p className="mt-1 max-w-[260px] text-xs leading-relaxed text-muted-foreground">
                      {unreadOnly
                        ? "Tidak ada pembaruan pesanan atau pembayaran yang belum dibaca."
                        : "Konfirmasi pembayaran, struk transaksi, dan status pengiriman produk digital akan tampil di sini."}
                    </p>
                    {unreadOnly ? (
                      <button
                        type="button"
                        onClick={() => setUnreadOnly(false)}
                        className="mt-3 text-xs font-semibold text-[#3B6300] hover:underline dark:text-[#C6F432]"
                      >
                        Tampilkan semua transaksi
                      </button>
                    ) : (
                      <Link
                        to="/dashboard/pesanan"
                        search={{ filter: "all" }}
                        className="ios-press mt-4 inline-flex min-h-9 items-center rounded-full bg-[#C6F432] px-4 text-xs font-semibold text-[#08090A] hover:bg-[#B8E622]"
                      >
                        Buka Pesanan Saya
                      </Link>
                    )}
                  </div>
                ) : (
                  orderGroups.map(([label, list]) => (
                    <div key={label} className="mb-3 last:mb-0">
                      <h2 className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                        {label}
                      </h2>
                      <ul className="space-y-1 px-2">
                        {list.map((item, idx) => {
                          const isUnread = !item.read_at;
                          const isSelected = activeOrderItem?.id === item.id;
                          const tone = notificationTone(item.type);
                          const ToneIcon = tone.icon;
                          const statusBadge = item.orderReceipt
                            ? orderStatusPill(item.orderReceipt.status)
                            : null;

                          return (
                            <li key={item.id} className={cn(idx >= 8 && "cv-row")}>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedOrderId(item.id);
                                  if (isUnread) void handleRead(item.id);
                                }}
                                className={cn(
                                  "group flex w-full items-start gap-3 rounded-xl border px-3 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                  isSelected
                                    ? "border-foreground/20 bg-surface"
                                    : "border-transparent hover:bg-surface/75",
                                )}
                              >
                                <span
                                  className={cn(
                                    "mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl",
                                    tone.wrap,
                                  )}
                                  aria-hidden="true"
                                >
                                  <ToneIcon className="size-4" aria-hidden="true" />
                                </span>

                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex min-w-0 items-center gap-1.5">
                                      {isUnread ? (
                                        <span
                                          className="size-1.5 shrink-0 rounded-full bg-[#3B6300] dark:bg-[#C6F432]"
                                          aria-label="Belum dibaca"
                                        />
                                      ) : null}
                                      <span className="truncate text-[11px] font-semibold text-muted-foreground">
                                        {item.orderReceipt?.orderNumber ?? tone.label}
                                      </span>
                                    </div>
                                    <time
                                      dateTime={item.created_at}
                                      className="shrink-0 text-[11px] tabular-nums text-muted-foreground"
                                    >
                                      {compactTime(item.created_at)}
                                    </time>
                                  </div>

                                  <p
                                    className={cn(
                                      "mt-0.5 line-clamp-1 text-[13.5px] leading-snug tracking-[-0.01em]",
                                      isUnread
                                        ? "font-semibold text-foreground"
                                        : "font-medium text-foreground/85",
                                    )}
                                  >
                                    {item.title}
                                  </p>

                                  <p className="mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-muted-foreground">
                                    {renderHighlightMessage(item.message)}
                                  </p>

                                  {item.orderReceipt ? (
                                    <div className="mt-2 flex items-center justify-between gap-2">
                                      <span className="text-xs font-bold tabular-nums text-foreground">
                                        {formatRupiah(item.orderReceipt.total)}
                                      </span>
                                      {statusBadge ? (
                                        <span
                                          className={cn(
                                            "rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold",
                                            statusBadge.toneClass,
                                          )}
                                        >
                                          {statusBadge.label}
                                        </span>
                                      ) : null}
                                    </div>
                                  ) : item.creditReceipt ? (
                                    <div className="mt-2 flex items-center justify-between gap-2">
                                      <span
                                        className={cn(
                                          "text-xs font-bold tabular-nums",
                                          item.creditReceipt.amount >= 0
                                            ? "text-[#3B6300] dark:text-[#C6F432]"
                                            : "text-foreground",
                                        )}
                                      >
                                        {item.creditReceipt.amount >= 0 ? "+" : "-"}
                                        {formatRupiah(Math.abs(item.creditReceipt.amount))}
                                      </span>
                                      <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground">
                                        Saldo Ebrystore
                                      </span>
                                    </div>
                                  ) : null}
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

            {/* Panel Kanan: Kanvas Struk Tiket Marketplace */}
            <aside
              aria-label="Detail struk pesanan terpilih"
              className="flex min-w-0 items-start justify-center overflow-y-auto border-l border-border/75 bg-surface/45 p-6"
            >
              {activeOrderItem ? (
                <OrderReceiptNotificationCard
                  item={activeOrderItem}
                  staff={staff}
                  onMarkRead={(id) => void handleRead(id)}
                />
              ) : (
                <div className="my-auto flex flex-col items-center px-6 py-16 text-center">
                  <MetaReceiptIcon
                    className="size-8 text-muted-foreground/45"
                    aria-hidden="true"
                  />
                  <p className="mt-3 text-sm font-semibold text-foreground">
                    Struk transaksi siap ditampilkan
                  </p>
                  <p className="mt-1 max-w-[260px] text-xs leading-relaxed text-muted-foreground">
                    Pilih salah satu notifikasi transaksi di sebelah kiri untuk melihat nomor
                    pesanan, status pembayaran, dan unduh struk PDF.
                  </p>
                </div>
              )}
            </aside>
          </div>

          {/* Mobile & Tablet (< lg): Daftar Kartu Pesanan + Bottom Sheet Struk Tiket */}
          <div className="space-y-3 lg:hidden">
            <div className="flex items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="Filter transaksi mobile"
                onKeyDown={handleOrderFilterKeyDown}
                className="flex min-w-0 items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {ORDER_FILTERS.map((f) => {
                  const active = orderFilter === f.key;
                  return (
                    <button
                      key={f.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      tabIndex={active ? 0 : -1}
                      onClick={() => setOrderFilter(f.key)}
                      className={cn(
                        "ios-press inline-flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        active
                          ? "border-transparent bg-primary text-primary-foreground"
                          : "border-border/80 bg-card text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                aria-pressed={unreadOnly}
                onClick={() => setUnreadOnly((v) => !v)}
                className={cn(
                  "ios-press inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  unreadOnly
                    ? "border-transparent bg-primary text-primary-foreground"
                    : "border-border/80 bg-card text-muted-foreground",
                )}
              >
                <span>Baru</span>
              </button>
            </div>

            {isPending ? (
              <div aria-busy="true" className="space-y-2.5">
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
            ) : orderGroups.length === 0 ? (
              <div className="rounded-xl border border-border bg-card px-5 py-12 text-center">
                <MetaReceiptIcon
                  className="mx-auto size-7 text-muted-foreground/50"
                  aria-hidden="true"
                />
                <p className="mt-3 text-sm font-semibold text-foreground">
                  {unreadOnly ? "Semua sudah terbaca" : "Belum ada notifikasi pesanan"}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {unreadOnly
                    ? "Tidak ada transaksi yang belum dibaca pada filter ini."
                    : "Struk pembayaran, progres pesanan, dan saldo akun akan muncul di sini."}
                </p>
                {unreadOnly ? (
                  <button
                    type="button"
                    onClick={() => setUnreadOnly(false)}
                    className="mt-3 min-h-10 text-xs font-semibold text-[#3B6300] dark:text-[#C6F432]"
                  >
                    Lihat semua transaksi
                  </button>
                ) : (
                  <Link
                    to="/dashboard/pesanan"
                    search={{ filter: "all" }}
                    className="ios-press mt-4 inline-flex min-h-10 items-center rounded-full bg-[#C6F432] px-4 text-xs font-semibold text-[#08090A] hover:bg-[#B8E622]"
                  >
                    Buka Pesanan Saya
                  </Link>
                )}
              </div>
            ) : (
              orderGroups.map(([label, list]) => (
                <section key={label} aria-label={label} className="space-y-2">
                  <h2 className="px-1 text-xs font-semibold text-muted-foreground">{label}</h2>
                  <ul className="space-y-2">
                    {list.map((item, idx) => {
                      const isUnread = !item.read_at;
                      const tone = notificationTone(item.type);
                      const ToneIcon = tone.icon;
                      const statusBadge = item.orderReceipt
                        ? orderStatusPill(item.orderReceipt.status)
                        : null;

                      return (
                        <li key={item.id} className={cn(idx >= 6 && "cv-row")}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedOrderId(item.id);
                              setMobileSheetOpen(true);
                              if (isUnread) void handleRead(item.id);
                            }}
                            className={cn(
                              "ios-press flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              isUnread
                                ? "border-border bg-card"
                                : "border-border/65 bg-card/85",
                            )}
                          >
                            <span
                              className={cn(
                                "mt-0.5 grid size-10 shrink-0 place-items-center rounded-xl",
                                tone.wrap,
                              )}
                              aria-hidden="true"
                            >
                              <ToneIcon className="size-[18px]" aria-hidden="true" />
                            </span>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                                  {isUnread ? (
                                    <span
                                      className="size-1.5 shrink-0 rounded-full bg-[#3B6300] dark:bg-[#C6F432]"
                                      aria-hidden="true"
                                    />
                                  ) : null}
                                  <span className="truncate">
                                    {item.orderReceipt?.orderNumber ?? tone.label}
                                  </span>
                                </span>
                                <time
                                  dateTime={item.created_at}
                                  className="shrink-0 text-[11px] tabular-nums text-muted-foreground"
                                >
                                  {compactTime(item.created_at)}
                                </time>
                              </div>

                              <p
                                className={cn(
                                  "mt-0.5 text-[14px] leading-snug tracking-[-0.01em] text-foreground",
                                  isUnread ? "font-semibold" : "font-medium text-foreground/85",
                                )}
                              >
                                {isUnread ? <span className="sr-only">Belum dibaca: </span> : null}
                                {item.title}
                              </p>

                              <p className="mt-0.5 line-clamp-2 text-[12.5px] leading-relaxed text-muted-foreground">
                                {renderHighlightMessage(item.message)}
                              </p>

                              {item.orderReceipt ? (
                                <div className="mt-2 flex items-center gap-2">
                                  <span className="text-xs font-bold tabular-nums text-foreground">
                                    {formatRupiah(item.orderReceipt.total)}
                                  </span>
                                  {statusBadge ? (
                                    <span
                                      className={cn(
                                        "rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold",
                                        statusBadge.toneClass,
                                      )}
                                    >
                                      {statusBadge.label}
                                    </span>
                                  ) : null}
                                </div>
                              ) : null}
                            </div>

                            <MetaChevronRightIcon
                              className="mt-3 size-4 shrink-0 text-muted-foreground/50"
                              aria-hidden="true"
                            />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))
            )}

            {/* Mobile Bottom Sheet Struk Tiket Marketplace */}
            <Sheet open={mobileSheetOpen && Boolean(activeOrderItem)} onOpenChange={setMobileSheetOpen}>
              <SheetContent
                side="bottom"
                className="max-h-[92dvh] overflow-y-auto rounded-t-[24px] border-t border-border/80 bg-background px-4 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] pt-10"
              >
                <SheetHeader className="sr-only">
                  <SheetTitle>Detail Struk Transaksi</SheetTitle>
                  <SheetDescription>
                    Rincian pembayaran, nomor pesanan, dan tautan unduh struk PDF.
                  </SheetDescription>
                </SheetHeader>
                {activeOrderItem ? (
                  <OrderReceiptNotificationCard
                    item={activeOrderItem}
                    staff={staff}
                    onMarkRead={(id) => void handleRead(id)}
                  />
                ) : null}
              </SheetContent>
            </Sheet>
          </div>
        </div>
      )}
    </div>
  );
}
