import { createFileRoute } from "@tanstack/react-router";
import { NataTopupView } from "@/components/natagamestore/nata-topup-view";

export const Route = createFileRoute("/nata/topup/$slug")({
  validateSearch: (search: Record<string, unknown>) => ({
    sku: typeof search.sku === "string" ? search.sku : undefined,
    uid: typeof search.uid === "string" ? search.uid : undefined,
    zone: typeof search.zone === "string" ? search.zone : undefined,
  }),
  component: function NataTopupRoute() {
    const { slug } = Route.useParams();
    const { sku, uid, zone } = Route.useSearch();
    return (
      <NataTopupView
        slug={slug}
        initialSku={sku}
        initialUid={uid}
        initialZone={zone}
      />
    );
  },
});
