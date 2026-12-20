import { createFileRoute } from "@tanstack/react-router";
import { StaffDirectoryView } from "@/components/staff/staff-directory-view";

export const Route = createFileRoute("/staff/karyawan")({
  component: StaffDirectoryView,
});
