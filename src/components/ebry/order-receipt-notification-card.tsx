import { useEffect, useId, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  BadgeCheck,
  Check,
  Clock,
  Copy,
  CreditCard,
  Download,
  PackageCheck,
  RotateCcw,
  Store,
  TriangleAlert,
  Wallet,
} from "lucide-react";

import type { EnrichedNotificationDTO } from "@/lib/notifications.functions";
import {
  notificationHref,
  notificationTone,
  relativeTime,
} from "@/components/ebry/notification-meta";
import { formatRupiah } from "@/lib/format";
import { cn } from "@/lib/utils";

let lastCopyAnnouncement = "";

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatWibLong(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return `${d.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })} WIB`;
}

function resolvePaymentMethodLabel(
  method?: string | null,
  provider?: string | null,
  creditUsed?: number,
  amountDue?: number,
): string {
  if ((creditUsed ?? 0) > 0 && (amountDue ?? 0) <= 0) return "Saldo Ebrystore";
  const m = (method ?? "").toLowerCase();
  const p = (provider ?? "").toLowerCase();
  if (
    m === "qris" ||
    p === "digitalpedia" ||
    p === "sennpayy" ||
    p === "shopeepay" ||
    p === "sumopod"
  ) {
    return "QRIS Otomatis";
  }
  if (m === "manual_transfer" || p === "manual") return "Transfer Manual DANA";
  if (m === "credit") return "Saldo Ebrystore";
  return "Pembayaran Resmi Ebrystore";
}

function resolveOrderSteps(status: string): {
  completedSegments: number;
  nextLabel: string;
  tone: "success" | "pending" | "danger";
  statusBadge: string;
} {
  const s = status.toLowerCase();
  if (s === "completed") {
    return { completedSegments: 4, nextLabel: "Selesai", tone: "success", statusBadge: "Selesai" };
  }
  if (s === "paid") {
    return {
      completedSegments: 3,
      nextLabel: "Konfirmasi",
      tone: "success",
      statusBadge: "Berhasil",
    };
  }
  if (s === "in_progress" || s === "academic_review" || s === "waiting_assignment") {
    return {
      completedSegments: 3,
      nextLabel: "Pengiriman",
      tone: "success",
      statusBadge: "Diproses",
    };
  }
  if (s === "pending_payment" || s === "awaiting_verification") {
    return {
      completedSegments: 2,
      nextLabel: "Pembayaran",
      tone: "pending",
      statusBadge: "Menunggu",
    };
  }
  if (s === "refund_requested" || s === "refund_processing" || s === "refunded") {
    return {
      completedSegments: 4,
      nextLabel: "Refund",
      tone: "danger",
      statusBadge: s === "refunded" ? "Direfund" : "Proses Refund",
    };
  }
  if (s === "cancelled" || s === "expired") {
    return {
      completedSegments: 1,
      nextLabel: "Dibatalkan",
      tone: "danger",
      statusBadge: s === "expired" ? "Kedaluwarsa" : "Dibatalkan",
    };
  }
  return { completedSegments: 2, nextLabel: "Selesai", tone: "success", statusBadge: "Aktif" };
}

function primaryCtaLabel(item: EnrichedNotificationDTO, staff: boolean): string {
  if (item.orderReceipt) {
    return item.orderReceipt.status === "pending_payment" ? "Bayar sekarang" : "Lacak pesanan";
  }
  if (item.creditReceipt) return "Lihat saldo saya";
  switch (item.related_type) {
    case "payout":
      return staff ? "Tinjau penarikan" : "Buka keuangan toko";
    case "payment":
      return "Tinjau pembayaran";
    case "refund":
      return "Tinjau refund";
    case "store":
      return staff ? "Tinjau toko seller" : "Buka dashboard toko";
    case "product_inquiry":
      return "Buka percakapan";
    default:
      return "Buka detail";
  }
}

/**
 * Tombol salin aksesibel mengikuti pedoman modern-web-guidance `copy-button`:
 * - Region `role="status"` berada di luar `<button>` agar selalu terbaca pembaca layar.
 * - Tidak menonaktifkan tombol selama feedback tampil agar fokus keyboard tidak lompat.
 * - Mengganti ikon Copy -> Check (bukan warna saja) dan menambah `\u00A0` saat pesan berulang.
 */
function OrderNumberCopyField({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  const codeId = useId();
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const [announcement, setAnnouncement] = useState("");
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  async function handleCopy() {
    let ok = false;
    try {
      await navigator.clipboard.writeText(value);
      ok = true;
    } catch {
      ok = false;
    }

    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    setState(ok ? "copied" : "failed");

    let msg = ok ? "Disalin" : "Gagal salin";
    if (msg === lastCopyAnnouncement) msg += "\u00A0";
    lastCopyAnnouncement = msg;
    setAnnouncement("");
    window.requestAnimationFrame(() => setAnnouncement(msg));

    timerRef.current = window.setTimeout(() => {
      setState("idle");
      setAnnouncement("");
    }, 2200);
  }

  return (
    <div className="space-y-1.5">
      <p className="text-[11.5px] font-medium text-muted-foreground">{label}</p>
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-border/80 bg-muted/25 px-3.5 py-2.5">
        <code
          id={codeId}
          className="truncate font-mono text-[13.5px] font-semibold tracking-tight text-foreground tabular-nums"
        >
          {value}
        </code>
        <span className="relative inline-flex shrink-0 items-center">
          <button
            type="button"
            aria-describedby={codeId}
            onClick={() => void handleCopy()}
            data-copied={state === "copied" ? "" : undefined}
            data-failed={state === "failed" ? "" : undefined}
            className="inline-flex min-h-8 min-w-[74px] items-center justify-center gap-1.5 rounded-xl border border-border/75 bg-background px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {state === "copied" ? (
              <>
                <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Disalin</span>
              </>
            ) : (
              <>
                <Copy className="size-3.5 text-muted-foreground" aria-hidden="true" />
                <span>Salin</span>
              </>
            )}
          </button>
          <span
            role="status"
            className={cn(
              "pointer-events-none absolute -top-8 right-0 whitespace-nowrap rounded-md bg-foreground px-2 py-0.5 text-[11px] font-medium text-background transition-opacity duration-150 motion-reduce:transition-none",
              announcement ? "opacity-100" : "opacity-0",
            )}
          >
            {announcement}
          </span>
        </span>
      </div>
    </div>
  );
}

/** Cetak / simpan struk PDF bersih dari jendela cetak terisolasi (zero raw HTML injection). */
function printReceiptPdf(item: EnrichedNotificationDTO) {
  if (typeof window === "undefined") return;
  const order = item.orderReceipt;
  const credit = item.creditReceipt;
  const win = window.open("", "_blank", "noopener,noreferrer,width=520,height=740");
  if (!win) return;

  const refNo = order?.orderNumber ?? order?.paymentNumber ?? credit?.ledgerId.slice(0, 12).toUpperCase() ?? item.id.slice(0, 12).toUpperCase();
  const rows: Array<[string, string]> = order
    ? [
        ["Nomor Pesanan", order.orderNumber],
        ["Waktu Transaksi", formatWibLong(order.paidAt ?? order.createdAt)],
        [
          "Metode Pembayaran",
          resolvePaymentMethodLabel(
            order.paymentMethod,
            order.paymentProvider,
            order.creditUsed,
            order.amountDue,
          ),
        ],
        ["Status", resolveOrderSteps(order.status).statusBadge],
        ["Produk", `${order.itemName} (x${order.itemQuantity})`],
        ["Subtotal", formatRupiah(order.subtotal)],
        ...(order.adminFee > 0 ? [["Biaya Layanan", formatRupiah(order.adminFee)] as [string, string]] : []),
        ...(order.creditUsed > 0 ? [["Potongan Saldo", `-${formatRupiah(order.creditUsed)}`] as [string, string]] : []),
        ["Total Pembayaran", formatRupiah(order.total)],
      ]
    : credit
      ? [
          ["Referensi Saldo", credit.ledgerId.slice(0, 12).toUpperCase()],
          ["Waktu", formatWibLong(credit.createdAt)],
          ["Nominal", formatRupiah(Math.abs(credit.amount))],
          ["Saldo Akhir", formatRupiah(credit.balanceAfter)],
          ["Catatan", credit.note ?? item.title],
        ]
      : [
          ["Ringkasan", item.title],
          ["Waktu", formatWibLong(item.created_at)],
          ["Keterangan", item.message],
        ];

  const html = `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>Struk ${escapeHtml(refNo)} - Ebrystore</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #f4f6f9; color: #0f172a; margin: 0; padding: 28px; }
  .ticket { max-width: 420px; margin: 0 auto; background: #fff; border-radius: 18px; border: 1px solid #e2e8f0; padding: 28px; }
  .brand { font-size: 12px; font-weight: 700; letter-spacing: 0.08em; color: #0f5c5c; text-transform: uppercase; text-align: center; }
  h1 { font-size: 20px; text-align: center; margin: 10px 0 4px; }
  .sub { font-size: 12px; color: #64748b; text-align: center; margin: 0 0 20px; }
  hr { border: 0; border-top: 1.5px dashed #cbd5e1; margin: 18px 0; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  td { padding: 7px 0; vertical-align: top; }
  td:first-child { color: #64748b; }
  td:last-child { text-align: right; font-weight: 600; font-variant-numeric: tabular-nums; }
  .foot { margin-top: 22px; text-align: center; font-size: 11px; color: #64748b; }
  @media print { body { background: #fff; padding: 0; } .ticket { border: none; } }
</style>
</head>
<body>
  <div class="ticket">
    <div class="brand">Ebrystore Official Receipt</div>
    <h1>${escapeHtml(item.title)}</h1>
    <p class="sub">Dokumen transaksi resmi app.ebrystore.my.id</p>
    <hr />
    <table>
      ${rows.map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`).join("")}
    </table>
    <hr />
    <p class="foot">Dicetak pada ${escapeHtml(formatWibLong(new Date().toISOString()))}</p>
  </div>
  <script>window.onload = function () { window.print(); };</script>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
}

/**
 * Kartu Detail Notifikasi Order & Transaksi bergaya Struk Tiket Marketplace Modern:
 * Menggabungkan bilah progres tersegmentasi, lencana verifikasi, bidang salin Nomor Pesanan,
 * garis perforasi dengan takik samping, rincian pembayaran & produk, serta unduh struk PDF.
 */
export function OrderReceiptNotificationCard({
  item,
  staff,
  onMarkRead,
}: {
  item: EnrichedNotificationDTO;
  staff: boolean;
  onMarkRead?: (id: string) => void;
}) {
  const order = item.orderReceipt;
  const credit = item.creditReceipt;
  const tone = notificationTone(item.type);
  const href = notificationHref(item, staff);

  const stepMeta = order
    ? resolveOrderSteps(order.status)
    : credit
      ? {
          completedSegments: 4,
          nextLabel: "Saldo Aktif",
          tone: credit.amount >= 0 ? ("success" as const) : ("pending" as const),
          statusBadge: credit.amount >= 0 ? "Berhasil" : "Terpakai",
        }
      : {
          completedSegments: /failed|reject|cancel|refund/i.test(item.type) ? 4 : 3,
          nextLabel: tone.label,
          tone: /failed|reject|cancel|refund/i.test(item.type)
            ? ("danger" as const)
            : /verified|approved|paid|complete|selesai/i.test(item.type)
              ? ("success" as const)
              : ("pending" as const),
          statusBadge: tone.label,
        };

  const methodLabel = order
    ? resolvePaymentMethodLabel(
        order.paymentMethod,
        order.paymentProvider,
        order.creditUsed,
        order.amountDue,
      )
    : credit
      ? "Dompet Saldo Ebrystore"
      : null;

  const copyValue =
    order?.orderNumber ??
    order?.paymentNumber ??
    (credit ? `SLD-${credit.ledgerId.slice(0, 8).toUpperCase()}` : null);

  const CrestIcon =
    stepMeta.tone === "danger"
      ? /refund/i.test(item.type)
        ? RotateCcw
        : TriangleAlert
      : credit
        ? Wallet
        : order?.status === "pending_payment"
          ? Clock
          : /store|seller/i.test(item.type)
            ? Store
            : stepMeta.tone === "success"
              ? BadgeCheck
              : PackageCheck;

  return (
    <div className="mx-auto w-full max-w-[440px]">
      <div className="relative overflow-hidden rounded-[26px] border border-border/80 bg-white shadow-[0_10px_32px_rgba(15,23,42,0.06)] dark:bg-[#11161C] dark:shadow-none">
        {/* Bagian Atas Tiket: Progres Tersegmentasi + Lencana Status */}
        <div className="px-6 pb-6 pt-5">
          {/* Header & Segmented Progress Bar */}
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-foreground">{tone.label}</span>
            <span className="tabular-nums text-muted-foreground">
              {relativeTime(item.created_at)}
            </span>
          </div>

          <div
            className="mt-3 grid grid-cols-4 gap-1.5"
            aria-label={`Progres transaksi ${stepMeta.completedSegments} dari 4 tahap`}
          >
            {[1, 2, 3, 4].map((idx) => {
              const filled = idx <= stepMeta.completedSegments;
              return (
                <span
                  key={idx}
                  className={cn(
                    "h-1.5 rounded-full transition-colors",
                    !filled
                      ? "bg-muted"
                      : stepMeta.tone === "danger"
                        ? "bg-destructive"
                        : stepMeta.tone === "pending"
                          ? "bg-amber-500"
                          : "bg-emerald-600 dark:bg-emerald-500",
                  )}
                />
              );
            })}
          </div>

          {/* Lencana Verifikasi di dalam wadah netral tenang */}
          <div className="mt-5 flex flex-col items-center rounded-2xl bg-[#F6F8F7] px-5 py-6 text-center dark:bg-white/[0.03]">
            <div
              className={cn(
                "grid size-14 place-items-center rounded-full ring-8",
                stepMeta.tone === "danger"
                  ? "bg-destructive text-destructive-foreground ring-destructive/12"
                  : stepMeta.tone === "pending"
                    ? "bg-amber-500 text-white ring-amber-500/15"
                    : "bg-emerald-600 text-white ring-emerald-500/15",
              )}
            >
              <CrestIcon className="size-7" strokeWidth={2} aria-hidden="true" />
            </div>

            <h2 className="mt-4 text-balance font-display text-[19px] font-bold leading-snug tracking-[-0.02em] text-foreground">
              {item.title}
            </h2>
            <p className="mt-1.5 max-w-[330px] text-pretty text-xs leading-relaxed text-muted-foreground">
              {item.message}
            </p>
          </div>

          {/* Kolom Nomor Pesanan dengan Tombol Salin */}
          {copyValue ? (
            <div className="mt-4">
              <OrderNumberCopyField
                label={order ? "Nomor Pesanan" : "Referensi Transaksi"}
                value={copyValue}
              />
            </div>
          ) : null}
        </div>

        {/* Garis Perforasi Tiket dengan Takik Lingkaran Kiri & Kanan */}
        <div className="relative flex items-center px-4" aria-hidden="true">
          <span className="-ml-7 size-6 shrink-0 rounded-full border border-border/80 bg-[#F4F6F9] dark:bg-[#080B0F]" />
          <span className="h-px flex-1 border-t border-dashed border-border" />
          <span className="-mr-7 size-6 shrink-0 rounded-full border border-border/80 bg-[#F4F6F9] dark:bg-[#080B0F]" />
        </div>

        {/* Bagian Bawah Tiket: Rincian Pembayaran & Rincian Produk */}
        <div className="space-y-4 px-6 pb-6 pt-5">
          {order ? (
            <>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  Detail Pembayaran
                </p>
                <dl className="mt-2.5 space-y-2 text-[12.5px]">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">Waktu Transaksi</dt>
                    <dd className="text-right font-medium tabular-nums text-foreground">
                      {formatWibLong(order.paidAt ?? order.createdAt)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">Status Pembayaran</dt>
                    <dd>
                      <span
                        className={cn(
                          "inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold",
                          stepMeta.tone === "danger"
                            ? "bg-destructive/12 text-destructive"
                            : stepMeta.tone === "pending"
                              ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                              : "bg-emerald-600 text-white",
                        )}
                      >
                        {stepMeta.statusBadge}
                      </span>
                    </dd>
                  </div>
                </dl>

                {methodLabel ? (
                  <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-muted/50 px-3 py-2 text-xs">
                    <span className="text-muted-foreground">Metode</span>
                    <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                      <CreditCard className="size-3.5 text-primary" aria-hidden="true" />
                      {methodLabel}
                    </span>
                  </div>
                ) : null}
              </div>

              <div className="border-t border-dashed border-border/80 pt-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  Detail Produk
                </p>
                <dl className="mt-2.5 space-y-2 text-[12.5px]">
                  <div className="flex items-start justify-between gap-3">
                    <dt className="min-w-0 flex-1 text-foreground">
                      {order.itemName}
                      {order.itemQuantity > 1 ? (
                        <span className="ml-1 text-muted-foreground">x{order.itemQuantity}</span>
                      ) : null}
                    </dt>
                    <dd className="shrink-0 font-medium tabular-nums text-foreground">
                      {formatRupiah(order.subtotal)}
                    </dd>
                  </div>
                  {order.adminFee > 0 ? (
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">Biaya Layanan</dt>
                      <dd className="font-medium tabular-nums text-foreground">
                        {formatRupiah(order.adminFee)}
                      </dd>
                    </div>
                  ) : null}
                  {order.creditUsed > 0 ? (
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">Saldo Ebrystore</dt>
                      <dd className="rounded bg-emerald-500/12 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                        -{formatRupiah(order.creditUsed)}
                      </dd>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-2.5 text-[14px]">
                    <dt className="font-semibold text-foreground">Total Pembayaran</dt>
                    <dd className="font-display font-bold tabular-nums text-foreground">
                      {formatRupiah(order.total)}
                    </dd>
                  </div>
                </dl>
              </div>
            </>
          ) : credit ? (
            <dl className="space-y-2.5 text-[12.5px]">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Waktu</dt>
                <dd className="font-medium tabular-nums text-foreground">
                  {formatWibLong(credit.createdAt)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Nominal Mutasi</dt>
                <dd
                  className={cn(
                    "font-display text-sm font-bold tabular-nums",
                    credit.amount >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-foreground",
                  )}
                >
                  {credit.amount >= 0 ? "+" : "-"}
                  {formatRupiah(Math.abs(credit.amount))}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-2.5">
                <dt className="font-semibold text-foreground">Saldo Akhir</dt>
                <dd className="font-display text-sm font-bold tabular-nums text-foreground">
                  {formatRupiah(credit.balanceAfter)}
                </dd>
              </div>
            </dl>
          ) : (
            <dl className="space-y-2 text-[12.5px]">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Kategori</dt>
                <dd className="font-medium text-foreground">{tone.label}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Waktu</dt>
                <dd className="font-medium tabular-nums text-foreground">
                  {formatWibLong(item.created_at)}
                </dd>
              </div>
            </dl>
          )}

          {/* Tombol Aksi Utama & Unduh Struk PDF */}
          <div className="flex flex-col gap-2 pt-2 sm:flex-row">
            {href ? (
              <Link
                to={href.to as never}
                params={href.params as never}
                onClick={() => {
                  if (!item.read_at && onMarkRead) onMarkRead(item.id);
                }}
                className="ios-press inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-emerald-700 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-emerald-600 dark:hover:bg-emerald-500"
              >
                <span>{primaryCtaLabel(item, staff)}</span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            ) : null}

            <button
              type="button"
              onClick={() => printReceiptPdf(item)}
              className="ios-press inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full border border-border/80 bg-muted/45 px-4 text-[13px] font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Download className="size-3.5 text-muted-foreground" aria-hidden="true" />
              <span>Unduh Struk PDF</span>
            </button>
          </div>
        </div>

        {/* Tepi Bawah Bergerigi Halus Bergaya Struk */}
        <div className="h-3 w-full overflow-hidden text-[#F4F6F9] dark:text-[#080B0F]" aria-hidden="true">
          <svg
            viewBox="0 0 400 12"
            preserveAspectRatio="none"
            className="h-full w-full fill-current"
          >
            <path d="M0,12 Q10,0 20,12 T40,12 T60,12 T80,12 T100,12 T120,12 T140,12 T160,12 T180,12 T200,12 T220,12 T240,12 T260,12 T280,12 T300,12 T320,12 T340,12 T360,12 T380,12 T400,12 L400,12 L0,12 Z" />
          </svg>
        </div>
      </div>
    </div>
  );
}
