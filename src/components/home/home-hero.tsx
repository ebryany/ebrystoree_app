import { Link } from "@tanstack/react-router";
import { ArrowRight, BarChart3, MessagesSquare, ShieldCheck, Store, Wallet } from "lucide-react";

import { EbryWebglSurface } from "@/components/home/ebry-webgl-surface";
import { SpotlightCard } from "@/components/home/motion-primitives";
import {
  ScrollLineMask,
  ScrollRevealItem,
  ScrollRevealSection,
} from "@/components/home/scroll-choreography";

/**
 * Jalur masuk seller bergaya Nexiron:
 * - Kartu gelap obsidian membulat dengan sorotan cahaya studio lembut di puncak tengah
 *   (`color-scheme: only dark` + latar & teks eksplisit sesuai modern-web-guidance).
 * - Tombol CTA putih kontras tinggi, daftar 4 manfaat bernomor, dan bukti toko nyata.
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
    <section aria-labelledby="seller-join-heading" className="pt-4 sm:pt-8">
      <div className="home-nexiron-dark relative overflow-hidden rounded-[32px] px-6 py-12 sm:px-10 sm:py-16 lg:px-14 lg:py-20">
        {/* Pola dot studio tipis + gelombang WebGL halus yang bisa dijeda */}
        <div
          aria-hidden="true"
          className="home-studio-dots pointer-events-none absolute inset-0 opacity-25"
        />
        <EbryWebglSurface activePillar="teras" className="opacity-35" />

        <ScrollRevealSection className="relative z-10">
          {/* Poros Tengah Kontras Tinggi (Nexiron signature) */}
          <div className="mx-auto max-w-2xl text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-3.5 py-1 text-xs font-semibold text-white/90">
              <Store className="size-3.5" aria-hidden="true" />
              <span>Buka Toko di Ebrystore</span>
            </span>

            <ScrollLineMask className="mt-5">
              <h2
                id="seller-join-heading"
                className="text-balance font-display text-3xl font-bold leading-[1.08] tracking-[-0.035em] text-white sm:text-4xl lg:text-[2.85rem]"
              >
                Punya produk digital atau jasa untuk{" "}
                <span className="text-white/70">dijual?</span>
              </h2>
            </ScrollLineMask>

            <ScrollRevealItem index={0} yOffset={18}>
              <p className="mx-auto mt-4 max-w-xl text-pretty text-sm leading-relaxed text-white/75 sm:text-base">
                Buka toko, susun kesepakatan kerja, dan terima pendapatan yang tercatat di saldo
                toko setelah pembeli menerima hasil.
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
                  className="home-studio-lift inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-white px-6 text-sm font-semibold text-neutral-950 shadow-[0_14px_30px_-12px_rgba(255,255,255,0.45)] transition-colors hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  <span>Mulai jualan</span>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
                <Link
                  to="/bantuan"
                  className="inline-flex min-h-11 items-center justify-center rounded-xl border border-white/18 bg-white/8 px-5 text-sm font-semibold text-white transition-colors hover:border-white/30 hover:bg-white/14 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  Cara kerja jualan
                </Link>
              </div>
              <p className="inline-flex items-center gap-1.5 text-xs text-white/65">
                <ShieldCheck className="size-3.5 shrink-0 text-emerald-300" aria-hidden="true" />
                <span>Setiap jasa ditinjau admin sebelum tayang</span>
              </p>
            </ScrollRevealItem>
          </div>

          {/* 4 Manfaat Bernomor di Pita Gelap Translusen */}
          <SpotlightCard className="mt-12 rounded-[24px] border border-white/12 bg-white/[0.04]">
            <ol className="relative z-10 grid grid-cols-1 divide-y divide-white/10 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
              {PERKS.map((perk, i) => (
                <li
                  key={perk.title}
                  className={`p-5 sm:p-6 ${
                    i >= 2 ? "sm:border-t sm:border-white/10 lg:border-t-0" : ""
                  } ${i % 2 === 1 ? "sm:border-l sm:border-white/10" : ""}`}
                >
                  <ScrollRevealItem index={i + 1} stepDelay={0.07} yOffset={22}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="grid size-8 place-items-center rounded-lg border border-white/12 bg-white/8 text-white">
                        <perk.icon className="size-4" aria-hidden="true" strokeWidth={1.75} />
                      </span>
                      <span
                        aria-hidden="true"
                        className="font-mono text-xs font-semibold tabular-nums text-white/50"
                      >
                        {String(i + 1).padStart(2, "0")}
                      </span>
                    </div>
                    <p className="mt-4 font-display text-sm font-bold text-white sm:text-base">
                      {perk.title}
                    </p>
                    <p className="mt-1.5 text-xs leading-relaxed text-white/70 sm:text-sm">
                      {perk.body}
                    </p>
                  </ScrollRevealItem>
                </li>
              ))}
            </ol>
          </SpotlightCard>

          {/* Bukti Nyata: Toko yang Benar-Benar Punya Jasa Tayang */}
          {stores.length > 0 ? (
            <ScrollRevealItem
              index={5}
              yOffset={16}
              className="mt-8 flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-6 sm:flex-row"
            >
              <p className="text-xs font-semibold text-white/65">Toko yang sudah berjualan</p>
              <ul className="flex min-w-0 flex-wrap justify-center gap-2 sm:justify-end">
                {stores.map((store) => (
                  <li key={store.slug}>
                    <Link
                      to="/toko/$slug"
                      params={{ slug: store.slug }}
                      className="inline-flex min-h-10 items-center rounded-xl border border-white/14 bg-white/[0.06] px-3.5 text-xs font-semibold text-white/90 transition-colors hover:border-white/30 hover:bg-white/12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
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
