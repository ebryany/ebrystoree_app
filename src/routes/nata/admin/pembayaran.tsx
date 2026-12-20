import { createFileRoute } from "@tanstack/react-router";
import { NataAdminPaymentView } from "@/components/natagamestore/admin/nata-admin-payment";

export const Route = createFileRoute("/nata/admin/pembayaran")({
  head: () => ({
    meta: [
      { title: "QRIS Khusus | Admin NataGamestore" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: () => <NataAdminPaymentView />,
});
