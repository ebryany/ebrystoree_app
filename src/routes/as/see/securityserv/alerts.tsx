import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { AdminLoading } from "@/components/admin/admin-ui";
import {
  SocEmptyState,
  SocErrorState,
  SocSeverityBadge,
  SocStatStrip,
  SocStatusBadge,
  formatSocWib,
} from "@/components/security-soc/soc-ui";
import {
  getSecurityDashboardSummary,
  updateSecurityAlertStatus,
} from "@/lib/security.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/as/see/securityserv/alerts")({
  component: SocAlertsPage,
});

type AlertFilter = "ALL" | "OPEN" | "INVESTIGATING" | "RESOLVED";

function SocAlertsPage() {
  const qc = useQueryClient();
  const fetchSummary = useServerFn(getSecurityDashboardSummary);
  const updateAlertFn = useServerFn(updateSecurityAlertStatus);
  const [statusFilter, setStatusFilter] = useState<AlertFilter>("ALL");

  const q = useQuery({
    queryKey: ["soc-alerts"],
    queryFn: () => fetchSummary({ data: { hours: 168 } }),
  });

  const mut = useMutation({
    mutationFn: (vars: {
      id: string;
      status: "ACKNOWLEDGED" | "INVESTIGATING" | "RESOLVED" | "FALSE_POSITIVE";
    }) =>
      updateAlertFn({
        data: { id: vars.id, status: vars.status, note: "Ditangani dari Security SOC" },
      }),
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
  if (q.isError) {
    return (
      <SocErrorState
        title="Gagal memuat Security Alerts"
        description="Daftar insiden tereskalasi belum dapat dimuat dari server."
        onRetry={() => void q.refetch()}
      />
    );
  }
  const alerts = q.data?.summary.alerts ?? [];
  const openCount = alerts.filter((a) => a.status === "OPEN").length;
  const invCount = alerts.filter((a) => a.status === "INVESTIGATING").length;
  const resolvedCount = alerts.filter((a) => a.status === "RESOLVED").length;

  const filtered =
    statusFilter === "ALL" ? alerts : alerts.filter((a) => a.status === statusFilter);

  return (
    <div className="space-y-6">
      <SocStatStrip
        items={[
          { label: "Total alert (7 hari)", value: alerts.length },
          {
            label: "OPEN",
            value: openCount,
            tone: openCount > 0 ? "danger" : "primary",
          },
          {
            label: "INVESTIGATING",
            value: invCount,
            tone: invCount > 0 ? "warning" : "default",
          },
          {
            label: "RESOLVED",
            value: resolvedCount,
            tone: "primary",
          },
        ]}
      />

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter status alert">
        {(
          [
            { id: "ALL", label: `Semua (${alerts.length})` },
            { id: "OPEN", label: `Open (${openCount})` },
            { id: "INVESTIGATING", label: `Investigating (${invCount})` },
            { id: "RESOLVED", label: `Resolved (${resolvedCount})` },
          ] as const
        ).map((tab) => (
          <Button
            key={tab.id}
            type="button"
            size="sm"
            variant={statusFilter === tab.id ? "default" : "outline"}
            aria-pressed={statusFilter === tab.id}
            onClick={() => setStatusFilter(tab.id)}
            className="soc-touch-target min-h-9 text-xs shadow-none"
          >
            {tab.label}
          </Button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <SocEmptyState
          title={
            alerts.length === 0
              ? "Belum ada alert tereskalasi"
              : "Tidak ada alert pada filter status ini"
          }
          description="Aturan korelasi database otomatis membuat alert bila terjadi lonjakan login gagal, webhook invalid, atau percobaan akses terlarang."
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((a) => (
            <article
              key={a.id}
              className={cn(
                "rounded-xl border border-border bg-card p-4 transition-colors",
                a.status === "OPEN" && "border-l-[3px] border-l-destructive",
                a.status === "INVESTIGATING" && "border-l-[3px] border-l-warning",
              )}
            >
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
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                    {a.description}
                  </p>
                  <p className="mt-1.5 text-[11px] tabular-nums text-muted-foreground">
                    Rule: <span className="font-mono text-foreground">{a.rule_code}</span> ·{" "}
                    {a.trigger_count}x · {formatSocWib(a.last_triggered_at || a.created_at)}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {a.status === "OPEN" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={mut.isPending}
                      className="soc-touch-target min-h-9 text-xs shadow-none"
                      onClick={() => mut.mutate({ id: a.id, status: "ACKNOWLEDGED" })}
                    >
                      Acknowledge
                    </Button>
                  ) : null}
                  {a.status !== "RESOLVED" ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={mut.isPending}
                      className="soc-touch-target min-h-9 text-xs"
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
