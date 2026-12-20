import { createFileRoute } from "@tanstack/react-router";
import { NataAdminOverviewView } from "@/components/natagamestore/admin/nata-admin-overview";

export const Route = createFileRoute("/nata/admin/")({
  head: () => ({
    meta: [
      { title: "Dashboard Admin | NataGamestore" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: () => <NataAdminOverviewView />,
});
