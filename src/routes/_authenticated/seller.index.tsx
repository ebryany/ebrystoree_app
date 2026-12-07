import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { motion, useReducedMotion } from "motion/react";
import { toast } from "sonner";
import {
  ArrowUpRight,
  BarChart3,
  BriefcaseBusiness,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  MessageSquare,
  Package,
  PackagePlus,
  PackageX,
  ReceiptText,
  RefreshCw,
  Repeat,
  RotateCcw,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Star,
  TrendingUp,
  Wallet,
  type LucideIcon,
} from "lucide-react";

const LazySellerTrendChart = lazy(() => import("@/components/seller/seller-trend-chart"));

import { ErrorState } from "@/components/ebry/states";
import { StatusPill } from "@/components/ebry/status";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useSession } from "@/hooks/use-session";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { formatRupiah } from "@/lib/format";
import { listSellerInquiries } from "@/lib/inquiries.functions";
import { listMyServiceOrders } from "@/lib/marketplace-service.functions";
import { listOrderMonitoring, type OrderMonitoring } from "@/lib/order-monitoring.functions";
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

type TrendRange = 7 | 14 | 30;
type QueueFilter = "all" | "urgent";

const RANGE_OPTIONS: ReadonlyArray<{ days: TrendRange; label: string }> = [
  { days: 7, label: "7 Hari" },
  { days: 14, label: "14 Hari" },
  { days: 30, label: "30 Hari" },
];

const QUEUE_META: Record<
  OrderMonitoring["queue"],
  { label: string; tone: "danger" | "waiting" | "neutral" }
> = {
  delivery_blocked: { label: "Perlu kirim", tone: "danger" },
  refund_active: { label: "Refund aktif", tone: "danger" },
  awaiting_receipt: { label: "Menunggu konfirmasi", tone: "waiting" },
  other: { label: "Diproses", tone: "neutral" },
};

function shortDayLabel(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString("id-ID", { day: "2-digit", month: "short" });
}

function formatRelativeAgo(iso: string | null): string {
  if (!iso) return "Baru saja";
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return "";
  const mins = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
  if (mins < 1) return "Baru saja";
  if (mins < 60) return `${mins} mnt lalu`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.floor(hours / 24);
  return `${days} hari lalu`;
}

/** Grafik area interaktif. Chunk Recharts diunduh dinamis setelah mount agar SSR ringan. */
function TrendChart({
  data,
  masked,
}: {
  data: Array<{ date: string; total: number }>;
  masked?: boolean;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const placeholder = (
    <div className="h-[248px] animate-pulse rounded-xl bg-surface motion-reduce:animate-none" />
  );
  if (!mounted) return placeholder;

  return (
    <Suspense fallback={placeholder}>
      <LazySellerTrendChart data={data} masked={masked} />
    </Suspense>
  );
}

function SellerOverviewSkeleton() {
  return (
    <div className="space-y-5 lg:space-y-6" aria-busy="true" aria-label="Memuat ringkasan toko">
      <div className="space-y-2.5 border-b border-border/75 pb-4 sm:pb-5">
        <Skeleton className="h-7 w-56 rounded-lg" />
        <Skeleton className="h-4 w-80 max-w-full rounded-md" />
      </div>
      <div className="space-y-3 sm:space-y-4">
        <Skeleton className="h-36 rounded-2xl sm:h-32" />
        <div className="seller-metrics-row">
          <Skeleton className="h-32 rounded-2xl" />
          <Skeleton className="h-32 rounded-2xl" />
          <Skeleton className="seller-metric-wide-mobile h-24 rounded-2xl sm:h-32" />
        </div>
      </div>
      <div className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5">
        <Skeleton className="h-4 w-44 rounded-md" />
        <div className="seller-queue-grid mt-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-20 rounded-xl" />
          ))}
        </div>
      </div>
      <div className="seller-lower-split">
        <Skeleton className="h-[360px] rounded-2xl" />
        <div className="space-y-5">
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

type ReadinessStep = {
  id: string;
  title: string;
  detail: string;
  done: boolean;
  to?: string;
  onClick?: () => void;
  actionLabel: string;
};

function OperationalQueue({ items, urgentTotal }: { items: TodoItem[]; urgentTotal: number }) {
  const [filter, setFilter] = useState<QueueFilter>("all");
  const visibleItems = useMemo(() => {
    if (filter === "urgent") return items.filter((item) => item.urgent && (item.value ?? 0) > 0);
    return items;
  }, [items, filter]);

  return (
    <section
      aria-labelledby="todo-heading"
      className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="todo-heading"
              className="seller-heading font-display text-sm font-semibold tracking-tight text-foreground sm:text-base"
            >
              Yang perlu dikerjakan
            </h2>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums",
                urgentTotal > 0
                  ? "bg-destructive/10 text-destructive"
                  : "bg-success/12 text-foreground",
              )}
            >
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  urgentTotal > 0 ? "bg-destructive" : "bg-success",
                )}
                aria-hidden="true"
              />
              {urgentTotal > 0 ? `${urgentTotal} butuh aksi` : "Semua terkendali"}
            </span>
          </div>
          <p className="seller-prose mt-0.5 text-xs text-muted-foreground">
            Ketuk kartu untuk langsung membuka antrean dan menjaga respon toko tetap cepat.
          </p>
        </div>

        <div
          role="group"
          aria-label="Filter antrean operasional"
          className="inline-flex rounded-xl border border-border/80 bg-surface/70 p-0.5"
        >
          {(
            [
              { key: "all", label: `Semua (${items.length})` },
              { key: "urgent", label: `Butuh aksi (${urgentTotal})` },
            ] as const
          ).map((opt) => {
            const selected = filter === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                aria-pressed={selected}
                onClick={() => setFilter(opt.key)}
                className={cn(
                  "ios-press seller-touch-target min-h-11 rounded-[10px] px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9",
                  selected
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {visibleItems.length === 0 ? (
        <div className="mt-4 flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-surface/45 px-4 py-6 text-center">
          <span className="grid size-10 place-items-center rounded-full bg-success/12 text-success">
            <CheckCircle2 className="size-5" aria-hidden="true" />
          </span>
          <p className="mt-2.5 text-sm font-semibold text-foreground">
            Tidak ada antrean mendesak saat ini
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Semua pesanan, chat pembeli, dan stok toko Anda dalam kondisi aman.
          </p>
        </div>
      ) : (
        <ul className="seller-queue-grid mt-4">
          {visibleItems.map((t) => {
            const active = t.urgent && (t.value ?? 0) > 0;
            return (
              <li key={t.label} className="min-w-0">
                <Link
                  to={t.to}
                  className={cn(
                    "seller-interactive-card group flex h-full min-h-[84px] flex-col justify-between gap-2.5 rounded-xl border p-3.5 sm:px-4 sm:py-3.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "border-destructive/35 bg-destructive/[0.04] hover:border-destructive/55"
                      : "border-border/75 bg-background hover:border-foreground/20 hover:bg-surface/40",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        "grid size-8 shrink-0 place-items-center rounded-lg transition-colors",
                        active
                          ? "bg-destructive/12 text-destructive"
                          : "bg-surface text-muted-foreground group-hover:text-foreground",
                      )}
                    >
                      <t.icon className="size-4" aria-hidden="true" />
                    </span>
                    <span
                      className={cn(
                        "font-display text-2xl font-semibold leading-none tracking-tight tabular-nums",
                        active ? "text-destructive" : "text-foreground",
                      )}
                    >
                      {t.value ?? "-"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 break-words text-xs font-medium leading-snug text-muted-foreground transition-colors group-hover:text-foreground sm:text-[13px]">
                      {t.label}
                    </span>
                    <ArrowUpRight
                      className="size-3.5 shrink-0 text-muted-foreground/55 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none"
                      aria-hidden="true"
                    />
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function StoreReadinessCard({
  steps,
  collapsed,
  onToggle,
}: {
  steps: ReadinessStep[];
  collapsed: boolean;
  onToggle: () => void;
}) {
  const completedCount = steps.filter((s) => s.done).length;
  const pct = Math.round((completedCount / steps.length) * 100);
  const allDone = completedCount === steps.length;

  return (
    <section
      aria-labelledby="readiness-heading"
      className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="readiness-heading"
              className="seller-heading font-display text-sm font-semibold tracking-tight text-foreground sm:text-base"
            >
              {allDone ? "Toko siap berjualan 100%" : "Langkah biar toko makin ramai"}
            </h2>
            <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-foreground">
              {completedCount}/{steps.length} selesai
            </span>
          </div>
          <div
            className="mt-2 h-2 w-full max-w-md overflow-hidden rounded-full bg-surface"
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Progres kesiapan toko ${pct} persen`}
          >
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-500 ease-out motion-reduce:transition-none"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          className="ios-press seller-touch-target inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border/80 bg-surface/65 px-3 text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-10"
        >
          <span>{collapsed ? "Lihat langkah" : "Sembunyikan"}</span>
          <ChevronDown
            className={cn(
              "size-3.5 transition-transform duration-200 motion-reduce:transition-none",
              !collapsed && "rotate-180",
            )}
            aria-hidden="true"
          />
        </button>
      </div>

      {!collapsed ? (
        <ul className="seller-readiness-grid mt-4">
          {steps.map((step) => {
            const inner = (
              <>
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={cn(
                      "grid size-7 shrink-0 place-items-center rounded-full",
                      step.done ? "bg-success/15 text-success" : "bg-surface text-muted-foreground",
                    )}
                  >
                    {step.done ? (
                      <Check className="size-4" strokeWidth={2.4} aria-hidden="true" />
                    ) : (
                      <Circle className="size-3.5" aria-hidden="true" />
                    )}
                  </span>
                  <span
                    className={cn(
                      "text-[11px] font-semibold",
                      step.done ? "text-success" : "text-primary",
                    )}
                  >
                    {step.done ? "Selesai" : step.actionLabel}
                  </span>
                </div>
                <div className="min-w-0">
                  <p
                    className={cn(
                      "text-xs font-semibold leading-snug",
                      step.done ? "text-muted-foreground line-through" : "text-foreground",
                    )}
                  >
                    {step.title}
                  </p>
                  <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">
                    {step.detail}
                  </p>
                </div>
              </>
            );

            const cardCls = cn(
              "seller-interactive-card flex h-full min-h-[104px] w-full flex-col justify-between gap-2.5 rounded-xl border p-3.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              step.done
                ? "border-border/60 bg-surface/40"
                : "border-border/80 bg-background hover:border-primary/40",
            );

            return (
              <li key={step.id} className="min-w-0">
                {step.onClick ? (
                  <button type="button" onClick={step.onClick} className={cardCls}>
                    {inner}
                  </button>
                ) : (
                  <Link to={step.to ?? "/seller"} className={cardCls}>
                    {inner}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

function SellerOverview() {
  const { user } = useSession();
  const queryClient = useQueryClient();
  const reduced = useReducedMotion();

  const fetchSummary = useServerFn(getSellerSummary);
  const fetchStore = useServerFn(getMyStore);
  const fetchMonitoring = useServerFn(listOrderMonitoring);
  const fetchServiceOrders = useServerFn(listMyServiceOrders);
  const fetchInquiries = useServerFn(listSellerInquiries);
  const fetchInventory = useServerFn(getMyInventorySummary);

  const [rangeDays, setRangeDays] = useState<TrendRange>(30);
  const [hideBalance, setHideBalance] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [sharedStoreOnce, setSharedStoreOnce] = useState(false);
  const [readinessCollapsed, setReadinessCollapsed] = useState<boolean | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const privacyKey = `ebry:seller-hide-balance:${user?.id ?? "anon"}`;

  useEffect(() => {
    try {
      setHideBalance(window.sessionStorage.getItem(privacyKey) === "1");
    } catch {
      // Abaikan bila sessionStorage tidak tersedia.
    }
  }, [privacyKey]);

  function toggleHideBalance() {
    setHideBalance((prev) => {
      const next = !prev;
      try {
        window.sessionStorage.setItem(privacyKey, next ? "1" : "0");
      } catch {
        // Abaikan bila sessionStorage tidak tersedia.
      }
      return next;
    });
  }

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

  async function handleRefreshAll() {
    setRefreshing(true);
    try {
      await Promise.all([
        refetch(),
        queryClient.invalidateQueries({ queryKey: ["seller-monitoring"] }),
        queryClient.invalidateQueries({ queryKey: ["my-service-orders"] }),
        queryClient.invalidateQueries({ queryKey: ["seller-inquiries"] }),
        queryClient.invalidateQueries({ queryKey: ["my-inventory-summary"] }),
      ]);
      toast.success("Data toko berhasil diperbarui.");
    } catch {
      toast.error("Gagal menyegarkan data toko.");
    } finally {
      setRefreshing(false);
    }
  }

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
      | {
          store?: {
            name?: string;
            slug?: string;
            status?: string;
            logo_url?: string | null;
            description?: string | null;
            reseller_enabled?: boolean;
          };
        }
      | undefined
  )?.store;
  const isActiveStore = store?.status === "active";
  const isReseller = isActiveStore && Boolean(store?.reseller_enabled);

  async function handleCopyStoreLink() {
    if (!store?.slug) return;
    const origin =
      typeof window !== "undefined" ? window.location.origin : "https://app.ebrystore.my.id";
    const url = `${origin}/toko/${store.slug}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setSharedStoreOnce(true);
      toast.success("Link etalase toko berhasil disalin.");
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      toast.error("Gagal menyalin link. Salin langsung dari halaman etalase.");
    }
  }

  const counts = monitoringQ.data?.counts;
  const recentOrders = (monitoringQ.data?.items ?? []).slice(0, 4);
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
      label: "Pesanan jasa",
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
      label: "Menunggu konfirmasi",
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

  const visibleTrend = s.trend.slice(-rangeDays);
  const rangeTotal = visibleTrend.reduce((sum, d) => sum + d.total, 0);
  const activeSaleDays = visibleTrend.filter((d) => d.total > 0).length;
  const peakDay = visibleTrend.reduce<{ date: string; total: number } | null>((best, d) => {
    if (d.total <= 0) return best;
    if (!best || d.total > best.total) return d;
    return best;
  }, null);
  const recent7dTotal = s.trend.slice(-7).reduce((sum, d) => sum + d.total, 0);
  const todayRevenue = s.trend[s.trend.length - 1]?.total ?? 0;
  const catalogRatio =
    s.productTotal > 0 ? Math.min(100, Math.round((s.productPublished / s.productTotal) * 100)) : 0;

  const formatMoney = (amount: number) => (hideBalance ? "Rp ••••••" : formatRupiah(amount));

  const statusNarrative =
    urgentTotal > 0
      ? `Ada ${urgentTotal} hal yang menunggu tindakan Anda hari ini.`
      : todayRevenue > 0
        ? `Hari ini sudah ada ${formatMoney(todayRevenue)} pendapatan dilepas ke saldo toko.`
        : s.productPublished === 0
          ? "Toko aktif. Tambahkan produk pertama Anda agar etalase mulai menerima pesanan."
          : "Semua antrean terkendali. Etalase toko siap melayani pembeli hari ini.";

  const readinessSteps: ReadinessStep[] = [
    {
      id: "profile",
      title: "Profil & logo toko",
      detail: "Logo dan deskripsi jelas meningkatkan kepercayaan pembeli.",
      done: Boolean(store?.logo_url && store?.description),
      to: "/seller/pengaturan",
      actionLabel: "Lengkapi",
    },
    {
      id: "product",
      title: "Produk pertama tayang",
      detail: isReseller
        ? "Tambahkan produk manual atau impor dari katalog reseller."
        : "Unggah produk digital dan ajukan moderasi agar tampil di etalase.",
      done: s.productPublished > 0,
      to: isReseller ? "/seller/produk/reseller" : "/seller/produk/baru",
      actionLabel: "Tambah",
    },
    {
      id: "share",
      title: "Bagikan link etalase",
      detail: "Salin tautan toko lalu bagikan ke WhatsApp, Instagram, atau bio.",
      done: sharedStoreOnce || s.soldCount > 0,
      onClick: () => void handleCopyStoreLink(),
      actionLabel: copiedLink ? "Tersalin" : "Salin link",
    },
    {
      id: "sale",
      title: "Pesanan pertama selesai",
      detail: "Dana otomatis masuk ke saldo siap tarik setelah pembeli konfirmasi.",
      done: s.soldCount > 0,
      to: "/seller/pesanan",
      actionLabel: "Lihat pesanan",
    },
  ];

  const allReadinessDone = readinessSteps.every((step) => step.done);
  const isReadinessCollapsed = readinessCollapsed ?? allReadinessDone;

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
    <div className="space-y-5 sm:space-y-6 lg:space-y-7">
      {/* Header ringkas operasional dengan status toko dan utilitas 1 ketukan */}
      <header className="space-y-3.5 border-b border-border/75 pb-4 sm:pb-5">
        <div className="flex flex-col gap-3.5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              {isActiveStore ? (
                urgentTotal > 0 ? (
                  <StatusPill value="waiting" kind="raw" label={`${urgentTotal} perlu ditindak`} />
                ) : (
                  <StatusPill value="success" kind="raw" label="Antrean terkendali" />
                )
              ) : null}
              {isReseller ? (
                <span className="inline-flex items-center rounded-full border border-primary/25 bg-primary/[0.08] px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                  Reseller Aktif
                </span>
              ) : null}
            </div>
            <h1 className="seller-heading mt-2 font-display text-[clamp(1.35rem,1.15rem+0.8vw,1.9rem)] font-semibold leading-tight tracking-[-0.03em] text-foreground">
              {store?.name ? `Dashboard ${store.name}` : "Ringkasan Toko"}
            </h1>
            <p className="seller-prose mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground sm:text-sm">
              {statusNarrative}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isActiveStore && store?.slug ? (
              <button
                type="button"
                onClick={() => void handleCopyStoreLink()}
                className="ios-press inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-border/80 bg-card px-3.5 text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-none"
              >
                {copiedLink ? (
                  <Check className="size-3.5 text-success" aria-hidden="true" />
                ) : (
                  <Copy className="size-3.5 text-muted-foreground" aria-hidden="true" />
                )}
                <span>{copiedLink ? "Link tersalin" : "Salin link toko"}</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => void handleRefreshAll()}
              disabled={refreshing}
              aria-label="Segarkan data ringkasan toko"
              title="Segarkan data"
              className="ios-press inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-border/80 bg-card px-3 text-xs font-semibold text-muted-foreground transition-colors hover:bg-surface hover:text-foreground disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RefreshCw
                className={cn("size-4", refreshing && "animate-spin motion-reduce:animate-none")}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">Segarkan</span>
            </button>

            {isActiveStore ? (
              <div className="hidden items-center gap-2 lg:flex">
                {isReseller ? (
                  <Button asChild variant="outline" className="ios-press min-h-11 rounded-xl">
                    <Link to="/seller/produk/reseller">
                      <Repeat className="size-4 text-primary" aria-hidden="true" />
                      Produk otomatis
                    </Link>
                  </Button>
                ) : null}
                <Button asChild className="ios-press min-h-11 rounded-xl">
                  <Link to="/seller/produk/baru">
                    <PackagePlus className="size-4" aria-hidden="true" />
                    Tambah produk
                  </Link>
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      {/* Kartu Saldo Utama (Band Horisontal Penuh) + 3 Metrik Sekunder Subgrid Proporsional */}
      <section aria-label="Ringkasan keuangan dan katalog" className="space-y-3 sm:space-y-4">
        {/* Balance Vault: kontras tinggi (> 11:1) di mode terang maupun gelap */}
        <article className="seller-vault-surface seller-vault-layout min-w-0 rounded-2xl border border-sidebar-border/80 p-4 shadow-xs sm:p-6">
          <div className="min-w-0 space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.09em] text-sidebar-foreground/80">
                <Wallet className="size-3.5 shrink-0" aria-hidden="true" />
                Saldo siap tarik
              </p>
              <button
                type="button"
                onClick={toggleHideBalance}
                aria-pressed={hideBalance}
                aria-label={hideBalance ? "Tampilkan nominal saldo" : "Sembunyikan nominal saldo"}
                title={hideBalance ? "Tampilkan saldo" : "Sembunyikan saldo"}
                className="ios-press seller-touch-target grid size-11 shrink-0 place-items-center rounded-xl border border-white/15 bg-white/10 text-sidebar-foreground transition-colors hover:bg-white/18 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring sm:size-9"
              >
                {hideBalance ? (
                  <EyeOff className="size-4" aria-hidden="true" />
                ) : (
                  <Eye className="size-4" aria-hidden="true" />
                )}
              </button>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:gap-x-5 sm:gap-y-2.5">
              <p className="break-words font-display text-[clamp(1.75rem,1.4rem+1.1vw,2.35rem)] font-semibold leading-none tracking-[-0.03em] tabular-nums text-sidebar-foreground">
                {formatMoney(s.balance)}
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/14 bg-white/10 px-2.5 py-1 text-xs tabular-nums text-sidebar-foreground/90">
                  <span className="text-sidebar-foreground/75">Ditahan</span>
                  <strong className="font-semibold text-sidebar-foreground">
                    {formatMoney(s.held)}
                  </strong>
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/14 bg-white/10 px-2.5 py-1 text-xs tabular-nums text-sidebar-foreground/90">
                  <span className="text-sidebar-foreground/75">Refund</span>
                  <strong className="font-semibold text-sidebar-foreground">
                    {formatMoney(s.reserved)}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to="/seller/keuangan"
              className="ios-press inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-sidebar-foreground px-4 text-xs font-semibold text-sidebar transition-opacity hover:opacity-92 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring sm:flex-none sm:px-5"
            >
              Tarik saldo
              <ArrowUpRight className="size-4" aria-hidden="true" />
            </Link>
            {isActiveStore && store?.slug ? (
              <Link
                to="/toko/$slug"
                params={{ slug: store.slug }}
                className="ios-press inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/18 bg-white/10 px-3.5 text-xs font-semibold text-sidebar-foreground transition-colors hover:bg-white/18 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring sm:flex-none sm:px-4"
              >
                Lihat etalase
                <ExternalLink className="size-3.5" aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        </article>

        {/* 3 kartu metrik sekunder: lebar lega, sejajar subgrid, tanpa ruang kosong berlebihan */}
        <div className="seller-metrics-row">
          <article className="seller-metric-card-wrap flex min-w-0 flex-col justify-between gap-2.5 rounded-2xl border border-border/80 bg-card p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-success/12 text-success">
                  <ShoppingBag className="size-4" aria-hidden="true" />
                </span>
                <p className="truncate text-xs font-medium text-muted-foreground sm:text-[13px]">
                  Pendapatan dilepas
                </p>
              </div>
              {recent7dTotal > 0 ? (
                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-success/12 px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-foreground">
                  <TrendingUp className="size-3 text-success" aria-hidden="true" />
                  7H aktif
                </span>
              ) : null}
            </div>
            <p className="break-words font-display text-lg font-semibold leading-tight tracking-tight tabular-nums text-foreground sm:text-2xl">
              {formatMoney(s.salesTotal)}
            </p>
            <p className="self-end text-[11.5px] leading-snug text-muted-foreground tabular-nums sm:text-xs">
              {recent7dTotal > 0
                ? `7 hari terakhir: ${formatMoney(recent7dTotal)}`
                : `${s.soldCount.toLocaleString("id-ID")} transaksi terjual`}
            </p>
          </article>

          <Link
            to="/seller/produk"
            className="seller-interactive-card seller-metric-card-wrap group flex min-w-0 flex-col justify-between gap-2.5 rounded-2xl border border-border/80 bg-card p-4 sm:p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <article className="contents">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                    <Package className="size-4" aria-hidden="true" />
                  </span>
                  <p className="truncate text-xs font-medium text-muted-foreground sm:text-[13px]">
                    Katalog aktif
                  </p>
                </div>
                <ArrowUpRight
                  className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </div>
              <p className="font-display text-lg font-semibold leading-tight tracking-tight tabular-nums text-foreground sm:text-2xl">
                {s.productPublished}
                <span className="text-sm font-normal text-muted-foreground sm:text-base">
                  {" "}
                  / {s.productTotal}
                </span>
              </p>
              <div className="space-y-1.5 self-end">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none"
                    style={{ width: `${catalogRatio}%` }}
                  />
                </div>
                <p className="text-[11.5px] leading-snug text-muted-foreground sm:text-xs">
                  {s.productPending > 0
                    ? `${s.productPending} menunggu moderasi`
                    : s.productTotal > 0
                      ? `${catalogRatio}% tayang di etalase`
                      : "Belum ada produk"}
                </p>
              </div>
            </article>
          </Link>

          <Link
            to="/seller/performa"
            className="seller-interactive-card seller-metric-wide-mobile seller-metric-card-wrap group flex min-w-0 flex-col justify-between gap-2.5 rounded-2xl border border-border/80 bg-card p-4 sm:p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <article className="contents">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-warning/20 text-warning-foreground dark:text-warning">
                    <Star className="size-4 fill-current" aria-hidden="true" />
                  </span>
                  <p className="truncate text-xs font-medium text-muted-foreground sm:text-[13px]">
                    Reputasi toko
                  </p>
                </div>
                <ArrowUpRight
                  className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </div>
              <p className="font-display text-lg font-semibold leading-tight tracking-tight tabular-nums text-foreground sm:text-2xl">
                {s.ratingCount > 0 ? `${s.rating} / 5` : "Belum ada"}
              </p>
              <div className="flex flex-wrap items-center gap-2 self-end">
                <span className="flex shrink-0 items-center gap-0.5" aria-hidden="true">
                  {[1, 2, 3, 4, 5].map((starIdx) => (
                    <Star
                      key={starIdx}
                      className={cn(
                        "size-3.5",
                        s.ratingCount > 0 && starIdx <= Math.round(s.rating)
                          ? "fill-warning text-warning"
                          : "text-muted-foreground/30",
                      )}
                    />
                  ))}
                </span>
                <span className="text-[11.5px] leading-snug text-muted-foreground sm:text-xs">
                  {s.ratingCount > 0
                    ? `${s.ratingCount.toLocaleString("id-ID")} ulasan`
                    : "Menunggu ulasan"}
                </span>
              </div>
            </article>
          </Link>
        </div>
      </section>

      {/* Aksi cepat utama khusus mobile & tablet (< lg) agar tambah produk langsung terjangkau */}
      {isActiveStore ? (
        <div className="grid grid-cols-2 gap-2.5 lg:hidden">
          <Link
            to="/seller/produk/baru"
            className="ios-press flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-xs hover:opacity-92 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-12 sm:text-sm"
          >
            <PackagePlus className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">Tambah produk</span>
          </Link>
          {isReseller ? (
            <Link
              to="/seller/produk/reseller"
              className="ios-press flex min-h-11 items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/[0.06] px-3.5 text-xs font-semibold text-foreground hover:bg-primary/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-12 sm:text-sm"
            >
              <Repeat className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="truncate">Produk otomatis</span>
            </Link>
          ) : (
            <Link
              to="/seller/pesanan"
              className="ios-press flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border/90 bg-card px-3.5 text-xs font-semibold text-foreground hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-12 sm:text-sm"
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

      {/* Checklist progres interaktif (tersembunyi rapi begitu 100% lengkap) */}
      {isActiveStore ? (
        <StoreReadinessCard
          steps={readinessSteps}
          collapsed={isReadinessCollapsed}
          onToggle={() => setReadinessCollapsed(!isReadinessCollapsed)}
        />
      ) : null}

      <OperationalQueue items={todos} urgentTotal={urgentTotal} />

      <div className="seller-lower-split">
        <div className="min-w-0 space-y-5 sm:space-y-6">
          {/* Grafik interaktif dengan pengalih rentang 7H / 14H / 30H */}
          <section
            aria-labelledby="tren-heading"
            className="min-w-0 rounded-2xl border border-border/80 bg-card p-4 sm:p-5"
          >
            <div className="flex flex-col gap-3 border-b border-border/75 pb-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 flex-1">
                <h2
                  id="tren-heading"
                  className="seller-heading flex items-center gap-2 font-display text-sm font-semibold tracking-tight text-foreground sm:text-base"
                >
                  <BarChart3 className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>Tren pendapatan dilepas</span>
                </h2>
                <p className="seller-prose mt-1 text-xs leading-relaxed text-muted-foreground">
                  Pantau pergerakan saldo penjualan bersih yang sudah diterima pembeli.
                </p>
              </div>

              <div
                role="group"
                aria-label="Rentang grafik pendapatan"
                className="inline-flex shrink-0 self-start rounded-xl border border-border/80 bg-surface/75 p-0.5"
              >
                {RANGE_OPTIONS.map((opt) => {
                  const selected = rangeDays === opt.days;
                  return (
                    <button
                      key={opt.days}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setRangeDays(opt.days)}
                      className={cn(
                        "seller-touch-target relative min-h-11 rounded-[10px] px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9",
                        selected ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {selected ? (
                        reduced ? (
                          <span
                            aria-hidden="true"
                            className="absolute inset-0 rounded-[10px] bg-card shadow-xs"
                          />
                        ) : (
                          <motion.span
                            layoutId="seller-trend-range-pill"
                            aria-hidden="true"
                            transition={{ type: "spring", stiffness: 450, damping: 34 }}
                            className="absolute inset-0 rounded-[10px] bg-card shadow-xs"
                          />
                        )
                      ) : null}
                      <span className="relative z-10">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              <div className="rounded-xl bg-surface/65 px-3.5 py-2.5">
                <p className="text-[11px] font-medium text-muted-foreground">
                  Total {rangeDays} hari
                </p>
                <p className="mt-0.5 font-display text-base font-semibold tabular-nums text-foreground">
                  {formatMoney(rangeTotal)}
                </p>
              </div>
              <div className="rounded-xl bg-surface/65 px-3.5 py-2.5">
                <p className="text-[11px] font-medium text-muted-foreground">Hari bertransaksi</p>
                <p className="mt-0.5 font-display text-base font-semibold tabular-nums text-foreground">
                  {activeSaleDays} / {rangeDays} hari
                </p>
              </div>
              <div className="col-span-2 rounded-xl bg-surface/65 px-3.5 py-2.5 sm:col-span-1">
                <p className="text-[11px] font-medium text-muted-foreground">Hari tertinggi</p>
                <p className="mt-0.5 truncate font-display text-base font-semibold tabular-nums text-foreground">
                  {peakDay
                    ? `${formatMoney(peakDay.total)} (${shortDayLabel(peakDay.date)})`
                    : "Belum ada"}
                </p>
              </div>
            </div>

            <div className="pt-4">
              <TrendChart data={visibleTrend} masked={hideBalance} />
              {rangeTotal === 0 ? (
                <p className="mt-3 border-t border-border/70 pt-3 text-xs text-muted-foreground">
                  Belum ada dana dilepas dalam {rangeDays} hari terakhir. Penjualan yang
                  dikonfirmasi pembeli akan tampil di grafik ini.
                </p>
              ) : null}
            </div>
          </section>

          {/* Feed live aktivitas pesanan terbaru */}
          <section
            aria-labelledby="activity-heading"
            className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5"
          >
            <div className="flex items-center justify-between gap-3 border-b border-border/75 pb-3.5">
              <div className="min-w-0">
                <h2
                  id="activity-heading"
                  className="seller-heading font-display text-sm font-semibold tracking-tight text-foreground sm:text-base"
                >
                  Aktivitas pesanan terbaru
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Pesanan yang sedang menunggu pengiriman, konfirmasi, atau peninjauan.
                </p>
              </div>
              <Link
                to="/seller/pesanan"
                className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold text-primary transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Semua pesanan
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>

            {recentOrders.length === 0 ? (
              <div className="mt-4 flex flex-col items-start justify-between gap-3 rounded-xl bg-surface/55 p-4 sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">
                    Belum ada antrean pesanan aktif
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Bagikan tautan etalase toko Anda agar pembeli lebih mudah menemukan produk Anda.
                  </p>
                </div>
                {isActiveStore && store?.slug ? (
                  <button
                    type="button"
                    onClick={() => void handleCopyStoreLink()}
                    className="ios-press inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:opacity-92 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Share2 className="size-3.5" aria-hidden="true" />
                    {copiedLink ? "Link tersalin" : "Bagikan toko"}
                  </button>
                ) : null}
              </div>
            ) : (
              <ul className="mt-2 divide-y divide-border/70">
                {recentOrders.map((order) => {
                  const meta = QUEUE_META[order.queue] ?? QUEUE_META.other;
                  const firstItem = order.items[0]?.name ?? "Produk digital";
                  const extraCount = Math.max(0, order.items.length - 1);
                  const orderTotal = order.funds.reduce(
                    (sum, f) => sum + Number(f.item_total ?? 0),
                    0,
                  );
                  return (
                    <li key={order.order_id}>
                      <Link
                        to="/seller/pesanan"
                        className="group flex min-h-14 items-center justify-between gap-3 py-3 transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-foreground">
                              {order.order_number}
                            </span>
                            <StatusPill value={meta.tone} kind="raw" label={meta.label} />
                          </div>
                          <p className="mt-1 truncate text-xs text-muted-foreground">
                            {firstItem}
                            {extraCount > 0 ? ` (+${extraCount} item)` : ""}
                            {order.waiting_since ? ` · ${formatRelativeAgo(order.waiting_since)}` : ""}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="text-xs font-semibold tabular-nums text-foreground">
                            {formatMoney(orderTotal)}
                          </p>
                          <span className="mt-0.5 inline-flex items-center gap-0.5 text-[11px] font-medium text-muted-foreground group-hover:text-primary">
                            Proses
                            <ArrowUpRight className="size-3" aria-hidden="true" />
                          </span>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <div className="space-y-5 sm:space-y-6">
          <section
            aria-labelledby="aksi-heading"
            className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5"
          >
            <h2
              id="aksi-heading"
              className="seller-heading border-b border-border/75 pb-3 font-display text-sm font-semibold tracking-tight text-foreground sm:text-base"
            >
              Aksi cepat
            </h2>
            <ul className="divide-y divide-border/70">
              {quickActions.map((a) => (
                <li key={a.label}>
                  <Link
                    to={a.to}
                    className="ios-press group flex min-h-13 items-center justify-between gap-3 py-2.5 text-left transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface text-muted-foreground transition-colors group-hover:bg-primary/10 group-hover:text-primary">
                        <a.icon className="size-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold leading-snug text-foreground group-hover:text-primary">
                          <span className="truncate">{a.label}</span>
                          {a.badge ? (
                            <span className="rounded-md bg-primary/[0.09] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-primary">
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
              className="seller-heading flex items-center gap-2 border-b border-border/75 pb-3 font-display text-sm font-semibold tracking-tight text-foreground sm:text-base"
            >
              <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span>Dana &amp; katalog</span>
            </h2>
            <dl className="divide-y divide-border/70 text-sm">
              {[
                ["Ditahan (menunggu penerimaan)", formatMoney(s.held)],
                ["Cadangan refund", formatMoney(s.reserved)],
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
            <div className="mt-3 border-t border-border/75 pt-3">
              <Link
                to="/seller/keuangan"
                className="ios-press group inline-flex min-h-11 w-full items-center justify-between rounded-xl px-2 text-sm font-semibold text-primary transition-colors hover:bg-surface/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
