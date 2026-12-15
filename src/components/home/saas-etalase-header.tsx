import { Link } from "@tanstack/react-router";
import { ArrowRight, ReceiptText, ShieldCheck, Smartphone, Zap } from "lucide-react";

import {
  ScrollLineMask,
  ScrollRevealItem,
  ScrollRevealSection,
} from "@/components/home/scroll-choreography";

const PPOB_MINI_TAGS = ["Pulsa", "Paket data", "Token PLN", "E-wallet"] as const;

/**
 * Pembuka etalase: judul, tiga tautan katalog, dan satu kartu TerasPPOB bertema terang.
 * Kartu tiga pilar sengaja tidak diulang di sini karena sudah dijelaskan di hero dan showcase.
 */
export function SaasEtalaseHeader() {
  return (
    <ScrollRevealSection>
      <section aria-labelledby="etalase-saas-heading" className="pb-2">
        <div className="mx-auto max-w-2xl text-center">
          <ScrollLineMask>
            <h2
              id="etalase-saas-heading"
              className="text-balance font-display text-2xl font-bold leading-[1.1] tracking-[-0.032em] text-foreground sm:text-4xl lg:text-[2.6rem]"
            >
              Etalase langsung dari kreator dan toko aktif
            </h2>
          </ScrollLineMask>

          <ScrollRevealItem
            index={0}
            yOffset={16}
            className="mt-6 flex flex-wrap items-center justify-center gap-2.5"
          >
            <Link
              to="/produk"
              className="home-studio-lift inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-[0_10px_24px_-10px_color-mix(in_oklab,var(--color-primary)_60%,transparent)] transition-opacity hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>Semua produk</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            <Link
              to="/layanan"
              className="inline-flex min-h-11 items-center rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground shadow-2xs transition-colors hover:border-primary/45 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Semua jasa
            </Link>
            <Link
              to="/terasppob"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-primary/30 bg-surface-selected/70 px-4 text-sm font-semibold text-primary transition-colors hover:bg-surface-selected focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Zap className="size-3.5 shrink-0" aria-hidden="true" />
              <span>TerasPPOB</span>
            </Link>
          </ScrollRevealItem>
        </div>

        {/* Kartu TerasPPOB */}
        <ScrollRevealItem index={1} yOffset={22} className="mt-10">
          <article className="home-float-card home-studio-lift grid overflow-hidden rounded-[28px] lg:grid-cols-[minmax(0,1.02fr)_minmax(0,0.98fr)]">
            {/* Panel studio terang kiri */}
            <div className="home-ppob-panel relative flex min-h-[14.5rem] flex-col justify-between overflow-hidden border-b border-border/80 p-6 sm:p-8 lg:border-b-0 lg:border-r">
              <div
                aria-hidden="true"
                className="ebry-patterncraft-grid pointer-events-none absolute inset-0 opacity-35"
              />

              <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
                <p className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                  <span
                    aria-hidden="true"
                    className="grid size-8 place-items-center rounded-xl border border-border/85 bg-card text-primary shadow-2xs"
                  >
                    <Smartphone className="size-4" />
                  </span>
                  <span>TerasPPOB</span>
                </p>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border/85 bg-card/95 px-3 py-1 text-xs font-semibold text-foreground shadow-2xs">
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />
                  <span>Buka 24 jam</span>
                </span>
              </div>

              <div className="relative z-10 my-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="rounded-2xl border border-border/85 bg-card/90 p-3 shadow-2xs backdrop-blur-sm">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <ShieldCheck className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                    <span>Auto-refund ke saldo</span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                    Transaksi gagal permanen otomatis kembali ke Saldo Ebrystore.
                  </p>
                </div>
                <div className="rounded-2xl border border-border/85 bg-card/90 p-3 shadow-2xs backdrop-blur-sm">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <ReceiptText className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                    <span>Cek nama PLN &amp; SN</span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                    Nama pelanggan diverifikasi dulu, nomor seri tercetak di struk.
                  </p>
                </div>
              </div>

              <div className="relative z-10 flex flex-wrap gap-2">
                {PPOB_MINI_TAGS.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-xl border border-border/90 bg-card/95 px-3 py-1.5 text-xs font-semibold text-foreground shadow-2xs"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>

            {/* Teks kanan */}
            <div className="flex flex-col justify-between bg-card p-6 sm:p-8 lg:p-10">
              <div>
                <h3 className="font-display text-xl font-bold leading-snug tracking-[-0.025em] text-foreground sm:text-2xl">
                  Isi pulsa, paket data, dan token PLN
                </h3>
                <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
                  Operator dikenali dari nomor HP, dan nama pelanggan PLN dicek sebelum kamu bayar.
                  Kalau transaksi gagal permanen, uang kembali ke Saldo Ebrystore. Nomor seri dari
                  operator tercetak di struk.
                </p>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border/75 pt-5">
                <span className="text-xs font-medium text-muted-foreground">
                  Bayar dengan Saldo Ebrystore atau QRIS
                </span>
                <Link
                  to="/terasppob"
                  className="group inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span>Buka TerasPPOB</span>
                  <ArrowRight
                    className="size-4 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none"
                    aria-hidden="true"
                  />
                </Link>
              </div>
            </div>
          </article>
        </ScrollRevealItem>
      </section>
    </ScrollRevealSection>
  );
}
