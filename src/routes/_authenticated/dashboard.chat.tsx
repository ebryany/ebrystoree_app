import { Outlet, createFileRoute, useMatch } from "@tanstack/react-router";

import { ChatSplit } from "@/components/chat/chat-split";

export const Route = createFileRoute("/_authenticated/dashboard/chat")({
  component: BuyerChatLayout,
});

function BuyerChatLayout() {
  const detail = useMatch({ from: "/_authenticated/dashboard/chat/$id", shouldThrow: false });

  return (
    <ChatSplit mode="customer" activeId={detail?.params.id}>
      <Outlet />
    </ChatSplit>
  );
}
