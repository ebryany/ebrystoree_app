import { createFileRoute } from "@tanstack/react-router";
import { StaffComposioHrView } from "@/components/staff/staff-composio-sop-view";

export const Route = createFileRoute("/staff/composio")({
  component: StaffComposioHrView,
});
