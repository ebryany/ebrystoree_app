import { createFileRoute } from "@tanstack/react-router";
import { StaffAttendanceView } from "@/components/staff/staff-attendance-view";

export const Route = createFileRoute("/staff/absensi")({
  component: StaffAttendanceView,
});
