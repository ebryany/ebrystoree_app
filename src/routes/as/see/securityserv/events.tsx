import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdminLoading } from "@/components/admin/admin-ui";
import {
  SocEmptyState,
  SocSeverityBadge,
  SocStatusBadge,
  formatSocWib,
} from "@/components/security-soc/soc-ui";
import {
  listSecurityEvents,
  updateSecurityEventStatus,
} from "@/lib/security.functions";

export const Route = createFileRoute("/as/see/securityserv/events")({
  component: SocEventsPage,
});

function SocEventsPage() {
  const qc = useQueryClient();
  const fetchEvents = useServerFn(listSecurityEvents);
  const updateStatusFn = useServerFn(updateSecurityEventStatus);

  const [severity, setSeverity] = useState<"ALL" | "CRITICAL" | "HIGH" | "MEDIUM" | "LOW">("ALL");
  const [status, setStatus] = useState<
    "ALL" | "NEW" | "ACKNOWLEDGED" | "INVESTIGATING" | "RESOLVED" | "FALSE_POSITIVE"
  >("ALL");
  const [search, setSearch] = useState("");

  const q = useQuery({
    queryKey: ["soc-events", severity, status, search],
    queryFn: () =>
      fetchEvents({
        data: {
          page: 1,
          pageSize: 50,
          severity,
          status,
          search: search.trim() || undefined,
        },
      }),
  });

  const statusMut = useMutation({
    mutationFn: (vars: {
      id: string;
      status: "ACKNOWLEDGED" | "INVESTIGATING" | "RESOLVED" | "FALSE_POSITIVE";
    }) => updateStatusFn({ data: { id: vars.id, status: vars.status, note: "Triage dari Security SOC" } }),
    onSuccess: (r) => {
      if (!r.ok) toast.error(r.message ?? "Gagal memperbarui status event.");
      else {
        toast.success(r.message);
        void qc.invalidateQueries({ queryKey: ["soc-events"] });
        void qc.invalidateQueries({ queryKey: ["soc-overview"] });
      }
    },
  });

  if (q.isPending) return <AdminLoading label="Memuat Security Events..." />;
  const items = q.data?.items ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2.5">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari event, endpoint, IP, atau request ID..."
          className="max-w-xs"
        />
        <select
          value={severity}
          onChange={(e) => setSeverity(e.target.value as typeof severity)}
          className="h-10 rounded-md border border-border bg-card px-2.5 text-xs"
        >
          <option value="ALL">Semua Severity</option>
          <option value="CRITICAL">CRITICAL</option>
          <option value="HIGH">HIGH</option>
          <option value="MEDIUM">MEDIUM</option>
          <option value="LOW">LOW</option>
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as typeof status)}
          className="h-10 rounded-md border border-border bg-card px-2.5 text-xs"
        >
          <option value="ALL">Semua Status</option>
          <option value="NEW">NEW</option>
          <option value="ACKNOWLEDGED">ACKNOWLEDGED</option>
          <option value="INVESTIGATING">INVESTIGATING</option>
          <option value="RESOLVED">RESOLVED</option>
          <option value="FALSE_POSITIVE">FALSE_POSITIVE</option>
        </select>
      </div>

      {items.length === 0 ? (
        <SocEmptyState
          title="Tidak ada security events pada filter ini"
          description="Coba perluas filter severity atau status untuk melihat riwayat sebelumnya."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[860px] text-left text-xs">
            <thead className="border-b border-border bg-muted/40 text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Severity</th>
                <th className="px-4 py-3 font-medium">Event &amp; Endpoint</th>
                <th className="px-4 py-3 font-medium">Sumber / IP</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Waktu (WIB)</th>
                <th className="px-4 py-3 font-medium text-right">Triage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((ev) => (
                <tr key={ev.id} className="hover:bg-muted/30">
                  <td className="px-4 py-3">
                    <SocSeverityBadge severity={ev.severity} />
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-foreground">{ev.event_type}</p>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      {ev.endpoint} · {ev.reason_code}
                    </p>
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-muted-foreground">
                    <p>{ev.ip_address || "-"}</p>
                    <p>
                      {ev.source_system} ({ev.occurrence_count}x)
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <SocStatusBadge
                      label={ev.detection_status}
                      tone={
                        ev.detection_status === "NEW"
                          ? "danger"
                          : ev.detection_status === "RESOLVED"
                            ? "primary"
                            : "warning"
                      }
                    />
                  </td>
                  <td className="px-4 py-3 tabular-nums text-muted-foreground">
                    {formatSocWib(ev.last_seen_at || ev.created_at)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex gap-1">
                      {ev.detection_status === "NEW" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 text-[11px]"
                          onClick={() => statusMut.mutate({ id: ev.id, status: "INVESTIGATING" })}
                        >
                          Investigasi
                        </Button>
                      ) : null}
                      {ev.detection_status !== "RESOLVED" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 text-[11px]"
                          onClick={() => statusMut.mutate({ id: ev.id, status: "RESOLVED" })}
                        >
                          Selesai
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
