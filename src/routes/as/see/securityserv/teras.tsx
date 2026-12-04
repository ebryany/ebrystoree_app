import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Button } from "@/components/ui/button";
import { AdminLoading } from "@/components/admin/admin-ui";
import {
  SocEmptyState,
  SocSeverityBadge,
  SocStatStrip,
  SocStatusBadge,
  formatSocWib,
} from "@/components/security-soc/soc-ui";
import { getSocTerasSecurity } from "@/lib/security-soc.functions";

export const Route = createFileRoute("/as/see/securityserv/teras")({
  component: SocTerasPage,
});

function SocTerasPage() {
  const fetchTeras = useServerFn(getSocTerasSecurity);
  const q = useQuery({ queryKey: ["soc-teras"], queryFn: () => fetchTeras({}) });

  if (q.isPending) return <AdminLoading label="Memuat pemantauan keamanan Teras..." />;
  const res = q.data;
  if (!res || res.forbidden) return null;

  return (
    <div className="space-y-6">
      <SocStatStrip
        items={[
          {
            label: "Event Keamanan Teras",
            value: res.terasEvents.length,
            tone: res.terasEvents.length > 0 ? "warning" : "primary",
            hint: "Auto-DM, domain phishing, suspend",
          },
          {
            label: "Laporan Konten Terbuka",
            value: res.openReports.length,
            tone: res.openReports.length > 0 ? "danger" : "default",
          },
          { label: "Sanksi Kreator Aktif", value: res.activeSanctions.length },
          {
            label: "Aturan Guardrail Aktif",
            value: res.moderationRules.filter((r) => r.is_active).length,
            tone: "primary",
          },
        ]}
      />

      {/* Kill-Switch Status Teras */}
      <section className="rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-semibold text-foreground">
              Status Kill-Switch &amp; Saklar Darurat Teras
            </h2>
            <p className="text-xs text-muted-foreground">
              Dibaca langsung dari `system_settings` dan dikelola lewat Social Super Admin.
            </p>
          </div>
          <Button asChild size="sm" variant="outline" className="h-8 text-xs">
            <Link to="/see/as/socialadmin/pengaturan">Kelola Kill-Switch Teras</Link>
          </Button>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {Object.entries(res.flags).map(([k, v]) => (
            <div
              key={k}
              className="flex items-center justify-between rounded-lg border border-border bg-background px-3 py-2 text-xs"
            >
              <span className="truncate font-mono text-foreground">{k}</span>
              <SocStatusBadge label={v ? "ON" : "OFF"} tone={v ? "primary" : "warning"} />
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-sm font-semibold text-foreground">
            Sinyal Ancaman Teras Terbaru (`teras_*`)
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Mencakup blokir Auto-DM lintas-toko, domain phishing di body/freebie, kata terlarang, dan probe reel terhapus.
          </p>
          {res.terasEvents.length === 0 ? (
            <div className="mt-4">
              <SocEmptyState
                title="Belum ada pelanggaran keamanan Teras"
                description="Instrumentasi aktif mencatat setiap pelanggaran guardrail Teras ke tabel security_events."
              />
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-border text-xs">
              {res.terasEvents.slice(0, 20).map((e) => (
                <li key={e.id} className="py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <SocSeverityBadge severity={e.severity} />
                    <span className="tabular-nums text-muted-foreground">{formatSocWib(e.created_at)}</span>
                  </div>
                  <p className="mt-1 font-semibold text-foreground">{e.event_type}</p>
                  <p className="font-mono text-[11px] text-muted-foreground">
                    {e.endpoint} · {e.reason_code} ({e.occurrence_count}x)
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-sm font-semibold text-foreground">
            Aturan Blokir Domain, Keyword &amp; Reserved Handle
          </h2>
          {res.moderationRules.length === 0 ? (
            <p className="mt-3 text-xs text-muted-foreground">Belum ada aturan kustom di `social_moderation_rules`.</p>
          ) : (
            <ul className="mt-3 divide-y divide-border text-xs">
              {res.moderationRules.slice(0, 20).map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="truncate font-mono text-foreground">{r.pattern}</span>
                  <div className="flex shrink-0 gap-1.5">
                    <SocStatusBadge label={r.rule_type} tone="neutral" />
                    <SocStatusBadge label={r.is_active ? "Aktif" : "Mati"} tone={r.is_active ? "primary" : "neutral"} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
