import { createFileRoute } from "@tanstack/react-router";
import { StaffTasksOpsView } from "@/components/staff/staff-tasks-ops-view";

export const Route = createFileRoute("/staff/tugas")({
  component: StaffTasksOpsView,
});
