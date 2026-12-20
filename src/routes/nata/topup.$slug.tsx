import { createFileRoute } from "@tanstack/react-router";
import { NataTopupView } from "@/components/natagamestore/nata-topup-view";

export const Route = createFileRoute("/nata/topup/$slug")({
  validateSearch: (search: Record<string, unknown>) => ({
    sku: typeof search.sku === "string" ? search.sku : undefined,
  }),
  component: function NataTopupRoute() {
    const { slug } = Route.useParams();
    const { sku } = Route.useSearch();
    return <NataTopupView slug={slug} initialSku={sku} />;
  },
});
