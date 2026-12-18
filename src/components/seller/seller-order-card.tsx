import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { MetaCaretDownIcon } from "@/components/icons/meta-icons";

import { StatusPill } from "@/components/ebry/status";
import type { OrderMonitoring } from "@/lib/order-monitoring.functions";
import { formatRupiah } from "@/lib/format";
import { cn } from "@/lib/utils";

export const QUEUE_LABELS: Record<OrderMonitoring["queue"], string> = {
  delivery_blocked: "Perlu tindakan: produk belum siap diakses",
  awaiting_receipt: "Menunggu konfirmasi penerimaan pembeli",
  refund_active: "Refund sedang berjalan",
  other: "Tidak dalam antrean tindakan",
};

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

function fullDate(value: string | null) {
  if (!value) return "Belum tercatat";
  return new Date(value).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}

/** Satu kartu pesanan: kepala status, baris antrean, item, ringkasan dana, rincian. */
export function SellerOrderCard({
  row,
  observedAt,
  index,
}: {
  row: OrderMonitoring;
  observedAt: string;
  index: number;
}) {
  const [open, setOpen] = useState(false);
  const hours = row.waiting_since
    ? Math.max(0, Math.floor((Date.parse(observedAt) - Date.parse(row.waiting_since)) / 3600000))
    : null;
  const funds = row.funds[0];
  const held = funds ? funds.held_receipt : 0;
  const released = funds ? funds.released_total : 0;
  const reserved = funds ? funds.refund_reserved : 0;

  return (
    <article
      className={cn("min-w-0 py-5", index >= 4 && "cv-card")}
      aria-label={`Pesanan ${row.order_number}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <span className="break-all font-mono text-xs font-semibold text-foreground">
            {row.order_number}
          </span>
          <span className="text-xs text-muted-foreground">Dibayar {fullDate(row.paid_at)}</span>
        </div>
        <StatusPill value={row.order_status} kind="order" />
      </div>

      <div
        className={cn(
          "mt-3 border-l-2 py-0.5 pl-3 text-sm",
          row.queue === "delivery_blocked"
            ? "border-destructive text-foreground"
            : row.queue === "refund_active"
              ? "border-warning text-foreground"
              : "border-border text-foreground",
        )}
      >
        <p className="font-medium">{QUEUE_LABELS[row.queue]}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {row.queue === "delivery_blocked"
            ? `Menunggu perbaikan sejak ${fullDate(row.waiting_since)}`
            : row.queue === "awaiting_receipt"
              ? `Menunggu ${hours ?? 0} jam sejak dibayar`
              : row.queue === "refund_active"
                ? "Pelepasan dana dibekukan selama refund"
                : row.receipt_status === "accepted"
                  ? `Dikonfirmasi pembeli ${fullDate(row.accepted_at)}`
                  : "Pesanan selesai atau tidak menunggu aksi"}
        </p>
      </div>

      <ul className="mt-3.5 divide-y divide-border/60" aria-label="Kesiapan produk">
        {row.items.map((item) => (
          <li
            key={item.item_id}
            className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
          >
            <span className="min-w-0 break-words text-sm font-medium text-foreground">
              {item.name}
            </span>
            <span className="flex shrink-0 items-center gap-2.5">
              <span
                className={cn(
                  "text-xs font-semibold",
                  item.ready ? "text-[var(--precision-lime-text)]" : "text-destructive",
                )}
              >
                {item.ready ? "Siap diakses" : "Belum siap"}
              </span>
              {!item.ready && item.product_id ? (
                <Link
                  to="/seller/produk/$id"
                  params={{ id: item.product_id }}
                  className="text-xs font-semibold text-primary underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                >
                  Kelola produk
                </Link>
              ) : null}
            </span>
          </li>
        ))}
        {!row.items.length ? (
          <li className="text-sm text-muted-foreground">Tidak ada item digital.</li>
        ) : null}
      </ul>

      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs tabular-nums text-muted-foreground">
          Ditahan{" "}
          <span className="font-semibold text-foreground">{formatRupiah(Number(held))}</span>
          {" · "}Dilepas{" "}
          <span className="font-medium text-foreground">{formatRupiah(Number(released))}</span>
          {reserved > 0 ? (
            <>
              {" · "}Cadangan refund {formatRupiah(Number(reserved))}
            </>
          ) : null}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {row.refunds.length ? (
            <div className="flex flex-wrap gap-1.5">
              {row.refunds.map((refund) => (
                <span
                  key={refund.id}
                  className="rounded-md border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                >
                  {REFUND_LABELS[refund.status] ?? refund.status}
                </span>
              ))}
            </div>
          ) : null}
          {funds ? (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            >
              Rincian dana
              <MetaCaretDownIcon
                className={cn(
                  "size-3.5 transition-transform motion-reduce:transition-none",
                  open && "rotate-180",
                )}
                aria-hidden="true"
              />
            </button>
          ) : null}
        </div>
      </div>

      {funds && open ? (
        <div className="mt-3 rounded-xl border border-border bg-surface/60 px-4 py-3.5">
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              ["Nilai item toko", funds.item_total],
              ["Ditahan, menunggu penerimaan", funds.held_receipt],
              ["Pendapatan dilepas (historis)", funds.released_total],
              ["Cadangan refund aktif", funds.refund_reserved],
              ["Debit refund seller", funds.refunded_total],
            ].map(([label, amount]) => (
              <div key={String(label)}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="mt-0.5 text-sm font-medium tabular-nums text-foreground">
                  {formatRupiah(Number(amount))}
                </dd>
              </div>
            ))}
            <div>
              <dt className="text-xs text-muted-foreground">Release pertama</dt>
              <dd className="mt-0.5 text-sm text-foreground">{fullDate(funds.released_at)}</dd>
            </div>
          </dl>
          <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
            Pendapatan historis bukan saldo toko saat ini. Penerimaan hanya dapat dikonfirmasi
            pembeli; umur tunggu bukan batas otomatis pelepasan dana.
          </p>
        </div>
      ) : null}
    </article>
  );
}
