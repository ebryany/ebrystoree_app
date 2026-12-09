import { useMemo, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import {
  AdminLoading,
  AdminPageHeader,
  AdminTableEmptyRow,
  EmptyRow,
  ForbiddenState,
  SearchField,
  StatusTabs,
  useCan,
} from "@/components/admin/admin-ui";
import { formatDateTime } from "@/components/admin/tx-ui";
import { ErrorState } from "@/components/ebry/states";
import { StatusPill } from "@/components/ebry/status";
import { PO_STATUS_LABEL } from "@/components/po/po-thread";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { formatRupiah } from "@/lib/format";
import { listAllPoRequests } from "@/lib/po.functions";

export const Route = createFileRoute("/_authenticated/admin/po/")({
  head: () => ({
    meta: [
      { title: "PO Custom | Admin Ebrystore" },
      {
        name: "description",
        content:
          "Layanan platform: antrean permintaan produk custom (penawaran, DP, pengerjaan, pelunasan) yang dijalankan operator Ebrystore.",
      },
      { property: "og:title", content: "PO Custom | Admin Ebrystore" },
      {
        property: "og:description",
        content: "Kelola permintaan produk custom pelanggan Ebrystore.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminPoList,
});

const STATUSES = [
  "submitted",
  "quoted",
  "quote_rejected",
  "dp_waiting",
  "in_progress",
  "delivered",
  "completed",
  "cancelled",
];

function AdminPoList() {
  const canView = useCan("orders.view");
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const fetchList = useServerFn(listAllPoRequests);

  const { data, isPending, error, refetch } = useQuery({
    queryKey: ["admin-po", status],
    queryFn: () => fetchList({ data: { status } }),
    enabled: canView,
  });

  useRealtimeRefresh({
    channel: "admin-po",
    tables: ["custom_orders", "po_payments"],
    keys: [["admin-po"]],
    enabled: canView,
  });

  const items = useMemo(() => {
    const list = ((data as any)?.items ?? []) as any[];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (item) =>
        String(item.request_number ?? "").toLowerCase().includes(q) ||
        String(item.customer_name ?? "").toLowerCase().includes(q) ||
        String(item.title ?? "").toLowerCase().includes(q),
    );
  }, [data, search]);

  if (!canView) return <ForbiddenState permission="orders.view" />;

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="PO Custom"
        crumb="PO Custom"
        description="Permintaan produk custom dari pelanggan: diskusi, penawaran, DP, hingga pelunasan."
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <StatusTabs
          label="Filter status PO"
          value={status}
          onChange={setStatus}
          options={[
            { value: "all", label: "Semua" },
            ...STATUSES.map((s) => ({ value: s, label: PO_STATUS_LABEL[s] ?? s })),
          ]}
        />
        <SearchField
          id="po-search"
          label="Cari permintaan PO"
          value={search}
          onChange={setSearch}
          placeholder="Nomor PO, pelanggan, judul…"
          className="lg:w-72"
        />
      </div>

      {isPending ? (
        <AdminLoading />
      ) : (data as any)?.forbidden ? (
        <ForbiddenState permission={(data as any).permission ?? "orders.view"} />
      ) : error || (data as any)?.error ? (
        <ErrorState
          title="Daftar PO Custom gagal dimuat"
          description={(data as any)?.error ?? "Periksa koneksi lalu coba muat ulang."}
          onRetry={() => void refetch()}
        />
      ) : (
        <>
          <div className="space-y-2 md:hidden">
            {items.length === 0 ? (
              <EmptyRow message="Belum ada permintaan PO." />
            ) : (
              items.map((item) => (
                <div key={item.id} className="rounded-xl border border-border bg-card p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-semibold">{item.request_number}</p>
                      <p className="mt-0.5 truncate text-sm font-semibold">{item.title}</p>
                      <p className="text-xs text-muted-foreground">{item.customer_name}</p>
                    </div>
                    <StatusPill
                      value={item.status}
                      label={PO_STATUS_LABEL[item.status] ?? item.status}
                    />
                  </div>
                  <div className="mt-2.5 flex items-center justify-between text-xs text-muted-foreground">
                    <span className="font-mono font-semibold text-foreground tabular-nums">
                      {item.quoted_total ? formatRupiah(item.quoted_total) : "-"}
                    </span>
                    <span className="tabular-nums">
                      {formatDateTime(item.last_message_at ?? item.created_at)}
                    </span>
                  </div>
                  <Button asChild size="sm" variant="outline" className="mt-3 min-h-11 w-full">
                    <Link to="/admin/po/$id" params={{ id: item.id }}>
                      Buka detail PO
                    </Link>
                  </Button>
                </div>
              ))
            )}
          </div>

          <div className="hidden overflow-x-auto rounded-xl border border-border bg-card md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Nomor</TableHead>
                  <TableHead>Pelanggan</TableHead>
                  <TableHead>Judul</TableHead>
                  <TableHead className="text-right">Nilai</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Pesan terakhir</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.length === 0 ? (
                  <AdminTableEmptyRow colSpan={7} message="Belum ada permintaan PO." />
                ) : (
                  items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="font-mono text-xs font-semibold">
                        {item.request_number}
                      </TableCell>
                      <TableCell className="text-sm">{item.customer_name}</TableCell>
                      <TableCell className="max-w-[240px] truncate text-sm">{item.title}</TableCell>
                      <TableCell className="text-right font-mono text-xs font-semibold tabular-nums">
                        {item.quoted_total ? formatRupiah(item.quoted_total) : "-"}
                      </TableCell>
                      <TableCell>
                        <StatusPill
                          value={item.status}
                          label={PO_STATUS_LABEL[item.status] ?? item.status}
                        />
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground tabular-nums">
                        {formatDateTime(item.last_message_at ?? item.created_at)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button asChild size="sm" variant="outline" className="min-h-10">
                          <Link to="/admin/po/$id" params={{ id: item.id }}>
                            Buka
                          </Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
