import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight } from "lucide-react";

import { AdminLoading } from "@/components/admin/admin-ui";
import {
  SocEmptyState,
  SocSeverityBadge,
  SocStatStrip,
  SocStatusBadge,
  formatSocWib,
} from "@/components/security-soc/soc-ui";
import { getSocOverview } from "@/lib/security-soc.functions";

export const Route = createFileRoute("/as/see/securityserv/")({
  component: SocCommandCenterPage,
});

function SocCommandCenterPage() {
  const fetchOverview = useServerFn(getSocOverview);
  const q = useQuery({ queryKey: ["soc-overview"], queryFn: () => fetchOverview({}) });

  if (q.isPending) return <AdminLoading label="Memuat postur keamanan Ebrystore & Teras..." />;
  const res = q.data;
  if (!res || res.forbidden) return null;

  const { kpis } = res;

  return (
    <div className="space-y-6">
      <SocStatStrip
        items={[
          {
            label: "Skor Postur Keamanan",
            value: `${res.postureScore}/100`,
            tone: res.postureScore >= 85 ? "primary" : res.postureScore >= 65 ? "warning" : "danger",
            hint: `RLS ${kpis.rlsTablesCovered}/${kpis.rlsTablesTotal} tabel`,
          },
          {
            label: "Event 24 Jam",
            value: kpis.totalEvents24h,
            hint: `${kpis.criticalHigh24h} CRITICAL/HIGH`,
            tone: kpis.criticalHigh24h > 0 ? "danger" : "default",
          },
          {
            label: "Alert Terbuka",
            value: kpis.openAlertsCount,
            tone: kpis.openAlertsCount > 0 ? "danger" : "primary",
            hint: "Realtime Postgres listener aktif",
          },
          {
            label: "Gagal Webhook (7h)",
            value: kpis.webhookFailures7d,
            tone: kpis.webhookFailures7d > 0 ? "warning" : "default",
            hint: "SennPayy, ShopeePay, SumoPod",
          },
          {
            label: "Laporan & Sanksi Teras",
            value: `${kpis.terasReportsOpen} / ${kpis.terasSanctionsActive}`,
            hint: "Laporan terbuka / sanksi aktif",
          },
        ]}
      />

      {/* Peta Sinyal 5 Domain Arsitektur */}
      <div className="grid gap-6 lg:grid-cols-3">
        <section className="rounded-xl border border-border bg-card p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-foreground">
                Distribusi Sinyal Keamanan per Domain (7 Hari)
              </h2>
              <p className="text-xs text-muted-foreground">
                Konsolidasi telemetri seluruh permukaan Ebrystore, Teras, Studio Promosi, dan MCP/Cron.
              </p>
            </div>
            <Link
              to={"/as/see/securityserv/owasp" as never}
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
            >
              Matriks OWASP <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
          <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
            {res.domainBreakdown.map((d) => (
              <div
                key={d.domain}
                className="flex items-center justify-between rounded-lg border border-border bg-background px-3.5 py-3"
              >
                <span className="text-sm font-medium text-foreground">{d.domain}</span>
                <span className="font-display text-lg font-bold tabular-nums text-foreground">
                  {d.count7d}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Alert Terbuka */}
        <section className="rounded-xl border border-border bg-card p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-foreground">Alert Aktif</h2>
            <Link to={"/as/see/securityserv/alerts" as never} className="text-xs font-semibold text-primary hover:underline">
              Lihat semua
            </Link>
          </div>
          {res.openAlerts.length === 0 ? (
            <p className="mt-4 text-xs text-muted-foreground">
              Tidak ada alert keamanan terbuka saat ini.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-border text-xs">
              {res.openAlerts.slice(0, 6).map((a) => (
                <li key={a.id} className="py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <SocSeverityBadge severity={a.severity} />
                    <span className="tabular-nums text-muted-foreground">{a.trigger_count}x</span>
                  </div>
                  <p className="mt-1 font-medium text-foreground">{a.title}</p>
                  <p className="mt-0.5 text-muted-foreground">{formatSocWib(a.created_at)}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Top Endpoint & Top IP Penyerang (24 Jam) */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-sm font-semibold text-foreground">
            Top Endpoint Terdampak (24 Jam)
          </h2>
          {res.topEndpoints.length === 0 ? (
            <p className="mt-3 text-xs text-muted-foreground">Belum ada anomali endpoint dalam 24 jam.</p>
          ) : (
            <ul className="mt-3 divide-y divide-border text-xs">
              {res.topEndpoints.map((ep) => (
                <li key={ep.endpoint} className="flex items-center justify-between gap-3 py-2">
                  <span className="truncate font-mono text-foreground">{ep.endpoint}</span>
                  <SocStatusBadge label={`${ep.count}x`} tone="warning" />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-sm font-semibold text-foreground">
            Top Sumber IP (24 Jam)
          </h2>
          {res.topIps.length === 0 ? (
            <p className="mt-3 text-xs text-muted-foreground">Belum ada IP terdeteksi dalam 24 jam.</p>
          ) : (
            <ul className="mt-3 divide-y divide-border text-xs">
              {res.topIps.map((item) => (
                <li key={item.ip} className="flex items-center justify-between gap-3 py-2">
                  <span className="font-mono text-foreground">{item.ip}</span>
                  <SocStatusBadge label={`${item.count}x`} tone="neutral" />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Event Prioritas Terbaru */}
      <section className="rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 className="font-display text-base font-semibold text-foreground">
            Event Prioritas Terbaru (24 Jam)
          </h2>
          <Link to={"/as/see/securityserv/events" as never} className="text-xs font-semibold text-primary hover:underline">
            Buka Stream Lengkap
          </Link>
        </div>
        {res.recentCritical.length === 0 ? (
          <div className="p-5">
            <SocEmptyState
              title="Tidak ada event MEDIUM/HIGH/CRITICAL dalam 24 jam"
              description="Seluruh portal dan domain berjalan tenang dalam 24 jam terakhir."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px] text-left text-xs">
              <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Severity</th>
                  <th className="px-4 py-2.5 font-medium">Event &amp; Endpoint</th>
                  <th className="px-4 py-2.5 font-medium">IP</th>
                  <th className="px-4 py-2.5 font-medium text-right">Hit</th>
                  <th className="px-4 py-2.5 font-medium text-right">Waktu (WIB)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {res.recentCritical.map((e) => (
                  <tr key={e.id} className="hover:bg-muted/30">
                    <td className="px-4 py-2.5">
                      <SocSeverityBadge severity={e.severity} />
                    </td>
                    <td className="px-4 py-2.5">
                      <p className="font-semibold text-foreground">{e.event_type}</p>
                      <p className="font-mono text-[11px] text-muted-foreground">{e.endpoint}</p>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-muted-foreground">{e.ip_address || "-"}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-semibold">{e.occurrence_count}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                      {formatSocWib(e.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
