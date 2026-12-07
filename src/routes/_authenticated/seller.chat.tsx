import { Outlet, createFileRoute, useMatch } from "@tanstack/react-router";

import { ChatSplit } from "@/components/chat/chat-split";

export const Route = createFileRoute("/_authenticated/seller/chat")({
  component: SellerChatLayout,
});

function SellerChatLayout() {
  const detail = useMatch({ from: "/_authenticated/seller/chat/$id", shouldThrow: false });

  return (
    <ChatSplit mode="seller" activeId={detail?.params.id}>
      <Outlet />
    </ChatSplit>
  );
}
