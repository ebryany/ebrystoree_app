import { createFileRoute } from "@tanstack/react-router";
import { NataTournamentDetailView } from "@/components/natagamestore/nata-tournament-detail-view";

export const Route = createFileRoute("/nata/turnamen/$slug")({
  component: function NataTournamentSlugRoute() {
    const { slug } = Route.useParams();
    return <NataTournamentDetailView slug={slug} />;
  },
});
