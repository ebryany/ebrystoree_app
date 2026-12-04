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
import { getSocAuthAndAccessMonitor } from "@/lib/security-soc.functions";

export const Route = createFileRoute("/as/see/securityserv/access")({
  component: SocAccessPage,
});

function SocAccessPage() {
  const fetchAuth = useServerFn(getSocAuthAndAccessMonitor);
  const q = useQuery({ queryKey: ["soc-auth-access"], queryFn: () => fetchAuth({}) });

  if (q.isPending) return <AdminLoading label="Memuat matriks RBAC & MCP..." />;
  const res = q.data;
  if (!res || res.forbidden) return null;

  return (
    <div className="space-y-6">
      <SocStatStrip
        items={[
          { label: "Super Admin", value: res.staffRoleCounts.super_admin ?? 0, tone: "primary" },
          { label: "Admin", value: res.staffRoleCounts.admin ?? 0 },
          { label: "Finance / Operator / Support", value: (res.staffRoleCounts.finance ?? 0) + (res.staffRoleCounts.operator ?? 0) + (res.staffRoleCounts.support ?? 0) },
          {
            label: "Penolakan MCP Tools",
            value: res.mcpEvents.length,
            tone: res.mcpEvents.length > 0 ? "warning" : "default",
          },
        ]}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-foreground">
              Pemetaan Hak Istimewa Sensitif (`role_permissions`)
            </h2>
            <Button asChild size="sm" variant="outline" className="h-8 text-xs">
              <Link to="/admin/izin">Kelola RBAC</Link>
            </Button>
          </div>
          <ul className="mt-3 divide-y divide-border text-xs">
            {res.sensitiveGrants.map((g, i) => (
              <li key={`${g.role}-${g.permission_key}-${i}`} className="flex items-center justify-between py-2">
                <span className="font-mono text-foreground">{g.permission_key}</span>
                <SocStatusBadge label={g.role} tone={g.role === "super_admin" ? "primary" : "neutral"} />
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-sm font-semibold text-foreground">
            Log Penolakan Akses MCP OAuth Tools
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Setiap kegagalan `requireMcpPermission` kini tercatat otomatis ke `security_events`.
          </p>
          {res.mcpEvents.length === 0 ? (
            <div className="mt-4">
              <SocEmptyState
                title="Belum ada penolakan izin MCP"
                description="Semua pemanggilan MCP OAuth berjalan sesuai otorisasi."
              />
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-border text-xs">
              {res.mcpEvents.map((m) => (
                <li key={m.id} className="py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <SocSeverityBadge severity={m.severity} />
                    <span className="tabular-nums text-muted-foreground">{formatSocWib(m.created_at)}</span>
                  </div>
                  <p className="mt-1 font-mono text-foreground">{m.endpoint} ({m.reason_code})</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
