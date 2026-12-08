import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { AdminLoading } from "@/components/admin/admin-ui";
import {
  SocSeverityBadge,
  SocStatStrip,
  SocStatusBadge,
  formatSocWib,
} from "@/components/security-soc/soc-ui";
import { getSocInfraAndCronHealth } from "@/lib/security-soc.functions";

export const Route = createFileRoute("/as/see/securityserv/infra")({
  component: SocInfraPage,
});

function SocInfraPage() {
  const fetchInfra = useServerFn(getSocInfraAndCronHealth);
  const q = useQuery({ queryKey: ["soc-infra"], queryFn: () => fetchInfra({}) });

  if (q.isPending) return <AdminLoading label="Memuat kesehatan API, Cron & Layanan..." />;
  const res = q.data;
  if (!res || res.forbidden) return null;

  const failedJobs = res.scheduledJobs.filter(
    (j) => j.status === "error" || j.status === "failed",
  ).length;
  const failedEmails = res.emailDispatch.filter((e) => e.status === "failed").length;

  return (
    <div className="space-y-6">
      <SocStatStrip
        items={[
          { label: "Inventaris HTTP Cron", value: res.httpCronInventory.length, tone: "primary" },
          {
            label: "pg_cron Gagal (40 terakhir)",
            value: failedJobs,
            tone: failedJobs > 0 ? "danger" : "primary",
          },
          {
            label: "Email Dispatch Gagal",
            value: failedEmails,
            tone: failedEmails > 0 ? "warning" : "default",
          },
          {
            label: "Probe 401 Cron",
            value: res.cronSecurityEvents.length,
            tone: res.cronSecurityEvents.length > 0 ? "danger" : "primary",
          },
        ]}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Kesiapan Secret Environment (Boolean saja, nol nilai secret) */}
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-sm font-semibold text-foreground">
            Kesiapan Konfigurasi Environment Server (Tanpa Menampilkan Nilai)
          </h2>
          <ul className="mt-3 divide-y divide-border text-xs">
            {res.envChecklist.map((e) => (
              <li key={e.key} className="flex items-center justify-between py-2">
                <span className="font-mono text-foreground">{e.key}</span>
                <SocStatusBadge
                  label={e.present ? "Terpasang" : "Belum Diset"}
                  tone={e.present ? "primary" : "warning"}
                />
              </li>
            ))}
          </ul>
          <div className="mt-4 border-t border-border pt-3">
            <p className="text-xs font-semibold text-foreground">
              Inventaris Endpoint HTTP Cron &amp; Mobile API ({res.httpCronInventory.length})
            </p>
            <ul className="mt-2 space-y-1 font-mono text-[11px] text-muted-foreground">
              {res.httpCronInventory.map((ep) => (
                <li key={ep}>{ep}</li>
              ))}
            </ul>
          </div>
        </section>

        {/* Riwayat pg_cron & Alert 401 */}
        <section className="space-y-4">
          <div className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-display text-sm font-semibold text-foreground">
              Eksekusi `scheduled_job_runs` Terbaru
            </h2>
            <ul className="mt-3 divide-y divide-border text-xs">
              {res.scheduledJobs.slice(0, 10).map((j) => (
                <li key={j.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="font-mono font-semibold text-foreground">{j.job_name}</p>
                    <p className="tabular-nums text-muted-foreground">{formatSocWib(j.started_at)}</p>
                  </div>
                  <SocStatusBadge
                    label={j.status}
                    tone={j.status === "error" || j.status === "failed" ? "danger" : "primary"}
                  />
                </li>
              ))}
            </ul>
          </div>

          {res.cronSecurityEvents.length > 0 ? (
            <div className="rounded-xl border border-border bg-card p-5">
              <h2 className="font-display text-sm font-semibold text-foreground">
                Percobaan Akses Cron Tanpa Token Valid
              </h2>
              <ul className="mt-3 divide-y divide-border text-xs">
                {res.cronSecurityEvents.slice(0, 8).map((c) => (
                  <li key={c.id} className="py-2">
                    <div className="flex items-center justify-between">
                      <SocSeverityBadge severity={c.severity} />
                      <span className="tabular-nums text-muted-foreground">{formatSocWib(c.created_at)}</span>
                    </div>
                    <p className="mt-1 font-mono text-foreground">
                      {c.endpoint} ({c.ip_address || "-"})
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
