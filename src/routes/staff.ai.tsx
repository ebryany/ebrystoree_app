import { createFileRoute } from "@tanstack/react-router";
import { StaffAiWorkforceView } from "@/components/staff/staff-ai-workforce-view";

export const Route = createFileRoute("/staff/ai")({
  component: StaffAiWorkforcePage,
});

function StaffAiWorkforcePage() {
  return <StaffAiWorkforceView />;
}
