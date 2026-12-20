import { createFileRoute } from "@tanstack/react-router";
import { StaffChatCsView } from "@/components/staff/staff-chat-cs-view";

export const Route = createFileRoute("/staff/chat")({
  component: StaffChatCsView,
});
