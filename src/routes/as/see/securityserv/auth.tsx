import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { AdminLoading } from "@/components/admin/admin-ui";
import {
  SocEmptyState,
  SocSeverityBadge,
  SocStatStrip,
  formatSocWib,
} from "@/components/security-soc/soc-ui";
import { getSocAuthAndAccessMonitor } from "@/lib/security-soc.functions";

export const Route = createFileRoute("/as/see/securityserv/auth")({
  component: SocAuthPage,
});

function SocAuthPage() {
  const fetchAuth = useServerFn(getSocAuthAndAccessMonitor);
  const q = useQuery({ queryKey: ["soc-auth-access"], queryFn: () => fetchAuth({}) });

  if (q.isPending) return <AdminLoading label="Memuat telemetri Portal & Auth..." />;
  const res = q.data;
  if (!res || res.forbidden) return null;

  const events = res.authEvents;

  return (
    <div className="space-y-6">
      <SocStatStrip
        items={[
          { label: "Event Auth/Portal (7h)", value: events.length },
          {
            label: "Login gagal / ditolak",
            value: events.filter((e) => e.event_type.includes("login")).length,
            tone: "warning",
          },
          {
            label: "Probe rute ilegal",
            value: events.filter((e) => e.event_type.includes("unauthorized")).length,
            tone: "danger",
          },
          { label: "Isolasi portal SOC", value: "HMAC + Admin", tone: "primary" },
        ]}
      />

      <section className="rounded-xl border border-border bg-card">
        <div className="border-b border-border px-5 py-4">
          <h2 className="font-display text-base font-semibold text-foreground">
            Aktivitas Login Gagal &amp; Akses Portal Ilegal (7 Hari)
          </h2>
          <p className="text-xs text-muted-foreground">
            Mencakup `/as/feb/auth/admin`, `/see/masuk`, `/auth`, `/as/see/securityserv`, dan rute terproteksi.
          </p>
        </div>
        {events.length === 0 ? (
          <div className="p-5">
            <SocEmptyState
              title="Tidak ada anomali autentikasi dalam 7 hari"
              description="Semua percobaan login dan akses portal berada dalam batas normal."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Severity</th>
                  <th className="px-4 py-2.5 font-medium">Event &amp; Endpoint</th>
                  <th className="px-4 py-2.5 font-medium">Akun (Tersamar)</th>
                  <th className="px-4 py-2.5 font-medium">IP</th>
                  <th className="px-4 py-2.5 font-medium text-right">Waktu (WIB)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {events.map((e) => (
                  <tr key={e.id} className="hover:bg-muted/30">
                    <td className="px-4 py-2.5"><SocSeverityBadge severity={e.severity} /></td>
                    <td className="px-4 py-2.5">
                      <p className="font-semibold text-foreground">{e.event_type}</p>
                      <p className="font-mono text-[11px] text-muted-foreground">{e.endpoint} · {e.reason_code}</p>
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">{e.actor_email_masked || "-"}</td>
                    <td className="px-4 py-2.5 font-mono text-muted-foreground">{e.ip_address || "-"}</td>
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
