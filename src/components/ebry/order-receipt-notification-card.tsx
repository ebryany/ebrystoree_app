import { useEffect, useId, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  RotateCcw,
  XCircle,
} from "lucide-react";

import type { EnrichedNotificationDTO } from "@/lib/notifications.functions";
import {
  notificationHref,
  notificationTone,
  relativeTime,
} from "@/components/ebry/notification-meta";
import { useWebsiteSettings } from "@/hooks/use-website-settings";
import { formatRupiah } from "@/lib/format";
import { cn, isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";

const DEFAULT_BRAND_MARK = "/brand/ebrystore-logo-mark.png";

let lastCopyAnnouncement = "";

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function resolveSafeBrandLogo(rawUrl: unknown): string {
  if (typeof rawUrl === "string") {
    const trimmed = rawUrl.trim();
    if (trimmed && isRenderableImageUrl(trimmed)) {
      return optimizedMediaUrl(trimmed, 96);
    }
  }
  return DEFAULT_BRAND_MARK;
}

function toPrintableLogoUrl(logoSrc: string): string {
  if (logoSrc.startsWith("https://")) return logoSrc;
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  if (logoSrc.startsWith("/") && !logoSrc.startsWith("//")) return `${origin}${logoSrc}`;
  return `${origin}${DEFAULT_BRAND_MARK}`;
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
  if (p === "digitalpedia") return "QRIS Otomatis (DigitalPedia)";
  if (p === "sennpayy") return "QRIS Otomatis (SennPayy)";
  if (p === "shopeepay") return "ShopeePay QRIS";
  if (m === "qris" || p === "sumopod") return "QRIS Otomatis";
  if (m === "manual_transfer" || p === "manual") return "Transfer Manual DANA";
  if (m === "credit") return "Saldo Ebrystore";
  return "Pembayaran Resmi Ebrystore";
}

function resolveOrderMeta(status: string): {
  tone: "success" | "pending" | "danger";
  statusLabel: string;
} {
  const s = status.toLowerCase();
  if (s === "completed") return { tone: "success", statusLabel: "Selesai" };
  if (s === "paid") return { tone: "success", statusLabel: "Berhasil" };
  if (s === "in_progress" || s === "academic_review" || s === "waiting_assignment") {
    return { tone: "success", statusLabel: "Diproses" };
  }
  if (s === "pending_payment" || s === "awaiting_payment" || s === "awaiting_verification") {
    return { tone: "pending", statusLabel: "Menunggu" };
  }
  if (s === "refund_requested" || s === "refund_processing" || s === "refunded") {
    return { tone: "danger", statusLabel: s === "refunded" ? "Direfund" : "Proses Refund" };
  }
  if (s === "cancelled" || s === "expired") {
    return { tone: "danger", statusLabel: s === "expired" ? "Kedaluwarsa" : "Dibatalkan" };
  }
  return { tone: "success", statusLabel: "Aktif" };
}

function primaryCtaLabel(item: EnrichedNotificationDTO, staff: boolean): string {
  if (item.orderReceipt) {
    return item.orderReceipt.status === "pending_payment" ||
      item.orderReceipt.status === "awaiting_payment"
      ? "Bayar Sekarang"
      : "Lihat Detail Pesanan";
  }
  if (item.creditReceipt) return "Lihat Saldo Saya";
  switch (item.related_type) {
    case "payout":
      return staff ? "Tinjau Penarikan" : "Buka Keuangan Toko";
    case "payment":
      return "Tinjau Pembayaran";
    case "refund":
      return "Tinjau Refund";
    case "store":
      return staff ? "Tinjau Toko Seller" : "Buka Dashboard Toko";
    case "product_inquiry":
      return "Buka Percakapan";
    default:
      return "Buka Detail";
  }
}

function NotificationBrandSquircle({ logoUrl, brandName }: { logoUrl: string; brandName: string }) {
  const [src, setSrc] = useState(logoUrl);
  const [fallbackGlyph, setFallbackGlyph] = useState(false);

  useEffect(() => {
    setSrc(logoUrl);
    setFallbackGlyph(false);
  }, [logoUrl]);

  return (
    <span
      aria-hidden="true"
      className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-[14px] bg-white p-2.5 ring-1 ring-black/[0.08] shadow-[0_1px_3px_rgba(0,0,0,0.08)] dark:bg-white dark:ring-white/15"
    >
      {fallbackGlyph ? (
        <span className="font-display text-lg font-extrabold leading-none tracking-tight text-neutral-950">
          {(brandName.trim()[0] ?? "E").toUpperCase()}
        </span>
      ) : (
        <img
          src={src}
          alt=""
          width={28}
          height={28}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => {
            if (src !== DEFAULT_BRAND_MARK) setSrc(DEFAULT_BRAND_MARK);
            else setFallbackGlyph(true);
          }}
          className="size-full object-contain"
        />
      )}
    </span>
  );
}

/**
 * Tombol salin aksesibel mengikuti pedoman modern-web-guidance `copy-button`:
 * - Region `role="status"` berada di luar `<button>` agar selalu terbaca pembaca layar.
 * - Tidak menonaktifkan tombol selama feedback tampil agar fokus keyboard tidak lompat.
 * - Mengganti ikon Copy -> Check (bukan warna saja) dan menambah `\u00A0` saat pesan berulang.
 */
function OrderNumberCopyRow({ label, value }: { label: string; value: string }) {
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
    <div className="flex items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="text-[11.5px] font-medium text-neutral-500 dark:text-neutral-400">{label}</p>
        <code
          id={codeId}
          className="mt-0.5 block truncate font-mono text-[13px] font-semibold tracking-[-0.01em] text-neutral-950 tabular-nums dark:text-neutral-50"
        >
          {value}
        </code>
      </div>
      <span className="relative inline-flex shrink-0 items-center">
        <button
          type="button"
          aria-describedby={codeId}
          onClick={() => void handleCopy()}
          data-copied={state === "copied" ? "" : undefined}
          data-failed={state === "failed" ? "" : undefined}
          className="ios-press inline-flex min-h-8 min-w-[68px] items-center justify-center gap-1.5 rounded-lg bg-neutral-100 px-2.5 text-xs font-semibold text-neutral-900 transition-colors hover:bg-neutral-200/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-white/[0.08] dark:text-neutral-100 dark:hover:bg-white/[0.14]"
        >
          {state === "copied" ? (
            <>
              <Check className="size-3.5 text-primary" aria-hidden="true" />
              <span>Disalin</span>
            </>
          ) : (
            <>
              <Copy className="size-3.5 text-neutral-500 dark:text-neutral-400" aria-hidden="true" />
              <span>Salin</span>
            </>
          )}
        </button>
        <span
          role="status"
          className={cn(
            "pointer-events-none absolute -top-8 right-0 whitespace-nowrap rounded-md bg-neutral-900 px-2 py-0.5 text-[11px] font-medium text-white transition-opacity duration-150 motion-reduce:transition-none dark:bg-white dark:text-neutral-950",
            announcement ? "opacity-100" : "opacity-0",
          )}
        >
          {announcement}
        </span>
      </span>
    </div>
  );
}

/** Cetak / simpan struk PDF bersih dari jendela cetak terisolasi (zero raw HTML injection). */
function printReceiptPdf(item: EnrichedNotificationDTO, brandName: string, logoSrc: string) {
  if (typeof window === "undefined") return;
  const order = item.orderReceipt;
  const credit = item.creditReceipt;
  const win = window.open("", "_blank", "noopener,noreferrer,width=520,height=740");
  if (!win) return;

  const refNo =
    order?.orderNumber ??
    order?.paymentNumber ??
    credit?.ledgerId.slice(0, 12).toUpperCase() ??
    item.id.slice(0, 12).toUpperCase();
  const txTime = formatWibLong(order?.paidAt ?? order?.createdAt ?? credit?.createdAt ?? item.created_at);
  const method = order
    ? resolvePaymentMethodLabel(
        order.paymentMethod,
        order.paymentProvider,
        order.creditUsed,
        order.amountDue,
      )
    : credit
      ? "Saldo Ebrystore"
      : "Notifikasi Transaksi";

  const heroAmount = order
    ? formatRupiah(order.total)
    : credit
      ? `${credit.amount >= 0 ? "+" : "-"}${formatRupiah(Math.abs(credit.amount))}`
      : "";

  const rows: Array<[string, string]> = order
    ? [
        ["Nomor Pesanan", order.orderNumber],
        ...(order.paymentNumber ? [["Nomor Tagihan", order.paymentNumber] as [string, string]] : []),
        ["Waktu Transaksi", txTime],
        ["Metode", method],
        [
          "Item",
          order.itemQuantity > 1 ? `${order.itemName} x${order.itemQuantity}` : order.itemName,
        ],
        ["Subtotal", formatRupiah(order.subtotal)],
        ...(order.adminFee > 0 ? [["Biaya Layanan", formatRupiah(order.adminFee)] as [string, string]] : []),
        ...(order.creditUsed > 0
          ? [["Potongan Saldo", `-${formatRupiah(order.creditUsed)}`] as [string, string]]
          : []),
        ["Total Pembayaran", formatRupiah(order.total)],
      ]
    : credit
      ? [
          ["Referensi Mutasi", refNo],
          ["Waktu Transaksi", txTime],
          ["Keterangan", credit.note ?? item.title],
          ["Nominal", `${credit.amount >= 0 ? "+" : "-"}${formatRupiah(Math.abs(credit.amount))}`],
          ["Saldo Akhir", formatRupiah(credit.balanceAfter)],
        ]
      : [
          ["Referensi", refNo],
          ["Waktu", txTime],
          ["Judul", item.title],
          ["Ringkasan", item.message],
        ];

  const printableLogo = toPrintableLogoUrl(logoSrc);
  const html = `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>Struk ${escapeHtml(refNo)} - ${escapeHtml(brandName)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif; background: #f5f5f5; color: #111111; margin: 0; padding: 28px; }
  .sheet { max-width: 420px; margin: 0 auto; background: #ffffff; border-radius: 18px; border: 1px solid #e5e5e5; padding: 28px 24px; }
  .hero { text-align: center; padding-bottom: 18px; border-bottom: 1px solid #ebebeb; }
  .mark { width: 44px; height: 44px; margin: 0 auto 12px; border-radius: 12px; border: 1px solid #e5e5e5; display: flex; align-items: center; justify-content: center; padding: 8px; box-sizing: border-box; }
  .mark img { width: 100%; height: 100%; object-fit: contain; }
  .amount { font-size: 28px; font-weight: 700; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; margin: 0; }
  h1 { font-size: 16px; font-weight: 600; margin: 6px 0 2px; color: #111111; }
  .sub { font-size: 12px; color: #737373; margin: 0; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 14px; }
  td { padding: 8px 0; vertical-align: top; border-bottom: 1px solid #f2f2f2; }
  tr:last-child td { border-bottom: 0; }
  td:first-child { color: #737373; padding-right: 12px; }
  td:last-child { text-align: right; font-weight: 600; font-variant-numeric: tabular-nums; color: #111111; }
  .foot { margin-top: 20px; padding-top: 14px; border-top: 1px dashed #e5e5e5; text-align: center; font-size: 11px; color: #737373; }
  @media print { body { background: #ffffff; padding: 0; } .sheet { border: none; } }
</style>
</head>
<body>
  <div class="sheet">
    <div class="hero">
      <div class="mark"><img src="${escapeHtml(printableLogo)}" alt="" /></div>
      ${heroAmount ? `<p class="amount">${escapeHtml(heroAmount)}</p>` : ""}
      <h1>${escapeHtml(item.title)}</h1>
      <p class="sub">${escapeHtml(brandName)} · ${escapeHtml(txTime)}</p>
    </div>
    <table>
      ${rows.map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`).join("")}
    </table>
    <p class="foot">Struk transaksi resmi app.ebrystore.my.id · Dicetak ${escapeHtml(formatWibLong(new Date().toISOString()))}</p>
  </div>
  <script>window.onload = function () { window.print(); };</script>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
}

/**
 * Struk Transaksi untuk halaman Notifikasi (`/dashboard/notifikasi`) bergaya Apple Wallet / iPhone:
 * seragam dengan `OrderReceiptTicket`, memakai squircle logo E website, kanvas netral murni tanpa biru langit.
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
  const settings = useWebsiteSettings();
  const brandName = String(settings.store_name ?? "Ebrystore").trim() || "Ebrystore";
  const brandLogo = resolveSafeBrandLogo(settings.site_logo_url);

  const order = item.orderReceipt;
  const credit = item.creditReceipt;
  const tone = notificationTone(item.type);
  const href = notificationHref(item, staff);

  const orderMeta = order
    ? resolveOrderMeta(order.status)
    : /reject|gagal|cancel|refund|ditolak|batal/i.test(`${item.type} ${item.title}`)
      ? { tone: "danger" as const, statusLabel: "Perlu Perhatian" }
      : /pending|waiting|menunggu/i.test(`${item.type} ${item.title}`)
        ? { tone: "pending" as const, statusLabel: "Menunggu" }
        : { tone: "success" as const, statusLabel: "Berhasil" };

  const copyValue = order?.orderNumber ?? order?.paymentNumber ?? null;
  const methodLabel = order
    ? resolvePaymentMethodLabel(
        order.paymentMethod,
        order.paymentProvider,
        order.creditUsed,
        order.amountDue,
      )
    : null;

  const StatusGlyph =
    orderMeta.tone === "danger"
      ? /refund/i.test(item.type)
        ? RotateCcw
        : XCircle
      : orderMeta.tone === "pending"
        ? Clock
        : CheckCircle2;

  const heroAmount = order
    ? formatRupiah(order.total)
    : credit
      ? `${credit.amount >= 0 ? "+" : "-"}${formatRupiah(Math.abs(credit.amount))}`
      : null;

  return (
    <div className="mx-auto w-full max-w-[420px]">
      {/* Header khas Apple Wallet: Ikon Squircle Logo E + Nominal Hero + Merchant & Waktu */}
      <div className="flex flex-col items-center pb-5 pt-2 text-center">
        <NotificationBrandSquircle logoUrl={brandLogo} brandName={brandName} />

        {heroAmount ? (
          <p className="mt-3 font-display text-[32px] font-bold leading-none tracking-[-0.04em] text-neutral-950 tabular-nums dark:text-white">
            {heroAmount}
          </p>
        ) : (
          <h2 className="mt-3 text-balance font-display text-[20px] font-bold leading-snug tracking-[-0.025em] text-neutral-950 dark:text-white">
            {item.title}
          </h2>
        )}

        <p className="mt-1.5 text-[14px] font-semibold text-neutral-900 dark:text-neutral-100">
          {brandName}
        </p>
        <p className="mt-0.5 text-[12px] tabular-nums text-neutral-500 dark:text-neutral-400">
          {formatWibLong(order?.paidAt ?? order?.createdAt ?? credit?.createdAt ?? item.created_at)}
          {" · "}
          {relativeTime(item.created_at)}
        </p>
      </div>

      {/* Grup 1: Status & Ringkasan + Salin Nomor Pesanan */}
      <div className="divide-y divide-black/[0.06] overflow-hidden rounded-[16px] bg-white ring-1 ring-black/[0.06] dark:divide-white/[0.08] dark:bg-[#161616] dark:ring-white/[0.08]">
        <div className="px-4 py-3.5">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[13px] text-neutral-500 dark:text-neutral-400">Status</span>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 text-[13px] font-semibold",
                orderMeta.tone === "danger"
                  ? "text-destructive"
                  : orderMeta.tone === "pending"
                    ? "text-amber-700 dark:text-amber-400"
                    : "text-primary",
              )}
            >
              <StatusGlyph className="size-4 shrink-0" strokeWidth={2.1} aria-hidden="true" />
              <span>{orderMeta.statusLabel}</span>
            </span>
          </div>
          {heroAmount ? (
            <p className="mt-1.5 text-[13px] font-semibold text-neutral-900 dark:text-neutral-100">
              {item.title}
            </p>
          ) : null}
          <p className="mt-1 text-pretty text-[12.5px] leading-relaxed text-neutral-500 dark:text-neutral-400">
            {item.message}
          </p>
        </div>

        {copyValue ? (
          <OrderNumberCopyRow
            label={order ? "Nomor Pesanan" : "Referensi Transaksi"}
            value={copyValue}
          />
        ) : null}
      </div>

      {/* Grup 2: Rincian Transaksi */}
      <div className="mt-4">
        <p className="mb-1.5 px-3 text-[11px] font-medium uppercase tracking-[0.06em] text-neutral-500 dark:text-neutral-400">
          Rincian Transaksi
        </p>
        <div className="overflow-hidden rounded-[16px] bg-white ring-1 ring-black/[0.06] dark:bg-[#161616] dark:ring-white/[0.08]">
          {order ? (
            <dl className="divide-y divide-black/[0.06] text-[13px] dark:divide-white/[0.08]">
              {order.paymentNumber ? (
                <div className="flex items-center justify-between gap-3 px-4 py-3">
                  <dt className="text-neutral-500 dark:text-neutral-400">Nomor Tagihan</dt>
                  <dd className="truncate font-mono text-[12px] font-medium text-neutral-900 tabular-nums dark:text-neutral-100">
                    {order.paymentNumber}
                  </dd>
                </div>
              ) : null}

              {methodLabel ? (
                <div className="flex items-center justify-between gap-3 px-4 py-3">
                  <dt className="text-neutral-500 dark:text-neutral-400">Metode</dt>
                  <dd className="text-right font-medium text-neutral-900 dark:text-neutral-100">
                    {methodLabel}
                  </dd>
                </div>
              ) : null}

              <div className="flex items-start justify-between gap-3 px-4 py-3">
                <dt className="min-w-0 flex-1 break-words font-medium text-neutral-900 dark:text-neutral-100">
                  {order.itemName}
                  {order.itemQuantity > 1 ? (
                    <span className="ml-1 font-normal text-neutral-500 dark:text-neutral-400">
                      x{order.itemQuantity}
                    </span>
                  ) : null}
                </dt>
                <dd className="shrink-0 font-medium tabular-nums text-neutral-900 dark:text-neutral-100">
                  {formatRupiah(order.subtotal)}
                </dd>
              </div>

              {order.adminFee > 0 ? (
                <div className="flex items-center justify-between gap-3 px-4 py-3">
                  <dt className="text-neutral-500 dark:text-neutral-400">Biaya Layanan</dt>
                  <dd className="font-medium tabular-nums text-neutral-900 dark:text-neutral-100">
                    {formatRupiah(order.adminFee)}
                  </dd>
                </div>
              ) : null}

              {order.creditUsed > 0 ? (
                <div className="flex items-center justify-between gap-3 px-4 py-3">
                  <dt className="text-neutral-500 dark:text-neutral-400">Potongan Saldo</dt>
                  <dd className="font-semibold tabular-nums text-primary">
                    -{formatRupiah(order.creditUsed)}
                  </dd>
                </div>
              ) : null}

              <div className="flex items-center justify-between gap-3 px-4 py-3.5 text-[14.5px]">
                <dt className="font-semibold text-neutral-950 dark:text-white">Total</dt>
                <dd className="font-display font-bold tabular-nums text-neutral-950 dark:text-white">
                  {formatRupiah(order.total)}
                </dd>
              </div>
            </dl>
          ) : credit ? (
            <dl className="divide-y divide-black/[0.06] text-[13px] dark:divide-white/[0.08]">
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <dt className="text-neutral-500 dark:text-neutral-400">Nominal Mutasi</dt>
                <dd
                  className={cn(
                    "font-display font-bold tabular-nums",
                    credit.amount >= 0 ? "text-primary" : "text-neutral-950 dark:text-white",
                  )}
                >
                  {credit.amount >= 0 ? "+" : "-"}
                  {formatRupiah(Math.abs(credit.amount))}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-4 py-3.5 text-[14px]">
                <dt className="font-semibold text-neutral-950 dark:text-white">Saldo Akhir</dt>
                <dd className="font-display font-bold tabular-nums text-neutral-950 dark:text-white">
                  {formatRupiah(credit.balanceAfter)}
                </dd>
              </div>
            </dl>
          ) : (
            <dl className="divide-y divide-black/[0.06] text-[13px] dark:divide-white/[0.08]">
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <dt className="text-neutral-500 dark:text-neutral-400">Kategori</dt>
                <dd className="font-medium text-neutral-900 dark:text-neutral-100">{tone.label}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <dt className="text-neutral-500 dark:text-neutral-400">Waktu</dt>
                <dd className="font-medium tabular-nums text-neutral-900 dark:text-neutral-100">
                  {formatWibLong(item.created_at)}
                </dd>
              </div>
            </dl>
          )}
        </div>
      </div>

      {/* Tombol Aksi iOS Crisp */}
      <div className="mt-4 flex flex-col gap-2">
        {href ? (
          <Link
            to={href.to as never}
            params={href.params as never}
            onClick={() => {
              if (!item.read_at && onMarkRead) onMarkRead(item.id);
            }}
            className="ios-press inline-flex min-h-[46px] w-full items-center justify-center rounded-[13px] bg-neutral-950 px-4 text-[14px] font-semibold text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-white dark:text-neutral-950"
          >
            {primaryCtaLabel(item, staff)}
          </Link>
        ) : null}

        <button
          type="button"
          onClick={() => printReceiptPdf(item, brandName, brandLogo)}
          className="ios-press inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-[13px] bg-white px-4 text-[14px] font-semibold text-neutral-900 ring-1 ring-black/[0.08] transition-colors hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-[#161616] dark:text-neutral-100 dark:ring-white/[0.1] dark:hover:bg-[#222222]"
        >
          <Download className="size-4 text-neutral-500 dark:text-neutral-400" aria-hidden="true" />
          <span>Unduh Struk PDF</span>
        </button>
      </div>
    </div>
  );
}
