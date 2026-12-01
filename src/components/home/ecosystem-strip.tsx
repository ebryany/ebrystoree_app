import { Download, MessagesSquare, ShieldCheck, Wallet } from "lucide-react";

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
] as const;

/**
 * Strip fondasi nyata pasca-hero (pengganti logo bar fiktif).
 * Menampilkan mekanisme yang benar-benar berjalan pada produksi Ebrystore.
 */
export function EcosystemStrip() {
  return (
    <section
      aria-label="Fondasi utama ekosistem Ebrystore"
      className="border-b border-border bg-surface/55"
    >
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-5 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:gap-8 lg:border-x lg:border-border/70 lg:px-10 2xl:max-w-[88rem]">
        <p className="shrink-0 text-xs font-semibold leading-snug text-muted-foreground lg:max-w-[11rem]">
          Satu akun, lima fondasi aktif
        </p>

        <ul
          role="list"
          className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:flex lg:flex-1 lg:flex-wrap lg:items-center lg:justify-between lg:gap-4"
        >
          {ECOSYSTEM_PILLARS.map((item) => (
            <li key={item.key} className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden="true"
                className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-card text-primary"
              >
                {"kind" in item ? (
                  <TerasMark className="size-4" />
                ) : (
                  <item.icon className="size-4" />
                )}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-xs font-bold text-foreground sm:text-sm">
                  {item.label}
                </span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {item.note}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
