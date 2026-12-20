import { createFileRoute } from "@tanstack/react-router";
import { NataAdminDigiflazzView } from "@/components/natagamestore/admin/nata-admin-digiflazz";

export const Route = createFileRoute("/nata/admin/digiflazz")({
  head: () => ({
    meta: [
      { title: "Digiflazz & Anti-Boncos | Admin NataGamestore" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: () => <NataAdminDigiflazzView />,
});
