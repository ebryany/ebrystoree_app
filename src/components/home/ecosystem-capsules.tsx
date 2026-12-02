import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";

import {
  ScrollHairline,
  ScrollLineMask,
  ScrollRevealItem,
  ScrollRevealSection,
} from "@/components/home/scroll-choreography";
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
        const duration = 580;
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
      { threshold: 0.2 },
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
 * Strip telemetri editorial terbuka tanpa kotak card maupun blok gelap pembungkus.
 * Menampilkan angka nyata dari server (getHomeEcosystemStats) dengan animasi scroll
 * bertahap serta fallback mekanisme aktif bila hitungan masih 0.
 */
export function EcosystemCapsules({ stats = null }: { stats?: HomeEcosystemStats | null }) {
  const productCount = stats?.productCount ?? 0;
  const serviceCount = stats?.serviceCount ?? 0;
  const activeStoreCount = stats?.activeStoreCount ?? 0;
  const publicThreadCount = stats?.publicThreadCount ?? 0;

  const metrics = [
    {
      key: "products",
      value: productCount > 0 ? <AnimatedNumber value={productCount} /> : "Auto-Delivery",
      label:
        productCount > 0
          ? "Produk digital aktif siap unduh langsung dari akun."
          : "Akses unduhan produk digital terbit otomatis setelah pembayaran diverifikasi.",
    },
    {
      key: "services",
      value: serviceCount > 0 ? <AnimatedNumber value={serviceCount} /> : "Escrow Jasa",
      label:
        serviceCount > 0
          ? "Layanan jasa aktif dengan lingkup kerja dan revisi tertulis."
          : "Dana pesanan jasa ditahan sistem hingga hasil pengerjaan Anda terima.",
    },
    {
      key: "stores",
      value: activeStoreCount > 0 ? <AnimatedNumber value={activeStoreCount} /> : "Kurasi Toko",
      label:
        activeStoreCount > 0
          ? "Toko aktif terverifikasi siap dihubungi lewat chat."
          : "Setiap toko dan jasa seller ditinjau sebelum tampil di etalase publik.",
    },
    {
      key: "threads",
      value: publicThreadCount > 0 ? <AnimatedNumber value={publicThreadCount} /> : "QRIS & Saldo",
      label:
        publicThreadCount > 0
          ? "Utas publik di Teras yang menghubungkan diskusi komunitas dengan produk katalog."
          : "Pembayaran otomatis via QRIS dan Saldo Ebrystore tercatat langsung pada riwayat pesanan.",
    },
  ];

  return (
    <section
      aria-labelledby="ecosystem-capsules-heading"
      className="border-b border-border bg-background"
    >
      <ScrollRevealSection className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:border-x lg:border-border/70 lg:px-10 lg:py-28 2xl:max-w-[88rem]">
        {/* Header tipografi editorial asimetris */}
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-end lg:gap-12">
          <ScrollLineMask>
            <h2
              id="ecosystem-capsules-heading"
              className="font-display text-2xl font-bold leading-[1.12] tracking-[-0.028em] text-foreground sm:text-3xl lg:text-[2.35rem]"
            >
              Dirancang untuk transaksi{" "}
              <span className="text-primary">yang cepat dan tercatat</span>
            </h2>
          </ScrollLineMask>
          <ScrollRevealItem index={1} yOffset={20}>
            <p className="text-sm leading-relaxed text-muted-foreground sm:text-[15px] lg:pb-1">
              Setiap angka berasal dari katalog aktif Ebrystore, dipadukan dengan perlindungan
              transaksi dan verifikasi pembayaran di sisi server.
            </p>
          </ScrollRevealItem>
        </div>

        <ScrollHairline delay={0.1} className="mt-10" />

        {/* 4 kolom metrik murni tanpa card */}
        <dl className="grid grid-cols-1 divide-y divide-border sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
          {metrics.map((item, idx) => (
            <ScrollRevealItem
              key={item.key}
              index={idx + 1}
              stepDelay={0.08}
              yOffset={28}
              className={`flex flex-col justify-between py-6 sm:px-6 sm:py-8 ${
                idx === 0 ? "sm:pl-0" : ""
              } ${idx >= 2 ? "sm:border-t sm:border-border lg:border-t-0" : ""} ${
                idx % 2 === 1 ? "sm:border-l sm:border-border" : ""
              } ${idx === metrics.length - 1 ? "lg:pr-0" : ""}`}
            >
              <dt className="sr-only">{item.key}</dt>
              <dd className="font-display text-4xl font-bold tracking-[-0.035em] text-primary sm:text-[2.75rem]">
                {item.value}
              </dd>
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                {item.label}
              </p>
            </ScrollRevealItem>
          ))}
        </dl>

        <ScrollHairline delay={0.28} />

        {/* Baris penutup 3 dalam 1 langsung di atas kanvas terbuka (tanpa kotak card) */}
        <ScrollRevealItem
          index={5}
          yOffset={22}
          className="grid gap-3 pt-8 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-baseline lg:gap-12"
        >
          <p className="font-display text-3xl font-bold tracking-[-0.03em] tabular-nums text-foreground sm:text-4xl">
            3 dalam 1
          </p>
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            Teras &amp; Klip, Marketplace Produk Digital &amp; Jasa, serta Chat Toko ala WhatsApp
            menyatu dalam satu akun tanpa berpindah aplikasi.
          </p>
        </ScrollRevealItem>
      </ScrollRevealSection>
    </section>
  );
}
