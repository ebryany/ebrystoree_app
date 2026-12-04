import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { AdminLoading } from "@/components/admin/admin-ui";
import {
  SocEmptyState,
  SocSeverityBadge,
  SocStatStrip,
  SocStatusBadge,
  formatSocWib,
} from "@/components/security-soc/soc-ui";
import {
  getSecurityDashboardSummary,
  updateSecurityAlertStatus,
} from "@/lib/security.functions";

export const Route = createFileRoute("/as/see/securityserv/alerts")({
  component: SocAlertsPage,
});

function SocAlertsPage() {
  const qc = useQueryClient();
  const fetchSummary = useServerFn(getSecurityDashboardSummary);
  const updateAlertFn = useServerFn(updateSecurityAlertStatus);

  const q = useQuery({
    queryKey: ["soc-alerts"],
    queryFn: () => fetchSummary({ data: { hours: 168 } }),
  });

  const mut = useMutation({
    mutationFn: (vars: {
      id: string;
      status: "ACKNOWLEDGED" | "INVESTIGATING" | "RESOLVED" | "FALSE_POSITIVE";
    }) => updateAlertFn({ data: { id: vars.id, status: vars.status, note: "Ditangani dari Security SOC" } }),
    onSuccess: (r) => {
      if (!r.ok) toast.error(r.message ?? "Gagal memperbarui alert.");
      else {
        toast.success(r.message);
        void qc.invalidateQueries({ queryKey: ["soc-alerts"] });
        void qc.invalidateQueries({ queryKey: ["soc-overview"] });
      }
    },
  });

  if (q.isPending) return <AdminLoading label="Memuat Security Alerts..." />;
  const alerts = q.data?.summary.alerts ?? [];

  return (
    <div className="space-y-6">
      <SocStatStrip
        items={[
          { label: "Total alert (7 hari)", value: alerts.length },
          {
            label: "OPEN",
            value: alerts.filter((a) => a.status === "OPEN").length,
            tone: alerts.some((a) => a.status === "OPEN") ? "danger" : "primary",
          },
          {
            label: "INVESTIGATING",
            value: alerts.filter((a) => a.status === "INVESTIGATING").length,
            tone: "warning",
          },
          {
            label: "RESOLVED",
            value: alerts.filter((a) => a.status === "RESOLVED").length,
            tone: "primary",
          },
        ]}
      />

      {alerts.length === 0 ? (
        <SocEmptyState
          title="Belum ada alert tereskalasi"
          description="Aturan korelasi database otomatis membuat alert bila terjadi lonjakan login gagal, webhook invalid, atau percobaan akses terlarang."
        />
      ) : (
        <div className="space-y-3">
          {alerts.map((a) => (
            <article key={a.id} className="rounded-xl border border-border bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <SocSeverityBadge severity={a.severity} />
                    <h2 className="font-display text-sm font-semibold text-foreground">{a.title}</h2>
                    <SocStatusBadge
                      label={a.status}
                      tone={
                        a.status === "OPEN"
                          ? "danger"
                          : a.status === "RESOLVED"
                            ? "primary"
                            : "warning"
                      }
                    />
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{a.description}</p>
                  <p className="mt-1 text-[11px] tabular-nums text-muted-foreground">
                    Rule: <span className="font-mono">{a.rule_code}</span> · {a.trigger_count}x ·{" "}
                    {formatSocWib(a.last_triggered_at || a.created_at)}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-1.5">
                  {a.status === "OPEN" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs"
                      onClick={() => mut.mutate({ id: a.id, status: "ACKNOWLEDGED" })}
                    >
                      Acknowledge
                    </Button>
                  ) : null}
                  {a.status !== "RESOLVED" ? (
                    <Button
                      type="button"
                      size="sm"
                      className="h-8 text-xs"
                      onClick={() => mut.mutate({ id: a.id, status: "RESOLVED" })}
                    >
                      Tandai Selesai
                    </Button>
                  ) : null}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
