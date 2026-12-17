import { Link } from "@tanstack/react-router";
import { ReceiptText, ShieldCheck, Smartphone } from "lucide-react";

const PPOB_SERVICES = ["Pulsa", "Paket data", "Token PLN", "E-wallet"] as const;

/**
 * Pembuka etalase editorial: header asimetris (judul + tautan katalog langsung)
 * diikuti strip horizontal TerasPPOB bertema terang tanpa latar grid maupun blur.
 */
export function SaasEtalaseHeader() {
  return (
    <section aria-labelledby="etalase-saas-heading" className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-border pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 max-w-2xl">
          <h2
            id="etalase-saas-heading"
            className="text-balance font-display text-2xl font-bold leading-[1.12] tracking-[-0.03em] text-foreground sm:text-3xl"
          >
            Etalase langsung dari kreator dan toko aktif
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Pilih produk digital siap unduh, pesan jasa seller ber-escrow, atau isi kebutuhan
            harian lewat TerasPPOB dari satu akun.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/produk"
            className="inline-flex min-h-11 items-center justify-center rounded-control bg-primary px-5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-92 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Semua produk
          </Link>
          <Link
            to="/layanan"
            className="inline-flex min-h-11 items-center justify-center rounded-control border border-border bg-card px-4 text-sm font-semibold text-foreground transition-colors hover:border-primary/45 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Semua jasa
          </Link>
          <Link
            to="/terasppob"
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-control border border-primary/35 bg-surface-selected px-4 text-sm font-semibold text-primary transition-colors hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <Smartphone className="size-4 shrink-0" aria-hidden="true" />
            <span>TerasPPOB</span>
          </Link>
        </div>
      </div>

      {/* Strip TerasPPOB terang, datar, dan langsung fungsional */}
      <article className="home-ppob-panel grid overflow-hidden rounded-2xl border border-border lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <div className="flex flex-col justify-between gap-5 p-5 sm:p-7">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                <Smartphone className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span>TerasPPOB</span>
              </p>
              <span className="rounded-md border border-border bg-card px-2.5 py-0.5 text-xs font-semibold text-foreground">
                Buka 24 jam
              </span>
            </div>

            <h3 className="mt-3 font-display text-lg font-bold leading-snug tracking-[-0.02em] text-foreground sm:text-xl">
              Isi pulsa, paket data, dan token PLN
            </h3>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
              Operator dikenali dari nomor HP, dan nama pelanggan PLN dicek sebelum kamu bayar.
              Kalau transaksi gagal permanen, uang kembali ke Saldo Ebrystore. Nomor seri dari
              operator tercetak di struk.
            </p>
          </div>

          <ul role="list" className="flex flex-wrap gap-2">
            {PPOB_SERVICES.map((service) => (
              <li
                key={service}
                className="rounded-md border border-border bg-card px-3 py-1 text-xs font-semibold text-foreground"
              >
                {service}
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col justify-between gap-5 border-t border-border bg-card p-5 sm:p-7 lg:border-l lg:border-t-0">
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">Auto-refund ke saldo</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  Transaksi gagal permanen otomatis kembali ke Saldo Ebrystore tanpa perlu klaim
                  manual.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3 border-t border-border/80 pt-4">
              <ReceiptText className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">Cek nama PLN &amp; SN</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  Nama pelanggan diverifikasi dulu sebelum bayar, dan nomor seri tercetak langsung
                  di struk.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/80 pt-4">
            <span className="text-xs font-medium text-muted-foreground">
              Bayar dengan Saldo Ebrystore atau QRIS
            </span>
            <Link
              to="/terasppob"
              className="inline-flex min-h-11 items-center rounded-control border border-primary/40 bg-surface-selected px-4 text-sm font-semibold text-primary transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Buka TerasPPOB
            </Link>
          </div>
        </div>
      </article>
    </section>
  );
}
