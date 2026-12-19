import { ArrowRight } from "@/components/icons/lucide-compat";

import { HomeButton } from "@/components/home/home-astryx";

const PERKS = [
  {
    title: "Toko & profil Teras",
    body: "Satu halaman toko dan satu profil Teras. Produk dan video Klip tertaut ke keduanya.",
  },
  {
    title: "Auto-DM",
    body: "Komentar berisi kata kunci dibalas otomatis dengan tautan produk di chat.",
  },
  {
    title: "Escrow jasa",
    body: "Uang pembeli ditahan sampai pekerjaan diterima, lengkap dengan riwayat revisi.",
  },
  {
    title: "Saldo toko",
    body: "Hasil penjualan masuk ke saldo toko dan bisa ditarik ke rekening.",
  },
] as const;

/**
 * Penutup halaman: ajakan menjadi seller dengan judul besar di tengah, satu glow lembut,
 * dua tombol, lalu empat manfaat dalam kolom teks yang dipisah garis tipis.
 */
export function SellerJoinSection({
  stores = [],
}: {
  /** Toko nyata dari katalog jasa yang sudah dimuat homepage (bukan data karangan). */
  stores?: Array<{ name: string; slug: string }>;
}) {
  return (
    <section aria-labelledby="seller-join-heading" className="hp-band relative overflow-hidden">
      <div
        aria-hidden="true"
        className="hp-hero-glow pointer-events-none absolute inset-x-0 -bottom-40 top-10"
      />
      <div className="hp-frame relative py-24 sm:py-32">
        <div className="mx-auto flex max-w-3xl flex-col items-center text-center">
          <h2
            id="seller-join-heading"
            className="hp-display text-[clamp(2.2rem,1.3rem+3.4vw,4rem)]"
          >
            Punya produk digital atau jasa untuk dijual?
          </h2>
          <p className="mt-5 max-w-[48ch] text-pretty text-base leading-relaxed text-[var(--home-ink-muted)] sm:text-lg">
            Buka toko gratis, tulis lingkup kerja jasamu, dan terima pembayaran setelah pembeli
            menerima hasilnya. Setiap jasa ditinjau admin sebelum tayang.
          </p>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <HomeButton
              variant="primary"
              size="lg"
              href="/auth"
              label="Mulai jualan"
              endContent={<ArrowRight className="size-4" aria-hidden="true" />}
            />
            <HomeButton variant="secondary" size="lg" href="/bantuan" label="Cara kerja jualan" />
          </div>
        </div>

        <ul
          role="list"
          className="mt-20 grid grid-cols-1 border-t border-[var(--home-border)] sm:grid-cols-2 lg:grid-cols-4"
        >
          {PERKS.map((perk, i) => (
            <li
              key={perk.title}
              className={[
                "py-7 sm:px-6",
                i > 0 ? "border-t border-[var(--home-border)] sm:border-t-0" : "",
                i % 2 === 1 ? "sm:border-l sm:border-[var(--home-border)]" : "",
                i >= 2 ? "sm:border-t lg:border-t-0" : "",
                i === 2 ? "lg:border-l" : "",
                i === 0 ? "sm:pl-0" : "",
              ].join(" ")}
            >
              <p className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--home-ink)]">
                {perk.title}
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--home-ink-muted)]">
                {perk.body}
              </p>
            </li>
          ))}
        </ul>

        {stores.length > 0 ? (
          <div className="mt-2 flex flex-wrap items-center gap-x-1 gap-y-1 border-t border-[var(--home-border)] pt-6 text-xs text-[var(--home-ink-muted)]">
            <span className="mr-2">Toko yang sudah berjualan:</span>
            {stores.map((store) => (
              <HomeButton
                key={store.slug}
                variant="ghost"
                size="sm"
                href={`/toko/${store.slug}`}
                label={store.name}
              />
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
