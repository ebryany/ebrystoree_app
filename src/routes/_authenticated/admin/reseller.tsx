import { createFileRoute, Link } from "@tanstack/react-router";
import { Boxes } from "@/components/icons/lucide-compat";

import { AdminPageHeader, ForbiddenState, useCan } from "@/components/admin/admin-ui";
import { LhieResellerPanel } from "@/components/admin/lhie-reseller-panel";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/admin/reseller")({
  head: () => ({ meta: [{ title: "Program Reseller | Admin Ebrystore" }] }),
  component: AdminResellerPage,
});

function AdminResellerPage() {
  const canManage = useCan("settings.manage");
  const canVerify = useCan("payments.verify");
  const allowed = canManage && canVerify;

  if (!allowed) {
    return <ForbiddenState permission={!canManage ? "settings.manage" : "payments.verify"} />;
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Program Reseller"
        description="Kelola katalog grosir white-label, dorong produk reseller langsung ke etalase toko mitra di marketplace, pantau listing & pesanan reseller, serta atur izin toko."
        crumbs={[{ label: "Marketplace & Katalog" }, { label: "Program Reseller" }]}
        actions={
          <Button asChild variant="outline" className="min-h-10">
            <Link to="/admin/settings/supplier">
              <Boxes className="mr-1.5 size-4" aria-hidden="true" />
              Supplier Lhie Store (Owner)
            </Link>
          </Button>
        }
      />

      <LhieResellerPanel />
    </div>
  );
}
