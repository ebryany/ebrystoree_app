import { Link } from "@tanstack/react-router";
import { ArrowRight, BarChart3, MessagesSquare, ShieldCheck, Store, Wallet } from "lucide-react";

import { EbryWebglSurface } from "@/components/home/ebry-webgl-surface";
import {
  ScrollLineMask,
  ScrollRevealItem,
  ScrollRevealSection,
} from "@/components/home/scroll-choreography";

/**
 * Ajakan menjadi seller: kanvas studio terang selaras dengan HomeHero dan beradaptasi
 * ke mode gelap secara otomatis, berisi CTA utama, empat manfaat, dan daftar toko nyata.
 */

const PERKS = [
  {
    icon: Store,
    title: "Toko & profil Teras",
    body: "Satu halaman toko dan satu profil Teras. Produk dan video Klip kamu tertaut ke keduanya.",
  },
  {
    icon: MessagesSquare,
    title: "Chat ala WhatsApp & Auto-DM",
    body: "Komentar berisi kata kunci dibalas otomatis lewat DM, dan kartu produk bisa dikirim di obrolan.",
  },
  {
    icon: BarChart3,
    title: "Pesanan & escrow terpantau",
    body: "Setiap pesanan punya status dan riwayat revisi. Uang pembeli ditahan di escrow sampai selesai.",
  },
  {
    icon: Wallet,
    title: "Pendapatan tercatat rapi",
    body: "Hasil penjualan masuk ke saldo toko setelah pembeli menerima pesanannya.",
  },
];

export function SellerJoinSection({
  stores = [],
}: {
  /** Toko nyata dari katalog jasa yang sudah dimuat homepage (bukan data karangan). */
  stores?: Array<{ name: string; slug: string }>;
}) {
  return (
    <section aria-labelledby="seller-join-heading" className="pt-4 sm:pt-8">
      <div className="home-studio-surface relative overflow-hidden rounded-[32px] border border-border/90 px-6 py-12 sm:px-10 sm:py-16 lg:px-14 lg:py-20">
        {/* Lapisan grid studio tipis + gelombang WebGL transparan yang bisa dijeda */}
        <div
          aria-hidden="true"
          className="ebry-patterncraft-grid pointer-events-none absolute inset-0 opacity-30"
        />
        <EbryWebglSurface activePillar="teras" className="opacity-40" />

        <ScrollRevealSection className="relative z-10">
          <div className="mx-auto max-w-2xl text-center">
            <ScrollLineMask>
              <h2
                id="seller-join-heading"
                className="text-balance font-display text-3xl font-bold leading-[1.08] tracking-[-0.035em] text-foreground sm:text-4xl lg:text-[2.85rem]"
              >
                Punya produk digital atau jasa untuk dijual?
              </h2>
            </ScrollLineMask>

            <ScrollRevealItem index={0} yOffset={18}>
              <p className="mx-auto mt-4 max-w-xl text-pretty text-sm leading-relaxed text-muted-foreground sm:text-base">
                Buka toko, tulis lingkup kerja jasamu, dan terima pembayaran di saldo toko
                setelah pembeli menerima hasilnya.
              </p>
            </ScrollRevealItem>

            <ScrollRevealItem
              index={1}
              yOffset={18}
              className="mt-8 flex flex-col items-center gap-3.5"
            >
              <div className="flex flex-wrap items-center justify-center gap-3">
                <Link
                  to="/auth"
                  className="home-studio-lift inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-[0_12px_26px_-10px_color-mix(in_oklab,var(--color-primary)_55%,transparent)] transition-opacity hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span>Mulai jualan</span>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
                <Link
                  to="/bantuan"
                  className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-card/95 px-5 text-sm font-semibold text-foreground shadow-2xs transition-colors hover:border-primary/40 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  Cara kerja jualan
                </Link>
              </div>
              <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <ShieldCheck className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span>Setiap jasa ditinjau admin sebelum tayang</span>
              </p>
            </ScrollRevealItem>
          </div>

          {/* Empat manfaat */}
          <div className="mt-12 rounded-[24px] border border-border/85 bg-surface/80 backdrop-blur-sm">
            <ol className="relative z-10 grid grid-cols-1 divide-y divide-border/80 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
              {PERKS.map((perk, i) => (
                <li
                  key={perk.title}
                  className={`p-5 sm:p-6 ${
                    i >= 2 ? "sm:border-t sm:border-border/80 lg:border-t-0" : ""
                  } ${i % 2 === 1 ? "sm:border-l sm:border-border/80" : ""}`}
                >
                  <ScrollRevealItem index={i + 1} stepDelay={0.07} yOffset={22}>
                    <span className="grid size-9 place-items-center rounded-xl border border-border/80 bg-card text-primary shadow-2xs">
                      <perk.icon className="size-4" aria-hidden="true" strokeWidth={1.85} />
                    </span>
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
          </div>

          {/* Toko nyata yang sudah punya jasa tayang */}
          {stores.length > 0 ? (
            <ScrollRevealItem
              index={5}
              yOffset={16}
              className="mt-8 flex flex-col items-center justify-between gap-4 border-t border-border/80 pt-6 sm:flex-row"
            >
              <p className="text-xs font-semibold text-muted-foreground">
                Toko yang sudah berjualan
              </p>
              <ul className="flex min-w-0 flex-wrap justify-center gap-2 sm:justify-end">
                {stores.map((store) => (
                  <li key={store.slug}>
                    <Link
                      to="/toko/$slug"
                      params={{ slug: store.slug }}
                      className="inline-flex min-h-10 items-center rounded-xl border border-border/85 bg-card/90 px-3.5 text-xs font-semibold text-foreground shadow-2xs transition-colors hover:border-primary/45 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      {store.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </ScrollRevealItem>
          ) : null}
        </ScrollRevealSection>
      </div>
    </section>
  );
}
