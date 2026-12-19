import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Crosshair, ExternalLink, ShieldCheck } from "@/components/icons/lucide-compat";

import { usePortalSwitch } from "@/components/security/portal-switcher";

export const Route = createFileRoute("/as/finance-os/pulse")({
  component: FinanceOsPulseMovedPage,
});

function FinanceOsPulseMovedPage() {
  const { switchPortal, switchingTo } = usePortalSwitch();

  return (
    <section className="fos-solid-card mx-auto max-w-2xl space-y-4 p-6">
      <div className="flex flex-wrap items-center gap-2">
        <Badge label="Portal Terpisah" variant="info" />
        <Badge label="trences-system.ebrystore.my.id" variant="neutral" />
      </div>
      <div className="space-y-1.5">
        <h1 className="text-lg font-bold text-[var(--fos-ink)]">
          Terminal Memecoin &amp; Auto-Sniper Kini Pindah ke Portal Trenches
        </h1>
        <p className="text-sm leading-relaxed text-[var(--fos-ink-muted)]">
          Demi pemisahan total antara brankas kekayaan pribadi (<code>as-finance-system.ebrystore.my.id</code>) dan
          meja trading berisiko tinggi, seluruh fitur Axiom-style Pulse Trenches dan 100-Rule Anti-Rug Auto-Sniper kini
          berjalan terisolasi di <strong>trences-system.ebrystore.my.id</strong>.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <Button
          label={switchingTo === "trences" ? "Menyiapkan Transisi Sesi..." : "Buka Trenches Terminal"}
          variant="primary"
          icon={<Crosshair className="h-4 w-4" />}
          isLoading={switchingTo === "trences"}
          onClick={() => void switchPortal("trences", "/as/trences")}
        />
        <span className="inline-flex items-center gap-1.5 text-xs text-[var(--fos-ink-muted)]">
          <ShieldCheck className="h-4 w-4 text-[var(--fos-positive)]" />
          Transisi single-use AES-256-GCM (tanpa login ulang)
          <ExternalLink className="h-3 w-3" />
        </span>
      </div>
    </section>
  );
}
