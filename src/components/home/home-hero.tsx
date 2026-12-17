import { Link } from "@tanstack/react-router";
import { BarChart3, MessagesSquare, ShieldCheck, Store, Wallet } from "lucide-react";

/**
 * Ajakan menjadi seller bergaya Modern SaaS dalam identitas terang Ebrystore:
 * kanvas studio Ink-Teal lembut (`home-studio-surface`) membingkai kolom ajakan utama di kiri
 * dan lembar manfaat bernomor elevasi (`saas-stage-card`) di kanan tanpa warna hitam pekat.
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
      <div className="home-studio-surface overflow-hidden rounded-[28px] border border-primary/20 p-6 sm:p-9 lg:p-12">
        <div className="grid gap-8 lg:grid-cols-12 lg:items-center lg:gap-12">
          {/* Kolom Kiri: Ajakan utama, dua CTA taktil, dan daftar toko aktif nyata */}
          <div className="min-w-0 lg:col-span-5">
            <h2
              id="seller-join-heading"
              className="text-balance font-display text-2xl font-bold leading-[1.08] tracking-[-0.035em] text-foreground sm:text-3xl lg:text-[2.45rem]"
            >
              Punya produk digital atau jasa untuk dijual?
            </h2>

            <p className="mt-4 text-pretty text-sm leading-relaxed text-muted-foreground sm:text-base">
              Buka toko, tulis lingkup kerja jasamu, dan terima pembayaran di saldo toko setelah
              pembeli menerima hasilnya.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link
                to="/auth"
                className="saas-btn-primary inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                Mulai jualan
              </Link>
              <Link
                to="/bantuan"
                className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border bg-card px-5 text-sm font-semibold text-foreground shadow-[var(--elev-1)] transition-colors hover:border-primary/45 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                Cara kerja jualan
              </Link>
            </div>

            <p className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <ShieldCheck className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
              <span>Setiap jasa ditinjau admin sebelum tayang</span>
            </p>

            {stores.length > 0 ? (
              <div className="mt-7 border-t border-border/80 pt-5">
                <p className="text-xs font-semibold text-muted-foreground">
                  Toko yang sudah berjualan
                </p>
                <ul role="list" className="mt-2.5 flex min-w-0 flex-wrap gap-2">
                  {stores.map((store) => (
                    <li key={store.slug}>
                      <Link
                        to="/toko/$slug"
                        params={{ slug: store.slug }}
                        className="inline-flex min-h-11 items-center rounded-xl border border-border bg-card px-3.5 text-xs font-semibold text-foreground shadow-[var(--elev-1)] transition-colors hover:border-primary/45 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        {store.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>

          {/* Kolom Kanan: Lembar Manfaat Elevasi dalam Recessed Bezel */}
          <div className="min-w-0 lg:col-span-7">
            <div className="saas-bezel-stage rounded-[24px] p-2.5">
              <ol className="saas-stage-card divide-y divide-border rounded-2xl px-5 py-2 sm:px-6">
                {PERKS.map((perk, i) => (
                  <li key={perk.title} className="flex items-start gap-4 py-4">
                    <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl border border-border bg-surface-selected text-primary">
                      <perk.icon className="size-4" aria-hidden="true" strokeWidth={1.85} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="font-display text-sm font-bold text-foreground sm:text-base">
                          {perk.title}
                        </p>
                        <span
                          aria-hidden="true"
                          className="font-mono text-xs font-semibold tabular-nums text-primary"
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
        </div>
      </div>
    </section>
  );
}
