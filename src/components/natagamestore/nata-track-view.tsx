import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  Receipt,
  Search,
  Trash2,
} from "@/components/icons/lucide-compat";
import {
  getNataBrandPublic,
  trackNataGuestOrder,
} from "@/lib/natagamestore/storefront.functions";
import {
  formatIdr,
  formatNataFulfillmentStatusLabel,
  formatNataPaymentStatusLabel,
  formatPlnToken20,
  readLocalNataOrders,
  resolveNataHref,
  type NataGuestOrderView,
  type NataLocalOrderBookmark,
} from "@/lib/natagamestore/types";
import { NataShell, useNataShell } from "./nata-shell";

const INV_VERIFY_PREFIX = "nata.inv.v1.";
const LOCAL_ORDERS_KEY = "natagamestore.orders.v1";

function NataTrackInner() {
  const { lang, member, recentOrders } = useNataShell();
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [waLast4, setWaLast4] = useState("");
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<NataGuestOrderView | null>(null);
  const [localHistory, setLocalHistory] = useState<NataLocalOrderBookmark[]>([]);
  const [copiedSn, setCopiedSn] = useState(false);

  useEffect(() => {
    setLocalHistory(readLocalNataOrders());
  }, []);

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanInv = invoiceNumber.trim().toUpperCase();
    const digits = waLast4.replace(/[^0-9]/g, "").slice(-4);
    if (cleanInv.length < 6) {
      setError("Masukkan nomor invoice lengkap (contoh: NATA-261220-AB12CD).");
      return;
    }
    if (digits.length !== 4) {
      setError("Masukkan 4 digit terakhir nomor WhatsApp saat pemesanan.");
      return;
    }

    setSearching(true);
    setError(null);
    setResult(null);
    try {
      const res = await trackNataGuestOrder({
        data: { invoiceNumber: cleanInv, whatsappLast4: digits },
      });
      if (!res.ok) {
        setError(res.error);
      } else {
        setResult(res.order);
        if (typeof window !== "undefined") {
          try {
            window.sessionStorage.setItem(`${INV_VERIFY_PREFIX}${cleanInv}`, digits);
          } catch {
            // Abaikan bila sessionStorage dibatasi
          }
        }
      }
    } catch {
      setError("Gagal melacak pesanan saat ini. Coba lagi.");
    } finally {
      setSearching(false);
    }
  };

  const handleClearLocalHistory = () => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.removeItem(LOCAL_ORDERS_KEY);
    } catch {
      // Abaikan
    }
    setLocalHistory([]);
  };

  const formattedSn =
    result?.provider_sn && result.category.toLowerCase().includes("pln")
      ? formatPlnToken20(result.provider_sn)
      : result?.provider_sn ?? null;

  const handleCopySn = async () => {
    if (!formattedSn) return;
    try {
      await navigator.clipboard.writeText(formattedSn);
      setCopiedSn(true);
      window.setTimeout(() => setCopiedSn(false), 1800);
    } catch {
      // Abaikan
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-8">
      <div>
        <h1 className="text-2xl font-extrabold text-[var(--nata-text)]">
          {lang === "en" ? "Track Order Without Login" : "Lacak Pesanan Tanpa Login"}
        </h1>
        <p className="mt-1 text-sm text-[var(--nata-muted)]">
          {lang === "en"
            ? "Check QRIS payment status, fulfillment progress, and your official SN receipt using your invoice number."
            : "Cek status pembayaran QRIS, pengiriman server game, dan kode SN resmi menggunakan nomor invoice Anda."}
        </p>
      </div>

      <form onSubmit={handleTrack} className="nata-card grid gap-4 p-5 sm:grid-cols-12 sm:items-end">
        <div className="sm:col-span-6">
          <label htmlFor="track-inv" className="block text-xs font-bold text-[var(--nata-text)]">
            {lang === "en" ? "Invoice Number" : "Nomor Invoice"}
          </label>
          <p className="mt-0.5 mb-1.5 text-[11px] text-[var(--nata-muted)]">
            Diawali NATA- diikuti tanggal dan kode unik.
          </p>
          <input
            id="track-inv"
            type="text"
            required
            value={invoiceNumber}
            onChange={(e) => {
              setInvoiceNumber(e.target.value.toUpperCase());
              setError(null);
            }}
            placeholder="NATA-261220-XXXXXX"
            className="nata-input nata-mono uppercase"
          />
        </div>

        <div className="sm:col-span-3">
          <label htmlFor="track-wa" className="block text-xs font-bold text-[var(--nata-text)]">
            {lang === "en" ? "Last 4 WA Digits" : "4 Digit Akhir WA"}
          </label>
          <p className="mt-0.5 mb-1.5 text-[11px] text-[var(--nata-muted)]">
            Verifikasi kepemilikan.
          </p>
          <input
            id="track-wa"
            type="text"
            inputMode="numeric"
            required
            maxLength={4}
            value={waLast4}
            onChange={(e) => {
              setWaLast4(e.target.value.replace(/[^0-9]/g, "").slice(0, 4));
              setError(null);
            }}
            placeholder="7890"
            className="nata-input nata-mono"
          />
        </div>

        <div className="sm:col-span-3">
          <button type="submit" disabled={searching} className="nata-btn-primary w-full">
            {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            {lang === "en" ? "Track Order" : "Cek Pesanan"}
          </button>
        </div>

        {error ? (
          <div
            role="alert"
            className="sm:col-span-12 flex items-center gap-2 rounded-lg border border-[var(--nata-bad-border)] bg-[var(--nata-bad-bg)] px-3 py-2.5 text-xs font-medium text-[var(--nata-bad-ink)]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}
      </form>

      {result ? (
        <div className="nata-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--nata-border)] pb-3">
            <div>
              <div className="nata-mono text-xs font-bold text-[var(--nata-accent)]">
                {result.invoice_number}
              </div>
              <div className="text-base font-bold text-[var(--nata-text)]">
                {result.game_name} · {result.product_name}
              </div>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-bold ${
                result.fulfillment_status === "succeeded"
                  ? "border-[var(--nata-good-border)] bg-[var(--nata-good-bg)] text-[var(--nata-good-ink)]"
                  : result.payment_status === "expired" || result.fulfillment_status === "failed"
                    ? "border-[var(--nata-bad-border)] bg-[var(--nata-bad-bg)] text-[var(--nata-bad-ink)]"
                    : "border-[var(--nata-warn-border)] bg-[var(--nata-warn-bg)] text-[var(--nata-warn-ink)]"
              }`}
            >
              {result.fulfillment_status === "succeeded" ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <Clock className="h-3.5 w-3.5" />
              )}
              {formatNataPaymentStatusLabel(result.payment_status)} ·{" "}
              {formatNataFulfillmentStatusLabel(result.fulfillment_status)}
            </span>
          </div>

          <div className="grid gap-3 text-xs sm:grid-cols-3">
            <div>
              <span className="text-[var(--nata-muted)]">Tujuan</span>
              <div className="nata-mono mt-0.5 break-all font-semibold text-[var(--nata-text)]">
                {result.target_combined}
              </div>
            </div>
            <div>
              <span className="text-[var(--nata-muted)]">Total Bayar</span>
              <div className="nata-num mt-0.5 font-semibold text-[var(--nata-accent)]">
                {formatIdr(result.payable_amount_idr)}
              </div>
            </div>
            <div>
              <span className="text-[var(--nata-muted)]">SN / Token Resmi</span>
              <div className="mt-0.5 flex flex-wrap items-center gap-2">
                <span className="nata-mono break-all font-semibold text-[var(--nata-good-ink)]">
                  {formattedSn || "Menunggu / belum tersedia"}
                </span>
                {formattedSn ? (
                  <button
                    type="button"
                    onClick={() => void handleCopySn()}
                    className="inline-flex min-h-8 items-center gap-1 rounded-md border border-[var(--nata-border-strong)] bg-[var(--nata-surface-2)] px-2 py-0.5 text-[11px] font-semibold text-[var(--nata-text)]"
                  >
                    {copiedSn ? <Check className="h-3 w-3 text-[var(--nata-good-ink)]" /> : <Copy className="h-3 w-3" />}
                    {copiedSn ? "Disalin" : "Salin"}
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          <a
            href={resolveNataHref(`/invoice/${result.invoice_number}`)}
            className="nata-btn-primary"
          >
            <Receipt className="h-4 w-4" />
            Buka Halaman Invoice &amp; Struk Lengkap
          </a>
        </div>
      ) : null}

      {/* Riwayat Akun Member (jika sedang login) */}
      {member && recentOrders.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-[var(--nata-text)]">
            Riwayat Akun Member ({member.displayName})
          </h2>
          <div className="space-y-2.5">
            {recentOrders.map((ord) => (
              <a
                key={ord.invoice_number}
                href={resolveNataHref(`/invoice/${ord.invoice_number}`)}
                className="nata-card-interactive flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
              >
                <div className="min-w-0">
                  <div className="nata-mono text-xs font-bold text-[var(--nata-accent)]">
                    {ord.invoice_number}
                  </div>
                  <div className="truncate text-sm font-semibold text-[var(--nata-text)]">
                    {ord.game_name} · {ord.product_name}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--nata-muted)]">
                    {formatNataPaymentStatusLabel(ord.payment_status)} ·{" "}
                    {formatNataFulfillmentStatusLabel(ord.fulfillment_status)}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="nata-num text-sm font-bold text-[var(--nata-text)]">
                    {formatIdr(ord.payable_amount_idr)}
                  </div>
                  <div className="text-[11px] text-[var(--nata-muted)]">
                    {new Date(ord.created_at).toLocaleString("id-ID", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </div>
                </div>
              </a>
            ))}
          </div>
        </section>
      ) : null}

      {/* Daftar Riwayat Lokal Perangkat Pembeli */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[var(--nata-text)]">
            Riwayat Transaksi di Perangkat Ini
          </h2>
          {localHistory.length > 0 ? (
            <button
              type="button"
              onClick={handleClearLocalHistory}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--nata-border)] px-2.5 text-xs font-semibold text-[var(--nata-muted)] hover:border-[var(--nata-bad-border)] hover:text-[var(--nata-bad-ink)]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Hapus Riwayat Lokal
            </button>
          ) : null}
        </div>
        {localHistory.length === 0 ? (
          <div className="nata-card p-6 text-sm text-[var(--nata-muted)]">
            Belum ada riwayat transaksi yang tersimpan di browser ini. Gunakan formulir di atas untuk melacak pesanan dari perangkat lain.
          </div>
        ) : (
          <div className="space-y-2.5">
            {localHistory.map((item) => (
              <a
                key={item.invoiceNumber}
                href={`${resolveNataHref(`/invoice/${item.invoiceNumber}`)}?t=${encodeURIComponent(item.guestToken)}`}
                className="nata-card-interactive flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
              >
                <div>
                  <div className="nata-mono text-xs font-bold text-[var(--nata-accent)]">
                    {item.invoiceNumber}
                  </div>
                  <div className="text-sm font-semibold text-[var(--nata-text)]">
                    {item.gameName} · {item.productName}
                  </div>
                </div>
                <div className="text-right">
                  <div className="nata-num text-sm font-bold text-[var(--nata-text)]">
                    {formatIdr(item.payableAmount)}
                  </div>
                  <div className="text-[11px] text-[var(--nata-muted)]">
                    {new Date(item.createdAt).toLocaleString("id-ID", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </div>
                </div>
              </a>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function NataTrackView() {
  const { data: brand } = useQuery({
    queryKey: ["nata-brand-public"],
    queryFn: () => getNataBrandPublic(),
    staleTime: 60_000,
  });

  return (
    <NataShell brand={brand} activeNav="track">
      <NataTrackInner />
    </NataShell>
  );
}
