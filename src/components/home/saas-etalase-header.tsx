import { Link } from "@tanstack/react-router";
import { ArrowRight, Download, MessagesSquare, ShieldCheck, Smartphone, Zap } from "lucide-react";

import {
  ScrollLineMask,
  ScrollRevealItem,
  ScrollRevealSection,
} from "@/components/home/scroll-choreography";

const ETALASE_STREAMS = [
  {
    index: "01",
    pill: "Instan",
    icon: Download,
    accentTone: "bg-surface-selected text-primary",
    tintClass: "from-primary/[0.08] via-surface to-card",
    title: "Produk Digital Instan",
    body: "Bayar lewat QRIS atau Saldo Ebrystore, tautan unduhan terbit otomatis di akun tanpa menunggu seller online.",
    to: "/produk" as const,
    cta: "Buka katalog produk",
  },
  {
    index: "02",
    pill: "Escrow",
    icon: ShieldCheck,
    accentTone: "bg-primary/10 text-accent",
    tintClass: "from-accent/[0.08] via-surface to-card",
    title: "Jasa Seller Ber-Escrow",
    body: "Lingkup kerja, durasi pengerjaan, dan batas revisi tertulis jelas. Dana ditahan sistem sampai hasil Anda terima.",
    to: "/layanan" as const,
    cta: "Lihat daftar jasa",
  },
  {
    index: "03",
    pill: "Chat Toko",
    icon: MessagesSquare,
    accentTone: "bg-chat-out text-wa-brand",
    tintClass: "from-success/[0.08] via-surface to-card",
    title: "Diskusi Langsung di Toko",
    body: "Tanya detail produk atau kesepakatan jasa lewat chat real-time sebelum checkout tanpa berpindah aplikasi.",
    to: "/produk" as const,
    cta: "Jelajahi etalase",
  },
] as const;

const PPOB_MINI_TAGS = ["Pulsa Reguler", "Paket Data", "Token PLN", "E-Wallet", "Auto-Refund"] as const;

/**
 * Pengantar Etalase Live bergaya editorial Whenevr:
 * - Header terpusat dengan kontras tipografi italic halus.
 * - 1 kartu sorotan lebar (TerasPPOB 24 Jam) di atas 3 kartu etalase putih elevasi.
 */
export function SaasEtalaseHeader() {
  return (
    <ScrollRevealSection>
      <section aria-labelledby="etalase-saas-heading" className="pb-2">
        {/* Header Terpusat bergaya Whenevr */}
        <div className="mx-auto max-w-2xl text-center">
          <span className="inline-flex items-center rounded-full border border-border bg-card px-3.5 py-1 text-xs font-semibold text-primary shadow-2xs">
            Etalase Live
          </span>
          <ScrollLineMask className="mt-4">
            <h2
              id="etalase-saas-heading"
              className="text-balance font-display text-2xl font-bold leading-[1.1] tracking-[-0.032em] text-foreground sm:text-4xl lg:text-[2.6rem]"
            >
              Etalase langsung dari{" "}
              <span className="font-medium italic text-primary">kreator &amp; toko aktif</span>
            </h2>
          </ScrollLineMask>

          <ScrollRevealItem
            index={0}
            yOffset={16}
            className="mt-6 flex flex-wrap items-center justify-center gap-2.5"
          >
            <Link
              to="/produk"
              className="home-studio-lift inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-[0_10px_24px_-10px_color-mix(in_oklch,var(--color-primary)_60%,transparent)] transition-opacity hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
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

        {/* Kartu Sorotan Lebar 1-Kolom Penuh di Atas (Whenevr featured card) */}
        <ScrollRevealItem index={1} yOffset={22} className="mt-10">
          <article className="home-float-card home-studio-lift grid overflow-hidden rounded-[28px] lg:grid-cols-[minmax(0,1.02fr)_minmax(0,0.98fr)]">
            {/* Panel Visual Studio Kiri */}
            <div className="home-nexiron-dark relative flex min-h-[14rem] flex-col justify-between overflow-hidden rounded-none border-0 p-6 shadow-none sm:p-8">
              <div
                aria-hidden="true"
                className="home-studio-dots pointer-events-none absolute inset-0 opacity-30"
              />
              <div className="relative z-10 flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-semibold text-white/95">
                  <Smartphone className="size-3.5" aria-hidden="true" />
                  <span>TerasPPOB · Sistem 24 Jam</span>
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                  <span className="size-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                  Aktif
                </span>
              </div>

              <div className="relative z-10 mt-6 flex flex-wrap gap-2">
                {PPOB_MINI_TAGS.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-xl border border-white/14 bg-white/8 px-3 py-1.5 text-xs font-medium text-white/90"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>

            {/* Konten Editorial Kanan */}
            <div className="flex flex-col justify-between p-6 sm:p-8 lg:p-10">
              <div>
                <span className="inline-flex items-center rounded-full border border-border bg-surface px-3 py-0.5 text-xs font-semibold text-muted-foreground">
                  Layanan Prabayar
                </span>
                <h3 className="mt-4 font-display text-xl font-bold leading-snug tracking-[-0.025em] text-foreground sm:text-2xl">
                  Isi Pulsa, Paket Data &amp; Token PLN Sekejap
                </h3>
                <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
                  Deteksi operator otomatis, cek nama pelanggan PLN sebelum bayar, auto-refund bila
                  gagal permanen, dan Serial Number resmi langsung ke struk digital.
                </p>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border/75 pt-5">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
                  Bayar 1 klik via Saldo &amp; QRIS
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

        {/* 3 Kartu Editorial Sejajar di Bawah (Whenevr 3-up cards) */}
        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3 lg:gap-5">
          {ETALASE_STREAMS.map((stream, i) => (
            <ScrollRevealItem key={stream.index} index={i + 2} stepDelay={0.07} yOffset={22}>
              <article className="home-float-card home-studio-lift flex h-full flex-col overflow-hidden rounded-[24px]">
                {/* Header visual lembut dengan pill kategori melayang kanan atas */}
                <div
                  className={`relative flex h-28 items-end justify-between bg-gradient-to-br ${stream.tintClass} px-5 pb-4 pt-4`}
                >
                  <span className="home-squircle-icon grid size-11 place-items-center rounded-[14px]">
                    <span
                      className={`grid size-7 place-items-center rounded-lg ${stream.accentTone}`}
                    >
                      <stream.icon className="size-4" aria-hidden="true" />
                    </span>
                  </span>
                  <span className="self-start rounded-full border border-border/80 bg-card/95 px-2.5 py-0.5 text-[11px] font-semibold text-foreground shadow-2xs">
                    {stream.pill}
                  </span>
                </div>

                <div className="flex flex-1 flex-col justify-between p-5 sm:p-6">
                  <div>
                    <p className="font-mono text-[11px] font-semibold tabular-nums text-primary">
                      {stream.index}
                    </p>
                    <h3 className="mt-1.5 font-display text-base font-bold tracking-tight text-foreground sm:text-lg">
                      {stream.title}
                    </h3>
                    <p className="mt-2 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                      {stream.body}
                    </p>
                  </div>
                  <Link
                    to={stream.to}
                    className="group mt-5 inline-flex min-h-11 w-fit items-center gap-1.5 text-xs font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:text-sm"
                  >
                    <span>{stream.cta}</span>
                    <ArrowRight
                      className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none"
                      aria-hidden="true"
                    />
                  </Link>
                </div>
              </article>
            </ScrollRevealItem>
          ))}
        </div>
      </section>
    </ScrollRevealSection>
  );
}
