import { createFileRoute } from "@tanstack/react-router";
import { NataAdminTeamView } from "@/components/natagamestore/admin/nata-admin-team";

export const Route = createFileRoute("/nata/admin/tim")({
  head: () => ({
    meta: [
      { title: "Tim Admin & Audit | Admin NataGamestore" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: () => <NataAdminTeamView />,
});
