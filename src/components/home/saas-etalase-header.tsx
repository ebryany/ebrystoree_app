import { Link } from "@tanstack/react-router";
import { CheckCircle2, ReceiptText, ShieldCheck, Smartphone } from "lucide-react";

const PPOB_SERVICES = ["Pulsa", "Paket data", "Token PLN", "E-wallet"] as const;

const PPOB_SPECS = [
  { label: "Deteksi nomor", value: "Otomatis kenali operator HP" },
  { label: "Tagihan & PLN", value: "Cek nama pelanggan sebelum bayar" },
  { label: "Proteksi gagal", value: "Auto-refund ke Saldo Ebrystore" },
  { label: "Bukti bayar", value: "Nomor seri (SN) tercetak di struk" },
] as const;

/**
 * Pembuka etalase Modern SaaS:
 * - Header asimetris + tautan katalog langsung.
 * - Kartu produk TerasPPOB bergaya fintech SaaS (panel kiri terang berlapis wash `in oklab`,
 *   panel kanan recessed bezel berisi pratinjau lembar verifikasi transaksi).
 */
export function SaasEtalaseHeader() {
  return (
    <section aria-labelledby="etalase-saas-heading" className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-border pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 max-w-2xl">
          <h2
            id="etalase-saas-heading"
            className="text-balance font-display text-2xl font-bold leading-[1.1] tracking-[-0.032em] text-foreground sm:text-3xl lg:text-[2.2rem]"
          >
            Etalase langsung dari kreator dan toko aktif
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
            Belanja produk digital siap unduh, pesan jasa seller ber-escrow, atau isi kebutuhan
            harian 24 jam lewat TerasPPOB.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/produk"
            className="saas-btn-primary inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Semua produk
          </Link>
          <Link
            to="/layanan"
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground shadow-[var(--elev-1)] transition-colors hover:border-primary/45 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Semua jasa
          </Link>
          <Link
            to="/terasppob"
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-primary/35 bg-surface-selected px-4 text-sm font-semibold text-primary transition-colors hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <Smartphone className="size-4 shrink-0" aria-hidden="true" />
            <span>TerasPPOB</span>
          </Link>
        </div>
      </div>

      {/* Kartu Produk TerasPPOB Bergaya Modern Fintech SaaS */}
      <article className="home-ppob-panel grid overflow-hidden rounded-[24px] border border-border lg:grid-cols-12">
        <div className="flex flex-col justify-between gap-6 p-6 sm:p-8 lg:col-span-7">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-semibold text-foreground shadow-[var(--elev-1)]">
                <Smartphone className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span>TerasPPOB</span>
              </span>
              <span className="rounded-lg border border-primary/25 bg-surface-selected px-2.5 py-1 text-xs font-semibold text-primary">
                Buka 24 jam
              </span>
            </div>

            <h3 className="mt-4 font-display text-xl font-bold leading-snug tracking-[-0.028em] text-foreground sm:text-2xl">
              Isi pulsa, paket data, dan token PLN
            </h3>
            <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-muted-foreground">
              Operator dikenali dari nomor HP, dan nama pelanggan PLN dicek sebelum kamu bayar.
              Kalau transaksi gagal permanen, uang kembali ke Saldo Ebrystore. Nomor seri dari
              operator tercetak di struk.
            </p>
          </div>

          <div className="space-y-4">
            <ul role="list" className="flex flex-wrap gap-2">
              {PPOB_SERVICES.map((service) => (
                <li
                  key={service}
                  className="rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground shadow-[var(--elev-1)]"
                >
                  {service}
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/80 pt-4">
              <span className="text-xs font-medium text-muted-foreground">
                Bayar dengan Saldo Ebrystore atau QRIS
              </span>
              <Link
                to="/terasppob"
                className="saas-btn-primary inline-flex min-h-11 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                Buka TerasPPOB
              </Link>
            </div>
          </div>
        </div>

        {/* Kolom Kanan: Recessed Bezel berisi Lembar Spesifikasi & Verifikasi Transaksi */}
        <div className="border-t border-border/80 p-4 sm:p-6 lg:col-span-5 lg:border-l lg:border-t-0">
          <div className="saas-bezel-stage h-full rounded-2xl p-2.5">
            <div className="saas-stage-card flex h-full flex-col justify-between rounded-xl p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
                <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                  <ReceiptText className="size-4 text-primary" aria-hidden="true" />
                  <span>Alur verifikasi otomatis</span>
                </div>
                <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-primary">
                  <ShieldCheck className="size-3.5" aria-hidden="true" />
                  <span>Auto-refund</span>
                </span>
              </div>

              <dl className="mt-3 divide-y divide-border/80 text-xs">
                {PPOB_SPECS.map((spec) => (
                  <div
                    key={spec.label}
                    className="flex items-start justify-between gap-3 py-2.5 first:pt-1 last:pb-1"
                  >
                    <dt className="shrink-0 font-medium text-muted-foreground">{spec.label}</dt>
                    <dd className="text-right font-semibold text-foreground">{spec.value}</dd>
                  </div>
                ))}
              </dl>

              <div className="mt-3 flex items-center gap-2 rounded-lg border border-primary/25 bg-surface-selected/65 px-3 py-2 text-[11px] font-semibold text-primary">
                <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Struk &amp; nomor seri tersimpan permanen di riwayat akun</span>
              </div>
            </div>
          </div>
        </div>
      </article>
    </section>
  );
}
