import { createFileRoute } from "@tanstack/react-router";

import { ThreadsFeedView } from "@/components/threads/threads-feed";

export type DashboardIndexSearch = {
  reviewProductId?: string;
  tab?: "for_you" | "following" | "reels" | "commerce";
};

export const Route = createFileRoute("/_authenticated/dashboard/")({
  validateSearch: (search: Record<string, unknown>): DashboardIndexSearch => {
    const next: DashboardIndexSearch = {};
    if (typeof search.reviewProductId === "string" && search.reviewProductId.trim().length > 0) {
      next.reviewProductId = search.reviewProductId.trim();
    }
    if (
      typeof search.tab === "string" &&
      ["for_you", "following", "reels", "commerce"].includes(search.tab)
    ) {
      next.tab = search.tab as DashboardIndexSearch["tab"];
    }
    return next;
  },
  head: () => ({
    meta: [
      { title: "Teras Komunitas | Ebrystore" },
      {
        name: "description",
        content:
          "Teras komunitas Ebrystore: diskusi, ulasan produk digital, jasa seller, Reels, dan chat langsung dalam satu tempat.",
      },
      { property: "og:title", content: "Teras Komunitas | Ebrystore" },
      {
        property: "og:description",
        content: "Ikuti kreator dan toko, bagikan kiriman, dan belanja langsung di Teras Ebrystore.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DashboardThreadsHome,
});

function DashboardThreadsHome() {
  return <ThreadsFeedView />;
}
