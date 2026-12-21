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
  Printer,
  RefreshCw,
  ShieldCheck,
} from "@/components/icons/lucide-compat";
import { getNataGuestInvoice } from "@/lib/natagamestore/storefront.functions";
import {
  formatIdr,
  formatPlnToken20,
  readLocalNataOrders,
  resolveNataHref,
  type NataBrandSettings,
  type NataGuestOrderView,
} from "@/lib/natagamestore/types";
import { NataShell } from "./nata-shell";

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
  const [waLast4, setWaLast4] = useState("");
  const [needsVerify, setNeedsVerify] = useState(false);
  const [brand, setBrand] = useState<NataBrandSettings | null>(null);
  const [order, setOrder] = useState<NataGuestOrderView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [polling, setPolling] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Jika token tidak ada di query string, coba cocokkan dari bookmark perangkat lokal
  useEffect(() => {
    if (token) return;
    const saved = readLocalNataOrders().find(
      (x) => x.invoiceNumber.toUpperCase() === invoiceNumber.toUpperCase(),
    );
    if (saved?.guestToken) {
      setToken(saved.guestToken);
    }
  }, [invoiceNumber, token]);

  const fetchInvoice = useCallback(
    async (opts?: { manual?: boolean; last4Override?: string }) => {
      if (opts?.manual) setPolling(true);
      try {
        const res = await getNataGuestInvoice({
          data: {
            invoiceNumber,
            ...(token ? { guestToken: token } : {}),
            ...(opts?.last4Override || waLast4
              ? { whatsappLast4: opts?.last4Override || waLast4 }
              : {}),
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
    [invoiceNumber, token, waLast4],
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
    const digits = waLast4.replace(/[^0-9]/g, "").slice(-4);
    if (digits.length !== 4) {
      setError("Masukkan tepat 4 digit terakhir nomor WhatsApp pemesan.");
      return;
    }
    setWaLast4(digits);
    void fetchInvoice({ manual: true, last4Override: digits });
  };

  const isPaid = order?.payment_status === "paid";
  const isSuccess = isPaid && order?.fulfillment_status === "succeeded";
  const isProcessing =
    isPaid &&
    (order?.fulfillment_status === "queued" ||
      order?.fulfillment_status === "dispatching" ||
      order?.fulfillment_status === "pending");
  const isFailed =
    order?.payment_status === "expired" ||
    order?.payment_status === "cancelled" ||
    order?.fulfillment_status === "failed" ||
    order?.fulfillment_status === "refunded";

  const formattedSn =
    order?.provider_sn && order.category.toLowerCase().includes("pln")
      ? formatPlnToken20(order.provider_sn)
      : order?.provider_sn ?? null;

  return (
    <NataShell brand={brand}>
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
                  value={waLast4}
                  onChange={(e) => setWaLast4(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
                  placeholder="Contoh: 7890"
                  className="nata-input nata-mono mt-1.5 text-center text-lg tracking-widest"
                />
              </div>
              {error ? <p className="text-xs text-rose-300">{error}</p> : null}
              <button type="submit" disabled={polling} className="nata-btn-primary w-full">
                {polling ? <Loader2 className="h-4 w-4 animate-spin" /> : "Buka Invoice"}
              </button>
            </form>
          </div>
        ) : error || !order ? (
          <div className="nata-card p-8 text-center">
            <AlertCircle className="mx-auto h-9 w-9 text-rose-400" />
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
                  <div className="flex items-center gap-2">
                    <span className="nata-mono text-xs font-bold text-[var(--nata-accent)]">
                      {order.invoice_number}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy("invoice", order.invoice_number)}
                      aria-label="Salin nomor invoice"
                      className="text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                    >
                      {copiedField === "invoice" ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                  <h1 className="mt-1.5 text-xl font-extrabold text-[var(--nata-text)]">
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
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-300">
                      <CheckCircle2 className="h-4 w-4" />
                      Sukses
                    </span>
                  ) : isProcessing ? (
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-200">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Diproses
                    </span>
                  ) : order.payment_status === "waiting_payment" ? (
                    <span className="nata-mono inline-flex items-center gap-1.5 rounded-lg bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-300">
                      <Clock className="h-4 w-4" />
                      {formatRemaining(order.expired_at, nowMs)}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500/15 px-3 py-1.5 text-xs font-bold text-rose-300">
                      {order.fulfillment_status === "refunded" ? "Refund" : "Selesai/Gagal"}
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
                    <div className="rounded-xl border border-[var(--nata-accent)]/40 bg-[#0d1624] p-4">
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
                          className="nata-btn-secondary !py-1.5 !px-3 !text-xs"
                        >
                          {copiedField === "amount" ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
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
                      <p className="mt-2 text-xs text-amber-200/90">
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
                <div className="mt-6 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                      Nomor SN / Kode Voucher / Token Resmi
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy("sn", formattedSn)}
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-500/20 px-2.5 py-1 text-xs font-bold text-emerald-200 hover:bg-emerald-500/30"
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
                <div className="mt-6 rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 text-sm text-amber-200">
                  Pembayaran Anda telah terkonfirmasi. Server sedang mengirimkan item ke akun tujuan secara otomatis (halaman ini diperbarui otomatis).
                </div>
              ) : order.fulfillment_status === "refunded" &&
                order.payment_provider === "nata_member_balance" ? (
                <div className="mt-6 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 text-xs text-emerald-200">
                  Transaksi gagal diproses oleh server penyedia. Dana sebesar{" "}
                  <strong className="nata-num">{formatIdr(order.payable_amount_idr)}</strong> telah
                  dikembalikan otomatis ke Saldo Member NataGamestore Anda.
                  {order.provider_message ? ` (${order.provider_message})` : ""}
                </div>
              ) : isFailed && order.provider_message ? (
                <div className="mt-6 rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-xs text-rose-200">
                  Keterangan sistem: {order.provider_message}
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
                  <div className="flex justify-between gap-4 py-2.5 text-emerald-300">
                    <dt>Diskon ({order.voucher_code})</dt>
                    <dd className="nata-num">-{formatIdr(order.discount_idr)}</dd>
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
                <a
                  href={resolveNataHref(`/topup/${order.game_slug}`)}
                  className="nata-btn-primary"
                >
                  Beli Lagi {order.game_name}
                </a>
              </div>
            </div>
          </div>
        )}
      </div>
    </NataShell>
  );
}
