import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";

import type { HomeEcosystemStats } from "@/lib/catalog.functions";

function AnimatedNumber({ value }: { value: number }) {
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState(value);
  const elRef = useRef<HTMLSpanElement | null>(null);
  const animatedRef = useRef(false);

  useEffect(() => {
    setDisplay(value);
  }, [value]);

  useEffect(() => {
    if (reduced || value <= 1 || animatedRef.current) return;
    const node = elRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;

    let rafId = 0;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting) || animatedRef.current) return;
        animatedRef.current = true;
        observer.disconnect();
        const startVal = Math.max(0, Math.floor(value * 0.55));
        const startTime = performance.now();
        const duration = 520;
        const tick = (now: number) => {
          const progress = Math.min(1, (now - startTime) / duration);
          const eased = 1 - Math.pow(1 - progress, 3);
          setDisplay(Math.round(startVal + (value - startVal) * eased));
          if (progress < 1) {
            rafId = window.requestAnimationFrame(tick);
          }
        };
        rafId = window.requestAnimationFrame(tick);
      },
      { threshold: 0.25 },
    );

    observer.observe(node);
    return () => {
      observer.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [reduced, value]);

  return (
    <span ref={elRef} className="tabular-nums">
      {display.toLocaleString("id-ID")}
    </span>
  );
}

/**
 * Grid kapsul metrik & kapabilitas ekosistem Ebrystore (2 baris).
 * Hanya menampilkan angka nyata dari server (getHomeEcosystemStats). Saat
 * hitungan masih 0 atau belum tersedia, kapsul menampilkan mekanisme sistem
 * yang benar-benar aktif tanpa angka karangan.
 */
export function EcosystemCapsules({ stats = null }: { stats?: HomeEcosystemStats | null }) {
  const productCount = stats?.productCount ?? 0;
  const serviceCount = stats?.serviceCount ?? 0;
  const activeStoreCount = stats?.activeStoreCount ?? 0;
  const publicThreadCount = stats?.publicThreadCount ?? 0;

  return (
    <section
      aria-labelledby="ecosystem-capsules-heading"
      className="border-b border-border bg-background"
    >
      <div className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 sm:py-16 lg:border-x lg:border-border/70 lg:px-10 lg:py-20 2xl:max-w-[88rem]">
        <div className="mx-auto max-w-2xl text-center">
          <h2
            id="ecosystem-capsules-heading"
            className="font-display text-2xl font-bold leading-tight tracking-tight text-foreground sm:text-3xl"
          >
            Dirancang untuk transaksi
            <span className="block text-primary">yang cepat dan tercatat</span>
          </h2>
          <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
            Setiap angka berasal dari katalog aktif Ebrystore, dipadukan dengan perlindungan
            transaksi di sisi server.
          </p>
        </div>

        {/* Baris 1: 3 kapsul netral */}
        <div className="mt-8 grid gap-3 sm:mt-10 sm:grid-cols-3">
          <article className="ebry-scroll-reveal flex flex-col justify-center rounded-[2rem] border border-border bg-card px-6 py-5 shadow-[var(--elev-1)]">
            <p className="font-display text-2xl font-bold tracking-tight text-primary sm:text-3xl">
              {productCount > 0 ? <AnimatedNumber value={productCount} /> : "Auto-Delivery"}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground sm:text-sm">
              {productCount > 0
                ? "Produk digital aktif siap unduh langsung dari akun."
                : "Akses unduhan produk digital terbit otomatis setelah pembayaran diverifikasi."}
            </p>
          </article>

          <article className="ebry-scroll-reveal flex flex-col justify-center rounded-[2rem] border border-border bg-card px-6 py-5 shadow-[var(--elev-1)]">
            <p className="font-display text-2xl font-bold tracking-tight text-primary sm:text-3xl">
              {serviceCount > 0 ? <AnimatedNumber value={serviceCount} /> : "Escrow Jasa"}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground sm:text-sm">
              {serviceCount > 0
                ? "Layanan jasa aktif dengan lingkup kerja dan revisi tertulis."
                : "Dana pesanan jasa ditahan sistem hingga hasil pengerjaan Anda terima."}
            </p>
          </article>

          <article className="ebry-scroll-reveal flex flex-col justify-center rounded-[2rem] border border-border bg-card px-6 py-5 shadow-[var(--elev-1)]">
            <p className="font-display text-2xl font-bold tracking-tight text-primary sm:text-3xl">
              {activeStoreCount > 0 ? <AnimatedNumber value={activeStoreCount} /> : "Kurasi Toko"}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground sm:text-sm">
              {activeStoreCount > 0
                ? "Toko aktif terverifikasi siap dihubungi lewat chat."
                : "Setiap toko dan jasa seller ditinjau sebelum tampil di etalase publik."}
            </p>
          </article>
        </div>

        {/* Baris 2: 1 kapsul netral lembut + 1 kapsul aksen ink-teal pekat */}
        <div className="mt-3 grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
          <article className="ebry-scroll-reveal flex flex-col justify-center rounded-[2rem] border border-border bg-surface px-6 py-5 sm:flex-row sm:items-center sm:gap-5">
            <p className="shrink-0 font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              {publicThreadCount > 0 ? (
                <AnimatedNumber value={publicThreadCount} />
              ) : (
                "QRIS & Saldo"
              )}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground sm:mt-0 sm:text-sm">
              {publicThreadCount > 0
                ? "Utas publik di Teras yang menghubungkan diskusi komunitas dengan produk katalog."
                : "Pembayaran otomatis via QRIS dan Saldo Ebrystore tercatat langsung pada riwayat pesanan."}
            </p>
          </article>

          <article className="ebry-scroll-reveal flex flex-col justify-center rounded-[2rem] bg-primary px-6 py-5 text-primary-foreground shadow-[var(--elev-2)] sm:flex-row sm:items-center sm:gap-5">
            <p className="shrink-0 font-display text-2xl font-bold tracking-tight tabular-nums sm:text-3xl">
              3 dalam 1
            </p>
            <p className="mt-1 text-xs leading-relaxed text-primary-foreground/90 sm:mt-0 sm:text-sm">
              Teras &amp; Klip, Marketplace Produk Digital &amp; Jasa, serta Chat Toko ala WhatsApp
              menyatu dalam satu akun tanpa berpindah aplikasi.
            </p>
          </article>
        </div>
      </div>
    </section>
  );
}
