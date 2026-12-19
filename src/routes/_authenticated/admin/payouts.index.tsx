import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, ChevronRight } from "@/components/icons/lucide-compat";

import {
  AdminError,
  AdminLoading,
  AdminPageHeader,
  EmptyRow,
  ForbiddenState,
  SearchField,
  StatStrip,
  StatusTabs,
  useCan,
} from "@/components/admin/admin-ui";
import { StatusBadge, formatDateTime } from "@/components/admin/tx-ui";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { listPayouts } from "@/lib/admin-payout.functions";
import { formatRupiah } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/payouts/")({
  head: () => ({
    meta: [
      { title: "Payout Seller | Admin Ebrystore" },
      {
        name: "description",
        content: "Antrean pengajuan penarikan saldo seller dan pemrosesan transfer manual.",
      },
      { property: "og:title", content: "Payout Seller | Admin Ebrystore" },
      { property: "og:description", content: "Antrean payout seller Ebrystore." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminPayouts,
});

const TABS = [
  { value: "requested", label: "Diajukan" },
  { value: "approved", label: "Disetujui" },
  { value: "transferred", label: "Ditransfer" },
  { value: "needs_reconciliation", label: "Perlu rekonsiliasi" },
  { value: "completed", label: "Selesai" },
  { value: "rejected", label: "Ditolak" },
  { value: "cancelled", label: "Dibatalkan" },
  { value: "all", label: "Semua" },
];

const NEXT_STEP: Record<string, string> = {
  requested: "Tinjau pengajuan",
  approved: "Transfer ke rekening seller",
  transferred: "Konfirmasi transfer",
  needs_reconciliation: "Rekonsiliasi transfer",
};

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function AdminPayouts() {
  const canView = useCan("payouts.view");
  const [status, setStatus] = useState("requested");
  const [search, setSearch] = useState("");
  const query = useDebounced(search.trim(), 300);

  const fetchPayouts = useServerFn(listPayouts);
  const { data, isPending, error } = useQuery({
    queryKey: ["admin-payouts", status, query],
    queryFn: () => fetchPayouts({ data: { status: status as any, search: query } }),
    enabled: canView,
  });
  useRealtimeRefresh({
    channel: "admin-payouts",
    tables: ["withdrawals", "withdrawal_events"],
    keys: [["admin-payouts"]],
    enabled: canView,
  });

  const items = useMemo<any[]>(() => (data as any)?.items ?? [], [data]);
  const isInactiveStatusTab = status === "rejected" || status === "cancelled";
  const totals = useMemo(() => {
    const activeItems =
      status === "all"
        ? items.filter((w) => w.status !== "rejected" && w.status !== "cancelled")
        : items;
    return {
      net: activeItems.reduce((s, w) => s + Number(w.net_amount), 0),
      fee: activeItems.reduce((s, w) => s + Number(w.fee_amount), 0),
    };
  }, [items, status]);

  if (!canView) return <ForbiddenState permission="payouts.view" />;
  if ((data as any)?.forbidden) return <ForbiddenState permission={(data as any).permission} />;

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Payout Seller"
        crumb="Payout Seller"
        description="Pengajuan penarikan saldo seller. Transfer dilakukan manual dan wajib direkonsiliasi."
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <StatusTabs label="Status payout" value={status} options={TABS} onChange={setStatus} />
        <SearchField
          id="payout-search"
          label="Cari nomor payout, toko, atau nama rekening"
          value={search}
          onChange={setSearch}
          placeholder="WDR-, nama toko, atau pemilik rekening…"
          className="lg:w-72"
        />
      </div>

      {isPending ? (
        <AdminLoading />
      ) : error || (data as any)?.error ? (
        <AdminError message={(data as any)?.error ?? "Antrean payout tidak dapat dimuat."} />
      ) : !items.length ? (
        <EmptyRow
          message={
            status === "requested" && !query
              ? "Tidak ada pengajuan payout baru."
              : "Tidak ada pengajuan payout pada filter ini."
          }
        />
      ) : (
        <>
          <StatStrip
            items={[
              { label: "Pengajuan", value: items.length },
              {
                label: isInactiveStatusTab
                  ? "Total nominal (tidak dicairkan)"
                  : status === "all"
                    ? "Total neto aktif/selesai"
                    : "Total ditransfer (neto)",
                value: formatRupiah(totals.net),
                tone: isInactiveStatusTab ? "neutral" : "accent",
              },
              {
                label: isInactiveStatusTab ? "Fee dibatalkan" : "Total fee",
                value: formatRupiah(totals.fee),
              },
            ]}
          />

          {/* Mobile cards */}
          <ul className="space-y-2 md:hidden" aria-label="Daftar payout">
            {items.map((w) => {
              const next = NEXT_STEP[w.status];
              return (
                <li key={w.id}>
                  <Link
                    to="/admin/payouts/$id"
                    params={{ id: w.id }}
                    aria-label={`Payout ${w.withdrawal_number}`}
                    className={cn(
                      "group flex min-w-0 items-center gap-3 rounded-xl border bg-card px-4 py-3.5 transition-colors hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      w.status === "needs_reconciliation"
                        ? "border-destructive/40"
                        : next
                          ? "border-warning/50"
                          : "border-border",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">{w.store_name}</p>
                          <p className="break-all font-mono text-xs text-muted-foreground">
                            {w.withdrawal_number}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="font-mono text-sm font-bold tabular-nums">
                            {formatRupiah(w.net_amount)}
                          </p>
                          <p className="text-[11px] tabular-nums text-muted-foreground">
                            Fee {formatRupiah(w.fee_amount)}
                          </p>
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
                        <StatusBadge value={w.status} kind="raw" />
                        <span className="truncate">
                          {w.bank_name}{" "}
                          <span className="font-mono">{w.bank_account_masked}</span>
                        </span>
                      </div>
                      {next ? (
                        <p
                          className={cn(
                            "mt-2 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold",
                            w.status === "needs_reconciliation"
                              ? "border-destructive/40 bg-destructive/5 text-destructive"
                              : "border-warning/50 bg-warning/10 text-warning-foreground dark:text-warning",
                          )}
                        >
                          <ArrowRight className="size-3" aria-hidden="true" />
                          {next}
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
                  <TableHead>Nomor &amp; Toko</TableHead>
                  <TableHead>Rekening Tujuan</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Langkah Berikutnya</TableHead>
                  <TableHead className="text-right">Neto / Bruto</TableHead>
                  <TableHead className="text-right">Diajukan</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((w) => {
                  const next = NEXT_STEP[w.status];
                  return (
                    <TableRow
                      key={w.id}
                      className={cn(
                        w.status === "needs_reconciliation"
                          ? "bg-destructive/5 hover:bg-destructive/10"
                          : next
                            ? "bg-warning/5 hover:bg-warning/10"
                            : "",
                      )}
                    >
                      <TableCell className="py-2.5">
                        <Link
                          to="/admin/payouts/$id"
                          params={{ id: w.id }}
                          className="font-mono text-xs font-semibold text-foreground underline-offset-4 hover:text-primary hover:underline"
                        >
                          {w.withdrawal_number}
                        </Link>
                        <p className="mt-0.5 max-w-44 truncate text-xs text-muted-foreground">
                          {w.store_name}
                        </p>
                      </TableCell>
                      <TableCell className="py-2.5 text-xs">
                        <p className="font-medium text-foreground">
                          {w.bank_name}{" "}
                          <span className="font-mono tabular-nums">{w.bank_account_masked}</span>
                        </p>
                        {w.bank_account_holder ? (
                          <p className="max-w-48 truncate text-[11px] text-muted-foreground">
                            a.n. {w.bank_account_holder}
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell className="py-2.5">
                        <StatusBadge value={w.status} kind="raw" />
                      </TableCell>
                      <TableCell className="py-2.5">
                        {next ? (
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold",
                              w.status === "needs_reconciliation"
                                ? "border-destructive/40 bg-destructive/5 text-destructive"
                                : "border-warning/50 bg-warning/10 text-warning-foreground dark:text-warning",
                            )}
                          >
                            <ArrowRight className="size-3" aria-hidden="true" />
                            {next}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">-</span>
                        )}
                      </TableCell>
                      <TableCell className="py-2.5 text-right">
                        <p className="font-mono text-xs font-bold tabular-nums">
                          {formatRupiah(w.net_amount)}
                        </p>
                        <p className="text-[11px] tabular-nums text-muted-foreground">
                          {formatRupiah(w.gross_amount)} - fee {formatRupiah(w.fee_amount)}
                        </p>
                      </TableCell>
                      <TableCell className="py-2.5 text-right text-xs text-muted-foreground tabular-nums">
                        {formatDateTime(w.created_at)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          {items.length >= 100 ? (
            <p className="text-xs text-muted-foreground">
              Menampilkan 100 payout terbaru. Persempit dengan filter atau pencarian.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
