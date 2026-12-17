import { Link } from "@tanstack/react-router";
import { BarChart3, MessagesSquare, ShieldCheck, Store, Wallet } from "lucide-react";

/**
 * Ajakan menjadi seller bergaya Teras Editorial:
 * tata letak asimetris 2 kolom datar di atas bg-card berbingkai 1px,
 * tanpa latar grid, tanpa kanvas WebGL dekoratif, dan tanpa blur bertumpuk.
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
    <section aria-labelledby="seller-join-heading" className="pt-2 sm:pt-4">
      <div className="home-studio-surface overflow-hidden rounded-2xl border border-border p-6 sm:p-8 lg:p-10">
        <div className="grid gap-8 lg:grid-cols-12 lg:items-start lg:gap-12">
          {/* Kolom Kiri: Ajakan utama, dua CTA, dan daftar toko aktif nyata */}
          <div className="min-w-0 lg:col-span-5">
            <h2
              id="seller-join-heading"
              className="text-balance font-display text-2xl font-bold leading-[1.12] tracking-[-0.03em] text-foreground sm:text-3xl lg:text-[2.25rem]"
            >
              Punya produk digital atau jasa untuk dijual?
            </h2>

            <p className="mt-3.5 text-pretty text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
              Buka toko, tulis lingkup kerja jasamu, dan terima pembayaran di saldo toko setelah
              pembeli menerima hasilnya.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link
                to="/auth"
                className="inline-flex min-h-11 items-center justify-center rounded-control bg-primary px-6 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-92 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                Mulai jualan
              </Link>
              <Link
                to="/bantuan"
                className="inline-flex min-h-11 items-center justify-center rounded-control border border-border bg-card px-5 text-sm font-semibold text-foreground transition-colors hover:border-primary/45 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                Cara kerja jualan
              </Link>
            </div>

            <p className="mt-4 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
              <span>Setiap jasa ditinjau admin sebelum tayang</span>
            </p>

            {stores.length > 0 ? (
              <div className="mt-7 border-t border-border pt-5">
                <p className="text-xs font-semibold text-muted-foreground">
                  Toko yang sudah berjualan
                </p>
                <ul role="list" className="mt-2.5 flex min-w-0 flex-wrap gap-2">
                  {stores.map((store) => (
                    <li key={store.slug}>
                      <Link
                        to="/toko/$slug"
                        params={{ slug: store.slug }}
                        className="inline-flex min-h-11 items-center rounded-lg border border-border bg-card px-3.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/45 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        {store.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>

          {/* Kolom Kanan: Daftar bernomor berbatas garis tipis, bukan 4 kartu kembar */}
          <ol className="min-w-0 divide-y divide-border border-t border-border lg:col-span-7 lg:border-t-0">
            {PERKS.map((perk, i) => (
              <li
                key={perk.title}
                className="flex items-start gap-4 py-4 first:pt-4 lg:first:pt-0 last:pb-0"
              >
                <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-surface text-primary">
                  <perk.icon className="size-4" aria-hidden="true" strokeWidth={1.85} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="font-display text-sm font-bold text-foreground sm:text-base">
                      {perk.title}
                    </p>
                    <span
                      aria-hidden="true"
                      className="font-mono text-xs font-semibold tabular-nums text-muted-foreground"
                    >
                      {String(i + 1).padStart(2, "0")}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                    {perk.body}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
