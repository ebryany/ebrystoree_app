import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronRight } from "lucide-react";

import {
  AdminError,
  AdminLoading,
  AdminPageHeader,
  EmptyRow,
  ForbiddenState,
  Pager,
  SearchField,
  StatusTabs,
  useCan,
} from "@/components/admin/admin-ui";
import { StoreChip, StatusBadge, formatDateTime } from "@/components/admin/tx-ui";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { listRefunds } from "@/lib/admin-transaction.functions";
import { formatRupiah } from "@/lib/format";
import { ORDER_TYPE_LABEL } from "@/lib/transaction-labels";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/refunds/")({
  head: () => ({
    meta: [
      { title: "Refund | Admin Ebrystore" },
      {
        name: "description",
        content: "Tinjau, setujui, tolak, dan proses pengajuan refund Ebrystore.",
      },
      { property: "og:title", content: "Refund | Admin Ebrystore" },
      { property: "og:description", content: "Antrean pengajuan refund Ebrystore." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminRefunds,
});

const PAGE_SIZE = 15;
const TABS = [
  { value: "requested", label: "Diajukan" },
  { value: "under_review", label: "Ditinjau" },
  { value: "information_requested", label: "Butuh info" },
  { value: "approved", label: "Disetujui" },
  { value: "processing", label: "Diproses" },
  { value: "completed", label: "Selesai" },
  { value: "rejected", label: "Ditolak" },
  { value: "all", label: "Semua" },
];

function AdminRefunds() {
  const canView = useCan("refunds.view");
  const [status, setStatus] = useState("requested");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const fetchRefunds = useServerFn(listRefunds);
  const { data, isPending, error } = useQuery({
    queryKey: ["admin-refunds", status, page],
    queryFn: () => fetchRefunds({ data: { status, page } }),
  });

  useRealtimeRefresh({
    channel: "admin-refunds",
    tables: ["refunds"],
    keys: [["admin-refunds"]],
    enabled: canView,
  });

  const items = useMemo(() => {
    const raw: any[] = (data as any)?.items ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter(
      (r) =>
        String(r.refund_number ?? "").toLowerCase().includes(q) ||
        String(r.orders?.order_number ?? "").toLowerCase().includes(q) ||
        String(r.storeName ?? "").toLowerCase().includes(q) ||
        String(r.reason ?? "").toLowerCase().includes(q),
    );
  }, [data, search]);

  if (!canView) return <ForbiddenState permission="refunds.view" />;
  if ((data as any)?.forbidden) return <ForbiddenState permission={(data as any).permission} />;

  const total: number = (data as any)?.total ?? 0;

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Refund"
        crumb="Refund"
        description="Pengajuan pengembalian dana dari pelanggan. Diperbarui otomatis."
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <StatusTabs
          label="Status refund"
          value={status}
          options={TABS}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
        />
        <SearchField
          id="refund-search"
          label="Cari pengajuan refund"
          value={search}
          onChange={setSearch}
          placeholder="Nomor refund, order, atau alasan…"
          className="lg:w-72"
        />
      </div>

      {isPending ? (
        <AdminLoading />
      ) : error || (data as any)?.error ? (
        <AdminError message={(data as any)?.error ?? "Data refund tidak dapat dimuat."} />
      ) : !items.length ? (
        <EmptyRow
          message={
            status === "requested" && !search
              ? "Tidak ada pengajuan refund baru."
              : "Tidak ada pengajuan refund pada filter ini."
          }
        />
      ) : (
        <>
          <p className="text-xs text-muted-foreground tabular-nums">{total} pengajuan</p>

          {/* Mobile cards */}
          <ul className="space-y-2 md:hidden" aria-label="Daftar refund">
            {items.map((r) => (
              <li key={r.id}>
                <Link
                  to="/admin/refunds/$id"
                  params={{ id: r.id }}
                  aria-label={`Refund ${r.refund_number}`}
                  className={cn(
                    "group flex min-w-0 items-center gap-3 rounded-xl border bg-card px-4 py-3.5 transition-colors hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    r.status === "requested" ? "border-warning/50" : "border-border",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="break-all font-mono text-xs font-semibold">
                          {r.refund_number}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          Order{" "}
                          <span className="font-mono text-foreground">
                            {r.orders?.order_number ?? "-"}
                          </span>
                        </p>
                      </div>
                      <p className="shrink-0 font-mono text-sm font-bold tabular-nums">
                        {formatRupiah(Number(r.amount))}
                      </p>
                    </div>
                    {r.reason ? (
                      <p className="mt-1.5 line-clamp-1 text-xs text-muted-foreground">
                        “{r.reason}”
                      </p>
                    ) : null}
                    <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
                      <StatusBadge value={r.status} kind="raw" />
                      <StoreChip name={r.storeName} />
                      <span className="tabular-nums">
                        {formatDateTime(r.requested_at ?? r.created_at)}
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>

          {/* Desktop High-Density Table */}
          <div className="hidden overflow-x-auto rounded-xl border border-border bg-card md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Refund</TableHead>
                  <TableHead>Order &amp; Toko</TableHead>
                  <TableHead>Alasan</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Nominal</TableHead>
                  <TableHead className="text-right">Diajukan</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((r) => (
                  <TableRow
                    key={r.id}
                    className={cn(r.status === "requested" && "bg-warning/5 hover:bg-warning/10")}
                  >
                    <TableCell className="py-2.5">
                      <Link
                        to="/admin/refunds/$id"
                        params={{ id: r.id }}
                        className="font-mono text-xs font-semibold text-foreground underline-offset-4 hover:text-primary hover:underline"
                      >
                        {r.refund_number}
                      </Link>
                    </TableCell>
                    <TableCell className="py-2.5">
                      <p className="font-mono text-xs text-foreground">
                        {r.orders?.order_number ?? "-"}
                      </p>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <StoreChip name={r.storeName} />
                        {r.orders?.order_type ? (
                          <span className="text-[11px] text-muted-foreground">
                            {ORDER_TYPE_LABEL[r.orders.order_type] ?? r.orders.order_type}
                          </span>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-64 truncate py-2.5 text-xs text-muted-foreground">
                      {r.reason ? `“${r.reason}”` : "-"}
                    </TableCell>
                    <TableCell className="py-2.5">
                      <StatusBadge value={r.status} kind="raw" />
                    </TableCell>
                    <TableCell className="py-2.5 text-right font-mono text-xs font-bold tabular-nums">
                      {formatRupiah(Number(r.amount))}
                    </TableCell>
                    <TableCell className="py-2.5 text-right text-xs text-muted-foreground tabular-nums">
                      {formatDateTime(r.requested_at ?? r.created_at)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <Pager page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />
        </>
      )}
    </div>
  );
}
