import { createFileRoute } from "@tanstack/react-router";
import { NataAdminCatalogView } from "@/components/natagamestore/admin/nata-admin-catalog";

export const Route = createFileRoute("/nata/admin/katalog")({
  head: () => ({
    meta: [
      { title: "Katalog Game & Harga | Admin NataGamestore" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: () => <NataAdminCatalogView />,
});
