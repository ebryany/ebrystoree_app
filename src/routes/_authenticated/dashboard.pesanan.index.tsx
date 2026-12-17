import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { z } from "zod";
import {
  MetaArrowRightIcon as ArrowRight,
  MetaChevronRightIcon as ChevronRight,
  MetaCloseIcon as X,
  MetaGraduationCapIcon as GraduationCap,
  MetaPackageIcon as Package,
  MetaReceiptIcon as Receipt,
  MetaRefreshIcon as RefreshCw,
  MetaSearchIcon as Search,
  MetaStoreIcon as Store,
  MetaTimeIcon as Clock,
  MetaWarningTriangleIcon as AlertTriangle,
} from "@/components/icons/meta-icons";

import { Pager } from "@/components/admin/admin-ui";
import { StatusPill } from "@/components/ebry/status";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { useSession } from "@/hooks/use-session";
import { formatRupiah } from "@/lib/format";
import {
  listMyOrders,
  type BuyerOrderCounts,
  type BuyerOrderListItem,
} from "@/lib/orders.functions";
import {
  customerAction,
  isBuyerActionRequired,
  ORDER_TYPE_LABEL,
  PAYMENT_METHOD_LABEL,
  type BuyerOrderFilterKey,
} from "@/lib/transaction-labels";
import { cn, optimizedMediaUrl } from "@/lib/utils";

const searchSchema = z.object({
  filter: z.string().catch("all"),
  q: z.string().optional().catch(undefined),
});

export const Route = createFileRoute("/_authenticated/dashboard/pesanan/")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Pesanan Saya | Ebrystore" },
      {
        name: "description",
        content:
          "Pantau status pembayaran, pengerjaan, dan akses produk pesanan Anda di Ebrystore.",
      },
      { property: "og:title", content: "Pesanan Saya | Ebrystore" },
      {
        property: "og:description",
        content: "Pantau status pembayaran, pengerjaan, dan akses pesanan Anda.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PesananSaya,
});

const FILTER_TABS: readonly { key: BuyerOrderFilterKey; label: string }[] = [
  { key: "all", label: "Semua" },
  { key: "unpaid", label: "Belum dibayar" },
  { key: "active", label: "Diproses" },
  { key: "completed", label: "Selesai" },
  { key: "cancelled", label: "Batal & refund" },
] as const;

const LEGACY_TYPE_FILTER_LABEL: Record<string, string> = {
  digital: "Produk digital",
  service: "Layanan & jasa",
};

const EMPTY_COPY: Record<string, { title: string; description: string }> = {
  all: {
    title: "Belum ada pesanan",
    description:
      "Pesanan produk digital, jasa seller, dan layanan Anda akan tercatat rapi di sini.",
  },
  unpaid: {
    title: "Tidak ada tagihan aktif",
    description: "Semua pesanan Anda saat ini sudah dibayar atau selesai.",
  },
  active: {
    title: "Tidak ada pesanan yang diproses",
    description:
      "Pesanan yang sedang dikerjakan atau menunggu konfirmasi Anda akan tampil di sini.",
  },
  completed: {
    title: "Belum ada pesanan selesai",
    description: "Riwayat pesanan yang tuntas beserta akses produk dan invoice tersimpan di sini.",
  },
  cancelled: {
    title: "Tidak ada pesanan batal atau refund",
    description: "Pesanan yang dibatalkan atau diajukan refund akan tercatat di sini.",
  },
};

const DATE_FMT = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Jakarta",
});

const DEADLINE_FMT = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Asia/Jakarta",
});

function formatOrderDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return DATE_FMT.format(d);
}

function formatPaymentDeadline(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${DEADLINE_FMT.format(d)} WIB`;
}

function summarizeHeader(counts: BuyerOrderCounts | undefined): string {
  if (!counts) {
    return "Pantau status pembayaran, pengerjaan, dan akses produk pesanan Anda.";
  }
  if (counts.unpaid > 0) {
    return counts.active > 0
      ? `${counts.unpaid} menunggu pembayaran · ${counts.active} sedang diproses`
      : `${counts.unpaid} pesanan menunggu pembayaran`;
  }
  if (counts.active > 0) {
    return `${counts.active} pesanan sedang diproses dari ${counts.all} total pesanan`;
  }
  if (counts.all > 0) {
    return `${counts.all} pesanan tercatat di akun Anda`;
  }
  return "Pantau status pembayaran, pengerjaan, dan akses produk pesanan Anda.";
}

function OrderSkeleton() {
  return (
    <div
      className="divide-y divide-border/65 overflow-hidden rounded-2xl border border-border/65 bg-card"
      aria-busy="true"
      aria-label="Memuat daftar pesanan"
    >
      {[0, 1, 2, 3].map((i) => (
        <div
          key={i}
          className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
        >
          <div className="flex min-w-0 flex-1 items-start gap-3.5">
            <Skeleton className="size-12 shrink-0 rounded-xl motion-reduce:animate-none sm:size-14" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-3/4 max-w-xs motion-reduce:animate-none" />
              <Skeleton className="h-3 w-52 max-w-full motion-reduce:animate-none" />
              <Skeleton className="h-6 w-32 rounded-full motion-reduce:animate-none" />
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-2.5 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0">
            <Skeleton className="h-4 w-24 motion-reduce:animate-none" />
            <Skeleton className="h-8 w-28 rounded-control motion-reduce:animate-none" />
          </div>
        </div>
      ))}
    </div>
  );
}

function OrderErrorState({
  message,
  onRetry,
  retrying,
}: {
  message: string;
  onRetry: () => void;
  retrying: boolean;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-destructive/35 bg-destructive/5 p-5 sm:flex-row sm:items-center"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden="true" />
        <div className="space-y-1">
          <p className="text-sm font-semibold text-foreground">Daftar pesanan belum dapat dimuat</p>
          <p className="text-sm text-muted-foreground">{message}</p>
        </div>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="min-h-11 shrink-0 rounded-xl"
        disabled={retrying}
        onClick={onRetry}
      >
        <RefreshCw
          className={cn("size-4", retrying && "animate-spin motion-reduce:animate-none")}
          aria-hidden="true"
        />
        Coba lagi
      </Button>
    </div>
  );
}

function EmptyState({
  filter,
  query,
  onResetSearch,
  onShowAll,
}: {
  filter: string;
  query: string;
  onResetSearch: () => void;
  onShowAll: () => void;
}) {
  if (query) {
    return (
      <div className="rounded-xl border border-border bg-card px-6 py-12 text-center">
        <Search className="mx-auto size-6 text-muted-foreground/60" aria-hidden="true" />
        <h2 className="mt-4 text-base font-semibold text-foreground [text-wrap:balance]">
          Tidak ada pesanan yang cocok
        </h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground [text-wrap:pretty]">
          Tidak ditemukan pesanan untuk{" "}
          <span className="font-medium text-foreground">"{query}"</span> pada filter ini.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Button
            type="button"
            size="sm"
            className="min-h-11 rounded-full bg-[#C6F432] px-5 font-semibold text-[#08090A] hover:bg-[#B8E622]"
            onClick={onResetSearch}
          >
            Hapus pencarian
          </Button>
          {filter !== "all" ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11 rounded-full px-5"
              onClick={onShowAll}
            >
              Lihat semua pesanan
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  const copy = EMPTY_COPY[filter] ?? EMPTY_COPY.all;
  const isFiltered = filter !== "all";

  return (
    <div className="rounded-xl border border-border bg-card px-6 py-12 text-center">
      <Receipt className="mx-auto size-6 text-muted-foreground/60" aria-hidden="true" />
      <h2 className="mt-4 text-base font-semibold text-foreground [text-wrap:balance]">
        {copy.title}
      </h2>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground [text-wrap:pretty]">
        {copy.description}
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {isFiltered ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-11 rounded-full px-5"
            onClick={onShowAll}
          >
            Lihat semua pesanan
          </Button>
        ) : (
          <>
            <Button asChild size="sm" className="min-h-11 rounded-full bg-[#C6F432] px-5 font-semibold text-[#08090A] hover:bg-[#B8E622]">
              <Link to="/produk">Jelajahi produk digital</Link>
            </Button>
            <Button asChild size="sm" variant="outline" className="min-h-11 rounded-full px-5">
              <Link to="/layanan">Lihat layanan &amp; jasa</Link>
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

function OrderRow({ order, index }: { order: BuyerOrderListItem; index: number }) {
  const latestPayment = order.payments[0] ?? null;
  const action = customerAction(order.status, latestPayment?.status ?? null, order.order_type);
  const actionRequired = isBuyerActionRequired(order.status);
  const needsPayment = order.status === "awaiting_payment";
  const hasPartialCredit =
    needsPayment && order.credit_used > 0 && order.amount_due > 0 && order.amount_due < order.total;

  const primaryItem = order.order_items[0] ?? null;
  const extraCount = Math.max(0, order.order_items.length - 1);
  const title = primaryItem?.name_snapshot || ORDER_TYPE_LABEL[order.order_type] || "Pesanan";
  const storeName = primaryItem?.store_name_snapshot || null;

  const deadlineLabel = needsPayment
    ? formatPaymentDeadline(latestPayment?.expired_at ?? order.expired_at)
    : null;
  const methodLabel =
    latestPayment?.method && (needsPayment || order.status === "payment_under_review")
      ? (PAYMENT_METHOD_LABEL[latestPayment.method] ?? null)
      : null;

  const TypeIcon =
    order.order_type === "service"
      ? GraduationCap
      : order.order_type === "marketplace_service"
        ? Store
        : Package;

  return (
    <li className={cn("@container/order", index >= 6 && "cv-row")}>
      <Link
        to="/dashboard/pesanan/$id"
        params={{ id: order.id }}
        className="group block px-4 py-4 transition-colors hover:bg-surface/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-5"
      >
        <article className="flex flex-col gap-3 @[48rem]/order:grid @[48rem]/order:grid-cols-[minmax(0,1.55fr)_minmax(190px,0.85fr)_minmax(190px,auto)] @[48rem]/order:items-center @[48rem]/order:gap-5">
          {/* Kolom 1: Thumbnail + Judul + Metadata pesanan */}
          <div className="flex min-w-0 items-start gap-3.5">
            {order.preview_image ? (
              <img
                src={optimizedMediaUrl(order.preview_image, 128)}
                alt=""
                width={56}
                height={56}
                loading={index < 4 ? "eager" : "lazy"}
                decoding="async"
                className="size-12 shrink-0 rounded-xl border border-border/70 bg-surface object-cover sm:size-13"
              />
            ) : (
              <span
                className="grid size-12 shrink-0 place-items-center rounded-xl border border-border/70 bg-surface text-muted-foreground sm:size-13"
                aria-hidden="true"
              >
                <TypeIcon className="size-5" />
              </span>
            )}

            <div className="min-w-0 flex-1">
              <h2 className="line-clamp-2 text-sm font-semibold leading-snug text-foreground transition-colors group-hover:text-primary sm:text-[15px] [overflow-wrap:break-word]">
                {title}
                {primaryItem && primaryItem.quantity > 1 ? (
                  <span className="ml-1 font-normal text-muted-foreground tabular-nums">
                    ×{primaryItem.quantity}
                  </span>
                ) : null}
                {extraCount > 0 ? (
                  <span className="ml-1.5 inline-block rounded-md bg-muted px-1.5 py-0.5 align-middle text-[11px] font-medium text-muted-foreground">
                    +{extraCount} item
                  </span>
                ) : null}
              </h2>

              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                {storeName ? (
                  <>
                    <span className="font-medium text-foreground/85">{storeName}</span>
                    <span aria-hidden="true">·</span>
                  </>
                ) : null}
                <span>{ORDER_TYPE_LABEL[order.order_type] ?? order.order_type}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[11px] tabular-nums">{order.order_number}</span>
                <span aria-hidden="true">·</span>
                <time dateTime={order.created_at}>{formatOrderDate(order.created_at)}</time>
              </p>
            </div>
          </div>

          {/* Kolom 2: Status + Tenggat / Metode */}
          <div className="flex flex-wrap items-center gap-2 pl-[62px] sm:pl-[66px] @[48rem]/order:flex-col @[48rem]/order:items-start @[48rem]/order:gap-1.5 @[48rem]/order:pl-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusPill value={order.status} />
              {needsPayment && latestPayment?.status === "rejected" ? (
                <span className="inline-flex items-center rounded-md border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive">
                  Bukti ditolak
                </span>
              ) : null}
            </div>
            {deadlineLabel ? (
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
                <Clock className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Batas bayar {deadlineLabel}</span>
              </span>
            ) : methodLabel ? (
              <span className="text-xs text-muted-foreground">{methodLabel}</span>
            ) : null}
            {hasPartialCredit ? (
              <span className="text-xs text-muted-foreground tabular-nums">
                Saldo terpakai {formatRupiah(order.credit_used)}
              </span>
            ) : null}
          </div>

          {/* Kolom 3: Nominal & Tindakan */}
          <div className="flex items-center justify-between gap-3 border-t border-border/55 pt-3 @[48rem]/order:flex-col @[48rem]/order:items-end @[48rem]/order:justify-center @[48rem]/order:gap-1.5 @[48rem]/order:border-t-0 @[48rem]/order:pt-0 @[48rem]/order:text-right">
            <div>
              <p
                className={cn(
                  "font-display text-[15px] font-bold tabular-nums",
                  needsPayment ? "text-price" : "text-foreground",
                )}
              >
                {formatRupiah(hasPartialCredit ? order.amount_due : order.total)}
              </p>
              {hasPartialCredit ? (
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  Sisa dari {formatRupiah(order.total)}
                </p>
              ) : null}
            </div>

            {actionRequired && action ? (
              <span className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition-opacity group-hover:opacity-92">
                {action}
                <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
              </span>
            ) : order.status === "completed" ? (
              <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-primary">
                {action ?? "Lihat detail"}
                <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />
              </span>
            ) : (
              <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground transition-colors group-hover:text-foreground">
                {action ?? "Lihat detail"}
                <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />
              </span>
            )}
          </div>
        </article>
      </Link>
    </li>
  );
}

function PesananSaya() {
  const { filter, q } = Route.useSearch();
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState(q ?? "");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const { user } = useSession();
  const fetchOrders = useServerFn(listMyOrders);

  const activeQuery = (q ?? "").trim();

  useEffect(() => {
    setSearchInput(q ?? "");
  }, [q]);

  useEffect(() => {
    setPage(1);
  }, [filter, activeQuery]);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === activeQuery) return;
    const handle = window.setTimeout(() => {
      setPage(1);
      void navigate({
        to: "/dashboard/pesanan",
        search: { filter, q: trimmed || undefined },
        replace: true,
      });
    }, 250);
    return () => window.clearTimeout(handle);
  }, [searchInput, activeQuery, filter, navigate]);

  const { data, isPending, isFetching, isPlaceholderData, error, refetch } = useQuery({
    queryKey: ["my-orders", filter, page, activeQuery],
    queryFn: () => fetchOrders({ data: { filter, page, q: activeQuery || undefined } }),
    placeholderData: keepPreviousData,
  });

  useRealtimeRefresh({
    channel: "my-orders",
    tables: ["orders"],
    filter: user ? `user_id=eq.${user.id}` : undefined,
    keys: [["my-orders"]],
    enabled: Boolean(user),
  });

  const activeTabIndex = FILTER_TABS.findIndex((t) => t.key === filter);
  const activeTabId =
    activeTabIndex >= 0 ? `orders-tab-${FILTER_TABS[activeTabIndex].key}` : "orders-tab-all";
  const legacyTypeLabel = LEGACY_TYPE_FILTER_LABEL[filter] ?? null;

  function selectFilter(nextFilter: string) {
    setPage(1);
    void navigate({
      to: "/dashboard/pesanan",
      search: { filter: nextFilter, q: activeQuery || undefined },
    });
    const idx = FILTER_TABS.findIndex((t) => t.key === nextFilter);
    if (idx >= 0) {
      tabRefs.current[idx]?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  function clearSearch() {
    setSearchInput("");
    setPage(1);
    void navigate({
      to: "/dashboard/pesanan",
      search: { filter, q: undefined },
      replace: true,
    });
  }

  function handleSearchSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = searchInput.trim();
    setPage(1);
    void navigate({
      to: "/dashboard/pesanan",
      search: { filter, q: trimmed || undefined },
      replace: true,
    });
  }

  function handleTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, idx: number) {
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % FILTER_TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + FILTER_TABS.length) % FILTER_TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = FILTER_TABS.length - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    const nextBtn = tabRefs.current[nextIdx];
    nextBtn?.focus();
    nextBtn?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  const pageSize = 10;
  const total = data?.total ?? 0;
  const items = data?.items ?? [];
  const counts = data?.counts;
  const startRow = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRow = Math.min(total, (page - 1) * pageSize + items.length);

  return (
    <section className="space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-xl font-bold tracking-[-0.025em] text-foreground sm:text-2xl [text-wrap:balance]">
            Pesanan saya
          </h1>
          <p className="mt-1 text-sm text-muted-foreground tabular-nums [text-wrap:pretty]">
            {summarizeHeader(counts)}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button asChild variant="outline" size="sm" className="min-h-11 rounded-xl sm:min-h-10">
            <Link to="/dashboard/produk-saya">
              <Package className="size-4" aria-hidden="true" />
              Produk saya
            </Link>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="min-h-11 min-w-11 rounded-xl sm:min-h-10 sm:min-w-10"
            aria-label="Muat ulang daftar pesanan"
            disabled={isFetching}
            onClick={() => void refetch()}
          >
            <RefreshCw
              className={cn(
                "size-4",
                isFetching && !isPending && "animate-spin motion-reduce:animate-none",
              )}
              aria-hidden="true"
            />
          </Button>
        </div>
      </header>

      {/* Ringkasan Operasional Desktop 4-segmen klik-langsung (md+) */}
      {counts && counts.all > 0 ? (
        <div className="hidden overflow-hidden rounded-2xl border border-border/65 bg-card md:grid md:grid-cols-4 md:divide-x md:divide-border/60">
          {(
            [
              {
                key: "unpaid",
                label: "Menunggu bayar",
                value: counts.unpaid,
                accent: counts.unpaid > 0,
              },
              { key: "active", label: "Sedang diproses", value: counts.active, accent: false },
              { key: "completed", label: "Selesai", value: counts.completed, accent: false },
              { key: "all", label: "Total pesanan", value: counts.all, accent: false },
            ] as const
          ).map((stat) => {
            const isActiveStat = filter === stat.key;
            return (
              <button
                key={stat.key}
                type="button"
                onClick={() => selectFilter(stat.key)}
                className={cn(
                  "flex flex-col items-start px-5 py-3.5 text-left transition-colors hover:bg-surface/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  isActiveStat && "bg-surface/65",
                )}
              >
                <span className="text-xs font-medium text-muted-foreground">{stat.label}</span>
                <span
                  className={cn(
                    "mt-1 font-display text-xl font-bold tabular-nums",
                    stat.accent
                      ? "text-warning-foreground dark:text-warning"
                      : "text-foreground",
                  )}
                >
                  {stat.value}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Unified Desktop Control Bar: tab status sejajar input search di lg+ */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between lg:border-b lg:border-border/75">
          <div
            role="tablist"
            aria-label="Filter status pesanan"
            className="flex min-w-0 flex-nowrap items-stretch gap-1 overflow-x-auto border-b border-border/75 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:border-b-0"
          >
            {FILTER_TABS.map((tab, idx) => {
              const selected = tab.key === filter;
              const tabCount = counts?.[tab.key];
              const isRovingStop = activeTabIndex >= 0 ? selected : idx === 0;
              const isUnpaidHighlight =
                tab.key === "unpaid" && typeof tabCount === "number" && tabCount > 0;

              return (
                <button
                  key={tab.key}
                  ref={(el) => {
                    tabRefs.current[idx] = el;
                  }}
                  id={`orders-tab-${tab.key}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  tabIndex={isRovingStop ? 0 : -1}
                  onClick={() => selectFilter(tab.key)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  className={cn(
                    "teras-tab-btn inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    selected
                      ? "font-semibold text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span>{tab.label}</span>
                  {typeof tabCount === "number" && tabCount > 0 ? (
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums",
                        isUnpaidHighlight
                          ? "bg-warning text-warning-foreground"
                          : selected
                            ? "bg-foreground/10 text-foreground"
                            : "bg-muted text-muted-foreground",
                      )}
                    >
                      {tabCount}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <form
            role="search"
            onSubmit={handleSearchSubmit}
            className="relative shrink-0 lg:w-80 lg:pb-2"
          >
            <label htmlFor="buyer-orders-search" className="sr-only">
              Cari pesanan berdasarkan nomor pesanan, produk, atau toko
            </label>
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground lg:top-[calc(50%-4px)]"
              aria-hidden="true"
            />
            <input
              id="buyer-orders-search"
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari nomor, produk, atau toko..."
              autoComplete="off"
              className="min-h-11 w-full rounded-xl border border-input bg-card pl-10 pr-12 text-base text-foreground placeholder:text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm lg:min-h-9 [&::-webkit-search-cancel-button]:appearance-none"
            />
            {searchInput ? (
              <button
                type="button"
                onClick={clearSearch}
                aria-label="Hapus pencarian"
                className="absolute right-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-xl text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:top-[calc(50%-4px)] lg:size-9"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            ) : null}
          </form>
        </div>

        {legacyTypeLabel ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3.5 py-1.5 text-xs text-muted-foreground">
            <span>
              Filter jenis aktif:{" "}
              <strong className="font-semibold text-foreground">{legacyTypeLabel}</strong>
            </span>
            <button
              type="button"
              onClick={() => selectFilter("all")}
              className="inline-flex min-h-11 items-center px-2 font-medium text-primary underline-offset-4 hover:underline"
            >
              Tampilkan semua
            </button>
          </div>
        ) : null}
      </div>

      <div role="tabpanel" aria-labelledby={activeTabId} className="space-y-3">
        {isPending ? (
          <OrderSkeleton />
        ) : error ? (
          <OrderErrorState
            message="Terjadi gangguan jaringan saat mengambil pesanan Anda."
            retrying={isFetching}
            onRetry={() => void refetch()}
          />
        ) : data?.error ? (
          <OrderErrorState
            message={data.error}
            retrying={isFetching}
            onRetry={() => void refetch()}
          />
        ) : items.length === 0 ? (
          <EmptyState
            filter={filter}
            query={activeQuery}
            onResetSearch={clearSearch}
            onShowAll={() => {
              setSearchInput("");
              setPage(1);
              void navigate({
                to: "/dashboard/pesanan",
                search: { filter: "all", q: undefined },
              });
            }}
          />
        ) : (
          <>
            {activeQuery || total > pageSize ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <p className="tabular-nums">
                  Menampilkan {startRow}-{endRow} dari {total} pesanan
                  {activeQuery ? (
                    <>
                      {" "}
                      untuk <span className="font-medium text-foreground">"{activeQuery}"</span>
                    </>
                  ) : null}
                </p>
                {activeQuery ? (
                  <button
                    type="button"
                    onClick={clearSearch}
                    className="inline-flex min-h-11 items-center px-2 font-medium text-primary underline-offset-4 hover:underline"
                  >
                    Hapus pencarian
                  </button>
                ) : null}
              </div>
            ) : null}

            <div className="overflow-hidden rounded-2xl border border-border/65 bg-card">
              {/* Header Kolom Desktop (lg+) */}
              <div
                aria-hidden="true"
                className="hidden border-b border-border/60 bg-surface/55 px-5 py-2.5 text-[11.5px] font-semibold text-muted-foreground lg:grid lg:grid-cols-[minmax(0,1.55fr)_minmax(190px,0.85fr)_minmax(190px,auto)] lg:items-center lg:gap-5"
              >
                <span>Pesanan &amp; item</span>
                <span>Status &amp; tenggat</span>
                <span className="text-right">Total &amp; tindakan</span>
              </div>

              <ul
                className={cn(
                  "divide-y divide-border/60 transition-opacity",
                  isPlaceholderData && "opacity-60",
                )}
              >
                {items.map((order, index) => (
                  <OrderRow key={order.id} order={order} index={index} />
                ))}
              </ul>
            </div>

            {total > pageSize ? (
              <Pager page={page} pageSize={pageSize} total={total} onChange={setPage} />
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
