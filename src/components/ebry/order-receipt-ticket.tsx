import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  RotateCcw,
  X,
  XCircle,
} from "@/components/icons/lucide-compat";

import { useWebsiteSettings } from "@/hooks/use-website-settings";
import { formatRupiah } from "@/lib/format";
import { cn, isRenderableImageUrl, optimizedMediaUrl } from "@/lib/utils";

const DEFAULT_BRAND_MARK = "/brand/ebrystore-logo-mark.png";

let lastTicketCopyAnnouncement = "";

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
  if (p === "shopeepay_qris") return "ShopeePay QRIS";
  if (p === "digitalpedia") return "QRIS Otomatis (DigitalPedia)";
  if (p === "sennpayy") return "QRIS Otomatis (SennPayy)";
  if (p === "shopeepay") return "ShopeePay QRIS";
  if (m === "qris" || p === "sumopod") return "QRIS Otomatis";
  if (m === "manual_transfer" || p === "manual") return "Transfer Manual DANA";
  if (m === "credit" || p === "credit") return "Saldo Ebrystore";
  return "Pembayaran Resmi Ebrystore";
}

function resolveTicketState(status: string, paymentStatus?: string | null): {
  statusLabel: string;
  subtitle: string;
  tone: "success" | "pending" | "danger";
} {
  const s = status.toLowerCase();
  const ps = (paymentStatus ?? "").toLowerCase();

  if (s === "completed") {
    return {
      statusLabel: "Selesai",
      subtitle: "Transaksi tuntas dan struk resmi tersimpan di akun Anda.",
      tone: "success",
    };
  }
  if (s === "paid") {
    return {
      statusLabel: "Berhasil",
      subtitle: "Pembayaran terkonfirmasi lunas. Akses produk tersedia di halaman ini.",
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
      statusLabel: "Diproses",
      subtitle: "Pembayaran diterima dan pesanan sedang ditangani sesuai alur layanan.",
      tone: "success",
    };
  }
  if (s === "payment_under_review" || ps === "waiting_verification" || ps === "under_review") {
    return {
      statusLabel: "Diperiksa",
      subtitle: "Tim finance sedang memverifikasi transfer Anda secara otomatis.",
      tone: "pending",
    };
  }
  if (s === "refund_requested" || s === "refund_processing" || s === "refunded") {
    return {
      statusLabel: s === "refunded" ? "Direfund" : "Proses Refund",
      subtitle:
        s === "refunded"
          ? "Dana refund telah dikembalikan ke Saldo Ebrystore akun Anda."
          : "Permintaan refund Anda sedang ditinjau oleh tim Ebrystore.",
      tone: "danger",
    };
  }
  if (s === "cancelled" || s === "expired") {
    return {
      statusLabel: s === "expired" ? "Kedaluwarsa" : "Dibatalkan",
      subtitle:
        s === "expired"
          ? "Batas waktu pembayaran berakhir. Buat pesanan baru kapan saja bila masih perlu."
          : "Pesanan ini dibatalkan dan tidak lagi menunggu pembayaran.",
      tone: "danger",
    };
  }
  return {
    statusLabel: "Menunggu Pembayaran",
    subtitle: "Selesaikan pembayaran sebelum batas waktu berakhir agar pesanan diproses.",
    tone: "pending",
  };
}

/**
 * Ikon aplikasi squircle bergaya iPhone / Apple Wallet yang menampilkan logo E website resmi.
 */
function ReceiptBrandSquircle({
  logoUrl,
  brandName,
  compact = false,
}: {
  logoUrl: string;
  brandName: string;
  compact?: boolean;
}) {
  const [src, setSrc] = useState(logoUrl);
  const [fallbackGlyph, setFallbackGlyph] = useState(false);

  useEffect(() => {
    setSrc(logoUrl);
    setFallbackGlyph(false);
  }, [logoUrl]);

  function handleImgError() {
    if (src !== DEFAULT_BRAND_MARK) {
      setSrc(DEFAULT_BRAND_MARK);
      return;
    }
    setFallbackGlyph(true);
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center overflow-hidden bg-white ring-1 ring-black/[0.08] shadow-[0_1px_3px_rgba(0,0,0,0.08)] dark:bg-white dark:ring-white/15",
        compact ? "size-10 rounded-[11px] p-2" : "size-12 rounded-[14px] p-2.5",
      )}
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
          onError={handleImgError}
          className="size-full object-contain"
        />
      )}
    </span>
  );
}

/**
 * Bidang salin Nomor Pesanan aksesibel (modern-web-guidance: copy-button).
 * - Region `role="status"` berada di luar `<button>` agar selalu terbaca pembaca layar.
 * - Tombol tidak pernah di-disable selama feedback tampil agar fokus keyboard tidak hilang.
 */
function TicketCopyRow({ label, value }: { label: string; value: string }) {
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

export type OrderReceiptLineItem = {
  id?: string;
  name: string;
  quantity: number;
  total: number;
};

export type OrderReceiptPpobSummary = {
  customerNo: string;
  skuCode: string;
  customerLabel?: string | null;
  serialNumber?: string | null;
  refId?: string | null;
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
  /** Ringkasan TerasPPOB untuk dicetak pada Struk PDF (Nomor Tujuan & SN/Token). */
  ppobSummary?: OrderReceiptPpobSummary | null;
  /** Slot data produk digital (email/password, kode/link, unduh, & konfirmasi penerimaan) langsung di dalam struk. */
  productAccessSlot?: ReactNode;
  /** CTA utama opsional (contoh: "Buka Produk Saya" atau "Detail Pesanan"). */
  primaryAction?: { label: string; to: string; params?: Record<string, string>; onClick?: () => void };
  /** Mode ringkas untuk Quick Checkout Sheet. */
  compact?: boolean;
  /** Dipertahankan untuk kompatibilitas prop opsional. */
  cutoutBgClass?: string;
  cutoutTextClass?: string;
};

function printOrderTicketPdf(
  props: OrderReceiptTicketProps,
  statusLabel: string,
  methodText: string,
  brandName: string,
  logoSrc: string,
) {
  if (typeof window === "undefined") return;
  const win = window.open("", "_blank", "noopener,noreferrer,width=520,height=760");
  if (!win) return;

  const paymentRows: Array<[string, string]> = [
    ["Nomor Pesanan", props.orderNumber],
    ...(props.paymentNumber ? [["Nomor Tagihan", props.paymentNumber] as [string, string]] : []),
    ["Waktu Transaksi", formatWibDateTime(props.paidAt ?? props.createdAt)],
    ["Metode", methodText],
    ["Status", statusLabel],
  ];

  const ppobRows: Array<[string, string]> = props.ppobSummary
    ? [
        ["Nomor Tujuan", props.ppobSummary.customerNo],
        ...(props.ppobSummary.customerLabel
          ? [["Nama Pelanggan", props.ppobSummary.customerLabel] as [string, string]]
          : []),
        ["Kode Produk", props.ppobSummary.skuCode],
        ...(props.ppobSummary.refId
          ? [["Ref Provider", props.ppobSummary.refId] as [string, string]]
          : []),
        ...(props.ppobSummary.serialNumber
          ? [["Serial Number / Token (SN)", props.ppobSummary.serialNumber] as [string, string]]
          : []),
      ]
    : [];

  const productRows: Array<[string, string]> = [
    ...props.items.map(
      (it): [string, string] => [
        it.quantity > 1 ? `${it.name} x${it.quantity}` : it.name,
        formatRupiah(it.total),
      ],
    ),
    ...(props.adminFee > 0 ? [["Biaya Layanan", formatRupiah(props.adminFee)] as [string, string]] : []),
    ...(props.creditUsed > 0
      ? [["Potongan Saldo", `-${formatRupiah(props.creditUsed)}`] as [string, string]]
      : []),
    ["Total Pembayaran", formatRupiah(props.total)],
  ];

  const printableLogo = toPrintableLogoUrl(logoSrc);
  const html = `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>Struk ${escapeHtml(props.orderNumber)} - ${escapeHtml(brandName)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif; background: #f5f5f5; color: #111111; margin: 0; padding: 28px; }
  .sheet { max-width: 420px; margin: 0 auto; background: #ffffff; border-radius: 18px; border: 1px solid #e5e5e5; padding: 28px 24px; }
  .hero { text-align: center; padding-bottom: 18px; border-bottom: 1px solid #ebebeb; }
  .mark { width: 44px; height: 44px; margin: 0 auto 12px; border-radius: 12px; border: 1px solid #e5e5e5; display: flex; align-items: center; justify-content: center; padding: 8px; box-sizing: border-box; background: #ffffff; }
  .mark img { width: 100%; height: 100%; object-fit: contain; }
  .amount { font-size: 28px; font-weight: 700; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; margin: 0; }
  .merchant { font-size: 13px; font-weight: 600; margin: 6px 0 2px; color: #111111; }
  .sub { font-size: 12px; color: #737373; margin: 0; }
  h2 { font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase; color: #737373; margin: 18px 0 8px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  td { padding: 7px 0; vertical-align: top; border-bottom: 1px solid #f2f2f2; }
  tr:last-child td { border-bottom: 0; }
  td:first-child { color: #737373; padding-right: 12px; }
  td:last-child { text-align: right; font-weight: 600; font-variant-numeric: tabular-nums; color: #111111; }
  tr.total td { border-top: 1px solid #e5e5e5; border-bottom: 0; padding-top: 11px; font-size: 14px; color: #111111; font-weight: 700; }
  .foot { margin-top: 20px; padding-top: 14px; border-top: 1px dashed #e5e5e5; text-align: center; font-size: 11px; color: #737373; }
  @media print { body { background: #ffffff; padding: 0; } .sheet { border: none; } }
</style>
</head>
<body>
  <div class="sheet">
    <div class="hero">
      <div class="mark"><img src="${escapeHtml(printableLogo)}" alt="" /></div>
      <p class="amount">${escapeHtml(formatRupiah(props.total))}</p>
      <p class="merchant">${escapeHtml(brandName)}</p>
      <p class="sub">${escapeHtml(formatWibDateTime(props.paidAt ?? props.createdAt))}</p>
    </div>
    <h2>Detail Pembayaran</h2>
    <table>
      ${paymentRows.map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`).join("")}
    </table>
    ${
      ppobRows.length > 0
        ? `<h2>Detail Pengisian TerasPPOB</h2>
    <table>
      ${ppobRows.map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td style="font-family:monospace;word-break:break-all;">${escapeHtml(v)}</td></tr>`).join("")}
    </table>`
        : ""
    }
    <h2>Detail Produk</h2>
    <table>
      ${productRows
        .map(([k, v], i) => {
          const cls = i === productRows.length - 1 ? ' class="total"' : "";
          return `<tr${cls}><td>${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`;
        })
        .join("")}
    </table>
    <p class="foot">Struk transaksi resmi app.ebrystore.my.id · Dicetak ${escapeHtml(formatWibDateTime(new Date().toISOString()))}</p>
  </div>
  <script>window.onload = function () { window.print(); };</script>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
}

/**
 * Struk Transaksi Pesanan bergaya Apple Wallet / iPhone:
 * - Header khas dengan squircle logo E website, nominal hero tegas, nama merchant, dan waktu WIB.
 * - Grup kartu inset netral murni tanpa warna biru langit, tanpa 4-bar palsu, tanpa card-in-card slop.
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
  } = props;

  const settings = useWebsiteSettings();
  const brandName = String(settings.store_name ?? "Ebrystore").trim() || "Ebrystore";
  const brandLogo = resolveSafeBrandLogo(settings.site_logo_url);

  const state = resolveTicketState(status, paymentStatus);
  const methodText = resolvePaymentMethodText(paymentMethod, paymentProvider, creditUsed, amountDue);

  const StatusGlyph =
    state.tone === "danger"
      ? /refund/i.test(status)
        ? RotateCcw
        : XCircle
      : state.tone === "pending"
        ? Clock
        : CheckCircle2;

  return (
    <div className="mx-auto w-full max-w-[420px]">
      {/* Header khas Apple Wallet: Ikon Squircle Logo E + Nominal Hero + Merchant & Waktu */}
      <div className={cn("flex flex-col items-center text-center", compact ? "pb-4 pt-1" : "pb-5 pt-2")}>
        <ReceiptBrandSquircle logoUrl={brandLogo} brandName={brandName} compact={compact} />

        <p
          className={cn(
            "font-display font-bold tracking-[-0.04em] text-neutral-950 tabular-nums dark:text-white",
            compact ? "mt-2.5 text-[28px] leading-tight" : "mt-3 text-[34px] leading-none",
          )}
        >
          {formatRupiah(total)}
        </p>

        <p className="mt-1.5 text-[14px] font-semibold text-neutral-900 dark:text-neutral-100">
          {brandName}
        </p>
        <p className="mt-0.5 text-[12px] tabular-nums text-neutral-500 dark:text-neutral-400">
          {formatWibDateTime(paidAt ?? createdAt)}
        </p>
      </div>

      {/* Grup 1: Status Transaksi (muncul 1x saja) + Nomor Pesanan dengan tombol Salin */}
      <div className="divide-y divide-black/[0.06] overflow-hidden rounded-[16px] bg-white ring-1 ring-black/[0.06] dark:divide-white/[0.08] dark:bg-[#161616] dark:ring-white/[0.08]">
        <div className="px-4 py-3.5">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[13px] text-neutral-500 dark:text-neutral-400">Status</span>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 text-[13px] font-semibold",
                state.tone === "danger"
                  ? "text-destructive"
                  : state.tone === "pending"
                    ? "text-amber-700 dark:text-amber-400"
                    : "text-primary",
              )}
            >
              <StatusGlyph className="size-4 shrink-0" strokeWidth={2.1} aria-hidden="true" />
              <span>{state.statusLabel}</span>
            </span>
          </div>
          <p className="mt-1.5 text-pretty text-[12.5px] leading-relaxed text-neutral-500 dark:text-neutral-400">
            {state.subtitle}
          </p>
        </div>

        <TicketCopyRow label="Nomor Pesanan" value={orderNumber} />
      </div>

      {/* Grup 2 (Opsional): Data Akses Produk Digital Langsung di Dalam Struk */}
      {productAccessSlot ? (
        <div className="mt-3 overflow-hidden rounded-[16px] bg-white p-4 ring-1 ring-black/[0.06] dark:bg-[#161616] dark:ring-white/[0.08]">
          {productAccessSlot}
        </div>
      ) : null}

      {/* Grup 3: Rincian Pembayaran & Item (iOS Inset Grouped Ledger) */}
      <div className="mt-4">
        <p className="mb-1.5 px-3 text-[11px] font-medium uppercase tracking-[0.06em] text-neutral-500 dark:text-neutral-400">
          Rincian Transaksi
        </p>
        <div className="overflow-hidden rounded-[16px] bg-white ring-1 ring-black/[0.06] dark:bg-[#161616] dark:ring-white/[0.08]">
          <dl className="divide-y divide-black/[0.06] text-[13px] dark:divide-white/[0.08]">
            {paymentNumber ? (
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <dt className="text-neutral-500 dark:text-neutral-400">Nomor Tagihan</dt>
                <dd className="truncate font-mono text-[12px] font-medium text-neutral-900 tabular-nums dark:text-neutral-100">
                  {paymentNumber}
                </dd>
              </div>
            ) : null}

            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <dt className="text-neutral-500 dark:text-neutral-400">Metode</dt>
              <dd className="text-right font-medium text-neutral-900 dark:text-neutral-100">
                {methodText}
              </dd>
            </div>

            {items.map((item, index) => (
              <div
                key={item.id ?? `${item.name}-${index}`}
                className="flex items-start justify-between gap-3 px-4 py-3"
              >
                <dt className="min-w-0 flex-1 break-words font-medium text-neutral-900 dark:text-neutral-100">
                  {item.name}
                  {item.quantity > 1 ? (
                    <span className="ml-1 font-normal text-neutral-500 dark:text-neutral-400">
                      x{item.quantity}
                    </span>
                  ) : null}
                </dt>
                <dd className="shrink-0 font-medium tabular-nums text-neutral-900 dark:text-neutral-100">
                  {formatRupiah(item.total)}
                </dd>
              </div>
            ))}

            {adminFee > 0 ? (
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <dt className="text-neutral-500 dark:text-neutral-400">Biaya Layanan</dt>
                <dd className="font-medium tabular-nums text-neutral-900 dark:text-neutral-100">
                  {formatRupiah(adminFee)}
                </dd>
              </div>
            ) : null}

            {creditUsed > 0 ? (
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <dt className="text-neutral-500 dark:text-neutral-400">Potongan Saldo</dt>
                <dd className="font-semibold tabular-nums text-primary">
                  -{formatRupiah(creditUsed)}
                </dd>
              </div>
            ) : null}

            <div className="flex items-center justify-between gap-3 px-4 py-3.5 text-[14.5px]">
              <dt className="font-semibold text-neutral-950 dark:text-white">Total</dt>
              <dd className="font-display font-bold tabular-nums text-neutral-950 dark:text-white">
                {formatRupiah(total)}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Tombol Aksi iOS Crisp (monokrom, radius terkendali, min-h 44px) */}
      <div className="mt-4 flex flex-col gap-2">
        {primaryAction ? (
          <Link
            to={primaryAction.to as never}
            params={primaryAction.params as never}
            onClick={primaryAction.onClick}
            className="ios-press inline-flex min-h-[46px] w-full items-center justify-center rounded-[13px] bg-neutral-950 px-4 text-[14px] font-semibold text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-white dark:text-neutral-950"
          >
            {primaryAction.label}
          </Link>
        ) : null}

        <button
          type="button"
          onClick={() =>
            printOrderTicketPdf(props, state.statusLabel, methodText, brandName, brandLogo)
          }
          className="ios-press inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-[13px] bg-white px-4 text-[14px] font-semibold text-neutral-900 ring-1 ring-black/[0.08] transition-colors hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-[#161616] dark:text-neutral-100 dark:ring-white/[0.1] dark:hover:bg-[#222222]"
        >
          <Download className="size-4 text-neutral-500 dark:text-neutral-400" aria-hidden="true" />
          <span>Unduh Struk PDF</span>
        </button>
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
 * Struk Top-Up Saldo bergaya Apple Wallet / iPhone (kanvas netral murni + logo E website).
 */
export function TopUpReceiptTicket({
  receipt,
  onClose,
}: {
  receipt: TopUpReceiptData;
  onClose: () => void;
}) {
  const settings = useWebsiteSettings();
  const brandName = String(settings.store_name ?? "Ebrystore").trim() || "Ebrystore";
  const brandLogo = resolveSafeBrandLogo(settings.site_logo_url);

  const methodLabel =
    receipt.provider === "shopeepay_qris"
      ? "ShopeePay QRIS"
      : receipt.provider === "digitalpedia"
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
        ? [["Saldo Aktif", formatRupiah(receipt.balanceAfter)] as [string, string]]
        : []),
      ["Metode Pembayaran", methodLabel],
      ["Status", "Berhasil"],
    ];
    const printableLogo = toPrintableLogoUrl(brandLogo);
    const html = `<!doctype html>
<html lang="id"><head><meta charset="utf-8" /><title>Struk Top-up ${escapeHtml(receipt.topupNumber)} - ${escapeHtml(brandName)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif; background: #f5f5f5; color: #111111; margin: 0; padding: 28px; }
  .sheet { max-width: 400px; margin: 0 auto; background: #ffffff; border-radius: 18px; border: 1px solid #e5e5e5; padding: 28px 24px; }
  .hero { text-align: center; padding-bottom: 18px; border-bottom: 1px solid #ebebeb; }
  .mark { width: 44px; height: 44px; margin: 0 auto 12px; border-radius: 12px; border: 1px solid #e5e5e5; display: flex; align-items: center; justify-content: center; padding: 8px; box-sizing: border-box; }
  .mark img { width: 100%; height: 100%; object-fit: contain; }
  .amount { font-size: 28px; font-weight: 700; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; margin: 0; }
  .sub { font-size: 12px; color: #737373; margin: 4px 0 0; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 14px; }
  td { padding: 8px 0; border-bottom: 1px solid #f2f2f2; }
  tr:last-child td { border-bottom: 0; }
  td:first-child { color: #737373; }
  td:last-child { text-align: right; font-weight: 600; font-variant-numeric: tabular-nums; color: #111111; }
  @media print { body { background: #ffffff; padding: 0; } .sheet { border: none; } }
</style></head>
<body><div class="sheet">
  <div class="hero">
    <div class="mark"><img src="${escapeHtml(printableLogo)}" alt="" /></div>
    <p class="amount">+${escapeHtml(formatRupiah(receipt.amount))}</p>
    <p class="sub">Top-up Saldo ${escapeHtml(brandName)}</p>
  </div>
  <table>${rows.map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`).join("")}</table>
</div><script>window.onload = function () { window.print(); };</script></body></html>`;
    win.document.open();
    win.document.write(html);
    win.document.close();
  }

  return (
    <div className="relative rounded-[22px] bg-[#F5F5F5] p-4 ring-1 ring-black/[0.06] dark:bg-[#0A0A0A] dark:ring-white/[0.08] sm:p-5">
      <button
        type="button"
        onClick={onClose}
        aria-label="Tutup struk top-up"
        className="ios-press absolute right-3.5 top-3.5 grid size-9 place-items-center rounded-full bg-white text-neutral-600 ring-1 ring-black/[0.06] transition-colors hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-[#161616] dark:text-neutral-300 dark:ring-white/[0.08] dark:hover:text-white"
      >
        <X className="size-4" aria-hidden="true" />
      </button>

      <div className="mx-auto max-w-[390px]">
        <div className="flex flex-col items-center pb-5 pt-2 text-center">
          <ReceiptBrandSquircle logoUrl={brandLogo} brandName={brandName} />
          <p className="mt-3 font-display text-[32px] font-bold leading-none tracking-[-0.04em] text-neutral-950 tabular-nums dark:text-white">
            +{formatRupiah(receipt.amount)}
          </p>
          <p className="mt-1.5 inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-primary">
            <CheckCircle2 className="size-4" strokeWidth={2.1} aria-hidden="true" />
            <span>Top-up Berhasil</span>
          </p>
          <p className="mt-0.5 text-[12px] tabular-nums text-neutral-500 dark:text-neutral-400">
            {formatWibDateTime(receipt.paidAt)}
          </p>
        </div>

        <div className="overflow-hidden rounded-[16px] bg-white ring-1 ring-black/[0.06] dark:bg-[#161616] dark:ring-white/[0.08]">
          <dl className="divide-y divide-black/[0.06] text-[13px] dark:divide-white/[0.08]">
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <dt className="text-neutral-500 dark:text-neutral-400">Nomor Tagihan</dt>
              <dd className="font-mono text-[12px] font-semibold tabular-nums text-neutral-900 dark:text-neutral-100">
                {receipt.topupNumber}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <dt className="text-neutral-500 dark:text-neutral-400">Layanan</dt>
              <dd className="font-medium text-neutral-900 dark:text-neutral-100">
                Isi Saldo {brandName}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <dt className="text-neutral-500 dark:text-neutral-400">Metode</dt>
              <dd className="font-medium text-neutral-900 dark:text-neutral-100">{methodLabel}</dd>
            </div>
            {typeof receipt.balanceAfter === "number" ? (
              <div className="flex items-center justify-between gap-3 px-4 py-3.5 text-[14px]">
                <dt className="font-semibold text-neutral-950 dark:text-white">Saldo Aktif</dt>
                <dd className="font-display font-bold tabular-nums text-neutral-950 dark:text-white">
                  {formatRupiah(receipt.balanceAfter)}
                </dd>
              </div>
            ) : null}
          </dl>
        </div>

        <button
          type="button"
          onClick={printTopupPdf}
          className="ios-press mt-4 inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-[13px] bg-white px-4 text-[14px] font-semibold text-neutral-900 ring-1 ring-black/[0.08] transition-colors hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-[#161616] dark:text-neutral-100 dark:ring-white/[0.1] dark:hover:bg-[#222222]"
        >
          <Download className="size-4 text-neutral-500 dark:text-neutral-400" aria-hidden="true" />
          <span>Unduh Struk PDF</span>
        </button>
      </div>
    </div>
  );
}
