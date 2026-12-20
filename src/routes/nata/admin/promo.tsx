import { createFileRoute } from "@tanstack/react-router";
import { NataAdminPromosView } from "@/components/natagamestore/admin/nata-admin-promos";

export const Route = createFileRoute("/nata/admin/promo")({
  head: () => ({
    meta: [
      { title: "Banner, Voucher & Flash Sale | Admin NataGamestore" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: () => <NataAdminPromosView />,
});
