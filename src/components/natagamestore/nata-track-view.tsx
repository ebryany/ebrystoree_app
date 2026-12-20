import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  Receipt,
  Search,
} from "@/components/icons/lucide-compat";
import {
  getNataBrandPublic,
  trackNataGuestOrder,
} from "@/lib/natagamestore/storefront.functions";
import {
  formatIdr,
  readLocalNataOrders,
  resolveNataHref,
  type NataGuestOrderView,
  type NataLocalOrderBookmark,
} from "@/lib/natagamestore/types";
import { NataShell } from "./nata-shell";

export function NataTrackView() {
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [waLast4, setWaLast4] = useState("");
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<NataGuestOrderView | null>(null);
  const [localHistory, setLocalHistory] = useState<NataLocalOrderBookmark[]>([]);

  const { data: brand } = useQuery({
    queryKey: ["nata-brand-public"],
    queryFn: () => getNataBrandPublic(),
    staleTime: 60_000,
  });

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
      }
    } catch {
      setError("Gagal melacak pesanan saat ini. Coba lagi.");
    } finally {
      setSearching(false);
    }
  };

  return (
    <NataShell brand={brand}>
      <div className="mx-auto max-w-4xl space-y-8 px-4 py-8">
        <div>
          <h1 className="text-2xl font-extrabold text-[var(--nata-text)]">
            Lacak Pesanan Tanpa Login
          </h1>
          <p className="mt-1 text-sm text-[var(--nata-muted)]">
            Cek status pembayaran QRIS, pengiriman server game, dan kode SN resmi menggunakan nomor invoice Anda.
          </p>
        </div>

        <form onSubmit={handleTrack} className="nata-card grid gap-4 p-5 sm:grid-cols-12 sm:items-end">
          <div className="sm:col-span-6">
            <label htmlFor="track-inv" className="block text-xs font-bold text-[var(--nata-text)]">
              Nomor Invoice
            </label>
            <p className="mt-0.5 mb-1.5 text-[11px] text-[var(--nata-muted)]">
              Diawali NATA- diikuti tanggal dan kode unik.
            </p>
            <input
              id="track-inv"
              type="text"
              required
              value={invoiceNumber}
              onChange={(e) => setInvoiceNumber(e.target.value.toUpperCase())}
              placeholder="NATA-261220-XXXXXX"
              className="nata-input nata-mono uppercase"
            />
          </div>

          <div className="sm:col-span-3">
            <label htmlFor="track-wa" className="block text-xs font-bold text-[var(--nata-text)]">
              4 Digit Akhir WA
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
              onChange={(e) => setWaLast4(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
              placeholder="7890"
              className="nata-input nata-mono"
            />
          </div>

          <div className="sm:col-span-3">
            <button type="submit" disabled={searching} className="nata-btn-primary w-full">
              {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              Cek Pesanan
            </button>
          </div>

          {error ? (
            <div role="alert" className="sm:col-span-12 flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              {error}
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
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--nata-surface-2)] px-3 py-1 text-xs font-bold text-[var(--nata-text)]">
                {result.fulfillment_status === "succeeded" ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Clock className="h-3.5 w-3.5 text-amber-400" />
                )}
                Bayar: {result.payment_status} · Proses: {result.fulfillment_status}
              </span>
            </div>

            <div className="grid gap-3 text-xs sm:grid-cols-3">
              <div>
                <span className="text-[var(--nata-muted)]">Tujuan</span>
                <div className="nata-mono mt-0.5 font-semibold text-[var(--nata-text)]">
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
                <span className="text-[var(--nata-muted)]">SN / Ref</span>
                <div className="nata-mono mt-0.5 truncate font-semibold text-emerald-300">
                  {result.provider_sn || "Menunggu / belum tersedia"}
                </div>
              </div>
            </div>

            <a
              href={resolveNataHref(`/invoice/${result.invoice_number}`)}
              className="nata-btn-primary"
            >
              <Receipt className="h-4 w-4" />
              Buka Halaman Invoice & Struk Lengkap
            </a>
          </div>
        ) : null}

        {/* Daftar Riwayat Lokal Perangkat Pembeli */}
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-[var(--nata-text)]">
            Riwayat Transaksi di Perangkat Ini
          </h2>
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
    </NataShell>
  );
}
