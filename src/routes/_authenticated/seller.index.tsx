import { lazy, Suspense, useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowUpRight,
  BarChart3,
  BriefcaseBusiness,
  Clock,
  ExternalLink,
  FileText,
  MessageSquare,
  Package,
  PackagePlus,
  PackageX,
  ReceiptText,
  Repeat,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Star,
  Wallet,
  type LucideIcon,
} from "lucide-react";

const LazySellerTrendChart = lazy(() => import("@/components/seller/seller-trend-chart"));

import { SellerPageHeader } from "@/components/seller/seller-ui";
import { ErrorState } from "@/components/ebry/states";
import { StatusPill } from "@/components/ebry/status";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useSession } from "@/hooks/use-session";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { formatRupiah } from "@/lib/format";
import { listSellerInquiries } from "@/lib/inquiries.functions";
import { listMyServiceOrders } from "@/lib/marketplace-service.functions";
import { listOrderMonitoring } from "@/lib/order-monitoring.functions";
import { countServiceOrders } from "@/lib/seller-service-order-ui";
import { getMyInventorySummary, getMyStore, getSellerSummary } from "@/lib/seller.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/seller/")({
  head: () => ({
    meta: [
      { title: "Ringkasan Toko | Ebrystore" },
      { name: "description", content: "Ringkasan performa dan penjualan toko digital Anda." },
      { property: "og:title", content: "Ringkasan Toko | Ebrystore" },
      { property: "og:description", content: "Pantau penjualan, saldo, dan produk toko Anda." },
      { property: "og:type", content: "website" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SellerOverview,
});

/** Grafik area 30 hari. Chunk Recharts diunduh dinamis setelah mount agar SSR ringan. */
function TrendChart({ data }: { data: Array<{ date: string; total: number }> }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const placeholder = (
    <div className="h-[260px] animate-pulse rounded-xl bg-surface motion-reduce:animate-none" />
  );
  if (!mounted) return placeholder;

  return (
    <Suspense fallback={placeholder}>
      <LazySellerTrendChart data={data} />
    </Suspense>
  );
}

function SellerOverviewSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Memuat ringkasan toko">
      <div className="space-y-2 border-b border-border/80 pb-5">
        <Skeleton className="h-7 w-44 rounded-lg" />
        <Skeleton className="h-4 w-72 max-w-full rounded-md" />
      </div>
      <div className="grid grid-cols-2 gap-2.5 lg:hidden">
        <Skeleton className="h-11 rounded-xl" />
        <Skeleton className="h-11 rounded-xl" />
      </div>
      <div className="overflow-hidden rounded-2xl border border-border/80 bg-card p-5">
        <div className="space-y-3">
          <Skeleton className="h-3.5 w-28 rounded-md" />
          <Skeleton className="h-9 w-48 rounded-lg" />
          <div className="grid grid-cols-2 gap-3 pt-2 sm:grid-cols-3">
            <Skeleton className="h-16 rounded-xl" />
            <Skeleton className="h-16 rounded-xl" />
            <Skeleton className="col-span-2 h-16 rounded-xl sm:col-span-1" />
          </div>
        </div>
      </div>
      <div className="overflow-hidden rounded-2xl border border-border/80 bg-card p-5">
        <Skeleton className="h-4 w-36 rounded-md" />
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-20 rounded-xl" />
          ))}
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Skeleton className="h-[340px] rounded-2xl" />
        <div className="space-y-6">
          <Skeleton className="h-64 rounded-2xl" />
          <Skeleton className="h-52 rounded-2xl" />
        </div>
      </div>
    </div>
  );
}

type TodoItem = {
  label: string;
  value: number | null;
  icon: LucideIcon;
  to: string;
  /** Angka > 0 menandakan antrean kerja yang perlu segera ditindak seller. */
  urgent?: boolean;
};

type QuickActionItem = {
  label: string;
  hint: string;
  icon: LucideIcon;
  to: string;
  badge?: string;
};

function OperationalQueue({ items, urgentTotal }: { items: TodoItem[]; urgentTotal: number }) {
  return (
    <section
      aria-labelledby="todo-heading"
      className="overflow-hidden rounded-2xl border border-border/80 bg-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h2
            id="todo-heading"
            className="seller-heading font-display text-sm font-semibold tracking-tight text-foreground sm:text-base"
          >
            Antrean operasional
          </h2>
          <p className="seller-prose mt-0.5 text-xs text-muted-foreground">
            Prioritaskan item aktif agar pengiriman dan layanan pembeli tetap cepat.
          </p>
        </div>
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold tabular-nums",
            urgentTotal > 0
              ? "bg-destructive/10 text-destructive"
              : "bg-surface text-muted-foreground",
          )}
        >
          <span
            className={cn(
              "size-1.5 rounded-full",
              urgentTotal > 0 ? "bg-destructive" : "bg-success",
            )}
            aria-hidden="true"
          />
          {urgentTotal > 0 ? `${urgentTotal} perlu ditindak` : "Semua terkendali"}
        </span>
      </div>

      <ul className="seller-queue-grid" data-cols="6">
        {items.map((t) => {
          const active = t.urgent && (t.value ?? 0) > 0;
          return (
            <li key={t.label} className="bg-card">
              <Link
                to={t.to}
                className={cn(
                  "group flex h-full min-h-[84px] flex-col justify-between gap-2.5 px-3.5 py-3.5 transition-colors hover:bg-surface/70 active:bg-surface sm:min-h-[96px] sm:px-4 sm:py-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  active && "bg-destructive/[0.03] hover:bg-destructive/[0.06]",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    {active ? (
                      <span
                        className="size-1.5 shrink-0 rounded-full bg-destructive"
                        aria-hidden="true"
                      />
                    ) : null}
                    <span
                      className={cn(
                        "font-display text-xl font-semibold leading-none tracking-tight tabular-nums sm:text-2xl",
                        active ? "text-destructive" : "text-foreground",
                      )}
                    >
                      {t.value ?? "-"}
                    </span>
                  </span>
                  <t.icon
                    className={cn(
                      "size-4 shrink-0 transition-colors",
                      active
                        ? "text-destructive"
                        : "text-muted-foreground/70 group-hover:text-foreground",
                    )}
                    aria-hidden="true"
                  />
                </div>
                <span className="break-words text-xs font-medium leading-snug text-muted-foreground transition-colors group-hover:text-foreground">
                  {t.label}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function SellerOverview() {
  const { user } = useSession();
  const fetchSummary = useServerFn(getSellerSummary);
  const fetchStore = useServerFn(getMyStore);
  const fetchMonitoring = useServerFn(listOrderMonitoring);
  const fetchServiceOrders = useServerFn(listMyServiceOrders);
  const fetchInquiries = useServerFn(listSellerInquiries);
  const fetchInventory = useServerFn(getMyInventorySummary);

  const { data, isPending, error, refetch } = useQuery({
    queryKey: ["seller-summary"],
    queryFn: () => fetchSummary({}),
  });
  // Query key sama dengan halaman masing-masing supaya cache dipakai bersama.
  const storeQ = useQuery({
    queryKey: ["my-store"],
    queryFn: () => fetchStore({}),
    staleTime: 5 * 60_000,
  });
  const monitoringQ = useQuery({
    queryKey: ["seller-monitoring", "actions", 1],
    queryFn: () => fetchMonitoring({ data: { scope: "seller", filter: "actions", page: 1 } }),
  });
  const serviceQ = useQuery({
    queryKey: ["my-service-orders"],
    queryFn: () => fetchServiceOrders({}),
  });
  const inquiriesQ = useQuery({
    queryKey: ["seller-inquiries", "all"],
    queryFn: () => fetchInquiries({ data: { status: "all" } }),
  });
  const inventoryQ = useQuery({
    queryKey: ["my-inventory-summary"],
    queryFn: () => fetchInventory({}),
  });

  // RLS orders menutup pesanan toko dari seller, jadi pemicunya notifikasi milik sendiri.
  useRealtimeRefresh({
    channel: "seller-dashboard",
    tables: ["notifications"],
    filter: user ? `recipient_id=eq.${user.id}` : undefined,
    keys: [["seller-summary"], ["my-store"], ["seller-monitoring"], ["my-service-orders"]],
    enabled: Boolean(user),
  });

  if (isPending) return <SellerOverviewSkeleton />;
  if (error || data?.error) {
    return (
      <ErrorState
        title="Ringkasan tidak dapat dimuat"
        description={
          data?.error ?? "Terjadi kendala saat mengambil data ringkasan toko. Silakan coba lagi."
        }
        onRetry={() => void refetch()}
      />
    );
  }

  const s = data?.summary;
  if (!s) {
    return (
      <ErrorState
        title="Ringkasan toko belum tersedia"
        description="Data ringkasan belum siap ditampilkan. Muat ulang untuk memeriksa kembali."
        onRetry={() => void refetch()}
      />
    );
  }

  const store = (
    storeQ.data as
      | { store?: { name?: string; slug?: string; status?: string; reseller_enabled?: boolean } }
      | undefined
  )?.store;
  const isActiveStore = store?.status === "active";
  const isReseller = isActiveStore && Boolean(store?.reseller_enabled);

  const counts = monitoringQ.data?.counts;
  const serviceCounts = serviceQ.data ? countServiceOrders(serviceQ.data.items ?? []) : null;
  const inquiries = ((inquiriesQ.data as { items?: Array<{ status: string }> } | undefined)
    ?.items ?? null) as Array<{ status: string }> | null;
  const inv = (inventoryQ.data as { summary?: { out_of_stock: number } } | undefined)?.summary;
  const openChats = inquiries ? inquiries.filter((i) => i.status === "open").length : null;

  const todos: TodoItem[] = [
    {
      label: "Pesanan perlu tindakan",
      value: counts?.delivery_blocked ?? null,
      icon: ReceiptText,
      to: "/seller/pesanan",
      urgent: true,
    },
    {
      label: "Pesanan jasa perlu tindakan",
      value: serviceCounts?.needs_action ?? null,
      icon: FileText,
      to: "/seller/jasa-pesanan",
      urgent: true,
    },
    {
      label: "Chat belum dijawab",
      value: openChats,
      icon: MessageSquare,
      to: "/seller/chat",
      urgent: true,
    },
    {
      label: "Stok habis",
      value: inv?.out_of_stock ?? null,
      icon: PackageX,
      to: "/seller/produk",
      urgent: true,
    },
    {
      label: "Menunggu penerimaan",
      value: counts?.awaiting_receipt ?? null,
      icon: Clock,
      to: "/seller/pesanan",
    },
    {
      label: "Refund aktif",
      value: counts?.refund_active ?? null,
      icon: RotateCcw,
      to: "/seller/pesanan",
      urgent: true,
    },
  ];

  const urgentTotal = todos
    .filter((t) => t.urgent)
    .reduce((sum, item) => sum + Number(item.value ?? 0), 0);
  const pendingOrdersAction =
    Number(counts?.delivery_blocked ?? 0) + Number(counts?.refund_active ?? 0);
  const trendTotal30d = s.trend.reduce((sum, d) => sum + d.total, 0);
  const activeSaleDays = s.trend.filter((d) => d.total > 0).length;

  const quickActions: QuickActionItem[] = [
    {
      label: "Tambah produk",
      hint: "Unggah berkas atau stok kode",
      icon: PackagePlus,
      to: "/seller/produk/baru",
    },
    ...(isReseller
      ? [
          {
            label: "Tambah produk otomatis",
            hint: "Impor katalog siap jual tanpa stok manual",
            icon: Repeat,
            to: "/seller/produk/reseller",
            badge: "Reseller",
          },
        ]
      : []),
    {
      label: "Kelola jasa",
      hint: "Buat atau perbarui penawaran jasa",
      icon: BriefcaseBusiness,
      to: "/seller/jasa",
    },
    {
      label: "Tarik saldo",
      hint: "Pencairan ke rekening terdaftar",
      icon: Wallet,
      to: "/seller/keuangan",
    },
    {
      label: "Performa & ulasan",
      hint: "Pantau rating dan ulasan pembeli",
      icon: Star,
      to: "/seller/performa",
    },
  ];

  return (
    <div className="space-y-6 lg:space-y-7">
      <SellerPageHeader
        title="Ringkasan Toko"
        description="Pantau saldo siap tarik, antrean operasional, dan arus pendapatan toko Anda."
        badge={
          isActiveStore ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {urgentTotal > 0 ? (
                <StatusPill value="waiting" kind="raw" label={`${urgentTotal} perlu ditindak`} />
              ) : (
                <StatusPill value="success" kind="raw" label="Antrean terkendali" />
              )}
              {isReseller ? (
                <span className="inline-flex items-center rounded-full border border-border/80 bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
                  Reseller Aktif
                </span>
              ) : null}
            </div>
          ) : null
        }
        actions={
          isActiveStore ? (
            <div className="hidden items-center gap-2 lg:flex">
              {store?.slug ? (
                <Button asChild variant="outline" className="min-h-11 rounded-xl">
                  <Link to="/toko/$slug" params={{ slug: store.slug }}>
                    <ExternalLink className="size-4" aria-hidden="true" />
                    Etalase
                  </Link>
                </Button>
              ) : null}
              {isReseller ? (
                <Button asChild variant="outline" className="min-h-11 rounded-xl">
                  <Link to="/seller/produk/reseller">
                    <Repeat className="size-4" aria-hidden="true" />
                    Produk otomatis
                  </Link>
                </Button>
              ) : null}
              <Button asChild className="min-h-11 rounded-xl">
                <Link to="/seller/produk/baru">
                  <PackagePlus className="size-4" aria-hidden="true" />
                  Tambah produk
                </Link>
              </Button>
            </div>
          ) : null
        }
      />

      {/* Aksi cepat utama di mobile & tablet (< lg) agar tambah produk langsung terjangkau 1 sentuhan */}
      {isActiveStore ? (
        <div className="grid grid-cols-2 gap-2.5 lg:hidden">
          <Link
            to="/seller/produk/baru"
            className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-3.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 active:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <PackagePlus className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">Tambah produk</span>
          </Link>
          {isReseller ? (
            <Link
              to="/seller/produk/reseller"
              className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border/90 bg-card px-3.5 text-sm font-semibold text-foreground transition-colors hover:bg-surface active:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Repeat className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="truncate">Produk otomatis</span>
            </Link>
          ) : (
            <Link
              to="/seller/pesanan"
              className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border/90 bg-card px-3.5 text-sm font-semibold text-foreground transition-colors hover:bg-surface active:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ReceiptText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="truncate">Pesanan</span>
              {pendingOrdersAction > 0 ? (
                <span className="grid min-w-5 place-items-center rounded-full bg-destructive px-1.5 text-[11px] font-bold leading-5 text-destructive-foreground tabular-nums">
                  {pendingOrdersAction > 99 ? "99+" : pendingOrdersAction}
                </span>
              ) : null}
            </Link>
          )}
        </div>
      ) : null}

      {/* Ringkasan finansial utama + 3 metrik kunci berbasis @container seller-main */}
      <section
        aria-label="Ringkasan keuangan dan katalog"
        className="overflow-hidden rounded-2xl border border-border/80 bg-card"
      >
        <div className="seller-overview-grid">
          {/* Jangkar utama: Saldo tersedia */}
          <div className="flex min-w-0 flex-col justify-between gap-4 bg-card p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  <Wallet className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  Saldo tersedia
                </p>
                <p className="mt-2 break-words font-display text-[clamp(1.625rem,1.3rem+1.1vw,2.25rem)] font-semibold leading-none tracking-[-0.03em] tabular-nums text-foreground">
                  {formatRupiah(s.balance)}
                </p>
              </div>
              <Link
                to="/seller/keuangan"
                className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl border border-border/80 bg-surface/70 px-3 text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Tarik saldo
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border/70 pt-3 text-xs text-muted-foreground">
              <span className="tabular-nums">
                Ditahan{" "}
                <strong className="font-semibold text-foreground">{formatRupiah(s.held)}</strong>
              </span>
              <span aria-hidden="true" className="text-border">
                /
              </span>
              <span className="tabular-nums">
                Cadangan refund{" "}
                <strong className="font-semibold text-foreground">
                  {formatRupiah(s.reserved)}
                </strong>
              </span>
            </div>
          </div>

          {/* 3 metrik operasional sekunder */}
          <div className="seller-overview-secondary">
            <div className="flex min-w-0 flex-col justify-between gap-2.5 bg-card p-4 sm:p-5">
              <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <ShoppingBag className="size-3.5 shrink-0 text-success" aria-hidden="true" />
                <span className="truncate">Pendapatan dilepas</span>
              </span>
              <div className="min-w-0">
                <p className="break-words font-display text-lg font-semibold leading-tight tracking-tight tabular-nums text-foreground sm:text-xl">
                  {formatRupiah(s.salesTotal)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                  {s.soldCount.toLocaleString("id-ID")} transaksi terjual
                </p>
              </div>
            </div>

            <Link
              to="/seller/produk"
              className="group flex min-w-0 flex-col justify-between gap-2.5 bg-card p-4 transition-colors hover:bg-surface/65 sm:p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Package className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <span className="truncate">Produk tayang</span>
                </span>
                <ArrowUpRight
                  className="size-3.5 shrink-0 text-muted-foreground/60 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </div>
              <div className="min-w-0">
                <p className="font-display text-lg font-semibold leading-tight tracking-tight tabular-nums text-foreground sm:text-xl">
                  {s.productPublished}
                  <span className="text-sm font-normal text-muted-foreground">
                    {" "}
                    / {s.productTotal}
                  </span>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {s.productPending > 0
                    ? `${s.productPending} menunggu moderasi`
                    : "Semua produk terproses"}
                </p>
              </div>
            </Link>

            <Link
              to="/seller/performa"
              className="seller-overview-rating-cell group flex min-w-0 flex-row items-center justify-between gap-3 bg-card p-4 transition-colors hover:bg-surface/65 sm:flex-col sm:items-stretch sm:p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Star className="size-3.5 shrink-0 text-warning-foreground" aria-hidden="true" />
                  <span className="truncate">Rating toko</span>
                </span>
                <ArrowUpRight
                  className="hidden size-3.5 shrink-0 text-muted-foreground/60 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none sm:block"
                  aria-hidden="true"
                />
              </div>
              <div className="flex items-baseline gap-2.5 sm:block">
                <p className="font-display text-lg font-semibold leading-tight tracking-tight tabular-nums text-foreground sm:text-xl">
                  {s.ratingCount > 0 ? `${s.rating} / 5` : "Belum ada"}
                </p>
                <p className="text-xs text-muted-foreground sm:mt-1">
                  {s.ratingCount > 0
                    ? `${s.ratingCount.toLocaleString("id-ID")} ulasan`
                    : "Menunggu ulasan"}
                </p>
              </div>
            </Link>
          </div>
        </div>
      </section>

      <OperationalQueue items={todos} urgentTotal={urgentTotal} />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section
          aria-labelledby="tren-heading"
          className="min-w-0 rounded-2xl border border-border/80 bg-card p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/80 pb-4">
            <div className="min-w-0 flex-1">
              <h2
                id="tren-heading"
                className="seller-heading flex items-center gap-2 font-display text-sm font-semibold tracking-tight text-foreground sm:text-base"
              >
                <BarChart3 className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span>Pendapatan 30 hari terakhir</span>
              </h2>
              <p className="seller-prose mt-1 text-xs leading-relaxed text-muted-foreground">
                Menghitung dana penjualan yang sudah dilepas ke saldo toko, bukan dana ditahan.
              </p>
            </div>
            <div className="shrink-0 text-left sm:text-right">
              <p className="text-[11px] font-medium text-muted-foreground">
                Total 30 hari ({activeSaleDays} hari aktif)
              </p>
              <p className="font-display text-base font-semibold tracking-tight tabular-nums text-foreground sm:text-lg">
                {formatRupiah(trendTotal30d)}
              </p>
            </div>
          </div>

          <div className="pt-4">
            <TrendChart data={s.trend} />
            {trendTotal30d === 0 ? (
              <p className="mt-3 border-t border-border/70 pt-3 text-xs text-muted-foreground">
                Belum ada dana dilepas dalam 30 hari terakhir. Penjualan yang dikonfirmasi pembeli
                akan muncul di grafik ini.
              </p>
            ) : null}
          </div>
        </section>

        <div className="space-y-6">
          <section
            aria-labelledby="aksi-heading"
            className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5"
          >
            <h2
              id="aksi-heading"
              className="seller-heading border-b border-border/80 pb-3 font-display text-sm font-semibold tracking-tight text-foreground sm:text-base"
            >
              Aksi cepat
            </h2>
            <ul className="divide-y divide-border/70">
              {quickActions.map((a) => (
                <li key={a.label}>
                  <Link
                    to={a.to}
                    className="group flex min-h-12 items-center justify-between gap-3 py-2.5 text-left transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface text-muted-foreground transition-colors group-hover:bg-primary/10 group-hover:text-primary">
                        <a.icon className="size-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold leading-snug text-foreground group-hover:text-primary">
                          <span className="truncate">{a.label}</span>
                          {a.badge ? (
                            <span className="rounded-md bg-surface px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                              {a.badge}
                            </span>
                          ) : null}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">{a.hint}</p>
                      </div>
                    </div>
                    <ArrowUpRight
                      className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary motion-reduce:transition-none"
                      aria-hidden="true"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          <section
            aria-labelledby="dana-heading"
            className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5"
          >
            <h2
              id="dana-heading"
              className="seller-heading flex items-center gap-2 border-b border-border/80 pb-3 font-display text-sm font-semibold tracking-tight text-foreground sm:text-base"
            >
              <ShieldCheck className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span>Dana &amp; katalog</span>
            </h2>
            <dl className="divide-y divide-border/70 text-sm">
              {[
                ["Ditahan (menunggu penerimaan)", formatRupiah(s.held)],
                ["Cadangan refund", formatRupiah(s.reserved)],
                ["Total produk", s.productTotal.toLocaleString("id-ID")],
                ["Menunggu moderasi", s.productPending.toLocaleString("id-ID")],
                ["Total terjual", s.soldCount.toLocaleString("id-ID")],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3 py-2.5">
                  <dt className="text-xs text-muted-foreground sm:text-sm">{label}</dt>
                  <dd className="shrink-0 font-semibold tabular-nums text-foreground">{value}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-3 border-t border-border/80 pt-3">
              <Link
                to="/seller/keuangan"
                className="group inline-flex min-h-11 w-full items-center justify-between rounded-xl px-2 text-sm font-semibold text-primary transition-colors hover:bg-surface/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Buka saldo &amp; penarikan
                <ArrowUpRight
                  className="size-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </Link>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
