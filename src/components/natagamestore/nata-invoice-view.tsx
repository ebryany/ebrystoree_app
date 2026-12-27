import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Loader2,
  MessageCircle,
  Printer,
  RefreshCw,
  ShieldCheck,
} from "@/components/icons/lucide-compat";
import { getNataGuestInvoice } from "@/lib/natagamestore/storefront.functions";
import {
  formatIdr,
  formatPlnToken20,
  normalizeWhatsappNumber,
  readLocalNataOrders,
  resolveNataHref,
  type NataBrandSettings,
  type NataGuestOrderView,
} from "@/lib/natagamestore/types";
import { NataShell } from "./nata-shell";

const INV_VERIFY_PREFIX = "nata.inv.v1.";

function buildInvoiceHelpWaUrl(
  rawPhone: string | undefined,
  brandName: string,
  invoiceNumber: string,
): string | null {
  const norm = normalizeWhatsappNumber(rawPhone ?? "");
  if (!/^08[0-9]{8,12}$/.test(norm)) return null;
  const msg = `Halo CS ${brandName}, saya butuh bantuan untuk transaksi dengan invoice ${invoiceNumber}.`;
  return `https://wa.me/62${norm.slice(1)}?text=${encodeURIComponent(msg)}`;
}

function formatRemaining(expiredAtIso: string, nowMs: number): string {
  const diff = Math.max(0, Date.parse(expiredAtIso) - nowMs);
  const sec = Math.floor(diff / 1000);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function NataInvoiceView({
  invoiceNumber,
  initialToken = "",
}: {
  invoiceNumber: string;
  initialToken?: string;
}) {
  const [token, setToken] = useState(initialToken);
  const [waLast4Input, setWaLast4Input] = useState("");
  const [verifiedLast4, setVerifiedLast4] = useState("");
  const [needsVerify, setNeedsVerify] = useState(false);
  const [brand, setBrand] = useState<NataBrandSettings | null>(null);
  const [order, setOrder] = useState<NataGuestOrderView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [polling, setPolling] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Hapus ?t=... dari address bar setelah dibaca agar token guest tidak tersimpan di histori browser
  useEffect(() => {
    if (typeof window === "undefined" || !initialToken) return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has("t")) {
        url.searchParams.delete("t");
        window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
      }
    } catch {
      // Abaikan
    }
  }, [initialToken]);

  // Cocokkan token dari bookmark perangkat lokal atau handoff 4 digit WA dari halaman /lacak
  useEffect(() => {
    if (token) return;
    const saved = readLocalNataOrders().find(
      (x) => x.invoiceNumber.toUpperCase() === invoiceNumber.toUpperCase(),
    );
    if (saved?.guestToken) {
      setToken(saved.guestToken);
      return;
    }
    if (typeof window !== "undefined") {
      try {
        const cachedLast4 = window.sessionStorage.getItem(
          `${INV_VERIFY_PREFIX}${invoiceNumber.toUpperCase()}`,
        );
        if (cachedLast4 && /^[0-9]{4}$/.test(cachedLast4)) {
          setWaLast4Input(cachedLast4);
          setVerifiedLast4(cachedLast4);
        }
      } catch {
        // Abaikan
      }
    }
  }, [invoiceNumber, token]);

  const fetchInvoice = useCallback(
    async (opts?: { manual?: boolean; last4Override?: string }) => {
      if (opts?.manual) setPolling(true);
      const effectiveLast4 = opts?.last4Override ?? verifiedLast4;
      try {
        const res = await getNataGuestInvoice({
          data: {
            invoiceNumber,
            ...(token ? { guestToken: token } : {}),
            ...(effectiveLast4 ? { whatsappLast4: effectiveLast4 } : {}),
            triggerCheck: true,
          },
        });

        if (!res.ok) {
          if ("needsVerification" in res && res.needsVerification) {
            setNeedsVerify(true);
            setError(opts?.last4Override ? res.error : null);
          } else {
            setError(res.error);
          }
          return;
        }

        if (effectiveLast4 && typeof window !== "undefined") {
          try {
            window.sessionStorage.setItem(
              `${INV_VERIFY_PREFIX}${invoiceNumber.toUpperCase()}`,
              effectiveLast4,
            );
          } catch {
            // Abaikan
          }
        }
        setNeedsVerify(false);
        setError(null);
        setBrand(res.brand);
        setOrder(res.order);
      } catch {
        setError("Gagal memuat status invoice. Coba muat ulang.");
      } finally {
        setLoading(false);
        setPolling(false);
      }
    },
    [invoiceNumber, token, verifiedLast4],
  );

  useEffect(() => {
    void fetchInvoice();
  }, [fetchInvoice]);

  // Auto-poll setiap 8 detik saat menunggu pembayaran atau sedang diproses provider
  useEffect(() => {
    if (!order) return;
    const shouldPoll =
      order.payment_status === "waiting_payment" ||
      (order.payment_status === "paid" &&
        (order.fulfillment_status === "queued" ||
          order.fulfillment_status === "dispatching" ||
          order.fulfillment_status === "pending"));
    if (!shouldPoll) return;

    const timer = window.setInterval(() => {
      void fetchInvoice();
    }, 8_000);
    return () => window.clearInterval(timer);
  }, [order, fetchInvoice]);

  // Timer mundur pembayaran QRIS
  useEffect(() => {
    if (order?.payment_status !== "waiting_payment") return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [order?.payment_status]);

  // Generate QRIS image client-side dari payload EMVCo server
  useEffect(() => {
    if (!order?.qr_payload || order.payment_status !== "waiting_payment") {
      setQrDataUrl(null);
      return;
    }
    let alive = true;
    void QRCode.toDataURL(order.qr_payload, {
      width: 300,
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: "#0B0E14", light: "#FFFFFF" },
    })
      .then((url) => {
        if (alive) setQrDataUrl(url);
      })
      .catch(() => {
        if (alive) setQrDataUrl(null);
      });
    return () => {
      alive = false;
    };
  }, [order?.qr_payload, order?.payment_status]);

  const handleCopy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(label);
      window.setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Abaikan bila clipboard ditolak
    }
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl || !order) return;
    const link = document.createElement("a");
    link.href = qrDataUrl;
    link.download = `QRIS-${order.invoice_number}.png`;
    link.click();
  };

  const handleVerifySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const digits = waLast4Input.replace(/[^0-9]/g, "").slice(-4);
    if (digits.length !== 4) {
      setError("Masukkan tepat 4 digit terakhir nomor WhatsApp pemesan.");
      return;
    }
    setWaLast4Input(digits);
    setVerifiedLast4(digits);
    void fetchInvoice({ manual: true, last4Override: digits });
  };

  const isPaid = order?.payment_status === "paid";
  const isSuccess = isPaid && order?.fulfillment_status === "succeeded";
  const isProcessing =
    isPaid &&
    (order?.fulfillment_status === "queued" ||
      order?.fulfillment_status === "dispatching" ||
      order?.fulfillment_status === "pending");
  const isReview = isPaid && order?.fulfillment_status === "review";
  const isFailed =
    order?.payment_status === "expired" ||
    order?.payment_status === "cancelled" ||
    order?.fulfillment_status === "failed" ||
    order?.fulfillment_status === "refunded" ||
    isReview;

  const formattedSn =
    order?.provider_sn && order.category.toLowerCase().includes("pln")
      ? formatPlnToken20(order.provider_sn)
      : order?.provider_sn ?? null;

  const helpWaHref = order
    ? buildInvoiceHelpWaUrl(brand?.whatsapp_cs, brand?.brand_name ?? "NataGamestore", order.invoice_number)
    : null;

  const repeatOrderHref = order
    ? resolveNataHref(
        `/topup/${order.game_slug}?sku=${encodeURIComponent(order.buyer_sku_code)}&uid=${encodeURIComponent(order.target_user_id)}${
          order.target_zone_id ? `&zone=${encodeURIComponent(order.target_zone_id)}` : ""
        }`,
      )
    : resolveNataHref("/");

  return (
    <NataShell brand={brand} hideFloatingCs>
      <div className="mx-auto max-w-3xl px-4 py-8">
        {loading ? (
          <div className="nata-card flex flex-col items-center justify-center py-16 text-center">
            <Loader2 className="h-8 w-8 animate-spin text-[var(--nata-accent)]" />
            <p className="mt-3 text-sm text-[var(--nata-muted)]">Memuat detail transaksi...</p>
          </div>
        ) : needsVerify ? (
          <div className="nata-card mx-auto max-w-md p-6">
            <ShieldCheck className="h-8 w-8 text-[var(--nata-accent)]" />
            <h1 className="mt-3 text-lg font-bold text-[var(--nata-text)]">
              Verifikasi Akses Invoice
            </h1>
            <p className="mt-1 text-sm text-[var(--nata-muted)]">
              Demi keamanan kode SN & voucher Anda, masukkan 4 digit terakhir nomor WhatsApp yang digunakan saat memesan{" "}
              <span className="nata-mono text-[var(--nata-text)]">{invoiceNumber}</span>.
            </p>
            <form onSubmit={handleVerifySubmit} className="mt-5 space-y-4">
              <div>
                <label htmlFor="nata-verify-wa" className="block text-xs font-bold text-[var(--nata-text)]">
                  4 Digit Terakhir WhatsApp
                </label>
                <input
                  id="nata-verify-wa"
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  required
                  value={waLast4Input}
                  onChange={(e) => {
                    setWaLast4Input(e.target.value.replace(/[^0-9]/g, "").slice(0, 4));
                    setError(null);
                  }}
                  placeholder="Contoh: 7890"
                  className="nata-input nata-mono mt-1.5 text-center text-lg tracking-widest"
                />
              </div>
              {error ? (
                <p role="alert" className="text-xs font-medium text-[var(--nata-bad-ink)]">
                  {error}
                </p>
              ) : null}
              <button type="submit" disabled={polling} className="nata-btn-primary w-full">
                {polling ? <Loader2 className="h-4 w-4 animate-spin" /> : "Buka Invoice"}
              </button>
              <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                <a href={resolveNataHref("/lacak")} className="font-semibold text-[var(--nata-muted)] hover:text-[var(--nata-text)]">
                  Lacak Pesanan Lain
                </a>
                <a href={resolveNataHref("/")} className="font-semibold text-[var(--nata-muted)] hover:text-[var(--nata-text)]">
                  Kembali ke Beranda
                </a>
              </div>
            </form>
          </div>
        ) : error || !order ? (
          <div className="nata-card p-8 text-center">
            <AlertCircle className="mx-auto h-9 w-9 text-[var(--nata-bad-ink)]" />
            <h1 className="mt-3 text-lg font-bold text-[var(--nata-text)]">Invoice Tidak Tersedia</h1>
            <p className="mt-1 text-sm text-[var(--nata-muted)]">{error || "Data transaksi tidak ditemukan."}</p>
            <a href={resolveNataHref("/lacak")} className="nata-btn-primary mt-5">
              Lacak Pesanan Lain
            </a>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Banner Status Utama */}
            <div className="nata-card p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="nata-mono text-xs font-bold text-[var(--nata-accent)]">
                      {order.invoice_number}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy("invoice", order.invoice_number)}
                      aria-label="Salin nomor invoice"
                      className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[var(--nata-muted)] hover:bg-[var(--nata-surface-2)] hover:text-[var(--nata-text)]"
                    >
                      {copiedField === "invoice" ? (
                        <Check className="h-4 w-4 text-[var(--nata-good-ink)]" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  <h1 className="mt-1 text-xl font-extrabold text-[var(--nata-text)]">
                    {isSuccess
                      ? "Top-Up Berhasil Terkirim"
                      : isProcessing
                        ? "Pembayaran Diterima · Mengirim Item"
                        : order.payment_status === "waiting_payment"
                          ? "Menunggu Pembayaran QRIS"
                          : order.payment_status === "expired"
                            ? "Batas Pembayaran Habis"
                            : order.fulfillment_status === "refunded"
                              ? "Pesanan Direfund"
                              : "Transaksi Perlu Peninjauan"}
                  </h1>
                  <p className="mt-1 text-xs text-[var(--nata-muted)]">
                    {order.game_name} · {order.product_name}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {isSuccess ? (
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--nata-good-border)] bg-[var(--nata-good-bg)] px-3 py-1.5 text-xs font-bold text-[var(--nata-good-ink)]">
                      <CheckCircle2 className="h-4 w-4" />
                      Sukses
                    </span>
                  ) : isProcessing ? (
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--nata-warn-border)] bg-[var(--nata-warn-bg)] px-3 py-1.5 text-xs font-bold text-[var(--nata-warn-ink)]">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Diproses
                    </span>
                  ) : order.payment_status === "waiting_payment" ? (
                    <span className="nata-mono inline-flex items-center gap-1.5 rounded-lg border border-[var(--nata-warn-border)] bg-[var(--nata-warn-bg)] px-3 py-1.5 text-xs font-bold text-[var(--nata-warn-ink)]">
                      <Clock className="h-4 w-4" />
                      {formatRemaining(order.expired_at, nowMs)}
                    </span>
                  ) : isReview ? (
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--nata-warn-border)] bg-[var(--nata-warn-bg)] px-3 py-1.5 text-xs font-bold text-[var(--nata-warn-ink)]">
                      Perlu Peninjauan
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--nata-bad-border)] bg-[var(--nata-bad-bg)] px-3 py-1.5 text-xs font-bold text-[var(--nata-bad-ink)]">
                      {order.fulfillment_status === "refunded"
                        ? "Refund"
                        : order.payment_status === "expired"
                          ? "Kedaluwarsa"
                          : "Gagal"}
                    </span>
                  )}
                </div>
              </div>

              {/* Kotak QRIS Dinamis saat Menunggu Pembayaran */}
              {order.payment_status === "waiting_payment" ? (
                <div className="mt-6 grid items-center gap-6 border-t border-[var(--nata-border)] pt-6 md:grid-cols-12">
                  <div className="flex flex-col items-center md:col-span-5">
                    <div className="nata-qr-paper inline-flex flex-col items-center shadow-sm">
                      {qrDataUrl ? (
                        <img
                          src={qrDataUrl}
                          alt={`QRIS Pembayaran ${order.invoice_number}`}
                          className="h-56 w-56 object-contain"
                        />
                      ) : (
                        <div className="flex h-56 w-56 items-center justify-center text-xs text-slate-500">
                          Menyiapkan kode QR...
                        </div>
                      )}
                      <span className="mt-2 text-[11px] font-bold tracking-wide text-slate-700">
                        QRIS OTOMATIS · {brand?.brand_name ?? "NATAGAMESTORE"}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={handleDownloadQr}
                      disabled={!qrDataUrl}
                      className="nata-btn-secondary mt-3 w-full max-w-[240px]"
                    >
                      <Download className="h-4 w-4" />
                      Simpan Gambar QRIS
                    </button>
                  </div>

                  <div className="space-y-4 md:col-span-7">
                    <div className="rounded-xl border border-[var(--nata-accent)]/40 bg-[var(--nata-surface-2)] p-4">
                      <div className="text-xs font-semibold text-[var(--nata-muted)]">
                        Nominal Transfer Tepat (Termasuk Kode Unik +{order.unique_code})
                      </div>
                      <div className="mt-1.5 flex items-center justify-between gap-2">
                        <span className="nata-mono text-2xl font-extrabold text-[var(--nata-accent)]">
                          {formatIdr(order.payable_amount_idr)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopy("amount", String(order.payable_amount_idr))}
                          className="nata-btn-secondary !min-h-[38px] !py-1.5 !px-3 !text-xs"
                        >
                          {copiedField === "amount" ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-[var(--nata-good-ink)]" />
                              Disalin
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              Salin Angka
                            </>
                          )}
                        </button>
                      </div>
                      <p className="mt-2 text-xs font-medium text-[var(--nata-warn-ink)]">
                        Bayar sesuai nominal tepat di atas agar sistem otomatis langsung mendeteksi pembayaran dalam 8-15 detik.
                      </p>
                    </div>

                    <ol className="list-decimal space-y-1.5 pl-4 text-xs text-[var(--nata-muted)]">
                      <li>Buka aplikasi m-Banking atau e-Wallet (DANA, GoPay, OVO, ShopeePay, BCA, BRI, Mandiri, dll.).</li>
                      <li>Pilih menu Scan QRIS lalu pindai atau unggah gambar QR di samping.</li>
                      <li>Pastikan nominal pas <strong className="text-[var(--nata-text)]">{formatIdr(order.payable_amount_idr)}</strong> lalu konfirmasi pembayaran.</li>
                      <li>Biarkan halaman ini terbuka; struk SN otomatis muncul setelah pembayaran masuk.</li>
                    </ol>

                    <button
                      type="button"
                      onClick={() => void fetchInvoice({ manual: true })}
                      disabled={polling}
                      className="nata-btn-primary w-full"
                    >
                      {polling ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <RefreshCw className="h-4 w-4" />
                      )}
                      Cek Status Pembayaran Sekarang
                    </button>
                  </div>
                </div>
              ) : null}

              {/* Spotlight Nomor SN / Token PLN Resmi saat Sukses */}
              {formattedSn ? (
                <div className="mt-6 rounded-xl border border-[var(--nata-good-border)] bg-[var(--nata-good-bg)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-[var(--nata-good-ink)]">
                      Nomor SN / Kode Voucher / Token Resmi
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy("sn", formattedSn)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--nata-good-border)] bg-[var(--nata-surface)] px-3 py-1 text-xs font-bold text-[var(--nata-good-ink)] hover:opacity-90"
                    >
                      {copiedField === "sn" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedField === "sn" ? "SN Disalin" : "Salin SN"}
                    </button>
                  </div>
                  <div className="nata-mono mt-2 break-all text-base font-extrabold text-[var(--nata-text)] sm:text-lg">
                    {formattedSn}
                  </div>
                </div>
              ) : isProcessing ? (
                <div className="mt-6 rounded-xl border border-[var(--nata-warn-border)] bg-[var(--nata-warn-bg)] p-4 text-sm text-[var(--nata-warn-ink)]">
                  Pembayaran Anda telah terkonfirmasi. Server sedang mengirimkan item ke akun tujuan secara otomatis (halaman ini diperbarui otomatis).
                </div>
              ) : order.fulfillment_status === "refunded" &&
                order.payment_provider === "nata_member_balance" ? (
                <div className="mt-6 rounded-xl border border-[var(--nata-good-border)] bg-[var(--nata-good-bg)] p-4 text-xs text-[var(--nata-good-ink)]">
                  Transaksi gagal diproses oleh server penyedia. Dana sebesar{" "}
                  <strong className="nata-num">{formatIdr(order.payable_amount_idr)}</strong> telah
                  dikembalikan otomatis ke Saldo Member NataGamestore Anda.
                  {order.provider_message ? ` (${order.provider_message})` : ""}
                </div>
              ) : isFailed ? (
                <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--nata-bad-border)] bg-[var(--nata-bad-bg)] p-4 text-xs text-[var(--nata-bad-ink)]">
                  <span>
                    {order.provider_message
                      ? `Keterangan sistem: ${order.provider_message}`
                      : order.payment_status === "expired"
                        ? "Batas waktu pembayaran QRIS telah berakhir. Anda dapat membuat pesanan baru kapan saja."
                        : "Transaksi membutuhkan pengecekan tim kami. Hubungi CS WhatsApp dengan menyertakan nomor invoice Anda."}
                  </span>
                  {helpWaHref ? (
                    <a
                      href={helpWaHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="nata-btn-secondary !min-h-[36px] shrink-0 !px-3 !text-xs"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      Hubungi CS WhatsApp
                    </a>
                  ) : null}
                </div>
              ) : null}
            </div>

            {/* Rincian Struk Transaksi */}
            <div className="nata-card p-5 sm:p-6">
              <h2 className="text-sm font-bold text-[var(--nata-text)]">Rincian Transaksi</h2>
              <dl className="mt-4 divide-y divide-[var(--nata-border)] text-sm">
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[var(--nata-muted)]">Nomor Invoice</dt>
                  <dd className="nata-mono font-semibold text-[var(--nata-text)]">{order.invoice_number}</dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[var(--nata-muted)]">Game / Layanan</dt>
                  <dd className="font-semibold text-[var(--nata-text)] text-right">{order.game_name}</dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[var(--nata-muted)]">Item</dt>
                  <dd className="font-semibold text-[var(--nata-text)] text-right">{order.product_name}</dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[var(--nata-muted)]">ID / Nomor Tujuan</dt>
                  <dd className="nata-mono font-semibold text-[var(--nata-text)] text-right">
                    {order.target_zone_id
                      ? `${order.target_user_id} (${order.target_zone_id})`
                      : order.target_user_id}
                    {order.target_nickname ? ` · ${order.target_nickname}` : ""}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[var(--nata-muted)]">WhatsApp Pemesan</dt>
                  <dd className="nata-mono text-[var(--nata-text)]">{order.guest_whatsapp_masked}</dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[var(--nata-muted)]">Metode Pembayaran</dt>
                  <dd className="font-semibold text-[var(--nata-text)] text-right">
                    {order.payment_provider === "nata_member_balance"
                      ? "Saldo Member NataGamestore"
                      : order.payment_issuer || "QRIS Otomatis"}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[var(--nata-muted)]">Harga Item</dt>
                  <dd className="nata-num text-[var(--nata-text)]">{formatIdr(order.base_price_idr)}</dd>
                </div>
                {order.discount_idr > 0 ? (
                  <div className="flex justify-between gap-4 py-2.5 font-semibold text-[var(--nata-good-ink)]">
                    <dt>Diskon ({order.voucher_code})</dt>
                    <dd className="nata-num">-{formatIdr(order.discount_idr)}</dd>
                  </div>
                ) : null}
                {order.admin_fee_idr > 0 ? (
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="text-[var(--nata-muted)]">Biaya Admin</dt>
                    <dd className="nata-num text-[var(--nata-text)]">{formatIdr(order.admin_fee_idr)}</dd>
                  </div>
                ) : null}
                {order.payment_provider !== "nata_member_balance" ? (
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="text-[var(--nata-muted)]">Kode Unik Verifikasi</dt>
                    <dd className="nata-num text-[var(--nata-text)]">+{order.unique_code}</dd>
                  </div>
                ) : null}
                <div className="flex justify-between gap-4 py-3 font-bold">
                  <dt className="text-[var(--nata-text)]">Total Dibayar</dt>
                  <dd className="nata-num text-base text-[var(--nata-accent)]">
                    {formatIdr(order.payable_amount_idr)}
                  </dd>
                </div>
              </dl>

              <div className="nata-no-print mt-5 flex flex-wrap gap-2.5 border-t border-[var(--nata-border)] pt-5">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="nata-btn-secondary"
                >
                  <Printer className="h-4 w-4" />
                  Cetak / Simpan PDF
                </button>
                <a href={repeatOrderHref} className="nata-btn-primary">
                  Beli Lagi {order.game_name}
                </a>
                {helpWaHref ? (
                  <a
                    href={helpWaHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="nata-btn-secondary"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Bantuan CS
                  </a>
                ) : null}
              </div>
            </div>
          </div>
        )}
      </div>
    </NataShell>
  );
}
