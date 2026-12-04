import { useState, type ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  RefreshCw,
} from "lucide-react";

import { AdminError, AdminLoading, ForbiddenState, useAccess } from "@/components/admin/admin-ui";
import { StatusBadge, formatDateTime } from "@/components/admin/tx-ui";
import { RevenueTrendChart } from "@/components/admin/report-charts";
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
import { OrderMonitoringList } from "@/components/ebry/order-monitoring";
import { getTransactionReport, listOrders } from "@/lib/admin-transaction.functions";
import { formatRupiah } from "@/lib/format";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/")({
  head: () => ({
    meta: [
      { title: "Dashboard Admin | Ebrystore" },
      {
        name: "description",
        content: "Pantau transaksi, tinjau seller, dan kelola operasional marketplace Ebrystore.",
      },
    ],
  }),
  component: AdminOverview,
});

const HEALTH_DOT: Record<"ok" | "warn" | "error" | "muted", string> = {
  ok: "bg-success",
  warn: "bg-warning",
  error: "bg-destructive",
  muted: "bg-muted-foreground/60",
};

function SectionShell({
  title,
  description,
  action,
  children,
  noBodyPadding = false,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  noBodyPadding?: boolean;
}) {
  return (
    <section className="min-w-0 overflow-hidden rounded-xl border border-border bg-card">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h2 className="font-display text-sm font-semibold tracking-tight text-foreground">
            {title}
          </h2>
          {description ? (
            <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {action}
      </header>
      <div className={noBodyPadding ? undefined : "p-4 sm:p-5"}>{children}</div>
    </section>
  );
}

function SectionLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="inline-flex min-h-9 items-center gap-0.5 rounded-md px-1.5 text-xs font-semibold text-accent transition-colors hover:bg-surface-selected/60 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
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

function greeting() {
  const h = new Date().getHours();
  if (h < 11) return "Selamat pagi";
  if (h < 15) return "Selamat siang";
  if (h < 18) return "Selamat sore";
  return "Selamat malam";
}

function AdminOverview() {
  const access = useAccess();
  const can = (permission: string) =>
    access.isSuperAdmin || access.permissions.includes(permission);
  const [days, setDays] = useState(30);
  const fetchOverview = useServerFn(getAdminOverview);
  const fetchReport = useServerFn(getTransactionReport);
  const fetchOrders = useServerFn(listOrders);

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
    void overviewQ.refetch();
    if (can("reports.view")) void reportQ.refetch();
    if (can("orders.view")) void ordersQ.refetch();
  };

  const busy = overviewQ.isFetching || reportQ.isFetching || ordersQ.isFetching;
  const overview = overviewQ.data;
  const report = reportQ.data && !("forbidden" in reportQ.data) ? reportQ.data : null;
  const orders = ordersQ.data && !("forbidden" in ordersQ.data) ? ordersQ.data : null;
  const now = Date.now();

  const queues = overview && !overview.forbidden ? overview.queues : [];
  const systemHealth =
    overview && !overview.forbidden && Array.isArray(overview.systemHealth)
      ? overview.systemHealth
      : [];
  const pendingTotal = queues.reduce((s, q) => s + (q.count ?? 0), 0);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border/70 pb-4">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">{greeting()}</p>
          <h1 className="mt-0.5 font-display text-2xl font-bold tracking-tight sm:text-2xl">
            Dashboard Operasional
          </h1>
          {overview && !overview.forbidden ? (
            <p className="mt-1 text-sm text-muted-foreground" aria-live="polite">
              {pendingTotal > 0 ? (
                <>
                  <strong className="font-semibold text-foreground tabular-nums">
                    {pendingTotal.toLocaleString("id-ID")} antrean
                  </strong>{" "}
                  menunggu tindakan Anda.
                </>
              ) : (
                "Semua antrean operasional bersih."
              )}
            </p>
          ) : null}
        </div>
        <Button
          variant="outline"
          size="sm"
          className="min-h-11 bg-card shadow-none"
          onClick={refresh}
          disabled={busy}
        >
          <RefreshCw
            className={cn("size-4", busy && "animate-spin motion-reduce:animate-none")}
            aria-hidden="true"
          />
          {busy ? "Memperbarui…" : "Perbarui"}
        </Button>
      </header>

      {overviewQ.isPending ? (
        <AdminLoading label="Memuat antrean dan ringkasan marketplace…" />
      ) : overviewQ.error ? (
        <AdminError message="Ringkasan belum dapat dimuat. Gunakan Perbarui untuk mencoba kembali." />
      ) : overview?.forbidden ? (
        <ForbiddenState permission={overview.permission} />
      ) : overview ? (
        <>
          {/* System Health Strip 1 baris */}
          {systemHealth.length > 0 ? (
            <section aria-label="Status kesehatan sistem">
              <ul className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs">
                <li className="mr-1 font-semibold text-muted-foreground">Sistem:</li>
                {systemHealth.map((item) => (
                  <li key={item.key}>
                    <Link
                      to={item.to}
                      className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border/80 bg-background px-2.5 py-1 transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span
                        aria-hidden="true"
                        className={cn("size-2 shrink-0 rounded-full", HEALTH_DOT[item.status])}
                      />
                      <span className="font-medium text-foreground">{item.label}</span>
                      <span className="text-muted-foreground">{item.detail}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {/* Antrean kerja kritis: padat & menyala hanya saat > 0 */}
          {queues.length > 0 ? (
            <section aria-labelledby="queue-title">
              <div className="mb-2 flex items-center justify-between">
                <h2 id="queue-title" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Antrean tindakan
                </h2>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {queues.filter((q) => (q.count ?? 0) > 0).length} dari {queues.length} aktif
                </span>
              </div>
              <ul className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
                {queues.map((queue) => {
                  const hot = (queue.count ?? 0) > 0;
                  return (
                    <li key={queue.to}>
                      <Link
                        to={queue.to}
                        className={cn(
                          "group flex h-full min-h-[84px] flex-col justify-between rounded-xl border px-3.5 py-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          hot
                            ? "border-warning/50 bg-warning/10 hover:bg-warning/15"
                            : "border-border bg-card hover:border-foreground/25 hover:bg-muted/40",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-medium text-muted-foreground">
                            {queue.label}
                          </span>
                          {hot ? (
                            <ArrowUpRight
                              className="size-3.5 shrink-0 text-warning-foreground dark:text-warning"
                              aria-hidden="true"
                            />
                          ) : (
                            <CheckCircle2
                              className="size-3.5 shrink-0 text-success/80"
                              aria-label="Bersih"
                            />
                          )}
                        </div>
                        <div className="mt-2 flex items-baseline justify-between gap-2">
                          <p
                            className={cn(
                              "font-display text-2xl font-bold leading-none tabular-nums",
                              hot
                                ? "text-warning-foreground dark:text-warning"
                                : "text-foreground",
                            )}
                          >
                            {queue.count === null ? "-" : queue.count.toLocaleString("id-ID")}
                          </p>
                          {queue.error ? (
                            <span className="truncate text-[11px] text-destructive">
                              {queue.error}
                            </span>
                          ) : null}
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          {can("orders.view") ? <OrderMonitoringList scope="admin" /> : null}

          {/* Mercury/Stripe Financial Anchor: 1 panel terpadu */}
          {can("reports.view") ? (
            <section
              aria-labelledby="business-title"
              className="overflow-hidden rounded-xl border border-border bg-card"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-4 py-3.5 sm:px-5">
                <div className="min-w-0">
                  <h2
                    id="business-title"
                    className="font-display text-sm font-semibold tracking-tight text-foreground"
                  >
                    Ringkasan transaksi ({days} hari terakhir)
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Pesanan nyata berdasarkan tanggal dibuat, tanpa pesanan uji.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <div
                    className="inline-flex rounded-lg border border-border bg-muted/60 p-0.5"
                    role="radiogroup"
                    aria-label="Periode ringkasan"
                  >
                    {[7, 30, 90].map((period) => (
                      <button
                        key={period}
                        type="button"
                        role="radio"
                        aria-checked={days === period}
                        onClick={() => setDays(period)}
                        className={cn(
                          "min-h-9 rounded-md px-2.5 text-xs font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          days === period
                            ? "bg-card font-semibold text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {period}H
                      </button>
                    ))}
                  </div>
                  <SectionLink to="/admin/reports">Laporan</SectionLink>
                </div>
              </div>

              {reportQ.isPending ? (
                <div className="p-4 sm:p-5">
                  <AdminLoading label="Memuat ringkasan transaksi…" />
                </div>
              ) : reportQ.error || !report ? (
                <div className="p-4 sm:p-5">
                  <AdminError message="Ringkasan transaksi belum dapat dimuat. Gunakan Perbarui untuk mencoba kembali." />
                </div>
              ) : (
                <>
                  <dl className="grid grid-cols-2 divide-y divide-border/70 border-b border-border/70 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                    <div className="min-w-0 px-4 py-4 sm:px-5">
                      <dt className="truncate text-xs font-medium text-muted-foreground">
                        Nilai pesanan dibayar
                      </dt>
                      <dd className="mt-1.5 truncate font-display text-xl font-bold tracking-tight text-foreground tabular-nums sm:text-2xl">
                        {formatRupiah(report.revenue)}
                      </dd>
                      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        Pembayaran tercatat
                      </p>
                    </div>
                    <div className="min-w-0 px-4 py-4 sm:px-5">
                      <dt className="truncate text-xs font-medium text-muted-foreground">
                        Bersih setelah refund
                      </dt>
                      <dd className="mt-1.5 truncate font-display text-xl font-bold tracking-tight text-foreground tabular-nums sm:text-2xl">
                        {formatRupiah(report.netRevenue)}
                      </dd>
                      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        Dikurangi refund selesai
                      </p>
                    </div>
                    <div className="min-w-0 px-4 py-4 sm:px-5">
                      <dt className="truncate text-xs font-medium text-muted-foreground">
                        Pesanan masuk
                      </dt>
                      <dd className="mt-1.5 truncate font-display text-xl font-bold tracking-tight text-foreground tabular-nums sm:text-2xl">
                        {report.totalOrders.toLocaleString("id-ID")}
                      </dd>
                      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        {report.paidOrders.toLocaleString("id-ID")} sudah dibayar
                      </p>
                    </div>
                    <div className="min-w-0 px-4 py-4 sm:px-5">
                      <dt className="truncate text-xs font-medium text-muted-foreground">
                        Rasio dibayar
                      </dt>
                      <dd className="mt-1.5 truncate font-display text-xl font-bold tracking-tight text-foreground tabular-nums sm:text-2xl">
                        {report.conversion}%
                      </dd>
                      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        Dibayar dibanding total
                      </p>
                    </div>
                  </dl>
                  <div className="p-4 sm:p-5">
                    {report.daily.length ? (
                      <RevenueTrendChart daily={report.daily} />
                    ) : (
                      <p className="py-10 text-center text-sm text-muted-foreground">
                        Belum ada pesanan pada periode ini. Pilih periode yang lebih panjang.
                      </p>
                    )}
                  </div>
                </>
              )}
            </section>
          ) : null}

          {/* Split 2 kolom operasional */}
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
            <div className="min-w-0">
              {can("orders.view") ? (
                <SectionShell
                  title="Pesanan terbaru"
                  description="8 pesanan terakhir masuk ke marketplace."
                  action={<SectionLink to="/admin/orders">Semua order</SectionLink>}
                  noBodyPadding
                >
                  {ordersQ.isPending ? (
                    <div className="p-4">
                      <AdminLoading label="Memuat pesanan terbaru…" />
                    </div>
                  ) : ordersQ.error || !orders || orders.error ? (
                    <div className="p-4">
                      <AdminError message={orders?.error ?? "Pesanan belum dapat dimuat."} />
                    </div>
                  ) : !orders.items.length ? (
                    <p className="p-6 text-center text-sm text-muted-foreground">
                      Belum ada pesanan masuk. Pesanan pelanggan akan muncul di sini.
                    </p>
                  ) : (
                    <>
                      {/* Mobile list */}
                      <ul className="divide-y divide-border/70 md:hidden">
                        {orders.items.slice(0, 8).map((order: any) => (
                          <li key={order.id}>
                            <Link
                              to="/admin/orders/$id"
                              params={{ id: order.id }}
                              className="flex min-h-14 flex-wrap items-center justify-between gap-2 px-4 py-3 transition-colors hover:bg-muted/50"
                            >
                              <div className="min-w-0">
                                <p className="font-mono text-xs font-semibold text-foreground">
                                  {order.order_number}
                                </p>
                                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                  {order.customer?.full_name ?? order.customer?.email ?? "Pembeli"} ·{" "}
                                  {relativeTime(order.created_at, now)}
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-2">
                                <StatusBadge value={order.status} />
                                <span className="font-mono text-xs font-semibold tabular-nums">
                                  {formatRupiah(Number(order.total))}
                                </span>
                              </div>
                            </Link>
                          </li>
                        ))}
                      </ul>

                      {/* Desktop high-density table */}
                      <div className="hidden overflow-x-auto md:block">
                        <Table>
                          <TableHeader>
                            <TableRow className="hover:bg-transparent">
                              <TableHead className="pl-5 text-xs">Order</TableHead>
                              <TableHead className="text-xs">Pembeli</TableHead>
                              <TableHead className="text-xs">Status</TableHead>
                              <TableHead className="text-right text-xs">Total</TableHead>
                              <TableHead className="pr-5 text-right text-xs">Waktu</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {orders.items.slice(0, 8).map((order: any) => (
                              <TableRow key={order.id} className="group">
                                <TableCell className="py-2.5 pl-5 font-mono text-xs font-semibold">
                                  <Link
                                    to="/admin/orders/$id"
                                    params={{ id: order.id }}
                                    className="text-foreground underline-offset-4 hover:text-primary hover:underline"
                                  >
                                    {order.order_number}
                                  </Link>
                                </TableCell>
                                <TableCell className="max-w-48 truncate py-2.5 text-xs text-muted-foreground">
                                  {order.customer?.full_name ?? order.customer?.email ?? "Pembeli"}
                                </TableCell>
                                <TableCell className="py-2.5">
                                  <StatusBadge value={order.status} />
                                </TableCell>
                                <TableCell className="py-2.5 text-right font-mono text-xs font-semibold tabular-nums">
                                  {formatRupiah(Number(order.total))}
                                </TableCell>
                                <TableCell className="py-2.5 pr-5 text-right text-xs text-muted-foreground tabular-nums">
                                  {relativeTime(order.created_at, now)}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    </>
                  )}
                </SectionShell>
              ) : null}
            </div>

            <div className="min-w-0 space-y-5">
              {/* Ringkasan katalog & pengguna flat tanpa nested boxes */}
              <SectionShell title="Katalog & pengguna" noBodyPadding>
                <dl className="divide-y divide-border/70">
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
                      label: "Layanan akademik",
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
                      <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
                        <div className="min-w-0">
                          <dt className="truncate text-sm font-medium text-foreground">
                            {metric.label}
                          </dt>
                          {metric.hint ? (
                            <p className="truncate text-xs text-muted-foreground">{metric.hint}</p>
                          ) : null}
                        </div>
                        <dd className="shrink-0 font-display text-lg font-bold tabular-nums text-foreground">
                          {metric.value === null ? "-" : metric.value.toLocaleString("id-ID")}
                        </dd>
                      </div>
                    );
                    return metric.to ? (
                      <Link
                        key={metric.label}
                        to={metric.to}
                        className="block transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      >
                        {rowInner}
                      </Link>
                    ) : (
                      <div key={metric.label}>{rowInner}</div>
                    );
                  })}
                </dl>
              </SectionShell>

              <SectionShell
                title="Aktivitas admin"
                action={
                  can("audit_logs.view") ? (
                    <SectionLink to="/admin/audit">Audit log</SectionLink>
                  ) : undefined
                }
              >
                {overview.auditError ? (
                  <AdminError message={overview.auditError} />
                ) : !overview.recentAudits.length ? (
                  <p className="py-3 text-sm text-muted-foreground">
                    Belum ada aktivitas tercatat untuk akses akun ini.
                  </p>
                ) : (
                  <ol className="relative space-y-3 before:absolute before:bottom-1 before:left-[5px] before:top-1 before:w-px before:bg-border">
                    {overview.recentAudits.map(
                      (audit: {
                        id: string;
                        action: string;
                        entity_type: string;
                        created_at: string;
                      }) => (
                        <li key={audit.id} className="relative flex gap-3">
                          <span
                            className="relative z-10 mt-1.5 size-2.5 shrink-0 rounded-full border border-border bg-card ring-2 ring-card"
                            aria-hidden="true"
                          >
                            <span className="block size-full rounded-full bg-accent/80" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="break-words font-mono text-xs font-medium text-foreground">
                              {audit.action}
                            </p>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              {audit.entity_type} ·{" "}
                              <time
                                dateTime={audit.created_at}
                                title={formatDateTime(audit.created_at)}
                              >
                                {relativeTime(audit.created_at, now)}
                              </time>
                            </p>
                          </div>
                        </li>
                      ),
                    )}
                  </ol>
                )}
              </SectionShell>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
