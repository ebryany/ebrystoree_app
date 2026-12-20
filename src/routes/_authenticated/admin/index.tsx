import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowUpRight,
  BarChart3,
  Bot,
  ChevronRight,
  ExternalLink,
  Megaphone,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Users,
} from "@/components/icons/lucide-compat";

import { AdminError, AdminLoading, ForbiddenState, useAccess } from "@/components/admin/admin-ui";
import { StatusBadge, formatDateTime } from "@/components/admin/tx-ui";
import { RevenueTrendChart } from "@/components/admin/report-charts";
import { OrderMonitoringList } from "@/components/ebry/order-monitoring";
import { usePortalSwitch } from "@/components/security/portal-switcher";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getAdminOverview } from "@/lib/admin.functions";
import { getTransactionReport, listOrders } from "@/lib/admin-transaction.functions";
import { formatRupiah } from "@/lib/format";
import type { InternalPortalKind } from "@/lib/portal-domains";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/")({
  head: () => ({
    meta: [
      { title: "Dashboard Operasional | Admin OS Ebrystore" },
      {
        name: "description",
        content:
          "Pantau antrean tindakan, arus transaksi, kesehatan layanan, dan operasional marketplace Ebrystore.",
      },
    ],
  }),
  component: AdminOverview,
});

type HealthStatus = "ok" | "warn" | "error" | "muted";

type AdminRecentOrder = {
  id: string;
  order_number: string;
  status: string;
  total: number | string;
  created_at: string;
  customer?: { full_name?: string | null; email?: string | null } | null;
};

const HEALTH_STYLE: Record<HealthStatus, { dot: string; text: string }> = {
  ok: { dot: "bg-success", text: "text-foreground" },
  warn: { dot: "bg-warning", text: "text-warning-foreground dark:text-warning" },
  error: { dot: "bg-destructive", text: "text-destructive" },
  muted: { dot: "bg-muted-foreground/50", text: "text-muted-foreground" },
};

const ACTION_LABELS: Record<string, string> = {
  "order.status_change": "Perubahan status pesanan",
  "order.cancel": "Pembatalan pesanan",
  "payment.verify": "Verifikasi pembayaran",
  "payment.reject": "Penolakan pembayaran",
  "refund.approve": "Persetujuan refund",
  "refund.reject": "Penolakan refund",
  "refund.complete": "Penyelesaian refund",
  "payout.approve": "Persetujuan pencairan",
  "payout.complete": "Pencairan selesai",
  "payout.reject": "Penolakan pencairan",
  "settings.update": "Pembaruan pengaturan",
  "article.create": "Artikel baru dibuat",
  "article.update": "Artikel diperbarui",
  "article.status": "Status artikel diubah",
  "article.delete": "Artikel dihapus",
  "product.create": "Produk ditambahkan",
  "product.update": "Produk diperbarui",
  "product.moderate": "Moderasi produk seller",
  "service.moderate": "Moderasi jasa seller",
  "store.approve": "Persetujuan toko seller",
  "store.suspend": "Penangguhan toko seller",
  "user.role_update": "Perubahan peran pengguna",
  "notification.broadcast": "Kirim notifikasi pengguna",
};

const ENTITY_LABELS: Record<string, string> = {
  orders: "Pesanan",
  payments: "Pembayaran",
  refunds: "Refund",
  withdrawals: "Pencairan",
  stores: "Toko",
  digital_products: "Produk digital",
  marketplace_services: "Jasa seller",
  services: "Layanan",
  articles: "Artikel",
  system_settings: "Pengaturan",
  profiles: "Pengguna",
  user_roles: "Hak akses",
  notifications: "Notifikasi",
  credit_topups: "Top up saldo",
};

function formatAuditAction(action: string): string {
  const mapped = ACTION_LABELS[action];
  if (mapped) return mapped;
  return action.replace(/[._-]+/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatAuditEntity(entity: string): string {
  return ENTITY_LABELS[entity] ?? entity.replace(/_/g, " ");
}

function Panel({
  id,
  title,
  description,
  action,
  children,
  flush = false,
}: {
  id?: string;
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  flush?: boolean;
}) {
  return (
    <section aria-labelledby={id} className="admin-saas-card min-w-0 overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border/80 px-5 py-4">
        <div className="min-w-0">
          <h2 id={id} className="font-display text-[15px] font-bold tracking-tight text-foreground">
            {title}
          </h2>
          {description ? (
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {action}
      </header>
      <div className={flush ? undefined : "p-5"}>{children}</div>
    </section>
  );
}

function PanelLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="inline-flex min-h-10 items-center gap-0.5 rounded-xl px-2.5 text-xs font-semibold text-primary underline-offset-4 transition-colors hover:bg-surface-selected hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span>{children}</span>
      <ChevronRight className="size-3.5" aria-hidden="true" />
    </Link>
  );
}

function relativeTime(iso: string, now: number) {
  const diff = Math.max(0, now - new Date(iso).getTime());
  const m = Math.floor(diff / 60_000);
  if (m < 1) return "baru saja";
  if (m < 60) return `${m} mnt lalu`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} jam lalu`;
  const d = Math.floor(h / 24);
  return d < 7 ? `${d} hari lalu` : formatDateTime(iso);
}

function formatClockWib(ts: number): string {
  return new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ts));
}

function AdminOverview() {
  const access = useAccess();
  const { switchPortal, switchingTo } = usePortalSwitch();
  const can = (permission: string) =>
    access.isSuperAdmin || access.permissions.includes(permission);
  const [days, setDays] = useState(30);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const fetchOverview = useServerFn(getAdminOverview);
  const fetchReport = useServerFn(getTransactionReport);
  const fetchOrders = useServerFn(listOrders);

  useEffect(() => {
    setNowMs(Date.now());
  }, []);

  const overviewQ = useQuery({ queryKey: ["admin-overview"], queryFn: () => fetchOverview({}) });
  const reportQ = useQuery({
    queryKey: ["admin-dashboard-report", days],
    queryFn: () => fetchReport({ data: { days } }),
    enabled: can("reports.view"),
  });
  const ordersQ = useQuery({
    queryKey: ["admin-dashboard-orders"],
    queryFn: () => fetchOrders({ data: { sort: "newest", page: 1 } }),
    enabled: can("orders.view"),
  });

  useRealtimeRefresh({
    channel: "admin-dashboard",
    tables: [
      "orders",
      "payments",
      "credit_topups",
      "refunds",
      "withdrawals",
      "stores",
      "digital_products",
      "marketplace_services",
      "marketplace_service_orders",
      "admin_tasks",
    ],
    keys: [["admin-overview"], ["admin-dashboard-report"], ["admin-dashboard-orders"]],
  });

  const refresh = () => {
    setNowMs(Date.now());
    void overviewQ.refetch();
    if (can("reports.view")) void reportQ.refetch();
    if (can("orders.view")) void ordersQ.refetch();
  };

  const busy = overviewQ.isFetching || reportQ.isFetching || ordersQ.isFetching;
  const overview = overviewQ.data;
  const report = reportQ.data && !("forbidden" in reportQ.data) ? reportQ.data : null;
  const orders = ordersQ.data && !("forbidden" in ordersQ.data) ? ordersQ.data : null;

  const queues = useMemo(
    () => (overview && !overview.forbidden ? overview.queues : []),
    [overview],
  );
  const systemHealth = useMemo(
    () =>
      overview && !overview.forbidden && Array.isArray(overview.systemHealth)
        ? overview.systemHealth
        : [],
    [overview],
  );

  const hotQueues = useMemo(
    () =>
      queues
        .filter((q) => (q.count ?? 0) > 0 || Boolean(q.error))
        .sort((a, b) => (b.count ?? -1) - (a.count ?? -1)),
    [queues],
  );

  const clearQueues = useMemo(
    () => queues.filter((q) => (q.count ?? 0) === 0 && !q.error),
    [queues],
  );
  const degradedServices = useMemo(
    () => systemHealth.filter((s) => s.status === "error" || s.status === "warn"),
    [systemHealth],
  );

  const pendingTotal = queues.reduce((sum, q) => sum + (q.count ?? 0), 0);
  const avgPaidOrderValue =
    report && report.paidOrders > 0 ? Math.round(report.revenue / report.paidOrders) : 0;

  const ecosystemPortals = useMemo(() => {
    const list: Array<{
      portal: InternalPortalKind;
      path: string;
      label: string;
      domain: string;
      icon: typeof Users;
      allowed: boolean;
    }> = [
      {
        portal: "staff",
        path: "/staff",
        label: "EbryOS Staff ERP",
        domain: "staff.ebrystore.com",
        icon: Users,
        allowed: can("staff.portal.view") || can("admin.dashboard.view"),
      },
      {
        portal: "studio",
        path: "/see/studio",
        label: "Studio Promosi",
        domain: "studio-sys.ebrystore.com",
        icon: Megaphone,
        allowed: can("promo.view") || can("promo.create") || can("promo.approve"),
      },
      {
        portal: "scale",
        path: "/as/scale",
        label: "Scale Produk",
        domain: "scaleproduk.ebrystore.com",
        icon: TrendingUp,
        allowed: can("scale.view") || can("reports.view") || can("settings.manage"),
      },
      {
        portal: "ai",
        path: "/as/ai",
        label: "AI System",
        domain: "aisystem.ebrystore.com",
        icon: Bot,
        allowed: can("ai.dashboard.view") || can("ai.agents.manage"),
      },
      {
        portal: "security",
        path: "/as/see/securityserv",
        label: "Security SOC",
        domain: "syssecurity-system.ebrystore.com",
        icon: ShieldCheck,
        allowed: can("security.events.read") || can("audit_logs.view"),
      },
    ];
    return list.filter((p) => p.allowed);
  }, [access.isSuperAdmin, access.permissions]);

  return (
    <div className="space-y-6">
      {/* Header Komando Precision SaaS (Porcelain adaptif terang, bukan blok hitam) */}
      <header className="admin-saas-card flex flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-6 sm:py-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-bold tracking-[-0.03em] text-foreground sm:text-[1.7rem]">
              Dashboard Operasional
            </h1>
            {overview && !overview.forbidden ? (
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                  pendingTotal > 0 || degradedServices.length > 0
                    ? "border-warning/40 bg-warning/10 text-warning-foreground dark:text-warning"
                    : "border-primary/30 bg-surface-selected text-accent dark:text-primary",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-1.5 rounded-full",
                    pendingTotal > 0 || degradedServices.length > 0 ? "bg-warning" : "bg-primary",
                  )}
                />
                {pendingTotal > 0 ? `${pendingTotal.toLocaleString("id-ID")} antrean` : "Terkendali"}
              </span>
            ) : null}
          </div>

          {overview && !overview.forbidden ? (
            <p
              className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground"
              aria-live="polite"
            >
              {pendingTotal > 0 ? (
                <span>
                  <strong className="font-semibold text-foreground tabular-nums">
                    {pendingTotal.toLocaleString("id-ID")} antrean
                  </strong>{" "}
                  menunggu tindakan pada {hotQueues.length} kanal
                </span>
              ) : (
                <span>Semua antrean operasional bersih dan berjalan normal</span>
              )}
              {degradedServices.length > 0 ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-warning-foreground dark:text-warning">
                    {degradedServices.length} layanan perlu diperiksa
                  </span>
                </>
              ) : null}
              {nowMs && overviewQ.dataUpdatedAt ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-xs tabular-nums">
                    Sinkron {formatClockWib(overviewQ.dataUpdatedAt)}
                  </span>
                </>
              ) : null}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {can("reports.view") ? (
            <Button
              asChild
              variant="outline"
              className="min-h-11 rounded-xl border-border bg-surface/70 px-3.5 text-xs font-semibold shadow-none hover:bg-surface"
            >
              <Link to="/admin/reports">
                <BarChart3 className="mr-1.5 size-3.5" aria-hidden="true" />
                Laporan
              </Link>
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            className="min-h-11 rounded-xl border-border bg-card px-4 text-xs font-semibold shadow-none hover:bg-surface"
            onClick={refresh}
            disabled={busy}
          >
            <RefreshCw
              className={cn("mr-1.5 size-3.5", busy && "animate-spin motion-reduce:animate-none")}
              aria-hidden="true"
            />
            {busy ? "Memperbarui..." : "Perbarui data"}
          </Button>
        </div>
      </header>

      {overviewQ.isPending ? (
        <AdminLoading label="Memuat antrean operasional dan ringkasan marketplace..." />
      ) : overviewQ.error ? (
        <AdminError message="Ringkasan operasional belum dapat dimuat. Tekan Perbarui data untuk mencoba kembali." />
      ) : overview?.forbidden ? (
        <ForbiddenState permission={overview.permission} />
      ) : overview ? (
        <>
          {/* ZONA 1: Triase Antrean Aktif dengan Proporsi Beban Nyata */}
          {queues.length > 0 ? (
            <section aria-labelledby="queue-title" className="space-y-3">
              {hotQueues.length > 0 ? (
                <div className="admin-saas-card overflow-hidden border-warning/45">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-warning/25 bg-warning/10 px-5 py-3">
                    <h2
                      id="queue-title"
                      className="text-xs font-bold uppercase tracking-[0.07em] text-warning-foreground dark:text-warning"
                    >
                      Perlu ditangani sekarang
                    </h2>
                    <span className="font-mono text-xs font-bold tabular-nums text-warning-foreground dark:text-warning">
                      {pendingTotal.toLocaleString("id-ID")} total item
                    </span>
                  </div>
                  <ul className="divide-y divide-border/75">
                    {hotQueues.map((queue) => {
                      const pct =
                        pendingTotal > 0 && queue.count
                          ? Math.max(6, Math.round((queue.count / pendingTotal) * 100))
                          : 0;
                      return (
                        <li key={queue.to}>
                          <Link
                            to={queue.to}
                            className="group flex min-h-14 flex-wrap items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-surface/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold text-foreground group-hover:text-primary">
                                  {queue.label}
                                </span>
                                {queue.error ? (
                                  <span className="text-xs text-destructive">{queue.error}</span>
                                ) : null}
                              </div>
                              {pct > 0 ? (
                                <div className="mt-1.5 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-surface">
                                  <div
                                    className="h-full rounded-full bg-warning"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              ) : null}
                            </div>
                            <div className="flex shrink-0 items-center gap-3">
                              <span className="rounded-lg bg-warning/15 px-2.5 py-1 font-mono text-sm font-bold tabular-nums text-warning-foreground dark:text-warning">
                                {queue.count === null ? "-" : queue.count.toLocaleString("id-ID")}
                              </span>
                              <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-primary">
                                Tinjau
                                <ChevronRight className="size-3.5" aria-hidden="true" />
                              </span>
                            </div>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : (
                <div className="admin-saas-card flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                  <div className="flex items-center gap-2.5">
                    <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full bg-success" />
                    <h2 id="queue-title" className="text-sm font-semibold text-foreground">
                      Tidak ada antrean tertunda
                    </h2>
                  </div>
                  <span className="rounded-md bg-surface-selected px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-accent dark:text-primary">
                    0 dari {queues.length} kanal aktif
                  </span>
                </div>
              )}

              {clearQueues.length > 0 ? (
                <details
                  open={hotQueues.length === 0}
                  className="admin-saas-details admin-saas-card overflow-hidden"
                >
                  <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 px-5 py-2.5 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="flex items-center gap-2">
                      <ChevronRight
                        className="admin-saas-details-chevron size-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>
                        {hotQueues.length > 0
                          ? `${clearQueues.length} kanal antrean lain bersih (0)`
                          : `Pintasan cepat ke ${clearQueues.length} kanal operasional`}
                      </span>
                    </span>
                    <span className="font-mono text-[11px] tabular-nums">Semua 0</span>
                  </summary>
                  <ul className="grid grid-cols-1 gap-px border-t border-border/75 bg-border/65 sm:grid-cols-2 lg:grid-cols-4">
                    {clearQueues.map((queue) => (
                      <li key={queue.to} className="bg-card">
                        <Link
                          to={queue.to}
                          className="flex min-h-11 items-center justify-between gap-2 px-4 py-2.5 text-xs transition-colors hover:bg-surface/80 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        >
                          <span className="truncate font-medium text-foreground/85">
                            {queue.label}
                          </span>
                          <span className="font-mono text-xs tabular-nums text-muted-foreground">
                            0
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </section>
          ) : null}

          {/* ZONA 2: Ledger Keuangan Executive Precision SaaS + Grafik Arus Pendapatan */}
          {can("reports.view") ? (
            <section
              aria-labelledby="business-title"
              className="admin-saas-card overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/80 px-5 py-4">
                <div className="min-w-0">
                  <h2
                    id="business-title"
                    className="font-display text-[15px] font-bold tracking-tight text-foreground"
                  >
                    Arus pendapatan &amp; volume pesanan ({days} hari terakhir)
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Transaksi nyata berdasarkan tanggal pembuatan pesanan, tanpa data uji.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div
                    className="inline-flex rounded-xl border border-border bg-surface p-1"
                    role="radiogroup"
                    aria-label="Rentang waktu ringkasan"
                  >
                    {[7, 30, 90].map((period) => (
                      <button
                        key={period}
                        type="button"
                        role="radio"
                        aria-checked={days === period}
                        onClick={() => setDays(period)}
                        className={cn(
                          "min-h-9 rounded-lg px-3 text-xs font-bold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          days === period
                            ? "bg-[#C6F432] text-[#08090A]"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {period}H
                      </button>
                    ))}
                  </div>
                  <PanelLink to="/admin/reports">Laporan lengkap</PanelLink>
                </div>
              </div>

              {reportQ.isPending ? (
                <div className="p-5">
                  <AdminLoading label="Memuat data pendapatan dan volume pesanan..." />
                </div>
              ) : reportQ.error || !report ? (
                <div className="p-5">
                  <AdminError message="Ringkasan transaksi belum dapat dimuat. Tekan Perbarui data untuk mencoba kembali." />
                </div>
              ) : (
                <>
                  {/* Hierarki metrik asimetris: 1 angka flagship + 3 metrik pendukung terukur */}
                  <div className="grid border-b border-border/80 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1.75fr)]">
                    <div className="border-b border-border/80 bg-surface/35 px-5 py-5 lg:border-b-0 lg:border-r">
                      <p className="text-xs font-semibold text-muted-foreground">
                        Pendapatan bersih setelah refund
                      </p>
                      <p className="mt-2 font-display text-[clamp(1.7rem,1.25rem+1.4vw,2.25rem)] font-bold leading-none tracking-[-0.035em] text-foreground tabular-nums">
                        {formatRupiah(report.netRevenue)}
                      </p>
                      <p className="mt-2.5 text-xs text-muted-foreground tabular-nums">
                        Nilai dibayar kotor{" "}
                        <span className="font-semibold text-foreground">
                          {formatRupiah(report.revenue)}
                        </span>
                      </p>
                    </div>

                    <dl className="grid grid-cols-1 divide-y divide-border/80 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                      <div className="min-w-0 px-5 py-4 sm:py-5">
                        <dt className="text-xs font-medium text-muted-foreground">Pesanan masuk</dt>
                        <dd className="mt-1.5 font-display text-2xl font-bold tracking-tight text-foreground tabular-nums">
                          {report.totalOrders.toLocaleString("id-ID")}
                        </dd>
                        <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                          <span className="font-semibold text-foreground">
                            {report.paidOrders.toLocaleString("id-ID")}
                          </span>{" "}
                          sudah dibayar
                        </p>
                      </div>
                      <div className="min-w-0 px-5 py-4 sm:py-5">
                        <dt className="text-xs font-medium text-muted-foreground">Rasio lunas</dt>
                        <dd className="mt-1.5 font-display text-2xl font-bold tracking-tight text-primary tabular-nums">
                          {report.conversion}%
                        </dd>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${Math.min(100, Math.max(0, report.conversion))}%` }}
                          />
                        </div>
                      </div>
                      <div className="min-w-0 px-5 py-4 sm:py-5">
                        <dt className="text-xs font-medium text-muted-foreground">
                          Rata-rata per order
                        </dt>
                        <dd className="mt-1.5 truncate font-display text-2xl font-bold tracking-tight text-foreground tabular-nums">
                          {formatRupiah(avgPaidOrderValue)}
                        </dd>
                        <p className="mt-1 text-xs text-muted-foreground">Dari pesanan dibayar</p>
                      </div>
                    </dl>
                  </div>

                  <div className="p-5">
                    {report.daily.length ? (
                      <RevenueTrendChart daily={report.daily} />
                    ) : (
                      <p className="py-10 text-center text-sm text-muted-foreground">
                        Belum ada pesanan pada rentang {days} hari ini. Pilih periode lebih panjang
                        (30H atau 90H) untuk melihat tren historis.
                      </p>
                    )}
                  </div>
                </>
              )}
            </section>
          ) : null}

          {/* ZONA 3: Split Operasional 2 Kolom */}
          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_352px]">
            <div className="min-w-0 space-y-6">
              {can("orders.view") ? (
                <Panel
                  id="recent-orders-title"
                  title="Pesanan terbaru"
                  description="8 transaksi terakhir masuk ke marketplace. Ketuk nomor pesanan untuk membuka detail."
                  action={<PanelLink to="/admin/orders">Semua pesanan</PanelLink>}
                  flush
                >
                  {ordersQ.isPending ? (
                    <div className="p-5">
                      <AdminLoading label="Memuat daftar pesanan terbaru..." />
                    </div>
                  ) : ordersQ.error || !orders || orders.error ? (
                    <div className="p-5">
                      <AdminError message={orders?.error ?? "Pesanan belum dapat dimuat."} />
                    </div>
                  ) : !orders.items.length ? (
                    <div className="px-5 py-10 text-center">
                      <p className="text-sm font-semibold text-foreground">
                        Belum ada pesanan masuk
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Transaksi pelanggan baru akan muncul otomatis di tabel ini.
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Mobile stacked rows */}
                      <ul className="divide-y divide-border/75 md:hidden">
                        {(orders.items as AdminRecentOrder[]).slice(0, 8).map((order) => (
                          <li key={order.id}>
                            <Link
                              to="/admin/orders/$id"
                              params={{ id: order.id }}
                              className="flex min-h-14 flex-wrap items-center justify-between gap-2 px-4 py-3 transition-colors hover:bg-surface/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono text-xs font-semibold text-foreground">
                                    {order.order_number}
                                  </span>
                                  <StatusBadge value={order.status} />
                                </div>
                                <p className="mt-1 truncate text-xs text-muted-foreground">
                                  {order.customer?.full_name ?? order.customer?.email ?? "Pembeli"}{" "}
                                  ·{" "}
                                  {nowMs
                                    ? relativeTime(order.created_at, nowMs)
                                    : formatDateTime(order.created_at)}
                                </p>
                              </div>
                              <span className="shrink-0 font-mono text-xs font-bold tabular-nums text-foreground">
                                {formatRupiah(Number(order.total))}
                              </span>
                            </Link>
                          </li>
                        ))}
                      </ul>

                      {/* Desktop semantic scrollable table */}
                      <div
                        tabIndex={0}
                        role="region"
                        aria-labelledby="recent-orders-title"
                        className="hidden overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:block"
                      >
                        <Table>
                          <TableHeader className="sticky top-0 z-10 bg-surface/90">
                            <TableRow className="hover:bg-transparent">
                              <TableHead className="pl-5 text-xs font-semibold text-foreground">
                                Nomor pesanan
                              </TableHead>
                              <TableHead className="text-xs font-semibold text-foreground">
                                Status
                              </TableHead>
                              <TableHead className="text-xs font-semibold text-foreground">
                                Pembeli
                              </TableHead>
                              <TableHead className="text-right text-xs font-semibold text-foreground">
                                Total
                              </TableHead>
                              <TableHead className="pr-5 text-right text-xs font-semibold text-foreground">
                                Waktu
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {(orders.items as AdminRecentOrder[]).slice(0, 8).map((order) => (
                              <TableRow key={order.id} className="group hover:bg-surface/65">
                                <TableCell className="py-3.5 pl-5 font-mono text-xs font-semibold">
                                  <Link
                                    to="/admin/orders/$id"
                                    params={{ id: order.id }}
                                    className="inline-flex min-h-8 items-center text-foreground underline-offset-4 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                  >
                                    {order.order_number}
                                  </Link>
                                </TableCell>
                                <TableCell className="py-3.5">
                                  <StatusBadge value={order.status} />
                                </TableCell>
                                <TableCell className="max-w-44 truncate py-3.5 text-xs text-muted-foreground">
                                  {order.customer?.full_name ?? order.customer?.email ?? "Pembeli"}
                                </TableCell>
                                <TableCell className="py-3.5 text-right font-mono text-xs font-bold tabular-nums text-foreground">
                                  {formatRupiah(Number(order.total))}
                                </TableCell>
                                <TableCell className="py-3.5 pr-5 text-right text-xs text-muted-foreground tabular-nums">
                                  <time
                                    dateTime={order.created_at}
                                    title={formatDateTime(order.created_at)}
                                  >
                                    {nowMs
                                      ? relativeTime(order.created_at, nowMs)
                                      : formatDateTime(order.created_at)}
                                  </time>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    </>
                  )}
                </Panel>
              ) : null}

              {can("orders.view") ? <OrderMonitoringList scope="admin" /> : null}
            </div>

            {/* Rail Kanan: Portal Ekosistem, Kesehatan Layanan, Katalog, Audit */}
            <aside aria-label="Ringkasan sistem dan aktivitas" className="min-w-0 space-y-6">
              {ecosystemPortals.length > 0 ? (
                <Panel
                  id="ecosystem-portals-title"
                  title="Portal ekosistem"
                  description="Pindah portal 1-klik dengan handoff terenkripsi."
                  flush
                >
                  <ul className="divide-y divide-border/75">
                    {ecosystemPortals.map((item) => (
                      <li key={item.portal}>
                        <button
                          type="button"
                          disabled={switchingTo === item.portal}
                          onClick={() => void switchPortal(item.portal, item.path)}
                          className="group flex min-h-13 w-full items-center justify-between gap-3 px-5 py-2.5 text-left transition-colors hover:bg-surface/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-55"
                        >
                          <span className="flex min-w-0 items-center gap-3">
                            <span className="grid size-8 shrink-0 place-items-center rounded-xl border border-border bg-surface text-foreground group-hover:border-primary/35 group-hover:bg-surface-selected group-hover:text-accent dark:group-hover:text-primary">
                              <item.icon className="size-4" aria-hidden="true" />
                            </span>
                            <span className="min-w-0">
                              <span className="block truncate text-xs font-semibold text-foreground">
                                {item.label}
                              </span>
                              <span className="block truncate font-mono text-[10.5px] text-muted-foreground">
                                {item.domain}
                              </span>
                            </span>
                          </span>
                          <ExternalLink
                            className="size-3.5 shrink-0 text-muted-foreground group-hover:text-primary"
                            aria-hidden="true"
                          />
                        </button>
                      </li>
                    ))}
                  </ul>
                </Panel>
              ) : null}

              {systemHealth.length > 0 ? (
                <Panel id="health-title" title="Kesehatan layanan" flush>
                  <ul className="divide-y divide-border/75">
                    {systemHealth.map((item) => {
                      const style = HEALTH_STYLE[item.status];
                      return (
                        <li key={item.key}>
                          <Link
                            to={item.to}
                            className="flex min-h-12 items-center justify-between gap-3 px-5 py-2.5 text-xs transition-colors hover:bg-surface/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              <span
                                aria-hidden="true"
                                className={cn("size-2 shrink-0 rounded-full", style.dot)}
                              />
                              <span className="truncate font-medium text-foreground">
                                {item.label}
                              </span>
                            </span>
                            <span className={cn("shrink-0 font-semibold tabular-nums", style.text)}>
                              {item.detail}
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </Panel>
              ) : null}

              <Panel id="catalog-summary-title" title="Katalog & akun" flush>
                <dl className="divide-y divide-border/75">
                  {[
                    {
                      label: "Produk digital",
                      value: overview.counts.products,
                      hint:
                        overview.counts.publishedProducts === null
                          ? null
                          : `${overview.counts.publishedProducts} tayang`,
                      to: can("products.view") ? "/admin/produk" : undefined,
                    },
                    {
                      label: "Layanan",
                      value: overview.counts.services,
                      hint:
                        overview.counts.publishedServices === null
                          ? null
                          : `${overview.counts.publishedServices} tayang`,
                      to: can("services.view") ? "/admin/layanan" : undefined,
                    },
                    {
                      label: "Pengguna terdaftar",
                      value: overview.counts.users,
                      hint: "Pelanggan & tim",
                      to: can("users.view") ? "/admin/pengguna" : undefined,
                    },
                    {
                      label: "Kategori aktif",
                      value: overview.counts.categories,
                      hint: "Produk & jasa",
                      to: undefined,
                    },
                  ].map((metric) => {
                    const rowInner = (
                      <div className="flex min-h-12 items-center justify-between gap-3 px-5 py-2.5">
                        <div className="min-w-0">
                          <dt className="truncate text-sm font-semibold text-foreground">
                            {metric.label}
                          </dt>
                          {metric.hint ? (
                            <p className="truncate text-xs text-muted-foreground">{metric.hint}</p>
                          ) : null}
                        </div>
                        <dd className="flex shrink-0 items-center gap-1.5 font-mono text-base font-bold tabular-nums text-foreground">
                          <span>
                            {metric.value === null ? "-" : metric.value.toLocaleString("id-ID")}
                          </span>
                          {metric.to ? (
                            <ArrowUpRight
                              className="size-3.5 text-muted-foreground"
                              aria-hidden="true"
                            />
                          ) : null}
                        </dd>
                      </div>
                    );
                    return metric.to ? (
                      <Link
                        key={metric.label}
                        to={metric.to}
                        className="block transition-colors hover:bg-surface/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      >
                        {rowInner}
                      </Link>
                    ) : (
                      <div key={metric.label}>{rowInner}</div>
                    );
                  })}
                </dl>
              </Panel>

              <Panel
                id="audit-title"
                title="Aktivitas admin terkini"
                action={
                  can("audit_logs.view") ? (
                    <PanelLink to="/admin/audit">Audit log</PanelLink>
                  ) : undefined
                }
                flush
              >
                {overview.auditError ? (
                  <div className="p-4">
                    <AdminError message={overview.auditError} />
                  </div>
                ) : !overview.recentAudits.length ? (
                  <p className="px-5 py-6 text-sm text-muted-foreground">
                    Belum ada aktivitas tercatat untuk hak akses akun ini.
                  </p>
                ) : (
                  <ol className="divide-y divide-border/75">
                    {overview.recentAudits.map(
                      (audit: {
                        id: string;
                        action: string;
                        entity_type: string;
                        created_at: string;
                      }) => (
                        <li key={audit.id} className="px-5 py-3">
                          <p
                            title={audit.action}
                            className="break-words text-xs font-semibold text-foreground"
                          >
                            {formatAuditAction(audit.action)}
                          </p>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground">
                            <span>{formatAuditEntity(audit.entity_type)}</span>
                            <span aria-hidden="true">·</span>
                            <time
                              dateTime={audit.created_at}
                              title={formatDateTime(audit.created_at)}
                              className="tabular-nums"
                            >
                              {nowMs
                                ? relativeTime(audit.created_at, nowMs)
                                : formatDateTime(audit.created_at)}
                            </time>
                          </p>
                        </li>
                      ),
                    )}
                  </ol>
                )}
              </Panel>
            </aside>
          </div>
        </>
      ) : null}
    </div>
  );
}
