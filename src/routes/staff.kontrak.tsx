import { createFileRoute } from "@tanstack/react-router";
import { StaffContractsView } from "@/components/staff/staff-contracts-view";

export const Route = createFileRoute("/staff/kontrak")({
  component: StaffContractsView,
});
