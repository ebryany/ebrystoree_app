import { createFileRoute } from "@tanstack/react-router";

import { PageShell } from "@/components/page-shell";
import { RouteError } from "@/components/route-fallback";
import { PpobStorefront } from "@/components/terasppob/ppob-storefront";
import { PPOB_GROUP_BY_KEY, type PpobGroupKey } from "@/lib/terasppob";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const Route = createFileRoute("/terasppob")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { kategori?: PpobGroupKey; layar?: "semua" | "riwayat"; pesanan?: string } => {
    const out: { kategori?: PpobGroupKey; layar?: "semua" | "riwayat"; pesanan?: string } = {};
    const rawOrder = search?.pesanan;
    if (typeof rawOrder === "string" && UUID_RE.test(rawOrder)) {
      out.pesanan = rawOrder;
      return out;
    }
    const raw = search?.kategori;
    if (typeof raw === "string" && raw in PPOB_GROUP_BY_KEY) {
      out.kategori = raw as PpobGroupKey;
    }
    if ((search?.layar === "semua" || search?.layar === "riwayat") && !out.kategori) {
      out.layar = search.layar;
    }
    return out;
  },
  head: () => ({
    meta: [
      { title: "TerasPPOB - Pulsa, Paket Data, Token PLN & E-Wallet | Ebrystore" },
      {
        name: "description",
        content:
          "Isi pulsa semua operator, paket data, token listrik PLN, saldo e-wallet, dan top-up game otomatis di TerasPPOB Ebrystore dengan struk resmi ber-SN.",
      },
      { property: "og:title", content: "TerasPPOB | Ebrystore" },
      {
        property: "og:description",
        content: "Pulsa, Paket Data, Token PLN, dan E-Wallet otomatis dengan struk resmi ber-SN.",
      },
      { property: "og:type", content: "website" },
    ],
  }),
  errorComponent: RouteError,
  component: TerasPpobPage,
});

function TerasPpobPage() {
  const search = Route.useSearch();
  return (
    <PageShell tone="ppob">
      <PpobStorefront
        activeGroup={search.kategori ?? null}
        activeView={
          search.layar === "semua"
            ? "all"
            : search.layar === "riwayat"
              ? "history"
              : "hub"
        }
        activeOrderId={search.pesanan ?? null}
      />
    </PageShell>
  );
}
