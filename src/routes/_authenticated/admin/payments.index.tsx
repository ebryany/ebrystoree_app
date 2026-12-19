import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, ChevronRight } from "@/components/icons/lucide-compat";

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
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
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
import { listPayments } from "@/lib/admin-transaction.functions";
import { ORDER_TYPE_LABEL, PAYMENT_STATUS_LABEL } from "@/lib/transaction-labels";
import { formatRupiah } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/payments/")({
  validateSearch: (search: Record<string, unknown>): { q?: string } =>
    typeof search.q === "string" && search.q.trim() ? { q: search.q } : {},
  head: () => ({
    meta: [
      { title: "Pembayaran | Admin Ebrystore" },
      {
        name: "description",
        content: "Verifikasi pembayaran manual dan pantau status transaksi Ebrystore.",
      },
      { property: "og:title", content: "Pembayaran | Admin Ebrystore" },
      { property: "og:description", content: "Antrean verifikasi pembayaran Ebrystore." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminPayments,
});

const PAGE_SIZE = 15;
const TAB_STATUSES = ["waiting_verification", "pending", "paid", "rejected", "expired"];

const METHOD_LABEL: Record<string, string> = {
  manual: "Transfer manual",
  dana: "Transfer manual",
  manual_transfer: "Transfer manual",
  qris: "QRIS",
  shopeepay_qris: "ShopeePay 0% Fee",
  shopeepay: "ShopeePay",
  sennpayy: "SennPayy",
  digitalpedia: "DigitalPedia",
  sumopod: "SumoPod",
  credit: "Saldo",
};

const PROVIDER_LABEL: Record<string, string> = {
  shopeepay_qris: "ShopeePay 0% Fee",
  digitalpedia: "DigitalPedia",
  sennpayy: "SennPayy",
  shopeepay: "ShopeePay",
  sumopod: "SumoPod",
};

function formatPaymentMethod(method: string, provider?: string | null) {
  const base = METHOD_LABEL[method] ?? method;
  const prov = provider ? PROVIDER_LABEL[provider.toLowerCase()] : null;
  if (method === "qris" && prov) return `QRIS · ${prov}`;
  return base;
}

function AdminPayments() {
  const canView = useCan("payments.view");
  const routeSearch = Route.useSearch();
  const [searchInput, setSearchInput] = useState(routeSearch.q ?? "");
  const [search, setSearch] = useState(routeSearch.q ?? "");
  const [status, setStatus] = useState(routeSearch.q ? "all" : "waiting_verification");
  const [method, setMethod] = useState("all");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const incoming = routeSearch.q ?? "";
    if (!incoming) return;
    setSearchInput(incoming);
    setSearch(incoming);
    setStatus("all");
    setPage(1);
  }, [routeSearch.q]);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchPayments = useServerFn(listPayments);
  const { data, isPending, error } = useQuery({
    queryKey: ["admin-payments", search, status, method, page],
    queryFn: () => fetchPayments({ data: { search, status, method, page } }),
    enabled: canView,
  });

  useRealtimeRefresh({
    channel: "admin-payments",
    tables: ["payments", "manual_payment_proofs", "payment_verifications"],
    keys: [["admin-payments"]],
    enabled: canView,
  });

  if (!canView) return <ForbiddenState permission="payments.view" />;
  if ((data as any)?.forbidden) return <ForbiddenState permission={(data as any).permission} />;

  const items: any[] = (data as any)?.items ?? [];
  const total: number = (data as any)?.total ?? 0;
  const now = Date.now();

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Pembayaran"
        crumb="Pembayaran"
        description="Antrean verifikasi dan riwayat pembayaran. Diperbarui otomatis."
      />

      <StatusTabs
        label="Status pembayaran"
        value={status}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
        options={[
          ...TAB_STATUSES.map((s) => ({ value: s, label: PAYMENT_STATUS_LABEL[s] ?? s })),
          { value: "all", label: "Semua" },
        ]}
      />

      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_210px]">
        <SearchField
          id="pay-search"
          label="Cari nomor pembayaran"
          value={searchInput}
          onChange={setSearchInput}
          placeholder="PAY-…"
        />
        <Select
          value={method}
          onValueChange={(v) => {
            setMethod(v);
            setPage(1);
          }}
        >
          <SelectTrigger aria-label="Filter metode" className="min-h-11 bg-card">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua metode</SelectItem>
            <SelectItem value="manual">Transfer manual</SelectItem>
            <SelectItem value="qris">Semua QRIS</SelectItem>
            <SelectItem value="shopeepay_qris">QRIS ShopeePay 0% Fee</SelectItem>
            <SelectItem value="digitalpedia">QRIS DigitalPedia</SelectItem>
            <SelectItem value="sennpayy">QRIS SennPayy</SelectItem>
            <SelectItem value="shopeepay">QRIS ShopeePay</SelectItem>
            <SelectItem value="sumopod">QRIS SumoPod</SelectItem>
            <SelectItem value="credit">Saldo</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {isPending ? (
        <AdminLoading />
      ) : error || (data as any)?.error ? (
        <AdminError message={(data as any)?.error ?? "Data pembayaran tidak dapat dimuat."} />
      ) : !items.length ? (
        <EmptyRow
          message={
            status === "waiting_verification" && !search && method === "all"
              ? "Tidak ada pembayaran yang menunggu verifikasi."
              : "Tidak ada pembayaran pada filter ini."
          }
        />
      ) : (
        <>
          <p className="text-xs tabular-nums text-muted-foreground">
            {total} pembayaran
            {method !== "all"
              ? ` · ${items.length} ${METHOD_LABEL[method] ?? method} di halaman ini`
              : ""}
          </p>

          {/* Mobile cards */}
          <ul className="space-y-2 md:hidden" aria-label="Daftar pembayaran">
            {items.map((p) => {
              const methodLabel = formatPaymentMethod(p.method, p.provider);
              const needsReview = p.status === "waiting_verification";
              const expiringSoon =
                p.status === "pending" &&
                p.expired_at &&
                new Date(p.expired_at).getTime() - now < 60 * 60 * 1000 &&
                new Date(p.expired_at).getTime() > now;
              return (
                <li key={p.id}>
                  <Link
                    to="/admin/payments/$id"
                    params={{ id: p.id }}
                    aria-label={`Pembayaran ${p.payment_number}`}
                    className={cn(
                      "group flex min-w-0 items-center gap-3 rounded-xl border bg-card px-4 py-3.5 transition-colors hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      needsReview ? "border-warning/50" : "border-border",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="break-all font-mono text-xs font-semibold">
                            {p.payment_number}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {methodLabel} · Order{" "}
                            <span className="font-mono text-foreground">
                              {p.orders?.order_number ?? "-"}
                            </span>
                          </p>
                        </div>
                        <p className="shrink-0 font-mono text-sm font-bold tabular-nums">
                          {formatRupiah(Number(p.expected_amount))}
                        </p>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
                        <StatusBadge value={p.status} kind="payment" />
                        <StoreChip name={p.storeName} />
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 tabular-nums",
                            expiringSoon && "font-semibold text-destructive",
                          )}
                        >
                          {expiringSoon ? <AlertTriangle className="size-3.5" aria-hidden="true" /> : null}
                          {p.status === "pending" || needsReview
                            ? `Batas ${formatDateTime(p.expired_at)}`
                            : formatDateTime(p.created_at)}
                        </span>
                      </div>
                      {needsReview ? (
                        <p className="mt-2 inline-flex rounded-full border border-warning/50 bg-warning/10 px-2.5 py-0.5 text-[11px] font-semibold text-warning-foreground dark:text-warning">
                          Periksa bukti transfer
                        </p>
                      ) : null}
                    </div>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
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
                  <TableHead>Pembayaran</TableHead>
                  <TableHead>Order &amp; Toko</TableHead>
                  <TableHead>Metode</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Nominal</TableHead>
                  <TableHead className="text-right">Waktu / Batas</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((p) => {
                  const methodLabel = formatPaymentMethod(p.method, p.provider);
                  const reuploads = Math.max(0, Number(p.reupload_count ?? 0) - 1);
                  const needsReview = p.status === "waiting_verification";
                  const expiringSoon =
                    p.status === "pending" &&
                    p.expired_at &&
                    new Date(p.expired_at).getTime() - now < 60 * 60 * 1000 &&
                    new Date(p.expired_at).getTime() > now;
                  return (
                    <TableRow
                      key={p.id}
                      className={cn(needsReview && "bg-warning/5 hover:bg-warning/10")}
                    >
                      <TableCell className="py-2.5">
                        <Link
                          to="/admin/payments/$id"
                          params={{ id: p.id }}
                          className="font-mono text-xs font-semibold text-foreground underline-offset-4 hover:text-primary hover:underline"
                        >
                          {p.payment_number}
                        </Link>
                        {needsReview ? (
                          <p className="mt-0.5 text-[11px] font-semibold text-warning-foreground dark:text-warning">
                            Periksa bukti transfer
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell className="py-2.5">
                        <p className="font-mono text-xs text-foreground">
                          {p.orders?.order_number ?? "-"}
                        </p>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <StoreChip name={p.storeName} />
                          {p.orders?.order_type ? (
                            <span className="text-[11px] text-muted-foreground">
                              {ORDER_TYPE_LABEL[p.orders.order_type] ?? p.orders.order_type}
                            </span>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="py-2.5 text-xs">
                        <span>{methodLabel}</span>
                        {reuploads > 0 ? (
                          <p className="text-[11px] text-muted-foreground tabular-nums">
                            Unggah ulang {reuploads}×
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell className="py-2.5">
                        <StatusBadge value={p.status} kind="payment" />
                      </TableCell>
                      <TableCell className="py-2.5 text-right font-mono text-xs font-bold tabular-nums">
                        {formatRupiah(Number(p.expected_amount))}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "py-2.5 text-right text-xs tabular-nums",
                          expiringSoon ? "font-semibold text-destructive" : "text-muted-foreground",
                        )}
                      >
                        {p.status === "pending" || needsReview
                          ? `Batas ${formatDateTime(p.expired_at)}`
                          : formatDateTime(p.created_at)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          <Pager page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />
        </>
      )}
    </div>
  );
}
