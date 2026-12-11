import { Link } from "@tanstack/react-router";
import { ArrowRight, Briefcase, MessagesSquare, Package, Store, Zap } from "lucide-react";

import { SlidingNumber, SpotlightCard } from "@/components/home/motion-primitives";
import {
  ScrollLineMask,
  ScrollRevealItem,
  ScrollRevealSection,
} from "@/components/home/scroll-choreography";
import { TerasMark } from "@/components/threads/teras-brand";
import type { HomeEcosystemStats } from "@/lib/catalog.functions";

/**
 * Bagian telemetri katalog & mosaik ekosistem bergaya Uiscore:
 * - Header terpusat dengan pill eyebrow, 4 kartu metrik studio elevasi berisi angka nyata
 *   dari server (getHomeEcosystemStats), dan pita ringkas 3 dalam 1 + pintasan TerasPPOB.
 */
export function EcosystemCapsules({ stats = null }: { stats?: HomeEcosystemStats | null }) {
  const productCount = stats?.productCount ?? 0;
  const serviceCount = stats?.serviceCount ?? 0;
  const activeStoreCount = stats?.activeStoreCount ?? 0;
  const publicThreadCount = stats?.publicThreadCount ?? 0;

  const metrics = [
    {
      key: "products",
      tag: "Katalog Digital",
      icon: Package,
      value: productCount > 0 ? <SlidingNumber value={productCount} /> : "Auto-Delivery",
      label:
        productCount > 0
          ? "Produk digital aktif siap unduh langsung dari akun."
          : "Akses unduhan produk digital terbit otomatis setelah pembayaran diverifikasi.",
    },
    {
      key: "services",
      tag: "Layanan Escrow",
      icon: Briefcase,
      value: serviceCount > 0 ? <SlidingNumber value={serviceCount} /> : "Escrow Jasa",
      label:
        serviceCount > 0
          ? "Layanan jasa aktif dengan lingkup kerja dan revisi tertulis."
          : "Dana pesanan jasa ditahan sistem hingga hasil pengerjaan Anda terima.",
    },
    {
      key: "stores",
      tag: "Kreator & Seller",
      icon: Store,
      value: activeStoreCount > 0 ? <SlidingNumber value={activeStoreCount} /> : "Kurasi Toko",
      label:
        activeStoreCount > 0
          ? "Toko aktif terverifikasi siap dihubungi lewat chat."
          : "Setiap toko dan jasa seller ditinjau sebelum tampil di etalase publik.",
    },
    {
      key: "threads",
      tag: "Komunitas Teras",
      icon: MessagesSquare,
      value: publicThreadCount > 0 ? <SlidingNumber value={publicThreadCount} /> : "QRIS & Saldo",
      label:
        publicThreadCount > 0
          ? "Utas publik di Teras yang menghubungkan diskusi komunitas dengan produk katalog."
          : "Pembayaran otomatis via QRIS dan Saldo Ebrystore tercatat langsung pada riwayat pesanan.",
    },
  ];

  return (
    <section
      aria-labelledby="ecosystem-capsules-heading"
      className="relative overflow-x-clip border-b border-border bg-surface/60 dark:bg-background"
    >
      <ScrollRevealSection className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-10 lg:py-28 2xl:max-w-[88rem]">
        {/* Header terpusat bergaya Uiscore */}
        <div className="mx-auto max-w-2xl text-center">
          <span className="inline-flex items-center rounded-full border border-border bg-card px-3.5 py-1 text-xs font-semibold text-primary shadow-2xs">
            Ekosistem Digital Terpadu
          </span>
          <ScrollLineMask className="mt-4">
            <h2
              id="ecosystem-capsules-heading"
              className="text-balance font-display text-2xl font-bold leading-[1.1] tracking-[-0.032em] text-foreground sm:text-4xl lg:text-[2.65rem]"
            >
              Dirancang untuk transaksi{" "}
              <span className="text-muted-foreground/80">yang cepat dan tercatat</span>
            </h2>
          </ScrollLineMask>
          <ScrollRevealItem index={1} yOffset={18}>
            <p className="mx-auto mt-3.5 max-w-xl text-pretty text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
              Setiap angka berasal langsung dari katalog aktif Ebrystore, dipadukan dengan
              perlindungan transaksi dan verifikasi pembayaran di sisi server.
            </p>
          </ScrollRevealItem>
        </div>

        {/* 4 Kartu Metrik Studio Elevasi */}
        <dl className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-5">
          {metrics.map((item, idx) => (
            <ScrollRevealItem key={item.key} index={idx + 1} stepDelay={0.07} yOffset={24}>
              <SpotlightCard className="home-float-card home-studio-lift flex h-full flex-col justify-between rounded-[24px] p-6">
                <div className="relative z-10 flex items-center justify-between gap-2">
                  <span className="home-squircle-icon grid size-10 place-items-center rounded-[14px] text-primary">
                    <item.icon className="size-4.5" aria-hidden="true" />
                  </span>
                  <span className="rounded-full border border-border/80 bg-surface px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                    {item.tag}
                  </span>
                </div>
                <div className="relative z-10 mt-7">
                  <dt className="sr-only">{item.key}</dt>
                  <dd className="font-display text-3xl font-bold tracking-[-0.035em] text-foreground sm:text-[2.45rem]">
                    {item.value}
                  </dd>
                  <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                    {item.label}
                  </p>
                </div>
              </SpotlightCard>
            </ScrollRevealItem>
          ))}
        </dl>

        {/* Pita 3 dalam 1 + Mosaik Ikon Taktil Uiscore + Akses Cepat TerasPPOB */}
        <ScrollRevealItem index={5} yOffset={22} className="mt-6">
          <div className="home-float-card flex flex-col items-start justify-between gap-6 rounded-[24px] p-6 sm:p-8 lg:flex-row lg:items-center">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
              {/* Mosaik ikon taktil */}
              <div
                aria-hidden="true"
                className="flex shrink-0 items-center -space-x-2"
              >
                <span className="home-squircle-icon grid size-11 -rotate-6 place-items-center rounded-[14px] text-primary">
                  <TerasMark className="size-4.5" />
                </span>
                <span className="home-squircle-icon relative z-10 grid size-12 place-items-center rounded-[15px] text-accent">
                  <Package className="size-5" />
                </span>
                <span className="home-squircle-icon grid size-11 rotate-6 place-items-center rounded-[14px] text-wa-brand">
                  <MessagesSquare className="size-4.5" />
                </span>
                <span className="home-squircle-icon grid size-11 -rotate-3 place-items-center rounded-[14px] text-primary">
                  <Zap className="size-4.5" />
                </span>
              </div>

              <div className="min-w-0">
                <p className="font-display text-2xl font-bold tracking-[-0.03em] tabular-nums text-foreground sm:text-3xl">
                  3 dalam 1
                </p>
                <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted-foreground sm:text-sm">
                  Teras &amp; Klip, Marketplace Produk Digital &amp; Jasa, serta Chat Toko ala
                  WhatsApp menyatu dalam satu akun, lengkap dengan layanan TerasPPOB 24 jam.
                </p>
              </div>
            </div>

            <Link
              to="/terasppob"
              className="home-studio-lift inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-primary/30 bg-surface-selected/75 px-4 text-xs font-semibold text-primary transition-colors hover:bg-surface-selected focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:text-sm"
            >
              <Zap className="size-4 shrink-0" aria-hidden="true" />
              <span>Coba TerasPPOB</span>
              <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
            </Link>
          </div>
        </ScrollRevealItem>
      </ScrollRevealSection>
    </section>
  );
}
