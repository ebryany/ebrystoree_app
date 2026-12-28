import { createFileRoute } from "@tanstack/react-router";
import { NataAdminOrdersView } from "@/components/natagamestore/admin/nata-admin-orders";

export const Route = createFileRoute("/nata/admin/pesanan")({
  head: () => ({
    meta: [
      { title: "Pesanan | Admin NataGamestore" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  validateSearch: (q: Record<string, unknown>) => ({
    q: typeof q.q === "string" && /^NATA-[A-Z0-9-]{1,35}$/.test(q.q) ? q.q : undefined,
  }),
  component: function Orders() {
    const { q } = Route.useSearch();
    return <NataAdminOrdersView key={q} initialSearch={q} />;
  },
});
