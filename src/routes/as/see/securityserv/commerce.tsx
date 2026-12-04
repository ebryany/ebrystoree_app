import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { AdminLoading } from "@/components/admin/admin-ui";
import {
  SocEmptyState,
  SocSeverityBadge,
  SocStatStrip,
  SocStatusBadge,
  formatSocWib,
} from "@/components/security-soc/soc-ui";
import { getSocCommerceSecurity } from "@/lib/security-soc.functions";

export const Route = createFileRoute("/as/see/securityserv/commerce")({
  component: SocCommercePage,
});

function SocCommercePage() {
  const fetchCommerce = useServerFn(getSocCommerceSecurity);
  const q = useQuery({ queryKey: ["soc-commerce"], queryFn: () => fetchCommerce({}) });

  if (q.isPending) return <AdminLoading label="Memuat keamanan Commerce & Webhook..." />;
  const res = q.data;
  if (!res || res.forbidden) return null;

  return (
    <div className="space-y-6">
      <SocStatStrip
        items={[
          { label: "Webhook Diproses", value: res.summary.processed, tone: "primary" },
          {
            label: "Webhook Gagal / Ditolak",
            value: res.summary.failed + res.summary.rejected,
            tone: res.summary.failed + res.summary.rejected > 0 ? "danger" : "default",
          },
          { label: "Duplikat Terblokir (Idempoten)", value: res.summary.duplicate },
          {
            label: "Alert Spoof / Mismatch",
            value: res.webhookSecurityEvents.length,
            tone: res.webhookSecurityEvents.length > 0 ? "warning" : "default",
          },
        ]}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-sm font-semibold text-foreground">
            Delivery Webhook Terbaru (`payment_events`)
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            SennPayy, ShopeePay, dan SumoPod (semua kini fail-closed verifikasi server-to-server).
          </p>
          {res.paymentEvents.length === 0 ? (
            <div className="mt-4">
              <SocEmptyState title="Belum ada payment_events" description="Belum ada callback pembayaran masuk." />
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-border text-xs">
              {res.paymentEvents.slice(0, 20).map((p) => (
                <li key={p.id} className="flex items-start justify-between gap-2 py-2.5">
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground">
                      {p.provider} · {p.event_type || "callback"}
                    </p>
                    {p.error_message ? (
                      <p className="text-destructive">{p.error_message}</p>
                    ) : null}
                    <p className="tabular-nums text-muted-foreground">{formatSocWib(p.created_at)}</p>
                  </div>
                  <SocStatusBadge
                    label={p.status}
                    tone={
                      p.status === "processed"
                        ? "primary"
                        : p.status === "failed" || p.status === "rejected"
                          ? "danger"
                          : "neutral"
                    }
                  />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="space-y-4">
          <div className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-display text-sm font-semibold text-foreground">
              Sinyal Anomali Webhook &amp; Reseller Lhie
            </h2>
            {res.webhookSecurityEvents.length === 0 ? (
              <p className="mt-3 text-xs text-muted-foreground">
                Nol sinyal spoofing webhook atau kegagalan token cron Lhie tercatat.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-border text-xs">
                {res.webhookSecurityEvents.slice(0, 12).map((w) => (
                  <li key={w.id} className="py-2">
                    <div className="flex items-center justify-between gap-2">
                      <SocSeverityBadge severity={w.severity} />
                      <span className="tabular-nums text-muted-foreground">{formatSocWib(w.created_at)}</span>
                    </div>
                    <p className="mt-1 font-semibold text-foreground">{w.event_type}</p>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      {w.endpoint} · {w.reason_code}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-display text-sm font-semibold text-foreground">
              Audit Aksi Finansial &amp; Lhie Terbaru
            </h2>
            <ul className="mt-3 divide-y divide-border text-xs">
              {res.recentFinancialAudits.slice(0, 10).map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="truncate font-mono text-foreground">{a.action}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {formatSocWib(a.created_at)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
}
