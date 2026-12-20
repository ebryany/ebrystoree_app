import { createFileRoute } from "@tanstack/react-router";
import { StaffPayrollView } from "@/components/staff/staff-payroll-view";

export const Route = createFileRoute("/staff/payroll")({
  component: StaffPayrollView,
});
