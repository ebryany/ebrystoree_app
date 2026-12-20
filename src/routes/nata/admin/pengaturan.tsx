import { createFileRoute } from "@tanstack/react-router";
import { NataAdminSettingsView } from "@/components/natagamestore/admin/nata-admin-settings";

export const Route = createFileRoute("/nata/admin/pengaturan")({
  head: () => ({
    meta: [
      { title: "Pengaturan Brand | Admin NataGamestore" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: () => <NataAdminSettingsView />,
});
