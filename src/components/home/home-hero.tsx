import { Link } from "@tanstack/react-router";
import { ArrowRight, BarChart3, MessagesSquare, ShieldCheck, Store, Wallet } from "lucide-react";

import { EbryWebglSurface } from "@/components/home/ebry-webgl-surface";
import { SpotlightCard } from "@/components/home/motion-primitives";
import {
  ScrollHairline,
  ScrollLineMask,
  ScrollRevealItem,
  ScrollRevealSection,
} from "@/components/home/scroll-choreography";

/**
 * Jalur masuk seller terbuka tanpa outer card maupun blok gelap bertumpuk:
 * tipografi editorial di kiri + daftar 4 kemampuan bernomor murni di bawah
 * dengan gelombang 3D Three.js transparan yang bereaksi terhadap scroll.
 */

const PERKS = [
  {
    icon: Store,
    title: "Toko & profil Teras",
    body: "Halaman toko dan profil kreator di Teras untuk menautkan produk dan video Klip langsung ke pembeli.",
  },
  {
    icon: MessagesSquare,
    title: "Chat ala WhatsApp & Auto-DM",
    body: "Balas komentar kata kunci otomatis dan kirim kartu katalog langsung di dalam ruang obrolan.",
  },
  {
    icon: BarChart3,
    title: "Pesanan & escrow terpantau",
    body: "Setiap pesanan punya status, riwayat revisi, dan perlindungan escrow yang jelas bagi kedua pihak.",
  },
  {
    icon: Wallet,
    title: "Pendapatan tercatat rapi",
    body: "Hasil penjualan masuk ke saldo toko setelah transaksi tuntas dan pembeli menerima hasil.",
  },
];

export function SellerJoinSection({
  stores = [],
}: {
  /** Toko nyata dari katalog jasa yang sudah dimuat homepage (bukan data karangan). */
  stores?: Array<{ name: string; slug: string }>;
}) {
  return (
    <section
      aria-labelledby="seller-join-heading"
      className="relative overflow-hidden border-t border-border pt-14 sm:pt-20"
    >
      {/* Latar PatternCraft grid & FeralUI mesh tipis menyatu dengan permukaan Three.js */}
      <div
        aria-hidden="true"
        className="ebry-patterncraft-grid pointer-events-none absolute inset-0 opacity-70"
      />
      <div
        aria-hidden="true"
        className="ebry-feral-mesh pointer-events-none absolute inset-0 opacity-85"
      />
      {/* Gelombang 3D Three.js transparan menyatu langsung dengan latar halaman */}
      <EbryWebglSurface activePillar="teras" className="opacity-75 lg:left-[42%]" />

      <ScrollRevealSection className="relative z-10 pb-14">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-end lg:gap-12">
          <div className="min-w-0">
            <ScrollLineMask>
              <h2
                id="seller-join-heading"
                className="max-w-[20ch] font-display text-2xl font-bold leading-[1.12] tracking-[-0.028em] text-foreground sm:text-3xl lg:text-[2.45rem]"
              >
                Punya produk digital atau jasa untuk <span className="text-primary">dijual?</span>
              </h2>
            </ScrollLineMask>
            <ScrollRevealItem index={0} yOffset={20}>
              <p className="mt-3.5 max-w-lg text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
                Buka toko, susun kesepakatan kerja, dan terima pendapatan yang tercatat di saldo
                toko setelah pembeli menerima hasil.
              </p>
            </ScrollRevealItem>
          </div>

          <ScrollRevealItem
            index={1}
            yOffset={20}
            className="flex flex-col items-start gap-3 lg:items-end"
          >
            <div className="flex flex-wrap items-center gap-3">
              <Link
                to="/auth"
                className="ebry-spring-lift inline-flex min-h-11 items-center justify-center gap-1.5 rounded-control bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-[var(--elev-1)] transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>Mulai jualan</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              <Link
                to="/bantuan"
                className="inline-flex min-h-11 items-center justify-center rounded-control border border-border bg-card/90 px-4 text-sm font-semibold text-foreground backdrop-blur-sm transition-colors hover:border-primary/45 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Cara kerja jualan
              </Link>
            </div>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
              Setiap jasa ditinjau admin sebelum tayang
            </p>
          </ScrollRevealItem>
        </div>

        <ScrollHairline delay={0.12} className="mt-10" />

        {/* 4 manfaat bernomor terbuka dengan sorotan kursor halus (SpotlightCard) */}
        <SpotlightCard>
          <ol className="relative z-10 grid grid-cols-1 divide-y divide-border sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
            {PERKS.map((perk, i) => (
              <li
                key={perk.title}
                className={`py-6 sm:px-6 sm:py-8 ${i === 0 ? "sm:pl-0" : ""} ${
                  i >= 2 ? "sm:border-t sm:border-border lg:border-t-0" : ""
                } ${i % 2 === 1 ? "sm:border-l sm:border-border" : ""} ${
                  i === PERKS.length - 1 ? "lg:pr-0" : ""
                }`}
              >
                <ScrollRevealItem index={i + 1} stepDelay={0.075} yOffset={26}>
                  <div className="flex items-center justify-between gap-2">
                    <perk.icon
                      className="size-4 text-primary"
                      aria-hidden="true"
                      strokeWidth={1.75}
                    />
                    <span
                      aria-hidden="true"
                      className="font-mono text-xs font-semibold tabular-nums text-muted-foreground"
                    >
                      {String(i + 1).padStart(2, "0")}
                    </span>
                  </div>
                  <p className="mt-4 font-display text-sm font-bold text-foreground sm:text-base">
                    {perk.title}
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                    {perk.body}
                  </p>
                </ScrollRevealItem>
              </li>
            ))}
          </ol>
        </SpotlightCard>

        {/* Bukti nyata: toko yang benar-benar punya jasa tayang */}
        {stores.length > 0 ? (
          <>
            <ScrollHairline delay={0.26} />
            <ScrollRevealItem
              index={5}
              yOffset={18}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-6"
            >
              <p className="text-xs font-semibold text-muted-foreground">
                Toko yang sudah berjualan
              </p>
              <ul className="flex min-w-0 flex-wrap gap-2">
                {stores.map((store) => (
                  <li key={store.slug}>
                    <Link
                      to="/toko/$slug"
                      params={{ slug: store.slug }}
                      className="ebry-transition-card inline-flex min-h-11 items-center rounded-control border border-border bg-card/90 px-3.5 text-xs font-semibold text-foreground backdrop-blur-sm hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {store.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </ScrollRevealItem>
          </>
        ) : null}
      </ScrollRevealSection>
    </section>
  );
}
