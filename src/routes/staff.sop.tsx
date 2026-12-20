import { createFileRoute } from "@tanstack/react-router";
import { StaffSopSkillsView } from "@/components/staff/staff-composio-sop-view";

export const Route = createFileRoute("/staff/sop")({
  component: StaffSopSkillsView,
});
