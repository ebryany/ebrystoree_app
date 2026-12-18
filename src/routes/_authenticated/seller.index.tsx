import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { motion, useReducedMotion } from "motion/react";
import { toast } from "sonner";

import { ErrorState } from "@/components/ebry/states";
import { StatusPill } from "@/components/ebry/status";
import {
  MetaArrowUpRightIcon,
  MetaBriefcaseIcon,
  MetaCaretDownIcon,
  MetaChartBarIcon,
  MetaChatIcon,
  MetaCheckCircleIcon,
  MetaCheckIcon,
  MetaCircleIcon,
  MetaCopyIcon,
  MetaEyeIcon,
  MetaEyeSlashIcon,
  MetaFileTextIcon,
  MetaPackageIcon,
  MetaPlusIcon,
  MetaReceiptIcon,
  MetaRefreshIcon,
  MetaRepostIcon,
  MetaShareIcon,
  MetaShieldIcon,
  MetaShopIcon,
  MetaStarIcon,
  MetaTimeIcon,
  MetaTrendUpIcon,
  MetaUndoIcon,
  MetaWalletIcon,
  MetaWarningTriangleIcon,
  type MetaIconComponent,
} from "@/components/icons/meta-icons";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { useSession } from "@/hooks/use-session";
import { formatRupiah } from "@/lib/format";
import { listSellerInquiries } from "@/lib/inquiries.functions";
import { listMyServiceOrders } from "@/lib/marketplace-service.functions";
import { listOrderMonitoring, type OrderMonitoring } from "@/lib/order-monitoring.functions";
import { countServiceOrders } from "@/lib/seller-service-order-ui";
import { getMyInventorySummary, getMyStore, getSellerSummary } from "@/lib/seller.functions";
import { cn } from "@/lib/utils";

const LazySellerTrendChart = lazy(() => import("@/components/seller/seller-trend-chart"));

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
      <div className="space-y-2.5 border-b border-border pb-4 sm:pb-5">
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
      <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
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
  icon: MetaIconComponent;
  to: string;
  /** Angka > 0 menandakan antrean kerja yang perlu segera ditindak seller. */
  urgent?: boolean;
};

type QuickActionItem = {
  label: string;
  hint: string;
  icon: MetaIconComponent;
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
      className="rounded-2xl border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="todo-heading"
              className="seller-heading font-display text-sm font-semibold tracking-[-0.02em] text-foreground sm:text-base"
            >
              Yang perlu dikerjakan
            </h2>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums",
                urgentTotal > 0
                  ? "bg-destructive/10 text-destructive"
                  : "bg-[var(--precision-lime-soft)] text-[var(--precision-lime-text)]",
              )}
            >
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  urgentTotal > 0 ? "bg-destructive" : "bg-[var(--precision-lime-text)]",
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
          className="inline-flex rounded-full border border-border bg-surface p-0.5"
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
                  "ios-press seller-touch-target min-h-11 rounded-full px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8",
                  selected
                    ? "bg-card text-foreground ring-1 ring-border"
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
        <div className="mt-4 flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-surface/60 px-4 py-6 text-center">
          <span className="grid size-10 place-items-center rounded-full bg-[var(--precision-lime-soft)] text-[var(--precision-lime-text)]">
            <MetaCheckCircleIcon active className="size-5" aria-hidden="true" />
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
                    "seller-interactive-card group flex h-full min-h-[86px] flex-col justify-between gap-2.5 rounded-xl border p-3.5 sm:px-4 sm:py-3.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "border-destructive/35 bg-destructive/[0.04] hover:border-destructive/55"
                      : "border-border bg-background hover:bg-surface/60",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        "grid size-8 shrink-0 place-items-center rounded-lg border transition-colors",
                        active
                          ? "border-destructive/25 bg-destructive/12 text-destructive"
                          : "border-border bg-card text-muted-foreground group-hover:text-foreground",
                      )}
                    >
                      <t.icon active={active} className="size-4" aria-hidden="true" />
                    </span>
                    <span
                      className={cn(
                        "font-display text-2xl font-semibold leading-none tracking-[-0.03em] tabular-nums",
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
                    <MetaArrowUpRightIcon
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
      className="rounded-2xl border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="readiness-heading"
              className="seller-heading font-display text-sm font-semibold tracking-[-0.02em] text-foreground sm:text-base"
            >
              {allDone ? "Toko siap berjualan 100%" : "Langkah biar toko makin ramai"}
            </h2>
            <span className="rounded-full bg-[var(--precision-lime-soft)] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--precision-lime-text)]">
              {completedCount}/{steps.length} selesai
            </span>
          </div>
          <div
            className="mt-2.5 h-1.5 w-full max-w-md overflow-hidden rounded-full bg-surface"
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
          className="ios-press seller-touch-target inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-xs font-semibold text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9"
        >
          <span>{collapsed ? "Lihat langkah" : "Sembunyikan"}</span>
          <MetaCaretDownIcon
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
                      step.done
                        ? "bg-[var(--precision-lime-soft)] text-[var(--precision-lime-text)]"
                        : "border border-border bg-card text-muted-foreground",
                    )}
                  >
                    {step.done ? (
                      <MetaCheckIcon className="size-3.5" aria-hidden="true" />
                    ) : (
                      <MetaCircleIcon className="size-3.5" aria-hidden="true" />
                    )}
                  </span>
                  <span
                    className={cn(
                      "text-[11px] font-semibold",
                      step.done ? "text-[var(--precision-lime-text)]" : "text-foreground",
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
              step.done ? "border-border/70 bg-surface/50" : "border-border bg-background",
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
      icon: MetaReceiptIcon,
      to: "/seller/pesanan",
      urgent: true,
    },
    {
      label: "Pesanan jasa",
      value: serviceCounts?.needs_action ?? null,
      icon: MetaFileTextIcon,
      to: "/seller/jasa-pesanan",
      urgent: true,
    },
    {
      label: "Chat belum dijawab",
      value: openChats,
      icon: MetaChatIcon,
      to: "/seller/chat",
      urgent: true,
    },
    {
      label: "Stok habis",
      value: inv?.out_of_stock ?? null,
      icon: MetaWarningTriangleIcon,
      to: "/seller/produk",
      urgent: true,
    },
    {
      label: "Menunggu konfirmasi",
      value: counts?.awaiting_receipt ?? null,
      icon: MetaTimeIcon,
      to: "/seller/pesanan",
    },
    {
      label: "Refund aktif",
      value: counts?.refund_active ?? null,
      icon: MetaUndoIcon,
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
      icon: MetaPlusIcon,
      to: "/seller/produk/baru",
    },
    ...(isReseller
      ? [
          {
            label: "Tambah produk otomatis",
            hint: "Impor katalog siap jual tanpa stok manual",
            icon: MetaRepostIcon,
            to: "/seller/produk/reseller",
            badge: "Reseller",
          },
        ]
      : []),
    {
      label: "Kelola jasa",
      hint: "Buat atau perbarui penawaran jasa",
      icon: MetaBriefcaseIcon,
      to: "/seller/jasa",
    },
    {
      label: "Tarik saldo",
      hint: "Pencairan ke rekening terdaftar",
      icon: MetaWalletIcon,
      to: "/seller/keuangan",
    },
    {
      label: "Performa & ulasan",
      hint: "Pantau rating dan ulasan pembeli",
      icon: MetaStarIcon,
      to: "/seller/performa",
    },
  ];

  return (
    <div className="space-y-5 sm:space-y-6 lg:space-y-7">
      {/* Header komando Dark Precision dengan status toko dan utilitas 1 ketukan */}
      <header className="space-y-3.5 border-b border-border pb-4 sm:pb-5">
        <div className="flex flex-col gap-3.5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              {isActiveStore ? (
                urgentTotal > 0 ? (
                  <StatusPill value="waiting" kind="raw" label={`${urgentTotal} perlu ditindak`} />
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
                    <span
                      className="size-1.5 rounded-full bg-[var(--precision-lime)] ring-1 ring-border"
                      aria-hidden="true"
                    />
                    Antrean terkendali
                  </span>
                )
              ) : null}
              {isReseller ? (
                <span className="inline-flex items-center rounded-full bg-[var(--precision-lime-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--precision-lime-text)]">
                  Reseller Aktif
                </span>
              ) : null}
            </div>
            <h1 className="seller-heading mt-2 font-display text-[clamp(1.4rem,1.15rem+0.85vw,1.95rem)] font-semibold leading-[1.12] tracking-[-0.035em] text-foreground">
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
                className="ios-press inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full border border-border bg-card px-4 text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-none"
              >
                {copiedLink ? (
                  <MetaCheckIcon
                    className="size-3.5 text-[var(--precision-lime-text)]"
                    aria-hidden="true"
                  />
                ) : (
                  <MetaCopyIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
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
              className="ios-press inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-xs font-semibold text-muted-foreground transition-colors hover:bg-surface hover:text-foreground disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <MetaRefreshIcon
                className={cn("size-4", refreshing && "animate-spin motion-reduce:animate-none")}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">Segarkan</span>
            </button>

            {isActiveStore ? (
              <div className="hidden items-center gap-2 lg:flex">
                {isReseller ? (
                  <Button asChild variant="outline" className="ios-press min-h-11 rounded-full px-4">
                    <Link to="/seller/produk/reseller">
                      <MetaRepostIcon
                        className="size-4 text-[var(--precision-lime-text)]"
                        aria-hidden="true"
                      />
                      Produk otomatis
                    </Link>
                  </Button>
                ) : null}
                <Button asChild className="ios-press min-h-11 rounded-full px-5">
                  <Link to="/seller/produk/baru">
                    <MetaPlusIcon className="size-4" aria-hidden="true" />
                    Tambah produk
                  </Link>
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      {/* Obsidian Balance Vault (Titik Fokus Tunggal) + 3 Metrik Sekunder Subgrid */}
      <section aria-label="Ringkasan keuangan dan katalog" className="space-y-3 sm:space-y-4">
        {/* Balance Vault: permukaan obsidian presisi tinggi (> 16:1) dengan CTA Electric Lime */}
        <article className="seller-vault-surface seller-vault-layout min-w-0 rounded-2xl border p-5 sm:p-6">
          <div className="min-w-0 space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.11em] text-white/75">
                <span
                  className="size-2 rounded-full bg-[#C6F432]"
                  aria-hidden="true"
                />
                <MetaWalletIcon active className="size-3.5 shrink-0 text-white/80" aria-hidden="true" />
                Saldo siap tarik
              </p>
              <button
                type="button"
                onClick={toggleHideBalance}
                aria-pressed={hideBalance}
                aria-label={hideBalance ? "Tampilkan nominal saldo" : "Sembunyikan nominal saldo"}
                title={hideBalance ? "Tampilkan saldo" : "Sembunyikan saldo"}
                className="ios-press seller-touch-target grid size-11 shrink-0 place-items-center rounded-full border border-white/15 bg-white/[0.08] text-white transition-colors hover:bg-white/[0.15] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C6F432] sm:size-9"
              >
                {hideBalance ? (
                  <MetaEyeSlashIcon className="size-4" aria-hidden="true" />
                ) : (
                  <MetaEyeIcon className="size-4" aria-hidden="true" />
                )}
              </button>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:gap-x-5 sm:gap-y-2.5">
              <p className="break-words font-display text-[clamp(1.85rem,1.45rem+1.2vw,2.5rem)] font-semibold leading-none tracking-[-0.035em] tabular-nums text-white">
                {formatMoney(s.balance)}
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/14 bg-white/[0.07] px-3 py-1 text-xs tabular-nums text-white/90">
                  <span className="text-white/65">Ditahan</span>
                  <strong className="font-semibold text-white">{formatMoney(s.held)}</strong>
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/14 bg-white/[0.07] px-3 py-1 text-xs tabular-nums text-white/90">
                  <span className="text-white/65">Refund</span>
                  <strong className="font-semibold text-white">{formatMoney(s.reserved)}</strong>
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to="/seller/keuangan"
              className="ios-press inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#C6F432] px-5 text-xs font-semibold text-[#0A0A0B] transition-colors hover:bg-[#B8E622] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:flex-none"
            >
              Tarik saldo
              <MetaArrowUpRightIcon className="size-4" aria-hidden="true" />
            </Link>
            {isActiveStore && store?.slug ? (
              <Link
                to="/toko/$slug"
                params={{ slug: store.slug }}
                className="ios-press inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full border border-white/16 bg-white/[0.06] px-4 text-xs font-semibold text-white transition-colors hover:bg-white/[0.14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C6F432] sm:flex-none"
              >
                Lihat etalase
                <MetaArrowUpRightIcon className="size-3.5" aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        </article>

        {/* 3 kartu metrik sekunder: hairline 1px presisi, sejajar subgrid */}
        <div className="seller-metrics-row">
          <article className="seller-metric-card-wrap flex min-w-0 flex-col justify-between gap-2.5 rounded-2xl border border-border bg-card p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-xl border border-border bg-surface text-foreground">
                  <MetaShopIcon className="size-4" aria-hidden="true" />
                </span>
                <p className="truncate text-xs font-medium text-muted-foreground sm:text-[13px]">
                  Pendapatan dilepas
                </p>
              </div>
              {recent7dTotal > 0 ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--precision-lime-soft)] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[var(--precision-lime-text)]">
                  <MetaTrendUpIcon className="size-3" aria-hidden="true" />
                  7H aktif
                </span>
              ) : null}
            </div>
            <p className="break-words font-display text-lg font-semibold leading-tight tracking-[-0.03em] tabular-nums text-foreground sm:text-2xl">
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
            className="seller-interactive-card seller-metric-card-wrap group flex min-w-0 flex-col justify-between gap-2.5 rounded-2xl border border-border bg-card p-4 sm:p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <article className="contents">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="grid size-8 shrink-0 place-items-center rounded-xl border border-border bg-surface text-foreground">
                    <MetaPackageIcon className="size-4" aria-hidden="true" />
                  </span>
                  <p className="truncate text-xs font-medium text-muted-foreground sm:text-[13px]">
                    Katalog aktif
                  </p>
                </div>
                <MetaArrowUpRightIcon
                  className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </div>
              <p className="font-display text-lg font-semibold leading-tight tracking-[-0.03em] tabular-nums text-foreground sm:text-2xl">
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
            className="seller-interactive-card seller-metric-wide-mobile seller-metric-card-wrap group flex min-w-0 flex-col justify-between gap-2.5 rounded-2xl border border-border bg-card p-4 sm:p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <article className="contents">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="grid size-8 shrink-0 place-items-center rounded-xl border border-border bg-surface text-warning-foreground dark:text-warning">
                    <MetaStarIcon active className="size-4" aria-hidden="true" />
                  </span>
                  <p className="truncate text-xs font-medium text-muted-foreground sm:text-[13px]">
                    Reputasi toko
                  </p>
                </div>
                <MetaArrowUpRightIcon
                  className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </div>
              <p className="font-display text-lg font-semibold leading-tight tracking-[-0.03em] tabular-nums text-foreground sm:text-2xl">
                {s.ratingCount > 0 ? `${s.rating} / 5` : "Belum ada"}
              </p>
              <div className="flex flex-wrap items-center gap-2 self-end">
                <span className="flex shrink-0 items-center gap-0.5" aria-hidden="true">
                  {[1, 2, 3, 4, 5].map((starIdx) => (
                    <MetaStarIcon
                      key={starIdx}
                      active={s.ratingCount > 0 && starIdx <= Math.round(s.rating)}
                      className={cn(
                        "size-3.5",
                        s.ratingCount > 0 && starIdx <= Math.round(s.rating)
                          ? "text-warning"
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
            className="ios-press flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-12 sm:text-sm"
          >
            <MetaPlusIcon className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">Tambah produk</span>
          </Link>
          {isReseller ? (
            <Link
              to="/seller/produk/reseller"
              className="ios-press flex min-h-11 items-center justify-center gap-2 rounded-full border border-border bg-card px-4 text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-12 sm:text-sm"
            >
              <MetaRepostIcon
                className="size-4 shrink-0 text-[var(--precision-lime-text)]"
                aria-hidden="true"
              />
              <span className="truncate">Produk otomatis</span>
            </Link>
          ) : (
            <Link
              to="/seller/pesanan"
              className="ios-press flex min-h-11 items-center justify-center gap-2 rounded-full border border-border bg-card px-4 text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-12 sm:text-sm"
            >
              <MetaReceiptIcon
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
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
            className="min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5"
          >
            <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 flex-1">
                <h2
                  id="tren-heading"
                  className="seller-heading flex items-center gap-2 font-display text-sm font-semibold tracking-[-0.02em] text-foreground sm:text-base"
                >
                  <MetaChartBarIcon
                    active
                    className="size-4 shrink-0 text-foreground dark:text-primary"
                    aria-hidden="true"
                  />
                  <span>Tren pendapatan dilepas</span>
                </h2>
                <p className="seller-prose mt-1 text-xs leading-relaxed text-muted-foreground">
                  Pantau pergerakan saldo penjualan bersih yang sudah diterima pembeli.
                </p>
              </div>

              <div
                role="group"
                aria-label="Rentang grafik pendapatan"
                className="inline-flex shrink-0 self-start rounded-full border border-border bg-surface p-0.5"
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
                        "seller-touch-target relative min-h-11 rounded-full px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8",
                        selected ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {selected ? (
                        reduced ? (
                          <span
                            aria-hidden="true"
                            className="absolute inset-0 rounded-full bg-card ring-1 ring-border"
                          />
                        ) : (
                          <motion.span
                            layoutId="seller-trend-range-pill"
                            aria-hidden="true"
                            transition={{ type: "spring", stiffness: 450, damping: 34 }}
                            className="absolute inset-0 rounded-full bg-card ring-1 ring-border"
                          />
                        )
                      ) : null}
                      <span className="relative z-10">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-3">
              <div className="bg-surface/70 px-3.5 py-2.5">
                <p className="text-[11px] font-medium text-muted-foreground">
                  Total {rangeDays} hari
                </p>
                <p className="mt-0.5 font-display text-base font-semibold tabular-nums text-foreground">
                  {formatMoney(rangeTotal)}
                </p>
              </div>
              <div className="bg-surface/70 px-3.5 py-2.5">
                <p className="text-[11px] font-medium text-muted-foreground">Hari bertransaksi</p>
                <p className="mt-0.5 font-display text-base font-semibold tabular-nums text-foreground">
                  {activeSaleDays} / {rangeDays} hari
                </p>
              </div>
              <div className="col-span-2 bg-surface/70 px-3.5 py-2.5 sm:col-span-1">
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
                <p className="mt-3 border-t border-border pt-3 text-xs text-muted-foreground">
                  Belum ada dana dilepas dalam {rangeDays} hari terakhir. Penjualan yang
                  dikonfirmasi pembeli akan tampil di grafik ini.
                </p>
              ) : null}
            </div>
          </section>

          {/* Feed live aktivitas pesanan terbaru */}
          <section
            aria-labelledby="activity-heading"
            className="rounded-2xl border border-border bg-card p-4 sm:p-5"
          >
            <div className="flex items-center justify-between gap-3 border-b border-border pb-3.5">
              <div className="min-w-0">
                <h2
                  id="activity-heading"
                  className="seller-heading font-display text-sm font-semibold tracking-[-0.02em] text-foreground sm:text-base"
                >
                  Aktivitas pesanan terbaru
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Pesanan yang sedang menunggu pengiriman, konfirmasi, atau peninjauan.
                </p>
              </div>
              <Link
                to="/seller/pesanan"
                className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Semua pesanan
                <MetaArrowUpRightIcon className="size-3.5" aria-hidden="true" />
              </Link>
            </div>

            {recentOrders.length === 0 ? (
              <div className="mt-4 flex flex-col items-start justify-between gap-3 rounded-xl border border-border bg-surface/60 p-4 sm:flex-row sm:items-center">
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
                    className="ios-press inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <MetaShareIcon className="size-3.5" aria-hidden="true" />
                    {copiedLink ? "Link tersalin" : "Bagikan toko"}
                  </button>
                ) : null}
              </div>
            ) : (
              <ul className="mt-2 divide-y divide-border">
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
                        className="group flex min-h-14 items-center justify-between gap-3 py-3 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                          <span className="mt-0.5 inline-flex items-center gap-0.5 text-[11px] font-medium text-muted-foreground group-hover:text-foreground">
                            Proses
                            <MetaArrowUpRightIcon className="size-3" aria-hidden="true" />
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
            className="rounded-2xl border border-border bg-card p-4 sm:p-5"
          >
            <h2
              id="aksi-heading"
              className="seller-heading border-b border-border pb-3 font-display text-sm font-semibold tracking-[-0.02em] text-foreground sm:text-base"
            >
              Aksi cepat
            </h2>
            <ul className="divide-y divide-border">
              {quickActions.map((a) => (
                <li key={a.label}>
                  <Link
                    to={a.to}
                    className="ios-press group flex min-h-13 items-center justify-between gap-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-border bg-surface text-muted-foreground transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                        <a.icon className="size-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold leading-snug text-foreground">
                          <span className="truncate">{a.label}</span>
                          {a.badge ? (
                            <span className="rounded-full bg-[var(--precision-lime-soft)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--precision-lime-text)]">
                              {a.badge}
                            </span>
                          ) : null}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">{a.hint}</p>
                      </div>
                    </div>
                    <MetaArrowUpRightIcon
                      className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none"
                      aria-hidden="true"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          <section
            aria-labelledby="dana-heading"
            className="rounded-2xl border border-border bg-card p-4 sm:p-5"
          >
            <h2
              id="dana-heading"
              className="seller-heading flex items-center gap-2 border-b border-border pb-3 font-display text-sm font-semibold tracking-[-0.02em] text-foreground sm:text-base"
            >
              <MetaShieldIcon
                active
                className="size-4 shrink-0 text-foreground dark:text-primary"
                aria-hidden="true"
              />
              <span>Dana &amp; katalog</span>
            </h2>
            <dl className="divide-y divide-border text-sm">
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
            <div className="mt-3 border-t border-border pt-3">
              <Link
                to="/seller/keuangan"
                className="ios-press group inline-flex min-h-11 w-full items-center justify-between rounded-xl px-2 text-sm font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Buka saldo &amp; penarikan
                <MetaArrowUpRightIcon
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
