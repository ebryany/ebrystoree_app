import { ArrowRight } from "@/components/icons/lucide-compat";

import { HomeButton } from "@/components/home/home-astryx";

const PPOB_SERVICES = ["Pulsa", "Paket data", "Token PLN", "E-wallet"] as const;

/**
 * Pembuka etalase: judul besar di kiri, dua tautan katalog di kanan, lalu satu baris
 * TerasPPOB yang dibatasi garis tipis (bukan kartu).
 */
export function SaasEtalaseHeader() {
  return (
    <section aria-labelledby="etalase-saas-heading" className="space-y-10">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 max-w-2xl">
          <h2
            id="etalase-saas-heading"
            className="hp-heading text-[clamp(2rem,1.3rem+2.4vw,3.1rem)]"
          >
            Etalase langsung dari kreator dan toko aktif
          </h2>
          <p className="mt-4 text-[15px] leading-relaxed text-[var(--home-ink-muted)]">
            Produk digital siap unduh, jasa seller ber-escrow, dan kebutuhan harian lewat TerasPPOB.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <HomeButton variant="secondary" size="md" href="/produk" label="Semua produk" />
          <HomeButton variant="ghost" size="md" href="/layanan" label="Semua jasa" />
        </div>
      </div>

      <div className="flex flex-col gap-5 border-y border-[var(--home-border)] py-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <p className="font-mono text-xs font-semibold text-[var(--home-accent-text)]">
            TerasPPOB · 24 jam
          </p>
          <h3 className="mt-1.5 text-lg font-semibold tracking-[-0.02em] text-[var(--home-ink)]">
            Isi pulsa, paket data, dan token PLN
          </h3>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--home-ink-muted)]">
            {PPOB_SERVICES.join(" · ")}. Nama pelanggan PLN dicek sebelum bayar, transaksi gagal
            kembali ke Saldo Ebrystore, dan nomor seri tercetak di struk.
          </p>
        </div>
        <div className="shrink-0">
          <HomeButton
            variant="primary"
            size="md"
            href="/terasppob"
            label="Buka TerasPPOB"
            endContent={<ArrowRight className="size-4" aria-hidden="true" />}
          />
        </div>
      </div>
    </section>
  );
}
