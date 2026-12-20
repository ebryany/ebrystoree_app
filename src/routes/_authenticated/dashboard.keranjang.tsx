import { createFileRoute } from "@tanstack/react-router";

import { CartWorkspaceView } from "@/components/ebry/cart-workspace-view";

export const Route = createFileRoute("/_authenticated/dashboard/keranjang")({
  head: () => ({
    meta: [
      { title: "Keranjang | Teras Ebrystore" },
      { name: "description", content: "Keranjang produk digital tersimpan di akun Ebrystore Anda." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DashboardCartPage,
});

function DashboardCartPage() {
  return <CartWorkspaceView variant="dashboard" />;
}
