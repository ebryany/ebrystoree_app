import { useId, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Search } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdminLoading } from "@/components/admin/admin-ui";
import {
  SocEmptyState,
  SocErrorState,
  SocSeverityBadge,
  SocStatusBadge,
  SocTableRegion,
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

  const searchId = useId();
  const severityId = useId();
  const statusId = useId();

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
    }) =>
      updateStatusFn({
        data: { id: vars.id, status: vars.status, note: "Triage dari Security SOC" },
      }),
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
  if (q.isError) {
    return (
      <SocErrorState
        title="Gagal memuat Security Events"
        description="Log event keamanan tidak dapat diambil saat ini."
        onRetry={() => void q.refetch()}
      />
    );
  }
  const items = q.data?.items ?? [];

  return (
    <div className="space-y-5">
      <div className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2">
          <label htmlFor={searchId} className="block text-[11px] font-semibold text-muted-foreground">
            Pencarian Event
          </label>
          <div className="relative mt-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id={searchId}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari event, endpoint, IP, atau request ID..."
              className="min-h-10 pl-9 text-xs"
            />
          </div>
        </div>
        <div>
          <label htmlFor={severityId} className="block text-[11px] font-semibold text-muted-foreground">
            Severity
          </label>
          <select
            id={severityId}
            value={severity}
            onChange={(e) => setSeverity(e.target.value as typeof severity)}
            className="soc-focus-ring mt-1 min-h-10 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground"
          >
            <option value="ALL">Semua Severity</option>
            <option value="CRITICAL">CRITICAL</option>
            <option value="HIGH">HIGH</option>
            <option value="MEDIUM">MEDIUM</option>
            <option value="LOW">LOW</option>
          </select>
        </div>
        <div>
          <label htmlFor={statusId} className="block text-[11px] font-semibold text-muted-foreground">
            Status Triage
          </label>
          <select
            id={statusId}
            value={status}
            onChange={(e) => setStatus(e.target.value as typeof status)}
            className="soc-focus-ring mt-1 min-h-10 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground"
          >
            <option value="ALL">Semua Status</option>
            <option value="NEW">NEW</option>
            <option value="ACKNOWLEDGED">ACKNOWLEDGED</option>
            <option value="INVESTIGATING">INVESTIGATING</option>
            <option value="RESOLVED">RESOLVED</option>
            <option value="FALSE_POSITIVE">FALSE_POSITIVE</option>
          </select>
        </div>
      </div>

      {items.length === 0 ? (
        <SocEmptyState
          title="Tidak ada security events pada filter ini"
          description="Coba perluas filter severity atau status untuk melihat riwayat sebelumnya."
        />
      ) : (
        <SocTableRegion label="Tabel stream security events">
          <table className="soc-responsive-stack text-left text-xs">
            <caption className="sr-only">Stream security events dengan aksi triage</caption>
            <thead className="border-b border-border bg-muted/50 text-muted-foreground">
              <tr>
                <th scope="col" className="bg-muted/50 px-4 py-3 font-semibold">
                  Severity
                </th>
                <th scope="col" className="bg-muted/50 px-4 py-3 font-semibold">
                  Event &amp; Endpoint
                </th>
                <th scope="col" className="bg-muted/50 px-4 py-3 font-semibold">
                  Sumber / IP
                </th>
                <th scope="col" className="bg-muted/50 px-4 py-3 font-semibold">
                  Status
                </th>
                <th scope="col" className="bg-muted/50 px-4 py-3 font-semibold">
                  Waktu (WIB)
                </th>
                <th scope="col" className="bg-muted/50 px-4 py-3 text-right font-semibold">
                  Triage
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((ev) => (
                <tr key={ev.id} className="transition-colors hover:bg-muted/30">
                  <td data-label="Severity" className="px-4 py-3">
                    <SocSeverityBadge severity={ev.severity} />
                  </td>
                  <td data-label="Event" className="px-4 py-3">
                    <p className="font-semibold text-foreground">{ev.event_type}</p>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      {ev.endpoint} · {ev.reason_code}
                    </p>
                  </td>
                  <td data-label="Sumber / IP" className="px-4 py-3 font-mono text-[11px] text-muted-foreground">
                    <p>{ev.ip_address || "-"}</p>
                    <p>
                      {ev.source_system} ({ev.occurrence_count}x)
                    </p>
                  </td>
                  <td data-label="Status" className="px-4 py-3">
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
                  <td data-label="Waktu (WIB)" className="px-4 py-3 tabular-nums text-muted-foreground">
                    {formatSocWib(ev.last_seen_at || ev.created_at)}
                  </td>
                  <td data-label="Triage" className="px-4 py-3 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      {ev.detection_status === "NEW" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={statusMut.isPending}
                          className="soc-touch-target min-h-8 text-[11px]"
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
                          disabled={statusMut.isPending}
                          className="soc-touch-target min-h-8 text-[11px]"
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
        </SocTableRegion>
      )}
    </div>
  );
}
