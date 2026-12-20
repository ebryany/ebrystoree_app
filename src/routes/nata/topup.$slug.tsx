import { createFileRoute } from "@tanstack/react-router";
import { NataTopupView } from "@/components/natagamestore/nata-topup-view";

export const Route = createFileRoute("/nata/topup/$slug")({
  component: function NataTopupRoute() {
    const { slug } = Route.useParams();
    return <NataTopupView slug={slug} />;
  },
});
