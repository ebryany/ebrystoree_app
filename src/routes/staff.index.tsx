import { createFileRoute } from "@tanstack/react-router";
import { StaffOverviewView } from "@/components/staff/staff-overview-view";

export const Route = createFileRoute("/staff/")({
  component: StaffOverviewView,
});
