import { createFileRoute } from "@tanstack/react-router";
import { NataAdminOrdersView } from "@/components/natagamestore/admin/nata-admin-orders";

export const Route = createFileRoute("/nata/admin/pesanan")({
  head: () => ({
    meta: [
      { title: "Pesanan | Admin NataGamestore" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: () => <NataAdminOrdersView />,
});
