import { createFileRoute } from "@tanstack/react-router";

import { CartWorkspaceView } from "@/components/ebry/cart-workspace-view";
import { PageShell } from "@/components/page-shell";

export const Route = createFileRoute("/keranjang")({
  head: () => ({
    meta: [
      { title: "Keranjang | Ebrystore" },
      { name: "description", content: "Produk digital yang akan Anda beli di Ebrystore." },
      { property: "og:title", content: "Keranjang | Ebrystore" },
      { property: "og:description", content: "Periksa produk sebelum melanjutkan pembelian." },
      { property: "og:type", content: "website" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CartPage,
});

function CartPage() {
  return (
    <PageShell>
      <CartWorkspaceView variant="standalone" />
    </PageShell>
  );
}
