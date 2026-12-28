import { createFileRoute } from "@tanstack/react-router";
import { NataHomeCounterView } from "@/components/natagamestore/nata-home-counter-view";
import { getNataDiscovery } from "@/lib/natagamestore/storefront.functions";

export const Route = createFileRoute("/nata/")({
  loader: async () => {
    try {
      return await getNataDiscovery();
    } catch {
      // React Query retries on the client and provides the catalog error state.
      return null;
    }
  },
  staleTime: 25_000,
  component: function Home() {
    return <NataHomeCounterView initialData={Route.useLoaderData() ?? undefined} />;
  },
});
