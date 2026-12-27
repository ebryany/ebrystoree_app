import { createFileRoute } from "@tanstack/react-router";
import { NataLoginPageView } from "@/components/natagamestore/nata-login-page-view";
import type { NataMemberTabKey } from "@/components/natagamestore/nata-member-modal";

export const Route = createFileRoute("/nata/masuk")({
  validateSearch: (search: Record<string, unknown>): { tab?: NataMemberTabKey } => ({
    tab:
      search.tab === "wallet" || search.tab === "rewards" || search.tab === "orders"
        ? search.tab
        : undefined,
  }),
  head: () => ({
    meta: [{ title: "Akun Member & Dompet Saldo | NataGamestore" }],
  }),
  component: function NataMasukRoute() {
    const { tab } = Route.useSearch();
    return <NataLoginPageView initialTab={tab} />;
  },
});
