import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown, Download, Search } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import {
  AdminError,
  AdminLoading,
  AdminPageHeader,
  EmptyRow,
  ForbiddenState,
  Pager,
  StatStrip,
  useCan,
} from "@/components/admin/admin-ui";
import { StoreChip, StatusBadge, formatDateTime } from "@/components/admin/tx-ui";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { listOrders } from "@/lib/admin-transaction.functions";
import {
  ORDER_STATUS_LABEL,
  ORDER_TYPE_LABEL,
  PAYMENT_STATUS_LABEL,
} from "@/lib/transaction-labels";
import { formatRupiah } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/orders/")({
  validateSearch: (search: Record<string, unknown>): { q?: string } =>
    typeof search.q === "string" && search.q.trim() ? { q: search.q } : {},
  head: () => ({
    meta: [
      { title: "Daftar Order | Admin Ebrystore" },
      {
        name: "description",
        content:
          "Kelola order produk digital, jasa seller, dan pesanan akademik Ebrystore dalam satu papan kerja.",
      },
      { property: "og:title", content: "Daftar Order | Admin Ebrystore" },
      {
        property: "og:description",
        content: "Pencarian, filter, dan tindak lanjut order Ebrystore.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminOrders,
});

const PAGE_SIZE = 15;

function nextAction(order: any): { label: string; tone: "action" | "waiting" | "danger" } | null {
  const paymentStatus = order.payment?.status ?? null;
  if (order.status === "payment_under_review" || paymentStatus === "waiting_verification") {
    return { label: "Verifikasi pembayaran", tone: "action" };
  }
  if (order.status === "awaiting_payment") {
    return { label: "Menunggu pembayaran", tone: "waiting" };
  }
  if (["refund_requested", "refund_processing"].includes(order.status)) {
    return { label: "Tinjau refund", tone: "danger" };
  }
  if (order.status === "disputed") {
    return { label: "Sengketa perlu keputusan", tone: "danger" };
  }
  if (order.order_type === "marketplace_service" && order.status === "paid") {
    return { label: "Pantau pengerjaan jasa", tone: "waiting" };
  }
  return null;
}

function AdminOrders() {
  const canView = useCan("orders.view");
  const canExport = useCan("reports.export");
  const routeSearch = Route.useSearch();
  const [search, setSearch] = useState(routeSearch.q ?? "");
  const [status, setStatus] = useState("all");
  const [type, setType] = useState("all");
  const [paymentStatus, setPaymentStatus] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState<"newest" | "oldest" | "amount_desc" | "amount_asc">("newest");
  const [page, setPage] = useState(1);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  useEffect(() => {
    if (!routeSearch.q) return;
    setSearch(routeSearch.q);
    setPage(1);
  }, [routeSearch.q]);

  const debouncedSearch = useDebouncedValue(search, 300);

  const fetchOrders = useServerFn(listOrders);
  const { data, isPending, error } = useQuery({
    queryKey: ["admin-orders", debouncedSearch, status, type, paymentStatus, from, to, sort, page],
    queryFn: () =>
      fetchOrders({
        data: { search: debouncedSearch, status, type, paymentStatus, from, to, sort, page },
      }),
    enabled: canView,
  });

  useRealtimeRefresh({
    channel: "admin-orders",
    tables: ["orders", "payments", "order_status_histories"],
    keys: [["admin-orders"]],
    enabled: canView,
  });

  const items = useMemo<any[]>(() => (data as any)?.items ?? [], [data]);
  const totalCount = Number((data as any)?.total ?? 0);

  const summary = useMemo(() => {
    const needsVerification = items.filter(
      (o: any) =>
        o.status === "payment_under_review" || o.payment?.status === "waiting_verification",
    ).length;
    const inProgress = items.filter((o: any) =>
      ["paid", "academic_review", "waiting_assignment", "assigned", "in_progress", "queued"].includes(
        o.status,
      ),
    ).length;
    const refundActive = items.filter((o: any) =>
      ["refund_requested", "refund_processing", "disputed"].includes(o.status),
    ).length;
    return { needsVerification, inProgress, refundActive };
  }, [items]);

  if (!canView) return <ForbiddenState permission="orders.view" />;
  if ((data as any)?.forbidden) return <ForbiddenState permission={(data as any).permission} />;

  const exportCsv = () => {
    if (!items.length) return toast.error("Tidak ada data untuk diekspor.");
    const header = ["nomor", "customer", "toko", "jenis", "status", "total", "dibuat"];
    const rows = items.map((o: any) => [
      o.order_number,
      o.customer?.email ?? o.user_id,
      o.storeName ?? "Platform",
      ORDER_TYPE_LABEL[o.order_type] ?? o.order_type,
      ORDER_STATUS_LABEL[o.status] ?? o.status,
      o.total,
      o.created_at,
    ]);
    const safeCsvCell = (raw: unknown) => {
      const str = String(raw ?? "");
      const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      return `"${neutralized.replace(/"/g, '""')}"`;
    };
    const csv = [header, ...rows]
      .map((r) => r.map((c: unknown) => safeCsvCell(c)).join(","))
      .join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `orders-halaman-${page}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`CSV halaman ${page} (${items.length} baris) diunduh.`);
  };

  const reset = (fn: () => void) => {
    fn();
    setPage(1);
  };

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Order"
        crumb="Order"
        description="Papan kerja order: produk digital, jasa seller, dan pesanan akademik."
        actions={
          canExport ? (
            <Button variant="outline" size="sm" className="min-h-11" onClick={exportCsv}>
              <Download className="size-4" aria-hidden="true" /> Ekspor CSV
            </Button>
          ) : null
        }
      />

      {data ? (
        <StatStrip
          items={[
            {
              label: "Total cocok filter",
              value: totalCount.toLocaleString("id-ID"),
              hint: `Halaman ${page}`,
            },
            {
              label: "Perlu verifikasi (halaman)",
              value: summary.needsVerification,
              tone: summary.needsVerification > 0 ? "warning" : "neutral",
            },
            {
              label: "Sedang berjalan (halaman)",
              value: summary.inProgress,
              tone: "accent",
            },
            {
              label: "Refund / sengketa (halaman)",
              value: summary.refundActive,
              tone: summary.refundActive > 0 ? "danger" : "neutral",
            },
          ]}
        />
      ) : null}

      <div className="space-y-3 rounded-xl border border-border bg-card p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="lg:col-span-2">
            <Label htmlFor="order-search">Cari nomor order</Label>
            <div className="relative mt-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="order-search"
                value={search}
                placeholder="EBS-…"
                className="min-h-11 pl-9"
                onChange={(e) => reset(() => setSearch(e.target.value))}
              />
            </div>
          </div>
          <div>
            <Label htmlFor="order-type">Jenis order</Label>
            <Select value={type} onValueChange={(v) => reset(() => setType(v))}>
              <SelectTrigger id="order-type" className="mt-1 min-h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua jenis</SelectItem>
                <SelectItem value="digital_product">Produk digital</SelectItem>
                <SelectItem value="marketplace_service">Jasa seller</SelectItem>
                <SelectItem value="service">Pesanan akademik</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="order-status">Status order</Label>
            <Select value={status} onValueChange={(v) => reset(() => setStatus(v))}>
              <SelectTrigger id="order-status" className="mt-1 min-h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua status</SelectItem>
                {Object.entries(ORDER_STATUS_LABEL).map(([k, v]) => (
                  <SelectItem key={k} value={k}>
                    {v}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setAdvancedOpen((prev) => !prev)}
          aria-expanded={advancedOpen}
          className="flex min-h-11 items-center gap-1.5 rounded-lg text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronDown
            className={cn("size-4 transition-transform", advancedOpen && "rotate-180")}
            aria-hidden="true"
          />
          Filter lanjutan
        </button>

        {advancedOpen ? (
          <div className="grid gap-3 border-t border-border/70 pt-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <Label htmlFor="order-payment">Status pembayaran</Label>
              <Select value={paymentStatus} onValueChange={(v) => reset(() => setPaymentStatus(v))}>
                <SelectTrigger id="order-payment" className="mt-1 min-h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Semua pembayaran</SelectItem>
                  {Object.entries(PAYMENT_STATUS_LABEL).map(([k, v]) => (
                    <SelectItem key={k} value={k}>
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="order-from">Dari tanggal</Label>
              <Input
                id="order-from"
                type="date"
                value={from}
                className="mt-1 min-h-11"
                onChange={(e) => reset(() => setFrom(e.target.value))}
              />
            </div>
            <div>
              <Label htmlFor="order-to">Sampai tanggal</Label>
              <Input
                id="order-to"
                type="date"
                value={to}
                className="mt-1 min-h-11"
                onChange={(e) => reset(() => setTo(e.target.value))}
              />
            </div>
            <div>
              <Label htmlFor="order-sort">Urutkan</Label>
              <Select value={sort} onValueChange={(v) => reset(() => setSort(v as typeof sort))}>
                <SelectTrigger id="order-sort" className="mt-1 min-h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="newest">Terbaru</SelectItem>
                  <SelectItem value="oldest">Terlama</SelectItem>
                  <SelectItem value="amount_desc">Nilai tertinggi</SelectItem>
                  <SelectItem value="amount_asc">Nilai terendah</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        ) : null}
      </div>

      {isPending ? (
        <AdminLoading />
      ) : error || (data as any)?.error ? (
        <AdminError message={(data as any)?.error ?? "Data order tidak dapat dimuat."} />
      ) : !items.length ? (
        <EmptyRow message="Belum ada order yang cocok dengan filter ini." />
      ) : (
        <>
          {/* Mobile clean cards */}
          <ul aria-label="Daftar order" className="space-y-2 md:hidden">
            {items.map((o: any) => {
              const next = nextAction(o);
              return (
                <li key={o.id}>
                  <Link
                    to="/admin/orders/$id"
                    params={{ id: o.id }}
                    className={cn(
                      "block min-w-0 rounded-xl border bg-card px-4 py-3.5 transition-colors hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      next?.tone === "action"
                        ? "border-warning/50"
                        : next?.tone === "danger"
                          ? "border-destructive/40"
                          : "border-border",
                    )}
                    aria-label={`Order ${o.order_number}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="break-all font-mono text-xs font-semibold">{o.order_number}</p>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {ORDER_TYPE_LABEL[o.order_type] ?? o.order_type}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <StatusBadge value={o.status} />
                        <span className="font-mono text-sm font-bold tabular-nums">
                          {formatRupiah(Number(o.total))}
                        </span>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
                      <span className="truncate font-medium text-foreground">
                        {o.customer?.full_name ?? o.customer?.email ?? "Pembeli"}
                      </span>
                      <StoreChip name={o.storeName} />
                      <span className="tabular-nums">{formatDateTime(o.created_at)}</span>
                    </div>

                    {next ? (
                      <p
                        className={cn(
                          "mt-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                          next.tone === "action"
                            ? "border-warning/50 bg-warning/10 text-warning-foreground dark:text-warning"
                            : next.tone === "danger"
                              ? "border-destructive/40 bg-destructive/5 text-destructive"
                              : "border-border bg-surface text-muted-foreground",
                        )}
                      >
                        {next.label}
                      </p>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>

          {/* Desktop High-Density Table */}
          <div className="hidden overflow-x-auto rounded-xl border border-border bg-card md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Order</TableHead>
                  <TableHead>Pembeli &amp; Toko</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Tindak lanjut</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="text-right">Dibuat</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((o: any) => {
                  const next = nextAction(o);
                  return (
                    <TableRow
                      key={o.id}
                      className={cn(
                        next?.tone === "action" && "bg-warning/5 hover:bg-warning/10",
                        next?.tone === "danger" && "bg-destructive/5 hover:bg-destructive/10",
                      )}
                    >
                      <TableCell className="py-2.5">
                        <Link
                          to="/admin/orders/$id"
                          params={{ id: o.id }}
                          className="font-mono text-xs font-semibold text-foreground underline-offset-4 hover:text-primary hover:underline"
                        >
                          {o.order_number}
                        </Link>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {ORDER_TYPE_LABEL[o.order_type] ?? o.order_type}
                        </p>
                      </TableCell>
                      <TableCell className="py-2.5">
                        <p className="max-w-48 truncate text-xs font-medium text-foreground">
                          {o.customer?.full_name ?? o.customer?.email ?? "Pembeli"}
                        </p>
                        <div className="mt-0.5">
                          <StoreChip name={o.storeName} />
                        </div>
                      </TableCell>
                      <TableCell className="py-2.5">
                        <StatusBadge value={o.status} />
                      </TableCell>
                      <TableCell className="py-2.5">
                        {next ? (
                          <span
                            className={cn(
                              "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold",
                              next.tone === "action"
                                ? "border-warning/50 bg-warning/10 text-warning-foreground dark:text-warning"
                                : next.tone === "danger"
                                  ? "border-destructive/40 bg-destructive/5 text-destructive"
                                  : "border-border bg-surface text-muted-foreground",
                            )}
                          >
                            {next.label}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">-</span>
                        )}
                      </TableCell>
                      <TableCell className="py-2.5 text-right font-mono text-xs font-bold tabular-nums">
                        {formatRupiah(Number(o.total))}
                      </TableCell>
                      <TableCell className="py-2.5 text-right text-xs text-muted-foreground tabular-nums">
                        {formatDateTime(o.created_at)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          <Pager
            page={page}
            pageSize={PAGE_SIZE}
            total={totalCount}
            onChange={setPage}
          />
        </>
      )}
    </div>
  );
}
