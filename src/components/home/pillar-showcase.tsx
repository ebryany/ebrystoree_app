import { useId } from "react";
import { ArrowRight, Check, CheckCheck, Heart, MessageCircle } from "@/components/icons/lucide-compat";

import type { HomePillarKey } from "@/components/home/hero";
import { HomeButton } from "@/components/home/home-astryx";
import { formatRupiah, priceDetails } from "@/lib/format";
import type { ShelfProduct } from "@/lib/catalog.functions";

type Feature = {
  key: HomePillarKey;
  index: string;
  title: string;
  body: string;
};

const FEATURES: Feature[] = [
  {
    key: "teras",
    index: "01",
    title: "Teras & Klip",
    body: "Unggah utas dan video pendek, tempel produk dari etalase, lalu balas komentar berisi kata kunci lewat Auto-DM.",
  },
  {
    key: "marketplace",
    index: "02",
    title: "Marketplace & Escrow",
    body: "Produk digital terbuka otomatis setelah bayar. Untuk jasa, dana ditahan sampai hasil kerja kamu terima.",
  },
  {
    key: "chat",
    index: "03",
    title: "Chat Toko",
    body: "Obrolan real-time ala WhatsApp dengan kartu produk, tanda sudah dibaca, dan status pembayaran.",
  },
];

function TerasCrop({ name, price }: { name: string; price: string | null }) {
  return (
    <div className="space-y-2 p-3 text-[11px]">
      <div className="flex items-center gap-2">
        <span className="size-5 rounded-full bg-[var(--home-surface-muted)]" />
        <span className="font-semibold text-[var(--home-ink)]">kreator</span>
        <span className="text-[var(--home-ink-muted)]">2 mnt</span>
      </div>
      <p className="text-[var(--home-ink)]">Balas MAU untuk dapat tautannya.</p>
      <div className="flex items-center justify-between gap-2 rounded-md border border-[var(--home-border)] px-2 py-1.5">
        <span className="truncate text-[var(--home-ink)]">{name}</span>
        {price ? <span className="shrink-0 tabular-nums text-[var(--home-ink-muted)]">{price}</span> : null}
      </div>
      <div className="flex gap-3 text-[var(--home-ink-muted)]">
        <span className="inline-flex items-center gap-1">
          <Heart className="size-3" /> 24
        </span>
        <span className="inline-flex items-center gap-1">
          <MessageCircle className="size-3" /> 9
        </span>
      </div>
    </div>
  );
}

function EscrowCrop() {
  const steps = ["Dana ditahan", "Hasil dikirim", "Dana cair ke seller"];
  return (
    <ol className="space-y-2 p-3 text-[11px]">
      {steps.map((step, i) => (
        <li key={step} className="flex items-center gap-2">
          <span
            className={
              i < 2
                ? "grid size-4 place-items-center rounded-full bg-[var(--home-accent)] text-[var(--home-accent-ink)]"
                : "grid size-4 place-items-center rounded-full border border-[var(--home-border-strong)]"
            }
          >
            {i < 2 ? <Check className="size-2.5" strokeWidth={3} /> : null}
          </span>
          <span className={i < 2 ? "text-[var(--home-ink)]" : "text-[var(--home-ink-muted)]"}>
            {step}
          </span>
        </li>
      ))}
    </ol>
  );
}

function ChatCrop() {
  return (
    <div className="flex flex-col gap-1.5 p-3 text-[11px] leading-snug">
      <span className="max-w-[85%] self-start rounded-lg rounded-tl-sm bg-[var(--home-surface-muted)] px-2.5 py-1.5 text-[var(--home-ink)]">
        Bisa bayar pakai Saldo?
      </span>
      <span className="max-w-[85%] self-end rounded-lg rounded-tr-sm bg-[var(--home-ink)] px-2.5 py-1.5 text-[var(--home-bg)]">
        Bisa, langsung terpotong.
      </span>
      <span className="inline-flex items-center gap-1 self-end text-[10px] text-[var(--home-ink-muted)]">
        Dibaca <CheckCheck className="size-3" />
      </span>
    </div>
  );
}

/**
 * Section fitur asimetris: judul besar di kiri, tiga baris bernomor di kanan yang
 * dipisah garis tipis. Setiap baris membawa potongan UI kecil, bukan ikon dalam kartu.
 */
export function PillarShowcase({
  sampleProduct = null,
  isAuthenticated = false,
}: {
  activePillar?: HomePillarKey;
  onSelectPillar?: (pillar: HomePillarKey) => void;
  sampleProduct?: ShelfProduct | null;
  isAuthenticated?: boolean;
}) {
  const baseId = useId();
  const productName = sampleProduct?.name ?? "Template presentasi";
  const productPrice = sampleProduct
    ? formatRupiah(priceDetails(sampleProduct.price, sampleProduct.discount_price).price)
    : null;

  return (
    <section
      id="pilar-ekosistem"
      aria-labelledby={`${baseId}-heading`}
      className="hp-band scroll-mt-16"
    >
      <div className="hp-frame grid gap-12 py-20 sm:py-24 lg:grid-cols-12 lg:gap-10 lg:py-28">
        <div className="lg:col-span-5">
          <h2
            id={`${baseId}-heading`}
            className="hp-heading text-[clamp(2rem,1.3rem+2.4vw,3.1rem)]"
          >
            Dari kiriman Teras sampai dana cair
          </h2>
          <p className="mt-5 max-w-md text-[15px] leading-relaxed text-[var(--home-ink-muted)]">
            Kreator mengunggah, pembeli membeli dari etalase, pertanyaan dijawab di chat toko.
            Semua berjalan di akun yang sama.
          </p>
          <div className="mt-8">
            <HomeButton
              variant="secondary"
              size="md"
              href={isAuthenticated ? "/dashboard" : "/auth?mode=daftar"}
              label={isAuthenticated ? "Buka feed Teras" : "Buat akun"}
              endContent={<ArrowRight className="size-4" aria-hidden="true" />}
            />
          </div>
        </div>

        <ol className="divide-y divide-[var(--home-border)] border-y border-[var(--home-border)] lg:col-span-7">
          {FEATURES.map((feature) => (
            <li
              key={feature.key}
              className="grid gap-4 py-7 sm:grid-cols-[2.5rem_minmax(0,1fr)_13rem] sm:items-center sm:gap-6"
            >
              <span className="font-mono text-sm font-semibold tabular-nums text-[var(--home-accent-text)]">
                {feature.index}
              </span>
              <div className="min-w-0">
                <h3 className="text-lg font-semibold tracking-[-0.02em] text-[var(--home-ink)]">
                  {feature.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[var(--home-ink-muted)]">
                  {feature.body}
                </p>
              </div>
              <div
                aria-hidden="true"
                className="overflow-hidden rounded-xl border border-[var(--home-border)] bg-[var(--home-window)]"
              >
                {feature.key === "teras" ? (
                  <TerasCrop name={productName} price={productPrice} />
                ) : feature.key === "marketplace" ? (
                  <EscrowCrop />
                ) : (
                  <ChatCrop />
                )}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
