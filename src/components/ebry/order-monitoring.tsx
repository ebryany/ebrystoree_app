import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ebry/status";
import { formatRupiah } from "@/lib/format";
import { toSafeUiErrorMessage } from "@/lib/utils";
import {
  getOrderMonitoring,
  listOrderMonitoring,
  type OrderMonitoring,
} from "@/lib/order-monitoring.functions";

const REFUND_LABELS: Record<string, string> = {
  requested: "Diajukan",
  under_review: "Ditinjau",
  information_requested: "Menunggu informasi",
  approved: "Disetujui",
  processing: "Diproses",
  completed: "Selesai",
  rejected: "Ditolak",
  cancelled: "Dibatalkan",
};

const QUEUES = {
  delivery_blocked: "Pengiriman belum siap",
  awaiting_receipt: "Menunggu penerimaan",
  refund_active: "Refund aktif",
  other: "Tidak dalam antrean",
};

function date(value: string | null) {
  return value ? new Date(value).toLocaleString("id-ID") : "Belum tercatat";
}

function MonitoringBody({ row, seller = false }: { row: OrderMonitoring; seller?: boolean }) {
  return (
    <div className="min-w-0 space-y-4 break-words text-sm">
      <dl className="grid gap-3 sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">Penerimaan pembeli</dt>
          <dd>
            {row.receipt_status === "accepted"
              ? `Dikonfirmasi: ${date(row.accepted_at)}`
              : row.receipt_status === "pending"
                ? "Belum dikonfirmasi"
                : "Receipt belum tercatat; bukan bukti penerimaan (termasuk pesanan legacy)"}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Mulai menunggu</dt>
          <dd>{date(row.waiting_since)}</dd>
        </div>
      </dl>
      <ul className="space-y-2" aria-label="Kesiapan produk digital">
        {row.items.map((item) => (
          <li key={item.item_id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 break-words">
              {item.name}: {item.ready ? "Siap diakses" : "Belum siap diakses"}
            </span>
            {seller && item.product_id ? (
              <Link
                to="/seller/produk/$id"
                params={{ id: item.product_id }}
                className="inline-flex min-h-11 items-center text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                Kelola produk
              </Link>
            ) : null}
          </li>
        ))}
        {!row.items.length ? <li>Tidak ada item digital.</li> : null}
      </ul>
      {row.funds.map((fund) => (
        <section
          key={fund.store_id}
          className="rounded-lg border border-border p-3"
          aria-label={`Dana ${fund.store_name ?? "toko"}`}
        >
          <h3 className="font-semibold">{fund.store_name ?? "Toko"}</h3>
          <dl className="mt-2 grid gap-3 sm:grid-cols-2">
            {[
              ["Nilai item toko", fund.item_total],
              ["Ditahan, menunggu penerimaan", fund.held_receipt],
              ["Pendapatan dilepas (historis)", fund.released_total],
              ["Cadangan refund aktif", fund.refund_reserved],
              ["Debit refund seller", fund.refunded_total],
            ].map(([label, amount]) => (
              <div key={String(label)}>
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="tabular-nums">{formatRupiah(Number(amount))}</dd>
              </div>
            ))}
            <div>
              <dt className="text-muted-foreground">Release pertama</dt>
              <dd>{date(fund.released_at)}</dd>
            </div>
          </dl>
        </section>
      ))}
      {!row.funds.length ? (
        <p className="text-muted-foreground">Tidak ada alokasi dana seller pada pesanan ini.</p>
      ) : null}
      <p className="text-xs text-muted-foreground">
        Pendapatan historis bukan saldo toko saat ini. Kesiapan akses diperiksa saat data dimuat;
        tidak membuktikan pembeli sudah mengunduh. Penerimaan hanya dapat dikonfirmasi pembeli.
      </p>
      {row.refunds.length ? (
        <ul className="space-y-2" aria-label="Status refund">
          {row.refunds.map((refund) => (
            <li key={refund.id} className="flex flex-wrap items-center gap-2">
              <span className="break-all">{refund.number}</span>
              <StatusPill
                value={refund.status}
                kind="raw"
                label={REFUND_LABELS[refund.status] ?? refund.status}
              />
              {refund.amount !== null ? (
                <span className="tabular-nums">
                  {formatRupiah(Number(refund.amount))} (total pengajuan pesanan)
                </span>
              ) : null}
              <span className="text-xs text-muted-foreground">
                Diajukan {date(refund.created_at)}
                {refund.processed_at ? `; selesai ${date(refund.processed_at)}` : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function OrderMonitoringDetail({ id }: { id: string }) {
  const fetchDetail = useServerFn(getOrderMonitoring);
  const query = useQuery({
    queryKey: ["order-monitoring", "admin", id],
    queryFn: () => fetchDetail({ data: { scope: "admin", id } }),
    refetchOnWindowFocus: "always",
  });
  return (
    <section
      className="rounded-xl border border-border bg-card p-4 sm:p-5"
      aria-label="Penerimaan dan dana seller"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Penerimaan dan dana seller</h2>
        <Button
          variant="outline"
          className="min-h-11"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          Muat ulang
        </Button>
      </div>
      {query.isPending ? (
        <p role="status">Memuat penerimaan dan dana…</p>
      ) : query.isError ? (
        <p role="alert">
          {toSafeUiErrorMessage(query.error, "Detail monitoring tidak dapat dimuat.")}
        </p>
      ) : query.data ? (
        <MonitoringBody row={query.data} />
      ) : (
        <p>Detail monitoring tidak tersedia.</p>
      )}
    </section>
  );
}

export function OrderMonitoringList({ scope }: { scope: "seller" | "admin" }) {
  const [filter, setFilter] = useState(
    "actions" as "all" | "actions" | "delivery_blocked" | "awaiting_receipt" | "refund_active",
  );
  const [page, setPage] = useState(1);
  const fetchList = useServerFn(listOrderMonitoring);
  const query = useQuery({
    queryKey: ["order-monitoring", scope, filter, page],
    queryFn: () => fetchList({ data: { scope, filter, page } }),
    refetchOnWindowFocus: "always",
  });
  const data = query.isError ? undefined : query.data;
  const blockedCount = data?.counts.delivery_blocked ?? 0;
  const awaitingCount = data?.counts.awaiting_receipt ?? 0;
  const refundCount = data?.counts.refund_active ?? 0;

  return (
    <section
      className="min-w-0 overflow-hidden rounded-xl border border-border bg-card"
      aria-label="Monitoring pesanan digital"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border/75 px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h2 className="font-display text-sm font-semibold tracking-tight text-foreground">
            Monitoring pengiriman digital
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Akses berkas bermasalah, menunggu penerimaan pembeli, dan refund aktif.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor={`monitoring-filter-${scope}`}>
            Filter antrean pengiriman digital
          </label>
          <select
            id={`monitoring-filter-${scope}`}
            value={filter}
            onChange={(event) => {
              setFilter(event.target.value as typeof filter);
              setPage(1);
            }}
            className="min-h-11 rounded-control border border-border bg-background px-3 text-xs font-medium text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <option value="actions">Dalam antrean</option>
            <option value="delivery_blocked">Pengiriman belum siap</option>
            <option value="awaiting_receipt">Menunggu penerimaan</option>
            <option value="refund_active">Refund aktif</option>
            <option value="all">Semua pesanan digital</option>
          </select>

          <Button
            variant="outline"
            size="sm"
            className="min-h-11 rounded-control bg-background px-3 text-xs font-semibold shadow-none"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            Muat ulang
          </Button>
        </div>
      </header>

      {query.isPending ? (
        <p className="px-4 py-6 text-xs text-muted-foreground sm:px-5" role="status">
          Memuat monitoring pesanan...
        </p>
      ) : query.isError ? (
        <p className="px-4 py-5 text-sm text-destructive sm:px-5" role="alert">
          {toSafeUiErrorMessage(query.error, "Daftar monitoring tidak dapat dimuat.")}
        </p>
      ) : data ? (
        <>
          <dl className="grid grid-cols-3 divide-x divide-border/75 border-b border-border/75 bg-surface/55 text-xs">
            <div className="px-3.5 py-2.5 sm:px-5">
              <dt className="truncate text-[11px] text-muted-foreground">Belum siap</dt>
              <dd
                className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                  blockedCount > 0 ? "text-destructive" : "text-foreground"
                }`}
              >
                {blockedCount}
              </dd>
            </div>
            <div className="px-3.5 py-2.5 sm:px-5">
              <dt className="truncate text-[11px] text-muted-foreground">Menunggu terima</dt>
              <dd
                className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                  awaitingCount > 0
                    ? "text-warning-foreground dark:text-warning"
                    : "text-foreground"
                }`}
              >
                {awaitingCount}
              </dd>
            </div>
            <div className="px-3.5 py-2.5 sm:px-5">
              <dt className="truncate text-[11px] text-muted-foreground">Refund aktif</dt>
              <dd
                className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
                  refundCount > 0 ? "text-warning-foreground dark:text-warning" : "text-foreground"
                }`}
              >
                {refundCount}
              </dd>
            </div>
          </dl>

          {!data.items.length ? (
            <div className="px-4 py-7 text-center sm:px-5">
              <p className="text-sm font-medium text-foreground">
                Tidak ada pesanan pada filter ini.
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Pilih Semua pesanan digital untuk meninjau riwayat lengkap. Umur tunggu bukan batas
                otomatis pelepasan dana.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-border/75">
              {data.items.map((row) => {
                const hours = row.waiting_since
                  ? Math.max(
                      0,
                      Math.floor(
                        (Date.parse(data.observed_at) - Date.parse(row.waiting_since)) / 3600000,
                      ),
                    )
                  : null;
                return (
                  <li key={row.order_id} className="px-4 py-3.5 sm:px-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="break-all font-mono text-xs font-semibold text-foreground">
                            {row.order_number}
                          </span>
                          <StatusPill value={row.order_status} kind="order" />
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                          {QUEUES[row.queue]}
                          {hours !== null ? ` (${hours} jam)` : ""}
                        </p>
                      </div>
                      {scope === "admin" ? (
                        <Link
                          to="/admin/orders/$id"
                          params={{ id: row.order_id }}
                          className="inline-flex min-h-11 items-center rounded-control px-2.5 text-xs font-semibold text-primary underline-offset-4 hover:bg-surface hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          Detail pesanan
                        </Link>
                      ) : null}
                    </div>
                    {scope !== "admin" ? (
                      <details className="mt-2">
                        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                          Lihat produk, penerimaan, dan dana
                        </summary>
                        <div className="pt-3">
                          <MonitoringBody row={row} seller />
                        </div>
                      </details>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}

          {data.total > 15 ? (
            <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border/75 px-4 py-3 sm:px-5">
              <p className="text-xs text-muted-foreground tabular-nums">
                {data.total} pesanan · Halaman {page} dari {Math.max(1, Math.ceil(data.total / 15))}
              </p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-11 rounded-control"
                  disabled={page === 1 || query.isFetching}
                  onClick={() => setPage(page - 1)}
                >
                  Sebelumnya
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-11 rounded-control"
                  disabled={page * 15 >= data.total || query.isFetching}
                  onClick={() => setPage(page + 1)}
                >
                  Berikutnya
                </Button>
              </div>
            </footer>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
