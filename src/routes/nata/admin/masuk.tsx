import { createFileRoute } from "@tanstack/react-router";
import { NataAdminLoginView } from "@/components/natagamestore/admin/nata-admin-login";

export const Route = createFileRoute("/nata/admin/masuk")({
  head: () => ({
    meta: [
      { title: "Masuk Admin | NataGamestore" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: () => <NataAdminLoginView />,
});
