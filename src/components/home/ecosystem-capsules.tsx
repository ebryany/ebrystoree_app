import type { HomeEcosystemStats } from "@/lib/catalog.functions";
import { SlidingNumber } from "@/components/home/motion-primitives";

/**
 * Pita angka besar dari katalog nyata (getHomeEcosystemStats), dipisah garis tipis vertikal.
 * Tanpa kotak. Saat angka masih nol, kolom menampilkan mekanisme fitur, bukan angka karangan.
 */
export function EcosystemCapsules({ stats = null }: { stats?: HomeEcosystemStats | null }) {
  const productCount = (stats?.productCount ?? 0) + (stats?.serviceCount ?? 0);
  const activeStoreCount = stats?.activeStoreCount ?? 0;
  const publicThreadCount = stats?.publicThreadCount ?? 0;

  // Angka nyata bergulir sekali saat terlihat (SlidingNumber); teks mekanisme tetap diam.
  const metrics: Array<{ key: string; value: number | string; label: string }> = [
    {
      key: "catalog",
      value: productCount > 0 ? productCount : "Instan",
      label: productCount > 0 ? "produk & jasa aktif" : "file terbuka setelah bayar",
    },
    {
      key: "stores",
      value: activeStoreCount > 0 ? activeStoreCount : "Escrow",
      label: activeStoreCount > 0 ? "toko terverifikasi" : "dana jasa ditahan sampai selesai",
    },
    {
      key: "threads",
      value: publicThreadCount > 0 ? publicThreadCount : "QRIS",
      label: publicThreadCount > 0 ? "utas publik di Teras" : "dan Saldo Ebrystore",
    },
    {
      key: "ppob",
      value: "24/7",
      label: "TerasPPOB pulsa, data, PLN",
    },
  ];

  return (
    <section aria-labelledby="ecosystem-capsules-heading" className="hp-band">
      <h2 id="ecosystem-capsules-heading" className="sr-only">
        Isi Ebrystore hari ini
      </h2>
      <div className="hp-frame">
        <dl className="grid grid-cols-2 lg:grid-cols-4">
          {metrics.map((item, i) => (
            <div
              key={item.key}
              className={[
                "flex flex-col-reverse items-center px-4 py-12 text-center sm:py-16",
                i % 2 === 1 ? "border-l border-[var(--home-border)]" : "",
                i >= 2 ? "border-t border-[var(--home-border)] lg:border-t-0" : "",
                i === 2 ? "lg:border-l" : "",
              ].join(" ")}
            >
              <dt className="mt-2 text-sm text-[var(--home-ink-muted)]">{item.label}</dt>
              <dd className="hp-display text-[clamp(2.4rem,1.6rem+2.6vw,3.75rem)] tabular-nums">
                {typeof item.value === "number" ? <SlidingNumber value={item.value} /> : item.value}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
