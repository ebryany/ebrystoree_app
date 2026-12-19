import { Link } from "@tanstack/react-router";
import { Download, MessagesSquare, ShieldCheck, Wallet, Zap } from "@/components/icons/lucide-compat";

import { TerasMark } from "@/components/threads/teras-brand";

const ECOSYSTEM_PILLARS = [
  { key: "teras", label: "Teras & Klip", note: "Feed sosial & Auto-DM", kind: "teras" as const },
  { key: "pay", label: "QRIS & Saldo", note: "Bayar tanpa konfirmasi manual", icon: Wallet },
  { key: "auto", label: "Auto-Delivery", note: "Akses unduhan terbit otomatis", icon: Download },
  {
    key: "escrow",
    label: "Escrow Jasa",
    note: "Dana aman sampai hasil diterima",
    icon: ShieldCheck,
  },
  {
    key: "chat",
    label: "Chat Real-Time",
    note: "Katalog & beli cepat di chat",
    icon: MessagesSquare,
  },
  {
    key: "ppob",
    label: "TerasPPOB 24 Jam",
    note: "Pulsa, data & token PLN",
    icon: Zap,
    to: "/terasppob" as const,
  },
] as const;

/**
 * Diagram node arsitektural bergaya Signal + strip fondasi nyata pasca-hero.
 * Menampilkan mekanisme yang benar-benar berjalan di produksi Ebrystore tanpa logo fiktif.
 */
export function EcosystemStrip() {
  return (
    <section
      aria-label="Fondasi utama ekosistem Ebrystore"
      className="relative overflow-x-clip border-b border-border bg-card"
    >
      <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-10 2xl:max-w-[88rem]">
        {/* Signal-style architectural connector diagram (Desktop lg+, dekoratif murni) */}
        <div
          aria-hidden="true"
          className="relative mb-8 hidden items-center justify-between gap-4 py-4 lg:flex"
        >
          {/* Jalur SVG hairline menghubungkan kanal input -> hub inti -> kanal pengiriman */}
          <svg
            viewBox="0 0 1120 148"
            fill="none"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 size-full text-border"
          >
            {/* Kiri -> Tengah */}
            <path
              d="M 190 22 C 300 22, 325 74, 415 74"
              stroke="currentColor"
              strokeWidth="1.25"
            />
            <path d="M 190 74 L 415 74" stroke="currentColor" strokeWidth="1.25" />
            <path
              d="M 190 126 C 300 126, 325 74, 415 74"
              stroke="currentColor"
              strokeWidth="1.25"
            />
            {/* Tengah -> Kanan */}
            <path
              d="M 705 74 C 795 74, 820 22, 930 22"
              stroke="currentColor"
              strokeWidth="1.25"
            />
            <path d="M 705 74 L 930 74" stroke="currentColor" strokeWidth="1.25" />
            <path
              d="M 705 74 C 795 74, 820 126, 930 126"
              stroke="currentColor"
              strokeWidth="1.25"
            />
            {/* Titik konektor halus */}
            <circle cx="415" cy="74" r="3.5" fill="var(--color-primary)" />
            <circle cx="705" cy="74" r="3.5" fill="var(--color-primary)" />
          </svg>

          {/* Kolom Kiri: Kanal Masuk */}
          <div className="relative z-10 flex w-48 flex-col gap-3">
            <div className="home-float-card flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold text-foreground">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-selected text-primary">
                <TerasMark className="size-3.5" />
              </span>
              <span className="truncate">Teras &amp; Klip</span>
            </div>
            <div className="home-float-card flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold text-foreground">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
                <Download className="size-3.5" />
              </span>
              <span className="truncate">Produk Digital</span>
            </div>
            <div className="home-float-card flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold text-foreground">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/10 text-accent">
                <ShieldCheck className="size-3.5" />
              </span>
              <span className="truncate">Jasa Seller</span>
            </div>
          </div>

          {/* Hub Inti Tengah */}
          <div className="home-float-card relative z-10 flex w-72 flex-col items-center rounded-[22px] px-5 py-4 text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-primary">
              <span className="size-1.5 rounded-full bg-primary" />
              Alur Sinkronisasi Server
            </span>
            <p className="mt-2 font-display text-sm font-bold text-foreground">
              QRIS, Saldo &amp; Escrow Inti
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Verifikasi otomatis · Riwayat &amp; struk tersimpan
            </p>
          </div>

          {/* Kolom Kanan: Kanal Hasil */}
          <div className="relative z-10 flex w-48 flex-col gap-3">
            <div className="home-float-card flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold text-foreground">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-chat-out text-wa-brand">
                <MessagesSquare className="size-3.5" />
              </span>
              <span className="truncate">Chat Toko WA</span>
            </div>
            <div className="home-float-card flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold text-foreground">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-selected text-primary">
                <Zap className="size-3.5" />
              </span>
              <span className="truncate">TerasPPOB 24 Jam</span>
            </div>
            <div className="home-float-card flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold text-foreground">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface text-foreground">
                <Wallet className="size-3.5" />
              </span>
              <span className="truncate">Struk Digital &amp; APK</span>
            </div>
          </div>
        </div>

        {/* Strip Fondasi Semantik untuk Semua Layar (Mobile + Desktop) */}
        <div className="flex flex-col gap-4 lg:border-t lg:border-border/70 lg:pt-6">
          <p className="text-center text-xs font-semibold tracking-tight text-muted-foreground lg:text-left">
            Satu akun, enam fondasi aktif di produksi
          </p>

          <ul
            role="list"
            className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6 lg:gap-3"
          >
            {ECOSYSTEM_PILLARS.map((item) => {
              const content = (
                <>
                  <span
                    aria-hidden="true"
                    className="grid size-8 shrink-0 place-items-center rounded-xl border border-border/80 bg-surface text-primary"
                  >
                    {"kind" in item ? (
                      <TerasMark className="size-4" />
                    ) : (
                      <item.icon className="size-4" />
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-bold text-foreground">
                      {item.label}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {item.note}
                    </span>
                  </span>
                </>
              );

              return (
                <li key={item.key} className="min-w-0">
                  {"to" in item ? (
                    <Link
                      to={item.to}
                      className="ebry-transition-card flex min-h-14 items-center gap-2.5 rounded-2xl border border-primary/25 bg-surface-selected/45 p-2.5 hover:bg-surface-selected/75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      {content}
                    </Link>
                  ) : (
                    <div className="flex min-h-14 items-center gap-2.5 rounded-2xl border border-border/75 bg-surface/40 p-2.5">
                      {content}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}
