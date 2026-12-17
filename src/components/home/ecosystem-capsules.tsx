import { Briefcase, MessagesSquare, Package, Store } from "lucide-react";

import type { HomeEcosystemStats } from "@/lib/catalog.functions";

/**
 * Angka katalog nyata dari server (getHomeEcosystemStats).
 * Kalau angkanya nol, sel menjelaskan mekanisme fiturnya tanpa angka karangan.
 */
export function EcosystemCapsules({ stats = null }: { stats?: HomeEcosystemStats | null }) {
  const productCount = stats?.productCount ?? 0;
  const serviceCount = stats?.serviceCount ?? 0;
  const activeStoreCount = stats?.activeStoreCount ?? 0;
  const publicThreadCount = stats?.publicThreadCount ?? 0;

  const metrics = [
    {
      key: "products",
      tag: "Produk digital",
      icon: Package,
      value: productCount > 0 ? productCount.toLocaleString("id-ID") : "Kirim otomatis",
      label:
        productCount > 0
          ? "Produk aktif. File bisa diunduh dari akun setelah pembayaran terverifikasi."
          : "File produk digital terbuka di akun setelah pembayaran terverifikasi.",
    },
    {
      key: "services",
      tag: "Jasa seller",
      icon: Briefcase,
      value: serviceCount > 0 ? serviceCount.toLocaleString("id-ID") : "Escrow jasa",
      label:
        serviceCount > 0
          ? "Jasa aktif dengan lingkup kerja dan jumlah revisi yang tertulis."
          : "Uang pesanan jasa ditahan sampai hasilnya kamu terima.",
    },
    {
      key: "stores",
      tag: "Toko",
      icon: Store,
      value: activeStoreCount > 0 ? activeStoreCount.toLocaleString("id-ID") : "Toko ditinjau",
      label:
        activeStoreCount > 0
          ? "Toko aktif yang bisa kamu hubungi lewat chat."
          : "Toko dan jasa seller ditinjau admin sebelum tampil di etalase.",
    },
    {
      key: "threads",
      tag: "Utas Teras",
      icon: MessagesSquare,
      value: publicThreadCount > 0 ? publicThreadCount.toLocaleString("id-ID") : "QRIS & Saldo",
      label:
        publicThreadCount > 0
          ? "Utas publik di Teras, banyak yang menautkan produk dari katalog."
          : "Bayar dengan QRIS atau Saldo Ebrystore. Setiap pembayaran tercatat di riwayat pesanan.",
    },
  ];

  return (
    <section
      aria-labelledby="ecosystem-capsules-heading"
      className="border-b border-border bg-background"
    >
      <div className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8 2xl:max-w-[88rem]">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:items-end lg:gap-10">
          <h2
            id="ecosystem-capsules-heading"
            className="text-balance font-display text-xl font-bold leading-[1.15] tracking-[-0.028em] text-foreground sm:text-2xl lg:text-[2rem]"
          >
            Isi Ebrystore hari ini
          </h2>
          <p className="max-w-xl text-pretty text-sm leading-relaxed text-muted-foreground">
            Angka di bawah diambil langsung dari katalog yang sedang aktif, bukan perkiraan. Saat
            suatu angka masih nol, kolomnya menjelaskan cara kerja fiturnya.
          </p>
        </div>

        <dl className="mt-7 grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
          {metrics.map((item) => (
            <div key={item.key} className="flex h-full flex-col bg-card p-5 sm:p-6">
              <dt className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                <item.icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span>{item.tag}</span>
              </dt>
              <dd className="mt-4 font-display text-2xl font-bold tracking-[-0.03em] text-foreground tabular-nums sm:text-3xl">
                {item.value}
              </dd>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                {item.label}
              </p>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
