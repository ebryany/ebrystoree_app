import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";

import {
  ScrollHairline,
  ScrollLineMask,
  ScrollRevealItem,
  ScrollRevealSection,
} from "@/components/home/scroll-choreography";

const ETALASE_STREAMS = [
  {
    index: "01",
    title: "Produk Digital Instan",
    body: "Bayar lewat QRIS atau Saldo Ebrystore, tautan unduhan terbit otomatis di akun tanpa menunggu seller online.",
    to: "/produk" as const,
    cta: "Buka katalog produk",
  },
  {
    index: "02",
    title: "Jasa Seller Ber-Escrow",
    body: "Lingkup kerja, durasi pengerjaan, dan batas revisi tertulis jelas. Dana ditahan sistem sampai hasil Anda terima.",
    to: "/layanan" as const,
    cta: "Lihat daftar jasa",
  },
  {
    index: "03",
    title: "Diskusi Langsung di Toko",
    body: "Tanya detail produk atau kesepakatan jasa lewat chat real-time sebelum checkout tanpa berpindah aplikasi.",
    to: "/produk" as const,
    cta: "Jelajahi etalase",
  },
] as const;

/**
 * Pengantar Etalase Live bergaya SaaS editorial (menggantikan banner promo & grid
 * ikon kategori e-commerce pada halaman beranda). Terbuka langsung di atas kanvas
 * tanpa card bertumpuk, dengan animasi scroll mask-reveal dan garis hairline.
 */
export function SaasEtalaseHeader() {
  return (
    <ScrollRevealSection>
      <section aria-labelledby="etalase-saas-heading" className="pb-2">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-end lg:gap-12">
          <ScrollLineMask>
            <h2
              id="etalase-saas-heading"
              className="font-display text-2xl font-bold leading-[1.12] tracking-[-0.028em] text-foreground sm:text-3xl lg:text-[2.25rem]"
            >
              Etalase langsung dari <span className="text-primary">kreator &amp; toko aktif</span>
            </h2>
          </ScrollLineMask>

          <ScrollRevealItem
            index={0}
            yOffset={18}
            className="flex flex-wrap items-center gap-3 lg:justify-end"
          >
            <Link
              to="/produk"
              className="ebry-spring-lift inline-flex min-h-11 items-center gap-1.5 rounded-control bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-[var(--elev-1)] transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>Semua produk</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            <Link
              to="/layanan"
              className="inline-flex min-h-11 items-center rounded-control border border-border bg-card px-4 text-sm font-semibold text-foreground transition-colors hover:border-primary/45 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Semua jasa
            </Link>
          </ScrollRevealItem>
        </div>

        <ScrollHairline delay={0.1} className="mt-8" />

        <div className="grid grid-cols-1 divide-y divide-border md:grid-cols-3 md:divide-x md:divide-y-0">
          {ETALASE_STREAMS.map((stream, i) => (
            <ScrollRevealItem
              key={stream.index}
              index={i + 1}
              stepDelay={0.08}
              yOffset={24}
              className={`flex flex-col justify-between py-5 md:px-6 md:py-6 ${
                i === 0 ? "md:pl-0" : ""
              } ${i === ETALASE_STREAMS.length - 1 ? "md:pr-0" : ""}`}
            >
              <div>
                <p className="font-mono text-xs font-semibold tabular-nums text-primary">
                  {stream.index}
                </p>
                <h3 className="mt-2 font-display text-base font-bold tracking-tight text-foreground">
                  {stream.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                  {stream.body}
                </p>
              </div>
              <Link
                to={stream.to}
                className="mt-4 inline-flex min-h-11 w-fit items-center gap-1.5 text-xs font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>{stream.cta}</span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </ScrollRevealItem>
          ))}
        </div>

        <ScrollHairline delay={0.22} />
      </section>
    </ScrollRevealSection>
  );
}
