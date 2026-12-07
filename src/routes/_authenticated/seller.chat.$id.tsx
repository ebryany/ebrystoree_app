import { createFileRoute } from "@tanstack/react-router";

import { InquiryThread } from "@/components/inquiry/inquiry-thread";

export const Route = createFileRoute("/_authenticated/seller/chat/$id")({
  head: () => ({
    meta: [
      { title: "Detail Chat | Seller Ebrystore" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SellerChatDetail,
});

function SellerChatDetail() {
  const { id } = Route.useParams();

  return <InquiryThread key={id} id={id} mode="seller" embedded />;
}
