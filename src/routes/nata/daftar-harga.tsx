import { createFileRoute } from "@tanstack/react-router";
import { NataPriceListView } from "@/components/natagamestore/nata-pricelist-view";

export const Route = createFileRoute("/nata/daftar-harga")({
  head: () => ({
    meta: [{ title: "Daftar Harga Real-Time | NataGamestore" }],
  }),
  component: () => <NataPriceListView />,
});
