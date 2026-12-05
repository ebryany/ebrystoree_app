import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  BadgeCheck,
  Check,
  Clock,
  Copy,
  CreditCard,
  Download,
  Package,
  RotateCcw,
  TriangleAlert,
  Wallet,
  X,
} from "lucide-react";

import { formatRupiah } from "@/lib/format";
import { cn } from "@/lib/utils";

let lastTicketCopyAnnouncement = "";

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatWibDateTime(iso: string | null | undefined): string {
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

function resolvePaymentMethodText(
  method?: string | null,
  provider?: string | null,
  creditUsed?: number,
  amountDue?: number,
): string {
  if ((creditUsed ?? 0) > 0 && (amountDue ?? 0) <= 0) return "Saldo Ebrystore";
  const m = (method ?? "").toLowerCase();
  const p = (provider ?? "").toLowerCase();
  if (p === "digitalpedia") return "QRIS Otomatis (DigitalPedia)";
  if (p === "sennpayy") return "QRIS Otomatis (SennPayy)";
  if (p === "shopeepay") return "ShopeePay QRIS";
  if (m === "qris" || p === "sumopod") return "QRIS Otomatis";
  if (m === "manual_transfer" || p === "manual") return "Transfer Manual DANA";
  if (m === "credit" || p === "credit") return "Saldo Ebrystore";
  return "Pembayaran Resmi Ebrystore";
}

function resolveTicketState(status: string, paymentStatus?: string | null): {
  segments: number;
  headline: string;
  subtitle: string;
  badge: string;
  tone: "success" | "pending" | "danger";
} {
  const s = status.toLowerCase();
  const ps = (paymentStatus ?? "").toLowerCase();

  if (s === "completed") {
    return {
      segments: 4,
      headline: "Pesanan Selesai!",
      subtitle: "Terima kasih sudah berbelanja di Ebrystore. Struk resmi tersimpan di akun Anda.",
      badge: "Selesai",
      tone: "success",
    };
  }
  if (s === "paid") {
    return {
      segments: 4,
      headline: "Pembayaran Berhasil!",
      subtitle: "Pesanan Anda terkonfirmasi lunas. Akses produk dan detail pengiriman tersedia di halaman ini.",
      badge: "Berhasil",
      tone: "success",
    };
  }
  if (
    s === "in_progress" ||
    s === "academic_review" ||
    s === "waiting_assignment" ||
    s === "assigned" ||
    s === "queued" ||
    s === "waiting_customer_data" ||
    s === "waiting_customer_review"
  ) {
    return {
      segments: 3,
      headline: "Pesanan Sedang Diproses",
      subtitle: "Pembayaran telah diterima dan pesanan Anda sedang ditangani sesuai alur layanan.",
      badge: "Diproses",
      tone: "success",
    };
  }
  if (s === "payment_under_review" || ps === "waiting_verification" || ps === "under_review") {
    return {
      segments: 2,
      headline: "Bukti Pembayaran Diperiksa",
      subtitle: "Tim finance sedang memverifikasi transfer Anda. Status akan diperbarui otomatis.",
      badge: "Diperiksa",
      tone: "pending",
    };
  }
  if (s === "refund_requested" || s === "refund_processing" || s === "refunded") {
    return {
      segments: 4,
      headline: s === "refunded" ? "Dana Telah Direfund" : "Pengajuan Refund Diproses",
      subtitle:
        s === "refunded"
          ? "Dana refund telah dikembalikan ke Saldo Ebrystore akun Anda."
          : "Permintaan refund Anda sedang ditinjau oleh tim Ebrystore.",
      badge: s === "refunded" ? "Direfund" : "Proses Refund",
      tone: "danger",
    };
  }
  if (s === "cancelled" || s === "expired") {
    return {
      segments: 1,
      headline: s === "expired" ? "Tagihan Kedaluwarsa" : "Pesanan Dibatalkan",
      subtitle:
        s === "expired"
          ? "Batas waktu pembayaran berakhir. Buat pesanan baru kapan saja jika masih diperlukan."
          : "Pesanan ini telah dibatalkan dan tidak lagi menunggu pembayaran.",
      badge: s === "expired" ? "Kedaluwarsa" : "Dibatalkan",
      tone: "danger",
    };
  }
  return {
    segments: 2,
    headline: "Menunggu Pembayaran",
    subtitle: "Selesaikan pembayaran sebelum batas waktu berakhir agar pesanan langsung diproses.",
    badge: "Menunggu",
    tone: "pending",
  };
}

/**
 * Bidang salin Nomor Pesanan / Tagihan aksesibel (modern-web-guidance: copy-button).
 * - Region `role="status"` berada di luar `<button>`.
 * - Tombol tidak pernah di-disable selama feedback tampil agar fokus keyboard tidak hilang.
 */
function TicketCopyField({ label, value }: { label: string; value: string }) {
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
    if (msg === lastTicketCopyAnnouncement) msg += "\u00A0";
    lastTicketCopyAnnouncement = msg;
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
          className="truncate font-mono text-[13px] font-semibold tracking-tight text-foreground tabular-nums"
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
            className="inline-flex min-h-8 min-w-[72px] items-center justify-center gap-1.5 rounded-xl border border-border/75 bg-background px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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

export type OrderReceiptLineItem = {
  id?: string;
  name: string;
  quantity: number;
  total: number;
};

export type OrderReceiptTicketProps = {
  orderNumber: string;
  status: string;
  createdAt: string;
  paidAt?: string | null;
  subtotal: number;
  adminFee: number;
  creditUsed: number;
  amountDue: number;
  total: number;
  items: OrderReceiptLineItem[];
  paymentNumber?: string | null;
  paymentMethod?: string | null;
  paymentProvider?: string | null;
  paymentStatus?: string | null;
  /** Slot data produk digital (email/password, kode/link, unduh, & konfirmasi penerimaan) langsung di dalam struk. */
  productAccessSlot?: ReactNode;
  /** CTA utama opsional (contoh: "Buka Produk Saya" atau "Detail Pesanan"). */
  primaryAction?: { label: string; to: string; params?: Record<string, string>; onClick?: () => void };
  /** Mode ringkas untuk Quick Checkout Sheet. */
  compact?: boolean;
  /** Warna latar belakang di luar tiket agar takik samping & tepi bergerigi menyatu mulus. */
  cutoutBgClass?: string;
  cutoutTextClass?: string;
};

function printOrderTicketPdf(props: OrderReceiptTicketProps, statusBadge: string, methodText: string) {
  if (typeof window === "undefined") return;
  const win = window.open("", "_blank", "noopener,noreferrer,width=520,height=760");
  if (!win) return;

  const paymentRows: Array<[string, string]> = [
    ["Nomor Pesanan", props.orderNumber],
    ...(props.paymentNumber ? [["Nomor Tagihan", props.paymentNumber] as [string, string]] : []),
    ["Waktu Transaksi", formatWibDateTime(props.paidAt ?? props.createdAt)],
    ["Metode Pembayaran", methodText],
    ["Status", statusBadge],
  ];

  const productRows: Array<[string, string]> = [
    ...props.items.map(
      (it): [string, string] => [
        it.quantity > 1 ? `${it.name} x${it.quantity}` : it.name,
        formatRupiah(it.total),
      ],
    ),
    ...(props.adminFee > 0 ? [["Biaya Layanan", formatRupiah(props.adminFee)] as [string, string]] : []),
    ...(props.creditUsed > 0
      ? [["Potongan Saldo Ebrystore", `-${formatRupiah(props.creditUsed)}`] as [string, string]]
      : []),
    ["Total Pembayaran", formatRupiah(props.total)],
  ];

  const html = `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>Struk ${escapeHtml(props.orderNumber)} - Ebrystore</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #f4f6f9; color: #0f172a; margin: 0; padding: 28px; }
  .ticket { max-width: 440px; margin: 0 auto; background: #fff; border-radius: 18px; border: 1px solid #e2e8f0; padding: 28px; }
  .brand { font-size: 11px; font-weight: 700; letter-spacing: 0.1em; color: #0f5c5c; text-transform: uppercase; text-align: center; }
  h1 { font-size: 20px; text-align: center; margin: 10px 0 4px; }
  .sub { font-size: 12px; color: #64748b; text-align: center; margin: 0 0 18px; }
  h2 { font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: #64748b; margin: 0 0 8px; }
  hr { border: 0; border-top: 1.5px dashed #cbd5e1; margin: 16px 0; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  td { padding: 6px 0; vertical-align: top; }
  td:first-child { color: #64748b; padding-right: 12px; }
  td:last-child { text-align: right; font-weight: 600; font-variant-numeric: tabular-nums; }
  tr.total td { border-top: 1px solid #e2e8f0; padding-top: 10px; font-size: 14px; color: #0f172a; font-weight: 700; }
  .foot { margin-top: 20px; text-align: center; font-size: 11px; color: #64748b; }
  @media print { body { background: #fff; padding: 0; } .ticket { border: none; } }
</style>
</head>
<body>
  <div class="ticket">
    <div class="brand">Ebrystore Official Receipt</div>
    <h1>Struk Transaksi Pesanan</h1>
    <p class="sub">Dokumen pembayaran resmi app.ebrystore.my.id</p>
    <hr />
    <h2>Detail Pembayaran</h2>
    <table>
      ${paymentRows.map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`).join("")}
    </table>
    <hr />
    <h2>Detail Produk</h2>
    <table>
      ${productRows
        .map(([k, v], i) => {
          const cls = i === productRows.length - 1 ? ' class="total"' : "";
          return `<tr${cls}><td>${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`;
        })
        .join("")}
    </table>
    <hr />
    <p class="foot">Dicetak pada ${escapeHtml(formatWibDateTime(new Date().toISOString()))}</p>
  </div>
  <script>window.onload = function () { window.print(); };</script>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
}

/**
 * Kartu Struk Tiket Resmi Pesanan Marketplace (langsung muncul saat order berhasil dibayar
 * di halaman Detail Pesanan `/dashboard/pesanan/$id` dan Quick Checkout Sheet).
 */
export function OrderReceiptTicket(props: OrderReceiptTicketProps) {
  const {
    orderNumber,
    status,
    createdAt,
    paidAt,
    adminFee,
    creditUsed,
    amountDue,
    total,
    items,
    paymentNumber,
    paymentMethod,
    paymentProvider,
    paymentStatus,
    productAccessSlot,
    primaryAction,
    compact = false,
    cutoutBgClass = "bg-[#F4F6F9] dark:bg-[#080B0F]",
    cutoutTextClass = "text-[#F4F6F9] dark:text-[#080B0F]",
  } = props;

  const state = resolveTicketState(status, paymentStatus);
  const methodText = resolvePaymentMethodText(paymentMethod, paymentProvider, creditUsed, amountDue);

  const CrestIcon =
    state.tone === "danger"
      ? /refund/i.test(status)
        ? RotateCcw
        : TriangleAlert
      : state.tone === "pending"
        ? Clock
        : BadgeCheck;

  return (
    <div className="mx-auto w-full max-w-[440px]">
      <div className="relative overflow-hidden rounded-[26px] border border-border/80 bg-white shadow-[0_10px_32px_rgba(15,23,42,0.06)] dark:bg-[#11161C] dark:shadow-none">
        {/* Bagian Atas Tiket: Progres 4 Segmen + Lencana Verifikasi + Salin Nomor Pesanan */}
        <div className={cn(compact ? "px-5 pb-4 pt-4" : "px-6 pb-5 pt-5")}>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-foreground">Struk Pesanan Resmi</span>
            <span
              className={cn(
                "rounded-md px-2 py-0.5 text-[11px] font-semibold",
                state.tone === "danger"
                  ? "bg-destructive/12 text-destructive"
                  : state.tone === "pending"
                    ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                    : "bg-emerald-600 text-white",
              )}
            >
              {state.badge}
            </span>
          </div>

          <div
            className="mt-3 grid grid-cols-4 gap-1.5"
            aria-label={`Progres pesanan ${state.segments} dari 4 tahap`}
          >
            {[1, 2, 3, 4].map((idx) => {
              const filled = idx <= state.segments;
              return (
                <span
                  key={idx}
                  className={cn(
                    "h-1.5 rounded-full transition-colors",
                    !filled
                      ? "bg-muted"
                      : state.tone === "danger"
                        ? "bg-destructive"
                        : state.tone === "pending"
                          ? "bg-amber-500"
                          : "bg-emerald-600 dark:bg-emerald-500",
                  )}
                />
              );
            })}
          </div>

          <div
            className={cn(
              "mt-4 flex flex-col items-center rounded-2xl bg-[#F6F8F7] text-center dark:bg-white/[0.03]",
              compact ? "px-4 py-4" : "px-5 py-6",
            )}
          >
            <div
              className={cn(
                "grid place-items-center rounded-full ring-8",
                compact ? "size-11" : "size-14",
                state.tone === "danger"
                  ? "bg-destructive text-destructive-foreground ring-destructive/12"
                  : state.tone === "pending"
                    ? "bg-amber-500 text-white ring-amber-500/15"
                    : "bg-emerald-600 text-white ring-emerald-500/15",
              )}
            >
              <CrestIcon className={compact ? "size-5" : "size-7"} strokeWidth={2} aria-hidden="true" />
            </div>

            <h2
              className={cn(
                "text-balance font-display font-bold leading-snug tracking-[-0.02em] text-foreground",
                compact ? "mt-3 text-[17px]" : "mt-4 text-[19px]",
              )}
            >
              {state.headline}
            </h2>
            <p className="mt-1 max-w-[320px] text-pretty text-xs leading-relaxed text-muted-foreground">
              {state.subtitle}
            </p>
          </div>

          <div className="mt-4">
            <TicketCopyField label="Nomor Pesanan" value={orderNumber} />
          </div>
        </div>

        {/* Garis Perforasi Tiket dengan Takik Samping */}
        <div className="relative flex items-center px-4" aria-hidden="true">
          <span className={cn("-ml-7 size-6 shrink-0 rounded-full border border-border/80", cutoutBgClass)} />
          <span className="h-px flex-1 border-t border-dashed border-border" />
          <span className={cn("-mr-7 size-6 shrink-0 rounded-full border border-border/80", cutoutBgClass)} />
        </div>

        {/* Bagian Bawah Tiket: Data Produk Langsung + Detail Pembayaran & Detail Produk */}
        <div className={cn("space-y-4", compact ? "px-5 pb-5 pt-4" : "px-6 pb-6 pt-5")}>
          {productAccessSlot ? (
            <div className="border-b border-dashed border-border/80 pb-4">
              {productAccessSlot}
            </div>
          ) : null}

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              Detail Pembayaran
            </p>
            <dl className="mt-2.5 space-y-2 text-[12.5px]">
              {paymentNumber ? (
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">Nomor Tagihan</dt>
                  <dd className="truncate font-mono text-xs font-medium text-foreground tabular-nums">
                    {paymentNumber}
                  </dd>
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Waktu Transaksi</dt>
                <dd className="text-right font-medium tabular-nums text-foreground">
                  {formatWibDateTime(paidAt ?? createdAt)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Status Pembayaran</dt>
                <dd>
                  <span
                    className={cn(
                      "inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold",
                      state.tone === "danger"
                        ? "bg-destructive/12 text-destructive"
                        : state.tone === "pending"
                          ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                          : "bg-emerald-600 text-white",
                    )}
                  >
                    {state.badge}
                  </span>
                </dd>
              </div>
            </dl>

            <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-muted/50 px-3 py-2 text-xs">
              <span className="text-muted-foreground">Metode</span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                <CreditCard className="size-3.5 text-primary" aria-hidden="true" />
                {methodText}
              </span>
            </div>
          </div>

          <div className="border-t border-dashed border-border/80 pt-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              Detail Produk
            </p>
            <dl className="mt-2.5 space-y-2 text-[12.5px]">
              {items.map((item, index) => (
                <div key={item.id ?? `${item.name}-${index}`} className="flex items-start justify-between gap-3">
                  <dt className="flex min-w-0 flex-1 items-start gap-1.5 text-foreground">
                    <Package className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="min-w-0 break-words">
                      {item.name}
                      {item.quantity > 1 ? (
                        <span className="ml-1 text-muted-foreground">x{item.quantity}</span>
                      ) : null}
                    </span>
                  </dt>
                  <dd className="shrink-0 font-medium tabular-nums text-foreground">
                    {formatRupiah(item.total)}
                  </dd>
                </div>
              ))}
              {adminFee > 0 ? (
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">Biaya Layanan</dt>
                  <dd className="font-medium tabular-nums text-foreground">
                    {formatRupiah(adminFee)}
                  </dd>
                </div>
              ) : null}
              {creditUsed > 0 ? (
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-muted-foreground">Potongan Saldo</dt>
                  <dd className="rounded bg-emerald-500/12 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                    -{formatRupiah(creditUsed)}
                  </dd>
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-2.5 text-[14px]">
                <dt className="font-semibold text-foreground">Total Pembayaran</dt>
                <dd className="font-display font-bold tabular-nums text-foreground">
                  {formatRupiah(total)}
                </dd>
              </div>
            </dl>
          </div>

          <div className="flex flex-col gap-2 pt-1 sm:flex-row">
            {primaryAction ? (
              <Link
                to={primaryAction.to as never}
                params={primaryAction.params as never}
                onClick={primaryAction.onClick}
                className="ios-press inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-emerald-700 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-emerald-600 dark:hover:bg-emerald-500"
              >
                <span>{primaryAction.label}</span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            ) : null}

            <button
              type="button"
              onClick={() => printOrderTicketPdf(props, state.badge, methodText)}
              className="ios-press inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full border border-border/80 bg-muted/45 px-4 text-[13px] font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Download className="size-3.5 text-muted-foreground" aria-hidden="true" />
              <span>Unduh Struk PDF</span>
            </button>
          </div>
        </div>

        {/* Tepi Bawah Bergerigi Halus Bergaya Struk */}
        <div className={cn("h-3 w-full overflow-hidden", cutoutTextClass)} aria-hidden="true">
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

export type TopUpReceiptData = {
  topupNumber: string;
  amount: number;
  balanceAfter?: number | null;
  provider?: string | null;
  paidAt: string;
};

/**
 * Struk Tiket Top-Up Saldo Berhasil (muncul instan setelah pembayaran isi saldo lunas di `/dashboard/saldo`).
 */
export function TopUpReceiptTicket({
  receipt,
  onClose,
}: {
  receipt: TopUpReceiptData;
  onClose: () => void;
}) {
  const methodLabel =
    receipt.provider === "digitalpedia"
      ? "QRIS Otomatis (DigitalPedia)"
      : receipt.provider === "sennpayy"
        ? "QRIS Otomatis (SennPayy)"
        : receipt.provider === "manual"
          ? "Transfer Manual"
          : "QRIS Otomatis";

  function printTopupPdf() {
    if (typeof window === "undefined") return;
    const win = window.open("", "_blank", "noopener,noreferrer,width=500,height=680");
    if (!win) return;
    const rows: Array<[string, string]> = [
      ["Nomor Tagihan", receipt.topupNumber],
      ["Waktu Transaksi", formatWibDateTime(receipt.paidAt)],
      ["Nominal Saldo Masuk", `+${formatRupiah(receipt.amount)}`],
      ...(typeof receipt.balanceAfter === "number"
        ? [["Saldo Akhir", formatRupiah(receipt.balanceAfter)] as [string, string]]
        : []),
      ["Metode Pembayaran", methodLabel],
      ["Status", "Berhasil"],
    ];
    const html = `<!doctype html>
<html lang="id"><head><meta charset="utf-8" /><title>Struk Top-up ${escapeHtml(receipt.topupNumber)} - Ebrystore</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #f4f6f9; color: #0f172a; margin: 0; padding: 28px; }
  .ticket { max-width: 420px; margin: 0 auto; background: #fff; border-radius: 18px; border: 1px solid #e2e8f0; padding: 28px; }
  h1 { font-size: 20px; text-align: center; margin: 8px 0 4px; }
  .sub { font-size: 12px; color: #64748b; text-align: center; margin: 0 0 18px; }
  hr { border: 0; border-top: 1.5px dashed #cbd5e1; margin: 16px 0; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  td { padding: 7px 0; }
  td:first-child { color: #64748b; }
  td:last-child { text-align: right; font-weight: 600; font-variant-numeric: tabular-nums; }
  @media print { body { background: #fff; padding: 0; } .ticket { border: none; } }
</style></head>
<body><div class="ticket">
  <h1>Top-up Saldo Berhasil</h1>
  <p class="sub">Ebrystore Official Receipt</p>
  <hr />
  <table>${rows.map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`).join("")}</table>
</div><script>window.onload = function () { window.print(); };</script></body></html>`;
    win.document.open();
    win.document.write(html);
    win.document.close();
  }

  return (
    <div className="rounded-[24px] bg-[#EEF2FF]/70 p-4 dark:bg-[#080B0F] sm:p-6">
      <div className="relative mx-auto max-w-[400px] overflow-hidden rounded-[24px] border border-border/80 bg-white shadow-[0_10px_28px_rgba(15,23,42,0.06)] dark:bg-[#11161C] dark:shadow-none">
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup struk top-up"
          className="absolute right-3.5 top-3.5 grid size-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" aria-hidden="true" />
        </button>

        <div className="px-6 pb-5 pt-7 text-center">
          <div className="mx-auto grid size-14 place-items-center rounded-full bg-emerald-600 text-white ring-8 ring-emerald-500/15">
            <BadgeCheck className="size-7" strokeWidth={2} aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-[19px] font-bold tracking-[-0.02em] text-foreground">
            Top-up Berhasil
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Terima kasih! Saldo Ebrystore Anda siap dipakai.
          </p>

          <dl className="mt-5 space-y-2 text-left text-[12.5px]">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Nomor Tagihan</dt>
              <dd className="font-mono text-xs font-semibold tabular-nums text-foreground">
                {receipt.topupNumber}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Tanggal &amp; Waktu</dt>
              <dd className="font-medium tabular-nums text-foreground">
                {formatWibDateTime(receipt.paidAt)}
              </dd>
            </div>
          </dl>
        </div>

        {/* Perforasi dengan takik samping */}
        <div className="relative flex items-center px-4" aria-hidden="true">
          <span className="-ml-7 size-6 shrink-0 rounded-full border border-border/80 bg-[#EEF2FF] dark:bg-[#080B0F]" />
          <span className="h-px flex-1 border-t border-dashed border-border" />
          <span className="-mr-7 size-6 shrink-0 rounded-full border border-border/80 bg-[#EEF2FF] dark:bg-[#080B0F]" />
        </div>

        <div className="space-y-4 px-6 pb-6 pt-5">
          <dl className="space-y-2.5 text-[12.5px]">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Paket</dt>
              <dd className="font-semibold text-foreground">Isi Saldo Ebrystore</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Saldo Masuk</dt>
              <dd className="font-display text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                +{formatRupiah(receipt.amount)}
              </dd>
            </div>
            {typeof receipt.balanceAfter === "number" ? (
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Saldo Aktif</dt>
                <dd className="font-display text-sm font-bold tabular-nums text-foreground">
                  {formatRupiah(receipt.balanceAfter)}
                </dd>
              </div>
            ) : null}
          </dl>

          <div className="flex items-center justify-between gap-2 rounded-xl bg-muted/55 px-3.5 py-2.5 text-xs">
            <span className="text-muted-foreground">Metode pembayaran</span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
              <Wallet className="size-3.5 text-primary" aria-hidden="true" />
              {methodLabel}
            </span>
          </div>

          <button
            type="button"
            onClick={printTopupPdf}
            className="ios-press inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full border border-border/80 bg-muted/45 px-4 text-[13px] font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Download className="size-3.5 text-muted-foreground" aria-hidden="true" />
            <span>Unduh Struk PDF</span>
          </button>
        </div>
      </div>
    </div>
  );
}
