import { createFileRoute } from "@tanstack/react-router";
import { NataTournamentDetailView } from "@/components/natagamestore/nata-tournament-detail-view";

export const Route = createFileRoute("/nata/turnamen/$slug")({
  head: ({ params }) => ({
    meta: [
      {
        title: `${params.slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())} | Turnamen NataGamestore`,
      },
    ],
  }),
  component: function NataTournamentSlugRoute() {
    const { slug } = Route.useParams();
    return <NataTournamentDetailView slug={slug} />;
  },
});
